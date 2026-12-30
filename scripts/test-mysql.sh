#!/usr/bin/env bash
# Each run owns a new schema and temporary upload trees. Never reset a caller's DB.
set -euo pipefail
export NODE_ENV=test DB_HOST=127.0.0.1 DB_NAME=dezzlr_test DB_USER=dezzlr DB_SSL_MODE=disabled
export PAYMENT_PROVIDER=simulated_razorpay SMS_PROVIDER=console GOOGLE_AUTH_MODE=simulated
export EMAIL_PROVIDER=console SMS_ALERT_WEBHOOK_URL='' PUSH_DELIVERY_ENABLED=false
MYSQL_PASSWORD=$(openssl rand -hex 24)
export MYSQL_PASSWORD
export DB_PASSWORD="$MYSQL_PASSWORD"
container=$(docker run --rm -d -p 127.0.0.1::3306 -e MYSQL_RANDOM_ROOT_PASSWORD=yes \
  -e MYSQL_DATABASE="$DB_NAME" -e MYSQL_USER="$DB_USER" -e MYSQL_PASSWORD mysql:8.4@sha256:40cbe63f35f4ebcf8261d4bf3eceabce8a7d0043fef38b36315206a0c91a60ea)
trap 'docker stop "$container" >/dev/null' EXIT
port=$(docker port "$container" 3306/tcp)
[[ "$port" =~ ^127\.0\.0\.1:([0-9]+)$ ]]
export DB_PORT="${BASH_REMATCH[1]}"
for ((i=0; i<60; i++)); do
  if docker exec "$container" mysqladmin ping -h 127.0.0.1 --silent >/dev/null 2>&1; then
    "$@"
    exit 0
  fi
  sleep 1
done
echo 'MySQL startup timed out' >&2
exit 1
