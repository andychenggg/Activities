# 掼蛋后端、规则引擎与电脑 AI 全量测试问题修复 — 执行记录

- **状态**：已完成实现与全量验收，已提交至独立分支 `fix/guandan-backend`（未 push、未合入 `master`）
- **基线提交**：`5b1e3be`（`master`）
- **工作区与分支**：`/root/code/Activities-fix-guandan-backend`（分支 `fix/guandan-backend`）
- **并行协作线**：本线负责后端 / 规则引擎 / 前后端同构模块 `client/src/utils/guandanCards.js` / 电脑 AI；前端 UI 线由 `fix/guandan-ui` 负责，阶段一 6 项接口与字段契约已全部对齐确认
- **执行日期**：2026-12-16

---

## 一、与前端 UI 线对齐的接口与快照契约

1. **头游与末游同队（升 1 级）不进贡（补充-1）**
   - `rules.planTribute(prevOrder4, hands, level)` 在 `upgrade === 1`（头游与末游同队，如 `[0, 1, 3, 2]`、`[1, 0, 2, 3]`）时返回 `{ anti: false, payers: [], receivers: [] }`。
   - `engine.createHandState` 见 `plan.payers.length === 0` 时直接 `phase = 'playing'`、`currentSeat = prevFinishOrder[0]`（上把头游先出）、`state.tribute = null`（不置 `anti_tribute`）。
2. **中途 `end_game` / `abandoned` 快照与结算字段约定（严重-3）**
   - 仅当当前把处于进行中（`tribute` / `return` / `playing`）时，同步改写 `guandan_online_hands.state_json`（`phase = 'abandoned'`、`currentSeat = null`、`windPickup = null`，保留真实 `hands` / `finishOrder` / `history`）；若当前把已为 `finished`（两把间隔等待开下一把倒计时期间结束整局），保留 `phase = 'finished'` 与 `records`，不覆写为 `abandoned`，仅置 `game.status = 'completed'` 并清空 `next_hand_at_ms`。
   - 中途 `end_game` 后的快照结构：
     - `snapshot.game`：`status = 'completed'`、`winner_team = null`、`paused = false`、`paused_by = null`、`paused_at_ms = null`
     - `snapshot.hand`（大厅结束时为 `null`）：`id`、`number`、`turn_started_ms`、`deadline_ms = null`、`next_hand_at_ms = null`、`abandoned = true`
     - `snapshot.table`（大厅结束时为 `null`）：
       - `table.hand`：`phase = 'abandoned'`、`current_seat = null`、`acting_seats = []`、`level`、`lead`、`history`、`finish_order`（仅含终止前真实已出完座位）、`tribute`、`wind_pickup = null`
       - `table.seats[0..3]`：全阶段统一返回 `{ seat_index, card_count, finished, finish_rank }`（`finished = (card_count === 0)`）；已出完者 `finished = true`、`card_count = 0`、`finish_rank = 1|2|3`；中途未出完者 `finished = false`、`card_count > 0`、`finish_rank = null`。`remaining_cards` 保持仅在 `table.hand.phase === 'finished'` 返回（`abandoned` 不亮暗牌，兼容既有隐私边界）。
     - `snapshot.hints = []`；`snapshot.records` 仅含已正常打完的把（废弃把不入 `guandan_hand_records`）。
3. **还贡候选函数签名与兜底分层（严重-1）**
   - `server/guandan-rules.js` 与 `client/src/utils/guandanCards.js` 统一为 `returnCandidates(hand, level = null)`。
   - `level` 未传或为 `null` 时向后兼容按自然点数 `2..10` → 非王 → 全手过滤；传入有效 `level (2..14)` 时：
     1. 正常候选：自然点数 `2..10` 且 `r !== level`（同时排除红桃逢人配与打 2–10 时的非红桃级牌）；
     2. 兜底一：非王且非级牌（`J/Q/K/A`，避免强迫交出红桃逢人配或刚收到的级牌贡牌）；
     3. 兜底二：非王且非红桃逢人配（其他花色级牌）；
     4. 兜底三：任意非王牌（极端仅剩红桃逢人配 + 王）；
     5. 兜底四：全手牌（仅全王）。
