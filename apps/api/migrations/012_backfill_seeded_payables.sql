-- Migration 012: Backfill payment_attempts and merchant_payables for deterministic seeded collected orders
-- Also strips [DEMO] prefixes and legacy fee-split review wording on those seeded records if present.

INSERT IGNORE INTO payment_attempts
  (id, order_id, provider, idempotency_key, gateway_order_id, gateway_payment_id, amount_paise, currency, status)
SELECT
  CONCAT('00000000-0000-4000-8000-00000000a', RIGHT(o.id, 3)),
  o.id,
  'SIMULATED_RAZORPAY',
  CONCAT('seed-idem-', RIGHT(o.id, 4)),
  CONCAT('seed-gw-order-', RIGHT(o.id, 4)),
  CONCAT('seed-gw-pay-', RIGHT(o.id, 4)),
  o.amount_charged_paise,
  'INR',
  'CAPTURED'
FROM orders o
WHERE o.id IN ('00000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000902')
  AND o.status = 'COLLECTED'
  AND NOT EXISTS (
    SELECT 1 FROM payment_attempts pa
    WHERE pa.order_id = o.id
      AND pa.status IN ('CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED')
  );

INSERT IGNORE INTO merchant_payables
  (id, order_id, kind, merchant_id, amount_paise, status, eligible_at)
SELECT
  CONCAT('00000000-0000-4000-8000-00000000b', RIGHT(o.id, 3)),
  o.id,
  'PAYABLE',
  o.merchant_id,
  o.food_subtotal_paise,
  CASE
    WHEN COALESCE(o.collected_at, o.created_at) <= DATE_SUB(NOW(3), INTERVAL 24 HOUR) THEN 'ELIGIBLE'
    ELSE 'PENDING_HOLD'
  END,
  DATE_ADD(COALESCE(o.collected_at, o.created_at), INTERVAL 24 HOUR)
FROM orders o
WHERE o.id IN ('00000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000902')
  AND o.status = 'COLLECTED'
  AND o.food_subtotal_paise > 0
  AND o.refunded_paise = 0
  AND NOT EXISTS (
    SELECT 1 FROM merchant_payables mp
    WHERE mp.order_id = o.id
      AND mp.kind = 'PAYABLE'
  );

UPDATE merchants
SET
  business_name = REPLACE(business_name, '[DEMO] ', ''),
  legal_name = REPLACE(business_name, '[DEMO] ', ''),
  verification_notes = CASE
    WHEN verification_notes = 'Demo fixture FSSAI verified' THEN 'FSSAI license verified'
    ELSE verification_notes
  END
WHERE id IN (
  '00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000103',
  '00000000-0000-4000-8000-000000000104'
)
  AND (business_name LIKE '[DEMO] %' OR verification_notes = 'Demo fixture FSSAI verified');
