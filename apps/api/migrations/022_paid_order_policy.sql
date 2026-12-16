-- Pre-launch reset. Only unpaid holds can be released by the customer.
ALTER TABLE order_disputes
  MODIFY kind ENUM('I_WAS_THERE','STORE_CLOSED','WRONG_FOOD','OTHER','UNSAFE_FOOD') NOT NULL,
  MODIFY resolution ENUM('REFUND_FULL','UPHELD') NULL;

ALTER TABLE orders
  DROP INDEX idx_orders_seller_decision_deadline,
  DROP COLUMN seller_decision,
  DROP COLUMN seller_decision_at,
  DROP COLUMN seller_decision_deadline_at,
  DROP COLUMN seller_decision_note,
  MODIFY status ENUM('RESERVED','FEE_PENDING','PAYMENT_PENDING','CONFIRMED','COLLECTED',
    'EXPIRED','CANCELLED','MERCHANT_CANCELLED','FOOD_SAFETY_BLOCKED',
    'NO_SHOW_FORFEITED','REFUND_REQUIRED','REFUNDED') NOT NULL DEFAULT 'FEE_PENDING';

ALTER TABLE background_jobs
  MODIFY job_type ENUM('EXPIRE_RESERVATION','AUTO_REFUND','NOTIFY_USER','RECONCILE_PAYMENT',
    'PICKUP_REMINDER','DETECT_NO_SHOWS','RECONCILE_GATEWAY','PAYOUT_ELIGIBILITY','CHECK_PUSH_RECEIPTS') NOT NULL;

ALTER TABLE platform_settings
  DROP COLUMN cancellation_refund_cutoff_minutes,
  DROP COLUMN seller_decision_hours,
  DROP COLUMN refund_fee_on_early_cancel,
  DROP COLUMN no_show_default_outcome;

UPDATE platform_settings
SET cancellation_policy_text = 'No cancellation after payment. You can release an unpaid hold. If the store cancels or cannot fulfil your order, we refund the full amount, including the platform fee.',
    no_show_policy_text = 'Missed pickups are not refunded. The store receives the food price. Report a closed store, wrong or unsafe food within 24 hours. Disputes decided in your favour are refunded in full, including the platform fee.';
