-- Migration 009: Google Sign-In identity linking & profile avatar
-- Forward-only migration

ALTER TABLE users
  ADD COLUMN google_sub VARCHAR(128) NULL AFTER email,
  ADD COLUMN avatar_url VARCHAR(500) NULL AFTER full_name,
  ADD UNIQUE KEY uq_users_google_sub (google_sub);
