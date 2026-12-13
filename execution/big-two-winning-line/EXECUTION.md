# 执行记录：锄大D必胜状态（倒推收尾）3 项盲区修复

状态：阶段二实现与验证已完成，待阶段三独立 Review 与合并（最后更新 2026-12-13）；无数据库 migration，无前端 UI/文案变更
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

### 1.3 Bug 3：动态“逼顶兑子晋升”必胜链（仅 `hard` 开启）

- **静态优先与档位隔离**：仅在 `level === 'hard'` 且静态 `findControlLine` 未命中时启用，`easy` 与 `normal`（含 `hintsFor`）完全不触发。
- **动态单张逼顶推演（`dynamicControlLine`）**：
  - 在 `unseen` 严格升序性质下，以 `uniqueHigherUnseen(unseen, card)` $O(1)$ 判定场外是否恰好只有唯一 1 张更大单牌 $u^*$。
  - 当手牌拆法持有至少 1 张静态单张明大（取最小静态单张明大 $x_b$ 兜底）且下方至少持有 2 张非明大单牌 $y_1 > y_2$，满足场外严格大于 $y_2$ 的牌仅有唯一 $u^*$（$y_2 < y_1 < u^* < x_b$）时，推演首出最小满足该条件的逼顶牌，消去 `{bait, cover}` 与场外 $u^*$ 后使 $y_1$ 动态晋升为静态单张明大，并递归检验余牌必胜链（最大级联深度 `MAX_DYNAMIC_TRADES = 2`）。
  - **统一防截胡校验**：每一层动态逼顶牌自身并非明大，均将 `1` 记入 `priorBridgeSizes`，与后续静态 `covered` 合并为 $S_{\text{total}}$ 执行同一套 `isBridgeSafe` 子集和检验，在对手剩 1~2 张时严禁误走假兑子。
- **跨回合跟牌连贯性**：
  - 对手打出 $u^*$ 反压后：$u^*$ 已进入公开 `history`，跟牌分支静态 `findControlLine` 直接命中并用 $x_b$ 反压回手；
  - 对手领出其他牌且我方用静态明大压牌后余牌满足动态必胜链：跟牌分支衔接 `findDynamicControlLine` 抢回牌权；
  - 对手首轮隐忍 `pass`、次轮用过渡单牌（如 `♠A`）压我方过桥小单时：跟牌逼顶分支检验非明大单张 `play`（如 `♣2`）满足 `uniqueHigherUnseen === u*` 且 `rest` 握有静态单张明大 $x_{\text{top}} > u^*$、兑子后余牌满足带 `priorBridgeSizes = [1]` 的防截胡必胜链，果断顶出 `play` 锁死胜局。

### 1.4 通用边界与满手耗时优化

- **首把 `required_card === 0`（`♦3`）保护**：`decide()` 与导出的 `controlMove()` 均显式用 `required_card !== null && required_card !== undefined` 判空保护，绝不因 `0` 为 falsy 漏判或先空打不含 `♦3` 的闲置明大。
- **满手性能优化**：
  1. `decide()` 首出时直接用 `resolvePlay(hand, ...)` $O(1)$ 判断是否一手出完，省去首出回合对 13 张手牌无谓枚举 $\binom{13}{5} = 1287$ 个五张子集；
  2. `controlMove` 在同一回合内复用 `boss` 闭包与 `variants`，避免在 48 个变体中重复计算 `strongestBySize(unseen)`；
  3. `controlLine` 增加 `bosses.length < losers.length - 1` $O(1)$ 快速剪枝，`fiveCandidates` 增加 `cards.length < 5` 快速短路，`endgamePlan` 在 `finisher.card_count > 3` 时提前返回避免冗余 `planHand`。

---

## 2. 涉及文件清单

- `server/big-two-bot.js`：实现上述 3 项必胜盲区修复与满手耗时优化。
- `server/test/big-two-bot.test.js`：新增 3 项内部边界回归单测（`[2, 1]` 混合过桥张数子集和防截胡与跟牌防报单、残局剩 2 张保留明大 `对 2`、困难模式两级级联逼顶兑子与跟牌逼顶）。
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
   - 修复后实测：**`15 / 15 pass, 0 fail`**（总耗时 `583.7ms`，其中组 D-3 13 张满手 100 次决策总耗时仅 `205.9ms`，较基线的 `407.7ms` 提速约一倍）。
3. **锄大D电脑单测**（`node --test test/big-two-bot.test.js`）：**`19 / 19 pass, 0 fail`**（含原有 16 项回归 + 新增 3 项边界单测）。
4. **服务端全量测试**（`npm test`）：**`266 / 266 pass, 0 fail`**（总耗时 `15.02s`，全模块零回归）。

---

## 4. 200+ 把对局 AI 胜率与耗时基准对照（Node 20 容器：`2667b0e` vs 修改后）

在 Node `v20.19.6` 容器同一进程内同时加载基线 `2667b0e:server/big-two-bot.js` 与当前修改版 `server/big-two-bot.js`（脚本置于 `/tmp` 执行，执行后已清理），采用**固定随机种子 + 4 座位完整轮换消偏**（每副发牌旋转 4 次让各角色完整打遍 4 个座位，一半首把必带 `♦3`、一半自由首出），共运行 **920 把完整四人对局（39,993~40,126 步决策）+ 200 副 13 张满手专项测试**：

