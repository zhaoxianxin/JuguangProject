-- Replace only the original, unused Apple placeholders. Preserve custom mappings,
-- previously published products, purchases and IDs assigned to other products.
UPDATE store_product AS p
LEFT JOIN store_product AS taken
  ON taken.apple_product_id = CASE p.code WHEN 'vip_monthly' THEN 'id1' ELSE 'id2' END
LEFT JOIN store_purchase AS paid ON paid.product_id = p.id
SET p.apple_product_id = CASE p.code WHEN 'vip_monthly' THEN 'id1' ELSE 'id2' END,
    p.version = p.version + 1
WHERE p.enabled = FALSE AND p.mapping_locked = FALSE
  AND paid.id IS NULL AND taken.id IS NULL
  AND ((p.code = 'vip_monthly' AND p.kind = 'SUBSCRIPTION'
        AND p.apple_product_id = 'com.juguang.drama.app.vip.monthly')
    OR (p.code = 'credits_100' AND p.kind = 'CREDITS' AND p.credits = 100
        AND p.apple_product_id = 'com.juguang.drama.app.credits.100'));
