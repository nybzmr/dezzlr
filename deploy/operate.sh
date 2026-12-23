#!/usr/bin/env bash
# Linux host entry point. Only an operator should invoke release.
set -euo pipefail
: "${COMPOSE_PROJECT_NAME:?}" "${COMPOSE_ENV_FILES:?}" "${OPS_ALERT_URL:?}"
[[ $COMPOSE_ENV_FILES == /* && -f $COMPOSE_ENV_FILES ]] || exit 2
case "${1:-}" in
  watch) exec node deploy/watch.mjs ;;
  verify|backup|hourly|release) lock=operations ;;
  binlog) lock=binlog ;;
  *) exit 2 ;;
esac
exec 9>"/run/lock/${COMPOSE_PROJECT_NAME}-$lock.lock"
if ! flock -n 9; then
  node deploy/watch.mjs backup-failed
  exit 1
fi
action=$1
if [[ $1 == release ]]; then
  action=backup
  docker compose config --quiet
  docker compose build
fi
if ! bash deploy/recovery.sh "$action"; then
  node deploy/watch.mjs backup-failed
  exit 1
fi
if [[ $1 == release ]]; then
  docker compose up --no-build --wait --wait-timeout 180
  node deploy/watch.mjs
fi
