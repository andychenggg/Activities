#!/usr/bin/env bash
# 列出开发前端端口 5173-5179 当前由哪个工作区/分支占用，以及各 worktree 登记的固定端口。
# 告诉用户在 Simulator 打开哪个端口前，必须以本脚本输出为准，不凭记忆或推测。
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMMON="$(cd "$SCRIPT_DIR/.." && cd "$(git rev-parse --git-common-dir)" && pwd)"
MAIN_ROOT="$(dirname "$COMMON")"

reserved_for() {  # 打印登记了该端口的 worktree 路径
  local f
  [[ "$1" == 5173 ]] && { echo "$MAIN_ROOT"; return; }
  for f in "$COMMON"/worktrees/*/scorehub-dev-port; do
    [[ -f "$f" && "$(cat "$f")" == "$1" ]] || continue
    sed 's#/\.git$##' "$(dirname "$f")/gitdir"
    return
  done
}

printf '%-6s %-8s %-34s %s\n' 端口 状态 分支 工作区
for port in $(seq 5173 5179); do
  pid="$(ss -Htlnp "sport = :$port" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)"
  if [[ -n "$pid" ]]; then
    root="$(readlink "/proc/$pid/cwd" 2>/dev/null)"; root="${root%/client}"
    api="$(tr '\0' '\n' < "/proc/$pid/environ" 2>/dev/null | sed -n 's/^DEV_API_TARGET=//p')"
    state="运行中"
  else
    root="$(reserved_for "$port")"; api=""
    [[ -n "$root" ]] || continue
    state="未运行"
  fi
  branch="$(git -C "$root" rev-parse --abbrev-ref HEAD 2>/dev/null || echo '?')"
  extra=""
  [[ -n "$api" ]] && extra="  (/api → $api)"
  printf '%-6s %-8s %-34s %s%s\n' "$port" "$state" "$branch" "$root" "$extra"
done
echo
echo "Mac 隧道固定转发 5173-5179 与 3002，无需按 worktree 修改；Simulator 打开 http://127.0.0.1:<端口>/"
