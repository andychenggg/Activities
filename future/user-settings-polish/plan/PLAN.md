# 用户设置体验修复（user-settings-polish）实施计划

- **负责**：计划与验收契约 —— 规划节点；后端实现 —— **Neon high**；前端实现与指南同步 —— **Neon xhigh**；独立黑盒验收 —— 协调/测试节点（按 `docs/AI-COLLABORATION.md` 不测自己实现的子任务）
- **本阶段工作区**：`/root/code/Activities-user-settings`（分支 `feat/user-settings-polish`，由本地 `master` `5b1e3be` 切出）
- **任务档位**：`feature`（跨用户系统、管理员控制台、本机偏好工具与德扑公开入口的小迭代；**零 schema 变更**）
- **schema 版本**：**保持 v21 不变，不新增、不登记新 schema 版本号**（v22 已被 `feat/mahjong-score` 预占，v23 已被 `feat/guandan-score-backend` 登记；本计划第 1–9 条经核查 `server/schema.sql` 均无需改表）
- **协作方式**：按 `docs/AI-COLLABORATION.md` 现行协作规则；前后端双线可并行实施，共享接口契约以本文第 4 节为准，验收契约与可执行脚本见 `future/user-settings-polish/acceptance/`
- **计划改动的主要文件**：
  - 计划与验收文档：`future/user-settings-polish/plan/PLAN.md`、`future/user-settings-polish/acceptance/ACCEPTANCE.md`、`future/user-settings-polish/acceptance/api-acceptance.cjs`、`future/user-settings-polish/acceptance/curl-acceptance.sh`
  - 后端线（Neon high，不新增后端源文件，无需改动 `server/server.Dockerfile`、`server/schema.sql`、`server/migrations/index.js`）：`server/auth.js`、`server/user-system.js`、`server/app.js`、`server/invite-codes.js`（仅复用校验/报错文案对齐）、`server/texas-holdem-routes.js`；测试文件：`server/test/user-system.test.js`、`server/test/invite-codes.test.js`、`server/test/texas-holdem-online-api.test.js`、`server/test/texas-holdem-online-privacy.test.js`
  - 前端线（Neon xhigh）：
    - 新增工具与公共组件：`client/src/utils/dateTime.js`、`client/src/utils/userAgent.js`、`client/src/utils/tablePref.js`、`client/src/components/AccountSecurityPanel.jsx`
    - 页面与入口改动：`client/src/api/api.js`、`client/src/App.jsx`、`client/src/pages/Login.jsx`、`client/src/pages/Settings.jsx`、`client/src/pages/Notifications.jsx`、`client/src/pages/Admin.jsx`、`client/src/pages/TexasHoldemPublic.jsx`、`client/src/utils/guidePref.js`、`client/src/utils/membership.js`、`client/src/utils/invites.js`
    - 第 8 条最小化接入：`client/src/pages/AccountingHome.jsx`、`client/src/pages/BigTwoHome.jsx`、`client/src/pages/DouDizhuHome.jsx`、`client/src/pages/GuandanHome.jsx`、`client/src/pages/TexasHoldemHome.jsx`、`client/src/components/douDizhu/online/DouDizhuOnlineTable.jsx`、`client/src/components/bigTwo/online/BigTwoOnlineTable.jsx`、`client/src/components/guandan/online/GuandanOnlineTable.jsx`
    - 指南、截图与文档：`client/src/components/texasHoldem/TexasHoldemGuide.jsx`、`client/public/guide/texas-holdem/*.jpg`（重跑 `client/scripts/capture-texas-holdem-guide.cjs`）、`docs/USER.md`、`docs/DEVELOPER.md`、`README.md`
- **状态**：计划与验收契约已完成，待主人确认待定问题后进入前后端并行实施
- **最后更新**：2026-12-16

---

## 1. 目标与非目标

### 目标（严格对应只读调研报告 `/tmp/user-settings-research.md` 第 1–9 条）

1. **修复真实线上时间展示 Bug（第 1 条）**：消除 iOS Safari 在登录设备、通知中心、管理员列表/详情与安全审计页显示 `Invalid Date` 以及桌面端 UTC+8 偏移 8 小时的问题；修复服务端会话 `last_seen_at` 非 UTC 宿主机解析偏差。
2. **修复认证与改密体验、清理死代码（第 2 条）**：登录/注册表单改为标准 `<form>`、按 HTTP 状态码和断网区分报错、改密/注销当前设备后带绿色成功提示直跳登录页且不重复发 `/logout`，清理 `api.checkAuth`、`Login.jsx` 裸 `axios`/调试日志及 `App.jsx` 短路 `/auth/status` 遗漏。
3. **理顺「用户设置」导航与隐私信息架构（第 3 条）**：`/settings/*` 与 `/notifications` 补回顶栏返回首页图标；「允许好友申请」归位到「好友与隐私」Tab；支持直接拉黑非好友/陌生人（收到申请、查找结果、已拉黑列表直接输入用户名）。
4. **重做「账号安全」可读性与防呆（第 4 条）**：设备列表解析友好设备/浏览器摘要（可展开原始 UA）并展示登录/到期时间；补齐退出其他设备与注销设备的二次确认、禁用态与反馈；改密表单补显隐切换、`autoComplete` 与一致性即时校验；后端补 `user_agent` 512 字符截断、登录清理同浏览器旧会话、`currentPassword` 类型校验防 500。
5. **收口后端用户校验与隐私边界（第 5 条）**：统一管理员建号与邀请注册的用户名规则及大小写不敏感查重；管理员重置密码对用户名 `.trim()` 并发送站内通知；`POST /friend-requests` 消除拉黑状态探测；彻底屏蔽普通用户查询/加好友/拉黑管理员账号。
6. **升级「通知中心」（第 6 条）**：按通知类型点击标已读并直达目标设置页；接入后端已有的 `unreadOnly` 与 `cursor` 实现「全部 / 未读」筛选与「加载更多」分页；补齐错误处理与 `<SiteFooter />`。
7. **补齐管理员个人安全与运营短板（第 7 条）**：管理员后台新增「我的安全」Tab（改自己昵称/改密/管自己设备）；全站概览与单用户详情补齐 6 个游戏模块与股票账本统计；用户详情新增「强制下线」接口与按钮、新增「去重置密码」快捷带入；审计日志支持分页、按动作/关键字筛选与 `metadata` 详情摘要；修正搜索回车、角色列中文化、使用者 Chip 一致性与重置密码二次确认。
8. **统一本机偏好存储并补齐牌桌偏好持久化（第 8 条）**：7 个首页的新手指南折叠偏好全部统一到带 `try/catch` 的 `guidePref.js`（兼容读取德扑旧 key，修复 Safari 隐私模式抛错与掼蛋默认展开逻辑）；新增 `tablePref.js` 持久化掼蛋记牌器开关与锄大D排牌方式。
9. **德扑公开邀请链接对齐登录态 & 全站昵称长度收口（第 9 条）**：`GET/POST /public/texas-holdem/:inviteToken` 识别登录态并返回账号昵称（严守底牌与权限隐私边界），已登录用户免手填一键进入观战（房主可一键回到管理牌桌）；统一全站昵称长度规范并修复 `Settings.jsx` UTF-16 与码点计数不一致。

### 非目标（本轮明确不做）

- **不做 schema 变更**：不触碰 `server/schema.sql` 与 `server/migrations/index.js`，不占用 v22/v23/v24。
- **不包含调研报告第 10–12 条**：账号级云端偏好同步与预设头像（v24+）、好友系统与建局/算账联动、个人数据 JSON 导出、账号停用与自助注销均不在本轮范围内。
- **不包含调研报告第五节明确排除项**：不开放无邀请码注册、不做图片头像上传、不做全站深色模式、不做 i18n、不做复杂密码策略与错误次数锁定、不在数据库明文存线上牌桌邀请令牌、不做空壳音效/震动开关。
- **不改 `Dashboard.jsx` 与无关游戏引擎**：不顺手重构 `Dashboard.jsx`（避开麻将与掼蛋线下分支冲突），不触碰任何牌局发牌/出牌/AI 引擎逻辑。

---

## 2. 已确认信息与前置事实

经直接核对当前 `master`（`5b1e3be`，schema v21）源码确认：

1. **数据库约束核实（零 migration 依据）**：
   - `notifications.type`（`server/schema.sql:749`）与 `audit_logs.action`（`server/schema.sql:763`）均为普通 `TEXT NOT NULL`，**无 `CHECK` 约束**，可直接写入新增事件类型 `admin_password_reset`、`admin_sessions_revoked` 与审计动作 `admin.sessions_revoked`，无需新增 schema 版本。
   - 当前 v21 已有全部 6 个游戏模块和股票账本表，且均含 `owner_id` 列：`big_two_games`、`dou_dizhu_games`、`texas_holdem_games`、`guandan_games`、`chinese_eight_ball_games`、`chase_score_games`、`stock_cost_books`。本轮统计只查这 7 张 v21 表，绝不引用未合并的 `mahjong_games`（v22）或 `guandan_score_*`（v23）。