4. **接风生效显性字段（优化-3）**
   - `table.hand.wind_pickup`：未触发时为 `null`；头游或二游出完最后一手、其余全部在手敌方 `pass` 触发接风清空 `lead` 时设为 `{ from_seat, to_seat, seq: history.length }`；下一手 `play` 执行或本把 `finished`/`abandoned` 时重置为 `null`。
5. **过 A 结算字段（保持兼容）**
   - 整局级：`snapshot.game.status === 'completed'` 且 `snapshot.game.winner_team !== null`（`0 | 1`）；
   - 逐把记录级：`snapshot.records[i].game_winner !== null`（`0 | 1`）；打 A 未过继续打 A：`record.level === 14 && record.winner_team === record.playing_team && record.game_winner === null`。
6. **公开邀请接口 `game_path`（补充-2，方案 A）**
   - `GET /public/guandan/online/:inviteToken`、`POST .../join` 与 `POST .../commands` 响应快照均同步携带最新 `game_path`：
     - 匿名游客：`null`
     - 已登录且未入座非房主观战者：`'/games/guandan'`
     - 已登录且为房主或已入座玩家：`'/games/guandan/online/:gameId'`

---

## 二、19 项问题逐项修复清单与先红后绿 TDD 证据

> 先行新增回归测试文件 `server/test/guandan-test-fixes.test.js`（19 个 1 对 1 专项用例），修复前运行结果为 **0 pass / 19 fail**；同时 `server/test/big-two-winning-line-acceptance.test.js` 在基线并发全量 `npm test` 首轮即稳定复现红灯（`组D-3: 13 张满手平均单次耗时应 < 5ms，实际 6.97ms`）。修复后 19 项回归用例与全量测试全部转绿。

