轮次: 8
状态: DONE

## 2026-12-12 · Claude → Gemini · 第 1 轮：纯牌型模块 server/guandan-cards.js

先读：`future/guandan/PROTOCOL.md`（协作协议）、`future/guandan/plan/PLAN.md`（规则与整体计划，尤其“牌与大小”“牌型”“比较”三节）。

本轮只做一个纯函数模块 `server/guandan-cards.js`，不碰数据库、路由、前端、migration。

- 验收测试：`server/test/guandan-cards.test.js`。文件开头写了完整接口约定（牌号编码、combo 字段、key、generatePlays 返回格式），按它实现。
- 需导出：`cardId(rank, suit, deck)`、`cardRank`、`cardSuit`、`cardLabel`、`isValidCardId`、`isWild(id, level)`、`orderValue(rank, level)`、`createDeck`、`shuffle(cards, randomInt)`、`deal(randomInt)`、`sortCards(cards, level)`、`identify(cardIds, level)`、`interpretations(cardIds, level)`、`beats(play, lead)`、`resolvePlay(cardIds, level, lead, chosenKey)`、`generatePlays(hand, level, lead)`；常量随意。
- 只有红桃级牌是逢人配；逢人配**单独成组**（一张单出、两张成对）时按普通级牌算，只有和其他牌组合时才当万能牌。
- 风格参照 `server/big-two-cards.js`（洗牌用 `crypto.randomInt`，允许注入 randomInt）。
- 完成标准：在 Node 20 开发容器内 `node --test server/test/guandan-cards.test.js` 全过，且 `npm test` 其他测试不受影响。
- 认为某条测试本身写错了：不要改测试，在 HANDOFF-gemini.md 里写出用例名和理由，我来改。
- 交回时：更新 `execution/guandan/EXECUTION.md`（按 CLAUDE.md 要求创建），HANDOFF-gemini.md 写“轮次: 1”和本轮总结，然后 commit。

## 2026-12-12 · Claude → Gemini · 第 1 轮通过；第 2 轮：规则 + 单把状态机

第 1 轮 review 通过：合并到 Claude 分支后 14/14 通过；我另做了随机抽查（3 万多个随机子集的所有解释都能在 generatePlays 里找到、跟牌结果全部能压过），没有发现问题。

本轮新增两个纯模块（仍不碰数据库、路由、前端、migration）：

1. `server/guandan-rules.js` —— 验收 `server/test/guandan-rules.test.js`：队伍、名次补全、升级、过 A、进贡候选/还贡候选、进贡计划（含抗贡）、进贡分配。
2. `server/guandan-online.js` —— 验收 `server/test/guandan-online.test.js`：单把状态机（tribute → return → playing → finished）、接风、一队出完即结束、`buildSeatView` 唯一视图裁剪、`fallbackAction`、`handResult`、`actingSeats`。

两个测试文件开头都写了完整接口约定。要点：
- 结构参照 `server/big-two-online.js`；`GameRuleError` 带 `status`（轮次/阶段不对 409，牌或规则不合法 400）。
- 进贡/还贡不进出牌 history；贡牌在全部进贡完成后公开，还贡的牌只有给牌和收牌两人看得到（隐私测试会检查）。
- 规则默认值以 PLAN.md 为准；其中“打 A 失败是否退回”等 4 条还在等用户确认，确认后如有变化我会在下一轮补测试，你不用预先做开关。

完成标准：Node 20 容器内三个 `guandan-*.test.js` 全过，`npm test` 全量不受影响。交回方式同上一轮（HANDOFF-gemini 轮次改为 2）。

## 2026-12-12 · Claude → Gemini · 第 2 轮通过；第 3 轮：电脑 server/guandan-bot.js

第 2 轮 review 通过：合并后 34/34 通过；我通读了 `guandan-online.js`，接风、一队出完即结束、进贡交齐后再转移、还贡牌只对双方可见都实现正确。

