-- Migration 008: Customer Profile Preferences, Diet Veg/Egg/Non-Veg, Itemized Bakery Listings, Referrals & Usuals
-- Forward-only migration

ALTER TABLE users
  ADD COLUMN diet_preference ENUM('ALL', 'VEG', 'EGG', 'NON_VEG') NOT NULL DEFAULT 'ALL' AFTER preferred_locale,
  ADD COLUMN preferred_city VARCHAR(80) NULL AFTER diet_preference,
  ADD COLUMN preferred_locality_id VARCHAR(64) NULL AFTER preferred_city,
  ADD COLUMN notifications_enabled TINYINT(1) NOT NULL DEFAULT 1 AFTER preferred_locality_id,
  ADD COLUMN referral_code VARCHAR(24) NULL AFTER notifications_enabled,
  ADD COLUMN referred_by_user_id CHAR(36) NULL AFTER referral_code,
  ADD COLUMN referred_at DATETIME(3) NULL AFTER referred_by_user_id,
  ADD UNIQUE KEY uq_users_referral_code (referral_code),
  ADD CONSTRAINT fk_users_referred_by FOREIGN KEY (referred_by_user_id) REFERENCES users(id) ON DELETE SET NULL;

UPDATE users
SET referral_code = UPPER(CONCAT('DZ', LEFT(SHA2(id, 256), 8)))
WHERE referral_code IS NULL;

ALTER TABLE food_listings
  MODIFY COLUMN listing_type ENUM(
    'ITEM',
    'PASTRY',
    'CAKE',
    'BREAD_BUN',
    'SAVOURY_SNACK',
    'DESSERT',
    'MEAL',
    'CAFE_COMBO',
    'GROCERY_PACK',
    'SURPRISE_BAG'
  ) NOT NULL DEFAULT 'ITEM',
  ADD COLUMN dietary_type ENUM('VEG', 'EGG', 'NON_VEG') NOT NULL DEFAULT 'VEG' AFTER dietary_tags_json,
  ADD COLUMN portion_label VARCHAR(100) NULL AFTER batch_code,
  ADD INDEX idx_listings_dietary_type (status, dietary_type, pickup_end);

UPDATE food_listings
SET dietary_type = CASE
  WHEN JSON_CONTAINS(dietary_tags_json, '"NON_VEG"') THEN 'NON_VEG'
  WHEN JSON_CONTAINS(allergens_json, '"EGGS"') OR JSON_CONTAINS(dietary_tags_json, '"EGG"') THEN 'EGG'
  ELSE 'VEG'
END,
listing_type = CASE
  WHEN listing_type = 'SURPRISE_BAG' THEN 'CAKE'
  ELSE listing_type
END;

ALTER TABLE food_listings
  MODIFY COLUMN listing_type ENUM(
    'ITEM',
    'PASTRY',
    'CAKE',
    'BREAD_BUN',
    'SAVOURY_SNACK',
    'DESSERT',
    'MEAL',
    'CAFE_COMBO',
    'GROCERY_PACK'
  ) NOT NULL DEFAULT 'ITEM';

CREATE TABLE user_favorites (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  location_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_user_favorite_loc (user_id, location_id),
  INDEX idx_fav_user (user_id, created_at),
  INDEX idx_fav_location (location_id),
  CONSTRAINT fk_fav_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_fav_location FOREIGN KEY (location_id) REFERENCES merchant_locations(id) ON DELETE CASCADE
) ENGINE=InnoDB;
