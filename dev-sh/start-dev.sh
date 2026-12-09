#!/usr/bin/env bash
# 开发环境一键启动。
#
#   master 工作区：bash dev-sh/start-dev.sh
#     迁移共享开发库、重建共享开发后端容器（3002），在 5173 启动 Vite。
#
#   git worktree：bash dev-sh/start-dev.sh [--own-backend]
#     不动共享后端和 5173，在 5174-5179 中取第一个空闲端口启动 Vite；
#     前端以 VITE_API_BASE=/api 启动，由 Vite 代理转发到后端，Mac 隧道只需转发这个前端端口。
#     默认代理到共享开发后端 3002（只改前端时使用）；
#     --own-backend 用本 worktree 的代码另起一个后端容器（3003-3009）和开发库副本，
#     未合并的 migration 只跑在副本上，不影响共享开发库。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CLIENT_DIR="$REPO_ROOT/client"
COMPOSE_FILE="$REPO_ROOT/docker-compose.dev.yml"
FRONTEND_HOST="${FRONTEND_HOST:-127.0.0.1}"

OWN_BACKEND=0
for arg in "$@"; do
  case "$arg" in
    --own-backend) OWN_BACKEND=1 ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) echo "未知参数：$arg" >&2; exit 2 ;;
  esac
done

GIT_DIR_ABS="$(cd "$REPO_ROOT" && cd "$(git rev-parse --git-dir)" && pwd)"
GIT_COMMON_ABS="$(cd "$REPO_ROOT" && cd "$(git rev-parse --git-common-dir)" && pwd)"
MAIN_ROOT="$(dirname "$GIT_COMMON_ABS")"
IS_WORKTREE=0
[[ "$GIT_DIR_ABS" != "$GIT_COMMON_ABS" ]] && IS_WORKTREE=1

port_in_use() {
  ss -Htln "sport = :$1" 2>/dev/null | grep -q .
}

first_free_port() {
  local p
  for p in $(seq "$1" "$2"); do
    if ! port_in_use "$p"; then echo "$p"; return 0; fi
  done
  return 1
}

wait_backend() {
  local url="$1" i
  for i in $(seq 1 30); do
    curl -fsS "$url" >/dev/null 2>&1 && return 0
    sleep 1
  done
  echo "后端容器已启动，但 $url 暂未响应，请用 docker logs 查看。" >&2
}

if [[ "$IS_WORKTREE" -eq 0 ]]; then
  [[ "$OWN_BACKEND" -eq 1 ]] && { echo "--own-backend 只用于 git worktree。" >&2; exit 2; }
  FRONTEND_PORT="${FRONTEND_PORT:-5173}"

  echo "==> 启动共享开发后端容器（3002）..."
  docker compose -f "$COMPOSE_FILE" stop server >/dev/null 2>&1 || true
  docker compose -f "$COMPOSE_FILE" build server
  docker compose -f "$COMPOSE_FILE" run --rm --no-deps server \
    node scripts/migrate-db.js --db /data/accounting-dev.db
  docker compose -f "$COMPOSE_FILE" up -d
  wait_backend "http://127.0.0.1:3002/"

  echo "==> 释放前端端口 $FRONTEND_PORT ..."
  if command -v fuser >/dev/null 2>&1; then
    fuser -k "${FRONTEND_PORT}/tcp" >/dev/null 2>&1 || true
  fi

  echo "==> 前端：http://$FRONTEND_HOST:$FRONTEND_PORT/（API 直连 client/.env.development 的 3002）"
  cd "$CLIENT_DIR"
  exec npm run dev -- --host "$FRONTEND_HOST" --port "$FRONTEND_PORT" --strictPort
fi

# ---------- worktree 模式 ----------
WT_NAME="$(basename "$REPO_ROOT")"
echo "==> 检测到 git worktree：$REPO_ROOT（主工作区 $MAIN_ROOT）"

# 端口固定：首次分配后记在本 worktree 的 git 目录（scorehub-dev-port，不进版本库），
# 之后每次启动沿用同一端口；各 worktree 的登记互不重复。查询现状用 dev-sh/dev-ports.sh。
PORT_FILE="$GIT_DIR_ABS/scorehub-dev-port"

port_owner_root() {  # 打印占用端口的 Vite 所在工作区根目录
  local pid cwd
  pid="$(ss -Htlnp "sport = :$1" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)"
  [[ -n "$pid" ]] || return 0
  cwd="$(readlink "/proc/$pid/cwd" 2>/dev/null || true)"
  echo "${cwd%/client}"
}

