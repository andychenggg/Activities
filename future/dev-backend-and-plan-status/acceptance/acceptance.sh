#!/usr/bin/env bash
# 小问题修复（dev-backend-and-plan-status）验收测试，对应 PLAN.md「验收标准」1-9。
# 用法（在 tyl 的仓库根目录，用 bash 执行）：
#   bash future/dev-backend-and-plan-status/acceptance/acceptance.sh
# 环境变量：
#   STABLE_SECONDS  第 1 项观察 RestartCount 的秒数，默认 130
#   SKIP_UI=1       跳过第 4 项 Playwright（不建议）
#   PW_NODE_PATH    含 playwright-core 的 node_modules，默认本机 qmt_web 的那份
# 只读：不改 git 跟踪文件、不写开发库或生产库、不重启任何容器。
# 退出码：有 FAIL 为 1；只有 WARN 为 0，但 WARN 需要人工复核。
set -uo pipefail
ROOT="$(git rev-parse --show-toplevel)"; cd "$ROOT"
DIR="future/dev-backend-and-plan-status/acceptance"
COMPOSE="docker compose -f docker-compose.dev.yml"
DEV_CT=activities-dev-server-1
PROD_CT=activities-server-1
STABLE_SECONDS="${STABLE_SECONDS:-130}"
PW_NODE_PATH="${PW_NODE_PATH:-/root/code/qmt_web/quanti/dashboard/web/node_modules}"
FAILS=0; WARNS=0
pass() { echo "  PASS $*"; }
fail() { echo "  FAIL $*"; FAILS=$((FAILS+1)); }
warn() { echo "  WARN $*"; WARNS=$((WARNS+1)); }
section() { echo; echo "== $* =="; }

# 基线：本验收脚本首次提交的 commit；之后的提交都算执行方的改动
BASE="$(git log --diff-filter=A --format=%H -- "$DIR/acceptance.sh" | tail -1)"
[[ -n "$BASE" ]] || { echo "找不到验收脚本的首次提交"; exit 2; }
[[ -f "$DIR/baseline.env" ]] || { echo "缺少 $DIR/baseline.env"; exit 2; }
# shellcheck disable=SC1090
source "$DIR/baseline.env"
echo "验收时间 $(date '+%F %T %z')  HEAD $(git rev-parse --short HEAD)  基线提交 $(git rev-parse --short "$BASE")"

# ---------- 1 ----------
section "1. 共享开发后端稳定运行（${STABLE_SECONDS}s 内不再重启）"
st1="$(docker inspect -f '{{.State.Status}}' $DEV_CT 2>/dev/null)"; rc1="$(docker inspect -f '{{.RestartCount}}' $DEV_CT 2>/dev/null)"
echo "  初始：status=$st1 RestartCount=$rc1 StartedAt=$(docker inspect -f '{{.State.StartedAt}}' $DEV_CT 2>/dev/null)"
if [[ "$st1" != "running" ]]; then
  fail "$DEV_CT 不在 running（$st1）"
else
  sleep "$STABLE_SECONDS"
  st2="$(docker inspect -f '{{.State.Status}}' $DEV_CT)"; rc2="$(docker inspect -f '{{.RestartCount}}' $DEV_CT)"
  if [[ "$st2" == running && "$rc2" == "$rc1" ]]; then pass "${STABLE_SECONDS}s 后仍 running，RestartCount 保持 $rc2"
  else fail "${STABLE_SECONDS}s 后 status=$st2 RestartCount $rc1 -> $rc2"; fi
fi
echo "  容器镜像：$(docker inspect -f '{{.Image}}' $DEV_CT 2>/dev/null)（创建于 $(docker inspect -f '{{.Created}}' $DEV_CT 2>/dev/null)）"

