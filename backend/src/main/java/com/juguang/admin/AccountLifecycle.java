package com.juguang.admin;

import com.juguang.common.Db;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(propagation = Propagation.MANDATORY)
public class AccountLifecycle {
  private final Db db;

  public AccountLifecycle(Db db) {
    this.db = db;
  }

  public void revoke(long uid) {
    db.update(
        "UPDATE app_session SET revoked_at=UTC_TIMESTAMP(3) WHERE user_id=? AND revoked_at IS NULL",
        uid);
    db.update(
        "UPDATE play_session SET revoked_at=UTC_TIMESTAMP(3) WHERE user_id=? AND revoked_at IS"
            + " NULL",
        uid);
    db.update("DELETE FROM tv_cast WHERE user_id=?", uid);
  }

  // Call only with the app_user row locked. Keep the accounting and purchase trail.
  public void erase(long uid) {
    revoke(uid);
    db.update("DELETE FROM external_identity WHERE user_id=?", uid);
    db.update("DELETE FROM invite_profile WHERE user_id=?", uid);
    db.update("DELETE FROM share_attempt WHERE user_id=? AND credited_at IS NULL", uid);
    db.update("DELETE FROM message_block WHERE user_id=? OR blocked_id=?", uid, uid);
    db.update("DELETE FROM message_like WHERE user_id=?", uid);
    db.update("DELETE FROM message_flag WHERE user_id=?", uid);
    db.update(
        "UPDATE episode_message SET status='DELETED',body='',featured=0,version=version+1 WHERE"
            + " user_id=?",
        uid);
    db.update("DELETE FROM task_attendance WHERE user_id=?", uid);
    db.update("DELETE FROM task_view_item WHERE user_id=?", uid);
    db.update("DELETE FROM task_member WHERE user_id=?", uid);
    db.update("DELETE FROM favorite WHERE user_id=?", uid);
    db.update("DELETE FROM watch_progress WHERE user_id=?", uid);
    db.update(
        "UPDATE app_user SET"
            + " admin_note=NULL,vip_until=NULL,avatar_asset_id=NULL,version=version+1,phone_cipher=NULL,phone_hmac=NULL,nickname='已注销用户',status='DELETED',personalized_recommendations=0,optional_analytics=0,history_epoch=history_epoch+1"
            + " WHERE id=?",
        uid);
    db.update("UPDATE analytics_event SET user_id=NULL WHERE user_id=?", uid);
    db.update("UPDATE feedback SET contact_cipher=NULL WHERE user_id=?", uid);
  }
}
