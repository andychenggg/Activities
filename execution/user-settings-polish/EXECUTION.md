# 用户设置体验修复（user-settings-polish）— 后端线执行记录

- **关联计划**：`future/user-settings-polish/plan/PLAN.md`
- **验收契约**：`future/user-settings-polish/acceptance/ACCEPTANCE.md`、`future/user-settings-polish/acceptance/api-acceptance.cjs`
- **负责**：后端线实现与单测验收（独立后端工作区）
- **工作区与分支**：`/root/code/Activities-user-settings-be`（分支 `feat/user-settings-be`，基于 `feat/user-settings-polish` 基线 `dda43cd` 切出）
- **Schema 版本**：保持 **v21** 不变（零 schema / migration 变更）
- **状态**：后端线（第 1、4、5、7、9 条）实现、单元测试与黑盒验收全部通过，已完成本地提交，等待与前端线汇总联调及独立验收。
- **最后更新**：2026-12-16

## 计划步骤（后端线）

1. 第 1 条后端：修复 `server/auth.js` 非 UTC 时间解析偏差，统一格式化 `server/user-system.js` 全部 9 个用户系统接口的时间字段为 ISO-8601 UTC（空值为 `null`）。
2. 第 4 条后端：`server/auth.js` 对 `user_agent` 去空白并截断至 512 字符；`server/app.js` 登录事务内清理同浏览器旧会话；`server/user-system.js` 校验 `POST /me/password` 入参类型防 500。
3. 第 5 条全部：`server/app.js` 统一管理员建号用户名规则与大小写不敏感查重，重置密码支持 `.trim()`、非字符串校验并写 `admin_password_reset` 通知；`server/user-system.js` 落实拉黑加好友双向统一 `404`（Q4）与管理员社交读写隔离。
4. 第 7 条后端：扩展 `GET /admin/stats`（+8 项）与 `GET /admin/users/:id`（+7 项）；新增 `DELETE /admin/users/:id/sessions`（强制下线 + 自踢拦截 + 审计 + 通知）；升级 `GET /admin/audit-logs` 返回统一分页对象 `{ items, page, limit, total, totalPages }`（Q2）并支持 `action` / `query` 筛选。
5. 第 9 条后端：全站昵称长度收口为 1–20 个 Unicode 码点（`Array.from` 计数），兼容历史 >20 字账号正常登录与展示，核对三款线上牌类桌与德扑均按 20 Unicode 码点安全截断（不拆断代理对）；`GET/POST /public/texas-holdem/:inviteToken`（含 `/join` 与 `/commands` 快照）附加 `logged_in`、`logged_in_nickname`、`game_path`，已登录用户 `POST /join` 缺省 `name` 自动采用截断后的账号昵称，且严守 `getActor` 仅认 `participantToken` 的隐私边界。
6. 同步更新受 Q2 影响的旧单测并补充第 1、4、5、7、9 条全覆盖单测，跑通全量 `npm test` 与 `--own-backend` 容器构建、`api-acceptance.cjs` 验收。

## 已完成

