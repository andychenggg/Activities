// 掼蛋牌型纯函数验收测试（第 1 轮，Claude 编写；实现见 server/guandan-cards.js，由 Gemini 实现）。
// 接口约定：
//   牌号 0-107：两副牌，deck = id < 54 ? 0 : 1，local = id % 54；
//   local 0-51：点数 rank = floor(local / 4) + 2（2..14，14 为 A），花色 suit = local % 4（0 ♦ 1 ♣ 2 ♥ 3 ♠）；
//   local 52 为小王（rank 16），53 为大王（rank 17），王的花色为 null。
//   level 为本把级数 2..14；红桃级牌是逢人配（万能牌）。
//   combo 至少包含 { type, size, rank, key, label, cards }：
//     type ∈ single pair triple full_house straight pair_straight triple_straight bomb straight_flush joker_bomb
//     rank：单张/对子/三条/三带二(看三条)/炸弹 用 orderValue；顺子/连对/钢板/同花顺用顶张自然点数（A2345 顶张 5，AA2233 顶张 3）
//     key：同一手牌不同解释之间唯一的字符串，可传给 resolvePlay 的 chosenKey
//   generatePlays 返回 [{ cards, combo }]，按 combo.key 去重（同 key 只给一种出法，优先少用逢人配），从小到大。
const test = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../guandan-cards');

const {
    cardId, cardRank, cardSuit, cardLabel, isValidCardId, isWild, orderValue,
    createDeck, deal, sortCards, identify, interpretations, beats, resolvePlay, generatePlays,
} = cards;

const SUIT = { d: 0, c: 1, h: 2, s: 3 };
const RANK = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
// 记法：'s9' 第一副黑桃 9；'s9*' 第二副黑桃 9；'SJ' 小王；'BJ' 大王；'SJ*' 第二副小王。
function c(text) {
    const second = text.endsWith('*');
    const body = second ? text.slice(0, -1) : text;
    const deck = second ? 1 : 0;
    if (body === 'SJ') return deck * 54 + 52;
    if (body === 'BJ') return deck * 54 + 53;
    return cardId(RANK[body.slice(1)], SUIT[body[0]], deck);
}
const hand = (text) => text.split(/\s+/).filter(Boolean).map(c);
const combo = (text, level = 7) => identify(hand(text), level);
const typeRank = (item) => item && `${item.type}:${item.rank}`;

function lcg(seed) {
    let value = seed;
    return (max) => { value = (value * 1103515245 + 12345) % 2147483648; return value % max; };
}

test('编码：点数、花色、王、牌号范围与文字', () => {
    assert.equal(c('d2'), 0);
    assert.equal(c('sA'), 51);
    assert.equal(c('SJ'), 52);
    assert.equal(c('BJ'), 53);
    assert.equal(c('d2*'), 54);
    assert.equal(c('BJ*'), 107);
    assert.equal(cardRank(c('hA*')), 14);
    assert.equal(cardRank(c('SJ')), 16);
    assert.equal(cardRank(c('BJ*')), 17);
    assert.equal(cardSuit(c('h9')), 2);
    assert.equal(cardSuit(c('SJ')), null);
    assert.equal(cardLabel(c('h7')), '♥7');
    assert.equal(cardLabel(c('s10*')), '♠10');
    assert.equal(cardLabel(c('SJ')), '小王');
    assert.equal(cardLabel(c('BJ*')), '大王');
    assert.equal(isValidCardId(0), true);
    assert.equal(isValidCardId(107), true);
    assert.equal(isValidCardId(108), false);
    assert.equal(isValidCardId(-1), false);
    assert.equal(isValidCardId(1.5), false);
    assert.equal(createDeck().length, 108);
});

test('发牌：四家各 27 张，两副牌不重不漏', () => {
    const hands = deal(lcg(7));
    assert.equal(hands.length, 4);
    hands.forEach(list => assert.equal(list.length, 27));
    const all = hands.flat();
    assert.equal(new Set(all).size, 108);
    assert.deepEqual([...all].sort((a, b) => a - b), createDeck());
    assert.equal(new Set(deal().flat()).size, 108, '默认随机源也能发牌');
});

test('级牌与逢人配：大小顺序和万能牌判定', () => {
    assert.equal(orderValue(2, 7), 2);
    assert.equal(orderValue(14, 7), 14);
    assert.equal(orderValue(7, 7), 15, '级牌排在 A 之上');
    assert.equal(orderValue(16, 7), 16);
    assert.equal(orderValue(17, 7), 17);
    assert.equal(orderValue(14, 14), 15, '打 A 时 A 是级牌');
    assert.equal(isWild(c('h7'), 7), true);
    assert.equal(isWild(c('h7*'), 7), true);
    assert.equal(isWild(c('s7'), 7), false, '只有红桃级牌是万能牌');
    assert.equal(isWild(c('h8'), 7), false);
    assert.equal(isWild(c('SJ'), 7), false);
    assert.deepEqual(sortCards(hand('s3 BJ s7 sA SJ'), 7), hand('BJ SJ s7 sA s3'), '手牌按大小从大到小');
});