2. **后端已有可复用能力**：
   - `server/membership.js` 已提供 `timestampMs(value)` 与 `isoTimestamp(value)`，可直接处理 SQLite `YYYY-MM-DD HH:MM:SS` UTC 字符串。
   - `server/invite-codes.js:851` 已导出 `validateRegistrationUsername`，且管理员邀请码列表的 `uses` 数组已返回 `nickname` 字段（`server/invite-codes.js:250-252,282`），只是 `Admin.jsx:588` 没渲染。
   - `GET /notifications`（`server/user-system.js:427-453`）已原生支持 `limit`（1–100）、`cursor`、`unreadOnly=true` 并返回 `{ items, nextCursor }`。
   - `POST /blocks`（`server/user-system.js:400-418`）已支持按任意用户名拉黑并在事务内自动解除好友与取消双方待处理申请。
3. **测试与兼容性核查发现的坑**：
   - `server/test/user-system.test.js:157` 与 `server/test/invite-codes.test.js:429` 当前断言 `GET /admin/audit-logs` 返回值直接是数组（`data.some(...)` / `data.map(...)`），改为分页对象 `{ items, page, limit, total, totalPages }` 时须同步更新这两处断言。
   - `server/texas-holdem-routes.js:1060` 规定登录端 `/texas-holdem/games/:gameId` 仅允许 `owner_id` 访问（`getOwnedGame`），因此 `GET /public/texas-holdem/:inviteToken` 只能对**房主本人**返回 `game_path`，非房主登录用户必须返回 `game_path: null`（否则跳转会 404）。
   - `server/texas-holdem-routes.js:1118` 在公开 GET 路由坚持通过 `participantToken` 解析 `actor`，不能把 session cookie 直接传进 `getActor` 越过令牌读取底牌，以维持 `server/test/texas-holdem-online-privacy.test.js` 的严格隔离边界。

---

## 3. 逐条改造设计（第 1–9 条）

### 第 1 条：统一修复用户系统 UTC 时间解析与展示（消除 iOS Safari `Invalid Date`）

- **现状与代码位置**：
  - `server/auth.js:64,69`：`new Date(session.expires_at).getTime()`、`new Date(session.last_seen_at).getTime()` 直接解析无 `Z` 的 SQLite 时间戳。
  - `server/user-system.js`：`GET /me`（L85）、`GET /me/sessions`（L154）、`GET /friends`（L225）、`GET /friend-requests`（L240）、`GET /blocks`（L391）、`GET /notifications`（L427）、`GET /admin/users`（L513）、`GET /admin/users/:id`（L555）、`GET /admin/audit-logs`（L697）直接透传原始 `CURRENT_TIMESTAMP`。
  - 前端裸 `new Date(...)` 或裸显示：`Settings.jsx:509`、`Notifications.jsx:119`、`Admin.jsx:426,652-653,833`；`membership.js:9`、`invites.js:51` 未做无 `Z` 兼容兜底。
- **具体做法**：
  - **后端**：
    - `server/auth.js` 从 `./membership` 引入 `timestampMs`，将 `getAuthenticatedSession` L64、L69 改为 `timestampMs(session.expires_at)` 与 `timestampMs(session.last_seen_at)`。
    - `server/user-system.js` 从 `./membership` 引入 `isoTimestamp`，对上述 9 个接口响应中的全部时间字段（`created_at`、`updated_at`、`last_login_at`、`last_seen_at`、`expires_at`、`friends_since`、`read_at`）统一经 `isoTimestamp()` 格式化输出标准 ISO-8601 UTC（如 `2026-12-16T03:00:00.000Z`，空值输出 `null`）。
  - **前端**：
    - 新增 `client/src/utils/dateTime.js`，导出：
      - `parseDbDate(value)`：兼容标准 ISO（含 `Z` 或偏移量）、SQLite `YYYY-MM-DD HH:MM:SS`（补 `T` 和 `Z` 按 UTC 解析）、时间戳数字；非法值返回 `null`。
      - `formatLocalDateTime(value, fallback = "—")`：基于 `parseDbDate` 用 `date.toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })` 输出本地时间，绝不输出 `"Invalid Date"`。
    - `Settings.jsx`、`Notifications.jsx`、`Admin.jsx`（含用户详情弹窗 L652-653）全部改用 `formatLocalDateTime`。
    - `client/src/utils/membership.js`（`formatMembershipTime`）与 `client/src/utils/invites.js`（`formatInviteDateTime`）内部改用 `parseDbDate` 做安全兜底。
- **验收标准**：对应 `AC-01`（后端 ISO 格式正则校验 + `timestampMs` 行为校验）与 `AC-11`（WebKit/Safari 与 Chromium 390px/桌面零 `Invalid Date`、本地时区正确）。

---

### 第 2 条：修复登录/注册交互与报错、改密后增加明确引导并清理死代码

- **现状与代码位置**：
  - `client/src/pages/Login.jsx`：L25/L31 违规直接引入 `axios`；L96 残留 `console.log("登录成功", ...)`；L98-102 除 429 外全部硬编码「用户名或密码错误」；L234/L353 使用 `<Box component="div">` 非 `<form>`。
  - `client/src/App.jsx`：L389 短路 `/auth/status` 漏掉 `bigTwoSummaryToken`、`bigTwoInviteToken`、`douDizhuInviteToken`、`guandanInviteToken`；L465-474 `handleLogout` 被改密成功复用（L614/625/636/647），白发 `/logout` 且无提示。
  - `client/src/api/api.js:29`：残留后端不存在的 `checkAuth: () => axios.get(...)`。
- **具体做法**（全前端线）：
  - `client/src/api/api.js`：删除第 29 行死代码 `checkAuth`。
  - `client/src/pages/Login.jsx`：
    - 删除 `import axios from "axios"`、`axios.defaults.withCredentials = true` 与 `console.log("登录成功", ...)`。
    - 抽内部错误映射函数 `formatAuthError(error, fallback)`：
      - `!error?.response` → `"无法连接服务器，请检查网络后重试"`
      - `status === 429` → `data?.error || "尝试过于频繁，请稍后再试"`
      - `status === 503` → `data?.error || "服务维护中，请稍后再试"`
      - `status >= 500` → `data?.error || "服务器开小差了，请稍后再试"`
      - `status === 403` → `data?.error || "请求被拒绝，请刷新页面后重试"`
      - 其他（含 400/401/409/410）→ `data?.error || fallback`
      - 登录与注册 `catch` 分支均使用该函数。
    - 登录与注册容器改为 `<Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); ... }}>`，主提交按钮改 `type="submit"`，去掉 `onKeyDown` Enter 特判；开发测试登录按钮显式 `type="button"`。
    - 注册页「确认密码」增加实时不一致提示（输入非空且与密码不同时标红 `helperText="两次输入的密码不一致"`）。
    - 读取 `location.state?.notice`（支持字符串或 `{ severity, text }`），在表单上方显示 `<Alert severity={...}>`（如绿色成功条「密码已修改，请使用新密码重新登录」），切换 Tab 或提交时清除，并清理 `state.notice` 防止刷新残留（保留 `state.from`）。
  - `client/src/App.jsx`：
    - L388-415 短路条件补全：`if (shareToken || bigTwoSummaryToken || bigTwoInviteToken || douDizhuInviteToken || guandanInviteToken || texasHoldemInviteToken) return undefined;`（并补全依赖数组）。
    - 新增 `handleSessionEnded(notice)`：不请求 `api.logout()`，直接清空 `loggedIn`/`userInfo`/`unreadCount`，并 `navigate("/login", { replace: true, state: { notice } })`。
    - 传给 `<Settings>` 和 `<Admin>`：`onPasswordChanged={() => handleSessionEnded("密码已修改，请使用新密码重新登录")}`、`onCurrentSessionRevoked={() => handleSessionEnded("当前设备已退出登录，请重新登录")}`。
- **验收标准**：对应 `AC-12`（表单语义与密码管理器结构、503/断网/401 报错区分、改密后零多余 `/logout` 请求且登录页展示绿色成功提示、公开邀请链接不再白发 `/auth/status`、`api.checkAuth` 与调试日志彻底移除）。

---

### 第 3 条：修正「用户设置」导航与信息架构：补回首页入口、归位隐私开关、支持直接拉黑陌生人

- **现状与代码位置**：
  - `client/src/App.jsx:129-135`：`isWorkspace` 未包含 `/settings` 与 `/notifications`，顶栏首页图标消失。
  - `client/src/pages/Settings.jsx:203-216`：「允许好友申请」开关在 `ProfileSettings` 而非 `FriendsSettings`。
  - `client/src/pages/Settings.jsx:319-393`：仅「好友」列表有拉黑按钮；「收到申请」「查找结果」「已拉黑」均无拉黑陌生人入口。
