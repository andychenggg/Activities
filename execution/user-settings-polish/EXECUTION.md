# 用户设置体验修复（user-settings-polish）执行记录 — 前端线

- **分支**：`feat/user-settings-fe`（由 `feat/user-settings-polish` `dda43cd` 切出）
- **隔离工作区**：`/root/code/Activities-user-settings-fe`
- **负责范围**：第 1–9 条前端实现、指南文案/截图同步、`docs/USER.md` / `docs/DEVELOPER.md` / `README.md` 同步、生产构建与 Playwright 手机 390px + 桌面 1280×800 自测
- **Schema 版本**：保持 v21 不变（零 `server/` 改动）
- **状态**：前端线全部 1–9 条实现、构建、指南重截、文档同步与 Playwright 验收自测已完成
- **最后更新**：2026-12-16

---

## 一、已拍板决策（Q1 / Q2 / Q3 / Q5）落地说明

1. **Q1（昵称上限统一 1–20 字，按 Unicode 码点计数）**：
   - `Settings.jsx`（个人资料）、`Login.jsx`（邀请码注册）、`Admin.jsx`（创建用户、我的安全改昵称）、`TexasHoldemPublic.jsx`（游客入座）均移除原生 UTF-16 `maxLength`，统一使用 `Array.from(trimmed).length` 实时校验 1–20 字。
   - 输入 20 个 Emoji 显示 `20/20` 且允许保存；输入 21 个 Emoji 标红提示 `已超出上限（21/20，全站与牌桌统一最多 20 字）` 并禁用保存按钮。
   - 历史库中超过 20 字的旧昵称在个人资料和顶栏照常完整展示，不截断、不报错。
2. **Q2（管理员审计日志分页对象）**：
   - `client/src/api/api.js` 的 `adminGetAuditLogs(params)` 升级为支持 `{ page, limit, action, query }`（同时兼容旧数字参数）；
   - `Admin.jsx` 按 `{ items, page, limit, total, totalPages }` 对接筛选、翻页、可读 `metadata` 摘要与可折叠原始 JSON（并保留数组响应的防御性包装）。
3. **Q3（指南与截图同步）**：
   - 不新建用户设置截图脚本；
   - 更新 `client/src/components/texasHoldem/TexasHoldemGuide.jsx` 并完整重跑 `client/scripts/capture-texas-holdem-guide.cjs`，刷新全部 29 张 `client/public/guide/texas-holdem/*.jpg`；
   - 同步更新 `docs/USER.md`、`docs/DEVELOPER.md`、`README.md`，并在 `execution/user-settings-polish/screenshots/` 留存 20 张 Playwright 验收截图。
4. **Q5（主人最新拍板：已登录用户打开德扑邀请链接不弹窗自动进桌）**：
   - **覆盖 `PLAN.md` 默认的“弹窗预填一键确认”方案**：`TexasHoldemPublic.jsx` 在 `snapshot.mode === "join" && snapshot.logged_in === true` 时不弹出昵称输入框，自动调用一次 `POST /public/texas-holdem/:token/join`（请求体 `{}`，不传 `name`）以账号昵称直接进桌。
   - 处理自动 `join` 进行中的加载态（显示 `正在以 <昵称> 进入牌桌...`）和异常兜底（失败时展示清晰错误卡片、`重试进入`、房主 `回到房主牌桌` 与 `返回首页`，并通过 `autoJoinAttemptedRef` + `joinRequestRef` 防止 StrictMode 双触发或失败死循环）。
   - 房主（`snapshot.game_path` 非空）在自动加载态、异常态、线上牌桌（顶栏返回箭头 + 右上悬浮「回到房主牌桌」胶囊按钮）及线下牌桌（顶部提示条「回到房主牌桌」+ 返回箭头）均提供一键回到房主牌桌入口。
   - 未登录游客流程保持不变（弹昵称输入框，按 `Array.from` 校验 1–20 字后进入观战）。

---

## 二、第 1–9 条改动文件清单

### 新增文件
- `client/src/utils/dateTime.js`：`parseDbDate`（兼容 ISO-8601 UTC 与 SQLite `YYYY-MM-DD HH:MM:SS` UTC 串）与 `formatLocalDateTime`（消除 iOS Safari `Invalid Date` 与 UTC+8 偏移问题）。
- `client/src/utils/userAgent.js`：`parseUserAgent` 友好识别设备/系统（iPhone/iPad/Android/Mac/Windows/Linux）与浏览器/宿主（微信/Edge/Firefox/Chrome/Safari）。
- `client/src/utils/tablePref.js`：带 `try/catch` 的牌桌偏好工具，持久化斗地主/锄大D/掼蛋记牌器开关及锄大D排牌方式（`rank` / `suit`）。
- `client/src/components/AccountSecurityPanel.jsx`：`Settings.jsx`「账号安全」与 `Admin.jsx`「我的安全」共用的改密与登录设备管理组件（密码显隐、`autoComplete`、一致性即时校验、友好 UA 摘要、登录/到期时间、折叠原始 UA、注销单台设备与退出其他设备二次确认及禁用/反馈）。

