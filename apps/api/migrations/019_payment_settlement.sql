-- NULL permits multiple failed attempts. Refunding must never free a settlement slot.
ALTER TABLE payment_attempts
  ADD COLUMN settled TINYINT GENERATED ALWAYS AS (
    CASE WHEN status IN ('CAPTURED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED') THEN 1 END
  ) VIRTUAL,
  ADD UNIQUE KEY uq_order_settlement (order_id, settled),
  ADD UNIQUE KEY uq_order_attempt (order_id, id),
  ADD CONSTRAINT chk_payment_money CHECK (
    amount_paise > 0 AND refunded_paise BETWEEN 0 AND amount_paise
    AND (status IN ('CREATED', 'FAILED') OR gateway_payment_id IS NOT NULL)
  );
