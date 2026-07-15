# 算账工具 Pro - Codex 项目指南

## 项目概览

这是一个全栈多人活动记账应用，支持活动/人员/支出管理、按权重分摊、统计与最佳平账方案、人员模板、公开只读分享、管理员用户管理。

## 技术栈

- 前端：React 19 + Vite 7 + MUI 7 + Axios
- 后端：Express.js 5 + better-sqlite3 + bcryptjs
- 数据库：SQLite
- 部署：后端 Docker；前端 Vite 构建后由 Nginx 静态托管并通过 `/api/` 代理后端

## 重要路径

- `client/src/App.jsx`：前端入口、登录状态、管理员模式、分享入口
- `client/src/api/api.js`：所有前端 API 封装
- `client/src/pages/`：Login、Activities、ActivityDetail、Admin、PublicShare
- `client/src/components/`：PersonTable、ExpenseTable、StatsCard
- `server/app.js`：Express 主入口，当前所有 HTTP 路由集中在这里
- `server/db.js`：SQLite 连接、schema 版本检查、用户种子导入
- `server/schema.sql`：数据库 DDL
- `server/migrations/`、`server/scripts/migrate-db.js`：显式数据库迁移
- `docs/USER.md`、`docs/DEVELOPER.md`：用户和开发者文档
- `CLAUDE.md`：历史 Claude 交接说明；遇到项目背景不清时可参考，但 Codex 的持久项目规则以本文件为准

## 开发规则

- 优先遵循现有代码风格和 MUI 组件写法，避免无关重构。
- 新 API 调用先封装到 `client/src/api/api.js`，页面/组件只调用 `api` 对象。
- 新增或修改需要登录的后端路由时使用 `requireLogin`；管理员路由追加 `requireAdmin`。
- 后端参数校验放在路由开头；批量写入优先使用 `db.transaction()`。
- 涉及数据库结构变更时，同步更新 `server/schema.sql`。
- 已有数据库只允许通过版本化 migration 升级；生产环境禁止启动时自动迁移。
- 涉及已有数据库数据迁移或批量变更前，先备份数据库：
  `cp server/db-data/accounting.db server/db-data/accounting.db.bak.$(date +%Y%m%d%H%M%S)`
- 删除表/列、修改列类型、清空数据、强制覆盖数据库等高风险操作必须先询问用户。
- 新功能若改变使用方式或接口行为，同步更新 `README.md`、`docs/USER.md`、`docs/DEVELOPER.md`，必要时更新本文件。

## 子功能计划与执行记录

- 每当用户准备开发一个新的子功能时，先在 `future/<feature-slug>/plan/` 创建计划目录，并创建 `PLAN.md`。
- `<feature-slug>` 使用简短、稳定、全小写的 kebab-case，例如 `texas-holdem`；同一子功能在不同对话中必须复用原目录，不重复创建新的计划目录。
- 计划模式中的每个已确认事实、需求回答、范围决定、技术决定、风险、阻塞点和下一步，都要及时写入 `future/<feature-slug>/plan/PLAN.md`。不必等一轮对话结束；用户回答完问题后即可更新。
- `PLAN.md` 至少包含：目标与非目标、已确认信息、待确认问题、实施计划、验收标准、风险/阻塞、最后更新时间。未知信息必须标记为待确认，不得当作已决定事实。
- 如果计划模式因额度、网络或对话切换中断，重新开始时先读取对应的 `PLAN.md`，再继续提问、规划或执行；不得依赖上一段对话的记忆。
- 用户确认开始执行计划后，在 `execution/<feature-slug>/` 创建 `EXECUTION.md`。执行记录至少包含：当前状态、对应计划、已完成事项、待办事项、涉及文件、验证命令及结果、阻塞点和恢复提示。
- 执行过程中每完成一个重要步骤、发现一个风险、得到一个验证结果或遇到阻塞，都要及时更新 `execution/<feature-slug>/EXECUTION.md`；跨对话恢复时先读执行记录，再读计划记录。
- 计划记录和执行记录都应保持简洁、可恢复、以事实为准；不得写入密码、令牌、生产敏感数据或未经确认的结论。
- 子功能完成后保留计划与执行记录，并将最终状态、实际偏差和未完成事项写清楚，便于后续维护和继续开发。

## 本地验证

- 前端构建：`cd client && npm run build`
- 前端开发：`cd client && npm run dev`，默认读取 `client/.env.development` 并请求 `http://localhost:3002`
- 后端语法检查：`cd server && node -c app.js && node -c db.js`
- 后端本地运行：`cd server && node app.js`
- 开发后端容器：`docker compose -f docker-compose.dev.yml up -d`
- 生产发布预检：`bash release-sh/deploy-prod.sh check`
- 发布编排隔离测试：`bash release-sh/deploy-prod.test.sh`
- 完整生产发布：`bash release-sh/deploy-prod.sh all`
- 后端/前端兼容入口：`bash backend-bd.sh`、`bash client/frontend-bd.sh`

## 部署注意

- `client/src/api/api.js` 通过 `VITE_API_BASE` 读取 API 地址；生产为 `/api`，开发为 `http://localhost:3002`。
- 开发后端使用 `docker-compose.dev.yml`，宿主机端口 `3002`，数据库目录 `server/db-data-dev/`，避免占用正式后端的 `3001` 和正式数据库目录。
- 后端 Docker 使用 `DB_PATH=/data/accounting.db`，数据卷挂载到 `./server/db-data:/data`。
- 正式后端只监听宿主机 `127.0.0.1:3001`；发布日志、manifest 和数据库备份分别保存在 `/var/log/scorehub-deploy/`、`/var/lib/scorehub-deploy/`、`/var/backups/scorehub/`。

## 已知风险点

- 部分人员/支出增删接口当前只检查登录，没有完整校验资源归属；涉及权限、安全或多用户隔离时要优先补齐。
- 前端生产构建目前会出现单个 chunk 超 500k 的 Vite 警告；这不是构建失败，但如继续增大前端体积，应考虑代码分割。

## Git 约定

- commit 消息使用中文，格式如：`新增: 活动标签功能`、`修复: 分享链接过期判断`。
- 不自动 push；push、force push、reset、删除分支等操作必须先征得用户确认。
