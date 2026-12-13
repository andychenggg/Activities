# 掼蛋：线上对局 — 执行记录

- 状态：已上线（release `20261212090412-ea9115ffce54`，schema v21，最后更新 2026-12-13）
- 计划：`future/guandan/plan/PLAN.md`
- 协作协议：`future/guandan/PROTOCOL.md`
- 实现分支：`create_worktree_initial`（`/root/.gemini/antigravity/worktrees/Activities/create_worktree_initial`）

## 计划轮次

1. 第 1 轮：纯牌型模块 `server/guandan-cards.js`（已完成）
2. 第 2 轮：规则模块 `server/guandan-rules.js` + 单把状态机 `server/guandan-online.js`（已完成）
3. 第 3 轮：三档电脑 `server/guandan-bot.js`（已完成）
4. 第 4 轮：schema v21 migration + 路由与 API（已完成）
5. 第 5 轮：前端牌桌、创建入口、邀请页、Dashboard、记牌器、划牌（已完成）
6. 第 6 轮：指南截图脚本与文档（已完成）

## 已完成

- 第 1 轮（2026-12-12）：实现 `server/guandan-cards.js`
  - 两副牌 108 张编码（`cardId`、`cardRank`、`cardSuit`、`cardLabel`、`isValidCardId`、`createDeck`、`shuffle`、`deal`、`sortCards`）。
  - 级牌大小 `orderValue` 与红桃级牌逢人配 `isWild`；逢人配单出/两张成对按普通级牌算，组合时作非王万能牌。
  - 10 种牌型（单张、对子、三条、三带二、顺子、三连对、钢板、4-10 张炸弹、同花顺、天王炸）多解释识别 `interpretations`、最大解释 `identify`、大小比较 `beats`（含炸弹层级 `4炸 < 5炸 < 同花顺 < 6-10炸 < 天王炸`）及出牌校验 `resolvePlay`（支持 `chosenKey`）。
  - 构造式合法出牌枚举 `generatePlays`：按 `combo.key` 去重、同 key 优先少用逢人配、升序输出，27 张手牌含逢人配毫秒级完成。

- 第 2 轮（2026-12-12）：实现 `server/guandan-rules.js` 与 `server/guandan-online.js`
  - `server/guandan-rules.js`：队伍/队友判定、名次补全（剩牌少优先、相同按最后出完者下家顺序）、单把升级幅度（3/2/1）、级数推进（A 封顶与打 A 过 A 判定）、进贡/还贡候选、单贡/双下/抗贡计划与贡牌分配。
  - `server/guandan-online.js`：单把状态机（`tribute` → `return` → `playing` → `finished`）、`GameRuleError`（409/400 分级）、接风与一队出完即结束、`actingSeats`、`fallbackAction`、`handResult` 与 `buildSeatView` 唯一视图裁剪点（未完成进贡前不公开贡牌、还贡仅给收发双方可见、结束才亮剩牌）。

- 第 3 轮（2026-12-12）：实现 `server/guandan-bot.js`
  - 唯一入口 `decide(view, difficulty)`，严格只读本座位裁剪视图，返回可直接交给 `applyAction` 的动作及中文 `reason`。
  - 覆盖进贡、还贡、首出、跟牌、不出四阶段；三档均能一手出完即出完。
  - `easy`：最小非炸弹压牌 / 最小一手首出；`normal`：线性手牌结构评估（护炸弹、不拆好牌、小牌先走）、不压队友、对手报单首出不出单张、智能还贡；`hard`：基于 `history` + 自己手牌做记牌（`computeUnseen`），识别外面无人能压的明大牌型，在收尾/冲刺与关键跟牌阶段优先抢控。

- 第 4 轮（2026-12-12）：实现 schema v21、服务层、路由、Dashboard 进行中接入与 Dockerfile 更新
  - `server/schema.sql`、`server/migrations/index.js`：升级 `LATEST_SCHEMA_VERSION = 21`（`guandan_online_play`），新增 5 张掼蛋表与索引（未修改任何已有 migration）。
  - `server/guandan-online-routes.js`：实现 `createOnlineService` 与 `registerGuandanOnlineRoutes`，含登录端/邀请端全套路由、事务与 `revision` 乐观锁（`set_auto`/`pause`/`resume` 免校验）、惰性推进（`GUANDAN_BOT_DELAY_MS`/`GUANDAN_RESULT_DELAY_MS`）、超时托管、暂停冻结计时、过 A 自动完结、逐把记录写入与 `buildSeatView` 唯一视图裁剪。
  - `server/app.js` 注册路由；`server/dashboard-routes.js` 的 `IN_PROGRESS_SQL` 加入 `guandan`；`server/server.Dockerfile` 增加 5 个掼蛋后端文件的 COPY。

