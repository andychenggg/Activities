# 允许邀请码进行注册 — 执行记录

- 关联计划：`future/invite-code-registration/plan/PLAN.md`
- 负责：Gemini
- 工作区：`/root/.gemini/antigravity/worktrees/Activities/allow_invite_code_registration`（分支 `allow_invite_code_registration`）
- 状态：已上线生产（2026-12-11，release `20261211033123-55542b657dea`，commit `55542b6`，schema v19）

## 计划步骤

1. 数据库 schema 与显式 migration（`schema.sql`、`migrations/index.js`、`migrations.test.js`）
2. 后端邀请码与公开注册 API（`invite-codes.js`、`user-system.js`、`membership.js`、`app.js`、`server.Dockerfile`、`flowbyte.page.conf`）
3. 后端自动化测试（`invite-codes.test.js` + 全量 `npm test`）
4. 前端注册、用户邀请好友与管理员控制台（`invites.js`、`api.js`、`App.jsx`、`Login.jsx`、`Settings.jsx`、`Admin.jsx`、`Notifications.jsx`）
5. 前端 lint/build、Nginx 模板校验与隔离开发环境（`start-dev.sh --own-backend`）
6. Playwright 桌面与 iPhone 视口端到端验收
7. 文档与记录同步（`README.md`、`docs/USER.md`、`docs/DEVELOPER.md`、`PLAN.md`、`EXECUTION.md`）

## 已完成

- [x] 核对 Claude 活跃分支（v17 线上斗地主、v18 线上锄大D）、端口登记与记忆规则，确认无业务文件冲突。
- [x] 完成需求澄清并定稿 `future/invite-code-registration/plan/PLAN.md`。
- [x] 完成 schema v17（基于 master v16）DDL 与显式 migration：`users.invite_quota_override`、`invite_codes`、`invite_code_uses` 及索引，补齐 `migrations.test.js`。
- [x] 实现 `server/invite-codes.js`（公开 `POST /register`、用户 `GET/POST /me/invites` 与 `POST /me/invites/:id/revoke`、管理员 `GET/POST /admin/invites`、`POST /admin/invites/:id/revoke`、`PATCH /admin/users/:id/invite-quota`），扩展 `user-system.js` 统计与用户详情，更新 `server.Dockerfile` 与 Nginx 限流模板。
- [x] 编写 `server/test/invite-codes.test.js`，全量后端 70 项测试全部通过。
- [x] 完成前端注册切换与 `?invite=` 分享链接预填、`/settings/invites`、管理员“邀请码”标签页与用户详情“邀请额度管理”卡片、通知中心文案。
- [x] 通过前端 `npm run lint`（0 errors）、`npm run build` 与 `nginx -t` 模板检查。
- [x] 通过 `bash dev-sh/start-dev.sh --own-backend` 在独立端口 `http://127.0.0.1:5178/`（代理至独立容器 `http://127.0.0.1:3005` 及独立数据库副本）启动开发环境，完成 Playwright 桌面（1280×800）与移动端（390×844）全流程端到端与截图验收，并修复管理员查询按钮换行问题。
- [x] 补充“使用普通用户邀请码注册自动建立双向好友关系并通知双方”与“已登录状态打开邀请链接显示退出去注册/返回提示页（后端同步注销旧会话）”，已重建本 worktree 独立后端容器并通过全量测试与 Playwright 端到端验收。
- [x] 同步 `README.md`、`docs/USER.md`、`docs/DEVELOPER.md`、`PLAN.md` 与 `EXECUTION.md`。

## 待办

- [x] 合入最新 `master`（`ab32928`，含 v17 线上斗地主与 v18 线上锄大D），将本分支 migration 顺延至 **v19** 并重跑全量测试与前端构建。
- [x] 已合并回 `master`（`55542b6`），通过 `deploy-prod.test.sh` 与 `deploy-prod.sh check`，完成正式发布 `20261211033123-55542b657dea`（schema v18 → v19），生产状态与线上接口验证全部通过。
- [ ] 待用户确认后 `git push origin master` 及清理本任务临时 worktree 容器。

## 涉及文件

- 计划与执行：`future/invite-code-registration/plan/PLAN.md`、`execution/invite-code-registration/EXECUTION.md`
- 后端与数据库：`server/schema.sql`、`server/migrations/index.js`、`server/membership.js`、`server/user-system.js`、`server/invite-codes.js`（新增）、`server/app.js`、`server/server.Dockerfile`
- 测试：`server/test/migrations.test.js`、`server/test/invite-codes.test.js`（新增）
- 前端：`client/src/utils/invites.js`（新增）、`client/src/api/api.js`、`client/src/App.jsx`、`client/src/pages/Login.jsx`、`client/src/pages/Settings.jsx`、`client/src/pages/Admin.jsx`、`client/src/pages/Notifications.jsx`
- 运维模板与文档：`release-sh/nginx/flowbyte.page.conf`、`README.md`、`docs/USER.md`、`docs/DEVELOPER.md`

## 验证结果

- `cd server && node -c app.js db.js invite-codes.js user-system.js && npm test`：70/70 通过（含 10 项 migration 测试与 2 组邀请码单测/端到端集成测试）。
- `cd client && npm run lint && npm run build`：ESLint 0 errors，Vite 生产构建通过。
- `nginx -t`（临时包裹 `release-sh/nginx/flowbyte.page.conf`）：`syntax is ok` / `test is successful`。
- Playwright 端到端与响应式验收（`http://127.0.0.1:5178/` → 独立后端 `3005`，桌面 1280×800 + iPhone 390×844）：登录/注册切换、分享链接自动填码注册并自动登录、普通用户发码/名额扣减/收到通知/撤销退回名额、管理员不限次发码/撤销/查看邀请来源/自定义用户额度全流程通过，0 控制台错误，0 横向溢出，并目视检查 6 张截图完成。
- 隔离开发环境：`dev-sh/dev-ports.sh` 登记在 `5178`（`/api → http://127.0.0.1:3005`），容器 `activities-dev-wt-allow-invite-code-registration-server-1`；未触碰共享开发后端 `3002` 与共享开发库。

## 阻塞点与注意事项

- 合并回 `master` 时务必确认 schema 版本连续性（避免跳过或覆盖未合并分支的 v17/v18）。
- 本 worktree 独立后端停止命令：`docker compose -p activities-dev-wt-allow-invite-code-registration -f docker-compose.dev.yml down`。

## 恢复提示

当前功能已在 worktree 完成并保持运行在 `http://127.0.0.1:5178/` 供人工体验验收；后续根据用户反馈微调或按用户确认执行提交/合并。
