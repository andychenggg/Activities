# 开发者文档 — ScoreHub

## 项目结构
- `server/`: Node.js + Express + better-sqlite3 服务
  - `app.js`: 所有 HTTP 接口
  - `db.js`: SQLite 连接、schema 初始化、用户种子导入
  - `migrations/`, `scripts/migrate-db.js`: schema 版本和显式迁移
  - `schema.sql`: 数据表定义（含 share_links）
  - `users.seed.json`: 默认用户种子（可用 `USERS_SEED_PATH` 覆盖）
  - `server.Dockerfile`, `docker-compose.yml`
- `client/`: Vite + React + MUI 前端
  - `src/App.jsx`: 认证状态、角色保护、模块路由、公共顶栏与分享入口
  - `src/pages/*`: Dashboard、AccountingHome、AccountingActivityPage 及各业务页面
  - `src/api/api.js`: Axios API 封装
  - `frontend-bd.sh`: 兼容入口，转发到统一生产发布脚本
- `release-sh/`: 生产预检、版本化发布、原子前端切换和应用回滚
- `docs/`: 文档（本文件、用户文档）

## 运行与构建
### 后端
- 本地：`cd server && npm install && node app.js`（需要 Node 20+）
- Docker：`docker-compose up --build -d`（server.Dockerfile 已使用 Node 20）
- 数据库：默认路径 `server/db-data/accounting.db`，可设 `DB_PATH`
- 用户种子：`USERS_SEED_PATH=/path/to/users.json`；默认读取 `server/users.seed.json`
- 生产容器仅绑定 `127.0.0.1:3001`，公网请求必须经过 Nginx `/api/` 代理。

### 前端
- 本地：`cd client && npm install && npm run dev`
- 生产部署：`bash release-sh/deploy-prod.sh frontend`；旧命令 `bash client/frontend-bd.sh` 保留为兼容入口。
- 公共分享：访问 `/?share=<token>`，无需登录
- 路由：使用 `react-router-dom` 的 BrowserRouter；Nginx 通过 `try_files $uri $uri/ /index.html` 支持直接访问模块 URL。

### 前端路由
- `/login`：登录页。
- `/`：普通用户功能中心。
- `/accounting`：活动算账工作区。
- `/accounting/activities/:activityId`：活动详情，支持刷新和直接访问。
- `/games/big-two`：锄大D牌局列表。
- `/games/big-two/:gameId`：锄大D逐把记录与结算。
- `/games/big-two/summary/:token`：无需登录的玩家公开战绩页。
- `/games/dou-dizhu`：斗地主记分入口（开发中）。
- `/admin`：管理员控制台。
- `/settings/profile`、`/settings/friends`、`/settings/security`：用户设置。
- `/notifications`：站内通知中心。
- `/?share=<token>`：公共只读分享，优先于登录路由处理。

### 开发环境端口
- 正式后端容器：`docker compose -f docker-compose.yml up -d`，宿主机端口 `3001`，数据库目录 `server/db-data/`。
- 开发后端容器：`docker compose -f docker-compose.dev.yml up -d`，宿主机端口 `3002`，数据库目录 `server/db-data-dev/`。
- 前端开发环境读取 `client/.env.development`，`VITE_API_BASE=http://localhost:3002`。
- 前端生产构建读取 `client/.env.production`，`VITE_API_BASE=/api`，由 Nginx 代理到后端。

### 生产发布

- `bash release-sh/deploy-prod.sh check`：运行测试、构建、Nginx 检查和生产数据库副本 migration 预演，不切换服务。
- `bash release-sh/deploy-prod.sh all`：发布前后端，默认入口。
- `bash release-sh/deploy-prod.sh backend`：仅发布后端；有待执行 migration 时要求输入 `MIGRATE PROD <version>`。
- `bash release-sh/deploy-prod.sh frontend`：仅发布前端，使用 release 目录和符号链接原子切换。
- `bash release-sh/deploy-prod.sh status`：显示 Git、前端、后端和数据库版本。
- `bash release-sh/deploy-prod.sh rollback`：回滚上一版应用代码，不恢复旧数据库。
- `bash release-sh/deploy-prod.test.sh`：在临时目录中测试各发布模式及迁移、后端启动、前端健康检查失败时的自动恢复，不连接生产服务。

生产发布要求 Git 工作区干净。日志保存在 `/var/log/scorehub-deploy/`，release manifest 保存在 `/var/lib/scorehub-deploy/releases/`，数据库备份保存在 `/var/backups/scorehub/`。详细安全流程见 `docs/DB_MIGRATION_USER_SOCIAL.md`。

