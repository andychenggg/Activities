# 掼蛋问题全量修复（前端 UI 线）执行记录

- **日期**：2026-12-16
- **工作区**：`/root/code/Activities-fix-guandan-ui`（独立 Git Worktree，主工作区 `/root/code/Activities` 零改动）
- **分支与基线**：`fix/guandan-ui`，已变基至最新本地 `master` 基线 **`d374602`**（`d37460228d34d970c65f979b2ada61a0b87dd30b`，含麻将记分 schema v22、后端线 `634fa84`/`682ea5f`、用户设置体验修复、掼蛋新进贡规则 `0821db6` 及指南文档修正 `d0d1ce4`；未合并 `master`、未 push）
- **文件边界核查**：`git diff --name-only d374602..HEAD` 严格仅含允许范围内的前端 UI 文件、指南截图、`client/scripts/capture-guandan-guide.cjs`（仅 1 行种子同步）、`docs/USER.md`、本执行文档，以及经协调方明确授权的 `client/index.html`（UI-05 WebKit 移动端视口最小缩放根因修复）；全程零触碰 `server/*` 与 `client/src/utils/guandanCards.js`。

---

## 一、前后端字段契约对齐（已与后端线 `fix/guandan-backend` 确认）

1. **严重-3 中途结束牌局（`abandoned`）结算快照**
   - 约定字段：`snapshot.hand.abandoned === true`、`table.hand.phase === "abandoned"`、`table.seats[i]` 统一包含 `{ seat_index, card_count, finished, finish_rank }`（`finished === (card_count === 0)`），`abandoned` 时不返回 `remaining_cards`。
   - 前端实现（`GuandanOnlineTable.jsx`）：结算浮层先判断 `isAbandonedHand = Boolean(snapshot.hand?.abandoned || hand?.phase === "abandoned")`，单座是否已出完按 `sv?.finished === true || sv?.card_count === 0 || finishOrder.includes(seatIndex)` 兜底；中途结束时标题提示「本把中途结束，未计入升级」，已出完座位显示「已出完」及名次，未出完座位显示「未完」徽章与「中途结束 · 剩 N 张」，不再把剩 26–27 张的玩家误标为「已出完」。
2. **还贡 `returnCandidates(hand, level)`**
   - 约定签名：后端线（`682ea5f` / `634fa84`）已同步更新 `server/guandan-rules.js` 与 `client/src/utils/guandanCards.js` 为 `returnCandidates(hand, level)`（打 2–10 时排除红桃逢人配及全部花色级牌）。
   - 前端实现（`GuandanOnlineTable.jsx`）：在 `useMemo` 中按 `returnCandidates(myCards, level)` 调用并把 `level` 列入依赖；点选非候选牌时给出结合当前级数的原地原因提示（如点击红桃 5 提示「当前打 5 级，红桃级牌（逢人配）不能还贡，请选金色标记的 2–10 非级牌」，点击黑桃 5 提示「当前打 5 级，本把级牌不能还贡，请选金色标记的 2–10 非级牌」）。
   - **真实联调确认**：变基到 `master`（含 `634fa84`）后，已直接对接真实新后端与新版 `client/src/utils/guandanCards.js` 完成端到端验证：打 5 还贡时 `♥5`（逢人配）、`♠5`/`♣5`/`♦5`（级牌）及 `J/Q/K/A/王` 均已变暗无金色高亮，点击均弹出精准原因提示且「还贡」按钮保持禁用，点选 `♦3` 后真实提交还贡成功；`client/public/guide/guandan/return.jpg` 亦已同步刷新为真实新规则画面。
3. **一般-10 接风生效提示（`wind_pickup`）**
   - 约定字段：`table.hand.wind_pickup` 未触发为 `null`，触发时返回 `{ from_seat, to_seat, seq }`，下一手 `play` 或进入 `finished`/`abandoned` 时重置为 `null`。
   - 前端实现（`GuandanOnlineTable.jsx`）：优先读取 `hand.wind_pickup` 在牌桌中央渲染醒目的翡翠绿「队友接风」徽章与金色文案「`XX出完 · 轮到 YY 接风首出`」，同时保留基于 `history` 与 `finish_order` 的兜底推导以兼容旧响应。
4. **一般-10 过 A 结算与打 A 未过文案**
   - 约定字段：`game.status === "completed"` 且 `game.winner_team !== null` 表示整局过 A 获胜；逐把记录 `record.game_winner !== null` 表示该把过 A 获胜，`record.level === 14 && record.winner_team === record.playing_team && record.game_winner === null` 表示打 A 队友末游未过（继续打 A）。
   - 前端实现（`GuandanOnlineTable.jsx`、`GuandanGame.jsx`）：过 A 获胜时不再写「升 3 级」，牌桌结算浮层显示「整局结束 · 甲队过 A 获胜！」与「过 A 成功 · 甲队赢得整局胜利」，详情页 Chip 显示「甲队过 A 获胜」；打 A 队友末游未过时牌桌与详情页均清晰提示「打 A 未过（队友末游），继续打 A」。
5. **补充：`GuandanOnlinePublic.jsx` 返回按钮兜底（`game_path`）**
   - 约定字段：公开接口顶层 `game_path` 对已登录成员/房主返回 `/games/guandan/online/${id}`，已登录未入座观战者返回 `/games/guandan`，未登录游客返回 `null`。
   - 前端实现（`GuandanOnlinePublic.jsx`）：只要 `snapshot.logged_in || snapshot.game_path` 即提供返回按钮，跳转目标统一为 `snapshot.game_path || "/games/guandan"`，不会拼出无效路径或死链。

---

## 二、全量修复清单与代码变更说明

### 修改文件列表
- `client/index.html`：viewport 增加 `minimum-scale=1.0`，根治 WebKit 移动端开弹窗旋转时视口缩小膨胀至 `4046×1870`（UI-05）。
- `client/src/components/guandan/online/PlayingCard.jsx`：
  - 严重-5 / UI-07：红色「配」角标（`data-wild-badge="true"`）移至左下可见条（`left: width <= 40 ? 1 : 1.5, bottom: 2`，自适应字号 8–11px，`zIndex: 2`），27/28 张满手牌下全视口 100% 露出且不挡左上点数花色。
  - 一般-8：候选牌高亮（`data-card-highlight="true"`）改为纯内部边框与上下内阴影（`inset: 0; border: 1.5px solid #f59e0b; boxShadow: inset 0 2px 0 #f59e0b, inset 0 -2px 0 #f59e0b`），不再向右溢出包裹邻牌；同时为 `PlayingCard` 根元素增加 `isolation: "isolate"`，避免变暗蒙层（`dimmed`）跨堆叠上下文渗透到相邻高亮牌。
  - 一般-10 / UI-15：新增 `interactive` / `disabled` 属性，手牌渲染为原生 `<button type="button" aria-pressed={selected} disabled={disabled}>`，带 `cursor: pointer` 与 `focus-visible` 焦点环。
- `client/src/components/guandan/online/CardCounter.jsx`：
  - 严重-6 / UI-02：展开的各花色余量面板（`data-counter-overlay="true"`）改为绝对定位浮层覆盖在牌桌顶部（`top: calc(100% + 4px); zIndex: 25`），点击面板或桌布空白处均可收起，所有视口展开时牌桌主体高度变化均为 `0px`。
  - 一般-10：内容面板无障碍标签改为 `aria-label="剩余牌统计面板"` 并附 `aria-expanded`，与顶栏按钮去重。
