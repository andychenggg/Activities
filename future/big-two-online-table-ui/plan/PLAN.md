# 线上锄大D牌桌界面优化

负责：Claude
工作区：`/root/code/Activities/.claude/worktrees/poker-image-assets-00cabf`（分支 `claude/poker-image-assets-00cabf`）
计划改动的主要文件：`client/src/utils/bigTwoArrange.js`（新增，理牌）、`client/src/components/bigTwo/online/BigTwoOnlineTable.jsx`、`PlayingCard.jsx`、`CardCounter.jsx`、`OnlineDialogs.jsx`（历史记录牌宽），`client/src/utils/bigTwoCards.js`，`docs/USER.md`、`docs/DEVELOPER.md`
schema：不涉及

状态：已上线（release `20261212054044-c7dd23de58bf`），执行记录见 `execution/big-two-online-table-ui/EXECUTION.md`

## 与其他任务的重叠

- Gemini 的 `future/jj-card-table-ui`（worktree `ui_optimization_banana_model`）第三步计划改锄大D的 `PlayingCard.jsx` 与 `BigTwoOnlineTable.jsx`，当前只做到斗地主打样。用户 2026-12-11 确认锄大D这次由 Claude 先做；jj-card-table-ui 第三步需在本分支基础上调整。

## 目标与非目标

- 目标：按线上斗地主牌桌优化（分支 `claude/dou-dizhu-ui-optimization-6ed8bc`，未提交）同样的牌桌设计原则改造线上锄大D牌桌：真实牌面素材、大而紧密的手牌与出牌、出牌位置靠桌子中间、记牌器置顶且固定格宽、大按钮、大“不要”气泡、出牌位置大闹钟、一把结束直接在牌桌摊牌与结果条。
- 非目标：不改服务端、规则、API；不改斗地主文件；不抽取与斗地主共用的组件。

## 已确认信息

- 牌面素材：master 上的 `client/public/cards/poker/<编号>.webp`（384×564，花色 ♠♥♣♦）；锄大D花色 ♦♣♥♠，素材编号 = `id + 3 - 2*(id % 4)`。
- 本把结果只有罚分（`summary.last_round.results[].penalty`），没有正负分；赢家标“赢”，其余标“罚 N”。

## 待确认问题

- 无。

## 实施计划

1. `bigTwoCards.js` 增加牌面图片 URL（含花色换算）、牌高宽比、按宽度取尺寸、预取 52 张。
2. `PlayingCard.jsx` 改用图片；`CardRow` 支持按可用宽度收紧重叠后再缩小。
3. `BigTwoOnlineTable.jsx`：按视口计算牌宽；顶部记牌器；三家出牌靠中间、我的出牌在手牌上方；大按钮、闹钟、气泡；一把结束摊牌 + 结果条（去掉结算弹窗）。
4. `CardCounter.jsx` 固定格宽、fit-content 居中。
5. Playwright 竖屏/横屏截图验收；lint/build；更新文档。

## 验收标准

- 竖屏 390×844、375×667，横屏 844×390、844×340，桌面 1280×800 无溢出遮挡、无控制台错误；4 花色核对截图与牌面一致。
- `npm run lint && npm run build` 通过。

## 风险/阻塞

- 与 jj-card-table-ui 第三步文件重叠（见上）。

最后更新：2026-12-13
