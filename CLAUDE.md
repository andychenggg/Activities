# ScoreHub 项目指南

本文件是 ScoreHub 唯一权威的项目持久规则，纳入版本库，供所有 AI 编码助手共用：Claude Code 读取 `CLAUDE.md`，Gemini（Antigravity CLI `agy`）等读取 `AGENTS.md`，而 `AGENTS.md` 是指向本文件的符号链接。只编辑 `CLAUDE.md`，不要把 `AGENTS.md` 替换成普通文件。项目沟通、提交信息和用户可见文案优先使用中文。

## 项目概览

ScoreHub 是一个全栈多人活动与牌局记分应用，登录后进入功能中心（Dashboard），包含：

- 活动算账：活动、人员、支出、权重分摊、统计、最佳平账和公开只读分享。
- 锄大D记分：逐把剩牌记录、倍率规则、结算和公开战绩链接；建局可选“线上对局”（固定 4 人、服务端发牌、限时出牌超时托管、三档电脑补位、游客凭链接入座，每把按线下同一规则自动记罚分）。
- 斗地主记分：三人线下实体牌局、逐把地主/农民胜负、炸弹与春天倍率、可选的玩家单独额外翻倍（每把每人 0-9 次）、结算和登录内 PNG 战绩图。新建牌局默认“三人互补记分”（`zero_sum`），“胜方只加分”属于高级设置；引导文案和默认规则卡按互补模式解释。新建时可切换“线上对局”：手机上真实发牌、叫分、出牌，玩法三选一（经典/癞子/不洗牌），空位由电脑（三档、每步附理由、只看自己座位视图）补位，超时即托管，游客凭邀请链接坐下或观战，每把结果自动写入逐把记录。
- 德州扑克简易现金桌：2-10 人、游客观战/坐下、盲注、主池/边池、Take、补码、借贷、手末筹码复核和整局只读统计；建局可选“线上对局”（全屏沉浸式椭圆牌桌 `/games/texas-holdem/online/:gameId`、服务端发牌、限时行动、自动比牌、三档电脑补位，按座位裁剪底牌）；线上可选“短牌”玩法（36 张、2-6 人、前注 + 按钮盲、Triton 牌型）。
- 中式八球记分：双人球局、普胜/炸清/接清实际分值、抢分结束和移动端全屏记分板。
- 追分记分：2/3 人球局、逐人初始分、个人增减或增减互补、五类底分、可选倍率、全屏记分板和不计类型统计的可回退手动改分。
- 用户系统：资料、密码、登录设备、好友、通知、拉黑和管理员控制台。
- 掼蛋（线上对局 + 线下记分）：线上为4 人两队、两副牌、服务端发牌、红桃级牌逢人配、接风、进贡/还贡/抗贡、从打 2 升级到过 A；三档电脑补位、超时托管、暂停、记牌器、划牌提牌、游客凭邀请链接坐下或观战，每把名次与升级写入逐把记录。线下记分（`/games/guandan/score/:id`）：实体牌记级，只记级数和胜局、不记分；每把名次全桌手机确认后入账（线下席位由房主代确认、游客丢令牌可认领座位），打 A 规则建局二选一（不退回 / 三次不过退回 2），改把/作废全量重放并留审计，多局可换搭档、胜局按人累计，结束后邀请链接只读。
- 麻将记分（通用零和记分，不绑定地方玩法、不算番、只算分不算钱）：3/4 人、统一初始带入额与补码、负余额标红不卡局；直接填整数分的自摸/点炮（含一炮多响）/明杠/补杠/暗杠/流局/自由录入，每把和为 0 才能入账；两种模式：房主一人记账 + 只读看账链接，或每人手机入座、每把全桌确认（线下席位由房主代确认、代确认必填原因、游客丢令牌可认领座位、流局免确认）；改把/撤把/补码全程审计，结算给出最少转账方案，房主可重开已结算牌局；邀请与只读链接本地生成二维码。
- 开发中占位：个人消费统计。

