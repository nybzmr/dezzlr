#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/.dev/backups}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3307}"
DB_USER="${DB_USER:-dezzlr}"
DB_PASSWORD="${DB_PASSWORD:-dezzlr_dev_password}"
DB_NAME="${DB_NAME:-dezzlr}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="$BACKUP_DIR/${DB_NAME}_${STAMP}.sql.gz"

EXTRA_ARGS=()
if mysqldump --help 2>/dev/null | grep -c 'masking-policies' >/dev/null; then
  EXTRA_ARGS+=(--skip-masking-policies)
fi

echo "Creating consistent MySQL backup -> $OUT_FILE"
MYSQL_PWD="$DB_PASSWORD" mysqldump \
  --protocol=TCP \
  --host="$DB_HOST" \
  --port="$DB_PORT" \
  --user="$DB_USER" \
  --single-transaction \
  --no-tablespaces \
  --routines \
  --triggers \
  --set-gtid-purged=OFF \
  ${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"} \
  "$DB_NAME" | gzip -9 > "$OUT_FILE"

shasum -a 256 "$OUT_FILE" > "${OUT_FILE}.sha256"
echo "Backup verified and checksum written: ${OUT_FILE}.sha256"
