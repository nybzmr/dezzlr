-- Migration 003: Security, Private Document Storage, Push Tokens, Food Safety Compliance & Lakhimpur Config

ALTER TABLE users
  ADD COLUMN phone_verified_at DATETIME(3) NULL AFTER phone,
  ADD COLUMN preferred_locale ENUM('en', 'hi') NOT NULL DEFAULT 'en' AFTER status;

CREATE TABLE phone_verification_otps (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  otp_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  verified_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_phone_otp_user (user_id, created_at),
  CONSTRAINT fk_phone_otp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

ALTER TABLE merchants
  ADD COLUMN fssai_valid_until DATE NULL AFTER fssai_license_no,
  ADD COLUMN fssai_status ENUM('PENDING', 'VERIFIED', 'EXPIRED', 'SUSPENDED') NOT NULL DEFAULT 'PENDING' AFTER fssai_valid_until,
  ADD COLUMN contact_phone VARCHAR(30) NULL AFTER gst_no,
  ADD COLUMN is_demo_fixture TINYINT(1) NOT NULL DEFAULT 0 AFTER payout_account_masked;

UPDATE merchants
SET fssai_status = CASE
  WHEN verification_status = 'VERIFIED' THEN 'VERIFIED'
  WHEN verification_status = 'SUSPENDED' THEN 'SUSPENDED'
  ELSE 'PENDING'
END;

ALTER TABLE merchant_documents
  MODIFY COLUMN file_url VARCHAR(500) NULL,
  ADD COLUMN storage_key VARCHAR(255) NULL AFTER file_name,
  ADD COLUMN mime_type VARCHAR(100) NULL AFTER storage_key,
  ADD COLUMN file_size_bytes INT NULL AFTER mime_type,
  ADD COLUMN sha256_hex CHAR(64) NULL AFTER file_size_bytes;

ALTER TABLE food_listings
  ADD COLUMN batch_code VARCHAR(80) NULL AFTER collection_instructions,
  ADD COLUMN is_demo_fixture TINYINT(1) NOT NULL DEFAULT 0 AFTER moderation_reason;

CREATE TABLE push_tokens (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  expo_push_token VARCHAR(255) NOT NULL UNIQUE,
  platform ENUM('ios', 'android', 'web') NOT NULL,
  device_name VARCHAR(120) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  failed_count INT NOT NULL DEFAULT 0,
  last_error VARCHAR(300) NULL,
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_push_user_active (user_id, is_active),
  CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE food_safety_incidents (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NULL,
  listing_id CHAR(36) NULL,
  merchant_id CHAR(36) NOT NULL,
  reported_by_user_id CHAR(36) NOT NULL,
  severity ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') NOT NULL DEFAULT 'HIGH',
  summary VARCHAR(1000) NOT NULL,
  status ENUM('OPEN', 'INVESTIGATING', 'ACTION_TAKEN', 'CLOSED') NOT NULL DEFAULT 'OPEN',
  action_taken VARCHAR(600) NULL,
  resolved_by_admin_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_incidents_status (status, created_at),
  INDEX idx_incidents_merchant (merchant_id, status),
  CONSTRAINT fk_incident_order FOREIGN KEY (order_id) REFERENCES orders(id),
  CONSTRAINT fk_incident_listing FOREIGN KEY (listing_id) REFERENCES food_listings(id),
  CONSTRAINT fk_incident_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id),
  CONSTRAINT fk_incident_reporter FOREIGN KEY (reported_by_user_id) REFERENCES users(id),
  CONSTRAINT fk_incident_admin FOREIGN KEY (resolved_by_admin_id) REFERENCES users(id)
) ENGINE=InnoDB;

ALTER TABLE background_jobs
  MODIFY COLUMN job_type ENUM(
    'EXPIRE_RESERVATION',
    'AUTO_REFUND',
    'NOTIFY_USER',
    'RECONCILE_PAYMENT',
    'PICKUP_REMINDER'
  ) NOT NULL;
