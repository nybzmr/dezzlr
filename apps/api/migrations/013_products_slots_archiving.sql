-- Migration 013: Separate reusable products from daily food_listings, add archiving columns,
-- backfill existing food_listings deterministically into products, and link foreign keys.

CREATE TABLE IF NOT EXISTS products (
  id CHAR(36) PRIMARY KEY,
  merchant_id CHAR(36) NOT NULL,
  title VARCHAR(140) NOT NULL,
  description VARCHAR(1000) NOT NULL,
  category ENUM('BAKERY', 'MEALS', 'CAFE', 'GROCERIES', 'DESSERTS') NOT NULL,
  listing_type ENUM(
    'PASTRY',
    'CAKE',
    'BREAD_BUN',
    'SAVOURY_SNACK',
    'DESSERT',
    'MEAL',
    'CAFE_COMBO',
    'GROCERY_PACK',
    'ITEM'
  ) NOT NULL DEFAULT 'ITEM',
  dietary_type ENUM('VEG', 'EGG', 'NON_VEG') NOT NULL DEFAULT 'VEG',
  portion_label VARCHAR(100) NULL,
  image_url VARCHAR(500) NOT NULL,
  allergens_json JSON NOT NULL,
  dietary_tags_json JSON NOT NULL,
  storage_instructions VARCHAR(300) NOT NULL,
  collection_instructions VARCHAR(300) NOT NULL,
  is_demo_fixture TINYINT(1) NOT NULL DEFAULT 0,
  archived_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_products_merchant_archived (merchant_id, archived_at, created_at),
  CONSTRAINT fk_products_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id)
) ENGINE=InnoDB;

ALTER TABLE food_listings
  ADD COLUMN product_id CHAR(36) NULL AFTER merchant_id,
  ADD COLUMN archived_at DATETIME(3) NULL AFTER moderation_reason;

INSERT INTO products (
  id,
  merchant_id,
  title,
  description,
  category,
  listing_type,
  dietary_type,
  portion_label,
  image_url,
  allergens_json,
  dietary_tags_json,
  storage_instructions,
  collection_instructions,
  is_demo_fixture,
  created_at,
  updated_at
)
SELECT
  ranked.product_uuid,
  ranked.merchant_id,
  ranked.title,
  ranked.description,
  ranked.category,
  ranked.listing_type,
  ranked.dietary_type,
  ranked.portion_label,
  ranked.image_url,
  ranked.allergens_json,
  ranked.dietary_tags_json,
  ranked.storage_instructions,
  ranked.collection_instructions,
  ranked.is_demo_fixture,
  ranked.first_created_at,
  ranked.last_updated_at
FROM (
  SELECT
    LOWER(
      CONCAT(
        SUBSTR(SHA2(fl.id, 256), 1, 8), '-',
        SUBSTR(SHA2(fl.id, 256), 9, 4), '-',
        '4', SUBSTR(SHA2(fl.id, 256), 14, 3), '-',
        '8', SUBSTR(SHA2(fl.id, 256), 18, 3), '-',
        SUBSTR(SHA2(fl.id, 256), 21, 12)
      )
    ) AS product_uuid,
    fl.merchant_id,
    fl.title,
    fl.description,
    fl.category,
    fl.listing_type,
    fl.dietary_type,
    fl.portion_label,
    fl.image_url,
    fl.allergens_json,
    fl.dietary_tags_json,
    fl.storage_instructions,
    fl.collection_instructions,
    MAX(fl.is_demo_fixture) OVER (
      PARTITION BY fl.merchant_id, fl.title, fl.image_url, fl.category, fl.listing_type, fl.dietary_type
    ) AS is_demo_fixture,
    MIN(fl.created_at) OVER (
      PARTITION BY fl.merchant_id, fl.title, fl.image_url, fl.category, fl.listing_type, fl.dietary_type
    ) AS first_created_at,
    MAX(fl.updated_at) OVER (
      PARTITION BY fl.merchant_id, fl.title, fl.image_url, fl.category, fl.listing_type, fl.dietary_type
    ) AS last_updated_at,
    ROW_NUMBER() OVER (
      PARTITION BY fl.merchant_id, fl.title, fl.image_url, fl.category, fl.listing_type, fl.dietary_type
      ORDER BY fl.created_at DESC, fl.id ASC
    ) AS rn
  FROM food_listings fl
) ranked
WHERE ranked.rn = 1;

UPDATE food_listings fl
JOIN products p
  ON p.merchant_id = fl.merchant_id
 AND p.title = fl.title
 AND p.image_url = fl.image_url
 AND p.category = fl.category
 AND p.listing_type = fl.listing_type
 AND p.dietary_type = fl.dietary_type
SET fl.product_id = p.id
WHERE fl.product_id IS NULL;

ALTER TABLE food_listings
  MODIFY COLUMN product_id CHAR(36) NOT NULL,
  ADD KEY idx_food_listings_product (product_id, status, archived_at),
  ADD KEY idx_food_listings_archived (archived_at),
  ADD CONSTRAINT fk_food_listings_product FOREIGN KEY (product_id) REFERENCES products(id);
