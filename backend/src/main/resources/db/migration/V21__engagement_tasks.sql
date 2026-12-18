CREATE TABLE task_type_lock (kind VARCHAR(16) PRIMARY KEY);
INSERT INTO task_type_lock VALUES ('CHECKIN'), ('VIDEO');

CREATE TABLE engagement_task (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
 title VARCHAR(80) NOT NULL, kind VARCHAR(16) NOT NULL, icon_id BIGINT UNSIGNED NULL,
 starts_at DATETIME(3) NOT NULL, ends_at DATETIME(3) NOT NULL,
 rules JSON NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
 version BIGINT UNSIGNED NOT NULL DEFAULT 1,
 created_by BIGINT UNSIGNED NOT NULL, reviewed_by BIGINT UNSIGNED NULL,
 review_note VARCHAR(300) NULL, published_at DATETIME(3) NULL,
 ranked_at DATETIME(3) NULL, settled_at DATETIME(3) NULL,
 KEY ix_task_live(kind,status,ends_at,starts_at),
 FOREIGN KEY (icon_id) REFERENCES media_asset(id),
 FOREIGN KEY (created_by) REFERENCES admin_user(id),
 FOREIGN KEY (reviewed_by) REFERENCES admin_user(id),
 FOREIGN KEY (kind) REFERENCES task_type_lock(kind),
 CHECK (starts_at<ends_at)
);
CREATE TABLE task_member (
 task_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL,
 joined_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 days_done INT NOT NULL DEFAULT 0, last_day DATE NULL,
 categories INT NOT NULL DEFAULT 0, episodes INT NOT NULL DEFAULT 0,
 watch_ms BIGINT NOT NULL DEFAULT 0, score INT NOT NULL DEFAULT 0,
 score_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 completed_at DATETIME(3) NULL, awarded_at DATETIME(3) NULL,
 final_rank BIGINT NULL, reward INT NOT NULL DEFAULT 0,
 PRIMARY KEY(task_id,user_id), KEY ix_member_user(user_id,joined_at),
 KEY ix_task_rank(task_id,score DESC,score_at,user_id),
 KEY ix_task_due(task_id,awarded_at,user_id),
 FOREIGN KEY(task_id) REFERENCES engagement_task(id), FOREIGN KEY(user_id) REFERENCES app_user(id)
);
CREATE TABLE task_attendance (
 task_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL, sign_day DATE NOT NULL,
 PRIMARY KEY(task_id,user_id,sign_day),
 FOREIGN KEY(task_id,user_id) REFERENCES task_member(task_id,user_id)
);
CREATE TABLE task_view_item (
 task_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL, item_key VARCHAR(80) NOT NULL,
 PRIMARY KEY(task_id,user_id,item_key),
 FOREIGN KEY(task_id,user_id) REFERENCES task_member(task_id,user_id)
);
ALTER TABLE play_session ADD COLUMN task_position_ms BIGINT UNSIGNED NOT NULL DEFAULT 0;
UPDATE play_session SET task_position_ms=last_position_ms WHERE last_seq>0;

INSERT IGNORE INTO admin_permission(code,name) VALUES
 ('task:read','查看用户任务'),('task:write','编辑用户任务'),('task:review','审核及上架用户任务');
INSERT IGNORE INTO admin_role_permission(role_id,permission_id)
 SELECT r.id,p.id FROM admin_role r CROSS JOIN admin_permission p
 WHERE (r.code IN ('editor','reviewer','operator') AND p.code='task:read')
 OR (r.code='editor' AND p.code='task:write') OR (r.code='reviewer' AND p.code='task:review');
