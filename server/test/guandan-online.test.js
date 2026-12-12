// 掼蛋单把状态机验收测试（第 2 轮，Claude 编写；实现见 server/guandan-online.js）。
// 接口约定：
//   createHandState({ level, prevFinishOrder = null, leaderSeat = null, hands = null, randomInt })
//     hands 仅供测试注入（任意张数）；不传则 deal(randomInt)。
//     prevFinishOrder 为 null 是第一把：leaderSeat 未给时用 randomInt(4) 选首出。
//     否则按 guandan-rules 进贡：抗贡 → 直接 playing，头游首出；否则进入 tribute 阶段。
//   state.phase ∈ 'tribute' | 'return' | 'playing' | 'finished'；state 可 JSON 序列化。
//   测试直接读取的 state 字段：phase、level、hands[4]、currentSeat、finishOrder（已出完的座位）、
//     lead（{ seat_index, cards, combo } | null）、history（只记出牌/不出：出牌项带 cards；进贡/还贡不进 history，
//     另存在 state 里，例如 state.tribute）。
//   actingSeats(state) → 当前可以行动的座位数组（tribute/return 阶段可能有两人同时行动；playing 时是 [currentSeat]）
//   applyAction(state, seat, action, { actor, reason }) 动作：
//     { action: 'tribute', card } / { action: 'return', card } / { action: 'play', cards, chosenKey? } / { action: 'pass' }
//     违规抛 GameRuleError：不是该你行动、或动作与当前阶段不符、或这一把已结束 → status 409；牌或规则不合法 → status 400。
//   seats[].finish_rank：出完时即有名次；finished 后按 handResult 的完整名次补齐。
//   buildSeatView(state, viewerSeat|null)：唯一视图裁剪入口。
//     { me: { seat_index, cards } | null,
//       seats: [{ seat_index, card_count, finish_rank: 1-4|null, remaining_cards?(仅 finished) }],
//       hand: { phase, level, current_seat, acting_seats, lead, history, finish_order,
//               tribute: { anti, payers, receivers, transfers } | null } }
//     transfers（谁把哪张贡牌给了谁）在全部进贡完成后公开；还贡的牌只有给牌和收牌的两人能看到。
//   fallbackAction(state, seat)：超时/托管兜底，必须总是合法。
//   handResult(state)：finished 后返回 { finishOrder: 4 人完整名次 }。
//   接风：出完最后一手的人之后其余在手者都不要 → 由他的队友首出（队友也出完则下一位在手者）。
const test = require('node:test');
const assert = require('node:assert/strict');
const online = require('../guandan-online');
const cardsLib = require('../guandan-cards');

const { cardId } = cardsLib;
const SUIT = { d: 0, c: 1, h: 2, s: 3 };
const RANK = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
function c(text) {
    const second = text.endsWith('*');
    const body = second ? text.slice(0, -1) : text;
    const deck = second ? 1 : 0;
    if (body === 'SJ') return deck * 54 + 52;
    if (body === 'BJ') return deck * 54 + 53;
    return cardId(RANK[body.slice(1)], SUIT[body[0]], deck);
}
const hand = (text) => text.split(/\s+/).filter(Boolean).map(c);
const hands = (...list) => list.map(hand);
const sorted = (list) => list.slice().sort((a, b) => a - b);
const play = (state, seat, text) => online.applyAction(state, seat, { action: 'play', cards: hand(text) });
const pass = (state, seat) => online.applyAction(state, seat, { action: 'pass' });

function lcg(seed) {
    let value = seed;
    return (max) => { value = (value * 1103515245 + 12345) % 2147483648; return value % max; };
}

function expectError(fn, status) {
    let caught = null;
    try { fn(); } catch (error) { caught = error; }
    assert.ok(caught, '应当抛错');
    assert.ok(caught instanceof online.GameRuleError, `应当是 GameRuleError：${caught && caught.message}`);
    assert.equal(caught.status, status, caught.message);
}

