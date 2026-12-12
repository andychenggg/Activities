轮次: 3
状态: 进行中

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
