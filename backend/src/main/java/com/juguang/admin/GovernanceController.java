package com.juguang.admin;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.*;
import com.juguang.catalog.*;
import com.juguang.common.*;
import jakarta.servlet.http.*;
import java.util.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
public class GovernanceController {
  final Db db;
  final AccountLifecycle accounts;
  final Auth auth;
  final Catalog catalog;
  final BCryptPasswordEncoder passwords;

  public GovernanceController(Db d, Auth a, Catalog c, BCryptPasswordEncoder p, AccountLifecycle accounts) {
    this.accounts=accounts;
    db = d;
    auth = a;
    catalog = c;
    passwords = p;
  }

  public record NewAdmin(String username, String password, String roleCode) {}

  @PostMapping("/admin/v1/admin-users")
  @Transactional
  Object create(@RequestBody NewAdmin n, HttpServletRequest q) {
    long actor = auth.admin(q, "system:rbac");
    check(
        n.username != null
            && n.username.matches("[a-zA-Z][a-zA-Z0-9_-]{2,63}")
            && n.password != null
            && n.password.length() >= 16
            && n.password.length() <= 72,
        400,
        "INVALID_ARGUMENT",
        "账号需 3—64 字符，密码需 16—72 字符");
    long role =
        db.number(db.one("SELECT id FROM admin_role WHERE code=? AND enabled=1", n.roleCode), "id");
    long id =
        db.id(
            "INSERT INTO admin_user(username,password_hash,must_change_password) VALUES(?,?,0)",
            n.username,
            passwords.encode(n.password));
    db.update("INSERT INTO admin_user_role(admin_id,role_id) VALUES(?,?)", id, role);
    catalog.audit(
        actor, "system.admin.create", "admin", id, map("username", n.username, "role", n.roleCode));
    return ok(map("id", "" + id));
  }

  public record AdminChange(String status, String roleCode) {}

  @PatchMapping("/admin/v1/admin-users/{id}")
  @Transactional
  Object change(@PathVariable long id, @RequestBody AdminChange change, HttpServletRequest q) {
    long actor = auth.admin(q, "system:rbac");
    check(actor != id, 422, "SELF_CHANGE_FORBIDDEN", "请由其他管理员修改自己的权限");
    check(List.of("ACTIVE", "DISABLED").contains(change.status), 400, "INVALID_ARGUMENT", "状态不合法");
    db.one("SELECT id FROM admin_user WHERE id=? FOR UPDATE", id);
    long role =
        db.number(
            db.one("SELECT id FROM admin_role WHERE code=? AND enabled=1", change.roleCode), "id");
    db.update("UPDATE admin_user SET status=? WHERE id=?", change.status, id);
    db.update("DELETE FROM admin_user_role WHERE admin_id=?", id);
    db.update("INSERT INTO admin_user_role(admin_id,role_id) VALUES(?,?)", id, role);
    db.update("UPDATE admin_session SET revoked_at=UTC_TIMESTAMP(3) WHERE admin_id=?", id);
    catalog.audit(
        actor,
        "system.admin.change",
        "admin",
        id,
        map("status", change.status, "role", change.roleCode));
    return ok(map("id", "" + id, "status", change.status));
  }

  @GetMapping("/admin/v1/users")
  @Transactional(readOnly=true)
  Object users(@ModelAttribute AdminPage.Query paging,HttpServletRequest q) {
    auth.admin(q,"support:handle");
    return ok(AdminPage.query(db,paging,"SELECT id,nickname,status FROM app_user ORDER BY id DESC","SELECT COUNT(*) n FROM app_user",100,rows->rows.stream()
            .map(
                x ->
                    map(
                        "id",
                        x.get("id").toString(),
                        "nickname",
                        x.get("nickname"),
                        "status",
                        x.get("status")))
            .toList()));
  }

  public record UserChange(String status, String reason) {}

  @PatchMapping("/admin/v1/users/{id}")
  @Transactional
  Object user(@PathVariable long id, @RequestBody UserChange c, HttpServletRequest q) {
    long actor = auth.admin(q, "support:handle");
    check(
        List.of("ACTIVE", "BANNED").contains(c.status)
            && c.reason != null
            && !c.reason.isBlank()
            && c.reason.length() <= 1000,
        400,
        "INVALID_ARGUMENT",
        "请填写有效状态与操作原因");
    var u = db.one("SELECT status FROM app_user WHERE id=? FOR UPDATE", id);
    check(
        !List.of("DELETED", "DELETION_PENDING").contains(u.get("status")),
        422,
        "ACCOUNT_DELETED",
        "注销流程中的账号不可在这里恢复");
    db.update("UPDATE app_user SET status=?,version=version+1 WHERE id=?", c.status, id);
    if (c.status.equals("BANNED"))
      accounts.revoke(id);
    catalog.audit(
        actor, "support.user.status", "user", id, map("status", c.status, "reason", c.reason));
    return ok(map("id", "" + id, "status", c.status));
  }
}
