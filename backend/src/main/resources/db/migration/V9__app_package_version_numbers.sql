ALTER TABLE app_package
 ADD COLUMN format_version INT UNSIGNED NOT NULL DEFAULT 1,
 ADD COLUMN schema_version INT UNSIGNED NOT NULL DEFAULT 0,
 DROP INDEX uk_app_package_version,
 ADD UNIQUE KEY uk_app_package_version(runtime_version,platform_key,version_name,format_version),
 ADD CONSTRAINT ck_app_package_build CHECK(format_version BETWEEN 1 AND 2100000000);
