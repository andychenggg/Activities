const test = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../dou-dizhu-cards');

const { identify, beats, resolvePlay, generatePlays, cardRank, BOMB_TIER } = cards;

// 点数（3..17，11=J 14=A 15=2 16=小王 17=大王）与花色 → 牌编号
const c = (rank, suit = 0) => (rank === 16 ? 52 : rank === 17 ? 53 : (rank - 3) * 4 + suit);
// 'n' 张同点数：[3,3,3] → 三张不同花色的 3
const hand = (...ranks) => {
    const used = new Map();
    return ranks.map(rank => {
        const suit = used.get(rank) || 0;
        used.set(rank, suit + 1);
        return c(rank, suit);
    });
};
const keys = (list, wild = null) => identify(list, wild).map(item => item.key).sort();
const one = (list, wild = null) => {
    const result = identify(list, wild);
    assert.equal(result.length, 1, `期望唯一解释，实际 ${JSON.stringify(result.map(item => item.key))}`);
    return result[0];
};

test('card encoding covers 54 unique cards with ranks 3..大王', () => {
    const deck = cards.createDeck();
    assert.equal(deck.length, 54);
    assert.equal(cardRank(0), 3);
    assert.equal(cardRank(51), 15);
    assert.equal(cardRank(52), 16);
    assert.equal(cardRank(53), 17);
    assert.deepEqual(cards.sortCards([c(3), c(17), c(15), c(10)]), [c(17), c(15), c(10), c(3)]);
});

test('deals 17/17/17 + 3 bottom without duplicates in every variant', () => {
    for (const variant of cards.VARIANTS) {
        for (let round = 0; round < 50; round += 1) {
            const dealt = cards.deal(variant);
            assert.deepEqual(dealt.hands.map(item => item.length), [17, 17, 17]);
            assert.equal(dealt.bottom.length, 3);
            const all = [...dealt.hands.flat(), ...dealt.bottom];
            assert.equal(new Set(all).size, 54);
        }
    }
});

test('no-shuffle variant produces clearly more bombs than a classic shuffle', () => {
    let classic = 0;
    let clustered = 0;
    for (let round = 0; round < 400; round += 1) {
        classic += cards.dealClassic().hands.reduce((total, item) => total + cards.countBombs(item), 0);
        clustered += cards.dealClustered().hands.reduce((total, item) => total + cards.countBombs(item), 0);
    }
    assert.ok(clustered > classic * 2, `不洗牌 ${clustered} 应明显多于经典 ${classic}`);
});

test('shuffle accepts an injected random source', () => {
    const fixed = cards.shuffle([1, 2, 3, 4], () => 0);
    assert.deepEqual(fixed, [2, 3, 4, 1]);
});

test('identifies every classic combo type', () => {
    assert.equal(one(hand(9)).key, 'single:9:1');
    assert.equal(one(hand(17)).key, 'single:17:1');
    assert.equal(one(hand(5, 5)).key, 'pair:5:1');
    assert.equal(one(hand(15, 15, 15)).key, 'triple:15:1');
    assert.equal(one(hand(7, 7, 7, 3)).key, 'triple_single:7:1');
    assert.equal(one(hand(7, 7, 7, 17)).key, 'triple_single:7:1');
    assert.equal(one(hand(7, 7, 7, 4, 4)).key, 'triple_pair:7:1');
    assert.equal(one(hand(3, 4, 5, 6, 7)).key, 'straight:3:5');
    assert.equal(one(hand(3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14)).key, 'straight:3:12');
    assert.equal(one(hand(5, 5, 6, 6, 7, 7)).key, 'pair_straight:5:3');
    assert.equal(one(hand(12, 12, 12, 13, 13, 13)).key, 'plane:12:2');
    assert.equal(one(hand(3, 3, 3, 4, 4, 4, 9, 11)).key, 'plane_single:3:2');
    assert.equal(one(hand(3, 3, 3, 4, 4, 4, 9, 9, 11, 11)).key, 'plane_pair:3:2');
    assert.equal(one(hand(8, 8, 8, 8, 3, 5)).key, 'four_two_single:8:1');
    assert.equal(one(hand(8, 8, 8, 8, 3, 3)).key, 'four_two_single:8:1');
    assert.equal(one(hand(8, 8, 8, 8, 3, 3, 5, 5)).key, 'four_two_pair:8:1');
    const bomb = one(hand(6, 6, 6, 6));
    assert.equal(bomb.type, 'bomb');
    assert.equal(bomb.bombTier, BOMB_TIER.hard);
    const rocket = one(hand(16, 17));
    assert.equal(rocket.type, 'rocket');
    assert.equal(rocket.label, '王炸');
});

