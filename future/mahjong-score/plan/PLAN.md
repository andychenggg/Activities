# 麻将记分：通用零和筹码记分台

- **负责**：统筹 / 计划 / 验收契约 / 验收与上线前检查 —— Claude 5.5 high；后端与 migration —— Neon high；前端与指南截图 —— Neon xhigh
- **本阶段工作区**：`/root/code/Activities/.claude/worktrees/mahjong-score`（分支 `feat/mahjong-score`，由 `master` 切出）
- **任务档位**：`migration`（含 schema 变更，发布前须通过 migration 测试与 `deploy-prod.sh check` 生产副本预演，发布时由用户在交互终端输入 `MIGRATE PROD 22`）
- **schema 版本**：登记占用 **v22**（`mahjong_scoring`；核对 2026-12-16 `master` 最新为 v21 `guandan_online_play`，`future/` 与 `execution/` 中无其他计划占用 v22）
- **协作方式**：按 `docs/AI-COLLABORATION.md` 现行群聊协作规则（旧 `HANDOFF-*.md` 协议已于 2026-12-13 废弃，本任务不再创建 `HANDOFF-*.md`；职责、文件边界与接口契约统一收敛在本文件与 `future/mahjong-score/acceptance/`）
- **计划改动的主要文件**：
  - 协调/验收：`future/mahjong-score/plan/PLAN.md`、`future/mahjong-score/acceptance/ACCEPTANCE.md`、`future/mahjong-score/acceptance/acceptance.sh`
  - 后端（Neon high）：新增 `server/mahjong.js`、`server/mahjong-routes.js`、`server/test/mahjong.test.js`、`server/test/mahjong-api.test.js`；小改 `server/schema.sql`、`server/migrations/index.js`、`server/app.js`、`server/dashboard-routes.js`、`server/server.Dockerfile`、`server/test/migrations.test.js`、`server/test/dashboard.test.js`
  - 前端与指南（Neon xhigh）：新增 `client/src/pages/MahjongHome.jsx`、`client/src/pages/MahjongGame.jsx`、`client/src/pages/MahjongPublic.jsx`、`client/src/components/mahjong/*`、`client/scripts/capture-mahjong-guide.cjs`、`client/public/guide/mahjong/*.jpg`；小改 `client/src/api/api.js`、`client/src/App.jsx`、`client/src/pages/Dashboard.jsx`、`server/test/card-game-guides-and-scroll.test.js`、`docs/USER.md`、`docs/DEVELOPER.md`、`README.md`
- **状态**：计划与验收契约已完成，主人 2026-12-16 已确认并批准开工：后端（Neon high）与前端（Neon xhigh）并行，完成后由协调者独立验收

---

## 1. 目标与非目标

### 目标

1. **通用零和麻将记分台（不绑定地方规则）**：支持固定 4 人（兼容 3 人）线下实体麻将筹码记分；单把可记录 1～20 笔零和事件（适配血战多胡、中途杠等复杂把），支持自摸、点炮（含一炮多响）、明杠/补杠/暗杠、流局、自由录入/自由转账（填 N−1 家自动补齐最后一家）。只支持直接填分（主人 2026-12-16 确认不做番数辅助计算）。
2. **手机完全代替实体筹码 + 服务端时刻守恒**：建桌仅填一个统一初始带入额（如 `100`），所有座位自动一致；允许筹码余额为负（标红并提示一键补码，不阻断继续记分）；记录累计投入 `total_buy_in`；服务端每笔写事务严格校验每把 $\sum \Delta = 0$ 且全桌时刻守恒 $\sum (\text{current\_chips} - \text{total\_buy\_in}) = 0$。
3. **双录入核对模式（建桌二选一）**：
   - **A 模式（默认，`host_only`）**：房主一人在自己手机记分、补码、编辑/撤销，其余人通过公开只读链接（含二维码/复制链接）实时看账。
   - **B 模式（`multi_confirm`）**：每人通过邀请链接用账号或游客身份入座（沿用线上牌桌游客令牌机制）；任何入座玩家提交一把后进入「待确认」，全桌确认后才入账；任意其他玩家可驳回并写原因；同一时间全桌只允许一个待确认提案；玩家掉线时房主可填原因代确认并全程留痕；修改/撤销已入账的把、以及补码均需全桌确认。
   - **完整审计历史**：A/B 两种模式下，所有入账、修改、撤销、补码、驳回、房主代确认均写不可变历史（谁、何时、改前改后、原因）。
4. **纯筹码终局结算与最少笔数平账**：终局展示每人初始带入、累计补码、最终筹码、净胜负（纯分数/筹码，**不换算金额**），复用活动算账现有最少转账算法 [`client/src/utils/accountingSettlement.js`](../../../client/src/utils/accountingSettlement.js) 中的 `buildTransferPlan(stats)` 生成筹码平账方案（服务端同步给出一致结果供公开看板与接口校验）。
5. **正式模块接入**：首页「麻将」移除「即将上线」占位，复用已预留路由 `/games/mahjong`，接入功能中心「进行中」栏，并补齐四分类新手指南、真实页面截图脚本与文档。

### 非目标（第一版明确不做）

- 地方规则自动算番、自动识别胡牌牌型、线上发牌打麻将。
- 抽水 / 台费。
- 金额换算（`1 分 = X 元` 等货币显示与换算）。
- PNG 战绩图导出。
- 趣味统计 / 人格称号。
- 规则预设模板库。
- 中途换人、5 人轮坐、站起后他人顶座（人数固定 3 或 4 人，开局后座位永久锁定）。
- WebSocket 与后台常驻进程（沿用仓库短轮询 + 事务驱动）。

---

## 2. 已确认信息（2026-12-16 核对仓库与主人拍板）

1. **仓库现状**：
   - `server/migrations/index.js` 当前 `LATEST_SCHEMA_VERSION = 21`（`guandan_online_play`）；无任何其他计划声明 v22。
   - 首页预留入口已存在：`client/src/pages/Dashboard.jsx` 已内置 `MahjongIcon`（`client/src/components/GameIcons.jsx`）和 `/games/mahjong` 卡片（当前 `status: "development"`）；`client/src/App.jsx` 已预留 `/games/mahjong` 路由占位。
   - `server/dashboard-routes.js` 的 `IN_PROGRESS_SQL` 通过 `UNION ALL` 汇总各模块未结束牌局，新增 `'mahjong'` 分支即可无缝接入。
   - 现有最少转账平账算法位置：**`client/src/utils/accountingSettlement.js`**，导出函数 **`buildTransferPlan(stats)`**（签名：`stats = { persons: [{ name, total_spent, should_pay }] }`，内部计算 `balance = total_spent - should_pay` 并按最大欠款人↔最大收款人贪心匹配，返回 `[{ from, to, amount }]`）。
     - **复用映射**：传入 `total_spent = player.current_chips`、`should_pay = player.total_buy_in`，则 `balance = current_chips - total_buy_in = net_profit`（支持负余额，如 `-50 - 100 = -150` 正确归为欠款人）。
     - **数学性质**：对于 $N \in \{3, 4\}$ 人零和局，该贪心算法严格达到理论最少转账笔数（最多 $N-1$ 笔；4 人两赢两输且存在等额配对时贪心必先匹配最大对，恰好得 2 笔）。要求同局玩家昵称唯一（数据库已加 `UNIQUE(game_id, name)`）。
   - 仓库现有 `server/test/card-game-guides-and-scroll.test.js` 强约束：所有牌桌游戏指南组件必须定义 `MODE_TABS` 且严格按 `['rules','游戏规则'] / ['offline','线下记分'] / ['online','线上对局'] / ['faq','常见问题']` 四分类顺序，所有引用截图必须真实存在；`AuthenticatedLayout` 内页面须声明 `overflowY: "auto"` 且不得使用裸 `100vh`（须用 `client/src/utils/viewport.js` 的 `fullViewportHeight()`）。
   - `client/package.json` 当前未安装二维码依赖（现有牌局仅复制链接）。
   - 开发端口 `5174-5179` 均空闲（`dev-sh/dev-ports.sh` 实测仅 5173 运行 master）。
