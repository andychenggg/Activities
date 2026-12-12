const test = require('node:test');
const assert = require('node:assert/strict');
const {
    evaluateStrength,
    applyAction,
    applyAutoAction,
    buildSeatView,
    compareEvaluations,
    createDeck,
    evaluateHand,
    getLegalActions,
    shuffleDeck,
    startHand,
} = require('../texas-holdem-engine');

const cards = text => text.split(' ');
const evaluate = text => evaluateHand(cards(text));

// 按引擎发牌顺序构造牌堆：holes 按“按钮左手第一位起”的顺序给出
function stackDeck(holes, board = []) {
    const used = new Set([...holes.flat(), ...board]);
    const filler = createDeck().filter(card => !used.has(card));
    const deck = [];
    holes.forEach(hole => deck.push(hole[0]));
    holes.forEach(hole => deck.push(hole[1]));
    const take = () => filler.shift();
    const [f1, f2, f3, turn, river] = board;
    deck.push(take(), f1 || take(), f2 || take(), f3 || take(), take(), turn || take(), take(), river || take());
    return [...deck, ...filler];
}

function seat(id, index, stack) {
    return { seat_id: id, seat_index: index, stack };
}

function act(state, type, amount) {
    return applyAction(state, state.current_seat_id, { type, amount });
}

test('deck has 52 unique cards and shuffle uses the injected random source', () => {
    const deck = createDeck();
    assert.equal(deck.length, 52);
    assert.equal(new Set(deck).size, 52);
    const calls = [];
    const shuffled = shuffleDeck(deck, max => { calls.push(max); return 0; });
    assert.equal(shuffled.length, 52);
    assert.equal(new Set(shuffled).size, 52);
    assert.deepEqual(calls, Array.from({ length: 51 }, (_, i) => 52 - i));
    assert.notDeepEqual(shuffled, deck);
    assert.equal(new Set(shuffleDeck(deck)).size, 52);
});

test('hand categories rank in standard order with correct names', () => {
    const ordered = [
        ['2c 5d 9h Js Kd 3c 7s', '高牌'],
        ['2c 2d 9h Js Kd 3c 7s', '一对'],
        ['2c 2d 9h 9s Kd 3c 7s', '两对'],
        ['2c 2d 2h 9s Kd 3c 7s', '三条'],
        ['Ac 2d 3h 4s 5d 9c Js', '顺子'],
        ['6c 2d 3h 4s 5d 9c Js', '顺子'],
        ['2h 5h 9h Jh Kh 3c 7s', '同花'],
        ['2c 2d 2h 9s 9d 3c 7s', '葫芦'],
        ['2c 2d 2h 2s Kd 3c 7s', '四条'],
        ['Ah 2h 3h 4h 5h 9c Js', '同花顺'],
        ['Ah Kh Qh Jh Th 9c 2s', '皇家同花顺'],
    ];
    const evaluations = ordered.map(([hand, name]) => {
        const evaluation = evaluate(hand);
        assert.equal(evaluation.name, name, hand);
        assert.equal(evaluation.cards.length, 5);
        return evaluation;
    });
    for (let i = 1; i < evaluations.length; i += 1) {
        assert.ok(compareEvaluations(evaluations[i], evaluations[i - 1]) > 0, `${ordered[i][0]} > ${ordered[i - 1][0]}`);
    }
});

test('A-5 straight is the lowest straight and A plays high in broadway', () => {
    assert.deepEqual(evaluate('Ac 2d 3h 4s 5d Kc Qs').values, [5]);
    assert.deepEqual(evaluate('Ac Kd Qh Js Td 2c 3s').values, [14]);
    assert.ok(compareEvaluations(evaluate('2c 3d 4h 5s 6d Kc Kh'), evaluate('Ac 2d 3h 4s 5d Kc Qs')) > 0);
});

