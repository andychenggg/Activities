# 执行记录：活动算账人员/支出接口资源归属校验

状态：代码与测试完成，待提交、合并 master 并发布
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
- 读接口复核：`GET /activities/:id`、`GET /activities/:id/stats` 已有 owner 校验，无需改动。

## 待办

- 提交并合并到 master（需用户确认）。
- 合并后在 master 重建开发后端，前端手动走一遍算账增删改。
- 生产只读排查是否已有跨活动的错误 `person_id` 关联（PLAN 待确认项，未做）。
- 按发布流程上线。

## 涉及文件

- `server/app.js`
- `server/test/accounting-ownership.test.js`
- `docs/DEVELOPER.md`、`CLAUDE.md`

## 验证结果

- 在 Node 20 开发镜像的临时容器内运行 `npm test`：30/30 通过。
- 新测试对旧版 `app.js`（master）运行失败、对新版通过，确认能捕获该越权问题。
- 前端无改动；前端已有校验（权重 > 0、金额 > 0、名称 trim）与新服务端校验一致。

## 阻塞点

无。

## 恢复提示

先读本文件，再看 `git diff master -- server/app.js`。
