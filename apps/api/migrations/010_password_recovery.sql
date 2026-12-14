-- Migration 010: Password Recovery (Email/SMS OTP, Google Verification & Password Metadata)
-- Forward-only migration

ALTER TABLE users
  ADD COLUMN has_password_set TINYINT(1) NOT NULL DEFAULT 1 AFTER password_hash,
  ADD COLUMN password_updated_at DATETIME(3) NULL AFTER has_password_set;

CREATE TABLE password_reset_otps (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  channel ENUM('EMAIL', 'SMS') NOT NULL,
  target VARCHAR(190) NOT NULL,
  otp_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  verified_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_pwd_otp_target_channel_created (target, channel, created_at),
  INDEX idx_pwd_otp_user_channel_created (user_id, channel, created_at),
  CONSTRAINT fk_pwd_otp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE password_reset_tokens (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  method ENUM('EMAIL_OTP', 'SMS_OTP', 'GOOGLE') NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_pwd_token_user_expires (user_id, expires_at),
  CONSTRAINT fk_pwd_token_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