test('kickers decide pairs, two pair, trips and high card; identical best five ties', () => {
    assert.ok(compareEvaluations(evaluate('Ac Ad Kh 7s 5d 3c 2s'), evaluate('Ac Ad Qh 7s 5d 3c 2s')) > 0);
    assert.ok(compareEvaluations(evaluate('9c 9d 5h 5s Ad 3c 2s'), evaluate('9c 9d 5h 5s Kd 3c 2s')) > 0);
    assert.ok(compareEvaluations(evaluate('Tc Td 4h 4s 2d 3c 2s'), evaluate('9c 9d 8h 8s Ad 3c 2s')) > 0);
    assert.ok(compareEvaluations(evaluate('7c 7d 7h As 2d 3c 9s'), evaluate('7c 7d 7h Ks Qd 3c 9s')) > 0);
    assert.ok(compareEvaluations(evaluate('Ac Jd 9h 7s 5d 3c 2s'), evaluate('Ac Jd 9h 7s 4d 3c 2s')) > 0);
    assert.ok(compareEvaluations(evaluate('Kh Qh 9h 5h 3h 2c 2d'), evaluate('Kh Qh 9h 5h 2h 3c 4d')) > 0);
    assert.ok(compareEvaluations(evaluate('Qc Qd Qh 4s 4d 3c 2s'), evaluate('Jc Jd Jh As Ad 3c 2s')) > 0);
    assert.ok(compareEvaluations(evaluate('5c 5d 5h 5s Ad 3c 2s'), evaluate('5c 5d 5h 5s Kd Qc Js')) > 0);
    // 公共牌成最大牌：双方打平
    assert.equal(compareEvaluations(evaluate('Ac Kd Qh Js Td 2c 3s'), evaluate('Ac Kd Qh Js Td 4c 5s')), 0);
    // 两对取最大的两对，第三对不计
    assert.deepEqual(evaluate('Ac Ad Kh Ks Qd Qc 2s').values, [14, 13, 12]);
});

test('heads-up: button posts small blind, acts first preflop and last postflop', () => {
    const deck = stackDeck([['2c', '7d'], ['Ah', 'Kh']]);
    let state = startHand({ players: [seat(10, 0, 1000), seat(11, 1, 1000)], buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck });
    assert.equal(state.small_blind_seat_id, 10);
    assert.equal(state.big_blind_seat_id, 11);
    assert.equal(state.current_seat_id, 10);
    assert.deepEqual(state.players.find(p => p.seat_id === 11).hole, ['2c', '7d']); // 先发给按钮左手（大盲）
    state = act(state, 'call');
    // 大盲有选择权
    assert.equal(state.current_seat_id, 11);
    const legal = getLegalActions(state, 11);
    assert.equal(legal.can_check, true);
    assert.equal(legal.min_to, 40);
    state = act(state, 'check');
    assert.equal(state.street, 'flop');
    assert.equal(state.board.length, 3);
    assert.equal(state.current_seat_id, 11);
    state = act(state, 'check');
    assert.equal(state.current_seat_id, 10);
    state = act(state, 'bet', 40);
    state = act(state, 'fold');
    assert.equal(state.street, 'complete');
    assert.equal(state.result.uncontested, true);
    assert.equal(state.players.find(p => p.seat_id === 10).stack, 1020);
    assert.equal(state.players.find(p => p.seat_id === 11).stack, 980);
    // 未被跟注的赢家不亮牌
    assert.deepEqual(state.result.hands, {});
    assert.equal(state.players.some(p => p.shown), false);
    assert.equal(state.actions.some(action => action.type === 'uncalled_return' && action.amount === 40), true);
});

test('minimum raise is enforced and a short all-in does not reopen raising', () => {
    // 按钮 seat 0，小盲 1，大盲 2；行动顺序 0 → 1 → 2
    const deck = stackDeck([['2c', '3d'], ['4c', '5d'], ['6c', '7d']]);
    let state = startHand({ players: [seat(1, 0, 1000), seat(2, 1, 1000), seat(3, 2, 130)], buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck });
    assert.equal(state.current_seat_id, 1);
    assert.throws(() => act(state, 'raise', 30), /最少需要加注到 40/);
    state = act(state, 'raise', 100);       // 加注 80
    assert.equal(state.min_raise, 80);
    assert.equal(getLegalActions(state, 2).min_to, 180);
    state = act(state, 'call');             // 小盲跟到 100
    state = act(state, 'all_in');           // 大盲全下 130，只多 30，不足最小加注
    assert.equal(state.current_bet, 130);
    const opener = getLegalActions(state, 1);
    assert.equal(opener.can_raise, false);
    assert.equal(opener.call_amount, 30);
    assert.throws(() => act(state, 'raise', 300), /不能下注或加注/);
    state = act(state, 'call');
    state = act(state, 'call');
    assert.equal(state.street, 'flop');
    assert.equal(state.current_seat_id, 2); // 翻牌后从按钮左手第一位开始
});

