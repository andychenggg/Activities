#!/usr/bin/env bash
# 在执行方动手之前记录基线（生产容器、生产库目录），供 acceptance.sh 第 5、9 项比对。
# 用法（仓库根目录）：bash future/dev-backend-and-plan-status/acceptance/capture-baseline.sh
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel)"
OUT="$ROOT/future/dev-backend-and-plan-status/acceptance/baseline.env"
cd "$ROOT"
{
  echo "# 基线：$(date '+%Y-%m-%d %H:%M:%S %z')，HEAD $(git rev-parse --short HEAD)"
  echo "BASELINE_EPOCH=$(date +%s)"
  echo "PROD_IMAGE=$(docker inspect -f '{{.Image}}' activities-server-1)"
  echo "PROD_STARTED_AT=$(docker inspect -f '{{.State.StartedAt}}' activities-server-1)"
  echo "PROD_DB_INODE=$(stat -c %i server/db-data/accounting.db)"
  echo "PROD_DB_FILES='$(ls -1 server/db-data | tr '\n' ' ' | sed 's/ $//')'"
  echo "DEV_DB_BACKUPS_BEFORE='$(ls -1 server/db-data-dev | grep -c '^accounting-dev.db.bak' || true)'"
} > "$OUT"
cat "$OUT"