- **具体做法**（全前端线）：
  - `client/src/App.jsx:129-135`：`isWorkspace` 增加 `|| location.pathname.startsWith("/settings") || location.pathname.startsWith("/notifications")`。
  - `client/src/pages/Settings.jsx`：
    - 将「好友隐私（允许好友申请）」`SectionPaper` 及 `updatePrivacy` 逻辑从 `ProfileSettings` 完整迁移至 `FriendsSettings` 顶部。
    - `FriendsSettings.load()` 在 `Promise.all` 中并行调用 `api.getProfile()` 以加载 `allow_friend_requests` 开关状态。
    - `FriendsSettings` 接入 `useSearchParams()`：支持 `/settings/friends?tab=incoming|outgoing|friends|blocked` 直达子 Tab（对接第 6 条通知跳转），切换子 Tab 时同步更新或保持路由干净。
    - **支持拉黑非好友 / 陌生人**：
      1. 「查找用户」结果卡片（`candidate`）：在关系操作区增加「拉黑」按钮（`variant="outlined" color="error"` 或图标按钮），点击打开统一二次确认弹窗（`confirmAction = { type: "block", user: candidate }`）。
      2. 「收到申请」行：在「接受」「拒绝」旁新增「拉黑」按钮（`BlockOutlinedIcon`），点击弹出二次确认弹窗后调 `api.blockUser(request.username)`。**移动端防遮挡**：改造 `UserRow`，避免 3 个操作按钮在 390px 宽度下用固定 `pr: 12` 盖住长昵称（改为 flex 容器，左侧 `minWidth: 0; flex: 1` 省略显示，右侧 `flexShrink: 0`）。
      3. 「已拉黑」子 Tab：列表上方新增「按用户名直接拉黑」行（输入框 +「拉黑」按钮，回车或点击触发统一二次确认弹窗后调 `api.blockUser(blockUsername.trim())`，成功后清空输入框并刷新列表）。
- **验收标准**：对应 `AC-13`（顶栏返回首页按钮存在且可回 Dashboard；隐私开关在「好友与隐私」顶部可正常切换并刷新持久；收到申请、查找结果、已拉黑 Tab 均能直接拉黑非好友；390px 下 3 按钮行无溢出、无文字遮挡）。

---

### 第 4 条：重做「账号安全」设备列表可读性与表单防呆

- **现状与代码位置**：
  - 后端：`server/auth.js:18` 原样存无限长 `user_agent`；`server/app.js:66-70` 登录不删当前请求旧 session；`server/user-system.js:119,129` 未校验 `typeof currentPassword === 'string'`。
  - 前端：`client/src/pages/Settings.jsx:430-518` 直接输出原始 UA、缺登录/到期时间、「退出其他设备」无确认/无禁用/无 `try/catch`/无反馈、改密框无显隐切换与 `autoComplete`。
- **具体做法**：
  - **后端（后端线）**：
    - `server/auth.js:12-21`：定义 `MAX_USER_AGENT_LENGTH = 512`，`createSession` 对 `req.get('user-agent')` 去首尾空白并 `.slice(0, 512)`（空串存 `null`）。
    - `server/app.js:66-70`：`POST /login` 事务内新增：
      ```js
      const existingSession = getAuthenticatedSession(db, req);
      if (existingSession) {
          db.prepare(`DELETE FROM sessions WHERE id = ?`).run(existingSession.session_id);
      }
      ```
    - `server/user-system.js:119`：`POST /me/password` 入口严格校验 `typeof currentPassword === 'string' && typeof newPassword === 'string' && typeof newPasswordConfirm === 'string'`，否则返回 `400 { error: '请完整填写当前密码和两次新密码' }`。
  - **前端（前端线）**：
    - 新增 `client/src/utils/userAgent.js`：纯函数 `parseUserAgent(ua)`，识别设备/系统（`iPhone`、`iPad`、`Android`、`Mac`、`Windows`、`Linux`、`未知设备`）与浏览器/宿主（`微信`、`Edge`、`Firefox`、`Chrome`、`Safari`、`未知浏览器`），返回 `{ device, browser, summary, raw }`（如 `"iPhone · Safari"`、`"Mac · Chrome"`；空 UA 返回 `"未知设备"`）。
    - 新增可复用组件 `client/src/components/AccountSecurityPanel.jsx`（供 `Settings.jsx`「账号安全」与 `Admin.jsx`「我的安全」共用）：
      - **修改密码区**：标准 `<Box component="form" noValidate onSubmit={...}>`；3 个密码输入框均带显隐切换按钮及正确 `autoComplete`（`current-password` / `new-password`）；`confirmPassword` 非空且与 `newPassword` 不一致时实时标红 `helperText="两次输入的新密码不一致"` 并禁用提交；成功后调用 `onPasswordChanged()`。
      - **登录设备区**：
        - 展示有效设备数量；「退出其他设备」按钮在 `otherSessionsCount === 0` 或提交中时禁用；点击先弹二次确认弹窗，确认后 `try/catch` 调 `api.revokeOtherSessions()`，成功刷新列表并展示绿色成功 `Alert`（如「已退出 N 台其他设备」），失败展示错误 `Alert`。
        - 每台设备卡片/行展示：
          - 友好标题：`parseUserAgent(session.user_agent).summary`，当前设备附带「当前设备」蓝色 Chip；
          - 时间元信息（均走 `formatLocalDateTime`）：`最近活动`、`登录时间`（`created_at`）、`到期时间`（`expires_at`）；
          - 可折叠「查看原始 UA」（默认折叠，展开后 `wordBreak: "break-all"` 显示完整 `session.user_agent`）；
          - 注销按钮（当前设备标红「退出当前设备」，其他设备「注销」），**均弹二次确认弹窗**；注销当前设备成功后调 `onCurrentSessionRevoked()`（不重发 `/logout`），注销其他设备成功后刷新并提示成功。
    - `client/src/pages/Settings.jsx`：`SecuritySettings` 瘦身为薄壳直接渲染 `<AccountSecurityPanel ... />`。
- **验收标准**：对应 `AC-02`（后端 UA 512 截断、登录清理旧会话、`currentPassword` 非字符串返回 400 非 500）与 `AC-14`（前端 UA 可读摘要、折叠详情、登录/到期时间、退出其他设备禁用/确认/反馈、注销确认、改密显隐与不一致提示、390px 无刷屏溢出）。

---

### 第 5 条：收口后端用户校验与隐私边界（防拉黑泄露、统一建号规范、屏蔽管理员被加好友）

- **现状与代码位置**（全后端线）：
  - `server/app.js:138-174`：`POST /admin/users` 未校验 `USERNAME_PATTERN`、未做 `LOWER(username)` 大小写不敏感查重。
  - `server/app.js:109-135`：`POST /admin/users/reset-password` 未对 `username` `.trim()`、未做入参字符串校验、未向目标用户发站内通知。
  - `server/user-system.js:264-276`：`POST /friend-requests` 区分 404（不存在）与 403（拉黑 / 不接受申请），泄露用户存在性与拉黑状态。
  - `server/user-system.js:190,264,402`：`GET /users/lookup`、`POST /friend-requests`、`POST /blocks` 未过滤 `role = 'user'`，普通用户可查到并骚扰管理员。
- **具体做法**：
  - `server/app.js`：
    - 从 `./invite-codes` 引入已导出的 `validateRegistrationUsername`，从 `./user-system` 引入 `insertNotification`、`normalizeNickname`。
    - `POST /admin/users`：
      - 校验 `password`、`passwordConfirm` 均为字符串、两次一致且通过 `validatePassword`；
      - `username` 通过 `validateRegistrationUsername(username)`（3–24 位 `[A-Za-z0-9_-]`），不合法返回 `400`；
      - `nickname` 若提供且非空白则通过 `normalizeNickname`（与第 9 条统一上限对齐），非字符串或超长返回 `400`；留空则默认 `normalizedUsername`；
      - 事务内插入前先查 `SELECT 1 FROM users WHERE LOWER(username) = LOWER(?)`，命中返回 `409 { error: '用户名已存在' }`。
    - `POST /admin/users/reset-password`：
      - 校验 `username`、`newPassword`、`newPasswordConfirm` 均为字符串，`const normalizedUsername = username.trim();` 非空；
      - 按 `normalizedUsername` 查 `SELECT id, role FROM users WHERE username = ?`；
      - 事务内除更新密码、清空 sessions、写 `admin.password_reset` 审计外，当 `user.role === 'user'`（或对所有被重置用户）写入通知：`insertNotification(db, { recipientId: user.id, actorId: req.userId, type: 'admin_password_reset' })`。
  - `server/user-system.js`：
    - `GET /users/lookup`：查询加 `AND role = 'user'`；若 `req.currentUser.role === 'admin'` 返回 `403 { error: '管理员账号不支持好友功能' }`。
    - `POST /friend-requests`：
      - 若 `req.currentUser.role === 'admin'` 返回 `403 { error: '管理员账号不支持好友功能' }`；
      - 目标查询加 `AND role = 'user'`；
      - **调整校验顺序**：在 `!target` 检查之后**立刻检查双向 `user_blocks`**，若 `!target || blocked` 统一返回 **`404 { error: '未找到用户' }`**（不再返回 `403 当前无法向该用户发送好友申请`，与 `GET /users/lookup` 完全一致）；之后再判 `target.id === req.userId`（400）、`!target.allow_friend_requests`（403）、`already_friends` / `pending`（409）。
    - `POST /blocks`：
      - 若 `req.currentUser.role === 'admin'` 返回 `403 { error: '管理员账号不支持拉黑功能' }`；
      - `if (!username) return res.status(400).json({ error: '请输入用户名' });`；
      - 目标查询加 `AND role = 'user'`（目标为管理员时返回 `404 { error: '未找到用户' }`）。
