# 开发者文档 — ScoreHub

## 项目结构
- `server/`: Node.js + Express + better-sqlite3 服务
  - `app.js`: 所有 HTTP 接口
  - `db.js`: SQLite 连接、schema 初始化、用户种子导入
  - `migrations/`, `scripts/migrate-db.js`: schema 版本和显式迁移
  - `schema.sql`: 数据表定义（含 share_links）
  - `users.seed.json`: 默认用户种子（可用 `USERS_SEED_PATH` 覆盖）
  - `texas-holdem.js`（底池/边池纯计算）、`texas-holdem-engine.js`（线上发牌、下注、比牌纯引擎）、`texas-holdem-online.js`（线上状态推进与座位视图）、`texas-holdem-bot.js`（三档电脑）、`texas-holdem-routes.js`
  - `big-two.js`（锄大D罚分规则与汇总，线上线下共用）、`big-two-cards.js`（牌编码、牌型识别与比较、合法出牌枚举）、`big-two-online.js`（线上一把牌的纯状态机与 `buildSeatView` 座位视图）、`big-two-bot.js`（三档电脑）、`big-two-online-routes.js`（线上牌桌 API）
  - `guandan-cards.js`（两副牌 108 张编码、级牌与逢人配、10 种牌型多解释识别、炸弹层级比较与构造式合法出牌枚举）、`guandan-rules.js`（队伍、名次补全、升级过 A、进贡/还贡/抗贡）、`guandan-online.js`（单把状态机与 `buildSeatView` 唯一隐私裁剪）、`guandan-bot.js`（三档电脑，只读本座位视图）、`guandan-online-routes.js`（服务层与登录/邀请路由）
  - `server.Dockerfile`（逐个 COPY 源文件：新增后端模块必须同步加一行，否则容器启动报 MODULE_NOT_FOUND）, `docker-compose.yml`
- `client/`: Vite + React + MUI 前端
  - `src/App.jsx`: 认证状态、角色保护、模块路由、公共顶栏与分享入口
  - `src/pages/*`: Dashboard、AccountingHome、AccountingActivityPage 及各业务页面
  - `src/api/api.js`: Axios API 封装
  - `src/config/siteInfo.js`: 作者名、GitHub、联系邮箱、商务合作文案的唯一配置处
  - `src/utils/dateTime.js`、`userAgent.js`、`guidePref.js`、`tablePref.js`：统一 UTC 时间解析与本地格式化（消除 iOS Safari `Invalid Date`）、User-Agent 友好解析、7 个列表页指南折叠偏好（带 `try/catch` 与德扑旧 key 兼容）以及牌桌记牌器/锄大D排序本机持久化
  - `src/components/AccountSecurityPanel.jsx`：用户设置“账号安全”与管理员后台“我的安全”共用的改密与登录设备管理组件
  - `src/components/SiteFooter.jsx`: 浏览类页面底部署名（不要放在记分、牌局、全屏页面）
  - `src/components/accounting/`: 活动算账图文指南（`AccountingGuide`，插图为 `public/guide/accounting/` 真实截图；`GuideVisuals` 仅剩锄大D引用的 `MiniAvatar`）、详情页三步进度（`ActivitySteps`）、公开分享页署名（`PublicShareCredit`）
  - `scripts/capture-dou-dizhu-guide.cjs`: 生成斗地主指南截图到 `public/guide/dou-dizhu/`（用法同下；示例牌局积分直接调用 `server/dou-dizhu.js` 的 `buildSummary`）。改动斗地主页面 UI 后重新运行
  - `scripts/capture-dou-dizhu-online-guide.cjs`: 生成斗地主指南「线上对局」标签的截图 `public/guide/dou-dizhu/online-*.jpg`：临时库进程内启动真实后端和 Vite（默认 5182），固定发牌让“我”先叫，真实点击建局、加电脑、叫分、提示出牌、投降按钮、托管打完一把；牌桌上的 `data-guide`（`bottom`、`counter`、`actions`、`hand`、`surrender`）是它的定位点。不读写开发库，改动线上牌桌 UI 后重新运行
  - `scripts/capture-guandan-guide.cjs`: 生成掼蛋指南截图到 `public/guide/guandan/*.jpg`：临时库进程内启动真实后端和 Vite（默认 `GUIDE_PORT=5183`），390×664 iPhone 视口真实操作并截取功能中心、新建、大厅、牌桌、提示出牌、逢人配“选择牌型”、进贡、还贡、每把结果与逐把记录详情页；牌桌上的 `data-guide`（`topbar`、`counter`、`actions`、`hand`）用于高亮。不读写开发库，改动掼蛋 UI 后重新运行
  - `src/components/billiards/`: 桌球指南（`GuideParts` 共用版式与可放大截图，`EightBallGuide`、`ChaseScoreGuide` 内容）；`ChineseEightBallFormFields` / `ChaseScoreFormFields` 的 `collapsible` 属性用于建局弹窗的默认规则卡 + 高级设置折叠（编辑弹窗不传，保持全部展开）；规则说明文案来自 `utils/chineseEightBallForm.js`、`utils/chaseScoreForm.js` 的 `describe*Rules`。指南折叠状态存于 localStorage `scorehub.chineseEightBall.guideCollapsed`、`scorehub.chaseScore.guideCollapsed`（读写在 `utils/guidePref.js`）
  - `scripts/capture-billiards-guide.cjs`: 生成桌球指南截图到 `public/guide/billiards/`（需先启动 Vite，`GUIDE_BASE_URL` 指向它；拦截 API、不写库；示例比分调用 `server/chinese-eight-ball.js`、`server/chase-score.js` 的 `buildSummary`；全屏记分台按 844×390 横屏截图，并模拟 iPhone Safari 不支持元素全屏）。改动桌球页面 UI 后重新运行
  - `scripts/capture-accounting-guide.cjs`: 生成活动算账指南截图到 `public/guide/accounting/`（需先 `npm run dev`；用 `NODE_PATH` 指向含 `playwright-core` 的 node_modules；拦截 API、不写库）。改动算账页面 UI 后重新运行
  - `src/utils/accountingSampleData.js`、`accountingSample.js`: 示例账本数据（指南插图与“生成示例账本”共用）及前端创建逻辑（复用已有接口，无新增后端接口）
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
- `/login`、`/register`：账号登录与邀请码注册页（支持 `?invite=<code>` 自动切至注册并预填邀请码；已登录状态访问时显示当前账号提示与“退出当前账号并去注册”按钮）。
- `/`：普通用户功能中心。入口数据在 `Dashboard.jsx` 的 `SECTIONS` 中按“牌桌游戏 / 球类运动 / 账本工具”分组；新增功能挂到对应分组，并用 `modes` 标出支持的模式（`线下记分`、`线上对战` 等），开发中的功能设 `status: "development"`。顶部“进行中”栏调用 `GET /dashboard/in-progress`（`server/dashboard-routes.js`，需要登录），只读汇总当前用户拥有的未结束牌局，按 `updated_at` 倒序，最多 12 条；新增有状态的游戏模块时，需要在该 SQL 和 `Dashboard.jsx` 的 `IN_PROGRESS_MODULES` 中各加一项。
- `/accounting`：活动算账工作区。
- `/accounting/activities/:activityId`：活动详情，支持刷新和直接访问。
- `/games/big-two`：锄大D牌局列表。
- `/games/big-two/:gameId`：锄大D逐把记录与结算。
- `/games/big-two/summary/:token`：无需登录的玩家公开战绩页。
- `/games/big-two/online/:gameId`：锄大D线上牌桌（登录用户，大厅/对局；每把结束直接在牌桌上摊牌，不再弹结算浮层）。
- `/?bigtwo=<inviteToken>`：锄大D线上牌桌游客入口（坐下或观战）。
- `/games/texas-holdem`：德州扑克现金桌列表和创建页。
- `/games/texas-holdem/:gameId`：德州扑克登录牌桌页（线下记分）；线上对局会跳到下面的全屏路由。
- `/games/texas-holdem/online/:gameId`：线上德扑全屏牌桌（不在 AppBar 布局内，与线上斗地主/锄大D 相同）；邀请令牌存本机 `scorehub:texas-holdem-invite:<gameId>`，刷新后仍可复制邀请链接。
- `/?texas=<inviteToken>`：德州扑克游客加入、实时牌桌和结束后只读统计。
- `/games/dou-dizhu`：斗地主牌局列表与创建页。
- `/games/dou-dizhu/:gameId`：斗地主逐把记录页。
- `/games/dou-dizhu/:gameId/summary`：登录内战况总结与 PNG 战绩图下载页。
- `/games/dou-dizhu/online/:gameId`：斗地主线上牌桌（登录，全屏，不套 AppBar）；线上局访问 `/games/dou-dizhu/:gameId` 会自动跳转到这里。
- `/?doudizhu=<inviteToken>`：斗地主线上对局邀请页，游客起名坐下或观战，顶层短路入口。
- `/games/guandan`：掼蛋线上牌局列表、图文新手指南与新建页。
- `/games/guandan/:gameId`：掼蛋只读详情与逐把记录页。
- `/games/guandan/online/:gameId`：掼蛋全屏线上牌桌（登录，不套 AppBar）。
- `/?guandan=<inviteToken>`：掼蛋邀请链接入口，游客起名坐下或观战，顶层短路入口。
- `/games/guandan/score/:id`：掼蛋线下记分桌（大厅、录把、确认、逐把记录、战绩与审计）。
- `/?guandan-score=<inviteCode>`：线下记分邀请链接入口，登录用户或游客入座；整场结束后为只读战绩页。
- `/games/billiards`：桌球记分首页，展示中式八球和追分记分入口。
- `/games/billiards/chinese-eight-ball`：中式八球球局列表、搜索与创建页。
- `/games/billiards/chinese-eight-ball/:gameId`：中式八球详情、设置和全屏记分板。
- `/games/billiards/chase-score`：追分球局列表、搜索与创建页。
- `/games/billiards/chase-score/:gameId`：追分球局详情、设置和全屏记分板。
- `/admin`：管理员控制台。
- `/settings/profile`、`/settings/friends`、`/settings/invites`、`/settings/security`：用户设置。
- `/notifications`：站内通知中心。
- `/?share=<token>`：公共只读分享，优先于登录路由处理。

