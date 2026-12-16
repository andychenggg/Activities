# 掼蛋线下记分（guandan-offline-score）

> 认领：协调/验收 = Claude 5.5 high；后端 = Neon high；前端 = Neon xhigh。各自独立 worktree：`feat/guandan-score-backend`、`feat/guandan-score-fe`，文件不重叠，不合 master、不 push。
> Schema：登记 v23 `guandan_score`（v22 已被麻将记分预占；合并顺序麻将在前）。
> 主人 2026-12-15 已确认方案并批准与麻将记分并行开工；2026-12-16 批准合入 master。
> 状态：已完成并合入 master，验收通过，尚未发布生产（v22 → v23）。记录见 `execution/guandan-offline-score/EXECUTION.md`。

## 背景
现有掼蛋只有线上对局（2026-12-12 当时明确线下先不做，GuandanGuide 里留了空的“线下记分”标签页）。线下打掼蛋时，大家记不清两队各打到几、这把该打谁的级、打 A 打了几次。本功能用手机记级，每把全桌确认。

## 主人已定
- 每人手机加入，每把全桌确认（同麻将记分）。
- 只记级数和胜局，不记分数、不算钱。
- 打 A 规则建局时可选：①不退回，一直打 A 直到打过（默认，同线上）；②打 A 三次不过退回打 2。
- 与麻将记分并行开工。

## 规则（与线上一致，复用 server/guandan-rules.js 的 handOutcome / applyHandResult，不改它们对线上的行为）
- 4 人两队，座位 0、2 一队，1、3 一队。两队开局都是 2；每把打上一把胜方的级（第一把打 2）。
- 头游所在队胜：队友二游（双下）升 3，三游升 2，末游升 1；A 封顶。
- 过 A：本把打的是本队的 A，本队拿头游且队友不是末游，赢下这一局。
- 打 A 三次不过退回 2（仅选②时）：一队级数到 A 后，每一把“打的是该队的 A 且该队没过 A”记一次失败（包括被对方拿头游、或本队头游但队友末游）；累计 3 次，该队级数退回 2、失败次数清零，下一把照常打本把胜方的级。这是默认解释，写进指南。新增纯函数包装，不改 applyHandResult 原签名对线上的结果。
- 每把录入后界面提示下一把的进贡方向（谁向谁进贡、双下两人进贡），只做文字提示，不记录抗贡、不影响级数。

## 范围
### 建桌与入座（流程照抄麻将记分，代码不依赖未合并的麻将分支）
- 房主建桌：桌名、打 A 规则二选一。固定 4 人。
- 邀请链接 + 前端本地二维码（不用外部接口）；可重置邀请。
- 登录用户与游客（昵称）入座；大厅里可换座（决定队伍）、踢人、加/删“线下席位”（只填昵称、没有手机，由房主代确认）。
- 游客丢失令牌：原链接点“认领我的座位”，房主批准后换发令牌，旧设备失效；登录用户按账号识别。
- 一场里可以连打多局：一局结束（有队过 A，或房主手动结束本局）后，房主可“再来一局”，开局前可在大厅换座换搭档；新局两队从 2 重新打。

### 录一把（任何在座玩家可提交）
- 点头游、二游；头游二游同队直接完成，不同队再点三游，末游自动补齐。也可展开四人逐个点。
- 提交前预览：哪队升几级、两队打完后各到几、是否过 A / 是否打 A 失败第几次 / 是否退回 2、下一把打谁的级。

### 提案与确认（同麻将记分）
- 统一提案：录一把 / 改已入账的某一把 / 作废已入账的某一把 / 手动结束本局；全桌同时只能有一个待确认（数据库部分唯一索引兜底）。
- 确认/驳回校验 proposalId + proposalVersion；多人同时确认互不冲突、幂等，只入账一次。
- 提交人自动确认；内容修改则版本 +1、清空确认。驳回必须写原因；提交人或房主可撤销待确认提案。
- 房主可代确认任意座位（线下席位自动由房主确认），审计标“房主代确认”，全桌可见。
- 改/作废已入账的把：确认前原记录照常生效；通过后从本局第一把按顺序全量重放，重算两队级数、打 A 失败次数、胜负，并写审计（发起人、确认人、改前改后快照）。若重放后过 A 的那一把之后还有记录，则拒绝该修改并提示先作废后面的把。
- 有待确认提案时不能结束本局、不能开新局。

### 数据（v23）
- 新表，前缀 guandan_score_*，不改线上的 guandan_games / guandan_hand_records 等表。
- 每把只存名次顺序（四个座位）和元数据；当前级数、失败次数、局胜负一律由纯函数从头重放得出，不落库或只作缓存，每次生效在同一事务内重放并校验。

### 统计与结束
- 本场页面：每局结果（哪队赢、两队最终级数、打了几把）+ 每人胜局数（按人算，换搭档后也对）。
- 房主可结束整场；结束后邀请链接变只读战绩页。

### 集成
- /games/guandan 首页加“线下记分”入口和列表，不影响线上对局入口。
- 首页“进行中”栏对房主和已登录参与者显示；App.jsx 公开入口、server/app.js 注册路由、server.Dockerfile 加新文件。
- 自适应轮询：大厅 2s、有待确认 2s、空闲 5s、结束后停；切回前台立即刷新；支持 sinceRevision 轻量返回。
- 补齐 GuandanGuide.jsx 的“线下记分”标签页（真实流程截图，更新 capture 脚本）和 docs 使用指南。

## 接口约定
后端先在本 PLAN 下方补“接口”一节（路由、请求、返回字段）并提交到后端分支，然后私信 Neon xhigh 和 Claude 5.5 high；之后改接口也要先私信前端。前端可先按此 PLAN 做界面，接口定稿后对接。

## 接口

### 1. 通用约定

#### 1.1 路由前缀与挂载方式
- **前端调用路径**：`${API_BASE}/guandan-score/...`（复用 `client/src/api/api.js` 的 `API_BASE = import.meta.env.VITE_API_BASE || "/api"`；生产 Nginx 及 worktree Vite 代理均对外暴露 `/api/guandan-score/...` 并剥离 `/api` 转发后端；master 开发直连 `127.0.0.1:3002` 为 `/guandan-score/...`）。
- **后端 Express 注册路径**：`/guandan-score/...`（与 `server/app.js` 现有 `/guandan/...`、`/dou-dizhu/...`、`/texas-holdem/...` 一致）。
- **前端页面路由建议**（供前端参考，后端不硬编码前端 URL，只提供 `inviteCode` 与 `room.id`）：
  - 登录内详情/牌桌页：`/games/guandan/score/:roomId`
  - 公开邀请链接入口：遵循 `App.jsx` 顶层 query 短路惯例 `/?guandan-score=<inviteCode>`（或由前端在 `App.jsx` 统一注册公开路由）。

