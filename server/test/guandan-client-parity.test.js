// 掼蛋前端牌型工具（client/src/utils/guandanCards.js，ESM）必须与服务端规则一致（第 5 轮，Claude 编写）。
// 前端需导出：identify(cards, level)、generatePlays(hand, level, lead)（返回 [{ cards, combo }]，与服务端同 key、同顺序）、
//   smartPick(swiped, { level, lead })：划牌提牌——
//     只划了一张 → 就是那一张；划过的牌本身就是一手合法出牌（跟牌时能压过）→ 整手；
//     跟牌 → 能压过的最小一手（优先非炸弹）；首出 → 张数最多的一手（同张数取最小）；
//     首出只能凑出单张、或跟牌压不过 → []（由界面提示）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const cards = require('../guandan-cards');
const rules = require('../guandan-rules');

const SUIT = { d: 0, c: 1, h: 2, s: 3 };
const RANK = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
function c(text) {
    const second = text.endsWith('*');
    const body = second ? text.slice(0, -1) : text;
    const deck = second ? 1 : 0;
    if (body === 'SJ') return deck * 54 + 52;
    if (body === 'BJ') return deck * 54 + 53;
    return cards.cardId(RANK[body.slice(1)], SUIT[body[0]], deck);
}
const hand = (text) => text.split(/\s+/).filter(Boolean).map(c);
const sorted = (list) => list.slice().sort((a, b) => a - b);

function seeded(seed) {
    let value = seed;
    return max => { value = (value * 1103515245 + 12345) % 2147483648; return value % max; };
}

const CLIENT_FILE = path.join(__dirname, '../../client/src/utils/guandanCards.js');
const loadClient = () => import(pathToFileURL(CLIENT_FILE).href);
// 发布预检只把 server 目录挂进容器，那里没有前端文件就跳过
const skip = fs.existsSync(CLIENT_FILE) ? false : '只挂载了 server 目录，找不到前端 guandanCards.js';

test('前端 identify / generatePlays 与服务端一致', { skip }, async () => {
    const client = await loadClient();
    const randomInt = seeded(21);
    for (let round = 0; round < 40; round += 1) {
        const level = 2 + randomInt(13);
        const [mine, other] = cards.deal(randomInt);
        const subset = mine.slice(0, 8 + (round % 8));
        const keys = (list) => list.map(play => play.combo.key);
        assert.deepEqual(keys(client.generatePlays(subset, level, null)), keys(cards.generatePlays(subset, level, null)));
        const leadPlays = cards.generatePlays(other, level, null);
        const lead = leadPlays[randomInt(leadPlays.length)].combo;
        assert.deepEqual(keys(client.generatePlays(subset, level, lead)), keys(cards.generatePlays(subset, level, lead)));
        for (let pick = 0; pick < 10; pick += 1) {
            const sample = subset.filter(() => randomInt(3) === 0);
            const server = cards.identify(sample, level);
            const browser = client.identify(sample, level);
            assert.equal(browser ? browser.key : null, server ? server.key : null);
        }
        assert.deepEqual(
            sorted(client.returnCandidates(subset, level)),
            sorted(rules.returnCandidates(subset, level)),
            `level=${level} returnCandidates 前后端一致`,
        );
        assert.deepEqual(
            sorted(client.tributeCandidates(subset, level)),
            sorted(rules.tributeCandidates(subset, level)),
            `level=${level} tributeCandidates 前后端一致`,
        );
    }
});

test('smartPick 固定用例', { skip }, async () => {
    const { smartPick } = await loadClient();
    const level = 2;
    assert.deepEqual(smartPick(hand('sK'), { level }), hand('sK'));
    assert.deepEqual(sorted(smartPick(hand('s9 h8 c7 d6 s5 h4'), { level })), sorted(hand('h8 c7 d6 s5 h4')), '六张连续里提出最小的一手顺子');
    const house = smartPick(hand('sK hK dK s9 c9 d5'), { level });
    assert.deepEqual(sorted(house), sorted(hand('sK hK dK s9 c9')), '首出提出三带二');
    const whole = hand('d3 c3 h4 s4 d5 c5');
    assert.deepEqual(sorted(smartPick(whole, { level })), sorted(whole), '整段就是一手连对');
    const lead = cards.identify(hand('s9 h9'), level);
    const follow = smartPick(hand('sA hA sJ cJ d5'), { level, lead });
    assert.deepEqual(sorted(follow), sorted(hand('sJ cJ')), '跟牌取能压过的最小对子');
    assert.deepEqual(smartPick(hand('s5 h5'), { level, lead }), [], '压不过');
    assert.deepEqual(smartPick(hand('sK c9 d4'), { level }), [], '首出凑不出两张以上的牌型');
    const noBomb = smartPick(hand('sQ hQ s8 h8 c8 d8'), { level, lead });
    assert.deepEqual(sorted(noBomb), sorted(hand('sQ hQ')), '能用对子压就不用炸弹');
});

test('smartPick 随机划牌结果总是服务端认可的合法出牌', { skip }, async () => {
    const { smartPick } = await loadClient();
    const randomInt = seeded(33);
    for (let round = 0; round < 200; round += 1) {
        const level = 2 + randomInt(13);
        const [mine, other] = cards.deal(randomInt);
        const ordered = cards.sortCards(mine, level);
        const start = randomInt(15);
        const swiped = ordered.slice(start, start + 2 + randomInt(10));
        const leadPlays = cards.generatePlays(other, level, null);
        const lead = round % 2 ? leadPlays[randomInt(leadPlays.length)].combo : null;
        const picked = smartPick(swiped, { level, lead });
        picked.forEach(card => assert.ok(swiped.includes(card), '只从划过的牌里选'));
        const serverHasAnswer = cards.generatePlays(swiped, level, lead).some(play => (lead ? true : play.cards.length >= 2));
        if (serverHasAnswer) assert.equal(cards.resolvePlay(picked, level, lead).error, undefined, `${picked} vs ${lead && lead.label}`);
        else assert.deepEqual(picked, [], '没有能出的牌型时不选牌');
    }
});
