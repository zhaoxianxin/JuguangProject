package com.juguang.commerce;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.admin.AccountLifecycle;
import com.juguang.auth.Auth;
import com.juguang.catalog.Catalog;
import com.juguang.common.*;
import jakarta.servlet.http.HttpServletRequest;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/admin/v1/accounts")
public class AccountController {
  private final Auth auth;
  private final Commerce commerce;
  private final AccountLifecycle lifecycle;
  private final Catalog catalog;
  private final Db db;
  private final Idempotency idem;

  public AccountController(
      Auth auth,
      Commerce commerce,
      AccountLifecycle lifecycle,
      Catalog catalog,
      Db db,
      Idempotency idem) {
    this.auth = auth;
    this.commerce = commerce;
    this.lifecycle = lifecycle;
    this.catalog = catalog;
    this.db = db;
    this.idem = idem;
  }

  private static final String PERMISSION = "account:manage";

  @GetMapping
  @Transactional(readOnly = true)
  Object accounts(
      @ModelAttribute AdminPage.Query paging,
      @RequestParam(defaultValue = "") String keyword,
      @RequestParam(defaultValue = "") String status,
      @RequestParam(defaultValue = "") String membership,
      HttpServletRequest request) {
    auth.admin(request, PERMISSION);
    check(
        Set.of("", "ACTIVE", "BANNED", "DELETION_PENDING", "DELETED").contains(status)
            && Set.of("", "VIP", "NORMAL", "MANUAL", "STORE").contains(membership)
            && keyword.length() <= 64,
        400,
        "INVALID_FILTER",
        "筛选条件无效");
    String from = " FROM app_user u LEFT JOIN invite_profile i ON i.user_id=u.id WHERE ";
    List<Object> args = new ArrayList<>();
    if (status.isEmpty()) from += "u.status<>'DELETED'";
    else {
      from += "u.status=?";
      args.add(status);
    }
    if (!keyword.isBlank()) {
      from += " AND (CAST(u.id AS CHAR)=? OR LOCATE(?,u.nickname)>0 OR i.invite_code=?)";
      String term = keyword.strip();
      args.add(term);
      args.add(term);
      args.add(term.matches("[A-Za-z2-9]{8}") ? term.toUpperCase(Locale.ROOT) : "");
    }
    from +=
        switch (membership) {
          case "MANUAL" -> " AND " + Commerce.MANUAL_EXPIRY + " IS NOT NULL";
          case "STORE" -> " AND " + Commerce.STORE_EXPIRY + " IS NOT NULL";
          case "VIP" ->
              " AND ("
                  + Commerce.MANUAL_EXPIRY
                  + " IS NOT NULL OR "
                  + Commerce.STORE_EXPIRY
                  + " IS NOT NULL)";
          case "NORMAL" ->
              " AND "
                  + Commerce.MANUAL_EXPIRY
                  + " IS NULL AND "
                  + Commerce.STORE_EXPIRY
                  + " IS NULL";
          default -> "";
        };
    String select =
        """
        SELECT u.id,u.nickname,u.status,u.created_at,u.version,u.admin_note,i.invite_code,
          COALESCE((SELECT balance FROM commerce_account a WHERE a.user_id=u.id),0) balance,
          (SELECT MAX(s.created_at) FROM app_session s WHERE s.user_id=u.id) last_login,
          (SELECT COUNT(*) FROM app_session s WHERE s.user_id=u.id AND s.revoked_at IS NULL AND s.expires_at>UTC_TIMESTAMP(3)) sessions,
          CONCAT_WS(' / ',IF(u.phone_hmac IS NULL,NULL,'手机'),(SELECT GROUP_CONCAT(e.provider ORDER BY e.provider) FROM external_identity e WHERE e.user_id=u.id)) identity_type,
        """
            + Commerce.MANUAL_EXPIRY
            + " manual_until,"
            + Commerce.STORE_EXPIRY
            + " store_until";
    return ok(
        AdminPage.query(
            db,
            paging,
            select + from + " ORDER BY u.id DESC",
            "SELECT COUNT(*) n" + from,
            10,
            commerce::rows,
            args.toArray()));
  }

  @GetMapping("/{id}/credits")
  @Transactional(readOnly = true)
  Object credits(
      @PathVariable long id, @ModelAttribute AdminPage.Query paging, HttpServletRequest request) {
    auth.admin(request, PERMISSION);
    return ok(
        AdminPage.query(
            db,
            paging,
            """
            SELECT l.id,l.delta,l.balance_after,l.reason,l.created_at,l.adjustment_note,a.username operator_name
            FROM credit_ledger l LEFT JOIN admin_user a ON a.id=l.operator_id WHERE l.user_id=? ORDER BY l.id DESC
            """,
            "SELECT COUNT(*) n FROM credit_ledger WHERE user_id=?",
            10,
            commerce::rows,
            id));
  }

  enum Action {
    PROFILE,
    CREDIT,
    MEMBERSHIP,
    DISABLE,
    ENABLE,
    DELETE,
    LOGOUT
  }

  public record Change(
      Action action,
      Long expectedVersion,
      String nickname,
      String note,
      BigDecimal delta,
      Long expectedBalance,
      String membership,
      Instant expiresAt,
      String reason,
      Boolean confirmed) {}

