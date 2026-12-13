# 锄大D必胜状态（倒推收尾）3 项盲区修复计划

负责: Neon xhigh（主导：规划/验收测试/Review）+ Neon high（实现）
工作区: /root/.gemini/antigravity/worktrees/Activities/big-two-winning-line（分支 feat/big-two-winning-line）
主要文件: server/big-two-bot.js, server/test/big-two-winning-line-acceptance.test.js, server/test/big-two-bot.test.js, execution/big-two-winning-line/EXECUTION.md
占用 schema 版本: 无
状态: 已完成验收并合入本地 master（待推送与生产发布）
最后更新: 2026-12-13

---

## 1. 目标与非目标

### 目标
修复线上锄大D电脑（`server/big-two-bot.js`）及出牌提示（`server/big-two-online-routes.js` 中 `hintsFor` 首条建议复用 `bot.decide(view, 'normal')`）在“倒推收尾 / 必胜链识别”上的 3 项盲区：

1. **Bug 1 — 防截胡张数约束（`normal` 含 `hintsFor` + `hard`）**：修复 `controlLine` / `findControlLine` / `controlMove` 未校验对手剩余张数（`opponentCounts`）且优先级高于防报单策略的问题，杜绝在对手剩 1~2 张（或多手混合张数可被凑整走完）时误判“假必胜”先垫小单张或非明大对子送对手直接终局。
2. **Bug 2 — 拆牌变体不吞 `2`/控牌进五张（`normal` 含 `hintsFor` + `hard`）**：修复 `planHand` 贪心拼五张且 `pieceVariants` 绝不拆五张，导致尾手为三条（如 `777`）、含 4 张同花色 + `♠2`、或 `222 + 对子` 时，把 `2`/控牌吞进葫芦或同花从而漏认必胜链（甚至在跟牌回手时误 `pass` 葬送必胜局）的问题。
3. **Bug 3 — 动态“逼顶兑子晋升”必胜链（仅 `hard` 困难模式开启）**：在静态“场外 0 张能压”的明大判定基础上，为 `hard` 模式增加“先出次大牌逼出对手场外唯一更大牌 → 我方用绝对顶牌反压回手 → 我方第三张大牌动态晋升为绝对明大并走完余牌”的动态必胜链识别与跟牌连贯执行。

### 非目标
- **不改前端代码、不改 UI 布局或按钮文案**（不需要重跑前端指南截图脚本）。
- **不改数据库 schema、不新增 migration**。
- **不改 `server/big-two-cards.js`、`server/big-two-online.js`、`server/big-two-online-routes.js` 的规则与接口签名**（`hintsFor` 已通过调用 `bot.decide(view, 'normal')` 自动受益）。
- **不触碰生产环境、不执行 `git push`**；全部验收通过后仅在本地合并入 `master`（需在合并阶段按 L1 红线请主人确认或按主人既有明确指令执行）。

---

## 2. 已确认信息与红线约束

### 2.1 零偷牌隐私红线（最高优先级）
- `decide(view, level)` 的唯一输入是 `engine.buildSeatView(state, viewerSeat)` 返回的裁剪视图。
- 所有逻辑**只能读取公开字段**：
  - `view.me.seat_index`、`view.me.cards`（仅本人手牌）
  - `view.seats[i].card_count`、`view.seats[i].play_count`（各座位公开剩余张数与出牌次数）
  - `view.hand.history`（已公开的历史出牌记录）
  - `view.hand.lead`（当前桌面上需要压的牌）
  - `view.hand.required_card`（首把首手必含牌，方块 3 的牌号为整数 `0`，即 `DIAMOND_THREE === 0`）
- **严禁**通过任何途径读取或猜测具体某位对手的暗牌分布；当场外存在某张威胁牌（如 `♥2`）时，安全判定必须基于**最坏情况对抗假设**（假设该威胁牌恰好在最危险的对手手里）。

### 2.2 牌号与花色大小基准（`server/big-two-cards.js`）
- 牌号 `id = (rank - 3) * 4 + suit`（`0..51`），点数 `3..13` 对应 `3..K`，`14` 为 `A`，`15` 为 `2`。
- **花色从小到大严格为**：`♦(0) < ♣(1) < ♥(2) < ♠(3)`。
  - 例如 4 张 `2` 从小到大：`♦2(48) < ♣2(49) < ♥2(50) < ♠2(51)`；
  - 4 张 `A` 从小到大：`♦A(44) < ♣A(45) < ♥A(46) < ♠A(47)`。
