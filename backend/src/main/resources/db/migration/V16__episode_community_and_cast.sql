CREATE TABLE episode_message (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  episode_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('COMMENT','DANMAKU') NOT NULL, body VARCHAR(500) NOT NULL,
  position_ms BIGINT UNSIGNED NULL, spoiler BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('PENDING','VISIBLE','HIDDEN','DELETED') NOT NULL DEFAULT 'PENDING',
  featured BOOLEAN NOT NULL DEFAULT FALSE, version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_message_list (episode_id,kind,status,id),
  KEY ix_message_time (episode_id,kind,status,position_ms),
  KEY ix_message_review (status,id), KEY ix_message_user(user_id,id),
  FOREIGN KEY (episode_id) REFERENCES episode(id), FOREIGN KEY (user_id) REFERENCES app_user(id)
);
CREATE TABLE message_like (
  message_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY(message_id,user_id), FOREIGN KEY(message_id) REFERENCES episode_message(id),
  FOREIGN KEY(user_id) REFERENCES app_user(id)
);
CREATE TABLE message_block (
  user_id BIGINT UNSIGNED NOT NULL, blocked_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY(user_id,blocked_id), FOREIGN KEY(user_id) REFERENCES app_user(id),
  FOREIGN KEY(blocked_id) REFERENCES app_user(id)
);
CREATE TABLE message_flag (
  message_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY(message_id,user_id), FOREIGN KEY(message_id) REFERENCES episode_message(id),
  FOREIGN KEY(user_id) REFERENCES app_user(id)
);
CREATE TABLE tv_cast (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL, session_id BIGINT UNSIGNED NOT NULL,
  login_id BIGINT UNSIGNED NOT NULL,
  code_hash BINARY(32) NULL UNIQUE, receiver_hash BINARY(32) NULL UNIQUE,
  expires_at DATETIME(3) NOT NULL, last_seen DATETIME(3) NULL,
  position_ms BIGINT UNSIGNED NOT NULL, target_ms BIGINT UNSIGNED NOT NULL,
  paused BOOLEAN NOT NULL DEFAULT FALSE, revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
  KEY ix_cast_expiry (expires_at), KEY ix_cast_owner(user_id,id),
  FOREIGN KEY(user_id) REFERENCES app_user(id), FOREIGN KEY(session_id) REFERENCES play_session(id),
  FOREIGN KEY(login_id) REFERENCES app_session(id)
);