### 修改文件
- `client/src/utils/guidePref.js`：集中定义 7 模块 `GUIDE_PREF_KEYS` 与德扑旧 key `TEXAS_HOLDEM_LEGACY_GUIDE_KEY`，提供带 `try/catch` 的读写与旧 key 无感迁移。
- `client/src/utils/membership.js`、`client/src/utils/invites.js`：接入 `parseDbDate` / `formatLocalDateTime` 兜底解析。
- `client/src/api/api.js`：删除死代码 `checkAuth`；新增 `adminRevokeUserSessions(id)`；升级 `adminGetAuditLogs(params)`。
- `client/src/App.jsx`：`/settings/*` 与 `/notifications` 纳入 `isWorkspace` 补回顶栏首页按钮；补全 6 个顶层公开入口对 `/auth/status` 的短路条件；新增 `handleSessionEnded(notice)` 与 `sessionNotice` 状态传给 `<Login>`，改密/注销当前设备后不再重复发 `/logout` 并稳定展示绿色提示（兼容 React Router v7 `startTransition`）。
- `client/src/pages/Login.jsx`：移除裸 `axios` 和 `console.log("登录成功")`；登录/注册改为 `<form>`；新增 `formatAuthError` 按断网/429/503/5xx/403/4xx 区分报错；注册页增加确认密码实时不一致校验与 1–20 字昵称校验；展示来自 `App.jsx` 或 `location.state?.notice` 的成功提示条。
- `client/src/pages/Settings.jsx`：个人资料昵称收口至 1–20 字（`Array.from`）；「好友隐私」开关迁移至「好友与隐私」顶部（使用 MUI 7 `slotProps.input` 保证 `role="switch"` 与 `aria-label`）；支持 `?tab=friends|incoming|outgoing|blocked` 直达；重构 `UserRow` 为 flex 布局防 390px 下 3 按钮遮挡长昵称；补齐收到申请、查找结果、已拉黑 Tab 直接拉黑非好友；`SecuritySettings` 复用 `AccountSecurityPanel`。
- `client/src/pages/Notifications.jsx`：补齐 `admin_password_reset` / `admin_sessions_revoked` 文案；实现按类型点击标已读并直达目标设置页与子 Tab（已读亦可点）；接入「全部 / 未读」切换与 `cursor` 30 条分页「加载更多」；补齐错误 `Alert` 与 `<SiteFooter />`。
- `client/src/pages/Admin.jsx`：新增第 6 个 Tab「我的安全」（改自己昵称 + `AccountSecurityPanel`）；概览拆分「用户与社交」「牌局与账本」两组展示新增 8 项统计；审计日志对接分页对象、按操作类型与关键字筛选、人类可读 `metadata` 摘要与折叠 JSON；用户查询回车检索、角色中文化、详情弹窗补齐 7 项模块统计 + 本地时间 +「强制下线」+「去重置密码」快捷带入；邀请码搜索回车与使用者 Chip 显 `昵称 (@用户名)`；创建用户与重置密码表单补显隐、一致性校验、防连点及重置二次确认弹窗。
- `client/src/pages/{Accounting,BigTwo,DouDizhu,Guandan,TexasHoldem,ChineseEightBall,ChaseScore}Home.jsx`：统一接入 `guidePref.js`，修复德扑隐私模式无 `try/catch` 抛错与掼蛋有牌局默认展开问题。
- `client/src/components/{douDizhu,bigTwo,guandan}/online/*OnlineTable.jsx`：统一接入 `tablePref.js`，补齐掼蛋记牌器开关与锄大D按花色/按点数排序持久化。
- `client/src/pages/TexasHoldemPublic.jsx`：按 Q5 实现已登录用户免弹窗自动 `join`、加载与错误重试兜底、房主「回到房主牌桌」入口及游客 1–20 字昵称校验。
- `client/src/components/texasHoldem/TexasHoldemGuide.jsx` + `client/public/guide/texas-holdem/*.jpg`（29 张重截）+ `docs/USER.md`、`docs/DEVELOPER.md`、`README.md`。

---

## 三、并发高风险文件最小改动清单（PLAN.md 第 5 节）

1. `client/src/components/guandan/online/GuandanOnlineTable.jsx`（共 +3 / -2 行，未触碰任何布局、排序或无关代码）：
   - 第 34 行：新增 `import { readCounterPref, writeCounterPref } from "../../../utils/tablePref";`
   - 第 124 行：`useState(true)` 改为 `useState(() => readCounterPref("guandan", true))`
   - 第 459 行：记牌器按钮 `onClick` 改为写入 `writeCounterPref("guandan", next)`
