package com.juguang.media;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.*;
import com.juguang.commerce.Commerce;
import com.juguang.common.*;
import com.juguang.library.Library;
import jakarta.servlet.http.*;
import java.nio.file.*;
import java.security.SecureRandom;
import java.util.*;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
public class CastController {
  private final Db db;
  private final Crypto crypto;
  private final Auth auth;
  private final Media media;
  private final Commerce commerce;
  private final Library library;
  private final SecureRandom random = new SecureRandom();
  private static final String OWNER = "/api/v1/casts/{id}";
  private static final String COOKIE = "JG_TV";
  private static final String ACTIVE =
      """
      SELECT c.*,p.episode_id,p.drama_id,p.delivery_version,p.history_epoch,p.last_seq,p.history_excluded,
      u.history_epoch user_history_epoch,e.duration_ms,r.title,e.episode_no FROM tv_cast c
      JOIN app_session a ON a.id=c.login_id AND a.user_id=c.user_id AND a.revoked_at IS NULL AND a.expires_at>UTC_TIMESTAMP(3)
      JOIN app_user u ON u.id=c.user_id AND u.status='ACTIVE'
      JOIN play_session p ON p.id=c.session_id AND p.user_id=c.user_id AND p.revoked_at IS NULL AND p.expires_at>UTC_TIMESTAMP(3)
      JOIN episode e ON e.id=p.episode_id JOIN content_revision r ON r.id=e.revision_id
      WHERE c.expires_at>UTC_TIMESTAMP(3) AND (c.last_seen IS NULL OR c.last_seen>DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 45 SECOND)) AND
      """;

  public CastController(Db d, Crypto c, Auth a, Media m, Commerce store, Library l) {
    db = d;
    crypto = c;
    auth = a;
    media = m;
    commerce = store;
    library = l;
  }

  private void vip(long uid) {
    check(commerce.member(uid), 403, "VIP_REQUIRED", "电视投屏仅限有效会员使用");
  }

  private Map<String, Object> checkEpisode(Map<String, Object> row) {
    vip(db.number(row, "user_id"));
    var e = media.playable(db.number(row, "episode_id"));
    check(
        db.number(e, "delivery_version") == db.number(row, "delivery_version"),
        410,
        "CONTENT_CHANGED",
        "内容已更新，请重新投屏");
    return e;
  }

  public record Position(long positionMs, Boolean autoNext) {}

  public record Pair(String code) {}

  public record Command(String action, long positionMs, Long episodeId) {}

  @PostMapping("/api/v1/play-sessions/{sid}/cast")
  @Transactional
  Object start(@PathVariable long sid, @RequestBody Position pos, HttpServletRequest q) {
    long uid = auth.user(q, true);
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE", uid);
    var e = checkEpisode(media.authorizeSession(sid, uid, null));
    check(
        pos.positionMs >= 0 && pos.positionMs < db.number(e, "duration_ms"),
        400,
        "INVALID_ARGUMENT",
        "投屏时间点无效");
    auth.rate("cast:start:" + uid, 60, 8);
    @SuppressWarnings("unchecked")
    var playback = (Map<String, Object>) media.play(db.number(e, "id"), uid, "tv:" + sid);
    db.update("UPDATE play_session SET task_position_ms=? WHERE id=?",pos.positionMs,playback.get("playSessionId"));
    db.update("DELETE FROM tv_cast WHERE user_id=?", uid);
    String code = String.format(Locale.ROOT, "%08d", random.nextInt(100000000));
    long id =
        db.id(
            "INSERT INTO"
                + " tv_cast(user_id,session_id,login_id,code_hash,expires_at,position_ms,target_ms,auto_next)"
                + " VALUES(?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 2 MINUTE),?,?,?)",
            uid,
            Long.parseLong(playback.get("playSessionId").toString()),
            auth.appLoginId(q),
            crypto.hmac("cast:" + code),
            pos.positionMs,
            pos.positionMs,
            !Boolean.FALSE.equals(pos.autoNext));
    return ok(
        map(
            "id",
            "" + id,
            "pairingCode",
            code,
            "expiresIn",
            120,
            "receiverUrl",
            System.getenv()
                .getOrDefault(
                    "DRAMA_TV_URL",
                    "true".equals(System.getenv("DRAMA_LOCAL_MODE"))
                        ? "http://127.0.0.1:" + q.getLocalPort() + "/tv/"
                        : System.getenv().getOrDefault("DRAMA_PUBLIC_URL", "http://127.0.0.1:8080")
                            + "/tv/")));
  }

  private Map<String, Object> owner(long id, HttpServletRequest q) {
    var row =
        db.one(
            ACTIVE + " c.id=? AND c.user_id=? AND c.login_id=?",
            id,
            auth.user(q, true),
            auth.appLoginId(q));
    checkEpisode(row);
    return row;
  }

