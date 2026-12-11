# 德州扑克线上对局执行记录

## 状态

- 状态：已上线生产（release `20261211013853-67ddae073eb3`，schema v16）
- 负责：Claude
- 工作区：`/root/code/Activities/.claude/worktrees/quirky-mcnulty-4ab33e`（分支 `claude/quirky-mcnulty-4ab33e`）
- 对应计划：`future/texas-holdem-online/plan/PLAN.md`
- 开始时间：2026-12-10
- schema：占用 v16
- 当前阶段：已合并 master、push 并发布生产（2026-12-11）

## 计划（7 步，每步一个可独立验证的提交）

1. 纯逻辑引擎 `server/texas-holdem-engine.js` 与测试
2. schema v16 migration（同时改 `schema.sql`）
3. commands 端点线上状态机：`act`、`add_bot`/`remove_bot`、超时自动过牌/弃牌
4. 按观看者裁剪快照 + 不泄露他人底牌的 API 测试
5. 三档电脑玩家（决策输入为该座位裁剪视图）
6. 前端线上牌桌与建桌模式选择（默认/高级设置分层）
7. 新手指南截图与文档

## 已完成

- 第 1 步（d45cabe）：`server/texas-holdem-engine.js` 纯逻辑引擎：`crypto.randomInt` Fisher-Yates 洗牌、7 选 5 牌型评估（含 A-5 顺子、踢脚、平局）、无限注合法动作与最小加注（不足额全下不重新开放加注）、无人跟注部分退回、街道推进、全下提前亮牌、边池摊牌与零头分配、标准亮牌顺序（输家自动盖牌）、`buildSeatView` 裁剪视图。
- 第 2 步（4fe422f）：schema v16：`texas_holdem_games.play_mode/action_timeout_seconds/guest_can_sit/online_next_hand_at`、`texas_holdem_participants.is_bot/bot_level`、`texas_holdem_seats.timeout_streak`、新表 `texas_holdem_online_hands`（引擎状态，只在服务端）与 `texas_holdem_actions`（公开行动日志）。
- 第 3 步（972d0b5）：`server/texas-holdem-online.js` + commands 端点：`act`、`add_bot`/`remove_bot`（仅创建者、至少 1 名真人、手中移除延后到手末）、`rebuy`（筹码少于初始筹码、两手之间）、`update_online_settings`（游客可坐下、行动时限）；超时能过则过否则弃，连续两手超时站起留座（`left`，点“回到座位”）；结果展示 5 秒后自动开下一手；线上/线下专用命令互相拒绝；线上桌登录用户经邀请链接加入时记录身份。
- 第 4 步：观看者按参与者身份（而非座位）匹配，避免换人坐进旧座位看到上一位底牌；电脑决策经 `bot.decideBotAction` 调用便于测试拦截；`server/test/texas-holdem-online-privacy.test.js` 覆盖创建者/玩家/弃牌玩家/观众/匿名/伪造令牌/非创建者登录用户/命令响应/只读页/换座/电脑决策输入，变异测试（放开裁剪或亮出输家）均能使测试失败。

- 第 5 步（e14c284）：`server/texas-holdem-bot.js` 三档电脑，只引用 `crypto` 与引擎，输入只有 `{view, level, history, randomInt}`：简单 = 起手牌 Chen 公式/成牌强度 + 随机扰动；普通 = 再算底池赔率与位置；困难 = 蒙特卡洛胜率（只对未知牌抽样，总评估上限 1600 次）+ 对手公开行动画像 + 位置。引擎新增直接评估 `evaluateStrength`（与穷举 7 选 5 一致性测试），困难档单次决策约 1-5ms。`server/test/texas-holdem-bot.test.js` 锁定电脑拿不到牌堆/他人底牌、合法动作、各档行为。
- 第 6 步（c3a6354）：前端 `TexasHoldemOnlineTable.jsx`（牌桌绿呢、公共牌、倒计时、轮到自己时固定在底部的手牌与操作条：弃牌/过牌或跟注/最小·半池·一池·全下/滑块/输入；座位、电脑难度菜单、暂离/回到座位/补码/站起观战、行动记录、统计、设置与结束弹窗）、`texasHoldem/TexasHoldemOnlineHelpDialog.jsx`（怎么玩 / 电脑怎么出牌？）、`utils/texasHoldemOnline.js`（轮到自己 1 秒轮询，否则 1.5 秒；409 自动重取重试）；建桌弹窗改为“线下记分 / 线上对局”模式选择 + 默认规则卡 + 高级设置（限时、游客可坐下）。同时修复 `server.Dockerfile` 漏拷新模块导致容器 MODULE_NOT_FOUND。
- 第 7 步：`client/scripts/capture-texas-holdem-guide.cjs` 新增线上桌截图（固定牌堆、真实时钟和电脑决策）：`online-create`、`online-add-bot`、`online-turn`、`online-result`、`online-bot-help`；建局弹窗变化后重截线下 `step-create`、`feature-advanced` 等。脚本临时后端设置 `SCOREHUB_ALLOWED_ORIGINS` 放行 5180（来源白名单上线后原脚本已无法运行）。指南新增“没有扑克牌：线上对局”一节，删去“线上对局在规划中”；README、docs/USER.md、docs/DEVELOPER.md、CLAUDE.md 同步。

