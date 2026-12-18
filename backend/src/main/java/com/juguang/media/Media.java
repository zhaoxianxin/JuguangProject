package com.juguang.media;

import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.*;
import com.juguang.catalog.*;
import com.juguang.common.*;
import java.io.*;
import java.nio.file.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Media {
  public final Path root;
  final Db db;
  final Crypto crypto;
  final Catalog catalog;
  final com.juguang.commerce.Commerce commerce;

  public Media(Db d, Crypto c, Catalog catalog, com.juguang.commerce.Commerce commerce)
      throws IOException {
    this.commerce = commerce;
    db = d;
    crypto = c;
    this.catalog = catalog;
    root =
        Path.of(Objects.requireNonNull(System.getenv("DRAMA_MEDIA_ROOT"), "DRAMA_MEDIA_ROOT"))
            .toAbsolutePath()
            .normalize();
    Files.createDirectories(root);
  }

  public Path path(String key) {
    Path p = root.resolve(key).normalize();
    check(p.startsWith(root) && !Files.isSymbolicLink(p), 403, "PERMISSION_DENIED", "非法资源路径");
    return p;
  }

  public record Upload(String filename, long sizeBytes, String sha256, String purpose) {}

  @Transactional
  public Object create(long admin, Upload u) throws IOException {
    check(
        u.filename != null
            && !u.filename.isBlank()
            && u.filename.length() <= 255
            && u.sizeBytes > 0
            && u.sizeBytes <= 2147483648L
            && u.sha256 != null
            && u.sha256.matches("[a-f0-9]{64}")
            && u.purpose != null
            && List.of("VIDEO", "COVER", "LICENSE", "SUBTITLE", "AD_IMAGE").contains(u.purpose),
        400,
        "INVALID_ARGUMENT",
        "文件信息不合法");
    if (!u.purpose.equals("VIDEO"))
      check(u.sizeBytes <= 10485760, 413, "PAYLOAD_TOO_LARGE", "非视频素材不可超过 10 MiB");
    String key = "uploads/" + UUID.randomUUID();
    Files.createDirectories(path(key));
    int total = (int) ((u.sizeBytes + 8388607) / 8388608);
    long id =
        db.id(
            "INSERT INTO"
                + " upload_session(admin_id,original_filename,purpose,size_bytes,expected_sha256,total_parts,temp_storage_key,expires_at)"
                + " VALUES(?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 DAY))",
            admin,
            u.filename,
            u.purpose,
            u.sizeBytes,
            HexFormat.of().parseHex(u.sha256),
            total,
            key);
    return map(
        "uploadId",
        "" + id,
        "chunkBytes",
        8388608,
        "totalParts",
        total,
        "expiresAt",
        Instant.now().plusSeconds(86400).toString());
  }

  @Transactional
  public void part(long id, int no, long admin, byte[] bytes, String sha) throws IOException {
    var u = db.one("SELECT * FROM upload_session WHERE id=? AND admin_id=? FOR UPDATE", id, admin);
    check(
        "UPLOADING".equals(u.get("status"))
            && ((Timestamp) u.get("expires_at")).toInstant().isAfter(Instant.now()),
        410,
        "UPLOAD_EXPIRED",
        "上传会话已结束");
    check(
        no >= 1 && no <= db.number(u, "total_parts") && bytes.length > 0 && bytes.length <= 8388608,
        400,
        "INVALID_ARGUMENT",
        "分片编号或大小不合法");
    long expected =
        no == db.number(u, "total_parts")
            ? db.number(u, "size_bytes") - (no - 1L) * 8388608
            : 8388608;
    check(
        bytes.length == expected && HexFormat.of().formatHex(crypto.hashBytes(bytes)).equals(sha),
        422,
        "CHECKSUM_MISMATCH",
        "分片校验失败");
    var existing =
        db.list("SELECT sha256 FROM upload_part WHERE upload_id=? AND part_no=?", id, no);
    if (!existing.isEmpty()) {
      check(
          java.security.MessageDigest.isEqual(
              (byte[]) existing.getFirst().get("sha256"), HexFormat.of().parseHex(sha)),
          409,
          "PART_CONFLICT",
          "分片已存在且内容不同");
      return;
    }
    String key = u.get("temp_storage_key") + "/" + no + ".part";
    Path temp = Files.createTempFile(path(u.get("temp_storage_key").toString()), "part-", ".tmp");
    Files.write(temp, bytes);
    Files.move(
        temp, path(key), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    db.update(
        "INSERT INTO upload_part(upload_id,part_no,sha256,size_bytes,storage_key)"
            + " VALUES(?,?,?,?,?)",
        id,
        no,
        HexFormat.of().parseHex(sha),
        bytes.length,
        key);
  }

  @Transactional
  public Object complete(long id, long admin) throws Exception {
    var u = db.one("SELECT * FROM upload_session WHERE id=? AND admin_id=? FOR UPDATE", id, admin);
    if (u.get("asset_id") != null)
      return map(
          "uploadId", "" + id, "status", "ACCEPTED", "assetId", u.get("asset_id").toString());
    check(
        "UPLOADING".equals(u.get("status"))
            && ((Timestamp) u.get("expires_at")).toInstant().isAfter(Instant.now()),
        410,
        "UPLOAD_EXPIRED",
        "上传已失效");
    var chunks = db.list("SELECT * FROM upload_part WHERE upload_id=? ORDER BY part_no", id);
    check(chunks.size() == db.number(u, "total_parts"), 422, "UPLOAD_INCOMPLETE", "存在缺失分片");
    String key = "sources/" + UUID.randomUUID() + ".bin";
    Files.createDirectories(path("sources"));
    var digest = java.security.MessageDigest.getInstance("SHA-256");
    long total = 0;
    try (var out = Files.newOutputStream(path(key))) {
      byte[] b = new byte[65536];
      for (var c : chunks)
        try (var in = Files.newInputStream(path(c.get("storage_key").toString()))) {
          int n;
          while ((n = in.read(b)) != -1) {
            out.write(b, 0, n);
            digest.update(b, 0, n);
            total += n;
          }
        }
    }
    check(
        total == db.number(u, "size_bytes")
            && java.security.MessageDigest.isEqual(
                digest.digest(), (byte[]) u.get("expected_sha256")),
        422,
        "CHECKSUM_MISMATCH",
        "完整文件校验失败");
    String purpose = u.get("purpose").toString();
    boolean video = purpose.equals("VIDEO");
    String mime = "application/octet-stream";
    if (purpose.equals("COVER") || purpose.equals("AD_IMAGE"))
      mime = validateImage(path(key), purpose.equals("AD_IMAGE"));
    if (purpose.equals("LICENSE") || purpose.equals("SUBTITLE")) {
      byte[] header = Files.readAllBytes(path(key));
      if (header.length >= 5
          && new String(header, 0, 5, java.nio.charset.StandardCharsets.US_ASCII).equals("%PDF-"))
        mime = "application/pdf";
      else if (header.length >= 8 && header[0] == (byte) 0x89 && header[1] == 'P')
        mime = "image/png";
      else if (header.length >= 3 && header[0] == (byte) 0xff && header[1] == (byte) 0xd8)
        mime = "image/jpeg";
      else {
        try {
          var text =
              java.nio.charset.StandardCharsets.UTF_8
                  .newDecoder()
                  .decode(java.nio.ByteBuffer.wrap(header))
                  .toString();
          if (text.indexOf('\0') < 0) mime = "text/plain";
        } catch (java.nio.charset.CharacterCodingException ignored) {
        }
      }
    }
    long aid =
        db.id(
            "INSERT INTO"
                + " media_asset(kind,status,storage_key,sha256,size_bytes,mime_type,created_by,name,original_filename)"
                + " VALUES(?,?,?,?,?,?,?,?,?)",
            purpose,
            video ? "PENDING" : "READY",
            key,
            u.get("expected_sha256"),
            total,
            mime,
            admin,
            u.get("original_filename"),
            u.get("original_filename"));
    if (video)
      db.update(
          "INSERT INTO media_task(asset_id,job_key,next_run_at) VALUES(?,?,UTC_TIMESTAMP(3))",
          aid,
          "transcode:" + aid);
    db.update("UPDATE upload_session SET status='ACCEPTED',asset_id=? WHERE id=?", aid, id);
    return map("uploadId", "" + id, "status", "ACCEPTED", "assetId", "" + aid);
  }

  @Transactional
  public Object rename(long id, long version, String name, long admin) {
    check(
        name != null && !name.isBlank() && name.strip().length() <= 255,
        400,
        "INVALID_ARGUMENT",
        "素材名称需为 1—255 个字符");
    var asset =
        db.one("SELECT * FROM media_asset WHERE id=? AND deleted_at IS NULL FOR UPDATE", id);
    check(db.number(asset, "version") == version, 409, "ASSET_CONFLICT", "素材已更新，请刷新后重试");
    db.update("UPDATE media_asset SET name=?,version=version+1 WHERE id=?", name.strip(), id);
    catalog.audit(admin, "media.rename", "asset", id, map("name", name.strip()));
    return map("id", "" + id, "name", name.strip(), "version", version + 1);
  }

  @Transactional
  public void delete(long id, long version, long admin) {
    var asset =
        db.one("SELECT * FROM media_asset WHERE id=? AND deleted_at IS NULL FOR UPDATE", id);
    check(db.number(asset, "version") == version, 409, "ASSET_CONFLICT", "素材已更新，请刷新后重试");
    check(
        !List.of("PENDING", "PROCESSING").contains(asset.get("status"))
            && !db.exists(
                "SELECT id FROM media_task WHERE asset_id=? AND status IN"
                    + " ('PENDING','RUNNING','RETRY_WAIT')",
                id),
        409,
        "ASSET_PROCESSING",
        "素材正在处理，请等待任务结束后删除");
    var episodes =
        db.list(
            "SELECT e.episode_no,r.title,r.revision_no FROM episode e JOIN content_revision r ON"
                + " r.id=e.revision_id WHERE e.media_asset_id=? LIMIT 5",
            id);
    if (!episodes.isEmpty()) {
      var e = episodes.getFirst();
      throw new Failure(
          409,
          "ASSET_IN_USE",
          "无法删除：已关联作品《"
              + e.get("title")
              + "》修订 "
              + e.get("revision_no")
              + " 第 "
              + e.get("episode_no")
              + " 集，请先移除关联；已审核或历史修订引用的素材需保留");
    }
    check(
        !db.exists(
            "SELECT id FROM content_revision WHERE cover_asset_id=? OR license_asset_id=?", id, id),
        409,
        "ASSET_IN_USE",
        "无法删除：素材已关联作品封面或版权材料，请先移除关联；历史修订引用需保留");
    check(!db.exists("SELECT id FROM engagement_task WHERE icon_id=?",id),409,"ASSET_IN_USE","素材已用作任务图标，请保留历史任务素材");
    check(
        !db.exists("SELECT id FROM home_popup WHERE image_asset_id=?", id),
        409,
        "ASSET_IN_USE",
        "无法删除：素材已关联首页广告，请先在运营配置中删除广告或更换素材");
    check(
        !db.exists("SELECT id FROM operation_slot WHERE image_asset_id=?", id)
            && !db.exists("SELECT id FROM app_user WHERE avatar_asset_id=?", id),
        409,
        "ASSET_IN_USE",
        "无法删除：素材已被运营位或头像引用，请先移除关联");
    db.update(
        "UPDATE media_asset SET deleted_at=UTC_TIMESTAMP(3),status='QUARANTINED',version=version+1"
            + " WHERE id=?",
        id);
    catalog.audit(admin, "media.delete", "asset", id, map("name", asset.get("name")));
  }

  static String validateImage(Path path, boolean animated) {
    try (var input = javax.imageio.ImageIO.createImageInputStream(path.toFile())) {
      var readers = javax.imageio.ImageIO.getImageReaders(input);
      check(readers.hasNext(), 422, "INVALID_IMAGE", "图片无法识别，请使用 PNG/JPEG 或广告 GIF");
      var reader = readers.next();
      try {
        reader.setInput(input);
        String format = reader.getFormatName().toLowerCase(Locale.ROOT);
        check(
            List.of("png", "jpeg", "jpg").contains(format) || (animated && format.equals("gif")),
            422,
            "INVALID_IMAGE",
            "封面仅支持 PNG/JPEG，广告另支持 GIF 动图");
        int frames = reader.getNumImages(true);
        check(frames > 0 && frames <= 300, 422, "INVALID_IMAGE", "动图最多支持 300 帧");
        long pixels = 0;
        for (int i = 0; i < frames; i++) {
          int w = reader.getWidth(i), h = reader.getHeight(i);
          check(
              w > 0 && h > 0 && w <= 4096 && h <= 4096, 422, "INVALID_IMAGE", "图片尺寸不可超过 4096×4096");
          pixels += (long) w * h;
          check(pixels <= 80000000, 422, "INVALID_IMAGE", "图片总帧像素过大，请缩小尺寸或减少帧数");
        }
        check(reader.read(0) != null, 422, "INVALID_IMAGE", "图片内容损坏");
        return format.equals("gif")
            ? "image/gif"
            : format.equals("png") ? "image/png" : "image/jpeg";
      } finally {
        reader.dispose();
      }
    } catch (IOException | IllegalArgumentException e) {
      throw new Failure(422, "INVALID_IMAGE", "图片内容损坏或格式不受支持");
    }
  }

  public Object uploadStatus(long id, long admin) {
    var u = db.one("SELECT * FROM upload_session WHERE id=? AND admin_id=?", id, admin);
    return map(
        "uploadId",
        "" + id,
        "status",
        u.get("status"),
        "assetId",
        u.get("asset_id") == null ? null : u.get("asset_id").toString(),
        "parts",
        db.list("SELECT part_no FROM upload_part WHERE upload_id=? ORDER BY part_no", id).stream()
            .map(x -> x.get("part_no"))
            .toList());
  }

  public Map<String, Object> playable(long episode) {
    return db.one(
        "SELECT e.*,d.id"
            + " drama_id,d.delivery_version,r.ai_status,r.ai_disclosure_text,r.category_ids,r.content_type,m.storage_key,m.outputs"
            + " FROM episode e JOIN drama d ON d.live_revision_id=e.revision_id JOIN"
            + " content_revision r ON r.id=e.revision_id JOIN media_asset m ON"
            + " m.id=e.media_asset_id WHERE e.id=? AND e.status='PUBLISHED' AND m.status='READY'"
            + " AND "
            + Catalog.VISIBLE,
        episode);
  }

  @Transactional
  public Object play(long eid, long uid, String device) {
    var e = playable(eid);
    commerce.requireWatch(uid, e);
    Long epoch =
        uid > 0
            ? db.number(
                db.one("SELECT * FROM app_user WHERE id=? FOR UPDATE", uid), "history_epoch")
            : null;
    String guest = uid == 0 ? crypto.token() : null;
    long id =
        db.id(
            "INSERT INTO"
                + " play_session(user_id,drama_id,episode_id,episode_no,anonymous_token_hash,device_hash,history_epoch,delivery_version,expires_at)"
                + " VALUES(?,?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 DAY))",
            uid == 0 ? null : uid,
            e.get("drama_id"),
            eid,
            e.get("episode_no"),
            guest == null ? null : crypto.hash(guest),
            crypto.hash(device),
            epoch,
            e.get("delivery_version"));
    @SuppressWarnings("unchecked")
    var result = (Map<String,Object>) authorization(id, guest);
    if (uid > 0 && db.number(result, "resumePositionMs") > 0)
      db.update("UPDATE play_session SET task_position_ms=? WHERE id=?", result.get("resumePositionMs"), id);
    return result;
  }

  public Map<String, Object> authorizeSession(long sid, long uid, String guest) {
    var s = db.one("SELECT * FROM play_session WHERE id=?", sid);
    boolean own = uid > 0 && s.get("user_id") != null && db.number(s, "user_id") == uid;
    boolean anonymous =
        s.get("user_id") == null
            && guest != null
            && java.security.MessageDigest.isEqual(
                (byte[]) s.get("anonymous_token_hash"), crypto.hash(guest));
    check(own || anonymous, 403, "PERMISSION_DENIED", "无权访问播放会话");
    check(
        s.get("revoked_at") == null
            && ((Timestamp) s.get("expires_at")).toInstant().isAfter(Instant.now()),
        410,
        "SESSION_EXPIRED",
        "播放会话已到期");
    return s;
  }

  public Object renew(long sid, long uid, String guest) {
    authorizeSession(sid, uid, guest);
    return authorization(sid, guest);
  }

  public Object authorization(long sid, String guest) {
    var sess = db.one("SELECT * FROM play_session WHERE id=?", sid);
    var e = playable(db.number(sess, "episode_id"));
    commerce.requireWatch(sess.get("user_id") == null ? 0 : db.number(sess, "user_id"), e);
    check(
        db.number(sess, "delivery_version") == db.number(e, "delivery_version"),
        410,
        "CONTENT_UNAVAILABLE",
        "内容版本已变化，请重新进入");
    long resume = 0;
    if (sess.get("user_id") != null) {
      var rows =
          db.list(
              "SELECT position_ms FROM watch_progress WHERE user_id=? AND drama_id=? AND"
                  + " episode_no=?",
              sess.get("user_id"),
              sess.get("drama_id"),
              sess.get("episode_no"));
      if (!rows.isEmpty()) resume = db.number(rows.getFirst(), "position_ms");
    }
    long duration = db.number(e, "duration_ms");
    if (Catalog.completed(duration, resume)) resume = 0;
    long expiry = Instant.now().getEpochSecond() + 300;
    return map(
        "playSessionId",
        "" + sid,
        "sessionToken",
        guest,
        "sessionOrder",
        "" + sid,
        "historyEpoch",
        sess.get("history_epoch") == null ? null : sess.get("history_epoch").toString(),
        "manifestUrl",
        url(sid, "index.m3u8", expiry, db.number(e, "delivery_version")),
        "expiresAt",
        Instant.ofEpochSecond(expiry).toString(),
        "deliveryVersion",
        e.get("delivery_version").toString(),
        "resumePositionMs",
        resume,
        "aiDisclosure",
        map("status", e.get("ai_status"), "text", e.get("ai_disclosure_text")));
  }

  public String url(long sid, String file, long expiry, long version) {
    String base = System.getenv().getOrDefault("DRAMA_PUBLIC_URL", "http://127.0.0.1:8080");
    String payload = sid + ":" + file + ":" + expiry + ":" + version;
    return base
        + "/media/"
        + sid
        + "/"
        + file
        + "?expires="
        + expiry
        + "&version="
        + version
        + "&signature="
        + crypto.sign(payload);
  }

  public Path protectedPath(long sid, String file, long expiry, long version, String signature) {
    check(
        file.matches("[a-zA-Z0-9_-]+\\.(m3u8|ts|mp4|vtt)")
            && expiry > Instant.now().getEpochSecond()
            && expiry <= Instant.now().getEpochSecond() + 310
            && crypto.matches(sid + ":" + file + ":" + expiry + ":" + version, signature),
        403,
        "MEDIA_TOKEN_INVALID",
        "播放链接已失效");
    var sess =
        db.one(
            "SELECT * FROM play_session WHERE id=? AND revoked_at IS NULL AND"
                + " expires_at>UTC_TIMESTAMP(3)",
            sid);
    var e = playable(db.number(sess, "episode_id"));
    commerce.requireWatch(sess.get("user_id") == null ? 0 : db.number(sess, "user_id"), e);
    check(
        db.number(e, "delivery_version") == version
            && db.number(sess, "delivery_version") == version,
        410,
        "CONTENT_UNAVAILABLE",
        "内容已下架或更新");
    if (sess.get("user_id") != null)
      check(
          db.exists("SELECT id FROM app_user WHERE id=? AND status='ACTIVE'", sess.get("user_id")),
          403,
          "ACCOUNT_DISABLED",
          "账号暂不可用");
    String output = "processed/" + e.get("media_asset_id") + "/" + file;
    Path path = path(output);
    check(Files.isRegularFile(path), 404, "NOT_FOUND", "媒体文件不存在");
    return path;
  }
}