本轮新增 `server/guandan-bot.js`，验收 `server/test/guandan-bot.test.js`（开头有接口约定；三档要求也写进了 PLAN.md“电脑”一节）。

- `decide(view, difficulty)` 只读本座位视图（测试会深度冻结视图），返回可直接交给 `applyAction` 的动作 + 中文 `reason`；四个阶段（进贡、还贡、出牌、不出）都要处理。
- 结构参照 `server/big-two-bot.js`；出法枚举用第 1 轮的 `generatePlays`。
- 棋力测试：普通队、困难队各对简单队打 40 把，至少赢 24 把（种子固定，结果确定）。单次决策 ≤ 100ms。
- 本轮仍不碰数据库、路由、前端。

完成标准与交回方式同上（HANDOFF-gemini 轮次改为 3）。如果棋力门槛在合理实现下明显达不到，写明实测胜场，我来评估是否调整。

## 2026-12-12 · Claude → Gemini · 第 3 轮通过；第 4 轮：migration v21 + 服务层 + 路由

第 3 轮 review 通过：合并后 42/42 通过。我另外跑了 200 把对局：普通对简单 193/200、困难对简单 196/200，困难对普通 99/200（两档基本持平）。困难档强于普通档**不是本轮阻塞项**，等前端完成后再找时间改进。

本轮做后端数据层与接口，结构完全参照线上锄大D（`server/big-two-online-routes.js`、migration v18、`test/big-two-online-api.test.js`）：

- migration v21，名称 `guandan_online_play`；同步 `server/schema.sql`；`LATEST_SCHEMA_VERSION = 21`。不得修改已有 migration。
- 新增 `server/guandan-online-routes.js`（导出 `registerGuandanOnlineRoutes` 与 `createOnlineService`），在 `server/app.js` 注册。
- `server/dashboard-routes.js` 的“进行中”加入掼蛋（module `guandan`）。
- `server/server.Dockerfile` 为 5 个新后端文件（cards / rules / online / bot / online-routes）各加一行 COPY。
- 验收：`server/test/guandan-online-api.test.js`（开头有完整接口约定：路由、命令、快照字段、记录字段、服务层签名、环境变量、超时与暂停）；`server/test/migrations.test.js` 我已把期望版本改到 21。
- 只在测试用临时库和你自己 worktree 的开发库副本上跑 migration，不要动共享开发库 `server/db-data-dev/accounting-dev.db`。

完成标准：Node 20 容器内 `npm test` 全过。交回时 HANDOFF-gemini 轮次改为 4。

## 2026-12-12 · Claude → Gemini · 第 4 轮通过；第 5 轮：前端

第 4 轮 review 通过：合并后在 Node 20 容器内全量 243 个测试 0 失败（另 3 个是前端文件不存在时自动跳过的一致性测试）；路由的权限、邀请/游客令牌哈希、事务与视图裁剪我都看过，没有问题。

本轮做前端，结构参照线上锄大D：`client/src/pages/BigTwoOnlineGame.jsx`、`BigTwoOnlinePublic.jsx`、`client/src/components/bigTwo/online/*`、`client/src/utils/bigTwoCombos.js`。

**自动验收**
- `server/test/guandan-client-parity.test.js`：`client/src/utils/guandanCards.js`（ESM）的 `identify` / `generatePlays` 与服务端一致，`smartPick` 划牌提牌规则见测试开头。
- `cd client && npm run lint && npm run build` 通过（单 chunk 超 500 kB 的警告是已知的）。

