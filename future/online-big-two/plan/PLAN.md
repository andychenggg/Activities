# 锄大D：线上对局（无纸牌真打）

负责：Claude
工作区：`/root/code/Activities/.claude/worktrees/online-big-two-d6450b`（分支 `claude/online-big-two-d6450b`）
计划改动的主要文件：新增 `server/big-two-cards.js`（牌型/比较/合法出牌）、`server/big-two-bot.js`（电脑决策）、`server/big-two-online.js`（单把状态机与视图裁剪）、`server/big-two-online-routes.js`；小改 `server/app.js`（锄大D列表/详情允许线上玩家读取、线上牌局禁止手动改记录）、`server/schema.sql`、`server/migrations/index.js`、`server/server.Dockerfile`；前端新增 `client/src/pages/BigTwoOnline*.jsx`、`client/src/components/bigTwo/online/*`、`client/src/utils/bigTwoCards.js`，小改 `BigTwoHome.jsx`、`BigTwoGame.jsx`、`App.jsx`、`api.js`、`Dashboard.jsx`
schema：占用 v18（v16 线上德扑已在 master；v17 线上斗地主在分支 `claude/online-dou-dizhu-51af96`，未合并）

状态：实现完成，等待按 v17 → v18 顺序合并（2026-12-11）；执行记录见 `execution/online-big-two/EXECUTION.md`

## 背景

锄大D目前只做线下记分（2-4 人，逐把记剩牌张数和被抓 2，按规则算罚分）。线上德扑（v16，已在 master）确立了“线上牌桌”的架构；线上斗地主（v17，分支未合并）是同类出牌游戏，交互、代码结构最接近。本功能沿用二者的决策，把锄大D扩展成能在手机上真打的游戏。

## 目标

- 锄大D模块新增“线上对局”模式，与“线下记分”并存：新建牌局时切换，共用牌局列表、进行中、逐把记录、排名与公开战绩链接。
- 服务端洗牌发牌（`crypto.randomInt`），手牌只下发给本人；出牌、过牌、判一把结束、写入罚分全自动。
- 座位由真人或电脑占据，每局至少 1 名真人；电脑三档难度，每步给出一句中文理由，界面说明出牌原理。
- 超时自动处理与托管；游客凭邀请链接加入，创建者可改为仅登录用户、可结束牌局。
- 移动端优先：竖屏可玩，横屏更宽松。

## 非目标

- 真钱、排行榜、匹配陌生人、聊天/语音。
- WebSocket：沿用轮询 + `revision`。
- 后台常驻进程：电脑行动与超时在请求/轮询中惰性推进。
- 仿照任何现有锄大D App 的美术或界面。
- 本期不抽取与斗地主共用的模块（见“可复用部分”），等两边都合并后再做。

## 已确认信息

- 与线下记分同一模块，模式切换选择（发起会话的任务说明）。
- 沿用线上德扑/斗地主架构：同模块加模式；真人联机 + 电脑补位、至少 1 个真人；电脑只看自己的手牌并在界面解释原理；超时自动处理；游客可加入、创建者可关闭。
- push、合并、生产发布由用户另行确认。

## 已确认规则（2026-12-11 用户逐项确认）

1. 人数：只做 4 人，每人 13 张，52 张发完；空位由电脑补。
2. 花色与首出：点数 3 最小 … K、A、2 最大；花色 ♠ > ♥ > ♣ > ♦。第一把由拿方块 3 的人首出，且第一手必须包含方块 3；从第二把起由上一把先出完的人首出，出什么都行。
3. 顺子：允许 A2345 和 23456；大小 34567 < … < 10JQKA < A2345 < 23456。JQKA2、QKA23、KA234 等绕圈不算。
4. 五张牌型：顺子 < 同花 < 葫芦（三带二） < 金刚（四条带一） < 同花顺；五张只能压五张。同花先从最大一张起依次比点数，五张点数全同再比花色。
5. 出牌种类：单张、对子、三条、五张牌型；不能单出四张（四条只能带一张当金刚）。跟牌必须同张数且更大。过牌后本轮仍可再出；连续三家不要时，最后出牌的人重新首出。
6. 报单：只剩 1 张的人在牌桌上高亮提醒，不限制别人怎么出。
7. 计分：与线下完全一致，复用 `server/big-two.js` 的 `normalizeRules`/`buildSummary`；默认剩 8/10/13 张 ×2/×3/×4、每张 2 翻倍，高级设置可改成手动张数或其他 2 的罚法。每把写入同一牌局的逐把记录（剩余张数、手里剩的 2），排名、公开战绩通用；线上记录不可手动改。
8. 超时：每步默认 30 秒（高级设置 15/30/60）；超时由普通电脑代打并进入托管，点“取消托管”恢复，也可手动托管。
9. 电脑：简单/普通/困难三档，都只看自己的手牌和桌上公开信息（出过的牌、各家剩余张数）。简单：能压就用最小的牌压，首出出最小的单张或对子；普通：先把手牌拆成五张牌型、三条、对子、单张，小牌先走、尽量不拆好牌，留 2 和大牌收尾，有人快出完时顶大牌；困难：再加记牌，只用已出的牌推算外面还剩什么，优先打外面没人要得起的牌收回出牌权，尽早打出手里的 2 减少被抓 2。每步在出牌记录里写一句理由，牌桌上有“电脑怎么出牌？”说明，每把结束亮出各家剩牌。
10. 游客与观战：与线上斗地主一致。邀请链接，登录用户和未登录游客都能坐下，高级设置可改为“仅登录用户可坐下”；未入座即观众，只看出过的牌和剩余张数；创建者可换链接、移人、结束牌局；游客战绩只留在本局。

## 实施中自定的细节（可随时调整）

