# 执行记录：锄大D必胜状态（倒推收尾）3 项盲区修复

状态：已完成阶段三第 2 轮独立复审验收并合入本地 master（最后更新 2026-12-13）；无数据库 migration，无前端 UI/文案变更
分支：`feat/big-two-winning-line`（worktree：`/root/.gemini/antigravity/worktrees/Activities/big-two-winning-line`，基线 `master` `2667b0e`，阶段一提交 `bab3382`）
计划：`future/big-two-winning-line/plan/PLAN.md`

---

## 1. 改动设计与 3 项修复核心逻辑

所有改动严格限制在服务端电脑策略 `server/big-two-bot.js`（真人出牌提示 `hintsFor` 通过调用 `bot.decide(view, 'normal')` 自动同步受益），唯一输入始终是 `engine.buildSeatView(state, viewerSeat)` 返回的裁剪视图，严格遵守零偷牌隐私边界与最坏情况对抗假设。

### 1.1 Bug 1：防截胡张数约束与残局衔接（`normal` 含 `hintsFor` + `hard`）

- **区分纯明大连出与过桥链**：在 `controlLine(pieces, boss, oppCounts, priorBridgeSizes)` 中，当 `covered.length === 0`（无非明大过桥牌，仅空打闲置明大 `spare` 后出最后一手 `last`）时不受对手剩余张数限制（如对手报单剩 1 张时，持 `♠2 ♥2 + 对7` 仍可先打明大再出 `对7` 必胜）。
- **位掩码子集和（Subset-Sum）防截胡校验**：通过 `bridgeReachableMask` 与 `isBridgeSafe` 以 14 位整数位运算在 $O(m)$ 时间内精确计算全部非明大过桥牌张数多重集 $S = [s_1, \dots, s_m]$ 的非空子集和集合 $\text{Reachable}(S)$：
  - 在 `controlLine` 遍历每个 `(pieces, last)` 候选内部执行内聚过滤：一旦任一对手剩余张数 $c_j \in \text{Reachable}(S)$（包含单张连垫撞 `1..k`、非明大对子过桥撞 `2`、混合过桥如 `[2, 1]` 撞 `{1, 2, 3}`），立即跳过该候选，从而既拦截假必胜送牌，又允许自动切换至更安全的拆法（如 `♠2 ♥2 ♦3 + 对7` 面对 2 张对手时跳过 `S=[2]` 的 3 手拆法，自动选中 `S=[1]` 的 4 手单 2 拆法稳赢）。
  - 跟牌分支（`lead !== null`）在尝试用明大抢回牌权时，对余牌 `rest` 调用 `findControlLine(rest, boss, oppCounts, unseen)` 同步执行 `oppCounts` 校验。
- **`decideEndgame` 剩 2 张对手回退衔接**：在 `decideEndgame` 首出 `block` 分支中，`left === 1` 保持 `item.combo.size > 1` 不变；`left === 2` 改为 `item.combo.size !== 2 || boss(item)` 并按 `(boss(b) ? 1 : 0) - (boss(a) ? 1 : 0)` 优先排序明大，避免在拒绝假必胜回退后把明大 `对 2 (♠2 ♥2)` 误过滤掉而改出散小单送牌。

### 1.2 Bug 2：拆牌变体保护 `2` 与控牌不被五张吞没（`normal` 含 `hintsFor` + `hard`）

- 保持常规中盘估值函数 `planHand(cards)` 不变，新增必胜链搜索专用的 `detectControlCards` 与 `winningPieceVariants(cards, boss, unseen)`：
  - **多源种子拆法**：汇总种子 A（`planHand(cards)` 默认五张拆法）、种子 B（`restGroups(cards)` 零五张纯点数分组）、种子 C1（抽离全部 `2` 后对余牌 `planHand` 再拼回 `restGroups(twos)`）、种子 C2（抽离全部控牌——含非 `2` 静态单张明大及同点数牌、`hard` 下场外至多 2 张更大牌的高牌——后对余牌 `planHand`）、种子 D（单五张候选 + 其余纯点数分组）。
  - **受控拆单与策略边界**：仅对 `size === 2 || size === 3` 的多张组做 `splitSingles` 整组拆单（`2 → 1+1`、`3 → 1+1+1`，绝不把三条拆成 `2+1`）；优先枚举控牌多张组的拆单子集，并在拥有至少 2 张控牌时允许尝试拆开单个普通对子/三条由富余单张明大覆盖。
  - **规范化签名去重与硬上限**：按 `variantSignature` 去重，硬上限 `MAX_PIECE_VARIANTS = 48`，杜绝组合爆炸。