2. **主人拍板需求覆盖说明**：此前草稿中的「1 分 = 多少元金额换算」「导出结算 PNG 图片」已被主人最新拍板明确移除，本方案严格以最新拍板为准。

---

## 3. 主人已确认（2026-12-16，覆盖全文冲突处）

> 全文凡出现 `fan`、`base_score`/`baseScore`、`fan_calc_mode`/`fanCalcMode`、`score_cap`/`scoreCap`、`capped`、“番数辅助计算/封顶” 的地方一律删除、不实现；事件里传这些字段时服务端返回 400 `UNKNOWN_FIELD`。

1. **不做辅助算分，只直接填分**：分数只用正整数；不做番数计算器、不做封顶。
2. **房主代确认不等掉线**：随时可代确认，但必须填原因（1～60 字），全程留审计（`target_was_offline` 照常记录，仅用于展示）。
3. **二维码**：只读看账链接和邀请链接都显示二维码，前端新增本地依赖 `qrcode` 生成，严禁调用外部接口；保留“复制链接”。
4. **结算后房主可重新打开**：见下方 3.2。
5. **不做金额换算、不做 PNG 结算图**（同第 1 节非目标）。

### 3.1 新增：线下席位（仅 B 模式 `multi_confirm`）

- 大厅（`waiting`）阶段房主可执行 `add_offline_seat { seatIndex, name }`、删除用已有的 `remove_seat`。线下席位只有昵称，没有 `user_id`，也没有 `participant_token_hash`。
- `mahjong_players` 新增列 `is_offline_seat INTEGER NOT NULL DEFAULT 0 CHECK (is_offline_seat IN (0,1))`。
- 提案创建时，线下席位的投票在同一事务内自动写为 `decision='confirmed', is_proxy=1, confirmed_by_seat=0, proxy_reason='线下席位'`，并写 `proposal_proxy_confirmed` 审计。线下席位不能发起或驳回提案。
- 审计 action 增加 `offline_seat_added`。

### 3.2 新增：结算后重新打开

- 命令 `reopen_game`：仅房主，仅 `settled` 状态可用 → 改回 `active`，`settled_at` 置空，`revision+1`，写审计 `game_reopened`（`reason` 选填）。
- 重开后可以继续记分、补码、改把，再次 `settle_game` 时平账方案按最新账本重新计算；只读链接随状态恢复实时更新。
- 审计 action 的 CHECK 增加 `game_reopened`。

### 3.3 新增：游客认领座位（B 模式）

- 开局后游客令牌丢失，用邀请链接打开会被识别为观战者，界面提供“认领我的座位”：`POST /public/mahjong/:token/claim { seatIndex, note? }` 创建认领申请（新表 `mahjong_seat_claims`：`id, game_id, seat_index, status pending|approved|rejected|cancelled, claim_token_hash, note, created_at, resolved_at`；同一座位同时只能有一个 pending，用部分唯一索引兜底）。
- 房主命令 `approve_seat_claim { claimId }` / `reject_seat_claim { claimId, reason }`。批准时在同一事务内用申请时签发的新令牌哈希覆盖该座位的 `participant_token_hash`，旧令牌立即失效。
- 只适用于游客座位；登录用户座位按 `user_id` 识别，不走认领。线下席位不可认领。
- 审计 action 增加 `seat_claim_requested`、`seat_claim_approved`、`seat_claim_rejected`。

### 3.4 新增：流局免全桌确认

- B 模式下只含一笔 `liuju` 事件（全 0）的 `submit_round` 不进入提案流程，直接入账（不受“已有 pending 提案”限制以外的任何确认约束；有 pending 时仍返回 409 `PENDING_PROPOSAL_EXISTS`，保持流水顺序）。审计 `round_committed`，`meta_json.auto_committed = true`。
- 提交人或房主可直接 `void_round` 撤销这把流局，不走确认，写 `round_voided` 审计。
- 含杠分等非零事件的把照常走全桌确认。

### 3.5 并发补充（采纳 Neon high 评审）

- `confirm_proposal` / `reject_proposal` / `proxy_confirm_proposal` 不校验 `expectedRevision`，改为校验 `proposalId + proposalVersion` 且 `status='pending'`，并发确认互不冲突、幂等；其余写命令仍按 5.4 校验 `expectedRevision`。
- `mahjong_proposals` 新增列 `version INTEGER NOT NULL DEFAULT 1`；提案内容被修改（修改并重提）时 `version+1` 并清空除发起人外的确认。

---

## 4. 数据库设计（Schema v22：`mahjong_scoring`）

> **强制提醒（Neon high）**：
> 1. 必须**同时**更新 `server/schema.sql` 与 `server/migrations/index.js`（新增 version `22`、`name: 'mahjong_scoring'`，更新 `LATEST_SCHEMA_VERSION = 22`，并把全部 9 张 `mahjong_*` 表加入 `getTableCounts(db)`）。
> 2. **严禁修改任何已发布的历史 migration（v1–v21）**。
> 3. 新增后端模块（`server/mahjong.js`、`server/mahjong-routes.js`）**必须同步在 `server/server.Dockerfile` 逐行 `COPY`**，否则生产/开发容器启动报 `MODULE_NOT_FOUND`。
> 4. 所有外键构成严格有向无环图（无循环外键），确保 `DELETE FROM mahjong_games` 级联删除干净、`PRAGMA foreign_key_check` 为 0。

### 4.1 完整 DDL（v22）

