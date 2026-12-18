-- Drafts only. Each store must assign a distinct consumable product before activation.
INSERT INTO store_product(code,name,kind,price_usd,credits)
SELECT tiers.code, CONCAT(tiers.amount, ' 积分'), 'CREDITS', tiers.amount / 100, tiers.amount
FROM (
  SELECT 'credits_300' AS code, 300 AS amount
  UNION ALL SELECT 'credits_500', 500
  UNION ALL SELECT 'credits_1000', 1000
) AS tiers
WHERE NOT EXISTS (SELECT 1 FROM store_product p WHERE p.code = tiers.code
                    OR (p.kind = 'CREDITS' AND p.credits = tiers.amount))
ORDER BY tiers.amount;