| # | 编号 | 问题摘要 | 修改文件 | 根因与修复方案 | 对应回归测试与红→绿记录 |
|---|---|---|---|---|---|
| 1 | 严重-1 | 还贡候选未排除红桃级牌及打 2–10 级牌 | `server/guandan-rules.js`<br>`client/src/utils/guandanCards.js`<br>`server/guandan-online.js`<br>`server/guandan-bot.js` | 原 `returnCandidates(hand)` 未接 `level`，打 2–10 时把红桃逢人配和非红桃级牌放入候选。统一改为 `returnCandidates(hand, level)` 并按 4 级兜底排除逢人配与级牌，同步更新引擎校验、`fallbackAction` 与三档 AI `decideReturn`。 | `guandan-test-fixes.test.js` → `严重-1：returnCandidates(hand, level) 排除红桃逢人配与打 2-10 级牌，极端牌型分级兜底不强迫交逢人配或刚收级牌`<br>红：`actual [14,15,16,33] !== expected [16,33]` → 绿：pass |
| 2 | 严重-2 | 未托管反复 `set_auto { on: false }` 刷新倒计时 | `server/guandan-online-routes.js` | 原 `set_auto` 未校验 `typeof body.on === 'boolean'`，也未判断旧值 `auto_play` 是否变化，直接调用 `saveHand` 重置 `turn_deadline_ms`。新增严格布尔校验与幂等短路：开关未变时不碰 `turn_started_ms`/`turn_deadline_ms`，仅 `true -> false` 且当前需行动时才重新计时。 | `guandan-test-fixes.test.js` → `严重-2：未托管反复 set_auto { on: false } 不刷新倒计时，非布尔 on 返回 400`<br>红：`Missing expected exception: set_auto on="false" 应返回 400`（且 `deadline_ms` 被刷新） → 绿：pass |
| 3 | 严重-3 | 中途 `end_game` 未同步更新 `state_json` 且无法区分已出完与剩 N 张 | `server/guandan-online.js`<br>`server/guandan-online-routes.js` | 原 `end_game` 仅改数据库列 `phase='abandoned'` 而未改 `state_json`，导致 `table.hand.phase` 仍为 `'playing'`、`acting_seats` 非空；且 `seats[]` 缺 `finished` 布尔字段。同步更新进行中把的 `state_json` 为 `abandoned`/`currentSeat=null`，`actingSeats` 与 `applyAction` 识别 `abandoned`，`buildSeatView.seats` 新增 `finished: cardCount === 0`；保留已 `finished` 把不被覆写。 | `guandan-test-fixes.test.js` → `严重-3：中途 end_game 同步更新 state_json 为 abandoned、acting_seats 为空、seats 精确区分已出完与剩 N 张`<br>红：`table.hand.phase 'playing' !== 'abandoned'` → 绿：pass |
| 4 | 严重-7 | `generatePlays` 凑三带二副牌无脑选最小点数拆炸弹/三条/级牌 | `server/guandan-cards.js`<br>`client/src/utils/guandanCards.js` | 原 `naturalPairs` 按点数顺序混排所有 `>=2` 张牌并直接 `.find`。前后端同步改为严格 4 档优先级：① 2 张非级牌（牌力升序）② 3 张非级牌（牌力升序）③ 2 张级牌 → 3 张级牌 → 对小王 → 对大王 ④ 4+ 张炸弹（炸弹张数升序、牌力升序）；单张补配也按非级牌优先。 | `guandan-test-fixes.test.js` → `严重-7：generatePlays 三带二副牌严格按 孤对 -> 拆三条 -> 级牌对/对王 -> 炸弹 排序且前后端同构`<br>红：`应优先带孤对 99，实际带了 ♠2 ♦2` → 绿：pass |
| 5 | 一般-1 | `hard` 队友出完误甩大牌、跟牌拆 5 炸，镜像胜率倒挂落后 `normal` | `server/guandan-bot.js` | ① 修复 `partnerCards <= 2` 误含 `partnerCards === 0`；② `countCoreBombs` 精准保护自然炸、天然/1配同花顺与级牌炸，杜绝跟牌拆 5 炸成三条；③ 两手收尾特判避免 `remEval` 失真；④ 为 `hard` 引入有界深度分支定界多组合手牌规划 `evaluateHandHard` 与主动炸弹节奏引擎（避免憋炸带走）。 | `guandan-test-fixes.test.js` → `一般-1：hard 队友已出完(0张)时不误甩大王，队友剩1张时送小单助攻，跟牌不拆 5 张级牌炸弹`<br>红：`队友已出完且手牌还多，hard 首出 单张 大王` → 绿：pass（1,200 把镜像胜率提升至 **57.00%**） |
| 6 | 一般-2 | 电脑首出含逢人配时将同花顺/5 炸降级成顺子/三带二 | `server/guandan-bot.js` | `decideEasy` 与 `decideSmart` 增加 `isDowngradedCombo` 过滤，同一组牌存在更高 `bombTier` 解释时绝不允许按普通牌型降级打出；两手收尾（如 `同花顺 + 单张` / `5 炸 + 单张`）直接按强解释先打炸弹/同花顺控牌。 | `guandan-test-fixes.test.js` → `一般-2：首出含逢人配的同花顺/5 炸绝不降级成普通顺子/三带二打出`<br>红：`normal 绝不能把同花顺降级成顺子打出` → 绿：pass |
| 7 | 一般-3 | 后端 `Number()` 弱类型强转导致 `true`/`false`/`null`/`[]`/`"0"` 被当作合法数值 | `server/guandan-online-routes.js`<br>`server/guandan-online.js` | 全链路排查 `createGame`、`join`、`executeCommand` 与 `applyAction`，用 `typeof x === 'number' && Number.isInteger(x)` 严格校验 `cards[]`、`card`、`seatIndex`、`expectedRevision`、`turnSeconds`，严格校验 `on`（boolean）、`level`（string）、`chosenKey`（非空 string）、`participantToken`（string/null）。 | `guandan-test-fixes.test.js` → `一般-3：所有命令与建局数值/布尔/字符串参数严格类型校验（拒绝 true/false/null/[]/{}/数字字符串）`<br>红：`createGame turnSeconds="30"` 及 `seatIndex: true / expectedRevision: true` 未报 400 → 绿：pass |
| 8 | 一般-4 | `tick` 推进 `revision` 后旧 `revision` 的命令仍被放行 | `server/guandan-online-routes.js` | 原先保留 `baseRevision` 并放行 `expected === baseRevision`。改为先在独立事务提交 `tick`，随后在命令事务内严格比对最新 `Number(game.revision)`，不一致一律返回 409 并附带真实已提交的最新 `revision`。 | `guandan-test-fixes.test.js` → `一般-4：tick 推进了电脑出牌导致 revision 递增后，带旧 revision 的 play/pass 必须返回 409`<br>红：`Missing expected exception` → 绿：pass |
| 9 | 优化-1 | 对手剩 1–2 张且队友牌过小时无条件 `pass` 放对手走完 | `server/guandan-bot.js` | 队友领出且下家对手处于报单（对应单张）或报双（对应对子）危险态、队友领出牌过小压不住时，`normal`/`hard` 改为用不拆固有炸弹的高单/高对压过队友阻击（同时不破坏对手非危险态的常规让牌配合）。 | `guandan-test-fixes.test.js` → `优化-1：下家对手报单(1张)或报双(2张)且队友领出小牌时，normal/hard 压队友阻击`<br>红：`actual 'pass' !== expected 'play'` → 绿：pass |
| 10 | 优化-2 | 电脑还贡未感知同花顺结构会拆天然同花顺 | `server/guandan-bot.js` | `decideReturn` 对 `normal`/`hard` 引入 `evaluateHand`/`evaluateHandHard` 结构评估、固有炸弹保护 `countCoreBombs` 与天然同花顺保护 `countNaturalStraightFlushes`，有不拆同花顺的合法还贡牌时绝不拆同花顺。 | `guandan-test-fixes.test.js` → `优化-2：normal/hard 还贡感知同花顺结构，不拆 ♦2-♦6 同花顺而是还孤单 ♠7`<br>红：`actual ♦2 !== expected ♠7` → 绿：pass（2,350 把压测拆同花顺次数 `0`） |
| 11 | 优化-3 | 二游出完且对手全 `pass` 后需队友多点一次「不出」才接风 | `server/guandan-online.js` | 当 `leadSeat` 已出完时，`applyAction(pass)` 改为判定「全部在手敌方是否已 `pass`」：头游与二游在所有敌方 `pass` 后均自动清空 `lead`、轮到队友首出并写入 `wind_pickup: { from_seat, to_seat, seq }`，出牌或结束时清空 `wind_pickup`。 | `guandan-test-fixes.test.js` → `优化-3：二游出完、唯一对手 pass 后自动触发接风无需队友多点不出，且 wind_pickup 准确更新与清除`<br>红：`st.lead` 非空、队友被拒出小牌 → 绿：pass |
| 12 | 优化-4 | 观战者带旧 `revision` 发命令返回 409 泄露 `revision` 而非 403 | `server/guandan-online-routes.js` | 将命令分类为 `OWNER_COMMANDS` 与 `SEAT_COMMANDS`，在 `tick` 和 `expectedRevision` 之前先执行 `requireOwner` / `requireSeat` 权限校验，无权者直接返回 403 且不泄露 `revision`、不触发写库。 | `guandan-test-fixes.test.js` → `优化-4：观战者或非房主带旧 revision 发命令优先返回 403 且不泄露最新 revision`<br>红：`返回 409 而非 403` → 绿：pass |
| 13 | 优化-5 | 开启托管未清 `turn_deadline_ms`；`hard` 漏判明大同花顺与首出明大炸弹 | `server/guandan-online-routes.js`<br>`server/guandan-bot.js` | 路由层：`set_auto { on: true }` 若已无其他等待中的真人行动者则置 `turn_deadline_ms = NULL`；AI 层：`computeUnseen` 补齐按花色未见统计与各牌型最大未见顶点，补全并导出 `isUnbeatableBomb`（覆盖天王炸/6+炸/同花顺/5炸/4炸）并在首出与跟牌双分支启用。 | `guandan-test-fixes.test.js` → `优化-5(托管倒计时)` + `优化-5(AI)`<br>红：`deadline_ms !== null` / `isUnbeatableBomb === undefined` → 绿：pass |
| 14 | 补充-1 | 头游和末游同队（升 1 级）错误触发三游向头游进贡 | `server/guandan-rules.js`<br>`server/guandan-online.js`<br>`server/test/guandan-rules.test.js`<br>`server/test/guandan-online-api.test.js` | `planTribute` 对 `upgrade === 1` 返回 `{ anti: false, payers: [], receivers: [] }`；`createHandState` 见 `payers.length === 0` 直接进入 `playing` 由上把头游先出、`tribute = null`；修正 `guandan-rules.test.js:108` 历史误写断言并适配 `guandan-online-api.test.js:294`。 | `guandan-test-fixes.test.js` → `补充-1：头游与末游同队（升 1 级）时不进贡，不置 anti_tribute，由上把头游直接首出`<br>红：`payers: [3], receivers: [0]` → 绿：pass |
| 15 | 补充-2 | 公开邀请接口对未入座已登录观战者返回会 404 的 `/games/guandan/online/:id` | `server/guandan-online-routes.js` | 新增 `resolvePublicGamePath`（游客 `null`、未入座已登录观战者 `'/games/guandan'`、房主/已入座成员 `'/games/guandan/online/:id'`），并在公开 `GET`、`POST /join`、`POST /commands` 三处快照统一带出最新 `game_path`。 | `guandan-test-fixes.test.js` → `补充-2：公开邀请接口 game_path 区分游客(null)、未入座登录观战者(/games/guandan)与成员(/games/guandan/online/:id)`<br>红：`bobSpec.game_path === '/games/guandan/online/1'` → 绿：pass |
| 16 | 补充-3 | `update_settings` 反复切 15/60 秒刷新本回合剩余时间 | `server/guandan-online-routes.js`<br>`server/test/guandan-online-api.test.js` | `adjustDeadline` 增加 `turnStartedMs` 参数，结果统一封顶于 `turn_started_ms + newSeconds * 1000`，暂停/恢复已准确平移 `turn_started_ms`，既不续命也不因暂停误判超时；同步更新 `guandan-online-api.test.js:520-534` 旧断言。 | `guandan-test-fixes.test.js` → `补充-3：update_settings 反复在 15/60 秒之间切换不能刷新本回合剩余时间，以 turn_started_ms + 新时长封顶`<br>红：`8025000 !== 8015000` → 绿：pass |
| 17 | 补充-4 | 畸形 JSON 与超大请求体返回 Express 默认 HTML 错误页 | `server/app.js` | 在 `server/app.js` 末尾注册 Express 错误处理中间件：`entity.too.large` / `413` 返回 `413 application/json`，`entity.parse.failed` / `SyntaxError(400)` 返回 `400 application/json`。 | `guandan-test-fixes.test.js` → `补充-4：畸形 JSON 返回 400 JSON 错误，超大请求体返回 413 JSON 错误`<br>红：`content-type: 'text/html; charset=utf-8'` → 绿：pass |
| 18 | 补充-5 | `big-two-winning-line-acceptance.test.js` 并发全量 `npm test` 下墙钟耗时断言偶发失败 | `server/test/big-two-winning-line-acceptance.test.js` | 全量并发跑满多核时 OS 调度抢占会拉高墙钟耗时。改为先做 4 组预热，以进程真实 CPU 耗时 `process.cpuUsage()` 保留严格 `< 5ms` 均值与 `< 50ms` 单次防性能回归断言，并保留宽松墙钟兜底上限（均值 `< 100ms`、单次 `< 1000ms`）。 | `big-two-winning-line-acceptance.test.js` → `组D-3 [13 张满手性能上限]`<br>红：基线并发全量跑失败 `6.97ms > 5ms` → 绿：连续 3 轮全量 `npm test` 0 失败 |
| 19 | 补充-6 | 新建牌局名称超过 20 字时报错文案误写为「昵称」 | `server/guandan-online-routes.js` | `normalizeCreateInput` 不再复用 `normalizeName` 的「昵称」错误文案：超 20 字返回 `400 '牌局名称不能超过 20 个字'`，非字符串返回 `400 '牌局名称必须是字符串'`，20 字边界放行；游客昵称校验仍保留「昵称」文案。 | `guandan-test-fixes.test.js` → `补充-6：新建牌局名称超过 20 字报牌局名称错误（不含昵称），20 字合法，非字符串 400，游客昵称超长仍报昵称错误`<br>红：报错含「昵称」 → 绿：pass |

