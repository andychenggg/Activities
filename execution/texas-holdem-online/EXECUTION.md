# 德州扑克线上对局执行记录

## 状态

- 状态：进行中
- 负责：Claude
- 工作区：`/root/code/Activities/.claude/worktrees/quirky-mcnulty-4ab33e`（分支 `claude/quirky-mcnulty-4ab33e`）
- 对应计划：`future/texas-holdem-online/plan/PLAN.md`
- 开始时间：2026-12-10
- schema：占用 v16
- 当前阶段：第 5 步 三档电脑玩家

## 计划（7 步，每步一个可独立验证的提交）

1. 纯逻辑引擎 `server/texas-holdem-engine.js` 与测试
2. schema v16 migration（同时改 `schema.sql`）
3. commands 端点线上状态机：`act`、`add_bot`/`remove_bot`、超时自动过牌/弃牌
4. 按观看者裁剪快照 + 不泄露他人底牌的 API 测试
5. 三档电脑玩家（决策输入为该座位裁剪视图）
6. 前端线上牌桌与建桌模式选择（默认/高级设置分层）
7. 新手指南截图与文档

## 已完成

- 第 1 步（d45cabe）：`server/texas-holdem-engine.js` 纯逻辑引擎：`crypto.randomInt` Fisher-Yates 洗牌、7 选 5 牌型评估（含 A-5 顺子、踢脚、平局）、无限注合法动作与最小加注（不足额全下不重新开放加注）、无人跟注部分退回、街道推进、全下提前亮牌、边池摊牌与零头分配、标准亮牌顺序（输家自动盖牌）、`buildSeatView` 裁剪视图。
- 第 2 步（4fe422f）：schema v16：`texas_holdem_games.play_mode/action_timeout_seconds/guest_can_sit/online_next_hand_at`、`texas_holdem_participants.is_bot/bot_level`、`texas_holdem_seats.timeout_streak`、新表 `texas_holdem_online_hands`（引擎状态，只在服务端）与 `texas_holdem_actions`（公开行动日志）。
- 第 3 步（972d0b5）：`server/texas-holdem-online.js` + commands 端点：`act`、`add_bot`/`remove_bot`（仅创建者、至少 1 名真人、手中移除延后到手末）、`rebuy`（筹码少于初始筹码、两手之间）、`update_online_settings`（游客可坐下、行动时限）；超时能过则过否则弃，连续两手超时站起留座（`left`，点“回到座位”）；结果展示 5 秒后自动开下一手；线上/线下专用命令互相拒绝；线上桌登录用户经邀请链接加入时记录身份。
- 第 4 步：观看者按参与者身份（而非座位）匹配，避免换人坐进旧座位看到上一位底牌；电脑决策经 `bot.decideBotAction` 调用便于测试拦截；`server/test/texas-holdem-online-privacy.test.js` 覆盖创建者/玩家/弃牌玩家/观众/匿名/伪造令牌/非创建者登录用户/命令响应/只读页/换座/电脑决策输入，变异测试（放开裁剪或亮出输家）均能使测试失败。

## 待办

- 见计划 1-7。

## 设计要点

- 线上手牌状态以 JSON 存在 `texas_holdem_online_hands.state_json`（含牌堆、公共牌、全部底牌），只在服务端读取；对外一律经引擎 `buildSeatView(state, viewerSeatId)` 裁剪。
- 每次行动后把逐街投入同步回 `texas_holdem_street_entries`、筹码同步回 `texas_holdem_seats`、结算写 `texas_holdem_take_results`，统计、底池计算与线下共用。
- 无后台进程：超时、电脑行动和下一手开局都在下一次请求/轮询时由 `advanceOnlineGame` 处理（单独事务，推进后 revision 变化，旧 revision 提交返回 409）。

## 涉及文件

- `server/texas-holdem-engine.js`、`server/texas-holdem-online.js`、`server/texas-holdem-bot.js`、`server/texas-holdem-routes.js`
- `server/schema.sql`、`server/migrations/index.js`
- `server/test/texas-holdem-engine.test.js`、`server/test/texas-holdem-online-api.test.js`、`server/test/texas-holdem-online-privacy.test.js`、`server/test/helpers/texas-online-harness.js`、`server/test/migrations.test.js`

## 验证结果

- 2026-12-10 第 1-4 步：`cd server && npm test` 通过（55/55，含原有线下德扑 API 测试）。
- v16 migration 在共享开发库的临时副本（scratchpad，非共享库本身）上执行：15 → 16，integrity ok，外键检查 0，4 张已有牌桌均为 `offline`。

## 阻塞点

- 无

## 恢复提示

- 先读本文件，再读 PLAN.md；`git log --oneline master..HEAD` 查看已完成提交。
- 后端/migration 只用 `bash dev-sh/start-dev.sh --own-backend` 验证，不把 v16 跑进共享开发库。