### 开发环境端口
- 正式后端容器：`docker compose -f docker-compose.yml up -d`，宿主机端口 `3001`，数据库目录 `server/db-data/`。
- 开发后端容器：宿主机端口 `127.0.0.1:3002`（仅本机回环），数据库目录 `server/db-data-dev/`；首次启动或代码更新后用 `bash dev-sh/start-dev.sh`，它会先迁移开发库再重建启动（不要直接运行 `docker compose -f docker-compose.dev.yml up -d`，它不跑 migration）。
- 前端开发环境读取 `client/.env.development`，`VITE_API_BASE=http://127.0.0.1:3002`。
- git worktree 中运行 `bash dev-sh/start-dev.sh`：前端首次分配 5174-5179 中的空闲端口并登记在 worktree 的 git 目录（`scorehub-dev-port`），以后固定使用；`bash dev-sh/dev-ports.sh` 列出各端口对应的工作区和分支。前端以 `VITE_API_BASE=/api` 经 Vite 代理（`client/vite.config.js`，目标由 `DEV_API_TARGET` 指定）转发到共享后端 3002；加 `--own-backend` 时用本 worktree 代码另起后端（3003-3009）和开发库副本，并把 session cookie 路径改写为 `/api`，避免与 master 登录互相覆盖。
- 开发测试账号：`server/users.seed.json` 中的 `simtest` 由开发后端启动时创建；`client/.env.development.local` 的 `VITE_DEV_TEST_USERNAME`/`VITE_DEV_TEST_PASSWORD` 让开发模式登录页显示一键登录按钮。两个文件都不进版本库，生产构建不包含该按钮。
- 前端生产构建读取 `client/.env.production`，`VITE_API_BASE=/api`，由 Nginx 代理到后端。

### 生产发布

- `bash release-sh/deploy-prod.sh check`：运行测试、构建、Nginx 检查和生产数据库副本 migration 预演，不切换服务。
- `bash release-sh/deploy-prod.sh all`：发布前后端，默认入口。
- `bash release-sh/deploy-prod.sh backend`：仅发布后端；有待执行 migration 时要求输入 `MIGRATE PROD <version>`。
- `bash release-sh/deploy-prod.sh frontend`：仅发布前端，使用 release 目录和符号链接原子切换。
- `bash release-sh/deploy-prod.sh status`：显示 Git、前端、后端和数据库版本。
- `bash release-sh/deploy-prod.sh rollback`：回滚上一版应用代码，不恢复旧数据库。
- `bash release-sh/deploy-prod.test.sh`：在临时目录中测试各发布模式及迁移、后端启动、前端健康检查失败时的自动恢复，不连接生产服务。