- [x] 创建严格隔离的后端 worktree `/root/code/Activities-user-settings-be`（分支 `feat/user-settings-be`），核实基线提交包含 `dda43cd`。
- [x] **第 1 条后端**：`server/auth.js` 引入 `timestampMs` 修复 `expires_at` / `last_seen_at` 在非 UTC 宿主机下的解析偏差；`server/user-system.js` 引入 `isoTimestamp` 覆盖 `GET /me`、`GET /me/sessions`、`GET /friends`、`GET /friend-requests`、`GET /blocks`、`GET /notifications`、`GET /admin/users`、`GET /admin/users/:id`、`GET /admin/audit-logs` 全部时间字段。
- [x] **第 4 条后端**：`server/auth.js` 增加 `MAX_USER_AGENT_LENGTH = 512` 截断与空白归一化；`server/app.js` 在 `POST /login` 事务内删除当前请求携带的旧会话；`server/user-system.js` 在 `POST /me/password` 增加字符串类型校验避免非字符串入参触发 500。
- [x] **第 5 条全部**：`server/app.js` 在 `POST /admin/users` 复用 `validateRegistrationUsername`、`normalizeNickname` 并增加 `LOWER(username)` 大小写不敏感查重，在 `POST /admin/users/reset-password` 增加字符串校验、`.trim()` 与 `admin_password_reset` 通知；`server/user-system.js` 调整 `POST /friend-requests` 校验顺序实现双向拉黑统一返回 `404 未找到用户`（Q4），并在 `GET /users/lookup`、`POST /friend-requests`、`POST /blocks` 过滤 `role = 'user'` 且拦截管理员调用（403）。
- [x] **第 7 条后端**：`server/user-system.js` 扩展 `GET /admin/stats` 新增 8 项全站统计、扩展 `GET /admin/users/:id` 新增 7 项单用户统计、新增 `DELETE /admin/users/:id/sessions`、升级 `GET /admin/audit-logs` 返回 `{ items, page, limit, total, totalPages }`（Q2）并支持 `action`/`query` 筛选。
- [x] **第 9 条后端**：
  - `server/user-system.js` 新增并导出 `MAX_NICKNAME_LENGTH = 20` 与 `truncateNickname`，将 `normalizeNickname` 与 `PATCH /me/profile` 报错文案统一至 `1-20` Unicode 码点；`server/invite-codes.js` 与 `server/app.js` 同步复用并校验非字符串昵称。
  - 核查三款牌类线上路由（`server/dou-dizhu-online-routes.js`、`server/big-two-online-routes.js`、`server/guandan-online-routes.js`）均已使用 `Array.from(...).slice(0, 20).join('')` 按 20 Unicode 码点安全截断，无需额外修改（同时避免与 `fix/guandan-backend` 冲突），并在单测中覆盖历史 25 Emoji 昵称的建局与入座截断验证。
  - `server/texas-holdem-routes.js` 建局房主名改用 `truncateNickname` 截断至 20 码点；新增 `buildPublicAuthMeta` 为 `GET /public/texas-holdem/:inviteToken`、`POST /join` 与 `POST /commands` 响应附加 `logged_in`、`logged_in_nickname`、`game_path`；`POST /join` 支持已登录用户缺省或空白 `name` 时自动使用截断后的账号昵称；`getActor` 在公开路由仍只接收 `{}` 与 `participantToken`，严守底牌与行动权限边界。
- [x] 同步更新 `server/test/user-system.test.js`、`server/test/invite-codes.test.js` 的 Q2 审计分页断言，并补充第 1、4、5、7、9 条回归单测及 `server/test/texas-holdem-online-api.test.js`、`server/test/texas-holdem-online-privacy.test.js` 用例。
- [x] 完成全部后端单测、语法检查、`--own-backend` Docker 容器构建与存活检查及 `api-acceptance.cjs` 验收，测试结束后已清理临时容器与副本库。

## 待办

- [ ] 由协调节点合并后端线（`feat/user-settings-be`）与前端线分支，执行前后端联调、指南截图核查与独立黑盒验收（`AC-01` ~ `AC-18`）。

## 涉及文件

- 后端源码（与 `PLAN.md` 第 4.1 节后端独占边界 100% 一致）：
  - `server/auth.js`
  - `server/user-system.js`
  - `server/app.js`
  - `server/invite-codes.js`
  - `server/texas-holdem-routes.js`
- 后端测试：
  - `server/test/user-system.test.js`
  - `server/test/invite-codes.test.js`
  - `server/test/texas-holdem-online-api.test.js`
  - `server/test/texas-holdem-online-privacy.test.js`
- 执行记录：
  - `execution/user-settings-polish/EXECUTION.md`
- 未改动（红线确认）：`server/schema.sql`、`server/migrations/`、`server/server.Dockerfile`、`future/`、`client/`。

## 与 PLAN.md 对照说明

