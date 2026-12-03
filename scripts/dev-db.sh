#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEV_MYSQL_DIR="$ROOT_DIR/.dev/mysql"
DATA_DIR="$DEV_MYSQL_DIR/data"
PID_FILE="$DEV_MYSQL_DIR/mysql.pid"
SOCK_FILE="$DEV_MYSQL_DIR/mysql.sock"
LOG_FILE="$DEV_MYSQL_DIR/mysql.log"
PORT="${DB_PORT:-3307}"
MYSQL_BASE="${MYSQL_BASE:-/opt/homebrew/opt/mysql}"

if ! command -v mysqld >/dev/null 2>&1; then
  echo "Error: mysqld not found in PATH. Install MySQL or use Docker Compose." >&2
  exit 1
fi

is_running() {
  if [[ -f "$PID_FILE" ]]; then
    local pid
    pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

init_if_needed() {
  mkdir -p "$DEV_MYSQL_DIR"
  if [[ ! -d "$DATA_DIR/mysql" ]]; then
    echo "Initializing project-local MySQL data directory in $DATA_DIR..."
    rm -rf "$DATA_DIR"
    mkdir -p "$DATA_DIR"
    mysqld --no-defaults \
      --initialize-insecure \
      --datadir="$DATA_DIR" \
      --basedir="$MYSQL_BASE" >"$DEV_MYSQL_DIR/init.log" 2>&1
  fi
}

bootstrap_db() {
  mysql --protocol=TCP -h 127.0.0.1 -P "$PORT" -u root <<'SQL'
CREATE DATABASE IF NOT EXISTS dezzlr CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS dezzlr_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'dezzlr'@'127.0.0.1' IDENTIFIED BY 'dezzlr_dev_password';
CREATE USER IF NOT EXISTS 'dezzlr'@'localhost' IDENTIFIED BY 'dezzlr_dev_password';
GRANT ALL PRIVILEGES ON dezzlr.* TO 'dezzlr'@'127.0.0.1';
GRANT ALL PRIVILEGES ON dezzlr.* TO 'dezzlr'@'localhost';
GRANT ALL PRIVILEGES ON dezzlr_test.* TO 'dezzlr'@'127.0.0.1';
GRANT ALL PRIVILEGES ON dezzlr_test.* TO 'dezzlr'@'localhost';
FLUSH PRIVILEGES;
SQL
}

start_db() {
  if is_running; then
    echo "Local MySQL already running (PID $(cat "$PID_FILE")) on 127.0.0.1:$PORT"
    bootstrap_db
    return 0
  fi

  init_if_needed
  echo "Starting project-local MySQL on 127.0.0.1:$PORT..."
  nohup mysqld --no-defaults \
    --datadir="$DATA_DIR" \
    --basedir="$MYSQL_BASE" \
    --port="$PORT" \
    --bind-address=127.0.0.1 \
    --socket="$SOCK_FILE" \
    --pid-file="$PID_FILE" \
    --mysqlx=0 \
    --innodb-buffer-pool-size=256M \
    --max-connections=250 \
    --default-time-zone=+00:00 \
    --log-error="$LOG_FILE" \
    >/dev/null 2>&1 &

  for _ in $(seq 1 50); do
    if mysqladmin --protocol=TCP -h 127.0.0.1 -P "$PORT" -u root ping >/dev/null 2>&1; then
      bootstrap_db
      echo "Local MySQL is ready on 127.0.0.1:$PORT (databases: dezzlr, dezzlr_test)"
      return 0
    fi
    sleep 0.2
  done

  echo "MySQL failed to become ready. Log output:" >&2
  tail -n 40 "$LOG_FILE" >&2 || true
  exit 1
}

stop_db() {
  if ! is_running; then
    echo "Local MySQL is not running."
    return 0
  fi
  local pid
  pid="$(cat "$PID_FILE")"
  echo "Stopping local MySQL (PID $pid)..."
  mysqladmin --protocol=TCP -h 127.0.0.1 -P "$PORT" -u root shutdown >/dev/null 2>&1 || kill "$pid" 2>/dev/null || true
  for _ in $(seq 1 30); do
    if ! kill -0 "$pid" 2>/dev/null; then
      rm -f "$PID_FILE" "$SOCK_FILE"
      echo "Local MySQL stopped."
      return 0
    fi
    sleep 0.2
  done
  kill -9 "$pid" 2>/dev/null || true
  rm -f "$PID_FILE" "$SOCK_FILE"
  echo "Local MySQL force stopped."
}

status_db() {
  if is_running; then
    echo "RUNNING (PID $(cat "$PID_FILE"), port $PORT)"
  else
    echo "STOPPED"
    return 1
  fi
}

case "${1:-start}" in
  start) start_db ;;
  stop) stop_db ;;
  restart) stop_db; start_db ;;
  status) status_db ;;
  reset) stop_db; rm -rf "$DATA_DIR" "$LOG_FILE"; start_db ;;
  *)
    echo "Usage: $0 {start|stop|restart|status|reset}" >&2
    exit 2
    ;;
esac
