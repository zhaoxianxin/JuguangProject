ALTER TABLE media_asset
  ADD COLUMN name VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN original_filename VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN version BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN deleted_at DATETIME(3) NULL;
UPDATE media_asset m LEFT JOIN (
  SELECT asset_id, MIN(original_filename) original_filename FROM upload_session WHERE asset_id IS NOT NULL GROUP BY asset_id
) u ON u.asset_id=m.id
SET m.original_filename=COALESCE(u.original_filename, CONCAT('素材-',m.id)),
    m.name=COALESCE(u.original_filename, CONCAT('素材-',m.id));