  @PostMapping("/{id}/actions")
  Object change(@PathVariable long id, @RequestBody Change change, HttpServletRequest request) {
    long actor = auth.admin(request, PERMISSION);
    check(
        change.action != null && change.expectedVersion != null,
        400,
        "INVALID_ACTION",
        "缺少操作或账户版本");
    return ok(
        idem.run(
            "admin:" + actor,
            "accounts/" + id,
            request.getHeader("Idempotency-Key"),
            change,
            () -> apply(actor, id, change)));
  }

  private Object apply(long actor, long id, Change c) {
    var user =
        db.one("SELECT status,version,nickname,vip_until FROM app_user WHERE id=? FOR UPDATE", id);
    String status = user.get("status").toString();
    check(Set.of("ACTIVE", "BANNED").contains(status), 409, "ACCOUNT_CLOSED", "注销中或已删除的账户不可修改");
    check(
        db.number(user, "version") == c.expectedVersion, 409, "VERSION_CONFLICT", "账户已变更，请刷新后重新操作");
    String reason = Objects.toString(c.reason, "").strip();
    check(
        reason.length() <= 300 && (c.action == Action.PROFILE || !reason.isBlank()),
        400,
        "INVALID_REASON",
        "请填写操作原因，最多 300 字");
    var audit = map("reason", reason, "version", c.expectedVersion);
    if (Set.of(Action.DISABLE, Action.ENABLE, Action.DELETE, Action.LOGOUT).contains(c.action))
      check(Boolean.TRUE.equals(c.confirmed), 400, "CONFIRM_REQUIRED", "请再次确认账户操作");
    switch (c.action) {
      case PROFILE -> {
        String name = Objects.toString(c.nickname, "").strip(),
            note = Objects.toString(c.note, "").strip();
        check(
            !name.isBlank()
                && name.length() <= 64
                && name.chars().noneMatch(Character::isISOControl)
                && note.length() <= 300,
            400,
            "INVALID_PROFILE",
            "昵称须为 1 至 64 字，内部备注最多 300 字");
        db.update(
            "UPDATE app_user SET nickname=?,admin_note=? WHERE id=?",
            name,
            note.isEmpty() ? null : note,
            id);
        audit.put("nicknameChanged", !name.equals(user.get("nickname")));
      }
      case CREDIT -> {
        check(
            c.delta != null
                && c.delta.signum() != 0
                && c.delta.stripTrailingZeros().scale() <= 0
                && c.delta.abs().compareTo(BigDecimal.valueOf(1000000)) <= 0,
            400,
            "INVALID_AMOUNT",
            "单次调整须为 1 至 1,000,000 的整数");
        long delta = c.delta.longValueExact(), balance = db.number(commerce.account(id), "balance");
        check(
            c.expectedBalance != null && balance == c.expectedBalance,
            409,
            "BALANCE_CHANGED",
            "余额已变化，请刷新后重新核对");
        check(delta > 0 || balance >= -delta, 409, "INSUFFICIENT_CREDITS", "扣除积分不能超过当前可用余额");
        String reference = "admin:" + UUID.randomUUID();
        commerce.credit(id, delta, delta > 0 ? "ADMIN_CREDIT" : "ADMIN_DEBIT", reference);
        db.update(
            "UPDATE credit_ledger SET operator_id=?,adjustment_note=? WHERE user_id=? AND"
                + " reference_key=?",
            actor,
            reason,
            id,
            reference);
        audit.put("reference", reference);
        audit.put("delta", delta);
        audit.put("balanceAfter", balance + delta);
      }
      case MEMBERSHIP -> {
        boolean grant = "VIP".equals(c.membership);
        check(grant || "NORMAL".equals(c.membership), 400, "INVALID_TYPE", "请选择会员类型");
        check(
            grant
                ? c.expiresAt != null
                    && c.expiresAt.isAfter(Instant.now())
                    && c.expiresAt.isBefore(Instant.parse("9999-12-31T23:59:59Z"))
                : c.expiresAt == null,
            400,
            "INVALID_EXPIRY",
            "会员截止时间须晚于当前时间");
        db.update(
            "UPDATE app_user SET vip_until=? WHERE id=?",
            grant ? Timestamp.from(c.expiresAt) : null,
            id);
        audit.put("previousExpiry", user.get("vip_until"));
        audit.put("manualExpiry", c.expiresAt);
      }
      case DISABLE, ENABLE -> {
        boolean ban = c.action == Action.DISABLE;
        check(status.equals(ban ? "ACTIVE" : "BANNED"), 409, "STATUS_CONFLICT", "当前账户状态已变化");
        db.update("UPDATE app_user SET status=? WHERE id=?", ban ? "BANNED" : "ACTIVE", id);
        if (ban) lifecycle.revoke(id);
      }
      case LOGOUT -> lifecycle.revoke(id);
      case DELETE -> {
        lifecycle.erase(id);
        db.update(
            "INSERT INTO deletion_request(user_id,reason,status,resolved_at,progress)"
                + " VALUES(?,?,'COMPLETED',UTC_TIMESTAMP(3),JSON_OBJECT('basicPersonalDataErased',true))",
            id,
            reason);
      }
    }
    if (c.action != Action.DELETE)
      db.update("UPDATE app_user SET version=version+1 WHERE id=?", id);
    catalog.audit(actor, "account." + c.action.name().toLowerCase(Locale.ROOT), "user", id, audit);
    return map("id", "" + id, "action", c.action.name(), "version", c.expectedVersion + 1);
  }
}
