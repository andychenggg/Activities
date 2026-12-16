# 麻将记分（mahjong-score）验收契约

- **对应方案**：[`future/mahjong-score/plan/PLAN.md`](../plan/PLAN.md)
- **维护方**：协调与验收方（Claude 5.5 high）；实现方不得为通过测试而擅自修改本目录下的契约或脚本（如有异议请向协调方反馈核对）。
- **自动化黑盒脚本**：[`acceptance.sh`](acceptance.sh)（覆盖 `AC-01`～`AC-23` 全部后端黑盒 API 断言；`AC-24`～`AC-28` 通过单测、构建与 Playwright 移动端走查验收）。

---

## 运行黑盒脚本（`acceptance.sh`）

在启动本分支独立后端容器（`bash dev-sh/start-dev.sh --own-backend`，切勿对着生产 `3001` 运行）后执行：

```bash
BASE_URL=http://127.0.0.1:<own-backend-port> \
USER_A=<开发测试账号，如 simtest> \
PASS_A=<账号密码> \
USER_B=<可选第二账号，用于跨用户隔离与登录入座> \
PASS_B=<第二账号密码> \
bash future/mahjong-score/acceptance/acceptance.sh
```

> 说明：
> - 严禁把任何测试密码硬编码进脚本或文档。
> - 脚本结束时（`trap cleanup EXIT`）会调用 `DELETE /mahjong/games/:id` 自动清理**本次脚本创建**的所有测试牌局，不留脏数据。
> - 后端尚未实现接口时脚本会按条报告 `FAIL` 并以非 0 退出码结束，属预期行为。

---

## 验收条目总览（`AC-01`～`AC-36`）

### A. 认证、隔离、建桌校验与只读边界

| 编号 | 验证方式 | 验收要求与通过标准 |
|---|---|---|
| **AC-01** | `acceptance.sh` | **认证、跨用户隔离与 CSRF 拦截**：未登录调用 `GET /mahjong/games`、`POST /mahjong/games` 返回 `401`；带伪造跨站 `Origin: https://evil.example` 的写请求返回 `403`；用户 B（未入座）调用 `GET/POST/DELETE /mahjong/games/:gameId` 访问用户 A 的牌局一律返回 `404`。 |
| **AC-02** | `acceptance.sh` | **建桌参数强校验**：支持 `seatCount = 4` 与 `seatCount = 3`；`seatCount = 2` 或 `5` 返回 `400 INVALID_PARAMS`；`initialBuyIn <= 0` 或非整数返回 `400`；A 模式重名玩家返回 `400`；合法建桌后全员 `initial_buy_in === total_buy_in === current_chips === game.initial_buy_in`（不可能单人错发）。 |
| **AC-03** | `acceptance.sh` | **Dashboard 进行中汇总**：新建 A 模式（`active`）或 B 模式（`waiting`）牌局后，`GET /dashboard/in-progress` 返回含 `module === "mahjong"` 的条目；终局 `settled` 后该牌局自动从进行中消失。 |
| **AC-04** | `acceptance.sh` | **公开只读链接权限边界**：对 A 模式与 B 模式的 `readonly` 令牌调用 `GET /public/mahjong/:token` 返回 `200`，`viewer.kind === "readonly"`、`viewer.can_act === false`、`viewer.can_join === false`，响应中不含 `owner_id`/`user_id`/`actor_user_id`/`participant_token_hash`；对该只读令牌调用 `POST /join` 或 `POST /commands` 一律返回 `403 READONLY_LINK_FORBIDDEN`（即便携带房主 cookie 也拒绝）；房主调用 `rotate_link` 轮换后，旧令牌返回 `404`，新令牌返回 `200`。 |

### B. 零和事件、负余额、补码与乐观锁

