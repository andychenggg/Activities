#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CLIENT_DIR="$REPO_ROOT/client"

BACKEND_URL="http://localhost:3002/"
FRONTEND_HOST="${FRONTEND_HOST:-127.0.0.1}"
FRONTEND_PORT="${FRONTEND_PORT:-5173}"

echo "==> Starting development backend container..."
docker compose -f "$REPO_ROOT/docker-compose.dev.yml" stop server >/dev/null 2>&1 || true
docker compose -f "$REPO_ROOT/docker-compose.dev.yml" build server
docker compose -f "$REPO_ROOT/docker-compose.dev.yml" run --rm --no-deps server \
  node scripts/migrate-db.js --db /data/accounting-dev.db
docker compose -f "$REPO_ROOT/docker-compose.dev.yml" up -d

echo "==> Backend: $BACKEND_URL"
if command -v curl >/dev/null 2>&1; then
  curl -fsS "$BACKEND_URL" >/dev/null || {
    echo "Backend container started, but $BACKEND_URL is not responding yet."
  }
fi

echo "==> Releasing frontend port $FRONTEND_PORT if it is already in use..."
if command -v fuser >/dev/null 2>&1; then
  fuser -k "${FRONTEND_PORT}/tcp" >/dev/null 2>&1 || true
fi

echo "==> Starting frontend dev server..."
echo "==> Frontend: http://$FRONTEND_HOST:$FRONTEND_PORT/"
echo "==> API base comes from client/.env.development"
echo

cd "$CLIENT_DIR"
npm run dev -- --host "$FRONTEND_HOST" --port "$FRONTEND_PORT" --strictPort
