// 短牌德州（36 张、Triton 规则、前注 + 按钮盲）纯引擎测试
const test = require('node:test');
const assert = require('node:assert/strict');
const {
    applyAction,
    buildSeatView,
    compareEvaluations,
    createDeck,
    evaluateHand,
    evaluateStrength,
    getLegalActions,
    shuffleDeck,
    startHand,
} = require('../texas-holdem-engine');

const SD = 'short_deck';
const cards = text => text.split(' ');
const evaluate = text => evaluateHand(cards(text), SD);
const seat = (id, index, stack) => ({ seat_id: id, seat_index: index, stack });
const act = (state, type, amount) => applyAction(state, state.current_seat_id, { type, amount });

// 按引擎发牌顺序构造短牌牌堆：holes 按“庄位左手第一位起”的顺序给出
function stackDeck(holes, board = []) {
    const used = new Set([...holes.flat(), ...board]);
    const filler = createDeck(SD).filter(card => !used.has(card));
    const deck = [];
    holes.forEach(hole => deck.push(hole[0]));
    holes.forEach(hole => deck.push(hole[1]));
    const take = () => filler.shift();
    const [f1, f2, f3, turn, river] = board;
    deck.push(take(), f1 || take(), f2 || take(), f3 || take(), take(), turn || take(), take(), river || take());
    return [...deck, ...filler];
}

test('short deck has 36 unique cards from 6 to A', () => {
    const deck = createDeck(SD);
    assert.equal(deck.length, 36);
    assert.equal(new Set(deck).size, 36);
    assert.equal(deck.some(card => '2345'.includes(card[0])), false);
    assert.equal(createDeck().length, 52);
});

test('Triton ranking: flush beats full house, trips beat straight', () => {
    const ordered = [
        ['6c 8d Th Qs Ad 7c Js', '高牌'],
        ['6c 6d 9h Js Kd 7c Qs', '一对'],
        ['6c 6d 9h 9s Kd 7c Qs', '两对'],
        ['Ah 6c 7d 8s 9h Kc Qd', '顺子'],
        ['6c 6d 6h 9s Kd 7c Qs', '三条'],
        ['6c 6d 6h 9s 9d 7c Qs', '葫芦'],
        ['6h 8h Th Qh Ah 7c 9s', '同花'],
        ['6c 6d 6h 6s Kd 7c Qs', '四条'],
        ['6h 7h 8h 9h Th Kc Qs', '同花顺'],
    ];
    const evaluations = ordered.map(([text, name]) => {
        const evaluation = evaluate(text);
        assert.equal(evaluation.name, name, text);
        return evaluation;
    });
    for (let i = 1; i < evaluations.length; i += 1) {
        assert.ok(compareEvaluations(evaluations[i], evaluations[i - 1]) > 0, `${ordered[i][1]} > ${ordered[i - 1][1]}`);
    }
});

test('A-6-7-8-9 is the lowest straight in short deck and loses to 6-7-8-9-T', () => {
    const wheel = evaluate('Ah 6c 7d 8s 9h Kc Jd');
    assert.equal(wheel.name, '顺子');
    assert.deepEqual(wheel.values, [9]);
    const six = evaluate('6c 7d 8s 9h Td Kc Qd');
    assert.ok(compareEvaluations(six, wheel) > 0);
    const steelWheel = evaluate('Ah 6h 7h 8h 9h Kc Qd');
    assert.equal(steelWheel.name, '同花顺');
    assert.deepEqual(steelWheel.values, [9]);
    // 标准德州里同样 5 张不是顺子
    assert.equal(evaluateHand(cards('Ah 6c 7d 8s 9h'), 'holdem').name, '高牌');
});

test('short deck direct evaluator agrees with exhaustive evaluation', () => {
    for (let i = 0; i < 3000; i += 1) {
        const hand = shuffleDeck(createDeck(SD)).slice(0, 5 + (i % 3));
        const exhaustive = evaluateHand(hand, SD);
        const direct = evaluateStrength(hand, SD);
        assert.equal(direct.category, exhaustive.category, hand.join(' '));
        assert.equal(direct.power, exhaustive.power, hand.join(' '));
        assert.deepEqual(direct.values, exhaustive.values, hand.join(' '));
    }
    // 同时有葫芦和同花、同时有三条和顺子
    ['Ah Kh Qh 9h Ad Ac Kc', '9h 9d 9c Ts Jd Qc 8s', 'Ah 6h 7h 8h 9h 9c 9d'].forEach(text => {
        const hand = cards(text);
        const { category, values, power } = evaluateHand(hand, SD);
        assert.deepEqual(evaluateStrength(hand, SD), { category, values, power }, text);
    });
});

