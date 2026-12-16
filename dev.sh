#!/usr/bin/env bash
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"

log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[!] %s\033[0m\n' "$*"; }

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Error: '$1' is required but not installed." >&2
    exit 1
  fi
}

require_cmd node
require_cmd npm

log "Checking MySQL availability on localhost:3306"
if ! (echo > /dev/tcp/localhost/3306) 2>/dev/null; then
  warn "MySQL is not reachable on localhost:3306."
  echo "Start MySQL first, e.g.: docker compose up -d db"
  echo "Then re-run: ./dev.sh"
  exit 1
fi

setup_env() {
  local env_file="$1"
  local example_file="${env_file}.example"
  if [ ! -f "$env_file" ]; then
    if [ -f "$example_file" ]; then
      cp "$example_file" "$env_file"
      echo "Created $env_file from $example_file."
    else
      warn "No $example_file found; skipping env setup."
    fi
  fi
}

setup_env "$BACKEND_DIR/.env"
setup_env "$FRONTEND_DIR/.env"

echo
echo "IMPORTANT: Ensure backend/.env has valid MySQL credentials (DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME)."

log "Installing backend dependencies"
(cd "$BACKEND_DIR" && npm install)

log "Installing frontend dependencies"
(cd "$FRONTEND_DIR" && npm install)

log "Running backend migrations"
if (cd "$BACKEND_DIR" && npm run migrate); then
  log "Migrations completed."
  log "Seeding admin (optional)"
  (cd "$BACKEND_DIR" && npm run seed:admin) || warn "Admin seed skipped/failed."
else
  warn "Migration failed. Check backend/.env credentials and MySQL access."
  echo "You can retry migration later: cd backend && npm run migrate"
  exit 1
fi

log "Starting backend (port 4000) and frontend (port 5173)"
(cd "$BACKEND_DIR" && npm run dev) &
BACKEND_PID=$!

(cd "$FRONTEND_DIR" && npm run dev) &
FRONTEND_PID=$!

cleanup() {
  log "Stopping backend and frontend..."
  kill "$BACKEND_PID" 2>/dev/null || true
  kill "$FRONTEND_PID" 2>/dev/null || true
  wait "$BACKEND_PID" 2>/dev/null || true
  wait "$FRONTEND_PID" 2>/dev/null || true
}
trap cleanup INT TERM EXIT

wait