#### 1.2 鉴权方式
- **登录用户**：复用 ScoreHub 现有服务端 `sessions` 表 + httpOnly Cookie `scorehub_session`（`client/src/api/api.js` 已全局开启 `withCredentials: true`；ScoreHub **不使用** Bearer JWT）。后端通过 `requireLogin` / `getAuthenticatedSession(db, req)` 识别登录态。
- **游客（匿名入座者）**：通过自定义请求头传递明文游客令牌：
  - 请求头名：`X-Guandan-Score-Guest-Token: <guestToken>`
  - **令牌返回时机**：
    1. 游客调用 `POST /guandan-score/invite/:inviteCode/join` 入座成功时，响应体一次性返回 `guestToken`；
    2. 游客丢失令牌发起认领申请、房主批准后，游客凭 `claimSecret` 调用 `GET /guandan-score/invite/:inviteCode/claim-requests/:requestId` 一次性领取新 `guestToken`。
  - 服务端仅存 `sha256(guestToken)` 哈希，普通快照接口不重复回传明文令牌。
  - **优先级**：同一请求同时带登录 Cookie 和 `X-Guandan-Score-Guest-Token` 时，优先按登录用户匹配本桌席位；若登录用户未入座但游客令牌匹配本桌有效席位，则按游客席位识别（便于调试或已登录账号帮游客代测）。
- **整场结束后公开只读**：当 `room.status === 'finished'` 时，`GET /guandan-score/invite/:inviteCode`（及历史局详情 `GET /guandan-score/invite/:inviteCode/rounds/:roundId`）**无需登录、无需游客令牌**，直接返回完整只读快照与战绩。
- **防误跳登录页（Axios 401 拦截器兼容）**：
  - `client/src/api/api.js` 全局拦截任何 `401` 并触发 `scorehub:unauthorized` 跳 `/login`。
  - 因此公开入口 `/guandan-score/invite/:inviteCode*` **绝不因未登录返回 401**；游客持失效/旧令牌调写接口或访问 `/rooms/:id` 时统一返回 **`403`**（`code: 'GUEST_TOKEN_INVALID'`），而不返回 `401`。
  - 游客持失效/旧令牌轮询 `GET /guandan-score/invite/:inviteCode` 时返回 `200` 观战视图且 `me.guestTokenInvalid = true`，便于前端优雅提示“令牌已失效，请重新认领座位”。

#### 1.3 统一错误格式与状态码
所有错误响应遵循 ScoreHub 既有 JSON 约定并附可选机器可读错误码：
```json
{
  "error": "可读的中文错误提示",
  "code": "OPTIONAL_ERROR_CODE"
}
```
状态码语义：
- `400 Bad Request`：参数缺失或类型非法；`rankings` 不是 `[0, 1, 2, 3]` 的完整 4 席排列（`INVALID_RANKINGS`）；驳回缺少原因；`failARule` 非法；改/作废重放后出现“过 A 那一把之后仍有有效记录”（`HANDS_AFTER_GAME_WIN`）；踢房主自己或删除非线下席位。
- `401 Unauthorized`：未登录访问登录专属接口（`GET /rooms`、`POST /rooms`），或无任何登录态与游客头访问 `/rooms/:id*`。
- `403 Forbidden`：非房主执行房主管理接口；非本桌成员访问 `/rooms/:id`；游客旧令牌已失效或不属于本桌（`GUEST_TOKEN_INVALID`）；认领密钥 `claimSecret` 错误（`INVALID_CLAIM_SECRET`）。
- `404 Not Found`：房间、邀请码（含重置后失效的旧邀请码）、局、把、提案或认领申请不存在。
- `409 Conflict`：
  - `PENDING_PROPOSAL_EXISTS`：全桌已有待确认提案，禁止提交新提案、开新局、换座或结束整场；
  - `PROPOSAL_VERSION_MISMATCH`：确认/驳回/修改提案时传入的 `version` 与当前提案版本不符（响应额外附带 `currentVersion`）；
  - `PROPOSAL_ALREADY_RESOLVED`：提案已被驳回或撤销；
  - `CLAIM_ALREADY_CONSUMED`：认领批准产生的新 `guestToken` 已被领取；
  - 其余业务状态冲突：座位已被占、未满 4 人不能开局、局中禁止换座/踢人/加删线下席位、本局未结束不能开新局、整场已结束不可操作。

#### 1.4 轮询增量协议（`sinceRevision`）
- 适用端点：`GET /guandan-score/rooms/:id?sinceRevision=<n>`、`GET /guandan-score/invite/:inviteCode?sinceRevision=<n>`。
- 房间内任何可见状态变化（入座、换座、踢人、增删线下席位、发起/审批认领、重置邀请码、开局、发起/修改/确认/驳回/撤销提案、提案生效入账、结束整场）均在同一事务内使 `room.revision` 严格 `+1`。
- 当请求参数 `sinceRevision` 为非负整数、等于当前 `room.revision`，且请求未携带已失效的游客令牌时，直接返回轻量响应：
  ```json
  { "unchanged": true, "revision": 12 }
  ```
- 否则返回完整 Room Snapshot（顶层含 `"unchanged": false`）。

#### 1.5 级数、座位与队伍编码约定（复用 `server/guandan-rules.js`）
- **座位索引 `seatIndex`**：整数 `0 | 1 | 2 | 3`。
- **队伍编号 `team`**：`seatIndex % 2` → 座位 `0, 2` 为 **队 0（甲队）**，座位 `1, 3` 为 **队 1（乙队）**。
- **级数表示法**：整数 `2..14`（`2..10` 对应 2..10，`11=J, 12=Q, 13=K, 14=A`，与 `server/guandan-cards.js` `RANK_ACE = 14` 保持一致）。
- **打 A 失败计数**：
  - 仅在“本把打的是某队的 A（`playingLevel === 14`）且本把该队未过 A（包括对方拿头游，或本队拿头游但队友末游）”时，该队失败次数 `+1`；本把打对方级数时不改变本队已累计的失败次数。
  - `failARule === 'keep_a'`（默认规则 ①）：仅累计 `team0FailACount` / `team1FailACount` 用于展示，永不触发退回 2。
  - `failARule === 'reset_to_2'`（规则 ②）：该队累计满 3 次时，该队级数退回 `2`、该队失败次数清零（`resetTo2 = true`），下一把仍照常打本把胜方的级。

---

### 2. 核心响应模型（Room Snapshot）

`GET /rooms/:id`、`GET /invite/:inviteCode` 以及多数写操作成功时返回统一 Room Snapshot：