test('rejects illegal shapes', () => {
    assert.deepEqual(keys(hand(3, 4)), []);
    assert.deepEqual(keys(hand(16, 16)), []); // 只有一张小王，构造出的第二张是非法
    assert.deepEqual(keys([c(16), c(17), c(3)]), []);
    assert.deepEqual(keys(hand(11, 12, 13, 14, 15)), [], '2 不能进顺子');
    assert.deepEqual(keys(hand(3, 4, 5, 6)), [], '顺子至少 5 张');
    assert.deepEqual(keys(hand(3, 3, 4, 4)), [], '连对至少 3 对');
    assert.deepEqual(keys(hand(14, 14, 15, 15, 16)), []);
    assert.deepEqual(keys(hand(14, 14, 14, 15, 15, 15)), [], '飞机不能带 2');
    assert.deepEqual(keys(hand(7, 7, 7, 7, 7)), []);
    assert.deepEqual(keys(hand(3, 3, 3, 4, 4, 4, 16, 17)), [], '翅膀不能同时带大小王');
    assert.deepEqual(keys(hand(3, 3, 3, 16, 16)), []);
    assert.deepEqual(keys([1, 1]), [], '重复的牌');
    assert.deepEqual(keys([54]), [], '不存在的牌');
    assert.deepEqual(keys(hand(4, 4, 4, 4, 5, 5, 5, 5)), [], '四带两对不能用另一个炸弹当对子');
});

test('ambiguous plane is offered as every valid interpretation', () => {
    const result = keys(hand(3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6));
    assert.deepEqual(result, ['plane:3:4', 'plane_single:3:3', 'plane_single:4:3']);
    const resolved = resolvePlay(hand(3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6), null, null);
    assert.ok(resolved.choices);
    const chosen = resolvePlay(hand(3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6), null, null, 'plane:3:4');
    assert.equal(chosen.combo.key, 'plane:3:4');
});

test('comparison follows type, length and bomb tiers', () => {
    const single5 = one(hand(5));
    const single2 = one(hand(15));
    const pair9 = one(hand(9, 9));
    const straight3 = one(hand(3, 4, 5, 6, 7));
    const straight4 = one(hand(4, 5, 6, 7, 8));
    const straight6long = one(hand(4, 5, 6, 7, 8, 9));
    const bomb3 = one(hand(3, 3, 3, 3));
    const bomb9 = one(hand(9, 9, 9, 9));
    const rocket = one(hand(16, 17));
    assert.ok(beats(single2, single5));
    assert.ok(!beats(single5, single2));
    assert.ok(!beats(pair9, single5), '不同牌型不能压');
    assert.ok(beats(straight4, straight3));
    assert.ok(!beats(straight6long, straight3), '顺子长度必须相同');
    assert.ok(beats(bomb3, straight4));
    assert.ok(beats(bomb9, bomb3));
    assert.ok(!beats(bomb3, bomb9));
    assert.ok(beats(rocket, bomb9));
    assert.ok(!beats(bomb9, rocket));
    assert.ok(!beats(single2, single2));
    assert.ok(beats(one(hand(17)), one(hand(16))), '大王大于小王');
    assert.ok(beats(one(hand(16)), single2));
});

test('laizi wilds substitute any rank 3..2 but never jokers', () => {
    const wild = 9;
    // 3 + 癞子 → 对 3
    assert.deepEqual(keys([c(3), c(9)], wild), ['pair:3:1']);
    // 癞子不能当王
    assert.deepEqual(keys([c(16), c(9)], wild), []);
    // 两个癞子当 7 和 4 / 7 和 9（本身）组顺子
    assert.deepEqual(keys([c(5), c(6), c(8), c(9), c(9, 1)], wild), ['straight:4:5', 'straight:5:5']);
    // 只出癞子时按本身点数
    assert.deepEqual(keys([c(9)], wild), ['single:9:1']);
    assert.deepEqual(keys([c(9), c(9, 1)], wild), ['pair:9:1']);
    // 癞子补成飞机带单
    assert.ok(keys([c(3), c(3, 1), c(3, 2), c(4), c(4, 1), c(9), c(11), c(12)], wild).includes('plane_single:3:2'));
});

