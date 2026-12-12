const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../dou-dizhu-online');

const c = (rank, suit = 0) => (rank === 16 ? 52 : rank === 17 ? 53 : (rank - 3) * 4 + suit);

// 构造一个确定的残局：直接改写手牌，便于验证出牌流程
function fixedState(overrides = {}) {
    const state = engine.createHandState({ variant: 'classic', firstBidder: 0, randomInt: () => 0 });
    return Object.assign(state, overrides);
}

test('bidding: higher bids only, 3 wins immediately, bottom cards go to the landlord', () => {
    const state = engine.createHandState({ firstBidder: 1 });
    assert.throws(() => engine.applyAction(state, 0, { action: 'bid', value: 1 }), /还没轮到你/);
    engine.applyAction(state, 1, { action: 'bid', value: 2 });
    assert.throws(() => engine.applyAction(state, 2, { action: 'bid', value: 1 }), /更高/);
    assert.throws(() => engine.applyAction(state, 2, { action: 'bid', value: 4 }), /1-3/);
    const bottom = state.bottom.slice();
    engine.applyAction(state, 2, { action: 'bid', value: 3 });
    assert.equal(state.status, 'playing');
    assert.equal(state.landlordSeat, 2);
    assert.equal(state.hands[2].length, 20);
    bottom.forEach(card => assert.ok(state.hands[2].includes(card)));
    assert.equal(state.currentSeat, 2);
});

test('bidding: highest bid wins after three turns; all passes ask for a redeal', () => {
    const state = engine.createHandState({ firstBidder: 0 });
    engine.applyAction(state, 0, { action: 'bid', value: 1 });
    engine.applyAction(state, 1, { action: 'bid', value: 0 });
    engine.applyAction(state, 2, { action: 'bid', value: 2 });
    assert.equal(state.landlordSeat, 2);
    assert.equal(state.bidValue, 2);

    const none = engine.createHandState({ firstBidder: 2 });
    engine.applyAction(none, 2, { action: 'bid', value: 0 });
    engine.applyAction(none, 0, { action: 'bid', value: 0 });
    engine.applyAction(none, 1, { action: 'bid', value: 0 });
    assert.equal(none.status, 'redeal');
});

test('laizi reveals a wild rank only after the landlord is decided', () => {
    const state = engine.createHandState({ variant: 'laizi', firstBidder: 0, randomInt: () => 4 });
    assert.equal(engine.buildSeatView(state, 1).hand.wild_rank, null);
    assert.equal(engine.buildSeatView(state, 1).hand.bottom_cards, null);
    engine.applyAction(state, 0, { action: 'bid', value: 3 }, { randomInt: () => 4 });
    assert.equal(state.wildRank, 7);
    assert.equal(engine.buildSeatView(state, 1).hand.wild_rank, 7);
    assert.equal(engine.buildSeatView(state, 1).hand.bottom_cards.length, 3);
});

