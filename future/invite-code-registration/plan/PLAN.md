# 允许邀请码进行注册

负责：Gemini
工作区：`/root/.gemini/antigravity/worktrees/Activities/allow_invite_code_registration`（分支 `allow_invite_code_registration`）
计划改动的主要文件：
- 数据库与 Migration：`server/schema.sql`、`server/migrations/index.js`
- 后端模块：`server/invite-codes.js`（新增，邀请码纯校验/配额计算与路由）、`server/user-system.js`（管理员用户详情/统计扩展）、`server/app.js`、`server/server.Dockerfile`
- 前端接口与页面：`client/src/api/api.js`、`client/src/App.jsx`、`client/src/pages/Login.jsx`、`client/src/pages/Settings.jsx`、`client/src/pages/Admin.jsx`、`client/src/pages/Notifications.jsx`
- 生产部署模板：`release-sh/nginx/flowbyte.page.conf`
- 测试与文档：`server/test/migrations.test.js`、`server/test/invite-codes.test.js`（新增）、`README.md`、`docs/USER.md`、`docs/DEVELOPER.md`、`CLAUDE.md`
schema：基于当前 `master`（v16）开发时暂定占用 v17；注：未合并分支 `claude/online-dou-dizhu-51af96`（v17）与 `claude/online-big-two-d6450b`（v18）已预占版本号，合并回 `master` 时按实际合并顺序顺延版本号并重跑 migration 测试，未合并前绝不迁移共享开发库。

状态：已在 worktree 分支完成实现、后端测试、前端构建、Nginx 校验与 Playwright 桌面/移动端端到端验收，待审阅后合并（执行记录见 `execution/invite-code-registration/EXECUTION.md`）

---

## 目标与非目标

### 目标
1. **邀请码公开自助注册**：未登录访客可凭有效邀请码自助注册普通用户账号（`role = 'user'`），支持通过带邀请码参数的分享链接直达注册表单，注册成功后自动建立登录会话进入功能中心（Dashboard）。
2. **全员分级发码与配额控制**：
   - **管理员**：无数量与次数限制，可创建单次、指定次数或不限次数的邀请码，管理全站邀请码，并可在后台调整单个普通用户的邀请总额度。
   - **普通登录用户（含有效会员）**：可在“用户设置 → 邀请好友”中按个人可邀请总人数配额（默认普通用户 **3 人**、有效会员 **10 人**）生成邀请码、复制分享链接、查看已邀请用户并撤销未用完的邀请码以释放剩余名额。
3. **原子核销与安全防护**：邀请码校验、次数扣减、用户创建、使用记录与审计日志在同一 SQLite 事务中原子完成；注册接口纳入来源白名单校验与生产 Nginx 按 IP 限流（防暴力枚举邀请码与批量注册）。

### 非目标
- 不开放无邀请码的完全自由注册。
- 不允许通过邀请码注册管理员账号（`admin`），也不在注册时自动赠送会员（仅在使用普通用户邀请码注册时自动成为好友，管理员发码不建立好友关系）。
- 不引入短信、邮箱验证码或第三方 OAuth 登录。

---

## 已确认信息

1. **发码权限与配额规则**：
   - 所有已登录用户均可生成邀请码；管理员无限制。
   - 普通账号（`role = 'user'`）按**可邀请总人数（名额）**限额：
     - 默认总额度：普通用户 `3` 人，有效会员（`membership.is_member === true`）`10` 人。
     - 管理员可在后台为单个普通用户设置自定义总额度（`invite_quota_override`：`0..1000`），或恢复默认规则（`NULL`）。
     - 普通用户**不可**设置“不限次数”（`max_uses = NULL`）；其名额占用公式为：
       - `已使用名额（used_slots）` = 本人创建的所有邀请码 `used_count` 之和（已成功注册的人数，永久计入）。
       - `预留待用名额（reserved_slots）` = 本人创建的**当前有效**邀请码（未撤销、未过期且 `used_count < max_uses`）的剩余可用次数 `SUM(max_uses - used_count)`。
       - `剩余可分配名额` = `max(0, 生效总额度 - used_slots - reserved_slots)`。
       - 当普通用户撤销某个未用完的邀请码，或该邀请码自然过期后，未消耗的剩余次数自动从 `reserved_slots` 释放回剩余可分配名额。
