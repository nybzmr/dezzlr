#!/usr/bin/env bash
# Run from the release root with an explicit Compose project and environment.
set -euo pipefail
umask 077
: "${COMPOSE_PROJECT_NAME:?}" "${COMPOSE_ENV_FILES:?}" "${RESTIC_PASSWORD:?}"
mounts=()
case "${RESTIC_REPOSITORY:?}" in
  s3:https://s3.ap-south-1.amazonaws.com/*)
    [[ $COMPOSE_PROJECT_NAME == dezzlr-staging || $COMPOSE_PROJECT_NAME == dezzlr-production ]] || exit 2
    [[ ${RESTIC_REPOSITORY##*/} == "$COMPOSE_PROJECT_NAME" ]] || exit 2
    # Restic alone uses host networking for IMDSv2 (hop limit one).
    mounts=(--network host -e AWS_DEFAULT_REGION=ap-south-1) ;;
  /repo) [[ $COMPOSE_PROJECT_NAME == dezzlr-test-* ]] || exit 2
         mounts=(-v "$COMPOSE_PROJECT_NAME-repo:/repo") ;;
  *) echo 'Expected remote S3 HTTPS repository' >&2; exit 2 ;;
esac
# Never back up or restore a local sidecar for an externally hosted API.
docker compose config --format json | node -e '
  const db = JSON.parse(require("fs").readFileSync(0, "utf8")).services.api.environment;
  if (db.DB_HOST !== "mysql" || Number(db.DB_PORT) !== 3306) {
    console.error("Bundled MySQL recovery only");
    process.exit(1);
  }'
image=${RESTIC_IMAGE:?}
if [[ $RESTIC_REPOSITORY != /repo ]]; then
  [[ $image =~ ^restic/restic@sha256:[0-9a-f]{64}$ ]] || exit 2
fi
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
cache="$COMPOSE_PROJECT_NAME-restic-cache"
restic() {
  docker run --rm -v "$work:/snapshot" "${mounts[@]}" -e RESTIC_REPOSITORY -e RESTIC_PASSWORD \
    -v "$cache:/cache" "$image" --cache-dir /cache/restic "$@"
}
save_snapshot() {
  # Fresh scratch files have no reusable parent. Skip parent discovery while
  # retaining repository deduplication. Publish an ID only after a clean exit.
  local id
  id=$(restic backup --json --force --tag "$1" --host "$COMPOSE_PROJECT_NAME" /snapshot |
    node deploy/verify-chain.mjs saved)
  [[ $id =~ ^[a-f0-9]{64}$ ]] || exit 1
  docker run --rm --network none -v "$cache:/cache" --entrypoint sh "$image" -ec '
    umask 077
    tmp=$(mktemp /cache/id.XXXXXX)
    echo "$2" > "$tmp"
    mv "$tmp" "/cache/$1.id"' sh "$1" "$id"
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
  hourly|backup|maintenance)
    running=$(docker compose ps --status running -q api)
    [[ -n $running ]] || exit 1
    docker compose exec -T api sh -ec 'test "$DB_HOST" = mysql && test "$DB_PORT" = 3306'
    if [[ $1 != hourly ]]; then
      if [[ $1 == backup ]]; then restart=true; fi
      docker compose stop api
    fi
    # SOURCE coordinates require privileges unavailable to the application user.
    docker compose exec -T mysql sh -ec '
      MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -u root --single-transaction --source-data=2 \
        --flush-logs --hex-blob --no-tablespaces --set-gtid-purged=OFF "$MYSQL_DATABASE"' |
      scratch 'cat > /snapshot/db.sql'
    scratch 'grep "^-- CHANGE REPLICATION SOURCE TO " /snapshot/db.sql > /snapshot/source'
    database mysql -Nse 'SELECT @@server_uuid, UTC_TIMESTAMP()' | scratch 'cat >> /snapshot/source'
    files tar cf - private-uploads public-media | scratch 'cat > /snapshot/files.tar'
    if $restart; then
      docker compose start api
      restart=false
      docker compose up --no-recreate --no-deps --wait api
    fi
    save_snapshot full
    ;;
  binlog)
    # Rotate before copying. Ignore the final (active) file. Recopy recent
    # closed logs for overlap across missed ticks and natural rotations.
    stamp=$(database mysql -Nse 'SELECT @@server_uuid, UTC_TIMESTAMP()')
    listing=$(docker compose exec -T mysql sh -ec '
      MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root -Nse "FLUSH BINARY LOGS; SHOW BINARY LOGS"')
    logs=()
    while read -r name _; do
      [[ $name =~ ^binlog\.[0-9]+$ ]] || exit 1
      logs+=("/var/lib/mysql/$name")
    done < <(printf '%s\n' "$listing" | sed '$d' | tail -16)
    [[ ${#logs[@]} -gt 0 ]] || exit 1
    last=${logs[${#logs[@]}-1]}
    printf '%s\t%s\n' "$stamp" "${last##*/}" | scratch 'cat > /snapshot/server'
    docker run --rm --volumes-from "$(docker compose ps -q mysql):ro" -v "$work:/snapshot" \
      --entrypoint cp "$image" "${logs[@]}" /snapshot/
    save_snapshot binlog
    ;;
  verify)
    # Local IDs are hints only. Fetch both exact snapshot records without
    # cache and validate their project, tags, order and ages before use.
    pair=$(docker run --rm --network none -v "$cache:/cache:ro" --entrypoint cat "$image" \
      /cache/full.id /cache/binlog.id)
    full=${pair%%$'\n'*}
    logs=${pair#*$'\n'}
    [[ $full =~ ^[a-f0-9]{64}$ && $logs =~ ^[a-f0-9]{64}$ && $full != "$logs" ]] || exit 1
    ids=$(restic --no-cache snapshots --json "$full" "$logs" | node deploy/verify-chain.mjs ids)
    [[ $ids == "$full $logs" ]] || exit 1
    source=$(restic dump "$full" /snapshot/source)
    server=$(restic dump "$logs" /snapshot/server)
    restic ls --json "$logs" | node deploy/verify-chain.mjs "$source" "$server"
    # The off-host probe reads only the verified rotation time, never database bytes.
    if [[ ${PUBLISH_RECOVERY:-} == yes && $RESTIC_REPOSITORY != /repo ]]; then
      bucket=${RESTIC_REPOSITORY#s3:https://s3.ap-south-1.amazonaws.com/}
      printf '%s' "$server" | cut -f2 | aws s3 cp - "s3://${bucket%%/*}/health/rotation" --only-show-errors
    fi
    ;;
  extract)
    [[ ! -t 1 ]] || { echo 'Redirect to a protected file' >&2; exit 2; }
    case "${3:?source, server or binlog filename required}" in
      source) tag=full ;;
      server) tag=binlog ;;
      *) [[ $3 =~ ^binlog\.[0-9]+$ ]] || exit 2; tag=binlog ;;
    esac
    restic dump --host "$COMPOSE_PROJECT_NAME" --tag "$tag" "${2:?snapshot ID required}" "/snapshot/$3"
    ;;
  restore)
    if [[ $RESTIC_REPOSITORY != /repo ]]; then
      [[ ${2:-} =~ ^[0-9a-f]{64}$ ]] || exit 2
      restic snapshots --json --host "$COMPOSE_PROJECT_NAME" --tag full | node -e '
        const snapshots = JSON.parse(require("fs").readFileSync(0,"utf8"));
        if (!snapshots.some(s => s.id === process.argv[1])) process.exit(1)' "$2"
    fi
    running=$(docker compose ps --status running -q api)
    [[ -z $running ]] || exit 1
    tables=$(echo 'SHOW TABLES' | database mysql -N)
    [[ -z $tables ]] || { echo 'Restore requires an empty database' >&2; exit 1; }
    files sh -ec 'test -z "$(ls -A private-uploads)" && test -z "$(ls -A public-media)"'
    restic restore --host "$COMPOSE_PROJECT_NAME" --tag full "${2:?snapshot ID required}" --target / --verify
    scratch 'test -s /snapshot/db.sql && test -s /snapshot/files.tar'
    scratch 'cat /snapshot/db.sql' | database mysql
    scratch 'cat /snapshot/files.tar' | files tar xf -
    ;;
  *) echo 'Expected init, hourly, binlog, backup, verify, extract ID FILE, snapshots, check or restore ID' >&2; exit 2 ;;
esac
