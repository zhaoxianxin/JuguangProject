-- MySQL assigns names to the original CHECKs; discover the kind constraint rather than relying on its ordinal.
SET @kind_check = (SELECT tc.CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS tc
 JOIN information_schema.CHECK_CONSTRAINTS cc ON cc.CONSTRAINT_SCHEMA=tc.CONSTRAINT_SCHEMA AND cc.CONSTRAINT_NAME=tc.CONSTRAINT_NAME
 WHERE tc.TABLE_SCHEMA=DATABASE() AND tc.TABLE_NAME='media_asset' AND tc.CONSTRAINT_TYPE='CHECK' AND cc.CHECK_CLAUSE LIKE '%kind%' LIMIT 1);
SET @drop_kind_check = CONCAT('ALTER TABLE media_asset DROP CHECK `', @kind_check, '`');
PREPARE drop_kind_stmt FROM @drop_kind_check;
EXECUTE drop_kind_stmt;
DEALLOCATE PREPARE drop_kind_stmt;
ALTER TABLE media_asset ADD CONSTRAINT ck_media_asset_kind CHECK (kind IN ('VIDEO','COVER','SUBTITLE','LICENSE','FEEDBACK','AD_IMAGE'));

CREATE TABLE home_popup (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 title VARCHAR(100) NOT NULL,
 image_asset_id BIGINT UNSIGNED NOT NULL,
 drama_id BIGINT UNSIGNED NULL,
 status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
 frequency VARCHAR(24) NOT NULL DEFAULT 'DAILY',
 sort_order INT NOT NULL DEFAULT 0,
 starts_at DATETIME(3) NOT NULL,
 ends_at DATETIME(3) NOT NULL,
 version BIGINT UNSIGNED NOT NULL DEFAULT 1,
 created_by BIGINT UNSIGNED NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 FOREIGN KEY (image_asset_id) REFERENCES media_asset(id),
 FOREIGN KEY (drama_id) REFERENCES drama(id),
 FOREIGN KEY (created_by) REFERENCES admin_user(id),
 CHECK (status IN ('DRAFT','PUBLISHED','OFFLINE')),
 CHECK (frequency IN ('SESSION','DAILY','ONCE')),
 CHECK (ends_at > starts_at),
 KEY ix_popup_delivery(status,starts_at,ends_at,sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='首页弹框广告，支持 GIF 和静态图片';
