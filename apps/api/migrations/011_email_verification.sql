-- Migration 011: Email Verification via OTP & Purpose-Scoped Password Change OTPs
-- Forward-only migration

ALTER TABLE users
  ADD COLUMN email_verified_at DATETIME(3) NULL AFTER email;

UPDATE users
SET email_verified_at = COALESCE(email_verified_at, created_at)
WHERE google_sub IS NOT NULL;

CREATE TABLE email_verification_otps (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  email VARCHAR(190) NOT NULL,
  otp_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  verified_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_email_otp_user (user_id, created_at),
  INDEX idx_email_otp_email_created (email, created_at),
  CONSTRAINT fk_email_otp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

ALTER TABLE password_reset_otps
  ADD COLUMN purpose ENUM('PASSWORD_RESET', 'PASSWORD_CHANGE') NOT NULL DEFAULT 'PASSWORD_RESET' AFTER user_id,
  ADD INDEX idx_pwd_otp_user_purpose_created (user_id, purpose, channel, created_at);
