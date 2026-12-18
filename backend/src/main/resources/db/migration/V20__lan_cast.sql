CREATE TABLE lan_cast (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  login_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  auto_next BOOLEAN NOT NULL DEFAULT TRUE,
  end_reason VARCHAR(32) NULL,
  expires_at DATETIME(3) NOT NULL,
  UNIQUE KEY uk_lan_cast_user(user_id),
  KEY ix_lan_cast_expiry(expires_at),
  FOREIGN KEY(user_id) REFERENCES app_user(id),
  FOREIGN KEY(login_id) REFERENCES app_session(id),
  FOREIGN KEY(session_id) REFERENCES play_session(id)
);