---

## 三、全量验收结果（独立隔离容器 `activities-dev-server:latest`，Node `v20.19.6`）

### 1. 全量 `server` 单元测试（连续 3 轮）
- Run #1：**309 / 309 pass, 0 fail**（26.38s）
- Run #2：**309 / 309 pass, 0 fail**（24.39s）
- Run #3：**309 / 309 pass, 0 fail**（29.32s）
- 合计 **927 / 927 通过，0 失败，0 偶发抖动**（含全部 7 个掼蛋测试文件与 `big-two-winning-line-acceptance.test.js`）。

### 2. 前后端规则同构大样本比对（13 级全覆盖）
- 覆盖范围：13 个级牌（2..A）× 100 副随机 27 张满手 = **1,300 副满手**；
- `generatePlays`（首出 + 跟牌完整比对含 `cards` 与 `combo.key`）：**2,600 次**；`fullHouseCleanPairViolations = 0`；
- `returnCandidates(hand, level)`（含 1,300 副极端全高牌/级牌/逢人配/王兜底样本）：**2,600 次**；
- `tributeCandidates(hand, level)`：**1,300 次**；
- `interpretations` / `identify` / `resolvePlay`：**6,500 组**；
- `beats`：**13,000 组**；`smartPick`：**1,300 组**；
- **前后端差异数：`drifts = 0`**（100% 同构）。

