const test = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../big-two-cards');
const engine = require('../big-two-online');
const bot = require('../big-two-bot');

const SUIT = { d: 0, c: 1, h: 2, s: 3 };
const RANK = { 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14, 2: 15 };
const c = (text) => cards.cardId(RANK[text.slice(1)], SUIT[text[0]]);
const hand = (text) => text.split(/\s+/).filter(Boolean).map(c);

function seeded(seed) {
    let value = seed;
    return (max) => { value = (value * 1103515245 + 12345) % 2147483648; return value % max; };
}

function deepFreeze(value) {
    if (value && typeof value === 'object') {
        Object.values(value).forEach(deepFreeze);
        Object.freeze(value);
    }
    return value;
}

// 构造一个视图：me 的手牌、各家张数、当前要压的牌、出牌记录
function viewOf({ mine, seat = 0, counts = [13, 13, 13, 13], lead = null, history = [], required = null }) {
    const leadCombo = lead ? cards.identify(lead.cards) : null;
    return {
        me: { seat_index: seat, cards: cards.sortCards(mine) },
        seats: counts.map((count, index) => ({ seat_index: index, card_count: index === seat ? mine.length : count, play_count: 0 })),
        hand: {
            status: 'playing',
            current_seat: seat,
            required_card: required,
            lead: lead ? { seat_index: lead.seat, cards: leadCombo.cards, combo: leadCombo } : null,
            pass_count: 0,
            history,
            winner_seat: null,
        },
    };
}

function assertLegal(view, decision) {
    assert.ok(decision.reason && /[一-龥]/.test(decision.reason), '理由是中文');
    const lead = view.hand.lead && view.hand.lead.seat_index !== view.me.seat_index ? view.hand.lead.combo : null;
    if (decision.action === 'pass') {
        assert.ok(lead, '首出不能不要');
        return;
    }
    assert.equal(decision.action, 'play');
    decision.cards.forEach(card => assert.ok(view.me.cards.includes(card), '只出自己的牌'));
    const resolved = cards.resolvePlay(decision.cards, lead, view.hand.required_card);
    assert.equal(resolved.error, undefined, resolved.error);
}

test('planHand splits every card exactly once and finds five-card hands', () => {
    const list = hand('d3 c4 h5 s6 d7 h9 c9 s9 dK cK sA h2 d2');
    const plan = bot.planHand(list);
    assert.deepEqual(plan.flatMap(item => item.cards).sort((a, b) => a - b), list.slice().sort((a, b) => a - b));
    plan.forEach(item => assert.ok(cards.identify(item.cards)));
    assert.ok(plan.some(item => item.combo.size === 5));
    assert.ok(plan.length <= 5, `拆成 ${plan.length} 手`);
    // 四张同点数在没有五张牌型时拆成两对，而不是四张
    const quadPlan = bot.planHand(hand('d8 c8 h8 s8'));
    assert.equal(quadPlan.length, 2);
    quadPlan.forEach(item => assert.equal(item.combo.type, 'pair'));
    for (let seed = 1; seed <= 40; seed += 1) {
        const sample = cards.shuffle(cards.createDeck(), seeded(seed)).slice(0, 13);
        const covered = bot.planHand(sample).flatMap(item => item.cards).sort((a, b) => a - b);
        assert.deepEqual(covered, sample.slice().sort((a, b) => a - b));
    }
});

test('unseenCards only uses own hand and played cards', () => {
    const view = viewOf({ mine: hand('d3 c3'), history: [{ seq: 1, seat_index: 1, action: 'play', cards: [c('s2')] }] });
    const unseen = bot.unseenCards(view);
    assert.equal(unseen.length, 49);
    assert.ok(!unseen.includes(c('s2')));
    assert.ok(!unseen.includes(c('d3')));
});

test('every level always returns a legal action over many full hands', () => {
    for (const level of bot.LEVELS) {
        for (let seed = 1; seed <= 12; seed += 1) {
            const state = engine.createHandState({ randomInt: seeded(seed * 31 + level.length) });
            let steps = 0;
            while (state.status === 'playing') {
                steps += 1;
                assert.ok(steps < 300, '一把应该能打完');
                const seat = state.currentSeat;
                const view = deepFreeze(engine.buildSeatView(state, seat));
                const decision = bot.decide(view, level);
                assertLegal(view, decision);
                const { reason, ...action } = decision;
                engine.applyAction(state, seat, action, { actor: 'bot', reason });
            }
            assert.equal(state.hands[state.winnerSeat].length, 0);
        }
    }
});

