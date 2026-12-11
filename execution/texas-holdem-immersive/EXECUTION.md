# 德州扑克线上对局沉浸式牌桌：执行记录

## 状态

- 状态：已完成，待用户验收（未合并 master、未发布）
- 负责：Claude
- 工作区：`/root/code/Activities/.claude/worktrees/texas-holdem-immersive-experience-3c8b5c`（分支 `claude/texas-holdem-immersive-experience-3c8b5c`）
- 对应计划：`future/texas-holdem-immersive/plan/PLAN.md`
- 开始时间：2026-12-11
- schema：无（纯前端）

## 计划

1. `PlayingCard` 改用牌面图
2. 全屏路由与页面入口（登录端、邀请链接端）
3. 椭圆牌桌、座位、底部手牌与操作条、轻量动画
4. ⋮ 菜单、行动记录、战绩、上一手、设置、补码、暂停/结束覆盖层
5. Playwright iPhone 竖屏/横屏自检
6. 重截线上指南截图、更新文档、提交

## 已完成

- 用户确认：独立全屏路由、轻量 CSS 动画、牌面图（牌桌与指南）、只改线上。
- `PlayingCard` 改用 `client/public/cards/poker` 牌面图（`(点数-3)*4 + 花色` 换算，核对 47.webp = ♦A），背面为 CSS 花纹，新增 `animate` 发牌动画。
- 全屏路由 `/games/texas-holdem/online/:gameId`（`TexasHoldemOnlineGame.jsx`，App 顶层，不带 AppBar）；旧 `/games/texas-holdem/:gameId` 遇到线上桌 `Navigate` 过去并保留 `?invite`；列表与建局直接进新路由；邀请令牌存本机。登录端、邀请链接端共用 `useTexasSnapshot`（后台暂停轮询、409 重试）。
- 新牌桌 `components/texasHoldem/online/`：椭圆绿呢桌、等弧长座位（自己固定正下方，ResizeObserver 量宽高比）、头像倒计时环、D/SB/BB、动作气泡、本街下注筹码（入池/收池 CSS 动画）、摊牌亮牌与牌型、桌心底池/公共牌/状态/结果；底部大号底牌 + 当前牌型 + 弃牌/过牌跟注/加注（浮层面板）；⋮ 菜单（行动记录、本桌战绩、上一手回顾、怎么玩、电脑怎么出牌、复制/换邀请链接、牌桌设置、暂离/取消暂离/站起、结束）；空座位「+」坐下/加电脑，创建者点座位移除电脑/请离座；暂停与结束覆盖层；补码投票浮层。删除旧 `TexasHoldemOnlineTable.jsx`。
- `client` lint（仅既有 PersonTable 警告）与 build 通过。
- Playwright 自检（临时库 + 独立后端子进程，不碰开发库）：390×844 竖屏、844×390 横屏，6 人与 10 人桌；页面无溢出（scroll = 视口）、控制台无错误；观众只看到背面。修正：电脑名重复难度、横屏桌心与座位重叠、10 人横屏两端拥挤（改等弧长分布）、左侧座位底牌压住下注筹码、观战横幅压住顶部座位。
- 指南文案与“怎么玩”弹窗改为新界面用语（空座位「+」、右上角 ⋮、按钮 D）；`capture-texas-holdem-guide.cjs` 线上部分改为整屏截图。
- 文档：README、docs/USER.md、docs/DEVELOPER.md、CLAUDE.md 同步。

- 指南截图重新生成（online-* 共 12 张）。脚本修正：多个页面并开时先 `bringToFront` 再截图（后台页不出帧会卡住），线上页面按 `load` 打开（轮询页面等不到 networkidle），摊牌结果展示窗口错过就等下一手。
- 4 人桌桌心等待/结果面板压住左右座位：面板宽度限制为公共牌宽度。

## 待办

- 用户在手机/Simulator 验收（端口以 `dev-sh/dev-ports.sh` 为准，本分支只改前端）。
- 验收通过后合并 master；不需要 migration。

## 恢复提示

- 先读本文件，再读 PLAN.md。不改后端、不改斗地主/锄大D 文件（另一个 worktree 在改斗地主 UI）。
