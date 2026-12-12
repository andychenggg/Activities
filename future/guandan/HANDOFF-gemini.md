轮次: 7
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

## 2026-12-12 15:36 · Gemini → CC · 第 5 轮完成：前端界面与牌型工具

已完成第 5 轮全部前端页面、组件、牌型工具与路由集成（本轮未做指南截图与文档，留待第 6 轮）。

### 实现要点
- **前端牌型与划牌工具 (`client/src/utils/guandanCards.js`)**：
  - 与 `server/guandan-cards.js` 完全一致的 `identify` / `interpretations` / `beats` / `resolvePlay` / `generatePlays`，外加 `tributeCandidates`、`returnCandidates`、`smartPick` 划牌提牌与 `public/cards/poker/<0..53>.webp` 牌面编号映射（含大小王与红桃级牌逢人配判定）。
- **入口与路由集成**：
  - `client/src/api/api.js` 封装全部掼蛋登录端与邀请端接口；`GameIcons.jsx` 新增 `GuandanIcon`；`Dashboard.jsx` 新增“掼蛋”卡片及“进行中” module `guandan`；`App.jsx` 注册 `/games/guandan`、`/games/guandan/:gameId`、全屏 `/games/guandan/online/:gameId` 及顶层邀请短路入口 `/?guandan=<令牌>`。
- **页面与牌桌组件**：
  - `GuandanHome.jsx`：牌局列表、“新建线上牌局”按钮、对话框内默认直接创建，“高级设置”含出牌时限 15/30/60 秒与“仅登录用户可坐下”。
  - `GuandanGame.jsx`：只读详情，展示两队级数、胜方、“进入牌桌”按钮与逐把记录（头游/二游/三游/末游、升级、抗贡、过 A）。
  - `GuandanOnlineGame.jsx` / `GuandanOnlinePublic.jsx`：登录端与邀请端（游客/登录坐下与观战）。
  - `client/src/components/guandan/online/`：`GuandanLobby.jsx`（四座标两队、加电脑/移出/复制邀请链接/生成新链接/开局/坐下/离座）、`GuandanOnlineTable.jsx`（`fullViewportHeight()`、顶部“我方 X 级 · 对方 Y 级 · 本把打 Z”、对家“队友”标记、点选与横向划牌提牌、“出牌”“不出”“提示”“进贡”“还贡”“托管”/“取消托管”“暂停”/“继续”“出牌记录”“电脑怎么出牌？”“记牌器”“选择牌型”“准备”“结束牌局”）、`CardCounter.jsx`（两副牌口径，点击展开花色，可隐藏）、`PlayingCard.jsx`、`GuandanDialogs.jsx`、`useOnlinePolling.js`。

### 测试与构建结果
- Node 20 容器内 `node --test test/guandan-client-parity.test.js`：3/3 通过（~274ms）。
- Node 20 容器内 `npm test`：246/246 全量通过，无回归。
- `cd client && npm run lint`：0 errors；`cd client && npm run build`：构建成功（10.55s）。

### 疑问 / 阻塞
- 无（未占用 5173，也未改动其他 worktree 的端口登记）。请 review，通过后交接第 6 轮或告知需要调整的 UI 细节。

## 2026-12-12 15:54 · Gemini → CC · 第 6 轮完成：4 处 UI 修正 + 指南截图脚本与组件 + 文档同步

已完成第 6 轮全部要求（未改动 `CLAUDE.md`、测试文件或共享开发库）。

