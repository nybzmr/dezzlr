ALTER TABLE platform_settings
  ADD max_order_value_paise INT UNSIGNED NOT NULL DEFAULT 30000,
  ADD max_daily_orders INT UNSIGNED NOT NULL DEFAULT 15,
  ADD max_active_shops INT UNSIGNED NOT NULL DEFAULT 5,
  ADD reservations_paused BOOLEAN NOT NULL DEFAULT FALSE,
  ADD invite_only BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE pilot_daily_usage (
  ist_day DATE PRIMARY KEY, reservations INT UNSIGNED NOT NULL
) ENGINE=InnoDB;

INSERT INTO pilot_daily_usage
SELECT DATE(created_at + INTERVAL 330 MINUTE), COUNT(*) FROM orders
GROUP BY DATE(created_at + INTERVAL 330 MINUTE);

CREATE TABLE pickup_attempt_budget (
  merchant_id CHAR(36) NOT NULL, hour_start DATETIME NOT NULL, attempts INT UNSIGNED NOT NULL,
  PRIMARY KEY (merchant_id, hour_start)
) ENGINE=InnoDB;

-- Old owner notifications and queued pushes could disclose still-live tickets.
UPDATE notifications SET body='Open Orders for details.', metadata_json=JSON_REMOVE(metadata_json,'$.pickupCode')
WHERE type IN ('NEW_RESERVATION_CONFIRMED','RESERVATION_CONFIRMED','PICKUP_REMINDER');
UPDATE background_jobs SET payload_json=JSON_REMOVE(JSON_SET(payload_json,'$.body','Open Orders for details.'),
  '$.metadata.pickupCode','$.pickupCode')
WHERE job_type IN ('NOTIFY_USER','PICKUP_REMINDER') AND
  (payload_json->>'$.type' IN ('NEW_RESERVATION_CONFIRMED','RESERVATION_CONFIRMED','PICKUP_REMINDER')
    OR job_type='PICKUP_REMINDER');
-- Rotate previously disclosed credentials. Existing QR signatures remain valid.
UPDATE orders SET pickup_code=UPPER(HEX(RANDOM_BYTES(6))) WHERE status='CONFIRMED';

CREATE TABLE consent_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id CHAR(36) NOT NULL, purpose ENUM('ALERTS','PRIVACY_NOTICE') NOT NULL,
  version VARCHAR(40) NOT NULL, granted BOOLEAN NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX consent_user (user_id,purpose,id)
) ENGINE=InnoDB;
ALTER TABLE users
  ADD pilot_invited BOOLEAN NOT NULL DEFAULT FALSE,
  ADD deleted_at DATETIME(3) NULL,
  ALTER COLUMN notifications_enabled SET DEFAULT 0;
UPDATE users SET notifications_enabled=0 WHERE role='CUSTOMER';
UPDATE push_tokens p JOIN users u ON u.id=p.user_id SET p.is_active=0 WHERE u.role='CUSTOMER';

ALTER TABLE food_listings ADD safety_blocked_at DATETIME(3) NULL;
ALTER TABLE orders ADD safety_cancelled_at DATETIME(3) NULL;
UPDATE food_listings SET safety_blocked_at=NOW(3) WHERE status='MODERATED_BLOCKED';
