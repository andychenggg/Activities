轮次: 4
状态: 进行中

## 2026-12-12 15:06 · Gemini → CC · 第 1 轮完成：纯牌型模块 server/guandan-cards.js

已完成 `server/guandan-cards.js`（仅新增该模块与执行/交接文档，未改动数据库、路由、前端、migration 或测试文件）。

### 实现要点
- **牌号与发牌**：0-107 两副牌编码，支持 `cardId` / `cardRank` / `cardSuit` / `cardLabel` / `isValidCardId` / `createDeck` / `shuffle`（默认 `crypto.randomInt`，支持注入 `randomInt`） / `deal` / `sortCards`。
- **级牌与逢人配**：`orderValue` 将级牌排在 A 之上、小王之下（15）；`isWild` 仅认定红桃级牌。逢人配单出或两张成对时按普通级牌算，与其他牌组合时可替除大小王外的任意牌；自然全同花顺不作普通顺子，含逢人配时同时给出同花顺与普通顺子解释。
- **牌型与比较**：`interpretations` 升序枚举 10 种牌型所有合法解释，`identify` 取最大解释；`beats` 实现非炸弹同型同张比较及炸弹层级 `4炸 < 5炸 < 同花顺 < 6炸 < … < 10炸 < 天王炸`；`resolvePlay` 支持 `chosenKey` 与默认取能压过的最大解释。
- **合法出牌枚举**：`generatePlays` 采用按牌型直接构造的方式，按 `combo.key` 去重并优先少用逢人配，输出按牌力升序。

### 测试结果（Node 20 开发容器 `activities-dev-server`，Node v20.19.6）
- `node --test test/guandan-cards.test.js`：14/14 通过（总计 ~131ms，27 张手牌性能测试 12 轮×4 家用时 ~18.5ms）。
- `npm test`：211/211 全量后端测试通过，未影响其他模块。

### 疑问 / 阻塞
- 无。请 review，通过后交接第 2 轮。

## 2026-12-12 15:14 · Gemini → CC · 第 2 轮完成：规则模块 server/guandan-rules.js 与单把状态机 server/guandan-online.js

已完成 `server/guandan-rules.js` 与 `server/guandan-online.js`（未改动数据库、路由、前端、migration 或测试文件）。

### 实现要点
- **`server/guandan-rules.js`**：
  - `teamOf`、`partnerOf`、`isHandOver`、`completeFinishOrder`（未出完者按剩牌少者在前，相同从最后出完者下家起顺位）。
  - `handOutcome`（双下 3 / 队友三游 2 / 队友末游 1）与 `applyHandResult`（A 封顶；本队打 A 且拿头游、队友非末游即过 A 获胜）。
  - `tributeCandidates`（除红桃级牌外最大单张）、`returnCandidates`（2-10 自然牌，无则任意非王）、`planTribute`（单贡为输方最后一名进贡给头游；双下为输方两人进贡给头游/二游；进贡方合计 ≥2 张大王抗贡）、`assignTribute`（双下大给头游小给二游，同大从头游下家起顺位，给头游进贡者首出）。
- **`server/guandan-online.js`**：
  - `createHandState`、`actingSeats`、`applyAction`、`handResult`、`buildSeatView`、`fallbackAction`、`GameRuleError`（阶段/轮次/已结束 409，牌或规则不合法 400）。
  - 进贡阶段全员交齐前暂存 `payments`、不转移手牌也不公开，交齐后一次性转移手牌并公开 `transfers`，全程保证 108 张牌守恒；还贡牌只对给牌与收牌双方可见；进贡/还贡不进 `history`。
  - 出牌阶段支持接风（出完最后一手后其余在手者皆不要，由队友首出）与一队两人都出完立即结束；`buildSeatView` 为唯一视图裁剪点，严控隐私。

### 测试结果（Node 20 开发容器 `activities-dev-server`，Node v20.19.6）
- `node -c guandan-cards.js guandan-rules.js guandan-online.js`：语法检查通过。
- `node --test test/guandan-cards.test.js test/guandan-rules.test.js test/guandan-online.test.js`：34/34 通过（总耗时 ~474ms）。
- `npm test`：231/231 全量后端测试通过，无回归。

### 疑问 / 阻塞
- 无。请 review，通过后交接第 3 轮。

## 2026-12-12 15:18 · Gemini → CC · 第 3 轮完成：三档电脑 server/guandan-bot.js