test('单张、对子、三条', () => {
    assert.equal(typeRank(combo('s9')), 'single:9');
    assert.equal(typeRank(combo('s7')), 'single:15');
    assert.equal(typeRank(combo('h7')), 'single:15', '逢人配单出就是级牌');
    assert.equal(typeRank(combo('SJ')), 'single:16');
    assert.equal(typeRank(combo('s9 d9')), 'pair:9');
    assert.equal(typeRank(combo('s9 s9*')), 'pair:9', '两副牌同花色同点也是对子');
    assert.equal(typeRank(combo('SJ SJ*')), 'pair:16');
    assert.equal(typeRank(combo('BJ BJ*')), 'pair:17');
    assert.equal(combo('SJ BJ'), null, '一大一小不是对子');
    assert.equal(typeRank(combo('h7 s9')), 'pair:9', '逢人配配成对子');
    assert.equal(typeRank(combo('h7 h7*')), 'pair:15');
    assert.equal(combo('h7 SJ'), null, '逢人配不能当王');
    assert.equal(typeRank(combo('s9 d9 c9')), 'triple:9');
    assert.equal(combo('SJ SJ* BJ'), null);
    assert.equal(combo('s9 d8'), null);
    assert.equal(identify([], 7), null);
    assert.equal(identify([5, 5], 7), null, '重复牌号');
    assert.equal(identify([200], 7), null, '非法牌号');
});

test('三带二：按三条比大小，对子可以是对王', () => {
    assert.equal(typeRank(combo('s9 d9 c9 s4 d4')), 'full_house:9');
    assert.equal(typeRank(combo('s7 d7 c7 s4 d4')), 'full_house:15', '级牌三条');
    assert.equal(typeRank(combo('s9 d9 c9 SJ SJ*')), 'full_house:9');
    assert.equal(combo('s9 d9 c9 SJ BJ'), null);
    assert.equal(combo('s9 d9 c9 s4 d5'), null);
});

test('顺子：恰好 5 张，A 可大可小，不绕圈，级牌按自然点数，王不能进', () => {
    assert.equal(combo('d3 c4 h5 s6 c8'), null);
    assert.equal(typeRank(combo('d3 c4 h5 s6 s7')), 'straight:7', '级牌 7 在顺子里按自然点数');
    assert.equal(typeRank(combo('dA c2 h3 s4 d5')), 'straight:5', 'A2345 最小');
    assert.equal(typeRank(combo('d10 cJ hQ sK dA')), 'straight:14');
    assert.equal(combo('dQ cK hA s2 d3'), null, '不能绕圈');
    assert.equal(combo('d3 c4 h5 s6 c7 d8'), null, '6 张不是顺子');
    assert.equal(combo('d3 c4 h5 s6 SJ'), null, '王不能进顺子');
    assert.equal(typeRank(combo('d3 c4 h7 s6 c7')), 'straight:7', '逢人配补成 5');
});

test('同花顺、三连对、钢板', () => {
    assert.equal(typeRank(combo('d3 d4 d5 d6 d7')), 'straight_flush:7');
    assert.equal(typeRank(combo('h10 hJ hQ hK hA')), 'straight_flush:14');
    assert.equal(typeRank(combo('d3 c3 h4 s4 d5 c5')), 'pair_straight:5');
    assert.equal(typeRank(combo('dA cA h2 s2 d3 c3')), 'pair_straight:3');
    assert.equal(typeRank(combo('dQ cQ hK sK dA cA')), 'pair_straight:14');
    assert.equal(combo('dK cK hA sA d2 c2'), null, '连对不能绕圈');
    assert.equal(combo('d3 c3 h4 s4'), null, '两连对不是牌型');
    assert.equal(typeRank(combo('d3 c3 h3 s4 d4 c4')), 'triple_straight:4');
    assert.equal(typeRank(combo('dA cA hA s2 d2 c2')), 'triple_straight:2');
    assert.equal(typeRank(combo('dK cK hK sA dA cA')), 'triple_straight:14');
    assert.equal(combo('d3 c3 h3 s5 d5 c5'), null);
});