- **验收标准**：对应 `AC-03`（非法用户名 400、大小写重复 409、带空格用户名重置密码成功并写 `admin_password_reset` 通知、被拉黑用户发好友申请与不存在用户响应码/错误文案完全一致为 404、普通用户查/加/拉黑管理员全返回 404）。

---

### 第 6 条：升级「通知中心」：可点击跳转 + 未读筛选 + 分页加载 + 错误处理

- **现状与代码位置**：
  - `client/src/pages/Notifications.jsx`：点击仅标已读不跳转；硬编码 `{ limit: 100 }` 未对接 `cursor`/`unreadOnly`；`load`/`markRead`/`markAllRead` 均无 `catch`；缺 `<SiteFooter />`；缺 `admin_password_reset` / `admin_sessions_revoked` 文案。
- **具体做法**（前端线；后端仅由第 1 条标准化时间字段，第 5/7 条写入新通知类型）：
  - `client/src/pages/Notifications.jsx`：
    - 补充 `notificationCopy`：`admin_password_reset`（「管理员已重置你的账号密码，所有设备已退出登录」）、`admin_sessions_revoked`（「管理员已强制退出你的所有登录设备」）。
    - 新增 `notificationTarget(item)` 路由映射：
      - `friend_request` → `/settings/friends?tab=incoming`
      - `friend_accepted` / `invite_auto_friended` → `/settings/friends?tab=friends`
      - `friend_rejected` / `friend_removed` → `/settings/friends`
      - `invite_code_used` / `invite_quota_updated` → `/settings/invites`
      - `membership_activated` / `membership_updated` / `membership_revoked` → `/settings/profile`
      - `security_password_changed` / `admin_password_reset` / `admin_sessions_revoked` → `/settings/security`
    - 点击通知项：未读时先 `try { await api.markNotificationRead(item.id); ... } catch { 显示错误 Alert }`，成功后同步未读数；无论原本是否已读，只要有目标路径即 `navigate(target)`；每行右侧增加轻量右箭头图标 `ChevronRightIcon`（已读亦可点击，cursor 始终为 `pointer`）。
    - 顶部操作区增加「全部 / 未读」筛选切换（`Tabs` 或 `Chip`/按钮组），切到「未读」调用 `api.getNotifications({ limit: 30, unreadOnly: "true" })`，切到「全部」调用 `{ limit: 30 }`。
    - 维护 `nextCursor` 与 `loadingMore`：分页每页 `limit: 30`；当 `nextCursor !== null` 时在列表底部展示「加载更多」按钮，点击传入 `{ limit: 30, cursor: nextCursor, ...(filter === "unread" ? { unreadOnly: "true" } : {}) }` 并按 `id` 去重追加。
    - 所有接口调用加 `try/catch` 展示可关闭 `<Alert severity="error">`。
    - 时间使用第 1 条 `formatLocalDateTime(item.created_at)`；容器底部添加 `<SiteFooter sx={{ mt: 4 }} />`。
- **验收标准**：对应 `AC-15`（各类型通知点击直达对应设置页与子 Tab、全部/未读筛选切换准确、超过 30 条出现「加载更多」并能翻完不重复、接口异常有红条提示不卡死、底部含 `<SiteFooter />`）。

---

### 第 7 条：补齐管理员个人安全入口 & 控制台运营短板（全模块统计、强制下线、快捷重置、审计详情）

- **现状与代码位置**：
  - 后端：`server/user-system.js` `GET /admin/stats`（L478-511）与 `GET /admin/users/:id`（L555-575）未统计 6 个游戏与股票账本；无强制下线接口；`GET /admin/audit-logs`（L697-711）仅支持 `limit`、无分页/筛选。
  - 前端：`client/src/pages/Admin.jsx` 无管理员改昵称/改密/管设备入口；用户表角色列显英文 `user`/`admin`（L422）；邀请码使用者 Chip 只显 `@username`（L588）；搜索框回车不触发查询（L396, L531）；重置密码无防连点、无二次确认、无法从详情一键带入（L215-225, L631-637）；审计日志固定 20 条且不展示 `metadata`（L157, L828-836）。
- **具体做法**：
  - **后端（后端线）**：
    - 扩展 `GET /admin/stats`：保留原 14 项，新增 8 项全站计数（`bigTwoGames`、`douDizhuGames`、`texasHoldemGames`、`guandanGames`、`chineseEightBallGames`、`chaseScoreGames`、`stockCostBooks`、`activeSessions`）。
    - 扩展 `GET /admin/users/:id`：保留原字段，新增 7 项该用户计数（`big_two_game_count`、`dou_dizhu_game_count`、`texas_holdem_game_count`、`guandan_game_count`、`chinese_eight_ball_game_count`、`chase_score_game_count`、`stock_cost_book_count`）。
    - 新增 `DELETE /admin/users/:id/sessions`（`requireLogin, requireAdmin`）：参数与存在性校验 → 禁止踢当前管理员自己（400）→ 事务内删除目标用户全部会话、写 `admin.sessions_revoked` 审计（`metadata: { revoked }`），若目标为普通用户且 `revoked > 0` 写 `admin_sessions_revoked` 通知 → 返回 `{ success: true, revoked }`。
    - 升级 `GET /admin/audit-logs`：支持 `page`、`limit`（1–100，默认 20）、`action`（精确筛选）、`query`（匹配操作人/目标用户 username/nickname），返回 `{ items, page, limit, total, totalPages }`；同步更新 `server/test/user-system.test.js` 和 `server/test/invite-codes.test.js` 断言。
  - **前端（前端线）**：
    - `client/src/api/api.js`：新增 `adminRevokeUserSessions(id)`；升级 `adminGetAuditLogs(params)`（兼容对象参数 `{ page, limit, action, query }` 及旧数字参数）。
    - `client/src/App.jsx:576`：向 `<Admin>` 传递 `onProfileUpdated`、`onPasswordChanged`、`onCurrentSessionRevoked`。
    - `client/src/pages/Admin.jsx`：
      - 新增第 6 个 Tab「我的安全」（`value="security"`）：顶部为「我的昵称」卡片（调 `api.getProfile()` / `api.updateProfile()` 并通知 `onProfileUpdated`），下方直接复用 `<AccountSecurityPanel />` 实现管理员自改密码与管理自己登录设备。
      - 「概览」Tab：StatTile 拆分为「用户与社交」与「牌局与账本」两组（含新增 8 项统计）；审计日志面板新增「操作类型」下拉筛选 + 关键字搜索框（支持回车）+ 翻页控件，并新增 `formatAuditMetadata(log)` 展示人类可读详情摘要（如会员前后状态、邀请码、额度前后值、强制下线设备数；支持折叠查看原始 JSON），`auditLabels` 增加 `"admin.sessions_revoked": "管理员强制下线"`。
      - 「用户查询」Tab：搜索框支持回车触发 `loadUsers(1)`；角色列中文化（`管理员` / `普通账号`）；详情弹窗补齐 7 项模块统计、时间走 `formatLocalDateTime`、增加「强制下线」（对非自己显示，会话数为 0 时禁用，点击二次确认后调 `adminRevokeUserSessions`）与「去重置密码」快捷按钮（关闭弹窗、切到 `reset` Tab 并自动预填 `resetForm.username`）。
      - 「邀请码」Tab：搜索框支持回车触发 `loadInvites(1)`；已注册用户 Chip 显示 `${use.nickname || use.username} (@${use.username})`（与用户端一致）。
      - 「重置密码」Tab：增加 `resetting` 防连点 loading、密码显隐切换与不一致提示、提交前弹出二次确认弹窗明确展示目标用户名。
