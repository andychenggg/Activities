# 线上斗地主执行记录

状态：实施中
负责：Claude，worktree `/root/code/Activities/.claude/worktrees/online-dou-dizhu-51af96`（分支 `claude/online-dou-dizhu-51af96`）
计划：`future/online-dou-dizhu/plan/PLAN.md`（7 项规则 2026-12-10 已确认）
schema：占用 v17

## 计划步骤

1. [ ] 纯规则模块 `server/dou-dizhu-cards.js` + 测试
2. [ ] 电脑决策 `server/dou-dizhu-bot.js` + 测试
3. [ ] schema v17 migration + `schema.sql` + migration 测试
4. [ ] 线上状态机 `server/dou-dizhu-online.js`、路由 `server/dou-dizhu-online-routes.js` + API 测试
5. [ ] 前端线上牌桌、创建入口、邀请页、Dashboard 标签
6. [ ] Playwright iPhone 竖/横屏自检，三人（含电脑）完整打完一局
7. [ ] 文档同步

## 已完成

- 2026-12-10：读完 CLAUDE.md、线上德扑计划与现有斗地主代码；写 PLAN.md；与用户确认 7 项规则。

## 验证结果

（待补）

## 阻塞点

- 无。

## 恢复提示

- 先读本文件与 PLAN.md；worktree 内用 `bash dev-sh/start-dev.sh --own-backend`，不要把 v17 migration 跑进共享开发库。