```sql
-- 麻将通用零和记分台（v22: mahjong_scoring）

CREATE TABLE IF NOT EXISTS mahjong_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    record_mode TEXT NOT NULL DEFAULT 'host_only' CHECK (record_mode IN ('host_only', 'multi_confirm')),
    seat_count INTEGER NOT NULL DEFAULT 4 CHECK (seat_count IN (3, 4)),
    initial_buy_in INTEGER NOT NULL CHECK (initial_buy_in > 0),
    allow_guests INTEGER NOT NULL DEFAULT 1 CHECK (allow_guests IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('waiting', 'active', 'settled')),
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at DATETIME,
    settled_at DATETIME,
    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mahjong_players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
    name TEXT NOT NULL,
    user_id INTEGER,
    participant_token_hash TEXT UNIQUE,
    initial_buy_in INTEGER NOT NULL CHECK (initial_buy_in > 0),
    total_buy_in INTEGER NOT NULL CHECK (total_buy_in >= initial_buy_in),
    -- 刻意不设 >= 0 约束：麻将筹码允许余额为负（标红提示补码，不卡牌局）
    current_chips INTEGER NOT NULL,
    is_offline_seat INTEGER NOT NULL DEFAULT 0 CHECK (is_offline_seat IN (0, 1)),
    last_seen_ms INTEGER,
    joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE(game_id, seat_index),
    UNIQUE(game_id, name)
);

CREATE TABLE IF NOT EXISTS mahjong_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    link_type TEXT NOT NULL CHECK (link_type IN ('readonly', 'invite')),
    token_hash TEXT NOT NULL UNIQUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at DATETIME,
    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mahjong_rounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    round_number INTEGER NOT NULL CHECK (round_number >= 1),
    status TEXT NOT NULL DEFAULT 'committed' CHECK (status IN ('committed', 'voided')),
    events_json TEXT NOT NULL,
    deltas_json TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_by_seat INTEGER NOT NULL CHECK (created_by_seat >= 0 AND created_by_seat <= 3),
    void_reason TEXT,
    voided_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE,
    UNIQUE(game_id, round_number)
);

CREATE TABLE IF NOT EXISTS mahjong_rebuys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
    amount INTEGER NOT NULL CHECK (amount > 0),
    status TEXT NOT NULL DEFAULT 'committed' CHECK (status IN ('committed', 'voided')),
    note TEXT NOT NULL DEFAULT '',
    created_by_seat INTEGER NOT NULL CHECK (created_by_seat >= 0 AND created_by_seat <= 3),
    void_reason TEXT,
    voided_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mahjong_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    proposal_type TEXT NOT NULL CHECK (proposal_type IN ('new_round', 'edit_round', 'void_round', 'rebuy', 'void_rebuy')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    proposer_seat INTEGER NOT NULL CHECK (proposer_seat >= 0 AND proposer_seat <= 3),
    target_round_id INTEGER,
    target_rebuy_id INTEGER,
    result_round_id INTEGER,
    result_rebuy_id INTEGER,
    target_seat_index INTEGER CHECK (target_seat_index IS NULL OR (target_seat_index >= 0 AND target_seat_index <= 3)),
    parent_proposal_id INTEGER,
    before_json TEXT,
    payload_json TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    rejected_by_seat INTEGER CHECK (rejected_by_seat IS NULL OR (rejected_by_seat >= 0 AND rejected_by_seat <= 3)),
    reject_reason TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at DATETIME,
    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE,
    FOREIGN KEY(target_round_id) REFERENCES mahjong_rounds(id) ON DELETE SET NULL,
    FOREIGN KEY(target_rebuy_id) REFERENCES mahjong_rebuys(id) ON DELETE SET NULL,
    FOREIGN KEY(result_round_id) REFERENCES mahjong_rounds(id) ON DELETE SET NULL,
    FOREIGN KEY(result_rebuy_id) REFERENCES mahjong_rebuys(id) ON DELETE SET NULL,
    FOREIGN KEY(parent_proposal_id) REFERENCES mahjong_proposals(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS mahjong_proposal_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proposal_id INTEGER NOT NULL,
    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
    decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'confirmed', 'rejected')),
    is_proxy INTEGER NOT NULL DEFAULT 0 CHECK (is_proxy IN (0, 1)),
    confirmed_by_seat INTEGER CHECK (confirmed_by_seat IS NULL OR (confirmed_by_seat >= 0 AND confirmed_by_seat <= 3)),
    proxy_reason TEXT,
    target_was_offline INTEGER CHECK (target_was_offline IS NULL OR target_was_offline IN (0, 1)),
    decided_at DATETIME,
    FOREIGN KEY(proposal_id) REFERENCES mahjong_proposals(id) ON DELETE CASCADE,
    UNIQUE(proposal_id, seat_index),
    CHECK (
        (is_proxy = 0 AND proxy_reason IS NULL)
        OR (is_proxy = 1 AND confirmed_by_seat = 0 AND proxy_reason IS NOT NULL AND TRIM(proxy_reason) <> '')
    )
);

CREATE TABLE IF NOT EXISTS mahjong_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    action TEXT NOT NULL CHECK (action IN (
        'game_created', 'game_started',
        'round_committed', 'round_edited', 'round_voided',
        'rebuy_committed', 'rebuy_voided',
        'proposal_created', 'proposal_confirmed', 'proposal_proxy_confirmed',
        'proposal_rejected', 'proposal_cancelled',
        'settings_updated', 'game_settled', 'game_reopened',
        'offline_seat_added', 'seat_claim_requested', 'seat_claim_approved', 'seat_claim_rejected'
    )),
    actor_seat INTEGER CHECK (actor_seat IS NULL OR (actor_seat >= 0 AND actor_seat <= 3)),
    actor_name TEXT NOT NULL,
    actor_user_id INTEGER,
    target_type TEXT CHECK (target_type IS NULL OR target_type IN ('game', 'round', 'rebuy', 'proposal', 'player')),
    target_id INTEGER,
    before_json TEXT,
    after_json TEXT,
    reason TEXT NOT NULL DEFAULT '',
    meta_json TEXT NOT NULL DEFAULT '{}',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE,
    FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS mahjong_seat_claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    claim_token_hash TEXT NOT NULL UNIQUE,
    note TEXT NOT NULL DEFAULT '',
    reject_reason TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at DATETIME,
    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE
);

-- 索引与数据库级硬不变量
CREATE INDEX IF NOT EXISTS idx_mahjong_games_owner_updated ON mahjong_games(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_mahjong_players_user ON mahjong_players(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mahjong_players_game_user
    ON mahjong_players(game_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mahjong_links_game ON mahjong_links(game_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mahjong_links_active_type
    ON mahjong_links(game_id, link_type) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mahjong_rounds_game_number ON mahjong_rounds(game_id, round_number ASC);
CREATE INDEX IF NOT EXISTS idx_mahjong_rebuys_game_id ON mahjong_rebuys(game_id, id ASC);
CREATE INDEX IF NOT EXISTS idx_mahjong_proposals_game_id ON mahjong_proposals(game_id, id DESC);
-- 数据库级铁律：同一牌局同一时刻最多只能有 1 个 pending 提案
CREATE UNIQUE INDEX IF NOT EXISTS idx_mahjong_proposals_one_pending
    ON mahjong_proposals(game_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_mahjong_proposal_votes_proposal ON mahjong_proposal_votes(proposal_id, seat_index ASC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mahjong_seat_claims_one_pending
    ON mahjong_seat_claims(game_id, seat_index) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_mahjong_audit_logs_game_id ON mahjong_audit_logs(game_id, id DESC);
```

---

## 5. 核心领域模型、状态机与并发同步

### 5.1 零和事件模型（单把支持 1～20 笔零和事件）

所有分数/筹码均为**安全整数**（单笔单家变动绝对值上限 `1,000,000`）。每笔事件在 `server/mahjong.js` 中规范化并计算长度为 `seat_count` 的整数数组 `deltas`：

| `type` | 含义 | 输入字段 | `deltas` 计算规则（$N \in \{3, 4\}$） | 校验规则 |
|---|---|---|---|---|
| `zimo` | 自摸 | 必填 `winner_seat`；二选一：`unit_score`（可配可选 `payer_seats` 默认其余全部座位）**或** `payer_amounts`（对象 `{ "<seat>": 正整数 }`）；可选 `note` | 默认其余每家 `-unit_score`、赢家 `+(payers.length × unit_score)`；若传 `payer_amounts` 则按各付家扣除、赢家得总和。支持血战中排除已胡退场座位 | `winner_seat` 合法、付家非空且不含赢家、金额为正整数；$\sum \Delta = 0$ |
| `dianpao` | 点炮（含一炮多响） | 必填 `loser_seat`、`winners: [{ seat_index, amount }]`（1 至 $N-1$ 项）；可选 `note` | 每个赢家 `+amount`；`loser_seat` 扣 $-\sum \text{amount}$；其余 `0` | 赢家座位互不重复且均 $\neq \text{loser\_seat}$，每项 `amount` 为正整数；$\sum \Delta = 0$ |
| `ming_gang` | 明杠（直杠/点杠） | 必填 `winner_seat`、`payer_seat`、`amount`；可选 `note` | `winner_seat` `+amount`，`payer_seat` `-amount`，其余 `0` | `winner_seat !== payer_seat`，`amount` 正整数；$\sum \Delta = 0$ |
| `bu_gang` | 补杠（弯杠/巴杠） | 必填 `winner_seat`、`unit_score`；可选 `payer_seats`（默认其余全部座位；若地方规则为点碰者独付则传单元素 `[payer_seat]`）；可选 `note` | 每个付家 `-unit_score`，赢家 `+(payers.length × unit_score)` | `payers` 非空且不含赢家、`unit_score` 正整数；$\sum \Delta = 0$ |
| `an_gang` | 暗杠 | 必填 `winner_seat`、`unit_score`；可选 `payer_seats`（默认其余全部座位，适配血战排除已胡家）；可选 `note` | 每个付家 `-unit_score`，赢家 `+(payers.length × unit_score)` | `payers` 非空且不含赢家、`unit_score` 正整数；$\sum \Delta = 0$ |
| `liuju` | 流局（荒庄） | 可选 `note` | 全 `0` 数组（如 `[0, 0, 0, 0]`） | 恒为 0；可与 `free_transfer` 同把组合表示查大叫/查花猪 |
| `free_transfer` | 自由录入 / 自由转账 | 必填 `deltas`（长度等于 `seat_count` 的整数数组）；可选 `note` | 原样采用 `deltas`（前端填 $N-1$ 家时自动补齐最后一家 `d_last = -Σ其余`） | 每项为安全整数、不可全 0（全 0 请用 `liuju`）、**严格要求 $\sum \Delta === 0$**，否则 HTTP 400 `ZERO_SUM_VIOLATION` |

