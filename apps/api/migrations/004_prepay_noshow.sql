-- Migration 004: Prepay + No-Show Schema & Policy Extensions
-- Forward-only migration; preserves existing behaviour until later phases enable prepay & no-show flows.

ALTER TABLE orders
  MODIFY COLUMN status ENUM(
    'RESERVED',
    'FEE_PENDING',
    'PAYMENT_PENDING',
    'CONFIRMED',
    'COLLECTED',
    'EXPIRED',
    'CANCELLED',
    'MERCHANT_CANCELLED',
    'FOOD_SAFETY_BLOCKED',
    'NO_SHOW',
    'NO_SHOW_FORFEITED',
    'REFUND_REQUIRED',
    'REFUNDED'
  ) NOT NULL DEFAULT 'FEE_PENDING',
  ADD COLUMN amount_charged_paise INT NOT NULL DEFAULT 0 AFTER total_paise,
  ADD COLUMN refunded_paise INT NOT NULL DEFAULT 0 AFTER amount_charged_paise,
  ADD COLUMN no_show_at DATETIME(3) NULL AFTER cancelled_at,
  ADD COLUMN seller_decision ENUM('PENDING', 'RESOLD', 'UNSOLD', 'DEFAULT_REFUND') NULL AFTER cancellation_policy_snapshot,
  ADD COLUMN seller_decision_at DATETIME(3) NULL AFTER seller_decision,
  ADD COLUMN seller_decision_deadline_at DATETIME(3) NULL AFTER seller_decision_at,
  ADD COLUMN seller_decision_note VARCHAR(300) NULL AFTER seller_decision_deadline_at,
  ADD COLUMN settlement_outcome ENUM('COLLECTED', 'FORFEITED_TO_MERCHANT', 'REFUNDED_FOOD', 'REFUNDED_FULL') NULL AFTER seller_decision_note,
  ADD COLUMN dispute_status ENUM('NONE', 'OPEN', 'RESOLVED_CUSTOMER', 'RESOLVED_MERCHANT') NOT NULL DEFAULT 'NONE' AFTER settlement_outcome,
  ADD INDEX idx_orders_status_pickup_end (status, pickup_slot_end),
  ADD INDEX idx_orders_seller_decision_deadline (seller_decision, seller_decision_deadline_at);

ALTER TABLE payment_attempts
  MODIFY COLUMN status ENUM(
    'CREATED',
    'CAPTURED',
    'FAILED',
    'REFUND_PENDING',
    'PARTIALLY_REFUNDED',
    'REFUNDED'
  ) NOT NULL DEFAULT 'CREATED',
  ADD COLUMN refunded_paise INT NOT NULL DEFAULT 0 AFTER amount_paise,
  ADD COLUMN captured_at DATETIME(3) NULL AFTER status;

ALTER TABLE refunds
  ADD COLUMN kind ENUM('FULL', 'FOOD_ONLY', 'FEE_ONLY', 'PARTIAL') NOT NULL DEFAULT 'FULL' AFTER amount_paise,
  ADD COLUMN idempotency_key VARCHAR(120) NULL AFTER reason,
  ADD COLUMN attempts INT NOT NULL DEFAULT 0 AFTER status,
  ADD COLUMN last_error VARCHAR(300) NULL AFTER attempts,
  ADD UNIQUE KEY uq_refunds_idempotency_key (idempotency_key);

ALTER TABLE platform_settings
  ADD COLUMN refund_fee_on_early_cancel TINYINT(1) NOT NULL DEFAULT 1 AFTER cancellation_refund_cutoff_minutes,
  ADD COLUMN seller_decision_hours INT NOT NULL DEFAULT 12 AFTER refund_fee_on_early_cancel,
  ADD COLUMN no_show_default_outcome ENUM('REFUND_CUSTOMER', 'KEEP_FOR_MERCHANT') NOT NULL DEFAULT 'REFUND_CUSTOMER' AFTER seller_decision_hours,
  ADD COLUMN payout_hold_hours INT NOT NULL DEFAULT 24 AFTER no_show_default_outcome,
  ADD COLUMN max_open_holds_per_user INT NOT NULL DEFAULT 1 AFTER payout_hold_hours;

UPDATE platform_settings
SET cancellation_policy_text = 'Cancel at least 30 minutes before pickup start for a full refund (food + platform fee). Later cancellations go to the seller-decision flow. Merchant cancellations or food-safety blocks always receive a full refund including the platform fee.',
    no_show_policy_text = 'If you do not collect within the pickup window, the merchant has 12 hours to mark the order resold (food amount refunded; platform fee kept) or unsold (merchant keeps the food amount). If no decision is made in time, the food amount is refunded automatically. You can dispute within 24 hours.'
WHERE id = 'default';

ALTER TABLE background_jobs
  MODIFY COLUMN job_type ENUM(
    'EXPIRE_RESERVATION',
    'AUTO_REFUND',
    'NOTIFY_USER',
    'RECONCILE_PAYMENT',
    'PICKUP_REMINDER',
    'DETECT_NO_SHOWS',
    'SELLER_DECISION_REMINDER',
    'SELLER_DECISION_TIMEOUT',
    'RECONCILE_GATEWAY',
    'PAYOUT_ELIGIBILITY'
  ) NOT NULL;

UPDATE orders
SET amount_charged_paise = total_paise
WHERE amount_charged_paise = 0;
