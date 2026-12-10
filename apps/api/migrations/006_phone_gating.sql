-- Migration 006: Phone Verification Gating, Hold Limits & OTP Rate Indexing
-- Forward-only migration

ALTER TABLE users
  ADD COLUMN verified_phone VARCHAR(20) NULL AFTER phone_verified_at,
  ADD COLUMN reservation_blocked_until DATETIME(3) NULL AFTER verified_phone,
  ADD COLUMN expired_holds_24h_count INT NOT NULL DEFAULT 0 AFTER reservation_blocked_until,
  ADD UNIQUE KEY uq_users_verified_phone (verified_phone);

ALTER TABLE phone_verification_otps
  ADD INDEX idx_phone_otp_phone_created (phone, created_at);

ALTER TABLE platform_settings
  ADD COLUMN last_hold_reset_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) AFTER max_open_holds_per_user;
