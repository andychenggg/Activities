# 锄大D线上对局：执行记录

计划：`future/online-big-two/plan/PLAN.md`
分支：`claude/online-big-two-d6450b`（worktree `/root/code/Activities/.claude/worktrees/online-big-two-d6450b`）
schema：v18（依赖 v16 线上德扑、v17 线上斗地主先合并）

## 状态

实施中（2026-12-11）

## 已完成

- 2026-12-11 读完 CLAUDE.md、线上德扑计划、线上斗地主分支（计划、纯规则、状态机、路由、电脑、前端牌桌）和现有锄大D代码。
- 2026-12-11 写计划并与用户逐项确认 10 条规则（见 PLAN.md“已确认规则”）。

## 待办

1. `server/big-two-cards.js` + 测试
2. `server/big-two-bot.js` + 测试
3. schema v18 migration + `schema.sql` + migration 测试
4. `server/big-two-online.js`、`server/big-two-online-routes.js` + API/隐私测试
5. 前端线上牌桌、建局切换、邀请页、Dashboard 标签
6. Playwright iPhone 竖/横屏自检，四人（含电脑）打完一局
7. 文档同步、提交

## 涉及文件

（随实施补充）

## 验证结果

（随实施补充）

## 阻塞点

- 无。

## 恢复提示

- 先读本文件，再读 PLAN.md。
- 本分支 migration 版本 v18 在 master 上缺 v17（斗地主未合并）；只在本 worktree 的开发库副本（`--own-backend`）上跑 v18。