### 4.1 混合档位同桌 `['easy', 'normal', 'hard', 'normal']`（60 副 × 4 轮换 = 240 把）

| 指标 | 基线 `2667b0e` | 修改后（`feat/big-two-winning-line`） | 变化 |
| --- | --- | --- | --- |
| `hard` 胜场 / 单座胜率（240 局） | 56 胜 / `23.33%` | **58 胜 / `24.17%`** | **+0.84 pct（胜率提升）** |
| `hard` 局均罚分 | `5.91` | **`5.77`** | **-0.14（罚分降低）** |
| `normal`（双座合计 480 座次）单座胜率 | `29.79%`（143 胜） | `29.17%`（140 胜，被同桌更强 `hard` 分走 2 胜） | 同桌零和正常转移 |
| `normal` 局均罚分 | `8.94` | **`8.72`** | **-0.22（罚分降低）** |
| `easy` 单座胜率 / 局均罚分 | `17.08%` / `8.21` | `17.50%` / `8.10` | 持平 |
| 全桌单步耗时（平均 / P50 / P95 / 最大） | `0.514ms` / `0.181ms` / `2.518ms` / `9.095ms` | **`0.444ms` / `0.163ms` / `2.285ms` / `7.280ms`** | **全面提速** |
| `hard` 单步耗时（平均 / P95 / 最大） | `0.562ms` / `2.505ms` / `8.094ms` | **`0.515ms` / `2.251ms` / `6.290ms`** | **全面提速** |

### 4.2 四家全 `hard` 同桌（50 副 × 4 轮换 = 200 把）

| 指标 | 基线 `2667b0e` | 修改后（`feat/big-two-winning-line`） | 变化 |
| --- | --- | --- | --- |
| 总决策步数 | 9,352 步 | 9,496 步 | 0 死循环 / 0 报错 / 100% 合法 |
| 四家局均罚分 | `5.25` | **`5.17`** | **-0.08（残局少被抓大牌/2）** |
| 单步耗时（平均 / P50 / P95 / P99 / 最大） | `0.597ms` / `0.152ms` / `2.892ms` / `4.218ms` / `12.658ms` | **`0.532ms` / `0.142ms` / `2.684ms` / `3.785ms` / `11.807ms`** | **全面提速** |

### 4.3 同桌 2v2 正面对抗（修改后 vs 基线同台竞技，各 60 副 × 4 轮换 = 240 把）

| 对抗组（240 把座位轮换消偏） | 修改后单座胜率 / 局均罚分 / 平均耗时 | 基线 `2667b0e` 单座胜率 / 局均罚分 / 平均耗时 | 结论 |
| --- | --- | --- | --- |
| `2 × 修改后 hard` vs `2 × 基线 hard` | `25.00%`（120 胜）/ **`7.29` 分** / **`0.625ms`**（P95 `2.966ms`） | `25.00%`（120 胜）/ `7.38` 分 / `0.695ms`（P95 `3.256ms`） | 胜率无退化，**局均罚分更低、耗时更快** |
| `2 × 修改后 normal` vs `2 × 基线 normal` | `25.00%`（120 胜）/ **`7.67` 分** / **`0.530ms`**（P95 `2.673ms`） | `25.00%`（120 胜）/ `7.69` 分 / `0.618ms`（P95 `2.908ms`） | 胜率无退化，**局均罚分更低、耗时更快** |

### 4.4 13 张满手专项耗时基准（200 副复杂 + 随机满手，`requiredCard = null` 强制走入完整 `controlMove` 搜索）

| 档位（200 次满手决策） | 基线 `2667b0e`（平均 / P50 / P95 / P99 / 最大） | 修改后（平均 / P50 / P95 / P99 / 最大） | `PLAN.md` 红线要求 |
| --- | --- | --- | --- |
| `normal` 13 张满手 | `3.164ms` / `3.034ms` / `4.242ms` / `5.160ms` / `5.407ms` | **`0.655ms` / `0.597ms` / `1.242ms` / `1.557ms` / `2.020ms`** | 平均 `< 5ms`、峰值 `< 50ms`（**提速 4.8×**） |
| `hard` 13 张满手 | `4.289ms` / `4.175ms` / `5.536ms` / `6.067ms` / `6.284ms` | **`1.807ms` / `1.748ms` / `2.581ms` / `3.103ms` / `3.430ms`** | 平均 `< 5ms`（目标 `< 1~2ms`）、峰值 `< 50ms`（**提速 2.4×，达标 `< 2ms` 目标**） |

### 4.5 合法性与零偷牌隐私审计

- 全程 **1,160 把基准对局（基线 + 修改后合计）** 中，100% 视图均经 `deepFreeze` 冻结校验零原地篡改，100% 决策通过 `cards.resolvePlay` 规则校验，0 抛错、0 死循环。
- 对局中途随机抽取 **200 次中盘残局** 将其余三家暗牌随机重洗（保持各家 `card_count` 不变），修改后 `normal` 与 `hard` 的 `decide()` 返回对象 100% `deepStrictEqual` 一致，零偷牌隐私边界完全成立。
