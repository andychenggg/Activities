#!/usr/bin/env bash
# 麻将记分（mahjong-score）黑盒接口验收脚本（对应 ACCEPTANCE.md 的 AC-01 ~ AC-23、AC-29 ~ AC-35）
#
# 用法示例（针对本分支 --own-backend 启动的独立后端，切勿对着生产 3001 运行）：
#   BASE_URL=http://127.0.0.1:3003 \
#   USER_A=simtest PASS_A=<密码> \
#   USER_B=<可选第二账号> PASS_B=<密码> \
#   bash future/mahjong-score/acceptance/acceptance.sh
#
# 退出码：所有必选条目通过返回 0；任意条目失败返回 1。
set -uo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:3003}"
BASE_URL="${BASE_URL%/}"
USER_A="${USER_A:-}"
PASS_A="${PASS_A:-}"
USER_B="${USER_B:-}"
PASS_B="${PASS_B:-}"
REQUIRE_USER_B="${REQUIRE_USER_B:-0}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"

for bin in curl jq node; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "缺少依赖命令：$bin" >&2
    exit 2
  fi
done

if [[ -z "$USER_A" || -z "$PASS_A" ]]; then
  echo "用法：BASE_URL=http://127.0.0.1:3003 USER_A=<账号> PASS_A=<密码> [USER_B=<账号> PASS_B=<密码>] bash $0" >&2
  echo "提示：请勿把密码写入脚本或仓库文件；开发测试账号见 client/.env.development.local。" >&2
  exit 2
fi

if [[ "$BASE_URL" == *":3001"* || "$BASE_URL" == *"flowbyte.page"* || "$BASE_URL" == *"flowbyte.online"* ]]; then
  echo "拒绝执行：禁止对着生产地址（$BASE_URL）运行黑盒写验收脚本。" >&2
  exit 2
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/mahjong-acceptance.XXXXXX")"
COOKIE_A="$TMP_DIR/cookie_a.txt"
COOKIE_B="$TMP_DIR/cookie_b.txt"
BODY_FILE="$TMP_DIR/body.json"

PASSED=0
FAILED=0
SKIPPED=0
CURRENT_AC=""
CURRENT_AC_FAILED=0
CREATED_GAME_IDS=()

HTTP_STATUS=""
HTTP_BODY=""

