package com.juguang.commerce;

import static com.juguang.commerce.EngagementTasks.*;
import static com.juguang.common.Api.ok;
import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.Auth;
import com.juguang.catalog.Catalog;
import com.juguang.common.*;
import com.juguang.media.Media;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.file.Files;
import java.sql.Timestamp;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;

@RestController
public class TaskController {
  final Db db;
  final Auth auth;
  final Catalog catalog;
  final Media media;
  final EngagementTasks tasks;

  public TaskController(Db db, Auth auth, Catalog catalog, Media media, EngagementTasks tasks) {
    this.db = db;
    this.auth = auth;
    this.catalog = catalog;
    this.media = media;
    this.tasks = tasks;
  }

  public record Edit(
      String title,
      String type,
      Long iconId,
      Instant startsAt,
      Instant endsAt,
      Rules rules,
      Long expectedVersion) {}

  public record Decision(long expectedVersion, String note) {}

  private Map<String, Object> adminView(Map<String, Object> t) {
    var out = tasks.summary(t);
    out.putAll(
        map(
            "status",
            t.get("status"),
            "version",
            t.get("version"),
            "iconId",
            Objects.toString(t.get("icon_id"), null),
            "note",
            t.get("review_note"),
            "creatorId",
            t.get("created_by").toString(),
            "participants",
            t.get("participants")));
    return out;
  }

  @GetMapping("/admin/v1/tasks")
  Object list(@ModelAttribute AdminPage.Query paging, HttpServletRequest req) {
    auth.admin(req, "task:read");
    return ok(
        AdminPage.query(
            db,
            paging,
            "SELECT t.*,(SELECT COUNT(*) FROM task_member m WHERE m.task_id=t.id)"
                + " participants FROM engagement_task t ORDER BY t.id DESC",
            "SELECT COUNT(*) n FROM engagement_task",
            100,
            rows -> rows.stream().map(this::adminView).toList()));
  }

  @PostMapping("/admin/v1/tasks")
  @Transactional
  Object create(@RequestBody Edit edit, HttpServletRequest req) {
    return save(null, edit, req);
  }

  @PatchMapping("/admin/v1/tasks/{id}")
  @Transactional
  Object edit(@PathVariable long id, @RequestBody Edit edit, HttpServletRequest req) {
    return save(id, edit, req);
  }

  private Object save(Long id, Edit x, HttpServletRequest req) {
    long actor = auth.admin(req, "task:write");
    String kind = x.type == null ? "CHECKIN" : x.type;
    var start = (x.startsAt == null ? Instant.now() : x.startsAt).truncatedTo(ChronoUnit.MILLIS);
    var end =
        (x.endsAt == null ? start.atZone(ZONE).plusMonths(1).toInstant() : x.endsAt)
            .truncatedTo(ChronoUnit.MILLIS);
    check(
        x.title != null
            && !x.title.isBlank()
            && x.title.length() <= 80
            && Set.of("CHECKIN", "VIDEO").contains(kind)
            && end.isAfter(start)
            && end.isAfter(Instant.now()),
        400,
        "INVALID_TASK",
        "请填写任务名称、类型及有效起止时间");
    Rules rules =
        x.rules == null ? new Rules(7, 1, 10, false, 0, 0, 0, 100, 0, List.of()) : x.rules;
    rules.validate(kind);
    if (kind.equals("CHECKIN"))
      check(
          ChronoUnit.DAYS.between(
                      start.atZone(ZONE).toLocalDate(),
                      end.minusMillis(1).atZone(ZONE).toLocalDate())
                  + 1
              >= rules.days(),
          400,
          "INVALID_TASK_PERIOD",
          "有效期不足以完成所需的签到次数");
    if (x.iconId != null)
      db.one(
          "SELECT id FROM media_asset WHERE id=? AND deleted_at IS NULL AND status='READY' AND"
              + " kind='AD_IMAGE' AND mime_type IN ('image/png','image/gif','image/jpeg') FOR"
              + " UPDATE",
          x.iconId);
    if (id == null)
      id =
          db.id(
              "INSERT INTO engagement_task(title,kind,icon_id,starts_at,ends_at,rules,created_by)"
                  + " VALUES(?,?,?,?,?,?,?)",
              x.title.strip(),
              kind,
              x.iconId,
              Timestamp.from(start),
              Timestamp.from(end),
              db.json(rules),
              actor);
    else
      check(
          db.update(
                  "UPDATE engagement_task SET"
                      + " title=?,kind=?,icon_id=?,starts_at=?,ends_at=?,rules=?,version=version+1,status='DRAFT',review_note=NULL,created_by=?"
                      + " WHERE id=? AND status IN ('DRAFT','REJECTED') AND version=?",
                  x.title.strip(),
                  kind,
                  x.iconId,
                  Timestamp.from(start),
                  Timestamp.from(end),
                  db.json(rules),
                  actor,
                  id,
                  x.expectedVersion)
              == 1,
          409,
          "TASK_CONFLICT",
          "任务已更新或已提交，无法编辑");
    catalog.audit(actor, "task.save", "engagement_task", id, map("type", kind));
    return ok(map("id", id.toString()));
  }

