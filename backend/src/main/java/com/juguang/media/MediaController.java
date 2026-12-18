package com.juguang.media;

import static com.juguang.common.Api.ok;

import com.juguang.auth.*;
import com.juguang.catalog.*;
import com.juguang.common.*;
import jakarta.servlet.http.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.core.io.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestController
public class MediaController {
  final Media media;
  final Auth auth;
  final Db db;
  final Idempotency idem;
  final Catalog catalog;

  public MediaController(Media m, Auth a, Db d, Idempotency i, Catalog c) {
    media = m;
    auth = a;
    db = d;
    idem = i;
    catalog = c;
  }

  @PostMapping("/admin/v1/uploads")
  Object create(
      @RequestBody Media.Upload u,
      @RequestHeader("Idempotency-Key") String key,
      HttpServletRequest q) {
    long id = auth.admin(q, "media:upload");
    return ok(
        idem.run(
            "admin:" + id,
            "uploads",
            key,
            u,
            () -> {
              try {
                return media.create(id, u);
              } catch (java.io.IOException e) {
                throw new Failure(503, "STORAGE_UNAVAILABLE", "存储暂不可用");
              }
            }));
  }

  @PutMapping(value = "/admin/v1/uploads/{id}/parts/{no}", consumes = "application/octet-stream")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void part(
      @PathVariable long id,
      @PathVariable int no,
      @RequestHeader("X-Part-SHA256") String sha,
      HttpServletRequest q)
      throws Exception {
    long admin = auth.admin(q, "media:upload");
    Failure.check(q.getContentLengthLong() <= 8388608, 413, "PAYLOAD_TOO_LARGE", "分片不可超过 8 MiB");
    byte[] data = q.getInputStream().readNBytes(8388609);
    Failure.check(data.length <= 8388608, 413, "PAYLOAD_TOO_LARGE", "分片不可超过 8 MiB");
    media.part(id, no, admin, data, sha);
  }

  @PostMapping("/admin/v1/uploads/{id}/complete")
  @ResponseStatus(HttpStatus.ACCEPTED)
  Object complete(
      @PathVariable long id, @RequestHeader("Idempotency-Key") String key, HttpServletRequest q) {
    long uid = auth.admin(q, "media:upload");
    return ok(
        idem.run(
            "admin:" + uid,
            "uploads/" + id + "/complete",
            key,
            Map.of(),
            () -> {
              try {
                return media.complete(id, uid);
              } catch (Failure f) {
                throw f;
              } catch (Exception e) {
                throw new Failure(503, "STORAGE_UNAVAILABLE", "文件处理暂不可用");
              }
            }));
  }

  @GetMapping("/admin/v1/uploads/{id}")
  Object upload(@PathVariable long id, HttpServletRequest q) {
    return ok(media.uploadStatus(id, auth.admin(q, "media:upload")));
  }

  @GetMapping("/admin/v1/media-assets")
  @org.springframework.transaction.annotation.Transactional(readOnly=true)
  Object assets(@ModelAttribute AdminPage.Query paging,HttpServletRequest q) {
    auth.admin(q,"media:read");
    return ok(AdminPage.query(db,paging,"SELECT m.*,(SELECT COUNT(*) FROM episode e WHERE e.media_asset_id=m.id) + (SELECT COUNT(*) FROM content_revision r WHERE r.cover_asset_id=m.id OR r.license_asset_id=m.id) + (SELECT COUNT(*) FROM operation_slot o WHERE o.image_asset_id=m.id) + (SELECT COUNT(*) FROM app_user u WHERE u.avatar_asset_id=m.id) + (SELECT COUNT(*) FROM home_popup p WHERE p.image_asset_id=m.id) + (SELECT COUNT(*) FROM engagement_task t WHERE t.icon_id=m.id) reference_count FROM media_asset m WHERE m.deleted_at IS NULL ORDER BY m.id DESC","SELECT COUNT(*) n FROM media_asset WHERE deleted_at IS NULL",100,rows->rows.stream()
            .map(
                x ->
                    Db.map(
                        "id",
                        x.get("id").toString(),
                        "name", x.get("name"),
                        "originalFilename", x.get("original_filename"),
                        "version", x.get("version"),
                        "referenceCount", x.get("reference_count"),
                        "mimeType", previewMime(x),
                        "kind",
                        x.get("kind"),
                        "status",
                        x.get("status"),
                        "durationMs",
                        x.get("duration_ms"),
                        "sizeBytes",
                        x.get("size_bytes"),
                        "aiVerified",
                        x.get("ai_verified")))
            .toList()));
  }

  public record Rename(String name, long expectedVersion) {}
  public record AssetVersion(long expectedVersion) {}