- **首把 `required_card` 判空注意**：`DIAMOND_THREE === 0` 在 JavaScript 中为 falsy，**严禁**写 `if (!required)` 或 `if (required)`，必须统一写 `required !== null && required !== undefined`。

### 2.3 难度档位边界
- `easy`：保持现有最简逻辑不变，不使用倒推收尾或动态兑子。
- `normal`（同时决定真人点击「提示」按钮时 `hintsFor` 的首条建议）：
  - 记牌范围保持不变（`outsideCards(view, 'normal')` 只记自己手牌与已出过的 `2`）；
  - **启用** Bug 1（防截胡张数约束）与 Bug 2（拆牌变体不吞 `2` 进五张）；
  - **不启用** Bug 3（动态逼顶兑子晋升）。
- `hard`：
  - 全记牌（`outsideCards(view, 'hard')` 等价于 `unseenCards(view)`，并结合 `maxOpp` 排除超过全部对手手牌上限的张数）；
  - **同时启用** Bug 1、Bug 2 与 Bug 3（动态逼顶兑子晋升）。

### 2.4 待确认问题
- 无（需求边界、档位隔离与交付目标均已由主人拍板确认）。

---

## 3. 核心算法与工程规格

### 3.1 Bug 1：防截胡张数约束（`normal` + `hard`）

#### 3.1.1 区分“纯明大连出”与“垫小回大过桥”
在静态必胜链 `controlLine(pieces, boss, oppCounts)` 中：
- `bosses = pieces.filter(boss)`（外面无人要得起的明大牌），`losers = pieces.filter(p => !boss(p))`。
- `last` 为留到最后一手收尾的唯一非明大牌（若全部是明大则 `last = null`）；`covered = losers.filter(p => p !== last)` 为所有需要在中途垫出、再靠同张数明大收回牌权的**非明大过桥牌**。
- **纯明大连出（`covered.length === 0`）**：中途打出的每一手均为外面没人要得起的 `spare` 明大牌，任何对手都没有跟牌出完的机会，等到打 `last` 时我方手牌直接清零获胜。因此 **`covered.length === 0` 时完全不受对手剩余张数限制**（哪怕对手报单剩 1 张，如我方持 `♠2 ♥2 + 对7`，先打 `对2` 或连打 `♠2 → ♥2` 再出 `对7` 依然 100% 必胜）。

#### 3.1.2 过桥链的子集和（Subset-Sum）防截胡安全条件
当 `covered.length >= 1` 时，设所有非明大过桥牌的张数列表（多重集）为：
$$S = [s_1, s_2, \dots, s_m], \quad s_i = \text{covered}[i].\text{combo.size} \in \{1, 2, 3, 5\}$$

**对抗推演**：
- 在每一轮“我方首出 $s_i$ 张非明大过桥牌 $P_i$ → 对手跟牌 → 轮转回我方立即用同张数明大 $B_i$ 收回”的过程中，牌桌顺时针轮转一圈，**每位对手 $j$ 至多只能跟出一手 $s_i$ 张牌**（即该轮减少 $0$ 张或 $s_i$ 张牌；随后我方打出明大 $B_i$，其余三家必 `pass`，不会给同一对手在同一过桥轮连出第二次的机会）。
- 因此，在我方打完所有 `spare` 明大与 `covered` 过桥轮、准备打出 `last` 清空手牌之前，任一对手 $j$（初始剩余 $c_j \ge 1$ 张）在整条过桥链中累计可能出掉的张数，必为 $S$ 的某个子集之和 $\sum_{i \in I} s_i$（$I \subseteq \{1, \dots, m\}$）。
- 记 $S$ 的**全部非空子集和集合**为 $\text{Reachable}(S) = \left\{ \sum_{i \in I} s_i \;\middle|\; \emptyset \neq I \subseteq \{1, \dots, m\} \right\}$（因 $\sum s_i \le 13$，可用一个 14 位整数位掩码或 `Set` 在 $O(m)$ 时间内精确算出）：
  - 特例 1（单张连垫 $k$ 手，$S = [1, \dots, 1]$）：$\text{Reachable}(S) = \{1, 2, \dots, k\}$。只要任一对手 $c_j \le k$（如垫 1 手单张有人剩 1 张、连垫 2 手单张有人剩 1 或 2 张），即判定**不安全**！
  - 特例 2（同张数 $s$ 连垫 $k$ 手，$S = [s, \dots, s]$）：$\text{Reachable}(S) = \{s, 2s, \dots, ks\}$，等价于存在对手满足 $c_j \bmod s === 0$ 且 $1 \le c_j / s \le k$（如垫 1 手非明大 `对7` 时有人剩 2 张，即判定**不安全**；若对手分别剩 `[1, 8, 8]` 张，1 张对手接不起对子，8 张对手接一次剩 6 张，均不在 $\{2\}$ 中，判定**安全**！）。
  - 特例 3（多组混合张数，如 $S = [2, 1]$，即垫 1 手对子 + 1 手单张）：$\text{Reachable}([2, 1]) = \{1, 2, 3\}$，连剩 3 张牌（可能握“一对 + 一单”分两轮接完）的对手也会被一并拦截！

