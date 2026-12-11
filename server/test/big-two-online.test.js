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

// 手工指定四家手牌的状态（其余字段与 createHandState 一致）
function stateWith(hands, { leaderSeat = null } = {}) {
    const state = engine.createHandState({ randomInt: seeded(1), leaderSeat });
    state.hands = hands.map(list => cards.sortCards(list));
    state.dealtHands = state.hands.map(list => list.slice());
    if (leaderSeat === null) {
        const diamond = state.hands.findIndex(list => list.includes(0));
        state.leaderSeat = diamond;
        state.currentSeat = diamond;
    }
    return state;
}

// 外面看得到的牌：只能是自己的手牌和出过的牌（结束后可见各家剩牌）
function visibleCards(view) {
    const ids = [];
    JSON.stringify(view, (key, value) => {
        if (['cards', 'remaining_cards'].includes(key) && Array.isArray(value)) ids.push(...value);
        return value;
    });
    return ids;
}

function assertViewPrivate(state, view, viewerSeat) {
    const allowed = new Set(viewerSeat === null ? [] : state.hands[viewerSeat]);
    state.history.forEach(entry => (entry.cards || []).forEach(card => allowed.add(card)));
    if (state.status === 'finished') state.hands.flat().forEach(card => allowed.add(card));
    visibleCards(view).forEach(card => assert.ok(allowed.has(card), `座位 ${viewerSeat} 不应看到牌 ${card}`));
    if (state.status !== 'finished') view.seats.forEach(seat => assert.equal(seat.remaining_cards, undefined));
}

test('first hand: diamond three holder leads and must include it', () => {
    const state = engine.createHandState({ randomInt: seeded(3) });
    const holder = state.hands.findIndex(list => list.includes(0));
    assert.equal(state.currentSeat, holder);
    assert.equal(state.requiredCard, 0);
    const other = state.hands[holder].find(card => card !== 0);
    assert.throws(() => engine.applyAction(state, holder, { action: 'play', cards: [other] }), /♦3/);
    assert.throws(() => engine.applyAction(state, holder, { action: 'pass' }), /首出/);
    assert.throws(() => engine.applyAction(state, (holder + 1) % 4, { action: 'play', cards: [state.hands[(holder + 1) % 4][0]] }), /还没轮到你/);
    engine.applyAction(state, holder, { action: 'play', cards: [0] });
    assert.equal(state.requiredCard, null);
    assert.equal(state.currentSeat, (holder + 1) % 4);
});

test('later hands: previous winner leads with no required card', () => {
    const state = engine.createHandState({ randomInt: seeded(5), leaderSeat: 2 });
    assert.equal(state.currentSeat, 2);
    assert.equal(state.requiredCard, null);
    const anyCard = state.hands[2].find(card => card !== 0);
    engine.applyAction(state, 2, { action: 'play', cards: [anyCard] });
    assert.equal(state.currentSeat, 3);
});

test('play validation: own cards, legal shape, same size and stronger', () => {
    const state = stateWith([
        hand('d3 c3 d4 d5 d6 d7 d8 d9 d10 dJ dQ dK dA'),
        hand('c4 c5 c6 c7 c8 c9 c10 cJ cQ cK cA c2 s3'),
        hand('h3 h4 h5 h6 h7 h8 h9 h10 hJ hQ hK hA h2'),
        hand('s4 s5 s6 s7 s8 s9 s10 sJ sQ sK sA s2 d2'),
    ]);
    assert.throws(() => engine.applyAction(state, 0, { action: 'play', cards: [c('c4')] }), /自己手里/);
    assert.throws(() => engine.applyAction(state, 0, { action: 'play', cards: [] }), /选择/);
    assert.throws(() => engine.applyAction(state, 0, { action: 'play', cards: [0, 0] }), /选择/);
    assert.throws(() => engine.applyAction(state, 0, { action: 'play', cards: [0, c('d4')] }), /合法牌型/);
    engine.applyAction(state, 0, { action: 'play', cards: hand('d3 c3') });
    assert.throws(() => engine.applyAction(state, 1, { action: 'play', cards: [c('c4')] }), /同样张数/);
    assert.throws(() => engine.applyAction(state, 1, { action: 'nope' }), /未知/);
    engine.applyAction(state, 1, { action: 'pass' });
    assert.throws(() => engine.applyAction(state, 2, { action: 'play', cards: [c('h3')] }), /同样张数/);
    engine.applyAction(state, 2, { action: 'pass' });
    engine.applyAction(state, 3, { action: 'play', cards: hand('s2 d2') });
    assert.equal(state.lead.seat_index, 3);
    assert.equal(state.lead.combo.type, 'pair');
});