数据库是 SQLite WAL 模式：`backup_database` 会先在后端停止后执行 `migrate-db.js --checkpoint`，确认 `-wal` 已合并后才复制备份；自动回滚恢复数据库前，会把失败库的 `-wal`/`-shm` 改名为 `.failed.<release>` 副本，防止它们被重放到恢复后的备份上。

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
- 支出：`POST /activities/:id/expenses`，`PUT /expenses/:id`，`DELETE /expenses/:id`
- 人员/支出写接口都校验资源属于当前用户：按活动 ID 写入时他人活动返回 403 `无权限`；按人员/支出 ID 操作时他人资源返回 404 `不存在或无权限`（不暴露是否存在）。人员名称不能为空、权重须为正数（新增时缺省为 1，修改时必填）；支出金额须为正数，且 `person_id` 必须属于同一活动，否则 400。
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
- 线上对局（schema v18，`play_mode = 'online'`）：`POST /big-two/online/games`（`turnSeconds` 15/30/60，默认 30；`allowGuests` 默认 true；`scoreMode`/`rules` 同线下）创建固定 4 人牌桌，创建者坐 0 号座位。`GET /big-two/online/games/:id` 返回快照（每次请求先在事务内推进超时与电脑行动），`POST /big-two/online/games/:id/commands` 带 `revision` 乐观锁（旧 revision 返回 409；比较时接受请求内惰性推进之前或之后的 revision，避免电脑刚出完牌就让玩家操作作废；`set_auto`、`pause`、`resume`、`ready`、`end_game` 只表达意图，不比较 revision），命令：`rotate_invite`、`end_game`、`add_bot`/`set_bot_level`/`remove_seat`（创建者，大厅阶段）、`leave_seat`、`start`（需坐满 4 人且至少 1 名真人）、`pause` / `resume`（任一在座真人；暂停时 `tick` 不推进，其他对局命令返回 409；继续时把本把 `turn_started_ms`、`turn_deadline_ms`、`finished_ms` 顺延暂停时长；`end_game` 清除暂停）、`set_auto`、`ready`、`play`（`cards` 为 0–51 牌编号）、`pass`。快照 `game.paused / paused_at_ms / paused_by` 供前端冻结倒计时。划牌提牌在 `client/src/utils/bigTwoCombos.js`（`identify` / `generatePlays` 与服务端 `big-two-cards.js` 同逻辑，`smartPick` 挑牌），`server/test/big-two-combos-parity.test.js` 动态 import 该前端文件校验两边一致且提出的牌服务端都认可；发布预检只挂载 server 目录时该测试自动跳过。记牌器纯前端计算（`client/src/utils/bigTwoCards.js` 的 `unseenByRank`，只用本人手牌和公开出牌记录）。牌桌界面（`client/src/components/bigTwo/online/BigTwoOnlineTable.jsx`）：牌面用 `client/public/cards/poker/<编号>.webp`（与斗地主共用，素材花色顺序 ♠♥♣♦），`bigTwoCards.js` 的 `cardImageUrl` 按 `id + 3 - 2*(id % 4)` 换算，进牌桌时 `preloadCardImages` 预取 52 张；`cardSizes` 按视口（监听 resize/orientationchange）算手牌宽 = min(可用宽 / (1 + 0.19×12)，屏高 21%（横屏矮屏 28%）/ 高宽比，130px)，出过的牌按剩余高度取，不超过手牌的 0.62 倍（横屏矮屏 0.8 倍），`CardRow fit` 放不下时先收紧重叠再缩小。对家固定在上方：横屏与记牌器同一排（记牌器靠左、对家居中），竖屏记牌器一条细条在上、对家在下居中；上家/下家贴屏幕左右两侧（竖屏用 `MiniPanel`），三家出牌都放在靠桌子中间的位置，我的出牌在手牌正上方；记牌器每格 18px、fit-content；轮到真人的座位换成大闹钟（`deadline_ms`，最后 5 秒变橙），别人的回合 `TurnClock thinking` 外圈转圈并写“思考中”（电脑/托管服务端无 deadline，只转圈）；牌桌放大系数 `ui = min(屏宽/390, 屏高/560)` 限制在 1–1.8（横屏矮屏固定 1），经 `UiScale` context 传给头像、名字、张数胶囊、标签（22px×ui）、气泡、记牌器（`CardCounter scale`）、结果条和标题，按钮与理牌按钮最多 1.5 倍；对手面板头像 56px×ui，竖屏两侧 `MiniPanel` 80px×ui 宽、跨上下两行居中，屏高 < 760 时头像缩到 44px；`status === "finished"` 时各座位用 `FinishedSeat` 摊开剩牌、标本把罚分，我的操作区换成 `ResultBar`。理牌在 `client/src/utils/bigTwoArrange.js`：`arrangeCandidates` 用 `generatePlays` 枚举顺子/同花/葫芦/同花顺（顺子按点数、葫芦按三条+对子点数去重），四条只理 4 张；`applyArrange` 处理连按换下一种，`prioritizeHints` 让“提示”先给与理出的组相同或包含整组的出法。理牌只改本机显示顺序，不发请求。选牌上限 `pickLimit`（跟牌为上家张数，首出 5），`capSelection` 超出时放下最早提起的牌（不放首把必带的 ♦3）；跟对子/三条时 `toggle` 直接提起点的牌 + 同点数其余最小的牌；“不要”先清空选择。电脑头像：`client/public/avatars/bots/{guofeng-man,qipao-woman,panda}.webp`（由用户提供的立绘裁成 256px 头像），`bigTwoCards.js` 的 `withBotFaces` 按电脑座位号顺序分配，牌桌和大厅共用。“提示”由 `arrangedHints` 先按理牌顺序提出能出的组（要能压过上家、首手带 ♦3；四条配最小闲牌成四条带一），再接服务端提示。托管/取消托管也先在本地切换（`autoPending`），失败回到服务端状态。出牌/不要先乐观显示（`pending`：牌立刻从手牌移到我的出牌位置，服务端拒绝时撤回）；`useOnlinePolling` 轮到电脑或托管座位时 0.4 秒轮询一次，其余出牌阶段 1 秒。牌面用 `<img>` 显示，`preloadCardImages` 进牌桌时预载并 `decode()` 52 张且常驻内存，换牌不再闪白；已被压过的牌用不透明牌面 + 暗色蒙层变淡（不用 `opacity`，避免叠牌透出下面的牌形成残影），`CardRow` 挂载时同步量宽度，首帧就按收紧后的宽度绘制。操作提示（如“没有能压过的牌”）显示在按钮正上方，3.5 秒后自动消失。我的区域高度固定为 `myAreaH`（出过的牌高度、大按钮、横屏闹钟三者取最大，加一行提示文字，并不低于头像列），提示文字 `noWrap`；竖屏理牌按钮、横屏手牌旁的理牌按钮在手牌少于 4 张或一把结束时用 `visibility: hidden` 保留位置，`HandFan` 出完牌也保留一张牌的高度，因此中间牌桌不随轮到谁、托管或结算而变高变矮（`data-area="mine"` 供 Playwright 测量）。锄大D指南（`client/src/components/bigTwo/BigTwoGuide.jsx`）分线下/线上两个标签，线上标签的插图 `client/public/guide/big-two/online-*.jpg` 由 `client/scripts/capture-big-two-guide.cjs` 生成（临时库 + 进程内真实后端 + 端口 5181 的 Vite，固定发牌种子、真实电脑出牌，靠牌桌组件上的 `data-guide=hand/actions/arrange/result` 定位高亮；需要 server 依赖与宿主机 Node ABI 匹配，`NODE_PATH` 指向含 playwright-core 的目录），牌桌 UI 改动后重新运行。电脑倒推收尾在 `big-two-bot.js` 的 `controlMove`（`decide` 里先于残局算账）：`bossChecker` 判断一手是否明大（普通 `outsideCards` 只扣除出过的 2，困难扣除全部出牌并把张数大于所有对手剩余张数的牌型视为明大），`pieceVariants` 在原拆法外再试把对子/三条拆成单张，`controlLine` 要求除最后一手外每手非明大都有同张数的明大作回手，先手数少、再可空打的明大多；首出先打用不着当回手的明大，再打有回手的小牌（强的先），最弱的留最后；跟牌时用明大压且剩下能成立就压。顶牌在 `blockMove`：普通对手 ≤2 张、困难 ≤3 张或领出者刚连续两次出牌（`justTookControl`，空打收回出牌权）且 ≤5 张时，单张/对子/三条用最大的一手压，残局 block 分支同样先走它。电脑残局逻辑在 `big-two-bot.js` 的 `endgamePlan` / `decideEndgame`：有对手 ≤2 张且自己还要 ≥3 手（或对手 ≤3 张且自己 ≥5 手）视为跑不了，按默认档位估“现在结束”的罚分，自己 ≤7 张且低于另外两家平均则放走，否则顶住。游客走 `GET /public/big-two/online/:inviteToken`、`POST .../join`（`seatIndex`、`name`，返回只出现一次的 participant token）和 `POST .../commands`（游客令牌放在 GET 的 `participantToken` 查询参数或 POST body 的 `participantToken` 字段；已登录用户凭 session 识别）；邀请令牌与游客令牌都只存哈希。牌编码 `id = (点数-3)*4 + 花色`，花色 0–3 为 ♦♣♥♠，单张大小即编号大小。完整状态只在 `big_two_online_hands.state_json`，任何返回给玩家、观众和电脑的数据都经过 `big-two-online.js` 的 `buildSeatView` 裁剪（只含自己的手牌、公开出牌记录和各家张数，本把结束后才亮出剩牌）；电脑 `big-two-bot.js` 的 `decide(view, level)` 只接收这份视图；真人托管（手动或超时）改走 `autoPlay(view)`：首出出最小单张（首把为 ♦3），跟牌出能压过的最小一手（`compareCombos` 最小），压不过就不要。没有后台进程：电脑延迟 `BIG_TWO_BOT_DELAY_MS`（默认 1200）、结算展示 `BIG_TWO_RESULT_DELAY_MS`（默认 8000）和超时托管都在请求内推进。每把结束写入 `big_two_rounds`/`big_two_round_results`，罚分复用 `big-two.js`；线上牌局的逐把记录、结算和重开接口返回 409，座位上的登录用户可读该牌局详情（`is_owner` 区分创建者）。`server/test/big-two-online-api.test.js` 锁定隐私边界（快照等于 `buildSeatView`、电脑输入与回放一致），`big-two-cards.test.js`、`big-two-online.test.js`、`big-two-bot.test.js` 覆盖牌型、状态机和电脑。
- 前端引导：`client/src/components/bigTwo/`（`BigTwoGuide` 指南、`BigTwoVisuals` 示意图、`BigTwoRulesDialog` 本局规则说明）；`client/src/utils/bigTwoScoring.js` 复刻 `server/big-two.js` 的罚分公式，仅用于预览和示意图，改服务端公式时必须同步。指南折叠状态存于 localStorage `scorehub.bigTwo.guideCollapsed`。

