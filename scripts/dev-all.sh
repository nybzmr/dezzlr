#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

bash scripts/dev-db.sh start
npm run db:migrate
npm run db:seed
npm run build:shared

echo "Starting API (:3001), Customer (:5173), Merchant (:5174), and Admin (:5175)..."
trap 'kill 0' EXIT INT TERM

npm run dev:api &
npm run dev:customer &
npm run dev:merchant &
npm run dev:admin &

wait