test('multiway all-ins build side pots and early reveal runs the board out', () => {
    // 座位顺序：0(按钮) 1(小盲) 2(大盲) 3；按钮左手第一位是 seat 1
    const holes = [['Kc', 'Kd'], ['Ac', 'Ad'], ['Qc', 'Qd'], ['2s', '7h']];
    const deck = stackDeck(holes, ['3h', '8s', '9d', 'Jc', '4s']);
    let state = startHand({
        players: [seat(100, 0, 1000), seat(101, 1, 100), seat(102, 2, 300), seat(103, 3, 600)],
        buttonSeatIndex: 0, smallBlind: 5, bigBlind: 10, deck,
    });
    assert.equal(state.current_seat_id, 103);
    state = act(state, 'all_in');   // 103: 600
    state = act(state, 'fold');     // 100 按钮弃牌
    state = act(state, 'all_in');   // 101: 100
    state = act(state, 'all_in');   // 102: 300
    assert.equal(state.street, 'complete');
    assert.equal(state.early_reveal, true);
    assert.equal(state.board.length, 5);
    const potAmounts = state.result.pots.map(pot => pot.amount);
    // 主池 100×3，边池 200×2，103 多出的 300 无人跟注被退回
    assert.deepEqual(potAmounts, [300, 400]);
    assert.equal(state.result.payouts[102], 700); // AA 赢下全部
    const stacks = Object.fromEntries(state.players.map(p => [p.seat_id, p.stack]));
    assert.deepEqual(stacks, { 100: 1000, 101: 0, 102: 700, 103: 300 });
    assert.equal(Object.values(stacks).reduce((a, b) => a + b, 0), 2000);
    // 全下提前亮牌：所有未弃牌玩家都亮
    assert.deepEqual(Object.keys(state.result.hands).map(Number).sort(), [101, 102, 103]);
    assert.equal(state.players.find(p => p.seat_id === 100).shown, false);
});

test('side pot goes to a different winner than the main pot', () => {
    const holes = [['Ac', 'Ad'], ['Kc', 'Kd'], ['Qc', 'Qd']];
    // seat 1 (小盲) AA 短码，seat 2 (大盲) KK，seat 0 (按钮) QQ
    const deck = stackDeck(holes, ['2h', '7s', '9d', 'Jc', '4s']);
    let state = startHand({
        players: [seat(1, 0, 500), seat(2, 1, 50), seat(3, 2, 500)],
        buttonSeatIndex: 0, smallBlind: 5, bigBlind: 10, deck,
    });
    state = act(state, 'raise', 200); // 按钮
    state = act(state, 'all_in');     // 小盲 50
    state = act(state, 'call');       // 大盲 200
    // 翻牌后大盲先行动
    while (state.street !== 'complete') state = act(state, 'check');
    assert.equal(state.result.payouts[2], 150); // AA 拿主池 50×3
    assert.equal(state.result.payouts[3], 300); // KK 拿边池 150×2
    assert.equal(state.result.payouts[1] || 0, 0);
    // 亮牌：打到摊牌的所有人同时亮牌，输家 QQ 也亮
    assert.equal(state.players.find(p => p.seat_id === 1).shown, true);
    assert.ok(state.result.hands[1] && state.result.hands[2] && state.result.hands[3]);
});