### 1.3 Bug 3：动态“逼顶兑子晋升”必胜链（仅 `hard` 开启，含第 2 轮 Minimax 隐忍闭环修订）

- **静态优先与档位隔离**：仅在 `level === 'hard'` 且静态 `findControlLine` 未命中时启用，`easy` 与 `normal`（含 `hintsFor`）完全不触发。
- **第 2 轮修订根因**：第 1 轮实现在首出/跟牌逼顶时仅验证了对手打出 `topBlocker` 的兑子分支，未验证三家对手全部隐忍 `pass` 后的分支；且当对手首轮隐忍 `pass` 后，次轮手里剩 `{cover, y1, lowSingle, tail}` 时因缺乏“受 `{y1, cover}` 连环保护的低单先手”识别，`controlMove` 断链跌回 `decideLead`，导致五张尾手（如 `葫芦 7`）、高过桥单张（如 `♦10 > 对 7`）、`minOpp === 3`、两级级联隐忍及跟牌逼顶被 `pass` 5 类局面误送尾手或白扔唯一顶牌落败。
- **完备 Minimax 双模式动态模型（`dynamicControlLine`，`MAX_DYNAMIC_TRADES = 2`，`MAX_DYNAMIC_DEPTH = 4`）**：
  1. **模式 1 — 直接逼顶兑子（`|I| = 0`，场外无介于 `bait` 与 `y1` 之间的中间单牌）**：
     - 首出最小满足 `secondUnseen <= bait` 的逼顶牌 `bait`；
     - **强制双分支 Minimax 校验**：不仅要求兑子分支 `(pieces \ {bait, cover}, unseen \ {topBlocker}, [...priorBridgeSizes, 1])` 必胜，同时要求三家隐忍 `pass` 分支 `(pieces \ {bait}, unseen, priorBridgeSizes)` 必胜（`pieces` 严格递减，零死循环）。
  2. **模式 2 — 受 `{y1, cover}` 连环保护的低单先手（`|I| >= 1`，Protected Low-Single Lead）**：
     - 当 `uniqueHigherUnseen(unseen, y1) === topBlocker` 且存在静态顶单 `cover > topBlocker > y1` 与低单 `lowBait < y1` 时，先出 `lowBait`（若场外仅唯一中间单牌 `midBlocker` 且交易预算充足则同步跟踪 `midBlocker` 消除，否则按任意无害中间单牌最坏情况推演）；
     - **强制四分支 Minimax 校验**：同时要求（c2）对手压中间单牌 → 我方跟 `y1` → 对手出 `topBlocker` 反压 → 我方 `cover` 收回（过桥追加 `[1, 1]`，严格拦截剩 1~2 张对手，放行 `>= 3` 张对手）、（c1）对手压中间单牌 → 我方跟 `y1` → 三家全 `pass`（过桥追加 `[1]`）、（b）对手直接出 `topBlocker` 压 `lowBait` → 我方 `cover` 收回（过桥追加 `[1]`）、（a）三家对 `lowBait` 全 `pass`（过桥不变）**全部 4 条对抗分支均必胜**。
- **跟牌逼顶回合（`controlMove` 单张跟牌）Minimax 隐忍闭环**：
  - 跟出非明大单张 `play` 逼 `blocker` 时，不仅校验兑子分支 `(rest \ {topCard}, unseen \ {blocker}, [1])` 必胜，同时强制校验三家对 `play` 隐忍 `pass` 后我方下轮持 `rest` 在原 `unseen` 下首出亦能通过 `findControlLine` 或 `findDynamicControlLine` 必胜（彻底拦截如场外同时有 `♥2 + ♦2` 可组 `对 2` 时误以为拆 `♥2` 能喂大 `对 A` 的假跟牌逼顶，同时完美支持 3 张对手出中间单牌 `z` 剩 2 张后由 `y1` 跟牌逼顶、`cover` 兜底收尾）。

### 1.4 通用边界与满手耗时优化

- **首把 `required_card === 0`（`♦3`）保护**：`decide()` 与导出的 `controlMove()` 均显式用 `required_card !== null && required_card !== undefined` 判空保护，绝不因 `0` 为 falsy 漏判或先空打不含 `♦3` 的闲置明大。
- **满手性能优化**：
  1. `decide()` 首出时直接用 `resolvePlay(hand, ...)` $O(1)$ 判断是否一手出完，省去首出回合对 13 张手牌无谓枚举 $\binom{13}{5} = 1287$ 个五张子集；
  2. `controlMove` 在同一回合内复用 `boss` 闭包与 `variants`，避免在 48 个变体中重复计算 `strongestBySize(unseen)`；
  3. `controlLine` 增加 `bosses.length < losers.length - 1` $O(1)$ 快速剪枝，`fiveCandidates` 增加 `cards.length < 5` 快速短路，`endgamePlan` 在 `finisher.card_count > 3` 时提前返回避免冗余 `planHand`。

