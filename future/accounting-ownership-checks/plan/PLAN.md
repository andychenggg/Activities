# 活动算账：人员/支出接口资源归属校验

负责：Claude
工作区：`.claude/worktrees/project-security-assessment-063371`（分支 `claude/project-security-assessment-063371`）
计划改动：`server/app.js`、`server/test/accounting-ownership.test.js`、`docs/DEVELOPER.md`、`CLAUDE.md`

状态：已完成并发布生产（release `20261210091300-91f92052a7d4`）

## 目标

- 活动算账中所有人员、支出写接口都校验目标资源属于当前登录用户，防止已登录用户通过猜 ID 修改或删除他人数据。
- 补后端测试覆盖"他人资源"的拒绝路径。

## 非目标

- 不改前端交互和接口返回结构（成功路径保持不变）。
- 不做多人协作/共享编辑权限设计。
- 不改数据库 schema。

## 已确认信息（2026-12-09 代码核对，`server/app.js`）

已有归属校验（`owner_id = req.userId`）：

- `GET/PUT/DELETE /activities/:id`、`POST /activities/:id/share`
- `POST /activities/:id/persons/batch`
- `PUT /expenses/:id`（通过 JOIN activities 校验）

缺少归属校验：

| 接口 | 问题 |
| --- | --- |
| `POST /activities/:id/persons` | 未校验活动归属，也无参数校验 |
| `PUT /persons/:id` | 未校验人员所属活动归属，也无参数校验 |
| `DELETE /persons/:id` | 未校验归属 |
| `POST /activities/:id/expenses` | 未校验活动归属；未校验 `person_id` 属于同一活动；无金额校验 |
| `DELETE /expenses/:id` | 未校验归属 |

## 待确认问题

- ~~无权限时返回 403 还是 404？~~ 已定：按活动 ID 写入沿用 batch 接口的 403 `无权限`；按人员/支出 ID 操作沿用 `PUT /expenses/:id` 的 404 `不存在或无权限`，不暴露他人资源是否存在。
- `GET /activities/:id/stats` 等其余读接口是否也需逐个复核（初看 stats 有 owner 校验，执行时再全量核对）。
- ~~生产数据中是否已存在跨活动的错误 `person_id` 关联~~ 已于 2026-12-10 只读排查：0 条，无需修复。

## 实施计划

1. 全量列出 `server/app.js` 中算账相关路由，逐个确认归属校验。
2. 抽一个小工具函数（如按 activityId / personId / expenseId 查归属），在路由开头校验。
3. 为新增/修改人员、支出补参数校验（名字非空、权重/金额为正数、person_id 属于该活动）。
4. 在 `server/test/` 新增测试：用户 A 无法增删改用户 B 的人员和支出；成功路径不回归。
5. 重建开发后端容器，前端手动走一遍算账流程。
6. 更新 `docs/DEVELOPER.md` 和 CLAUDE.md"已知风险点"。

## 验收标准

- 上表所有接口对他人资源返回拒绝，且数据库无变化。
- `cd server && npm test` 全部通过。
- 前端算账增删改人员、支出正常。

## 风险/阻塞

- 若前端某处依赖"无校验"行为（例如调用参数不完整），补参数校验可能导致前端报错，需同步检查 `client/src/api/api.js` 调用方。

最后更新：2026-12-10