### 斗地主记分
- `GET/POST /dou-dizhu/games` — 当前用户牌局列表与创建；`extraMultiplierEnabled` 默认 `false`，仅 `zero_sum` 允许开启。
- `GET/PUT/DELETE /dou-dizhu/games/:gameId` — 读取详情、更新额外翻倍总开关、删除自己的牌局；已结算牌局需先重新开启才能修改设置。
- `POST /dou-dizhu/games/:gameId/rounds`、`PUT/DELETE /dou-dizhu/games/:gameId/rounds/:roundId` — 添加、编辑、删除逐把记录；每名玩家的 `extraDoubleCount` 为 0-9，关闭总开关后历史非零值只读保留。
- `POST /dou-dizhu/games/:gameId/settle`、`POST /dou-dizhu/games/:gameId/reopen` — 结算或重新开启牌局。
- 公共单价仍由底分、炸弹和春天计算；每名农民结算单价为 `公共单价 × 2^(地主额外次数 + 该农民额外次数)`，地主得失为两名农民结算单价之和。
- 前端 `client/src/utils/douDizhuScoring.js` 复刻上述计算，仅用于建局默认规则卡、“新增一把”实时得失预览和规则弹窗；改后端算法时必须同步。建局表单默认 `scoreMode: zero_sum`（后端不设默认值）。指南组件在 `client/src/components/douDizhu/`。

### 斗地主线上对局
- 纯计算：`server/dou-dizhu-cards.js`（牌编码 0-51 为 `(点数-3)*4+花色`，52/53 小王/大王；牌型识别 `identify` 返回全部解释，`resolvePlay` 在多种牌型都合法时返回 `choices` 让玩家选；`generatePlays` 枚举可出的牌；经典洗牌用 `crypto.randomInt`，“不洗牌”按点数成团后分块发牌）、`server/dou-dizhu-bot.js`（电脑三档决策，纯函数，输入只有座位视图）、`server/dou-dizhu-online.js`（单把状态机 bidding → doubling → playing → finished/redeal，`buildSeatView` 是唯一的视图裁剪点）。
- 路由：`server/dou-dizhu-online-routes.js`。
  - `POST /dou-dizhu/online/games`（登录）创建线上局，返回 `{id, inviteToken}`；参数 `variant`（classic/laizi/no_shuffle）、`turnSeconds`（15/30/60）、`doublingEnabled`（仅 zero_sum）、`allowGuests`，以及与线下相同的底分和记分规则。
  - `GET /dou-dizhu/online/games/:id`、`POST /dou-dizhu/online/games/:id/commands`：创建者或已入座的登录用户。
  - `GET /public/dou-dizhu/:inviteToken`、`POST /public/dou-dizhu/:inviteToken/join`、`POST /public/dou-dizhu/:inviteToken/commands`：邀请链接入口；游客凭 `participantToken`（库里只存哈希）操作自己的座位，未入座者是观众。
  - commands 统一带 `revision` 乐观锁，旧 revision 返回 409；比较时接受请求内惰性推进（`tick`）之前或之后的 revision，避免电脑刚出完牌就让玩家操作作废；`set_auto`、`pause`、`resume`、`ready`、`end_game` 只表达意图，不比较 revision。大厅：`add_bot`、`set_bot_level`、`remove_seat`、`leave_seat`、`start`；对局：`bid`、`double`、`play{cards, comboKey}`、`pass`、`set_auto`、`ready`、`surrender`（只限地主、出过第二手后随时可用，不比较 revision；引擎把两个农民手里天然的四张同点和王炸按 `bombUnitsFor` 折算后计入 `bombUnits`，写一条 `surrender` 记录并按农民胜结束（出过两手，所以不会是反春天），视图 `hand.surrender` 给出 `held_bomb_units`；电脑不投降，逐把记录表不区分投降局）；创建者：`rotate_invite`、`end_game`；在座真人：`pause`、`resume`（暂停时 `tick` 不推进，其他对局命令返回 409；继续时把本把 `turn_started_ms`、`turn_deadline_ms`、`finished_ms` 按暂停时长整体顺延）。
- 推进方式：没有后台进程。每次 GET 或命令在事务内调用 `tick`，按时间推进电脑出牌（间隔 `DOU_DIZHU_BOT_DELAY_MS`，默认 1200）、超时托管（超时即开启托管，托管用 `decideAutoPlay`：不叫、不加倍，首出最小单张，跟牌出能压过的最小一手、炸弹最后，压不了不出；开托管的同一请求内立即 `tick`）和下一把开局（结果展示 `DOU_DIZHU_RESULT_DELAY_MS`，默认 8000，或所有未托管真人点“准备”）。
- 隐私：响应里的 `table` 就是 `buildSeatView(state, 本人座位)`，电脑的输入也是同一个函数的输出；他人手牌只在一把结束后作为 `remaining_cards` 公开，底牌在地主确定后公开。`server/test/dou-dizhu-online-api.test.js` 断言 API 视图与引擎视图逐字段相等，并重放出牌记录证明每次电脑输入都等于当时的座位视图。
- 记分：每把结束写入 `dou_dizhu_rounds` / `dou_dizhu_round_bombs`（底分 = 叫分 × 默认底分；癞子玩法软炸记 1 次、硬炸/四癞子/王炸记 2 次；加倍记为额外翻倍 1 次；只有没轮到叫分的农民可加倍，状态里的 `canDouble` 决定，视图以 `seats[].can_double` 下发，无人可加倍时跳过加倍阶段），总结页、战绩图和列表与线下共用。线上局的逐把记录、结算和重开接口返回 409，只能在牌桌里结束。
- 前端：`client/src/pages/DouDizhuOnlineGame.jsx`、`DouDizhuOnlinePublic.jsx`，组件在 `client/src/components/douDizhu/online/`（`useOnlinePolling` 对局中每 1 秒、轮到电脑或托管座位时每 0.4 秒、大厅每 2 秒轮询，忽略 revision 更旧的快照），牌面图片在 `client/public/cards/poker/<牌编号>.webp`（`preloadCardImages` 预取、解码并一直持有 54 个 Image 对象，`PlayingCard` 的 `CardFace` 在 `useLayoutEffect` 里用 `<canvas>` 同步画出 `cardImage(card)`，挂载那一帧就是完整牌面，不再每张新牌新建 `<img>`——iOS Safari 对新 `<img>` 会在解码或确认缓存时先闪白板；图片没下载完时等 `load` 再画；卸载时把画布宽高置 0 释放内存，像素比最多 2.5；生产 Nginx 静态缓存规则含 `webp`）（0-51 为 `(点数-3)*4+花色`，花色 0-3 为 ♠♥♣♦，52 小王、53 大王；256×376，进牌桌时 `preloadCardImages` 预取），`PlayingCard` 的 `size` 可给预设或像素宽度，牌桌按视口计算手牌宽度（相邻两张最多错开 0.21 个牌宽，只露左上角点数；20 张时按 0.19 算宽度，且不超过屏高 21%，横屏矮屏 28%），出过的牌按手牌宽度缩放、错开 0.22 个牌宽，并用 `CardRow fit` 按可用宽度收紧。轮到的座位在出牌位置显示 `TurnClock`（有截止时间显示秒数；轮到别人时外圈加 `CircularProgress` 转圈和“思考中”，电脑和托管座位服务端不设截止时间，只显示转圈）；界面放大系数 `UiScale`（context，`min(视口宽/390, 视口高/560)` 夹在 1–1.8，横屏矮屏固定 1，按钮类最多 1.5）统一放大对手信息区、记牌器、底牌、气泡、按钮；地主/农民全身形象为 `asset/dou-dizhu-online-{landlord,farmer}.webp`（线下记分页仍用原来的 png）；出牌、不出、叫分、加倍先乐观显示（`pending`：牌立即从手牌移到我的出牌位），命令失败再撤回；一把结束不弹结算面板：各座位出牌位置用 `FinishedSeat` 摊开 `remaining_cards`（出完的一家显示最后一手）并标本把得分，我的操作区换成 `ResultBar`（输赢、得分、准备、自动开局倒计时）。点牌 `toggle` 跟牌时按上家牌型自动提放（单/对/三提起同点数够数的牌并替换原选择，已选同点数或另一张王时追加以便凑炸弹，其他牌型超出上家张数时放下最早提起的异点数牌），“不出”清空选择。地主本人手里的底牌（`myBottom`：`bottom_cards` 中仍在手里的）在 `HandFan` 上以 `PlayingCard marked` 在左下角画橙色小圆圈；`HandFan` 比较前后两次手牌，原来的牌都在、新增的全是 `marked` 底牌时，给新增的牌播放 `ddzBottomIn`（从上方落下插入，依次错开 140ms，1.6 秒后清除），其余牌的 `margin-left` 过渡让手牌平滑让位；出牌失败退回的牌不触发；`toggle` 自动补同点数时底牌优先，滑选和提示经 `preferCards` 把同点数的牌换成底牌；顶部底牌 `CardRow dimmed` 把出牌记录里出现过的底牌（含乐观显示中还没确认的那手 `pending`）标暗。布局：我（观战时 1 号位）的出牌 `bottomPlayed` 放在桌面中间靠下（竖屏在两家出牌下方一行，横屏在 5 列网格的中间列），轮到我时那里是 `TurnClock`；我的操作区高度固定为一排按钮加一行提示（`myAreaHeight`），一把结束时换成 `ResultBar dense`（一行输赢 + 准备），桌面不再因状态切换跳动。出牌失败、没选牌、没有能压的牌等 `message` 不再放在页面顶部，而是以绝对定位气泡浮在操作区上方，箭头对准 `data-hint-button`（没有该按钮时居中），3 秒自动清除，不占布局高度；大厅仍用顶部 `Alert`。电脑 `decide` / `decideAutoPlay` 最后经 `preferBottom`，地主同点数先出底牌。牌面工具在 `client/src/utils/douDizhuCards.js`（含记牌器 `outstandingCounts` 和滑动提牌 `smartPick`：按本身点数从滑过的牌里挑牌型，最终仍由服务端 `resolvePlay` 判定）。电脑出牌规则：拆牌在所有顺子组合里选总手数最少、其次单牌最少的（`planStraights`）；先算“必胜接管”（用公开信息推算外面没人要得起这手、剩余最多一手可能被压就接管）；首出先调小单（小对更多时打对），顺子、三带后出，大牌留着，对手剩 1 张不出单、剩 2 张不出对；地主上家（门板）用 Q 以上顶地主或队友的小单小对，门板首出且小牌还有 3 手以上时出同类里 9–J 的中等单/对（只出 9–J 不限同类、放宽到 8–J 或 9–Q 在基准里都略差，未采用），地主下家用小牌过；压牌时按“手数减大牌手数”的负担评估是否值得拆连对等组合。炸弹加一两手时先出非炸弹、炸弹最后出（翻倍）；队友报单/报双送最小单/对；`passedTypes` 从公开出牌记录推断地主在 10 以下小牌上不出过的牌型，农民首出优先打该牌型；不越级出大王（地主农民都用：小王未出、对方不急时，单张 2 及以下不用大王压，压 A 以下有 2 用 2）；地主牌力弱时不用王打单张 2。困难另有：地主按两个农民最少张数判断危险、农民判断主跑（队友 ≤6 张且比自己少 3 张以上）后盯地主和送牌、地主下家留最小单/对、接队友小对子，以及门板卡牌（`landlordKnownRanks` 从未出的底牌和队友出过的对子/三张推算地主一定有的点数，队友出 J 以上单/对时顶不小于该点数的牌；对 10 以下小牌也这样抬高顶牌在基准里变差，未采用）。每条规则都用 `server/scripts/dou-dizhu-bot-bench.js`（固定种子发牌、同一批牌成对比较两个电脑版本或难度的胜率与平均得分）验证过不变差；改电脑策略后先用它对比旧版本（用法见脚本开头注释）。托管用 `decideAutoPlay`，不走难度策略。邀请令牌存 localStorage `scorehub:dou-dizhu-invite:<gameId>`，游客令牌存 `scorehub:dou-dizhu-guest:<inviteToken>`。