cleanup() {
  if [[ -f "$COOKIE_A" && "${#CREATED_GAME_IDS[@]}" -gt 0 ]]; then
    local gid
    for gid in "${CREATED_GAME_IDS[@]}"; do
      [[ -n "$gid" && "$gid" != "null" ]] || continue
      curl -sS -o /dev/null -X DELETE -b "$COOKIE_A" "$BASE_URL/mahjong/games/$gid" || true
    done
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

ac_begin() {
  CURRENT_AC="$1"
  CURRENT_AC_FAILED=0
  printf '\n[%s] %s\n' "$1" "$2"
}

ac_fail() {
  CURRENT_AC_FAILED=1
  printf '  [FAIL] %s\n' "$1"
}

ac_pass_note() {
  printf '  [OK]   %s\n' "$1"
}

ac_end() {
  if [[ "$CURRENT_AC_FAILED" -eq 0 ]]; then
    PASSED=$((PASSED + 1))
    printf '=> %s PASS\n' "$CURRENT_AC"
  else
    FAILED=$((FAILED + 1))
    printf '=> %s FAIL\n' "$CURRENT_AC"
  fi
}

# request <method> <path> [cookie_file|-] [json_body|-] [extra_origin|-]
request() {
  local method="$1"
  local path="$2"
  local cookie_file="${3:--}"
  local payload="${4:--}"
  local origin="${5:--}"
  local -a args=(-sS -o "$BODY_FILE" -w '%{http_code}' -X "$method")

  if [[ "$cookie_file" != "-" && -f "$cookie_file" ]]; then
    args+=(-b "$cookie_file")
  fi
  if [[ "$origin" != "-" ]]; then
    args+=(-H "Origin: $origin")
  fi
  if [[ "$payload" != "-" ]]; then
    args+=(-H "Content-Type: application/json" --data "$payload")
  fi

  HTTP_STATUS="$(curl "${args[@]}" "$BASE_URL$path" 2>/dev/null || echo "000")"
  HTTP_BODY="$(cat "$BODY_FILE" 2>/dev/null || true)"
}

assert_status() {
  local expected="$1"
  local label="$2"
  if [[ "$HTTP_STATUS" != "$expected" ]]; then
    ac_fail "$label：期望 HTTP $expected，实际 HTTP $HTTP_STATUS；响应=${HTTP_BODY:0:240}"
    return 1
  fi
  ac_pass_note "$label (HTTP $HTTP_STATUS)"
  return 0
}

# assert_jq [jq_flags...] <expr> <label>
assert_jq() {
  local argc=$#
  local label="${!argc}"
  local -a jq_args=("${@:1:$((argc - 1))}")
  if ! jq -e "${jq_args[@]}" >/dev/null 2>&1 <<<"$HTTP_BODY"; then
    ac_fail "$label：jq 断言失败 (${jq_args[*]}); 响应=${HTTP_BODY:0:280}"
    return 1
  fi
  ac_pass_note "$label"
  return 0
}

jq_val() {
  jq -r "$1" <<<"$HTTP_BODY" 2>/dev/null || echo ""
}

login_user() {
  local username="$1"
  local password="$2"
  local cookie_out="$3"
  local payload
  payload="$(jq -n --arg u "$username" --arg p "$password" '{username:$u,password:$p}')"
  local status
  status="$(curl -sS -o "$BODY_FILE" -w '%{http_code}' -c "$cookie_out" -H "Content-Type: application/json" --data "$payload" "$BASE_URL/login" 2>/dev/null || echo "000")"
  [[ "$status" == "200" ]]
}

# ==============================================================================
# 前置：登录测试账号 A（以及可选账号 B）
# ==============================================================================
echo "=== 麻将记分黑盒接口验收（目标：$BASE_URL）==="
if ! login_user "$USER_A" "$PASS_A" "$COOKIE_A"; then
  echo "登录 USER_A ($USER_A) 失败，请检查 BASE_URL 与账号密码。" >&2
  exit 1
fi

HAS_USER_B=0
if [[ -n "$USER_B" && -n "$PASS_B" ]]; then
  if login_user "$USER_B" "$PASS_B" "$COOKIE_B"; then
    HAS_USER_B=1
  else
    echo "登录 USER_B ($USER_B) 失败。" >&2
    exit 1
  fi
elif [[ "$REQUIRE_USER_B" == "1" ]]; then
  echo "REQUIRE_USER_B=1 但未提供 USER_B/PASS_B。" >&2
  exit 2
fi

# ==============================================================================
# AC-01: 认证、跨用户隔离与 CSRF 拦截
# ==============================================================================
ac_begin "AC-01" "未登录拒绝(401)、跨站写拒绝(403)、跨用户隔离(404)"
request GET "/mahjong/games"
assert_status 401 "未登录 GET /mahjong/games 返回 401"

request POST "/mahjong/games" "-" '{"name":"anon","recordMode":"host_only","seatCount":4,"initialBuyIn":100,"playerNames":["A","B","C","D"]}'
assert_status 401 "未登录 POST /mahjong/games 返回 401"

request POST "/mahjong/games" "$COOKIE_A" '{"name":"csrf","recordMode":"host_only","seatCount":4,"initialBuyIn":100,"playerNames":["A","B","C","D"]}' "https://evil.example"
assert_status 403 "伪造跨站 Origin 写请求返回 403"

request POST "/mahjong/games" "$COOKIE_A" '{"name":"验收-隔离测试","recordMode":"host_only","seatCount":4,"initialBuyIn":100,"playerNames":["甲","乙","丙","丁"]}'
ISOLATION_GID=""
if [[ "$HTTP_STATUS" == "201" ]]; then
  ISOLATION_GID="$(jq_val '.id')"
  CREATED_GAME_IDS+=("$ISOLATION_GID")
  if [[ "$HAS_USER_B" -eq 1 ]]; then
    request GET "/mahjong/games/$ISOLATION_GID" "$COOKIE_B"
    assert_status 404 "用户 B GET 用户 A 牌局返回 404"
    request POST "/mahjong/games/$ISOLATION_GID/commands" "$COOKIE_B" '{"command":"settle_game","expectedRevision":1}'
    assert_status 404 "用户 B POST 命令操作用户 A 牌局返回 404"
    request DELETE "/mahjong/games/$ISOLATION_GID" "$COOKIE_B"
    assert_status 404 "用户 B DELETE 用户 A 牌局返回 404"
  else
    printf '  [INFO] 未提供 USER_B，跳过跨用户 404 校验（设 USER_B/PASS_B 可启用）\n'
  fi
else
  ac_fail "无法创建隔离测试牌局（HTTP $HTTP_STATUS）"
fi
ac_end

# ==============================================================================
# AC-02: 建桌参数强校验（3/4 人、统一初始带入、重名拒绝）
# ==============================================================================
ac_begin "AC-02" "建桌校验：拒绝 2/5 人、非法带入与重名；合法建桌全员统一带入"
request POST "/mahjong/games" "$COOKIE_A" '{"name":"2人非法","recordMode":"host_only","seatCount":2,"initialBuyIn":100,"playerNames":["东","南"]}'
assert_status 400 "2 人建桌返回 400"

request POST "/mahjong/games" "$COOKIE_A" '{"name":"5人非法","recordMode":"host_only","seatCount":5,"initialBuyIn":100,"playerNames":["1","2","3","4","5"]}'
assert_status 400 "5 人建桌返回 400"

request POST "/mahjong/games" "$COOKIE_A" '{"name":"0带入非法","recordMode":"host_only","seatCount":4,"initialBuyIn":0,"playerNames":["东","南","西","北"]}'
assert_status 400 "初始带入 0 返回 400"

request POST "/mahjong/games" "$COOKIE_A" '{"name":"负带入非法","recordMode":"host_only","seatCount":4,"initialBuyIn":-50,"playerNames":["东","南","西","北"]}'
assert_status 400 "负初始带入返回 400"

request POST "/mahjong/games" "$COOKIE_A" '{"name":"重名非法","recordMode":"host_only","seatCount":4,"initialBuyIn":100,"playerNames":["小明","小明","小刚","小强"]}'
assert_status 400 "A 模式重名玩家返回 400"

request POST "/mahjong/games" "$COOKIE_A" '{"name":"验收-A模式4人","recordMode":"host_only","seatCount":4,"initialBuyIn":100,"playerNames":["东家","南家","西家","北家"]}'
GAME_A_ID=""
GAME_A_READONLY_TOKEN=""
GAME_A_REV=""
if assert_status 201 "A 模式 4 人合法建桌返回 201"; then
  GAME_A_ID="$(jq_val '.id')"
  GAME_A_READONLY_TOKEN="$(jq_val '.readonlyToken')"
  GAME_A_REV="$(jq_val '.snapshot.game.revision')"
  CREATED_GAME_IDS+=("$GAME_A_ID")
  assert_jq '.inviteToken == null and (.readonlyToken | type == "string" and length >= 16)' "A 模式仅签发 readonlyToken 且无 inviteToken"
  assert_jq '.snapshot.game.status == "active" and .snapshot.game.record_mode == "host_only"' "A 模式建桌后直接 active"
  assert_jq '[.snapshot.players[] | .initial_buy_in] == [100,100,100,100] and [.snapshot.players[] | .total_buy_in] == [100,100,100,100] and [.snapshot.players[] | .current_chips] == [100,100,100,100]' "全员初始带入/投入/筹码统一为 100"
  assert_jq '.snapshot.conservation.balanced == true and .snapshot.conservation.net_sum == 0 and .snapshot.conservation.total_buy_in == 400' "初始全局守恒成立"
fi
ac_end

# ==============================================================================
# AC-03: Dashboard 进行中汇总（终局移除在 AC-22 复核）
# ==============================================================================
ac_begin "AC-03" "Dashboard 进行中汇总包含 active 麻将牌局"
if [[ -n "$GAME_A_ID" ]]; then
  request GET "/dashboard/in-progress" "$COOKIE_A"
  assert_status 200 "GET /dashboard/in-progress 返回 200"
  assert_jq --argjson id "$GAME_A_ID" 'any(.[]; .module == "mahjong" and .id == $id and .status == "active")' "进行中包含刚创建的麻将牌局"
else
  ac_fail "前置 A 模式建桌失败"
fi
ac_end

# ==============================================================================
# AC-04: 公开只读链接权限边界与轮换失效
# ==============================================================================
ac_begin "AC-04" "公开只读链接：匿名可读、隐私裁剪、写操作 403、轮换后旧链接 404"
if [[ -n "$GAME_A_ID" && -n "$GAME_A_READONLY_TOKEN" ]]; then
  request GET "/public/mahjong/$GAME_A_READONLY_TOKEN"
  assert_status 200 "匿名访问只读链接返回 200"
  assert_jq '.viewer.kind == "readonly" and .viewer.can_act == false and .viewer.can_join == false' "只读视图权限字段正确"
  assert_jq '(.game | has("owner_id") | not) and (all(.players[]; (has("user_id") | not) and (has("participant_token_hash") | not)))' "公开快照不泄露 owner_id / user_id / participant_token_hash"

  request POST "/public/mahjong/$GAME_A_READONLY_TOKEN/join" "-" '{"seatIndex":1,"name":"闯入者"}'
  assert_status 403 "只读链接 POST /join 返回 403"
  assert_jq '.code == "READONLY_LINK_FORBIDDEN"' "错误码为 READONLY_LINK_FORBIDDEN"

  request POST "/public/mahjong/$GAME_A_READONLY_TOKEN/commands" "$COOKIE_A" "{\"command\":\"rebuy\",\"expectedRevision\":$GAME_A_REV,\"seatIndex\":0,\"amount\":100}"
  assert_status 403 "只读链接即便是房主 cookie 发起写命令也返回 403"

  OLD_RO_TOKEN="$GAME_A_READONLY_TOKEN"
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"rotate_link\",\"expectedRevision\":$GAME_A_REV,\"linkType\":\"readonly\"}"
  if assert_status 200 "房主轮换 readonly 链接返回 200"; then
    GAME_A_READONLY_TOKEN="$(jq_val '.token')"
    GAME_A_REV="$(jq_val '.revision')"
    request GET "/public/mahjong/$OLD_RO_TOKEN"
    assert_status 404 "轮换后旧 readonly 链接返回 404"
    request GET "/public/mahjong/$GAME_A_READONLY_TOKEN"
    assert_status 200 "新 readonly 链接返回 200"
  fi
else
  ac_fail "前置 A 模式建桌或只读令牌缺失"
fi
ac_end

# ==============================================================================
# AC-05: 7 类事件精确算分（自摸、一炮双响）
# ==============================================================================
ac_begin "AC-05" "自摸与一炮多响（双响）精确算分与守恒"
if [[ -n "$GAME_A_ID" ]]; then
  # Round 1: Seat 0 自摸 unit_score=8 => [+24, -8, -8, -8] => chips [124, 92, 92, 92]
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_A_REV,\"events\":[{\"type\":\"zimo\",\"winner_seat\":0,\"unit_score\":8,\"note\":\"清一色\"}]}"
  if assert_status 200 "Round 1 自摸入账成功"; then
    GAME_A_REV="$(jq_val '.revision')"
    assert_jq '[.snapshot.players[] | .current_chips] == [124,92,92,92] and .snapshot.conservation.balanced == true' "Round 1 后筹码为 [124,92,92,92]"
  fi

  # Round 2: Seat 2 点炮一炮双响 (Seat 0 +16, Seat 1 +8 => [+16,+8,-24,0]) => chips [140,100,68,92]
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_A_REV,\"events\":[{\"type\":\"dianpao\",\"loser_seat\":2,\"winners\":[{\"seat_index\":0,\"amount\":16},{\"seat_index\":1,\"amount\":8}]}]}"
  if assert_status 200 "Round 2 一炮双响入账成功"; then
    GAME_A_REV="$(jq_val '.revision')"
    assert_jq '[.snapshot.players[] | .current_chips] == [140,100,68,92] and .snapshot.conservation.balanced == true' "Round 2 后筹码为 [140,100,68,92]"
  fi
else
  ac_fail "前置 A 模式牌局不存在"
fi
ac_end

# ==============================================================================
# AC-06: 一把多笔零和事件（暗杠+明杠+补杠+血战部分付家自摸） + 流局
# ==============================================================================
ac_begin "AC-06" "一把多笔事件（暗杠+明杠+补杠+血战部分付家自摸）及流局"
if [[ -n "$GAME_A_ID" ]]; then
  # Round 3:
  #   1) an_gang seat 1 unit 2 => [-2, +6, -2, -2]
  #   2) ming_gang seat 3 from seat 0 amount 4 => [-4, 0, 0, +4]
  #   3) bu_gang seat 2 unit 1 (default all others) => [-1, -1, +3, -1]
  #   4) zimo seat 0 unit 10 payer_seats=[1,3] => [+20, -10, 0, -10]
  #   合计 deltas = [+13, -5, +1, -9] => chips [153, 95, 69, 83]
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_A_REV,\"events\":[{\"type\":\"an_gang\",\"winner_seat\":1,\"unit_score\":2},{\"type\":\"ming_gang\",\"winner_seat\":3,\"payer_seat\":0,\"amount\":4},{\"type\":\"bu_gang\",\"winner_seat\":2,\"unit_score\":1},{\"type\":\"zimo\",\"winner_seat\":0,\"unit_score\":10,\"payer_seats\":[1,3]}]}"
  if assert_status 200 "Round 3 四事件血战复合把入账成功"; then
    GAME_A_REV="$(jq_val '.revision')"
    assert_jq '.snapshot.rounds[-1].deltas == [13,-5,1,-9]' "Round 3 合计 deltas == [13,-5,1,-9]"
    assert_jq '[.snapshot.players[] | .current_chips] == [153,95,69,83] and .snapshot.conservation.balanced == true' "Round 3 后筹码为 [153,95,69,83]"
  fi

  # Round 4: 流局 => [0,0,0,0]
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_A_REV,\"events\":[{\"type\":\"liuju\",\"note\":\"荒庄\"}]}"
  if assert_status 200 "Round 4 流局入账成功"; then
    GAME_A_REV="$(jq_val '.revision')"
    assert_jq '.snapshot.rounds[-1].deltas == [0,0,0,0] and [.snapshot.players[] | .current_chips] == [153,95,69,83]' "流局 deltas 全 0 且筹码不变"
  fi
else
  ac_fail "前置 A 模式牌局不存在"
fi
ac_end

# ==============================================================================
# AC-07: 非零和与空事件拒绝
# ==============================================================================
ac_begin "AC-07" "非零和（ΣΔ≠0）与空事件列表返回 400 且不改账本"
if [[ -n "$GAME_A_ID" ]]; then
  REV_BEFORE="$GAME_A_REV"
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_A_REV,\"events\":[{\"type\":\"free_transfer\",\"deltas\":[10,-5,0,0]}]}"
  assert_status 400 "非零和自由录入返回 400"
  assert_jq '.code == "ZERO_SUM_VIOLATION"' "错误码为 ZERO_SUM_VIOLATION"

  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_A_REV,\"events\":[]}"
  assert_status 400 "空事件列表返回 400"
  assert_jq '.code == "EMPTY_ROUND_EVENTS"' "错误码为 EMPTY_ROUND_EVENTS"

  request GET "/mahjong/games/$GAME_A_ID" "$COOKIE_A"
  assert_jq --argjson rev "$REV_BEFORE" '.game.revision == $rev and (.rounds | length) == 4 and [.players[] | .current_chips] == [153,95,69,83]' "拒绝后 revision、把数与筹码均未改变"
else
  ac_fail "前置 A 模式牌局不存在"
fi
ac_end

# ==============================================================================
# AC-08: 自由录入导致负余额且负余额不卡牌局
# ==============================================================================
ac_begin "AC-08" "负余额标红（is_negative）且可继续录下一把，全局守恒成立"
ROUND6_ID=""
if [[ -n "$GAME_A_ID" ]]; then
  # Round 5: 自由录入 [+120, 0, -120, 0] => chips [273, 95, -51, 83]
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_A_REV,\"events\":[{\"type\":\"free_transfer\",\"deltas\":[120,0,-120,0],\"note\":\"包牌\"}]}"
  if assert_status 200 "Round 5 自由录入扣至负余额入账成功"; then
    GAME_A_REV="$(jq_val '.revision')"
    assert_jq '[.snapshot.players[] | .current_chips] == [273,95,-51,83] and .snapshot.players[2].is_negative == true and .snapshot.conservation.balanced == true' "Seat 2 余额 -51、is_negative=true 且守恒"
  fi

  # Round 6: Seat 2 负余额状态下继续点炮给 Seat 3 19 分 => chips [273, 95, -70, 102]
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_A_REV,\"events\":[{\"type\":\"dianpao\",\"loser_seat\":2,\"winners\":[{\"seat_index\":3,\"amount\":19}]}]}"
  if assert_status 200 "Round 6 负余额继续记分不卡牌局"; then
    GAME_A_REV="$(jq_val '.revision')"
    ROUND6_ID="$(jq_val '.roundId // .snapshot.rounds[-1].id')"
    assert_jq '[.snapshot.players[] | .current_chips] == [273,95,-70,102] and .snapshot.players[2].is_negative == true and .snapshot.conservation.balanced == true' "Seat 2 余额降至 -70 且全局守恒"
  fi
else
  ac_fail "前置 A 模式牌局不存在"
fi
ac_end

# ==============================================================================
# AC-09: A 模式补码与撤销补码
# ==============================================================================
ac_begin "AC-09" "A 模式一键补码与撤销补码（守恒 + 审计留痕）"
if [[ -n "$GAME_A_ID" ]]; then
  # Seat 2 补码 100（默认 initial_buy_in）=> total_buy_in [100,100,200,100], chips [273,95,30,102]
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"rebuy\",\"expectedRevision\":$GAME_A_REV,\"seatIndex\":2,\"note\":\"一键补码\"}"
  if assert_status 200 "Seat 2 默认金额一键补码成功"; then
    GAME_A_REV="$(jq_val '.revision')"
    assert_jq '[.snapshot.players[] | .total_buy_in] == [100,100,200,100] and [.snapshot.players[] | .current_chips] == [273,95,30,102] and .snapshot.players[2].net_profit == -170 and .snapshot.players[2].is_negative == false and .snapshot.conservation.balanced == true' "补码后投入 200、筹码 30、净负 -170 不变且守恒"
  fi

  # 额外测试一笔误补码 50 并撤销之，恢复为 200 / 30
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"rebuy\",\"expectedRevision\":$GAME_A_REV,\"seatIndex\":2,\"amount\":50,\"note\":\"误点补码\"}"
  if assert_status 200 "自定义金额补码 50 成功"; then
    GAME_A_REV="$(jq_val '.revision')"
    REBUY_EXTRA_ID="$(jq_val '.rebuyId // .snapshot.rebuys[-1].id')"
    request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"void_rebuy\",\"expectedRevision\":$GAME_A_REV,\"rebuyId\":$REBUY_EXTRA_ID,\"reason\":\"点重了\"}"
    if assert_status 200 "撤销误补码成功"; then
      GAME_A_REV="$(jq_val '.revision')"
      assert_jq '[.snapshot.players[] | .total_buy_in] == [100,100,200,100] and [.snapshot.players[] | .current_chips] == [273,95,30,102] and (any(.snapshot.audit_logs[]; .action == "rebuy_voided"))' "撤销补码精确回退并记录 rebuy_voided 审计日志"
    fi
  fi
else
  ac_fail "前置 A 模式牌局不存在"
fi
ac_end

# ==============================================================================
# AC-10: 乐观锁并发控制（过期 revision 返回 409）
# ==============================================================================
ac_begin "AC-10" "乐观锁：过期 expectedRevision 返回 409、缺失返回 400"
if [[ -n "$GAME_A_ID" ]]; then
  STALE_REV=$((GAME_A_REV - 1))
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$STALE_REV,\"events\":[{\"type\":\"liuju\"}]}"
  assert_status 409 "过期 expectedRevision 返回 409"
  assert_jq --argjson rev "$GAME_A_REV" '.code == "REVISION_CONFLICT" and .revision == $rev' "409 响应含 REVISION_CONFLICT 与最新 revision"

  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" '{"command":"submit_round","events":[{"type":"liuju"}]}'
  assert_status 400 "缺少 expectedRevision 返回 400"
else
  ac_fail "前置 A 模式牌局不存在"
fi
ac_end

# ==============================================================================
# AC-11: A 模式修改已入账的把（精确重算 + 改前改后留痕）
# ==============================================================================
ac_begin "AC-11" "A 模式修改已入账的把：筹码重算、版本递增、审计含改前改后"
if [[ -n "$GAME_A_ID" && -n "$ROUND6_ID" ]]; then
  # 把 Round 6 从 19 改为 29 => chips [273, 95, 20, 112], net [+173, -5, -180, +12]
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"edit_round\",\"expectedRevision\":$GAME_A_REV,\"roundId\":$ROUND6_ID,\"reason\":\"少算 10 分\",\"events\":[{\"type\":\"dianpao\",\"loser_seat\":2,\"winners\":[{\"seat_index\":3,\"amount\":29}]}]}"
  if assert_status 200 "修改 Round 6 成功"; then
    GAME_A_REV="$(jq_val '.revision')"
    assert_jq '[.snapshot.players[] | .current_chips] == [273,95,20,112] and [.snapshot.players[] | .net_profit] == [173,-5,-180,12] and .snapshot.conservation.balanced == true' "修改后筹码 [273,95,20,112] 且守恒"
    assert_jq --argjson rid "$ROUND6_ID" 'any(.snapshot.rounds[]; .id == $rid and .version == 2 and .deltas == [0,0,-29,29])' "Round 6 version 升至 2 且 deltas 更新"
    assert_jq --argjson rid "$ROUND6_ID" 'any(.snapshot.audit_logs[]; .action == "round_edited" and .target_id == $rid and .reason == "少算 10 分" and .before.deltas == [0,0,-19,19] and .after.deltas == [0,0,-29,29])' "audit_logs 完整记录 round_edited 改前改后与原因"
  fi
else
  ac_fail "前置 Round 6 不存在"
fi
ac_end

# ==============================================================================
# AC-12: A 模式撤销已入账的把 + 防重复撤销/修改
# ==============================================================================
ac_begin "AC-12" "A 模式撤销已入账的把：筹码回退、写审计日志、禁止二次操作"
if [[ -n "$GAME_A_ID" && -n "$ROUND6_ID" ]]; then
  # 撤销 Round 6 ([0,0,-29,+29]) => chips [273, 95, 49, 83], net [+173, -5, -151, -17]
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"void_round\",\"expectedRevision\":$GAME_A_REV,\"roundId\":$ROUND6_ID,\"reason\":\"该把作废\"}"
  if assert_status 200 "撤销 Round 6 成功"; then
    GAME_A_REV="$(jq_val '.revision')"
    assert_jq '[.snapshot.players[] | .current_chips] == [273,95,49,83] and [.snapshot.players[] | .net_profit] == [173,-5,-151,-17] and .snapshot.conservation.balanced == true' "撤销后筹码回退至 [273,95,49,83]"
    assert_jq --argjson rid "$ROUND6_ID" 'any(.snapshot.rounds[]; .id == $rid and .status == "voided") and any(.snapshot.audit_logs[]; .action == "round_voided" and .target_id == $rid and .reason == "该把作废")' "Round 6 置 voided 且记入审计日志"

    request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"void_round\",\"expectedRevision\":$GAME_A_REV,\"roundId\":$ROUND6_ID,\"reason\":\"重复撤销\"}"
    assert_status 409 "重复撤销已撤销把返回 409"

    request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"edit_round\",\"expectedRevision\":$GAME_A_REV,\"roundId\":$ROUND6_ID,\"reason\":\"改已撤销把\",\"events\":[{\"type\":\"liuju\"}]}"
    assert_status 409 "修改已撤销把返回 409"
  fi
else
  ac_fail "前置 Round 6 不存在"
fi
ac_end

# ==============================================================================
# AC-13: B 模式大厅入座、游客开关与开局锁座
# ==============================================================================
ac_begin "AC-13" "B 模式建桌 waiting、游客入座与开关控制、满座开局后永久锁座、观战禁止写"
request POST "/mahjong/games" "$COOKIE_A" '{"name":"验收-B仅登录","recordMode":"multi_confirm","seatCount":4,"initialBuyIn":100,"allowGuests":false}'
if [[ "$HTTP_STATUS" == "201" ]]; then
  NO_GUEST_GID="$(jq_val '.id')"
  NO_GUEST_INVITE="$(jq_val '.inviteToken')"
  CREATED_GAME_IDS+=("$NO_GUEST_GID")
  request POST "/public/mahjong/$NO_GUEST_INVITE/join" "-" '{"seatIndex":1,"name":"游客甲"}'
  assert_status 403 "allowGuests=false 拒绝未登录游客入座 (403)"
  assert_jq '.code == "GUESTS_DISABLED"' "错误码为 GUESTS_DISABLED"
else
  ac_fail "创建 allowGuests=false B 模式牌局失败（HTTP $HTTP_STATUS）"
fi

request POST "/mahjong/games" "$COOKIE_A" '{"name":"验收-B模式4人","recordMode":"multi_confirm","seatCount":4,"initialBuyIn":100,"allowGuests":true}'
GAME_B_ID=""
GAME_B_INVITE=""
GAME_B_RO=""
GAME_B_REV=""
TOK_S1=""
TOK_S2=""
TOK_S3=""
if assert_status 201 "B 模式 4 人建桌成功 (201)"; then
  GAME_B_ID="$(jq_val '.id')"
  GAME_B_INVITE="$(jq_val '.inviteToken')"
  GAME_B_RO="$(jq_val '.readonlyToken')"
  GAME_B_REV="$(jq_val '.snapshot.game.revision')"
  CREATED_GAME_IDS+=("$GAME_B_ID")
  assert_jq '.snapshot.game.status == "waiting" and (.snapshot.players | length) == 1 and .snapshot.players[0].seat_index == 0' "建桌后为 waiting 且房主占 0 号座"

  # B 模式独立只读链接校验
  if [[ -n "$GAME_B_RO" && "$GAME_B_RO" != "null" ]]; then
    request POST "/public/mahjong/$GAME_B_RO/join" "-" '{"seatIndex":1,"name":"误用只读链接"}'
    assert_status 403 "B 模式只读链接禁止 /join (403)"
  fi

  request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"start_game\",\"expectedRevision\":$GAME_B_REV}"
  assert_status 409 "未满座调用 start_game 返回 409"

  request POST "/public/mahjong/$GAME_B_INVITE/commands" "-" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_B_REV,\"events\":[{\"type\":\"liuju\"}]}"
  assert_status 403 "未入座观战者写命令返回 403"

  if [[ "$HAS_USER_B" -eq 1 ]]; then
    request POST "/public/mahjong/$GAME_B_INVITE/join" "$COOKIE_B" '{"seatIndex":1}'
    if assert_status 201 "登录用户 USER_B 入座 Seat 1 成功"; then
      GAME_B_REV="$(jq_val '.snapshot.game.revision')"
      request GET "/mahjong/games/$GAME_B_ID" "$COOKIE_B"
      assert_status 200 "已入座登录用户可直接 GET /mahjong/games/:id"
    fi
  else
    request POST "/public/mahjong/$GAME_B_INVITE/join" "-" '{"seatIndex":1,"name":"小南"}'
    if assert_status 201 "游客入座 Seat 1 成功"; then
      TOK_S1="$(jq_val '.participantToken')"
      GAME_B_REV="$(jq_val '.snapshot.game.revision')"
    fi
  fi

  request POST "/public/mahjong/$GAME_B_INVITE/join" "-" '{"seatIndex":2,"name":"小西"}'
  if assert_status 201 "游客入座 Seat 2 成功"; then
    TOK_S2="$(jq_val '.participantToken')"
    GAME_B_REV="$(jq_val '.snapshot.game.revision')"
  fi

  request POST "/public/mahjong/$GAME_B_INVITE/join" "-" '{"seatIndex":3,"name":"小北"}'
  if assert_status 201 "游客入座 Seat 3 成功"; then
    TOK_S3="$(jq_val '.participantToken')"
    GAME_B_REV="$(jq_val '.snapshot.game.revision')"
  fi

  request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"start_game\",\"expectedRevision\":$GAME_B_REV}"
  if assert_status 200 "4 人满座后房主 start_game 成功"; then
    GAME_B_REV="$(jq_val '.revision')"
    assert_jq '.snapshot.game.status == "active" and ([.snapshot.players[] | .current_chips] == [100,100,100,100])' "开局进入 active 且全员筹码 100"

    request POST "/public/mahjong/$GAME_B_INVITE/commands" "-" "{\"command\":\"leave_seat\",\"expectedRevision\":$GAME_B_REV,\"participantToken\":\"$TOK_S2\"}"
    assert_status 409 "开局后禁止离座 (409)"
    request POST "/public/mahjong/$GAME_B_INVITE/join" "-" '{"seatIndex":2,"name":"顶座人"}'
    assert_status 409 "开局后禁止中途换人/再入座 (409)"
  fi
fi
ac_end

# 辅助函数：以座位 1 / 游客身份发 B 模式命令
cmd_b_seat1() {
  local json_body="$1"
  if [[ "$HAS_USER_B" -eq 1 ]]; then
    request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_B" "$json_body"
  else
    local with_tok
    with_tok="$(jq -c --arg t "$TOK_S1" '. + {participantToken:$t}' <<<"$json_body")"
    request POST "/public/mahjong/$GAME_B_INVITE/commands" "-" "$with_tok"
  fi
}

cmd_b_guest() {
  local token="$1"
  local json_body="$2"
  local with_tok
  with_tok="$(jq -c --arg t "$token" '. + {participantToken:$t}' <<<"$json_body")"
  request POST "/public/mahjong/$GAME_B_INVITE/commands" "-" "$with_tok"
}

# ==============================================================================
# AC-14 + AC-15: B 模式提交待确认 + 同一时间仅允许一个待确认
# ==============================================================================
ac_begin "AC-14" "B 模式提交一把进入 pending：发起人自动确认、未全员确认前不入账"
PROP1_ID=""
if [[ -n "$GAME_B_ID" && -n "$TOK_S2" ]]; then
  cmd_b_seat1 "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_B_REV,\"events\":[{\"type\":\"zimo\",\"winner_seat\":1,\"unit_score\":10}]}"
  if assert_status 200 "Seat 1 提交一把进入待确认"; then
    GAME_B_REV="$(jq_val '.revision')"
    PROP1_ID="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"
    assert_jq '.snapshot.pending_proposal.status == "pending" and .snapshot.pending_proposal.confirmed_count == 1 and (.snapshot.rounds | length) == 0 and ([.snapshot.players[] | .current_chips] == [100,100,100,100])' "待确认状态：已确认 1/4、rounds 仍为 0、筹码仍为 [100,100,100,100]"
  fi
else
  ac_fail "前置 B 模式牌局未就绪"
fi
ac_end

ac_begin "AC-15" "同一时间只允许一个待确认提案（第二笔新把或补码均 409）"
if [[ -n "$GAME_B_ID" && -n "$PROP1_ID" ]]; then
  cmd_b_guest "$TOK_S2" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_B_REV,\"events\":[{\"type\":\"liuju\"}]}"
  assert_status 409 "有 pending 时再提交新把返回 409"
  assert_jq '.code == "PENDING_PROPOSAL_EXISTS"' "错误码为 PENDING_PROPOSAL_EXISTS"

  cmd_b_guest "$TOK_S2" "{\"command\":\"rebuy\",\"expectedRevision\":$GAME_B_REV,\"seatIndex\":2,\"amount\":100}"
  assert_status 409 "有 pending 时再提交补码返回 409"
  assert_jq '.code == "PENDING_PROPOSAL_EXISTS"' "错误码为 PENDING_PROPOSAL_EXISTS"
else
  ac_fail "前置 pending 提案不存在"
fi
ac_end

# ==============================================================================
# AC-16: 任意非发起人驳回并写原因 + 发起人禁止自驳
# ==============================================================================
ac_begin "AC-16" "驳回需填原因、发起人不可驳回自己、账本不变、记录审计日志"
if [[ -n "$GAME_B_ID" && -n "$PROP1_ID" ]]; then
  cmd_b_seat1 "{\"command\":\"reject_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$PROP1_ID,\"reason\":\"自己驳回\"}"
  assert_status 403 "发起人不能调用 reject_proposal 驳回自己 (403)"

  cmd_b_guest "$TOK_S2" "{\"command\":\"reject_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$PROP1_ID,\"reason\":\"   \"}"
  assert_status 400 "驳回不填原因返回 400"

  cmd_b_guest "$TOK_S2" "{\"command\":\"reject_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$PROP1_ID,\"reason\":\"算错了，是 20 分\"}"
  if assert_status 200 "Seat 2 填原因驳回成功"; then
    GAME_B_REV="$(jq_val '.revision')"
    assert_jq '.snapshot.pending_proposal == null and .snapshot.last_rejected_proposal.reject_reason == "算错了，是 20 分" and (.snapshot.rounds | length) == 0 and (any(.snapshot.audit_logs[]; .action == "proposal_rejected"))' "驳回后无 pending、展示驳回原因、账本不变且写日志"
  fi
else
  ac_fail "前置 pending 提案不存在"
fi
ac_end

# ==============================================================================
# AC-17: 待确认撤回权限
# ==============================================================================
ac_begin "AC-17" "待确认撤回：非发起人非房主返 403，发起人可撤回并写日志"
if [[ -n "$GAME_B_ID" && -n "$TOK_S2" ]]; then
  cmd_b_seat1 "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_B_REV,\"events\":[{\"type\":\"zimo\",\"winner_seat\":1,\"unit_score\":1}]}"
  if assert_status 200 "Seat 1 提交临时提案用于测撤回"; then
    GAME_B_REV="$(jq_val '.revision')"
    CANCEL_PID="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"

    cmd_b_guest "$TOK_S2" "{\"command\":\"cancel_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$CANCEL_PID}"
    assert_status 403 "非发起人且非房主调用 cancel_proposal 返回 403"

    cmd_b_seat1 "{\"command\":\"cancel_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$CANCEL_PID}"
    if assert_status 200 "发起人撤回提案成功"; then
      GAME_B_REV="$(jq_val '.revision')"
      assert_jq '.snapshot.pending_proposal == null and (any(.snapshot.audit_logs[]; .action == "proposal_cancelled"))' "撤回后 pending 清空且写入 proposal_cancelled 审计日志"
    fi
  fi
else
  ac_fail "前置 B 模式牌局未就绪"
fi
ac_end

# ==============================================================================
# AC-18: 修改重提 + 部分确认不入账 + 房主代确认留痕推动全员入账
# ==============================================================================
ac_begin "AC-18" "修改重提、逐人确认及房主代确认（非房主 403、无原因 400、留痕入账）"
B_ROUND1_ID=""
if [[ -n "$GAME_B_ID" && -n "$PROP1_ID" && -n "$TOK_S2" ]]; then
  # Seat 1 重提：自摸 20 => [-20, +60, -20, -20]
  cmd_b_seat1 "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_B_REV,\"parentProposalId\":$PROP1_ID,\"events\":[{\"type\":\"zimo\",\"winner_seat\":1,\"unit_score\":20}]}"
  if assert_status 200 "Seat 1 携带 parentProposalId 重提 20 分自摸"; then
    GAME_B_REV="$(jq_val '.revision')"
    PROP2_ID="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"

    request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$PROP2_ID}"
    if assert_status 200 "房主确认 (2/4)"; then
      GAME_B_REV="$(jq_val '.revision')"
      assert_jq '.snapshot.pending_proposal.confirmed_count == 2 and (.snapshot.rounds | length) == 0' "2/4 时仍未入账"
    fi

    cmd_b_guest "$TOK_S2" "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$PROP2_ID}"
    if assert_status 200 "Seat 2 确认 (3/4)"; then
      GAME_B_REV="$(jq_val '.revision')"
      assert_jq '.snapshot.pending_proposal.confirmed_count == 3 and (.snapshot.rounds | length) == 0' "3/4 时仍未入账"
    fi

    cmd_b_guest "$TOK_S2" "{\"command\":\"proxy_confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$PROP2_ID,\"targetSeatIndex\":3,\"reason\":\"代点\"}"
    assert_status 403 "非房主调用 proxy_confirm_proposal 返回 403"

    request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"proxy_confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$PROP2_ID,\"targetSeatIndex\":3,\"reason\":\"\"}"
    assert_status 400 "房主代确认不填原因返回 400"

    request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"proxy_confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$PROP2_ID,\"targetSeatIndex\":3,\"reason\":\"手机没电掉线\"}"
    if assert_status 200 "房主填原因代确认 Seat 3 并触发全桌落账"; then
      GAME_B_REV="$(jq_val '.revision')"
      B_ROUND1_ID="$(jq_val '.snapshot.rounds[0].id')"
      assert_jq '.applied == true and .snapshot.pending_proposal == null and (.snapshot.rounds | length) == 1' "全员确认后 Round 1 原子入账"
      assert_jq '[.snapshot.players[] | .current_chips] == [80,160,80,80] and .snapshot.conservation.balanced == true' "入账后筹码 [80,160,80,80] 且守恒"
      assert_jq '.snapshot.rounds[0].has_proxy_confirm == true and (any(.snapshot.rounds[0].proxy_confirmations[]; .seat_index == 3 and .proxy_reason == "手机没电掉线"))' "Round 1 带房主代确认留痕"
      assert_jq 'any(.snapshot.audit_logs[]; .action == "proposal_proxy_confirmed")' "audit_logs 含 proposal_proxy_confirmed"
    fi
  fi
