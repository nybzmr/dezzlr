#!/usr/bin/env bash
# Invoke from a verified release directory as a restricted operator.
set -euo pipefail
. deploy/host.sh
case "${1:-}" in
  metrics) exec node deploy/metrics.mjs ;;
  watch) exec node deploy/watch.mjs ;;
  verify|backup|hourly|bootstrap|release|rollback) lock=operations ;;
  binlog) lock=binlog ;;
  *) exit 2 ;;
esac
exec 9>"/run/lock/${COMPOSE_PROJECT_NAME}-$lock.lock"
flock -w 30 9 || { node deploy/watch.mjs backup-failed; exit 1; }
current=/opt/dezzlr/current
case "$1" in
  bootstrap|release|rollback)
    [[ ${EDGE_FENCED:-} == yes ]] || { echo 'Fence ingress and pause reservations first' >&2; exit 2; }
    if [[ $1 == bootstrap ]]; then
      [[ ! -e $current && ! -L $current ]] || exit 2
    else
      node deploy/release.mjs change
    fi
    # ECR credential helper uses the launch role. No password in argv.
    docker compose pull
    docker pull "$RESTIC_IMAGE"
    if [[ $1 == bootstrap ]]; then
      docker compose up --no-build --wait --wait-timeout 180 mysql
      node deploy/schema.mjs bootstrap
    else
      # Use the running release's file utility and credentials for this copy.
      # Deliberately leave writers stopped on any failure.
      (cd -P "$current" && . deploy/host.sh && bash deploy/recovery.sh maintenance)
      node deploy/schema.mjs gate
    fi
    docker compose up --no-build --wait --wait-timeout 180
    node deploy/watch.mjs check
    docker compose exec -T web caddy validate --config /etc/caddy/Caddyfile
    bash deploy/recovery.sh hourly
    bash deploy/recovery.sh binlog
    bash deploy/recovery.sh verify
    echo 'Keep ingress fenced until smoke checks and current symlink activation.'
    ;;
  *)
    [[ $(pwd -P) == "$(readlink -f "$current")" ]] || exit 2
    if ! bash deploy/recovery.sh "$1"; then
      node deploy/watch.mjs backup-failed
      exit 1
    fi
    if [[ $1 == binlog ]]; then
      PUBLISH_RECOVERY=yes bash deploy/recovery.sh verify || { node deploy/watch.mjs backup-failed; exit 1; }
    fi
    ;;
esac
