# 验收契约：用户设置体验修复（user-settings-polish）

- **对应计划**：[`future/user-settings-polish/plan/PLAN.md`](../plan/PLAN.md)（调研报告第 1–9 条）
- **负责**：独立测试/协调节点（按 `docs/AI-COLLABORATION.md`，不得由实现者自己验收自己的子任务）
- **Schema 版本要求**：保持 **v21** 不变，严禁任何数据库表结构改动
- **状态**：契约与脚本草稿已就绪，待前后端实现合入本分支后执行

---

## 一、交付文件说明

| 文件 | 用途 | 是否写开发库/生产库 |
|---|---|---|
| `ACCEPTANCE.md` | 验收总表（`AC-01` ~ `AC-18`）、前后端执行手册与通过标准 | 否 |
| `api-acceptance.cjs` | 后端全自动黑盒验收脚本（Node.js 临时隔离 SQLite 库 + 进程内启动 `server/app.js` 随机端口，覆盖 `AC-01` ~ `AC-07`） | **否**（独立临时目录，结束后自动销毁） |
| `curl-acceptance.sh` | 针对本分支 `--own-backend` 运行中开发容器（如 `http://127.0.0.1:3003`）的 curl 黑盒冒烟脚本（内置拒绝生产 `3001`/`flowbyte.*` 护栏，凭据走环境变量） | 仅针对 worktree 独立副本库，测试结束后自动还原/清理 |

---

## 二、执行方式

### 1. 后端隔离全自动验收（推荐首选，零污染、无需外部密码）

因宿主机 Node 与 `better-sqlite3` 可能 ABI 不一致，优先在本分支 `--own-backend` 启动的 Node 20 容器内运行（或宿主机 ABI 匹配时直接跑）：

```bash
# 方式 A：宿主机（Node 20 且 better-sqlite3 ABI 匹配）
node future/user-settings-polish/acceptance/api-acceptance.cjs

# 方式 B：在独立开发容器内执行（将 <worktree> 挂载为代码目录或使用 docker run node:20）
cd /root/code/Activities-user-settings
node future/user-settings-polish/acceptance/api-acceptance.cjs
```

### 2. 针对运行中 `--own-backend` 容器的 curl 验收

> 禁止在脚本、命令行历史提交或文档中写出测试密码；禁止指向 `:3001` 或公网生产域名。

```bash
BASE_URL=http://127.0.0.1:3003 \
ADMIN_USER=<管理员账号> ADMIN_PASS=<密码> \
USER_A=simtest PASS_A=<密码> \
bash future/user-settings-polish/acceptance/curl-acceptance.sh
```

### 3. 全量单元测试与德扑隐私专项回归（必须全绿）

```bash
cd /root/code/Activities-user-settings/server
node -c app.js && node -c auth.js && node -c user-system.js && node -c invite-codes.js && node -c texas-holdem-routes.js
npm test
```

### 4. 前端构建、Lint 与 Playwright 验收

```bash
cd /root/code/Activities-user-settings/client
npm run lint && npm run build
```

Playwright 验收使用 worktree 专属端口（运行 `bash dev-sh/dev-ports.sh` 核对，严禁占用 master 5173），分别覆盖：
- **手机竖屏 WebKit（模拟 iOS Safari）**：`390×844` / `390×664`（重点核查第 1 条零 `Invalid Date`、第 8 条隐私模式容错与全页无横向溢出）
- **手机竖屏 Chromium**：`390×844`（核查按钮可点击性、3 按钮行防遮挡、控制台零 error）
- **桌面端 Chromium**：`1280×800`（核查表格列、管理员后台弹窗、审计筛选与分页）

---

## 三、后端验收总表（AC-01 ~ AC-09）