### 3. 220 场完整升级系列赛压测 + 暗牌重洗隐私不变性
- 规模：**220 场**从打 2 连续升级到过 A 终局的完整系列赛，共 **2,350 把**、**235,655 步**三档混坐合法动作；
- 覆盖：头游+末游升 1 级不进贡 **836 / 836（100% 校验通过）**、单贡 **411 次**、双下双贡 **657 次**、抗贡 **226 次**、接风总计 **1,673 次**（其中二游自动接风 **830 次**）；
- 关键红线指标：
  - 108 张牌守恒违规：**0**
  - 非法动作：**0**
  - 卡死 / 死循环：**0**
  - 非法还贡：**0**；普通/困难还贡拆天然同花顺：**0**
  - 首出逢人配同花顺/5 炸降级：**0**
- 隐私与暗牌重洗不变性（200 个真实中盘局面 × 3 次暗牌重洗 × 3 档难度 = **1,800 次**比对）：
  - 视图泄露：**0**；决策偏移：**0**。

### 4. 大样本镜像消偏胜率基准与 AI 单步耗时

| 对局组合 | 随机种子 | 镜像对 / 总把数 | 强方胜率（胜-负） | 双下数（强 vs 弱） | 净升级分 | 镜像 z-score |
|---|---|---:|---:|---:|---:|---:|
| `hard` vs `normal` | `20261216` | 200 对 / 400 把 | **58.75%**（235-165） | 107 vs 72 | **+161** | +3.99 |
| `hard` vs `normal` | `3001` | 200 对 / 400 把 | **54.00%**（216-184） | 91 vs 84 | **+60** | +1.71 |
| `hard` vs `normal` | `77777`（留出） | 200 对 / 400 把 | **58.25%**（233-167） | 95 vs 80 | **+118** | +3.71 |
| **`hard` vs `normal` 合计** | 3 组独立种子 | **600 对 / 1,200 把** | **57.00%**（684-516） | **293 vs 236** | **+339** | — |
| `normal` vs `easy` | `3002` | 100 对 / 200 把 | **97.50%**（195-5） | 174 vs 1 | +547 | +9.75 |
| `hard` vs `easy` | `3002`（同种子） | 100 对 / 200 把 | **98.00%**（196-4） | 175 vs 2 | +548 | +9.80 |

