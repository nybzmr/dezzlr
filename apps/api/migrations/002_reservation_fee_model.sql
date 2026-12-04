-- Migration 002: Transform marketplace to Reservation-Fee + Direct Merchant Payment Model
-- Forward-only migration; preserves historical 001 tables and settlement records.

CREATE TABLE platform_settings (
  id VARCHAR(40) PRIMARY KEY,
  fee_percent_bps INT NOT NULL DEFAULT 500,
  fee_min_paise INT NOT NULL DEFAULT 500,
  fee_max_paise INT NOT NULL DEFAULT 1500,
  fee_rounding_mode ENUM('NEAREST_RUPEE') NOT NULL DEFAULT 'NEAREST_RUPEE',
  tax_mode ENUM('UNCONFIGURED_PENDING_CA_REVIEW', 'GST_EXCLUSIVE', 'GST_INCLUSIVE', 'EXEMPT') NOT NULL DEFAULT 'UNCONFIGURED_PENDING_CA_REVIEW',
  tax_rate_bps INT NOT NULL DEFAULT 0,
  cancellation_refund_cutoff_minutes INT NOT NULL DEFAULT 30,
  cancellation_policy_text VARCHAR(600) NOT NULL,
  no_show_policy_text VARCHAR(600) NOT NULL,
  grievance_officer_name VARCHAR(120) NOT NULL,
  grievance_officer_email VARCHAR(190) NOT NULL,
  grievance_officer_phone VARCHAR(30) NOT NULL,
  default_city VARCHAR(80) NOT NULL DEFAULT 'Lakhimpur',
  default_state VARCHAR(80) NOT NULL DEFAULT 'Uttar Pradesh',
  default_lat DECIMAL(10, 7) NOT NULL DEFAULT 27.9462000,
  default_lng DECIMAL(10, 7) NOT NULL DEFAULT 80.7787000,
  default_radius_km INT NOT NULL DEFAULT 8,
  updated_by_admin_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT chk_fee_bounds CHECK (fee_min_paise >= 0 AND fee_max_paise >= fee_min_paise AND fee_percent_bps BETWEEN 0 AND 5000),
  CONSTRAINT chk_tax_rate CHECK (tax_rate_bps BETWEEN 0 AND 2800)
) ENGINE=InnoDB;

INSERT INTO platform_settings (
  id,
  fee_percent_bps,
  fee_min_paise,
  fee_max_paise,
  fee_rounding_mode,
  tax_mode,
  tax_rate_bps,
  cancellation_refund_cutoff_minutes,
  cancellation_policy_text,
  no_show_policy_text,
  grievance_officer_name,
  grievance_officer_email,
  grievance_officer_phone,
  default_city,
  default_state,
  default_lat,
  default_lng,
  default_radius_km
) VALUES (
  'default',
  500,
  500,
  1500,
  'NEAREST_RUPEE',
  'UNCONFIGURED_PENDING_CA_REVIEW',
  0,
  30,
  'Customer cancellations at least 30 minutes before pickup start are eligible for a full reservation-fee refund. Cancellations by the merchant or due to food-safety issues always receive a 100% reservation-fee refund.',
  'If you do not collect your reserved food before the pickup window closes, the reservation expires and the reservation fee is non-refundable except where prevented by store closure or food safety.',
  'Dezzlr Grievance Desk (Placeholder — Appoint Named Officer)',
  'grievance@dezzlr.local',
  '+91-0000000000',
  'Lakhimpur',
  'Uttar Pradesh',
  27.9462000,
  80.7787000,
  8
);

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
    'REFUND_REQUIRED',
    'REFUNDED'
  ) NOT NULL DEFAULT 'FEE_PENDING',
  ADD COLUMN food_subtotal_paise INT NOT NULL DEFAULT 0 AFTER subtotal_paise,
  ADD COLUMN reservation_fee_paise INT NOT NULL DEFAULT 0 AFTER food_subtotal_paise,
  ADD COLUMN reservation_fee_tax_paise INT NOT NULL DEFAULT 0 AFTER reservation_fee_paise,
  ADD COLUMN fee_config_snapshot_json JSON NULL AFTER reservation_fee_tax_paise,
  ADD COLUMN reservation_fee_payment_status ENUM('UNPAID', 'PENDING', 'PAID', 'FAILED', 'REFUND_PENDING', 'REFUNDED') NOT NULL DEFAULT 'UNPAID' AFTER status,
  ADD COLUMN merchant_payment_status ENUM('UNPAID', 'CONFIRMED_BY_MERCHANT', 'DISPUTED') NOT NULL DEFAULT 'UNPAID' AFTER reservation_fee_payment_status,
  ADD COLUMN merchant_confirmed_amount_paise INT NULL AFTER merchant_payment_status,
  ADD COLUMN merchant_confirmed_payment_method ENUM('UPI', 'CASH', 'CARD_OTHER') NULL AFTER merchant_confirmed_amount_paise,
  ADD COLUMN merchant_payment_ref VARCHAR(120) NULL AFTER merchant_confirmed_payment_method,
  ADD COLUMN merchant_payment_confirmed_at DATETIME(3) NULL AFTER merchant_payment_ref,
  ADD COLUMN merchant_payment_confirmed_by CHAR(36) NULL AFTER merchant_payment_confirmed_at,
  ADD COLUMN food_handed_over_at DATETIME(3) NULL AFTER merchant_payment_confirmed_by,
  ADD COLUMN dezzlr_receipt_number VARCHAR(40) NULL UNIQUE AFTER food_handed_over_at,
  ADD COLUMN cancellation_policy_snapshot TEXT NULL AFTER cancellation_reason,
  ADD COLUMN pickup_slot_start DATETIME(3) NULL AFTER reservation_expires_at,
  ADD COLUMN pickup_slot_end DATETIME(3) NULL AFTER pickup_slot_start,
  ADD INDEX idx_orders_fee_status (reservation_fee_payment_status, created_at),
  ADD INDEX idx_orders_merchant_payment (merchant_id, merchant_payment_status);

UPDATE orders
SET food_subtotal_paise = subtotal_paise,
    reservation_fee_payment_status = CASE
      WHEN status IN ('CONFIRMED', 'COLLECTED') THEN 'PAID'
      WHEN status = 'REFUNDED' THEN 'REFUNDED'
      WHEN status = 'REFUND_REQUIRED' THEN 'REFUND_PENDING'
      ELSE 'UNPAID'
    END,
    merchant_payment_status = CASE
      WHEN status = 'COLLECTED' THEN 'CONFIRMED_BY_MERCHANT'
      ELSE 'UNPAID'
    END
WHERE food_subtotal_paise = 0;