**硬性规则**：
1. **候选级内聚过滤**：必须在 `controlLine` 遍历每个 `(pieces, last)` 候选方案**内部**执行校验：若 `oppCounts.some(c => reachable.has(c))` 为真，则直接跳过该 `(pieces, last)` 候选！（这样当某手牌如 `♠2 ♥2 ♦3 + 对7` 面对 2 张对手时，3 手拆法 `[对2, 对7, ♦3]` 因 $S=[2]$ 撞上 `2` 被拒后，算法能自动选中安全的 4 手拆法 `[♠2, ♥2, ♦3, 对7]`，其 $S=[1]$ 不撞 `2`，先打 `♠2` → `♦3` → `♥2` → `对7` 依然稳赢！）
2. **首出与跟牌统一校验**：在 `controlMove` 的跟牌分支（`lead !== null`）中，当我方尝试用明大 `play`（`boss(play) === true`）压牌抢回控制权时，对手本轮无法再反压 `play`，下一拍各对手剩余张数仍为 `opponentCounts(view)`，因此对 `rest` 调用 `findControlLine(rest, boss, oppCounts)` 必须同样传入 `oppCounts` 校验防截胡。
3. **`decideEndgame` 回退衔接修复（极易踩坑）**：
   - 当对手剩 2 张（如 `counts = [6, 2, 8, 8]`，我方持 `♠2 ♥2 ♦3 ♣4 + 对7`）且 `controlMove` 正确拒绝假必胜后，流程进入 `endgamePlan`（`mode = 'block'`, `left = 2`）→ `decideEndgame`。
   - 现有 `decideEndgame` 第 427 行 `pieces.filter(item => (left === 1 ? item.combo.size > 1 : item.combo.size !== 2))` 会把**明大 `对 2 (♠2 ♥2)`** 也当作普通对子过滤掉，导致只在剩余散单张 `[♦3, ♣4]` 里挑出 `♣4` 照样送牌！
   - **修复要求**：
     - 当 `left === 1` 时，**严格保持现有 `item.combo.size > 1` 行为不变**（有对子/多张牌时绝不出单张，已被 `server/test/big-two-bot.test.js` 第 280 行锁定）；
     - 当 `left === 2` 时，过滤非明大对子但**保留明大对子**（如 `item.combo.size !== 2 || boss(item)`，其中 `boss = bossChecker(view, level)`），使 `对 2 (♠2 ♥2)`（2 张对手绝对要不起且能一次走 2 张）优先打出，绝不隐藏手里的 `2` 而误出小单张 `♣4`/`♦3`！

---

### 3.2 Bug 2：拆牌变体不吞 `2`/控牌进五张（`normal` + `hard`）

#### 3.2.1 问题根因
现有 `planHand(cards)` 以 `plan.length + lowSingles * 0.3` 最小化手数，会无条件把 `2` 或顶牌并入五张牌型（如 `♠2 ♥2 + 777` 拼成 `葫芦 7`、`♠2 + 4 张黑桃` 拼成 `同花 ♠2` 并拆碎原本的 `葫芦 8`、`222 + 对7` 拼成 `葫芦 2`）；而 `pieceVariants(cards)` 只对 `planHand(cards)` 这唯一一份拆法里的对子/三条拆单张，完全不尝试“不把控牌吞进五张”的拆法。

#### 3.2.2 候选拆法生成与防爆炸规范
构造必胜链搜索专用的拆法生成器（如 `winningPieceVariants(cards, boss)`，`planHand` 本身用于常规估值可保持不变以免影响中盘普通出牌风格）：

