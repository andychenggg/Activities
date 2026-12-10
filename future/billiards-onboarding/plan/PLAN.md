# 桌球记分：新手指南、功能发现、默认/高级设置与场景说明

负责：Claude
工作区：`/root/code/Activities/.claude/worktrees/billiards-user-guide-554076`（分支 `claude/billiards-user-guide-554076`）
主要文件：`client/src/pages/BilliardsHome.jsx`、`ChineseEightBallHome.jsx`、`ChaseScoreHome.jsx`、`client/src/components/ChineseEightBallFormFields.jsx`、`ChaseScoreFormFields.jsx`、新增 `client/src/components/billiards/*`、`client/scripts/capture-billiards-guide.cjs`、`client/public/guide/billiards/*`
状态：已上线（release 20261210080930-f4804e12f70e）（用户 2026-12-09 授权“很多东西可以先做出来，不要一直等我决定”）

## 背景：用户反馈

1. 第一次使用不知道这个功能用来干嘛，是否匹配自己的需求。
2. 知道用途，但不知道怎么用。
3. 不知道有哪些实用的子功能。
4. 有些设置太复杂，希望区分默认设置和高级设置，并用实际场景解释默认值。

用户额外要求：

- 指南参考微信文章 https://mp.weixin.qq.com/s/9Pe8GKfwPPNGOWnNyCRUog（已用浏览器读取：作者自述开头 → 规则概览【分类】+ 粗体名称（场景）→ 每种规则编号步骤 + 注意 → 【特殊案例】→ 结尾号召/网址/关注）。文中插图是游戏真实画面，与实际游玩没有差异 → **指南插图必须是真实页面截图**。
- 用 Mac Simulator 审查。

## 目标

- 桌球首页说清“这是线下打球时用手机记分的工具”，以及中式八球 / 追分各适合谁、怎么选。
- 中式八球、追分各自列表页加入折叠式图文指南（无球局默认展开，有球局默认收起，localStorage 记住）：一图看懂 → 适合/暂不适合 → 三步上手 → 规则概览 → 默认规则详解 + 特殊案例 → 你可能不知道的功能 → 结尾。
- 建局弹窗默认只填名字（追分多选人数），其余收进“高级设置”，并用默认规则卡解释默认值的实际场景；编辑设置弹窗保持全部展开。

## 非目标（本期）

- 不改记分算法、数据库、后端接口，不改任何默认值。
- 不做遮罩式交互教程或示例球局按钮。
- 不改其他模块。

## 已确认信息（2026-12-09 代码核对）

- 中式八球默认：甲方/乙方，普胜/炸清/接清均 1 分，无结束判定（抢分可选，全屏中央显示最多局数 2N−1）。
- 追分默认：2 人、初始分 0、个人增减，普胜 4 / 小金 7 / 大金 10 / 黄金九 4 / 犯规 1（犯规为扣分），不开翻倍。
- 个人增减：只改点击玩家；增减互补：对每个所选对手各结算一份单价，记分人得“单价 × 对手数”，犯规方向相反。
- 记分都在横屏全屏记分台完成：先点绿色类型按钮，再在弹窗中选对象（追分互补再选对手、开启翻倍时填倍数），底部有启动/停止计时、结束比赛、回退、手动修改、球局设置、退出全屏。
- 截图方案沿用 `client/scripts/capture-dou-dizhu-guide.cjs`：Playwright 拦截 API 返回示例数据，示例比分由 `server/chinese-eight-ball.js` / `server/chase-score.js` 的 `buildSummary` 计算。

## 待确认问题

- 追分“小金 / 大金 / 黄金九”的口径各地不同。指南采用常见说法（大金：开球方一杆清台；小金：非开球方上手一杆清台；黄金九：开球直接打进 9 号球），并写明“按你们的约定点对应按钮”。请用户确认是否符合常玩口径。
- 追分默认“个人增减”是否改为“增减互补”（类似斗地主的调整）？本期不改，只在高级设置里解释两种场景。

## 实施计划

1. `components/billiards/GuideParts.jsx`：指南共用版式（标题、注意、截图、折叠卡外壳）。
2. `EightBallGuide.jsx`、`ChaseScoreGuide.jsx`；列表页接入。
3. 两个 FormFields 增加 `collapsible`：默认规则卡 + “高级设置”折叠 + 恢复默认。
4. 桌球首页：用途说明 + “怎么选”。
5. `client/scripts/capture-billiards-guide.cjs` 生成竖屏（390）和横屏（844×390）截图到 `client/public/guide/billiards/`。
6. lint/build；Playwright 竖/横屏自检；Mac Simulator 审查。
7. 更新 README.md、docs/USER.md、docs/DEVELOPER.md。

## 验收标准

- 新用户不展开高级设置即可：建局 → 进入全屏 → 记 1 次分 → 结束比赛。
- 指南截图与真实页面一致（同样的按钮文字、同样的计分结果）。
- 高级设置展开后与原表单行为完全一致；编辑设置弹窗不受影响。
- 手机竖屏无横向滚动，无控制台错误；Simulator 截图确认。

## 风险/阻塞

- 5173 端口通常被 master 的 Vite 占用；本 worktree 用其他端口起 Vite 截图，不碰共享开发后端（API 全部 mock）。
- Mac Simulator 需要用户 Mac 在线并开 SSH 隧道；若用户在睡觉无法连上，记录为待审查。

最后更新：2026-12-09