// 视图里出现的每一张牌，都必须是：自己手里的、桌上打出过的、公开的贡牌，或与自己有关的还贡牌
function collectCards(node, out = []) {
    if (Array.isArray(node)) { node.forEach(item => collectCards(item, out)); return out; }
    if (node && typeof node === 'object') {
        Object.entries(node).forEach(([key, value]) => {
            if ((key === 'card') && Number.isInteger(value)) out.push(value);
            else if (/cards$/.test(key) && Array.isArray(value)) value.forEach(item => { if (Number.isInteger(item)) out.push(item); });
            else collectCards(value, out);
        });
    }
    return out;
}
function assertPrivate(state, viewer, extraAllowed = []) {
    const view = online.buildSeatView(state, viewer);
    const text = JSON.stringify(view);
    assert.ok(!/"hands"|"dealtHands"|"deck"/.test(text), '视图里不能有完整手牌或牌堆字段');
    const allowed = new Set([
        ...(viewer === null ? [] : state.hands[viewer]),
        ...state.history.filter(item => item.cards).flatMap(item => item.cards),
        ...extraAllowed,
    ]);
    if (state.phase === 'finished') state.hands.flat().forEach(card => allowed.add(card));
    collectCards(view).forEach(card => assert.ok(allowed.has(card), `座位 ${viewer} 的视图泄露了牌 ${cardsLib.cardLabel(card)}`));
    return view;
}

test('第一把：指定或随机首出，直接进入出牌', () => {
    const state = online.createHandState({ level: 2, leaderSeat: 1, hands: hands('s3', 's4', 's5', 's6') });
    assert.equal(state.phase, 'playing');
    assert.equal(state.currentSeat, 1);
    assert.deepEqual(online.actingSeats(state), [1]);
    const dealt = online.createHandState({ level: 2, randomInt: () => 2 });
    assert.equal(dealt.currentSeat, 2);
    dealt.hands.forEach(list => assert.equal(list.length, 27));
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(dealt)));
});

test('出牌校验：轮次 409，牌不合法 400，首出不能不出', () => {
    const state = online.createHandState({ level: 2, leaderSeat: 0, hands: hands('s3 s9', 's4 d9', 'c5 dK', 's6 cK') });
    expectError(() => play(state, 1, 's4'), 409);
    expectError(() => pass(state, 0), 400);
    expectError(() => play(state, 0, 's4'), 400);
    expectError(() => play(state, 0, 's3 s9'), 400);
    play(state, 0, 's9');
    expectError(() => play(state, 1, 's4'), 400);
    expectError(() => online.applyAction(state, 1, { action: 'tribute', card: c('s4') }), 409);
});

test('三家都不要，最后出牌的人重新首出', () => {
    const state = online.createHandState({ level: 2, leaderSeat: 1, hands: hands('s3 s9', 's4 d9', 'c5 dK', 's6 cK') });
    play(state, 1, 's4');
    pass(state, 2);
    pass(state, 3);
    pass(state, 0);
    assert.equal(state.currentSeat, 1);
    assert.equal(online.buildSeatView(state, 1).hand.lead, null);
    expectError(() => pass(state, 1), 400);
});

test('接风：出完的人之后都不要，由队友首出', () => {
    const state = online.createHandState({ level: 2, leaderSeat: 0, hands: hands('s3', 's4 d9', 'c5 dK', 's6 cK') });
    play(state, 0, 's3');
    assert.deepEqual(state.finishOrder, [0]);
    assert.equal(state.currentSeat, 1);
    pass(state, 1);
    pass(state, 2);
    pass(state, 3);
    assert.equal(state.currentSeat, 2, '队友 2 接风');
    assert.equal(online.buildSeatView(state, 2).hand.lead, null);
    play(state, 2, 'c5');
    assert.equal(state.currentSeat, 3);
});