test('laizi bomb tiers: soft < hard < four wilds < rocket', () => {
    const wild = 9;
    const soft = identify([c(3), c(3, 1), c(3, 2), c(9)], wild).find(item => item.type === 'bomb');
    const hard = one([c(4), c(4, 1), c(4, 2), c(4, 3)], wild);
    const laizi = one([c(9), c(9, 1), c(9, 2), c(9, 3)], wild);
    const rocket = one([c(16), c(17)], wild);
    assert.equal(soft.bombTier, BOMB_TIER.soft);
    assert.equal(soft.label, '软炸 3333');
    assert.equal(hard.bombTier, BOMB_TIER.hard);
    assert.equal(laizi.bombTier, BOMB_TIER.laizi);
    assert.equal(laizi.label, '癞子炸 9999');
    const softHigh = identify([c(15), c(15, 1), c(9), c(9, 1)], wild).find(item => item.type === 'bomb');
    assert.ok(beats(hard, softHigh), '硬炸 4444 大于软炸 2222');
    assert.ok(beats(softHigh, soft));
    assert.ok(beats(laizi, hard));
    assert.ok(beats(rocket, laizi));
});

test('a triple plus a wild asks the player to choose bomb or triple-with-single', () => {
    const resolved = resolvePlay([c(3), c(3, 1), c(3, 2), c(9)], 9, null);
    assert.deepEqual(resolved.choices.map(item => item.key).sort(), ['bomb:3:1', 'triple_single:3:1']);
    // 跟一手三带一时，两种解释都能压；仍需选择
    const leadTriple = identify([c(4), c(4, 1), c(4, 2), c(5)], null)[0];
    const follow = resolvePlay([c(10), c(10, 1), c(10, 2), c(9)], 9, leadTriple);
    assert.ok(follow.choices);
    // 跟单张时只有炸弹能压
    const forced = resolvePlay([c(3), c(3, 1), c(3, 2), c(9)], 9, one(hand(15)));
    assert.equal(forced.combo.type, 'bomb');
    assert.equal(resolvePlay([c(3), c(4)], null, null).error, '这几张牌不能组成合法牌型');
    assert.match(resolvePlay(hand(4), null, one(hand(5))).error, /要大过/);
});

test('generatePlays only returns legal plays that beat the lead', () => {
    const myHand = hand(3, 4, 5, 6, 7, 9, 9, 11, 11, 11, 15, 16);
    const leads = [null, one(hand(8)), one(hand(10, 10)), one(hand(4, 5, 6, 7, 8)), one(hand(6, 6, 6, 3))];
    for (const lead of leads) {
        const plays = generatePlays(myHand, null, lead);
        for (const play of plays) {
            assert.ok(play.cards.every(card => myHand.includes(card)));
            const resolved = identify(play.cards, null).find(item => item.key === play.combo.key);
            assert.ok(resolved, `${play.combo.label} 应该能被识别`);
            if (lead) assert.ok(beats(play.combo, lead), `${play.combo.label} 应大过 ${lead.label}`);
        }
    }
    const followSingle = generatePlays(myHand, null, one(hand(14))).map(play => play.combo.key);
    assert.deepEqual(followSingle.sort(), ['single:15:1', 'single:16:1']);
    const followTriple = generatePlays(myHand, null, one(hand(6, 6, 6, 3))).map(play => play.combo.key);
    assert.deepEqual(followTriple, ['triple_single:11:1']);
    assert.deepEqual(generatePlays(hand(3, 4), null, one(hand(16, 17))), []);
    const leads2 = generatePlays(myHand).map(play => play.combo.key);
    assert.ok(leads2.includes('straight:3:5'));
    assert.ok(leads2.includes('triple_pair:11:1'));
});

test('generatePlays uses wilds to complete combos in laizi mode', () => {
    const wild = 12;
    const myHand = [c(5), c(5, 1), c(5, 2), c(12), c(7), c(8)];
    const plays = generatePlays(myHand, wild, one(hand(4, 4, 4, 4)));
    assert.equal(plays.length, 0, '软炸压不过硬炸');
    const vsTriple = generatePlays(myHand, wild, one(hand(3, 3, 3)));
    assert.ok(vsTriple.some(play => play.combo.key === 'triple:5:1'));
    const leadsWild = generatePlays(myHand, wild).map(play => play.combo.key);
    assert.ok(leadsWild.includes('bomb:5:1'));
});
