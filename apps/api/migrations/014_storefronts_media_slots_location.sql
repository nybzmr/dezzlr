-- Migration 014: Public storefront profiles & approval requests, SHA-256 deduplicated media library,
-- configurable 1-hour store pickup slots, and customer custom address/coordinates.

ALTER TABLE users
  ADD COLUMN preferred_address VARCHAR(240) NULL AFTER preferred_locality_id,
  ADD COLUMN preferred_lat DECIMAL(10, 7) NULL AFTER preferred_address,
  ADD COLUMN preferred_lng DECIMAL(10, 7) NULL AFTER preferred_lat;

ALTER TABLE merchants
  ADD COLUMN public_description VARCHAR(1000) NULL AFTER business_type,
  ADD COLUMN logo_url VARCHAR(500) NULL AFTER public_description,
  ADD COLUMN cover_image_url VARCHAR(500) NULL AFTER logo_url,
  ADD COLUMN opening_hours_text VARCHAR(200) NULL AFTER cover_image_url,
  ADD COLUMN public_contact_phone VARCHAR(30) NULL AFTER opening_hours_text;

ALTER TABLE merchant_locations
  ADD COLUMN pickup_slots_json JSON NULL AFTER pickup_instructions;

CREATE TABLE IF NOT EXISTS merchant_profile_requests (
  id CHAR(36) PRIMARY KEY,
  merchant_id CHAR(36) NOT NULL,
  requested_by_user_id CHAR(36) NOT NULL,
  business_name VARCHAR(160) NULL,
  public_description VARCHAR(1000) NULL,
  logo_url VARCHAR(500) NULL,
  cover_image_url VARCHAR(500) NULL,
  opening_hours_text VARCHAR(200) NULL,
  public_contact_phone VARCHAR(30) NULL,
  status ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  reviewed_by_admin_id CHAR(36) NULL,
  review_notes VARCHAR(400) NULL,
  reviewed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_mpr_merchant_status (merchant_id, status, created_at),
  INDEX idx_mpr_status (status, created_at),
  CONSTRAINT fk_mpr_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE,
  CONSTRAINT fk_mpr_requester FOREIGN KEY (requested_by_user_id) REFERENCES users(id),
  CONSTRAINT fk_mpr_reviewer FOREIGN KEY (reviewed_by_admin_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS media_assets (
  id CHAR(36) PRIMARY KEY,
  merchant_id CHAR(36) NOT NULL,
  purpose ENUM('PRODUCT_IMAGE', 'STORE_LOGO', 'STORE_COVER') NOT NULL DEFAULT 'PRODUCT_IMAGE',
  original_filename VARCHAR(180) NOT NULL,
  mime_type VARCHAR(80) NOT NULL,
  file_size_bytes INT NOT NULL,
  sha256_hex CHAR(64) NOT NULL,
  storage_key VARCHAR(240) NOT NULL,
  public_url VARCHAR(500) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_media_merchant_hash (merchant_id, sha256_hex),
  INDEX idx_media_merchant_purpose (merchant_id, purpose, created_at),
  CONSTRAINT fk_media_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

UPDATE merchants
SET public_description = COALESCE(
      public_description,
      CASE business_type
        WHEN 'BAKERY' THEN 'Freshly baked breads, pastries, and celebration cakes prepared in small daily batches.'
        WHEN 'CAFE' THEN 'Handcrafted coffee, fresh paninis, and bakery pairings prepared daily.'
        WHEN 'RESTAURANT' THEN 'Fresh homestyle meals and daily kitchen specials prepared in small batches.'
        ELSE 'Carefully packed fresh groceries, produce, and pantry staples.'
      END
    ),
    cover_image_url = COALESCE(
      cover_image_url,
      CASE business_type
        WHEN 'BAKERY' THEN '/assets/food-bakery.svg'
        WHEN 'CAFE' THEN '/assets/food-cafe.svg'
        WHEN 'RESTAURANT' THEN '/assets/food-meals.svg'
        ELSE '/assets/food-groceries.svg'
      END
    ),
    opening_hours_text = COALESCE(opening_hours_text, 'Daily evening pickup · 5:00 pm – 10:00 pm IST'),
    public_contact_phone = COALESCE(public_contact_phone, contact_phone);

UPDATE merchant_locations
SET pickup_slots_json = JSON_ARRAY('17:00', '18:00', '19:00', '20:00', '20:45', '21:00')
WHERE pickup_slots_json IS NULL;