test('出完的人被跳过；一队两人都出完立即结束（双下）', () => {
    const state = online.createHandState({ level: 2, leaderSeat: 0, hands: hands('s3', 's4 d9 c9', 's5', 's6 cK') });
    play(state, 0, 's3');
    pass(state, 1);
    play(state, 2, 's5');
    assert.equal(state.phase, 'finished');
    assert.deepEqual(state.finishOrder, [0, 2]);
    assert.deepEqual(online.actingSeats(state), []);
    assert.deepEqual(online.handResult(state).finishOrder, [0, 2, 3, 1]);
    const view = online.buildSeatView(state, null);
    assert.deepEqual(sorted(view.seats[1].remaining_cards), sorted(hand('s4 d9 c9')), '结束后亮牌');
    assert.equal(view.seats[0].finish_rank, 1);
    assert.equal(view.seats[1].finish_rank, 4);
    expectError(() => pass(state, 3), 409);
});

test('三人出完才结束的情况', () => {
    const state = online.createHandState({ level: 2, leaderSeat: 0, hands: hands('s3', 's4', 's5', 'dK cK hQ') });
    play(state, 0, 's3');
    play(state, 1, 's4');
    assert.equal(state.phase, 'playing');
    play(state, 2, 's5');
    assert.equal(state.phase, 'finished');
    assert.deepEqual(online.handResult(state).finishOrder, [0, 1, 2, 3]);
});

test('单贡：末游进贡规定的牌，头游还 10 以下，进贡的人先出', () => {
    const state = online.createHandState({
        level: 5,
        prevFinishOrder: [0, 1, 2, 3],
        hands: hands('BJ d6 sQ c10', 's7', 's8', 'sA dA h5 s3 d4'),
    });
    assert.equal(state.phase, 'tribute');
    assert.deepEqual(online.actingSeats(state), [3]);
    expectError(() => play(state, 3, 's3'), 409);
    expectError(() => online.applyAction(state, 0, { action: 'tribute', card: c('BJ') }), 409);
    expectError(() => online.applyAction(state, 3, { action: 'tribute', card: c('s3') }), 400);
    expectError(() => online.applyAction(state, 3, { action: 'tribute', card: c('h5') }), 400);
    online.applyAction(state, 3, { action: 'tribute', card: c('sA') });
    assert.equal(state.phase, 'return');
    assert.deepEqual(online.actingSeats(state), [0]);
    expectError(() => online.applyAction(state, 0, { action: 'return', card: c('sQ') }), 400);
    expectError(() => online.applyAction(state, 0, { action: 'return', card: c('BJ') }), 400);
    online.applyAction(state, 0, { action: 'return', card: c('d6') });
    assert.equal(state.phase, 'playing');
    assert.equal(state.currentSeat, 3, '进贡的人先出');
    assert.deepEqual(sorted(state.hands[0]), sorted(hand('BJ sQ c10 sA')));
    assert.deepEqual(sorted(state.hands[3]), sorted(hand('dA h5 s3 d4 d6')));

    const view = online.buildSeatView(state, 1);
    assert.deepEqual(view.hand.tribute.transfers, [{ from: 3, to: 0, card: c('sA') }], '贡牌公开');
    assertPrivate(state, 1, [c('sA')]);
    assertPrivate(state, null, [c('sA')]);
    assertPrivate(state, 3, [c('sA')]);
});

