# 执行记录：活动算账人员/支出接口资源归属校验

状态：已发布生产（release `20261210091300-91f92052a7d4`，2026-12-10）
负责：Claude（worktree `claude/project-security-assessment-063371`）
计划：`future/accounting-ownership-checks/plan/PLAN.md`

## 计划

1. 为人员/支出 5 个写接口补归属校验和参数校验，并让 `PUT /expenses/:id` 校验 `person_id` 属于同一活动。
2. 新增 `server/test/accounting-ownership.test.js` 覆盖他人资源拒绝路径和成功路径。
3. 跑后端全量测试，更新文档。

## 已完成

- 2026-12-10：认领计划，确认 403/404 口径。
- 2026-12-10：`server/app.js` 新增 `getOwnedActivityId`/`getOwnedPerson`/`getOwnedExpense` 等辅助函数；`POST /activities/:id/persons`、`PUT/DELETE /persons/:id`、`POST /activities/:id/expenses`、`DELETE /expenses/:id` 补归属校验；`PUT /expenses/:id` 追加 `person_id` 同活动校验；人员名称/权重、支出金额/人员补参数校验。
- 2026-12-10：新增 `server/test/accounting-ownership.test.js`；更新 `docs/DEVELOPER.md`、`CLAUDE.md` 已知风险点。
- 2026-12-10：前端 `PersonTable`/`ExpenseTable` 补充：保存前拦截空名字、添加前拦截非正份数；增删改请求失败时弹出服务端错误文案（原先多处未捕获）；从模板导入时跳过空名字、非正权重回退为 1。
- 读接口复核：`GET /activities/:id`、`GET /activities/:id/stats` 已有 owner 校验，无需改动。

## 待办

- 重建共享开发后端（3002，重建前确认无其他助手在用）。

## 涉及文件

- `server/app.js`
- `server/test/accounting-ownership.test.js`
- `docs/DEVELOPER.md`、`CLAUDE.md`

## 验证结果

- 在 Node 20 开发镜像的临时容器内运行 `npm test`：30/30 通过。
- 新测试对旧版 `app.js`（master）运行失败、对新版通过，确认能捕获该越权问题。
- 前端 `npm run lint`（0 error，1 条既有 warning）与 `npm run build` 通过。
- worktree `--own-backend`（5174/3003，开发库副本）Playwright iPhone 视口走查：添加 2 名成员 → 清空名字保存弹出“人员姓名不能为空。” → 改名保存 → 记一笔 88 元支出，列表与总支出正确；控制台仅有刻意探测 `DELETE /api/expenses/999999` 的 404。测试活动已删除。
- 生产库只读排查（SQLite backup API 只读打开，复制到临时目录查询后删除副本）：schema v15，10 个活动 / 35 人 / 72 笔支出；跨活动或跨属主的 `person_id`、悬空外键、非正金额、空名字/非正权重（含模板）均为 0，无需数据修复。

## 阻塞点

无。

## 恢复提示

先读本文件，再看 `git diff master -- server/app.js`。