1. **多源种子拆法（Seed Plans）**：
   - **种子 A（默认五张拆法）**：`planHand(cards)`（保留同花顺、`A2345`/`23456` 或五张本身作为 `last` 尾手的最优五张组合）。
   - **种子 B（零五张纯点数分组）**：`restGroups(cards)`（完全不拼任何五张牌型，直接解决 `♠2 ♥2 ♦3 ♣4 + 777`、`♠2 ♥2 ♣2 ♦3 ♣4 + 对7` 等把 `2` 吞入葫芦的漏认）。
   - **种子 C（保护控牌后再拼五张）**：
     - 定义控牌集合 `controlCards`：包含手牌中所有点数为 `2`（`RANK_TWO`）的牌，以及单张本身已满足 `boss`（或点数与单张明大相同、或 `hard` 模式下单张外场至多只有 1 张更大牌）的大牌；
     - 若 `controlCards.length > 0` 且小于手牌总数，令 `nonControl = cards.filter(c => !controlCards.includes(c))`，构造 `[...planHand(nonControl), ...restGroups(controlCards)]`！（直接解决 `♠2 ♥2 ♣2 + ♠4 ♠6 + ♠8 ♥8 ♣8 + ♠J ♥J` 中 `♠2` 被吞进黑桃同花而拆散 `葫芦 8` 尾手的问题：保护 `222` 后，`nonControl` 自动拼出 `葫芦 8 + ♠4 + ♠6`！）
     - 若点数为 `2` 的牌与更低点数的控牌同时存在（如 `hard` 下 `2` 与 `A`），可分别对“仅保护 `2`”和“保护全部 `controlCards`”各生成一份种子。
   - **种子 D（单五张 + 其余纯分组）**：对 `fiveCandidates(cards)` 中的每个五张候选 `five`，构造 `[five, ...restGroups(remaining)]`（解决双五张贪心中只需保留其中一个五张作尾手、释放另一个五张里的控牌的场景）。

2. **多张组拆单扩展与策略边界**：
   - 对每份种子拆法中的对子/三条（`size === 2 || size === 3`），沿用现有 `splitSingles` 方式生成：原样保留、拆开某一组为单张、拆开全部包含控牌/高牌的组为单张。
   - **重要约定**：三条拆解只拆为单张（`3 → 1 + 1 + 1`），**不要**将三条拆为 `对子 + 单张`（`3 → 2 + 1`），以保持 `normal` 档静态控制链与 `hard` 档动态单张兑子（如 `♠2 ♣2 ♦2 ♦3 + 对7`）的清晰边界一致。
   - **优化剪枝**：不含任何控牌/潜在明大单张的普通中小对子/三条（如 `对 7`、`三条 7`）拆成散单张只会增加非明大败手数、不可能凭空产生新明大，因此只需对满足“自身或拆单后可能成为明大 / 动态逼顶牌（如点数 `>= K` 或属于 `controlCards`）”的对子/三条做 `splitSingles` 展开。

3. **去重与硬上限**：
   - 使用规范化签名 `pieces.map(p => keyOf(p.cards)).sort().join('|')` 对所有变体去重；
   - 设置硬上限 `MAX_PIECE_VARIANTS = 48`（种子 A/B/C 优先入列，种子 D 按顺序补充直至上限），确保 13 张满手下变体数恒定受控、零组合爆炸。

4. **出牌选择约定保持兼容**：
   - 找到静态必胜链 `line` 后，首出选择继续沿用现有 `controlMove` 约定：有 `line.spare`（闲置明大）时**优先先空打闲置明大**（大张数优先、同张数大牌优先）；无闲置明大时从 `line.covered` 中按**从大到小**先走过桥牌，把 `line.last` 留到最后，理由文案继续包含 `倒推`（`hard` 为 `记牌倒推`）。

---

### 3.3 Bug 3：动态“逼顶兑子晋升”必胜链（仅 `hard` 开启）

#### 3.3.1 动态单张逼顶兑子模型
仅当 `level === 'hard'` 时启用（**静态必胜链优先**：若静态 `findControlLine` 已找到合法必胜链，直接走静态必胜链；仅当静态未命中时搜索动态兑子必胜链）。

设当前未见牌集合为 `unseen = unseenCards(view)`，对手剩余张数数组为 `oppCounts = opponentCounts(view)`。

