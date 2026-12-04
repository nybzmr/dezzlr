#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <path/to/backup.sql.gz> [target_db_name]" >&2
  exit 2
fi

IN_FILE="$1"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3307}"
DB_USER="${DB_USER:-dezzlr}"
DB_PASSWORD="${DB_PASSWORD:-dezzlr_dev_password}"
TARGET_DB="${2:-${DB_NAME:-dezzlr}}"

if [[ -f "${IN_FILE}.sha256" ]]; then
  shasum -a 256 -c "${IN_FILE}.sha256"
fi

echo "Restoring $IN_FILE into database '$TARGET_DB' on $DB_HOST:$DB_PORT..."
gzip -dc "$IN_FILE" | MYSQL_PWD="$DB_PASSWORD" mysql \
  --protocol=TCP \
  --host="$DB_HOST" \
  --port="$DB_PORT" \
  --user="$DB_USER" \
  "$TARGET_DB"

echo "Restore complete."
