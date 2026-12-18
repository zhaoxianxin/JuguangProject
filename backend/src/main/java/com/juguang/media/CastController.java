package com.juguang.media;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.*;
import com.juguang.commerce.Commerce;
import com.juguang.common.*;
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
  private final SecureRandom random = new SecureRandom();
  private static final String OWNER = "/api/v1/casts/{id}";
  private static final String COOKIE = "JG_TV";
  private static final String ACTIVE =
      """
      SELECT c.*,p.episode_id,p.delivery_version,e.duration_ms,r.title,e.episode_no FROM tv_cast c
      JOIN app_session a ON a.id=c.login_id AND a.user_id=c.user_id AND a.revoked_at IS NULL AND a.expires_at>UTC_TIMESTAMP(3)
      JOIN app_user u ON u.id=c.user_id AND u.status='ACTIVE'
      JOIN play_session p ON p.id=c.session_id AND p.user_id=c.user_id AND p.revoked_at IS NULL AND p.expires_at>UTC_TIMESTAMP(3)
      JOIN episode e ON e.id=p.episode_id JOIN content_revision r ON r.id=e.revision_id
      WHERE c.expires_at>UTC_TIMESTAMP(3) AND (c.last_seen IS NULL OR c.last_seen>DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 45 SECOND)) AND
      """;

  public CastController(Db d, Crypto c, Auth a, Media m, Commerce store) {
    db = d;
    crypto = c;
    auth = a;
    media = m;
    commerce = store;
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

  public record Position(long positionMs) {}

  public record Pair(String code) {}

  public record Command(String action, long positionMs) {}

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
    db.update("DELETE FROM tv_cast WHERE user_id=?", uid);
    String code = String.format(Locale.ROOT, "%08d", random.nextInt(100000000));
    long id =
        db.id(
            "INSERT INTO"
                + " tv_cast(user_id,session_id,login_id,code_hash,expires_at,position_ms,target_ms)"
                + " VALUES(?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 2 MINUTE),?,?)",
            uid,
            sid,
            auth.appLoginId(q),
            crypto.hmac("cast:" + code),
            pos.positionMs,
            pos.positionMs);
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
  Object command(@PathVariable long id, @RequestBody Command cmd, HttpServletRequest q) {
    var r = owner(id, q);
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
          "UPDATE tv_cast SET target_ms=?,position_ms=?,revision=revision+1 WHERE id=?",
          cmd.positionMs,
          cmd.positionMs,
          id);
    else
      db.update(
          "UPDATE tv_cast SET paused=?,target_ms=position_ms,revision=revision+1 WHERE id=?",
          cmd.action.equals("PAUSE"),
          id);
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

  @PostMapping("/tv/api/pulse")
  Object pulse(
      @CookieValue(name = COOKIE, required = false) String token, @RequestBody Pulse pulse) {
    var r = receiver(token);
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
    return state(receiver(token));
  }

  @PostMapping("/tv/api/leave")
  Object leave(@CookieValue(name = COOKIE, required = false) String token) {
    if (token != null) db.update("DELETE FROM tv_cast WHERE receiver_hash=?", crypto.hash(token));
    return ok(map("stopped", true));
  }

  @GetMapping("/tv/api/stream/{file}")
  ResponseEntity<?> stream(
      @CookieValue(name = COOKIE, required = false) String token, @PathVariable String file)
      throws Exception {
    check(file.matches("[a-zA-Z0-9_-]+\\.(m3u8|ts|mp4|vtt)"), 400, "BAD_FILE", "播放资源无效");
    var r = receiver(token);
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