对候选拆法 `pieces`（来自 3.2 节的变体生成器）：
1. 提取 `pieces` 中所有单张块（`combo.size === 1`），按牌号从大到小排序为 $x_1 > x_2 > \dots > x_r$。
2. 统计其中的静态单张明大个数 $b \ge 0$（即满足 `unseen` 中不存在 `u > x_i` 的前 $b$ 张单牌 $x_1, \dots, x_b$）。
3. **动态逼顶触发条件**：
   - 我方至少持有 **1 张静态单张明大**（$b \ge 1$，取其中最小的一张静态明大 $x_b$ 作反压兜底牌，保留更大的静态明大）；
   - 在静态明大下方，我方至少还持有 **2 张单牌** $y_1 = x_{b+1}$ 与 $y_2 = x_{b+2}$（$y_2 < y_1 < x_b$）；
   - 检查 `unseen` 中严格大于逼顶牌 $y_2$ 的牌集合 $U_{>y_2} = \{ u \in \text{unseen} : u > y_2 \}$：
     - 若 **$|U_{>y_2}| === 1$**（场外**恰好只有唯一 1 张**单牌 $u^*$ 能压过 $y_2$！注意因 $y_1$ 不是静态明大且 $y_1 < x_b$，必有 $y_2 < y_1 < u^* < x_b$）：
     - **逼顶兑子推演**：我方首出逼顶牌 $y_2$（例如场外剩 `♥2(50)` 时我方持 `♠2(51) ♣2(49) ♦2(48)`，出 $y_2 = \text{♦2}$；或 4 张 `2` 已出、场外剩 `♥A(46)` 时我方持 `♠A(47) ♣A(45) ♦A(44)`，出 $y_2 = \text{♦A}$；或 `♦2` 已出、场外剩 `♥2(50)` 时我方持 `♠2(51) ♣2(49) ♠A(47)`，出 $y_2 = \text{♠A}$）：
       - **分支 B（对手打出唯一大牌 $u^*$ 压制）**：轮转回我方时，我方用静态明大 $x_b$ 立即反压回手！此时场外唯一障碍 $u^*$ 已被消灭，$y_1$（以及手牌中所有大于新场外最大单张的单牌）**动态晋升为静态单张明大**！
       - **分支 A（三家对手全部 `pass` 隐忍不压）**：我方白走掉一手 $y_2$ 并保持首出权！后续我方先走受保护的小单（如 `♦3`）：若对手仍全 `pass` 则继续逼打 $y_1$；若对手用 $u^*$ 压小单则我方用 $x_b$ 收回、$y_1$ 晋升明大；若对手先用次级牌（如 `♠A`）压小单，我方跟牌打 $y_1$（`♣2`），对手若再用 $u^*$（`♥2`）反压，同轮再次轮到我方时用 $x_b$（`♠2`）一锤定音收回牌权，最后打 `last` 获胜！
4. **晋升后余牌验证与递归上限**：
   - 构造兑子后的剩余块 `piecesAfter`（从 `pieces` 中移除逼顶牌 $y_2$ 与兜底牌 $x_b$）及兑子后的未见牌 `unseenAfter = unseen.filter(u => u !== u^*)`；
   - 在 `(piecesAfter, unseenAfter)` 上检验是否存在静态必胜链 `lineAfter`（或允许最多 `MAX_DYNAMIC_TRADES = 2` 层的级联单张兑子，每层消耗一对 `{y_2, x_b}` 并消去对应唯一障碍 $u^*$，将 `1` 追加进过桥张数列表 `priorBridgeSizes`）。
5. **动态兑子的防截胡安全约束（极其关键）**：
   - 逼顶打出的那手 $y_2$ 本身**不是明大**（场外那张 $u^*$ 可以压它）！如果某位对手恰好报单（剩 1 张，可能正好握着 $u^*$ 直接压死终局！），或者某位对手剩 2 张（可能握着 `$u^*$ + 另一张大单`，先压 $y_2$ 剩 1 张、再压后续过桥单张 `♦3` 剩 0 张直接跑完！），则**绝不是必胜**！
   - 因此，动态必胜链的完整非明大过桥张数列表必须包含逼顶牌自身的张数 `1`：
     $$S_{\text{total}} = [\underbrace{1, \dots}_{\text{各层逼顶牌}}, \dots \text{lineAfter.covered 的张数}]$$
   - 必须使用 3.1.2 节**完全相同的子集和检验**：若 `oppCounts.some(c => reachableSums(S_total).has(c))` 为真，**严禁判为动态必胜**！

#### 3.3.2 跟牌回合（`lead !== null`）的连贯性保障
动态必胜链跨越多拍交互，`decide(view, 'hard')` 无跨请求私有状态，每一拍都必须仅凭当前 `view` 连贯走完：

1. **对手已打出 $u^*$（如 `♥2`）压我方逼顶牌后的跟牌回合**：
   - 此时 $u^*$ 已经出现在 `view.hand.lead` 与 `view.hand.history` 中，`unseenCards(view)` **已不再包含 $u^*$**！
   - `controlMove` 的静态跟牌分支检查 `play = [♠2]`（`boss([♠2]) === true`），剩余手牌 `rest`（如 `♣2 ♦3 + 对7`）中 `♣2` 已是静态单张明大，`findControlLine(rest, boss, oppCounts)` 直接命中静态必胜链，自动果断打出 `♠2` 反压回手！