port_reserved_by_other() {
  local f
  for f in "$GIT_COMMON_ABS"/worktrees/*/scorehub-dev-port; do
    [[ -f "$f" && "$f" != "$PORT_FILE" ]] || continue
    [[ "$(cat "$f")" == "$1" ]] && return 0
  done
  return 1
}

if [[ -z "${FRONTEND_PORT:-}" && -f "$PORT_FILE" ]]; then
  FRONTEND_PORT="$(cat "$PORT_FILE")"
fi
if [[ -n "${FRONTEND_PORT:-}" ]] && port_in_use "$FRONTEND_PORT"; then
  if [[ "$(port_owner_root "$FRONTEND_PORT")" == "$REPO_ROOT" ]]; then
    echo "==> 本 worktree 的 Vite 已在运行：http://$FRONTEND_HOST:$FRONTEND_PORT/"
    exit 0
  fi
  echo "端口 $FRONTEND_PORT 被其他进程占用（$(port_owner_root "$FRONTEND_PORT")），重新分配。" >&2
  FRONTEND_PORT=""
fi
if [[ -z "${FRONTEND_PORT:-}" ]]; then
  for p in $(seq 5174 5179); do
    if ! port_in_use "$p" && ! port_reserved_by_other "$p"; then FRONTEND_PORT="$p"; break; fi
  done
  [[ -n "${FRONTEND_PORT:-}" ]] || { echo "5174-5179 均已分配，运行 bash dev-sh/dev-ports.sh 查看并清理。" >&2; exit 1; }
fi
echo "$FRONTEND_PORT" > "$PORT_FILE"

# worktree 没有被 git 忽略的本机文件：开发测试账号配置从主工作区复制。
if [[ ! -f "$CLIENT_DIR/.env.development.local" && -f "$MAIN_ROOT/client/.env.development.local" ]]; then
  install -m 600 "$MAIN_ROOT/client/.env.development.local" "$CLIENT_DIR/.env.development.local"
  echo "==> 已从主工作区复制 client/.env.development.local（开发测试账号）"
fi

if [[ ! -d "$CLIENT_DIR/node_modules" ]]; then
  echo "==> 安装前端依赖..."
  (cd "$CLIENT_DIR" && npm ci)
fi

if [[ "$OWN_BACKEND" -eq 1 ]]; then
  BACKEND_PORT="${DEV_BACKEND_PORT:-$(first_free_port 3003 3009)}" || { echo "3003-3009 均被占用。" >&2; exit 1; }
  PROJECT="activities-dev-wt-$(echo "$WT_NAME" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9\n' '-')"
  DB_DIR="$REPO_ROOT/server/db-data-dev"
  mkdir -p "$DB_DIR"
  if [[ ! -f "$DB_DIR/accounting-dev.db" ]]; then
    echo "==> 复制共享开发库到 $DB_DIR（只在副本上跑本分支 migration）..."
    python3 -c 'import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); d.close(); s.close()' \
      "$MAIN_ROOT/server/db-data-dev/accounting-dev.db" "$DB_DIR/accounting-dev.db"
  fi
  export DEV_BACKEND_PORT="$BACKEND_PORT" DEV_DB_DIR="$DB_DIR" DEV_USERS_SEED="$MAIN_ROOT/server/users.seed.json"
  COMPOSE=(docker compose -p "$PROJECT" -f "$COMPOSE_FILE")

  echo "==> 启动本 worktree 后端容器 $PROJECT（$BACKEND_PORT）..."
  "${COMPOSE[@]}" stop server >/dev/null 2>&1 || true
  "${COMPOSE[@]}" build server
  "${COMPOSE[@]}" run --rm --no-deps server node scripts/migrate-db.js --db /data/accounting-dev.db
  "${COMPOSE[@]}" up -d
  wait_backend "http://127.0.0.1:$BACKEND_PORT/"
  export DEV_API_TARGET="http://127.0.0.1:$BACKEND_PORT" DEV_ISOLATE_COOKIE=1
  echo "==> 停止该后端：docker compose -p $PROJECT -f docker-compose.dev.yml down"
else
  export DEV_API_TARGET="http://127.0.0.1:3002"
  echo "==> 使用共享开发后端 3002（不重建；本分支改了后端请加 --own-backend）"
  curl -fsS "$DEV_API_TARGET/" >/dev/null 2>&1 || echo "警告：共享开发后端 3002 未响应，请先在主工作区运行 start-dev.sh。" >&2
fi

export VITE_API_BASE=/api
echo "==> 前端：http://$FRONTEND_HOST:$FRONTEND_PORT/ （/api 代理到 $DEV_API_TARGET）"
echo "==> 本 worktree 固定端口 $FRONTEND_PORT（已登记）；Simulator 打开 http://127.0.0.1:$FRONTEND_PORT/"
cd "$CLIENT_DIR"
exec npm run dev -- --host "$FRONTEND_HOST" --port "$FRONTEND_PORT" --strictPort