| 编号 | 验证方式 | 验收要求与通过标准 |
|---|---|---|
| **AC-05** | `acceptance.sh` | **全部 7 类事件精确算分**：在同一 4 人 A 模式牌局中逐一验证：`zimo`（8 分 → `[+24,-8,-8,-8]`）、`dianpao` 一炮双响（seat 2 炮 seat 0 的 16 与 seat 1 的 8 → `[+16,+8,-24,0]`）、`ming_gang`、`bu_gang`（全员付 & 单家付）、`an_gang`、`liuju`（`[0,0,0,0]`）、`free_transfer`。每把后筹码与手算值完全一致且 `conservation.balanced === true`。 |
| **AC-06** | `acceptance.sh` | **一把多笔零和事件（血战/中途杠）**：单把同时包含 `an_gang` + `ming_gang` + `bu_gang` + 血战指定付家 `zimo (payer_seats=[1,3])`，整把 `deltas` 为四笔事件逐座位之和且总和为 `0`，各座位筹码精确累加。 |
| **AC-07** | `acceptance.sh` | **非零和与空事件拒绝**：`free_transfer` 提交 `deltas: [10, -5, 0, 0]`（总和不为 0）返回 `400 ZERO_SUM_VIOLATION`；提交空数组 `events: []` 返回 `400 EMPTY_ROUND_EVENTS`；拒绝后 `revision`、筹码与把数均不变。 |
| **AC-08** | `acceptance.sh` | **负余额不卡牌局**：将某玩家扣分至负数（如 `-51`），提交成功且 `is_negative === true`；在此负余额状态下继续录下一把扣至更负（如 `-70`）仍成功入账，且全局守恒 $\sum(\text{current\_chips} - \text{total\_buy\_in}) === 0$ 恒成立。 |
| **AC-09** | `acceptance.sh` | **A 模式补码与撤销补码**：对负余额玩家执行一键补码（默认金额 `initial_buy_in`）与自定义补码，`total_buy_in` 与 `current_chips` 同步增加、`net_profit` 不变、`conservation.balanced === true`、`audit_logs` 记录 `rebuy_committed`；撤销补码（`void_rebuy`）后等额回退并记录 `rebuy_voided`（含改前改后）。 |
| **AC-10** | `acceptance.sh` | **乐观锁并发控制**：使用过期 `expectedRevision` 调用 `POST .../commands` 返回 `409 REVISION_CONFLICT` 且响应含最新 `revision`；缺少 `expectedRevision` 返回 `400 INVALID_REVISION`；状态未被脏写。 |

### C. A 模式编辑、撤销与不可变历史

| 编号 | 验证方式 | 验收要求与通过标准 |
|---|---|---|
| **AC-11** | `acceptance.sh` | **A 模式修改已入账的把**：对已入账把调用 `edit_round`（须填原因），筹码按新旧差值精确重算、守恒成立、`round.version` 递增为 `2`、`audit_logs` 产生 `round_edited` 记录并包含操作者、时间、原因、`before` 与 `after` 完整快照。 |
| **AC-12** | `acceptance.sh` | **A 模式撤销已入账的把**：对已入账把调用 `void_round`（须填原因），该把变为 `voided`、筹码精确回退、守恒成立、`audit_logs` 产生 `round_voided` 记录（含 `before`/`after`）；再次修改或重复撤销该把返回 `409 ROUND_ALREADY_VOIDED`。 |

### D. B 模式入座锁定与多手机全桌确认状态机

