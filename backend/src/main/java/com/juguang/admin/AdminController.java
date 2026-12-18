package com.juguang.admin;

import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;

import com.juguang.auth.*;
import com.juguang.catalog.*;
import com.juguang.common.*;
import jakarta.servlet.http.*;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
public class AdminController {
  final Db db;
  final Auth auth;
  final Catalog catalog;
  final AccountLifecycle accounts;

  public AdminController(Db d, Auth a, Catalog c, AccountLifecycle accounts) {
    this.accounts = accounts;
    db = d;
    auth = a;
    catalog = c;
  }

  @GetMapping("/admin/v1/metrics")
  Object metrics(HttpServletRequest q) {
    auth.admin(q, "analytics:read");
    return ok(
        map(
            "publishedDramas",
            count("SELECT COUNT(*) n FROM drama WHERE status='PUBLISHED'"),
            "users",
            count("SELECT COUNT(*) n FROM app_user WHERE status='ACTIVE'"),
            "pendingReviews",
            count(
                "SELECT COUNT(*) n FROM content_revision r JOIN drama d ON d.id=r.drama_id WHERE"
                    + " d.deleted_at IS NULL AND r.review_status='SUBMITTED'"),
            "failedTasks",
            count("SELECT COUNT(*) n FROM media_task WHERE status='DEAD'"),
            "playSessions",
            count("SELECT COUNT(*) n FROM play_session"),
            "favorites",
            count("SELECT COUNT(*) n FROM favorite"),
            "quality",
            db.one(
                "SELECT COUNT(IF(event_type='first_frame',1,NULL)) AS"
                    + " samples,ROUND(AVG(IF(event_type='first_frame',CAST(JSON_UNQUOTE(JSON_EXTRACT(properties,'$.elapsedMs'))"
                    + " AS UNSIGNED),NULL))) AS"
                    + " averageFirstFrameMs,COUNT(IF(event_type='play_error',1,NULL)) AS playErrors"
                    + " FROM analytics_event WHERE received_at>=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL"
                    + " 1 DAY)"),
            "openReports",
            count("SELECT COUNT(*) n FROM report WHERE status='OPEN'")));
  }

  long count(String sql) {
    return db.number(db.one(sql), "n");
  }

  Object safe(List<Map<String, Object>> rows) {
    return rows.stream()
        .map(
            x -> {
              Map<String, Object> o = new LinkedHashMap<>();
              for (var e : x.entrySet()) {
                Object v = e.getValue();
                if (v instanceof java.sql.Timestamp t) v = t.toInstant().toString();
                if (e.getKey().equals("id") || e.getKey().endsWith("_id"))
                  v = v == null ? null : v.toString();
                o.put(e.getKey(), v);
              }
              return o;
            })
        .toList();
  }

  @GetMapping("/admin/v1/audit-logs")
  @Transactional(readOnly = true)
  Object audit(@ModelAttribute AdminPage.Query paging, HttpServletRequest q) {
    auth.admin(q, "system:audit");
    return ok(
        AdminPage.query(
            db,
            paging,
            "SELECT id,actor_id,action,target_type,target_id,created_at,result FROM audit_log ORDER"
                + " BY id DESC",
            "SELECT COUNT(*) n FROM audit_log",
            100,
            this::safe));
  }

  @GetMapping("/admin/v1/reports")
  @Transactional(readOnly = true)
  Object reports(@ModelAttribute AdminPage.Query paging, HttpServletRequest q) {
    auth.admin(q, "support:handle");
    return ok(
        AdminPage.query(
            db,
            paging,
            "SELECT id,drama_id,reason,description,status,resolution,created_at FROM report ORDER"
                + " BY id DESC",
            "SELECT COUNT(*) n FROM report",
            100,
            this::safe));
  }

  @GetMapping("/admin/v1/feedback")
  @Transactional(readOnly = true)
  Object feedback(
      @ModelAttribute AdminPage.Query paging,
      @RequestParam(defaultValue = "") String status,
      HttpServletRequest q) {
    auth.admin(q, "support:handle");
    Failure.check(
        Set.of("", "OPEN", "RESOLVED").contains(status), 400, "INVALID_ARGUMENT", "状态不正确");
    String where = " FROM feedback WHERE (?='' OR status=?)";
    return ok(
        AdminPage.query(
            db,
            paging,
            "SELECT id,type,description,status,resolution,user_reply,created_at,IF(user_id IS"
                + " NULL,0,1) AS can_reply"
                + where
                + " ORDER BY id DESC",
            "SELECT COUNT(*) n" + where,
            100,
            this::safe,
            status,
            status));
  }

