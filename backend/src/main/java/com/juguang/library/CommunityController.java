package com.juguang.library;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.Auth;
import com.juguang.auth.Crypto;
import com.juguang.catalog.Catalog;
import com.juguang.commerce.Commerce;
import com.juguang.common.*;
import com.juguang.media.Media;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
public class CommunityController {
  private final Db db;
  private final Auth auth;
  private final Crypto crypto;
  private final Media media;
  private final Commerce commerce;
  private final Catalog catalog;

  public CommunityController(Db d, Auth a, Media m, Commerce c, Catalog cat, Crypto crypto) {
    this.crypto = crypto;
    db = d;
    auth = a;
    media = m;
    commerce = c;
    catalog = cat;
  }

  private static final String ROOT = "/api/v1/episodes/{episodeId}/messages";
  private static final String ADMIN = "/admin/v1/community";
  private static final String FILTER =
      """
      FROM episode_message m JOIN app_user u ON u.id=m.user_id AND u.status='ACTIVE'
      WHERE m.episode_id=? AND m.kind=? AND (m.status='VISIBLE' OR (m.status='PENDING' AND m.user_id=?))
      AND NOT EXISTS(SELECT 1 FROM message_block b WHERE b.user_id=? AND b.blocked_id=m.user_id)
      AND NOT EXISTS(SELECT 1 FROM message_flag f WHERE f.user_id=? AND f.message_id=m.id)
      """;
  private static final String COLUMNS =
      """
      SELECT m.*,(SELECT COUNT(*) FROM message_like l WHERE l.message_id=m.id) likes
      """;

  // Generated account nicknames may include phone digits. Keep them out of public UGC.
  private String alias(long id) {
    var seed = crypto.hmac("community-alias:" + id);
    String[] words = {"月光", "薄荷", "星河", "晚风", "云朵", "琥珀", "微光", "山海", "飞鸟", "日落", "夏夜", "青柠"};
    return words[Byte.toUnsignedInt(seed[0]) % words.length]
        + "剧友"
        + HexFormat.of().withUpperCase().formatHex(seed, 1, 3);
  }

  @GetMapping("/api/v1/episodes/{episodeId}/moments")
  Object moments(@PathVariable long episodeId, HttpServletRequest q) {
    long uid = auth.user(q, false);
    access(episodeId, uid);
    var bins =
        db.list(
            """
            SELECT MIN(m.position_ms) first_ms,COUNT(DISTINCT m.user_id) viewers
            FROM episode_message m JOIN app_user u ON u.id=m.user_id AND u.status='ACTIVE'
            WHERE m.episode_id=? AND m.status='VISIBLE' AND m.spoiler=0 AND m.position_ms IS NOT NULL
              AND NOT EXISTS(SELECT 1 FROM message_block b WHERE b.user_id=? AND b.blocked_id=m.user_id)
              AND NOT EXISTS(SELECT 1 FROM message_flag f WHERE f.user_id=? AND f.message_id=m.id)
            GROUP BY m.position_ms DIV 10000 HAVING viewers>=2 ORDER BY viewers DESC,first_ms LIMIT 3
            """,
            episodeId,
            uid,
            uid);
    return ok(
        bins.stream()
            .map(row -> map("positionMs", row.get("first_ms"), "viewers", row.get("viewers")))
            .toList());
  }

  private Map<String, Object> dto(Map<String, Object> r, long uid) {
    return map(
        "id",
        "" + r.get("id"),
        "name",
        alias(db.number(r, "user_id")),
        "kind",
        r.get("kind"),
        "body",
        r.get("body"),
        "positionMs",
        r.get("position_ms"),
        "spoiler",
        Commerce.flag(r.get("spoiler")),
        "featured",
        Commerce.flag(r.get("featured")),
        "likes",
        r.get("likes"),
        "liked",
        Commerce.flag(r.get("liked")),
        "mine",
        db.number(r, "user_id") == uid,
        "status",
        r.get("status"),
        "createdAt",
        ((Timestamp) r.get("created_at")).toInstant().toString());
  }

  private Map<String, Object> access(long eid, long uid) {
    var e = media.playable(eid);
    commerce.requireWatch(uid, e);
    return e;
  }