else
  ac_fail "前置 B 模式状态未就绪"
fi
ac_end

# ==============================================================================
# AC-19: B 模式修改已入账的把需全桌重新确认（含驳回不损原把 + 重提确认更新）
# ==============================================================================
ac_begin "AC-19" "B 模式修改已入账的把：确认前不变、驳回无损、全员确认后更新并留痕"
if [[ -n "$GAME_B_ID" && -n "$B_ROUND1_ID" && -n "$TOK_S2" && -n "$TOK_S3" ]]; then
  # 先测试一次改把被驳回：原把不受任何影响
  request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"edit_round\",\"expectedRevision\":$GAME_B_REV,\"roundId\":$B_ROUND1_ID,\"reason\":\"误改 5 分\",\"events\":[{\"type\":\"zimo\",\"winner_seat\":1,\"unit_score\":5}]}"
  if assert_status 200 "发起修改 Round 1 (5分) 进入 pending"; then
    GAME_B_REV="$(jq_val '.revision')"
    EDIT_REJ_PID="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"
    assert_jq '.snapshot.rounds[0].deltas == [-20,60,-20,-20] and [.snapshot.players[] | .current_chips] == [80,160,80,80]' "待确认期间原把与筹码均不变"
    cmd_b_guest "$TOK_S2" "{\"command\":\"reject_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$EDIT_REJ_PID,\"reason\":\"不是 5 分\"}"
    if assert_status 200 "Seat 2 驳回误改提案"; then
      GAME_B_REV="$(jq_val '.revision')"
      assert_jq '.snapshot.rounds[0].deltas == [-20,60,-20,-20] and .snapshot.rounds[0].version == 1 and [.snapshot.players[] | .current_chips] == [80,160,80,80]' "驳回后原把与筹码完好无损"
    fi
  fi

  # 正式修改 Round 1：改回自摸 10 => [-10, +30, -10, -10]
  request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"edit_round\",\"expectedRevision\":$GAME_B_REV,\"roundId\":$B_ROUND1_ID,\"reason\":\"商量改回 10 分\",\"events\":[{\"type\":\"zimo\",\"winner_seat\":1,\"unit_score\":10}]}"
  if assert_status 200 "发起修改 Round 1 (10分) 进入 pending"; then
    GAME_B_REV="$(jq_val '.revision')"
    EDIT_PID="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"

    cmd_b_seat1 "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$EDIT_PID}"
    assert_status 200 "Seat 1 确认修改" && GAME_B_REV="$(jq_val '.revision')"
    cmd_b_guest "$TOK_S2" "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$EDIT_PID}"
    assert_status 200 "Seat 2 确认修改" && GAME_B_REV="$(jq_val '.revision')"
    cmd_b_guest "$TOK_S3" "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$EDIT_PID}"
    if assert_status 200 "Seat 3 确认修改并原子生效"; then
      GAME_B_REV="$(jq_val '.revision')"
      assert_jq '.applied == true and .snapshot.rounds[0].version == 2 and .snapshot.rounds[0].deltas == [-10,30,-10,-10] and [.snapshot.players[] | .current_chips] == [90,130,90,90]' "修改生效：version=2、筹码 [90,130,90,90]"
      assert_jq 'any(.snapshot.audit_logs[]; .action == "round_edited" and .before.deltas == [-20,60,-20,-20] and .after.deltas == [-10,30,-10,-10])' "audit_logs 记录改前改后"
    fi
  fi
