ALTER TABLE app_user
  ADD COLUMN admin_note VARCHAR(300) NULL,
  ADD COLUMN vip_until DATETIME(3) NULL,
  ADD KEY ix_app_user_status (status,id);

ALTER TABLE credit_ledger
  ADD COLUMN operator_id BIGINT UNSIGNED NULL,
  ADD COLUMN adjustment_note VARCHAR(300) NULL,
  ADD FOREIGN KEY (operator_id) REFERENCES admin_user(id);

INSERT IGNORE INTO admin_permission(code,name) VALUES ('account:manage','管理 App 用户账户');
INSERT IGNORE INTO admin_role_permission(role_id,permission_id)
 SELECT r.id,p.id FROM admin_role r CROSS JOIN admin_permission p
 WHERE r.code='reviewer' AND p.code='account:manage';
