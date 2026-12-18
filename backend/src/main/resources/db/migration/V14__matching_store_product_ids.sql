-- Align only unused default rows. Never reinterpret locked mappings or history.
UPDATE store_product AS p
JOIN (
  SELECT 'vip_monthly' AS code, 0 AS credits, 'id1' AS sku
  UNION ALL SELECT 'credits_100', 100, 'id2'
  UNION ALL SELECT 'credits_300', 300, 'id3'
  UNION ALL SELECT 'credits_500', 500, 'id4'
  UNION ALL SELECT 'credits_1000', 1000, 'id5'
) AS seed ON p.code = seed.code AND p.credits = seed.credits
LEFT JOIN store_product AS a ON a.apple_product_id = seed.sku AND a.id <> p.id
LEFT JOIN store_product AS g ON g.google_product_id = seed.sku AND g.id <> p.id
LEFT JOIN store_purchase AS paid ON paid.product_id = p.id
SET p.apple_product_id = seed.sku, p.google_product_id = seed.sku,
    p.version = p.version + 1
WHERE p.enabled = FALSE AND p.mapping_locked = FALSE AND paid.id IS NULL
  AND a.id IS NULL AND g.id IS NULL
  AND ((p.kind = 'SUBSCRIPTION' AND p.google_base_plan_id = 'monthly' AND seed.credits = 0)
    OR (p.kind = 'CREDITS' AND seed.credits > 0))
  AND (p.apple_product_id = seed.sku OR (p.apple_product_id IS NULL AND seed.credits >= 300))
  AND (p.google_product_id IS NULL OR (seed.credits <= 100 AND p.google_product_id = seed.code));