- **验收标准**：对应 `AC-04`、`AC-05`、`AC-06`（后端统计扩展、强制下线权限/自踢拦截/审计通知、审计分页筛选）与 `AC-16`（前端管理员「我的安全」、概览/详情统计、强制下线、快捷重置带入、审计筛选分页摘要、搜索回车、中文角色、Chip 一致性）。

---

### 第 8 条：统一本机偏好存储工具，补齐掼蛋记牌器/锄大D排序持久化与德扑隐私模式容错

- **现状与代码位置**（全前端线）：
  - 指南折叠：`AccountingHome.jsx`、`BigTwoHome.jsx`、`DouDizhuHome.jsx`、`GuandanHome.jsx` 各自手写 `localStorage`；`TexasHoldemHome.jsx:43,89,124` 用反向 key `scorehub:texas-holdem:guide-open` 且**无 `try/catch`**（Safari 隐私模式可能直接抛错导致白屏）；`GuandanHome.jsx:48` 在有牌局时也默认展开。
  - 牌桌偏好：`DouDizhuOnlineTable.jsx:29,463` 与 `BigTwoOnlineTable.jsx:29,479` 各自读写记牌器 key；`GuandanOnlineTable.jsx:123` 的 `showCounter` 与 `BigTwoOnlineTable.jsx:475` 的 `sortMode` 仅存内存，刷新丢失。
- **具体做法**：
  - 升级 `client/src/utils/guidePref.js`：
    - 集中定义 `GUIDE_PREF_KEYS` 常量表（7 个模块）：
      - `accounting`: `"scorehub.accounting.guideCollapsed"`
      - `bigTwo`: `"scorehub.bigTwo.guideCollapsed"`
      - `douDizhu`: `"scorehub.douDizhu.guideCollapsed"`
      - `guandan`: `"scorehub.guandan.guideCollapsed"`
      - `chineseEightBall`: `"scorehub.chineseEightBall.guideCollapsed"`
      - `chaseScore`: `"scorehub.chaseScore.guideCollapsed"`
      - `texasHoldem`: `"scorehub.texasHoldem.guideCollapsed"`（兼容读取旧 key `"scorehub:texas-holdem:guide-open"`）
    - `readGuidePref(key, { legacyOpenKey } = {})`：全程 `try/catch`；先读标准 key（`"0"`→`true`、`"1"`→`false`），为 `null` 且传入 `legacyOpenKey` 时回退读旧 key（`"1"`→`true`、`"0"`→`false`），否则返回 `null`。
    - `writeGuidePref(key, open, { legacyOpenKey } = {})`：全程 `try/catch`；写标准 key（`open ? "0" : "1"`），如传了 `legacyOpenKey` 则顺手 `removeItem(legacyOpenKey)` 完成无感迁移。
    - 7 个列表页全部接入 `readGuidePref` / `writeGuidePref`；`GuandanHome.jsx` 改为与其他 6 个列表页一致的默认展开策略：`guidePref ?? (!loading && !error && games.length === 0)`。
  - 新增 `client/src/utils/tablePref.js`（全程 `try/catch`，隐私模式安全降级）：
    - `COUNTER_PREF_KEYS = { douDizhu: "scorehub:dou-dizhu-counter", bigTwo: "scorehub:big-two-counter", guandan: "scorehub:guandan-counter" }`
    - `readCounterPref(game, defaultOpen = true)` / `writeCounterPref(game, open)`（存储 `"on"` / `"off"`，100% 兼容斗地主/锄大D既有本机设置）。
    - `BIG_TWO_SORT_KEY = "scorehub:big-two-sort"`：`readBigTwoSortMode(defaultMode = "rank")`（白名单 `"rank"` | `"suit"`）/ `writeBigTwoSortMode(mode)`。
  - 最小化接入 3 个线上牌桌组件（仅改 state 初始化与切换函数，不改其余任何 UI 或引擎逻辑）：
    - `DouDizhuOnlineTable.jsx`：替换手写 `COUNTER_STORAGE_KEY` 为 `readCounterPref("douDizhu")` / `writeCounterPref("douDizhu", next)`。
    - `BigTwoOnlineTable.jsx`：记牌器替换手写 key 为 `tablePref`；`sortMode` 初始值改用 `readBigTwoSortMode("rank")`，切换时调用 `writeBigTwoSortMode(next)`。
    - `GuandanOnlineTable.jsx`：`showCounter` 初始值改用 `readCounterPref("guandan", true)`，切换时调用 `writeCounterPref("guandan", next)`。
- **验收标准**：对应 `AC-17`（禁用 `localStorage` / 抛出 `QuotaExceededError` 或 `SecurityError` 时德扑与全部 7 个首页不报错正常渲染；德扑旧 key 自动兼容；掼蛋有牌局默认收起、手动切开关刷新保持；掼蛋记牌器隐藏后刷新保持隐藏；锄大D切「按花色」排序刷新保持「按花色」）。

---

### 第 9 条：德扑公开邀请链接对齐登录态身份 & 统一全站昵称长度上限

- **现状与代码位置**：
  - `server/texas-holdem-routes.js:1112-1171`：`GET /public/texas-holdem/:inviteToken` 未读取登录态；`POST /public/texas-holdem/:inviteToken/join` 强制要求传入 `name`；`client/src/pages/TexasHoldemPublic.jsx:67-71` 对已登录用户仍弹空白输入框手填昵称。
  - 昵称长度冲突：`server/user-system.js:51`（`normalizeNickname` 允许 30 字）、`server/app.js:150`（30 字）、`server/texas-holdem-routes.js:1038`（房主名未截断） vs 三款牌类线上路由与德扑公开入座限制 20 字；`client/src/pages/Settings.jsx:149-150` `maxLength: 30`（UTF-16 计数）与 `Array.from`（码点计数）对 Emoji 表现不一致。
- **具体做法**：
  - **后端（后端线）**：
    - `server/texas-holdem-routes.js`：
      - 新增内部辅助 `buildPublicAuthMeta(db, game, req)`：调用 `getAuthenticatedSession(db, req)`，返回：
        - `logged_in: Boolean(session)`
        - `logged_in_nickname: session ? Array.from((session.nickname || session.username || '').trim()).slice(0, 20).join('') : null`
        - `game_path: session && Number(session.user_id) === Number(game.owner_id) ? (online.isOnline(game) ? \`/games/texas-holdem/online/\${game.id}\` : \`/games/texas-holdem/\${game.id}\`) : null`
      - **严守隐私边界**：`GET /public/texas-holdem/:inviteToken` 仍通过 `getActor(db, game.id, {}, req.query.participantToken)` 获取 `actor`（不将 session 传给 `getActor`），仅在响应顶层附加 `...buildPublicAuthMeta(...)`；`POST /join` 与 `POST /commands` 返回的 `snapshot` 同步附加这 3 个只读元字段。
      - `POST /public/texas-holdem/:inviteToken/join`：先读 `const session = getAuthenticatedSession(db, req);`；若 `req.body.name` 缺省或空白且已登录，自动回退使用 `logged_in_nickname`；否则按原逻辑校验 `1–20` 字符。
      - 建局 L1038：`hostName` 兜底 `Array.from(rawHostName).slice(0, 20).join('')`（兼容历史超长昵称）。
    - **全站昵称上限收口（按默认方案 A，见第 9 节 Q1）**：
      - `server/user-system.js`：`const MAX_NICKNAME_LENGTH = 20;` 并导出，`normalizeNickname` 校验 `1–20` 个 Unicode 字符；`PATCH /me/profile` 报错文案改为 `'昵称长度需为 1-20 个字符'`。
      - `server/invite-codes.js:383` 与 `server/app.js:148-150` 统一复用 `normalizeNickname` 与 `1-20` 字错误提示。
      - 历史库中 >20 字旧昵称不迁移、不影响读取和登录，仅修改/注册/建号时生效。
  - **前端（前端线）**：
    - `client/src/pages/TexasHoldemPublic.jsx`：
      - 首次拿到 `snapshot.logged_in_nickname` 且 `name` 未被用户手动编辑时，自动预填 `name = snapshot.logged_in_nickname`。
      - 当 `snapshot.logged_in` 为 `true` 时，加入弹窗明确提示当前登录身份（「已登录为 xxx，将使用账号昵称进入观战，也可本次修改」），主按钮文案变为「以 <昵称> 进入观战」（点击一次即可进入，无需打字）；若 `snapshot.game_path` 存在（房主打开了自己的链接），展示提示卡与「回到房主牌桌」按钮直达 `snapshot.game_path`。
      - 未登录游客体验与原先一致，仍须手填 1–20 字昵称。
    - `client/src/pages/Settings.jsx`、`Login.jsx`、`Admin.jsx`（含「创建用户」与「我的安全」改昵称）：
      - 昵称输入框移除原生 UTF-16 `inputProps.maxLength`，改用 `const nickLen = Array.from(nickname.trim()).length`（或输入值码点数）实时校验；超过 20 字时标红 `error`、`helperText` 明确提示 `已超出上限（${len}/20，全站与牌桌统一最多 20 字）` 并禁用保存按钮，彻底修复 Emoji 计数错位。