test('antes go to the pot only, button posts the button blind and acts last preflop', () => {
    const players = [seat(1, 0, 1000), seat(2, 1, 1000), seat(3, 2, 1000), seat(4, 3, 1000)];
    let state = startHand({ players, buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck: shuffleDeck(createDeck(SD)), variant: SD });
    assert.equal(state.variant, SD);
    assert.equal(state.button_blind_seat_id, 1);
    assert.equal(state.small_blind_seat_id, null);
    assert.equal(state.big_blind_seat_id, null);
    // 每人前注 10、庄位再加按钮盲 20
    assert.deepEqual(state.players.map(p => p.total), [30, 10, 10, 10]);
    assert.deepEqual(state.players.map(p => p.bet), [20, 0, 0, 0]);
    assert.deepEqual(state.players.map(p => p.forced), [30, 10, 10, 10]);
    assert.deepEqual(state.actions.map(a => a.type), ['ante', 'ante', 'ante', 'ante', 'button_blind']);
    assert.equal(buildSeatView(state, 2).pot_total, 60);
    // 翻牌前庄位左边先行动，需跟 20
    assert.equal(state.current_seat_id, 2);
    const legal = getLegalActions(state, 2);
    assert.equal(legal.call_amount, 20);
    assert.equal(legal.min_to, 40);
    state = act(state, 'call');
    state = act(state, 'call');
    state = act(state, 'call');
    // 庄位最后：可以过牌
    assert.equal(state.current_seat_id, 1);
    assert.equal(getLegalActions(state, 1).can_check, true);
    state = act(state, 'check');
    assert.equal(state.street, 'flop');
    // 翻牌后庄位左边第一位先行动；最小下注 = 按钮盲
    assert.equal(state.current_seat_id, 2);
    assert.equal(getLegalActions(state, 2).min_to, 20);
});

test('heads-up short deck: non-button acts first on every street', () => {
    const players = [seat(1, 0, 500), seat(2, 1, 500)];
    let state = startHand({ players, buttonSeatIndex: 1, smallBlind: 5, bigBlind: 10, deck: shuffleDeck(createDeck(SD)), variant: SD });
    assert.equal(state.button_blind_seat_id, 2);
    assert.equal(state.current_seat_id, 1);
    state = act(state, 'call');
    assert.equal(state.current_seat_id, 2);
    state = act(state, 'check');
    assert.equal(state.street, 'flop');
    assert.equal(state.current_seat_id, 1);
});

test('everyone folding to the button gives it the antes', () => {
    const players = [seat(1, 0, 100), seat(2, 1, 100), seat(3, 2, 100)];
    let state = startHand({ players, buttonSeatIndex: 0, smallBlind: 5, bigBlind: 10, deck: shuffleDeck(createDeck(SD)), variant: SD });
    state = act(state, 'fold');
    state = act(state, 'fold');
    assert.equal(state.street, 'complete');
    assert.equal(state.result.uncontested, true);
    // 庄位拿回自己的 15，并赢得两人前注 10
    assert.deepEqual(state.players.map(p => p.stack), [110, 95, 95]);
});

test('a player who cannot cover the ante is all-in with a side pot', () => {
    const players = [seat(1, 0, 1000), seat(2, 1, 6), seat(3, 2, 1000)];
    // 发牌顺序从庄位左边：座位 2（KK）、3（QQ）、1（AA）
    const deck = stackDeck([['Kc', 'Kd'], ['Qc', 'Qd'], ['Ac', 'Ad']], ['6h', '7s', '9d', 'Tc', 'Jh']);
    let state = startHand({ players, buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck, variant: SD });
    const short = state.players.find(p => p.seat_id === 2);
    assert.equal(short.total, 6);
    assert.equal(short.all_in, true);
    // 座位 2 已全下，下一位是座位 3
    assert.equal(state.current_seat_id, 3);
    state = act(state, 'call');
    state = act(state, 'check');
    while (state.street !== 'complete') state = act(state, 'check');
    const total = state.players.reduce((sum, p) => sum + p.stack, 0);
    assert.equal(total, 2006);
    // 主池 = 3 × 6 = 18，座位 2（KK）在主池里输给座位 1（AA）
    assert.equal(state.result.pots[0].amount, 18);
    assert.ok(state.result.payouts[1] > 0);
    assert.equal(state.result.payouts[2] || 0, 0);
});

test('short deck showdown uses Triton order and seat view never leaks the deck', () => {
    // 单挑庄位是座位 1，发牌从座位 2 开始。座位 2：A 高同花；座位 1：K 葫芦。短牌同花赢
    const deck = stackDeck([['Ah', 'Th'], ['Kd', 'Ks']], ['9h', '7h', '6h', 'Kc', '9c']);
    let state = startHand({ players: [seat(1, 0, 500), seat(2, 1, 500)], buttonSeatIndex: 0, smallBlind: 5, bigBlind: 10, deck, variant: SD });
    while (state.street !== 'complete') {
        const legal = getLegalActions(state, state.current_seat_id);
        state = act(state, legal.can_check ? 'check' : 'call');
    }
    assert.equal(state.result.hands[2].name, '同花');
    // 输家（葫芦）按亮牌规则自动盖牌
    assert.equal(evaluate('Kd Ks 9h 7h 6h Kc 9c').name, '葫芦');
    // 底池 = 两人前注 5 + 按钮盲 10 及跟注 10
    assert.equal(state.result.payouts[2], 30);
    const spectator = JSON.stringify(buildSeatView(startHand({ players: [seat(1, 0, 500), seat(2, 1, 500)], buttonSeatIndex: 0, smallBlind: 5, bigBlind: 10, deck: shuffleDeck(createDeck(SD)), variant: SD }), null));
    assert.equal(spectator.includes('"deck"'), false);
    assert.equal(JSON.parse(spectator).variant, SD);
});

test('standard holdem still posts small/big blinds when variant is omitted', () => {
    const state = startHand({ players: [seat(1, 0, 100), seat(2, 1, 100), seat(3, 2, 100)], buttonSeatIndex: 0, smallBlind: 5, bigBlind: 10, deck: shuffleDeck(createDeck()) });
    assert.equal(state.variant, 'holdem');
    assert.deepEqual(state.actions.map(a => a.type), ['small_blind', 'big_blind']);
    assert.equal(buildSeatView(state, 1).variant, 'holdem');
});