  @PatchMapping("/admin/v1/media-assets/{id}")
  Object rename(@PathVariable long id, @RequestBody Rename r, HttpServletRequest q) {
    return ok(media.rename(id, r.expectedVersion, r.name, auth.admin(q, "media:write")));
  }

  @DeleteMapping("/admin/v1/media-assets/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable long id, @RequestBody AssetVersion v, HttpServletRequest q) {
    media.delete(id, v.expectedVersion, auth.admin(q, "media:delete"));
  }

  private String previewMime(Map<String, Object> row) {
    String mime = row.get("mime_type").toString();
    if (List.of("image/png", "image/jpeg", "image/gif", "application/pdf", "text/plain").contains(mime)) return mime;
    String filename = row.get("original_filename").toString().toLowerCase(Locale.ROOT);
    if (filename.endsWith(".pdf")) return "application/pdf";
    if (filename.matches(".*\\.(txt|srt|vtt)$")) return "text/plain";
    if (filename.endsWith(".png")) return "image/png";
    if (filename.matches(".*\\.(jpg|jpeg)$")) return "image/jpeg";
    return "application/octet-stream";
  }

  @GetMapping("/admin/v1/media-assets/{id}/preview")
  ResponseEntity<?> assetPreview(@PathVariable long id, HttpServletRequest q) {
    auth.admin(q, "media:read");
    var row = db.one("SELECT * FROM media_asset WHERE id=? AND deleted_at IS NULL AND status='READY'", id);
    String mime = previewMime(row);
    Failure.check(!mime.equals("application/octet-stream"), 415, "PREVIEW_UNSUPPORTED", "此格式暂不支持在线预览，请下载查看");
    return ResponseEntity.ok().header("Cache-Control", "no-store")
        .header("X-Frame-Options", "SAMEORIGIN")
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'self'")
        .header("Content-Disposition", ContentDisposition.inline().filename(row.get("name").toString(), java.nio.charset.StandardCharsets.UTF_8).build().toString())
        .contentType(MediaType.parseMediaType(mime)).body(new FileSystemResource(media.path(row.get("storage_key").toString())));
  }

  @GetMapping("/admin/v1/media-tasks")
  @org.springframework.transaction.annotation.Transactional(readOnly=true)
  Object tasks(@ModelAttribute AdminPage.Query paging,HttpServletRequest q) {
    auth.admin(q,"media:read");
    return ok(AdminPage.query(db,paging,"SELECT id,asset_id,status,attempt,last_error_code,last_error_message FROM media_task ORDER BY id DESC","SELECT COUNT(*) n FROM media_task",100,rows->rows.stream()
            .map(
                x ->
                    Db.map(
                        "id",
                        x.get("id").toString(),
                        "assetId",
                        x.get("asset_id").toString(),
                        "status",
                        x.get("status"),
                        "attempt",
                        x.get("attempt"),
                        "error",
                        x.get("last_error_message")))
            .toList()));
  }

  @PostMapping("/admin/v1/media-tasks/{id}/retry")
  Object retry(@PathVariable long id, HttpServletRequest q) {
    auth.admin(q, "media:retry");
    Failure.check(
        db.update(
                "UPDATE media_task t JOIN media_asset a ON a.id=t.asset_id SET t.status='PENDING',t.attempt=0,t.next_run_at=UTC_TIMESTAMP(3)"
                    + " WHERE t.id=? AND t.status='DEAD' AND a.deleted_at IS NULL",
                id)
            == 1,
        409,
        "TASK_NOT_RETRYABLE",
        "任务不在可重试状态");
    return ok(Map.of("id", "" + id));
  }

  public record Verification(String evidence) {}

  @PostMapping("/admin/v1/media-assets/{id}/verify-ai")
  Object verify(@PathVariable long id, @RequestBody Verification v, HttpServletRequest q) {
    long admin = auth.admin(q, "moderation:review");
    Failure.check(
        v.evidence != null && v.evidence.length() >= 10 && v.evidence.length() <= 2000,
        400,
        "INVALID_ARGUMENT",
        "请填写标识材料复核证据");
    Failure.check(db.update(
        "UPDATE media_asset SET ai_verified=1,ai_metadata=? WHERE id=? AND status='READY' AND deleted_at IS NULL",
        db.json(Map.of("reviewEvidence", v.evidence, "reviewerId", "" + admin)),
        id) == 1, 404, "NOT_FOUND", "素材不存在或尚未就绪");
    catalog.audit(admin, "media.verify_ai", "asset", id, Map.of("evidence", v.evidence));
    return ok(Map.of("id", "" + id));
  }

