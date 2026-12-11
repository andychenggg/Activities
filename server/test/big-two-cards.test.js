const test = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../big-two-cards');

const { cardId, identify, beats, resolvePlay, generatePlays, strongestBySize, compareCombos } = cards;
const SUIT = { d: 0, c: 1, h: 2, s: 3 };
const RANK = { 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14, 2: 15 };
// 'sA' → 黑桃 A；'d3' → 方块 3
const c = (text) => cardId(RANK[text.slice(1)], SUIT[text[0]]);
const hand = (text) => text.split(/\s+/).filter(Boolean).map(c);
const combo = (text) => identify(hand(text));

test('card encoding: rank, suit order and labels', () => {
    assert.equal(c('d3'), 0);
    assert.equal(c('s2'), 51);
    assert.equal(cards.cardRank(c('hA')), 14);
    assert.equal(cards.cardSuit(c('h9')), 2);
    assert.equal(cards.cardLabel(c('s2')), '♠2');
    assert.equal(cards.cardLabel(c('c10')), '♣10');
    assert.deepEqual(cards.sortCards([0, 51, 7]), [51, 7, 0]);
    assert.equal(cards.isValidCardId(52), false);
    assert.equal(cards.isValidCardId(-1), false);
    assert.equal(cards.isValidCardId(1.5), false);
});

test('deal gives four hands of 13 distinct cards covering the deck', () => {
    let seed = 7;
    const randomInt = (max) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % max; };
    const hands = cards.deal(randomInt);
    assert.equal(hands.length, 4);
    hands.forEach(list => assert.equal(list.length, 13));
    const all = hands.flat();
    assert.equal(new Set(all).size, 52);
    assert.deepEqual([...all].sort((a, b) => a - b), cards.createDeck());
    const defaultHands = cards.deal();
    assert.equal(new Set(defaultHands.flat()).size, 52);
});

test('identify singles, pairs and triples; rejects other shapes', () => {
    assert.equal(combo('s2').type, 'single');
    assert.equal(combo('h7 c7').type, 'pair');
    assert.equal(combo('h7 c7 s7').type, 'triple');
    assert.equal(combo('h7 c8'), null);
    assert.equal(combo('h7 c7 s8'), null);
    assert.equal(combo('h7 c7 s7 d7'), null, '不能单出四张');
    assert.equal(combo('h7 c7 s8 d8'), null);
    assert.equal(combo('h3 h4 h5 h6 h7 h8'), null, '六张不是牌型');
    assert.equal(identify([]), null);
    assert.equal(identify([3, 3]), null, '重复牌号');
    assert.equal(identify([60]), null);
});

test('identify five-card hands', () => {
    assert.equal(combo('d3 c4 h5 s6 d7').type, 'straight');
    assert.equal(combo('d10 cJ hQ sK dA').type, 'straight');
    assert.equal(combo('dA c2 h3 s4 d5').type, 'straight', 'A2345 可以');
    assert.equal(combo('d2 c3 h4 s5 d6').type, 'straight', '23456 可以');
    assert.equal(combo('dJ cQ hK sA d2'), null, 'JQKA2 绕圈不算');
    assert.equal(combo('dQ cK hA s2 d3'), null, 'QKA23 绕圈不算');
    assert.equal(combo('dK cA h2 s3 d4'), null, 'KA234 绕圈不算');
    assert.equal(combo('h3 h5 h9 hJ hK').type, 'flush');
    assert.equal(combo('h3 c3 s3 d9 h9').type, 'full_house');
    assert.equal(combo('h3 c3 s3 d3 h9').type, 'four_of_a_kind');
    assert.equal(combo('s3 s4 s5 s6 s7').type, 'straight_flush');
    assert.equal(combo('sA s2 s3 s4 s5').type, 'straight_flush');
    assert.equal(combo('h3 c3 s4 d4 h9'), null, '两对加单张不是牌型');
});

test('single, pair and triple ordering uses rank then suit', () => {
    assert.ok(beats(combo('d2'), combo('sA')), '2 最大');
    assert.ok(beats(combo('s5'), combo('h5')), '♠ > ♥');
    assert.ok(beats(combo('h5'), combo('c5')), '♥ > ♣');
    assert.ok(beats(combo('c5'), combo('d5')), '♣ > ♦');
    assert.ok(!beats(combo('d5'), combo('d5')));
    assert.ok(beats(combo('s9 d9'), combo('h9 c9')), '对子比较大的花色');
    assert.ok(!beats(combo('h9 c9'), combo('s9 d9')));
    assert.ok(beats(combo('d10 c10'), combo('s9 h9')));
    assert.ok(beats(combo('d2 c2 h2'), combo('sA hA cA')));
    assert.ok(!beats(combo('d2'), combo('s9 h9')), '张数不同不能压');
});

test('straight order: 34567 … 10JQKA < A2345 < 23456, tie by top card suit', () => {
    const order = [
        'd3 c4 h5 s6 d7', 'd4 c5 h6 s7 d8', 'd9 c10 hJ sQ dK', 'd10 cJ hQ sK dA', 'dA c2 h3 s4 d5', 'd2 c3 h4 s5 d6',
    ].map(combo);
    for (let index = 1; index < order.length; index += 1) {
        assert.ok(beats(order[index], order[index - 1]), `${order[index].label} > ${order[index - 1].label}`);
        assert.ok(!beats(order[index - 1], order[index]));
    }
    assert.ok(beats(combo('d3 c4 h5 s6 s7'), combo('s3 s4 s5 h6 h7')), '同顺序比顶张花色');
    assert.ok(beats(combo('dA s2 h3 s4 d5'), combo('sA h2 h3 s4 d5')), 'A2345 的顶张是 2');
    assert.ok(beats(combo('s2 c3 h4 s5 d6'), combo('h2 c3 h4 s5 s6')), '23456 的顶张是 2');
    assert.equal(combo('d10 cJ hQ sK dA').label, '顺子 10-A');
    assert.equal(combo('dA c2 h3 s4 d5').label, '顺子 A-5');
});

