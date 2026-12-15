#!/usr/bin/env bash
# 用户设置体验修复（user-settings-polish）HTTP curl 黑盒验收脚本（面向 --own-backend 开发容器）
#
# 用法示例（切勿对着生产 3001 或公网域名执行；勿将密码写入脚本或提交记录）：
#   BASE_URL=http://127.0.0.1:3003 \
#   USER_A=simtest PASS_A=<普通用户密码> \
#   ADMIN_USER=<管理员账号> ADMIN_PASS=<管理员密码> \
#   bash future/user-settings-polish/acceptance/curl-acceptance.sh
#
# 说明：
# - 仅做只读与安全可逆/可清理校验；不修改 USER_A 密码，不删除用户自有数据。
# - 若未提供 ADMIN_USER / ADMIN_PASS，管理员相关用例自动 SKIP 并提示；完整隔离验收请运行 api-acceptance.cjs。
set -uo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:3003}"
BASE_URL="${BASE_URL%/}"
USER_A="${USER_A:-}"
PASS_A="${PASS_A:-}"
ADMIN_USER="${ADMIN_USER:-}"
ADMIN_PASS="${ADMIN_PASS:-}"

for bin in curl jq; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "缺少依赖命令：$bin" >&2
    exit 2
  fi
done

if [[ -z "$USER_A" || -z "$PASS_A" ]]; then
  echo "用法：BASE_URL=http://127.0.0.1:3003 USER_A=<账号> PASS_A=<密码> [ADMIN_USER=<账号> ADMIN_PASS=<密码>] bash $0" >&2
  exit 2
fi

if [[ "$BASE_URL" == *":3001"* || "$BASE_URL" == *"flowbyte.page"* || "$BASE_URL" == *"flowbyte.online"* ]]; then
  echo "拒绝执行：禁止对着生产地址（$BASE_URL）运行黑盒验收脚本。" >&2
  exit 2
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/user-settings-curl-ac.XXXXXX")"
COOKIE_A="$TMP_DIR/cookie_a.txt"
COOKIE_A2="$TMP_DIR/cookie_a2.txt"
COOKIE_ADMIN="$TMP_DIR/cookie_admin.txt"
BODY_FILE="$TMP_DIR/body.json"

PASSED=0
FAILED=0
SKIPPED=0
CUR_FAIL=0
HTTP_STATUS=""
HTTP_BODY=""
CREATED_TEXAS_ID=""