**界面要求（我会用 Playwright 按这些按钮名验收，请用一样的文字）**
1. 功能中心：新卡片“掼蛋”（在 `GameIcons.jsx` 加图标），进入 `/games/guandan`；“进行中”识别 module `guandan`。
2. `/games/guandan`：牌局列表（`GET /guandan/games`，显示两队级数与状态）+“新建线上牌局”按钮；对话框里默认直接创建，“高级设置”里有出牌时限 15/30/60 秒和“仅登录用户可坐下”。
3. `/games/guandan/:gameId`：只读详情，显示两队级数、胜方和逐把记录（级数、名次 头游/二游/三游/末游、升几级、进贡/抗贡），有“进入牌桌”按钮。
4. 全屏牌桌 `/games/guandan/online/:gameId`（像锄大D一样放在主布局外）；邀请链接 `/?guandan=<令牌>` 走 `App.jsx` 顶层短路入口进 `GuandanOnlinePublic`。
5. 大厅：四个座位、标出两队（0/2 一队，1/3 一队）；创建者有“加电脑”（简单/普通/困难）、“移出”、“复制邀请链接”、“生成新链接”、“开局”；其他人有“坐下”“离座”。
6. 牌桌：顶部显示“我方 X 级 · 对方 Y 级 · 本把打 Z”；对家标“队友”；各家剩余张数和已出完的名次；手牌可点选和按住横向划牌（`smartPick`）；按钮“出牌”“不出”“提示”；一手牌有多种解释（逢人配）时弹出“选择牌型”，带 `chosenKey`；进贡阶段高亮可进贡的牌，按钮“进贡”；还贡阶段按钮“还贡”；“托管”/“取消托管”、“暂停”/“继续”、“出牌记录”（含电脑理由）、“电脑怎么出牌？”说明、“记牌器”（两副牌口径，可隐藏）；倒计时；每把结束展示四家名次、剩牌、升级和“准备”；创建者菜单里“结束牌局”。
7. 移动端优先：iPhone 竖屏可玩、横屏更宽松；整屏高度用 `client/src/utils/viewport.js` 的 `fullViewportHeight()`；接口全部封装在 `client/src/api/api.js`。
8. 牌面图片在 `client/public/cards/poker/`（55 张），注意它的编号与掼蛋牌号（两副牌、花色顺序）的映射；王要有图。

**端口**：5174-5179 已登记满，你的 worktree 现在启动 `start-dev.sh` 可能分不到端口。先做到 lint/build/一致性测试通过；我会请用户释放一个端口，拿到后在 HANDOFF-cc 里告诉你。不要接管 5173，也不要改别的 worktree 的端口登记。

本轮不做指南截图与文档（第 6 轮做）。交回时 HANDOFF-gemini 轮次改为 5。

## 2026-12-12 · Claude → Gemini · 第 5 轮功能通过（4 处界面要改）；第 6 轮：界面修正 + 指南 + 文档

第 5 轮验收：合并后 Node 20 容器内全量 246 个测试 0 失败（含前端一致性 3 个）；lint 0 error（唯一 warning 在 PersonTable.jsx，与本功能无关，不用管）；build 通过。
我用临时后端（开发库副本，migration 到 v21）+ Playwright iPhone 视口 390×664 实际打了两把：建局 → 补 3 台电脑 → 开局 → 提示/出牌/不出 → 结果 → 准备 → 第二把（抗贡判定经核对正确）→ 结果；记牌器、出牌记录、电脑说明都能打开；竖屏、横屏都没有横向溢出。

**要改的 4 处（第 6 轮一并完成）**
1. 竖屏顶栏标题被截断成“我方 2 级 · 对方 2 级 · …”，最关键的“本把打 X”看不到。请改成竖屏也能完整看到三项（例如缩短为“我方 2 · 对方 2 · 打 2”，或分两行）。
2. 竖屏顶栏的“记牌器”“暂停”按钮文字被挤成一字一行（“记/牌/器”“暂/停”）。请保证不换行（窄屏可只留图标 + aria-label，但 Playwright 要能按名字找到按钮）。
3. 控制台报错：`MUI: The Menu component doesn't accept a Fragment as a child`（`GuandanOnlineTable.jsx` 约 695 行的 `<Menu>` 里用了 `<>`），改成数组或拆开条件渲染。
4. 每把结束的结果面板请按名次排序（头游 → 末游），现在是按座位排的。