- `client/src/components/guandan/online/useOnlinePolling.js`：
  - 一般-5：监听浏览器 `offline`/`online` 事件并统计连续轮询失败次数（`consecutiveErrors >= 2`），输出 `connectionWarning`（「网络已断开，正在等待重连…」/「连接中断，正在尝试重连…」），网络及轮询恢复后自动清除。
- `client/src/components/guandan/online/GuandanDialogs.jsx`：
  - UI-13：`SettingsDialog` 的 `<DialogContent dividers sx={{ pt: 2 }}>` 补足顶距，Chromium 与 WebKit 下「每步思考时长」浮动标签顶部留白 8px、不再削顶。
- `client/src/components/guandan/online/GuandanLobby.jsx`：
  - 一般-5 / 一般-9：在大厅内容流内顶部展示 `connectionWarning` 与 `notice`（`data-testid="lobby-notice"`），不再使用固定底栏遮挡座位卡。
  - UI-14：可折行 `<Stack>` 补齐 `useFlexGap`。
- `client/src/components/guandan/online/GuandanOnlineTable.jsx`：
  - **严重-3**：接入 `abandoned` 契约，区分「已出完」与「中途结束 · 剩 N 张」。
  - **严重-4 / UI-03**：观战视角在牌桌主体底部完整渲染 `baseSeat`（1 号位）玩家卡片（昵称、甲/乙队标识、剩牌张数、当前行动高亮、名次、上一手动作），底部观战提示仅保留说明与工具按钮。
  - **严重-6 / UI-01 / UI-06 / UI-11**：
    - `shortLandscape` 下 `singleRowLimit = 30`（覆盖还贡 28 张单排不折行），牌宽恒定 `38px`（18 张以下不反向放大），牌桌主体 `overflow: "hidden"`；对家/1 号位启用单行 `inline` 胶囊、左右座采用紧凑 `dense` 卡片、中央 `CardRow` 设为 `size={32} maxPerRow={10}`，14 组牌型（含单张至 8 炸、同花顺、天王炸与长昵称）及 28 张还贡全部零重叠零越界。
    - 结算浮层（`data-testid="result-overlay"`）移至牌桌与底栏外层容器全覆盖（`inset: 6/8; zIndex: 30`），标题与底部操作栏（「准备」/「取消托管」或「查看战绩」「返回列表」）固定首屏可见，残牌列表在中间区域内部滚动（矮横屏 2 列网格、竖屏单列）。
  - **一般-5**：顶部浮层展示 `connectionWarning`（`data-testid="connection-banner"`）。
  - **一般-6**：手机竖屏（`isNarrowPortrait`）操作栏锁定双行固定高度 `70px`（第一行 36px：己方回合展示「不出 / 重选 / 提示 / 出牌」或「进贡 / 还贡」，等待回合展示「等待 XX 出牌…」；第二行 30px 固定为「托管 / 出牌记录 / 电脑怎么出牌？」），回合切换与请求 pending 期间抖动 `0px`。
  - **一般-7 / UI-10**：抗贡提示改为支持自然折行的胶囊样式，窄竖屏（`375×667` / `390×664` / `390×600`）完整展示「本把抗贡（免进贡，头游首出）」，零截断。
  - **一般-8**：进贡/还贡点击非候选牌显示精准原地原因提示；`returnCandidates(myCards, level)` 传入 `level`。
  - **一般-10**：接入 `wind_pickup` 接风提示；顶栏记牌器按钮 `aria-label` 为「展开记牌器 / 收起记牌器」；过 A 胜利与打 A 未过文案精准化；`SeatBadge` 补 `useFlexGap`。
  - **UI-05（WebKit 旋转根因修复）**：结合 `client/index.html` 的 `minimum-scale=1.0`，同时监听 `resize`、`orientationchange`、`visualViewport.resize`、`matchMedia` 及容器 `ResizeObserver` 在横竖屏切换时立即关闭菜单、全部弹窗与记牌器浮层，并将 `<Menu disableScrollLock>` 与全部 `<Dialog>` 改为条件挂载，彻底消除 WebKit 移动端旋转后视口锁死在 `4046×1870` 黑屏错位的问题。
  - **UI-08**：暂停态渲染覆盖牌桌+底栏的磨砂防误触遮罩（`data-testid="paused-overlay"`，内含「继续打牌」按钮），同时禁用「托管」（`disabled={busy || game.paused}`）与全部手牌交互，杜绝 409 误触。
  - **UI-09**：`shortLandscape` 下 `[role="alert"]` 原因提示浮层贴顶（记牌器上方，底边 `64.4px` < 对家顶边 `71.3px` < 桌心顶边 `150.7px`），完全避让桌心文案与座位卡。
  - **UI-12**：`setPointerCapture` 加 `try/catch` 避免 WebKit 抛 `NotFoundError`，补齐 `window` 级 `pointerup`/`pointercancel` 监听；再次滑过与当前已选中牌集合完全一致的组合时执行反选清空。
  - **UI-15**：操作栏增加「重选」按钮；手牌支持键盘 `Enter`/`Space` 选牌与取消；点击牌桌空白处取消选牌并收起展开的记牌器浮层。
  - **UI-16**：顶栏倒计时按 `Math.min(maxSec, ...)` 钳制至不超过 `game.turn_seconds`（不再出现 `61s`）。
- `client/src/pages/GuandanOnlineGame.jsx`：将 `connectionWarning` 传入 `GuandanOnlineTable`。
- `client/src/pages/GuandanOnlinePublic.jsx`：将 `connectionWarning` 与文档流内 `lobbyNotice`（移除固定定位遮挡 Alert）传入 `GuandanOnlineTable`；`onBack` 在已登录或存在 `game_path` 时兜底跳转 `snapshot.game_path || "/games/guandan"`。
- `client/src/pages/GuandanGame.jsx`：已完赛（`game.status === "completed"`）隐藏「进入牌桌」按钮；更新过 A 获胜与打 A 未过逐把 Chip 文案；全部可折行 `<Stack>` 补 `useFlexGap`。
- `client/src/pages/GuandanHome.jsx`：可折行 `<Stack>` 补 `useFlexGap`。
- `client/src/components/guandan/GuandanGuide.jsx`、`docs/USER.md`、`client/public/guide/guandan/*.jpg`：同步指南文案、FAQ、用户文档并重跑 `capture-guandan-guide.cjs` 更新全部 10 张指南截图。

---

## 三、WebKit UI-05 根因定位说明