2. **对手用其他牌领出，我方用静态明大抢回牌权后进入动态必胜链**：
   - 在 `hard` 模式的跟牌分支中，若 `boss(play) === true` 且静态 `findControlLine(rest, ...)` 未命中，继续检查 `rest` 是否存在满足 `oppCounts` 防截胡约束的动态必胜链；若存在，同样用 `play` 压住抢回出牌权。
3. **对手首轮隐忍不压逼顶牌（分支 A），次轮我方垫小单被过渡牌（如 `♠A`）压住时的跟牌回合**：
   - 此时 `lead` 为单张（如 `♠A`），$u^*$（`♥2`）仍在 `unseen` 中，我方手牌形如 `♠2 ♣2 + 对7`（或多带其他已有明大保护的牌）。
   - 若贸然交出 `♠2`，余牌 `♣2 + 对7` 面对场外 `♥2` 将失去必胜；若因 `minOpp > 6` 等条件误 `pass` 也会丢掉牌权！
   - **跟牌逼顶规则（`hard` 专属，单张跟牌）**：当静态明大跟牌未直接形成必胜时，按从小到大检查能压过 `lead` 的非明大单张 `play`（如 `♣2`）：若 `unseen` 中严格大于 `play.cards[0]` 的牌**恰好只有 1 张** $u^*$（`♥2`），且 `rest`（扣除 `play` 后）中仍握有静态单张明大 $x_{\text{top}} > u^*$（`♠2`），使得从 `rest` 再扣除 `x_top`、从 `unseen` 扣除 $u^*$ 后的 `(restAfter, unseenAfter)` 拥有合法必胜链（或只剩唯一一手 `last`），且总过桥张数 `[1, ...coveredAfterSizes]` 对当前 `oppCounts` 满足子集和防截胡约束，则果断跟出 `play`（`♣2`）！

#### 3.3.3 关于对子/五张动态兑子的边界说明
- 本次必选验收聚焦**单张动态逼顶兑子晋升**（实战最高频、全序关系最清晰）。
- 若实现方希望顺带自然支持对子（$s = 2$）的一步逼顶兑子，必须严格校验：`unseen` 中所有能组成大于逼顶对 $Q_2$ 的对子的牌，**只能来自唯一一个点数 $R^*$ 且该点数在 `unseen` 中不超过 3 张**（若 4 张都在外面可组两对，兑不干净！），同时将 `2` 计入 $S_{\text{total}}$ 做子集和防截胡校验；若不扩展对子动态兑子亦完全符合规范。五张牌型因外场牌型组合空间大，不做动态兑子以免误判或耗时上升。

---

### 3.4 首把 `required_card === 0`（`♦3`）约束
- 当 `view.hand.required_card !== null && view.hand.required_card !== undefined` 时，游戏规则强制要求本手出牌必须包含 `required_card`（`0`，即 `♦3`）。
- 无论是否启用首把必胜链检测：
  - 若保持现有 `decide()` 在 `required_card !== null && required_card !== undefined` 时跳过 `controlMove`、交由 `decideLead` 出包含 `♦3` 的组合，完全合法；
  - 若在 `controlMove` 中支持 `required_card`，则**必须强制校验返回动作 `cards.includes(required_card)`**（例如仅当必胜链选出的首手 `choice` 恰好包含 `required_card`，或将包含 `required_card` 的某个 `covered` 块提前至第一手打出仍合法安全时才返回，否则返回 `null` 回退 `decideLead`）。绝不允许在 `required_card === 0` 时打出不含 `♦3` 的闲置明大（如 `♠2 + ♦3 ♣3 ♥3` 在 `required_card === 0` 时绝不能先出 `♠2`）。

---

### 3.5 搜索复杂度、性能上限与胜率基准要求
- **复杂度上限**：
  - 单次拆牌去重变体数 `MAX_PIECE_VARIANTS <= 48`；
  - 动态单张兑子最大级联深度 `MAX_DYNAMIC_TRADES <= 2`；
  - 跟牌候选裁剪保持 `MAX_FOLLOW_CANDIDATES = 60`（动态跟牌仅检查单张且 `unseen` 大于它的牌数为 1 的最多 1~2 个候选）。
- **耗时红线**：
  - Node 20 容器内 13 张满手复杂牌型（含多张 2、同花、葫芦、顺子、三条）在 `hard` 模式下单次 `decide()` **平均耗时 `< 5ms`**（目标 `< 1ms`~`2ms`）、**单次峰值 `< 50ms`**，无卡顿、无内存暴涨。
