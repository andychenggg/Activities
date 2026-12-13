# 德州扑克：线上对局沉浸式牌桌

负责：Claude
工作区：`/root/code/Activities/.claude/worktrees/texas-holdem-immersive-experience-3c8b5c`（分支 `claude/texas-holdem-immersive-experience-3c8b5c`）
计划改动的主要文件：新增 `client/src/components/texasHoldem/online/*`（全屏牌桌、座位、操作条、菜单与弹窗）、`client/src/pages/TexasHoldemOnlineGame.jsx`；小改 `client/src/App.jsx`（全屏路由）、`client/src/pages/TexasHoldemGame.jsx`、`TexasHoldemPublic.jsx`、`TexasHoldemHome.jsx`、`Dashboard.jsx`（线上桌跳全屏路由）、`client/src/components/texasHoldem/PlayingCard.jsx`（改用牌面图）、`client/scripts/capture-texas-holdem-guide.cjs`、指南与文档
schema：不需要新 migration（纯前端改造）

状态：已上线（release `20261212054044-c7dd23de58bf`，合并提交 `cc6a347`，见 `execution/texas-holdem-immersive/EXECUTION.md`）

## 背景

线上德扑（v16，已上线）规则、引擎、电脑、隐私裁剪都已完成，但前端 `TexasHoldemOnlineTable.jsx` 仍是“记分页”形态：嵌在 AppBar 布局里的白底长页面，座位是 2-5 列网格卡片，行动记录、战绩表、上一手回顾、补码等全部纵向堆叠，要滚动才能看全。

线上斗地主、线上锄大D 的牌桌是沉浸式的：独立全屏路由（不带 AppBar），整屏绿色牌桌、对手头像环绕、头像外圈倒计时、出牌气泡、自己手牌和操作条固定在底部，次要功能收进右上角 ⋮ 菜单和抽屉/弹窗，暂停与结束是覆盖层，横屏用紧凑布局，适配安全区。

## 目标

- 线上德扑改为与斗地主/锄大D 同一风格的全屏沉浸式牌桌，手机竖屏一屏内能完整打牌，不需要滚动。
- 椭圆牌桌：2-10 个座位沿桌边环绕，自己固定在正下方；公共牌和底池在桌心；每个座位显示头像（外圈倒计时）、名字、筹码、本街下注筹码、BTN/SB/BB 标记、行动气泡（过牌/跟注/加注到 X/全下/弃牌）、摊牌时亮出的底牌和牌型。
- 底部固定区：我的两张底牌（大号）、当前牌型提示、操作条（弃牌 / 过牌或跟注 / 加注面板：最小·半池·一池·全下 + 滑块）。
- 次要功能收进 ⋮ 菜单：行动记录（抽屉，含电脑理由若有）、本桌战绩（弹窗）、上一手回顾、怎么玩 / 电脑怎么出牌、复制邀请链接 / 轮换链接、牌桌设置、暂停、暂离/回到座位/站起观战、结束牌局。
- 等待开局、暂停、牌局结束用覆盖层；空座位点“+”坐下或（创建者）加电脑。
- 一手结束：桌心显示赢家、分池结果和“你本手 ±X”，下一手倒计时。
- 牌面使用本分支新增的 `client/public/cards/poker` 牌面图（编号换算），线上牌桌、指南共用。
- 游客邀请链接入口（`/?texas=`）同样全屏。

## 非目标

- 不改后端、引擎、电脑和隐私裁剪；不新增 migration。
- 不改线下记分牌桌 `TexasHoldemTable.jsx`。
- 不加聊天、表情、音效、发牌动画以外的重特效（是否要动画见待确认）。
- 不仿照任何现有德扑 App 的美术或界面。
- 不改斗地主/锄大D 文件（`dou-dizhu-ui-optimization` worktree 正在改斗地主 UI，避免冲突）。

## 已确认信息

- 用户要求：参考斗地主和锄大D，把德州做成沉浸式游玩（2026-12-11）。
- 沿用线上德扑现有命令与快照结构（`online.hand`、`legal_actions`、`last_hand`、`rebuy_requests` 等）。

## 已确认决定（2026-12-11 用户选择）

1. 线上桌改为独立全屏路由 `/games/texas-holdem/online/:gameId`（不带 AppBar，旧地址按 `play_mode` 自动跳转）。
2. 加轻量动画：只用 CSS 过渡/keyframes（发牌、下注筹码滑入底池、赢家收筹码），不加依赖。
3. 牌面改用 `client/public/cards/poker` 牌面图，线上牌桌和指南都换。
4. 只改线上对局；线下记分牌桌不变。

## 待确认问题

- 无。

## 实施计划

1. 牌面：`PlayingCard` 支持图片牌面（`As` → 编号换算），保留尺寸接口，指南与线下牌桌不受影响。
2. 全屏外壳与路由：`TexasHoldemOnlineGame.jsx` 页面、`App.jsx` 全屏路由、旧路由按 `play_mode` 跳转；Public 入口全屏。
3. 椭圆牌桌布局：座位坐标按人数和“我”的位置计算（竖屏/横屏两套），桌心公共牌、底池、状态提示、结果。
4. 座位组件：头像倒计时、筹码、下注筹码、位置标记、行动气泡、亮牌、状态（弃牌/全下/暂离/电脑难度），空位坐下/加电脑。
5. 底部手牌与操作条、加注面板。
6. ⋮ 菜单、行动记录抽屉、战绩弹窗、上一手回顾、设置、补码申请与投票、暂停/结束覆盖层。
7. Playwright iPhone 竖屏/横屏截图自检，2/6/10 人桌；重截线上指南截图并更新指南与文档。

## 验收标准

- iPhone 竖屏（390×844）和横屏下，6 人、10 人桌一屏内无滚动、无溢出，所有按钮可点，控制台无错误。
- 原线上桌所有功能（坐下、加/移电脑、踢人、行动、暂停、暂离、补码申请与投票、设置、轮换链接、结束、观战、只读战绩）在新界面都能找到并可用。
- 游客/观众看不到他人底牌（沿用后端裁剪，前端不新增数据源）。
- `npm run lint && npm run build` 通过；后端测试不受影响。

## 风险/阻塞

- 10 人桌在竖屏手机上座位拥挤，需要紧凑座位样式。
- 指南截图脚本依赖 `data-guide` 选择器，需同步改写。

最后更新：2026-12-13