- **验收标准**：对应 `AC-07`、`AC-08`（德扑公开接口登录态字段、免填 `name` 自动用账号昵称、非房主 `game_path=null`、全套 `texas-holdem-*.test.js` 含隐私与电脑测试 100% 通过、20 字上限与 Emoji 码点校验）与 `AC-18`（前端德扑登录态预填一键入桌、房主直达按钮、游客照常输入、Emoji 昵称计数一致）。

---

## 4. 前后端并行分工与接口契约

### 4.1 双线分工与文件互斥边界

两条线可各自基于本分支开独立实施 worktree（或按目录/文件分工协作），**源码文件完全零重叠**：

| 维度 | 后端线（Neon high） | 前端线（Neon xhigh） |
|---|---|---|
| **负责范围** | 第 1 条后端、第 4 条后端、第 5 条全部、第 7 条后端、第 9 条后端、全部后端单测 | 第 1 条前端、第 2 条全部、第 3 条全部、第 4 条前端、第 6 条全部、第 7 条前端、第 8 条全部、第 9 条前端、指南/截图/用户文档同步 |
| **独占修改文件** | `server/auth.js`<br>`server/user-system.js`<br>`server/app.js`<br>`server/invite-codes.js`<br>`server/texas-holdem-routes.js`<br>`server/test/user-system.test.js`<br>`server/test/invite-codes.test.js`<br>`server/test/texas-holdem-online-api.test.js`<br>`server/test/texas-holdem-online-privacy.test.js` | `client/src/utils/dateTime.js`（新）<br>`client/src/utils/userAgent.js`（新）<br>`client/src/utils/tablePref.js`（新）<br>`client/src/components/AccountSecurityPanel.jsx`（新）<br>`client/src/utils/guidePref.js`、`membership.js`、`invites.js`<br>`client/src/api/api.js`、`client/src/App.jsx`<br>`client/src/pages/Login.jsx`、`Settings.jsx`、`Notifications.jsx`、`Admin.jsx`、`TexasHoldemPublic.jsx`<br>`client/src/pages/{Accounting,BigTwo,DouDizhu,Guandan,TexasHoldem}Home.jsx`<br>`client/src/components/{douDizhu,bigTwo,guandan}/online/*OnlineTable.jsx`<br>`client/src/components/texasHoldem/TexasHoldemGuide.jsx`<br>`client/public/guide/texas-holdem/*.jpg`<br>`docs/USER.md`、`docs/DEVELOPER.md`、`README.md` |
| **本地运行方式** | `bash dev-sh/start-dev.sh --own-backend`（独立后端端口 3003–3009）+ 容器内 `npm test` | 可先按下方契约开发并 `npm run lint && npm run build`，联调时对接后端线独立容器 |

### 4.2 前后端接口契约（冻结版，供双线并行）

#### A. 时间字段契约（第 1 条）
以下接口所有时间字段均为 ISO-8601 UTC 字符串（匹配 `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/`）或 `null`：
- `GET /me`：`created_at`, `updated_at`, `last_login_at`
- `GET /me/sessions`：`[].created_at`, `[].last_seen_at`, `[].expires_at`
- `GET /friends`：`[].friends_since`
- `GET /friend-requests`：`incoming[].created_at`, `outgoing[].created_at`
- `GET /blocks`：`[].created_at`
- `GET /notifications`：`items[].created_at`, `items[].read_at`
- `GET /admin/users`：`items[].created_at`, `items[].updated_at`, `items[].last_login_at`
- `GET /admin/users/:id`：`created_at`, `updated_at`, `last_login_at`
- `GET /admin/audit-logs`：`items[].created_at`

#### B. 新增/升级通知与审计枚举（第 5、6、7 条）
- 新增 `notifications.type`：
  - `"admin_password_reset"`：`data` 为 `null`
  - `"admin_sessions_revoked"`：`data` 为 `{ "revoked": <number> }`
- 新增 `audit_logs.action`：
  - `"admin.sessions_revoked"`：`metadata` 为 `{ "revoked": <number> }`

#### C. `GET /admin/stats` 响应扩展（第 7 条，向后兼容）
保留原有 14 个字段，追加以下 8 个整数字段：
```json
{
  "bigTwoGames": 0,
  "douDizhuGames": 0,
  "texasHoldemGames": 0,
  "guandanGames": 0,
  "chineseEightBallGames": 0,
  "chaseScoreGames": 0,
  "stockCostBooks": 0,
  "activeSessions": 0
}
```

#### D. `GET /admin/users/:id` 响应扩展（第 7 条，向后兼容）
保留原有字段，追加以下 7 个整数字段：
```json
{
  "big_two_game_count": 0,
  "dou_dizhu_game_count": 0,
  "texas_holdem_game_count": 0,
  "guandan_game_count": 0,
  "chinese_eight_ball_game_count": 0,
  "chase_score_game_count": 0,
  "stock_cost_book_count": 0
}
```

#### E. 新增路由 `DELETE /admin/users/:id/sessions`（第 7 条）
- 鉴权：`requireLogin` + `requireAdmin`（未登录 401，普通用户 403）
- 错误码：
  - `400`：`:id` 非正整数（`{ "error": "无效用户 ID" }`）或 `:id` 等于当前管理员 ID（`{ "error": "请前往“我的安全”注销自己的登录设备" }`）
  - `404`：目标用户不存在（`{ "error": "用户不存在" }`）
- 成功响应：`200`
  ```json
  { "success": true, "revoked": 2 }
  ```
- 副作用：删除 `sessions WHERE user_id = ?`，写 `admin.sessions_revoked` 审计；若目标 `role === 'user'` 且 `revoked > 0`，写 `admin_sessions_revoked` 站内通知。

#### F. 升级路由 `GET /admin/audit-logs`（第 7 条）
- 鉴权：`requireLogin` + `requireAdmin`
- Query 参数：
  - `page`（可选，正整数，默认 `1`）
  - `limit`（可选，1–100，默认 `20`）
  - `action`（可选，精确匹配 `action` 字符串，空值不筛选）
  - `query`（可选，模糊匹配 `actor`/`target` 的 `username` 或 `nickname`，空值不筛选）
- 成功响应：`200`
  ```json
  {
    "items": [
      {
        "id": 10,
        "action": "admin.sessions_revoked",
        "metadata": { "revoked": 2 },
        "created_at": "2026-12-16T03:00:00.000Z",
        "actor_username": "admin",
        "actor_nickname": "Admin",
        "target_username": "alice",
        "target_nickname": "Alice"
      }
    ],
    "page": 1,
    "limit": 20,
    "total": 10,
    "totalPages": 1
  }
  ```

#### G. `POST /friend-requests`、`GET /users/lookup`、`POST /blocks`（第 5 条）
- 管理员调用 `GET /users/lookup` / `POST /friend-requests` / `POST /blocks` → `403`
- 目标为管理员账号（`role !== 'user'`）→ 三个接口统一 `404 { "error": "未找到用户" }`
- `POST /friend-requests` 目标不存在 **或** 存在双向拉黑 → 统一 `404 { "error": "未找到用户" }`（与 `GET /users/lookup` 完全一致）

#### H. `GET /public/texas-holdem/:inviteToken` & `POST .../join` & `POST .../commands`（第 9 条）
- 响应（以及 `join` / `commands` 的 `snapshot` 对象）新增 3 个只读元字段：
  ```json
  {
    "logged_in": true,
    "logged_in_nickname": "小明",
    "game_path": null
  }
  ```
  - `logged_in_nickname`：未登录为 `null`；已登录为截断至 20 个 Unicode 字符的账号昵称（或用户名）。
  - `game_path`：仅当已登录且当前登录用户为该局 `owner_id` 时返回 `/games/texas-holdem/online/:gameId`（线上）或 `/games/texas-holdem/:gameId`（线下）；其余情况一律 `null`。
- `POST /public/texas-holdem/:inviteToken/join`：
  - 请求体 `{ name?: string, participantToken?: string }`
  - 若请求已携带有效登录 Cookie 且 `name` 为空/未传，服务端自动取 `logged_in_nickname`；若传入了非空 `name`，仍校验 `1–20` 个 Unicode 字符。
  - 若未登录且 `name` 为空，照旧返回 `400 { "error": "昵称不能为空且不能超过 20 个字符" }`。

