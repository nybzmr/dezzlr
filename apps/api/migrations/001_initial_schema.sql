-- Dezzlr Hyperlocal Surplus Food Marketplace
-- Migration 001: Initial relational + geospatial schema (MySQL 8.4+ / 9.7 InnoDB)

CREATE TABLE IF NOT EXISTS schema_migrations (
  id VARCHAR(120) PRIMARY KEY,
  applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;

CREATE TABLE users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(30) NULL,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  role ENUM('CUSTOMER', 'MERCHANT_OWNER', 'MERCHANT_STAFF', 'ADMIN') NOT NULL,
  status ENUM('ACTIVE', 'SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_users_role_status (role, status)
) ENGINE=InnoDB;

CREATE TABLE refresh_tokens (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  token_family_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  replaced_by_token_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_refresh_user_family (user_id, token_family_id),
  CONSTRAINT fk_refresh_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE merchants (
  id CHAR(36) PRIMARY KEY,
  owner_user_id CHAR(36) NOT NULL UNIQUE,
  business_name VARCHAR(160) NOT NULL,
  legal_name VARCHAR(180) NULL,
  business_type ENUM('RESTAURANT', 'BAKERY', 'CAFE', 'GROCERY') NOT NULL,
  fssai_license_no VARCHAR(50) NOT NULL,
  gst_no VARCHAR(40) NULL,
  verification_status ENUM('PENDING', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'SUSPENDED') NOT NULL DEFAULT 'PENDING',
  verification_notes TEXT NULL,
  verified_by_admin_id CHAR(36) NULL,
  verified_at DATETIME(3) NULL,
  commission_bps INT NOT NULL DEFAULT 1500,
  payout_account_masked VARCHAR(80) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_merchants_status (verification_status),
  CONSTRAINT fk_merchants_owner FOREIGN KEY (owner_user_id) REFERENCES users(id),
  CONSTRAINT fk_merchants_admin FOREIGN KEY (verified_by_admin_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE merchant_documents (
  id CHAR(36) PRIMARY KEY,
  merchant_id CHAR(36) NOT NULL,
  doc_type ENUM('FSSAI_LICENSE', 'BUSINESS_REGISTRATION', 'ID_PROOF', 'HYGIENE_CERTIFICATE') NOT NULL,
  document_number VARCHAR(80) NOT NULL,
  file_name VARCHAR(180) NOT NULL,
  file_url VARCHAR(500) NOT NULL,
  status ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  reviewed_by_admin_id CHAR(36) NULL,
  reviewed_at DATETIME(3) NULL,
  notes TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_merchant_docs_merchant (merchant_id, status),
  CONSTRAINT fk_docs_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE,
  CONSTRAINT fk_docs_admin FOREIGN KEY (reviewed_by_admin_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE merchant_locations (
  id CHAR(36) PRIMARY KEY,
  merchant_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  address_line1 VARCHAR(240) NOT NULL,
  neighborhood VARCHAR(100) NOT NULL,
  city VARCHAR(80) NOT NULL,
  postal_code VARCHAR(16) NOT NULL,
  lat DECIMAL(10, 7) NOT NULL,
  lng DECIMAL(10, 7) NOT NULL,
  location POINT NOT NULL SRID 4326,
  phone VARCHAR(30) NULL,
  pickup_instructions VARCHAR(300) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  avg_rating DECIMAL(3, 2) NOT NULL DEFAULT 0.00,
  review_count INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  SPATIAL INDEX idx_locations_geo (location),
  INDEX idx_locations_merchant_active (merchant_id, is_active),
  INDEX idx_locations_city (city, is_active),
  CONSTRAINT fk_locations_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE merchant_staff (
  id CHAR(36) PRIMARY KEY,
  merchant_id CHAR(36) NOT NULL,
  location_id CHAR(36) NULL,
  user_id CHAR(36) NOT NULL,
  staff_role ENUM('MANAGER', 'COUNTER_STAFF') NOT NULL DEFAULT 'COUNTER_STAFF',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_staff_user_merchant (merchant_id, user_id),
  INDEX idx_staff_user (user_id, is_active),
  CONSTRAINT fk_staff_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id) ON DELETE CASCADE,
  CONSTRAINT fk_staff_location FOREIGN KEY (location_id) REFERENCES merchant_locations(id) ON DELETE SET NULL,
  CONSTRAINT fk_staff_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE food_listings (
  id CHAR(36) PRIMARY KEY,
  merchant_id CHAR(36) NOT NULL,
  location_id CHAR(36) NOT NULL,
  title VARCHAR(140) NOT NULL,
  description TEXT NOT NULL,
  category ENUM('BAKERY', 'MEALS', 'CAFE', 'GROCERIES', 'DESSERTS') NOT NULL,
  listing_type ENUM('ITEM', 'SURPRISE_BAG') NOT NULL DEFAULT 'ITEM',
  image_url VARCHAR(500) NOT NULL,
  original_price_paise INT NOT NULL,
  discounted_price_paise INT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  total_qty INT NOT NULL,
  available_qty INT NOT NULL,
  reserved_qty INT NOT NULL DEFAULT 0,
  collected_qty INT NOT NULL DEFAULT 0,
  max_per_order INT NOT NULL DEFAULT 5,
  pickup_start DATETIME(3) NOT NULL,
  pickup_end DATETIME(3) NOT NULL,
  prepared_at DATETIME(3) NOT NULL,
  best_before DATETIME(3) NOT NULL,
  allergens_json JSON NOT NULL,
  dietary_tags_json JSON NOT NULL,
  storage_instructions VARCHAR(300) NOT NULL,
  collection_instructions VARCHAR(300) NOT NULL,
  status ENUM('DRAFT', 'ACTIVE', 'PAUSED', 'SOLD_OUT', 'EXPIRED', 'WITHDRAWN', 'MODERATED_BLOCKED') NOT NULL DEFAULT 'ACTIVE',
  moderation_reason VARCHAR(300) NULL,
  version INT NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_listings_discovery (status, pickup_end, available_qty),
  INDEX idx_listings_merchant (merchant_id, status),
  INDEX idx_listings_location (location_id, status),
  INDEX idx_listings_category (category, status),
  CONSTRAINT fk_listings_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id),
  CONSTRAINT fk_listings_location FOREIGN KEY (location_id) REFERENCES merchant_locations(id),
  CONSTRAINT chk_listings_qty_nonneg CHECK (available_qty >= 0 AND reserved_qty >= 0 AND collected_qty >= 0),
  CONSTRAINT chk_listings_qty_balance CHECK (available_qty + reserved_qty + collected_qty <= total_qty),
  CONSTRAINT chk_listings_price CHECK (discounted_price_paise > 0 AND discounted_price_paise < original_price_paise)
) ENGINE=InnoDB;

CREATE TABLE orders (
  id CHAR(36) PRIMARY KEY,
  order_number VARCHAR(32) NOT NULL UNIQUE,
  customer_id CHAR(36) NOT NULL,
  merchant_id CHAR(36) NOT NULL,
  location_id CHAR(36) NOT NULL,
  status ENUM(
    'RESERVED',
    'PAYMENT_PENDING',
    'CONFIRMED',
    'COLLECTED',
    'EXPIRED',
    'CANCELLED',
    'REFUND_REQUIRED',
    'REFUNDED'
  ) NOT NULL DEFAULT 'RESERVED',
  subtotal_paise INT NOT NULL,
  platform_fee_paise INT NOT NULL,
  merchant_payout_paise INT NOT NULL,
  total_paise INT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  reservation_expires_at DATETIME(3) NOT NULL,
  confirmed_at DATETIME(3) NULL,
  collected_at DATETIME(3) NULL,
  collected_by_user_id CHAR(36) NULL,
  cancelled_at DATETIME(3) NULL,
  cancellation_reason VARCHAR(300) NULL,
  qr_nonce CHAR(32) NULL,
  qr_token_hash CHAR(64) NULL UNIQUE,
  pickup_code VARCHAR(12) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_orders_customer (customer_id, created_at),
  INDEX idx_orders_merchant (merchant_id, status, created_at),
  INDEX idx_orders_location (location_id, status),
  INDEX idx_orders_expiry (status, reservation_expires_at),
  INDEX idx_orders_pickup_code (merchant_id, pickup_code),
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES users(id),
  CONSTRAINT fk_orders_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id),
  CONSTRAINT fk_orders_location FOREIGN KEY (location_id) REFERENCES merchant_locations(id),
  CONSTRAINT fk_orders_collector FOREIGN KEY (collected_by_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE order_items (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  listing_id CHAR(36) NOT NULL,
  title_snapshot VARCHAR(140) NOT NULL,
  unit_original_price_paise INT NOT NULL,
  unit_discounted_price_paise INT NOT NULL,
  quantity INT NOT NULL,
  line_total_paise INT NOT NULL,
  food_safety_snapshot_json JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_order_items_order (order_id),
  INDEX idx_order_items_listing (listing_id),
  CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_listing FOREIGN KEY (listing_id) REFERENCES food_listings(id),
  CONSTRAINT chk_order_item_qty CHECK (quantity > 0)
) ENGINE=InnoDB;

CREATE TABLE order_events (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  from_status VARCHAR(32) NULL,
  to_status VARCHAR(32) NOT NULL,
  actor_type ENUM('CUSTOMER', 'MERCHANT', 'ADMIN', 'SYSTEM', 'WEBHOOK') NOT NULL,
  actor_id CHAR(36) NULL,
  reason VARCHAR(300) NULL,
  metadata_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_order_events_order (order_id, created_at),
  CONSTRAINT fk_order_events_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE payment_attempts (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  provider ENUM('RAZORPAY', 'SIMULATED_RAZORPAY') NOT NULL,
  idempotency_key VARCHAR(120) NOT NULL UNIQUE,
  gateway_order_id VARCHAR(120) NOT NULL UNIQUE,
  gateway_payment_id VARCHAR(120) NULL UNIQUE,
  amount_paise INT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  status ENUM('CREATED', 'CAPTURED', 'FAILED', 'REFUND_PENDING', 'REFUNDED') NOT NULL DEFAULT 'CREATED',
  failure_code VARCHAR(80) NULL,
  failure_reason VARCHAR(300) NULL,
  raw_response_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_payment_attempts_order (order_id, status),
  CONSTRAINT fk_payment_attempts_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE payment_webhook_events (
  id CHAR(36) PRIMARY KEY,
  provider ENUM('RAZORPAY', 'SIMULATED_RAZORPAY') NOT NULL,
  provider_event_id VARCHAR(140) NOT NULL,
  event_type VARCHAR(80) NOT NULL,
  gateway_order_id VARCHAR(120) NULL,
  gateway_payment_id VARCHAR(120) NULL,
  signature_valid TINYINT(1) NOT NULL,
  processing_status ENUM('PROCESSED', 'DUPLICATE_IGNORED', 'FAILED') NOT NULL,
  payload_json JSON NOT NULL,
  processed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_webhook_provider_event (provider, provider_event_id),
  INDEX idx_webhook_gateway_order (gateway_order_id)
) ENGINE=InnoDB;

CREATE TABLE refunds (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  payment_attempt_id CHAR(36) NOT NULL,
  gateway_refund_id VARCHAR(120) NULL UNIQUE,
  amount_paise INT NOT NULL,
  reason VARCHAR(300) NOT NULL,
  initiated_by_user_id CHAR(36) NULL,
  status ENUM('PENDING', 'PROCESSED', 'FAILED') NOT NULL DEFAULT 'PENDING',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_refunds_order (order_id),
  CONSTRAINT fk_refunds_order FOREIGN KEY (order_id) REFERENCES orders(id),
  CONSTRAINT fk_refunds_attempt FOREIGN KEY (payment_attempt_id) REFERENCES payment_attempts(id)
) ENGINE=InnoDB;

CREATE TABLE merchant_settlements (
  id CHAR(36) PRIMARY KEY,
  merchant_id CHAR(36) NOT NULL,
  period_start DATETIME(3) NOT NULL,
  period_end DATETIME(3) NOT NULL,
  gross_sales_paise INT NOT NULL,
  platform_commission_paise INT NOT NULL,
  refunds_paise INT NOT NULL DEFAULT 0,
  net_payout_paise INT NOT NULL,
  order_count INT NOT NULL,
  status ENUM('PENDING', 'PROCESSING', 'SETTLED') NOT NULL DEFAULT 'PENDING',
  payout_reference VARCHAR(120) NULL,
  settled_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_settlements_merchant (merchant_id, created_at),
  CONSTRAINT fk_settlements_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id)
) ENGINE=InnoDB;

CREATE TABLE reviews (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL UNIQUE,
  customer_id CHAR(36) NOT NULL,
  merchant_id CHAR(36) NOT NULL,
  location_id CHAR(36) NOT NULL,
  rating TINYINT NOT NULL,
  comment VARCHAR(600) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_reviews_location (location_id, created_at),
  CONSTRAINT fk_reviews_order FOREIGN KEY (order_id) REFERENCES orders(id),
  CONSTRAINT fk_reviews_customer FOREIGN KEY (customer_id) REFERENCES users(id),
  CONSTRAINT fk_reviews_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id),
  CONSTRAINT fk_reviews_location FOREIGN KEY (location_id) REFERENCES merchant_locations(id),
  CONSTRAINT chk_reviews_rating CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB;

CREATE TABLE notifications (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  type VARCHAR(60) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(500) NOT NULL,
  metadata_json JSON NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_notifications_user (user_id, is_read, created_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE support_tickets (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  order_id CHAR(36) NULL,
  merchant_id CHAR(36) NULL,
  category ENUM('ORDER_ISSUE', 'QUALITY_COMPLAINT', 'REFUND_REQUEST', 'ACCOUNT_HELP') NOT NULL,
  subject VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  status ENUM('OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED') NOT NULL DEFAULT 'OPEN',
  resolution_notes TEXT NULL,
  resolved_by_admin_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_tickets_user (user_id, created_at),
  INDEX idx_tickets_status (status, created_at),
  CONSTRAINT fk_tickets_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_tickets_order FOREIGN KEY (order_id) REFERENCES orders(id),
  CONSTRAINT fk_tickets_merchant FOREIGN KEY (merchant_id) REFERENCES merchants(id),
  CONSTRAINT fk_tickets_admin FOREIGN KEY (resolved_by_admin_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE audit_logs (
  id CHAR(36) PRIMARY KEY,
  actor_user_id CHAR(36) NULL,
  actor_role VARCHAR(32) NOT NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(64) NOT NULL,
  before_json JSON NULL,
  after_json JSON NULL,
  ip_address VARCHAR(64) NULL,
  request_id VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_audit_entity (entity_type, entity_id, created_at),
  INDEX idx_audit_actor (actor_user_id, created_at),
  INDEX idx_audit_action (action, created_at)
) ENGINE=InnoDB;

CREATE TABLE background_jobs (
  id CHAR(36) PRIMARY KEY,
  job_type ENUM('EXPIRE_RESERVATION', 'AUTO_REFUND', 'NOTIFY_USER', 'RECONCILE_PAYMENT') NOT NULL,
  dedupe_key VARCHAR(160) NULL UNIQUE,
  payload_json JSON NOT NULL,
  status ENUM('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'DEAD_LETTER') NOT NULL DEFAULT 'PENDING',
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  run_at DATETIME(3) NOT NULL,
  locked_by VARCHAR(100) NULL,
  locked_at DATETIME(3) NULL,
  last_error TEXT NULL,
  completed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_jobs_poll (status, run_at),
  INDEX idx_jobs_lease (status, locked_at)
) ENGINE=InnoDB;