- 会员与股票仓位成本分析：会员专属，固定仓位买卖、摊薄成本、分仓合仓血缘和平仓结算。

当前状态（2026-12-16 核对）：

- 开发代码数据库最新 schema 为 v23（`guandan_score`，掼蛋线下记分，尚未发布生产；v22 为 `mahjong_scoring`，麻将记分；v21 为 `guandan_online_play`，线上掼蛋；v20 为 `texas_holdem_short_deck`，短牌德州；v19 为 `invite_code_registration`，邀请码注册；v18 为 `big_two_online_play`，线上锄大D；v17 为 `dou_dizhu_online_play`，线上斗地主），以 `server/migrations/index.js` 的 `LATEST_SCHEMA_VERSION` 为准。
- 生产已完成 release `20261215233411-f04674552a34`（commit `f046745`，仅前端发布；后端保持 `20261215221559-d37460228d34`），生产数据库为 v22。禁止用开发数据库覆盖生产。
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
- `server/invite-codes.js`：邀请码公开自助注册（自动登录、普通用户邀约自动加双向好友与通知）、普通用户/会员按人数配额发码与撤码、管理员全站邀请码与个人额度覆盖管理。
- `server/membership.js`：会员状态实时计算、数据库时间规范化和有效会员 SQL 条件。
- `server/stock-position-cost.js`、`server/stock-position-cost-routes.js`：股票仓位十进制计算、owner 隔离、会员写权限及分合仓状态机。
- `server/texas-holdem.js`：德扑纯计算，包括位置、底池、边池和分配。
- `server/texas-holdem-routes.js`：德扑登录/公开 API 和事务命令状态机。
- `client/src/components/texasHoldem/online/`：线上德扑全屏牌桌（`TexasOnlineTable` 主体、`TexasSeat` 座位、`TexasActionDock` 底牌与下注、`TexasTableDialogs` 菜单弹窗、`seatLayout.js` 等弧长座位坐标、`useTexasSnapshot` 轮询与 409 重试）；牌面图来自 `client/public/cards/poker`。
- `server/texas-holdem-engine.js`、`server/texas-holdem-online.js`、`server/texas-holdem-bot.js`：线上德扑纯引擎（发牌、下注、比牌、`buildSeatView` 唯一底牌裁剪点）、按请求推进的线上状态机和三档电脑（只读本座位视图）。
- `server/big-two-cards.js`、`server/big-two-online.js`、`server/big-two-bot.js`、`server/big-two-online-routes.js`：线上锄大D牌型规则、一把牌的纯状态机（`buildSeatView` 唯一手牌裁剪点）、三档电脑（只读本座位视图）和牌桌 API；改动后跑 `big-two-online-api.test.js` 与 `big-two-bot.test.js`。
- `server/guandan-cards.js`、`server/guandan-rules.js`、`server/guandan-online.js`、`server/guandan-bot.js`、`server/guandan-online-routes.js`：掼蛋牌型（两副牌编码、逢人配多解释 `interpretations`/`chosenKey`）、升级与进贡规则、单把状态机（`buildSeatView` 唯一视图裁剪点，还贡牌只对双方可见）、三档电脑（只读本座位视图）和牌桌 API；前端 `client/src/utils/guandanCards.js` 与服务端规则须保持一致（`guandan-client-parity.test.js`）。改动后跑 `server/test/guandan-*.test.js`。
- `server/server.Dockerfile`：逐个 COPY 后端源文件，新增后端模块必须同步加一行。
- `server/dou-dizhu.js`、`server/dou-dizhu-routes.js`：斗地主纯计算和受登录保护的牌局 API。
- `server/dou-dizhu-cards.js`、`server/dou-dizhu-bot.js`、`server/dou-dizhu-online.js`、`server/dou-dizhu-online-routes.js`：线上斗地主牌型规则、电脑决策、单把状态机（`buildSeatView` 是唯一视图裁剪点）和登录/邀请链接 API；改动时检查 revision、事务、视图裁剪和电脑输入与真人视图一致的测试。
- `server/chinese-eight-ball.js`、`server/chinese-eight-ball-routes.js`：中式八球得分汇总和受登录保护的球局 API。
- `server/chase-score.js`、`server/chase-score-routes.js`：追分账本汇总和受登录保护的球局 API。
- `server/dashboard-routes.js`：功能中心“进行中”汇总接口，只读查询各模块当前用户未结束的牌局。
- `server/billiards-match-timer.js`：台球（中式八球/追分）共用的球局计时快照与冻结。
- `server/db.js`：SQLite 连接、schema 版本检查和用户种子导入。
- `server/schema.sql`：新库的完整 DDL；已有库只能通过 migration 升级。
- `server/migrations/`、`server/scripts/migrate-db.js`：有序 migration 和数据库检查工具。
- `server/test/`：后端 node:test 测试，包括德扑纯逻辑、API、migration 和用户系统。
- `dev-sh/start-dev.sh`：开发环境一键入口；master 迁移开发库、重建共享后端并在 5173 启动 Vite，git worktree 中自动改用 5174-5179（见“worktree 开发端口”）。
- `dev-sh/dev-ports.sh`：查询 5173-5179 各端口对应的工作区与分支；给用户端口前以它为准。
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
- 改后端源码后必须重建开发后端容器，否则容器可能继续运行旧镜像：master 一律用 `bash dev-sh/start-dev.sh` 重建（它会先迁移开发库）；把带 migration 的分支合并进 master 后，也要在 master 跑一次 `bash dev-sh/start-dev.sh`；不要直接用 `docker compose -f docker-compose.dev.yml up -d --build`，它不跑 migration，开发库版本落后时新后端会拒绝启动并一直重启。
- 整屏高度一律用 `client/src/utils/viewport.js` 的 `fullViewportHeight()`（`100dvh`，旧浏览器回退 `100vh`），不要直接写 `100vh`：iOS Safari 的 `100vh` 比可见区域高，会把顶部导航栏和返回按钮顶出屏幕。
- 新手指南、功能讲解采用“一句话 + 一张真实页面截图”：截图由脚本生成并高亮关键控件（如 `client/scripts/capture-accounting-guide.cjs`、`capture-dou-dizhu-guide.cjs`），文案引用页面上的真实按钮名；不要用自绘的风格化示意图。
- 编写新手 FAQ 与规则答疑必须用大白话、把语句润色通顺，像朋友坐在旁边直接解答（先给直接结论，再举具体例子）；不要写成抽象归纳、规则说明书或分条总结（如“满足以下之一：① ② ③”）。
- 任何游戏或功能的 UI 变化（按钮名、布局、流程、新增或删除功能）都必须在同一轮任务内更新对应的指南：重跑该模块的截图脚本（如 `capture-big-two-guide.cjs`、`capture-texas-holdem-guide.cjs`），同步指南文案和 `docs/USER.md`；还没有截图脚本的模块先补脚本。指南没更新，不算完成，也不能合并到 master。

