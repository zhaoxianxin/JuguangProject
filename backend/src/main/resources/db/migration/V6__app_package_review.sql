CREATE TABLE app_package (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 version_name VARCHAR(64) COLLATE utf8mb4_bin NOT NULL,
 runtime_version VARCHAR(100) COLLATE utf8mb4_bin NOT NULL,
 platform_key VARCHAR(20) COLLATE utf8mb4_bin NOT NULL,
 notes VARCHAR(4000) NOT NULL DEFAULT '',
 archive_key VARCHAR(256) COLLATE utf8mb4_bin NOT NULL,
 archive_sha256 BINARY(32) NOT NULL,
 archive_bytes BIGINT UNSIGNED NOT NULL,
 unpacked_bytes BIGINT UNSIGNED NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
 created_by BIGINT UNSIGNED NOT NULL,
 submitted_by BIGINT UNSIGNED NULL,
 reviewer_id BIGINT UNSIGNED NULL,
 review_note VARCHAR(1000) NOT NULL DEFAULT '',
 version BIGINT UNSIGNED NOT NULL DEFAULT 0,
 submitted_at DATETIME(3) NULL,
 reviewed_at DATETIME(3) NULL,
 published_at DATETIME(3) NULL,
 offline_at DATETIME(3) NULL,
 deleted_at DATETIME(3) NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 FOREIGN KEY(created_by) REFERENCES admin_user(id),
 FOREIGN KEY(submitted_by) REFERENCES admin_user(id),
 FOREIGN KEY(reviewer_id) REFERENCES admin_user(id),
 UNIQUE KEY uk_app_package_version(runtime_version,platform_key,version_name),
 UNIQUE KEY uk_app_package_archive(created_by,archive_sha256),
 KEY ix_app_package_delivery(status,runtime_version,published_at,id),
 CHECK(status IN ('DRAFT','SUBMITTED','REJECTED','PUBLISHED','OFFLINE'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE app_package_platform (
 package_id BIGINT UNSIGNED NOT NULL,
 platform VARCHAR(8) COLLATE utf8mb4_bin NOT NULL,
 update_id CHAR(36) COLLATE utf8mb4_bin NOT NULL,
 descriptor JSON NOT NULL,
 PRIMARY KEY(package_id,platform),
 UNIQUE KEY uk_app_update_uuid(update_id),
 FOREIGN KEY(package_id) REFERENCES app_package(id),
 CHECK(platform IN ('ios','android'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE app_package_asset (
 package_id BIGINT UNSIGNED NOT NULL,
 sha256 BINARY(32) NOT NULL,
 PRIMARY KEY(package_id,sha256),
 KEY ix_app_update_asset(sha256),
 FOREIGN KEY(package_id) REFERENCES app_package(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

