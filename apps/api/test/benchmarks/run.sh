#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export BENCH_DB=$(openssl rand -hex 24)
export BENCH_ACCESS=$(openssl rand -hex 32)
export BENCH_HOOK=$(openssl rand -hex 32)
project=dzbench$(openssl rand -hex 6)
stack() { docker compose --env-file /dev/null -p "$project" -f ../../../../deploy/benchmark.yml "$@"; }
trap 'stack down -v --rmi local' EXIT
docker info --format 'Engine {{.ServerVersion}} CPUs {{.NCPU}} bytes {{.MemTotal}}'
stack up --build --detach --wait
export API_ID=$(stack ps -q api)
export MYSQL_ID=$(stack ps -q mysql)
docker inspect --format '{{.Image}} cpu={{.HostConfig.NanoCpus}} memory={{.HostConfig.Memory}}' "$API_ID" "$MYSQL_ID"
limits=$(docker inspect --format '{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}' "$API_ID")
[[ "$limits" == "2000000000 4294967296" ]] || { echo "Unexpected API resource limits: $limits" >&2; exit 1; }
image=$(docker inspect --format '{{.Image}}' "$API_ID")
export API_ADDRESS=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$API_ID")
node host.mjs "$(stack port api 3001)" run --rm -i --network "${project}_default" \
  -e BENCH_DB -e BENCH_ACCESS -e BENCH_HOOK -e BENCH_PAGE -e API_ADDRESS \
  --mount "type=bind,source=$PWD,target=/app/apps/api/test/benchmarks,readonly" \
  "$image" node apps/api/test/benchmarks/run.mjs