**整把聚合与双重校验**：
- 一把 `events` 数组长度须满足 `1 <= events.length <= 20`（否则 HTTP 400 `EMPTY_ROUND_EVENTS`）。
- 整把 `round_deltas[s] = Σ_e event_e.deltas[s]`；服务端再次断言 `Σ round_deltas === 0`。
- 若客户端可选传入 `expectedDeltas`（前端计算预览值），服务端核对与服务端计算结果完全一致，不一致直接 400。

### 5.2 账本重算与全局守恒铁律

每次提交/修改/撤销把或补码，都在同一个 `db.transaction()` 中从不可变账本全量重算每位玩家筹码并校验守恒（彻底杜绝多次编辑/撤销后的差值漂移）：

$$\text{rebuy\_total}_s = \sum_{\substack{b \in \text{mahjong\_rebuys} \\ b.\text{status}=\text{'committed'},\, b.\text{seat\_index}=s}} b.\text{amount}$$

$$\text{total\_buy\_in}_s = \text{initial\_buy\_in}_s + \text{rebuy\_total}_s$$

$$\text{current\_chips}_s = \text{total\_buy\_in}_s + \sum_{\substack{r \in \text{mahjong\_rounds} \\ r.\text{status}=\text{'committed'}}} \Delta_{r,s}$$

写回 `mahjong_players` 后，事务结束前必须调用 `assertConservation(db, gameId)`：

$$\sum_{s=0}^{N-1} (\text{current\_chips}_s - \text{total\_buy\_in}_s) === 0 \quad \land \quad \sum_{s=0}^{N-1} \text{current\_chips}_s === \sum_{s=0}^{N-1} \text{total\_buy\_in}_s$$

任一条件不满足直接抛出内部异常回滚事务。

### 5.3 牌局生命周期与 A/B 双模式状态机

```
[A 模式 host_only]
  POST /mahjong/games ──► active ──(settle_game)──► settled (只读终局)
                            │
                            └─ submit_round / edit_round / void_round / rebuy / void_rebuy
                               (仅房主，事务内立即入账 + 重算守恒 + 写 audit_logs)

[B 模式 multi_confirm]
  POST /mahjong/games ──► waiting (大厅入座) ──(满座 + 房主 start_game)──► active (座位永久锁定) ──(无 pending + 房主 settle_game)──► settled (只读终局)
                            │                                                 │
                            ├─ join / change_seat / leave_seat / remove_seat  └─ 任意写账动作走下方提案状态机
```

**B 模式提案确认状态机（参考 `server/texas-holdem-routes.js` 全员确认模式）**：

```
                   submit_round / edit_round / void_round / rebuy / void_rebuy
                   (须当前无 pending 提案；DB 唯一索引兜底，否则 409 PENDING_PROPOSAL_EXISTS)
                                              │
                                              ▼
                                      ┌───────────────┐
                                      │    pending    │  (发起人自动 confirmed；其余 N-1 座位为 pending)
                                      └───────┬───────┘
                     ┌────────────────────────┼────────────────────────┐
                     │                        │                        │
      所有 N 座位均 confirmed          任意非发起人调用            发起人或房主调用
   (confirm_proposal / 房主            reject_proposal            cancel_proposal
    proxy_confirm_proposal)             (须填 reason)                  │
                     │                        │                        ▼
                     ▼                        ▼                 ┌─────────────┐
             ┌───────────────┐        ┌───────────────┐         │  cancelled  │
             │   approved    │        │   rejected    │         └─────────────┘
             └───────┬───────┘        └───────┬───────┘
                     │                        │
        同一事务原子落账：                    └─ 账本不变，写 proposal_rejected 日志；
        - new_round  → 插入 mahjong_rounds       UI 展示驳回原因并支持「修改并重提」
        - edit_round → 更新目标 round(v+1)       (带 parentProposalId 创建新 pending 提案，
        - void_round → 目标 round 置 voided       全桌重新确认)
        - rebuy      → 插入 mahjong_rebuys
        - void_rebuy → 目标 rebuy 置 voided
        - 重算全部玩家筹码 + assertConservation
        - 写入 mahjong_audit_logs（含改前/改后/代确认留痕）
```

**关键状态机细节**：
1. **同一时间只允许一个待确认提案**：既覆盖「新的一把」，也覆盖「修改/撤销已入账的把」和「补码」，从根源上消除两笔待确认同时修改同一把或打架的竞态，并保证手机竖屏顶部只有唯一清晰的待确认卡片。
2. **修改已入账的把防陈旧**：`edit_round` / `void_round` 提案创建时保存 `before_json`（含原 `version`、`events`、`deltas`）；提交入账前再次校验目标 `round` 仍为 `committed` 且版本未漂移。在提案未 `approved` 之前，原把和所有玩家筹码**完全不变**。
3. **房主代确认留痕**：仅房主（Seat 0）可对任意未确认座位调用 `proxy_confirm_proposal`（须传非空 `reason`，1～60 字）。系统同时记录 `target_was_offline`（目标座位是否距上次活跃超 30 秒）、`is_proxy = 1`、`confirmed_by_seat = 0`、`proxy_reason`，写 `proposal_proxy_confirmed` 审计日志；当该提案最终落账时，把所有代确认列表写入 `round_committed`/`round_edited`/`rebuy_committed` 的 `meta_json.proxy_confirmations`，并在快照中直接标出 `has_proxy_confirm: true`。
4. **发起人权限**：
   - `submit_round`、`edit_round`、`void_round`、`void_rebuy`：B 模式下任意已入座玩家均可发起。
   - `rebuy`：B 模式下玩家可为自己发起，房主也可为任意座位（含掉线玩家）代发起。
   - `reject_proposal`：任意已入座的**非发起人**玩家可驳回（发起人自己撤回请用 `cancel_proposal`）。
   - `cancel_proposal`：发起人本人或房主可撤回 `pending` 提案。

### 5.4 并发与乐观锁策略

- `mahjong_games.revision` 初始为 `1`，每次状态变更（入座、离座、开局、提交、确认、代确认、驳回、撤回、改把、撤把、补码、改设置、轮换链接、终局）在同一 SQLite 事务内原子 `+1`。
- 除 `heartbeat` 外，所有 `POST .../commands` 必须传非负整数 `expectedRevision`；若 `expectedRevision !== game.revision`，事务立即拒绝并返回 **HTTP 409**：
  ```json
  { "error": "牌局状态已更新，请刷新后重试", "code": "REVISION_CONFLICT", "revision": 7 }
  ```
- 前端收到 `409` 时刷新最新快照并提示用户核对（**不静默自动重试写账类命令**，防止覆盖他人刚提交的提案或重复入账！）。

### 5.5 实时同步方式（沿用仓库短轮询架构）

完全沿用 `client/src/components/guandan/online/useOnlinePolling.js` 的短轮询模式（无 WebSocket、无后台常驻进程）：
- 封装 `client/src/components/mahjong/useMahjongPolling.js`：
  - **单调版本号守卫**：`if (Number(data.game.revision) < revisionRef.current) return;` 防止旧轮询响应覆盖刚执行的命令结果。
  - **轮询间隔**：
    - B 模式 `waiting` / `active` 且存在 `pending_proposal`：`1500 ms`；
    - B 模式 `waiting` / `active` 无待确认：`2000 ms`；
    - A 模式公开只读看板（`status === 'active'`）：`3000 ms`；
    - A 模式房主本人页：不开启高频轮询（每次命令响应直出最新快照，切回前台时刷新一次）；
    - `status === 'settled'`：立即停止轮询。
  - **前后台节能**：`document.visibilityState !== "visible"` 时跳过轮询；监听 `visibilitychange`，回到前台立即拉取一次最新快照。
  - **在线状态心跳**：B 模式已入座玩家每次 `GET` 快照（距上次写超过 5 秒时顺带更新 `last_seen_ms`）即可维持在线状态（判定在线窗口 `ONLINE_WINDOW_MS = 30000` ms），无需额外定时心跳请求；另保留 `heartbeat` 命令供测试/手动保活。

