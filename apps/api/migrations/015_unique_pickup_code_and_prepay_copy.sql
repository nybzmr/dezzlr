-- Migration 015: Restrict pickup codes strictly to one order and clean stale counter-pay pickup instructions.

UPDATE orders o
JOIN (
  SELECT id,
         ROW_NUMBER() OVER (PARTITION BY pickup_code ORDER BY created_at ASC, id ASC) AS rn
  FROM orders
  WHERE pickup_code IS NOT NULL
) dup ON dup.id = o.id
SET o.pickup_code = UPPER(SUBSTRING(REPLACE(UUID(), '-', ''), 1, 8))
WHERE dup.rn > 1;

ALTER TABLE orders
  ADD UNIQUE KEY uq_orders_pickup_code (pickup_code);

UPDATE merchant_locations
SET pickup_instructions = 'Show QR code at counter to collect your prepaid order'
WHERE LOWER(pickup_instructions) LIKE '%pay food price via upi/cash%';