#### I. 昵称长度规范（第 9 条，默认值待 Q1 确认）
- `PATCH /me/profile`、`POST /register`、`POST /admin/users`：昵称长度统一校验 `1–20` 个 Unicode 字符（`Array.from(trimmed).length`），超长返回 `400 { "error": "昵称长度需为 1-20 个字符" }`。

---

## 5. 并发分支冲突分析与合并策略

### 5.1 实时仓库分支盘点（2026-12-16 `git worktree list` 与 `git diff master...<branch> --stat` 核查）

| 活跃 worktree / 分支 | 相对 `master` 状态 | 已提交/计划改动范围 |
|---|---|---|
| `fix/guandan-backend` | `ahead=0, behind=0`（开发中未提交） | 预计改 `server/guandan-*.js`（与本计划无交集） |
| `fix/guandan-ui` | `ahead=0, behind=0`（开发中未提交） | 预计改 `client/src/components/guandan/online/GuandanOnlineTable.jsx`、`GuandanHome.jsx` |
| `feat/guandan-score-backend` | `ahead=1`（`8993710`，登记 schema **v23**） | 计划改 `server/schema.sql`、`migrations/index.js`、`app.js`、`dashboard-routes.js`、`server.Dockerfile` 及新增 `guandan-score-*` |
| `feat/guandan-score-fe` | `ahead=0`（开发中未提交） | 计划改 `App.jsx`、`api.js`、`Dashboard.jsx`、`GuandanHome.jsx`、`GuandanGuide.jsx` 及新增离线记分页 |
| `feat/mahjong-score` / `-backend` / `-fe` | `ahead=3`（`aa7d2da`，登记 schema **v22**） | 计划改 `server/schema.sql`、`migrations/index.js`、`app.js`、`dashboard-routes.js`、`server.Dockerfile`、`App.jsx`、`api.js`、`Dashboard.jsx`、`card-game-guides-and-scroll.test.js`、`docs/USER.md`、`docs/DEVELOPER.md`、`README.md` |
| `claude/texas-holdem-immersive-experience-3c8b5c` | `ahead=0, behind=78`（历史已合入） | 滞后旧分支，无新提交 |
| `claude/dou-dizhu-ui-optimization-6ed8bc`、`claude/guandang-feature-collaboration-0d488b` | `ahead=0, behind=55/20`（历史已合入） | 滞后旧分支，无新提交 |
| `claude/project-disk-memory-usage-73cd33` | `ahead=0, behind=0` | 磁盘/内存调研分支，不涉及用户设置业务 |

### 5.2 逐文件重叠矩阵与规避规则

| 文件 | 本计划条目 | 潜在重叠分支 | 风险等级 | 规避办法 |
|---|---|---|---|---|
| `client/src/components/guandan/online/GuandanOnlineTable.jsx` | 第 8 条（仅 2 处：`showCounter` 初始值与切换） | `fix/guandan-ui` | **高** | 只改初始化与 `setShowCounter` 共 ~5 行，严禁顺手改布局或重排 import；若 `fix/guandan-ui` 先合，本分支 rebase 后单点重接 `tablePref`。 |
| `client/src/pages/GuandanHome.jsx` | 第 8 条（仅 L47–58 `guideOpen`） | `fix/guandan-ui`、`feat/guandan-score-fe` | **高** | 只动指南折叠 `useState`/`toggleGuide`，不动列表、按钮和新建弹窗，合并时按块解决极快。 |
| `client/src/components/bigTwo/online/BigTwoOnlineTable.jsx` | 第 8 条（仅 `showCounter` 与 `sortMode` 3 处） | 无活跃冲突分支 | **低** | 极小改动，不碰牌桌渲染与划牌逻辑。 |
| `server/texas-holdem-routes.js`、`client/src/pages/TexasHoldemPublic.jsx` | 第 9 条 | 无活跃冲突分支（旧 `texas-holdem-immersive-*` 已落后 78 commits 且无新提交） | **低** | 仅改公开路由段（L1112–1186）与建局截断（L1038），不改核心命令状态机与线上牌桌组件。 |
| `server/app.js` | 第 4、5 条（L50–175 登录/管理员建号与改密） | `feat/mahjong-score-backend`、`feat/guandan-score-backend`（新增模块 require 与路由注册） | **中（区域错开）** | 绝不重排顶部模块 require 列表（只在已有 `invite-codes`、`user-system` 解构行加引入），不碰 L176 之后的业务路由注册区。 |
| `client/src/App.jsx` | 第 2、3、7 条（`isWorkspace`、短路 `/auth/status`、`handleSessionEnded`、`<Admin>`/`<Settings>` props） | `feat/mahjong-score-fe`、`feat/guandan-score-fe`（新增页面 import 与 `/games/*` 路由） | **中（区域错开）** | 不动 `/games/mahjong`、`/games/guandan` 路由行；只改顶栏 `isWorkspace`、鉴权 effect、`handleSessionEnded` 与 `/admin`/`/settings/*` props。 |
| `client/src/api/api.js` | 第 2 条（删 L29 `checkAuth`）、第 7 条（L110–119 管理员区） | `feat/mahjong-score-fe`、`feat/guandan-score-fe`（在文件末尾追加新模块 API） | **低（区域错开）** | 只改 L29 和 L118 附近，不碰文件尾部。 |
| `client/src/pages/Dashboard.jsx` | **刻意不修改** | `feat/mahjong-score-fe`、`feat/guandan-score-fe` | **零（已规避）** | `Dashboard.jsx` 已有局部 `parseDbTime`，本次不顺手重构它，零冲突。 |
| `server/user-system.js`、`server/auth.js`、`Login.jsx`、`Settings.jsx`、`Notifications.jsx`、`Admin.jsx` | 第 1–7、9 条核心 | 无其他分支修改 | **无** | 完全独占，可自由推进。 |
| `docs/USER.md`、`docs/DEVELOPER.md`、`README.md` | 文档同步 | `feat/mahjong-score-fe`、`feat/guandan-score-fe` | **中（易解）** | 只修改用户系统、德扑入座、管理员、锄大D/掼蛋记牌器小节，不改其他模块段落。 |

### 5.3 推荐合并顺序

1. **优先策略（推荐）**：由于本分支**零 schema 变更（保持 v21）**且修复真实线上 iOS Safari `Invalid Date` Bug，建议**早于 `feat/mahjong-score`（v22）和 `feat/guandan-score-*`（v23）独立合入 `master` 并先行发布**。
2. **与 `fix/guandan-ui` 协同**：若 `fix/guandan-ui` 同样属于小修且先完成，则 `fix/guandan-ui` 先合 `master`，本分支在合并前 `git rebase master` 解决 `GuandanOnlineTable.jsx` / `GuandanHome.jsx` 的 5 行小块；反之若本分支先合，提前在群里通知 `fix/guandan-ui` 只需保留 `readCounterPref` / `readGuidePref` 调用即可。
3. **后续麻将/掼蛋线下合并后**：可在后续小补丁中往 `GET /admin/stats` 与 `GET /admin/users/:id` 追加麻将与掼蛋线下计数，本分支不跨版本依赖它们。

---

## 6. 指南、截图与文档同步清单（遵循 CLAUDE.md 第 84 行）