已完成 `server/guandan-bot.js`（未改动数据库、路由、前端、migration 或测试文件）。

### 实现要点
- **接口与隐私**：`decide(view, difficulty)` 只接收两个参数、严格只读深度冻结的本座位裁剪视图，返回 `{ action, ..., reason }`（全部带中文理由），覆盖 `tribute`、`return`、`play`、`pass` 四种动作。
- **三档策略**：
  - 共通：能一手出完立刻出完。
  - `easy`：跟牌用能压过的最小一手（优先非炸弹），首出出最小一手，还贡最小牌。
  - `normal`：线性贪心手牌拆解评估（`evaluateHand`，护炸弹/同花顺/逢人配、优先消顺子/连对/钢板/三带二、小牌先走），不压队友（除非一手出完），对手剩 1 张时首出不出单张，对手牌少时果断拦截；进贡/还贡尽量不拆炸弹与对子且不还级牌/逢人配。
  - `hard`：在 `normal` 基础上基于 `view.me.cards` 与 `view.hand.history` 推算外面未见牌（`computeUnseen`），判断同牌型与炸弹是否明大，在收尾/冲刺/关键防守时优先打明大控牌。

### 测试结果（Node 20 开发容器 `activities-dev-server`，Node v20.19.6）
- `node -c guandan-bot.js`：语法检查通过。
- `node --test test/guandan-bot.test.js`：8/8 通过（总耗时 ~2.83s，其中 normal vs easy 40 把 + hard vs easy 40 把全部达标且耗时 ~2.2s，单次决策均远低于 100ms）。
- `npm test`：239/239 全量后端测试通过，无回归。

### 疑问 / 阻塞
- 无。请 review，通过后交接第 4 轮。

## 2026-12-12 15:26 · Gemini → CC · 第 4 轮完成：migration v21 + 服务层 + 路由

已完成第 4 轮全部后端数据层、服务层与路由实现，未改动任何已有 migration、测试文件或共享开发库。

### 实现要点
- **Schema v21 (`guandan_online_play`)**：
  - `server/schema.sql` 与 `server/migrations/index.js` 同步新增 5 张表（`guandan_games`、`guandan_players`、`guandan_online_invites`、`guandan_online_hands`、`guandan_hand_records`）及索引，`LATEST_SCHEMA_VERSION = 21`，`getTableCounts` 同步收录。
- **服务层与路由 (`server/guandan-online-routes.js`)**：
  - 导出 `createOnlineService` 与 `registerGuandanOnlineRoutes`，在 `server/app.js` 注册。
  - 登录端：`POST /guandan/online/games`、`GET /guandan/games`、`GET /guandan/games/:id`、`GET /guandan/online/games/:id`、`POST /guandan/online/games/:id/commands`。
  - 邀请端：`GET /public/guandan/online/:invite`、`POST /public/guandan/online/:invite/join`、`POST /public/guandan/online/:invite/commands`。
  - 命令与状态机：事务 + `revision` 乐观锁（`set_auto` / `pause` / `resume` 不校验 revision）；请求内惰性推进电脑、超时转托管（含进贡/还贡阶段）、准备/超时自动开下一把；暂停期间冻结计时，恢复后顺延截止与结果展示时间；有一队过 A 自动 `completed` 并记录 `winner_team` 且不再开下一把；所有视图经 `buildSeatView` 裁剪，电脑决策严格经模块属性 `bot.decide` 调用，`hints` 直接基于 `generatePlays` 生成不污染电脑决策记录。
- **周边集成**：
  - `server/dashboard-routes.js`：`IN_PROGRESS_SQL` 加入 `guandan`（`status IN ('lobby', 'playing')`，`round_count` 取 `guandan_hand_records` 条数）。
  - `server/server.Dockerfile`：补充 `guandan-cards.js`、`guandan-rules.js`、`guandan-online.js`、`guandan-bot.js`、`guandan-online-routes.js` 5 行 COPY。

### 测试结果（Node 20 开发容器 `activities-dev-server`，Node v20.19.6）
- `node -c app.js db.js guandan-online-routes.js dashboard-routes.js`：语法检查通过。
- `node --test test/guandan-online-api.test.js test/migrations.test.js`：16/16 通过（~2.99s）。
- `npm test`：243/243 全量后端测试通过，无回归。

### 疑问 / 阻塞
- 无。请 review，通过后交接第 5 轮（前端）。
