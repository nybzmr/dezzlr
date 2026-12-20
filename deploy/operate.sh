#!/usr/bin/env bash
# Linux host entry point. Only an operator should invoke release.
set -euo pipefail
: "${COMPOSE_PROJECT_NAME:?}" "${COMPOSE_ENV_FILES:?}" "${OPS_ALERT_URL:?}"
[[ $COMPOSE_ENV_FILES == /* && -f $COMPOSE_ENV_FILES ]] || exit 2
case "${1:-}" in
  watch) exec node deploy/watch.mjs ;;
  backup|release) ;;
  *) exit 2 ;;
esac
exec 9>"/run/lock/${COMPOSE_PROJECT_NAME}-operations.lock"
flock -n 9 || exit 1
if [[ $1 == release ]]; then
  docker compose config --quiet
  docker compose build
fi
if ! bash deploy/recovery.sh backup; then
  node deploy/watch.mjs backup-failed
  exit 1
fi
if [[ $1 == release ]]; then
  docker compose up --no-build --wait --wait-timeout 180
  node deploy/watch.mjs
fi