  @PostMapping("/admin/v1/tasks/{id}/{action:submit|approve|reject|offline}")
  @Transactional(isolation = Isolation.READ_COMMITTED)
  Object decide(
      @PathVariable long id,
      @PathVariable String action,
      @RequestBody Decision x,
      HttpServletRequest req) {
    boolean submit = action.equals("submit");
    long actor = auth.admin(req, submit ? "task:write" : "task:review");
    var t = db.one("SELECT * FROM engagement_task WHERE id=? FOR UPDATE", id);
    String expected = submit ? "DRAFT" : action.equals("offline") ? "PUBLISHED" : "SUBMITTED";
    check(
        expected.equals(t.get("status")) && db.number(t, "version") == x.expectedVersion,
        409,
        "TASK_CONFLICT",
        "任务已更新，请刷新后再操作");
    if (!submit) check(db.number(t, "created_by") != actor, 403, "SELF_REVIEW", "不能审核自己编辑的任务");
    String note = Objects.toString(x.note, "").strip();
    check(
        note.length() <= 300 && (!action.equals("reject") || !note.isBlank()),
        400,
        "INVALID_NOTE",
        "驳回时请填写原因，最多 300 字");
    if (!action.equals("reject"))
      check(
          ((Timestamp) t.get("ends_at")).toInstant().isAfter(Instant.now()),
          409,
          "TASK_EXPIRED",
          "任务已结束");
    if (action.equals("approve")) {
      // One mutex per type. READ_COMMITTED sees approvals that committed while waiting.
      db.one("SELECT kind FROM task_type_lock WHERE kind=? FOR UPDATE", t.get("kind"));
      check(
          !db.exists(
              "SELECT id FROM engagement_task WHERE kind=? AND status='PUBLISHED' AND starts_at<?"
                  + " AND ends_at>?",
              t.get("kind"),
              t.get("ends_at"),
              t.get("starts_at")),
          409,
          "TASK_OVERLAP",
          "同类型已有时间重叠的上架任务，请调整有效期");
    }
    String status =
        switch (action) {
          case "submit" -> "SUBMITTED";
          case "approve" -> "PUBLISHED";
          case "offline" -> "OFFLINE";
          default -> "REJECTED";
        };
    db.update(
        "UPDATE engagement_task SET"
            + " status=?,version=version+1,reviewed_by=?,review_note=?,published_at=IF(?,UTC_TIMESTAMP(3),published_at)"
            + " WHERE id=?",
        status,
        submit ? null : actor,
        note,
        action.equals("approve"),
        id);
    catalog.audit(
        actor, "task." + action, "engagement_task", id, map("status", status, "note", note));
    return ok(map("status", status));
  }

  @GetMapping("/api/v1/tasks")
  Object active(HttpServletRequest req) {
    long uid = auth.user(req, false);
    return ok(
        db.list("SELECT * FROM engagement_task WHERE " + LIVE + " ORDER BY kind,id").stream()
            .map(t -> tasks.view(t, uid, false))
            .toList());
  }

  @GetMapping("/api/v1/me/tasks/history")
  Object history(@ModelAttribute AdminPage.Query paging, HttpServletRequest req) {
    long uid = auth.user(req, true);
    String from = " FROM task_member m JOIN engagement_task t ON t.id=m.task_id WHERE m.user_id=?";
    return ok(
        AdminPage.query(
            db,
            paging,
            "SELECT t.*" + from + " ORDER BY m.joined_at DESC,t.id DESC",
            "SELECT COUNT(*) n" + from,
            100,
            rows -> rows.stream().map(t -> tasks.view(t, uid, false)).toList(),
            uid));
  }

  @GetMapping("/api/v1/tasks/{id}")
  Object detail(@PathVariable long id, HttpServletRequest req) {
    long uid = auth.user(req, false);
    var t =
        db.one(
            "SELECT * FROM engagement_task WHERE id=? AND (("
                + LIVE
                + ") OR EXISTS(SELECT 1 FROM task_member WHERE task_id=? AND user_id=?))",
            id,
            id,
            uid);
    return ok(tasks.view(t, uid, true));
  }

  @PostMapping("/api/v1/me/tasks/checkin")
  @Transactional(isolation = Isolation.READ_COMMITTED)
  Object checkin(HttpServletRequest req) {
    return ok(tasks.checkin(auth.user(req, true)));
  }

  @PostMapping("/api/v1/me/tasks/{id}/claim")
  @Transactional(isolation = Isolation.READ_COMMITTED)
  Object claim(@PathVariable long id, HttpServletRequest req) {
    return ok(tasks.claim(auth.user(req, true), id));
  }

  @GetMapping("/api/v1/tasks/{id}/icon")
  ResponseEntity<?> icon(@PathVariable long id) {
    var row =
        db.one(
            "SELECT m.storage_key,m.mime_type FROM engagement_task t JOIN media_asset m ON"
                + " m.id=t.icon_id WHERE t.id=? AND t.published_at IS NOT NULL AND"
                + " t.starts_at<=UTC_TIMESTAMP(3) AND m.deleted_at IS NULL AND m.status='READY'",
            id);
    var path = media.path(row.get("storage_key").toString());
    check(Files.isRegularFile(path), 404, "NOT_FOUND", "图标不存在");
    return ResponseEntity.ok()
        .header("X-Content-Type-Options", "nosniff")
        .contentType(MediaType.parseMediaType(row.get("mime_type").toString()))
        .body(new FileSystemResource(path));
  }
}