AI 单步耗时统计（合计 **137,338 次** `bot.decide` 调用）：
- `easy`（19,453 次）：均值 **0.023ms**，P50 0.011ms，P95 0.053ms，P99 **0.135ms**，max **6.349ms**
- `normal`（60,341 次）：均值 **0.135ms**，P50 0.053ms，P95 0.438ms，P99 **1.269ms**，max **25.680ms**
- `hard`（57,544 次）：均值 **0.177ms**，P50 0.082ms，P95 0.591ms，P99 **1.495ms**，max **11.204ms**

---

## 四、涉及文件列表（边界自查通过）

- 生产代码：
  - `server/guandan-cards.js`
  - `server/guandan-rules.js`
  - `server/guandan-online.js`
  - `server/guandan-online-routes.js`
  - `server/guandan-bot.js`
  - `server/app.js`
  - `client/src/utils/guandanCards.js`
- 测试与执行记录：
  - `server/test/guandan-test-fixes.test.js`（新增，19 项 + 复审 3 项共 22 项回归测试）
  - `server/test/guandan-rules.test.js`
  - `server/test/guandan-online-api.test.js`
  - `server/test/guandan-client-parity.test.js`
  - `server/test/big-two-winning-line-acceptance.test.js`
  - `execution/guandan-test-fixes/EXECUTION.md`（新增）