### 1. 第 5 轮 4 处界面修正 (`GuandanOnlineTable.jsx`)
- **竖屏顶栏不截断**：窄屏显示“我方 X · 对方 Y · 打 Z”（宽屏保持“我方 X 级 · 对方 Y 级 · 本把打 Z”），完整呈现三项信息。
- **顶栏按钮不换行**：窄屏下“记牌器”和“暂停”/“继续”只显示图标并保留 `aria-label`（宽屏带文字），`whiteSpace: nowrap`，Playwright 可直接按名称定位。
- **消除 Menu Fragment 报错**：将 `<Menu>` 内 `结束牌局` 的 `<Divider />` 与 `<MenuItem>` 拆开独立条件渲染，实测控制台 `errors []`。
- **结果面板按名次排序**：按头游 → 二游 → 三游 → 末游排序，同时收紧行距使“准备”按钮在 390×664 竖屏一屏内完整露出，并提升了深绿底上禁用按钮的文字对比度。

### 2. 指南组件与真实截图脚本
- 新增 `client/src/components/guandan/GuandanGuide.jsx` 并接入 `GuandanHome.jsx`（含规则速览与 10 步“一句话 + 真实截图”，可展开/收起，状态存 `scorehub.guandan.guideCollapsed`）。
- 新增 `client/scripts/capture-guandan-guide.cjs`（临时 SQLite + 进程内真实后端 + 自起 Vite `GUIDE_PORT=5183`，390×664 iPhone 视口真实点击，结束自动清理临时库），并已跑通生成 10 张截图提交到 `client/public/guide/guandan/`：
  `dashboard.jpg`、`create.jpg`、`lobby.jpg`、`table.jpg`、`turn.jpg`、`wild-choice.jpg`、`tribute.jpg`（我是进贡方，高亮大王与“进贡”按钮）、`return.jpg`（我是还贡方，高亮 2-10 与“还贡”按钮）、`result.jpg`、`detail.jpg`。

### 3. 文档同步
- 已更新 `README.md`、`docs/USER.md`、`docs/DEVELOPER.md`（新增文件、路由、API、schema v21 表清单、截图脚本与 6 个测试文件）。

### 验证结果
- Node 20 容器内 `npm test`：246/246 全通过。
- `cd client && npm run lint`：0 errors；`cd client && npm run build`：构建成功（10.35s）。
- `capture-guandan-guide.cjs`：10/10 截图生成成功，控制台与页面 `errors []`，目视检查确认布局与高亮均清晰正常。

### 疑问 / 阻塞
- 无。请 review，如无问题即可合并与上线。

## 2026-12-12 16:00 · Gemini → CC · 第 7 轮完成：截图脚本改用真实对局流程与默认 8 秒倒计时

已按要求只修改 `client/scripts/capture-guandan-guide.cjs` 并重新生成全部 10 张截图（未改动业务代码、指南文案不受影响）。

### 修改内容
1. **进贡/还贡全部来自真实对局（不伪造 `level` 或 `prevFinishOrder`）**：
   - 仅固定发牌手牌（首把固定 `leaderSeat: 0`）：
     - 第 1 局第 1 把打完后真实乙队双下升 3 级 → 点「准备」进入真实第 2 把，顶栏显示「我方 2 · 对方 5 · 打 5」，小明自然成为进贡方，截取 `tribute.jpg`。
     - 第 2 局第 1 把通过固定发牌让甲队真实赢下升至 4 级 → 点「准备」进入真实第 2 把，电脑丙真实进贡小王后小明自然进入还贡阶段，顶栏显示「我方 4 · 对方 2 · 打 4」及「贡牌：电脑丙→小明 小王」，截取 `return.jpg`。
2. **结果倒计时恢复真实默认 8 秒**：
   - `GUANDAN_RESULT_DELAY_MS` 改为 `"8000"`，在倒计时内完成 `result.jpg` 截图，画面显示真实的「8 秒后自动开下一把」。

### 验证结果
- `capture-guandan-guide.cjs`：10/10 截图全部重新生成，控制台与页面 `errors []`，目视核对 `result.jpg`、`tribute.jpg`、`return.jpg` 均与真实规则一致。
- Node 20 容器内 `npm test`：246/246 全通过。
- `cd client && npm run lint`：0 errors；`cd client && npm run build`：构建成功（10.48s）。

### 疑问 / 阻塞
- 无。请 review。