### 中式八球记分
- `GET/POST /chinese-eight-ball/games` — 当前用户球局列表（支持 `q` 搜索）与创建；双方昵称、三类实际分值和抢分目标均在创建或更新时校验。
- `GET/PUT/DELETE /chinese-eight-ball/games/:gameId` — 读取详情、更新设置、删除自己的球局；删除经外键级联清除全部得分记录。
- `POST /chinese-eight-ball/games/:gameId/score-events` — 记录一方的 `normal`、`break_and_run` 或 `come_from_behind` 得分，服务端固化当时的实际加分；抢分达标后自动完成并锁定快捷记分。
- `POST /chinese-eight-ball/games/:gameId/manual-score` — 以 `{ sideIndex, targetScore }` 直接设定一方的非负整数总分。提高时把差额写为一条 `normal` 事件；降低时依次回扣 `normal`、`come_from_behind`、`break_and_run`，并保存可恢复的调整快照。
- `POST /chinese-eight-ball/games/:gameId/undo` — 回退全局最近一次得分；手动减分调整会从快照恢复原事件。
- `POST /chinese-eight-ball/games/:gameId/timer/start|stop` — 启动或暂停持久比赛计时；详情响应中的 `timer` 返回累计毫秒、启动时刻和运行状态。
- `POST /chinese-eight-ball/games/:gameId/finish|reopen` — 手动结束或重新开启球局；结束会固化运行中的计时，重新开启保留累计时间但不自动启动。

### 追分记分
- `GET/POST /chase-score/games` — 当前用户的追分球局列表（支持 `q` 搜索）与创建；创建时校验 2/3 人、逐人昵称与初始分、五类正整数底分、算分方式和翻倍开关。
- `GET/PUT/DELETE /chase-score/games/:gameId` — 读取详情、更新除人数以外的配置、删除自己的球局；删除经外键级联清除玩家和全部账本事件。
- `POST /chase-score/games/:gameId/score-events` — 写入普胜、小金、大金、黄金九或犯规事件。服务端固化类型、底分、倍率、算分方式及每位玩家实际增减分；互补模式下校验对手集合。
- `POST /chase-score/games/:gameId/manual-score-events` — 将指定玩家的当前总分直接调整到目标整数，只写入该玩家的实际差额；事件标记为手动改分，不增加五类类型次数，仍可通过全局回退撤销。
- `POST /chase-score/games/:gameId/undo` — 回退当前球局全局最近一次记分。当前分数由逐人初始分加上历史事件实际增减分汇总，不重算旧事件。
- `POST /chase-score/games/:gameId/timer/start|stop` — 启动或暂停持久比赛计时。
- `POST /chase-score/games/:gameId/finish|reopen` — 结束或重新开启追分球局；完成状态拒绝记分、手动改分、回退和启动计时。