- **对局基准自检（实现阶段由 Neon high 执行并写入 `EXECUTION.md`）**：
  - 跑不少于 200 把固定随机种子的四家电脑完整对局（如 `['easy', 'normal', 'hard', 'normal']` 与四家全 `hard`）：
    1. 100% 动作通过 `resolvePlay` 合法性校验，0 死循环，0 抛错；
    2. 对比修复前后 `hard` 与 `normal` 的胜率及平均单步耗时，确认无胜率退化。

---

## 4. 实施计划（分阶段）

1. **阶段一（当前阶段，Neon xhigh）**：
   - 基于干净 `master` 建立独立 worktree `/root/.gemini/antigravity/worktrees/Activities/big-two-winning-line` 与分支 `feat/big-two-winning-line`；
   - 编写本计划文档 `future/big-two-winning-line/plan/PLAN.md`；
   - 编写独立黑盒验收测试 `server/test/big-two-winning-line-acceptance.test.js`（只调公开接口，不耦合私有函数名），在未修改 `server/big-two-bot.js` 的基线上于 Node 20 容器实测确认 Bug 1 / Bug 2 / Bug 3 核心新用例全部精准复现红灯（FAIL），基线回归/隐私/`required_card`/性能用例全绿（PASS），并提交到 `feat/big-two-winning-line`。
2. **阶段二（实现阶段，Neon high）**：
   - 在同一 worktree `/root/.gemini/antigravity/worktrees/Activities/big-two-winning-line` 按本 `PLAN.md` 修改 `server/big-two-bot.js`（及必要的单元测试补充到 `server/test/big-two-bot.test.js`，**严禁为通过测试而修改 `server/test/big-two-winning-line-acceptance.test.js`**；若认为验收测试有误须先汇报协调者/主导方核对）；
   - 创建并维护 `execution/big-two-winning-line/EXECUTION.md`，记录实现要点、全量测试输出与 200+ 把对局胜率/耗时基准结果。
3. **阶段三（独立 Review 与合并阶段，Neon xhigh）**：
   - 逐行 Review `server/big-two-bot.js` 改动，核查零偷牌隐私、子集和防截胡、变体上限、动态兑子连贯性与 `decideEndgame` 衔接；
   - 在 Node 20 容器运行 `big-two-winning-line-acceptance.test.js` 及全量后端测试套件；
   - 按主人授权边界完成本地 `master` 合并与校验（绝不 `git push`、不触碰生产）。

---

## 5. 验收标准（Acceptance Criteria）

验收以 `server/test/big-two-winning-line-acceptance.test.js` 与既有测试全部通过为准：