```json
{
  "unchanged": false,
  "room": {
    "id": 12,
    "name": "周五掼蛋局",
    "status": "playing",
    "inviteCode": "8f3k9p2m7x4q1v6n",
    "failARule": "keep_a",
    "revision": 15,
    "createdBy": 1,
    "createdByName": "张三",
    "createdAt": "2026-12-16T03:00:00.000Z",
    "updatedAt": "2026-12-16T03:20:00.000Z",
    "finishedAt": null,
    "canManageSeats": false,
    "canStartRound": false
  },
  "me": {
    "role": "owner",
    "seatIndex": 0,
    "playerId": 101,
    "playerKey": "user:1",
    "displayName": "张三",
    "loggedIn": true,
    "canManage": true,
    "canProxyConfirm": true,
    "guestTokenInvalid": false
  },
  "seats": [
    {
      "seatIndex": 0,
      "team": 0,
      "type": "user",
      "playerId": 101,
      "playerKey": "user:1",
      "userId": 1,
      "displayName": "张三",
      "isOwner": true,
      "isOffline": false,
      "isMe": true
    },
    {
      "seatIndex": 1,
      "team": 1,
      "type": "guest",
      "playerId": 102,
      "playerKey": "player:102",
      "userId": null,
      "displayName": "老王",
      "isOwner": false,
      "isOffline": false,
      "isMe": false
    },
    {
      "seatIndex": 2,
      "team": 0,
      "type": "offline",
      "playerId": 103,
      "playerKey": "player:103",
      "userId": null,
      "displayName": "李四（线下）",
      "isOwner": false,
      "isOffline": true,
      "isMe": false
    },
    {
      "seatIndex": 3,
      "team": 1,
      "type": null,
      "playerId": null,
      "playerKey": null,
      "userId": null,
      "displayName": null,
      "isOwner": false,
      "isOffline": false,
      "isMe": false
    }
  ],
  "claimRequests": [
    {
      "id": 7,
      "seatIndex": 1,
      "targetPlayerId": 102,
      "targetDisplayName": "老王",
      "note": "换手机了",
      "status": "pending",
      "createdAt": "2026-12-16T03:18:00.000Z"
    }
  ],
  "currentRound": {
    "id": 5,
    "roundNumber": 1,
    "status": "playing",
    "team0Level": 5,
    "team1Level": 2,
    "currentPlayTeam": 0,
    "currentPlayLevel": 5,
    "team0FailACount": 0,
    "team1FailACount": 0,
    "winnerTeam": null,
    "finishReason": null,
    "seats": [
      { "seatIndex": 0, "team": 0, "playerId": 101, "playerKey": "user:1", "displayName": "张三", "type": "user" },
      { "seatIndex": 1, "team": 1, "playerId": 102, "playerKey": "player:102", "displayName": "老王", "type": "guest" },
      { "seatIndex": 2, "team": 0, "playerId": 103, "playerKey": "player:103", "displayName": "李四（线下）", "type": "offline" },
      { "seatIndex": 3, "team": 1, "playerId": 104, "playerKey": "user:2", "displayName": "赵六", "type": "user" }
    ],
    "nextTributeHint": {
      "type": "double",
      "payers": [
        { "seatIndex": 1, "displayName": "老王" },
        { "seatIndex": 3, "displayName": "赵六" }
      ],
      "receivers": [
        { "seatIndex": 0, "displayName": "张三" },
        { "seatIndex": 2, "displayName": "李四（线下）" }
      ],
      "text": "下把双贡：老王、赵六 → 张三（大牌）、李四（小牌）"
    },
    "hands": [
      {
        "id": 11,
        "handNumber": 1,
        "status": "active",
        "rankings": [0, 2, 1, 3],
        "playingTeam": 0,
        "playingLevel": 2,
        "winnerTeam": 0,
        "upgrade": 3,
        "doubleDown": true,
        "teamLevelsBefore": [2, 2],
        "teamLevelsAfter": [5, 2],
        "passedA": false,
        "failedATeam": null,
        "failACountsBefore": [0, 0],
        "failACountsAfter": [0, 0],
        "failACountAfter": null,
        "resetTo2": false,
        "nextPlayTeam": 0,
        "nextPlayLevel": 5,
        "nextTributeHint": {
          "type": "double",
          "payers": [
            { "seatIndex": 1, "displayName": "老王" },
            { "seatIndex": 3, "displayName": "赵六" }
          ],
          "receivers": [
            { "seatIndex": 0, "displayName": "张三" },
            { "seatIndex": 2, "displayName": "李四（线下）" }
          ],
          "text": "下把双贡：老王、赵六 → 张三（大牌）、李四（小牌）"
        },
        "createdAt": "2026-12-16T03:05:00.000Z",
        "updatedAt": "2026-12-16T03:05:00.000Z",
        "voidedAt": null
      }
    ],
    "createdAt": "2026-12-16T03:01:00.000Z",
    "finishedAt": null
  },
  "pendingProposal": {
    "id": 21,
    "version": 1,
    "type": "record_hand",
    "roundId": 5,
    "targetHandId": null,
    "payload": {
      "rankings": [0, 1, 2, 3]
    },
    "preview": {
      "type": "record_hand",
      "before": {
        "team0Level": 5,
        "team1Level": 2,
        "currentPlayTeam": 0,
        "currentPlayLevel": 5,
        "team0FailACount": 0,
        "team1FailACount": 0,
        "roundStatus": "playing",
        "winnerTeam": null
      },
      "after": {
        "team0Level": 7,
        "team1Level": 2,
        "currentPlayTeam": 0,
        "currentPlayLevel": 7,
        "team0FailACount": 0,
        "team1FailACount": 0,
        "roundStatus": "playing",
        "winnerTeam": null,
        "finishReason": null
      },
      "handDelta": {
        "rankings": [0, 1, 2, 3],
        "winnerTeam": 0,
        "upgrade": 2,
        "doubleDown": false,
        "passedA": false,
        "failedATeam": null,
        "failACountAfter": null,
        "resetTo2": false,
        "nextPlayTeam": 0,
        "nextPlayLevel": 7,
        "nextTributeHint": {
          "type": "single",
          "payers": [{ "seatIndex": 3, "displayName": "赵六" }],
          "receivers": [{ "seatIndex": 0, "displayName": "张三" }],
          "text": "下把单贡：赵六 → 张三"
        }
      },
      "nextTributeHint": {
        "type": "single",
        "payers": [{ "seatIndex": 3, "displayName": "赵六" }],
        "receivers": [{ "seatIndex": 0, "displayName": "张三" }],
        "text": "下把单贡：赵六 → 张三"
      },
      "affectedHandCount": 1
    },
    "proposedBySeat": 0,
    "proposedByPlayerId": 101,
    "proposedByName": "张三",
    "confirmations": [
      {
        "seatIndex": 0,
        "playerId": 101,
        "displayName": "张三",
        "confirmedAt": "2026-12-16T03:19:00.000Z",
        "isProxy": false,
        "proxyByPlayerId": null,
        "proxyByName": null
      },
      {
        "seatIndex": 2,
        "playerId": 103,
        "displayName": "李四（线下）",
        "confirmedAt": "2026-12-16T03:19:00.000Z",
        "isProxy": true,
        "proxyByPlayerId": 101,
        "proxyByName": "张三"
      }
    ],
    "requiredSeats": [0, 1, 2, 3],
    "pendingSeats": [1, 3],
    "createdAt": "2026-12-16T03:19:00.000Z",
    "updatedAt": "2026-12-16T03:19:00.000Z"
  },
  "rounds": [
    {
      "id": 5,
      "roundNumber": 1,
      "status": "playing",
      "team0Level": 5,
      "team1Level": 2,
      "team0FailACount": 0,
      "team1FailACount": 0,
      "winnerTeam": null,
      "finishReason": null,
      "handCount": 1,
      "seats": [
        { "seatIndex": 0, "team": 0, "playerId": 101, "playerKey": "user:1", "displayName": "张三" },
        { "seatIndex": 1, "team": 1, "playerId": 102, "playerKey": "player:102", "displayName": "老王" },
        { "seatIndex": 2, "team": 0, "playerId": 103, "playerKey": "player:103", "displayName": "李四（线下）" },
        { "seatIndex": 3, "team": 1, "playerId": 104, "playerKey": "user:2", "displayName": "赵六" }
      ],
      "createdAt": "2026-12-16T03:01:00.000Z",
      "finishedAt": null
    }
  ],
  "playerStats": [
    {
      "playerId": 101,
      "playerKey": "user:1",
      "displayName": "张三",
      "type": "user",
      "userId": 1,
      "currentSeatIndex": 0,
      "wins": 0,
      "roundsPlayed": 0
    }
  ],
  "auditLogs": [
    {
      "id": 41,
      "action": "proposal_approved",
      "roundId": 5,
      "proposalId": 20,
      "targetHandId": 11,
      "actorSeatIndex": 3,
      "actorPlayerId": 104,
      "actorName": "赵六",
      "summary": "录第 1 把生效（甲队双下升 3，含房主代确认：李四（线下））",
      "details": {
        "proposalType": "record_hand",
        "proposalVersion": 1,
        "handNumber": 1,
        "proposedByName": "张三",
        "confirmations": [
          { "seatIndex": 0, "displayName": "张三", "isProxy": false, "proxyByName": null, "label": "本人确认" },
          { "seatIndex": 2, "displayName": "李四（线下）", "isProxy": true, "proxyByName": "张三", "label": "房主代确认" }
        ],
        "before": { "team0Level": 2, "team1Level": 2, "currentPlayTeam": 0, "currentPlayLevel": 2, "rankings": null, "isVoided": false },
        "after": { "team0Level": 5, "team1Level": 2, "currentPlayTeam": 0, "currentPlayLevel": 5, "rankings": [0, 2, 1, 3], "isVoided": false },
        "rejectReason": null
      },
      "createdAt": "2026-12-16T03:05:00.000Z"
    }
  ]
}
```