### 德州扑克简易现金桌
- `GET/POST /texas-holdem/games` — 当前用户的牌局列表和创建；支持 2-10 人、初始筹码、小盲、大盲。
- `GET /texas-holdem/games/:gameId` — 创建者读取完整牌局快照、当前手和统计。
- `DELETE /texas-holdem/games/:gameId` — 创建者删除自己已经结束的牌局；等待中或进行中的牌局返回 409，删除通过级联外键清理全部德扑历史数据和邀请链接。
- `POST /texas-holdem/games/:gameId/commands` — 创建者执行开始、继续下一手、结束、逐街提交/复核、Take、补码、借贷和踢人；`back_to_street_decision` 可撤回主动进入的 Take 并返回当前街道选择；`end_game` 会保留最近一次完成 Take，并丢弃当前未完成手。
- `POST /texas-holdem/games/:gameId/invite/rotate` — 创建者轮换邀请令牌。
- 线上对局（schema v16）：创建时传 `playMode: 'online'`（默认 `offline`）、`actionTimeoutSeconds`（15/30/60，默认 30）、`guestCanSit`（默认 true）。线上模式拒绝线下专用命令（逐街提交/复核、Take、手末调整、借贷、补码投票等，409），线下模式拒绝线上专用命令 `act`（fold/check/call/bet/raise/all_in，带 `amount` 为加注到的总额）、`add_bot`/`remove_bot`（创建者，`level` 为 easy/normal/hard）、`request_rebuy` / `respond_rebuy`（`seatId`、`approve`）/ `cancel_rebuy`（只有输光的真人能申请，除申请人外所有在座真人同意才入账，任何人拒绝即作废；无其他真人时直接入账）、`pause_game` / `resume_game`（创建者；暂停时 `advanceOnlineGame` 不推进、`act` 返回 409，继续时把当前行动截止时间与下一手时间顺延暂停时长）和 `update_online_settings`（创建者）。电脑输光后留在座位上（`status = left`、筹码 0，不上桌），此时 `onlineStartBlocker` 返回 `bot_decision`、不发下一手，直到创建者用 `rebuy_bot`（`seatId`，创建者一人决定，补一份初始筹码并计入买入，进行中则下一手上桌）或 `remove_bot` 处理；被要求移走的电脑仍在手末离座。每手结果（摊牌或无人跟注）展示 10 秒；创建者可用 `deal_next_hand` 在展示期间立即开下一手（暂停中、本手未完或有开局障碍时 409）。
- 线上模式没有后台进程：每次 GET 或命令先在事务内调用 `texas-holdem-online.js` 的 `advanceOnlineGame`，按服务器时钟处理超时自动过牌/弃牌、电脑行动（1-2 秒延迟）和结果展示结束后的下一手，有变化才递增 revision。完整牌局状态（含牌堆与所有底牌）只存在 `texas_holdem_online_hands.state_json`，每次推进同步到 `street_entries`、`seats.current_stack`、`hand_players` 和 `take_results`，统计与线下共用。
- 快照的 `online` 字段由 `buildOnlineView` 按观看者（participant_id）生成，底牌裁剪只在 `texas-holdem-engine.js` 的 `buildSeatView` 一处：只返回观看者自己的底牌和摊牌时所有未弃牌者的牌（朋友局约定：打到摊牌全员同时亮牌，不按先后、不盖牌；弃牌者永不公开），不含牌堆。电脑 `texas-holdem-bot.js` 只接收 `{view, level, history, randomInt}`（自己座位的裁剪视图 + 公开行动日志），困难档用蒙特卡洛只对未知牌抽样。`server/test/texas-holdem-online-privacy.test.js` 与 `texas-holdem-bot.test.js` 锁定这些边界。
- 前端线上牌桌在 `client/src/components/texasHoldem/online/`：`TexasOnlineTable` 只消费快照，不新增数据源；座位按 `seatLayout.js` 的等弧长椭圆坐标排布（观看者固定在正下方，ResizeObserver 量牌桌宽高比），下注入池与赢家收筹码用 CSS keyframes（坐标通过 CSS 变量传入），底牌与公共牌用 `texasHoldem/PlayingCard.jsx` 的牌面图（`(点数-3)*4 + 花色` 换算 `client/public/cards/poker/<编号>.webp`）。`utils/texasHoldemHand.js` 只用于底部“当前牌型”提示，比牌以服务端为准。登录端与邀请链接端共用 `useTexasSnapshot`（轮询、页面后台暂停、409 按 `canRetryAfterConflict` 重试一次）。
- 短牌（schema v20）：创建时传 `gameVariant: 'short_deck'`（默认 `holdem`，仅线上，2-6 座）、`ante`、`buttonBlind`（默认 `ante*2`，必须大于前注）；落库复用 `small_blind` 存前注、`big_blind` 存按钮盲，`texas_holdem_games.game_variant` 区分玩法，快照的 `game.game_variant` 与座位视图的 `variant / ante / button_blind_seat_id` 供前端展示。引擎 `startHand({ variant })`：36 张牌，人人 `commitAnte`（只进底池、不算本轮下注），庄位交按钮盲（`current_bet` 与 `min_raise` 都是按钮盲），翻牌前庄位下家先行动；`evaluateFive/evaluateHand/compareEvaluations` 按 `CATEGORY_POWER` 比较（短牌同花 > 葫芦、三条 > 顺子，最小顺子 A-6-7-8-9）。`texas_holdem_actions.action` 的 CHECK 不含新动作：持久化时跳过 `ante`（已作为强制投入记入 `street_entries`），`button_blind` 记为 `big_blind`；完整动作序列仍在 `state_json`。电脑按 `view.variant` 改用短牌起手表、牌堆与比牌。测试见 `texas-holdem-short-deck.test.js` 与 `texas-holdem-short-deck-api.test.js`。
- 测试可用 `texas-holdem-online.js` 的 `setTestHooks({ now, random, deck })` 固定时钟、电脑随机数和牌堆（`server/test/helpers/texas-online-harness.js`）。
- `GET/POST /public/texas-holdem/:inviteToken`、`/join` — 公开读取牌桌（附加 `logged_in`、`logged_in_nickname`、`game_path` 三个只读登录态字段，严守 `participantToken` 隐私隔离）、创建观战身份（已登录用户打开链接不弹窗，前端自动调用 `/join` 且省略 `name`，服务端回退为账号昵称；房主 `game_path` 非空时前端展示“回到房主牌桌”入口）；坐下和站起通过 command 执行。
- `POST /public/texas-holdem/:inviteToken/commands` — 游客使用观战令牌执行 `sit_down`、`stand_up` 和牌桌记录命令；创建者可通过登录命令 `kick_player` 释放座位。
- 所有命令都需要 `expectedRevision`；版本过期返回 409。游客加入返回一次性原始座位令牌，服务端只保存令牌哈希。
- 牌局快照的 `current_hand.positions` 返回当前实际在桌玩家的 `button_seat`、`small_blind_seat`、`big_blind_seat` 和 `under_the_gun_seat`；等待开局时前端按 `game.button_seat` 预览第一手位置。
- `submit_street` 成功后立即保留该玩家的提交状态；任一提交存在时前端展示全员本街明细。`street_decision` 只有创建者可执行，但服务端要求本手所有参与者（包括已弃牌玩家）确认本街。
- 只有创建者主动选择 `street_decision(choice=take)` 后才允许 `back_to_street_decision`；返回会删除未完成 Take 结果、清除当前街的 Take 决定并恢复 `street_review`。自动全下进入 Take 不允许返回。
- `submit_street` 使用 `totalContribution` 记录本街总入池额，包含自动盲注；服务端将其减去 `forced_amount` 后保存为新增投入，旧字段名 `contribution` 仍可传入但同样按总入池口径解析。
- 牌局统计只汇总 `texas_holdem_hands.status = 'completed'` 的手牌；当前手的街道入池、Take、手数和胜局不会实时进入统计，牌桌当前底池和筹码仍从实时快照展示。
- 手末筹码调整不校验玩家筹码总和守恒，只校验所有当前在桌玩家均有非负整数调整值，用于现场兜底修正。

### 掼蛋线上对局（schema v21）
- 登录端：`POST /guandan/online/games`（创建，`turnSeconds: 15|30|60`、`allowGuests`）、`GET /guandan/games`（我创建或登录入座的牌局列表）、`GET /guandan/games/:gameId`（只读详情与逐把记录，非成员 404）、`GET /guandan/online/games/:gameId`（牌桌快照）、`POST /guandan/online/games/:gameId/commands`。
- 邀请端：`GET /public/guandan/online/:inviteToken[?participantToken=]`、`POST /public/guandan/online/:inviteToken/join`、`POST /public/guandan/online/:inviteToken/commands`。
- 命令与状态机：事务 + `revision` 乐观锁（`set_auto` / `pause` / `resume` 免校验 revision）；请求内惰性推进电脑、超时转托管（含进贡/还贡阶段）与开下一把（延时由 `GUANDAN_BOT_DELAY_MS` / `GUANDAN_RESULT_DELAY_MS` 控制）；所有对外及电脑视图统一经 `guandan-online.js` 的 `buildSeatView` 裁剪。
- 测试文件：`server/test/guandan-cards.test.js`、`guandan-rules.test.js`、`guandan-online.test.js`、`guandan-bot.test.js`、`guandan-online-api.test.js`、`guandan-client-parity.test.js`。