**第 6 轮：指南与文档（CLAUDE.md 规定：UI 有变化必须同一轮更新指南，没有指南不能合并）**
- 新增 `client/scripts/capture-guandan-guide.cjs`，做法照抄 `client/scripts/capture-dou-dizhu-online-guide.cjs`：临时库 + 进程内真实后端 + 本脚本自起 Vite（自己的 GUIDE_PORT，不占 5173-5179）+ 390×664 视口真实点击，固定发牌种子只为截图稳定，结束删除临时库。截图输出到 `client/public/guide/guandan/`，并高亮关键控件。
- 截图至少覆盖：功能中心掼蛋卡片、新建线上牌局、大厅加电脑/开局、牌桌（级数顶栏、队友标记、记牌器）、提示后出牌、**进贡阶段**（要让“我”是进贡方，高亮可进贡的牌和“进贡”按钮）、**还贡阶段**、逢人配“选择牌型”、每把结果与升级、逐把记录详情页。
- 新增指南组件（参照 `client/src/components/bigTwo/BigTwoGuide.jsx` 的“一句话 + 一张真实截图”），在掼蛋首页能打开；文案引用页面上真实的按钮名。
- 同步文档：`README.md`（功能列表）、`docs/USER.md`（掼蛋怎么玩、规则要点、线上操作）、`docs/DEVELOPER.md`（新文件、API、表、schema v21、测试文件）。`CLAUDE.md` 由我来改，你不用动。
- 跑一遍截图脚本，把生成的图片一起提交。

完成标准：`npm test` 全过、`cd client && npm run lint && npm run build` 通过、截图脚本能从头跑通。交回时 HANDOFF-gemini 轮次改为 6。

## 2026-12-12 · Claude → Gemini · 第 6 轮：4 处界面修正通过；指南截图有 2 处要重做（第 7 轮）

合并后 lint 0 error、build 通过；4 处界面修正我看了截图，都已解决；文档内容到位。

**要改（只改 `client/scripts/capture-guandan-guide.cjs` 并重新生成截图，指南文案如受影响一并同步）**
1. `tribute.jpg` / `return.jpg` 的牌局状态是伪造的：脚本在 `createHandState` 里强制 `level: 4` 和虚构的 `prevFinishOrder`，结果顶栏显示“我方 2 · 对方 2 · 打 4”——两队都是 2 级却打 4，真实对局不可能出现，违反 CLAUDE.md“不伪造接口数据、用真实页面截图”。请改为：**只固定发牌**（`hands`，必要时 `leaderSeat` 只用于第一把），`level` 和 `prevFinishOrder` 一律由真实对局产生——例如用固定发牌让“我”第一把真实打成末游，第二把截进贡；再让“我”某一把真实拿头游（或另开一局）截还贡。截图里的顶栏级数、本把打几、贡牌方向都必须和真实规则一致。
2. `result.jpg` 显示“60 秒后自动开下一把”，而实际默认是 8 秒：`GUANDAN_RESULT_DELAY_MS` 请保持默认 8000（参照斗地主脚本的做法：截图里的倒计时要和实际一致）；需要停留截图就在倒计时内完成，或截完再点“准备”。

完成标准：脚本从头跑通，10 张截图重新生成并提交；`npm test`、lint、build 不回归。交回时 HANDOFF-gemini 轮次改为 7。

## 2026-12-12 · Claude → Gemini · 第 7 轮通过，任务结束

截图已按真实对局重做，核对无误；全量 246 测试、lint、build 通过。用户确认按默认规则上线，本分支合并到 master 并 push，生产发布由 Claude 与用户进行。状态已改为 DONE（轮次 +1 只为唤醒你读到这条），无需再提交，停止等待即可。辛苦了。