- 验收反馈修复（2026-12-10）：
  - 暂离后下注条闪现（3eeb230）：推进循环每步重新取时间，暂离者不下发 `legal_actions`，新增「取消暂离」。
  - 电脑弃牌太多：实测 6 人桌普通档仅 7% 主动入池、面对下注 88% 弃牌；按用户选择改为朋友局偏松，三档主动入池 43-46%、面对下注弃牌 43-46%。并加入筹码意识：跟注占剩余筹码比例越大门槛越高，压上大半筹码的加注只用强牌。
  - 暂停（用户选择：创建者随时暂停）：`pause_game`/`resume_game`，暂停时不推进、`act` 返回 409，继续时把截止时间和下一手时间顺延。
  - 补码（用户选择：需全桌同意）：取消自助补码与电脑自动补满。输光的真人「申请补码」，其他在座真人全部同意才入账；电脑输光即离座。v16（尚未发布）增加 `online_paused_at`、`rebuy_requested_at`、`texas_holdem_rebuy_approvals`，本 worktree 的开发库副本已先备份，再以只加列、加表的方式补齐。
  - 摊牌结果展示时间从 5 秒改为 8 秒（无人跟注 4 秒），新一手显示「上一手回顾」（公共牌、亮出的底牌、每人输赢及剩余筹码），结果框显示“你本手 ±X，剩 Y”。
  - 按钮跳位（3091bbf 线上、随后一并修线下）：原按钮玩家手末离座时，按钮会跳回座位号最小的人，导致有人被跳过按钮和盲注。`getNextButtonSeat` 改为从原按钮座位顺时针找下一位，新增 `resolveButtonSeat` 处理开新一手时预定按钮座位已空的情况；线上、线下共用。用户确认最少人数保持 2 人。
  - 电脑加注、3bet、全下、诈唬太少：实测原来 PFR 2-3%、3bet 0-1%、空气牌诈唬 5-12%。重写为分档风格参数（开池、3bet、价值下注、持续下注、半诈唬、诈唬加注），压上大半筹码只有强牌或短码才全下，困难档翻后胜率打七折（留下的对手牌通常更好）。6 人纯电脑桌实测：PFR 14/16/21%，3bet 6-7%，被过牌后下注 34-36%，空气牌诈唬 16-27%，出现全下的手 11-17%，VPIP 仍为 43-47%。隐私测试改为先记电脑座位、只检查第一手（电脑可能输光离座）。
  - 线上线下区分不明显、线上缺指南：新增 `texasModes.js` + `TexasModeBadge`（线下蓝色纸牌、线上青色机器人），列表卡片左边框/图标/标签按玩法着色并加“全部 / 线下记分 / 线上对局”筛选，两种牌桌标题上方加玩法标签，建局弹窗的玩法按钮同色。指南拆成两个标签；线上标签为完整指南（七步上手、默认规则、打到一半会遇到的事），新增截图 online-invite、online-sit、online-last-hand、online-pause、online-settle；线上“怎么玩”加“看图文指南”跳到 `?guide=online`。本桌战绩表头在手机上不再折行。用户给的微信公众号参考文章被人机验证拦截，用户随后贴了截图（五子棋禁手简介：居中章节标题、【小标题】分组、术语加粗+括号解释+下方小图、“因此……”收束、【注意事项】【特殊案例】）。据此给线上指南加“规则简介”：流程、牌型大小（复用牌桌 `PlayingCard` 真实牌面，构成牌型的牌高亮）、操作、位置（新增 online-actions、online-positions 截图）、注意事项、特殊案例。
  - 用户反映的“输光后筹码自动多出一些”经查不是补码：第 26 手对方全下 2,123 而用户有 2,190，多出的 67 本就不在风险内；新的结果说明让这一点一目了然。

## 发布进度（2026-12-10 夜）