## 认证与权限

- 登录使用服务端 `sessions` 表，不把用户名直接放进 cookie。
- cookie 名为 `scorehub_session`，旧 `session` 仅用于清理；生产 cookie 使用 httpOnly、sameSite 和 secure 配置。
- session 数据库保存 token 哈希，前端 Axios 401 拦截器通过 `scorehub:unauthorized` 通知 App 跳转登录。
- 德扑游客使用独立的 `participant_token_hash`，不占用登录 session。
- 登录端、公开游客端、只读观众端和管理员端的权限边界必须分别验证。
- 后端只信任白名单来源（`server/security.js`，可用 `SCOREHUB_ALLOWED_ORIGINS` 覆盖）：跨站写请求一律 403。新增前端端口或域名时同步白名单。
- 登录与改密码由生产 Nginx 按 IP 限流（超限 429）；生产安全响应头也在 Nginx 模板里，带 `add_header` 的 location 需重复这些头。

## 数据库与 migration

- 新库由 `server/schema.sql` 建立；已有库只能通过 `server/migrations/index.js` 的有序 migration 升级。
- DDL 变更必须同时更新 `schema.sql` 和新增 migration，不得修改已发布的历史 migration。
- 生产环境禁止启动时自动迁移；`db.js` 检测到落后版本应拒绝启动。
- 涉及已有数据库数据变更前先备份：

  `python3 -c 'import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); d.close(); s.close()' server/db-data/accounting.db server/db-data/accounting.db.bak.$(date +%Y%m%d%H%M%S)`

  （WAL 模式下不要用 `cp`，原因见下方 WAL 条目。）

