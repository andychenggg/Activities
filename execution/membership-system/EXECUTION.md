# 会员身份机制执行记录

状态：已实现、验证并随 release `20260819193430-13cbe5a82630` 发布生产

## 当前范围

- 增加限时与永久会员身份、管理员手动管理、用户状态展示、审计和站内通知。
- schema v13 阶段会员不附带特殊权限；后续 schema v14 仅将股票仓位成本写入设为会员专属，其余原有模块不变。

## 计划

1. 完成 schema v13、状态解析与 migration。
2. 完成认证、个人资料、管理员会员 API、统计、筛选、审计和通知。
3. 完成用户与管理员前端界面。
4. 完成自动化测试、浏览器验收、文档和开发环境重建。

## 已完成

- 已建立 `future/membership-system/plan/PLAN.md` 和本执行记录。
- 已核对现有用户、认证、通知、审计、管理员页面与 migration 结构。
- 新增 schema v13 `user_memberships`、显式 migration、会员状态解析模块和容器镜像文件清单；无记录、限时、永久、过期和取消状态均实时计算。
- `/auth/status`、`/me`、管理员列表和详情返回统一会员快照；管理员统计增加有效会员和 30 天内到期数量，用户查询支持会员筛选。
- 新增 `PATCH /admin/users/:id/membership`，支持 1-3650 天续期、指定 ISO 到期时间、永久会员和取消；拒绝管理员目标及无效状态转换。
- 会员变更、审计和站内通知在同一事务写入；自然到期不依赖定时任务。
- 用户头像、账号菜单、个人资料增加会员状态与金色徽标；管理员页增加会员统计、筛选、到期时间和完整管理面板。
- 更新 README、用户/开发者文档、AGENTS 与 CLAUDE schema 状态。
- 共享开发数据库已备份并从 v12 升级至 v13，开发后端镜像已重建并稳定运行。

## 待办

- 无。

## 涉及文件

- `server/schema.sql`、`server/migrations/index.js`、`server/membership.js`
- `server/auth.js`、`server/app.js`、`server/user-system.js`、`server/server.Dockerfile`
- `server/test/migrations.test.js`、`server/test/membership.test.js`、`server/test/user-system.test.js`
- `client/src/App.jsx`、`client/src/api/api.js`、`client/src/utils/membership.js`
- `client/src/pages/Admin.jsx`、`client/src/pages/Settings.jsx`、`client/src/pages/Notifications.jsx`
- `README.md`、`docs/USER.md`、`docs/DEVELOPER.md`、`AGENTS.md`、`CLAUDE.md`

## 验证结果

- `cd server && npm test`：20 项全部通过；覆盖 v12→v13 migration、五种会员状态、认证快照、权限边界、续期、指定到期、永久、取消、重新开通、审计、通知、统计和筛选。
- `cd client && npm run lint && npm run build`：无错误并构建成功；保留 `PersonTable.jsx` 的既有无效 eslint-disable 提示和单 chunk 超 500 kB 警告。
- `node -c`、`git diff --check`：通过。
- `bash release-sh/deploy-prod.test.sh`：隔离发布编排全部通过，未连接或修改生产资源。
- v13 会员 migration 前后业务表行数一致；后续股票功能已把共享开发库升级至 v14，完整性 `ok`、外键问题 0。会员阶段备份：`server/db-data-dev/accounting-dev.db.bak.membership.20260820000310`。
- 开发后端容器已重建，`http://127.0.0.1:3002/auth/status` 正常返回匿名状态。
- 本地浏览器完成桌面和 390×844 移动视口验收：管理员统计/筛选/管理面板、限时/永久状态、取消确认、用户徽标、个人资料卡和会员通知均正常，控制台无错误。
- 浏览器验收只使用两个临时账号；验收结束后已删除账号、会员记录、会话、通知及相关测试审计数据，开发库恢复为原 3 个用户和 0 条会员记录。
- 生产 release `20260819193430-13cbe5a82630` 已成功发布：生产 schema v14、维护标记解除，首页/认证接口 200，匿名会员专属股票接口 401。

## 阻塞点

- 无。

## 恢复提示

会员身份基础机制由 schema v13 建立；schema v14 的股票仓位成本分析是首个会员专属写入功能，其余原有业务路由仍不区分会员。生产当前为 v14，后续仍只允许使用统一发布脚本升级，禁止用开发数据库覆盖生产。

最后更新：2026-08-20