test('only farmers who never got a bidding turn may double', () => {
    // 座位 0 直接叫 3 分：座位 1、2 都没轮到叫分，两人都能加倍，地主不能
    const state = engine.createHandState({ doublingEnabled: true, firstBidder: 0 });
    engine.applyAction(state, 0, { action: 'bid', value: 3 });
    assert.equal(state.status, 'doubling');
    assert.deepEqual(engine.buildSeatView(state, 1).seats.map(seat => seat.can_double), [false, true, true]);
    assert.throws(() => engine.applyAction(state, 0, { action: 'double', value: 1 }), /没轮到叫分/);
    engine.applyAction(state, 2, { action: 'double', value: 1 });
    assert.throws(() => engine.applyAction(state, 2, { action: 'double', value: 0 }), /已经选过/);
    assert.equal(state.status, 'doubling');
    engine.applyAction(state, 1, { action: 'double', value: 1 });
    assert.equal(state.status, 'playing');
    assert.equal(state.currentSeat, 0);
    assert.deepEqual(engine.settlementInput(Object.assign(state, { status: 'finished', winnerCamp: 'landlord', springType: 'none' })).extraDoubles, [0, 1, 1]);

    // 座位 0 不叫、座位 1 叫 3 分：座位 0 叫过分，只有座位 2 能加倍
    const second = engine.createHandState({ doublingEnabled: true, firstBidder: 0 });
    engine.applyAction(second, 0, { action: 'bid', value: 0 });
    engine.applyAction(second, 1, { action: 'bid', value: 3 });
    assert.deepEqual(engine.buildSeatView(second, null).seats.map(seat => seat.can_double), [false, false, true]);
    assert.throws(() => engine.applyAction(second, 0, { action: 'double', value: 1 }), /没轮到叫分/);
    engine.applyAction(second, 2, { action: 'double', value: 0 });
    assert.equal(second.status, 'playing');

    // 三个人都叫过分：没人能加倍，直接出牌
    const third = engine.createHandState({ doublingEnabled: true, firstBidder: 0 });
    engine.applyAction(third, 0, { action: 'bid', value: 1 });
    engine.applyAction(third, 1, { action: 'bid', value: 0 });
    engine.applyAction(third, 2, { action: 'bid', value: 2 });
    assert.equal(third.status, 'playing');
    assert.equal(third.landlordSeat, 2);
    assert.deepEqual(third.doubles, [0, 0, 0]);
});

test('playing: must lead, must beat, two passes return the lead', () => {
    const state = fixedState({
        status: 'playing', landlordSeat: 0, currentSeat: 0, bidValue: 1,
        hands: [[c(3), c(4), c(9)], [c(5), c(6)], [c(10), c(11)]],
    });
    assert.throws(() => engine.applyAction(state, 0, { action: 'pass' }), /首出/);
    assert.throws(() => engine.applyAction(state, 0, { action: 'play', cards: [c(5)] }), /自己手里/);
    assert.throws(() => engine.applyAction(state, 0, { action: 'play', cards: [c(3), c(4)] }), /合法牌型/);
    engine.applyAction(state, 0, { action: 'play', cards: [c(3)] });
    assert.throws(() => engine.applyAction(state, 2, { action: 'play', cards: [c(10)] }), /还没轮到你/);
    engine.applyAction(state, 1, { action: 'play', cards: [c(5)] });
    assert.throws(() => engine.applyAction(state, 2, { action: 'play', cards: [c(10), c(11)] }), /合法牌型/);
    engine.applyAction(state, 2, { action: 'pass' });
    engine.applyAction(state, 0, { action: 'pass' });
    assert.equal(state.lead, null, '两家不出后由出牌者重新首出');
    assert.equal(state.currentSeat, 1);
    assert.throws(() => engine.applyAction(state, 1, { action: 'pass' }), /首出/);
});

test('finishing detects winner camp, spring and reverse spring', () => {
    const spring = fixedState({
        status: 'playing', landlordSeat: 0, currentSeat: 0, bidValue: 3,
        hands: [[c(3)], [c(5)], [c(6)]],
    });
    engine.applyAction(spring, 0, { action: 'play', cards: [c(3)] });
    assert.equal(spring.status, 'finished');
    assert.equal(spring.winnerCamp, 'landlord');
    assert.equal(spring.springType, 'spring');

    const reverse = fixedState({
        status: 'playing', landlordSeat: 0, currentSeat: 0, bidValue: 1,
        hands: [[c(3), c(4)], [c(5), c(7)], [c(6)]],
    });
    engine.applyAction(reverse, 0, { action: 'play', cards: [c(3)] });
    engine.applyAction(reverse, 1, { action: 'play', cards: [c(5)] });
    engine.applyAction(reverse, 2, { action: 'pass' });
    engine.applyAction(reverse, 0, { action: 'pass' });
    engine.applyAction(reverse, 1, { action: 'play', cards: [c(7)] });
    assert.equal(reverse.winnerCamp, 'farmers');
    assert.equal(reverse.springType, 'reverse_spring');

    const normal = fixedState({
        status: 'playing', landlordSeat: 1, currentSeat: 0, bidValue: 1,
        hands: [[c(3), c(12), c(14)], [c(5), c(13), c(4), c(8)], [c(6)]],
    });
    engine.applyAction(normal, 0, { action: 'play', cards: [c(3)] });
    engine.applyAction(normal, 1, { action: 'play', cards: [c(5)] });
    engine.applyAction(normal, 2, { action: 'pass' });
    engine.applyAction(normal, 0, { action: 'play', cards: [c(12)] });
    engine.applyAction(normal, 1, { action: 'play', cards: [c(13)] });
    engine.applyAction(normal, 2, { action: 'pass' });
    engine.applyAction(normal, 0, { action: 'pass' });
    engine.applyAction(normal, 1, { action: 'play', cards: [c(4)] });
    engine.applyAction(normal, 2, { action: 'play', cards: [c(6)] });
    assert.equal(normal.winnerCamp, 'farmers');
    assert.equal(normal.springType, 'none');
});

