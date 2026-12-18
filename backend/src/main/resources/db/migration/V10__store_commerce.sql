ALTER TABLE episode ADD COLUMN is_free BOOLEAN NOT NULL DEFAULT FALSE,
 ADD COLUMN credit_cost INT UNSIGNED NOT NULL DEFAULT 10;
UPDATE episode SET is_free=(episode_no=1), credit_cost=IF(episode_no=1,0,10);
CREATE TABLE external_identity (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, provider VARCHAR(16) NOT NULL,
 subject VARCHAR(255) COLLATE utf8mb4_bin NOT NULL, user_id BIGINT UNSIGNED NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uk_identity(provider,subject), FOREIGN KEY(user_id) REFERENCES app_user(id)
);
CREATE TABLE identity_challenge (
 id CHAR(36) COLLATE ascii_bin PRIMARY KEY, nonce_hash CHAR(64) NOT NULL,
 expires_at DATETIME(3) NOT NULL, consumed_at DATETIME(3) NULL
);
CREATE TABLE commerce_account (
 user_id BIGINT UNSIGNED PRIMARY KEY, account_token CHAR(36) COLLATE ascii_bin NOT NULL,
 balance BIGINT NOT NULL DEFAULT 0, welcome_granted BOOLEAN NOT NULL DEFAULT FALSE,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uk_commerce_token(account_token), FOREIGN KEY(user_id) REFERENCES app_user(id)
);
-- Existing accounts are not new registrations. Do not silently grant a retroactive bonus.
INSERT INTO commerce_account(user_id,account_token,welcome_granted) SELECT id,UUID(),TRUE FROM app_user;
CREATE TABLE credit_ledger (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, user_id BIGINT UNSIGNED NOT NULL,
 delta BIGINT NOT NULL, balance_after BIGINT NOT NULL, reason VARCHAR(32) NOT NULL,
 reference_key VARCHAR(180) COLLATE ascii_bin NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uk_credit_reference(user_id,reference_key), KEY ix_credit_user(user_id,id),
 FOREIGN KEY(user_id) REFERENCES app_user(id)
);
CREATE TABLE store_product (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, code VARCHAR(64) COLLATE ascii_bin NOT NULL,
 name VARCHAR(100) NOT NULL, kind VARCHAR(16) NOT NULL,
 price_usd DECIMAL(10,2) NOT NULL, credits INT UNSIGNED NOT NULL DEFAULT 0,
 apple_product_id VARCHAR(180) COLLATE ascii_bin NULL,
 google_product_id VARCHAR(180) COLLATE ascii_bin NULL,
 google_base_plan_id VARCHAR(100) COLLATE ascii_bin NULL,
 enabled BOOLEAN NOT NULL DEFAULT FALSE, mapping_locked BOOLEAN NOT NULL DEFAULT FALSE, version BIGINT NOT NULL DEFAULT 0,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 UNIQUE KEY uk_store_code(code), UNIQUE KEY uk_apple_sku(apple_product_id),
 UNIQUE KEY uk_google_sku(google_product_id),
 CHECK(kind IN ('SUBSCRIPTION','CREDITS')), CHECK(price_usd>0),
 CHECK((kind='SUBSCRIPTION' AND credits=0) OR (kind='CREDITS' AND credits>0))
);
INSERT INTO store_product(code,name,kind,price_usd,credits,apple_product_id,google_product_id,google_base_plan_id) VALUES
 ('vip_monthly','剧光月度会员','SUBSCRIPTION',9.90,0,'com.juguang.drama.app.vip.monthly','vip_monthly','monthly'),
 ('credits_100','100 积分','CREDITS',1.00,100,'com.juguang.drama.app.credits.100','credits_100',NULL);
CREATE TABLE store_purchase (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, user_id BIGINT UNSIGNED NOT NULL,
 product_id BIGINT UNSIGNED NOT NULL, platform VARCHAR(8) NOT NULL,
 transaction_key CHAR(64) COLLATE ascii_bin NOT NULL,
 transaction_id VARCHAR(255) COLLATE ascii_bin NOT NULL,
 original_key CHAR(64) COLLATE ascii_bin NOT NULL,
 original_transaction_id VARCHAR(255) COLLATE ascii_bin NOT NULL,
 proof_cipher MEDIUMBLOB NOT NULL, credits_granted BIGINT NOT NULL DEFAULT 0,
 expires_at DATETIME(3) NULL, revoked BOOLEAN NOT NULL DEFAULT FALSE,
 completed BOOLEAN NOT NULL DEFAULT FALSE, environment VARCHAR(20) NOT NULL,
 verified_at DATETIME(3) NOT NULL, next_sync_at DATETIME(3) NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uk_purchase(platform,transaction_key), KEY ix_purchase_original(platform,original_key),
 KEY ix_purchase_user(user_id,expires_at), KEY ix_purchase_sync(next_sync_at),
 FOREIGN KEY(user_id) REFERENCES app_user(id), FOREIGN KEY(product_id) REFERENCES store_product(id)
);
CREATE TABLE episode_unlock (
 id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, user_id BIGINT UNSIGNED NOT NULL,
 drama_id BIGINT UNSIGNED NOT NULL, episode_no INT UNSIGNED NOT NULL, credits_paid INT UNSIGNED NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uk_episode_unlock(user_id,drama_id,episode_no),
 FOREIGN KEY(user_id) REFERENCES app_user(id), FOREIGN KEY(drama_id) REFERENCES drama(id)
);
CREATE TABLE store_notification (
 platform VARCHAR(8) NOT NULL, event_id VARCHAR(180) COLLATE ascii_bin NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY(platform,event_id)
);
INSERT IGNORE INTO admin_permission(code,name) VALUES ('commerce:read','查看商品与交易'),('commerce:write','管理商店商品');
INSERT IGNORE INTO admin_role_permission(role_id,permission_id)
 SELECT r.id,p.id FROM admin_role r CROSS JOIN admin_permission p
 WHERE (r.code IN ('editor','reviewer','operator') AND p.code='commerce:read')
 OR (r.code='editor' AND p.code='commerce:write');