通过最小化 Playwright WebKit 18.2 移动端（`isMobile: true, hasTouch: true`）复现验证：
1. 在 WebKit 移动端视口由 `390×844` 动态旋转为 `844×390` 时，只要页面存在任何 `position: fixed` 全屏浮层（如 MUI `<Menu>` / `<Dialog>` / `<Modal>`），WebKit 的 shrink-to-fit 视口缩放算法会将页面缩小至 `visualViewport.scale ≈ 0.457`、`window.innerWidth = 4046`、`innerHeight = 1870`，且在弹窗关闭后不自动重置缩放，导致整屏黑屏及永久左上角裁切错位。
2. 根治方案为两层协同：
   - 在 `client/index.html` 的 `<meta name="viewport">` 增加 `minimum-scale=1.0`（阻止浏览器在旋转时将视口缩至 `< 1.0`，同时不限制用户双指放大）；
   - 在 `GuandanOnlineTable.jsx` 中监听方向与容器尺寸变化及时关闭并条件卸载 `<Menu disableScrollLock>` / `<Dialog>`，避免 WebKit 退出过渡残留。
3. 实测验证：WebKit 移动端开着「更多菜单」或「牌桌设置」从 `390×844` 旋转至 `844×390` 后，视口稳定为 `844×390`、`scale === 1`、弹窗立即关闭且画面无黑屏、无裁切、可正常操作。

---

## 四、每项修复前后截图对照表（绝对路径）

- 修复前截图来源 A（全视口压测报告）：`/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/`
- 修复前截图来源 B（双引擎 UI 报告）：`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/`
- 修复后截图目录（全部已逐张 `read_file` 肉眼复核）：`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/`