---

## 2. 涉及文件清单

- `server/big-two-bot.js`：实现上述 3 项必胜盲区修复、第 2 轮 Minimax 隐忍分支校验与受保护低单先手闭环，以及满手耗时优化。
- `server/test/big-two-bot.test.js`：共新增 8 项回归单测（`16 → 24` 项），含第 1 轮 3 项边界单测 + 第 2 轮 **5 组隐忍 `pass` 反例端到端多分支对抗回归测试**（覆盖直接压顶、首轮/多轮隐忍 `pass`、中间单牌 `z` 阻击、3 张全单对手出中间牌剩 2 张跟逼闭环、五异点数纯两级单张级联兑子，以及假跟牌逼顶 Minimax 反向拦截）。
- `execution/big-two-winning-line/EXECUTION.md`：本执行记录文档。

红线核对：
- `server/test/big-two-winning-line-acceptance.test.js`：**零修改**（`git diff bab3382 -- server/test/big-two-winning-line-acceptance.test.js` 为空）。
- 前端代码、数据库 `schema.sql` 与 `migrations/`、`/root/code/Activities` 主工作区：**零触碰**。

---

## 3. Node 20 容器测试结果

运行环境：Docker 镜像 `activities-dev-server:latest`（Node `v20.19.6`，只读挂载 worktree `/workspace:ro` 以确保包括 `guandan-client-parity.test.js` 在内的前后端一致性测试完整运行且无文件残留）。

1. **语法检查**：`node -c server/big-two-bot.js` 通过（退出码 0）。
2. **独立黑盒验收测试**（`node --test test/big-two-winning-line-acceptance.test.js`）：
   - 修复前红灯基线（`bab3382`）：`7 pass / 8 fail`（组 A-1/A-2/A-3、组 B-1/B-2/B-3、组 C-1/C-2 共 8 项精准复现红灯）。
   - 第 2 轮修订后实测：**`15 / 15 pass, 0 fail`**（组 D-3 13 张满手 100 次决策总耗时 `257.3ms`，仍远快于基线 `407.7ms`）。
3. **锄大D电脑单测与 5 组隐忍对抗回归**（`node --test test/big-two-bot.test.js`）：**`24 / 24 pass, 0 fail`**，其中 5 组 Review 隐忍反例全部分支实跑结果：
   - 反例 1（`♠2 ♣2 ♦2 ♦3 + 葫芦7`）：压顶 / 首轮隐忍+出中间单牌 `♦5` / 首轮隐忍+直压 `♥2` / 全程 `pass` 四路径均清空手牌获胜；
   - 反例 2（`♠2 ♠A ♠K ♦10 + 对7`）：压顶 / 首轮隐忍+次轮出 `♦10` 被 `♠Q` 压后跟逼 `♠A` / 全程 `pass` 三路径均清空手牌获胜；
   - 反例 3（`minOpp === 3`，`♠2 ♠A ♠K ♦3 + 对7`）：对手 3 张持 `♥2 + 对9`（压顶 / 隐忍）与持 `♥2 + ♠Q + ♦8`（首轮隐忍、次轮出 `♦8` 剩 2 张后跟逼 `♠A` 再被 `♥2` 压剩 1 张、`♠2` 收回出 `对7`）全部获胜；
   - 反例 4（两级级联五张尾手隐忍）：原反例 `♠2 ♦2 ♠A ♣A ♠K + 葫芦7`（4 条分支）与五异点数纯单张两级级联 `♦A ♥K ♠Q ♠J ♥9 + 葫芦7`（压顶 / 隐忍 1 轮出 `♥Q` / 隐忍 2 轮出 `♥Q` / 全程 `pass` 4 条分支）全部获胜；
   - 反例 5（跟牌逼顶 `lead = ♠A`，`♠2 ♣2 ♥A ♦3 + 葫芦7`）：直接反压 `♥2` / 跟逼 `♣2` 被 `pass` 后次轮出 `♦3` 被 `♠K` 压跟逼 `♥A` / 全程 `pass` 全部获胜，且场外握 `对 2` 隐忍即败的假跟逼局面精准拦截。