| 涉及模块 | UI 变化说明 | 指南/截图/文档同步动作 |
|---|---|---|
| **德州扑克**（第 9 条） | 公开邀请链接加入弹窗对已登录用户自动预填账号昵称并支持一键进入，房主可见「回到房主牌桌」 | 1. 更新 `client/src/components/texasHoldem/TexasHoldemGuide.jsx` 中线下与线上邀请加入步骤说明（区分已登录用户一键预填与游客手填）；<br>2. 重跑 `client/scripts/capture-texas-holdem-guide.cjs` 刷新 `client/public/guide/texas-holdem/*.jpg`（尤其 `step-join.jpg`）；<br>3. 跑通 `server/test/card-game-guides-and-scroll.test.js` 确认四分类与截图全存在。 |
| **掼蛋 / 锄大D**（第 8 条） | 仅持久化记牌器开关与锄大D排牌方式，牌桌按钮名与布局无变化 | 无需重跑牌桌截图脚本；更新 `docs/USER.md` 对应条款说明本机记忆行为。 |
| **用户设置 / 通知中心 / 管理员控制台**（第 2、3、4、6、7 条） | 顶栏补回首页按钮、隐私开关归位、拉黑陌生人、设备可读摘要、通知筛选分页跳转、管理员「我的安全」/全模块统计/强制下线/审计分页筛选 | 1. 全面更新 `docs/USER.md` 下列具体段落（**必须同步，缺一不算完成**）：<br>&nbsp;&nbsp;- **L29（锄大D线上对局）**：说明「按花色/按点数」排牌方式与记牌器一样本机会记住；<br>&nbsp;&nbsp;- **L57（用户设置）**：改为完整说明「个人资料（昵称 20 字内/会员状态）、好友与隐私（允许好友申请开关、查找、好友管理与拉黑）、邀请好友、账号安全」；<br>&nbsp;&nbsp;- **L63（好友关系）**：补充可在「收到申请」「查找结果」或「已拉黑」页直接拉黑非好友，拉黑后不向对方泄露状态；<br>&nbsp;&nbsp;- **L64（通知中心）**：补充「全部 / 未读」切换、点击通知直达对应设置页与「加载更多」分页；<br>&nbsp;&nbsp;- **L65（登录设备）**：补充设备/浏览器友好识别、登录与到期时间、可展开原始 UA、注销设备与退出其他设备二次确认；<br>&nbsp;&nbsp;- **L72（返回功能中心）**：补充用户设置与通知中心顶栏同样可点首页图标返回；<br>&nbsp;&nbsp;- **L76（修改密码）**：补充改密后自动跳回登录页并显示成功提示；<br>&nbsp;&nbsp;- **L88（加入德扑牌局）**：补充已登录用户自动带入账号昵称一键进入、房主可直接回到牌桌管理；<br>&nbsp;&nbsp;- **L96（掼蛋牌桌操作）**：说明记牌器显示/隐藏状态本机会记住；<br>&nbsp;&nbsp;- **L98–102（管理员功能）**：补充「我的安全」（改自己昵称/密码/设备）、概览与用户详情含全游戏和股票统计、强制下线、用户详情快捷带入重置密码、重置密码二次确认并通知目标用户、安全审计分页筛选与详情摘要。<br>2. 同步更新 `docs/DEVELOPER.md`（路由/接口速览与新增前端工具说明）和 `README.md`（功能概览）。<br>3. 关于是否新增 `client/scripts/capture-user-settings-guide.cjs` 截图脚本，见第 9 节 Q3（默认由 Playwright 验收截图留档，如主人要求补正式指南脚本则纳入前端线）。 |

---

## 7. 验收标准与回归测试清单

详细验收契约与可执行脚本见同目录下：
- [`future/user-settings-polish/acceptance/ACCEPTANCE.md`](../acceptance/ACCEPTANCE.md)
- [`future/user-settings-polish/acceptance/api-acceptance.cjs`](../acceptance/api-acceptance.cjs)（零污染临时库 Node.js 自动化黑盒验收脚本，覆盖全部后端条目）
- [`future/user-settings-polish/acceptance/curl-acceptance.sh`](../acceptance/curl-acceptance.sh)（针对 `--own-backend` 运行中开发容器的 curl 黑盒脚本）

### 核心验收门禁（合并前全部须 PASS）

1. **后端自动化黑盒验收**：`node future/user-settings-polish/acceptance/api-acceptance.cjs`（在 Node 20 容器内或 ABI 匹配的宿主机运行）全部 PASS（`AC-01` ~ `AC-08`）。
2. **后端全量测试 + 德扑权限与线上隐私专项回归（第 9 条强门禁）**：
   ```bash
   cd server && npm test
   # 重点确认以下套件零跳过、零失败：
   # - server/test/user-system.test.js
   # - server/test/invite-codes.test.js
   # - server/test/texas-holdem-api.test.js
   # - server/test/texas-holdem-online-api.test.js
   # - server/test/texas-holdem-online-privacy.test.js
   # - server/test/texas-holdem-bot.test.js
   # - server/test/texas-holdem-short-deck-api.test.js
   # - server/test/card-game-guides-and-scroll.test.js
   ```
3. **语法与构建门禁**：
   ```bash
   cd server && node -c app.js && node -c auth.js && node -c user-system.js && node -c invite-codes.js && node -c texas-holdem-routes.js
   cd client && npm run lint && npm run build
   ```
4. **前端 Playwright 验收（手机 390×844 / 390×664 WebKit + Chromium & 桌面 1280×800）**：逐项通过 `ACCEPTANCE.md` 的 `AC-11` ~ `AC-18`，检查无 `Invalid Date`、无横向溢出、无按钮遮挡、无控制台 error、无裸 `100vh`、Safari/WebKit 隐私模式禁用 `localStorage` 不白屏。
5. **红线自检**：确认 `git status` 无无关文件、`server/schema.sql` 与 `server/migrations/` 零改动、全仓无明文测试密码、未触碰生产库或共享 3002/5173 环境。

---

## 8. 风险与阻塞点

1. **宿主机 Node 与 `better-sqlite3` ABI 差异**：宿主机直接跑 `api-acceptance.cjs` 或 `npm test` 可能报 ABI 不匹配，须在 Node 20 开发容器（由 `--own-backend` 启动）内运行，避免影响共享 3002 容器。
2. **测试断言兼容性**：`GET /admin/audit-logs` 返回结构改为分页对象后，务必同步更新 `user-system.test.js` 和 `invite-codes.test.js`，否则 `npm test` 必然失败。
3. **德扑隐私回归风险**：改动 `GET /public/texas-holdem/:inviteToken` 绝不可把 session cookie 传给 `getActor`，否则同一浏览器中房主或已登录玩家打开无 token 链接会绕过 `participantToken` 泄露底牌。必须以 `texas-holdem-online-privacy.test.js` 全绿为底线。
4. **管理员测试账号验收**：普通用户测试账号 `simtest` 可由 AI 在 Playwright 中直接验证前端普通端；管理员控制台（第 7 条）的页面级 Playwright 验收需借助临时库/独立 `--own-backend` 副本或请主人协助，严禁在文档、脚本或提交中写入任何账号密码。
5. **并发分支冲突**：`fix/guandan-ui` 和 `feat/guandan-score-fe` 同时涉及 `GuandanOnlineTable.jsx` 与 `GuandanHome.jsx`，前端线改这两个文件务必最小化 diff（仅 ~5 行），合并前先核对 `master` 最新提交。

---

## 9. 待主人定的问题（均附默认值）

> 若主人未另行调整，前后端将按以下**默认值**直接推进。

1. **Q1（第 9 条）：全站账号昵称长度上限是统一收敛到 20 字，还是保留 30 字仅加提示？**
   - **默认值（推荐）**：**统一收敛到 1–20 个 Unicode 字符**（`Array.from` 计数），兼容已有 >20 字历史昵称（展示与登录不报错，仅修改/注册/管理员建号时生效），彻底消除三款牌类与德扑牌桌内的静默截断。
   - **备选**：保留 30 字符上限不变，仅修复 `Settings.jsx` UTF-16 与码点计数不一致，并在输入框下方注明「牌桌内最多显示 20 字，超出部分自动截断」。

2. **Q2（第 7 条）：`GET /admin/audit-logs` 返回体是否统一改为分页对象 `{ items, page, limit, total, totalPages }`？**
   - **默认值（推荐）**：**改为统一分页对象**（与 `GET /admin/users`、`GET /admin/invites` 一致），并同步更新后端两条旧单测（`user-system.test.js`、`invite-codes.test.js`）。
   - **备选**：保留旧路径返回数组，另起新接口或通过响应头传总数。

3. **Q3（CLAUDE.md 指南规范）：用户设置 / 通知中心 / 管理员控制台是否需要补独立截图脚本 `capture-user-settings-guide.cjs`？**
   - **默认值（推荐）**：德扑模块按规则**更新 `TexasHoldemGuide.jsx` 并重跑 `capture-texas-holdem-guide.cjs`**；用户设置/通知/管理员本身无站内折叠新手指南，本轮**完整更新 `docs/USER.md`、`docs/DEVELOPER.md`、`README.md`**，并用 Playwright 验收脚本留存 390px 与桌面端真实截图，不额外往设置页塞新手指南折叠块。
   - **备选**：新增 `client/scripts/capture-user-settings-guide.cjs`，将生成的真实页面截图嵌入 `docs/USER.md` 或设置页帮助说明。

4. **Q4（第 5 条）：`POST /friend-requests` 遇到拉黑时，是双向统一返回 `404 未找到用户`，还是区分「自己主动拉黑对方」？**
   - **默认值（推荐）**：**双向统一返回 `404 未找到用户`**，与现有 `GET /users/lookup` 100% 保持一致、零信息泄露。
   - **备选**：对方拉黑自己返回 `404 未找到用户`，自己主动拉黑对方返回 `409 你已拉黑该用户，请先在“已拉黑”列表中解除`。

5. **Q5（第 9 条）：已登录用户打开德扑邀请链接时，是预填昵称弹窗「一键确认进入」，还是免弹窗静默自动加入观战？**
   - **默认值（推荐）**：**保留轻量加入弹窗但自动预填账号昵称 + 一键「以 <昵称> 进入观战」按钮**（允许本次临时改名、避免误点链接就写入观战记录；房主打开额外展示「回到房主牌桌」直达按钮）。
   - **备选**：已登录非房主打开链接直接静默调用 `/join` 进入观战（少点一次，但每次打开链接即落库观战记录）。