| 编号 | 问题项 | 修复前截图 | 修复后截图 | 验收结果 |
|---|---|---|---|---|
| 严重-3 | 中途结束牌局误标「已出完」 | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s3_manual_end_game_390x664.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_manual_end_game_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_manual_end_game_730x335.png` | 已出完座位示「已出完」，未出完座位示「未完」+「中途结束 · 剩 26/27 张」 |
| 严重-4 / UI-03 | 观战视角缺失 1 号位 | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s4_spectator_390x664.png`<br>`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/interactions/screenshots/m5_cr_spectator_390x844.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_spectator_chromium_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_spectator_chromium_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_spectator_webkit_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_spectator_chromium_1280x800.png` | 双引擎全视口完整显示 4 家（含底部 1 号位昵称/队标/张数/轮次高亮） |
| 严重-5 / UI-07 | 逢人配「配」角标被遮挡 | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s2_jitter_390x600.png`<br>`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s3_chromium_375x667_03_playing_base.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_wild_badge_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_wild_badge_390x600.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_wild_badge_730x335.png` | 7 视口 × 双引擎全部清晰露出（距右邻牌留白 3.5–5.0px，不挡花色点数） |
| 严重-6(1) | 矮横屏中央 13 牌型+长昵称撞对家/越底栏 | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s3_combo_bomb8_730x335.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_combo_bomb8_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_combo_straight_flush_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_combo_joker_bomb_730x335.png` | 全部 14 组牌型（含单张至 8 炸/同花顺/天王炸）上距对家 32.3px、下距底栏 35.1px |
| 严重-6(2) / UI-02 | 展开记牌器砸穿底栏 | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s2_counter_expanded_730x335.png`<br>`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s3_chromium_730x335_03b_playing_counter_expanded_issue.png`<br>`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/edge_chromium_390x600_counter_expanded.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_counter_expanded_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_webkit_counter_expanded_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_counter_expanded_667x375.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_counter_expanded_844x390.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_counter_expanded_390x600.png` | 浮层覆盖，双引擎全视口展开前后牌桌高度变化均为 `0.0px` |
| 严重-6(3) / UI-11 | 矮横屏结算浮层截断、「准备」不可见 | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s3_result_27cards_730x335.png`<br>`/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s3_result_27cards_844x390.png`<br>`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s3_chromium_730x335_09_upgrade_settled_issue.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_result_27cards_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_result_27cards_667x375.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_result_27cards_844x390.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_result_27cards_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_result_27cards_390x600.png` | 覆罩牌桌+底栏，标题、四家残牌（可滚）与「准备」按钮首屏完整可见 |
| 一般-5 | 断网 / 轮询失败无离线提示 | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s4_guest_while_offline_no_warning_390x664.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_offline_banner_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_online_recovered_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_offline_banner_public_390x664.png` | 登录页与公开页断网/连续轮询失败均显示轻提示，恢复在线后自动消失 |
| 一般-6 | 手机竖屏回合切换操作栏跳动 35px | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s2_turn_transition_jump_390x664.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_turn_my_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_turn_waiting_390x664.png` | 固定 `70px` 双行区，双引擎 9 组竖屏与回合切换高度跳动 `0.00px` |
| 一般-7 / UI-10 | 窄竖屏抗贡提示截断省略号 | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s3_anti_tribute_390x664.png`<br>`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s3_chromium_375x667_06_anti_tribute_issue.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_anti_tribute_375x667.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_anti_tribute_390x664.png` | 居中自然换行展示「本把抗贡（免进贡，头游首出）」，`scrollW === clientW` 零截断 |
| 一般-8 / UI-04 | 进贡/还贡误选无提示、高亮外溢、`returnCandidates` 传 `level` | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s3_tribute_payer_730x335.png`<br>`/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s3_return_wild_heart5_allowed_390x664.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_tribute_payer_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_tribute_payer_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_return_invalid_toast_390x664.png` | 进贡/还贡误选弹出精准原因提示；纯内边框高亮+`isolation` 零外溢零串色；已传 `level` |
| 一般-9 | 仅登录邀请页矮横屏遮挡 2/4 号位 | `/root/.orca/agy-sessions/3966b832d2ee64efa11808d401fcb6c0/brain/8a8e4358-c447-4d05-9c4c-a05cb5f17ba7/scratch/guandan-stress-shots/s4_guest_login_only_730x335.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_guest_login_only_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_guest_login_only_667x375.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_guest_login_only_844x390.png` | 提示条归位文档流顶部，`730×335`/`667×375`/`844×390` 与 4 座碰撞数均为 `0` |
| 一般-10(1) | 接风缺显性提示 | （压测文字报告记录） | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_jiefeng_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_jiefeng_730x335.png` | 桌面清晰展示「队友接风」徽章与「测试玩家甲出完 · 轮到 电脑乙 接风首出」 |
| 一般-10(2/3/4) | `aria-label` 去重、完赛去「进入牌桌」、过 A 文案去「升 3 级」 | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s1_chromium_375x667_detail_records_base.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ace_over_win_375x667.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_detail_ace_over_375x667.png` | `aria-label` 零重复；完赛详情「进入牌桌」按钮数 `0`；过 A 与打 A 未过文案准确无「升 3 级」 |
| 补充 | `GuandanOnlinePublic` 未入座观战者返回兜底 | （契约新增） | `verify-report.json` (`publicSpectatorBackFallback: true`) | `game_path: null` 或 `/games/guandan` 时点击返回均正确跳 `/games/guandan` |
| UI-01 [阻断] | 矮横屏还贡 28 张折两排塌陷到 37px | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s3_chromium_730x335_05_return_issue.png`<br>`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s3_webkit_730x335_05_return_issue.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui01_return28_chromium_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui01_return28_webkit_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui01_return28_chromium_667x375.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui01_return28_chromium_844x390.png` | 双引擎 `730×335`/`667×375`/`844×390` 全单排（`handRowCount=1`），`730×335` 主体高 `158.3px`、零重叠 |
| UI-05 | WebKit 移动端开菜单/设置旋转视口膨胀 4046×1870 黑屏 | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/interactions/screenshots/verify_wk_fresh_menu_rot_844x390.png`<br>`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/interactions/screenshots/verify_wk_fresh_settings_rot_844x390.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui05_webkit_menu_rotate_844x390.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui05_webkit_settings_rotate_844x390.png` | 旋转后稳定 `844×390`、`scale=1`、弹窗自动收起、画面清晰可点 |
| UI-06 | 矮横屏 18 张以下反向放大牌宽 | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s3_chromium_667x375_03c_playing_18cards_issue.png`<br>`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s3_chromium_730x335_03_playing_issue.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui06_18cards_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui06_18cards_667x375.png` | 18 张手牌牌宽锁定 `38px`，`730×335` 上下间距 32.3/35.1px、`667×375` 52.3/55.1px |
| UI-08 | 暂停态无遮罩且点托管报 409 | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/interactions/screenshots/m7_cr_paused_state.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui08_paused_overlay_390x664.png` | 全域磨砂遮罩+「继续打牌」、托管与手牌均 `disabled`、零 409 |
| UI-09 | `730×335` 非法牌型提示压桌心文案 | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/interactions/screenshots/m3_cr_lead_illegal_prompt.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui09_illegal_alert_730x335.png` | 浮层底边 `64.4px` < 对家顶 `71.3px` < 桌心顶 `150.7px`，完全避让 |
| UI-12 | 滑动提牌 WebKit `NotFoundError` & 重复滑不反选 | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/interactions/screenshots/m2_wk_mobile_390x844_swipe_lr.png` | `verify-report.json` (`ui12_swipe_webkit` & `ui12_swipe_chromium`) | WebKit 触控滑动 0 异常；首滑选中 `[29, 28]`，再滑同一组反选清空为 `[]` |
| UI-13 | 牌桌设置「每步思考时长」标签削顶 | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s3_chromium_730x335_12_settings_dialog_base.png`<br>`/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s3_webkit_730x335_12_settings_dialog_base.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui13_settings_chromium_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_ui13_settings_webkit_730x335.png` | 双引擎标签顶距内容上沿均为 `+8.0px`，完整不削顶 |
| UI-14 | 可折行 `<Stack>` 缺 `useFlexGap` | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/matrix/screenshots/s1_chromium_375x667_detail_records_base.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_detail_ace_over_375x667.png` | 折行后左对齐 `titleX === winChipX === 35px`，行距 `8px` |
| UI-15 | 手牌语义化 +「重选」+ 点空白区取消/收起 | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/interactions/screenshots/m1_cr_390x844_selected.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_turn_my_390x664.png`<br>`verify-report.json` (`tagName: BUTTON`, `cursor: pointer`, `blankClickClearOk: true`) | 全部 7 视口 × 双引擎均为 `<button aria-pressed>` + `cursor: pointer`，点空白区同时取消选牌并收起记牌器 |
| UI-16 | 顶栏倒计时偶现 `61s` | `/root/.orca/agy-sessions/f92809be8c4ead7fb9e7c12728f4ad7e/brain/6071c377-c8de-4111-9205-80fb97ba3899/scratch/guandan-ui-test/interactions/screenshots/m7_wk_hand2_return.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/after_turn_my_390x664.png` | 注入 +2500ms 未来偏移后仍严格钳制在 `60s`（`<= turn_seconds`） |

---

## 五、基于 `master`（含 `634fa84`）Rebase 与真实新后端双引擎全视口复跑结果

验证环境：基于最新本地 `master` 基线 `2dcf649`（`2dcf64906ab9c827181af9928d878bed35f9d458`，含麻将记分 schema v22 与后端 `634fa84`、`682ea5f`），直接基于本 worktree 真实后端代码在独立进程内启动 Express（监听随机临时端口 `0`）+ 独立临时 SQLite 库（跑完自动清理，零触碰共享 `3002` / `5173` / `server/db-data-dev/` 与生产 `3001`）+ 真实构建产物 `client/dist`，使用 Playwright **Chromium 131 + WebKit 18.2**（含 WebKit 移动端 `isMobile: true, hasTouch: true`）双引擎全量复跑（原始 JSON：`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-after-shots/verify-report.json`）。

- **控制台与页面报错**：`console.error = 0`、`pageerror = 0`、`errors = []`。
- **5 处后端契约 + 规则真实联调结果（全部 0 route mock，直接走真实 `634fa84` 后端）**：
  1. **严重-3 `abandoned`**：1 号位真实出完大王拿头游后，房主发真实 `end_game` 命令；后端返回 `hand.abandoned = true`、`table.hand.phase = "abandoned"`、`seats = [{0,0,true,1}, {1,27,false,null}, {2,26,false,null}, {3,27,false,null}]` 且无 `remaining_cards`；`390×664` 与 `730×335` 界面准确渲染「本把中途结束，未计入升级」「已出完」「中途结束 · 剩 27 张」「中途结束 · 剩 26 张」。
  2. **还贡 `returnCandidates(hand, level)` + UI-01 真实 28 张还贡**：真实打完第 1 把甲队双下升至打 5，第 2 把电脑真实进贡后 1 号位持有 28 张手牌进入真实还贡态；双引擎 × `730×335`/`667×375`/`844×390` 全 6 组 `handRowCount = 1`、`cardCount = 28`、`overflowX = 0`、`wildHighlighted = false`、`levelHighlighted = false`、`tenHighlighted = true`（`730×335` 主体高 `158.3 / 158.6px`、上距 `42.1 / 42.6px`、下距 `44.9 / 45.4px`）；`390×664` 点击 `♥5` 与 `♠5` 分别弹出对应级牌/逢人配原因提示且按钮保持禁用，点选 `♦3` 真实提交还贡成功。
  3. **接风 `table.hand.wind_pickup`**：真实 1 号位出完大王、其余三家依次过牌，真实新后端返回 `wind_pickup = { from_seat: 0, to_seat: 2, seq: 4 }`；`390×664` 与 `730×335` 桌面准确显示「队友接风 · 测试玩家甲出完 · 轮到 登录观战乙 接风首出」。
  4. **过 A 获胜 / 打 A 未过 / 升 1 级不进贡 + UI-14**：真实打 A 第 1 把队友末游写入 `level=14, game_winner=null`（打 A 未过），第 2 把验证头游与末游同队升 1 级不进贡（`tribute = null`）并真实头游+二游过 A 获胜（`status = "completed", winner_team = 0, game_winner = 0`）；`375×667` 结算浮层与详情页均准确展示「过 A 成功」「打 A 未过」，无「升 3 级」、完赛详情「进入牌桌」按钮数 `0`、`titleX === winChipX === 35px`、`winChipGapY = 8px`。
  5. **补充 `GuandanOnlinePublic.jsx` `game_path`**：真实后端对已登录未入座观战者返回 `game_path = "/games/guandan"`、已登录房主返回 `"/games/guandan/online/:id"`、匿名游客返回 `null`；页面点击「返回」真实跳回 `/games/guandan`（另保留 `game_path: null` 防御兜底验证亦通过）。
  6. **真实抗贡 / 真实进贡 / 真实 27 张摊牌结算**：均在真实新后端双把流转下验证通过（`antiTribute` `scrollW === clientW` 零截断；`tribute` 纯内框高亮零外溢零串色；`result27` 双方输家均真剩 27 张，5 视口首屏可见「准备」）。
- **7 组常规/极端视口 × 双引擎（14 组全通过）**：
  - 视口：`390×844`、`390×664`、`375×667`、`667×375`、`844×390`、`730×335`、`1280×800`
  - 全部 14 组：`wildVisible = true`（距右邻牌留白 3.5–5.0px）、`tagName = "BUTTON"`、`ariaPressed = "false"`、`cursor = "pointer"`、`toggleAria = "收起记牌器"`、`counterAria = "剩余牌统计面板"`、`dupCounter = 0`、`countdownText = "60s"`、`overflowX = 0`、`counterFeltDelta = 0`、`blankClickClearOk = true`。
- **9 组竖屏扫描 × 双引擎（`390×600`~`390×760` 步进 20px，共 18 组全通过）**：
  - Chromium 9/9：`dockJitter = 0px`、`actJitter = 0px`、`handJitter = 0px`、`actH = 70px`。
  - WebKit 9/9：`dockJitter = 0px`、`actJitter = 0px`、`handJitter = 0px`、`actH = 70px`。
  - 回合切换（己方回合 ↔ 等待回合）实测：`390×664` 与 `375×667` 在 Chromium / WebKit 下 `dockDelta = 0px`、`actH = 70px`。
- **其余专项回归数值摘要**：
  - 14 组牌型（单张至 8 炸、同花顺、天王炸 + 长昵称，`730×335`）：全部 `topGap = 32.3px`、`bottomGap = 35.1px`、`leftGap = 6px`、`rightGap = 6px`。
  - UI-06 18 张手牌：`730×335` 与 `667×375` 牌宽均锁定 `38px`，零重叠。
  - UI-05 WebKit 旋转：菜单与设置弹窗旋转至 `844×390` 后均 `vw = 844, vh = 390, scale = 1`，浮层自动关闭。
  - UI-08 暂停遮罩与禁用、UI-09 `730×335` 提示避让（`alertBottom=64.4 < topSeatTop=71.3 < centerTop=150.7`）、UI-12 双引擎滑动反选且 WebKit 零 `NotFoundError`、UI-13 双引擎设置标签顶距 `+8.0px` 全部通过。

---

## 六、指南截图、`docs/USER.md` 与 Lint / Build 结果

1. **指南截图刷新（基于真实 `634fa84` 后端）**：在临时端口 `GUIDE_PORT=5192` + 临时 SQLite 库下重跑指南截图并更新 `client/public/guide/guandan/*.jpg`（全部 10 张生成、`errors []`），已通过 `read_file` 逐张核验：
   - `table.jpg` / `turn.jpg` / `wild-choice.jpg`：左下角红色「配」角标清晰露出、双行固定操作栏含「重选」。
   - `result.jpg` / `tribute.jpg` / `detail.jpg`：全域结算浮层首屏露「准备」、进贡纯内框高亮且无蒙层串色。
   - `return.jpg`：在新版 `634fa84` 后端与 `guandanCards.js` 下，打 5 还贡时 `♠5`/`♣5`/`♦5` 级牌及大牌均准确变暗无高亮，仅 2–10 非级牌带金色内框高亮。
   - **提交 `f140465` 补记**：因 `682ea5f` 优化了电脑 AI 策略并修复了「头游与末游同队（升 1 级）不进贡」，原 `client/scripts/capture-guandan-guide.cjs` 第 52 行的 `seeded(20261212)` 在新后端下会打出乙队升 1 级（免进贡）导致无法进入 `tribute.jpg`；随后已在独立提交 **`f140465`**（`f1404653a5b88f8dc225d2e36b668ced266d7459`，`chore: 更新掼蛋指南截图脚本随机种子以稳定触发双下进还贡`）中将 `client/scripts/capture-guandan-guide.cjs` 第 52 行随机种子由 `20261212` 更新为 `20261215`，并实测直跑一键生成 `10/10` 指南图且 `errors []`。
2. **文档与引导同步**：已更新 `client/src/components/guandan/GuandanGuide.jsx` 与 `docs/USER.md`（rebase 冲突已干净保留主分支新增的麻将记分条目及本次掼蛋新文案），补充头游和末游同队（升 1 级）免进贡、还贡不含红桃逢人配及级牌、左下红「配」角标、重选/反选/点空白区收起/浮层记牌器/暂停遮罩/断线重连轻提示/观战全四家等最新规则与交互说明。
3. **构建与检查**：
   - `cd client && npm run lint`：**0 errors**（仅 1 条非本任务文件 `PersonTable.jsx` 既有 warning）。
   - `cd client && npm run build`：**通过**（`dist/assets/index-*.js` 正常产出，仅已知 chunk 体积提示）。

---

## 七、复审 5 项补修（基于 `f140465` 的增量提交）

依据复审 Worker A / Worker B 双引擎报告检出的 1 项 WebKit 专属 P2 残留与 4 项 P3 / 文档项，在 `fix/guandan-ui` 分支 `f140465` 之上新增独立提交完成全部 5 项补修，未修改 `server/*` 与 `client/src/utils/guandanCards.js`。

### 1. 补修改动说明
1. **WebKit 窄竖屏抗贡横幅自然换行零溢出（`client/src/components/guandan/online/GuandanOnlineTable.jsx`）**：
   - 移除 `[data-testid="anti-tribute-banner"]` 的 `wordBreak: "keep-all"`，改为 `wordBreak: "normal"`、`overflowWrap: "break-word"`、`boxSizing: "border-box"`；
   - 文案在「本把抗贡」后加入 `<wbr />` 并将「（免进贡，头游首出）」包裹为 `display: "inline-block", maxWidth: "100%"` 行内块：宽屏/横屏仍保持优雅单行，窄竖屏（`375×667`、`390×664`、`390×844`）在 Chromium 与 WebKit 均自动居中折为对称两行（`本把抗贡` / `（免进贡，头游首出）`），零溢出零碰撞。
2. **结算残牌超 14 张折两排时零遮挡上排「配」角标（`client/src/components/guandan/online/GuandanOnlineTable.jsx`）**：
   - 结算浮层 `sv.remaining_cards` 的 `<CardRow>` 显式传入 `rowOverlap={0}` 并设置 `rowGap: "3px"`（浮层 `result-seat-list` 本身支持内部纵向滚动），消除下排向上负边距压盖上排牌下半部与左下角红色「配」角标的问题。
3. **结算「N 秒后自动开下一把」钳制至 ≤ 8 秒、不再偶现 9 秒（`client/src/components/guandan/online/GuandanOnlineTable.jsx`）**：
   - 核对只读后端 `server/guandan-online-routes.js:55` 确认默认自动开局延迟 `GUANDAN_RESULT_DELAY_MS = 8000`（8 秒）；
   - 前端新增 `DEFAULT_NEXT_HAND_DELAY_SEC = 8`，同步在 `snapshot.server_now_ms` 校准时刷新 `nowMs` 避免 500ms 采样陈旧偏差，并将 `nextHandSec` 按 `maxNextHandSec`（若未来服务端下发 `snapshot.hand.result_delay_ms` 则优先采用，否则 8 秒）钳制，确保即使存在时钟偏移也不再出现 `9 秒`。
4. **手牌 `<button>` 补齐 `onClick` 并用 ref 严格防双触发（`client/src/components/guandan/online/GuandanOnlineTable.jsx`）**：
   - 为手牌 `<PlayingCard>` 传入 `onClick={handleCardClick(card)}`；
   - 新增 `ignorePointerClickRef` 与 `ignorePointerClickTimerRef`（组件卸载时清理）：在 `handleCardPointerDown`（同时过滤鼠标非左键）置位并在 `handleHandPointerUp` 延迟 400ms 兜底复位；`handleCardClick` 收到紧随真实指针操作（鼠标点选、触控点选、划牌提牌与重复划牌反选）派发的浏览器合成 `click` 时立即消费标记并忽略，而对于非指针激活的原生 `el.click()`（`!isTrusted && detail === 0`）或屏幕阅读器虚拟激活（未先触发 `pointerdown`）则准确执行 `toggleCard`；`handleCardKeyDown` 保持 `Enter`/`Space` `preventDefault()` 与同步清理 ref，且暂停态（`disabled` + `game.paused` 守卫）下全路径不可选。
5. **同步修订本执行文档（`execution/guandan-test-fixes/EXECUTION-ui.md`）**：
   - 统一将全文基线 commit 修正为 `2dcf649`（`2dcf64906ab9c827181af9928d878bed35f9d458`）；
   - 补记提交 `f140465`（更新 `client/scripts/capture-guandan-guide.cjs` 随机种子 `20261212 -> 20261215` 并实测直跑生成 `10/10` 指南图）；
   - 补记本轮 5 项补修的改动说明、双引擎复测数据及修复前后截图对照。

### 2. Chromium + WebKit 双引擎复测数据与 Lint / Build 结果
- **隔离运行环境**：本 worktree 真实后端（随机临时端口 + `os.tmpdir()` 全新 SQLite v22 库，`GUANDAN_RESULT_DELAY_MS=8000`）+ 隔离 Vite（`127.0.0.1:5191`，`VITE_API_BASE=/api`、`DEV_ISOLATE_COOKIE=1`），测试后全部自动清理；原始复测 JSON：`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/verify-5fixes-report.json`。
- **双引擎版本与全局健康度**：Playwright **Chromium `131.0.6778.33`** + **WebKit `18.2`** 全量通过（`ALL PASSED: true`），全程 `0 console.error`、`0 pageerror`、`0` 非预期 HTTP 4xx/5xx、`0` 文档横向溢出。
- **逐项双引擎实测数据**：
  1. **补修 1（抗贡横幅 5 视口：`375×667`、`390×664`、`390×844`、`730×335`、`667×375`）**：
     - **Chromium**：5/5 全通过，`wordBreak: "normal"`、`scrollWidth === clientWidth`（`overflowPx = 0`）、`textInsideBox = true`；`375×667`（`159×37.97px`）与 `390×664`/`390×844`（`174×37.97px`）左/右座间距均为 **`+8.0px`**，`730×335` 为 **`+180.2px`**，`667×375` 为 **`+148.7px`**。
     - **WebKit**：5/5 全通过，`wordBreak: "normal"`、`scrollWidth === clientWidth`（`overflowPx = 0`，较修复前 `375×667` 溢出 `+18px` 撞右座 `-9.8px` 彻底清零）、`textInsideBox = true`；`375×667`（`159×37.59px`）与 `390×664`/`390×844`（`174×37.59px`）左/右座间距均为 **`+8.0px`**，`730×335` 为 **`+180.2px`**，`667×375` 为 **`+148.7px`**。
  2. **补修 2（结算 27 张双排残牌 + 上排逢人配「配」角标 + 内部滚动与首屏「准备」）**：
     - **Chromium & WebKit 5 视口（`730×335`、`667×375`、`375×667`、`390×664`、`390×844`）全通过**：两名输家均持 27 张双排残牌且上排第 1 张为 `♥2` 逢人配，全部 10 组实测上下排纵向间距 **`+3.0px`**（零重叠）、上排红色「配」角标距下排顶边 **`+5.0px`**、距右邻牌 **`+1.0px`**、`elementFromPoint` 命中 **`hitOk = true`**、首屏「准备」按钮 `readyInViewport = true`。
     - **内部滚动专项验证（极端矮屏溢出态 `390×520` & `730×290`）**：Chromium（`322/352px → scrollTop 30`、`135/168px → scrollTop 33`）与 WebKit（`323/351px → scrollTop 28`、`136/168px → scrollTop 32`）均 `scrollable = true, scrollWorked = true, readyVisible = true`。
  3. **补修 3（结算 `nextHandSec` 钳制 ≤ 8 秒）**：
     - **真实后端 8 秒首帧连续采样（25 次 × 100ms）**：Chromium `maxSeen = 8`（`8→5` 序列，0 次出现 `9`），WebKit `maxSeen = 8`（`8→5` 序列，0 次出现 `9`）。
     - **时钟偏移边界注入**：双引擎均实测 `+8600ms → 8 秒`、`+9400ms → 8 秒`、`+5200ms → 5 秒`、模拟服务端下发 `result_delay_ms = 12000` + `+12600ms → 12 秒`。
  4. **补修 4（手牌 `<button>` `onClick` + ref 防双触发全 5 条路径）**：
     - **路径 (a) 鼠标点选 & 移动触控点选**：双引擎桌面单击 `[14] → []`、连续三点 `[15]`；移动端 `isMobile+hasTouch` `tap`（静置 450ms 验证无延迟双触发）`[14] → []`，均 100% 通过。
     - **路径 (b) 划牌提牌 & 重复划牌反选**：双引擎桌面鼠标与移动合成触控划过 `♠K+♥K` 均准确选中 `[47, 46]`，重复划过同一对子反选清空 `[]`（0 `NotFoundError`），且划牌后 0ms 立即调用 `el.click()` 仍精准生效不被陈旧 ref 吞掉。
     - **路径 (c) 原生 `el.click()` & 读屏无 pointer `click`**：双引擎 `el.click()` 均 `[14] → []`，`MouseEvent('click', { detail: 0 })` 均 `[15] → []`。
     - **路径 (d) 键盘 `Enter` / `Space`**：双引擎 `Enter` 均 `[14] → []`、`Space` 均 `[14] → []`，零双触发。
     - **路径 (e) 暂停态全路径拦截**：双引擎暂停后全部手牌 `disabled = true`，指针事件、`el.click()`、`Enter`/`Space` 全部选中数为 `[]`，0 个 409；点击「继续打牌」恢复后 `el.click()` 立即恢复可用 `[14]`。
     - **关键回归**：移动端 `390×844` 双引擎操作栏高度恒为 `70px`、手牌逢人配角标完整可见、`docOverflowX = 0`。
- **Lint & Build（本轮补修后重新验证）**：
  - `cd client && npm run lint`：exit 0，**0 errors**（仅 1 条非本任务文件 `PersonTable.jsx:75:5` 既有 warning）。
  - `cd client && npm run build`：exit 0，1315 modules，`8.48s`，产出 `dist/assets/index-B06Jh1Md.js`（仅已知单 chunk > 500 kB 提示）。

### 3. 复审 5 项修复前后截图绝对路径对照（均已 `read_file` 肉眼复核）
- 修复后截图持久化目录：`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/`

| 补修项 | 修复前截图 / 证据 | 修复后截图（Chromium + WebKit） | 验收结论 |
|---|---|---|---|
| 1. WebKit 窄竖屏抗贡横幅换行零碰撞 | `/root/.orca/agy-sessions/34eb94f3c5a47d6fedc2b6fad96db2f8/brain/42196850-7837-4f25-96a2-46bcd73cf220/scratch/guandan-ui-review/worker-b/screenshots/ui10_wk_anti_tribute_375x667.png`<br>`/root/.orca/agy-sessions/34eb94f3c5a47d6fedc2b6fad96db2f8/brain/42196850-7837-4f25-96a2-46bcd73cf220/scratch/guandan-ui-review/worker-b/screenshots/ui10_wk_anti_tribute_390x844.png`<br>`/root/.orca/agy-sessions/34eb94f3c5a47d6fedc2b6fad96db2f8/brain/42196850-7837-4f25-96a2-46bcd73cf220/scratch/guandan-ui-review/worker-a/matrix/screenshots/s3_webkit_375x667_06_anti_tribute_issue.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix1_anti_tribute_webkit_375x667.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix1_anti_tribute_webkit_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix1_anti_tribute_webkit_390x844.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix1_anti_tribute_webkit_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix1_anti_tribute_chromium_375x667.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix1_anti_tribute_chromium_390x844.png` | 双引擎 5 视口均 `scrollW === clientW`，窄竖屏对称双行居中且左右座间距 `+8.0px` |
| 2. 结算 >14 张双排残牌零遮挡上排「配」角标 | `/root/.orca/agy-sessions/34eb94f3c5a47d6fedc2b6fad96db2f8/brain/42196850-7837-4f25-96a2-46bcd73cf220/scratch/guandan-ui-review/worker-a/matrix/screenshots/s3_chromium_730x335_09_upgrade_settled_base.png`<br>`/root/.orca/agy-sessions/34eb94f3c5a47d6fedc2b6fad96db2f8/brain/42196850-7837-4f25-96a2-46bcd73cf220/scratch/guandan-ui-review/worker-a/matrix/screenshots/s3_webkit_730x335_09_upgrade_settled_base.png` | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix2_result_27wild_chromium_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix2_result_27wild_webkit_730x335.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix2_result_27wild_webkit_667x375.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix2_result_27wild_webkit_375x667.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix2_result_27wild_chromium_390x664.png` | 双引擎 27 张两排间距 `+3.0px`，上排红「配」距下排 `+5.0px` 完整可见，内部滚动与「准备」按钮正常 |
| 3. 结算 `nextHandSec` 钳制 ≤ 8 秒（不现 9 秒） | Worker B JSON 实测证据：`worker-b/results/merged_chromium.json:222`、`merged_webkit.json:222`（刚结算偶现 `9 秒后自动开下一把`） | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix3_next_hand_8600ms_chromium_390x664.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix3_next_hand_8600ms_webkit_390x664.png` | 真实 8 秒连续采样 `max=8`，`+8600ms`/`+9400ms` 均钳制为 `8 秒后自动开下一把` |
| 4. 手牌 `onClick` + ref 防双触发全 5 条路径 | Worker B JSON 实测证据：`worker-b/results/part1_chromium.json:136-140`、`part1_webkit.json:136-140`（`pressedAfterDomClick: "false"`） | `/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix4_dom_click_chromium_1280x800.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix4_dom_click_webkit_1280x800.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix4_swipe_pair_webkit_1280x800.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix4_mobile_interaction_webkit_390x844.png`<br>`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-review-fixes-shots/fix4_paused_blocked_webkit_1280x800.png` | 鼠标/触控点选、划牌/反选、原生 `el.click()`、键盘 `Enter`/`Space`、暂停拦截 5 路径双引擎 100% 通过 |
| 5. `EXECUTION-ui.md` 基线与补修记录同步 | `execution/guandan-test-fixes/EXECUTION-ui.md`（原基线误写 `5c1a33b`、未记 `f140465`） | `execution/guandan-test-fixes/EXECUTION-ui.md`（已统一修正基线 `2dcf649`、补记 `f140465` 及本轮 5 项复测与截图对照） | 文档与代码提交历史、实测数据 100% 一致 |

---

## 八、变基至最新 `master`（`d374602`）与 Chromium + WebKit 全板块复测

### 1. Rebase 与冲突解决明细
- **目标基线**：`master` = `d374602`（`d37460228d34d970c65f979b2ada61a0b87dd30b`），涵盖 `0821db6`（头游和末游同队升 1 级时由对方三游向头游单贡、抗贡仅看本次进贡方）、`d0d1ce4`（按新规则更新掼蛋指南与用户文档）、`81647f4`/`c49ae21`/`6e57b6a`（用户设置体验修复与记牌器/指南偏好持久化）及 `bda924d` 等提交。
- **冲突解决原则**：
  1. 进贡 / 抗贡规则逻辑与文案一律以 `master`（`0821db6` / `d0d1ce4` / `d374602`）为准，彻底清除旧的「头游和末游同队不进贡」残留；
  2. `master` 上的所有新改动完整保留；
  3. `fix/guandan-ui` 全部前端 UI 修复（原清单、5 项契约、11 项双引擎修复、复审 5 项补修）100% 完整保留，且全程零触碰 `server/*` 与 `client/src/utils/guandanCards.js`。
- **逐文件冲突处理**：
  - `client/src/pages/GuandanHome.jsx`：自动无冲突合并，同时保留 `master` 的 `GUIDE_PREF_KEYS`/`readGuidePref`/`writeGuidePref` 折叠记忆与本分支卡片标题 `<Stack useFlexGap>`；
  - `client/src/components/guandan/online/GuandanOnlineTable.jsx`（2 处冲突）：保留 `master` 的 `readCounterPref("guandan", true)` / `writeCounterPref("guandan", next)` 记牌器显隐持久化，同时 100% 保留本分支全部状态与 UI 修复（`counterExpanded` 浮层、`aria-label="收起记牌器 / 展开记牌器"`、复审 5 项补修等）；
  - `client/src/components/guandan/GuandanGuide.jsx`（3 处冲突）：`UPGRADE_AND_TRIBUTE` 进贡/还贡/抗贡规则、`STEPS` 进贡/还贡步骤与 `FAQ_ITEMS` 进贡/抗贡/还贡答疑 100% 采用 `d0d1ce4` 新规则文案，同时保留本分支的「牌面左下角标着红色「配」字」及「进行中点「进入牌桌」随时回到牌桌」两处 UI 同步；
  - `docs/USER.md`（1 处冲突）：保留 `master` 的全部用户设置/管理员/锄大D/德扑等文档更新及 `d0d1ce4` 掼蛋进贡/还贡/抗贡新规则与「显示/隐藏状态本机会记住」，融合本分支的左下角红「配」、接风提示及牌桌操作 UI 更新（划牌反选、重选、点空白收起、浮层记牌器、暂停遮罩、断网轻提示、观战四家）。

### 2. 指南截图与截图脚本核查
- 在变基后的隔离临时后端（新规则 `d374602`）+ 隔离 Vite 端口 `GUIDE_PORT=5193` 下直接运行 `client/scripts/capture-guandan-guide.cjs`：
  - 原有固定种子 `20261215` 在 `0821db6` 新规则下仍 100% 稳定触发第 1 局乙队双下进贡与第 2 局甲队收贡还贡，一键生成全部 `10/10` 指南截图且 `errors []`。
  - 逐张 `read_file` 人工核验全部 10 张截图（重点核查 `tribute.jpg`、`return.jpg`、`result.jpg`、`table.jpg`、`detail.jpg`、`wild-choice.jpg`）：所有截图均准确反映当前新规则与全部 UI 修复（左下红「配」、纯内框高亮、打 5 还贡排除级牌、全域结算浮层首屏见「准备」），无旧规则文案或画面偏差；其中 7 张与原图 md5 逐字节一致，仅 `result.jpg`/`detail.jpg`/`wild-choice.jpg` 存在运行时间戳/倒计时 1 秒抖动，无需替换引入冗余二进制 diff。

### 3. Lint、Build 与 Chromium + WebKit 双引擎复测数据
- **Lint & Build**：
  - `cd client && npm run lint`：exit 0，**0 errors**（仅 1 条非本任务文件 `PersonTable.jsx:75:5` 既有 warning）；
  - `cd client && npm run build`：exit 0，1319 modules，`8.05s`，产出 `dist/assets/index-DK-yMemn.js`（仅已知单 chunk > 500 kB 提示）。
- **隔离测试环境与产出**：
  - 本 worktree 真实 `d374602` 后端（随机临时端口 + `os.tmpdir()` 新建 SQLite v22 库，`GUANDAN_RESULT_DELAY_MS=8000`）+ 隔离 Vite（`127.0.0.1:5194`，`VITE_API_BASE=/api`、`DEV_ISOLATE_COOKIE=1`），测试后全部自动清理；
  - 复测报告与 44 张双引擎截图目录：`/root/.orca/agy-sessions/54df68d822340b315170e70f481baaae/brain/488cea3d-b77b-4100-b5cd-94a5a9892edf/scratch/guandan-ui-rebase-d374602-shots/`（汇总报告 `verify-report.json`，**`allPassed: true`**）；
  - 双引擎版本：**Chromium `131.0.6778.33`** + **WebKit `18.2`**，全程 **0 `console.error`**、**0 `pageerror`**、**0 HTTP 4xx/5xx**。
- **6 大板块双引擎实测结果（关键截图均已 `read_file` 肉眼确认）**：
  1. **进贡（新规则单贡 + 双下进贡）**：
     - 新规则头游和末游同队 `[1, 2, 0, 3]` 升 1 级打 3 后，真实后端进入 `phase: "tribute"` 且 `payers: [0]`（对方三游单贡）、`receivers: [1]`；双引擎下均仅大王带纯内框高亮（`overflowHighlight: false`）、`♥3` 左下「配」露出且点击弹出「红桃级牌（逢人配）不能进贡…」、点非最大牌弹出原因提示、选大王真实提交单贡成功；
     - 常规双下 `[1, 3, 2, 0]` 升 3 级打 5：`payers: [0, 2]`，双引擎纯内框高亮无外溢、点击非候选牌均准确弹出原因提示。
  2. **还贡（28 张单排无塌陷 + `returnCandidates(hand, level)`）**：
     - 真实双下打 5 级收贡后持 **28 张**手牌，双引擎在 `730×335` / `667×375` / `844×390` 全 6 组均 `cardCount: 28`、`handRowCount: 1`、`overflowX: 0`（`730×335` 牌桌主体高 Chromium `158.3px` / WebKit `158.6px`，零塌陷）；
     - `♥5`（逢人配）及 `♠5/♣5/♦5`（本把级牌）均无高亮，`10` 与 `3` 高亮；`390×664` 点击 `♥5`、`♠5` 分别弹出精准原因提示且「还贡」按钮禁用，点选 `♦3` 真实提交还贡成功回到 27 张。
  3. **抗贡（新规则单贡抗贡 + 窄竖屏零溢出零碰撞）**：
     - 验证新规则头游+末游同队单贡时唯一进贡人持双大王自动抗贡（`anti: true, current_seat: 1`），且同队分持双大王时不抗贡（`anti: false`）；
     - 双引擎在 `375×667`、`390×664`、`390×844`、`730×335` 全 8 组均 `wordBreak: "normal"`、`scrollWidth === clientWidth`（`overflowPx: 0`）、`docOverflowX: 0`，窄竖屏左右座间距均为 **`+8.0px`**（`730×335` 为 **`+180.2px`**），零碰撞。
  4. **结算（27 张双排 `rowOverlap={0}` + `nextHandSec <= 8` + `abandoned` + 打 A 未过 & 过 A 获胜）**：
     - 27 张双排残牌双引擎 × 4 视口（`730×335`、`667×375`、`375×667`、`390×664`）全 8 组：`rowGap: +3.0px`、上排 `♥2` 红「配」距下排 `+5.0px`、距右邻牌 `+1.0px`、`hitOk: true`、`overlayFitsViewport: true`、`readyInViewport: true`；
     - `nextHandSec` 真实 8 秒采样 Chromium `maxSeenSec = 8`（`[8, 7]`）、WebKit `maxSeenSec = 8`（`[8, 7, 6]`），`+9400ms` 偏移注入双引擎均钳制为 `8`；
     - 中途结束 `abandoned` 双引擎均准确显示「本把中途结束，未计入升级」「已出完」「未完」「中途结束 · 剩 27 张」；
     - 真实打 A 流程双引擎均准确渲染「打 A 未过（队友末游），继续打 A」、打 A 过后由对方三游 `[3]` 单贡（抗贡）、过 A 获胜「整局结束 · 甲队过 A 获胜！ / 过 A 成功」（无「升 3 级」），详情页 `enterTableCount = 0`。
  5. **指南页（`GuandanGuide`）**：
     - 双引擎 4 分类切换正常、10/10 截图加载成功（`complete && naturalWidth > 0`），规则/步骤/FAQ 文案与 `d0d1ce4` 100% 一致，保留左下角红「配」与「进行中点『进入牌桌』」，无任何旧「无需进贡 / 谁都不用进贡 / 时不进贡」残留。
  6. **解冲突回归**：
     - `GuandanHome`：`useFlexGap`（`rowGap: 8px, columnGap: 8px`）与 `master` `guidePref` 刷新记忆均正常；
     - `GuandanOnlineTable`：`master` 记牌器持久化（`scorehub:guandan-counter = "off"` 刷新保持隐藏）、浮层展开 `feltDelta = 0`、手牌原生 `el.click()` / 指针点选 / 键盘 `Enter`+`Space` 零双触发、划牌选对与重复划牌反选清空、暂停防误触遮罩全锁定零 409 均通过；
     - `GuandanOnlinePublic`：已登录未入座观战展示 1 号位，点击返回及 `game_path: null` 兜底均正确跳回 `/games/guandan` 且目标页完整加载无报错。
