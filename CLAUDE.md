# ScoreHub 项目指南（Claude Code）

本文件是 ScoreHub 唯一权威的项目持久规则，纳入版本库（2026-12-04 由 Codex 迁移到 Claude Code，原 `AGENTS.md` 已删除）。项目沟通、提交信息和用户可见文案优先使用中文。

## 项目概览

ScoreHub 是一个全栈多人活动与牌局记分应用，登录后进入功能中心（Dashboard），包含：

- 活动算账：活动、人员、支出、权重分摊、统计、最佳平账和公开只读分享。
- 锄大D记分：逐把剩牌记录、倍率规则、结算和公开战绩链接。
- 斗地主记分：三人线下实体牌局、逐把地主/农民胜负、炸弹与春天倍率、可选的玩家单独额外翻倍（每把每人 0-9 次）、结算和登录内 PNG 战绩图。
- 德州扑克简易现金桌：2-10 人、游客观战/坐下、盲注、主池/边池、Take、补码、借贷、手末筹码复核和整局只读统计。
- 中式八球记分：双人球局、普胜/炸清/接清实际分值、抢分结束和移动端全屏记分板。
- 追分记分：2/3 人球局、逐人初始分、个人增减或增减互补、五类底分、可选倍率、全屏记分板和不计类型统计的可回退手动改分。
- 用户系统：资料、密码、登录设备、好友、通知、拉黑和管理员控制台。
- 开发中占位：麻将、个人消费统计。

- 会员与股票仓位成本分析：会员专属，固定仓位买卖、摊薄成本、分仓合仓血缘和平仓结算。

当前状态（2026-12-04 核对）：

- 开发代码数据库最新 schema 为 v15（`dou_dizhu_individual_extra_doubles`），以 `server/migrations/index.js` 的 `LATEST_SCHEMA_VERSION` 为准。
- 生产已完成 release `20260826120845-9ae596b3ccfe`（commit `9ae596b`），生产数据库为 v15；master HEAD 之后只有记录类提交。禁止用开发数据库覆盖生产。
- 生产状态以 `bash release-sh/deploy-prod.sh status` 的实时输出为准，不要凭本文件或记忆假设。

## 技术栈

- 前端：React 19、Vite 7、MUI 7、Axios、react-router-dom 7。
- 后端：Express 5、better-sqlite3、bcryptjs、cookie-parser、decimal.js。
- 数据库：SQLite，使用 `schema_migrations` 和显式版本化 migration。
- 部署：后端 Docker；前端 Vite 构建后由 Nginx 静态托管，`/api/` 反代后端。

## 重要路径

- `client/src/App.jsx`：登录态、角色保护、Dashboard、模块路由、公开入口和 AppBar。
- `client/src/api/api.js`：全部前端 API 封装；页面和组件不得直接拼 Axios 请求。
- `client/src/pages/`：Dashboard、算账、锄大D、斗地主、德扑、设置、通知和管理员页面。
- `client/src/components/`：业务表格、统计卡片和 `TexasHoldemTable`。
- `client/src/utils/`：算账平账、导出图片、锄大D人格和德扑位置计算。
- `server/app.js`：Express 入口、认证、算账、分享和锄大D路由注册。
- `server/auth.js`：session 表、令牌哈希、`requireLogin` 和 `requireAdmin`。
- `server/user-system.js`：资料、设备、好友、通知和管理员查询。
- `server/membership.js`：会员状态实时计算、数据库时间规范化和有效会员 SQL 条件。
- `server/stock-position-cost.js`、`server/stock-position-cost-routes.js`：股票仓位十进制计算、owner 隔离、会员写权限及分合仓状态机。
- `server/texas-holdem.js`：德扑纯计算，包括位置、底池、边池和分配。
- `server/texas-holdem-routes.js`：德扑登录/公开 API 和事务命令状态机。
- `server/dou-dizhu.js`、`server/dou-dizhu-routes.js`：斗地主纯计算和受登录保护的牌局 API。
- `server/chinese-eight-ball.js`、`server/chinese-eight-ball-routes.js`：中式八球得分汇总和受登录保护的球局 API。
- `server/chase-score.js`、`server/chase-score-routes.js`：追分账本汇总和受登录保护的球局 API。
- `server/billiards-match-timer.js`：台球（中式八球/追分）共用的球局计时快照与冻结。
- `server/db.js`：SQLite 连接、schema 版本检查和用户种子导入。
- `server/schema.sql`：新库的完整 DDL；已有库只能通过 migration 升级。
- `server/migrations/`、`server/scripts/migrate-db.js`：有序 migration 和数据库检查工具。
- `server/test/`：后端 node:test 测试，包括德扑纯逻辑、API、migration 和用户系统。
- `dev-sh/start-dev.sh`：迁移开发库、重建开发后端容器并启动 Vite 的一键入口。
- `release-sh/deploy-prod.sh`：唯一生产发布编排入口。
- `release-sh/deploy-prod.test.sh`：发布编排隔离测试，不连接生产服务。
- `future/<feature-slug>/plan/PLAN.md`：子功能计划记录。
- `execution/<feature-slug>/EXECUTION.md`：子功能执行记录和恢复上下文。