else
  ac_fail "前置 B 模式 Round 1 不存在"
fi
ac_end

# ==============================================================================
# AC-20: B 模式撤销已入账的把需全桌确认
# ==============================================================================
ac_begin "AC-20" "B 模式撤销已入账的把需全桌确认"
if [[ -n "$GAME_B_ID" && -n "$TOK_S2" && -n "$TOK_S3" ]]; then
  request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_B_REV,\"events\":[{\"type\":\"zimo\",\"winner_seat\":0,\"unit_score\":1,\"note\":\"待撤销测试\"}]}"
  if assert_status 200 "发起 Round 2（自摸 1，流局已免确认故改用非零把）"; then
    GAME_B_REV="$(jq_val '.revision')"
    P_R2="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"
    cmd_b_seat1 "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$P_R2}"
    assert_status 200 "Seat 1 确认 Round 2" && GAME_B_REV="$(jq_val '.revision')"
    cmd_b_guest "$TOK_S2" "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$P_R2}"
    assert_status 200 "Seat 2 确认 Round 2" && GAME_B_REV="$(jq_val '.revision')"
    cmd_b_guest "$TOK_S3" "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$P_R2}"
    assert_status 200 "Seat 3 确认 Round 2 落账" && GAME_B_REV="$(jq_val '.revision')"
    B_ROUND2_ID="$(jq_val '.snapshot.rounds[-1].id')"

    request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"void_round\",\"expectedRevision\":$GAME_B_REV,\"roundId\":$B_ROUND2_ID,\"reason\":\"误录\"}"
    if assert_status 200 "发起撤销 Round 2 进入 pending"; then
      GAME_B_REV="$(jq_val '.revision')"
      VOID_PID="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"
      assert_jq --argjson rid "$B_ROUND2_ID" 'any(.snapshot.rounds[]; .id == $rid and .status == "committed")' "全员确认前 Round 2 仍为 committed"

      cmd_b_seat1 "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$VOID_PID}"
      assert_status 200 "Seat 1 确认撤销" && GAME_B_REV="$(jq_val '.revision')"
      cmd_b_guest "$TOK_S2" "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$VOID_PID}"
      assert_status 200 "Seat 2 确认撤销" && GAME_B_REV="$(jq_val '.revision')"
      cmd_b_guest "$TOK_S3" "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$VOID_PID}"
      if assert_status 200 "全员确认撤销 Round 2 生效"; then
        GAME_B_REV="$(jq_val '.revision')"
        assert_jq --argjson rid "$B_ROUND2_ID" 'any(.snapshot.rounds[]; .id == $rid and .status == "voided") and any(.snapshot.audit_logs[]; .action == "round_voided" and .target_id == $rid)' "Round 2 已置 voided 并记录审计日志"
      fi
    fi
  fi