- 删除表/列、修改列类型、清空数据、强制覆盖数据库或回退数据库必须先询问用户。
- 数据库运行在 WAL 模式（`server/db.js`）：复制、备份数据库不能只复制 `.db` 文件，否则会丢失 `-wal` 中的数据；用 SQLite backup API，或停后端后执行 `node scripts/migrate-db.js --db <path> --checkpoint` 再复制。恢复备份前先移走目标库旁的 `-wal`/`-shm`。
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
- 线上对局（`play_mode = 'online'`）：完整状态只在 `texas_holdem_online_hands.state_json`，任何返回给玩家、观众或电脑的数据都必须经过 `buildSeatView` 裁剪；不得把牌堆或他人未亮底牌放进快照、日志或电脑输入。没有后台进程，超时、电脑行动和下一手都在请求内 `advanceOnlineGame` 推进。改动后跑 `texas-holdem-online-privacy.test.js` 与 `texas-holdem-bot.test.js`。

## 本地开发与验证

推荐一键启动：

```bash
bash dev-sh/start-dev.sh
```

默认地址：

- 前端：`http://127.0.0.1:5173/`
- 开发后端：`http://127.0.0.1:3002/`（只监听服务器本机回环）
- 开发数据库：`server/db-data-dev/accounting-dev.db`

### worktree 开发端口

- 5173 固定给 master 工作区；在 worktree 里运行 `bash dev-sh/start-dev.sh`，首次自动分配 5174-5179 中未被占用、未被其他 worktree 登记的端口，并登记在该 worktree 的 git 目录（`scorehub-dev-port`）。之后每次启动都沿用这个端口，worktree 删除后登记自动释放。脚本不重建共享后端，也不占用 5173。
- worktree 的前端以 `VITE_API_BASE=/api` 启动，API 由 Vite 代理转发，Mac 隧道只需转发这个前端端口。
- 只改前端时代理到共享后端 3002；本分支改了后端或 migration 时加 `--own-backend`：用本 worktree 代码另起后端容器（3003-3009），数据库是共享开发库的副本（`<worktree>/server/db-data-dev/`），登录 cookie 与 master 隔离。用完按脚本提示 `docker compose -p <项目名> ... down`。
- Mac 隧道固定转发 5173-5179 和 3002，一条命令覆盖所有工作区，不要再让用户按 worktree 改隧道。
- 告诉用户打开哪个端口前，必须先运行 `bash dev-sh/dev-ports.sh`，按输出中本工作区所在行的端口和分支回答，并把该行原样给用户核对；不凭记忆、推测或其他会话的说法给端口。

### 开发测试账号

- 开发库有普通用户测试账号 `simtest`，供 AI 助手在 Simulator 和 Playwright 中自行登录，不要再请用户代为登录。
- 账号密码只存在两个不进版本库的文件：`server/users.seed.json`（开发后端启动时自动建号）和 `client/.env.development.local`（worktree 由 `start-dev.sh` 从主工作区复制）。不要在对话、提交或文档里写出密码。
- 开发模式的登录页会多出一个“开发测试账号登录（simtest）”按钮，点它即可登录，无需输入；生产构建不包含该按钮。
- 测试账号只用于开发库；需要管理员或会员权限的验收再另行询问用户。

### UI 验收

涉及移动端布局、触摸交互、横竖屏或全屏记分板的前端改动：