test('split pot divides evenly and the odd chip goes left of the button', () => {
    const holes = [['2c', '3d'], ['2d', '3c'], ['9h', '9s']];
    const deck = stackDeck(holes, ['Ah', 'Kd', 'Qs', 'Jc', 'Th']);
    let state = startHand({
        players: [seat(1, 0, 1000), seat(2, 1, 1000), seat(3, 2, 1000)],
        buttonSeatIndex: 0, smallBlind: 5, bigBlind: 10, deck,
    });
    state = act(state, 'call');  // 按钮 id1
    state = act(state, 'call');  // 小盲
    state = act(state, 'check'); // 大盲
    // 翻牌后小盲（id 2）下注 15 制造奇数底池
    state = act(state, 'bet', 15);
    state = act(state, 'call');
    state = act(state, 'call');
    while (state.street !== 'complete') state = act(state, 'check');
    const pot = state.result.pots[0];
    assert.equal(pot.amount, 75);
    // 三人都是公共牌顺子：平分 75，零头 1 给按钮左手第一位（id 2）
    assert.deepEqual(pot.winners, [{ seat_id: 2, amount: 25 }, { seat_id: 3, amount: 25 }, { seat_id: 1, amount: 25 }]);
});

test('odd chip remainder is assigned clockwise from the button', () => {
    // 按钮 id1，小盲 id2 弃牌，id1 与大盲 id3 打平：底池 25，零头给按钮左手第一位赢家 id3
    const holes = [['2c', '3d'], ['2d', '3c'], ['4h', '4s']];
    const deck = stackDeck(holes, ['Ah', 'Kd', 'Qs', 'Jc', 'Th']);
    let state = startHand({ players: [seat(1, 0, 1000), seat(2, 1, 1000), seat(3, 2, 1000)], buttonSeatIndex: 0, smallBlind: 5, bigBlind: 10, deck });
    state = act(state, 'call');
    state = act(state, 'fold');
    state = act(state, 'check');
    while (state.street !== 'complete') state = act(state, 'check');
    assert.equal(state.result.pots[0].amount, 25);
    assert.deepEqual(state.result.pots[0].winners, [{ seat_id: 3, amount: 13 }, { seat_id: 1, amount: 12 }]);
    assert.equal(state.players.reduce((sum, p) => sum + p.stack, 0), 3000);
});

test('timeout auto action checks when possible and folds otherwise', () => {
    const deck = stackDeck([['2c', '7d'], ['Ah', 'Kh']]);
    let state = startHand({ players: [seat(1, 0, 1000), seat(2, 1, 1000)], buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck });
    state = act(state, 'call');
    state = applyAutoAction(state, 2);
    assert.equal(state.street, 'flop');
    assert.equal(state.actions.at(-1).type, 'check');
    assert.equal(state.actions.at(-1).auto, 'timeout');
    assert.equal(state.players.find(p => p.seat_id === 2).timed_out, true);
    state = act(state, 'bet', 20);
    state = applyAutoAction(state, 1);
    assert.equal(state.actions.filter(a => a.type === 'fold').length, 1);
    assert.equal(state.street, 'complete');
});

test('wrong player, illegal check and oversize bets are rejected', () => {
    const deck = stackDeck([['2c', '7d'], ['Ah', 'Kh']]);
    const state = startHand({ players: [seat(1, 0, 1000), seat(2, 1, 1000)], buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck });
    assert.throws(() => applyAction(state, 2, { type: 'check' }), /还没轮到/);
    assert.throws(() => applyAction(state, 1, { type: 'check' }), /不能过牌/);
    assert.throws(() => applyAction(state, 1, { type: 'raise', amount: 5000 }), /超过可用筹码/);
    assert.throws(() => applyAction(state, 1, { type: 'raise', amount: 40.5 }), /整数/);
    assert.throws(() => applyAction(state, 1, { type: 'peek' }), /未知动作/);
    // 入参不被修改
    assert.equal(state.current_seat_id, 1);
});