| 编号 | 验证方式 | 验收要求与通过标准 |
|---|---|---|
| **AC-13** | `acceptance.sh` | **B 模式大厅入座、游客开关与开局锁座**：建桌后 `status === "waiting"`、房主占 0 号座；未满座调用 `start_game` 返回 `409`；`allowGuests = false` 时未登录游客调用 `/join` 返回 `403 GUESTS_DISABLED`；`allowGuests = true` 时游客与登录账号可分别入座并获得独立 `participantToken`（游客）或绑定账号（登录用户）；未入座观战者调用 `/commands` 返回 `403 SEAT_REQUIRED`；满座后房主 `start_game` 进入 `active`，此后禁止再入座/离座/换座/移人（返回 `409`）。 |
| **AC-14** | `acceptance.sh` | **B 模式录一把全员确认入账**：任意非房主已入座玩家调用 `submit_round`，返回 `pending` 提案（发起人自动确认 `confirmed_count === 1`），此时 `rounds` 不增、筹码不变；其余座位依次 `confirm_proposal`，前 $N-2$ 人确认后仍未入账，最后一人确认后原子落账、`rounds` 新增、筹码更新且守恒成立。 |
| **AC-15** | `acceptance.sh` | **同一时间只允许一个待确认提案**：当前存在 `pending` 提案时，任何玩家再次调用 `submit_round`、`edit_round`、`void_round` 或 `rebuy` 均返回 `409 PENDING_PROPOSAL_EXISTS`。 |
| **AC-16** | `acceptance.sh` | **任意玩家驳回并写原因 + 修改重提**：非发起人调用 `reject_proposal` 不填原因返回 `400`；填原因返回 `200`，提案置 `rejected`、`pending_proposal === null`、`last_rejected_proposal.reject_reason` 正确、账本与筹码不变、`audit_logs` 记录 `proposal_rejected`；发起人自己不能调用 `reject_proposal`（返回 `403`）；随后携带 `parentProposalId` 修改重提可进入新一轮全员确认并成功入账。 |
| **AC-17** | `acceptance.sh` | **待确认撤回权限**：仅发起人或房主可调用 `cancel_proposal`（其他座位返回 `403`）；撤回后 `pending_proposal === null`，账本不变，写 `proposal_cancelled` 审计日志，且允许提交新提案。 |
| **AC-18** | `acceptance.sh` | **房主代确认并留痕**：非房主调用 `proxy_confirm_proposal` 返回 `403 OWNER_ONLY`；房主不填原因返回 `400`；房主填原因代确认掉线座位成功，并推动提案全员确认落账；落账后该把 `has_proxy_confirm === true` 且 `proxy_confirmations` 含目标座位与原因，`audit_logs` 含 `proposal_proxy_confirmed`。 |
| **AC-19** | `acceptance.sh` | **B 模式修改已入账的把需全桌重新确认**：任一入座玩家发起 `edit_round` 进入 `pending`；在全员确认前，原把 `deltas`/`version` 与全桌筹码**均不变**；若被驳回原把完好无损；重新发起并全员确认后，原把更新（`version === 2`）、筹码精确重算、守恒成立、`audit_logs` 记 `round_edited`（含改前改后）。 |
| **AC-20** | `acceptance.sh` | **B 模式撤销已入账的把需全桌确认**：发起 `void_round` 进入 `pending`；确认前原把与筹码不变；全员确认后置 `voided`、筹码回退、写 `round_voided` 日志。 |
| **AC-21** | `acceptance.sh` | **B 模式补码需全桌确认**：发起 `rebuy` 进入 `pending`；确认前 `total_buy_in` 与 `current_chips` 均不变；全员确认后等额增加、`net_profit` 不变、守恒成立、`audit_logs` 记 `rebuy_committed`。 |

### E. 终局纯筹码结算与 3 人兼容

| 编号 | 验证方式 | 验收要求与通过标准 |
|---|---|---|
| **AC-22** | `acceptance.sh` | **终局结算与最少转账平账**：存在 `pending` 提案时 `settle_game` 返回 `409`；正常 `settle_game` 后 `status === "settled"`，此后任何记分/改把/补码均返回 `409`；`settlement.players` 含每人 `initial_buy_in`、`rebuy_total`、`total_buy_in`、`current_chips`、`net_profit`（且不含任何金额/汇率字段）；`settlement.transfers` 笔数 ≤ $N-1$，逐笔净收支与每人 `net_profit` 完全核平，且与 `client/src/utils/accountingSettlement.js` 的 `buildTransferPlan` 输出完全一致。 |
| **AC-23** | `acceptance.sh` | **3 人牌局完整闭环**：`seatCount = 3` 建桌 → 自摸（其余 2 家付）、点炮、暗杠（其余 2 家付）、负余额、补码、终局最少转账平账（最多 2 笔）全部正确。 |

### F. 数据库迁移、工程构建、移动端 UI 与指南