cleanup() {
  # 清理本次脚本创建的临时德扑测试局（waiting 不可直接 end_game，先补电脑开局再结束并删除）
  if [[ -n "$CREATED_TEXAS_ID" && -f "$COOKIE_A" ]]; then
    local rev status
    status="$(curl -sS -b "$COOKIE_A" "$BASE_URL/texas-holdem/games/$CREATED_TEXAS_ID" | jq -r '.game.status // empty' 2>/dev/null || true)"
    rev="$(curl -sS -b "$COOKIE_A" "$BASE_URL/texas-holdem/games/$CREATED_TEXAS_ID" | jq -r '.game.revision // empty' 2>/dev/null || true)"
    if [[ "$status" == "waiting" && -n "$rev" ]]; then
      rev="$(curl -sS -X POST -b "$COOKIE_A" -H 'Content-Type: application/json' \
        --data "{\"command\":\"add_bot\",\"level\":\"easy\",\"expectedRevision\":$rev}" \
        "$BASE_URL/texas-holdem/games/$CREATED_TEXAS_ID/commands" | jq -r '.snapshot.game.revision // empty' 2>/dev/null || true)"
      if [[ -n "$rev" ]]; then
        rev="$(curl -sS -X POST -b "$COOKIE_A" -H 'Content-Type: application/json' \
          --data "{\"command\":\"start_game\",\"expectedRevision\":$rev}" \
          "$BASE_URL/texas-holdem/games/$CREATED_TEXAS_ID/commands" | jq -r '.snapshot.game.revision // empty' 2>/dev/null || true)"
      fi
    fi
    if [[ -n "$rev" ]]; then
      curl -sS -o /dev/null -X POST -b "$COOKIE_A" -H 'Content-Type: application/json' \
        --data "{\"command\":\"end_game\",\"expectedRevision\":$rev}" \
        "$BASE_URL/texas-holdem/games/$CREATED_TEXAS_ID/commands" || true
      curl -sS -o /dev/null -X DELETE -b "$COOKIE_A" "$BASE_URL/texas-holdem/games/$CREATED_TEXAS_ID" || true
    fi
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

ac_begin() {
  CUR_FAIL=0
  printf '\n[%s] %s\n' "$1" "$2"
}
ac_ok() { printf '  [OK]   %s\n' "$1"; }
ac_fail() { CUR_FAIL=1; printf '  [FAIL] %s\n' "$1"; }
ac_end() {
  if [[ "$CUR_FAIL" -eq 0 ]]; then
    PASSED=$((PASSED + 1))
    printf '=> %s PASS\n' "$1"
  else
    FAILED=$((FAILED + 1))
    printf '=> %s FAIL\n' "$1"
  fi
}

req() {
  local method="$1" path="$2" cookie="${3:--}" body="${4:--}" ua="${5:--}"
  local -a args=(-sS -o "$BODY_FILE" -w '%{http_code}' -X "$method")
  [[ "$cookie" != "-" && -f "$cookie" ]] && args+=(-b "$cookie")
  [[ "$ua" != "-" ]] && args+=(-A "$ua")
  [[ "$body" != "-" ]] && args+=(-H 'Content-Type: application/json' --data "$body")
  HTTP_STATUS="$(curl "${args[@]}" "$BASE_URL$path" 2>/dev/null || echo "000")"
  HTTP_BODY="$(cat "$BODY_FILE" 2>/dev/null || true)"
}

# 登录 USER_A（带超长 UA 同步验证 AC-02 截断）
LONG_UA="$(printf 'A%.0s' {1..700})"
LOGIN_STATUS="$(curl -sS -o "$BODY_FILE" -w '%{http_code}' -c "$COOKIE_A" -A "$LONG_UA" \
  -H 'Content-Type: application/json' \
  --data "$(jq -nc --arg u "$USER_A" --arg p "$PASS_A" '{username:$u,password:$p}')" \
  "$BASE_URL/login")"
if [[ "$LOGIN_STATUS" != "200" ]]; then
  echo "登录 $USER_A 失败（HTTP $LOGIN_STATUS）" >&2
  exit 1
fi

# AC-01: 时间字段均为标准 ISO UTC
ac_begin "AC-01" "普通用户时间字段均为 ISO-8601 UTC"
req GET /me "$COOKIE_A"
if [[ "$HTTP_STATUS" == "200" ]] && jq -e '.created_at | test("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$")' >/dev/null <<<"$HTTP_BODY"; then
  ac_ok "GET /me 时间格式合规"
else
  ac_fail "GET /me 时间格式异常: $HTTP_BODY"
fi

req GET /me/sessions "$COOKIE_A"
if [[ "$HTTP_STATUS" == "200" ]] && jq -e 'all(.[]; (.created_at | test("Z$")) and (.last_seen_at | test("Z$")) and (.expires_at | test("Z$")))' >/dev/null <<<"$HTTP_BODY"; then
  ac_ok "GET /me/sessions 时间格式合规"
else
  ac_fail "GET /me/sessions 时间格式异常: $HTTP_BODY"
fi

req GET "/notifications?limit=10" "$COOKIE_A"
if [[ "$HTTP_STATUS" == "200" ]] && jq -e 'all(.items[]; .created_at | test("Z$"))' >/dev/null <<<"$HTTP_BODY"; then
  ac_ok "GET /notifications 时间格式合规"
else
  ac_fail "GET /notifications 时间格式异常: $HTTP_BODY"
fi
ac_end "AC-01"

# AC-02: UA 截断、切号清旧会话、改密类型防 500
ac_begin "AC-02" "UA ≤512、同浏览器重登清理旧会话、currentPassword 非字符串返回 400"
req GET /me/sessions "$COOKIE_A"
if jq -e 'any(.[]; .is_current == true and ((.user_agent // "") | length) <= 512)' >/dev/null <<<"$HTTP_BODY"; then
  ac_ok "超长 UA 已截断至 ≤512"
else
  ac_fail "当前会话 UA 未截断: $HTTP_BODY"
fi

req POST /me/password "$COOKIE_A" '{"currentPassword":{"bad":1},"newPassword":"newpassword123","newPasswordConfirm":"newpassword123"}'
if [[ "$HTTP_STATUS" == "400" ]]; then
  ac_ok "非字符串 currentPassword 返回 400（未 500）"
else
  ac_fail "期望 400，实际 $HTTP_STATUS: $HTTP_BODY"
fi

# 携带 COOKIE_A 再次登录生成 COOKIE_A2，验证旧 COOKIE_A 立即失效
RELOGIN_STATUS="$(curl -sS -o "$BODY_FILE" -w '%{http_code}' -b "$COOKIE_A" -c "$COOKIE_A2" \
  -H 'Content-Type: application/json' \
  --data "$(jq -nc --arg u "$USER_A" --arg p "$PASS_A" '{username:$u,password:$p}')" \
  "$BASE_URL/login")"
if [[ "$RELOGIN_STATUS" == "200" ]]; then
  req GET /auth/status "$COOKIE_A"
  if jq -e '.authenticated == false' >/dev/null <<<"$HTTP_BODY"; then
    ac_ok "重登后同浏览器旧会话已自动清理"
  else
    ac_fail "重登后旧会话仍有效: $HTTP_BODY"
  fi
  cp "$COOKIE_A2" "$COOKIE_A"
else
  ac_fail "重登失败 HTTP $RELOGIN_STATUS"
fi
ac_end "AC-02"

# AC-07: 德扑公开链接登录态 & 昵称长度 20 字校验
ac_begin "AC-07" "德扑公开链接登录态返回与昵称 21 字校验"
req POST /texas-holdem/games "$COOKIE_A" '{"name":"AC临时德扑","seatCount":2,"initialStack":1000,"smallBlind":10,"bigBlind":20,"playMode":"online"}'
if [[ "$HTTP_STATUS" == "201" ]]; then
  CREATED_TEXAS_ID="$(jq -r '.id' <<<"$HTTP_BODY")"
  TEXAS_TOKEN="$(jq -r '.inviteToken' <<<"$HTTP_BODY")"

  req GET "/public/texas-holdem/$TEXAS_TOKEN" "-"
  if [[ "$HTTP_STATUS" == "200" ]] && jq -e '.logged_in == false and .logged_in_nickname == null and .game_path == null' >/dev/null <<<"$HTTP_BODY"; then
    ac_ok "匿名访问德扑公开链接 logged_in=false"
  else
    ac_fail "匿名访问德扑公开链接返回异常: $HTTP_BODY"
  fi

  req GET "/public/texas-holdem/$TEXAS_TOKEN" "$COOKIE_A"
  if [[ "$HTTP_STATUS" == "200" ]] && jq -e --arg p "/games/texas-holdem/online/$CREATED_TEXAS_ID" '.logged_in == true and (.logged_in_nickname | length) > 0 and .game_path == $p and .actor_seat_id == null' >/dev/null <<<"$HTTP_BODY"; then
    ac_ok "房主带 Cookie 访问公开链接返回 game_path 且未越权暴露 actor_seat_id"
  else
    ac_fail "房主访问公开链接返回异常: $HTTP_BODY"
  fi
else
  ac_fail "建临时德扑局失败 HTTP $HTTP_STATUS: $HTTP_BODY"
fi

req PATCH /me/profile "$COOKIE_A" '{"nickname":"一二三四五六七八九十一二三四五六七八九十一"}'
if [[ "$HTTP_STATUS" == "400" ]]; then
  ac_ok "21 字昵称被服务端拒绝（400）"
else
  ac_fail "期望 21 字昵称返回 400，实际 $HTTP_STATUS: $HTTP_BODY"
fi
ac_end "AC-07"

# 管理员项（可选环境变量）
if [[ -n "$ADMIN_USER" && -n "$ADMIN_PASS" ]]; then
  ADMIN_STATUS="$(curl -sS -o "$BODY_FILE" -w '%{http_code}' -c "$COOKIE_ADMIN" \
    -H 'Content-Type: application/json' \
    --data "$(jq -nc --arg u "$ADMIN_USER" --arg p "$ADMIN_PASS" '{username:$u,password:$p}')" \
    "$BASE_URL/login")"
  if [[ "$ADMIN_STATUS" != "200" ]]; then
    echo "管理员登录失败（HTTP $ADMIN_STATUS）" >&2
    exit 1
  fi

  ac_begin "AC-03/04/05/06" "管理员统计扩展、审计分页筛选、屏蔽被加好友与自踢拦截"
  req GET "/users/lookup?username=$ADMIN_USER" "$COOKIE_A"
  [[ "$HTTP_STATUS" == "404" ]] && ac_ok "普通用户 lookup 管理员返回 404" || ac_fail "lookup 管理员期望 404 实际 $HTTP_STATUS"

  req GET /admin/stats "$COOKIE_ADMIN"
  if [[ "$HTTP_STATUS" == "200" ]] && jq -e 'has("bigTwoGames") and has("douDizhuGames") and has("texasHoldemGames") and has("guandanGames") and has("chineseEightBallGames") and has("chaseScoreGames") and has("stockCostBooks") and has("activeSessions")' >/dev/null <<<"$HTTP_BODY"; then
    ac_ok "GET /admin/stats 包含全部扩展统计字段"
  else
    ac_fail "GET /admin/stats 缺少扩展字段: $HTTP_BODY"
  fi

  req GET "/admin/audit-logs?page=1&limit=5" "$COOKIE_ADMIN"
  if [[ "$HTTP_STATUS" == "200" ]] && jq -e '(.items | type == "array") and (.page == 1) and has("total") and has("totalPages") and all(.items[]; .created_at | test("Z$"))' >/dev/null <<<"$HTTP_BODY"; then
    ac_ok "GET /admin/audit-logs 分页结构与 ISO 时间格式合规"
  else
    ac_fail "GET /admin/audit-logs 返回异常: $HTTP_BODY"
  fi

  ADMIN_ID="$(curl -sS -b "$COOKIE_ADMIN" "$BASE_URL/auth/status" | jq -r '.id')"
  req DELETE "/admin/users/$ADMIN_ID/sessions" "$COOKIE_ADMIN"
  [[ "$HTTP_STATUS" == "400" ]] && ac_ok "管理员不可强制下线自己（400）" || ac_fail "管理员自踢期望 400 实际 $HTTP_STATUS"
  ac_end "AC-03/04/05/06"
else
  SKIPPED=$((SKIPPED + 1))
  printf '\n[SKIP] 未提供 ADMIN_USER / ADMIN_PASS，已跳过管理员 curl 用例（完整离线验收请跑 api-acceptance.cjs）。\n'
fi

printf '\n汇总：PASS=%d FAIL=%d SKIP=%d\n' "$PASSED" "$FAILED" "$SKIPPED"
[[ "$FAILED" -eq 0 ]]
