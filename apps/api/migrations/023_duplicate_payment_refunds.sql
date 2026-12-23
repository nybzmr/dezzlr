-- A second capture is a separate liability, never a refund of the original sale.
CREATE TABLE duplicate_payment_refunds (
  id CHAR(36) PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  payment_attempt_id CHAR(36) NOT NULL,
  gateway_payment_id VARCHAR(120) NOT NULL UNIQUE,
  amount_paise INT NOT NULL CHECK (amount_paise > 0),
  status ENUM('PENDING','PROCESSED','FAILED') NOT NULL DEFAULT 'PENDING',
  gateway_refund_id VARCHAR(120) NULL UNIQUE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (order_id, payment_attempt_id) REFERENCES payment_attempts(order_id, id)
) ENGINE=InnoDB;