test('blind larger than stack puts the player all-in and others must still call the full big blind', () => {
    const deck = stackDeck([['2c', '7d'], ['Ah', 'Kh']]);
    let state = startHand({ players: [seat(1, 0, 1000), seat(2, 1, 8)], buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck });
    assert.equal(state.players.find(p => p.seat_id === 2).all_in, true);
    assert.equal(getLegalActions(state, 1).call_amount, 10);
    state = act(state, 'call');
    assert.equal(state.street, 'complete');
    assert.equal(state.early_reveal, true);
    const total = state.players.reduce((sum, p) => sum + p.stack, 0);
    assert.equal(total, 1008);
});

test('seat view never exposes the deck or other players\' unrevealed hole cards', () => {
    const deck = stackDeck([['2c', '7d'], ['Ah', 'Kh'], ['Qs', 'Qd']]);
    let state = startHand({ players: [seat(1, 0, 1000), seat(2, 1, 1000), seat(3, 2, 1000)], buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck });
    const view = buildSeatView(state, 2);
    assert.equal('deck' in view, false);
    assert.deepEqual(view.players.find(p => p.seat_id === 2).hole, ['2c', '7d']);
    assert.equal(view.players.find(p => p.seat_id === 1).hole, null);
    assert.equal(view.players.find(p => p.seat_id === 3).hole, null);
    const spectator = buildSeatView(state, null);
    assert.equal(spectator.players.every(p => p.hole === null), true);
    assert.equal(spectator.legal_actions, null);
    const serialized = JSON.stringify(buildSeatView(state, 2));
    ['Ah', 'Kh', 'Qs', 'Qd', ...state.deck].forEach(card => assert.equal(serialized.includes(`"${card}"`), false, card));

    // 盖牌离场后也不公开
    state = act(state, 'fold');
    state = act(state, 'fold');
    const after = JSON.stringify(buildSeatView(state, 1));
    ['2c', '7d', 'Ah', 'Kh'].forEach(card => assert.equal(after.includes(`"${card}"`), false, card));
});

test('a full hand conserves chips across streets with bets and raises', () => {
    for (let round = 0; round < 30; round += 1) {
        const players = [seat(1, 0, 500), seat(2, 3, 800), seat(3, 5, 300), seat(4, 7, 1200)];
        let state = startHand({ players, buttonSeatIndex: [0, 3, 5, 7][round % 4], smallBlind: 5, bigBlind: 10, deck: shuffleDeck(createDeck()) });
        let guard = 0;
        while (state.street !== 'complete' && guard < 200) {
            guard += 1;
            const legal = getLegalActions(state, state.current_seat_id);
            const options = ['fold', legal.can_check ? 'check' : 'call'];
            if (legal.can_raise) options.push('raise', 'all_in');
            const pick = options[(round + guard) % options.length];
            state = pick === 'raise'
                ? applyAction(state, state.current_seat_id, { type: legal.is_bet ? 'bet' : 'raise', amount: legal.min_to })
                : applyAction(state, state.current_seat_id, { type: pick });
        }
        assert.equal(state.street, 'complete');
        assert.equal(state.players.reduce((sum, p) => sum + p.stack, 0), 2800);
        assert.equal(Object.values(state.result.payouts).reduce((a, b) => a + b, 0), state.players.reduce((sum, p) => sum + p.total, 0));
    }
});

test('direct evaluator agrees with exhaustive 7-choose-5 evaluation', () => {
    for (let i = 0; i < 3000; i += 1) {
        const hand = shuffleDeck(createDeck()).slice(0, 5 + (i % 3));
        const exhaustive = evaluateHand(hand);
        const direct = evaluateStrength(hand);
        assert.equal(direct.category, exhaustive.category, hand.join(' '));
        assert.deepEqual(direct.values, exhaustive.values, hand.join(' '));
    }
    ['Ah 2h 3h 4h 5h 9c Js', 'Ah Kh Qh Jh Th 9c 2s', '2c 2d 2h 9s 9d 9c 7s', 'Ac 2d 3h 4s 5d 9c Js', '2c 2d 9h 9s Kd Kc 7s'].forEach(text => {
        const hand = text.split(' ');
        assert.deepEqual(evaluateStrength(hand), (({ category, values, power }) => ({ category, values, power }))(evaluateHand(hand)), text);
    });
});
