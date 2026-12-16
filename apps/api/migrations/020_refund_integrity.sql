ALTER TABLE refunds
  ADD CONSTRAINT chk_refund_money CHECK (amount_paise > 0),
  ADD CONSTRAINT fk_refund_order_attempt FOREIGN KEY (order_id, payment_attempt_id)
    REFERENCES payment_attempts (order_id, id);