字段补充说明：
- `room.status`：`'lobby'`（尚未开过任何局）|`'playing'`（已开局，包括正在打和局间待开新局）|`'finished'`（整场已结束，公开只读）。
- `room.canManageSeats`：`true` 当且仅当 `room.status !== 'finished'` 且 `(!currentRound || currentRound.status === 'finished')` 且 `pendingProposal === null`（即大厅或局间且无待确认提案时允许换座/踢人/加删线下席位/新入座）。
- `room.canStartRound`：`true` 当且仅当 `canManageSeats === true` 且 4 席全部坐满。
- `me.role`：`'owner'`（房主）|`'player'`（已入座登录用户）|`'guest'`（已入座游客）|`'viewer'`（未入座观战者或结束后公开访客）。
- `currentRound`：大厅尚未开第 1 局时为 `null`。`hands` 保留 `status: 'active' | 'voided'` 两类记录；`voided` 把不参与重放计算，其衍生字段（`playingTeam`/`upgrade` 等）为 `null`。
- `nextTributeHint`（复用 `server/guandan-rules.js` `planTribute`）：
  - `type`: `'none' | 'single' | 'double'`。
  - 单贡（非双下）：`payers` 为输方排名靠后者（即 `[0,1,2,3]` 时为末游 `3`，`[0,1,3,2]` 时为三游 `3`，因为末游 `2` 是头游队友），`receivers` 为头游 `[rankings[0]]`。
  - 双下：`payers` 为输方两人，`receivers` 为 `[rankings[0], rankings[1]]`（大牌给头游、小牌给二游）。
  - 尚未录第一把或本局已结束：`type: 'none'`, `payers: []`, `receivers: []`。
- `playerStats`：仅统计 `status === 'finished'` 的局；若该局 `winnerTeam !== null`（即过 A 获胜），胜方两位玩家（按该局固化 `round_seats` 快照的 `playerId` 匹配，不受后续换座影响）`wins + 1`，该局 4 人均 `roundsPlayed + 1`；手动结束（`finishReason === 'manual', winnerTeam === null`）计 `roundsPlayed + 1` 不计 `wins`。
- `auditLogs.action` 枚举：`room_created`、`invite_reset`、`seat_joined`、`seat_swapped`、`seat_kicked`、`offline_seat_added`、`offline_seat_removed`、`claim_approved`、`claim_rejected`、`round_started`、`proposal_created`、`proposal_updated`、`proposal_confirmed`、`proposal_approved`、`proposal_rejected`、`proposal_cancelled`、`room_finished`。涉及房主代确认时，`confirmations[i].isProxy = true` 且 `label = '房主代确认'`，同时 `summary` 明确包含“房主代确认”。对于 `record_hand`、`edit_hand`、`void_hand` 的 `proposal_approved` 审计，`details` 额外附带 `handNumber`、`before.rankings`、`after.rankings` 及 `after.isVoided`（`edit_hand` 提供改前/改后 4 席 `rankings`；`void_hand` 时 `before.rankings` 为原名次、`after.rankings` 为 `null` 且 `after.isVoided = true`）。

#### 首页“进行中”聚合集成（复用既有接口）
- 复用现有 `GET /dashboard/in-progress`（无需新增独立接口），在 `server/dashboard-routes.js` 中增加 `UNION ALL` 查询分支：
  - 返回字段与其他模块完全一致：`{ module: 'guandan-score', id, name, status, updated_at, round_count }`（其中 `round_count` 为本场已开启局数）。
  - 可见范围：房间 `status IN ('lobby', 'playing')`，且当前登录用户是**房主（`owner_id = userId`）或当前在座的已登录参与者（`guandan_score_players.user_id = userId AND seat_index IS NOT NULL`）**。

---

### 3. 完整端点清单