  public record Resolution(String resolution, Boolean replyToUser) {}

  @PatchMapping({"/admin/v1/reports/{id}", "/admin/v1/feedback/{id}"})
  @Transactional
  Object resolve(@PathVariable long id, @RequestBody Resolution r, HttpServletRequest q) {
    long aid = auth.admin(q, "support:handle");
    Failure.check(
        r.resolution != null && !r.resolution.isBlank() && r.resolution.length() <= 2000,
        400,
        "INVALID_ARGUMENT",
        "请填写处理结果");
    String table = q.getRequestURI().contains("/reports/") ? "report" : "feedback";
    boolean feedback = table.equals("feedback");
    var row = db.one("SELECT status,user_id FROM " + table + " WHERE id=? FOR UPDATE", id);
    Failure.check("OPEN".equals(row.get("status")), 409, "ALREADY_RESOLVED", "该记录已处理，请刷新列表");
    boolean reply = feedback && Boolean.TRUE.equals(r.replyToUser);
    Failure.check(!reply || row.get("user_id") != null, 400, "INVALID_ARGUMENT", "匿名反馈只能内部记录");
    if (feedback)
      db.update(
          "UPDATE feedback SET status='RESOLVED',resolution=?,user_reply=?,assigned_admin_id=?"
              + " WHERE id=?",
          r.resolution.strip(),
          reply ? r.resolution.strip() : null,
          aid,
          id);
    else
      db.update(
          "UPDATE report SET"
              + " status='RESOLVED',resolution=?,assigned_admin_id=?,resolved_at=UTC_TIMESTAMP(3)"
              + " WHERE id=?",
          r.resolution.strip(),
          aid,
          id);
    catalog.audit(aid, "support.resolve", table, id, map("resolution", r.resolution));
    return ok(map("id", "" + id, "status", "RESOLVED"));
  }

  @GetMapping("/admin/v1/roles")
  @Transactional(readOnly = true)
  Object roles(@ModelAttribute AdminPage.Query paging, HttpServletRequest q) {
    auth.admin(q, "system:rbac");
    return ok(
        AdminPage.query(
            db,
            paging,
            "SELECT id,code,name,enabled FROM admin_role ORDER BY id",
            "SELECT COUNT(*) n FROM admin_role",
            0,
            this::safe));
  }

  @GetMapping("/admin/v1/admin-users")
  @Transactional(readOnly = true)
  Object admins(@ModelAttribute AdminPage.Query paging, HttpServletRequest q) {
    auth.admin(q, "system:rbac");
    return ok(
        AdminPage.query(
            db,
            paging,
            "SELECT id,username,status FROM admin_user ORDER BY id",
            "SELECT COUNT(*) n FROM admin_user",
            0,
            this::safe));
  }

  @GetMapping("/admin/v1/deletion-requests")
  @Transactional(readOnly = true)
  Object deletions(@ModelAttribute AdminPage.Query paging, HttpServletRequest q) {
    auth.admin(q, "support:handle");
    return ok(
        AdminPage.query(
            db,
            paging,
            "SELECT id,user_id,reason,status,created_at FROM deletion_request ORDER BY id DESC",
            "SELECT COUNT(*) n FROM deletion_request",
            100,
            this::safe));
  }

  @PatchMapping("/admin/v1/deletion-requests/{id}")
  @Transactional
  Object erase(@PathVariable long id, HttpServletRequest q) {
    long aid = auth.admin(q, "support:handle");
    var r = db.one("SELECT * FROM deletion_request WHERE id=? FOR UPDATE", id);
    long uid = db.number(r, "user_id");
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE", uid);
    Failure.check(!List.of("COMPLETED","REJECTED").contains(r.get("status")),409,"REQUEST_CLOSED","该申请已处理");
    accounts.erase(uid);
    db.update(
        "UPDATE deletion_request SET"
            + " status='COMPLETED',resolved_at=UTC_TIMESTAMP(3),progress=JSON_OBJECT('basicPersonalDataErased',true)"
            + " WHERE id=?",
        id);
    catalog.audit(aid, "support.erase", "user", uid, map("requestId", "" + id));
    return ok(map("id", "" + id, "status", "COMPLETED"));
  }
}