### 管理员
- `POST /admin/users` — 创建用户（role 固定 user，用户名校验 3-24 位且大小写不敏感查重，昵称 1-20 字）
- `POST /admin/users/reset-password` — 重置用户密码（用户名自动 `.trim()`、清空全部会话并写 `admin_password_reset` 通知）
- `GET /admin/stats`、`GET /admin/users`、`GET /admin/users/:id` — 全站元数据与单用户聚合统计（覆盖活动、支出、6 个游戏模块、股票账本与有效会话数）
- `DELETE /admin/users/:id/sessions` — 强制下线目标用户全部会话（禁止踢自己，写 `admin.sessions_revoked` 审计与 `admin_sessions_revoked` 通知）
- `PATCH /admin/users/:id/membership` — 限时续期、指定到期、永久会员和取消会员；仅允许目标角色为 user
- `GET/POST /admin/invites`、`POST /admin/invites/:id/revoke` — 全站邀请码查询、创建（支持单次/多次/不限次数、有效期与备注）与撤销
- `PATCH /admin/users/:id/invite-quota` — 调整单个普通用户的自定义邀请总额度（`0-1000`）或设为 `null` 恢复默认规则
- `GET /admin/audit-logs` — 分页查询安全审计日志（支持 `page`、`limit`、`action`、`query`，返回 `{ items, page, limit, total, totalPages }`，时间均为 ISO-8601 UTC）
- 管理员登录后只显示管理界面，不能使用普通记账功能；在“我的安全”Tab 可管理自己的昵称、密码和登录设备

### 用户与好友
- 资料：`GET /me`、`PATCH /me/profile`（昵称 1-20 Unicode 码点，兼容历史超长昵称展示）、`PATCH /me/privacy`。所有用户系统时间字段统一返回标准 ISO-8601 UTC。
- 邀请码注册与个人发码（`server/invite-codes.js`）：公开 `POST /register`（凭有效邀请码自助注册 `role = 'user'` 并自动建 session，若携带旧会话 cookie 则一并注销；事务内原子递增 `used_count`，使用普通用户邀请码注册时自动写入 `friendships` 成为双向好友并通知双方）；登录态 `GET/POST /me/invites`、`POST /me/invites/:id/revoke`（按累计可邀请人数限额：普通默认 3、有效会员默认 10、管理员覆盖优先；不可设不限次数，撤销或过期自动释放未用名额）。
- 安全：`POST /me/password`（改密成功后前端不重发 `/logout`，带提示直跳 `/login`）、`GET /me/sessions`、会话注销接口（`user_agent` 截断至 512 字符）。
- 好友：精确用户名查找、好友列表、申请接受/拒绝/撤回、删除好友；普通用户查/加/拉黑管理员账号以及向拉黑用户发起申请统一返回 404 不泄露状态。
- 拉黑：`GET/POST /blocks`（支持直接拉黑非好友/陌生人）、`DELETE /blocks/:userId`。
- 通知：列表（支持 `unreadOnly` 与 `cursor` 分页、前端按类型点击标已读并直达目标设置页）、未读数、单条已读和全部已读。

### 股票仓位成本分析

- `GET /stock-cost/books`、`GET /stock-cost/books/:bookId`、`GET /stock-cost/positions/:positionId` 只要求登录并校验 owner，会员到期后保持只读。
- `POST/PATCH/DELETE /stock-cost/*` 写接口追加 `createRequireActiveMember('stock_position_cost')`；失效时返回 403、`membership_required` 和 feature code。
- 仓位固定数量，交易严格买卖交替；分仓、合仓、平仓和撤销使用数据库事务。所有数量、价格、净成本和利润率由 `decimal.js` 计算并以十进制字符串传输。
- 模块只处理手工成本账本，不调用行情、OpenD 或真实/模拟交易接口。

## 数据库 schema 要点
- 连接设置（`server/db.js`）：`foreign_keys = ON`、`journal_mode = WAL`、`busy_timeout = 5000`、`synchronous = NORMAL`。WAL 下最新数据可能还在 `accounting.db-wal` 里，**不要只复制 `.db` 文件来备份或迁移**：用 SQLite backup API（`sqlite3 .backup`、Python `Connection.backup`），或先停后端再运行 `node scripts/migrate-db.js --db <path> --checkpoint`。`migrate-db.js` 的 `--status`、`--dry-run` 和自动备份都基于一致性快照，可在 `:ro` 挂载和后端运行中使用。
- 后端收到 SIGTERM/SIGINT 会停止接收请求并关闭数据库（最多等待 5 秒），`docker compose stop` 不再需要等 10 秒强杀。
- 慢请求日志：耗时 ≥ `SCOREHUB_SLOW_REQUEST_MS`（默认 500）的请求输出一行 `{"type":"slow_request",...}`，只记录路由模板，不记录含令牌的原始 URL；用 `docker compose logs server | grep slow_request` 查看。
- `users(username UNIQUE, password, role, nickname, privacy, login timestamps)`
- `user_memberships(user_id PRIMARY KEY, kind, started_at, expires_at, revoked_at, updated_by_user_id)` 保存当前会员周期；schema v13 增加。会员有效状态按读取时间实时计算，schema v14 起用于股票成本写接口鉴权。
- `stock_cost_books / stock_cost_positions / stock_cost_trades / stock_cost_operations / stock_cost_lineage` 保存股票标的、固定仓位、买卖账本、分合仓操作和分支血缘；schema v14 增加。股票数据按 owner 隔离，来源分支转换后只读，成本与利润率基数在结构操作中守恒。
- `sessions` 保存随机 token 的 SHA-256 哈希，Cookie 不再存用户 ID。
- `friend_requests / friendships / user_blocks / notifications / audit_logs`。
- `activities / persons / expenses`（外键级联）
- `configs / config_persons`（模板）
- `share_links(activity_id, token UNIQUE, expires_at, created_at)`
- `big_two_games / big_two_players / big_two_rounds / big_two_round_results / big_two_summary_shares` 保存牌局、玩家、逐把输入和公开战绩令牌；schema v2 通过显式 migration 升级。
- `dou_dizhu_games / dou_dizhu_players / dou_dizhu_rounds / dou_dizhu_round_bombs` 保存三人斗地主的固定规则、初始积分、逐把地主/胜方/春天，以及每位玩家的炸弹和额外翻倍次数；后端纯计算模块派生公共单价、每名农民独立结算单价、分数变动和累计排行。schema v7 建立模块，schema v15 增加玩家单独额外翻倍。schema v17 增加线上对局：`dou_dizhu_games` 增加 `play_mode`（offline/online）、`revision` 和 `online_*` 设置列（含暂停用的 `online_paused_at_ms`、`online_paused_by`），`dou_dizhu_players` 增加 `user_id`、游客令牌哈希、电脑档位、托管和准备状态；新表 `dou_dizhu_online_invites`（邀请令牌哈希）与 `dou_dizhu_online_hands`（每把一行，`state_json` 保存完整单把状态，含所有手牌，只在服务端读取）。
- `chinese_eight_ball_games / chinese_eight_ball_score_events` 保存中式八球球局配置、状态、持久计时和逐次得分；事件固化实际加分，服务端聚合双方积分与普胜/炸清/接清次数。schema v10 为可回退的手动减分调整增加快照，schema v12 增加比赛计时。
- `chase_score_games / chase_score_players / chase_score_events / chase_score_event_results` 保存 2/3 人追分配置、生命周期、持久计时、逐人初始分、事件快照和实际增减分；`is_manual` 标记直接改分账本项，汇总时不增加五类类型次数，schema v9、v11、v12 通过显式 migration 升级。
- `texas_holdem_games / texas_holdem_participants / texas_holdem_seats / texas_holdem_invites / texas_holdem_hands / texas_holdem_hand_players / texas_holdem_street_entries / texas_holdem_take_results / texas_holdem_stack_adjustments / texas_holdem_loans / texas_holdem_loan_confirmations / texas_holdem_bankroll_votes / texas_holdem_events` 保存现金桌配置、参与者观战身份、座位、四街投入、Take、手末筹码复核、借贷确认和协作事件；schema v6 通过显式 migration 升级。
- schema v18 为锄大D增加线上对局：`big_two_games.play_mode / revision / online_turn_seconds / online_allow_guests / online_status / online_paused_at_ms / online_paused_by`、`big_two_players.user_id / participant_token_hash / is_bot / bot_level / auto_play / ready / last_seen_ms`，新表 `big_two_online_invites`（邀请令牌哈希）与 `big_two_online_hands`（每把完整状态，仅服务端读取）。v17 由线上斗地主占用，两者需按版本顺序合并；旧牌局默认 `offline`，行为不变。
- schema v16 为德扑增加线上对局：`texas_holdem_games.play_mode / action_timeout_seconds / guest_can_sit / online_next_hand_at`、`texas_holdem_participants.is_bot / bot_level`、`texas_holdem_games.online_paused_at`、`texas_holdem_seats.timeout_streak / rebuy_requested_at`，新表 `texas_holdem_rebuy_approvals`（补码同意记录，`UNIQUE(seat_id, voter_participant_id)`）、`texas_holdem_online_hands`（每手完整引擎状态，仅服务端读取）与 `texas_holdem_actions`（行动日志，`UNIQUE(hand_id, seq)`，超时/暂离自动行动记 `auto_reason`）。旧牌局默认 `offline`，行为不变。
- schema v20 为短牌德州新增 `texas_holdem_games.game_variant`（`holdem` / `short_deck`，默认 `holdem`）。
- schema v21（`guandan_online_play`）新增掼蛋线上对局 5 张表：`guandan_games`、`guandan_players`、`guandan_online_invites`（邀请令牌哈希）、`guandan_online_hands`（完整单把状态，仅服务端读取）、`guandan_hand_records`（每把名次、升级、级数与抗贡记录）。
- schema v23（`guandan_score`）新增掼蛋线下记分 9 张 `guandan_score_*` 表（房间、座位、局、每局座位、逐把名次、提案、确认、审计、认领申请），不改线上掼蛋表；级数、打 A 失败次数和胜负由 `server/guandan-score-rules.js` 从第一把重放得出。接口见 `future/guandan-offline-score/plan/PLAN.md`「接口」一节。
- schema v19 为邀请码注册新增 `users.invite_quota_override` 列及 `invite_codes`、`invite_code_uses` 表（`used_by_user_id UNIQUE`），记录邀请码次数上限、已用次数、有效期、撤销状态与核销归属。