  @GetMapping(ROOT)
  Object messages(
      @PathVariable long episodeId,
      @RequestParam(defaultValue = "COMMENT") String kind,
      @RequestParam(defaultValue = "NEW") String sort,
      @RequestParam(defaultValue = "0") long startMs,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "10") int pageSize,
      HttpServletRequest q) {
    long uid = auth.user(q, false);
    access(episodeId, uid);
    check(
        Set.of("DANMAKU", "COMMENT").contains(kind)
            && Set.of("NEW", "HOT").contains(sort)
            && startMs >= 0
            && startMs < 86400000,
        400,
        "INVALID_ARGUMENT",
        "筛选条件无效");
    String sql =
        COLUMNS
            + ",EXISTS(SELECT 1 FROM message_like l WHERE l.message_id=m.id AND l.user_id="
            + uid
            + ") liked "
            + FILTER;
    if ("DANMAKU".equals(kind)) {
      var rows =
          db.list(
              sql
                  + " AND m.position_ms>=? AND m.position_ms<? ORDER BY m.position_ms,m.id LIMIT"
                  + " 360",
              episodeId,
              kind,
              uid,
              uid,
              uid,
              startMs,
              startMs + 60000);
      return ok(map("items", rows.stream().map(r -> dto(r, uid)).toList()));
    }
    return ok(
        AdminPage.query(
            db,
            new AdminPage.Query(page, pageSize),
            sql
                + " ORDER BY m.featured DESC,"
                + ("HOT".equals(sort) ? "likes DESC," : "")
                + "m.id DESC",
            "SELECT COUNT(*) n " + FILTER,
            10,
            rows -> rows.stream().map(r -> dto(r, uid)).toList(),
            episodeId,
            kind,
            uid,
            uid,
            uid));
  }

  public record Message(String kind, String body, Long positionMs, Boolean spoiler) {}

  @PostMapping(ROOT)
  Object create(@PathVariable long episodeId, @RequestBody Message message, HttpServletRequest q) {
    long uid = auth.user(q, true);
    var ep = access(episodeId, uid);
    boolean dan = "DANMAKU".equals(message.kind);
    check(dan || "COMMENT".equals(message.kind), 400, "INVALID_ARGUMENT", "请选择评论或弹幕");
    if (dan) check(commerce.member(uid), 403, "VIP_REQUIRED", "会员可发送弹幕");
    var text = message.body == null ? "" : message.body.strip();
    check(
        !text.isBlank()
            && text.length() <= (dan ? 40 : 500)
            && text.codePoints()
                .anyMatch(
                    c -> Character.getType(c) != Character.FORMAT && !Character.isWhitespace(c))
            && !text.matches(
                "(?is).*(https?://|www[.]|[<>]|[\\p{Cc}&&[^\\n"
                    + "]]|[\\u202A-\\u202E\\u2066-\\u2069]).*")
            && (!dan || !text.contains("\n")),
        400,
        "INVALID_ARGUMENT",
        dan ? "请输入 1–40 字单行纯文字，不支持链接" : "请输入 1–500 字纯文字，不支持链接或标签");
    check(
        (!dan && message.positionMs == null)
            || (message.positionMs != null
                && message.positionMs >= 0
                && message.positionMs < db.number(ep, "duration_ms")),
        400,
        "INVALID_ARGUMENT",
        "视频时间点无效");
    auth.rate("send:" + uid + ":" + message.kind, 60, dan ? 15 : 6);
    long id =
        db.id(
            "INSERT INTO episode_message(user_id,episode_id,kind,body,position_ms,spoiler)"
                + " VALUES(?,?,?,?,?,?)",
            uid,
            episodeId,
            message.kind,
            text,
            message.positionMs,
            !dan && Boolean.TRUE.equals(message.spoiler));
    return ok(map("id", "" + id, "status", "PENDING"));
  }

  @DeleteMapping("/api/v1/messages/{id}")
  Object delete(@PathVariable long id, HttpServletRequest q) {
    long uid = auth.user(q, true);
    check(
        db.update(
                "UPDATE episode_message SET status='DELETED',body='',featured=0,version=version+1"
                    + " WHERE id=? AND user_id=? AND status<>'DELETED'",
                id,
                uid)
            == 1,
        404,
        "NOT_FOUND",
        "记录不可用");
    return ok(map("id", "" + id));
  }

  @PutMapping("/api/v1/messages/{id}/{action}")
  @Transactional
  Object react(@PathVariable long id, @PathVariable String action, HttpServletRequest q) {
    long uid = auth.user(q, true);
    var r =
        db.one(
            "SELECT user_id,episode_id FROM episode_message WHERE id=? AND status='VISIBLE' FOR"
                + " UPDATE",
            id);
    long owner = db.number(r, "user_id");
    access(db.number(r, "episode_id"), uid);
    switch (action) {
      case "like" -> db.update("INSERT IGNORE INTO message_like VALUES(?,?)", id, uid);
      case "unlike" ->
          db.update("DELETE FROM message_like WHERE message_id=? AND user_id=?", id, uid);
      case "block", "flag" -> {
        check(owner != uid, 400, "INVALID_ARGUMENT", "不能对自己执行此操作");
        if (action.equals("block"))
          db.update("INSERT IGNORE INTO message_block VALUES(?,?)", uid, owner);
        else if (db.update(
                "INSERT IGNORE INTO message_flag(message_id,user_id) VALUES(?,?)", id, uid)
            > 0) db.update("UPDATE episode_message SET version=version+1 WHERE id=?", id);
      }
      default -> throw new Failure(400, "INVALID_ARGUMENT", "操作无效");
    }
    return ok(map("id", "" + id));
  }

  @GetMapping("/api/v1/me/blocked")
  Object blocks(HttpServletRequest q) {
    return ok(
        db
            .list(
                "SELECT u.id FROM message_block b JOIN app_user u ON"
                    + " u.id=b.blocked_id WHERE b.user_id=?",
                auth.user(q, true))
            .stream()
            .map(r -> map("id", "" + r.get("id"), "name", alias(db.number(r, "id"))))
            .toList());
  }

  @DeleteMapping("/api/v1/me/blocked/{id}")
  Object unblock(@PathVariable long id, HttpServletRequest q) {
    db.update("DELETE FROM message_block WHERE user_id=? AND blocked_id=?", auth.user(q, true), id);
    return ok(map("id", "" + id));
  }

  @GetMapping(ADMIN)
  Object queue(
      @RequestParam(defaultValue = "PENDING") String status,
      @RequestParam(defaultValue = "") String kind,
      @ModelAttribute AdminPage.Query page,
      HttpServletRequest q) {
    auth.admin(q, "moderation:review");
    check(
        Set.of("PENDING", "FLAGGED", "VISIBLE", "HIDDEN").contains(status)
            && Set.of("", "COMMENT", "DANMAKU").contains(kind),
        400,
        "INVALID_ARGUMENT",
        "筛选条件无效");
    String from =
        """
         FROM episode_message m JOIN app_user u ON u.id=m.user_id JOIN episode e ON e.id=m.episode_id JOIN content_revision r ON r.id=e.revision_id
         WHERE (?='' OR m.kind=?) AND
        """
            + ("FLAGGED".equals(status)
                ? "m.status='VISIBLE' AND EXISTS(SELECT 1 FROM message_flag f WHERE"
                    + " f.message_id=m.id)"
                : "m.status='" + status + "'");
    return ok(
        AdminPage.query(
            db,
            page,
            COLUMNS
                + ",r.title,e.episode_no,(SELECT COUNT(*) FROM message_flag f WHERE"
                + " f.message_id=m.id) flags "
                + from
                + " ORDER BY m.id DESC",
            "SELECT COUNT(*) n " + from,
            10,
            rows ->
                rows.stream()
                    .map(
                        r -> {
                          var result = dto(r, 0);
                          result.putAll(
                              map(
                                  "version",
                                  r.get("version"),
                                  "flags",
                                  r.get("flags"),
                                  "episodeNo",
                                  r.get("episode_no"),
                                  "title",
                                  r.get("title")));
                          return result;
                        })
                    .toList(),
            kind,
            kind));
  }

  public record Decision(String action, long version) {}

  @PatchMapping(ADMIN + "/{id}")
  @Transactional
  Object moderate(@PathVariable long id, @RequestBody Decision d, HttpServletRequest q) {
    long reviewer = auth.admin(q, "moderation:review");
    var row = db.one("SELECT * FROM episode_message WHERE id=? FOR UPDATE", id);
    var status = row.get("status");
    boolean visible = "VISIBLE".equals(status);
    boolean promote = "FEATURE".equals(d.action);
    check(
        d.action != null && db.number(row, "version") == d.version && !"DELETED".equals(status),
        409,
        "VERSION_CONFLICT",
        "记录已更新，请刷新");
    boolean feature = Commerce.flag(row.get("featured"));
    switch (d.action) {
      case "APPROVE" -> {
        check(!visible, 409, "CONFLICT", "内容已发布");
        status = "VISIBLE";
      }
      case "HIDE" -> {
        status = "HIDDEN";
        feature = false;
      }
      case "DISMISS" -> check(visible, 409, "CONFLICT", "内容未发布");
      case "FEATURE", "UNFEATURE" -> {
        check(visible && "COMMENT".equals(row.get("kind")), 409, "CONFLICT", "只能精选已发布评论");
        feature = promote;
      }
      default -> throw new Failure(400, "INVALID_ARGUMENT", "操作无效");
    }
    if ("DISMISS".equals(d.action) || "HIDE".equals(d.action))
      db.update("DELETE FROM message_flag WHERE message_id=?", id);
    db.update(
        "UPDATE episode_message SET status=?,featured=?,version=version+1 WHERE id=?",
        status,
        feature,
        id);
    catalog.audit(
        reviewer, "community." + d.action, "episode_message", id, map("version", d.version));
    return ok(map("id", "" + id, "status", status));
  }
}
