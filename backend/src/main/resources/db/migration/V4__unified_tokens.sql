CREATE TABLE session_refresh_token (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 realm VARCHAR(8) NOT NULL,
 session_id BIGINT UNSIGNED NOT NULL,
 token_hash BINARY(32) NOT NULL UNIQUE,
 expires_at DATETIME(3) NOT NULL,
 used_at DATETIME(3) NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 KEY ix_refresh_session(realm,session_id)
) ENGINE=InnoDB;
UPDATE admin_session SET revoked_at=UTC_TIMESTAMP(3) WHERE revoked_at IS NULL;
UPDATE app_session SET revoked_at=UTC_TIMESTAMP(3) WHERE revoked_at IS NULL;
UPDATE refresh_token SET revoked_at=UTC_TIMESTAMP(3) WHERE revoked_at IS NULL;