test('bomb units: classic counts 1 each; laizi counts soft 1, hard and rocket 2', () => {
    const classic = fixedState({
        status: 'playing', landlordSeat: 0, currentSeat: 0,
        hands: [[c(4), c(4, 1), c(4, 2), c(4, 3), c(3)], [c(16), c(17), c(5)], [c(6)]],
    });
    engine.applyAction(classic, 0, { action: 'play', cards: [c(4), c(4, 1), c(4, 2), c(4, 3)] });
    engine.applyAction(classic, 1, { action: 'play', cards: [c(16), c(17)] });
    assert.deepEqual(classic.bombUnits, [1, 1, 0]);
    assert.equal(engine.currentMultiplier(classic), 4);

    const laizi = fixedState({
        variant: 'laizi', wildRank: 9, status: 'playing', landlordSeat: 0, currentSeat: 0,
        hands: [[c(3), c(3, 1), c(3, 2), c(9), c(5)], [c(10), c(10, 1), c(10, 2), c(10, 3), c(6)], [c(16), c(17), c(7)]],
    });
    assert.throws(() => engine.applyAction(laizi, 0, { action: 'play', cards: [c(3), c(3, 1), c(3, 2), c(9)] }), error => {
        assert.ok(error.details.choices.length === 2);
        return true;
    });
    engine.applyAction(laizi, 0, { action: 'play', cards: [c(3), c(3, 1), c(3, 2), c(9)], comboKey: 'bomb:3:1' });
    engine.applyAction(laizi, 1, { action: 'play', cards: [c(10), c(10, 1), c(10, 2), c(10, 3)] });
    engine.applyAction(laizi, 2, { action: 'play', cards: [c(16), c(17)] });
    assert.deepEqual(laizi.bombUnits, [1, 2, 2]);
});

test('seat views hide other hands, the deck and the bottom until it is revealed', () => {
    const state = engine.createHandState({ firstBidder: 0 });
    const view = engine.buildSeatView(state, 1);
    assert.deepEqual(view.me.cards, state.hands[1]);
    assert.equal(view.hand.bottom_cards, null);
    const text = JSON.stringify(view);
    assert.doesNotMatch(text, /dealtHands|"hands"|"bottom"/);
    for (const card of [...state.hands[0], ...state.hands[2], ...state.bottom]) {
        assert.ok(!view.me.cards.includes(card));
    }
    view.seats.forEach(seat => assert.equal(seat.remaining_cards, undefined));
    const spectator = engine.buildSeatView(state, null);
    assert.equal(spectator.me, null);
    assert.deepEqual(spectator.seats.map(seat => seat.card_count), [17, 17, 17]);
});

test('finished views reveal everyone\'s remaining cards', () => {
    const state = fixedState({
        status: 'playing', landlordSeat: 0, currentSeat: 0,
        hands: [[c(3)], [c(5), c(8)], [c(6)]],
    });
    engine.applyAction(state, 0, { action: 'play', cards: [c(3)] });
    const view = engine.buildSeatView(state, null);
    assert.deepEqual(view.seats[1].remaining_cards, [c(8), c(5)]);
    assert.equal(view.hand.winner_camp, 'landlord');
});