2. `client/src/pages/GuandanHome.jsx`（共 +6 / -8 行，未触碰列表、按钮和新建弹窗）：
   - 第 29 行：新增 `import { GUIDE_PREF_KEYS, readGuidePref, writeGuidePref } from "../utils/guidePref";`
   - 第 48–56 行：将 `guideOpen` / `toggleGuide` 替换为 `readGuidePref(GUIDE_PREF_KEYS.guandan)`、`guidePref ?? (!loading && !error && games.length === 0)` 与 `writeGuidePref`

---

## 四、构建、单测与 Playwright 自测结果

### 1. 构建、Lint 与指南测试（真实命令执行）
- `cd client && npm run lint`：**0 errors**（仅 1 条既有无关文件 `PersonTable.jsx` warning）。
- `cd client && npm run build`：**通过**，生产包正常构建完成。
- `cd server && node --test test/card-game-guides-and-scroll.test.js`：**2/2 PASS**（校验掼蛋独立滚动无裸 `100vh`，以及 4 个牌桌游戏指南四分类与截图文件全部存在）。
- `NODE_PATH=/root/code/qmt_web/quanti/dashboard/web/node_modules node client/scripts/capture-texas-holdem-guide.cjs`：**通过（exit 0，真实临时 SQLite 后端驱动）**，成功刷新全部 29 张德扑指南截图（含 `step-join.jpg`、`online-sit.jpg` 等）。
- 红线检查：`git diff feat/user-settings-polish -- server/` 为空；改动前端文件 0 处裸 `100vh`；`api.checkAuth`、`Login.jsx` 裸 `axios` 与 `console.log("登录成功")` 均已清除。

### 2. Playwright 全量验收自测（`AC-11` ~ `AC-18`，手机 `390×844` WebKit/Chromium + 桌面 `1280×800` Chromium）
> **验证口径说明**：因后端线由 Neon high 在独立分支并行开发、尚未合并至本分支，Playwright 自测在独立空闲端口 `5176` 启动本 worktree Vite，并通过 `page.route()` 严格按 `PLAN.md` 第 4.2 节冻结接口契约与 Q1/Q2/Q5 决策模拟接口响应（`capture-texas-holdem-guide.cjs` 则运行在真实临时 SQLite 后端上）。待前后端合入同一分支后，由独立测试节点对接真实后端执行联调与黑盒验收。

| 验收项 | 浏览器与视口 | 验证类型 | 结果与摘要 |
|---|---|---|---|
| **AC-11** | WebKit `390×844` + Chromium `1280×800` | 冻结契约 mock（同时注入 ISO UTC 与裸 SQLite UTC 串） | **PASS**：`/settings/security`、`/notifications`、`/admin` 概览/列表/用户详情均 0 `Invalid Date` / 0 `NaN` / 0 裸串，UTC+8 本地时间准确显示 `11:00`。 |
| **AC-12** | Chromium `390×844` + `1280×800` | 冻结契约 mock | **PASS**：`/login` 与 `/register` 含 `<form>` 与 `type="submit"`，用户名框 Enter 提交触发；`503`/`429`/`401`/断网分别显示对应中文提示；改密跳 `/login` 展示绿色成功条且 0 次 `POST /logout`；`?doudizhu`/`?bigtwo`/`?guandan` 0 次 `/auth/status`。 |
| **AC-13** | Chromium `390×844` + `1280×800` | 冻结契约 mock | **PASS**：5 个设置/通知页均显示顶栏首页按钮且可回 `/`；隐私开关已移出个人资料至「好友与隐私」顶部并刷新持久；390px 收到长昵称 3 按钮行 0 溢出 0 重叠；收到/查找/已拉黑三处直接拉黑非好友均通过。 |
| **AC-14** | WebKit `390×844` + Chromium `1280×800` | 冻结契约 mock | **PASS**：友好 UA（`iPhone · Safari`、`Mac · Chrome`）、「当前设备」Chip、三项时间、默认折叠长 UA 与展开不溢出；退出其他设备确认后提示成功且仅剩 1 台时禁用；退出当前设备确认后跳登录页且 0 `/logout`；改密显隐、`autoComplete` 与不一致禁用通过。 |
| **AC-15** | Chromium `390×844` + `1280×800` | 冻结契约 mock | **PASS**：30→35 条「加载更多」无重复；全部/未读筛选准确；点击 `friend_request` / `invite_code_used` / `membership_activated` / 已读 `admin_sessions_revoked` 均直达对应设置页与子 Tab；500 展示错误条不卡死；底部含 `<SiteFooter />`。 |
| **AC-16** | Chromium `390×844` + `1280×800` | 冻结契约 mock | **PASS**：6 Tab 含「我的安全」（改管理员昵称顶栏同步更新 + 复用安全面板）；概览/用户详情展示新增全模块统计；搜索回车、中文角色、邀请码使用者 `昵称 (@用户名)`；强制下线（0 会话禁用）、去重置密码自动带入、重置二次确认、审计筛选/分页/摘要/JSON 展开全通过。 |
| **AC-17** | WebKit `390×844` + Chromium `1280×800` | 冻结契约 mock + 隐私模式异常注入 | **PASS**：`localStorage` 全部抛 `SecurityError` 时 7 个首页 0 运行错误可正常渲染与开合指南；德扑旧 key `scorehub:texas-holdem:guide-open="0"` 兼容收起并迁移至标准 key；掼蛋有局默认收起；掼蛋记牌器隐藏与锄大D「按花色」排序刷新后均保持。 |
| **AC-18** | Chromium `390×844` + `1280×800` | 冻结契约 mock（德扑公开入口）+ 真实临时后端（指南截图） | **PASS**：已登录非房主打开链接免弹窗自动 `join`（不传 `name`）；房主打开免弹窗并展示「回到房主牌桌」；自动 `join` 409 失败展示清晰错误卡片与「重试进入」不死循环；未登录游客照常弹窗输入昵称；20 Emoji 可保存、21 Emoji 标红禁用、28 字历史昵称正常展示。 |