---

## 6. 完整 API 契约（前后端唯一权威约定）

> **通用约定**：
> - 后端所有路径在 `server/app.js` 直接挂载（无 `/api` 前缀；前端经 `VITE_API_BASE` 或 Nginx `/api/` 反代自动剥离 `/api`），与 `dou-dizhu`、`texas-holdem`、`guandan` 完全一致。
> - 认证登录接口挂 `requireLogin`（未登录返回 `401`）；跨站写请求由 `server/security.js` 返回 `403`。
> - 所有写命令响应均携带最新完整 `snapshot` 对象，前端无需再发二次 `GET`。

### 6.1 接口总览表

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| `GET` | `/mahjong/games` | 登录用户 | 列出当前用户创建的、或作为登录玩家已入座的所有麻将牌局（支持 `?q=` 模糊搜名称），按 `updated_at DESC` 排序 |
| `POST` | `/mahjong/games` | 登录用户 | 新建麻将牌局（A 模式默认直接 `active`；B 模式进入 `waiting`）；返回 `{ id, readonlyToken, inviteToken }`（A 模式 `inviteToken: null`） |
| `GET` | `/mahjong/games/:gameId` | 登录用户（房主或已入座登录玩家） | 获取完整牌局快照（非成员一律返回 `404`） |
| `POST` | `/mahjong/games/:gameId/commands` | 登录用户（房主或已入座登录玩家） | 统一事务命令入口（带 `expectedRevision`）；按命令校验房主/入座权限 |
| `DELETE` | `/mahjong/games/:gameId` | 登录用户（仅房主） | 删除牌局（级联清理全部关联表；非房主返回 `404`） |
| `GET` | `/public/mahjong/:token` | 公开（可带 `?participantToken=` 或登录 cookie） | 通过只读令牌或邀请令牌读取快照；令牌无效/已撤销返回 `404` |
| `POST` | `/public/mahjong/:token/join` | 公开（仅 `invite` 令牌，且 `waiting` 阶段） | B 模式入座（登录用户自动绑定账号，游客需传昵称并签发 `participantToken`）；对 `readonly` 令牌返回 `403` |
| `POST` | `/public/mahjong/:token/commands` | 公开（仅 `invite` 令牌 + 已入座身份） | B 模式游客或登录玩家通过邀请端提交命令（传 `participantToken` 或依赖 cookie）；对 `readonly` 令牌或未入座观战者返回 `403` |

### 6.2 关键接口请求与响应示例

#### 1) `POST /mahjong/games` — 创建牌局

**请求示例（A 模式默认）**：
```json
{
  "name": "周五麻将局",
  "recordMode": "host_only",
  "seatCount": 4,
  "initialBuyIn": 100,
  "playerNames": ["小明", "小红", "小刚", "小强"],
  "baseScore": 1,
  "scoreCap": 32
}
```

**请求示例（B 模式多人核对）**：
```json
{
  "name": "周末血战桌",
  "recordMode": "multi_confirm",
  "seatCount": 4,
  "initialBuyIn": 100,
  "allowGuests": true,
  "baseScore": 2,
  "scoreCap": 64
}
```
- 参数规则：
  - `name`：可选，留空自动生成 `麻将记分 · MM-DD HH:mm`；非空时 `1..50` 字符。
  - `recordMode`：默认 `'host_only'`，仅允许 `'host_only' | 'multi_confirm'`。
  - `seatCount`：默认 `4`，仅允许整数 `3 | 4`（2 或 5 一律 400）。
  - `initialBuyIn`：必填正整数 `1..1000000`。
  - `playerNames`：A 模式必填长度等于 `seatCount` 的字符串数组，每项 `trim` 后 `1..20` 字且**互不重复**；B 模式忽略（房主自动以账号昵称占 0 号位）。
  - `baseScore`：可选正整数 `1..100000`，默认 `1`。
  - `scoreCap`：可选 `null` 或正整数 `1..1000000`，默认 `null`。
  - `allowGuests`：可选布尔，默认 `true`（仅 B 模式有效）。

**响应（HTTP 201）**：
```json
{
  "id": 12,
  "readonlyToken": "9fK2...base64url...",
  "inviteToken": "mP7x...base64url...",
  "snapshot": { "...完整快照..." }
}
```
> A 模式 `inviteToken` 固定为 `null`，不创建 `invite` 类型链接记录。

#### 2) `GET /mahjong/games` — 牌局列表

**响应（HTTP 200）**：
```json
[
  {
    "id": 12,
    "name": "周末血战桌",
    "record_mode": "multi_confirm",
    "seat_count": 4,
    "seated_count": 4,
    "initial_buy_in": 100,
    "status": "active",
    "is_owner": true,
    "round_count": 5,
    "has_pending_proposal": false,
    "created_at": "2026-12-16 12:00:00",
    "updated_at": "2026-12-16 12:30:00"
  }
]
```

#### 3) `GET /mahjong/games/:gameId` 与 `GET /public/mahjong/:token` — 统一快照响应

**响应（HTTP 200）**：
```json
{
  "game": {
    "id": 12,
    "name": "周末血战桌",
    "record_mode": "multi_confirm",
    "seat_count": 4,
    "initial_buy_in": 100,
    "allow_guests": true,
    "status": "active",
    "revision": 7,
    "created_at": "2026-12-16 12:00:00",
    "updated_at": "2026-12-16 12:15:00",
    "started_at": "2026-12-16 12:03:00",
    "settled_at": null
  },
  "viewer": {
    "kind": "owner",
    "seat_index": 0,
    "can_manage": true,
    "can_act": true,
    "can_join": false,
    "link_type": null
  },
  "logged_in": true,
  "game_path": "/games/mahjong/12",
  "players": [
    {
      "seat_index": 0,
      "name": "小明",
      "is_owner": true,
      "is_guest": false,
      "is_me": true,
      "initial_buy_in": 100,
      "rebuy_total": 0,
      "total_buy_in": 100,
      "current_chips": 124,
      "net_profit": 24,
      "is_negative": false,
      "online": true,
      "last_seen_ms": 1765887300000
    }
  ],
  "conservation": {
    "total_buy_in": 400,
    "total_chips": 400,
    "net_sum": 0,
    "balanced": true
  },
  "pending_proposal": null,
  "last_rejected_proposal": null,
  "rounds": [
    {
      "id": 51,
      "round_number": 1,
      "status": "committed",
      "version": 1,
      "events": [
        {
          "seq": 1,
          "type": "zimo",
          "winner_seat": 0,
          "payer_seats": [1, 2, 3],
          "unit_score": 8,
          "capped": false,
          "note": "清一色",
          "deltas": [24, -8, -8, -8]
        }
      ],
      "deltas": [24, -8, -8, -8],
      "note": "",
      "created_by_seat": 0,
      "created_by_name": "小明",
      "has_proxy_confirm": false,
      "proxy_confirmations": [],
      "void_reason": null,
      "voided_at": null,
      "created_at": "2026-12-16 12:05:00",
      "updated_at": "2026-12-16 12:05:00"
    }
  ],
  "rebuys": [],
  "audit_logs": [
    {
      "id": 101,
      "revision": 2,
      "action": "round_committed",
      "actor_seat": 0,
      "actor_name": "小明",
      "target_type": "round",
      "target_id": 51,
      "before": null,
      "after": { "round_number": 1, "deltas": [24, -8, -8, -8], "events": [] },
      "reason": "",
      "meta": { "proxy_confirmations": [] },
      "created_at": "2026-12-16 12:05:00"
    }
  ],
  "settlement": {
    "players": [
      {
        "seat_index": 0,
        "name": "小明",
        "initial_buy_in": 100,
        "rebuy_total": 0,
        "total_buy_in": 100,
        "current_chips": 124,
        "net_profit": 24
      }
    ],
    "transfers": [
      { "from_seat": 1, "from": "小红", "to_seat": 0, "to": "小明", "amount": 8 }
    ]
  },
  "server_now_ms": 1765887300123
}
```
> **重要**：`settlement` 字段**禁止出现任何货币/金额/汇率字段**（如 `yuan`、`money`、`rate`、`unit_price` 等）；`players` 禁止出现 `user_id` 或 `participant_token_hash`；`game` 禁止出现 `owner_id`；`audit_logs` 禁止出现 `actor_user_id`。

