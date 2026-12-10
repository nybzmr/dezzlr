-- Migration 005: Merchant Payouts Ledger & Batch Disbursements
-- Forward-only migration; introduces payout accounts, per-order payables, batches, and batch items.

CREATE TABLE merchant_payout_accounts (
  id CHAR(36) PRIMARY KEY,
  merchant_id CHAR(36) NOT NULL UNIQUE,
  account_holder_name VARCHAR(160) NOT NULL,
  upi_vpa VARCHAR(120) NULL,
  bank_account_enc VARBINARY(255) NULL,
  bank_ifsc VARCHAR(11) NULL,
  bank_account_last4 CHAR(4) NULL,
  verified_at DATETIME(3) NULL,
  verified_by_admin_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_payout_accounts_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE,
  CONSTRAINT fk_payout_accounts_admin FOREIGN KEY (verified_by_admin_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE payout_batches (
  id CHAR(36) PRIMARY KEY,
  created_by_admin_id CHAR(36) NOT NULL,
  status ENUM('DRAFT', 'EXPORTED', 'PAID') NOT NULL DEFAULT 'DRAFT',
  total_paise INT NOT NULL,
  merchant_count INT NOT NULL,
  notes VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  paid_at DATETIME(3) NULL,
  INDEX idx_payout_batches_status (status, created_at),
  CONSTRAINT fk_payout_batches_admin FOREIGN KEY (created_by_admin_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE merchant_payables (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL UNIQUE,
  merchant_id CHAR(36) NOT NULL,
  amount_paise INT NOT NULL,
  status ENUM('PENDING_HOLD', 'ELIGIBLE', 'HELD_DISPUTE', 'BATCHED', 'PAID', 'VOID') NOT NULL DEFAULT 'PENDING_HOLD',
  eligible_at DATETIME(3) NOT NULL,
  batch_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_payables_merchant_status (merchant_id, status),
  INDEX idx_payables_status_eligible (status, eligible_at),
  INDEX idx_payables_batch (batch_id),
  CONSTRAINT fk_payables_order FOREIGN KEY (order_id) REFERENCES orders(id),
  CONSTRAINT fk_payables_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id),
  CONSTRAINT fk_payables_batch FOREIGN KEY (batch_id) REFERENCES payout_batches(id) ON DELETE SET NULL,
  CONSTRAINT chk_payable_amount_positive CHECK (amount_paise > 0)
) ENGINE=InnoDB;

CREATE TABLE payout_batch_items (
  id CHAR(36) PRIMARY KEY,
  batch_id CHAR(36) NOT NULL,
  merchant_id CHAR(36) NOT NULL,
  amount_paise INT NOT NULL,
  payable_count INT NOT NULL,
  payout_method ENUM('UPI', 'BANK') NOT NULL,
  destination_snapshot VARCHAR(190) NOT NULL,
  utr VARCHAR(60) NULL,
  paid_at DATETIME(3) NULL,
  INDEX idx_batch_items_batch (batch_id),
  INDEX idx_batch_items_merchant (merchant_id),
  CONSTRAINT fk_batch_items_batch FOREIGN KEY (batch_id) REFERENCES payout_batches(id) ON DELETE CASCADE,
  CONSTRAINT fk_batch_items_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id),
  CONSTRAINT chk_batch_item_amount_positive CHECK (amount_paise > 0),
  CONSTRAINT chk_batch_item_count_positive CHECK (payable_count > 0)
) ENGINE=InnoDB;