1. 日常自检：在服务器上用 Playwright（`~/.cache/ms-playwright` 已有 Chromium 与 WebKit）以 iPhone 视口截图，检查布局、溢出、按钮可点击性和控制台错误；涉及全屏或横向布局时额外检查横屏。
2. 只有需要真实 iOS Safari 行为（安全区、全屏、底部浏览器栏、主屏幕 Web App）时，才使用用户 Mac 上的 Xcode iPhone Simulator 或真实 iPhone；Mac 需先开 SSH 隧道 `ssh -N -L 5173:127.0.0.1:5173 -L 5174:127.0.0.1:5174 -L 5175:127.0.0.1:5175 -L 5176:127.0.0.1:5176 -L 5177:127.0.0.1:5177 -L 5178:127.0.0.1:5178 -L 5179:127.0.0.1:5179 -L 3002:127.0.0.1:3002 tyl`（5173 为 master，5174-5179 为 worktree；master 页面直连 3002），再打开 `dev-sh/dev-ports.sh` 给出的 `http://127.0.0.1:<端口>/`；遇到登录页点“开发测试账号登录”。
3. 验收优先使用已有测试牌局或只读页面；除非本次明确覆盖写入流程，不新增、删除或修改用户牌局数据。验收脚本自己创建的测试牌局、活动等数据，验收结束后由脚本用页面同款删除接口删除（需要直接改库时按上方备份规则先备份），不要留在开发库里；只删除能确认是脚本创建的数据（例如按创建者、建局参数核对），用户自己建的测试数据（包括用 `simtest` 在 Simulator 里建的）不得删除，分不清时先问。
4. 5173 固定给 master 工作区的 Vite；验收 worktree 用该 worktree 登记的固定端口（以 `dev-sh/dev-ports.sh` 输出为准），不要接管 5173。

常用命令：

```bash
cd client && npm run lint && npm run build
cd server && npm test
cd server && node -c app.js && node -c db.js && node -c texas-holdem-routes.js
bash dev-sh/start-dev.sh  # master 上迁移共享开发库、重建 3002、启动 5173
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
- 公网域名：`www.flowbyte.page`（主域名，注册商 Name.com），`flowbyte.page` 与 HTTP 均 301 跳转到 `https://www.flowbyte.page`。上一个域名 `flowbyte.online`（注册商 Namecheap，DNS 在 Cloudflare）及其 www 全部 301 跳转到新主域名，保留到其停用为止；更早的 `flowbyte.me` 已于 2026-12 过期停用。A 记录指向本机，若用 Cloudflare 须为 DNS only。`.page` 在浏览器 HSTS 预加载列表中，只能通过 HTTPS 访问。Nginx 模板为 `release-sh/nginx/flowbyte.page.conf`，安装到服务器现有的 `/etc/nginx/sites-available/flowbyte.online`；新旧域名各一张证书，都由 certbot webroot（`/var/www/letsencrypt`）签发并自动续期；续期成功后由服务器上的 `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh` 先 `nginx -t` 再 reload，使新证书生效。新域名首次签发证书前先用 `release-sh/nginx/flowbyte.page-acme.conf` 引导，否则 `deploy-prod.sh check` 的 Nginx 模板校验会因证书缺失失败。

固定路径：

- 前端 release：`/var/www/activities/releases/`，current：`/var/www/activities/current`
- 发布 manifest：`/var/lib/scorehub-deploy/releases/`
- 发布日志：`/var/log/scorehub-deploy/`
- 生产备份：`/var/backups/scorehub/`
- 生产数据库：`server/db-data/accounting.db`

已完成的最近生产发布：release `20261215233411-f04674552a34`，commit `f04674552a34`，发布模式 `frontend`（仅前端，后端保持 `activities-server:20261215221559-d37460228d34` 未重启），schema v22 不变、无 migration。上线掼蛋前端 UI 全量修复、双引擎适配、复审 5 项体验与兼容补修及掼蛋指南截图刷新。`/var/www/activities/current` 指向新 release `dist/`，线上与本地 `index.html` SHA-256 一致（`09a20f385cd9401288a30ac04d670a31253bca40402ccb04cea674c712b7b45c`）；数据库完整性 ok、外键问题 0，`activities-server-1` 状态 running（`restarts=0`），首页与 `/api/auth/status` 为 HTTP 200，匿名访问 `/api/activities` 为 HTTP 401，跨站 `POST /api/logout` 为 HTTP 403。