- 第 5 轮（2026-12-12）：实现前端完整界面与牌型工具
  - `client/src/utils/guandanCards.js`：ESM 牌型识别、合法出牌枚举、进贡/还贡候选、划牌提牌 `smartPick` 与 `public/cards/poker/*.webp` 牌面编号映射（含大小王与逢人配角标）。
  - `client/src/components/guandan/online/`：`useOnlinePolling.js`、`PlayingCard.jsx`、`CardCounter.jsx`（两副牌口径可折叠/展开花色）、`GuandanLobby.jsx`（四座两队、加电脑/移出/换链接/开局/坐下/离座）、`GuandanDialogs.jsx`（出牌记录、电脑怎么出牌、选择牌型）、`GuandanOnlineTable.jsx`（全屏 `fullViewportHeight()`、顶部级数条、对家队友标识、点选与横向划牌提牌、逢人配多解释弹窗、进贡/还贡高亮、托管/暂停/倒计时/每把结果与准备）。
  - `client/src/pages/`：`GuandanHome.jsx`（牌局列表 + 新建线上牌局 + 高级设置 15/30/60 秒与仅登录可坐下）、`GuandanGame.jsx`（只读详情与逐把记录）、`GuandanOnlineGame.jsx`、`GuandanOnlinePublic.jsx`（邀请链接 `/?guandan=` 游客/登录坐下与观战）。
  - 集成：`client/src/api/api.js`、`client/src/components/GameIcons.jsx`（`GuandanIcon`）、`client/src/pages/Dashboard.jsx`（功能中心卡片与进行中）、`client/src/App.jsx`（路由与顶层邀请短路入口）。

- 第 6 轮（2026-12-12）：修复第 5 轮 4 处界面问题、完成新手指南截图脚本与三份文档同步
  - `GuandanOnlineTable.jsx`：窄屏顶栏缩短为“我方 X · 对方 Y · 打 Z”不截断；“记牌器”“暂停”窄屏只留图标 + `aria-label` 不换行；拆开 `<Menu>` 条件渲染消除 Fragment 报错；结果面板按名次（头游→末游）排序并收紧间距使“准备”按钮一屏完整显示；提升深绿背景下禁用按钮可读性。
  - 新增 `client/src/components/guandan/GuandanGuide.jsx` 并接入 `GuandanHome.jsx`（可折叠，状态存 `scorehub.guandan.guideCollapsed`）。
  - 新增 `client/scripts/capture-guandan-guide.cjs` 并生成 10 张 390×664 真实截图到 `client/public/guide/guandan/*.jpg`（覆盖功能中心、新建、大厅、牌桌、提示出牌、逢人配选择牌型、进贡、还贡、每把结果、逐把记录详情页；全程 0 控制台/页面错误）。
  - 同步更新 `README.md`、`docs/USER.md`、`docs/DEVELOPER.md`（未改动 `CLAUDE.md`）。
- 第 7 轮（2026-12-12）：修正 `client/scripts/capture-guandan-guide.cjs` 并重新生成全部 10 张截图
  - 去掉伪造的 `level`/`prevFinishOrder`，只固定发牌（首把固定 `leaderSeat`）；第 1 局真实打完第 1 把后自然进入第 2 把进贡（`我方 2 · 对方 5 · 打 5`），第 2 局真实打完第 1 把（甲队赢升至 4 级）后自然进入第 2 把还贡（`我方 4 · 对方 2 · 打 4`，真实展示 `贡牌：电脑丙→小明 小王`）。
  - `GUANDAN_RESULT_DELAY_MS` 恢复默认 `8000`，`result.jpg` 显示真实的 8 秒自动开下一把倒计时。

## 待办

- 无（已合并至 master 并随 release `20261212090412-ea9115ffce54` 上线）。

## 涉及文件

- 后端新增：`server/guandan-cards.js`、`server/guandan-rules.js`、`server/guandan-online.js`、`server/guandan-bot.js`、`server/guandan-online-routes.js`
- 后端修改：`server/schema.sql`、`server/migrations/index.js`、`server/app.js`、`server/dashboard-routes.js`、`server/server.Dockerfile`
- 前端新增：`client/src/utils/guandanCards.js`、`client/src/pages/GuandanHome.jsx`、`client/src/pages/GuandanGame.jsx`、`client/src/pages/GuandanOnlineGame.jsx`、`client/src/pages/GuandanOnlinePublic.jsx`、`client/src/components/guandan/online/*`、`client/src/components/guandan/GuandanGuide.jsx`
- 前端修改：`client/src/api/api.js`、`client/src/components/GameIcons.jsx`、`client/src/pages/Dashboard.jsx`、`client/src/App.jsx`
- 指南与文档：`client/scripts/capture-guandan-guide.cjs`、`client/public/guide/guandan/*.jpg`（10 张）、`README.md`、`docs/USER.md`、`docs/DEVELOPER.md`、`execution/guandan/EXECUTION.md`、`future/guandan/HANDOFF-gemini.md`

## 验证结果

- Node 20 开发容器（`activities-dev-server`，Node `v20.19.6`，只读挂载工作区）：`npm test` 246/246 全通过。
- 前端构建检查：`cd client && npm run lint` 0 errors；`cd client && npm run build` 成功（10.35s）。
- 指南截图脚本：`capture-guandan-guide.cjs` 从头跑通，生成 10 张截图，`errors []`。

## 阻塞点

- 无。

## 恢复提示

- 跨对话恢复时先读本文件与 `future/guandan/HANDOFF-cc.md`、`future/guandan/HANDOFF-gemini.md`；按 `future/guandan/PROTOCOL.md` 检查轮次并继续等待/合并/开发。
