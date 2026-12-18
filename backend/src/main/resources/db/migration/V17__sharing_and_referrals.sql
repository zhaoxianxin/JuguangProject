CREATE TABLE invite_profile (
 user_id BIGINT UNSIGNED PRIMARY KEY,
 invite_code CHAR(8) COLLATE ascii_bin NOT NULL UNIQUE,
 FOREIGN KEY (user_id) REFERENCES app_user(id)
);

CREATE TABLE registration_invite (
 new_user_id BIGINT UNSIGNED PRIMARY KEY,
 inviter_id BIGINT UNSIGNED NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 CHECK (new_user_id <> inviter_id),
 KEY ix_inviter (inviter_id, created_at),
 FOREIGN KEY (new_user_id) REFERENCES app_user(id),
 FOREIGN KEY (inviter_id) REFERENCES app_user(id)
);

CREATE TABLE share_attempt (
 id CHAR(36) COLLATE ascii_bin PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL,
 drama_id BIGINT UNSIGNED NULL,
 platform ENUM('IOS','ANDROID') NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 credited_at DATETIME(3) NULL,
 KEY ix_share_attempt_user (user_id,credited_at),
 KEY ix_share_expiry (created_at),
 FOREIGN KEY (user_id) REFERENCES app_user(id)
);