更早的发布：release `20261215221559-d37460228d34`，schema v21 → v22（migration `mahjong_scoring`），上线麻将记分、用户设置一轮改动、掼蛋进贡规则修复与指南文案修正；release `20261214213421-6f86cac9b131`，schema v21 不变，上线掼蛋滚动修复与牌桌游戏指南统一四分类、锄大D必胜状态 3 项修复、线上牌桌防叠字等优化、斗地主困难门板配合与三占二加倍规则及德扑线上桌布局修复；release `20261213051411-ca0cd2a7cf24`，schema v21 不变，上线线上斗地主/锄大D/德扑手机横竖屏布局优化、新牌面与房主手动开下一局及德州扑克新手规则简介与大白话 FAQ；release `20261212090412-ea9115ffce54`，schema v20 → v21（migration `guandan_online_play`），上线掼蛋线上对局（双 AI 分工开发，见 `docs/AI-COLLABORATION.md`）；release `20261212063143-de094668bdbf`（登录/注册页可滚动修复，首次在 WAL 模式下发布，备份前 checkpoint 正常）；release `20261212054044-c7dd23de58bf`，schema v19 → v20（migration `texas_holdem_short_deck`），上线线上德扑沉浸式牌桌与短牌德州、线上斗地主/锄大D牌桌优化、斗地主地主投降及 SQLite WAL（发布记录由 manifest 补录）。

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

- 算账人员/支出写接口已于 2026-12-10 补齐资源归属与参数校验（`server/test/accounting-ownership.test.js`）；新增按 ID 操作的接口同样要 JOIN 到 owner 校验。
- 前端生产 bundle 单 chunk 超 500 kB；继续增大时考虑代码分割。
- `server/db-data-dev/` 可能累积多个开发库备份，清理前确认具体文件范围。
- 尚未启用完整 `script-src`/`style-src` CSP；要启用需先逐页验证 MUI 内联样式和图片导出。

## Git 约定

- commit 消息使用中文，格式如：`新增: 活动标签功能`、`修复: 分享链接过期判断`、`记录: 生产发布完成`。
- 除非用户明确要求提交所有未提交文件，每次只提交本轮任务涉及的文件。
- 多个不相关变更分开提交；不要为了发布提交用户未确认的无关文件。
- 不自动 push；push、force push、reset、删除分支等操作必须先征得用户确认。

## 子代理

默认由主对话直接完成前端、后端、数据库、测试、部署和文档工作。仅当用户明确要求时才拆分子代理。

## AI 助手通用约定

- 本文件纳入版本库，是项目规则的唯一来源。各工具的本机设置（`.claude/`、`~/.gemini/` 等）不进版本库，也不放项目规则。
- 和项目有关的用户偏好与决定（产品默认值、验收方式、文档风格等）一律写进本文件；不要只存进某个 AI 的私有记忆，否则其他助手看不到。私有记忆只放与具体工具操作相关的个人经验。
- 跨对话的功能上下文写进 `future/` 和 `execution/` 记录，不依赖任何 AI 的对话记忆。
- 需要在宿主机运行依赖 `better-sqlite3` 的命令时，先确认 Node ABI，或直接在 Node 20 开发容器内执行。
- push、生产发布（`deploy-prod.sh all`/`rollback`）、生产 SSH 写操作和数据库破坏性操作每次都先征得用户确认，不因权限设置或自动审批模式而跳过。

## 多智能体协作