  @GetMapping("/admin/v1/media-assets/{id}/preview/{file}")
  ResponseEntity<?> preview(@PathVariable long id, @PathVariable String file, HttpServletRequest q)
      throws Exception {
    auth.admin(q, "media:read");
    Failure.check(file.matches("[a-zA-Z0-9_-]+\\.(m3u8|ts)"), 400, "INVALID_ARGUMENT", "资源路径不合法");
    db.one("SELECT id FROM media_asset WHERE id=? AND kind='VIDEO' AND status='READY' AND deleted_at IS NULL", id);
    Path p = media.path("processed/" + id + "/" + file);
    Failure.check(Files.isRegularFile(p), 404, "NOT_FOUND", "素材不存在");
    if (file.endsWith(".m3u8")) {
      StringBuilder content = new StringBuilder();
      for (String line : Files.readAllLines(p)) {
        content
            .append(
                line.startsWith("#") || line.isBlank()
                    ? line
                    : "/admin/v1/media-assets/" + id + "/preview/" + line.strip())
            .append('\n');
      }
      return ResponseEntity.ok()
          .header("Cache-Control", "no-store")
          .contentType(MediaType.parseMediaType("application/vnd.apple.mpegurl"))
          .body(content.toString());
    }
    return ResponseEntity.ok()
        .header("Cache-Control", "no-store")
        .contentType(MediaType.parseMediaType("video/mp2t"))
        .body(new FileSystemResource(p));
  }

  @GetMapping("/admin/v1/media-assets/{id}/file")
  ResponseEntity<?> privateFile(@PathVariable long id, HttpServletRequest q) {
    auth.admin(q, "media:read");
    var row = db.one("SELECT * FROM media_asset WHERE id=? AND deleted_at IS NULL", id);
    return ResponseEntity.ok()
        .header("Cache-Control", "no-store")
        .header("Content-Disposition", ContentDisposition.attachment().filename(row.get("original_filename").toString(), java.nio.charset.StandardCharsets.UTF_8).build().toString())
        .contentType(MediaType.APPLICATION_OCTET_STREAM)
        .body(new FileSystemResource(media.path(row.get("storage_key").toString())));
  }

  public record Play(String deviceId) {}

  @PostMapping("/api/v1/episodes/{id}/play-sessions")
  Object play(
      @PathVariable long id,
      @RequestBody Play p,
      @RequestHeader("Idempotency-Key") String key,
      HttpServletRequest q) {
    Failure.check(
        p.deviceId != null && !p.deviceId.isBlank() && p.deviceId.length() <= 128,
        400,
        "INVALID_ARGUMENT",
        "缺少设备标识");
    long uid = auth.user(q, false);
    return ok(
        idem.run(
            "play:" + uid + (uid == 0 ? ":" + p.deviceId : ""),
            "episode/" + id,
            key,
            p,
            () -> media.play(id, uid, p.deviceId)));
  }

  @PostMapping("/api/v1/play-sessions/{id}/renew")
  Object renew(
      @PathVariable long id,
      @RequestHeader(value = "X-Play-Session-Token", required = false) String guest,
      HttpServletRequest q) {
    return ok(media.renew(id, auth.user(q, false), guest));
  }

  @GetMapping("/media/{sid}/{file}")
  ResponseEntity<?> file(
      @PathVariable long sid,
      @PathVariable String file,
      @RequestParam long expires,
      @RequestParam long version,
      @RequestParam String signature)
      throws Exception {
    Path p = media.protectedPath(sid, file, expires, version, signature);
    if (file.endsWith(".m3u8")) {
      StringBuilder out = new StringBuilder();
      for (String line : Files.readAllLines(p)) {
        if (!line.isBlank() && !line.startsWith("#")) {
          var child = java.net.URI.create(media.url(sid, line.strip(), expires, version));
          out.append(child.getRawPath()).append("?").append(child.getRawQuery());
        } else out.append(line);
        out.append('\n');
      }
      return ResponseEntity.ok()
          .header("Cache-Control", "no-store")
          .contentType(MediaType.parseMediaType("application/vnd.apple.mpegurl"))
          .body(out.toString());
    }
    return ResponseEntity.ok()
        .header("Cache-Control", "private, no-store")
        .contentType(MediaType.parseMediaType(file.endsWith(".ts") ? "video/mp2t" : "video/mp4"))
        .body(new FileSystemResource(p));
  }

  @GetMapping("/api/v1/covers/{id}")
  ResponseEntity<?> cover(@PathVariable long id) {
    var row =
        db.one(
            "SELECT m.* FROM media_asset m JOIN content_revision r ON r.cover_asset_id=m.id JOIN"
                + " drama d ON d.live_revision_id=r.id WHERE m.id=? AND m.kind='COVER' AND"
                + " m.status='READY' AND "
                + Catalog.VISIBLE
                + " LIMIT 1",
            id);
    return ResponseEntity.ok()
        .header("Cache-Control", "public, max-age=60")
        .contentType(MediaType.parseMediaType(row.get("mime_type").toString()))
        .body(new FileSystemResource(media.path(row.get("storage_key").toString())));
  }
}