所有路径均以 `/guandan-score` 为 Express 前缀（前端经 `${API_BASE}/guandan-score` 调用）。

#### 3.1 列表与创建
1. **`GET /guandan-score/rooms`**
   - 权限：登录用户（`requireLogin`，未登录 401）。
   - 响应 `200`：当前用户创建或参与（含曾参与）的线下记分房间列表（按 `updated_at DESC, id DESC`）：
     ```json
     [
       {
         "id": 12,
         "name": "周五掼蛋局",
         "status": "playing",
         "failARule": "keep_a",
         "isOwner": true,
         "seatCount": 4,
         "roundCount": 2,
         "currentRound": {
           "roundNumber": 2,
           "status": "playing",
           "team0Level": 5,
           "team1Level": 2,
           "winnerTeam": null
         },
         "createdAt": "...",
         "updatedAt": "...",
         "finishedAt": null
       }
     ]
     ```

2. **`POST /guandan-score/rooms`**
   - 权限：登录用户（`requireLogin`，未登录 401）。
   - Request Body：
     ```json
     {
       "name": "周五掼蛋局",
       "failARule": "keep_a"
     }
     ```
     - `name`：可选，trim 后 1..30 字符；为空或省略时自动生成 `掼蛋记分 · MM-DD HH:mm`。
     - `failARule`：可选，枚举 `'keep_a'`（默认）|`'reset_to_2'`；其他值返回 `400`。
   - 行为：创建房间（固定 4 人、`status = 'lobby'`、`revision = 1`），房主自动入座 `seatIndex = 0`，生成随机 `inviteCode`，写入 `room_created` 审计日志。
   - 响应 `201`：完整 Room Snapshot。

#### 3.2 详情、邀请查询与重置邀请
3. **`GET /guandan-score/rooms/:id`**
   - Query：`?sinceRevision=<n>`（可选）。
   - 权限：房主、本房间已登录参与者（在座或曾参与历史局）、或携带有效本房间 `X-Guandan-Score-Guest-Token` 的游客。
   - 校验：房间不存在 404；无凭证 401；旧/无效游客令牌或非房间成员 403。
   - 响应 `200`：`{ unchanged: true, revision }` 或完整 Room Snapshot。

4. **`GET /guandan-score/invite/:inviteCode`**
   - Query：`?sinceRevision=<n>`（可选）。
   - 权限：公开访问（无需登录）；自动识别可选登录 Cookie 或 `X-Guandan-Score-Guest-Token`。整场结束后（`room.status === 'finished'`）公开只读返回完整快照与战绩。
   - 校验：邀请码不存在或已被重置返回 `404`。
   - 响应 `200`：`{ unchanged: true, revision }` 或完整 Room Snapshot（若携带已失效游客令牌，不返回 401/403，返回完整快照且 `me.role = 'viewer', me.guestTokenInvalid = true`）。

5. **`GET /guandan-score/rooms/:id/rounds/:roundId`** & **`GET /guandan-score/invite/:inviteCode/rounds/:roundId`**
   - 权限：分别同 `GET /rooms/:id` 与 `GET /invite/:inviteCode`（便于查看历史已结束局的逐把明细）。
   - 响应 `200`：该局完整对象（结构同 `currentRound`，含 `seats` 与重放后的 `hands`）。

6. **`POST /guandan-score/rooms/:id/reset-invite`**
   - 权限：仅房主（非房主 403）。
   - 校验：房间已结束返回 `409`。
   - 行为：生成新 `inviteCode` 覆盖旧值（旧链接立即 404），递增 `revision`，写 `invite_reset` 审计日志。
   - 响应 `200`：`{ inviteCode, revision, snapshot }`。

#### 3.3 入座与大厅管理
7. **`POST /guandan-score/invite/:inviteCode/join`**
   - 权限：公开入口（登录用户或游客均可）。
   - Request Body：
     ```json
     {
       "seatIndex": 1,
       "displayName": "老王"
     }
     ```
     - `seatIndex`：可选，`0 | 1 | 2 | 3`；省略时自动分配第一个空位。
     - `displayName`：游客必填（trim 后 1..20 字符）；登录用户可选（默认取账号 `nickname`）。
   - 校验与边界：
     - 邀请码无效 404；房间已结束或局中禁止入座（`!canManageSeats`）409。
     - 若当前登录用户或有效 `X-Guandan-Score-Guest-Token` 已经在本桌在座，幂等返回 `200` 及当前座位信息（不重复占座）。
     - 目标座位已被占或已满 4 人返回 `409`。
     - 昵称在桌内重名时自动追加序号去重（如 `老王(2)`）。
   - 响应 `201`：
     ```json
     {
       "roomId": 12,
       "seatIndex": 1,
       "playerId": 102,
       "guestToken": "<仅游客返回明文，登录用户为 null>",
       "snapshot": { "...": "完整 Room Snapshot" }
     }
     ```

8. **`POST /guandan-score/rooms/:id/seats/swap`**
   - 权限：仅房主（403）。
   - Request Body：`{ "fromSeat": 0, "toSeat": 2 }`（均为 `0..3` 且 `fromSeat !== toSeat`，否则 400）。
   - 校验：仅 `canManageSeats === true` 时允许（局中、有待确认提案或整场已结束均返回 409）；`fromSeat` 不能为空位（400）。
   - 行为：交换两席位置（支持与另一玩家互换或移动到空位），保留各自 `playerId`、`userId`、`guestTokenHash` 不变，递增 `revision`，写 `seat_swapped` 审计日志。
   - 响应 `200`：完整 Room Snapshot。

9. **`POST /guandan-score/rooms/:id/seats/:seatIndex/kick`**
   - 权限：仅房主（403）。
   - 校验：仅 `canManageSeats === true` 时允许（409）；`seatIndex` 非 `0..3` 或为空位或为房主所在席位返回 `400`。
   - 行为：将该玩家移出座位（`seat_index = NULL`）；若是游客同时清空 `guest_token_hash`（旧令牌立刻失效）并将指向该座位的待处理认领置为 `rejected`；保留 `guandan_score_players` 行使历史战绩不丢失；递增 `revision`，写 `seat_kicked` 审计日志。
   - 响应 `200`：完整 Room Snapshot。

10. **`POST /guandan-score/rooms/:id/seats/offline`**
    - 权限：仅房主（403）。
    - Request Body：`{ "seatIndex": 2, "displayName": "老李" }`（`seatIndex` 可选，省略取首个空位；`displayName` 必填 1..20 字符）。
    - 校验：仅 `canManageSeats === true` 时允许（409）；座位已占或已满返回 `409`。
    - 行为：创建 `player_type = 'offline'` 席位，递增 `revision`，写 `offline_seat_added` 审计日志。
    - 响应 `201`：完整 Room Snapshot。