## 开发规则

- 优先遵循现有代码风格、MUI 组件模式和模块边界，不做无关重构。
- 新 API 先封装到 `client/src/api/api.js`，页面/组件只调用 `api` 对象。
- 需要登录的路由使用 `requireLogin`；管理员路由追加 `requireAdmin`。
- 后端参数校验放在路由开头；批量写入优先使用 `db.transaction()`。
- 新页面在 `App.jsx` 注册；公开页面先确认是否属于顶层短路入口。
- 涉及权限、多用户隔离或资源归属时，检查登录用户是否拥有目标资源。
- 功能改变使用方式或接口行为时，同步更新 `README.md`、`docs/USER.md`、`docs/DEVELOPER.md`，必要时更新本文件。
- 改后端源码后必须重建开发后端容器，否则容器可能继续运行旧镜像。

## 认证与权限

- 登录使用服务端 `sessions` 表，不把用户名直接放进 cookie。
- cookie 名为 `scorehub_session`，旧 `session` 仅用于清理；生产 cookie 使用 httpOnly、sameSite 和 secure 配置。
- session 数据库保存 token 哈希，前端 Axios 401 拦截器通过 `scorehub:unauthorized` 通知 App 跳转登录。
- 德扑游客使用独立的 `participant_token_hash`，不占用登录 session。
- 登录端、公开游客端、只读观众端和管理员端的权限边界必须分别验证。

## 数据库与 migration

- 新库由 `server/schema.sql` 建立；已有库只能通过 `server/migrations/index.js` 的有序 migration 升级。
- DDL 变更必须同时更新 `schema.sql` 和新增 migration，不得修改已发布的历史 migration。
- 生产环境禁止启动时自动迁移；`db.js` 检测到落后版本应拒绝启动。
- 涉及已有数据库数据变更前先备份：

  `cp server/db-data/accounting.db server/db-data/accounting.db.bak.$(date +%Y%m%d%H%M%S)`

- 删除表/列、修改列类型、清空数据、强制覆盖数据库或回退数据库必须先询问用户。
- 禁止使用 `server/db-data-dev/` 覆盖 `server/db-data/`。
- 正式发布脚本会在维护窗口内创建带 SHA-256 校验的生产备份，并在临时副本上预演 migration。

## 德州扑克约束

- 所有状态变更使用单一 commands 端点、数据库事务和 `revision` 乐观锁；旧 revision 返回 409。
- 牌局状态大致为：`preflop`/后续街道 → `street_review` → `take_entry` → `take_review` → `bankroll_decision` → `completed`。
- 逐街录入使用“本街总入池”口径；翻牌前总额包含自动 SB/BB，服务端保存时扣除 forced blind，避免重复计算。
- 统计只汇总已完成手牌；当前未完成手的已入池筹码在当前总分展示中回加，进入手末处理后不重复回加。
- Take 按每人最终拿走总额录入，服务端校验池级守恒、弃牌资格和主池/边池分配。
- 借贷只能在 Take 完成后的手末处理阶段由创建者初始化，并由其他在桌玩家确认。
- 手末筹码调整使用绝对筹码值，由创建者提交、当前在桌玩家确认后一次性应用。
- 德扑改动必须额外检查 revision、事务边界、状态机分支、公开端权限拒绝路径和座位/参与者解耦逻辑。

## 本地开发与验证

推荐一键启动：

```bash
bash dev-sh/start-dev.sh
```

默认地址：

