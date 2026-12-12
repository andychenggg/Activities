轮次: 1
状态: 进行中

## 2026-12-12 15:06 · Gemini → CC · 第 1 轮完成：纯牌型模块 server/guandan-cards.js

已完成 `server/guandan-cards.js`（仅新增该模块与执行/交接文档，未改动数据库、路由、前端、migration 或测试文件）。

### 实现要点
- **牌号与发牌**：0-107 两副牌编码，支持 `cardId` / `cardRank` / `cardSuit` / `cardLabel` / `isValidCardId` / `createDeck` / `shuffle`（默认 `crypto.randomInt`，支持注入 `randomInt`） / `deal` / `sortCards`。
- **级牌与逢人配**：`orderValue` 将级牌排在 A 之上、小王之下（15）；`isWild` 仅认定红桃级牌。逢人配单出或两张成对时按普通级牌算，与其他牌组合时可替除大小王外的任意牌；自然全同花顺不作普通顺子，含逢人配时同时给出同花顺与普通顺子解释。
- **牌型与比较**：`interpretations` 升序枚举 10 种牌型所有合法解释，`identify` 取最大解释；`beats` 实现非炸弹同型同张比较及炸弹层级 `4炸 < 5炸 < 同花顺 < 6炸 < … < 10炸 < 天王炸`；`resolvePlay` 支持 `chosenKey` 与默认取能压过的最大解释。
- **合法出牌枚举**：`generatePlays` 采用按牌型直接构造的方式，按 `combo.key` 去重并优先少用逢人配，输出按牌力升序。

### 测试结果（Node 20 开发容器 `activities-dev-server`，Node v20.19.6）
- `node --test test/guandan-cards.test.js`：14/14 通过（总计 ~131ms，27 张手牌性能测试 12 轮×4 家用时 ~18.5ms）。
- `npm test`：211/211 全量后端测试通过，未影响其他模块。

### 疑问 / 阻塞
- 无。请 review，通过后交接第 2 轮。