test('fallback action is always legal', () => {
    const state = fixedState({
        status: 'playing', landlordSeat: 0, currentSeat: 0,
        hands: [[c(3), c(4)], [c(5), c(8)], [c(6)]],
    });
    const lead = engine.fallbackAction(state, 0);
    engine.applyAction(state, 0, lead);
    assert.deepEqual(state.lead.cards, [c(3)]);
    const follow = engine.fallbackAction(state, 1);
    assert.equal(follow.action, 'pass');
    engine.applyAction(state, 1, follow);
});

test('landlord surrender: only the landlord, only after the second play, farmers win and their held bombs count', () => {
    const quad = rank => [c(rank), c(rank, 1), c(rank, 2), c(rank, 3)];
    const state = fixedState({
        status: 'playing', landlordSeat: 0, currentSeat: 0, bidValue: 2,
        // 地主手里有一个炸弹（7777，不算）；农民一手里有 8888 和王炸，农民二手里有 9999
        hands: [[c(3), c(4), ...quad(7)], [...quad(8), c(16), c(17), c(5)], [...quad(9), c(6)]],
    });
    assert.throws(() => engine.applyAction(state, 0, { action: 'surrender' }), /出过第二手/);
    engine.applyAction(state, 0, { action: 'play', cards: [c(3)] });
    assert.throws(() => engine.applyAction(state, 0, { action: 'surrender' }), /出过第二手/, '只出过一手不能投降');
    engine.applyAction(state, 1, { action: 'pass' });
    engine.applyAction(state, 2, { action: 'pass' });
    engine.applyAction(state, 0, { action: 'play', cards: [c(4)] });
    assert.throws(() => engine.applyAction(state, 1, { action: 'surrender' }), /只有地主/);
    // 不必轮到自己：现在轮到座位 1，地主照样能投降
    engine.applyAction(state, 0, { action: 'surrender' });
    assert.equal(state.status, 'finished');
    assert.equal(state.winnerCamp, 'farmers');
    assert.equal(state.winnerSeat, null);
    assert.deepEqual(state.bombUnits, [0, 2, 1]);
    assert.equal(state.springType, 'none', '出过两手才能投降，不会是反春天');
    assert.equal(engine.currentMultiplier(state), 2 ** 3);
    assert.equal(state.history.at(-1).action, 'surrender');
    assert.deepEqual(engine.settlementInput(state).bombUnits, [0, 2, 1]);
    const view = engine.buildSeatView(state, 1);
    assert.deepEqual(view.hand.surrender, { seat_index: 0, held_bomb_units: [0, 2, 1] });
    assert.throws(() => engine.applyAction(state, 0, { action: 'surrender' }), /不是出牌阶段/);

    // 癞子玩法里农民手里的硬炸、王炸各记 2 次，不用癞子凑软炸
    const laizi = fixedState({
        variant: 'laizi', wildRank: 9, status: 'playing', landlordSeat: 0, currentSeat: 0, bidValue: 1,
        hands: [[c(3), c(4), c(5)], [...quad(10), c(11), c(11, 1), c(11, 2), c(9), c(6)], [c(16), c(17), c(7), c(12)]],
    });
    engine.applyAction(laizi, 0, { action: 'play', cards: [c(3)] });
    engine.applyAction(laizi, 1, { action: 'pass' });
    engine.applyAction(laizi, 2, { action: 'pass' });
    engine.applyAction(laizi, 0, { action: 'play', cards: [c(4)] });
    engine.applyAction(laizi, 0, { action: 'surrender' });
    assert.deepEqual(laizi.bombUnits, [0, 2, 2]);
    assert.equal(laizi.springType, 'none');
    assert.equal(engine.buildSeatView(laizi, null).hand.surrender.seat_index, 0);
    assert.equal(engine.buildSeatView(fixedState(), 0).hand.surrender, null);
});