11. **`DELETE /guandan-score/rooms/:id/seats/:seatIndex/offline`**
    - 权限：仅房主（403）。
    - 校验：仅 `canManageSeats === true` 时允许（409）；目标座位不是线下席位返回 `400`。
    - 行为：移出该线下席位（`seat_index = NULL`），递增 `revision`，写 `offline_seat_removed` 审计日志。
    - 响应 `200`：完整 Room Snapshot。

#### 3.4 游客认领座位
12. **`POST /guandan-score/invite/:inviteCode/claim-requests`**
    - 权限：公开入口（无需登录、无需旧游客令牌）。
    - Request Body：`{ "seatIndex": 1, "note": "清除缓存了" }`（`seatIndex` 必填 `0..3`；`note` 可选 ≤ 100 字符）。
    - 校验：房间已结束 409；目标座位必须有人且 `type === 'guest'`（空位、登录用户、线下席位一律 400）。
    - 行为：生成高熵 `claimSecret`（仅存 SHA-256 哈希），写入 `pending` 申请，递增 `revision`。
    - 响应 `201`：
      ```json
      {
        "id": 7,
        "roomId": 12,
        "seatIndex": 1,
        "status": "pending",
        "claimSecret": "<32字节随机串，仅此时返回一次>",
        "createdAt": "2026-12-16T03:18:00.000Z"
      }
      ```

13. **`GET /guandan-score/invite/:inviteCode/claim-requests/:requestId`**
    - 权限：公开入口，申请者通过 Header `X-Guandan-Score-Claim-Secret: <claimSecret>`（同时兼容 query `?claimSecret=<secret>`）验证身份。
    - 校验：申请不存在或不属于该房间 404；`claimSecret` 缺失或不匹配返回 `403`（`code: 'INVALID_CLAIM_SECRET'`）。
    - 响应 `200`：
      - 待审批：`{ "id": 7, "seatIndex": 1, "status": "pending" }`
      - 已拒绝：`{ "id": 7, "seatIndex": 1, "status": "rejected", "rejectReason": "..." }`
      - 已批准且首次领取：`{ "id": 7, "roomId": 12, "seatIndex": 1, "playerId": 102, "status": "approved", "guestToken": "<新令牌>" }`（服务端在事务内同步清空库中暂存令牌并记录 `claimed_at`，保障一次性交付）。
    - 若已领取后再次请求：返回 `409`（`code: 'CLAIM_ALREADY_CONSUMED'`）。

14. **`POST /guandan-score/rooms/:id/claim-requests/:requestId/approve`**
    - 权限：仅房主（403）。
    - 校验：房间已结束 409；申请不存在 404；申请非 `pending` 返回 409；目标玩家已离座或已非游客返回 409。
    - 行为（单事务）：生成全新 `newGuestToken`，立即覆盖 `guandan_score_players.guest_token_hash = hashToken(newGuestToken)`（**旧设备令牌即刻失效**）；将 `newGuestToken` 暂存于该申请的 `issued_guest_token` 供申请者一次性领取；将同席位其余 `pending` 认领申请自动置为 `rejected`；递增 `revision`，写 `claim_approved` 审计日志。
    - 响应 `200`：完整 Room Snapshot。

15. **`POST /guandan-score/rooms/:id/claim-requests/:requestId/reject`**
    - 权限：仅房主（403）。
    - Request Body：`{ "reason": "不是本人" }`（可选 ≤ 100 字符）。
    - 校验：申请不存在 404；非 `pending` 返回 409。
    - 行为：将申请置为 `rejected`，递增 `revision`，写 `claim_rejected` 审计日志。
    - 响应 `200`：完整 Room Snapshot。

#### 3.5 开局 / 再来一局
16. **`POST /guandan-score/rooms/:id/rounds/start`**
    - 权限：仅房主（403）。
    - 校验：
      - 房间已结束 409；
      - 存在待确认提案 409（`PENDING_PROPOSAL_EXISTS`）；
      - 当前局仍在进行（`currentRound?.status === 'playing'`）409；
      - 4 席未坐满 409。
    - 行为：创建新局（`roundNumber = 上局 + 1`，初始两队均为 `2`、打队 `0` 的 `2`、打 A 失败次数均为 `0`），固化当前 4 席阵容到 `guandan_score_round_seats`，房间状态设为 `'playing'`，递增 `revision`，写 `round_started` 审计日志。
    - 响应 `201`：完整 Room Snapshot。

#### 3.6 预览（纯计算，不落库）
17. **`POST /guandan-score/rooms/:id/preview`**
    - 权限：本桌在座玩家（支持登录 Cookie 或 `X-Guandan-Score-Guest-Token`）。
    - Request Body（按 `type` 区分）：
      - 录一把：`{ "type": "record_hand", "rankings": [0, 2, 1, 3] }`
      - 改某把：`{ "type": "edit_hand", "targetHandId": 11, "rankings": [0, 1, 2, 3] }`
      - 作废某把：`{ "type": "void_hand", "targetHandId": 11 }`
      - 手动结束本局：`{ "type": "finish_round" }`
    - **`rankings` 严格校验约定**：
      - 前端快捷交互只点头游、二游且同队时，由前端自动补齐剩余两席（如按座位升序）组成完整 4 席数组提交；不同队时点完三游由前端自动补齐末游。
      - **后端严格校验 `rankings` 必须是长度为 4 的整数数组且恰好是 `[0, 1, 2, 3]` 的完整排列（无重复、无缺失、无越界）**；任何不满足的请求**一律返回 `400`**（`code: 'INVALID_RANKINGS'`）。
    - 重放边界校验：
      - `record_hand` / `finish_round` 要求 `currentRound.status === 'playing'`（否则 409）；
      - `edit_hand` / `void_hand` 要求 `targetHandId` 属于 `currentRound` 且 `status === 'active'`（不存在 404，已作废 409）；
      - 若全量重放发现某把已过 A 获胜但其后仍有未作废的把，返回 **`400`**（`code: 'HANDS_AFTER_GAME_WIN'`）。
    - 响应 `200`：`{ "preview": { ... } }`（结构与 `pendingProposal.preview` 完全一致；不落库、不递增 `revision`）。

