package com.juguang.library;

import static com.juguang.common.Api.ok;

import com.juguang.auth.*;
import com.juguang.catalog.*;
import com.juguang.common.*;
import jakarta.servlet.http.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
public class LibraryController {
  final Library library;
  final Auth auth;
  final Db db;
  final Catalog catalog;
  final com.juguang.media.Media media;

  public LibraryController(Library l, Auth a, Db d, Catalog c, com.juguang.media.Media m) {
    library = l;
    auth = a;
    db = d;
    catalog = c;
    media = m;
  }

  public record Progress(
      @Positive long historyEpoch, @Positive long seq, @PositiveOrZero long positionMs) {}

  @PutMapping("/api/v1/play-sessions/{id}/progress")
  Object progress(@PathVariable long id, @Valid @RequestBody Progress p, HttpServletRequest q) {
    return ok(library.progress(auth.user(q, true), id, p.historyEpoch, p.seq, p.positionMs));
  }

  @PutMapping("/api/v1/me/favorites/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void favorite(@PathVariable long id, HttpServletRequest q) {
    long uid = auth.user(q, true);
    catalog.detail(id, uid);
    db.update("INSERT IGNORE INTO favorite(user_id,drama_id) VALUES(?,?)", uid, id);
  }

  @DeleteMapping("/api/v1/me/favorites/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void unfavorite(@PathVariable long id, HttpServletRequest q) {
    db.update("DELETE FROM favorite WHERE user_id=? AND drama_id=?", auth.user(q, true), id);
  }

  @GetMapping("/api/v1/me/favorites")
  Object favorites(@ModelAttribute AdminPage.Query page, HttpServletRequest q) {
    return ok(library.shelf(auth.user(q, true), false, page));
  }

  @GetMapping("/api/v1/me/history")
  Object history(@ModelAttribute AdminPage.Query page, HttpServletRequest q) {
    return ok(library.shelf(auth.user(q, true), true, page));
  }

  @DeleteMapping("/api/v1/me/history/{dramaId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void removeRecent(@PathVariable long dramaId, HttpServletRequest q) {
    library.removeRecent(auth.user(q, true), dramaId);
  }

  @GetMapping("/api/v1/me/feedback")
  Object replies(@ModelAttribute AdminPage.Query page, HttpServletRequest q) {
    long uid = auth.user(q, true);
    return ok(
        AdminPage.query(
            db,
            page,
            "SELECT id,type,description,status,user_reply,created_at FROM feedback WHERE user_id=?"
                + " ORDER BY id DESC",
            "SELECT COUNT(*) n FROM feedback WHERE user_id=?",
            50,
            rows ->
                rows.stream()
                    .map(
                        row ->
                            Db.map(
                                "id",
                                row.get("id").toString(),
                                "type",
                                row.get("type"),
                                "description",
                                row.get("description"),
                                "status",
                                row.get("status"),
                                "reply",
                                row.get("user_reply"),
                                "createdAt",
                                ((java.sql.Timestamp) row.get("created_at"))
                                    .toInstant()
                                    .toString()))
                    .toList(),
            uid));
  }

  @DeleteMapping("/api/v1/me/history")
  Object clear(HttpServletRequest q) {
    return ok(library.clear(auth.user(q, true)));
  }

  public record Reason(@NotBlank @Size(max = 1000) String reason) {}

  @PostMapping("/api/v1/me/deletion-requests")
  Object deletion(@Valid @RequestBody Reason r, HttpServletRequest q) {
    return ok(library.deletion(auth.user(q, true), r.reason));
  }

  public record Report(
      @Positive long dramaId,
      Long episodeId,
      @NotBlank @Size(max = 64) String reason,
      @NotBlank @Size(max = 2000) String description) {}