本项目随时可能有多个 AI 助手（Claude、Gemini、Codex 等）同时工作，用户也可能把它们拉进同一个群聊直接沟通。规则只讲职责，不讲具体是哪个模型；完整说明见 `docs/AI-COLLABORATION.md`（2026-12-13 起采用群聊协作，旧的 `HANDOFF-*.md` 轮次协议已废弃，`future/guandan/` 只作历史记录）。

### 红线（按可逆性分级）

- L0 可逆：改代码、开分支或 worktree、在自己的分支上提交、跑测试、启动自己的开发容器、写计划和执行记录。agent 自己做。
- L1 可撤销但有成本：合并到 master、重建共享开发后端（3002）、改共享配置（本文件、`docs/AI-COLLABORATION.md`、`docker-compose*.yml`、`release-sh/`）、往共享开发库写批量数据。必须由用户同意，群里其他 agent 同意不算数。
- L2 不可逆或对外：push、生产发布或回滚、生产 migration、生产 SSH 写操作、删除或覆盖数据库、删除分支或 worktree、对外发消息。每次由用户单独确认，不因权限设置或自动审批模式而跳过。
- 新动作拿不准等级时按高一级处理。红线只能由用户放松。

### 任务分档

- chore（只改记录和文档措辞）：直接做，单独提交。
- hotfix（用户发现的小 bug，无 schema 变化）：修复必须带回归测试；独立验证可以由另一个 agent 或用户本人做；上线后写复盘。
- feature：先写 PLAN（含验收标准）给用户确认；多个 agent 参与时，实现和测试由不同 agent 负责。
- migration：在 feature 基础上，PLAN 登记 schema 版本号（如“占用 v22”）并检查其他 PLAN 没占用；合并时版本号冲突由后合并的一方顺延并重跑 migration 测试；不得修改已发布的 migration。

### 分工与沟通

- 群聊中角色由用户指定；没指定时先提分工建议，用户确认后再动手。
- 测试者只依据 PLAN 的验收标准做黑盒测试，不能测自己实现的子任务；实现者不得为了让测试通过而修改测试。
- 群里说清楚，文件里留结论：需求、决定、验证结果和已知问题写进 `PLAN.md`/`EXECUTION.md`，不只留在聊天记录里。
- 对错之争先给能复现的失败用例，复现不了交给用户；同一子任务不通过超过 3 轮，停下来请用户决定。

### 工作区与共享环境

- 开始前看 `future/*/plan/PLAN.md` 和 `execution/*/EXECUTION.md`，在自己的 `PLAN.md` 顶部写明负责人、工作区和主要文件；与别人的任务或文件重叠时，先在群里或向用户确认。
- 写代码的 agent 各用自己的 worktree；master 工作区同一时间只有一个 agent 修改，修改前打招呼。
- `git status` 里不属于本任务的修改和未跟踪文件，视为别人正在进行的工作：不提交、不还原、不删除、不格式化、不 `stash`。
- push 前用 `git log origin/master..master` 核对要推的提交，混入别人的提交要先说明。
- 共享开发后端（3002）和 master Vite（5173）只有一套：在 master 运行 `start-dev.sh` 前确认没人在用，重建后说明容器里跑的是哪个工作区的代码。worktree 用自己登记的端口，改了后端用 `--own-backend`。开发库只有一份，未合并分支的 migration 只在副本上跑。
- 发现开发环境行为与自己的代码不符时，先检查容器是否被别人重建过。

### 复盘

用户发现的 bug 由没参与该任务的 agent 写复盘（`execution/postmortem/<日期>-<slug>.md`）：分层说明每一层为什么没拦住，判断是个体疏忽还是流程问题，必须补回归测试；需要改流程的结论由用户批准。格式见 `docs/AI-COLLABORATION.md`。

### 提交与发布

- 提交信息用中文 `类型: 描述`，末尾 `Co-Authored-By` 标明是哪个 AI。
- 每次只提交本任务的文件；共享文档只改与本任务相关的段落。
- 生产发布只由用户指定的一方执行，工作区必须干净；不得为了让 `deploy-prod.sh check` 通过而提交或清理别人的未完成改动。