test('双下：两人进贡可任意先后，大的给头游，大的先出', () => {
    const state = online.createHandState({
        level: 5,
        prevFinishOrder: [0, 2, 1, 3],
        hands: hands('d6 sQ', 'BJ s3 s9', 'c7 sJ', 'sK s4 d9'),
    });
    assert.equal(state.phase, 'tribute');
    assert.deepEqual(sorted(online.actingSeats(state)), [1, 3]);
    online.applyAction(state, 3, { action: 'tribute', card: c('sK') });
    assert.equal(state.phase, 'tribute', '还有一人没进贡');
    assert.deepEqual(online.actingSeats(state), [1]);
    assertPrivate(state, 1);
    assertPrivate(state, 0);
    online.applyAction(state, 1, { action: 'tribute', card: c('BJ') });
    assert.equal(state.phase, 'return');
    assert.deepEqual(sorted(online.actingSeats(state)), [0, 2]);
    online.applyAction(state, 2, { action: 'return', card: c('c7') });
    assertPrivate(state, 1, [c('BJ'), c('sK')]);
    online.applyAction(state, 0, { action: 'return', card: c('d6') });
    assert.equal(state.phase, 'playing');
    assert.equal(state.currentSeat, 1);
    assert.deepEqual(sorted(state.hands[0]), sorted(hand('sQ BJ')));
    assert.deepEqual(sorted(state.hands[1]), sorted(hand('s3 s9 d6')));
    assert.deepEqual(sorted(state.hands[2]), sorted(hand('sJ sK')));
    assert.deepEqual(sorted(state.hands[3]), sorted(hand('s4 d9 c7')));
    assertPrivate(state, 1, [c('BJ'), c('sK')]);
    const seatOne = online.buildSeatView(state, 1);
    assert.ok(collectCards(seatOne).includes(c('d6')) || seatOne.me.cards.includes(c('d6')));
    assert.equal(collectCards(online.buildSeatView(state, 1).hand).includes(c('c7')), false, '2 还给 3 的牌，1 看不到');
});

test('抗贡：直接出牌，头游首出', () => {
    const single = online.createHandState({ level: 5, prevFinishOrder: [0, 1, 2, 3], hands: hands('s3', 's4', 's6', 'BJ BJ* s7') });
    assert.equal(single.phase, 'playing');
    assert.equal(single.currentSeat, 0);
    assert.equal(online.buildSeatView(single, 2).hand.tribute.anti, true);
    const double = online.createHandState({ level: 5, prevFinishOrder: [2, 0, 1, 3], hands: hands('s3', 'BJ s4', 's6', 'BJ* s7') });
    assert.equal(double.phase, 'playing');
    assert.equal(double.currentSeat, 2);
});

test('出牌阶段的视图只含自己的手牌', () => {
    const state = online.createHandState({ level: 9, leaderSeat: 0, randomInt: lcg(11) });
    [0, 1, 2, 3, null].forEach(seat => {
        const view = assertPrivate(state, seat);
        if (seat === null) assert.equal(view.me, null);
        else assert.deepEqual(sorted(view.me.cards), sorted(state.hands[seat]));
        view.seats.forEach(item => assert.equal(item.remaining_cards, undefined));
    });
});

test('随机整把模拟：兜底动作总是合法，牌守恒，能打完多把并完成进贡', () => {
    const randomInt = lcg(4242);
    let prev = null;
    let level = 2;
    for (let round = 0; round < 25; round += 1) {
        const state = online.createHandState({ level, prevFinishOrder: prev, randomInt });
        let steps = 0;
        while (state.phase !== 'finished') {
            const seats = online.actingSeats(state);
            assert.ok(seats.length > 0, `阶段 ${state.phase} 没有可行动的人`);
            const seat = seats[randomInt(seats.length)];
            const useFallback = randomInt(3) === 0 || state.phase !== 'playing';
            let action = online.fallbackAction(state, seat);
            if (!useFallback) {
                const lead = state.lead && state.lead.seat_index !== seat ? state.lead.combo : null;
                const options = cardsLib.generatePlays(state.hands[seat], state.level, lead);
                if (options.length && (randomInt(4) > 0 || !lead)) {
                    const pick = options[randomInt(options.length)];
                    action = { action: 'play', cards: pick.cards, chosenKey: pick.combo.key };
                }
            }
            online.applyAction(state, seat, action, { actor: 'auto' });
            const played = state.history.filter(item => item.cards).flatMap(item => item.cards);
            const inHands = state.hands.flat();
            assert.equal(new Set([...played, ...inHands]).size, 108, '108 张牌不重不漏');
            assert.equal(played.length + inHands.length, 108);
            steps += 1;
            assert.ok(steps < 2000, '一把不能无限进行');
        }
        assertPrivate(state, randomInt(4));
        prev = online.handResult(state).finishOrder;
        assert.equal(new Set(prev).size, 4);
        level = 2 + randomInt(13);
    }
});