- 前端：`http://127.0.0.1:5173/`
- 开发后端：`http://127.0.0.1:3002/`
- 开发数据库：`server/db-data-dev/accounting-dev.db`

### 桌面收藏浏览器 UI 验收

涉及移动端布局、触摸交互、横竖屏或全屏记分板的前端改动，优先直接使用桌面上已收藏的 ScoreHub 浏览器入口验收，不再默认启动 Xcode iPhone Simulator：

1. 保持 `bash dev-sh/start-dev.sh` 运行，通过桌面收藏的浏览器入口打开 `http://127.0.0.1:5173/`；该浏览器可直接访问宿主机回环地址。
2. 使用浏览器的设备模拟或窗口视口调整检查常规大屏与小屏尺寸的竖屏；涉及全屏记分或横向布局时，额外检查横屏尺寸。
3. 重点检查安全区、底部浏览器栏、滚动、按钮可点击性、输入框、固定全视口降级、控制台错误和页面截图；涉及全屏时确认全屏进入与退出正常。
4. 验收时优先使用已有测试球局或只读页面；除非本次明确覆盖写入流程，不新增、删除或修改用户球局数据。
5. 只有需要验证真实 iOS Safari 特有行为、系统安全区或主屏幕 Web App 行为时，才追加 Xcode iPhone Simulator 或真实 iPhone 验收。

常用命令：

```bash
cd client && npm run lint && npm run build
cd server && npm test
cd server && node -c app.js && node -c db.js && node -c texas-holdem-routes.js
docker compose -f docker-compose.dev.yml up -d --build
cd server && npm run db:status
```

环境注意事项：

- 宿主机 Node 与 `better-sqlite3` 可能 ABI 不匹配；SQLite 集成测试优先在 Node 20 开发容器内运行，或先执行 `npm rebuild better-sqlite3`。
- 前端 build 的单 chunk 超 500 kB 是已知警告，不是构建失败。
- 修改开发数据库结构或批量数据前按规则备份，并保留恢复路径。

## 生产发布

生产只使用以下入口，不手工复制前端或数据库：

```bash
bash release-sh/deploy-prod.sh status
bash release-sh/deploy-prod.test.sh
bash release-sh/deploy-prod.sh check
bash release-sh/deploy-prod.sh all
bash release-sh/deploy-prod.sh rollback
```

发布要求和流程：

- 必须 root，Git 工作区必须干净；发布前先运行隔离测试和 `check`。
- `check` 运行后端测试、前端 lint/build、Nginx 检查、磁盘检查和生产数据库临时副本 migration，不修改生产资源。
- `all` 流程为：构建镜像和前端 → 进入维护 → 停后端 → 备份并校验数据库 → 执行 migration → 启动新后端 → 健康检查 → 原子切换前端 current → 解除维护。
- 有待执行 migration 时，脚本要求交互输入 `MIGRATE PROD <目标版本>`；不得绕过该门禁。
- 失败且可恢复时自动回滚数据库、后端和前端；数据库 schema 不自动降级。
- 生产后端仅监听宿主机 `127.0.0.1:3001`，公网通过 Nginx `/api/` 代理。
- 公网域名：`www.flowbyte.online`（主域名），`flowbyte.online` 与 HTTP 均 301 跳转到 `https://www.flowbyte.online`。DNS 托管在 Cloudflare（A 记录指向本机，DNS only），注册商 Namecheap。Nginx 模板为 `release-sh/nginx/flowbyte.online.conf`，证书由 certbot webroot（`/var/www/letsencrypt`）签发并自动续期。旧域名 `flowbyte.me` 已于 2026-12 过期停用。

固定路径：

- 前端 release：`/var/www/activities/releases/`，current：`/var/www/activities/current`
- 发布 manifest：`/var/lib/scorehub-deploy/releases/`
- 发布日志：`/var/log/scorehub-deploy/`
- 生产备份：`/var/backups/scorehub/`
- 生产数据库：`server/db-data/accounting.db`

已完成的最近生产发布：release `20260826120845-9ae596b3ccfe`，commit `9ae596b3ccfe`，生产 schema v15。发布脚本已创建并校验备份、执行 v14→v15 migration、重建后端并原子切换前端；维护标记已解除，公网首页与 `/api/auth/status` 为 HTTP 200，匿名斗地主读取与设置更新为 HTTP 401。

## 单人本地开发到生产工作流

