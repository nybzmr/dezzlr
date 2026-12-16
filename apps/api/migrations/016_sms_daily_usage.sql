-- Aggregate paid requests only. No recipient or message data is needed.
CREATE TABLE IF NOT EXISTS sms_daily_usage (
  ist_day DATE PRIMARY KEY,
  requests SMALLINT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB;
