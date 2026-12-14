// 前端划牌提牌用的牌型识别（client/src/utils/bigTwoCombos.js）必须与服务端规则一致，
// 自动提出的牌也必须是服务端认可的合法出牌。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const cards = require('../big-two-cards');

const SUIT = { d: 0, c: 1, h: 2, s: 3 };
const RANK = { 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14, 2: 15 };
const hand = text => text.split(/\s+/).filter(Boolean).map(item => cards.cardId(RANK[item.slice(1)], SUIT[item[0]]));
const sorted = list => list.slice().sort((a, b) => a - b);

function seeded(seed) {
    let value = seed;
    return max => { value = (value * 1103515245 + 12345) % 2147483648; return value % max; };
}

const CLIENT_FILE = path.join(__dirname, '../../client/src/utils/bigTwoCombos.js');
const loadClient = () => import(pathToFileURL(CLIENT_FILE).href);
// 发布预检（release-sh/deploy-prod.sh）只把 server 目录挂进容器，那里没有前端文件就跳过
const skip = fs.existsSync(CLIENT_FILE) ? false : '只挂载了 server 目录，找不到前端 bigTwoCombos.js';

test('client combo identification matches the server on random hands', { skip }, async () => {
    const client = await loadClient();
    const randomInt = seeded(7);
    for (let round = 0; round < 40; round += 1) {
        const [mine, other] = cards.deal(randomInt);
        const subset = mine.slice(0, 8 + (round % 6));
        const serverPlays = cards.generatePlays(subset);
        const clientPlays = client.generatePlays(subset);
        assert.deepEqual(clientPlays.map(play => play.cards), serverPlays.map(play => play.cards));
        // 带上家牌型的过滤也一致
        const lead = cards.generatePlays(other)[round % 10]?.combo;
        if (lead) {
            assert.deepEqual(client.generatePlays(subset, lead).map(play => play.cards), cards.generatePlays(subset, lead).map(play => play.cards));
        }
    }
});

test('smartPick picks the combo hidden in a swipe and the server accepts it', { skip }, async () => {
    const { smartPick } = await loadClient();
    // 首出：划过 9 8 7 6 5 4（多一张）→ 提出顺子，且选最小的 4-8
    const straight = smartPick(hand('s9 h8 c7 d6 s5 h4'));
    assert.deepEqual(sorted(straight), sorted(hand('h8 c7 d6 s5 h4')));
    // 首出：划过 K K K 9 9 5 → 葫芦
    const house = smartPick(hand('sK hK dK s9 c9 d5'));
    assert.deepEqual(sorted(house), sorted(hand('sK hK dK s9 c9')));
    // 首出：划过的牌本身就是一手（同花）→ 整手
    const flush = hand('hK hJ h8 h6 h3');
    assert.deepEqual(sorted(smartPick(flush)), sorted(flush));
    // 首出：只能凑出对子 → 最小的对子
    assert.deepEqual(sorted(smartPick(hand('sQ dQ s7 h7 d4'))), sorted(hand('s7 h7')));
    // 跟牌：上家对 9，划过 A A J J 5 → 能压过的最小对子 J
    const lead = cards.identify(hand('s9 h9'));
    const follow = smartPick(hand('sA hA sJ cJ d5'), { lead });
    assert.deepEqual(sorted(follow), sorted(hand('sJ cJ')));
    assert.equal(cards.resolvePlay(follow, lead).error, undefined);
    // 跟牌：上家顺子，划过的牌里有更大的顺子
    const leadStraight = cards.identify(hand('d3 c4 h5 s6 d7'));
    const bigger = smartPick(hand('s10 h9 c8 d7 s6 h3'), { lead: leadStraight });
    assert.equal(cards.resolvePlay(bigger, leadStraight).error, undefined);
    // 第一手必须带方块 3
    const first = smartPick(hand('s5 h4 d3 c3'), { requiredCard: 0 });
    assert.ok(first.includes(0));
    assert.equal(cards.resolvePlay(first, null, 0).error, undefined);
    // 凑不出两张以上的牌型、或压不过：返回空，由界面提示
    assert.deepEqual(smartPick(hand('sK h9 d4')), []);
    assert.deepEqual(smartPick(hand('s5 h5'), { lead }), []);
    // 只划了一张：就是点选那一张
    assert.deepEqual(smartPick(hand('sK')), hand('sK'));
});

test('smartPick results are always legal server plays on random swipes', { skip }, async () => {
    const { smartPick } = await loadClient();
    const randomInt = seeded(11);
    for (let round = 0; round < 200; round += 1) {
        const [mine, other] = cards.deal(randomInt);
        const ordered = cards.sortCards(mine);
        const start = randomInt(10);
        const swiped = ordered.slice(start, start + 2 + randomInt(11 - start));
        const leadPlays = cards.generatePlays(other);
        const lead = round % 2 ? leadPlays[randomInt(leadPlays.length)].combo : null;
        const picked = smartPick(swiped, { lead });
        picked.forEach(card => assert.ok(swiped.includes(card), '只从划过的牌里选'));
        const serverHasAnswer = cards.generatePlays(swiped, lead).some(play => !lead ? play.cards.length >= 2 : true);
        if (serverHasAnswer) assert.equal(cards.resolvePlay(picked, lead).error, undefined, `${picked} vs ${lead?.label}`);
        else assert.deepEqual(picked, [], '没有能出的牌型时不选牌');
    }
});

test('client resolvePlay matches the server on combo labels and errors', { skip }, async () => {
    const client = await loadClient();
    const randomInt = seeded(19);
    for (let round = 0; round < 120; round += 1) {
        const [mine, other] = cards.deal(randomInt);
        const leadPlays = cards.generatePlays(other);
        const lead = round % 3 ? leadPlays[randomInt(leadPlays.length)].combo : null;
        const requiredCard = !lead && round % 4 === 0 ? 0 : null;
        const size = 1 + randomInt(6);
        const sample = mine.slice(0, Math.min(size, mine.length));
        assert.deepEqual(
            client.resolvePlay(sample, lead, requiredCard),
            cards.resolvePlay(sample, lead, requiredCard),
        );
    }
    // 覆盖各种固定边界：首手缺 ♦3、张数不匹配、压不过、同花/葫芦/金刚/同花顺标签一致
    const cases = [
        [hand('sA'), null, 0],
        [hand('d3'), null, 0],
        [hand('s5 h5'), cards.identify(hand('d9')), null],
        [hand('d5 c5'), cards.identify(hand('s5 h5')), null],
        [hand('hK hJ h8 h6 h3'), cards.identify(hand('d3 c4 h5 s6 d7')), null],
        [hand('sK hK dK cK d5'), cards.identify(hand('s9 h9 d9 c3 s3')), null],
        [hand('d3 d4 d5 d6 d7'), cards.identify(hand('sA hA dA cA d2')), null],
        [hand('s4 h7'), null, null],
    ];
    cases.forEach(([sample, lead, requiredCard]) => {
        assert.deepEqual(
            client.resolvePlay(sample, lead, requiredCard),
            cards.resolvePlay(sample, lead, requiredCard),
        );
    });
});