else
  ac_fail "前置 B 模式牌局未就绪"
fi
ac_end

# ==============================================================================
# AC-21: B 模式补码需全桌确认 + 待确认期间禁止终局结算
# ==============================================================================
ac_begin "AC-21" "B 模式补码需全桌确认，且待确认期间禁止终局结算(409)"
if [[ -n "$GAME_B_ID" && -n "$TOK_S2" && -n "$TOK_S3" ]]; then
  cmd_b_guest "$TOK_S2" "{\"command\":\"rebuy\",\"expectedRevision\":$GAME_B_REV,\"seatIndex\":2,\"amount\":100,\"note\":\"补一手\"}"
  if assert_status 200 "Seat 2 发起补码 100 进入 pending"; then
    GAME_B_REV="$(jq_val '.revision')"
    REBUY_PID="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"
    assert_jq '.snapshot.players[2].total_buy_in == 100 and .snapshot.players[2].current_chips == 90' "未全员确认前 Seat 2 投入与筹码均不变"

    request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"settle_game\",\"expectedRevision\":$GAME_B_REV}"
    assert_status 409 "存在 pending 提案时 settle_game 返回 409"

    request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$REBUY_PID}"
    assert_status 200 "房主确认补码" && GAME_B_REV="$(jq_val '.revision')"
    cmd_b_seat1 "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$REBUY_PID}"
    assert_status 200 "Seat 1 确认补码" && GAME_B_REV="$(jq_val '.revision')"
    cmd_b_guest "$TOK_S3" "{\"command\":\"confirm_proposal\",\"expectedRevision\":$GAME_B_REV,\"proposalId\":$REBUY_PID}"
    if assert_status 200 "全员确认补码生效"; then
      GAME_B_REV="$(jq_val '.revision')"
      assert_jq '.snapshot.players[2].total_buy_in == 200 and .snapshot.players[2].current_chips == 190 and .snapshot.players[2].net_profit == -10 and .snapshot.conservation.balanced == true' "补码后 Seat 2 投入 200、筹码 190、净负 -10 且守恒"
    fi
  fi
