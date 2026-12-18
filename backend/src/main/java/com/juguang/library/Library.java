package com.juguang.library;

import static com.juguang.common.Db.map;
import static com.juguang.common.Failure.check;

import com.juguang.catalog.*;
import com.juguang.common.*;
import com.juguang.media.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Library {
  final Db db;
  final Media media;
  final Catalog catalog;

  final com.juguang.commerce.EngagementTasks tasks;

  public Library(Db d, Media m, Catalog c, com.juguang.commerce.EngagementTasks tasks) {
    this.tasks = tasks;
    db = d;
    media = m;
    catalog = c;
  }

  @Transactional
  public Object progress(long uid, long sid, long epoch, long seq, long position) {
    var u = db.one("SELECT * FROM app_user WHERE id=? FOR UPDATE", uid);
    var s = db.one("SELECT * FROM play_session WHERE id=? FOR UPDATE", sid);
    media.authorizeSession(sid, uid, null);
    check(
        db.number(u, "history_epoch") == epoch && db.number(s, "history_epoch") == epoch,
        409,
        "HISTORY_EPOCH_MISMATCH",
        "历史已清空，请重新进入播放器");
    if (com.juguang.commerce.Commerce.flag(s.get("history_excluded")))
      return map("accepted", false, "resumePositionMs", 0);
    var e = media.playable(db.number(s, "episode_id"));
    check(
        seq > 0 && position >= 0 && position <= db.number(e, "duration_ms"),
        400,
        "INVALID_ARGUMENT",
        "进度超出有效范围");
    if (seq <= db.number(s, "last_seq"))
      return map("accepted", false, "resumePositionMs", s.get("last_position_ms"));
    db.update(
        "UPDATE play_session SET last_seq=?,last_position_ms=?,task_position_ms=? WHERE id=?", seq, position, position, sid);
    var old =
        db.list(
            "SELECT * FROM watch_progress WHERE user_id=? AND drama_id=? FOR UPDATE",
            uid,
            s.get("drama_id"));
    if (!old.isEmpty() && db.number(old.getFirst(), "play_session_id") > sid)
      return map("accepted", false, "resumePositionMs", old.getFirst().get("position_ms"));
    db.update(
        "INSERT INTO"
            + " watch_progress(user_id,drama_id,episode_no,play_session_id,history_epoch,last_seq,position_ms,max_observed_position_ms)"
            + " VALUES(?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE"
            + " max_observed_position_ms=IF(episode_no=VALUES(episode_no),GREATEST(max_observed_position_ms,VALUES(max_observed_position_ms)),VALUES(max_observed_position_ms)),episode_no=VALUES(episode_no),play_session_id=VALUES(play_session_id),history_epoch=VALUES(history_epoch),last_seq=VALUES(last_seq),position_ms=VALUES(position_ms),updated_at=UTC_TIMESTAMP(3)",
        uid,
        s.get("drama_id"),
        s.get("episode_no"),
        sid,
        epoch,
        seq,
        position,
        position);
    tasks.recordViewing(uid, s, e, position);
    return map("accepted", true, "resumePositionMs", position);
  }

  @Transactional
  public Object clear(long uid) {
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE", uid);
    db.update("UPDATE app_user SET history_epoch=history_epoch+1 WHERE id=?", uid);
    db.update("DELETE FROM watch_progress WHERE user_id=?", uid);
    return map(
        "historyEpoch",
        db.one("SELECT history_epoch FROM app_user WHERE id=?", uid)
            .get("history_epoch")
            .toString());
  }

  @Transactional
  public void removeRecent(long uid, long dramaId) {
    // Use the same lock order as progress and session creation. Outstanding writes
    // from this title's old sessions must not recreate a removed record.
    db.one("SELECT id FROM app_user WHERE id=? FOR UPDATE", uid);
    db.update(
        "UPDATE play_session SET history_excluded=TRUE WHERE user_id=? AND drama_id=? AND"
            + " expires_at>UTC_TIMESTAMP(3)",
        uid,
        dramaId);
    db.update("DELETE FROM watch_progress WHERE user_id=? AND drama_id=?", uid, dramaId);
  }

  @Transactional(readOnly = true)
  public Object shelf(long uid, boolean history, AdminPage.Query page) {
    String from =
        history
            ? Catalog.PROGRESS_FROM
            : """
            FROM favorite f JOIN drama d ON f.drama_id=d.id
            JOIN content_revision r ON r.id=d.live_revision_id WHERE f.user_id=? AND
            """
                + Catalog.VISIBLE;
    String select =
        "SELECT "
            + Catalog.cardColumns()
            + (history ? ", " + Catalog.PROGRESS_COLUMNS : " ")
            + from
            + (history
                ? " ORDER BY w.updated_at DESC,w.id DESC"
                : " ORDER BY f.created_at DESC,f.id DESC");
    Object result =
        AdminPage.query(
            db,
            page,
            select,
            "SELECT COUNT(*) n " + from,
            50,
            rows ->
                rows.stream()
                    .map(
                        row -> {
                          if (!history) return catalog.card(row);
                          var item = Catalog.resume(row);
                          item.put("drama", catalog.card(row));
                          item.put(
                              "updatedAt",
                              ((java.sql.Timestamp) row.get("updated_at")).toInstant().toString());
                          return item;
                        })
                    .toList(),
            uid);
    return result instanceof List<?>
        ? map("items", result, "hasMore", false, "nextCursor", null)
        : result;
  }

  @Transactional
  public Object deletion(long uid, String reason) {
    db.one("SELECT id FROM app_user WHERE id=? AND status='ACTIVE' FOR UPDATE", uid);
    check(
        !db.exists(
            "SELECT id FROM deletion_request WHERE user_id=? AND status NOT IN"
                + " ('COMPLETED','REJECTED')",
            uid),
        409,
        "REQUEST_EXISTS",
        "已提交注销申请");
    long id = db.id("INSERT INTO deletion_request(user_id,reason) VALUES(?,?)", uid, reason);
    db.update("UPDATE app_user SET status='DELETION_PENDING',version=version+1 WHERE id=? AND status='ACTIVE'", uid);
    db.update("UPDATE app_session SET revoked_at=UTC_TIMESTAMP(3) WHERE user_id=?", uid);
    return map("id", "" + id, "status", "REQUESTED");
  }
}
