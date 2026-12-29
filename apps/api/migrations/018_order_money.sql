-- Unpaid legacy fixtures may have a zero charge. Preserve the order quote.
ALTER TABLE orders
  ADD CONSTRAINT chk_order_money CHECK (
    food_subtotal_paise > 0 AND reservation_fee_paise >= 0 AND reservation_fee_tax_paise >= 0
    AND total_paise = food_subtotal_paise + reservation_fee_paise + reservation_fee_tax_paise
    AND amount_charged_paise IN (0, total_paise)
    AND refunded_paise BETWEEN 0 AND amount_charged_paise
  );