test('炸弹与天王炸', () => {
    assert.deepEqual([combo('s9 d9 c9 h9').type, combo('s9 d9 c9 h9').size, combo('s9 d9 c9 h9').rank], ['bomb', 4, 9]);
    const eightNines = 's9 d9 c9 h9 s9* d9* c9* h9*';
    assert.equal(combo(eightNines).size, 8);
    assert.equal(typeRank(combo(eightNines)), 'bomb:9');
    const tenNines = `${eightNines} h7 h7*`;
    assert.deepEqual([combo(tenNines).type, combo(tenNines).size], ['bomb', 10], '8 张自然牌 + 2 张逢人配 = 10 张炸');
    assert.equal(typeRank(combo('s7 d7 c7 s7*')), 'bomb:15', '级牌炸弹');
    assert.equal(typeRank(combo('h7 h7* s9 d9')), 'bomb:9');
    assert.equal(combo('SJ SJ* BJ BJ*').type, 'joker_bomb');
    assert.equal(combo('SJ SJ* BJ h7'), null, '逢人配不能当王');
    assert.equal(combo('SJ SJ* BJ'), null);
});

test('逢人配多种解释：interpretations 从小到大，identify 取最大', () => {
    // 打 2：♥2 是万能牌
    const list = interpretations(hand('h2 d3 d4 d5 d6'), 2);
    const labels = list.map(typeRank);
    ['straight:6', 'straight:7', 'straight_flush:6', 'straight_flush:7'].forEach(item => assert.ok(labels.includes(item), `应包含 ${item}`));
    assert.equal(new Set(list.map(item => item.key)).size, list.length, 'key 唯一');
    for (let index = 1; index < list.length; index += 1) {
        assert.equal(beats(list[index - 1], list[index]), false, '升序：前一个压不过后一个');
    }
    assert.equal(typeRank(identify(hand('h2 d3 d4 d5 d6'), 2)), 'straight_flush:7');
    const fullHouse = interpretations(hand('s9 d9 h7 s4 d4'), 7).map(typeRank);
    assert.ok(fullHouse.includes('full_house:9'));
    assert.ok(fullHouse.includes('full_house:4'));
    assert.equal(typeRank(combo('s9 d9 h7 s4 d4')), 'full_house:9');
    assert.deepEqual(interpretations(hand('s9 d8'), 7), []);
});

test('比较：非炸弹只压同牌型同张数', () => {
    assert.equal(beats(combo('s9'), combo('s8')), true);
    assert.equal(beats(combo('s8'), combo('s9')), false);
    assert.equal(beats(combo('d9'), combo('s9')), false, '同点不能压');
    assert.equal(beats(combo('s7'), combo('sA')), true, '级牌压 A');
    assert.equal(beats(combo('SJ'), combo('s7')), true);
    assert.equal(beats(combo('BJ'), combo('SJ')), true);
    assert.equal(beats(combo('s9 d9'), combo('s8')), false);
    assert.equal(beats(combo('d3 c4 h5 s6 c7'), combo('s9 d9 c9 s4 d4')), false);
    assert.equal(beats(combo('d2 c3 h4 s5 c6'), combo('dA c2 h3 s4 d5')), true);
    assert.equal(beats(combo('d4 c4 h5 s5 d6 c6'), combo('d3 c3 h4 s4 d5 c5')), true);
    assert.equal(beats(combo('d4 c4 h4 s5 d5 c5'), combo('d4 c4 h5 s5 d6 c6')), false, '钢板不能压连对');
    assert.equal(beats(combo('sA dA cA s4 d4'), combo('sK dK cK sQ dQ')), true);
});

test('比较：炸弹顺序 4 炸 < 5 炸 < 同花顺 < 6 炸 < … < 10 炸 < 天王炸', () => {
    const chain = [
        combo('s9 d9 c9 h9'), // 4 张 9
        combo('sA dA cA hA'), // 4 张 A
        combo('s7 d7 c7 s7*'), // 4 张级牌
        combo('s3 d3 c3 h3 s3*'), // 5 张
        combo('d2 d3 d4 d5 d6'), // 同花顺 顶 6
        combo('c3 c4 c5 c6 c7'), // 同花顺 顶 7（♣7 不是逢人配）
        combo('s3 d3 c3 h3 s3* d3*'), // 6 张
        combo('s3 d3 c3 h3 s3* d3* c3*'), // 7 张
        combo('s3 d3 c3 h3 s3* d3* c3* h3*'), // 8 张
        combo('s3 d3 c3 h3 s3* d3* c3* h3* h7'), // 9 张
        combo('s3 d3 c3 h3 s3* d3* c3* h3* h7 h7*'), // 10 张
        combo('SJ SJ* BJ BJ*'), // 天王炸
    ];
    chain.forEach((item, index) => assert.ok(item, `第 ${index} 个炸弹应能识别`));
    assert.equal(chain[5].type, 'straight_flush');
    assert.equal(chain[5].rank, 7);
    for (let index = 1; index < chain.length; index += 1) {
        assert.equal(beats(chain[index], chain[index - 1]), true, `${typeRank(chain[index])}/${chain[index].size} 应压 ${typeRank(chain[index - 1])}/${chain[index - 1].size}`);
        assert.equal(beats(chain[index - 1], chain[index]), false);
    }
    assert.equal(beats(chain[0], combo('d10 cJ hQ sK dA')), true, '炸弹压任何非炸弹');
    assert.equal(beats(chain[0], combo('BJ')), true);
    assert.equal(beats(combo('d3 c4 h5 s6 c7'), chain[0]), false);
});

