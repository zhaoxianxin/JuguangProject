package com.juguang.admin;

import com.juguang.common.*;
import java.util.*;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class Bootstrap implements ApplicationRunner {
  final Db db;
  final BCryptPasswordEncoder passwords;

  public Bootstrap(Db d, BCryptPasswordEncoder p) {
    db = d;
    passwords = p;
  }

  @Override
  @Transactional
  public void run(ApplicationArguments args) {
    if (!"true".equals(System.getenv("DRAMA_LOCAL_MODE")))
      throw new IllegalStateException(
          "This build is local-only. Production MFA and deployment hardening are required.");
    Map<String, List<String>> roles =
        Map.of(
            "editor",
            List.of("task:read", "task:write", "catalog:read", "catalog:write", "media:upload", "media:read", "media:write", "media:delete", "app-package:read", "app-package:write", "commerce:read", "commerce:write"),
            "reviewer",
            List.of("task:read", "task:review", "account:manage", "catalog:read", "moderation:review", "media:read", "app-package:read", "app-package:review", "app-package:offline", "commerce:read"),
            "operator",
            List.of(
                "catalog:read",
                "catalog:publish",
                "catalog:offline",
                "analytics:read",
                "campaign:write",
                "task:read",
                "support:handle",
                "system:audit",
                "system:rbac",
                "media:read",
                "media:retry", "app-package:read", "commerce:read"));
    for (var e : roles.entrySet()) {
      db.update("INSERT IGNORE INTO admin_role(code,name) VALUES(?,?)", e.getKey(), e.getKey());
      long rid = db.number(db.one("SELECT id FROM admin_role WHERE code=?", e.getKey()), "id");
      for (String p : e.getValue()) {
        db.update("INSERT IGNORE INTO admin_permission(code,name) VALUES(?,?)", p, p);
        db.update(
            "INSERT IGNORE INTO admin_role_permission(role_id,permission_id) SELECT ?,id FROM"
                + " admin_permission WHERE code=?",
            rid,
            p);
      }
      String password = System.getenv("DRAMA_" + e.getKey().toUpperCase(Locale.ROOT) + "_PASSWORD");
      if (!db.exists("SELECT id FROM admin_user WHERE username=?", e.getKey())) {
        if (password == null || password.length() < 16)
          throw new IllegalStateException("Missing local administrator password");
        long aid =
            db.id(
                "INSERT INTO admin_user(username,password_hash,must_change_password) VALUES(?,?,0)",
                e.getKey(),
                passwords.encode(password));
        db.update("INSERT INTO admin_user_role(admin_id,role_id) VALUES(?,?)", aid, rid);
      }
    }
    String[][] cats = {
      {"fantasy", "奇幻脑洞"}, {"city", "都市逆袭"}, {"romance", "甜宠言情"}, {"mystery", "悬疑探案"}
    };
    for (var cat : cats)
      db.update("INSERT IGNORE INTO category(code,name) VALUES(?,?)", cat[0], cat[1]);
  }
}
