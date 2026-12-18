package com.juguang.catalog;

import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.auth.*;
import com.juguang.common.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Catalog {
  public final Db db;
  final Crypto crypto;

  public Catalog(Db d, Crypto c) {
    db = d;
    crypto = c;
  }

  public static final String VISIBLE =
      "d.deleted_at IS NULL AND d.status='PUBLISHED' AND r.license_start<=UTC_TIMESTAMP(3) AND"
          + " r.license_end>UTC_TIMESTAMP(3) AND JSON_CONTAINS(r.allowed_regions,JSON_QUOTE('CN'))";

  public Map<String, Object> card(Map<String, Object> x) {
    long id = db.number(x, "id");
    return map(
        "id",
        "" + id,
        "title",
        x.get("title"),
        "description",
        x.get("description"),
        "coverUrl",
        "/api/v1/covers/" + x.get("cover_asset_id"),
        "contentType",
        x.get("content_type"),
        "freeEpisodeCount",
        x.get("free_count"),
        "episodeCount",
        x.get("episode_count"),
        "aiDisclosure",
        map("status", x.get("ai_status"), "text", x.get("ai_disclosure_text")),
        "serialStatus",
        x.get("serial_status"));
  }

  public static final String SELECT =
      "SELECT "
          + cardColumns()
          + " FROM drama d JOIN content_revision r ON r.id=d.live_revision_id ";

  public static String cardColumns() {
    return """
    d.id,r.title,r.description,r.cover_asset_id,r.ai_status,r.ai_disclosure_text,r.serial_status,d.content_type,
    (SELECT COUNT(*) FROM episode e WHERE e.revision_id=r.id AND e.status='PUBLISHED') episode_count,
    (SELECT COUNT(*) FROM episode e WHERE e.revision_id=r.id AND e.status='PUBLISHED' AND e.is_free=1) free_count
    """;
  }

  public Object weeklyFavorites(int limit) {
    check(limit >= 1 && limit <= 50, 400, "INVALID_ARGUMENT", "榜单数量需为 1—50");
    var rows =
        db.list(
            SELECT
                + """
                JOIN (SELECT drama_id,COUNT(*) n FROM favorite
                      WHERE created_at>=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 7 DAY)
                      GROUP BY drama_id) weekly ON weekly.drama_id=d.id WHERE
                """
                + VISIBLE
                + " ORDER BY weekly.n DESC,d.id DESC LIMIT ?",
            limit);
    return map(
        "items", rows.stream().map(this::card).toList(), "hasMore", false, "nextCursor", null);
  }

  public static boolean completed(long duration, long position) {
    // For short clips avoid treating the entire last two seconds as watched.
    return duration > 0 && position >= duration - Math.min(2000, duration / 20);
  }

  public static Map<String, Object> resume(Map<String, Object> row) {
    long duration = ((Number) row.get("duration_ms")).longValue();
    long position = Math.min(duration, ((Number) row.get("position_ms")).longValue());
    boolean complete = completed(duration, position);
    Object next = complete ? row.get("next_episode_id") : null;
    return map(
        "episodeId",
        row.get("episode_id").toString(),
        "episodeNo",
        row.get("episode_no"),
        "durationMs",
        duration,
        "positionMs",
        position,
        "completed",
        complete,
        "playEpisodeId",
        next == null ? row.get("episode_id").toString() : next.toString(),
        "playEpisodeNo",
        next == null ? row.get("episode_no") : row.get("next_episode_no"));
  }

  public static final String PROGRESS_COLUMNS =
      """
      w.episode_no,w.position_ms,w.updated_at,e.id episode_id,e.duration_ms,
      n.id next_episode_id,n.episode_no next_episode_no
      """;
  public static final String PROGRESS_FROM =
      """
      FROM watch_progress w JOIN drama d ON d.id=w.drama_id
      JOIN content_revision r ON r.id=d.live_revision_id
      JOIN episode e ON e.revision_id=r.id AND e.episode_no=w.episode_no AND e.status='PUBLISHED'
      LEFT JOIN episode n ON n.revision_id=r.id AND n.episode_no=(
        SELECT MIN(ne.episode_no) FROM episode ne WHERE ne.revision_id=r.id
          AND ne.status='PUBLISHED' AND ne.episode_no>w.episode_no)
      WHERE w.user_id=? AND
      """
          + VISIBLE;

  public Map<String, Object> listing(String q, Long category, String cursor, int limit) {
    check(limit >= 1 && limit <= 50, 400, "INVALID_ARGUMENT", "每页数量需为 1—50");
    String query = q == null ? "" : q.strip();
    check(query.length() <= 100, 400, "INVALID_ARGUMENT", "搜索关键词过长");
    long before = Long.MAX_VALUE;
    if (cursor != null && !cursor.isBlank()) {
      try {
        String[] t = cursor.split("\\.");
        String raw =
            new String(
                Base64.getUrlDecoder().decode(t[0]), java.nio.charset.StandardCharsets.UTF_8);
        check(t.length == 2 && crypto.matches(raw, t[1]), 400, "INVALID_CURSOR", "分页已失效");
        String[] a = raw.split(":", 3);
        check(
            Long.parseLong(a[1]) > Instant.now().getEpochSecond()
                && a[2].equals(crypto.sign(query + ":" + category)),
            400,
            "INVALID_CURSOR",
            "请重新加载列表");
        before = Long.parseLong(a[0]);
      } catch (Exception e) {
        throw new Failure(400, "INVALID_CURSOR", "请重新加载列表");
      }
    }
    String where = " WHERE " + VISIBLE + " AND d.id<? AND (?='' OR r.title LIKE ? ESCAPE '!')";
    String escaped = query.replace("!", "!!").replace("%", "!%").replace("_", "!_");
    List<Object> args = new ArrayList<>(List.of(before, query, "%" + escaped + "%"));
    if (category != null) {
      where +=
          " AND EXISTS(SELECT 1 FROM drama_category dc WHERE dc.drama_id=d.id AND"
              + " dc.category_id=?)";
      args.add(category);
    }
    args.add(limit + 1);
    var rows = db.list(SELECT + where + " ORDER BY d.id DESC LIMIT ?", args.toArray());
    boolean more = rows.size() > limit;
    if (more) rows = rows.subList(0, limit);
    String next = null;
    if (more) {
      String raw =
          rows.getLast().get("id")
              + ":"
              + (Instant.now().getEpochSecond() + 1800)
              + ":"
              + crypto.sign(query + ":" + category);
      next =
          Base64.getUrlEncoder()
                  .withoutPadding()
                  .encodeToString(raw.getBytes(java.nio.charset.StandardCharsets.UTF_8))
              + "."
              + crypto.sign(raw);
    }
    return map(
        "items", rows.stream().map(this::card).toList(), "nextCursor", next, "hasMore", more);
  }

  public Map<String, Object> detail(long id, long uid) {
    var x = db.one(SELECT + " WHERE d.id=? AND " + VISIBLE, id);
    var progress =
        uid > 0
            ? db.list("SELECT " + PROGRESS_COLUMNS + PROGRESS_FROM + " AND d.id=?", uid, id)
            : List.<Map<String, Object>>of();
    var unlocked =
        uid > 0
            ? db
                .list(
                    "SELECT episode_no FROM episode_unlock WHERE user_id=? AND drama_id=?", uid, id)
                .stream()
                .map(row -> row.get("episode_no"))
                .toList()
            : List.of();
    return map(
        "resume",
        progress.isEmpty() ? null : resume(progress.getFirst()),
        "unlockedEpisodeNos",
        unlocked,
        "card",
        card(x),
        "description",
        x.get("description"),
        "serialStatus",
        x.get("serial_status"),
        "isFavorite",
        uid > 0 && db.exists("SELECT id FROM favorite WHERE user_id=? AND drama_id=?", uid, id));
  }

  public Object episodes(long id) {
    db.one(SELECT + " WHERE d.id=? AND " + VISIBLE, id);
    var items =
        db
            .list(
                "SELECT e.* FROM episode e JOIN drama d ON d.live_revision_id=e.revision_id WHERE"
                    + " d.id=? AND e.status='PUBLISHED' ORDER BY e.episode_no",
                id)
            .stream()
            .map(
                e ->
                    map(
                        "id",
                        e.get("id").toString(),
                        "episodeNo",
                        e.get("episode_no"),
                        "isFree",
                        com.juguang.commerce.Commerce.flag(e.get("is_free")),
                        "creditCost",
                        e.get("credit_cost"),
                        "title",
                        e.get("title"),
                        "durationMs",
                        e.get("duration_ms"),
                        "status",
                        e.get("status")))
            .toList();
    return map("items", items, "hasMore", false, "nextCursor", null);
  }

  public void audit(long admin, String action, String type, long target, Object data) {
    db.update(
        "INSERT INTO"
            + " audit_log(actor_id,actor_snapshot,action,target_type,target_id,after_data,request_id,result)"
            + " VALUES(?,?,?,?,?,?,?,'SUCCESS')",
        admin,
        db.json(map("id", "" + admin)),
        action,
        type,
        "" + target,
        db.json(data),
        UUID.randomUUID().toString());
  }

  public record Draft(
      String title,
      String description,
      String contentType,
      Long coverAssetId,
      Long licenseAssetId,
      Instant licenseStart,
      Instant licenseEnd,
      String aiStatus,
      String aiDisclosureText,
      String serialStatus,
      List<Long> categoryIds) {}

  public void validate(Draft d) {
    check(
        d != null && d.contentType != null && d.aiStatus != null && d.serialStatus != null,
        400,
        "INVALID_ARGUMENT",
        "请补充内容类型、AI 状态与更新状态");
    if (d.categoryIds != null) {
      check(d.categoryIds.size() <= 10, 400, "INVALID_ARGUMENT", "分类最多 10 个");
      for (Long id : d.categoryIds)
        check(
            id != null && db.exists("SELECT id FROM category WHERE id=? AND enabled=1", id),
            400,
            "INVALID_ARGUMENT",
            "分类不存在");
    }
    check(
        d.title != null
            && !d.title.isBlank()
            && d.title.length() <= 100
            && d.description != null
            && d.description.length() <= 2000,
        400,
        "INVALID_ARGUMENT",
        "剧名与简介不符合要求");
    check(
        List.of("AI_ANIMATION", "AI_LIVE_ACTION", "HYBRID").contains(d.contentType),
        400,
        "INVALID_ARGUMENT",
        "请选择内容类型");
    check(
        List.of("CONFIRMED", "DECLARED", "SUSPECTED", "NON_AI").contains(d.aiStatus),
        400,
        "INVALID_ARGUMENT",
        "请选择 AI 标识状态");
    check(
        d.aiDisclosureText != null
            && !d.aiDisclosureText.isBlank()
            && d.aiDisclosureText.length() <= 255
            && d.licenseStart != null
            && d.licenseEnd != null
            && d.licenseEnd.isAfter(d.licenseStart),
        400,
        "INVALID_ARGUMENT",
        "授权日期或标识不正确");
    check(
        List.of("ONGOING", "COMPLETED").contains(d.serialStatus),
        400,
        "INVALID_ARGUMENT",
        "请选择更新状态");
  }

  private void lockDraftAssets(Draft d) {
    if (d.coverAssetId != null)
      db.one(
          "SELECT id FROM media_asset WHERE id=? AND kind='COVER' AND status='READY' AND deleted_at"
              + " IS NULL FOR UPDATE",
          d.coverAssetId);
    if (d.licenseAssetId != null)
      db.one(
          "SELECT id FROM media_asset WHERE id=? AND kind='LICENSE' AND status='READY' AND"
              + " deleted_at IS NULL FOR UPDATE",
          d.licenseAssetId);
  }

  @Transactional
  public Object create(long admin, Draft d) {
    validate(d);
    lockDraftAssets(d);
    long id =
        db.id(
            "INSERT INTO drama(title,title_norm,content_type,created_by) VALUES(?,?,?,?)",
            d.title,
            d.title.toLowerCase(Locale.ROOT),
            d.contentType,
            admin);
    long rid = insertRevision(id, 1, admin, d);
    audit(admin, "catalog.create", "drama", id, map("revisionId", "" + rid));
    return map("id", "" + id, "revisionId", "" + rid, "version", 0);
  }

  long insertRevision(long id, int no, long admin, Draft d) {
    return db.id(
        "INSERT INTO"
            + " content_revision(drama_id,revision_no,title,description,cover_asset_id,license_asset_id,license_start,license_end,allowed_regions,ai_status,ai_disclosure_text,content_snapshot,serial_status,created_by,content_type,category_ids)"
            + " VALUES(?,?,?,?,?,?,?,?,JSON_ARRAY('CN'),?,?,?, ?,?,?,?)",
        id,
        no,
        d.title,
        d.description,
        d.coverAssetId,
        d.licenseAssetId,
        Timestamp.from(d.licenseStart),
        Timestamp.from(d.licenseEnd),
        d.aiStatus,
        d.aiDisclosureText,
        db.json(d),
        d.serialStatus,
        admin,
        d.contentType,
        db.json(d.categoryIds == null ? List.of() : d.categoryIds));
  }

  List<Long> categoryIds(Map<String, Object> revision) {
    Object value = db.parse(revision.get("category_ids"));
    if (!(value instanceof List<?> list)) return List.of();
    return list.stream().map(x -> ((Number) x).longValue()).toList();
  }

  public Map<String, Object> revision(long rid) {
    var row =
        db.one(
            "SELECT r.* FROM content_revision r JOIN drama d ON d.id=r.drama_id WHERE r.id=? AND"
                + " d.deleted_at IS NULL",
            rid);
    Map<String, Object> out = new LinkedHashMap<>();
    for (var e : row.entrySet()) {
      Object v = e.getValue();
      if (v instanceof Timestamp t) v = t.toInstant().toString();
      if (e.getKey().equals("id") || e.getKey().endsWith("_id"))
        v = v == null ? null : v.toString();
      out.put(e.getKey(), v);
    }
    out.put(
        "episodes",
        db
            .list(
                "SELECT"
                    + " e.id,e.episode_no,e.title,e.media_asset_id,e.duration_ms,e.status,e.is_free,e.credit_cost,m.ai_verified"
                    + " FROM episode e LEFT JOIN media_asset m ON m.id=e.media_asset_id WHERE"
                    + " e.revision_id=? ORDER BY e.episode_no",
                rid)
            .stream()
            .map(
                e ->
                    map(
                        "id",
                        e.get("id").toString(),
                        "episodeNo",
                        e.get("episode_no"),
                        "isFree",
                        com.juguang.commerce.Commerce.flag(e.get("is_free")),
                        "creditCost",
                        e.get("credit_cost"),
                        "title",
                        e.get("title"),
                        "assetId",
                        e.get("media_asset_id") == null ? null : e.get("media_asset_id").toString(),
                        "durationMs",
                        e.get("duration_ms"),
                        "status",
                        e.get("status"),
                        "aiVerified",
                        e.get("ai_verified")))
            .toList());
    return out;
  }

  // All revision mutations lock the parent first, matching deletion and publication order.
  // The identity lookup is read-only; no revision/asset lock is held before the parent lock.
  Map<String, Object> lockRevision(long rid) {
    var identity = db.one("SELECT drama_id FROM content_revision WHERE id=?", rid);
    db.one(
        "SELECT id FROM drama WHERE id=? AND deleted_at IS NULL FOR UPDATE",
        identity.get("drama_id"));
    return db.one("SELECT * FROM content_revision WHERE id=? FOR UPDATE", rid);
  }

  @Transactional
  public Object delete(long id, long version, long admin) {
    var drama = db.one("SELECT * FROM drama WHERE id=? AND deleted_at IS NULL FOR UPDATE", id);
    check(db.number(drama, "version") == version, 409, "REVISION_CONFLICT", "作品已发生变化，请刷新后重试");
    check(
        !"PUBLISHED".equals(drama.get("status")), 409, "CONTENT_NOT_DELETABLE", "已上线的作品不可删除，请先下架");
    db.update(
        "UPDATE drama SET"
            + " deleted_at=UTC_TIMESTAMP(3),status='ARCHIVED',live_revision_id=NULL,scheduled_revision_id=NULL,scheduled_publish_at=NULL,scheduled_by=NULL,version=version+1,delivery_version=delivery_version+1"
            + " WHERE id=?",
        id);
    audit(
        admin,
        "catalog.delete",
        "drama",
        id,
        map(
            "title",
            drama.get("title"),
            "previousStatus",
            drama.get("status"),
            "previousLiveRevisionId",
            drama.get("live_revision_id"),
            "previousScheduledRevisionId",
            drama.get("scheduled_revision_id")));
    return map("id", "" + id, "deleted", true, "version", version + 1);
  }

  @Transactional
  public Object update(long rid, long version, long admin, Draft d) {
    validate(d);
    var x = lockRevision(rid);
    check(
        "DRAFT".equals(x.get("review_status")) && db.number(x, "created_by") == admin,
        403,
        "PERMISSION_DENIED",
        "仅创建者可以编辑草稿");
    check(db.number(x, "version") == version, 409, "REVISION_CONFLICT", "版本已变化，请刷新");
    lockDraftAssets(d);
    db.update(
        "UPDATE content_revision SET"
            + " title=?,description=?,cover_asset_id=?,license_asset_id=?,license_start=?,license_end=?,ai_status=?,ai_disclosure_text=?,serial_status=?,content_snapshot=?,content_type=?,category_ids=?,version=version+1"
            + " WHERE id=?",
        d.title,
        d.description,
        d.coverAssetId,
        d.licenseAssetId,
        Timestamp.from(d.licenseStart),
        Timestamp.from(d.licenseEnd),
        d.aiStatus,
        d.aiDisclosureText,
        d.serialStatus,
        db.json(d),
        d.contentType,
        db.json(d.categoryIds == null ? List.of() : d.categoryIds),
        rid);
    audit(admin, "catalog.update", "revision", rid, map("version", version + 1));
    return revision(rid);
  }

  @Transactional
  public Object cloneRevision(long id, long admin) {
    db.one("SELECT id FROM drama WHERE id=? AND deleted_at IS NULL FOR UPDATE", id);
    var old =
        db.one(
            "SELECT * FROM content_revision WHERE drama_id=? ORDER BY revision_no DESC LIMIT 1",
            id);
    check(!"DRAFT".equals(old.get("review_status")), 409, "DRAFT_EXISTS", "已有草稿，请先处理");
    Draft d =
        new Draft(
            old.get("title").toString(),
            old.get("description").toString(),
            old.get("content_type").toString(),
            ((Number) old.get("cover_asset_id")).longValue(),
            ((Number) old.get("license_asset_id")).longValue(),
            ((Timestamp) old.get("license_start")).toInstant(),
            ((Timestamp) old.get("license_end")).toInstant(),
            old.get("ai_status").toString(),
            old.get("ai_disclosure_text").toString(),
            old.get("serial_status").toString(),
            categoryIds(old));
    long rid = insertRevision(id, ((Number) old.get("revision_no")).intValue() + 1, admin, d);
    db.update(
        "INSERT INTO"
            + " episode(revision_id,episode_no,title,media_asset_id,duration_ms,status,is_free,credit_cost)"
            + " SELECT ?,episode_no,title,media_asset_id,duration_ms,'READY',is_free,credit_cost"
            + " FROM episode WHERE revision_id=?",
        rid,
        old.get("id"));
    audit(admin, "catalog.clone", "revision", rid, map("source", old.get("id").toString()));
    return revision(rid);
  }

  public Object addEpisode(long rid, int no, String title, long asset, long admin) {
    return addEpisode(rid, no, title, asset, admin, null, null);
  }

  @Transactional
  public Object addEpisode(
      long rid, int no, String title, long asset, long admin, Boolean isFree, Integer creditCost) {
    var rev = lockRevision(rid);
    check(
        "DRAFT".equals(rev.get("review_status")) && db.number(rev, "created_by") == admin,
        403,
        "PERMISSION_DENIED",
        "仅能编辑自己的草稿");
    check(
        no > 0 && title != null && !title.isBlank() && title.length() <= 100,
        400,
        "INVALID_ARGUMENT",
        "集序与标题不正确");
    var m =
        db.one(
            "SELECT * FROM media_asset WHERE id=? AND kind='VIDEO' AND status='READY' AND"
                + " deleted_at IS NULL FOR UPDATE",
            asset);
    boolean free = isFree == null ? no == 1 : isFree;
    int cost = price(free, creditCost);
    long id =
        db.id(
            "INSERT INTO"
                + " episode(revision_id,episode_no,title,media_asset_id,duration_ms,status,is_free,credit_cost)"
                + " VALUES(?,?,?,?,?,'READY',?,?)",
            rid,
            no,
            title,
            asset,
            m.get("duration_ms"),
            free,
            cost);
    db.update("UPDATE content_revision SET version=version+1 WHERE id=?", rid);
    audit(admin, "catalog.episode.create", "revision", rid, map("episodeId", "" + id));
    return revision(rid);
  }

  private int price(boolean free, Integer cost) {
    if (free) return 0;
    int value = cost == null ? 10 : cost;
    check(value > 0 && value <= 1000000, 400, "INVALID_EPISODE_PRICE", "收费剧集需设置 1—1000000 积分");
    return value;
  }

  private void checkEpisodeEdit(long rid, long version, long admin) {
    var rev = lockRevision(rid);
    check(
        "DRAFT".equals(rev.get("review_status")) && db.number(rev, "created_by") == admin,
        403,
        "PERMISSION_DENIED",
        "仅能编辑自己的草稿；审核或上线内容请创建新修订");
    check(db.number(rev, "version") == version, 409, "REVISION_CONFLICT", "版本已变化，请刷新后重试");
  }

  @Transactional
  public Object updateEpisode(
      long rid,
      long eid,
      long version,
      int no,
      String title,
      long asset,
      long admin,
      Boolean isFree,
      Integer creditCost) {
    checkEpisodeEdit(rid, version, admin);
    var oldEpisode = db.one("SELECT * FROM episode WHERE id=? AND revision_id=?", eid, rid);
    boolean free =
        isFree == null ? com.juguang.commerce.Commerce.flag(oldEpisode.get("is_free")) : isFree;
    int cost =
        price(
            free,
            creditCost == null ? ((Number) oldEpisode.get("credit_cost")).intValue() : creditCost);
    check(
        no > 0 && title != null && !title.isBlank() && title.length() <= 100,
        400,
        "INVALID_ARGUMENT",
        "集序与标题不正确");
    check(
        !db.exists(
            "SELECT id FROM episode WHERE revision_id=? AND episode_no=? AND id<>?", rid, no, eid),
        409,
        "CONFLICT",
        "集序已存在，请选择未使用的集序");
    var media =
        db.one(
            "SELECT * FROM media_asset WHERE id=? AND kind='VIDEO' AND status='READY' AND"
                + " deleted_at IS NULL FOR UPDATE",
            asset);
    db.update(
        "UPDATE episode SET"
            + " episode_no=?,title=?,media_asset_id=?,duration_ms=?,status='READY',is_free=?,credit_cost=?"
            + " WHERE id=? AND revision_id=?",
        no,
        title,
        asset,
        media.get("duration_ms"),
        free,
        cost,
        eid,
        rid);
    db.update("UPDATE content_revision SET version=version+1 WHERE id=?", rid);
    audit(admin, "catalog.episode.update", "revision", rid, map("episodeId", "" + eid));
    return revision(rid);
  }

  @Transactional
  public Object deleteEpisode(long rid, long eid, long version, long admin) {
    checkEpisodeEdit(rid, version, admin);
    db.one("SELECT id FROM episode WHERE id=? AND revision_id=?", eid, rid);
    db.update("DELETE FROM episode WHERE id=? AND revision_id=?", eid, rid);
    db.update("UPDATE content_revision SET version=version+1 WHERE id=?", rid);
    audit(admin, "catalog.episode.delete", "revision", rid, map("episodeId", "" + eid));
    return revision(rid);
  }

  public void ready(long rid) {
    var r =
        db.one(
            "SELECT r.* FROM content_revision r JOIN drama d ON d.id=r.drama_id WHERE r.id=? AND"
                + " d.deleted_at IS NULL",
            rid);
    check(
        r.get("cover_asset_id") != null && r.get("license_asset_id") != null,
        422,
        "MEDIA_NOT_READY",
        "请补充封面和版权证明");
    check(
        db.exists(
                "SELECT id FROM media_asset WHERE id=? AND kind='COVER' AND status='READY'",
                r.get("cover_asset_id"))
            && db.exists(
                "SELECT id FROM media_asset WHERE id=? AND kind='LICENSE' AND status='READY'",
                r.get("license_asset_id")),
        422,
        "MEDIA_NOT_READY",
        "封面或版权材料不可用");
    var e =
        db.list(
            "SELECT e.*,m.status media_status,m.ai_verified FROM episode e LEFT JOIN media_asset m"
                + " ON m.id=e.media_asset_id WHERE e.revision_id=? ORDER BY e.episode_no",
            rid);
    check(!e.isEmpty(), 422, "MEDIA_NOT_READY", "请先添加至少一集");
    int no = 1;
    for (var x : e) {
      check(
          db.number(x, "episode_no") == no++ && "READY".equals(x.get("media_status")),
          422,
          "MEDIA_NOT_READY",
          "集序必须连续且全部完成转码");
      if (!"NON_AI".equals(r.get("ai_status")))
        check(
            Boolean.TRUE.equals(x.get("ai_verified"))
                || Integer.valueOf(1).equals(x.get("ai_verified")),
            422,
            "AI_LABEL_REQUIRED",
            "第 "
                + x.get("episode_no")
                + " 集的视频素材 #"
                + x.get("media_asset_id")
                + " 尚未完成 AI 标识复核，请由 reviewer 在素材与任务中登记复核证据后重试");
    }
  }

  Object revisionStatus(long rid) {
    var row =
        db.one(
            "SELECT r.review_status,r.version FROM content_revision r JOIN drama d ON"
                + " d.id=r.drama_id WHERE r.id=? AND d.deleted_at IS NULL",
            rid);
    return map(
        "revisionId",
        "" + rid,
        "reviewStatus",
        row.get("review_status"),
        "version",
        row.get("version"));
  }

  @Transactional
  public Object submit(long rid, long version, long admin) {
    var r = lockRevision(rid);
    check(
        db.number(r, "created_by") == admin && "DRAFT".equals(r.get("review_status")),
        403,
        "PERMISSION_DENIED",
        "仅创建者可提交草稿");
    check(db.number(r, "version") == version, 409, "REVISION_CONFLICT", "版本已更新");
    ready(rid);
    db.update(
        "UPDATE content_revision SET review_status='SUBMITTED',version=version+1 WHERE id=?", rid);
    audit(admin, "catalog.submit", "revision", rid, map("version", version + 1));
    return revisionStatus(rid);
  }

  @Transactional
  public Object review(long rid, long version, long admin, String decision, String comment) {
    check(
        decision != null
            && List.of("APPROVE", "REJECT").contains(decision)
            && comment != null
            && !comment.isBlank()
            && comment.length() <= 2000,
        400,
        "INVALID_ARGUMENT",
        "审核意见必填");
    var r = lockRevision(rid);
    check(db.number(r, "created_by") != admin, 403, "SELF_REVIEW_FORBIDDEN", "不能审核自己创建的内容");
    check(
        "SUBMITTED".equals(r.get("review_status")) && db.number(r, "version") == version,
        409,
        "REVISION_CONFLICT",
        "待审版本已变化");
    if (decision.equals("APPROVE")) ready(rid);
    db.update(
        "UPDATE content_revision SET review_status=?,version=version+1 WHERE id=?",
        decision.equals("APPROVE") ? "APPROVED" : "REJECTED",
        rid);
    db.update(
        "INSERT INTO review_record(revision_id,reviewer_id,decision,comment_text,reviewed_version)"
            + " VALUES(?,?,?,?,?)",
        rid,
        admin,
        decision,
        comment,
        version);
    audit(admin, "catalog.review", "revision", rid, map("decision", decision));
    return revisionStatus(rid);
  }

  @Transactional
  public Object publish(long id, long rid, long version, long admin) {
    var d = db.one("SELECT * FROM drama WHERE id=? AND deleted_at IS NULL FOR UPDATE", id);
    var r = db.one("SELECT * FROM content_revision WHERE id=? AND drama_id=? FOR UPDATE", rid, id);
    check(db.number(d, "version") == version, 409, "REVISION_CONFLICT", "线上版本已变化");
    check("APPROVED".equals(r.get("review_status")), 422, "REVIEW_REQUIRED", "必须先审核通过");
    ready(rid);
    check(
        ((Timestamp) r.get("license_start")).toInstant().compareTo(Instant.now()) <= 0
            && ((Timestamp) r.get("license_end")).toInstant().isAfter(Instant.now()),
        422,
        "LICENSE_EXPIRED",
        "当前不在版权授权期内");
    db.update(
        "UPDATE episode SET status='PUBLISHED',published_at=UTC_TIMESTAMP(3) WHERE revision_id=?",
        rid);
    db.update(
        "UPDATE drama SET"
            + " title=?,title_norm=?,content_type=?,live_revision_id=?,scheduled_revision_id=NULL,scheduled_publish_at=NULL,scheduled_by=NULL,status='PUBLISHED',published_at=UTC_TIMESTAMP(3),version=version+1,delivery_version=delivery_version+1"
            + " WHERE id=?",
        r.get("title"),
        r.get("title").toString().toLowerCase(Locale.ROOT),
        r.get("content_type"),
        rid,
        id);
    db.update("DELETE FROM drama_category WHERE drama_id=?", id);
    for (Long category : categoryIds(r))
      db.update("INSERT INTO drama_category(drama_id,category_id) VALUES(?,?)", id, category);
    audit(admin, "catalog.publish", "drama", id, map("revisionId", "" + rid));
    return published(id);
  }

  @Transactional
  public Object schedule(long id, long rid, long version, long admin, Instant at) {
    var d = db.one("SELECT * FROM drama WHERE id=? AND deleted_at IS NULL FOR UPDATE", id);
    var revision = db.one("SELECT * FROM content_revision WHERE id=? AND drama_id=?", rid, id);
    check(db.number(d, "version") == version, 409, "REVISION_CONFLICT", "版本已变化");
    check("APPROVED".equals(revision.get("review_status")), 422, "REVIEW_REQUIRED", "请先完成审核");
    ready(rid);
    check(
        at.isAfter(Instant.now())
            && at.isBefore(((Timestamp) revision.get("license_end")).toInstant())
            && !at.isBefore(((Timestamp) revision.get("license_start")).toInstant()),
        422,
        "INVALID_SCHEDULE",
        "发布时间不在授权期内");
    db.update(
        "UPDATE drama SET"
            + " scheduled_revision_id=?,scheduled_publish_at=?,scheduled_by=?,version=version+1,status=IF(status='PUBLISHED','PUBLISHED','SCHEDULED')"
            + " WHERE id=?",
        rid,
        Timestamp.from(at),
        admin,
        id);
    audit(
        admin,
        "catalog.schedule",
        "drama",
        id,
        map("publishAt", at.toString(), "revisionId", "" + rid));
    var result = published(id);
    result.put("status", "SCHEDULED");
    result.put("scheduledPublishAt", at.toString());
    return result;
  }

  @Transactional
  public Object offline(long id, long version, long admin, String reason) {
    check(
        reason != null && !reason.isBlank() && reason.length() <= 2000,
        400,
        "INVALID_ARGUMENT",
        "请填写下架原因");
    var d = db.one("SELECT * FROM drama WHERE id=? AND deleted_at IS NULL FOR UPDATE", id);
    check(db.number(d, "version") == version, 409, "REVISION_CONFLICT", "版本已变化");
    db.update(
        "UPDATE drama SET"
            + " status='OFFLINE',scheduled_revision_id=NULL,scheduled_publish_at=NULL,scheduled_by=NULL,version=version+1,delivery_version=delivery_version+1"
            + " WHERE id=?",
        id);
    audit(admin, "catalog.offline", "drama", id, map("reason", reason));
    return published(id);
  }

  Map<String, Object> published(long id) {
    var d = db.one("SELECT * FROM drama WHERE id=?", id);
    return map(
        "status",
        d.get("status"),
        "liveRevisionId",
        d.get("live_revision_id") == null ? null : d.get("live_revision_id").toString(),
        "deliveryVersion",
        d.get("delivery_version").toString(),
        "version",
        d.get("version"),
        "scheduledPublishAt",
        null);
  }

  @Transactional(readOnly = true)
  public Object adminList(
      AdminPage.Query paging, String search, String status, String reviewStatus) {
    check(search == null || search.length() <= 100, 400, "INVALID_ARGUMENT", "搜索词不可超过 100 字");
    check(
        status == null
            || List.of("DRAFT", "SCHEDULED", "PUBLISHED", "OFFLINE", "ARCHIVED").contains(status),
        400,
        "INVALID_ARGUMENT",
        "发布状态不合法");
    check(
        reviewStatus == null
            || List.of("DRAFT", "SUBMITTED", "APPROVED", "REJECTED").contains(reviewStatus),
        400,
        "INVALID_ARGUMENT",
        "审核状态不合法");
    String from =
        " FROM drama d JOIN content_revision r ON r.drama_id=d.id WHERE d.deleted_at IS NULL AND"
            + " r.revision_no=(SELECT MAX(x.revision_no) FROM content_revision x WHERE"
            + " x.drama_id=d.id)";
    List<Object> args = new ArrayList<>();
    if (search != null && !search.isBlank()) {
      from += " AND d.title LIKE ? ESCAPE '!'";
      args.add("%" + search.strip().replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%");
    }
    if (status != null) {
      from += " AND d.status=?";
      args.add(status);
    }
    if (reviewStatus != null) {
      from += " AND r.review_status=?";
      args.add(reviewStatus);
    }
    String sql =
        "SELECT d.*,r.id revision_id,r.revision_no,r.review_status,r.version"
            + " revision_version,(SELECT COUNT(*) FROM episode e WHERE e.revision_id=r.id)"
            + " episode_count"
            + from
            + " ORDER BY d.id DESC";
    return AdminPage.query(
        db,
        paging,
        sql,
        "SELECT COUNT(*) n" + from,
        200,
        rows ->
            rows.stream()
                .map(
                    x ->
                        map(
                            "id",
                            x.get("id").toString(),
                            "title",
                            x.get("title"),
                            "status",
                            x.get("status"),
                            "version",
                            x.get("version"),
                            "revisionId",
                            x.get("revision_id").toString(),
                            "reviewStatus",
                            x.get("review_status"),
                            "revisionVersion",
                            x.get("revision_version"),
                            "episodeCount",
                            x.get("episode_count"),
                            "contentType",
                            x.get("content_type")))
                .toList(),
        args.toArray());
  }
}