本项目默认由单人维护，日常开发与发布只使用 `master`，不为本地开发、GitHub 和生产服务器维护平行分支；除非用户明确要求，不创建 feature/release 分支。

1. 本机在 `master` 开发、完成相应测试后，先检查 `git status`，只提交本轮相关文件；经用户确认后 `git push origin master`。
2. 生产服务器只作为 GitHub `master` 的部署副本：SSH 使用本机已配置的 `tyl` 别名（root 登录），仓库固定在 `/root/code/Activities`。服务器不创建提交、不 push，也不使用 rsync 覆盖仓库或数据库。
3. 发布前在服务器检查工作区干净并 `git fetch origin master`；确认将部署的 commit 后只允许 `git pull --ff-only origin master`。若有未提交改动，先停止并检查；不得用 `reset --hard` 或覆盖文件。只有确认改动已在目标 commit 中且已留存备份时，才能按用户授权清理后 fast-forward。
4. 拉取后核对服务器 HEAD 与预期 GitHub commit 一致、工作区干净；依次执行 `bash release-sh/deploy-prod.test.sh` 与 `bash release-sh/deploy-prod.sh check`。任一失败即停止，不迁移生产库。
5. 预检通过后仅使用 `bash release-sh/deploy-prod.sh all` 正式发布；有 pending migration 必须在交互终端输入脚本显示的 `MIGRATE PROD <版本>`，不得绕过确认门禁。
6. 发布后运行 `bash release-sh/deploy-prod.sh status`，核对 HEAD、schema、完整性、外键、容器、Nginx 和维护标记；再验证首页、`/api/auth/status` 与新增受保护接口的匿名拒绝路径。脚本自动回滚失败时先查看 manifest、日志和备份；成功发布后的手动 rollback 必须再次获得用户确认。

## 子功能计划与执行记录

- 开发新子功能前，先在 `future/<feature-slug>/plan/` 创建计划目录和 `PLAN.md`。
- `<feature-slug>` 使用稳定、全小写 kebab-case；同一子功能跨对话复用同一目录。
- `PLAN.md` 至少包含：目标与非目标、已确认信息、待确认问题、实施计划、验收标准、风险/阻塞和最后更新时间。未知信息必须标记为待确认。
- 用户确认开始执行后，在 `execution/<feature-slug>/` 创建 `EXECUTION.md`，记录状态、计划、已完成、待办、涉及文件、验证结果、阻塞点和恢复提示。
- 每完成重要步骤、发现风险、获得验证结果或遇到阻塞，及时更新执行记录。
- 跨对话恢复时先读 `EXECUTION.md`，再读 `PLAN.md`；不得只依赖对话记忆。
- 记录不得写入密码、令牌、生产敏感数据或未经确认的结论。

## 已知风险点

- 部分人员/支出增删接口历史上只校验登录，未完整校验资源归属；涉及权限时优先补齐。
- 前端生产 bundle 单 chunk 超 500 kB；继续增大时考虑代码分割。
- `server/db-data-dev/` 可能累积多个开发库备份，清理前确认具体文件范围。
- `server/package.json` 同时依赖 `better-sqlite3` 和未使用的 `sqlite3`，不要在无关任务中顺手改依赖。

## Git 约定

- commit 消息使用中文，格式如：`新增: 活动标签功能`、`修复: 分享链接过期判断`、`记录: 生产发布完成`。
- 除非用户明确要求提交所有未提交文件，每次只提交本轮任务涉及的文件。
- 多个不相关变更分开提交；不要为了发布提交用户未确认的无关文件。
- 不自动 push；push、force push、reset、删除分支等操作必须先征得用户确认。

## 子代理

默认由主对话直接完成前端、后端、数据库、测试、部署和文档工作。仅当用户明确要求时才拆分子代理。

## Claude Code 约定

- 本文件纳入版本库，是项目规则的唯一来源；`.claude/` 目录仍被 gitignore，只放本机设置（如 `settings.local.json`）。
- 跨对话的功能上下文写进 `future/` 和 `execution/` 记录，不依赖 Claude 的个人记忆。
- 需要在宿主机运行依赖 `better-sqlite3` 的命令时，先确认 Node ABI，或直接在 Node 20 开发容器内执行。
- push、生产发布（`deploy-prod.sh all`/`rollback`）、生产 SSH 写操作和数据库破坏性操作每次都先征得用户确认，不因权限设置而跳过。