#### 4) `POST /public/mahjong/:token/join` — B 模式入座

**请求**：
```json
{
  "seatIndex": 1,
  "name": "小红",
  "participantToken": ""
}
```
- 若当前请求已带有效登录 cookie：自动使用账号昵称并绑定 `user_id`（忽略 `name`），返回 `participantToken: null`；重复调用幂等返回已占座位。
- 若未登录且 `game.allow_guests === 1`：`name` 必填（1～20 字；若与已入座玩家重名则自动追加 `(2)` 后缀或提示重名——推荐沿用 `guandan-online-routes.js` 的 `uniqueName` 自动去重以保证流畅入座！），签发随机 `participantToken`（数据库只存 SHA-256 `participant_token_hash`）。
- 权限与状态错误：只读链接 → `403 READONLY_LINK_FORBIDDEN`；未登录且 `allow_guests === 0` → `403 GUESTS_DISABLED`；牌局非 `waiting` → `409 INVALID_GAME_STATE`；座位已占 → `409 SEAT_TAKEN`。

**响应（HTTP 201）**：
```json
{
  "seatIndex": 1,
  "participantToken": "x9K...base64url...",
  "snapshot": { "...完整快照..." }
}
```

#### 5) `POST /mahjong/games/:gameId/commands` 与 `POST /public/mahjong/:token/commands` — 全部命令契约

请求公共字段：`{ "command": "<命令名>", "expectedRevision": 7, "participantToken": "<公开端游客必填>", ...命令参数 }`。
成功响应（HTTP 200）：`{ "revision": 8, ...命令附加返回字段, "snapshot": { "...完整快照..." } }`。

| `command` | 适用模式 | 适用 `game.status` | 权限 | 请求参数 | 行为与附加返回 |
|---|---|---|---|---|---|
| `start_game` | B | `waiting` | 房主 | 无 | 校验已坐满 `seat_count` 人（不足返 409），切至 `active` 并永久锁定座位 |
| `change_seat` | B | `waiting` | 非房主已入座 | `{ seatIndex }` | 切换至空座（目标已占 409，房主 400） |
| `leave_seat` | B | `waiting` | 非房主已入座 | 无 | 离开座位（房主 400） |
| `remove_seat` | B | `waiting` | 房主 | `{ seatIndex }` | 移除非 0 号位玩家 |
| `submit_round` | A / B | `active` | A:房主；B:任一入座 | `{ events: [...], note?: "", expectedDeltas?: [...], parentProposalId?: null }` | A 立即入账返 `{ roundId }`；B 创建 `new_round` 待确认提案返 `{ proposalId }` |
| `edit_round` | A / B | `active` | A:房主；B:任一入座 | `{ roundId, events: [...], note?: "", reason: "必填1-100字" }` | A 立即修改原把并写 `round_edited`；B 创建 `edit_round` 提案返 `{ proposalId }` |
| `void_round` | A / B | `active` | A:房主；B:任一入座 | `{ roundId, reason: "必填1-100字" }` | A 立即置 `voided` 并回退筹码；B 创建 `void_round` 提案返 `{ proposalId }` |
| `rebuy` | A / B | `active` | A:房主；B:本人或房主 | `{ seatIndex, amount?: initial_buy_in, note?: "" }` | A 立即入账返 `{ rebuyId }`；B 创建 `rebuy` 提案返 `{ proposalId }` |
| `void_rebuy` | A / B | `active` | A:房主；B:任一入座 | `{ rebuyId, reason: "必填1-100字" }` | A 立即置 `voided` 回退投入与筹码；B 创建 `void_rebuy` 提案返 `{ proposalId }` |
| `confirm_proposal` | B | `active` | 已入座玩家（确认本人） | `{ proposalId }` | 标记自己为 `confirmed`；若全员确认则同一事务原子落账并返 `{ applied: true }` |
| `proxy_confirm_proposal` | B | `active` | **仅房主** | `{ proposalId, targetSeatIndex, reason: "必填1-60字" }` | 替目标未确认座位代确认并留痕；若全员确认则原子落账并返 `{ applied: true }` |
| `reject_proposal` | B | `active` | 非发起人已入座玩家 | `{ proposalId, reason: "必填1-100字" }` | 提案置 `rejected`，账本不变，写 `proposal_rejected` 审计日志 |
| `cancel_proposal` | B | `active` | 发起人或房主 | `{ proposalId }` | 提案置 `cancelled`，账本不变，写 `proposal_cancelled` 审计日志 |
| `update_settings` | A / B | `waiting` / `active` | 房主 | `{ name?, allowGuests? }` | 更新基础设置并写 `settings_updated` 审计日志（`allowGuests` 仅 B 模式 `waiting` 可改） |
| `rotate_link` | A / B | 任意非删除 | 房主 | `{ linkType: "readonly" \| "invite" }` | 撤销旧令牌并签发新令牌，返 `{ linkType, token }`（A 模式传 `invite` 返 409） |
| `settle_game` | A / B | `active` | 房主 | 无 | 校验无 `pending` 提案（有则 409），切至 `settled` 并写 `game_settled` 日志 |
| `heartbeat` | B | `waiting` / `active` | 已入座玩家 | 无（**免校验 `expectedRevision`**） | 仅更新 `last_seen_ms`，不递增 `revision` |

### 6.3 统一错误码表

| HTTP 状态 | `code` | 触发场景 |
|---|---|---|
| `400` | `INVALID_PARAMS` | 人数非 3/4、初始带入 ≤ 0、名称超长/空/重名、原因缺失、参数类型错误 |
| `400` | `ZERO_SUM_VIOLATION` | 单笔事件或整把筹码变动之和不为 0 |
| `400` | `EMPTY_ROUND_EVENTS` | `events` 为空或超过 20 笔 |
| `400` | `INVALID_REVISION` | 缺少合法非负整数 `expectedRevision` |
| `401` | — | 未登录访问 `/mahjong/*`（`requireLogin` 统一返回） |
| `403` | `READONLY_LINK_FORBIDDEN` | 对只读链接调用 `/join` 或 `/commands` |
| `403` | `OWNER_ONLY` | 非房主调用房主专属命令（或 A 模式写命令） |
| `403` | `SEAT_REQUIRED` | 邀请端未入座观战者调用 `/commands` |
| `403` | `GUESTS_DISABLED` | `allow_guests = 0` 时游客尝试 `/join` |
| `403` | `FORBIDDEN_ACTION` | 发起人驳回自己提案、非发起人/非房主撤回提案、普通玩家替他人发起补码 |
| `404` | `NOT_FOUND` | 牌局不存在或无权访问、链接无效/已撤销、目标把/补码/提案不存在 |
| `409` | `REVISION_CONFLICT` | `expectedRevision` 过期（响应体附带 `{ revision }`） |
| `409` | `PENDING_PROPOSAL_EXISTS` | B 模式已有待确认提案时尝试创建新提案 |
| `409` | `INVALID_GAME_STATE` | 状态不匹配（如未满座开局、开局后入座/离座、有待确认时终局、终局后写操作） |
| `409` | `SEAT_TAKEN` | 目标座位已被占用 |
| `409` | `MODE_NOT_SUPPORTED` | A 模式调用 B 模式确认/大厅命令或轮换 `invite` 链接 |
| `409` | `PROPOSAL_NOT_PENDING` | 提案已被确认/驳回/撤回 |
| `409` | `ROUND_ALREADY_VOIDED` | 试图修改或重复撤销已撤销的把/补码 |

---

## 7. 公开只读链接权限边界