- [x] **AC-A1（Bug 1 对手报单防截胡）**：持 `♠2 ♥2 ♦3 ♣4 + 对7` 且任一对手剩 1 张时，`normal`、`hard` 及 `hintsFor` 首条建议均不出非明大单张 `♦3` 或 `♣4`。
- [x] **AC-A2（Bug 1 对手剩 2 张防连垫单张截胡）**：持 `♠2 ♥2 ♦3 ♣4 + 对7` 且任一对手剩 2 张时，`normal`、`hard` 及 `hintsFor` 首条建议均不出 `♦3` 或 `♣4`。
- [x] **AC-A3（Bug 1 对手剩 2 张防非明大对子喂牌）**：持 `♠2 ♥2 ♦3 + 对7` 或 `♠2 ♥2 ♣2 ♦3 ♣4 + 对7` 且任一对手剩 2 张时，`normal`、`hard` 及 `hintsFor` 首条建议均不喂出非明大 `对7`（也不连垫非明大单张被 2 张对手截胡）。
- [x] **AC-A4（Bug 1 安全张数正向回归）**：所有对手剩余张数充足（均 `>= 4` 张）时，`♠2 ♥2 ♦3 ♣4 + 对7` 在 `normal` 和 `hard` 下继续识别必胜链（先垫小单张过桥，不浪费先打 `2`），并在对抗模拟中获胜。
- [x] **AC-A5（Bug 1 纯明大不受张数限制）**：持 `♠2 ♥2 + 对7`（无非明大过桥牌需垫）且对手剩 1 张时，`normal` 和 `hard` 直接先打明大再出 `对7` 必胜。
- [x] **AC-B1（Bug 2 尾手三条不吞 `2` 进葫芦）**：持 `♠2 ♥2 ♦3 ♣4 + 777`（首出）及 `♠2 ♥2 ♣2 ♦8 ♣9 ♦10 + 777`（首出 + 被 `♠A` 压后跟牌）且对手张数 `>= 4` 时，`normal`、`hard` 及 `hintsFor` 均识别必胜链并在对抗模拟中 100% 获胜。
- [x] **AC-B2（Bug 2 四张同花色不吞 `♠2` 拆尾手）**：持 `♠2 ♥2 ♣2 + ♠4 ♠6 + ♠8 ♥8 ♣8 + ♠J ♥J`（对手张数 `>= 4`）时，`normal`、`hard` 及 `hintsFor` 不把 `♠2` 吞入黑桃同花拆散 `葫芦 8`，首手先走单张控牌必胜链并在对抗模拟中 100% 获胜。
- [x] **AC-B3（Bug 2 `222 + 对7` 不吞进 `葫芦 2`）**：持 `♠2 ♥2 ♣2 + ♦3 ♣4 + 对7`（对手张数 `>= 4`）时，`normal`、`hard` 及 `hintsFor` 识别 3 张单 `2` 控牌必胜链（先空打闲置明大 `♠2`）并在对抗模拟中 100% 获胜。
- [x] **AC-C1（Bug 3 经典单张逼顶兑子晋升全链）**：场外剩 `♥2`、我方持 `♠2 ♣2 ♦2 ♦3 + 对7`（对手张数 `>= 4`）时，`hard` 首出逼顶牌 `♦2` 或 `♣2`；无论对手用 `♥2` 压（我方用 `♠2` 反压回手，`♣2`/`♦2` 晋升明大走 `♦3 → 晋升2 → 对7`）还是隐忍 `pass`，端到端对抗模拟均 100% 获胜。
- [x] **AC-C2（Bug 3 非 `2` 顶牌与跨点数单张兑子晋升）**：① 4 张 `2` 已出、场外仅剩 `♥A`、持 `♠A ♣A ♦A ♦3 + 对7`；② `♦2` 已出、场外仅剩 `♥2` 大于 `♠A`、持 `♠2 ♣2 ♠A ♦3 + 对7`（对手张数均 `>= 4`）——`hard` 模式均首出逼顶牌并在端到端模拟中 100% 获胜。
- [x] **AC-C3（Bug 3 反向防假兑子）**：同手牌 `♠2 ♣2 ♦2 ♦3 + 对7` 但对手剩 1 张或 2 张时，`hard` 绝不误走逼顶出 `♦2`/`♣2`；场外存在 2 张更大单牌或我方兑子牌不足（如 `♠2 ♣2 ♦3 + 777`、`♠2 ♥A ♣A ♦3 + 对7` 面对场外 `♥2 + ♠A`）时，`hard` 绝不误判动态必胜去喂次大单张。
- [x] **AC-C4（Bug 3 档位隔离）**：`normal` 与 `easy` 在 C1 / C2 局面下均不启用动态逼顶兑子晋升。
- [x] **AC-D1（零偷牌隐私不变性）**：固定本人手牌、历史与各家 `card_count`，将对手暗牌（含场外唯一威胁牌 `♥2` 的归属座位）随机重排，三档 `decide(view, level)` 输出 100% 一致。
- [x] **AC-D2（首把 `required_card === 0` 必含 `♦3`）**：`required_card: 0` 时（含 `♠2 + ♦3 ♣3 ♥3` 等含闲置明大但尾手绑着 `♦3` 的手牌），三档首出必包含 `0`（`♦3`）且通过 `resolvePlay`。
- [x] **AC-D3（满手性能与全量回归）**：13 张满手复杂牌型 `hard` 模式批量决策平均 `< 5ms`、单次 `< 50ms`；既有 `big-two-bot.test.js`、`big-two-cards.test.js`、`big-two-online.test.js`、`big-two-online-api.test.js` 全部通过。

---

## 6. 风险与阻塞

- **风险 1：`decideEndgame` 在 `left === 2` 时掩盖明大对子**：已在 3.1.2 节明确指出修复方案，验收用例 AC-A2 直接锁定。
- **风险 2：13 张满手拆牌变体过多拖慢轮询响应**：已在 3.2.2 节限制仅对含控牌/高牌的多张组做 `splitSingles` 并设 `MAX_PIECE_VARIANTS = 48` 硬上限，验收用例 AC-D3 直接锁定耗时。
- **风险 3：对手对逼顶牌隐忍 `pass` 导致次轮断链**：已在 3.3.2 节补齐跟牌逼顶规则，并在 AC-C1 中同时测试“对手出 `♥2` 反压”与“对手隐忍 `pass`”两条完整对抗分支。
- **当前阻塞**：无。