# ---------- 2 ----------
section "2. 共享开发库在最新版本，无待执行 migration"
latest="$(sed -n 's/.*LATEST_SCHEMA_VERSION *= *\([0-9]\+\).*/\1/p' server/migrations/index.js | head -1)"
status_json="$($COMPOSE exec -T server node scripts/migrate-db.js --db /data/accounting-dev.db --status 2>&1)"
read -r cur lat integ fk < <(python3 -c 'import json,sys
t=sys.stdin.read(); d=json.loads(t[t.index("{"):])
print(d.get("currentVersion"), d.get("latestVersion"), d.get("integrityCheck"), d.get("foreignKeyIssueCount"))' <<<"$status_json" 2>/dev/null || echo "? ? ? ?")
echo "  代码 LATEST_SCHEMA_VERSION=$latest；开发库 currentVersion=$cur latestVersion=$lat integrity=$integ foreignKeyIssues=$fk"
if [[ "$cur" == "$latest" && "$lat" == "$latest" ]]; then pass "开发库 v$cur，与代码一致"; else fail "开发库版本不对；--status 输出：$(head -c 400 <<<"$status_json")"; fi
[[ "$integ" == ok ]] && pass "integrity_check ok" || fail "integrity_check=$integ"
[[ "$fk" == 0 ]] && pass "外键问题 0" || warn "外键问题数 $fk"

# ---------- 3 ----------
section "3. /auth/status 返回 200"
code="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3002/auth/status)"
[[ "$code" == 200 ]] && pass "http://127.0.0.1:3002/auth/status -> 200" || fail "http://127.0.0.1:3002/auth/status -> $code"

# ---------- 4 ----------
section "4. 5173 simtest 登录与四个牌局列表页（只读）"
if [[ "${SKIP_UI:-0}" == 1 ]]; then warn "按 SKIP_UI=1 跳过"
elif ! ss -ltn 2>/dev/null | grep -q ':5173 '; then fail "5173 没有在监听（master 的 Vite 没在跑）"
else
  if NODE_PATH="$PW_NODE_PATH" node "$DIR/ui-smoke.cjs" | sed 's/^/  /'; then pass "UI 冒烟通过"; else fail "UI 冒烟失败（见上方问题列表）"; fi
fi

# ---------- 5 ----------
section "5. 修复前的开发库备份存在且完好"
found=0
for f in $(ls -1t server/db-data-dev/accounting-dev.db.bak.* 2>/dev/null | grep -vE -- '-(wal|shm)$'); do
  [[ "$(stat -c %Y "$f")" -ge "$BASELINE_EPOCH" ]] || continue
  read -r ic ver < <(python3 -c 'import sqlite3,sys
c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro&immutable=1",uri=True)  # immutable：不生成 -wal/-shm
ic=c.execute("pragma integrity_check").fetchone()[0]
v=c.execute("select max(version) from schema_migrations").fetchone()[0]
print(ic,v)' "$f" 2>/dev/null || echo "error ?")
  echo "  $f：integrity=$ic 版本=v$ver"
  if [[ "$ic" == ok && "$ver" -lt "$latest" ]] 2>/dev/null; then found=1; fi
done
[[ $found == 1 ]] && pass "有基线之后创建、版本低于 v$latest、integrity ok 的修复前备份" || fail "没找到基线之后创建的修复前备份（integrity ok 且版本 < v$latest）"

# ---------- 6 ----------
section "6. 文档：master 重建共享后端用 start-dev.sh"
bad="$(grep -nH 'docker-compose.dev.yml up -d' CLAUDE.md docs/DEVELOPER.md | grep -vE 'start-dev\.sh|不要|不跑|不会|禁止|别用' || true)"
if [[ -z "$bad" ]]; then pass "没有把 docker compose ... up -d 当作重建开发后端的办法"; else fail "仍把 up -d 当作重建办法："; echo "$bad" | sed 's/^/      /'; fi
if grep -n 'start-dev\.sh' CLAUDE.md | grep -E '迁移|migration' | grep -qE '合并'; then pass "CLAUDE.md 写明 master 用 start-dev.sh（迁移开发库）且合并带 migration 的分支后要跑"
else fail "CLAUDE.md 缺少「master 用 start-dev.sh 会迁移开发库，合并带 migration 的分支后要跑一次」的说明"; fi
if sed -n '/### 开发环境端口/,/^### /p' docs/DEVELOPER.md | grep -E 'start-dev\.sh' | grep -qE '迁移|migration'; then pass "docs/DEVELOPER.md 开发环境端口一节写明用 start-dev.sh 并会迁移开发库"
else fail "docs/DEVELOPER.md「开发环境端口」缺少 start-dev.sh 会迁移开发库的说明"; fi
grep -nE 'start-dev\.sh' CLAUDE.md docs/DEVELOPER.md | grep -E '迁移|migration' | sed 's/^/      /' | head -6

# ---------- 7 ----------
section "7. B 节状态行已按发布证据校正，且只改状态行"
STALE='未发布|执行中|待验收|未合并|待推送|实现中|计划中|待用户确认|未提交|等待按|未重建|仍跑合并前'
while read -r f lines; do
  [[ -z "$f" || "$f" == \#* ]] && continue
  if git diff --quiet "$BASE" HEAD -- "$f"; then fail "$f 没有改动（应改第 $lines 行）"; continue; fi
  removed="$(git diff -U0 "$BASE" HEAD -- "$f" | python3 -c 'import re,sys
out=[]
for l in sys.stdin:
    m=re.match(r"@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@",l)
    if m:
        a=int(m.group(1)); b=int(m.group(2) or 1); d=int(m.group(4) or 1)
        out += [str(x) for x in range(a,a+b)]
        if d>b: out.append("+%d"%(d-b))
print(" ".join(out))')"
  old="$(git show "$BASE:$f")"
  for n in ${lines//,/ }; do
    if [[ " $removed " == *" $n "* ]]; then :; else fail "$f 第 $n 行没改：$(sed -n "${n}p" <<<"$old" | cut -c1-120)"; fi
  done
  for n in $removed; do
    if [[ "$n" == +* ]]; then warn "$f 新增了 ${n#+} 行（计划只允许改原有状态行），请人工确认"; continue; fi
    [[ ",$lines," == *",$n,"* ]] && continue
    content="$(sed -n "${n}p" <<<"$old")"
    grep -qE '最后更新|更新时间' <<<"$content" && continue
    warn "$f 第 $n 行不在计划清单里，需确认是执行记录里列出的其他过期状态行：$(cut -c1-100 <<<"$content")"
  done
  added="$(git diff -U0 "$BASE" HEAD -- "$f" | grep '^+[^+]' | cut -c2-)"
  while IFS= read -r a; do
    [[ -z "$a" ]] && continue
    if ! grep -qE '最后更新|更新时间' <<<"$a" && grep -qE "$STALE" <<<"$a" && ! grep -qE '已上线|已发布|待确认' <<<"$a"; then fail "$f 改后仍是过期状态：$(cut -c1-120 <<<"$a")"; fi
    for rel in $(grep -oE '[0-9]{14}-[0-9a-f]{12}' <<<"$a"); do
      [[ -f "/var/lib/scorehub-deploy/releases/$rel.env" ]] || fail "$f 引用的 release $rel 在 /var/lib/scorehub-deploy/releases/ 里不存在"
    done
    echo "      $f：$(cut -c1-140 <<<"$a")"
  done <<<"$added"
done <<'LIST'
# 文件 计划里列出要改的原行号（以基线提交为准）
future/accounting-onboarding/plan/PLAN.md 3
future/big-two-onboarding/plan/PLAN.md 3
future/big-two-online-table-ui/plan/PLAN.md 8
future/dou-dizhu-bot-strategy/plan/PLAN.md 3
future/dou-dizhu-onboarding/plan/PLAN.md 3,114
future/dou-dizhu-surrender/plan/PLAN.md 3
future/online-big-two/plan/PLAN.md 8
future/short-deck-holdem/plan/PLAN.md 8
future/texas-holdem-immersive/plan/PLAN.md 8
future/texas-holdem-online/plan/PLAN.md 77
future/texas-holdem/plan/PLAN.md 5
execution/accounting-onboarding/EXECUTION.md 7
execution/big-two-online-table-ui/EXECUTION.md 3,61
execution/billiards-score/EXECUTION.md 3
execution/dou-dizhu-bot-strategy/EXECUTION.md 3
execution/dou-dizhu-onboarding/EXECUTION.md 7
execution/guandan/EXECUTION.md 3,56
execution/short-deck-holdem/EXECUTION.md 5
execution/sqlite-wal-performance/EXECUTION.md 3
execution/texas-holdem-immersive/EXECUTION.md 5
LIST
echo "  注：release 号是否对得上具体功能（git merge-base --is-ancestor），由验收人对照上面列出的新状态行人工复核。"

# ---------- 8 ----------
section "8. 工作区干净，提交范围与格式"
dirty="$(git status --porcelain)"
[[ -z "$dirty" ]] && pass "master 工作区干净" || { fail "工作区不干净："; echo "$dirty" | sed 's/^/      /'; }
[[ "$(git rev-parse --abbrev-ref HEAD)" == master ]] && pass "当前分支 master" || fail "当前分支不是 master"
ALLOWED_RE='^(CLAUDE\.md|docs/DEVELOPER\.md|future/dev-backend-and-plan-status/.*|execution/dev-backend-and-plan-status/EXECUTION\.md|future/[a-z0-9-]+/plan/PLAN\.md|execution/[a-z0-9-]+/EXECUTION\.md)$'
outside="$(git diff --name-only "$BASE" HEAD | grep -vE "$ALLOWED_RE" || true)"
[[ -z "$outside" ]] && pass "改动文件都在计划范围内（$(git diff --name-only "$BASE" HEAD | wc -l) 个）" || { fail "改了计划范围外的文件："; echo "$outside" | sed 's/^/      /'; }
appcode="$(git diff --name-only "$BASE" HEAD -- client server release-sh dev-sh docker-compose*.yml || true)"
[[ -z "$appcode" ]] && pass "没有应用代码 / 脚本 / migration 改动" || fail "有应用代码改动：$appcode"
[[ -f execution/dev-backend-and-plan-status/EXECUTION.md ]] && pass "执行记录存在" || fail "缺少 execution/dev-backend-and-plan-status/EXECUTION.md"
n=0
while read -r h; do
  [[ -z "$h" ]] && continue; n=$((n+1))
  subj="$(git log -1 --format=%s "$h")"; body="$(git log -1 --format=%B "$h")"
  if grep -qE '^[^:： ]+: .+' <<<"$subj" && grep -q '^Co-Authored-By: ' <<<"$body"; then pass "$(git rev-parse --short "$h") $subj"
  else fail "$(git rev-parse --short "$h") 提交信息不合格式（需「类型: 描述」并带 Co-Authored-By）：$subj"; fi
done < <(git rev-list --reverse "$BASE"..HEAD)
[[ $n -gt 0 ]] || fail "基线之后没有任何提交"
echo "  未 push 的提交：$(git rev-list --count origin/master..HEAD)（本轮不应 push，由上线方处理）"

# ---------- 9 ----------
section "9. 没碰生产"
[[ "$(docker inspect -f '{{.Image}}' $PROD_CT)" == "$PROD_IMAGE" ]] && pass "生产容器镜像不变" || fail "生产容器镜像变了"
[[ "$(docker inspect -f '{{.State.StartedAt}}' $PROD_CT)" == "$PROD_STARTED_AT" ]] && pass "生产容器启动时间不变（$PROD_STARTED_AT）" || fail "生产容器被重启过"
[[ "$(docker inspect -f '{{.State.Status}}' $PROD_CT)" == running ]] && pass "生产容器 running" || fail "生产容器不在 running"
[[ "$(stat -c %i server/db-data/accounting.db)" == "$PROD_DB_INODE" ]] && pass "生产库文件未被替换（inode 不变）" || fail "生产库文件被替换"
now_files="$(ls -1 server/db-data | tr '\n' ' ' | sed 's/ $//')"
[[ "$now_files" == "$PROD_DB_FILES" ]] && pass "server/db-data/ 文件清单不变" || fail "server/db-data/ 文件清单变了：$PROD_DB_FILES -> $now_files"
echo "  注：生产库内容会随线上用户正常变化（WAL），这里只核对文件未被替换、未新增或删除。"

echo
echo "== 汇总：FAIL $FAILS，WARN $WARNS =="
[[ $FAILS -eq 0 ]]