1. **令牌隔离**：`mahjong_links` 明确区分 `link_type = 'readonly'` 与 `'invite'`，均只存 SHA-256 哈希。A 模式仅生成 `readonly` 链接；B 模式同时生成 `invite` 与 `readonly` 两条独立链接，互不影响，各自独立轮换。
2. **严格只读执行**：服务端通过 `token_hash` 查得 `link_type === 'readonly'` 时：
   - 仅放行 `GET /public/mahjong/:token`；
   - `POST /public/mahjong/:token/join` 与 `POST /public/mahjong/:token/commands` 一律直接拒绝 **HTTP 403 `READONLY_LINK_FORBIDDEN`**，即便请求附带房主 cookie 或 `participantToken` 也不放行写入！
3. **数据裁剪**：公开响应（含 `readonly` 与 `invite`）绝对不返回 `owner_id`、`user_id`、`actor_user_id`、`participant_token_hash` 或任何链接明文/哈希；不泄露未入座账号信息。
4. **前端展示**：打开 `/?mahjong=<readonlyToken>` 直接渲染只读看板（实时筹码榜、负余额提醒、逐把流水、修改历史、终局平账方案），完全不渲染记分/补码/编辑/撤销/结算按钮；打开 `/?mahjong=<inviteToken>` 时未入座仅见观战只读视角与空座「坐下」按钮。

---

## 8. 前端页面清单（竖屏手机优先）与指南更新

> **布局铁律（CLAUDE.md）**：
> - 所有整屏高度一律使用 `client/src/utils/viewport.js` 的 `fullViewportHeight()`，**禁止裸写 `100vh`**。
> - `AuthenticatedLayout` 内的页面（`MahjongHome.jsx`、`MahjongGame.jsx`）外层容器必须声明 `flex: 1, minHeight: 0, overflowY: "auto"`，确保手机端可顺畅下滑。
> - 所有请求统一经 `client/src/api/api.js` 封装，页面与组件禁止直接拼 Axios URL。
> - 全部界面按 iPhone 竖屏（390×664）优先设计：单列卡片、大触控按钮、底部粘性主操作栏（`记一把` / `补码`），不强求横屏。

### 8.1 路由与入口变更

- `client/src/pages/Dashboard.jsx`：
  - `SECTIONS` 中「麻将」移除 `status: "development"`，设为正式入口：`modes: ["单机记分", "多人核对"]`，文案「3–4 人通用麻将筹码记分台，支持房主单机记账看账或每人手机入座核对确认。」。
  - `IN_PROGRESS_MODULES` 新增 `"mahjong"`（复用现有 `MahjongIcon`，主色 `#7c3aed`，路径 `/games/mahjong/${id}`）；`progressText` 适配 `mahjong` 的 `waiting` 状态显示「等待开局」。
- `client/src/App.jsx`：
  - 顶层公开短路新增 `const mahjongToken = new URLSearchParams(location.search).get("mahjong");`（同时加入 `useEffect` 的跳过 `authStatus` 条件），渲染 `<MahjongPublic token={mahjongToken} />`。
  - `AuthenticatedLayout` 的 `isWorkspace` 追加 `|| location.pathname.startsWith("/games/mahjong")`。
  - 替换占位路由为：`/games/mahjong` → `<MahjongHome />`、`/games/mahjong/:gameId` → `<MahjongGame />`。

### 8.2 页面与组件清单

| 页面 / 组件 | 路径 / 职责 | 核心交互要点 |
|---|---|---|
| **麻将首页 & 建桌弹窗** | `client/src/pages/MahjongHome.jsx` | 顶部标题 + 「新建麻将牌局」按钮；可折叠 `MahjongGuide`；历史/进行中牌局列表（显示模式标签、状态、人数、已打把数、删除确认）。新建弹窗：模式二选一（默认 A「单机记分」/ B「多人核对」）、人数 4 人(默认)/3 人、统一初始带入额（默认 100）、A 模式填 N 位玩家名（默认东/南/西/北或自定义）、B 模式游客入座开关。 |
| **登录端牌局主台** | `client/src/pages/MahjongGame.jsx` + `components/mahjong/MahjongTable.jsx` | 统一承载：1) B 模式 `waiting` **入座大厅**（展示 3/4 个座位卡片、空位提示、二维码/复制邀请链接、移除座位、满座后房主点「开始记分」）；2) `active` **记分主台**（顶部 2×2 或 3 格筹码卡：当前筹码、净胜负、累计投入、负余额标红 + 「去补码」提示、在线小绿点 + 守恒校验徽标；顶部唯一「待确认卡片」；底部 Tab 切换「逐把流水 / 补码与审计历史 / 实时结算预演」；底部主操作按钮「记一把」「一键补码」「分享/二维码」「结束结算」）；3) `settled` **终局结算页**。 |
| **公开页（入座 / 参与 / 只读看板）** | `client/src/pages/MahjongPublic.jsx` | 承载 `/?mahjong=<token>`。`readonly` 令牌直接显示纯只读实时看板；`invite` 令牌支持登录自动识别或游客输昵称占座（`participantToken` 存 `localStorage`：`scorehub:mahjong-guest:${gameId}`，并在轮换链接后按 `gameId` 自动续绑），入座后复用同一套 `MahjongTable` 完整参与录把/确认/驳回/补码。 |
| **记一把弹窗（快捷 + 自由录入）** | `components/mahjong/MahjongRecordDialog.jsx` | 支持同一把添加多笔事件（底部「+ 再加一笔事件（血战/中途杠）」列表，每笔可删可改）：<br>• **快捷标签**：自摸 / 点炮(支持多选赢家一炮多响) / 明杠 / 补杠 / 暗杠 / 流局；自摸/暗杠/补杠支持折叠勾选付家（默认全选，血战可取消已胡家）。<br>• **自由录入标签**：填 N−1 家正负分，最后一家**自动实时补齐**为负和，总和不为 0 时禁用提交并高亮差额。<br>• 底部实时展示「本把合计各家变动」与 `ΣΔ = 0` 绿标校验；同时复用于「修改已入账的把」（预填原把事件 + 必填修改原因）。 |
| **待确认卡片（B 模式）** | `components/mahjong/MahjongPendingCard.jsx` | 醒目展示提案类型（新一把 / 修改第 X 把 / 撤销第 X 把 / 补码）、发起人、事件明细与各家变动（改把时并排对比「改前 → 改后」）、已确认进度（如 2/4）与每人确认状态；操作区：本人「确认入账」、任意非发起人「驳回（弹窗填原因）」、发起人/房主「撤回」、房主专属「代确认（针对未确认座位，弹窗填原因，若目标近 30 秒在线则二次警示）」。若最近一笔被驳回则展示驳回横幅 + 发起人一键「修改并重提」。 |
| **流水与审计历史** | `components/mahjong/MahjongLedgerTab.jsx` & `MahjongAuditTab.jsx` | 逐把流水倒序展示每把编号、每笔事件中文摘要、各家变动、`已修改(v2)` / `已撤销` / `含房主代确认` 标签、修改与撤销入口；审计历史时间线展示谁、何时、做了什么、改前/改后对比与原因。 |
| **补码弹窗** | `components/mahjong/MahjongRebuyDialog.jsx` | 默认选中目标座位（负余额玩家置顶推荐）与金额 = `initial_buy_in`（「一键补码」），可手动调整金额与备注；B 模式清晰提示「提交后需全桌确认入账」。 |
| **终局结算与平账页** | `components/mahjong/MahjongSettlementView.jsx` | 展示每人初始带入、累计补码、总投入、最终筹码、净胜负（纯分数/筹码，无任何元/金额字样）；直接调用 **`buildTransferPlan`**（`client/src/utils/accountingSettlement.js`）计算并展示「最少笔数筹码平账方案」（如 `小红 → 小明 151 分`），支持一键复制文字战绩。 |
| **分享链接与二维码弹窗** | `components/mahjong/MahjongShareDialog.jsx` | 展示二维码 + 链接 + 「复制链接」+ 房主「重置链接」；B 模式分 tab 展示「玩家入座邀请链接」与「观众只读看板链接」，并明确提示两者的权限差异。 |