else
  ac_fail "前置 B 模式牌局未就绪"
fi
ac_end

# ==============================================================================
# AC-22: 终局结算、纯筹码无金额、最少转账核平及与 buildTransferPlan 一致性
# ==============================================================================
ac_begin "AC-22" "终局结算（纯筹码无金额）、最少转账核平、与 buildTransferPlan 一致、从进行中移除"
if [[ -n "$GAME_A_ID" ]]; then
  # 结算 A 模式（net_profit = [+173, -5, -151, -17]）
  request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"settle_game\",\"expectedRevision\":$GAME_A_REV}"
  if assert_status 200 "A 模式终局结算成功"; then
    GAME_A_REV="$(jq_val '.revision')"
    assert_jq '.snapshot.game.status == "settled"' "状态变为 settled"
    assert_jq '(.snapshot.settlement | tostring | test("yuan|money|currency|rate|price"; "i") | not)' "settlement 不含任何金额/汇率字段"
    assert_jq '(.snapshot.settlement.transfers | length) == 3 and ([.snapshot.settlement.transfers[] | .amount] | add) == 173' "A 模式最少转账为 3 笔且总额 173"
    assert_jq '.snapshot.settlement.transfers[0] | (.from == "西家" and .to == "东家" and .amount == 151)' "第 1 笔最大转账 西家 -> 东家 151"

    PARITY_OK="$(node --input-type=module -e '
      import fs from "fs";
      import { pathToFileURL } from "url";
      const mod = await import(pathToFileURL(process.argv[1]).href);
      const snap = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).snapshot;
      const expected = mod.buildTransferPlan({
        persons: snap.settlement.players.map(p => ({ name: p.name, total_spent: p.current_chips, should_pay: p.total_buy_in }))
      });
      const actual = snap.settlement.transfers.map(t => ({ from: t.from, to: t.to, amount: t.amount }));
      console.log(JSON.stringify(expected) === JSON.stringify(actual) ? "MATCH" : `DIFF expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
    ' "$REPO_ROOT/client/src/utils/accountingSettlement.js" "$BODY_FILE" 2>/dev/null || echo "NODE_ERR")"
    if [[ "$PARITY_OK" == "MATCH" ]]; then
      ac_pass_note "服务端 settlement.transfers 与 accountingSettlement.buildTransferPlan 完全一致"
    else
      ac_fail "与 buildTransferPlan 不一致：$PARITY_OK"
    fi

    request POST "/mahjong/games/$GAME_A_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$GAME_A_REV,\"events\":[{\"type\":\"liuju\"}]}"
    assert_status 409 "终局后禁止提交新把 (409)"

    request GET "/dashboard/in-progress" "$COOKIE_A"
    assert_jq --argjson id "$GAME_A_ID" 'all(.[]; .module != "mahjong" or .id != $id)' "终局后自动从 /dashboard/in-progress 移除"
  fi
else
  ac_fail "前置 A 模式牌局不存在"
fi

if [[ -n "$GAME_B_ID" ]]; then
  # 结算 B 模式（net_profit = [-10, +30, -10, -10]）
  request POST "/mahjong/games/$GAME_B_ID/commands" "$COOKIE_A" "{\"command\":\"settle_game\",\"expectedRevision\":$GAME_B_REV}"
  if assert_status 200 "B 模式终局结算成功"; then
    assert_jq '.snapshot.game.status == "settled" and (.snapshot.settlement.transfers | length) == 3 and ([.snapshot.settlement.transfers[] | .amount] | add) == 30' "B 模式平账 3 笔共 30 分"
  fi
fi
ac_end

# ==============================================================================
# AC-23: 3 人牌局完整闭环
# ==============================================================================
ac_begin "AC-23" "3 人局完整闭环：自摸(2家付)、点炮、暗杠(2家付)、负余额、补码、终局 2 笔平账"
request POST "/mahjong/games" "$COOKIE_A" '{"name":"验收-3人局","recordMode":"host_only","seatCount":3,"initialBuyIn":100,"playerNames":["东","南","西"]}'
if assert_status 201 "3 人局建桌成功"; then
  G3_ID="$(jq_val '.id')"
  G3_REV="$(jq_val '.snapshot.game.revision')"
  CREATED_GAME_IDS+=("$G3_ID")

  # Round 1: Seat 0 自摸 15 => [+30, -15, -15] => chips [130, 85, 85]
  request POST "/mahjong/games/$G3_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$G3_REV,\"events\":[{\"type\":\"zimo\",\"winner_seat\":0,\"unit_score\":15}]}"
  assert_status 200 "3 人自摸入账" && G3_REV="$(jq_val '.revision')"
  assert_jq '[.snapshot.players[] | .current_chips] == [130,85,85]' "3 人自摸后筹码 [130,85,85]"

  # Round 2: Seat 1 点炮 Seat 2 25 分 + Seat 2 暗杠 5 分([-5,-5,+10]) => [-5,-30,+35] => chips [125, 55, 120]
  request POST "/mahjong/games/$G3_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$G3_REV,\"events\":[{\"type\":\"dianpao\",\"loser_seat\":1,\"winners\":[{\"seat_index\":2,\"amount\":25}]},{\"type\":\"an_gang\",\"winner_seat\":2,\"unit_score\":5}]}"
  assert_status 200 "3 人点炮+暗杠入账" && G3_REV="$(jq_val '.revision')"
  assert_jq '[.snapshot.players[] | .current_chips] == [125,55,120] and .snapshot.conservation.balanced == true' "Round 2 后筹码 [125,55,120]"

  # Round 3: Seat 1 点炮 Seat 0 80 分 => chips [205, -25, 120]（负余额）
  request POST "/mahjong/games/$G3_ID/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$G3_REV,\"events\":[{\"type\":\"dianpao\",\"loser_seat\":1,\"winners\":[{\"seat_index\":0,\"amount\":80}]}]}"
  assert_status 200 "3 人局扣至负余额" && G3_REV="$(jq_val '.revision')"
  assert_jq '[.snapshot.players[] | .current_chips] == [205,-25,120] and .snapshot.players[1].is_negative == true' "Seat 1 负余额 -25"

  # Seat 1 补码 100 => total_buy_in [100,200,100], chips [205,75,120], net [+105,-125,+20]
  request POST "/mahjong/games/$G3_ID/commands" "$COOKIE_A" "{\"command\":\"rebuy\",\"expectedRevision\":$G3_REV,\"seatIndex\":1}"
  assert_status 200 "3 人局补码 100" && G3_REV="$(jq_val '.revision')"

  # 终局：南(-125) -> 东(+105) 105，南 -> 西(+20) 20，共 2 笔
  request POST "/mahjong/games/$G3_ID/commands" "$COOKIE_A" "{\"command\":\"settle_game\",\"expectedRevision\":$G3_REV}"
  if assert_status 200 "3 人局终局结算成功"; then
    assert_jq '(.snapshot.settlement.transfers | length) == 2 and .snapshot.settlement.transfers[0] == {from_seat:1,from:"南",to_seat:0,to:"东",amount:105} and .snapshot.settlement.transfers[1] == {from_seat:1,from:"南",to_seat:2,to:"西",amount:20}' "3 人终局 2 笔最少转账完全精确"
  fi
fi
ac_end

# ==============================================================================
# AC-29 ~ AC-35：主人 2026-12-16 补充（协调者编写，黑盒）
# ==============================================================================
g2_rev() {
  request GET "/mahjong/games/$G2_ID" "$COOKIE_A"
  G2_REV="$(jq -r '(.game.revision // .snapshot.game.revision)' <<<"$HTTP_BODY")"
}
g2_owner() { request POST "/mahjong/games/$G2_ID/commands" "$COOKIE_A" "$1"; }
g2_guest() {
  local with_tok
  with_tok="$(jq -c --arg t "$1" '. + {participantToken:$t}' <<<"$2")"
  request POST "/public/mahjong/$G2_INV/commands" "-" "$with_tok"
}
g2_chips() { g2_rev; jq -c '[(.snapshot // .).players[] | .current_chips]' <<<"$HTTP_BODY"; }
g2_snap() { g2_rev; }

ac_begin "AC-29" "不做辅助算分：底分/番数/封顶字段 400；小数、0、负分 400"
request POST "/mahjong/games" "$COOKIE_A" '{"name":"验收-禁字段","recordMode":"host_only","seatCount":4,"initialBuyIn":100,"playerNames":["东","南","西","北"],"baseScore":1}'
assert_status 400 "建桌带 baseScore 返回 400"
request POST "/mahjong/games" "$COOKIE_A" '{"name":"验收-禁字段2","recordMode":"host_only","seatCount":4,"initialBuyIn":100,"playerNames":["东","南","西","北"],"fanCalcMode":"linear","scoreCap":32}'
assert_status 400 "建桌带 fanCalcMode/scoreCap 返回 400"
request POST "/mahjong/games" "$COOKIE_A" '{"name":"验收-AC29","recordMode":"host_only","seatCount":4,"initialBuyIn":100,"playerNames":["东","南","西","北"]}'
if assert_status 201 "合法建桌"; then
  G29="$(jq_val '.id')"; CREATED_GAME_IDS+=("$G29"); R29="$(jq_val '.snapshot.game.revision')"
  for ev in '{"type":"zimo","winner_seat":0,"unit_score":8,"fan":3}' '{"type":"zimo","winner_seat":0,"unit_score":8,"base_score":1}' '{"type":"zimo","winner_seat":0,"unit_score":8,"capped":false}' '{"type":"zimo","winner_seat":0,"unit_score":2.5}' '{"type":"zimo","winner_seat":0,"unit_score":0}' '{"type":"zimo","winner_seat":0,"unit_score":-3}'; do
    request POST "/mahjong/games/$G29/commands" "$COOKIE_A" "{\"command\":\"submit_round\",\"expectedRevision\":$R29,\"events\":[$ev]}"
    assert_status 400 "事件 $ev 被拒"
  done
  request GET "/mahjong/games/$G29" "$COOKIE_A"
  assert_jq '((.snapshot // .).rounds | length) == 0' "被拒后账本无任何把"
fi
ac_end

# ---- 共用 B 模式牌局：房主 0 号、游客 1/2 号、线下席位 3 号“老王” ----
G2_ID=""; G2_INV=""; G2_REV=""; T1=""; T2=""
request POST "/mahjong/games" "$COOKIE_A" '{"name":"验收-B补充","recordMode":"multi_confirm","seatCount":4,"initialBuyIn":100,"allowGuests":true}'
if [[ "$HTTP_STATUS" == "201" ]]; then
  G2_ID="$(jq_val '.id')"; G2_INV="$(jq_val '.inviteToken')"; CREATED_GAME_IDS+=("$G2_ID")
  request POST "/public/mahjong/$G2_INV/join" "-" '{"seatIndex":1,"name":"游客一"}'; T1="$(jq_val '.participantToken')"
  request POST "/public/mahjong/$G2_INV/join" "-" '{"seatIndex":2,"name":"游客二"}'; T2="$(jq_val '.participantToken')"
  g2_rev; g2_owner "{\"command\":\"add_offline_seat\",\"expectedRevision\":$G2_REV,\"seatIndex\":3,\"name\":\"老王\"}"
  [[ "$HTTP_STATUS" == "200" ]] || echo "  [INFO] add_offline_seat HTTP $HTTP_STATUS ${HTTP_BODY:0:200}"
  g2_rev; g2_owner "{\"command\":\"start_game\",\"expectedRevision\":$G2_REV}"
  [[ "$HTTP_STATUS" == "200" ]] || echo "  [INFO] start_game HTTP $HTTP_STATUS ${HTTP_BODY:0:200}"
fi

ac_begin "AC-30" "线下席位：提案创建时自动由房主代确认，原因“线下席位”，留审计"
if [[ -n "$G2_ID" && -n "$T1" ]]; then
  g2_rev; assert_jq '(.snapshot // .).game.status == "active" and ((.snapshot // .).players[3].is_offline_seat == true or (.snapshot // .).players[3].is_offline_seat == 1) and (.snapshot // .).players[3].name == "老王"' "开局 active，3 号为线下席位老王"
  g2_guest "$T1" "{\"command\":\"submit_round\",\"expectedRevision\":$G2_REV,\"events\":[{\"type\":\"zimo\",\"winner_seat\":1,\"unit_score\":5}]}"
  if assert_status 200 "游客一提交自摸 5 进入待确认"; then
    P30="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"
    g2_rev
    assert_jq 'any((.snapshot // .).audit_logs[]; .action == "proposal_proxy_confirmed" and .reason == "线下席位")' "审计有 proposal_proxy_confirmed，原因“线下席位”"
    assert_jq '(.snapshot // .).pending_proposal.confirmed_count == 2' "待确认已确认 2/4（发起人 + 线下席位）"
    g2_guest "$T2" "{\"command\":\"confirm_proposal\",\"proposalId\":$P30,\"proposalVersion\":1}"; assert_status 200 "游客二确认"
    g2_owner "{\"command\":\"confirm_proposal\",\"proposalId\":$P30,\"proposalVersion\":1}"; assert_status 200 "房主确认后入账"
    [[ "$(g2_chips)" == "[95,115,95,95]" ]] && ac_pass_note "入账后筹码 [95,115,95,95]" || ac_fail "入账后筹码应为 [95,115,95,95]，实际 $(g2_chips)"
  fi
else
  ac_fail "前置 B 模式牌局未就绪"
fi
ac_end

ac_begin "AC-35" "并发确认按 proposalId+proposalVersion：旧版本 409，并发确认零 409/500 且只入账一次"
if [[ -n "$G2_ID" && -n "$T2" ]]; then
  g2_rev
  g2_guest "$T2" "{\"command\":\"submit_round\",\"expectedRevision\":$G2_REV,\"events\":[{\"type\":\"dianpao\",\"loser_seat\":0,\"winners\":[{\"seat_index\":2,\"amount\":4}]}]}"
  if assert_status 200 "游客二提交点炮 4 进入待确认"; then
    P35="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"
    g2_rev
    g2_guest "$T2" "{\"command\":\"update_proposal\",\"expectedRevision\":$G2_REV,\"proposalId\":$P35,\"events\":[{\"type\":\"dianpao\",\"loser_seat\":0,\"winners\":[{\"seat_index\":2,\"amount\":6}]}]}"
    assert_status 200 "发起人修改为 6 分" && assert_jq '.proposalVersion == 2' "提案版本变为 2"
    g2_guest "$T1" "{\"command\":\"confirm_proposal\",\"proposalId\":$P35,\"proposalVersion\":1}"
    assert_status 409 "拿旧版本 1 确认返回 409"
    ROUNDS_BEFORE="$(g2_rev; jq '[(.snapshot // .).rounds[] | select(.status=="committed")] | length' <<<"$HTTP_BODY")"
    B1="{\"command\":\"confirm_proposal\",\"proposalId\":$P35,\"proposalVersion\":2,\"participantToken\":\"$T1\"}"
    B0="{\"command\":\"confirm_proposal\",\"proposalId\":$P35,\"proposalVersion\":2}"
    curl -sS -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' --data "$B1" "$BASE_URL/public/mahjong/$G2_INV/commands" >"$TMP_DIR/c1" &
    curl -sS -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' --data "$B1" "$BASE_URL/public/mahjong/$G2_INV/commands" >"$TMP_DIR/c2" &
    curl -sS -o /dev/null -w '%{http_code}\n' -X POST -b "$COOKIE_A" -H 'Content-Type: application/json' --data "$B0" "$BASE_URL/mahjong/games/$G2_ID/commands" >"$TMP_DIR/c3" &
    wait
    CODES="$(cat "$TMP_DIR/c1" "$TMP_DIR/c2" "$TMP_DIR/c3" | tr '\n' ' ')"
    if grep -qE '409|5[0-9][0-9]' <<<"$CODES"; then ac_fail "并发确认出现 409/5xx：$CODES"; else ac_pass_note "并发确认状态码 $CODES"; fi
    ROUNDS_AFTER="$(g2_rev; jq '[(.snapshot // .).rounds[] | select(.status=="committed")] | length' <<<"$HTTP_BODY")"
    [[ "$ROUNDS_AFTER" == "$((ROUNDS_BEFORE + 1))" ]] && ac_pass_note "只入账一次（$ROUNDS_BEFORE → $ROUNDS_AFTER）" || ac_fail "入账次数异常：$ROUNDS_BEFORE → $ROUNDS_AFTER"
    [[ "$(g2_chips)" == "[89,115,101,95]" ]] && ac_pass_note "筹码 [89,115,101,95]" || ac_fail "筹码应为 [89,115,101,95]，实际 $(g2_chips)"
  fi
else
  ac_fail "前置 B 模式牌局未就绪"
fi
ac_end

ac_begin "AC-31" "房主代确认：不填原因 400；对在线玩家也可代确认，审计记原因"
if [[ -n "$G2_ID" && -n "$T1" ]]; then
  g2_rev
  g2_guest "$T1" "{\"command\":\"submit_round\",\"expectedRevision\":$G2_REV,\"events\":[{\"type\":\"zimo\",\"winner_seat\":2,\"unit_score\":3}]}"
  if assert_status 200 "游客一提交自摸 3（赢家 2 号）"; then
    P31="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"
    g2_owner "{\"command\":\"proxy_confirm_proposal\",\"proposalId\":$P31,\"proposalVersion\":1,\"targetSeatIndex\":2}"
    assert_status 400 "代确认不填原因返回 400"
    g2_guest "$T1" "{\"command\":\"proxy_confirm_proposal\",\"proposalId\":$P31,\"proposalVersion\":1,\"targetSeatIndex\":2,\"reason\":\"越权\"}"
    assert_status 403 "非房主代确认返回 403"
    g2_owner "{\"command\":\"proxy_confirm_proposal\",\"proposalId\":$P31,\"proposalVersion\":1,\"targetSeatIndex\":2,\"reason\":\"手机没电\"}"
    assert_status 200 "房主填原因代确认在线的 2 号"
    g2_owner "{\"command\":\"confirm_proposal\",\"proposalId\":$P31,\"proposalVersion\":1}"; assert_status 200 "房主确认后入账"
    g2_rev
    assert_jq 'any((.snapshot // .).audit_logs[]; .action == "proposal_proxy_confirmed" and .reason == "手机没电")' "审计记录代确认原因“手机没电”"
    [[ "$(g2_chips)" == "[86,112,110,92]" ]] && ac_pass_note "筹码 [86,112,110,92]" || ac_fail "筹码应为 [86,112,110,92]，实际 $(g2_chips)"
  fi
else
  ac_fail "前置 B 模式牌局未就绪"
fi
ac_end

ac_begin "AC-34" "流局免确认直接入账；有待确认时 409；提交人/房主可直接撤销，他人 403"
if [[ -n "$G2_ID" && -n "$T1" && -n "$T2" ]]; then
  g2_rev; N0="$(jq '[(.snapshot // .).rounds[] | select(.status=="committed")] | length' <<<"$HTTP_BODY")"
  g2_guest "$T1" "{\"command\":\"submit_round\",\"expectedRevision\":$G2_REV,\"events\":[{\"type\":\"liuju\"}]}"
  if assert_status 200 "游客一记流局"; then
    g2_rev
    assert_jq --argjson n "$((N0 + 1))" '(.snapshot // .).pending_proposal == null and ([(.snapshot // .).rounds[] | select(.status=="committed")] | length) == $n' "无待确认，已入账把数 +1"
    LJ_ID="$(jq -r '[(.snapshot // .).rounds[] | select(.status=="committed")] | last | .id' <<<"$HTTP_BODY")"
    [[ "$(g2_chips)" == "[86,112,110,92]" ]] && ac_pass_note "流局后筹码不变" || ac_fail "流局后筹码变了：$(g2_chips)"
    g2_rev; g2_guest "$T2" "{\"command\":\"void_round\",\"expectedRevision\":$G2_REV,\"roundId\":$LJ_ID,\"reason\":\"他人撤销\"}"
    assert_status 403 "非提交人非房主撤销流局返回 403"
    g2_rev; g2_guest "$T1" "{\"command\":\"void_round\",\"expectedRevision\":$G2_REV,\"roundId\":$LJ_ID,\"reason\":\"误点\"}"
    assert_status 200 "提交人直接撤销流局"
    g2_rev
    assert_jq --argjson rid "$LJ_ID" 'any((.snapshot // .).rounds[]; .id == $rid and .status == "voided") and (.snapshot // .).pending_proposal == null and any((.snapshot // .).audit_logs[]; .action == "round_voided" and .target_id == $rid)' "流局已撤销、无待确认、有 round_voided 审计"
  fi
  g2_rev; g2_guest "$T2" "{\"command\":\"submit_round\",\"expectedRevision\":$G2_REV,\"events\":[{\"type\":\"zimo\",\"winner_seat\":2,\"unit_score\":1}]}"
  PX="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"
  g2_rev; g2_guest "$T1" "{\"command\":\"submit_round\",\"expectedRevision\":$G2_REV,\"events\":[{\"type\":\"liuju\"}]}"
  assert_status 409 "有待确认时记流局返回 409"
  g2_rev; g2_guest "$T2" "{\"command\":\"cancel_proposal\",\"expectedRevision\":$G2_REV,\"proposalId\":$PX}"
  assert_status 200 "撤回临时提案"
else
  ac_fail "前置 B 模式牌局未就绪"
fi
ac_end

ac_begin "AC-33" "游客认领座位：重复 pending 409；批准后旧令牌 403、新令牌可用；驳回不影响原令牌"
T2NEW=""
if [[ -n "$G2_ID" && -n "$T2" ]]; then
  request POST "/public/mahjong/$G2_INV/claim" "-" '{"seatIndex":2,"note":"换手机了"}'
  if assert_status 201 "认领 2 号座位申请成功"; then
    CL1="$(jq_val '.claimId')"; T2NEW="$(jq_val '.claimToken // .participantToken')"
    request POST "/public/mahjong/$G2_INV/claim" "-" '{"seatIndex":2}'
    assert_status 409 "同座位第二个待审批认领返回 409"
    request POST "/public/mahjong/$G2_INV/claim" "-" '{"seatIndex":3}'
    assert_status 400 "线下席位不可认领 (400)"
    g2_rev; g2_guest "$T1" "{\"command\":\"approve_seat_claim\",\"expectedRevision\":$G2_REV,\"claimId\":$CL1}"
    assert_status 403 "非房主批准返回 403"
    g2_rev; g2_owner "{\"command\":\"approve_seat_claim\",\"expectedRevision\":$G2_REV,\"claimId\":$CL1}"
    assert_status 200 "房主批准认领"
    g2_rev; g2_guest "$T2" "{\"command\":\"submit_round\",\"expectedRevision\":$G2_REV,\"events\":[{\"type\":\"liuju\"}]}"
    assert_status 403 "旧令牌提交返回 403"
    g2_rev; g2_guest "$T2NEW" "{\"command\":\"submit_round\",\"expectedRevision\":$G2_REV,\"events\":[{\"type\":\"liuju\"}]}"
    if assert_status 200 "新令牌可记流局"; then
      g2_rev; LJ2="$(jq -r '[(.snapshot // .).rounds[] | select(.status=="committed")] | last | .id' <<<"$HTTP_BODY")"
      g2_guest "$T2NEW" "{\"command\":\"void_round\",\"expectedRevision\":$G2_REV,\"roundId\":$LJ2,\"reason\":\"测试清理\"}"
    fi
    g2_rev; assert_jq 'any((.snapshot // .).audit_logs[]; .action == "seat_claim_approved")' "审计有 seat_claim_approved"
  fi
  request POST "/public/mahjong/$G2_INV/claim" "-" '{"seatIndex":1}'
  if assert_status 201 "认领 1 号座位申请"; then
    CL2="$(jq_val '.claimId')"
    g2_rev; g2_owner "{\"command\":\"reject_seat_claim\",\"expectedRevision\":$G2_REV,\"claimId\":$CL2,\"reason\":\"不是本人\"}"
    assert_status 200 "房主驳回认领"
    g2_rev; g2_guest "$T1" "{\"command\":\"heartbeat\"}"
    assert_status 200 "驳回后原令牌仍可用"
  fi
else
  ac_fail "前置 B 模式牌局未就绪"
fi
ac_end

ac_begin "AC-32" "结算后房主重开：非房主拒绝；重开后可继续记分，再结算守恒"
if [[ -n "$G2_ID" && -n "$T1" && -n "$T2NEW" ]]; then
  g2_rev; g2_owner "{\"command\":\"settle_game\",\"expectedRevision\":$G2_REV}"
  if assert_status 200 "结算"; then
    g2_rev; g2_guest "$T1" "{\"command\":\"reopen_game\",\"expectedRevision\":$G2_REV}"
    [[ "$HTTP_STATUS" == "403" || "$HTTP_STATUS" == "404" ]] && ac_pass_note "非房主重开被拒 (HTTP $HTTP_STATUS)" || ac_fail "非房主重开应 403/404，实际 $HTTP_STATUS"
    g2_rev; g2_owner "{\"command\":\"reopen_game\",\"expectedRevision\":$G2_REV,\"reason\":\"还要再打两把\"}"
    assert_status 200 "房主重开"
    g2_rev
    assert_jq '(.snapshot // .).game.status == "active" and any((.snapshot // .).audit_logs[]; .action == "game_reopened")' "状态回到 active，审计有 game_reopened"
    g2_owner "{\"command\":\"submit_round\",\"expectedRevision\":$G2_REV,\"events\":[{\"type\":\"zimo\",\"winner_seat\":0,\"unit_score\":5}]}"
    if assert_status 200 "重开后房主提交自摸 5"; then
      P32="$(jq_val '.proposalId // .snapshot.pending_proposal.id')"
      g2_guest "$T1" "{\"command\":\"confirm_proposal\",\"proposalId\":$P32,\"proposalVersion\":1}"; assert_status 200 "游客一确认"
      g2_guest "$T2NEW" "{\"command\":\"confirm_proposal\",\"proposalId\":$P32,\"proposalVersion\":1}"; assert_status 200 "游客二（新令牌）确认入账"
      [[ "$(g2_chips)" == "[101,107,105,87]" ]] && ac_pass_note "筹码 [101,107,105,87]" || ac_fail "筹码应为 [101,107,105,87]，实际 $(g2_chips)"
    fi
    g2_rev; g2_owner "{\"command\":\"settle_game\",\"expectedRevision\":$G2_REV}"
    if assert_status 200 "再次结算"; then
      g2_rev
      assert_jq '((.snapshot // .).players | map(.current_chips) | add) == ((.snapshot // .).players | map(.total_buy_in) | add) and ((.snapshot // .).players | map(.current_chips - .total_buy_in) | add) == 0 and (.snapshot // .).game.status == "settled"' "再结算：余额和 = 带入和，净输赢和 = 0"
      assert_jq '((.snapshot // .).settlement.transfers | map(.amount) | add) == 13' "转账总额 13（净输赢 [+1,+7,+5,-13]）"
    fi
  fi
else
  ac_fail "前置 B 模式牌局或认领令牌未就绪"
fi
ac_end

# ==============================================================================
# 汇总输出
# ==============================================================================
echo
echo "========================================"
printf '麻将黑盒验收汇总：PASS=%d  FAIL=%d  SKIP=%d\n' "$PASSED" "$FAILED" "$SKIPPED"
echo "========================================"

if [[ "$FAILED" -gt 0 ]]; then
  exit 1
fi
exit 0