2. **邀请码次数、有效期与备注**：
   - 创建邀请码时默认单次有效（`max_uses = 1`）。
   - 管理员可选：`1 次`、`指定次数（1..1000）` 或 `不限次数（NULL）`；普通用户可选：`1..剩余可分配名额`。
   - 创建时可选设置过期时间（如快捷 7 天、30 天、自定义日期或永不过期）及备注（最多 100 个字符）。
3. **注册流程与分享链接**：
   - 支持注册分享链接（如 `/register?invite=XXXX` 或 `/login?invite=XXXX`，其他未登录路径携带 `?invite=XXXX` 跳转登录页时也保留邀请码参数），打开后自动切至注册视图并预填邀请码。
   - 注册成功后服务端直接签发 `scorehub_session` 登录 cookie（如请求携带旧会话则一并注销），前端自动进入功能中心（Dashboard）；使用普通用户邀请码注册时，在同事务内自动与邀请人建立双向好友关系（`friendships`）并通知双方。
   - 若浏览器已处于登录状态时打开 `/register?invite=XXXX`（或 `/login?invite=XXXX`），展示明确提示页，提供“退出当前账号并去注册”（退出后自动保留邀请码）或返回首页/控制台两个选项。
4. **自助注册字段校验**：
   - **用户名**：去除首尾空格后为 `3-24` 位字母、数字、下划线 `_` 或连字符 `-`（`/^[A-Za-z0-9_-]{3,24}$/`）；注册查重按大小写不敏感（`LOWER(username)`）拦截冲突，避免产生仅大小写不同的混淆账号。
   - **昵称**：可选，未填时默认使用用户名；填写时长度 `1-30` 个字符（复用 `normalizeNickname`）。
   - **密码**：需两次输入一致，复用 `validatePassword`（至少 8 个字符、不超过 72 个 UTF-8 字节），`bcrypt`（cost 10）哈希存储。

---

## 待确认问题

