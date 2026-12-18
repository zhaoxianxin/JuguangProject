package com.juguang.catalog;

import com.juguang.auth.*;
import com.juguang.common.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class PublicationScheduler {
  final Catalog catalog;
  final Db db;
  final Auth auth;

  public PublicationScheduler(Catalog c, Db d, Auth a) {
    catalog = c;
    db = d;
    auth = a;
  }

  @Scheduled(fixedDelay = 3000)
  public void publishDue() {
    for (var row :
        db.list(
            "SELECT id,scheduled_revision_id,scheduled_by,version FROM drama WHERE"
                + " deleted_at IS NULL AND scheduled_revision_id IS NOT NULL AND scheduled_publish_at<=UTC_TIMESTAMP(3)"
                + " LIMIT 20")) {
      long id = db.number(row, "id");
      try {
        long aid = db.number(row, "scheduled_by");
        Failure.check(
            auth.permissions(aid).contains("catalog:publish")
                && db.exists("SELECT id FROM admin_user WHERE id=? AND status='ACTIVE'", aid),
            403,
            "PERMISSION_DENIED",
            "定时发布账号已无权限");
        catalog.publish(
            id, db.number(row, "scheduled_revision_id"), db.number(row, "version"), aid);
      } catch (Failure error) {
        db.update(
            "UPDATE drama SET"
                + " scheduled_revision_id=NULL,scheduled_publish_at=NULL,scheduled_by=NULL,status=IF(status='SCHEDULED','OFFLINE',status),version=version+1"
                + " WHERE id=? AND version=?",
            id,
            row.get("version"));
        catalog.audit(
            db.number(row, "scheduled_by"),
            "catalog.schedule.failed",
            "drama",
            id,
            Db.map("code", error.code));
      }
    }
  }
}