## 后端接口速览
### 认证
- `POST /login` — 登录（返回 cookie）
- `POST /logout` — 退出
- `GET /auth/status` — 会话/角色检测
- `GET /me` — 当前用户信息（需登录）

### 活动与数据
- `GET /activities` — 列表（需登录）
- `POST /activities` — 创建
- `PUT /activities/:id` — 重命名
- `DELETE /activities/:id` — 删除
- `GET /activities/:id` — 详情（人员、支出）
- `GET /activities/:id/stats` — 统计
- 人员：`POST /activities/:id/persons`，`PUT /persons/:id`，`DELETE /persons/:id`
- 支出：`POST /activities/:id/expenses`，`DELETE /expenses/:id`
- 批量人员导入：`POST /activities/:id/persons/batch`

### 配置（模板）
- `GET /configs`，`POST /configs`，`PUT /configs/:id`，`DELETE /configs/:id`

### 分享（公开只读）
- `POST /activities/:id/share` — 生成分享 token（validDays 1–365，需登录且活动 owner）
- `GET /public/activities/:token` — 公开查看，校验过期返回 410

### 锄大D记分
- `GET/POST /big-two/games` — 牌局列表（支持 `q` 搜索）与创建。
- `GET /big-two/games/:gameId` — 牌局详情、每把记录，以及累计/平均罚分、胜局、收走与被抓 2 等服务端汇总。
- `POST /big-two/games/:gameId/rounds`、`PUT/DELETE /big-two/games/:gameId/rounds/:roundId` — 添加、编辑、删除一把记录。
- `POST /big-two/games/:gameId/settle`、`POST /big-two/games/:gameId/reopen` — 结算与重新开启。
- `POST /big-two/games/:gameId/players/:playerId/share` — 生成玩家 30 天公开战绩链接并使旧链接失效。
- `GET /public/big-two/summary/:token` — 无需登录读取单个玩家的公开战绩。

### 管理员
- `POST /admin/users` — 创建用户（role 固定 user）
- `POST /admin/users/reset-password` — 重置用户密码
- `GET /admin/stats`、`GET /admin/users`、`GET /admin/users/:id` — 元数据与聚合统计
- `GET /admin/audit-logs` — 最近安全操作
- 管理员登录后只显示管理界面，不能使用普通记账功能

### 用户与好友
- 资料：`GET /me`、`PATCH /me/profile`、`PATCH /me/privacy`。
- 安全：`POST /me/password`、`GET /me/sessions`、会话注销接口。
- 好友：精确用户名查找、好友列表、申请接受/拒绝/撤回、删除好友。
- 拉黑：`GET/POST /blocks`、`DELETE /blocks/:userId`。
- 通知：列表、未读数、单条已读和全部已读。

## 数据库 schema 要点
- `users(username UNIQUE, password, role, nickname, privacy, login timestamps)`
- `sessions` 保存随机 token 的 SHA-256 哈希，Cookie 不再存用户 ID。
- `friend_requests / friendships / user_blocks / notifications / audit_logs`。
- `activities / persons / expenses`（外键级联）
- `configs / config_persons`（模板）
- `share_links(activity_id, token UNIQUE, expires_at, created_at)`
- `big_two_games / big_two_players / big_two_rounds / big_two_round_results / big_two_summary_shares` 保存牌局、玩家、逐把输入和公开战绩令牌；schema v2 通过显式 migration 升级。

## 前端要点
- 普通用户登录后进入 Dashboard，再进入具体子功能；受保护路由会在登录后恢复原目标 URL。
- 活动算账采用列表页与详情页两级路由，不使用常驻侧边栏；详情页通过 `useParams()` 获取活动 ID。
- 管理员模式：强制进入 Admin 页，不显示普通工作台。
- 公共分享页：`/?share=<token>`，无顶部菜单/退出按钮，支持滚动。
- 单笔支出直接提交；多笔支出弹窗选择合并/分笔。
- 密码输入：登录与管理员页均支持显示/隐藏密码。

## 开发提示
- 角色/权限依赖 `auth/status`；确保前端请求带 `withCredentials`.
- 分享链接不会自动废弃旧 token，如需强制单链可在 `/activities/:id/share` 插入前先删除旧记录。
- 更新依赖或构建时请使用 Node 20+，避免 better-sqlite3 引擎警告。
- 正式数据库迁移必须由统一发布脚本显式执行，不得依赖应用启动自动升级，也不得用开发数据库覆盖生产数据库。
