# 德州扑克：短牌德州（线上对局）

负责：Claude
工作区：`/root/code/Activities/.claude/worktrees/texas-holdem-immersive-experience-3c8b5c`（分支 `claude/short-deck-holdem`，从合并了沉浸式牌桌的 master `36daa03` 开出）
计划改动的主要文件：`server/texas-holdem-engine.js`（玩法规则）、`server/texas-holdem-bot.js`、`server/texas-holdem-online.js`、`server/texas-holdem-routes.js`（建局参数）、`server/schema.sql`、`server/migrations/index.js`、`server/test/*`；前端 `client/src/pages/TexasHoldemHome.jsx`（建局玩法）、`client/src/components/texasHoldem/online/*`（牌桌标识、前注/按钮盲文案）、`client/src/utils/texasHoldemHand.js`、`TexasHoldemOnlineHelpDialog.jsx`、`TexasHoldemGuide.jsx`、截图脚本与文档
schema：占用 v20（`texas_holdem_short_deck`）。2026-12-12 核对：master 为 v19，各工作区 PLAN 未登记 v20。

状态：已上线（release `20261212054044-c7dd23de58bf`，合并提交 `48f9aaf`，见 `execution/short-deck-holdem/EXECUTION.md`）

## 目标

在现有线上德州（全屏沉浸式牌桌）基础上新增“短牌”玩法：去掉 2-5，只用 6 到 A 共 36 张牌。

## 非目标

- 线下记分牌桌不做短牌（线下不管牌面，记账方式与普通德州相同）。
- 不做功能中心单独入口；不做奥马哈等其他变体。
- 不改普通德州的规则与已有牌局。

## 已确认信息（2026-12-12 用户确认）

- 只做线上对局；入口为新建线上德州时的“玩法：标准 / 短牌”，共用牌桌、战绩、邀请链接和电脑补位；列表与牌桌标出“短牌”。
- 牌型按 Triton 规则：同花 > 葫芦，三条 > 顺子；A-6-7-8-9 为最小顺子（A 当 5）；其余同普通德州。同花顺 > 四条仍成立。
- 强制下注：每人每手交前注，庄位另交按钮盲；建局只填前注，按钮盲默认 2 倍，高级设置可改；按钮盲即最小下注/加注单位。
- 行动顺序：翻牌前从庄位左边开始、庄位最后；翻牌后同普通德州（庄位左边第一位先行动）。
- 人数 2-6。
- 先合并沉浸式牌桌到 master，再从 master 新开分支（已完成：合并提交 `cc6a347`）。

## 设计

- 数据：`texas_holdem_games` 新增 `game_variant TEXT NOT NULL DEFAULT 'holdem' CHECK (game_variant IN ('holdem','short_deck'))`。短牌桌复用 `small_blind` 存前注、`big_blind` 存按钮盲（沿用已有 CHECK：按钮盲必须大于前注），避免重建表；界面按玩法显示“前注/按钮盲”。旧牌局默认 `holdem`。
- 引擎：`startHand` 接收 `variant`；状态与座位视图带 `variant`。按玩法生成牌堆、判断顺子（短牌最小顺子 A-6-7-8-9）、比较牌型（评估结果带 `power`，按玩法排序）。短牌前注只计入总投入（不计入本街下注），按钮盲计入本街下注；动作日志新增 `ante`、`button_blind`。
- 统计：前注 + 按钮盲记为翻牌前强制投入（`forced`），与线下统计口径一致。
- 电脑：蒙特卡洛用短牌牌堆与短牌比牌；成牌强度按 `power` 排序；起手牌评分与听顺按短牌调整。电脑仍只读本座位视图。
- 前端：建局“玩法”选择（仅线上）；短牌时座位上限 6、填“前注”，按钮盲在高级设置；牌桌顶栏“短牌 · 前注 10 · 按钮盲 20”；当前牌型提示按短牌顺序；怎么玩/指南增加短牌说明。

## 待确认问题

- 无（如发现规则细节分歧，再询问用户）。

## 实施计划

1. 引擎玩法规则 + 纯逻辑测试（牌堆、比牌顺序、A-6-7-8-9、前注/按钮盲、行动顺序、单挑）。
2. migration v20、schema.sql、建局参数校验、快照字段；API 测试与隐私测试。
3. 电脑按短牌估算；电脑测试。
4. 前端建局、牌桌标识、牌型提示、帮助文案。
5. Playwright 自检、指南截图、文档（README、docs/USER.md、docs/DEVELOPER.md、CLAUDE.md）。

## 验收标准

- 新建线上德州可选短牌；短牌桌只发 6-A，比牌符合 Triton 规则，前注/按钮盲与行动顺序正确，边池分配正确。
- 普通德州行为与测试不变；旧库迁移到 v20 后旧牌局为 `holdem`。
- 电脑在短牌桌正常行动，输入不含他人底牌或牌堆。
- 后端测试、前端 lint/build 通过；手机竖屏/横屏与电脑宽屏无溢出、无控制台错误。

## 风险/阻塞

- 复用 `small_blind`/`big_blind` 存前注/按钮盲：所有读取这两列的展示需要按玩法换文案。
- 短牌比牌顺序改动集中在引擎评估函数，必须保证普通德州评估结果完全不变（回归测试）。

最后更新：2026-12-13
