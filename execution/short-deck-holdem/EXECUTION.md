# 短牌德州（线上对局）：执行记录

## 状态

- 状态：执行中
- 负责：Claude
- 工作区：`/root/code/Activities/.claude/worktrees/texas-holdem-immersive-experience-3c8b5c`（分支 `claude/short-deck-holdem`）
- 对应计划：`future/short-deck-holdem/plan/PLAN.md`
- 开始时间：2026-12-12
- schema：占用 v20（`texas_holdem_short_deck`）

## 计划

见 PLAN.md“实施计划”。

## 已完成

- 需求确认（2026-12-12）：只做线上、Triton 牌型、前注 + 按钮盲（按钮盲默认 2 倍）、庄位左边先行动、2-6 人、德州建局里选玩法。
- 沉浸式牌桌已合并 master（`cc6a347`），本分支从 master `36daa03` 开出。

## 待办

- 引擎、migration、电脑、前端、测试、指南与文档。

## 涉及文件

- 见 PLAN.md。

## 验证结果

- 暂无。

## 阻塞点

- 无。

## 恢复提示

- 先读本文件，再读 PLAN.md；后端改动需用 `bash dev-sh/start-dev.sh --own-backend` 验收（含 migration，不能跑进共享开发库）。
