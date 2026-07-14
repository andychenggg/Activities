#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SOURCE_DB="${1:-$REPO_ROOT/server/db-data/accounting.db}"
SOURCE_DB="$(readlink -f "$SOURCE_DB")"
SOURCE_DIR="$(dirname "$SOURCE_DB")"
SOURCE_NAME="$(basename "$SOURCE_DB")"

if [[ ! -f "$SOURCE_DB" ]]; then
  echo "数据库不存在: $SOURCE_DB" >&2
  exit 1
fi

echo "==> 只读来源: $SOURCE_DB"
echo "==> 创建临时副本并演练 migration，不会写入来源数据库"
docker run --rm \
  --network none \
  -v "$REPO_ROOT/server:/app:ro" \
  -v "$SOURCE_DIR:/source:ro" \
  -w /app \
  node:20 \
  node scripts/migrate-db.js --db "/source/$SOURCE_NAME" --dry-run