  private Object state(Map<String, Object> row) {
    return ok(
        map(
            "connected",
            row.get("receiver_hash") != null,
            "episodeId", row.get("episode_id").toString(),
            "autoNext", Commerce.flag(row.get("auto_next")),
            "ended", row.get("end_reason") != null,
            "endReason", row.get("end_reason"),
            "title",
            row.get("title"),
            "episodeNo",
            row.get("episode_no"),
            "positionMs",
            row.get("position_ms"),
            "targetMs",
            row.get("target_ms"),
            "durationMs",
            row.get("duration_ms"),
            "revision",
            row.get("revision"),
            "paused",
            Commerce.flag(row.get("paused"))));
  }

  @GetMapping(OWNER)
  Object status(@PathVariable long id, HttpServletRequest q) {
    return state(owner(id, q));
  }

  @PatchMapping(OWNER)
  @Transactional
  Object command(@PathVariable long id, @RequestBody Command cmd, HttpServletRequest q) {
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE", auth.user(q, true));
    var r = owner(id, q);
    check(cmd.episodeId == null || cmd.episodeId == db.number(r, "episode_id"),
        409, "EPISODE_CHANGED", "电视已切换到下一集，请稍后重试");
    check(r.get("receiver_hash") != null, 409, "NOT_PAIRED", "请先连接电视");
    check(
        cmd.action != null
            && Set.of("PAUSE", "PLAY", "SEEK").contains(cmd.action)
            && cmd.positionMs >= 0
            && cmd.positionMs < db.number(r, "duration_ms"),
        400,
        "INVALID_ARGUMENT",
        "无效的投屏操作");
    if ("SEEK".equals(cmd.action))
      db.update(
          "UPDATE tv_cast SET target_ms=?,position_ms=?,end_reason=NULL,revision=revision+1 WHERE id=?",
          cmd.positionMs,
          cmd.positionMs,
          id);
    else if ("PLAY".equals(cmd.action))
      db.update(
          "UPDATE tv_cast SET paused=FALSE,target_ms=IF(end_reason IS NOT NULL,0,position_ms),"
              + " position_ms=IF(end_reason IS NOT NULL,0,position_ms),end_reason=NULL,revision=revision+1 WHERE id=?",
          id);
    else
      db.update("UPDATE tv_cast SET paused=TRUE,target_ms=position_ms,revision=revision+1 WHERE id=?", id);
    return state(owner(id, q));
  }

  @DeleteMapping(OWNER)
  Object stop(@PathVariable long id, HttpServletRequest q) {
    db.update(
        "DELETE FROM tv_cast WHERE id=? AND user_id=? AND login_id=?",
        id,
        auth.user(q, true),
        auth.appLoginId(q));
    return ok(map("stopped", true));
  }

  private Map<String, Object> receiver(String cookie) {
    check(cookie != null && !cookie.isEmpty(), 403, "NOT_PAIRED", "请先配对");
    var row = db.one(ACTIVE + " c.receiver_hash=?", crypto.hash(cookie));
    checkEpisode(row);
    return row;
  }

  @PostMapping("/tv/api/pair")
  Object pair(@RequestBody Pair pair, HttpServletRequest q, HttpServletResponse response) {
    auth.rate("tv:pair:" + q.getRemoteAddr(), 60, 10);
    check(pair.code != null && pair.code.matches("[0-9]{8}"), 400, "BAD_CODE", "请输入八位投屏码");
    byte[] code = crypto.hmac("cast:" + pair.code);
    var row = db.one(ACTIVE + " c.code_hash=?", code);
    checkEpisode(row);
    String token = crypto.token();
    check(
        db.update(
                "UPDATE tv_cast SET"
                    + " receiver_hash=?,code_hash=NULL,last_seen=UTC_TIMESTAMP(3),expires_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL"
                    + " 2 HOUR) WHERE id=? AND code_hash=? AND expires_at>UTC_TIMESTAMP(3)",
                crypto.hash(token),
                row.get("id"),
                code)
            == 1,
        409,
        "EXPIRED",
        "投屏码已失效");
    response.addHeader(
        "Set-Cookie",
        ResponseCookie.from(COOKIE, token)
            .path("/tv/api")
            .sameSite("Strict")
            .httpOnly(true)
            .secure(q.isSecure())
            .maxAge(7200)
            .build()
            .toString());
    return state(receiver(token));
  }

  public record Pulse(long positionMs, long revision) {}

  private Map<String, Object> lockReceiver(String token) {
    var row = receiver(token);
    // Match the user -> session lock order used by history writes and session creation.
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE", row.get("user_id"));
    db.one("SELECT id FROM tv_cast WHERE id=? FOR UPDATE", row.get("id"));
    return receiver(token);
  }

  private void progress(Map<String, Object> row, long position) {
    if (!Commerce.flag(row.get("history_excluded"))
        && db.number(row, "history_epoch") == db.number(row, "user_history_epoch"))
      library.progress(db.number(row, "user_id"), db.number(row, "session_id"),
          db.number(row, "history_epoch"), db.number(row, "last_seq") + 1, position);
  }