### 8.3 使用指南与真实截图更新（CLAUDE.md 强约束）

- **指南组件**：`client/src/components/mahjong/MahjongGuide.jsx`，严格遵循 `card-game-guides-and-scroll.test.js` 四分类顺序：
  1. `rules`（「游戏规则」）：大白话解释零和筹码、负余额不卡牌局与最少转账平账。
  2. `offline`（「线下记分」）：一句话 + 真实截图，覆盖 A 模式单机记分 + 扫码看账、B 模式多人入座 + 确认/驳回/房主代确认、一把多事件、补码与终局平账。
  3. `online`（「线上对局」）：明确空状态说明「暂无线上发牌对局，本期专注实体麻将筹码记分台（支持单机记分与多人手机协同核对）」。
  4. `faq`（「常见问题」）：大白话朋友问答风格（先给直接结论，再举具体例子；禁止抽象条列），解答负余额怎么处理、算错怎么改、有人手机没电怎么办、为什么只算筹码不算钱等。
- **截图脚本**：`client/scripts/capture-mahjong-guide.cjs`（参照 `capture-guandan-guide.cjs`：临时 SQLite + 进程内后端 + Vite + Playwright 390×664 真实点击，输出至 `client/public/guide/mahjong/*.jpg`，结束清理临时库）。
- **回归测试接入**：把麻将指南加入 `server/test/card-game-guides-and-scroll.test.js`，锁定四分类、截图存在性及 `MahjongHome.jsx` / `MahjongGame.jsx` 滚动与禁用裸 `100vh`。
- **同步文档**：更新 `docs/USER.md`、`docs/DEVELOPER.md`、`README.md`（`CLAUDE.md` 属 L1 共享规则，在合并 master 阶段经主人同意后同步更新）。

---

## 9. 分工、开发顺序与 Worktree / 端口规则

严格按 `CLAUDE.md` 与 `docs/AI-COLLABORATION.md` 执行：

1. **阶段 0 — 计划与验收契约（Claude 5.5 high，已完成）**
   - 分支：`feat/mahjong-score`（worktree `/root/code/Activities/.claude/worktrees/mahjong-score`）。
   - 产出：`PLAN.md`、`acceptance/ACCEPTANCE.md`、`acceptance/acceptance.sh`。
2. **阶段 1 — 后端与迁移（Neon high）**
   - 从 `feat/mahjong-score` 新开独立 worktree（如 `feat/mahjong-backend`），**不修改 master 工作区**。
   - 按第 4、5、6 节实现：
     - `server/schema.sql` + `server/migrations/index.js`（v22 `mahjong_scoring` + `getTableCounts`）
     - `server/mahjong.js`（事件校验与零和计算、账本重算与全局守恒断言、最少转账计算并与 `accountingSettlement.js` 保持一致）
     - `server/mahjong-routes.js`（完整路由、事务状态机、乐观锁、权限隔离、审计日志）
     - `server/app.js` 注册路由、`server/dashboard-routes.js` 加入 `'mahjong'`、`server/server.Dockerfile` 追加 COPY 行
     - 完整单测：`server/test/mahjong.test.js`（纯计算、7 类事件、多事件组合、负余额、守恒、最少转账与 `buildTransferPlan` 一致性）、`server/test/mahjong-api.test.js`（A/B 模式全流程、确认/驳回/重提/撤回/房主代确认/改把/撤把/补码/权限拒绝/409 并发/3 人与 4 人局）、更新 `server/test/migrations.test.js`（含 v21→v22 升级与约束测试）和 `server/test/dashboard.test.js`。
   - 开发容器调试：使用 `bash dev-sh/start-dev.sh --own-backend`（自动分配 5174–5179 与独立后端容器 3003–3009 及副本库，**严禁重建共享 3002 或占用 5173**）；自测 `cd server && npm test` 与黑盒运行 `BASE_URL=http://127.0.0.1:<own-port> bash future/mahjong-score/acceptance/acceptance.sh`。
   - **禁止为了通过验收而修改 `future/mahjong-score/acceptance/` 下的文件**；若认为契约有误，向协调方提出由协调方核对修订。
3. **阶段 2 — 前端与指南（Neon xhigh）**
   - 阶段 1 后端分支就绪后，基于后端分支新开独立 worktree（如 `feat/mahjong-frontend`），启动 `bash dev-sh/start-dev.sh --own-backend` 联调。
   - 按第 8 节完成全部页面/组件、`api.js`、`App.jsx`、`Dashboard.jsx`、`MahjongGuide.jsx`、`capture-mahjong-guide.cjs` 截图、`card-game-guides-and-scroll.test.js` 与 `docs/USER.md`/`docs/DEVELOPER.md`/`README.md`。
   - 完成后验证 `cd client && npm run lint && npm run build`，并用 Playwright 390×664 竖屏逐页截图自检无溢出、无截断、无控制台报错；验收创建的测试牌局务必调用删除接口清理。
4. **阶段 3 — 独立验收与上线前检查（Claude 5.5 high）**
   - 拉取完整前后端代码至独立 worktree，用 `--own-backend` 启动并运行：
     - 全量后端测试 `cd server && npm test`
     - 前端构建 `cd client && npm run lint && npm run build`
     - 黑盒验收脚本 `bash future/mahjong-score/acceptance/acceptance.sh`（双账号全条目通过）
     - Playwright iPhone 390×664 端到端走查 A/B 双模式与公开只读页
   - 向主人汇报结果；**合并到 `master`（L1）、重建共享后端 3002（L1）、push（L2）、生产发布（L2 + `MIGRATE PROD 22`）均须等待主人逐项明确批准**。
   - 向主人报任何开发端口前，必须先运行 `bash dev-sh/dev-ports.sh` 并原样贴出对应行核对。

---

## 10. 验收标准（摘要，完整编号见 `acceptance/ACCEPTANCE.md`）

1. `cd server && npm test` 全量通过（含 v21→v22 migration、dashboard 进行中、指南四分类与滚动约束、麻将纯逻辑与全 API 单测）。
2. `cd client && npm run lint && npm run build` 零错误通过；`server/server.Dockerfile` 已含全部新后端文件。
3. `future/mahjong-score/acceptance/ACCEPTANCE.md` 中 `AC-01`～`AC-28` 全部通过，且黑盒接口脚本 `future/mahjong-score/acceptance/acceptance.sh` 退出码为 `0`（零失败）。
4. 守恒铁律与权限边界无漏洞：非零和必拒（400）、负余额可继续记分且 $\sum(\text{筹码}-\text{投入})=0$ 恒成立、只读链接写操作必拒（403）、旧 revision 必拒（409）、B 模式双 pending 必拒（409）、房主代确认与所有改/撤操作均留不可变历史。
5. 终局结算纯筹码/分数无金额换算，最少笔数转账方案与 `client/src/utils/accountingSettlement.js` 的 `buildTransferPlan` 完全一致。
6. 手机竖屏 UI（390×664）无溢出/截断/报错，使用真实截图的指南与文档均已同步。

---

## 11. 风险与阻塞

1. **并行开发与共享环境隔离**：当前有其他会话使用 master 工作区及 `/tmp` 跑掼蛋测试，各实现者必须在各自 worktree 中开发并使用 `--own-backend`，绝不触碰 3002/5173 及主工作区。
2. **schema 版本号冲突**：合并至 `master` 前须再次确认无其他已合入分支占用 v22；若发生冲突，按 `CLAUDE.md` 规定顺延为下一个空闲版本并重跑 migration 测试。
3. **Node 与 `better-sqlite3` ABI**：宿主机运行后端测试若遇 ABI 不匹配，请在 Node 20 开发容器内执行 `npm test`（不要直接污染主工作区依赖）。
4. **二维码库选型**：若新增 `qrcode` 包须注意更新 `client/package-lock.json` 并确认不显著增大单 chunk 体积；严禁引入在线二维码图片 URL。
5. **待确认项（第 3 节）**：4 项默认规则已写明，建议后端开工前由主人一次性确认，避免返工。

最后更新：2026-12-16