- 未触碰 `client/src/components/*`、`client/src/pages/*`；`/root/code/Activities` 主目录零改动；无临时进程或临时文件残留。

---

## 五、复审 3 项修订与回归验证（2026-12-16）

| # | 编号 | 复审问题 | 修改文件 | 修复方案 | 回归测试（先红后绿） |
|---|---|---|---|---|---|
| 20 | 复审-1 | `resolvePublicGamePath` 透传 `participantToken`，导致同浏览器先以游客入座、再切登录未入座非房主账号打开公开链接时返回会 404 的登录端牌桌路径 | `server/guandan-online-routes.js` | `resolvePublicGamePath(game, user)` 仅按 `{ userId: user.userId }` 调用 `service.resolveIdentity`，不透传 `participantToken`；登录房主、已入座登录玩家与纯游客路径保持不变。 | `guandan-test-fixes.test.js` → `复审-1`（覆盖公开 `GET`、`POST /join`、`POST /commands` 及成员/游客回归）<br>红：`'/games/guandan/online/1' !== '/games/guandan'` → 绿：pass |
| 21 | 复审-2 | `countCoreBombs` 用逢人配凑级牌炸弹后未扣减 `wilds`，同一张逢人配在后续同花顺统计中被重复计数 | `server/guandan-bot.js` | 凑成级牌炸弹时按 `wildsUsed = Math.max(0, 4 - counts[level])` 从 `wilds` 扣减，避免跨炸弹/同花顺重复计数，并导出 `countCoreBombs` 供单测直验。 | `guandan-test-fixes.test.js` → `复审-2`（覆盖 3+1配、2+2配、3+2配、4+1配、双同花顺候选）<br>红：`2 !== 1` → 绿：pass |
| 22 | 复审-3 | `evaluateHandHard` / `scoreTail` 将大小王对子计入 `pairs`，误估成可被 2 张逢人配补成 4 炸 | `server/guandan-bot.js` | `scoreTail` 单独统计 `naturalPairs`（`r < RANK_SMALL_JOKER`），仅自然非王对子触发 2 逢人配补 4 炸估算，并导出 `evaluateHandHard` 供单测直验。 | `guandan-test-fixes.test.js` → `复审-3`（覆盖双大王/双小王/三王+2配、88/KK/级牌对+2配、混合牌型与真实天王炸）<br>红：`1 !== 0` → 绿：pass |

最新复验数据（Node `v20.19.6` 容器）：
- 全量后端单元测试 `npm test`：**312 / 312 pass, 0 fail**（36.45s）；
- 前后端 13 级规则同构比对（780 副随机满手、1,560 次 `generatePlays`、1,560 次 `returnCandidates`、780 次 `tributeCandidates`、7,800 组 `beats`/`interpretations`/`resolvePlay`）：**`drifts = 0`**；
- `hard` vs `normal` 镜像对局抽验（seed `20261216`，150 对 / 300 把，覆盖 13 级）：`hard` 胜率 **55.67%**（167-133）、双下 **71 vs 55**、净升级分 **+59**、总步数 25,085、非法动作 **0**。

---

## 六、后续规则修订注记（2026-12-16，`fix/guandan-upgrade1-first-seat`）

- 上文 **补充-1** 原改动的「头游与末游同队（升 1 级）不进贡」已按主人 2026-12-16 确认的规则在 `fix/guandan-upgrade1-first-seat` 分支修订：头游与末游同队（升 1 级）时，仍由输方最末一人（**对方三游**）向头游进贡；若该三游持两张大王则抗贡并由上把头游首出，否则进贡还贡完成后由对方三游首出。同时修复了 `server/test/guandan-online-api.test.js` 在 `GUANDAN_BOT_DELAY_MS=0` 下因 `ready` 触发 `tick` 同步推进电脑出牌导致的偶发 `0 !== 2` 断言误判，并补充了确定性 HTTP 回归测试。