### 3. 验收截图清单（共 20 张，位于 `execution/user-settings-polish/screenshots/`）
- `ac11-webkit-390-security.png`、`ac11-webkit-390-notifications.png`、`ac11-desktop-1280-admin.png`
- `ac12-desktop-1280-login-503.png`、`ac12-mobile-390-login-notice.png`
- `ac13-mobile-390-friends-incoming.png`、`ac13-mobile-390-friends-blocked.png`、`ac13-desktop-1280-friends.png`
- `ac14-webkit-390-security-ua.png`
- `ac15-mobile-390-notifications.png`、`ac15-desktop-1280-notifications.png`
- `ac16-desktop-1280-admin-overview.png`、`ac16-desktop-1280-admin-user-detail.png`、`ac16-mobile-390-admin-security.png`
- `ac17-webkit-390-texas-privacy.png`、`ac17-desktop-1280-guandan-collapsed.png`
- `ac18-mobile-390-texas-host.png`、`ac18-desktop-1280-texas-error.png`、`ac18-mobile-390-texas-guest.png`、`ac18-mobile-390-profile-emoji.png`

---

## 五、与计划（`PLAN.md` / `ACCEPTANCE.md`）不一致的地方

1. **Q5（德扑已登录用户打开邀请链接行为，主人最新拍板覆盖 `PLAN.md` 第 3 节第 9 条及 `ACCEPTANCE.md` AC-18 ①②）**：
   - `PLAN.md` 原默认方案为“保留轻量加入弹窗但预填账号昵称 + 一键确认按钮”；按主人最新拍板，实际改为**已登录用户打开链接不弹窗、直接自动调用 `POST /join`（不传 `name`）用账号昵称进入观战**，并补齐自动进桌加载态、异常报错重试卡片，以及房主（`game_path` 非空）在牌桌页与加载/异常页的「回到房主牌桌」入口。
   - 因此独立测试节点后续验收 `AC-18` ①② 时，应按主人最新 Q5 口径验收“免弹窗自动进桌 + 房主回到房主牌桌按钮”，而非旧弹窗预填文案。
2. **Q1（全站昵称上限，确认采用 `PLAN.md` 方案 A）**：
   - 统一收敛至 1–20 个 Unicode 码点（`Array.from` 计数），所有昵称输入框移除原生 UTF-16 `maxLength` 以确保 20 个 Emoji 可正常输入与保存，历史超长昵称照常展示。
3. **改密/注销当前设备后的登录页提示传递机制（实现细节优化）**：
   - 实测发现 React 19 + React Router v7 默认 `startTransition` 下，若仅靠 `location.state.notice`，`setLoggedIn(false)` 先触发 `<Route path="*" element={<Navigate to="/login" state={{ from: location }} />} />` 会覆盖 `state.notice`。因此在 `App.jsx` 同步维护 `sessionNotice` 状态并作为 prop 传给 `<Login>`（同时保留对 `location.state?.notice` 的兼容），确保任何情况下都能稳定显示绿色成功提示且刷新后不残留。
4. **未改动 `server/` 目录**：
   - 严格遵循双线文件互斥边界，本分支未触碰任何 `server/` 源码或测试文件；`AC-11` ~ `AC-18` 的自测接口为基于 `PLAN.md` 第 4.2 节冻结契约的 Playwright mock 验证，待与 `feat/user-settings-be` 合并后进行端到端联调验收。