4. **服务端全量测试**（`npm test`）：**`271 / 271 pass, 0 fail`**（总耗时 `16.62s`，全模块零回归）。

---

## 4. 第 2 轮修订后 200+ 把对局 AI 胜率与耗时基准复测（Node 20 容器：`2667b0e` vs 第 2 轮修改后）

在 Node `v20.19.6` 容器同一进程内重新对照基线 `2667b0e:server/big-two-bot.js` 与第 2 轮完整 Minimax 修改版 `server/big-two-bot.js`（脚本置于 `/tmp` 执行，执行后已清理），共运行 **920 把完整四人对局 + 200 副 13 张满手专项测试**：

### 4.1 混合档位同桌 `['easy', 'normal', 'hard', 'normal']`（60 副 × 4 轮换 = 240 把）

| 指标 | 基线 `2667b0e` | 第 2 轮修改后（`feat/big-two-winning-line`） | 变化 |
| --- | --- | --- | --- |
| `hard` 胜场 / 单座胜率（240 局） | 56 胜 / `23.33%` | **58 胜 / `24.17%`** | **+0.84 pct（胜率提升）** |
| `hard` 局均罚分 | `5.91` | **`5.77`** | **-0.14（罚分降低）** |
| `normal`（双座合计 480 座次）单座胜率 | `29.79%`（143 胜） | `29.17%`（140 胜，同桌零和转移给 `hard`） | 同桌零和正常转移 |
| `normal` 局均罚分 | `8.94` | **`8.79`** | **-0.15（罚分降低）** |
| `easy` 单座胜率 / 局均罚分 | `17.08%` / `8.21` | `17.50%` / `8.13` | 持平 |
| 全桌单步耗时（平均 / P50 / P95 / 最大） | `0.512ms` / `0.187ms` / `2.484ms` / `8.266ms` | **`0.448ms` / `0.167ms` / `2.292ms` / `10.901ms`** | **平均与 P95 均提速** |
| `hard` 单步耗时（平均 / P95 / P99 / 最大） | `0.566ms` / `2.487ms` / `4.317ms` / `8.237ms` | **`0.525ms` / `2.336ms` / `3.438ms` / `10.901ms`** | **平均/P95/P99 全面提速** |

### 4.2 四家全 `hard` 同桌（50 副 × 4 轮换 = 200 把）

| 指标 | 基线 `2667b0e` | 第 2 轮修改后（`feat/big-two-winning-line`） | 变化 |
| --- | --- | --- | --- |
| 总决策步数 | 9,352 步 | 9,560 步 | 0 死循环 / 0 报错 / 100% 合法 |
| 单步耗时（平均 / P50 / P95 / P99 / 最大） | `0.610ms` / `0.156ms` / `2.905ms` / `4.239ms` / `11.569ms` | **`0.521ms` / `0.143ms` / `2.619ms` / `3.633ms` / `11.985ms`** | **平均/P95/P99 均快于基线，峰值远低于 50ms** |

### 4.3 同桌 2v2 正面对抗（修改后 vs 基线同台竞技，各 60 副 × 4 轮换 = 240 把）

| 对抗组（240 把座位轮换消偏） | 第 2 轮修改后单座胜率 / 局均罚分 / 平均耗时 | 基线 `2667b0e` 单座胜率 / 局均罚分 / 平均耗时 | 结论 |
| --- | --- | --- | --- |
| `2 × 修改后 hard` vs `2 × 基线 hard` | `25.00%`（120 胜）/ **`7.29` 分** / **`0.559ms`**（P95 `2.752ms`） | `25.00%`（120 胜）/ `7.38` 分 / `0.630ms`（P95 `2.970ms`） | 胜率无退化，**局均罚分更低、耗时更快** |
| `2 × 修改后 normal` vs `2 × 基线 normal` | `25.00%`（120 胜）/ **`7.67` 分** / **`0.561ms`**（P95 `2.854ms`） | `25.00%`（120 胜）/ `7.69` 分 / `0.652ms`（P95 `3.111ms`） | 胜率无退化，**局均罚分更低、耗时更快** |

### 4.4 13 张满手专项耗时基准（200 副复杂 + 随机满手，`requiredCard = null` 强制走入完整 `controlMove` 搜索）

