# 德州扑克线上对局执行记录

## 状态

- 状态：进行中
- 负责：Claude
- 工作区：`/root/code/Activities/.claude/worktrees/quirky-mcnulty-4ab33e`（分支 `claude/quirky-mcnulty-4ab33e`）
- 对应计划：`future/texas-holdem-online/plan/PLAN.md`
- 开始时间：2026-12-10
- schema：占用 v16
- 当前阶段：第 1 步 纯逻辑引擎

## 计划（7 步，每步一个可独立验证的提交）

1. 纯逻辑引擎 `server/texas-holdem-engine.js` 与测试
2. schema v16 migration（同时改 `schema.sql`）
3. commands 端点线上状态机：`act`、`add_bot`/`remove_bot`、超时自动过牌/弃牌
4. 按观看者裁剪快照 + 不泄露他人底牌的 API 测试
5. 三档电脑玩家（决策输入为该座位裁剪视图）
6. 前端线上牌桌与建桌模式选择（默认/高级设置分层）
7. 新手指南截图与文档

## 已完成

- （按步骤追加）

## 待办

- 见计划 1-7。

## 设计要点

- 线上手牌状态以 JSON 存在 `texas_holdem_online_hands.state_json`（含牌堆、公共牌、全部底牌），只在服务端读取；对外一律经引擎 `buildSeatView(state, viewerSeatId)` 裁剪。
- 每次行动后把逐街投入同步回 `texas_holdem_street_entries`、筹码同步回 `texas_holdem_seats`、结算写 `texas_holdem_take_results`，统计、底池计算与线下共用。
- 无后台进程：超时、电脑行动和下一手开局都在下一次请求/轮询时由 `advanceOnlineGame` 处理（单独事务，推进后 revision 变化，旧 revision 提交返回 409）。

## 涉及文件

- （按步骤追加）

## 验证结果

- （按步骤追加）

## 阻塞点

- 无

## 恢复提示

- 先读本文件，再读 PLAN.md；`git log --oneline master..HEAD` 查看已完成提交。
- 后端/migration 只用 `bash dev-sh/start-dev.sh --own-backend` 验证，不把 v16 跑进共享开发库。