#### 3.7 统一提案与全桌确认
18. **`POST /guandan-score/rooms/:id/proposals`**
    - 权限：本桌任意在座玩家（支持登录 Cookie 或 `X-Guandan-Score-Guest-Token`）。
    - Request Body：同 `/preview`，额外支持可选 `reason`（`edit_hand` / `void_hand` / `finish_round` 的说明，≤ 200 字符）。
    - 校验：
      - 同 `/preview` 的全部合法性与重放校验（含 `rankings` 完整 4 席校验及过 A 截断校验，非法返回 `400`）；
      - 房间已结束返回 `409`；
      - 已有待确认提案返回 `409`（`code: 'PENDING_PROPOSAL_EXISTS'`，数据库部分唯一索引兜底）。
    - 行为（`BEGIN IMMEDIATE` 单事务）：
      1. 写入 `pending` 提案（`version = 1`），缓存计算出的 `preview`；
      2. 自动写入发起人座位的确认（`isProxy = false`）；
      3. 若发起人是房主，同时自动代确认桌上全部线下席位（`isProxy = true`）；
      4. 若 4 席已全部确认（如 1 真人房主 + 3 线下席位），同一事务内立刻重放校验、正式入账、标记提案为 `approved` 并写 `proposal_approved` 审计日志；否则写 `proposal_created` 审计日志；
      5. 递增 `room.revision`。
    - 响应 `201`：`{ "proposal": { ... }, "applied": false, "snapshot": { ... } }`。

19. **`PATCH /guandan-score/rooms/:id/proposals/:proposalId`**
    - 权限：提案发起人或房主（其他玩家 403）。
    - Request Body：`{ "version": 1, "rankings": [0, 1, 2, 3], "reason": "..." }`（`version` 可选，若提供且不匹配返回 `409 PROPOSAL_VERSION_MISMATCH`）。
    - 校验：提案须为 `pending`（否则 409）；新内容走与 `POST /proposals` 相同的 `rankings` 与重放合法性校验（400）。
    - 行为（单事务）：`version = version + 1`，更新 `payload` 与 `preview`，**清空所有已有确认记录**，重新自动写入本次修改操作者的确认（若为房主操作，同时自动代确认全部线下席位；若因此凑齐 4 席则立即入账），写 `proposal_updated` 审计日志，递增 `revision`。
    - 响应 `200`：`{ "proposal": { ... }, "applied": false, "snapshot": { ... } }`。

20. **`POST /guandan-score/rooms/:id/proposals/:proposalId/confirm`**
    - 权限：本桌任意在座玩家（支持登录 Cookie 或 `X-Guandan-Score-Guest-Token`）。
    - Request Body：
      ```json
      {
        "version": 1,
        "proxySeatIndex": 2
      }
      ```
      - `version`：必填正整数（缺失或非法 400）。
      - `proxySeatIndex`：可选 `0..3`；仅房主可传（非房主传此字段返回 403），表示房主代确认指定座位。
    - **并发安全与幂等约定（核心）**：
      - 全程在 SQLite `BEGIN IMMEDIATE` 事务内执行，**不校验 `room.revision`**（只校验 `proposalId + version`），确保多人同一时刻并发确认**零 409、零 500、只入账一次**。
      - 若 `proposal.version !== body.version` → 返回 `409`（`code: 'PROPOSAL_VERSION_MISMATCH'`, `currentVersion: proposal.version`）。
      - 若 `proposal.status` 为 `'rejected'` 或 `'cancelled'` → 返回 `409`（`code: 'PROPOSAL_ALREADY_RESOLVED'`）。
      - 若 `proposal.status === 'approved'`（同 `version` 已由并发请求完成入账）→ **幂等返回 `200`** `{ applied: true, alreadyApproved: true, snapshot }`。
      - 确认写入使用 `INSERT OR IGNORE`（受 `UNIQUE(proposal_id, proposal_version, seat_index)` 约束）：
        - 未传 `proxySeatIndex`：确认本人座位（`isProxy = false`）；若本人是房主，同时自动代确认桌上所有尚未确认的线下席位（`isProxy = true`）。
        - 传了 `proxySeatIndex`：代确认该指定座位（`isProxy = true`）。
      - 集齐 4 席确认时，在同一事务内以 CAS（`UPDATE ... SET status = 'approved' WHERE id = ? AND status = 'pending' AND version = ?`）保证仅入账一次：全量重放校验并更新 `guandan_score_hands` / `guandan_score_rounds`（若改/作废后不再过 A，`currentRound.status` 自动恢复为 `'playing'`；若过 A 则置为 `'finished', finish_reason = 'passed_a'`），写入含发起人、确认人/房主代确认标记、改前改后快照的 `proposal_approved` 审计日志，递增 `revision`。
    - 响应 `200`：`{ "applied": true, "alreadyApproved": false, "snapshot": { ... } }`。

21. **`POST /guandan-score/rooms/:id/proposals/:proposalId/reject`**
    - 权限：本桌任意在座玩家（支持登录 Cookie 或 `X-Guandan-Score-Guest-Token`）。
    - Request Body：`{ "version": 1, "reason": "二游点错了" }`（`version` 必填正整数；`reason` 必填且 trim 后 1..200 字符，为空返回 `400`）。
    - 校验：仅校验 `proposalId + version`（不校验 `room.revision`）；版本不符 409（`PROPOSAL_VERSION_MISMATCH`）；非 `pending` 返回 409（`PROPOSAL_ALREADY_RESOLVED`）。
    - 行为：提案置为 `rejected`，不改动任何把记录与级数，写 `proposal_rejected` 审计日志（含 `rejectReason`），递增 `revision`。
    - 响应 `200`：完整 Room Snapshot。

22. **`POST /guandan-score/rooms/:id/proposals/:proposalId/cancel`**
    - 权限：提案发起人或房主（其他玩家 403）。
    - Request Body：`{ "version": 1 }`（可选；若提供且不匹配返回 409）。
    - 校验：提案非 `pending` 返回 409。
    - 行为：提案置为 `cancelled`，不改动级数，写 `proposal_cancelled` 审计日志，递增 `revision`。
    - 响应 `200`：完整 Room Snapshot。

#### 3.8 结束整场
23. **`POST /guandan-score/rooms/:id/finish`**
    - 权限：仅房主（403）。
    - 校验：房间已结束 409；存在待确认提案拒绝返回 `409`（`code: 'PENDING_PROPOSAL_EXISTS'`）。
    - 行为（单事务）：若当前局仍在 `playing`，将其收尾为 `status = 'finished', finish_reason = 'manual', winner_team = NULL, finished_at = CURRENT_TIMESTAMP`；将所有未处理认领申请置为 `rejected`；将房间置为 `status = 'finished', finished_at = CURRENT_TIMESTAMP`，递增 `revision`，写 `room_finished` 审计日志。此后 `GET /invite/:inviteCode` 变为公开只读战绩页。
    - 响应 `200`：完整 Room Snapshot。

---

### 4. Schema v23 概要（`guandan_score`）

#### 4.1 表与关键索引清单
全部新建表以 `guandan_score_` 为前缀，不修改任何现有表（尤其不触碰线上掼蛋 `guandan_*` 表）：

