轮次: 1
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