- 与 `PLAN.md` 第 4 节冻结契约 **100% 保持一致**，无任何契约偏差。
- 主人定稿项落地明细：
  - **Q1（昵称上限）**：按 `PLAN.md` 方案 A 收口到 1–20 个 Unicode 码点（`Array.from` 计数），`PATCH /me/profile`、`POST /register`、`POST /admin/users` 均统一校验并拒绝非字符串与超长值；历史 >20 字账号照常展示与登录；三款线上桌（原已按 `Array.from(...).slice(0, 20)` 实现）与德扑（本次补齐建局与公开链接昵称截断）均按 20 码点安全截断、不拆断代理对。
  - **Q2（审计日志分页）**：`GET /admin/audit-logs` 返回 `{ items, page, limit, total, totalPages }`，同步更新旧单测。
  - **Q4（拉黑加好友响应）**：`POST /friend-requests` 遇双向拉黑统一返回 `404 { error: '未找到用户' }`，与 `GET /users/lookup` 及目标不存在响应一致。
  - **第 9 条补充决策 2（德扑公开链接免填昵称直接进桌）**：后端已按冻结契约返回 `logged_in`、`logged_in_nickname`、`game_path`（仅房主非 `null`），`POST /public/texas-holdem/:inviteToken/join` 对已登录用户缺省/空白 `name` 自动使用 20 码点截断后的账号昵称，完全兼容前端「已登录免弹窗直接进桌」或「预填确认」两种交互；`getActor` 始终仅认 `participantToken`，不通过登录 Cookie 暴露底牌或行动权限。

## 验证结果

1. **语法检查**：
   - 命令：`cd /root/code/Activities-user-settings-be/server && node -c app.js && node -c auth.js && node -c user-system.js && node -c invite-codes.js && node -c texas-holdem-routes.js`
   - 结果：全部通过（退出码 0）。
2. **全量后端单元测试**：
   - 命令：`cd /root/code/Activities-user-settings-be/server && npm test`
   - 结果：**292/292 通过**（`tests 292, pass 292, fail 0, cancelled 0, skipped 0, todo 0`，耗时 ~23.3s），涵盖 `user-system.test.js`、`invite-codes.test.js`、`texas-holdem-api.test.js`、`texas-holdem-online-api.test.js`、`texas-holdem-online-privacy.test.js`、`texas-holdem-bot.test.js`、`texas-holdem-short-deck-api.test.js`、`card-game-guides-and-scroll.test.js` 等全部套件。
3. **`--own-backend` 隔离容器与黑盒验收 `api-acceptance.cjs`**：
   - 在独立 Compose 项目 `activities-dev-wt-activities-user-settings-be`（映射 `127.0.0.1:3003`，独立开发库副本 schema v21，完整性 `ok`，外键问题 `0`）中构建并启动 `server` 容器，验证实时接口：`GET /auth/status` HTTP 200，`GET /admin/stats`、`GET /admin/audit-logs`、`DELETE /admin/users/1/sessions` 匿名访问均 HTTP 401。
   - 在 `--own-backend` Node 20 容器内及宿主机 Node 20 分别运行冻结的 `node future/user-settings-polish/acceptance/api-acceptance.cjs`（未修改脚本）：
     - `AC-01` PASS、`AC-02` PASS、`AC-03` PASS、`AC-04` PASS、`AC-05` PASS、`AC-06` PASS、`AC-07` PASS
     - **汇总：PASS=7 FAIL=0**。
   - 验收完成后已执行 `docker compose -p activities-dev-wt-activities-user-settings-be -f docker-compose.dev.yml down` 并删除临时 `server/db-data-dev/`。

## 阻塞点与恢复提示

- 当前后端线无阻塞项。
- 后续合并进入 `feat/user-settings-polish` 或 `master` 时，注意 `server/app.js` 仅修改了原有 `user-system`/`invite-codes` 解构引入及 L66–175 登录/管理员路由，未触碰 L176 之后的业务路由注册区，与并发分支（`feat/mahjong-score-backend`、`feat/guandan-score-backend`）区域完全错开。
