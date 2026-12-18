-- Order subscription renewals by the purchase time signed/returned by the store,
-- not by callback arrival time. A prior grace-period transaction must not revive a refunded renewal.
ALTER TABLE store_purchase ADD COLUMN purchased_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 ADD KEY ix_subscription_order(platform,original_key,purchased_at);