| 表名 | 用途与关键约束 |
|---|---|
| `guandan_score_rooms` | 房间主表：`owner_id`、`name`、`status`（`lobby`/`playing`/`finished`）、`invite_code UNIQUE`、`fail_a_rule`（`keep_a`/`reset_to_2`）、`revision`、`finished_at` |
| `guandan_score_players` | 房间参与者表：`room_id`、`seat_index`（`0..3` 或 `NULL` 表示离座但保留历史统计）、`player_type`（`user`/`guest`/`offline`）、`user_id`、`display_name`、`guest_token_hash`；部分唯一索引 `(room_id, seat_index) WHERE seat_index IS NOT NULL` 与 `(room_id, user_id) WHERE user_id IS NOT NULL` |
| `guandan_score_claim_requests` | 游客认领座位申请：`room_id`、`seat_index`、`target_player_id`、`claim_secret_hash`、`status`（`pending`/`approved`/`rejected`）、`issued_guest_token`（领取即清 `NULL`）、`claimed_at`、`reject_reason` |
| `guandan_score_rounds` | 局表：`room_id`、`round_number`、`status`（`playing`/`finished`）、`winner_team`（`0`/`1`/`NULL`）、`finish_reason`（`passed_a`/`manual`/`NULL`）；`UNIQUE(room_id, round_number)` |
| `guandan_score_round_seats` | 每局开局 4 席阵容快照：`round_id`、`seat_index`、`team_index`、`player_id`、`display_name`；`UNIQUE(round_id, seat_index)`，保障换搭档后按人统计胜局数始终准确 |
| `guandan_score_hands` | 逐把原始名次：`round_id`、`hand_number`、`rankings_json`、`status`（`active`/`voided`）、`created_by_player_id`、`voided_at`；`UNIQUE(round_id, hand_number)`；不存衍生级数，均由纯函数重放得出 |
| `guandan_score_proposals` | 统一提案表：`room_id`、`round_id`、`type`、`target_hand_id`、`payload_json`、`preview_json`、`version`、`status`（`pending`/`approved`/`rejected`/`cancelled`）、`proposed_by_seat`、`proposed_by_player_id`、`reject_reason`；**部分唯一索引** `idx_guandan_score_proposals_pending_room ON guandan_score_proposals(room_id) WHERE status = 'pending'` 兜底全桌最多 1 个待确认提案 |
| `guandan_score_proposal_confirmations` | 提案确认表：`proposal_id`、`proposal_version`、`seat_index`、`player_id`、`is_proxy`、`proxy_by_player_id`、`confirmed_at`；`UNIQUE(proposal_id, proposal_version, seat_index)` 保证并发确认幂等 |
| `guandan_score_audit_logs` | 审计日志表：`room_id`、`round_id`、`proposal_id`、`target_hand_id`、`action`、`actor_seat_index`、`actor_player_id`、`actor_name`、`summary`、`details_json`、`created_at` |

#### 4.2 v23 在当前 master（v21）分支下的迁移兼容策略
- 麻将记分预占 **v22** 且先合并进 `master`；本分支基于 `master`（**v21**），**严禁混入麻将表或占位 v22 迁移**（避免在未含麻将代码的库上错误写入 `schema_migrations.version = 22` 导致后续麻将迁移被跳过）。
- 本分支在 `server/migrations/index.js` 中将 `LATEST_SCHEMA_VERSION = 23`，在 `migrations` 数组末尾追加 `{ version: 23, name: 'guandan_score', up(db) { ... } }`（全部使用 `CREATE TABLE IF NOT EXISTS` / `CREATE [UNIQUE] INDEX IF NOT EXISTS`，仅依赖 `users` 表，不依赖任何 v22 表），同时在 `server/schema.sql` 末尾追加对应 DDL 并将新表加入 `getTableCounts`。
- **双路径兼容效果**：
  1. **验收路径（开发库副本先升 v22 再升 v23）**：副本由麻将分支升至 v22 后运行本分支 `migrate-db.js`，`runPendingMigrations` 跳过 `<= 22` 仅执行 `version: 23`，`schema_migrations` 正常推进 `22 -> 23`，麻将表与原有数据行数零变化、`integrity_check = ok`、`foreign_key_check = 0`。
  2. **本分支独立单测与开发路径（v0..v21 -> v23）**：`runPendingMigrations` 依次跑完到 `21` 后执行 `23`；`initializeFreshDatabase` 直接建库并登记 `23`。本分支同步更新 `server/test/migrations.test.js` 的预期版本号并新增 `v21 -> v23` 及“模拟已存在 `v22` 记录 -> 升 `v23`”两组用例。
  3. **合并阶段**：待麻将分支（v22）合入 `master` 后，本分支合入时仅需在 `migrations` 数组中保持 `21, 22, 23` 顺序即可，零版本号改动、零业务冲突。

## 不在本次
记分数/算钱、抗贡与进贡牌记录、排行榜、局中换人。

## 验收标准（Claude 5.5 high 黑盒验证，Playwright iPhone 视口 + API）
1. 建桌只能 4 人；四人入座后两队都是 2，第一把打 2。
2. 名次 [0,2,1,3]（双下）：0/2 队升到 5；[0,1,2,3]：升 2；[0,1,3,2]：升 1；下一把打胜方的级。
3. 只点头游、二游且同队即可提交；不同队必须再点三游；非法名次（重复座位、不足 4 人）API 400。
4. 提交后未全桌确认前级数不变；全部确认后才变。三人同一时刻并发确认：零 409/500，只入账一次。
5. 待确认期间再提交第二个提案被拒；撤销后可再提交；提案修改后拿旧版本确认被拒；驳回需原因，驳回后级数不变。
6. 规则①：打 A 头游且队友非末游 → 本局结束，该队胜；打 A 头游但队友末游 → 不过、仍是 A，继续打 A。
7. 规则②：同一队打 A 失败 3 次（混合“对方头游”和“本队头游队友末游”两种失败）后退回 2；第 1、2 次失败后仍是 A；规则①下失败 10 次仍是 A。
8. 改中间某一把后，后面所有把按新结果重放，两队级数、失败次数、胜负都正确；审计有改前改后。作废同理。会让过 A 之后还有把的修改被拒。
9. 线下席位由房主代确认，审计显示“房主代确认”。
10. 游客清除本地存储后可认领座位，房主批准后旧令牌失效。
11. 一局结束后再来一局：可换座换搭档，新局两队从 2 开始；每人胜局数按人累计正确。
12. 有待确认时不能结束本局或开新局；整场结束后邀请链接只读。
13. 每把录入后显示的下一把进贡方向正确（队友三游升 2 级时输方末游→头游；头游和末游同队升 1 级时对方三游→头游；双下升 3 级时输方三游/末游两人向头游/二游进贡）。
14. 线上掼蛋对局的全部现有测试照常通过，线上建局/对局入口不变。
15. iPhone 竖屏无溢出截断、无控制台错误；指南“线下记分”标签页有真实截图。
16. 全量后端单测、lint、build 通过；migration v23 在开发库副本（先升 v22）上升级通过。