test('resolvePlay：校验能否压过、默认取能压过的最大解释、chosenKey 指定解释', () => {
    assert.equal(typeRank(resolvePlay(hand('s9'), 7, combo('s8')).combo), 'single:9');
    assert.ok(resolvePlay(hand('s8'), 7, combo('s9')).error);
    assert.ok(resolvePlay(hand('s9 d9'), 7, combo('s8')).error);
    assert.ok(resolvePlay(hand('s9 d8'), 7, null).error, '不成牌型');
    assert.ok(resolvePlay([999], 7, null).error);

    const fullHouse = hand('s9 d9 h7 s4 d4');
    const lowKey = interpretations(fullHouse, 7).find(item => typeRank(item) === 'full_house:4').key;
    assert.equal(typeRank(resolvePlay(fullHouse, 7, null).combo), 'full_house:9', '首出默认取最大');
    assert.equal(typeRank(resolvePlay(fullHouse, 7, null, lowKey).combo), 'full_house:4');
    assert.equal(typeRank(resolvePlay(fullHouse, 7, combo('s5 d5 c5 s3 d3')).combo), 'full_house:9');
    assert.ok(resolvePlay(fullHouse, 7, combo('s5 d5 c5 s3 d3'), lowKey).error, '指定的解释压不过');
    assert.ok(resolvePlay(fullHouse, 7, null, 'no-such-key').error);
});

test('generatePlays：合法、去重、少用逢人配，跟牌只给能压的', () => {
    const cardsInHand = hand('sA dA s9 d9 c9 h7 d3');
    const subset = (list) => list.every(card => cardsInHand.includes(card)) && new Set(list).size === list.length;

    const leads = generatePlays(cardsInHand, 7, null);
    assert.ok(leads.length > 0);
    assert.equal(new Set(leads.map(item => item.combo.key)).size, leads.length, '按 key 去重');
    leads.forEach(item => {
        assert.ok(subset(item.cards), '只用手里的牌');
        const resolved = resolvePlay(item.cards, 7, null, item.combo.key);
        assert.equal(resolved.error, undefined);
        assert.equal(resolved.combo.key, item.combo.key);
    });
    const keys = leads.map(item => typeRank(item.combo));
    ['single:14', 'pair:14', 'triple:9', 'bomb:9', 'single:15', 'single:3', 'full_house:9'].forEach(item => assert.ok(keys.includes(item), `首出应包含 ${item}`));
    const pairNine = leads.find(item => typeRank(item.combo) === 'pair:9');
    assert.equal(pairNine.cards.includes(c('h7')), false, '能不用逢人配就不用');

    const follow = generatePlays(cardsInHand, 7, combo('d8 c8'));
    assert.ok(follow.length > 0);
    follow.forEach(item => {
        assert.ok(beats(item.combo, combo('d8 c8')), `${typeRank(item.combo)} 应能压对 8`);
        assert.ok(['pair', 'bomb', 'straight_flush', 'joker_bomb'].includes(item.combo.type));
    });
    const followKeys = follow.map(item => typeRank(item.combo));
    assert.ok(followKeys.includes('pair:14'));
    assert.ok(followKeys.includes('pair:9'));
    assert.ok(followKeys.includes('bomb:9'));
    assert.equal(followKeys.includes('pair:3'), false, '♥7 + ♦3 能配成对 3，但压不过对 8，不应出现');
});

test('generatePlays 性能：27 张手牌含逢人配也在 200ms 内', () => {
    const randomInt = lcg(2026);
    for (let round = 0; round < 12; round += 1) {
        const level = 2 + randomInt(13);
        const hands = deal(randomInt);
        hands.forEach(list => {
            const started = Date.now();
            const plays = generatePlays(list, level, null);
            assert.ok(plays.length > 0);
            const follow = generatePlays(list, level, plays[0].combo);
            assert.ok(Array.isArray(follow));
            assert.ok(Date.now() - started < 200, `generatePlays 用时 ${Date.now() - started}ms`);
        });
    }
});