test('mixed levels at one table finish and stay fast', () => {
    const levels = ['easy', 'normal', 'hard', 'normal'];
    const started = Date.now();
    let decisions = 0;
    for (let seed = 100; seed < 120; seed += 1) {
        const state = engine.createHandState({ randomInt: seeded(seed) });
        while (state.status === 'playing') {
            const seat = state.currentSeat;
            const { reason, ...action } = bot.decide(engine.buildSeatView(state, seat), levels[seat]);
            engine.applyAction(state, seat, action, { actor: 'bot', reason });
            decisions += 1;
        }
    }
    const average = (Date.now() - started) / decisions;
    assert.ok(average < 40, `每步平均 ${average.toFixed(1)}ms`);
});

test('decision depends only on the seat view, never on hidden hands', () => {
    for (let seed = 1; seed <= 15; seed += 1) {
        const state = engine.createHandState({ randomInt: seeded(seed) });
        // 先打几步，制造出牌记录
        for (let step = 0; step < 6 && state.status === 'playing'; step += 1) {
            const seat = state.currentSeat;
            const { reason, ...action } = bot.decide(engine.buildSeatView(state, seat), 'normal');
            engine.applyAction(state, seat, action, { reason });
        }
        if (state.status !== 'playing') continue;
        const seat = state.currentSeat;
        // 把其他三家的手牌互相打乱（张数不变），视图应完全相同，决定也应相同
        const others = [0, 1, 2, 3].filter(index => index !== seat);
        const pool = cards.shuffle(others.flatMap(index => state.hands[index]), seeded(seed + 1000));
        const shuffled = JSON.parse(JSON.stringify(state));
        let offset = 0;
        others.forEach(index => {
            const size = state.hands[index].length;
            shuffled.hands[index] = cards.sortCards(pool.slice(offset, offset + size));
            offset += size;
        });
        const viewA = engine.buildSeatView(state, seat);
        const viewB = engine.buildSeatView(shuffled, seat);
        assert.deepEqual(viewA, viewB);
        for (const level of bot.LEVELS) assert.deepEqual(bot.decide(viewA, level), bot.decide(viewB, level));
    }
});

test('easy beats with the smallest card and leads the lowest single or pair', () => {
    const follow = bot.decide(viewOf({ mine: hand('d5 h9 s2 hK'), lead: { seat: 3, cards: [c('c8')] } }), 'easy');
    assert.deepEqual(follow.cards, [c('h9')]);
    const leadPair = bot.decide(viewOf({ mine: hand('d4 c4 h9 s2') }), 'easy');
    assert.deepEqual(leadPair.cards.sort((a, b) => a - b), [c('d4'), c('c4')]);
    const leadSingle = bot.decide(viewOf({ mine: hand('d4 c5 h9 s2') }), 'easy');
    assert.deepEqual(leadSingle.cards, [c('d4')]);
    const first = bot.decide(viewOf({ mine: hand('d3 c5 h9 s2'), required: 0 }), 'easy');
    assert.deepEqual(first.cards, [0]);
});

test('normal keeps twos for later and dumps five-card hands first', () => {
    // 有拆好的顺子：首出先走五张
    const lead = bot.decide(viewOf({ mine: hand('d4 c5 h6 s7 d8 hJ s2 dK') }), 'normal');
    assert.equal(cards.identify(lead.cards).type, 'straight');
    assert.match(lead.reason, /五张/);
    // 对手还有很多牌时，只有 2 能压就先不要
    const keep = bot.decide(viewOf({ mine: hand('d4 c6 h8 s2 d9 cJ hQ'), lead: { seat: 1, cards: [c('sA')] }, counts: [13, 11, 12, 12] }), 'normal');
    assert.equal(keep.action, 'pass');
    assert.match(keep.reason, /大牌/);
    // 简单档同样情况会直接用 2 压
    const easy = bot.decide(viewOf({ mine: hand('d4 c6 h8 s2 d9 cJ hQ'), lead: { seat: 1, cards: [c('sA')] }, counts: [13, 11, 12, 12] }), 'easy');
    assert.deepEqual(easy.cards, [c('s2')]);
});