test('three passes return the lead to the last player; passing does not lock you out', () => {
    const state = stateWith([
        hand('d3 d4 d5 d6 d7 d8 d9 d10 dJ dQ dK dA d2'),
        hand('c3 c4 c5 c6 c7 c8 c9 c10 cJ cQ cK cA c2'),
        hand('h3 h4 h5 h6 h7 h8 h9 h10 hJ hQ hK hA h2'),
        hand('s3 s4 s5 s6 s7 s8 s9 s10 sJ sQ sK sA s2'),
    ]);
    engine.applyAction(state, 0, { action: 'play', cards: [c('d3')] });
    engine.applyAction(state, 1, { action: 'pass' });
    engine.applyAction(state, 2, { action: 'play', cards: [c('h5')] });
    engine.applyAction(state, 3, { action: 'pass' });
    engine.applyAction(state, 0, { action: 'pass' });
    // 1 号刚才不要过，这一轮仍可再出
    engine.applyAction(state, 1, { action: 'play', cards: [c('c6')] });
    engine.applyAction(state, 2, { action: 'pass' });
    engine.applyAction(state, 3, { action: 'pass' });
    assert.ok(state.lead);
    engine.applyAction(state, 0, { action: 'pass' });
    assert.equal(state.lead, null, '三家不要后清空');
    assert.equal(state.currentSeat, 1, '最后出牌的人重新首出');
    assert.throws(() => engine.applyAction(state, 1, { action: 'pass' }), /首出/);
    engine.applyAction(state, 1, { action: 'play', cards: [c('c3')] });
    assert.equal(state.currentSeat, 2);
});

test('hand finishes when someone plays out; settlement counts cards and twos', () => {
    const state = stateWith([
        hand('d3'),
        hand('c3 c4 c5 c6 c7 c8 c9 c10 cJ cQ cK cA c2'),
        hand('h2 s2 d2'),
        hand('s3 s4'),
    ]);
    engine.applyAction(state, 0, { action: 'play', cards: [c('d3')] });
    assert.equal(state.status, 'finished');
    assert.equal(state.winnerSeat, 0);
    assert.equal(state.currentSeat, null);
    assert.throws(() => engine.applyAction(state, 1, { action: 'pass' }), /结束/);
    assert.deepEqual(engine.settlementInput(state), [
        { seat_index: 0, remaining_cards: 0, caught_twos: 0 },
        { seat_index: 1, remaining_cards: 13, caught_twos: 1 },
        { seat_index: 2, remaining_cards: 3, caught_twos: 3 },
        { seat_index: 3, remaining_cards: 2, caught_twos: 0 },
    ]);
    const view = engine.buildSeatView(state, 3);
    assert.equal(view.hand.winner_seat, 0);
    assert.deepEqual(view.seats[2].remaining_cards, cards.sortCards(hand('h2 s2 d2')));
    assert.equal(view.seats[2].caught_twos, 3);
    const unfinished = engine.createHandState({ randomInt: seeded(9) });
    assert.throws(() => engine.settlementInput(unfinished), /还没结束/);
});

test('buildSeatView only exposes own cards and played cards', () => {
    const state = engine.createHandState({ randomInt: seeded(21) });
    for (let step = 0; step < 12 && state.status === 'playing'; step += 1) {
        const seat = state.currentSeat;
        engine.applyAction(state, seat, bot.decide(engine.buildSeatView(state, seat), 'normal'));
        [0, 1, 2, 3, null].forEach(viewer => {
            const view = engine.buildSeatView(state, viewer);
            assertViewPrivate(state, view, viewer);
            if (viewer === null) assert.equal(view.me, null);
            else assert.deepEqual(view.me.cards, cards.sortCards(state.hands[viewer]));
            assert.equal(JSON.stringify(view).includes('dealtHands'), false);
            assert.equal(view.hands, undefined);
        });
    }
    // 视图是拷贝：改视图不影响状态
    const view = engine.buildSeatView(state, 0);
    view.me.cards.push(99);
    view.hand.history.forEach(item => item.cards?.push(99));
    assert.ok(!state.hands[0].includes(99));
    state.history.forEach(item => assert.ok(!(item.cards || []).includes(99)));
});

test('fallback action is always legal', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
        const state = engine.createHandState({ randomInt: seeded(seed) });
        let guard = 0;
        while (state.status === 'playing' && guard < 400) {
            guard += 1;
            engine.applyAction(state, state.currentSeat, engine.fallbackAction(state, state.currentSeat), { actor: 'auto' });
        }
        assert.equal(state.status, 'finished');
    }
});