- 用户说“上线吧，有什么问题你自己决定”。已把 master 合进本分支（CLAUDE.md 冲突：schema 行保留 v16，生产记录行用 master 的 release `20261210094645-900a3939faab`），后端 67/67、前端 lint/build 通过后 master 快进到 `f2386f4` 并 push 到 GitHub。
- 生产服务器（本机 `/root/code/Activities`）：`deploy-prod.test.sh` 10 项 PASS；`deploy-prod.sh check` 通过，生产库临时副本 v15 → v16 演练成功。
- **未执行 `deploy-prod.sh all`**：有待执行 migration，脚本要求在交互终端输入 `MIGRATE PROD 16`，CLAUDE.md 规定不得绕过该门禁，AI 不伪造终端代为输入。生产仍为 `900a393`、schema v15，完整性 ok、外键 0。
- 用户回来后在服务器交互终端执行 `cd /root/code/Activities && bash release-sh/deploy-prod.sh all`，按提示输入 `MIGRATE PROD 16`；之后由 AI 核对 status、首页、`/api/auth/status` 和匿名拒绝路径，并在 CLAUDE.md 记录发布。

## 生产发布完成（2026-12-11）

- 用户在交互终端执行 `deploy-prod.sh all` 并输入 `MIGRATE PROD 16`：release `20261211013853-67ddae073eb3`（commit `67ddae0`），生产 schema v15 → v16，备份 `/var/backups/scorehub/20261211013853-67ddae073eb3/`（含 sha256 与 migration 前后快照）。
- 发布后核对：`deploy-prod.sh status` 前端/后端均为新 release，currentVersion = latestVersion = 16，integrityCheck ok，外键问题 0，原有数据计数不变；后端容器重启 0 次。
- 公网：首页、`/api/auth/status` 200；匿名访问 `/api/texas-holdem/games`、`/api/dashboard/in-progress`、`/api/dou-dizhu/games` 401；`flowbyte.page` 301 跳主域名。

## 待办

- 可选：真机/Simulator 验收线上牌桌底部固定操作条与安全区。

## 设计要点

- 线上手牌状态以 JSON 存在 `texas_holdem_online_hands.state_json`（含牌堆、公共牌、全部底牌），只在服务端读取；对外一律经引擎 `buildSeatView(state, viewerSeatId)` 裁剪。
- 每次行动后把逐街投入同步回 `texas_holdem_street_entries`、筹码同步回 `texas_holdem_seats`、结算写 `texas_holdem_take_results`，统计、底池计算与线下共用。
- 无后台进程：超时、电脑行动和下一手开局都在下一次请求/轮询时由 `advanceOnlineGame` 处理（单独事务，推进后 revision 变化，旧 revision 提交返回 409）。

## 涉及文件

- `server/texas-holdem-engine.js`、`server/texas-holdem-online.js`、`server/texas-holdem-bot.js`、`server/texas-holdem-routes.js`
- `server/schema.sql`、`server/migrations/index.js`
- `server/test/texas-holdem-engine.test.js`、`server/test/texas-holdem-online-api.test.js`、`server/test/texas-holdem-online-privacy.test.js`、`server/test/helpers/texas-online-harness.js`、`server/test/migrations.test.js`

## 验证结果

- 2026-12-10 第 1-4 步：`cd server && npm test` 通过（55/55，含原有线下德扑 API 测试）。
- 2026-12-10 第 5-7 步完成后：`cd server && npm test` 62/62 通过；`cd client && npm run lint` 0 错误（1 条既有 warning，与本任务无关）；`npm run build` 通过（已知 >500kB chunk 警告）。
- `bash dev-sh/start-dev.sh --own-backend`：本 worktree 后端容器 3003，数据库为共享开发库副本并迁移到 v16；前端 5175。Playwright iPhone 390×844（开发测试账号一键登录）：通过 UI 建线上桌、加简单/困难电脑、打完 4 手，控制台 0 错误、竖屏/横屏无横向溢出；横屏固定操作条遮挡公共牌问题已修复。指南线上一节 5 张截图均加载，无溢出、无控制台错误。
- 验收反馈修复后：`npm test` 66/66 通过，lint 0 错误，build 通过。Playwright 双浏览器（创建者 + 游客）验证：暂停后双方倒计时冻结、继续时从 27 秒接着走；输光后申请补码，对方同意后入账并在下一手入座；上一手回顾显示正确；控制台 0 错误，无横向溢出。电脑弃牌率用 6 人纯电脑桌模拟（简单/普通各 2000 手，困难 300 手）。
- 管理员接口不读取任何德扑表；所有返回线上手牌的路径（当前手、上一手、命令响应、只读页、电脑输入）都经过 `buildSeatView`。
- v16 migration 在共享开发库的临时副本（scratchpad，非共享库本身）上执行：15 → 16，integrity ok，外键检查 0，4 张已有牌桌均为 `offline`。

## 阻塞点

- 无

## 恢复提示

- 先读本文件，再读 PLAN.md；`git log --oneline master..HEAD` 查看已完成提交。
- 后端/migration 只用 `bash dev-sh/start-dev.sh --own-backend` 验证，不把 v16 跑进共享开发库。