test('five-card categories and flush comparison', () => {
    const straight = combo('d10 cJ hQ sK dA');
    const flush = combo('d3 d5 d7 d9 dJ');
    const fullHouse = combo('d3 c3 h3 d4 c4');
    const quads = combo('d3 c3 h3 s3 d4');
    const straightFlush = combo('d3 d4 d5 d6 d7');
    [straight, flush, fullHouse, quads, straightFlush].reduce((previous, current) => {
        assert.ok(beats(current, previous), `${current.label} > ${previous.label}`);
        assert.ok(!beats(previous, current));
        return current;
    });
    // 同花先比点数（从最大一张起依次），点数全同再比花色
    assert.ok(beats(combo('d3 d4 d5 d6 d2'), combo('s3 s4 s5 s6 sA')), '含 2 的同花更大，与花色无关');
    assert.ok(beats(combo('c4 c6 c8 cJ cA'), combo('s3 s6 s8 sJ sA')), '最大张相同时比下一张');
    assert.ok(beats(combo('s3 s6 s8 sJ sA'), combo('h3 h6 h8 hJ hA')), '点数全同比花色');
    assert.ok(beats(combo('h4 c4 s4 d3 c3'), combo('d3 h3 s3 d2 s2')), '葫芦比三张');
    assert.ok(beats(combo('d5 c5 h5 s5 d3'), combo('d4 c4 h4 s4 s2')), '金刚比四张');
    assert.ok(beats(combo('s2 s3 s4 s5 s6'), combo('h10 hJ hQ hK hA')), '同花顺按顺子顺序');
    assert.ok(beats(combo('s3 s4 s5 s6 s7'), combo('h3 h4 h5 h6 h7')), '同花顺同顺序比花色');
    assert.ok(compareCombos(flush, straight) > 0);
});

test('resolvePlay enforces shape, size, strength and the diamond three', () => {
    assert.match(resolvePlay(hand('h3 c4')).error, /合法牌型/);
    assert.match(resolvePlay(hand('h5'), null, 0).error, /♦3/);
    assert.equal(resolvePlay(hand('d3 c3'), null, 0).combo.type, 'pair');
    assert.equal(resolvePlay(hand('d3 c4 h5 s6 d7'), null, 0).combo.type, 'straight');
    assert.match(resolvePlay(hand('s9 h9'), combo('dK')).error, /同样张数/);
    assert.match(resolvePlay(hand('h9'), combo('dK')).error, /压不过/);
    assert.equal(resolvePlay(hand('h3 h5 h9 hJ hK'), combo('d10 cJ hQ sK dA')).combo.type, 'flush');
});

test('generatePlays enumerates legal plays, filters by lead and required card', () => {
    const list = hand('d3 c3 h3 d4 c5 h6 s7 sK');
    const all = generatePlays(list);
    assert.ok(all.some(play => play.combo.type === 'triple'));
    assert.ok(all.some(play => play.combo.type === 'straight'));
    assert.ok(all.some(play => play.combo.type === 'pair'));
    assert.equal(all.filter(play => play.combo.type === 'single').length, 8);
    all.forEach(play => assert.ok(identify(play.cards)));
    for (let index = 1; index < all.length; index += 1) assert.ok(compareCombos(all[index - 1].combo, all[index].combo) <= 0, '从小到大');

    const withDiamond = generatePlays(list, null, 0);
    assert.ok(withDiamond.length > 0);
    withDiamond.forEach(play => assert.ok(play.cards.includes(0)));

    const follow = generatePlays(list, combo('s6'));
    assert.deepEqual(follow.map(play => play.cards), [[c('s7')], [c('sK')]]);
    const followFive = generatePlays(list, combo('h3 c4 h5 s6 c7'));
    followFive.forEach(play => assert.ok(beats(play.combo, combo('h3 c4 h5 s6 c7'))));
    assert.deepEqual(generatePlays(hand('d4 c5'), combo('sA cA')), []);
});

test('strongestBySize finds the best possible play of each size', () => {
    const list = hand('d3 c3 h3 s3 d9 h9 s2 sK sQ sJ s10 hA');
    const best = strongestBySize(list);
    assert.equal(best[1].label, '单张 ♠2');
    assert.equal(best[2].label, '对 9');
    assert.equal(best[3].label, '三条 3');
    assert.equal(best[5].type, 'four_of_a_kind', '没有同花顺时金刚最大');
    const flushOnly = strongestBySize(hand('h3 h5 h7 h9 hJ hK c4'));
    assert.equal(flushOnly[5].type, 'flush');
    assert.equal(flushOnly[2], null);
    const sf = strongestBySize(hand('s10 sJ sQ sK sA d3 d4 d5 d6 d7'));
    assert.equal(sf[5].label, '同花顺 ♠10-A');
    const empty = strongestBySize([]);
    assert.equal(empty[1], null);
    // 与穷举结果一致
    let seed = 11;
    const randomInt = (max) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % max; };
    for (let round = 0; round < 30; round += 1) {
        const sample = cards.shuffle(cards.createDeck(), randomInt).slice(0, 13);
        const strongest = strongestBySize(sample);
        [1, 2, 3, 5].forEach(size => {
            const plays = generatePlays(sample).filter(play => play.combo.size === size);
            const top = plays.at(-1)?.combo || null;
            if (!top) { assert.equal(strongest[size], null); return; }
            assert.equal(compareCombos(strongest[size], top), 0, `size ${size}`);
        });
    }
});
