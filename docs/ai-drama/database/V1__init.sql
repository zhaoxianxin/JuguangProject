-- AI drama P0 schema draft; MySQL 8.4; select an empty ai_drama database first.
-- No DROP, seed credentials, CREATE USER, or CREATE DATABASE.
SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- App 用户及历史代次
CREATE TABLE app_user (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  phone_cipher VARBINARY(512) NULL,
  phone_hmac BINARY(32) NULL,
  nickname VARCHAR(64) NOT NULL,
  avatar_asset_id BIGINT UNSIGNED NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  history_epoch BIGINT UNSIGNED NOT NULL DEFAULT 1,
  personalized_recommendations BOOLEAN NOT NULL DEFAULT FALSE,
  optional_analytics BOOLEAN NOT NULL DEFAULT FALSE,
  version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_phone (phone_hmac),
  CHECK (status IN ('ACTIVE','BANNED','DELETION_PENDING','DELETED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='App 用户及历史代次';

-- App 设备会话
CREATE TABLE app_session (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  user_id BIGINT UNSIGNED NOT NULL,
  device_id VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  audience VARCHAR(32) NOT NULL DEFAULT 'app',
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (user_id) REFERENCES app_user(id),
  KEY ix_session_user (user_id, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='App 设备会话';

-- 轮换刷新令牌 仅存哈希
CREATE TABLE refresh_token (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  session_id BIGINT UNSIGNED NOT NULL,
  family_id BINARY(16) NOT NULL,
  token_hash BINARY(32) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  revoked_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (session_id) REFERENCES app_session(id),
  UNIQUE KEY uk_refresh_hash (token_hash),
  KEY ix_refresh_family (family_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='轮换刷新令牌 仅存哈希';

-- 验证码哈希及消费状态
CREATE TABLE sms_challenge (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  phone_hmac BINARY(32) NOT NULL,
  code_hmac BINARY(32) NOT NULL,
  purpose VARCHAR(24) NOT NULL,
  ip_hash BINARY(32) NOT NULL,
  device_hash BINARY(32) NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME(3) NOT NULL,
  consumed_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY ix_sms_phone (phone_hmac, created_at),
  KEY ix_sms_expiry (expires_at),
  CHECK (attempts <= 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='验证码哈希及消费状态';

-- 事务限流计数桶
CREATE TABLE rate_limit_bucket (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  scope_key BINARY(32) NOT NULL,
  window_start DATETIME(3) NOT NULL,
  count_value INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_rate_scope_window (scope_key, window_start),
  KEY ix_rate_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='事务限流计数桶';

-- 后台管理员
CREATE TABLE admin_user (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  username VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  totp_secret_cipher VARBINARY(512) NULL,
  recovery_code_hashes JSON NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uk_admin_username (username),
  CHECK (status IN ('ACTIVE','DISABLED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='后台管理员';

-- 后台角色
CREATE TABLE admin_role (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  code VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
  name VARCHAR(64) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uk_role_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='后台角色';

-- 权限字典
CREATE TABLE admin_permission (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  code VARCHAR(96) COLLATE utf8mb4_bin NOT NULL,
  name VARCHAR(96) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_permission_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='权限字典';

-- 管理员角色关系
CREATE TABLE admin_user_role (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  admin_id BIGINT UNSIGNED NOT NULL,
  role_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_admin_role (admin_id, role_id),
  FOREIGN KEY (admin_id) REFERENCES admin_user(id),
  FOREIGN KEY (role_id) REFERENCES admin_role(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='管理员角色关系';

-- 角色权限关系
CREATE TABLE admin_role_permission (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  role_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_role_permission (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES admin_role(id),
  FOREIGN KEY (permission_id) REFERENCES admin_permission(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='角色权限关系';

-- 后台 Cookie 会话
CREATE TABLE admin_session (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  admin_id BIGINT UNSIGNED NOT NULL,
  token_hash BINARY(32) NOT NULL,
  csrf_hash BINARY(32) NOT NULL,
  mfa_verified_at DATETIME(3) NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (admin_id) REFERENCES admin_user(id),
  UNIQUE KEY uk_admin_session_token (token_hash),
  KEY ix_admin_session_user (admin_id, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='后台 Cookie 会话';

-- 媒体资产及成品索引
CREATE TABLE media_asset (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  kind VARCHAR(24) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  storage_key VARCHAR(512) COLLATE utf8mb4_bin NOT NULL,
  sha256 BINARY(32) NOT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  mime_type VARCHAR(128) NOT NULL,
  duration_ms BIGINT UNSIGNED NULL,
  width_px INT UNSIGNED NULL,
  height_px INT UNSIGNED NULL,
  outputs JSON NULL,
  ai_metadata JSON NULL,
  ai_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_by BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (created_by) REFERENCES admin_user(id),
  CHECK (status IN ('PENDING','PROCESSING','READY','FAILED','QUARANTINED')),
  CHECK (kind IN ('VIDEO','COVER','SUBTITLE','LICENSE','FEEDBACK')),
  KEY ix_asset_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='媒体资产及成品索引';

-- 稳定剧身份与线上修订指针
CREATE TABLE drama (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  title VARCHAR(100) NOT NULL,
  title_norm VARCHAR(200) NOT NULL,
  content_type VARCHAR(24) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  live_revision_id BIGINT UNSIGNED NULL,
  scheduled_revision_id BIGINT UNSIGNED NULL,
  scheduled_publish_at DATETIME(3) NULL,
  scheduled_by BIGINT UNSIGNED NULL,
  delivery_version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  published_at DATETIME(3) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (created_by) REFERENCES admin_user(id),
  FOREIGN KEY (scheduled_by) REFERENCES admin_user(id),
  KEY ix_drama_status_publish (status, published_at, id),
  KEY ix_drama_title (title_norm),
  CHECK (status IN ('DRAFT','SCHEDULED','PUBLISHED','OFFLINE','ARCHIVED')),
  CHECK (content_type IN ('AI_ANIMATION','AI_LIVE_ACTION','HYBRID'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='稳定剧身份与线上修订指针';

-- 审核内容快照 草稿后不可变
CREATE TABLE content_revision (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  drama_id BIGINT UNSIGNED NOT NULL,
  revision_no INT UNSIGNED NOT NULL,
  title VARCHAR(100) NOT NULL,
  description TEXT NOT NULL,
  cover_asset_id BIGINT UNSIGNED NULL,
  license_asset_id BIGINT UNSIGNED NULL,
  license_start DATETIME(3) NOT NULL,
  license_end DATETIME(3) NOT NULL,
  allowed_regions JSON NOT NULL,
  ai_status VARCHAR(24) NOT NULL,
  ai_source JSON NULL,
  ai_disclosure_text VARCHAR(255) NOT NULL,
  content_snapshot JSON NOT NULL,
  serial_status VARCHAR(16) NOT NULL DEFAULT 'ONGOING',
  review_status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (drama_id) REFERENCES drama(id),
  FOREIGN KEY (cover_asset_id) REFERENCES media_asset(id),
  FOREIGN KEY (license_asset_id) REFERENCES media_asset(id),
  FOREIGN KEY (created_by) REFERENCES admin_user(id),
  UNIQUE KEY uk_revision_no (drama_id, revision_no),
  CHECK (license_end > license_start),
  CHECK (ai_status IN ('CONFIRMED','DECLARED','SUSPECTED','NON_AI')),
  CHECK (review_status IN ('DRAFT','SUBMITTED','APPROVED','REJECTED')),
  CHECK (serial_status IN ('ONGOING','COMPLETED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='审核内容快照 草稿后不可变';

-- 修订内剧集
CREATE TABLE episode (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  revision_id BIGINT UNSIGNED NOT NULL,
  episode_no INT UNSIGNED NOT NULL,
  title VARCHAR(100) NOT NULL,
  media_asset_id BIGINT UNSIGNED NULL,
  duration_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  published_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (revision_id) REFERENCES content_revision(id),
  FOREIGN KEY (media_asset_id) REFERENCES media_asset(id),
  UNIQUE KEY uk_revision_episode (revision_id, episode_no),
  CHECK (episode_no > 0),
  CHECK (status IN ('DRAFT','READY','PUBLISHED','OFFLINE'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='修订内剧集';

-- 分类
CREATE TABLE category (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  name VARCHAR(64) NOT NULL,
  code VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uk_category_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='分类';

-- 标签
CREATE TABLE tag (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  name VARCHAR(64) NOT NULL,
  code VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tag_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='标签';

-- 剧的检索分类关系 线上发布时更新
CREATE TABLE drama_category (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  drama_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_drama_category (drama_id, category_id),
  FOREIGN KEY (drama_id) REFERENCES drama(id),
  FOREIGN KEY (category_id) REFERENCES category(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='剧的检索分类关系 线上发布时更新';

-- 剧的检索分类关系 线上发布时更新
CREATE TABLE drama_tag (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  drama_id BIGINT UNSIGNED NOT NULL,
  tag_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_drama_tag (drama_id, tag_id),
  FOREIGN KEY (drama_id) REFERENCES drama(id),
  FOREIGN KEY (tag_id) REFERENCES tag(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='剧的检索分类关系 线上发布时更新';

-- 标题别名
CREATE TABLE drama_alias (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  drama_id BIGINT UNSIGNED NOT NULL,
  alias_norm VARCHAR(200) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_drama_alias (drama_id, alias_norm),
  KEY ix_alias_prefix (alias_norm),
  FOREIGN KEY (drama_id) REFERENCES drama(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='标题别名';

-- 分片上传会话
CREATE TABLE upload_session (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  admin_id BIGINT UNSIGNED NOT NULL,
  original_filename VARCHAR(255) NOT NULL,
  purpose VARCHAR(24) NOT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL,
  expected_sha256 BINARY(32) NOT NULL,
  chunk_bytes INT UNSIGNED NOT NULL DEFAULT 8388608,
  total_parts INT UNSIGNED NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'UPLOADING',
  temp_storage_key VARCHAR(512) COLLATE utf8mb4_bin NOT NULL,
  asset_id BIGINT UNSIGNED NULL,
  expires_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (admin_id) REFERENCES admin_user(id),
  FOREIGN KEY (asset_id) REFERENCES media_asset(id),
  KEY ix_upload_expiry (status, expires_at),
  CHECK (size_bytes > 0 AND size_bytes <= 2147483648),
  CHECK (chunk_bytes > 0 AND total_parts > 0),
  CHECK (status IN ('UPLOADING','VERIFYING','ACCEPTED','REJECTED','EXPIRED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='分片上传会话';

-- 上传分片
CREATE TABLE upload_part (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  upload_id BIGINT UNSIGNED NOT NULL,
  part_no INT UNSIGNED NOT NULL,
  sha256 BINARY(32) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL,
  storage_key VARCHAR(512) COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_upload_part (upload_id, part_no),
  FOREIGN KEY (upload_id) REFERENCES upload_session(id),
  CHECK (part_no > 0 AND size_bytes > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='上传分片';

-- 持久化媒体任务与租约
CREATE TABLE media_task (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  asset_id BIGINT UNSIGNED NOT NULL,
  job_key VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  attempt INT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts INT UNSIGNED NOT NULL DEFAULT 3,
  next_run_at DATETIME(3) NOT NULL,
  lock_owner VARCHAR(128) NULL,
  lease_version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  lease_until DATETIME(3) NULL,
  last_error_code VARCHAR(64) NULL,
  last_error_message VARCHAR(500) NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (asset_id) REFERENCES media_asset(id),
  UNIQUE KEY uk_task_job (job_key),
  KEY ix_task_claim (status, next_run_at, id),
  KEY ix_task_lease (status, lease_until),
  CHECK (status IN ('PENDING','RUNNING','SUCCEEDED','RETRY_WAIT','DEAD','CANCELED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='持久化媒体任务与租约';

-- 不可变审核记录
CREATE TABLE review_record (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  revision_id BIGINT UNSIGNED NOT NULL,
  reviewer_id BIGINT UNSIGNED NOT NULL,
  decision VARCHAR(16) NOT NULL,
  comment_text VARCHAR(2000) NOT NULL,
  reviewed_version BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (revision_id) REFERENCES content_revision(id),
  FOREIGN KEY (reviewer_id) REFERENCES admin_user(id),
  KEY ix_review_revision (revision_id, created_at),
  CHECK (decision IN ('APPROVE','REJECT'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='不可变审核记录';

-- 业务审计 不提供修改删除接口
CREATE TABLE audit_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  actor_id BIGINT UNSIGNED NULL,
  actor_snapshot JSON NOT NULL,
  action VARCHAR(96) COLLATE utf8mb4_bin NOT NULL,
  target_type VARCHAR(64) NOT NULL,
  target_id VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
  revision_id BIGINT UNSIGNED NULL,
  before_data JSON NULL,
  after_data JSON NULL,
  reason VARCHAR(2000) NULL,
  request_id VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  result VARCHAR(24) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_audit_target (target_type, target_id, created_at),
  KEY ix_audit_actor (actor_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='业务审计 不提供修改删除接口';

-- 事务事件
CREATE TABLE outbox_event (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  event_key VARCHAR(160) COLLATE utf8mb4_bin NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  payload JSON NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  next_run_at DATETIME(3) NOT NULL,
  delivered_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_outbox_key (event_key),
  KEY ix_outbox_pending (status, next_run_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='事务事件';

-- 播放授权会话 id 即 sessionOrder
CREATE TABLE play_session (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  user_id BIGINT UNSIGNED NULL,
  app_session_id BIGINT UNSIGNED NULL,
  drama_id BIGINT UNSIGNED NOT NULL,
  episode_id BIGINT UNSIGNED NOT NULL,
  episode_no INT UNSIGNED NOT NULL,
  anonymous_token_hash BINARY(32) NULL,
  device_hash BINARY(32) NOT NULL,
  history_epoch BIGINT UNSIGNED NULL,
  delivery_version BIGINT UNSIGNED NOT NULL,
  last_seq BIGINT UNSIGNED NOT NULL DEFAULT 0,
  last_position_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (user_id) REFERENCES app_user(id),
  FOREIGN KEY (app_session_id) REFERENCES app_session(id),
  FOREIGN KEY (drama_id) REFERENCES drama(id),
  FOREIGN KEY (episode_id) REFERENCES episode(id),
  UNIQUE KEY uk_anonymous_token (anonymous_token_hash),
  KEY ix_play_user (user_id, created_at),
  KEY ix_play_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='播放授权会话 id 即 sessionOrder';

-- 当前续播位置不等同有效观看时长
CREATE TABLE watch_progress (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  user_id BIGINT UNSIGNED NOT NULL,
  drama_id BIGINT UNSIGNED NOT NULL,
  episode_no INT UNSIGNED NOT NULL,
  play_session_id BIGINT UNSIGNED NOT NULL,
  history_epoch BIGINT UNSIGNED NOT NULL,
  last_seq BIGINT UNSIGNED NOT NULL DEFAULT 0,
  position_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  max_observed_position_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  FOREIGN KEY (user_id) REFERENCES app_user(id),
  FOREIGN KEY (drama_id) REFERENCES drama(id),
  FOREIGN KEY (play_session_id) REFERENCES play_session(id),
  UNIQUE KEY uk_progress_user_drama (user_id, drama_id),
  KEY ix_progress_recent (user_id, updated_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='当前续播位置不等同有效观看时长';

-- 追剧
CREATE TABLE favorite (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  user_id BIGINT UNSIGNED NOT NULL,
  drama_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (user_id) REFERENCES app_user(id),
  FOREIGN KEY (drama_id) REFERENCES drama(id),
  UNIQUE KEY uk_favorite (user_id, drama_id),
  KEY ix_favorite_recent (user_id, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='追剧';

-- 短期推荐候选快照
CREATE TABLE feed_session (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  owner_scope BINARY(32) NOT NULL,
  filter_hash BINARY(32) NOT NULL,
  candidates JSON NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_feed_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='短期推荐候选快照';

-- 运营位
CREATE TABLE operation_slot (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  slot_type VARCHAR(24) NOT NULL,
  title VARCHAR(100) NOT NULL,
  drama_id BIGINT UNSIGNED NOT NULL,
  image_asset_id BIGINT UNSIGNED NULL,
  sort_order INT NOT NULL DEFAULT 0,
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (drama_id) REFERENCES drama(id),
  FOREIGN KEY (image_asset_id) REFERENCES media_asset(id),
  FOREIGN KEY (created_by) REFERENCES admin_user(id),
  KEY ix_slot_active (status, slot_type, starts_at),
  CHECK (ends_at > starts_at),
  CHECK (slot_type IN ('BANNER','FEATURED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='运营位';

-- 热词
CREATE TABLE search_hotword (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  word VARCHAR(64) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at DATETIME(3) NOT NULL,
  ends_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_hotword (word),
  CHECK (ends_at > starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='热词';

-- 内容举报
CREATE TABLE report (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  user_id BIGINT UNSIGNED NOT NULL,
  drama_id BIGINT UNSIGNED NOT NULL,
  episode_id BIGINT UNSIGNED NULL,
  reason VARCHAR(64) NOT NULL,
  description VARCHAR(2000) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
  assigned_admin_id BIGINT UNSIGNED NULL,
  resolution VARCHAR(2000) NULL,
  resolved_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (user_id) REFERENCES app_user(id),
  FOREIGN KEY (drama_id) REFERENCES drama(id),
  FOREIGN KEY (episode_id) REFERENCES episode(id),
  FOREIGN KEY (assigned_admin_id) REFERENCES admin_user(id),
  KEY ix_report_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='内容举报';

-- 反馈 附件引用受控资产
CREATE TABLE feedback (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  user_id BIGINT UNSIGNED NULL,
  type VARCHAR(32) NOT NULL,
  description VARCHAR(2000) NOT NULL,
  contact_cipher VARBINARY(512) NULL,
  attachments JSON NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
  assigned_admin_id BIGINT UNSIGNED NULL,
  resolution VARCHAR(2000) NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (user_id) REFERENCES app_user(id),
  FOREIGN KEY (assigned_admin_id) REFERENCES admin_user(id),
  KEY ix_feedback_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='反馈 附件引用受控资产';

-- 注销处理清单
CREATE TABLE deletion_request (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  user_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(1000) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'REQUESTED',
  progress JSON NULL,
  resolved_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (user_id) REFERENCES app_user(id),
  KEY ix_deletion_user_status (user_id, status),
  CHECK (status IN ('REQUESTED','VERIFYING','ERASING','COMPLETED','REJECTED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='注销处理清单';

-- 质量事件不作为资金凭证 不外键耦合归档
CREATE TABLE analytics_event (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  event_id VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
  event_type VARCHAR(48) NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  play_session_id BIGINT UNSIGNED NULL,
  drama_id BIGINT UNSIGNED NULL,
  platform VARCHAR(16) NOT NULL,
  occurred_at DATETIME(3) NOT NULL,
  received_at DATETIME(3) NOT NULL,
  properties JSON NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_event_id (event_id),
  KEY ix_event_time (occurred_at),
  KEY ix_event_drama (drama_id, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='质量事件不作为资金凭证 不外键耦合归档';

-- 按日剧平台汇总 可重建
CREATE TABLE daily_drama_metric (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  metric_date DATE NOT NULL,
  drama_id BIGINT UNSIGNED NOT NULL,
  platform VARCHAR(16) NOT NULL,
  valid_plays BIGINT UNSIGNED NOT NULL DEFAULT 0,
  completed_plays BIGINT UNSIGNED NOT NULL DEFAULT 0,
  watch_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  buffer_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  first_frame_histogram JSON NULL,
  favorites_added BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uk_metric_day (metric_date, drama_id, platform)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='按日剧平台汇总 可重建';

-- 业务请求幂等结果
CREATE TABLE api_idempotency (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  actor_scope VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  route VARCHAR(160) COLLATE utf8mb4_bin NOT NULL,
  idempotency_key VARCHAR(96) COLLATE utf8mb4_bin NOT NULL,
  request_hash BINARY(32) NOT NULL,
  status VARCHAR(24) NOT NULL,
  response_status INT UNSIGNED NULL,
  response_body JSON NULL,
  expires_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_api_key (actor_scope, route, idempotency_key),
  KEY ix_api_key_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='业务请求幂等结果';

ALTER TABLE drama ADD CONSTRAINT fk_drama_live_revision FOREIGN KEY (live_revision_id) REFERENCES content_revision(id), ADD CONSTRAINT fk_drama_scheduled_revision FOREIGN KEY (scheduled_revision_id) REFERENCES content_revision(id);
ALTER TABLE app_user ADD CONSTRAINT fk_user_avatar FOREIGN KEY (avatar_asset_id) REFERENCES media_asset(id);