  @PostMapping("/api/v1/reports")
  Object report(@Valid @RequestBody Report r, HttpServletRequest q) {
    long uid = auth.user(q, true);
    catalog.detail(r.dramaId, uid);
    if (r.episodeId != null)
      Failure.check(
          db.exists(
              "SELECT e.id FROM episode e JOIN content_revision cr ON cr.id=e.revision_id WHERE"
                  + " e.id=? AND cr.drama_id=?",
              r.episodeId,
              r.dramaId),
          400,
          "INVALID_ARGUMENT",
          "集与剧不匹配");
    long id =
        db.id(
            "INSERT INTO report(user_id,drama_id,episode_id,reason,description) VALUES(?,?,?,?,?)",
            uid,
            r.dramaId,
            r.episodeId,
            r.reason,
            r.description);
    return ok(Db.map("id", "" + id, "status", "OPEN"));
  }

  public record Feedback(
      @NotBlank @Size(max = 32) String type, @NotBlank @Size(max = 2000) String description) {}

  @PostMapping("/api/v1/feedback")
  Object feedback(@Valid @RequestBody Feedback f, HttpServletRequest q) {
    long uid = auth.user(q, false);
    long id =
        db.id(
            "INSERT INTO feedback(user_id,type,description) VALUES(?,?,?)",
            uid == 0 ? null : uid,
            f.type,
            f.description);
    return ok(Db.map("id", "" + id, "status", "OPEN"));
  }

  public record Event(
      @NotBlank @Size(max = 64) String eventId,
      @NotBlank String eventType,
      Long playSessionId,
      @NotBlank String platform,
      Map<String, Object> properties) {}

  public record Events(@Size(max = 50) List<@Valid Event> events) {}

  @PostMapping("/api/v1/events/batch")
  Object events(
      @Valid @RequestBody Events batch,
      @RequestHeader(value = "X-Play-Session-Token", required = false) String guest,
      HttpServletRequest q) {
    long uid = auth.user(q, false);
    Failure.check(batch.events != null, 400, "INVALID_ARGUMENT", "缺少事件列表");
    var out = new ArrayList<>();
    for (var e : batch.events) {
      boolean quality =
          List.of("first_frame", "buffer_start", "buffer_end", "play_error", "play_end")
              .contains(e.eventType);
      boolean optional = List.of("impression", "click", "favorite").contains(e.eventType);
      if (!quality && !optional) {
        out.add(Db.map("eventId", e.eventId, "status", "rejected"));
        continue;
      }
      if (optional
          && (uid == 0
              || !Boolean.TRUE.equals(
                  db.one("SELECT optional_analytics FROM app_user WHERE id=?", uid)
                      .get("optional_analytics")))) {
        out.add(Db.map("eventId", e.eventId, "status", "rejected"));
        continue;
      }
      if (quality
          && (e.playSessionId == null
              || !db.exists(
                  "SELECT id FROM play_session WHERE id=? AND ((user_id=? AND ?<>0) OR user_id IS"
                      + " NULL)",
                  e.playSessionId,
                  uid,
                  uid))) {
        out.add(Db.map("eventId", e.eventId, "status", "rejected"));
        continue;
      }
      if (quality) {
        try {
          media.authorizeSession(e.playSessionId, uid, guest);
        } catch (Failure f) {
          out.add(Db.map("eventId", e.eventId, "status", "rejected"));
          continue;
        }
      }
      String props = db.json(e.properties == null ? Map.of() : e.properties);
      Failure.check(props.length() <= 8192, 413, "PAYLOAD_TOO_LARGE", "事件数据过大");
      int n =
          db.update(
              "INSERT IGNORE INTO"
                  + " analytics_event(event_id,event_type,user_id,play_session_id,platform,occurred_at,received_at,properties)"
                  + " VALUES(?,?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3),?)",
              e.eventId,
              e.eventType,
              uid == 0 ? null : uid,
              e.playSessionId,
              e.platform,
              props);
      out.add(Db.map("eventId", e.eventId, "status", n == 1 ? "accepted" : "duplicate"));
    }
    return ok(out);
  }
}
