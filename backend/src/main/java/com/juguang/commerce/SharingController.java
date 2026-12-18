package com.juguang.commerce;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.Auth;
import com.juguang.catalog.Catalog;
import com.juguang.common.*;
import jakarta.servlet.http.HttpServletRequest;
import java.security.SecureRandom;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
public class SharingController {
  private final Db db;
  private final Commerce commerce;
  private final Auth auth;
  private static final String LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  private final SecureRandom random = new SecureRandom();
  private static final String BASE =
      System.getenv()
          .getOrDefault(
              "DRAMA_SHARE_URL",
              System.getenv().getOrDefault("DRAMA_PUBLIC_URL", "http://127.0.0.1:8080"))
          .replaceAll("/+$", "");

  public SharingController(Db db, Commerce commerce, Auth auth) {
    this.db = db;
    this.commerce = commerce;
    this.auth = auth;
  }

  private String inviteCode(long uid) {
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE", uid);
    for (int i = 0; i < 5; i++) {
      var rows = db.list("SELECT invite_code FROM invite_profile WHERE user_id=? FOR UPDATE", uid);
      if (!rows.isEmpty()) return rows.getFirst().get("invite_code").toString();
      StringBuilder code = new StringBuilder();
      for (int j = 0; j < 8; j++) code.append(LETTERS.charAt(random.nextInt(LETTERS.length())));
      if (db.update(
              "INSERT IGNORE INTO invite_profile(user_id,invite_code) VALUES(?,?)",
              uid,
              code.toString())
          == 1) return code.toString();
    }
    throw new Failure(503, "CODE_BUSY", "分享码生成失败，请重试");
  }

  @GetMapping("/api/v1/me/sharing")
  @Transactional
  Object profile(HttpServletRequest req) {
    long uid = auth.user(req, true);
    String code = inviteCode(uid);
    return ok(
        map(
            "inviteCode",
            code,
            "url",
            BASE + "/s/" + code,
            "invited",
            db.one("SELECT COUNT(*) n FROM registration_invite WHERE inviter_id=?", uid).get("n"),
            "earned",
            db.one(
                    "SELECT COALESCE(SUM(delta),0) n FROM credit_ledger WHERE user_id=? AND reason"
                        + " IN ('SHARE','REFERRAL')",
                    uid)
                .get("n")));
  }

  public record Begin(String platform, Long dramaId) {}

  @PostMapping("/api/v1/me/shares")
  @Transactional
  Object begin(@RequestBody Begin b, HttpServletRequest req) {
    long uid = auth.user(req, true);
    check(
        "IOS".equals(b.platform) || "ANDROID".equals(b.platform),
        400,
        "INVALID_PLATFORM",
        "请通过手机系统分享");
    auth.rate("share-start:" + uid, 60, 12);
    if (b.dramaId != null)
      db.one(
          "SELECT d.id FROM drama d JOIN content_revision r ON d.live_revision_id=r.id WHERE d.id=?"
              + " AND "
              + Catalog.VISIBLE,
          b.dramaId);
    String code = inviteCode(uid);
    String ticket = UUID.randomUUID().toString();
    db.update(
        "INSERT INTO share_attempt(id,user_id,drama_id,platform) VALUES(?,?,?,?)",
        ticket,
        uid,
        b.dramaId,
        b.platform);
    return ok(
        map(
            "ticket",
            ticket,
            "inviteCode",
            code,
            "url",
            BASE + "/s/" + code + (b.dramaId == null ? "" : "?dramaId=" + b.dramaId)));
  }

  // A client report of a native share-sheet callback, not a delivery receipt.
  public record Completion(String ticket, String event) {}

  @PostMapping("/api/v1/me/shares/complete")
  @Transactional
  Object complete(@RequestBody Completion c, HttpServletRequest req) {
    long uid = auth.user(req, true);
    check(c.ticket != null && c.ticket.length() == 36, 400, "INVALID_TICKET", "分享凭证无效");
    commerce.account(uid);
    var ticket =
        db.one(
            "SELECT platform,credited_at,created_at>DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 24 HOUR)"
                + " fresh FROM share_attempt WHERE id=? AND user_id=? FOR UPDATE",
            c.ticket,
            uid);
    boolean ios = "IOS".equals(ticket.get("platform"));
    check((ios ? "COMPLETED" : "TARGET_SELECTED").equals(c.event), 400, "INVALID_SHARE", "分享尚未完成");
    boolean first = ticket.get("credited_at") == null;
    if (first) {
      check(Commerce.flag(ticket.get("fresh")), 410, "SHARE_EXPIRED", "分享凭证已过期");
      db.update("UPDATE share_attempt SET credited_at=UTC_TIMESTAMP(3) WHERE id=?", c.ticket);
      commerce.credit(uid, 1, "SHARE", "share:" + c.ticket);
    }
    return ok(map("granted", first ? 1 : 0, "credited", true));
  }

  @Scheduled(fixedDelay = 3600000)
  void clean() {
    db.update(
        "DELETE FROM share_attempt WHERE credited_at IS NULL AND"
            + " created_at<DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 DAY)");
  }
}