| 档位（200 次满手决策） | 基线 `2667b0e`（平均 / P50 / P95 / P99 / 最大） | 第 2 轮修改后（平均 / P50 / P95 / P99 / 最大） | `PLAN.md` 红线要求 |
| --- | --- | --- | --- |
| `normal` 13 张满手 | `3.128ms` / `2.985ms` / `4.388ms` / `4.924ms` / `5.792ms` | **`0.599ms` / `0.517ms` / `1.166ms` / `1.485ms` / `1.861ms`** | 平均 `< 5ms`、峰值 `< 50ms`（**提速 5.2×**） |
| `hard` 13 张满手 | `4.132ms` / `4.041ms` / `5.114ms` / `6.616ms` / `6.965ms` | **`1.861ms` / `1.713ms` / `2.867ms` / `7.145ms` / `11.987ms`** | 平均 `< 5ms`（目标 `< 1~2ms`）、峰值 `< 50ms`（**达标 `< 2ms` 目标**） |

### 4.5 合法性与零偷牌隐私审计

- 全程 **1,160 把基准对局（基线 + 修改后合计）** 中，100% 视图均经 `deepFreeze` 冻结校验零原地篡改，100% 决策通过 `cards.resolvePlay` 规则校验，0 抛错、0 死循环。
- 对局中途随机抽取 **200 次中盘残局** 将其余三家暗牌随机重洗（保持各家 `card_count` 不变），修改后 `normal` 与 `hard` 的 `decide()` 返回对象 100% `deepStrictEqual` 一致，零偷牌隐私边界完全成立。

---

## 5. 阶段三主导方独立 Review 与第 2 轮复审验收结论（Neon xhigh）

- **复审结论**：**PASS（全部核验通过，准予合入本地 `master`）**。
- **变更范围与红线核验**：
  - `git diff bab3382..5a5a425 -- server/test/big-two-winning-line-acceptance.test.js` 为空（黑盒验收测试零修改）；
  - 实现改动严格收敛于 `server/big-two-bot.js` 与 `server/test/big-two-bot.test.js`，未触碰前端、数据库 schema/`migrations/`、`big-two-cards.js` 或 `big-two-online.js`；
  - 逐行审计确认仅读取 `buildSeatView` 公开裁剪字段，零暗牌访问、零跨请求私有状态，`DIAMOND_THREE === 0` 显式判空严密。
- **两轮对抗审查闭环核验**：
  - 第 1 轮独立审查检出 `hard` 动态逼顶在三家对手全部隐忍 `pass` 后的次轮断链问题（5 组复现反例），打回第 2 轮修订；
  - 第 2 轮逐行复审确认 `dynamicControlLine`（`MAX_DYNAMIC_TRADES = 2`、`MAX_DYNAMIC_DEPTH = 4`）已实现完备 Minimax 闭环：模式 1 直接逼顶强制校验兑子与全 `pass` 双分支；模式 2 受 `{y1, cover}` 连环保护的低单先手强制校验 `(a)` 全 `pass`、`(b)` 直压 `topBlocker`、`(c1)` 压中间牌后跟 `y1` 全 `pass`、`(c2)` 压中间牌后再用 `topBlocker` 反压 `y1`（过桥追加 `[1, 1]` 严格拦截剩 1~2 张对手、放行 `>= 3` 张对手）四分支；单张跟牌逼顶同步补齐隐忍 `pass` 首出必胜校验；递归深度与手牌块数严格单调递减，必然收敛无死循环。
  - 独立追加对抗边界脚本实测：第 1 轮 5 组隐忍反例全部 100% 获胜；面对剩 2 张对手时模式 2 被 `[1, 1]` 子集和精准拦截；面对剩 1 张对手时 `controlMove` 跟牌逼顶精准返回 `null`；含潜伏中间牌 `♦10` 的两级级联局面自动拒绝假首出 `♠Q` 并改走 `♠J` 连环护航四分支全胜、真无解牌面精准拒判；模式 2 在 `normal`/`easy` 下严格隔离且 20 组暗牌重排输出 100% 一致。
- **稳态耗时与全量测试**：
  - Node 20 容器预热后 500 副 13 张满手（`requiredCard = null`）稳态基准：`hard` 平均 `1.733ms` / P50 `1.649ms` / P95 `2.529ms` / P99 `3.198ms` / 最大 `12.753ms`（偶发 V8 GC，远低于 `< 50ms` 峰值红线，稳态达标 `< 2ms` 目标）；`normal` 平均 `0.507ms` / P95 `0.929ms` / 最大 `2.338ms`。
  - Node 20 容器独立复跑全量 `npm test`：**`271 / 271 pass, 0 fail`**（其中 `big-two-winning-line-acceptance.test.js` `15/15`、`big-two-bot.test.js` `24/24`）。
