# 掼蛋：线上对局 — 执行记录

- 状态：第 4 轮完成，等待 CC review 与第 5 轮交接
- 计划：`future/guandan/plan/PLAN.md`
- 协作协议：`future/guandan/PROTOCOL.md`
- 实现分支：`create_worktree_initial`（`/root/.gemini/antigravity/worktrees/Activities/create_worktree_initial`）

## 计划轮次

1. 第 1 轮：纯牌型模块 `server/guandan-cards.js`（已完成）
2. 第 2 轮：规则模块 `server/guandan-rules.js` + 单把状态机 `server/guandan-online.js`（已完成）
3. 第 3 轮：三档电脑 `server/guandan-bot.js`（已完成）
4. 第 4 轮：schema v21 migration + 路由与 API（已完成）
5. 第 5 轮：前端牌桌、创建入口、邀请页、Dashboard、记牌器、划牌（待 CC 交接）
6. 第 6 轮：指南截图脚本与文档（待定）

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

## 待办

- 等待 CC review 第 4 轮并合入第 5 轮前端要求。

## 涉及文件

- 新增：`server/guandan-cards.js`、`server/guandan-rules.js`、`server/guandan-online.js`、`server/guandan-bot.js`、`server/guandan-online-routes.js`
- 修改：`server/schema.sql`、`server/migrations/index.js`、`server/app.js`、`server/dashboard-routes.js`、`server/server.Dockerfile`
- 文档：`execution/guandan/EXECUTION.md`、`future/guandan/HANDOFF-gemini.md`

## 验证结果

- Node 20 开发容器（`activities-dev-server`，Node `v20.19.6`，只读挂载工作区）：
  - `node -c app.js db.js guandan-online-routes.js dashboard-routes.js`：语法检查通过。
  - `node --test test/guandan-online-api.test.js test/migrations.test.js`：16/16 通过（~2.99s）。
  - `npm test`：243/243 全量后端测试通过，无回归。

## 阻塞点

- 无。

## 恢复提示

- 跨对话恢复时先读本文件与 `future/guandan/HANDOFF-cc.md`、`future/guandan/HANDOFF-gemini.md`；按 `future/guandan/PROTOCOL.md` 检查轮次并继续等待/合并/开发。
