-- Migration 007: Customer Disputes, Merchant Fairness Signals & Post-Payout Adjustments
-- Forward-only migration

CREATE TABLE order_disputes (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL UNIQUE,
  customer_id CHAR(36) NOT NULL,
  kind ENUM('I_WAS_THERE', 'STORE_CLOSED', 'WRONG_FOOD', 'OTHER') NOT NULL,
  description VARCHAR(600) NOT NULL,
  status ENUM('OPEN', 'RESOLVED_CUSTOMER', 'RESOLVED_MERCHANT') NOT NULL DEFAULT 'OPEN',
  resolution ENUM('REFUND_FULL', 'REFUND_FOOD_ONLY', 'UPHELD') NULL,
  admin_note VARCHAR(600) NULL,
  resolved_by_admin_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  resolved_at DATETIME(3) NULL,
  INDEX idx_disputes_status_created (status, created_at),
  INDEX idx_disputes_customer (customer_id, created_at),
  CONSTRAINT fk_disputes_order FOREIGN KEY (order_id) REFERENCES orders(id),
  CONSTRAINT fk_disputes_customer FOREIGN KEY (customer_id) REFERENCES users(id),
  CONSTRAINT fk_disputes_admin FOREIGN KEY (resolved_by_admin_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

ALTER TABLE merchants
  ADD COLUMN review_flag TINYINT(1) NOT NULL DEFAULT 0 AFTER is_demo_fixture,
  ADD COLUMN review_flag_reason VARCHAR(200) NULL AFTER review_flag;

ALTER TABLE users
  ADD COLUMN no_show_count_30d INT NOT NULL DEFAULT 0 AFTER expired_holds_24h_count;

ALTER TABLE platform_settings
  ADD COLUMN last_noshow_recompute_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) AFTER last_hold_reset_at;

ALTER TABLE merchant_payables
  ADD COLUMN kind ENUM('PAYABLE', 'ADJUSTMENT') NOT NULL DEFAULT 'PAYABLE' AFTER order_id,
  ADD INDEX idx_payables_order (order_id),
  DROP INDEX order_id,
  ADD UNIQUE KEY uq_payables_order_kind (order_id, kind),
  DROP CHECK chk_payable_amount_positive,
  ADD CONSTRAINT chk_payable_amount_nonzero CHECK (amount_paise <> 0);