| 编号 | 验证方式 | 验收要求与通过标准 |
|---|---|---|
| **AC-24** | `npm test` (`migrations.test.js`) | **Schema v22 迁移与约束**：从 v21 数据库执行 `runPendingMigrations` 平滑升至 v22 且旧表行数不变；重复迁移幂等（0 条待执行）；CHECK / UNIQUE / 单 pending 局部唯一索引 / 级联删除生效；`PRAGMA integrity_check === 'ok'`、`foreign_key_check.length === 0`。 |
| **AC-25** | `npm test` + Dockerfile 检查 | **后端全量单测与容器打包**：`server/server.Dockerfile` 包含 `mahjong.js`、`mahjong-routes.js` 等全部新增后端文件 COPY；Node 20 环境下 `cd server && npm test` 全量通过（零失败、零跳过新增测试）。 |
| **AC-26** | `npm run lint && npm run build` + 页面核查 | **前端构建与首页入口**：`cd client && npm run lint && npm run build` 通过；Dashboard「麻将」卡片无「即将上线」状态，点击进入 `/games/mahjong`；进行中栏展示并可一键回到未结束麻将局。 |
| **AC-27** | Playwright iPhone 390×664 | **移动端竖屏 UI 走查**：覆盖建桌、A 模式记分（快捷 + 自由录入自动补齐）、负余额红字与一键补码、流水修改/撤销与审计历史、B 模式入座/待确认/驳回/房主代确认、终局纯筹码平账页、公开只读看板；全部页面无横向溢出、无按钮截断、无控制台报错、无裸 `100vh`、`AuthenticatedLayout` 页面可正常滚动。 |
| **AC-28** | `card-game-guides-and-scroll.test.js` + 人工核对 | **新手指南、真实截图与文档同步**：`MahjongGuide.jsx` 严格按四分类顺序编写（FAQ 用大白话朋友风格），`capture-mahjong-guide.cjs` 跑通并生成全部真实截图至 `client/public/guide/mahjong/`，`docs/USER.md`、`docs/DEVELOPER.md`、`README.md` 已同步更新。 |

### G. 主人 2026-12-16 补充（AC-29～AC-35 已写入 acceptance.sh；AC-36 由 Playwright 走查）

| 编号 | 方式 | 条目 |
|---|---|---|
| **AC-29** | API | 事件里带 `fan` / `base_score` / `capped`，或建桌带 `baseScore` / `fanCalcMode` / `scoreCap`，返回 400；分数为小数、0 或负数时返回 400。 |
| **AC-30** | API | B 模式大厅加线下席位“老王”：开局后任何提案创建时，老王的投票自动为房主代确认，原因是“线下席位”，审计里有 `proposal_proxy_confirmed`。老王的座位不能发起提案。 |
| **AC-31** | API | 房主代确认不填原因返回 400；填原因后对在线玩家也能代确认，审计记录原因和 `target_was_offline`。 |
| **AC-32** | API | 结算后房主 `reopen_game` → 状态 `active`，审计 `game_reopened`；再记一把自摸 S=5（4 人）后再结算（脚本中净输赢 [+1,+7,+5,-13]，转账总额 13）：平账按新账本，净输赢和 = 0，全桌余额和 = 全桌带入和。非房主 reopen 返回 403/404。 |
| **AC-33** | API | 游客清空令牌后申请认领座位 → 房主批准 → 新令牌可提交命令，旧令牌返回 403；同一座位第二个 pending 认领返回 409；房主驳回后令牌不变。 |
| **AC-34** | API | B 模式流局直接入账，不产生提案，余额不变，把数 +1；有 pending 提案时流局返回 409；提交人撤销流局不需确认，审计 `round_voided`。 |
| **AC-35** | API 并发 | 3 个座位同一时刻 `confirm_proposal`：零 409、零 500，只入账一次；拿旧 `proposalVersion` 确认返回 409。 |
| **AC-36** | Playwright iPhone | 只读链接和邀请链接显示本地生成的二维码（网络面板无外部二维码请求），扫码内容等于链接。 |