| 编号 | 对应条目 | 验证方式 | 验收要求与通过标准 |
|---|---|---|---|
| **AC-01** | 第 1 条（后端） | `api-acceptance.cjs` + `curl-acceptance.sh` | `GET /me`、`GET /me/sessions`、`GET /friends`、`GET /friend-requests`、`GET /blocks`、`GET /notifications`、`GET /admin/users`、`GET /admin/users/:id`、`GET /admin/audit-logs` 返回的所有非空时间字段均严格匹配 ISO-8601 UTC 格式（`/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/`），绝不出现 `YYYY-MM-DD HH:MM:SS` 裸串；`auth.js:getAuthenticatedSession` 面对 SQLite 无 `Z` 的 `last_seen_at` 仅在真实超时 5 分钟后才写更新。 |
| **AC-02** | 第 4 条（后端） | `api-acceptance.cjs` + `curl-acceptance.sh` | ① 发送 1200 字符 `User-Agent` 登录，落库与 `/me/sessions` 返回长度均 ≤512；② 携有效旧 session Cookie 再次 `POST /login`（切换账号或同号重登），旧 session 被立即删除且旧 Cookie 调 `/auth/status` 返回 `authenticated: false`；③ `POST /me/password` 传入 `{ currentPassword: { bad: 1 }, ... }` 或数字/数组返回 `400` 而非 `500`。 |
| **AC-03** | 第 5 条（全部） | `api-acceptance.cjs` + `curl-acceptance.sh` | ① `POST /admin/users` 传非法用户名（`ab`、含空格/中文/符号）返回 `400`，传已有账号不同大小写（如 `ALICE`）返回 `409`；② `POST /admin/users/reset-password` 传 `" alice "`（带首尾空格）成功重置、清空全端会话并写入 `type = "admin_password_reset"` 通知；③ A 拉黑 B 后，B 调 `GET /users/lookup?username=A` 与 `POST /friend-requests { username: "A" }` **均**返回 `404` 且 `error === "未找到用户"`，与不存在用户响应完全一致；④ 普通用户查/申请/拉黑管理员账号全部返回 `404 未找到用户`，管理员调用社交写接口返回 `403`。 |
| **AC-04** | 第 7 条（后端统计） | `api-acceptance.cjs` + `curl-acceptance.sh` | 创建各模块测试数据后：`GET /admin/stats` 除原有 14 项外，正确返回 `bigTwoGames`、`douDizhuGames`、`texasHoldemGames`、`guandanGames`、`chineseEightBallGames`、`chaseScoreGames`、`stockCostBooks`、`activeSessions` 且数值与库内一致；`GET /admin/users/:id` 正确返回该用户 7 项 `*_count` 数值。 |
| **AC-05** | 第 7 条（强制下线） | `api-acceptance.cjs` + `curl-acceptance.sh` | `DELETE /admin/users/:id/sessions`：匿名 `401`、普通用户 `403`、非法 ID `400`、不存在用户 `404`、目标为管理员自己 `400`；目标为持有 2 台设备会话的普通用户时返回 `200 { success: true, revoked: 2 }`，两台设备旧 Cookie 均立即 `401`，写入 `audit_logs`（`action = "admin.sessions_revoked", metadata.revoked = 2`）与 `notifications`（`type = "admin_sessions_revoked"`）。 |
| **AC-06** | 第 7 条（审计日志） | `api-acceptance.cjs` + `curl-acceptance.sh` | `GET /admin/audit-logs` 返回 `{ items, page, limit, total, totalPages }`；传 `page=2&limit=2` 正确分页无重复；传 `action=admin.sessions_revoked` 只返回该类事件；传 `query=alice` 只返回操作人或目标匹配 `alice` 的记录；每条 `created_at` 为标准 ISO UTC、`metadata` 为解析后的对象或 `null`。 |
| **AC-07** | 第 9 条（德扑登录态 & 昵称上限） | `api-acceptance.cjs` + `curl-acceptance.sh` | ① 匿名 `GET /public/texas-holdem/:token` 返回 `logged_in: false, logged_in_nickname: null, game_path: null`；② 已登录非房主访问返回 `logged_in: true, logged_in_nickname: "<昵称>", game_path: null`，调用 `POST /public/texas-holdem/:token/join` 传 `{}`（省去 `name`）自动以账号昵称入桌（`201`），未登录传 `{}` 仍返回 `400`；③ 房主本人带登录 Cookie 访问公开 GET 返回 `logged_in: true, game_path: "/games/texas-holdem/..."`，且**不泄露**底牌或绕过 `participantToken`；④ 昵称上限（按默认 20 Unicode 码点）：20 个汉字或 20 个 Emoji 保存成功，21 个拒绝 `400`；库中预置的 28 字历史昵称仍可正常登录、访问 `/me`，建德扑局时自动截断至 20 字不报错。 |
| **AC-08** | 第 9 条强回归 & 全量单测 | `cd server && npm test` | `npm test` 全量零失败、零新增跳过；重点核对 `texas-holdem-api.test.js`、`texas-holdem-online-api.test.js`、`texas-holdem-online-privacy.test.js`、`texas-holdem-bot.test.js`、`texas-holdem-short-deck-api.test.js`、`user-system.test.js`、`invite-codes.test.js`、`card-game-guides-and-scroll.test.js` 全部通过。 |
| **AC-09** | 工程与红线检查 | 静态检查 + 构建 | `git diff master -- server/schema.sql server/migrations/` 为空（零 schema 变更）；`server/server.Dockerfile` 无需新增或与源文件一致；`node -c` 全部改动后端文件通过；`cd client && npm run lint && npm run build` 零错误；`grep -rn "100vh"` 检查改动前端文件无新增裸 `100vh`；全分支 diff 无测试账号密码。 |