## 前端要点
- 普通用户登录后进入 Dashboard，再进入具体子功能；受保护路由会在登录后恢复原目标 URL。
- `/auth/status` 与 `/me` 返回统一 `membership` 快照；用户头像、账号菜单和个人资料显示会员身份，管理员详情负责手动调整。股票成本写入由会员中间件限制，其余现有业务路由不区分会员。
- 德扑创建者牌桌页提供返回 `/games/texas-holdem` 的入口；返回只改变前端路由，不发送结束牌局命令。
- 活动算账采用列表页与详情页两级路由，不使用常驻侧边栏；详情页通过 `useParams()` 获取活动 ID。
- 管理员模式：强制进入 Admin 页，不显示普通工作台。
- 公共分享页：`/?share=<token>`，无顶部菜单/退出按钮，支持滚动。
- 单笔支出直接提交；多笔支出弹窗选择合并/分笔。
- 密码输入：登录与管理员页均支持显示/隐藏密码。

## 安全机制
- 来源白名单（`server/security.js`）：CORS 只对白名单来源返回跨域头；非 GET/HEAD/OPTIONS 请求若带 `Origin` 且既不在白名单也不同源（与 `Host` 一致；`Host` 不带端口时只比主机名），直接 403 `请求来源不受信任`。无 `Origin` 的请求放行。
- 白名单默认值：生产 `https://www.flowbyte.page`；其他环境为 `http://127.0.0.1` 与 `http://localhost` 的 5173-5179。可用环境变量 `SCOREHUB_ALLOWED_ORIGINS`（逗号分隔）覆盖。新增前端端口或域名时同步修改。
- 登录对不存在的用户名也做一次 bcrypt 比较，响应耗时与密码错误一致。
- 生产 Nginx（`release-sh/nginx/flowbyte.page.conf`）：`/api/login`、`/api/register` 与 `/api/me/password` 按 IP 每分钟 10 次、突发 10 次限流，超限返回 JSON 429，登录/注册页显示“尝试过于频繁，请稍后再试”；主站统一加 HSTS、`X-Content-Type-Options`、`X-Frame-Options: DENY`、`Referrer-Policy` 和最小 CSP（`frame-ancestors`/`object-src`/`base-uri`）。带 `add_header` 的 location 不继承 server 级头，新增此类 location 时要重复这些安全头。
- 尚未启用完整 `script-src`/`style-src` CSP（MUI 内联样式需逐项验证）。

## 开发提示
- 角色/权限依赖 `auth/status`；确保前端请求带 `withCredentials`.
- 分享链接不会自动废弃旧 token，如需强制单链可在 `/activities/:id/share` 插入前先删除旧记录。
- 德扑邀请链接是单个可轮换令牌；牌局结束后仍可访问，但只读。德扑金额统一使用非负整数虚拟筹码，不做人民币换算。
- 牌局进入 `settled` 后座位操作锁定；前端隐藏站起/坐下/踢出入口，后端相关 command 统一返回 `409`。
- 德扑四街输入代表实际入池额，未跟注退回需在录入前扣除；系统根据累计投入层级计算主池和边池，Take 页面按每人总额输入并由服务端验证池级资格。
- 德扑底池资格展示使用座位索引标签（例如“座位 3、座位 4”），不直接暴露内部 seat id。
- 德扑按钮轮转（线上、线下共用 `texas-holdem.js`）：`getNextButtonSeat` 从原按钮座位顺时针找下一个在座玩家，原按钮玩家已离座也不会跳回最小座位号；`resolveButtonSeat` 在开新一手时把已空的预定按钮座位顺延到下一位。最少 2 人开局，单挑时按钮兼小盲。
- 德扑 `buildPots` 合并相邻且资格相同的分层：弃牌玩家投入较少不会产生边池，只有资格不同（有人全下）时才拆出边池；`pot_index` 按合并后顺序从 0 编号。
- 德扑每条街需要提交/确认的玩家是“本街有记录”的玩家（本街开始时仍在手中）；本街弃牌者仍需确认，之前街道已弃牌者不再参与。
- 德扑指南：`client/src/components/texasHoldem/TexasHoldemGuide.jsx`，“怎么玩”弹窗与指南共用 `texasHoldemConcepts.js`。插图由 `client/scripts/capture-texas-holdem-guide.cjs` 生成：脚本在系统临时目录新建 SQLite 库、进程内启动真实后端、在 5180 端口启动 Vite，通过真实命令打完几手后用 Playwright（390px）截图到 `client/public/guide/texas-holdem/`，不读写开发库/生产库。脚本最后再开一张线上桌（固定牌堆，时钟和电脑决策保持真实）截 `online-*.jpg`；临时后端用 `SCOREHUB_ALLOWED_ORIGINS` 放行 5180。线上牌桌组件为 `client/src/components/TexasHoldemOnlineTable.jsx`，说明弹窗为 `texasHoldem/TexasHoldemOnlineHelpDialog.jsx`。指南与锄大D、斗地主、掼蛋统一分为「游戏规则」「线下记分」「线上对局」「常见问题」四个标签（列表页 `?guide=online` 直接打开线上标签）；玩法的名称、颜色、图标统一来自 `texasHoldem/texasModes.js`，列表卡片和两种牌桌标题用 `TexasModeBadge`。牌面组件 `texasHoldem/PlayingCard.jsx` 由线上牌桌和指南“规则简介”共用；规则简介沿用“【小标题】+ 术语（一句解释）+ 下方小图 + 因此……”的写法。UI 改动后运行 `NODE_PATH=<含 playwright-core 的 node_modules> node client/scripts/capture-texas-holdem-guide.cjs` 重新生成。
- 更新依赖或构建时请使用 Node 20+，避免 better-sqlite3 引擎警告。
- 正式数据库迁移必须由统一发布脚本显式执行，不得依赖应用启动自动升级，也不得用开发数据库覆盖生产数据库。