- 无核心阻塞问题。以下两项采用默认实现细节，审阅时如需调整请告知：
  1. **会员到期后的已发邀请码行为**：当有效会员（默认额度 10）已发出邀请码后会员自然到期（默认额度回落为 3）时，仅冻结其继续新发邀请码的剩余额度（`max(0, 3 - occupied)`），此前已发出且未撤销/未过期的邀请码仍可正常核销（管理员也可随时在后台撤销）。
  2. **邀请码字符串格式**：使用 `crypto.randomInt` 从去混淆大写字母数字集 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`（排除 `0/O/1/I`，共 32 字符）生成 8 位随机码（约 $1.1 \times 10^{12}$ 种组合，展示可写作 `XXXX-XXXX` 或 8 位大写码，校验时忽略空格与 `-` 并自动转大写）。

---

## 实施计划

### 1. 数据库 Schema 与显式 Migration
- 修改 `server/schema.sql` 与 `server/migrations/index.js`：
  - `users` 表新增列 `invite_quota_override INTEGER CHECK (invite_quota_override IS NULL OR (invite_quota_override >= 0 AND invite_quota_override <= 1000))`。
  - 新增 `invite_codes` 表：
    - `id`、`code`（`TEXT UNIQUE NOT NULL`）、`created_by_user_id`（外键关联 `users.id ON DELETE CASCADE`）
    - `max_uses`（`INTEGER`，`NULL` 表示不限次数，否则 `>= 1`）、`used_count`（`INTEGER NOT NULL DEFAULT 0`）
    - `note`（`TEXT`）、`expires_at`（`DATETIME`）、`revoked_at`（`DATETIME`）、`revoked_by_user_id`（外键关联 `users.id ON DELETE SET NULL`）
    - `created_at`、`updated_at`
  - 新增 `invite_code_uses` 表：
    - `id`、`invite_code_id`（外键关联 `invite_codes.id ON DELETE CASCADE`）、`used_by_user_id`（`INTEGER UNIQUE NOT NULL`，外键关联 `users.id ON DELETE CASCADE`）、`used_at`
  - 新增索引：`idx_invite_codes_creator_created`、`idx_invite_code_uses_code`。
  - 更新 `getTableCounts` 与 `server/test/migrations.test.js`。

### 2. 后端邀请码与公开注册模块
- 新增 `server/invite-codes.js`（并在 `server/server.Dockerfile` 同步增加 `COPY` 行）：
  - **纯函数与配额计算**：邀请码生成与规范化、状态实时判定（`active` / `exhausted` / `expired` / `revoked`，沿用 `membership.js` 的 `timestampMs` 时间解析）、普通用户生效额度与 `used_slots` / `reserved_slots` / `remaining_slots` 汇总。
  - **公开接口**：
    - `POST /register`：参数校验 → 在 `db.transaction()` 内原子校验邀请码可用性、校验用户名大小写不敏感唯一性、插入 `users`（`role = 'user'`）、原子递增 `invite_codes.used_count`、插入 `invite_code_uses`、写入 `audit_logs`（`user.registered_with_invite`）、向普通用户邀请人发送站内通知（`invite_code_used`）、创建 `sessions` 并设置 `scorehub_session` cookie。
  - **普通用户登录接口**（`requireLogin`，仅 `role = 'user'` 或通用个人视角）：
    - `GET /me/invites`：返回本人配额摘要与本人创建的邀请码列表（含每个码已注册的用户 `username`/`nickname`/`used_at`）。
    - `POST /me/invites`：在事务中核算剩余可分配名额并创建邀请码（禁止 `max_uses = NULL`，超额返回 400/409），写入 `audit_logs`（`invite.created`）。
    - `POST /me/invites/:id/revoke`：仅允许撤销本人创建且当前仍有效的邀请码，释放未用名额，写入 `audit_logs`（`invite.revoked`）。
  - **管理员接口**（`requireLogin`, `requireAdmin`）：
    - `GET /admin/invites`：分页查询全站邀请码（支持按状态、关键词筛选），附带创建者信息与已注册用户列表。
    - `POST /admin/invites`：创建管理员邀请码（支持单次、多次或不限次数 `max_uses = NULL`），写入 `audit_logs`（`admin.invite_created`）。
    - `POST /admin/invites/:id/revoke`：撤销全站任意有效邀请码，写入 `audit_logs`（`admin.invite_revoked`）。
    - `PATCH /admin/users/:id/invite-quota`：设置或清除（恢复默认）指定普通用户的 `invite_quota_override`，写入 `audit_logs`（`admin.invite_quota_updated`）并向目标用户发送通知（`invite_quota_updated`）。
- 扩展 `server/user-system.js`：
  - `GET /admin/stats` 增加 `activeInviteCodes` 与 `invitedUsers` 统计字段。
  - `GET /admin/users/:id` 返回该用户的邀请配额快照（默认额度、自定义覆盖值、已用名额、预留名额、剩余名额）及邀请人信息（若通过邀请码注册）。
- 更新 `release-sh/nginx/flowbyte.page.conf`：
  - 将限流 location `^/api/(login|me/password)$` 扩展为 `^/api/(login|register|me/password)$`，共用 `scorehub_auth` 按 IP 限流并超限返回 JSON 429。

### 3. 前端注册、用户邀请设置与管理员后台
- `client/src/api/api.js`：
  - 401 拦截器排除 `/register`（与 `/login` 一致）。
  - 封装 `register`、`getMyInvites`、`createMyInvite`、`revokeMyInvite`、`adminGetInvites`、`adminCreateInvite`、`adminRevokeInvite`、`adminUpdateUserInviteQuota`。
- `client/src/App.jsx` & `client/src/pages/Login.jsx`：
  - 未登录路由支持 `/login` 与 `/register`；任意未登录跳转若携带 `?invite=` 参数均保留并自动打开“邀请码注册”面板、预填邀请码。
  - `Login.jsx` 增加“账号登录 / 邀请码注册”切换，包含邀请码、用户名、昵称（可选）、密码、确认密码输入与错误提示（含 429 限流提示），注册成功后直接调用 `onLogin()` 进入功能中心。
  - 已登录用户增设 `/settings/invites` 路由。
- `client/src/pages/Settings.jsx`：
  - 新增“邀请好友”标签页（`/settings/invites`）：展示配额统计卡（总额度、已邀请、待用预留、剩余可分配）、生成邀请码表单（次数、有效期、备注）、我的邀请码列表（状态标签、使用进度、已邀请用户、一键复制邀请码与注册链接、撤销按钮）。
- `client/src/pages/Admin.jsx`：
  - 概览新增“有效邀请码”和“邀请注册数”统计卡，审计日志补充邀请相关中文标签。
  - 新增“邀请码”标签页：支持生成管理员邀请码（单次 / 自定义次数 / 不限次数、有效期、备注）、状态与关键词筛选、查看使用者明细、复制码/链接与撤销。
  - 用户详情弹窗（普通账号）新增“邀请额度管理”卡片：展示该用户配额占用情况，支持输入自定义总额度或恢复默认额度。
- `client/src/pages/Notifications.jsx`：
  - 新增 `invite_code_used` 与 `invite_quota_updated` 通知展示文案。

### 4. 自动化测试、UI 验收与文档
- 新增 `server/test/invite-codes.test.js`：
  - 覆盖邀请码格式规范化、状态流转（有效/过期/用尽/撤销）、普通用户与会员默认配额（3 与 10）、撤销/过期释放名额、管理员自定义配额覆盖、普通用户禁止创建不限次数邀请码、注册参数校验与大小写用户名防重、有效注册自动登录与会话有效、无效/过期/撤销/用尽邀请码拒绝注册、跨用户越权撤销拒绝（403/404）、审计日志与站内通知。
- 更新 `server/test/migrations.test.js` 验证旧版本迁移与幂等性。
- 开发环境与 UI 验收：
  - 在本 worktree 使用 `bash dev-sh/start-dev.sh --own-backend` 启动隔离开发后端与副本库，使用 Playwright（桌面与 iPhone 视口）验收登录/注册切换、`?invite=` 链接预填、设置页“邀请好友”与管理员“邀请码”界面布局及交互。
- 更新 `README.md`、`docs/USER.md`、`docs/DEVELOPER.md`（及必要时更新 `CLAUDE.md`）。

---

## 验收标准

1. 未提供邀请码，或邀请码不存在、已撤销、已过期、次数已用完时，注册返回明确的 400/410 中文错误提示，不会创建用户或消耗次数。
2. 凭有效邀请码注册后，新账号角色恒为 `user`，自动获得有效 `scorehub_session` 登录态并进入 Dashboard；`invite_codes.used_count`、`invite_code_uses`、`audit_logs` 与邀请人通知（普通用户发码时）在同一事务内一致写入。
3. 普通用户默认总额度为 3 人，有效会员默认总额度为 10 人，管理员自定义额度优先生效；普通用户无法创建不限次数邀请码或超出剩余可分配名额的邀请码；撤销未用完的邀请码后剩余名额立即恢复。
4. 管理员可无限制创建单次/多次/不限次数邀请码，可查看并撤销全站任意有效邀请码，可调整任意普通用户的邀请额度。
5. 用户名遵守 `3-24` 位 `[A-Za-z0-9_-]` 规则且大小写不敏感唯一；密码遵守 `>= 8` 字符且 `<= 72` 字节规则。
6. 后端全量 `npm test`、前端 `npm run lint && npm run build`、Nginx 配置模板检查全部通过；桌面与移动端视口无溢出或遮挡。

---

## 风险/阻塞

- **Migration 版本号协同**：当前 `master` 为 v16，另外两个未合并 worktree 已分别预占 v17（线上斗地主）与 v18（线上锄大D）。本分支开发和验收只使用 `--own-backend` 的 worktree 数据库副本，**不迁移共享开发库**；待准备合并回 `master` 时，根据当时 `master` 的实际 `LATEST_SCHEMA_VERSION` 校准本分支 migration 版本号并重跑全量测试。
- **邀请码防爆破**：8 位 32 字符集随机码具备充足熵值，配合生产 Nginx `scorehub_auth` 对 `/api/register` 按 IP 限流（10r/m, burst 10）与 `security.js` 来源白名单校验，防止跨站请求与暴力枚举。

最后更新：2026-12-11
