-- Preserve reviewed genre/type metadata per revision, then publish atomically.
ALTER TABLE content_revision ADD COLUMN content_type VARCHAR(24) NULL, ADD COLUMN category_ids JSON NULL;
UPDATE content_revision r JOIN drama d ON d.id=r.drama_id SET r.content_type=d.content_type,r.category_ids=JSON_ARRAY();
ALTER TABLE content_revision MODIFY COLUMN content_type VARCHAR(24) NOT NULL, MODIFY COLUMN category_ids JSON NOT NULL;
