#!/usr/bin/env bash
# Run from the release root with an explicit Compose project and environment.
set -euo pipefail
umask 077
: "${COMPOSE_PROJECT_NAME:?}" "${COMPOSE_ENV_FILES:?}" "${RESTIC_PASSWORD:?}"
mounts=()
case "${RESTIC_REPOSITORY:?}" in
  s3:https://*) : "${AWS_ACCESS_KEY_ID:?}" "${AWS_SECRET_ACCESS_KEY:?}" ;;
  /repo) [[ $COMPOSE_PROJECT_NAME == dezzlr-test-* ]] || exit 2
         mounts=(-v "$COMPOSE_PROJECT_NAME-repo:/repo") ;;
  *) echo 'Expected remote S3 HTTPS repository' >&2; exit 2 ;;
esac
image=restic/restic:0.18.0
work=$(docker volume create)
scratch() {
  docker run --rm -i -v "$work:/snapshot" --entrypoint sh "$image" -ec "$1"
}
restart=false
cleanup() {
  if $restart; then docker compose start api || echo 'API restart failed' >&2; fi
  docker volume rm "$work" >/dev/null
}
trap cleanup EXIT
restic() {
  docker run --rm -v "$work:/snapshot" "${mounts[@]}" -e RESTIC_REPOSITORY -e RESTIC_PASSWORD \
    -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY "$image" --no-cache "$@"
}
database() {
  docker compose exec -T mysql sh -ec 'export MYSQL_PWD="$MYSQL_PASSWORD"
    exec "$@" -u "$MYSQL_USER" "$MYSQL_DATABASE"' sh "$@"
}
files() {
  docker compose run --rm --no-deps -T api sh -ec 'cd /var/dezzlr; exec "$@"' sh "$@"
}
case "${1:-}" in
  init|snapshots|check) restic "$1" ;;
  backup)
    running=$(docker compose ps --status running -q api)
    [[ -n $running ]] || exit 1
    restart=true
    docker compose stop api
    database mysqldump --single-transaction --hex-blob --no-tablespaces --set-gtid-purged=OFF | scratch 'cat > /snapshot/db.sql'
    files tar cf - private-uploads public-media | scratch 'cat > /snapshot/files.tar'
    docker compose start api
    restart=false
    docker compose up --no-recreate --no-deps --wait api
    restic backup --host "$COMPOSE_PROJECT_NAME" /snapshot
    ;;
  restore)
    running=$(docker compose ps --status running -q api)
    [[ -z $running ]] || exit 1
    tables=$(echo 'SHOW TABLES' | database mysql -N)
    [[ -z $tables ]] || { echo 'Restore requires an empty database' >&2; exit 1; }
    files sh -ec 'test -z "$(ls -A private-uploads)" && test -z "$(ls -A public-media)"'
    restic restore "${2:?snapshot ID required}" --target / --verify
    scratch 'test -s /snapshot/db.sql && test -s /snapshot/files.tar'
    scratch 'cat /snapshot/db.sql' | database mysql
    scratch 'cat /snapshot/files.tar' | files tar xf -
    ;;
  *) echo 'Expected init, backup, snapshots, check or restore ID' >&2; exit 2 ;;
esac