test('normal and hard react when an opponent is about to finish', () => {
    // 有人只剩 1 张、另外两家也不多（放他走不划算）：跟单张时用最大的单张顶住
    const top = bot.decide(viewOf({ mine: hand('d5 h9 cQ s2 d7 c8'), lead: { seat: 2, cards: [c('d4')] }, counts: [6, 5, 1, 5] }), 'normal');
    assert.deepEqual(top.cards, [c('s2')]);
    // 有人只剩 1 张：首出不出单张
    const lead = bot.decide(viewOf({ mine: hand('d5 c5 h9 cQ s2 d7'), counts: [6, 5, 1, 5] }), 'normal');
    assert.ok(lead.cards.length > 1, lead.reason);
    // 第一手必须带方块 3
    const first = bot.decide(viewOf({ mine: hand('d3 c4 h5 s6 d7 sK'), required: 0 }), 'normal');
    assert.ok(first.cards.includes(0));
});

test('hard counts cards: plays what nobody can beat to keep control', () => {
    // 出牌记录里所有 2 和 A 以外的大牌都已出现：♠2 已经出过，♥2 在自己手里，外面最大的单张比 ♥2 小
    const history = [
        { seq: 1, seat_index: 1, action: 'play', cards: [c('s2')] },
    ];
    const mine = hand('h2 d4 c4 h4');
    const view = viewOf({ mine, history, counts: [4, 8, 8, 8] });
    const hard = bot.decide(view, 'hard');
    assert.deepEqual(hard.cards, [c('h2')], hard.reason);
    assert.match(hard.reason, /记牌/);
    const normal = bot.decide(view, 'normal');
    assert.notDeepEqual(normal.cards, [c('h2')], '普通档不记牌，先出三条');
});

test('endgame release: 下家报单, I hold few cards and the other two hold many, so let him go', () => {
    ['normal', 'hard'].forEach(level => {
        const mine = hand('d3 c5 h7 s9 dJ');
        // 我首出：放最小的单张
        const leadView = viewOf({ mine, counts: [0, 1, 10, 11] });
        assert.equal(bot.endgamePlan(leadView).mode, 'release');
        const lead = bot.decide(leadView, level);
        assertLegal(leadView, lead);
        assert.deepEqual(lead.cards, [c('d3')], level);
        assert.match(lead.reason, /放小单/);
        // 别人出单张：不顶，放他走
        const followView = viewOf({ mine, counts: [0, 1, 10, 11], lead: { seat: 3, cards: [c('h4')] } });
        const follow = bot.decide(followView, level);
        assert.equal(follow.action, 'pass', level);
        assert.match(follow.reason, /放他走/);
    });
});

test('endgame block: I would be caught heavily, so top the single and stop saving big cards', () => {
    ['normal', 'hard'].forEach(level => {
        // 我剩 9 张（×2），下家报单：要顶
        const mine = hand('d3 c5 h7 s9 dJ cQ hK sA s2');
        const view = viewOf({ mine, counts: [0, 1, 10, 11], lead: { seat: 3, cards: [c('h4')] } });
        assert.equal(bot.endgamePlan(view).mode, 'block');
        const move = bot.decide(view, level);
        assertLegal(view, move);
        assert.deepEqual(move.cards, [c('s2')], level);
        // 我首出、下家报单：不出单张以外没得选时从最大的单张出；有对子就出对子
        const leadView = viewOf({ mine: hand('d3 c5 h7 s7 dJ cQ hK sA s2'), counts: [0, 1, 10, 11] });
        const lead = bot.decide(leadView, level);
        assertLegal(leadView, lead);
        assert.ok(lead.cards.length > 1, `${level} 不应出单张给报单的人`);
    });
});

test('endgame block: an opponent with 3 cards left and I need many turns, so dump a pair of 2s instead of passing', () => {
    ['normal', 'hard'].forEach(level => {
        const mine = hand('d3 c5 h7 s9 dJ cQ h2 s2');
        const view = viewOf({ mine, counts: [0, 3, 10, 10], lead: { seat: 2, cards: hand('hK sK') } });
        assert.equal(bot.endgamePlan(view).mode, 'block');
        const move = bot.decide(view, level);
        assertLegal(view, move);
        assert.deepEqual(move.cards.slice().sort((a, b) => a - b), hand('h2 s2').sort((a, b) => a - b), level);
    });
});

test('no endgame when nobody is close to finishing, and easy never uses it', () => {
    const mine = hand('d3 c5 h7 s9 dJ');
    assert.equal(bot.endgamePlan(viewOf({ mine, counts: [0, 6, 10, 11] })), null);
    const easy = bot.decide(viewOf({ mine, counts: [0, 1, 10, 11], lead: { seat: 3, cards: [c('h4')] } }), 'easy');
    assert.equal(easy.action, 'play');
});