- 同点数比较：单张比点数再比花色；对子比点数再比对子里较大的花色；三条比点数；顺子与同花顺按上面的顺子顺序，再比“顶张”花色（A2345、23456 的顶张是 2，其余是最大一张）；葫芦比三张的点数；金刚比四张的点数。
- 创建者固定坐 0 号座位；开局前其他人可进出座位，创建者可加/移电脑或请人离座；四座满后由创建者开局。开局后座位锁定，真人离开即转托管。
- 每把结束展示结果（含四家剩牌与本把罚分）8 秒后自动开下一把；所有非托管真人点“准备”可提前开始。创建者可随时“结束牌局”，未打完的一把作废。
- 邀请令牌只存哈希；创建时返回一次，创建者设备本地保存，丢失后点“生成新链接”轮换。
- 电脑与托管在请求/轮询时惰性推进，约 1.2 秒后行动。
- 线上牌局名称自动生成；人数固定 4，`player_count = 4`。

## 设计

### 数据（schema v18）

- `big_two_games`：新增 `play_mode`（`offline`/`online`，默认 `offline`）、`revision`、`online_turn_seconds`（15/30/60）、`online_allow_guests`、`online_status`（`lobby`/`playing`）。罚分规则沿用已有 `score_mode` + `rules_json`。
- `big_two_players`：线上座位复用此表，新增 `user_id`、`participant_token_hash`、`is_bot`、`bot_level`、`auto_play`、`ready`、`last_seen_ms`。
- 新表 `big_two_online_invites`（邀请令牌哈希，可轮换）、`big_two_online_hands`（每把一行：状态、当前座位、计时、`state_json` 完整单把状态、完成后关联的 `round_id`）。
- 完成的一把写入既有 `big_two_rounds` + `big_two_round_results`（剩余张数、手里剩的 2），复用 `buildSummary`、排名和公开战绩。

### 服务端

- `big-two-cards.js` 纯函数：52 张牌编码、洗牌、`identify(cards)`、`compare/beats`、`generatePlays(hand, lead)`、首手含方块 3 等约束。
- `big-two-bot.js` 纯函数：`decide(view, level)`，输入只有按座位裁剪后的视图，返回动作与中文理由。
- `big-two-online.js`：单把状态机（playing → finished）、`buildSeatView(state, seat)` 唯一视图裁剪入口、`settlementInput`、`fallbackAction`。
- `big-two-online-routes.js`：服务层（事务 + `revision` 乐观锁 + 惰性 `tick`）与路由。创建者登录端 `/big-two/online/games/:id*`；邀请端 `/public/big-two/:inviteToken*`。

### 前端

- 新建牌局对话框加“线下记分 / 线上对局”切换；线上默认设置与高级设置分层。
- `BigTwoGame` 按 `play_mode` 分流到线上牌桌；邀请链接 `/?bigtwo=令牌` 走 App 顶层短路入口。
- 牌桌：自己手牌可点选、三家头像与剩余张数、出牌区、出牌/不出/提示、倒计时、托管、出牌记录（含电脑理由）、“电脑怎么出牌？”说明、每把结束亮出各家剩牌与罚分。

### 可复用部分（两边合并后再抽取，本期各自保留一份）

- 服务层骨架：邀请令牌、游客 participant token、`resolveIdentity`、`bumpRevision`、惰性 `tick`、托管/准备/结束牌局命令。
- 前端：`useOnlinePolling`、服务器时钟与倒计时、牌面组件、出牌记录抽屉、电脑说明弹窗、大厅座位列表、邀请页壳子。
- 测试：可见牌断言（`assertNoHiddenCards`）、电脑输入等于真人视图的拦截方式。

## 实施计划

1. 纯规则模块 + 详尽 node:test。
2. 电脑决策模块 + 测试（三档差异、理由文本、只依赖视图）。
3. schema v18 migration + `schema.sql` + migration 测试。
4. 线上状态机、视图裁剪、路由 + API 测试（不泄露他人手牌、409、非行动者拒绝、游客/观众/仅登录开关、电脑输入与真人视图一致、整局打完罚分正确）。
5. 前端线上牌桌、创建入口、邀请页、Dashboard 模式标签。
6. Playwright iPhone 竖/横屏自检，四人（含电脑）完整打完一局。
7. 同步 README、`docs/USER.md`、`docs/DEVELOPER.md`、CLAUDE.md 概览。

## 验收标准

- 后端测试全过，`cd client && npm run lint && npm run build` 通过。
- 四人（含电脑）能在手机视口完整打完一局并正确结算。
- 任何非本人视角（其他玩家、游客、观众、电脑决策输入）都拿不到他人手牌，有测试锁定。
- 旧 revision 返回 409；非当前行动者被拒；线下记分行为不变。

## 风险 / 阻塞

- 与线上斗地主并行修改共享文件（`app.js`、`api.js`、`App.jsx`、`Dashboard.jsx`、migration、`schema.sql`、Dockerfile、文档），合并时会冲突；改动保持小而局部。
- 版本顺序：本分支 v18 依赖 v16（已在 master）和 v17（斗地主分支）。`runPendingMigrations` 只执行版本号大于当前版本的 migration，所以本分支绝不能先于斗地主进入 master 的开发库或生产库；若斗地主放弃或晚于本分支合并，本分支改号为 v17 并重跑 migration 测试。只在本 worktree 的开发库副本上跑 v18。
- 本分支基于 master（无 v17），开发时 migration 数组里 v17 缺位：v18 migration 写成不依赖 v17 的内容，测试按 master 现状验证；合并斗地主后重跑。
- 隐私：手牌泄露是最严重缺陷，视图裁剪集中在一处并用测试锁定。

最后更新：2026-12-11（实现完成，待合并）