  @PostMapping("/tv/api/pulse")
  @Transactional
  Object pulse(
      @CookieValue(name = COOKIE, required = false) String token, @RequestBody Pulse pulse) {
    var r = lockReceiver(token);
    // A heartbeat from the previous episode must not overwrite the new episode's progress.
    if (pulse.revision != db.number(r, "revision")) return state(r);
    check(
        pulse.positionMs >= 0 && pulse.positionMs <= db.number(r, "duration_ms"),
        400,
        "INVALID_ARGUMENT",
        "进度超出范围");
    db.update(
        "UPDATE tv_cast SET last_seen=UTC_TIMESTAMP(3),position_ms=IF(revision=?, ?, position_ms)"
            + " WHERE id=?",
        pulse.revision,
        pulse.positionMs,
        r.get("id"));
    progress(r, pulse.positionMs);
    return state(receiver(token));
  }

  public record Next(long episodeId) {}

  @PostMapping("/tv/api/next")
  @Transactional
  Object next(@CookieValue(name = COOKIE, required = false) String token, @RequestBody Next next) {
    var row = lockReceiver(token);
    // Retrying a completed transition returns the current episode instead of skipping another one.
    if (next.episodeId != db.number(row, "episode_id") || row.get("end_reason") != null)
      return state(row);
    progress(row, db.number(row, "duration_ms"));
    String reason = "DISABLED";
    if (Commerce.flag(row.get("auto_next"))) {
      var episodes = db.list("SELECT id FROM episode WHERE revision_id=(SELECT revision_id FROM episode WHERE id=?)"
          + " AND episode_no>? ORDER BY episode_no LIMIT 1", row.get("episode_id"), row.get("episode_no"));
      reason = "SERIES_END";
      if (!episodes.isEmpty()) {
        Map<String, Object> episode = null;
        try {
          episode = media.playable(db.number(episodes.getFirst(), "id"));
        } catch (Failure failure) {
          if (failure.status != 404) throw failure;
        }
        reason = "UNAVAILABLE";
        if (episode != null) {
          @SuppressWarnings("unchecked")
          var access = (Map<String, Object>) commerce.access(db.number(row, "user_id"), episode);
          reason = "LOCKED";
          if (Commerce.flag(access.get("canWatch"))) {
            @SuppressWarnings("unchecked")
            var playback = (Map<String, Object>) media.play(db.number(episode, "id"),
                db.number(row, "user_id"), "tv:" + row.get("id"));
            db.update("UPDATE tv_cast SET session_id=?,position_ms=0,target_ms=0,paused=FALSE,"
                + "revision=revision+1,last_seen=UTC_TIMESTAMP(3) WHERE id=?",
                Long.parseLong(playback.get("playSessionId").toString()), row.get("id"));
            return state(receiver(token));
          }
        }
      }
    }
    db.update("UPDATE tv_cast SET end_reason=?,paused=TRUE,position_ms=?,target_ms=?,revision=revision+1"
        + " WHERE id=?", reason, row.get("duration_ms"), row.get("duration_ms"), row.get("id"));
    return state(receiver(token));
  }

  @PostMapping("/tv/api/leave")
  Object leave(@CookieValue(name = COOKIE, required = false) String token) {
    if (token != null) db.update("DELETE FROM tv_cast WHERE receiver_hash=?", crypto.hash(token));
    return ok(map("stopped", true));
  }

  @GetMapping({"/tv/api/stream/{file}", "/tv/api/stream/{episodeId}/{file}"})
  ResponseEntity<?> stream(
      @CookieValue(name = COOKIE, required = false) String token, @PathVariable String file,
      @PathVariable(required = false) Long episodeId)
      throws Exception {
    check(file.matches("[a-zA-Z0-9_-]+\\.(m3u8|ts|mp4|vtt)"), 400, "BAD_FILE", "播放资源无效");
    var r = receiver(token);
    check(episodeId == null || episodeId == db.number(r, "episode_id"), 410, "EPISODE_CHANGED", "已切换剧集");
    var ep = media.playable(db.number(r, "episode_id"));
    Path path = media.path("processed/" + ep.get("media_asset_id") + "/" + file);
    check(Files.isRegularFile(path), 404, "NOT_FOUND", "资源不可用");
    var result = ResponseEntity.ok().cacheControl(CacheControl.noStore());
    if (file.endsWith(".m3u8"))
      return result
          .contentType(MediaType.parseMediaType("application/vnd.apple.mpegurl"))
          .body(Files.readString(path));
    return result
        .contentType(
            MediaType.parseMediaType(
                file.endsWith(".ts")
                    ? "video/mp2t"
                    : file.endsWith(".vtt") ? "text/vtt" : "video/mp4"))
        .body(new FileSystemResource(path));
  }

  @Scheduled(fixedDelay = 300000)
  void cleanup() {
    db.update(
        "DELETE FROM tv_cast WHERE expires_at<=UTC_TIMESTAMP(3) OR"
            + " last_seen<DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 45 SECOND)");
  }

  @GetMapping({"/tv", "/tv/"})
  ResponseEntity<Void> tv() {
    return ResponseEntity.status(302).location(java.net.URI.create("/tv/index.html")).build();
  }
}