---

## 四、前端验收总表（AC-11 ~ AC-18，手机 390px + 桌面 1280×800）

| 编号 | 对应条目 | 检查视口 / 浏览器 | 验收步骤与通过标准 |
|---|---|---|---|
| **AC-11** | 第 1 条（前端时间） | WebKit `390×844`（模拟 iOS Safari）+ Chromium `1280×800` | 依次打开 `/settings/security`、`/notifications`、`/admin`（概览审计列表、用户查询表、打开用户详情弹窗）。页面文本不得出现 `Invalid Date`、`NaN` 或裸 `YYYY-MM-DD HH:MM:SS` UTC 字符串；展示时间与本地时区一致（UTC+8 下与实际操作时间偏差 ≤1 分钟）。 |
| **AC-12** | 第 2 条（登录/改密/清理） | Chromium `390×844` + `1280×800` | ① `/login` 与 `/register` DOM 含 `<form>` 元素，提交按钮为 `type="submit"`，在用户名框按 Enter 能触发表单提交；② 通过 Playwright 路由拦截模拟 `/login` 返回 `503`、`429`、`401` 与 `abort()`（断网），分别显示「服务维护中…」「尝试过于频繁…」「用户名或密码错误」「无法连接服务器…」，不再全报密码错误；③ 登录后在 `/settings/security` 修改密码成功，自动跳转 `/login` 且顶部展示绿色成功 `Alert`（包含「密码已修改」提示），且 Network 面板**无** `POST /logout` 请求；④ 匿名打开 `/?doudizhu=dummy`、`/?bigtwo=dummy`、`/?guandan=dummy` 时 Network 面板不发 `GET /auth/status`；⑤ 代码检索无 `api.checkAuth`、无 `Login.jsx` 中裸 `axios` 与 `console.log("登录成功")`。 |
| **AC-13** | 第 3 条（设置导航与拉黑） | Chromium `390×844` + `1280×800` | ① 进入 `/settings/profile`、`/settings/friends`、`/settings/invites`、`/settings/security` 与 `/notifications`，顶栏左侧均可见返回首页 Home 图标，点击直达 `/`；②「个人资料」Tab 不再出现「好友隐私」，「好友与隐私」Tab 顶部出现「允许好友申请」开关，切换后刷新保持；③ 收到陌生人好友申请时，「收到」列表行有接受/拒绝/拉黑三个按钮，390px 屏下无横向溢出、长昵称不与按钮重叠；点拉黑弹确认框、确认后移入「已拉黑」；④ 查找结果卡片和「已拉黑」Tab 的输入框均能直接拉黑非好友。 |
| **AC-14** | 第 4 条（账号安全） | WebKit `390×844` + Chromium `1280×800` | ① 登录设备列表首行显示易读摘要（如 `iPhone · Safari` / `Mac · Chrome`），带「当前设备」Chip，显示「最近活动 / 登录时间 / 到期时间」；原始 UA 默认折叠，390px 屏不刷屏、无横向滚动，点展开可看完整 UA 且自动换行；② 仅 1 台有效设备时「退出其他设备」处于禁用态；多台设备时点击先弹二次确认弹窗，确认后显示成功提示并刷新为 1 台；③ 点注销单台设备（含当前设备）弹二次确认弹窗；注销当前设备后带提示跳 `/login` 且无多余 `/logout`；④ 改密 3 个输入框均有密码显隐开关与 `autoComplete`，两次新密码不同实时标红报错并禁用提交按钮。 |
| **AC-15** | 第 6 条（通知中心） | Chromium `390×844` + `1280×800` | ① 顶部可切换「全部 / 未读」，切到「未读」仅展示未读项；② 点击 `friend_request` 通知自动标已读并跳转 `/settings/friends?tab=incoming`（且「收到」子 Tab 处于激活态）；点击邀请码通知跳 `/settings/invites`、会员通知跳 `/settings/profile`、安全通知跳 `/settings/security`；已读通知再次点击仍可跳转；③ 造 >30 条通知时首屏展示 30 条并出现「加载更多」，点击追加剩余条且无重复；④ 拦截 `/notifications` 返回 500 时页面显示错误 `Alert` 且不卡在骨架/转圈态；⑤ 页面底部展示 `<SiteFooter />`。 |
| **AC-16** | 第 7 条（管理员控制台） | Chromium `390×844` + `1280×800` | ① `/admin` 顶栏可见第 6 个 Tab「我的安全」，可修改管理员昵称（顶栏立刻更新）、验证当前密码改密、查看并管理自己登录设备；② 「概览」展示全模块游戏与股票账本统计卡片；③ 「用户查询」搜索框按 Enter 触发查询、角色列显示中文「普通账号 / 管理员」、邀请码页已注册 Chip 显示 `昵称 (@用户名)`；④ 打开用户详情弹窗可见 7 项游戏/股票计数、时间为本地格式化、有「强制下线」（带确认，0 会话时禁用）与「去重置密码」（点击切到重置密码 Tab 并自动预填该用户名）；⑤ 「重置密码」点提交先弹二次确认弹窗（含目标用户名）；⑥ 安全审计区支持按动作筛选、按关键字搜索、翻页，并可读展示 `metadata` 摘要。 |
| **AC-17** | 第 8 条（偏好与隐私模式） | WebKit `390×844` + Chromium `1280×844` | ① 注入脚本令 `window.localStorage.getItem`/`setItem`/`removeItem` 均抛 `DOMException("SecurityError")`，依次打开德州扑克、活动算账、锄大D、斗地主、掼蛋、中式八球、追分 7 个首页，零控制台报错、页面正常渲染且手动开关指南不崩；② 正常模式下预设 `scorehub:texas-holdem:guide-open = "0"` 后打开 `/games/texas-holdem`，指南保持收起，再点击展开后写入标准 key `scorehub.texasHoldem.guideCollapsed = "0"`；③ 掼蛋已有牌局且未设置偏好时指南默认收起；④ 掼蛋线上桌关闭记牌器后刷新页面仍保持隐藏；⑤ 锄大D线上桌切至「按花色」排序后刷新页面仍保持「按花色」。 |
| **AC-18** | 第 9 条（德扑登录态/昵称与指南） | Chromium `390×844` + `1280×800` | ① 已登录普通用户打开 `/?texas=<token>`，加入弹窗自动预填账号昵称且不输入任何字点确认即可进入观战并正常坐下；② 房主本人打开 `/?texas=<token>`，弹窗顶部可见「回到房主牌桌」直达按钮；③ 匿名无痕窗口打开 `/?texas=<token>`，仍需手填昵称进入观战；④ `/settings/profile` 昵称框输入 20 个 Emoji（如 `😀`×20）计数显示 `20/20` 且可保存，输入 21 个 Emoji 标红提示超限并禁用保存；⑤ `TexasHoldemGuide.jsx` 文案与 `client/public/guide/texas-holdem/*.jpg` 已同步刷新，`docs/USER.md` / `docs/DEVELOPER.md` / `README.md` 已更新且无过时描述。 |
