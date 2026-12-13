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
    // 普通档也记出过的 2，同样知道 ♥2 明大
    assert.deepEqual(bot.decide(view, 'normal').cards, [c('h2')]);
    // 只有记 A 才知道对 K 明大：四张 2 和三张 A 都出过，困难先打对 K，普通不记 A 不敢
    const aces = [{ seq: 1, seat_index: 1, action: 'play', cards: hand('d2 c2 h2 s2 dA cA hA') }];
    const kings = viewOf({ mine: hand('hK sK d4 c4'), history: aces, counts: [4, 8, 8, 8] });
    const hardKings = bot.decide(kings, 'hard');
    assert.deepEqual(hardKings.cards.slice().sort((a, b) => a - b), hand('hK sK').sort((a, b) => a - b), hardKings.reason);
    assert.notDeepEqual(bot.decide(kings, 'normal').cards.slice().sort((a, b) => a - b), hand('hK sK').sort((a, b) => a - b));
});

test('倒推收尾：明大先打、最小的一手留到最后', () => {
    ['normal', 'hard'].forEach(level => {
        // 剩 22 33，另外两张 2 已出：先出对 2，不出对 3
        const twosOut = [{ seq: 1, seat_index: 1, action: 'play', cards: hand('h2 s2') }];
        const pairs = viewOf({ mine: hand('d2 c2 d3 c3'), history: twosOut, counts: [4, 6, 7, 8] });
        const first = bot.decide(pairs, level);
        assert.deepEqual(first.cards.slice().sort((a, b) => a - b), hand('d2 c2').sort((a, b) => a - b), `${level}: ${first.reason}`);
        assert.match(first.reason, /倒推/);
        // ♠2 ♥2 3 4：先空打 ♠2，再打 4，♥2 留作回手，3 最后走
        const split = viewOf({ mine: hand('s2 h2 d3 c4'), counts: [4, 6, 7, 8] });
        assert.deepEqual(bot.decide(split, level).cards, [c('s2')], level);
        const next = viewOf({ mine: hand('h2 d3 c4'), counts: [3, 6, 7, 8], history: [{ seq: 1, seat_index: 0, action: 'play', cards: [c('s2')] }] });
        const second = bot.decide(next, level);
        assert.deepEqual(second.cards, [c('c4')], level);
        assert.match(second.reason, /♥2收回/);
        // 跟牌时用明大压住、剩下能一路出完
        const follow = viewOf({ mine: hand('s2 d3 c3'), counts: [3, 6, 7, 8], lead: { seat: 2, cards: [c('hK')] } });
        assert.deepEqual(bot.decide(follow, level).cards, [c('s2')], level);
    });
    // 简单档不倒推：照旧出最小的
    const twosOut = [{ seq: 1, seat_index: 1, action: 'play', cards: hand('h2 s2') }];
    const easy = bot.decide(viewOf({ mine: hand('d2 c2 d3 c3'), history: twosOut, counts: [4, 6, 7, 8] }), 'easy');
    assert.deepEqual(easy.cards.slice().sort((a, b) => a - b), hand('d3 c3').sort((a, b) => a - b));
});

test('顶牌：上家空打 ♠2 后只剩 3 张再出小单，困难用最大的单张顶，普通在 2 张以内才顶', () => {
    const history = [
        { seq: 1, seat_index: 1, action: 'play', cards: [c('s2')] },
        { seq: 2, seat_index: 2, action: 'pass' },
        { seq: 3, seat_index: 3, action: 'pass' },
        { seq: 4, seat_index: 0, action: 'pass' },
        { seq: 5, seat_index: 1, action: 'play', cards: [c('c4')] },
    ];
    const mine = hand('d5 h7 c9 dJ hQ sK dA c6 h6');
    const view = viewOf({ mine, seat: 2, counts: [9, 3, 9, 9], lead: { seat: 1, cards: [c('c4')] }, history });
    const hard = bot.decide(view, 'hard');
    assertLegal(view, hard);
    assert.deepEqual(hard.cards, [c('dA')], hard.reason);
    assert.match(hard.reason, /顶住/);
    assert.notDeepEqual(bot.decide(view, 'normal').cards, [c('dA')]);
    // 只剩 2 张时普通也顶
    const two = viewOf({ mine, seat: 2, counts: [9, 2, 9, 9], lead: { seat: 1, cards: [c('c4')] }, history });
    assert.deepEqual(bot.decide(two, 'normal').cards, [c('dA')]);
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

test('托管只按最简单的规则：首出最小单张、跟牌出能压过的最小一手、压不过就不要', () => {
    const mine = hand('d3 c5 h5 s7 d9 c9 hJ sK h2');
    // 首把首出：必须带 ♦3，出单张 ♦3
    let view = viewOf({ mine, required: c('d3') });
    assert.deepEqual(bot.autoPlay(view).cards, [c('d3')]);
    // 自由首出：出最小的单张，不出对子
    view = viewOf({ mine: hand('c5 h5 s7 d9 c9 hJ sK h2') });
    assert.deepEqual(bot.autoPlay(view).cards, [c('c5')]);
    // 跟单张 8：能压过的最小是 ♦9（不会出 2）
    view = viewOf({ mine, lead: { seat: 3, cards: hand('h8') } });
    let decision = bot.autoPlay(view);
    assertLegal(view, decision);
    assert.deepEqual(decision.cards, [c('d9')]);
    // 跟对子 4：出最小的对子 5
    view = viewOf({ mine, lead: { seat: 3, cards: hand('d4 c4') } });
    decision = bot.autoPlay(view);
    assertLegal(view, decision);
    assert.deepEqual([...decision.cards].sort((a, b) => a - b), hand('c5 h5').sort((a, b) => a - b));
    // 压不过就不要
    view = viewOf({ mine, lead: { seat: 3, cards: hand('dA cA hA d6 c6') } });
    assert.equal(bot.autoPlay(view).action, 'pass');
    view = viewOf({ mine, lead: { seat: 3, cards: hand('s2') } });
    assert.equal(bot.autoPlay(view).action, 'pass');
});

test('倒推防截胡：混合过桥张数子集和拦截（[2, 1] 拦 3 张对手、放行 4 张对手）与跟牌防报单', () => {
    // ♦2 ♣2 ♥2 已出：hard 下 ♠2 为单张明大，♠A ♥A 为对子明大；持 ♠2 + 对A + ♦3 + 对7 + 888
    // 过桥集合 S = [2(对7), 1(♦3)]，子集和 Reachable = {1, 2, 3}
    const playedTwos = [{ seq: 1, seat_index: 1, action: 'play', cards: hand('d2 c2 h2') }];
    const mine = hand('s2 sA hA d3 d7 c7 d8 c8 h8');

    const unsafeView = viewOf({ mine, history: playedTwos, counts: [9, 3, 8, 8] });
    const unsafeMove = bot.decide(unsafeView, 'hard');
    assertLegal(unsafeView, unsafeMove);
    // 对手剩 3 张时可能握“一对 + 一单”分两轮接完，绝不能走假必胜先垫 ♦3 或 对7
    assert.notDeepEqual(unsafeMove.cards, [c('d3')]);
    assert.notDeepEqual(unsafeMove.cards.slice().sort((a, b) => a - b), hand('d7 c7').sort((a, b) => a - b));

    const safeView = viewOf({ mine, history: playedTwos, counts: [9, 4, 8, 8] });
    const safeMove = bot.decide(safeView, 'hard');
    assertLegal(safeView, safeMove);
    assert.match(safeMove.reason, /记牌倒推/);

    // 跟牌回合对手剩 1 张时，同样校验余牌过桥安全性，不误判必胜链
    const followUnsafe = viewOf({
        mine: hand('s2 h2 d3 d7 c7'),
        counts: [5, 1, 7, 7],
        lead: { seat: 2, cards: [c('sK')] },
    });
    const followMove = bot.decide(followUnsafe, 'normal');
    assertLegal(followUnsafe, followMove);
    assert.equal(/倒推/.test(followMove.reason), false);
    assert.deepEqual(followMove.cards, [c('s2')]);
});

test('残局防剩 2 张：过滤非明大对子但保留明大对 2 优先打出', () => {
    const view = viewOf({ mine: hand('s2 h2 d3 c4 s7 h7'), counts: [6, 2, 8, 8] });
    for (const level of ['normal', 'hard']) {
        const move = bot.decide(view, level);
        assertLegal(view, move);
        assert.deepEqual(move.cards.slice().sort((a, b) => a - b), hand('s2 h2').sort((a, b) => a - b), `${level}: ${move.reason}`);
    }
});

test('困难模式两级级联逼顶兑子与跟牌逼顶：五异点数纯单张两步级联兑子晋升，普通档不触发', () => {
    // 已出全部 2、♠A ♥A ♣A、♣K ♦K、♣Q ♦Q、♥J ♣J ♦J、全部 10 与 ♠9：
    // 场外大于 ♥9(26) 的单牌仅 ♠K(43) 与 ♥Q(38)；我方持 ♦A(44) ♥K(42) ♠Q(39) ♠J(35) ♥9(26) + 对7（五张高牌异点数无顺无同花无对子）
    // 第 1 层用 ♠Q 逼 ♠K（♦A 兜底 → ♥K 晋升明大），第 2 层用 ♥9 逼 ♥Q（♥K 兜底 → ♠J 晋升明大），最后留 对7
    const played = hand('s2 h2 c2 d2 sA hA cA cK dK cQ dQ hJ cJ dJ s10 h10 c10 d10 s9');
    const history = [{ seq: 1, seat_index: 1, action: 'play', cards: played }];
    const mine = hand('dA hK sQ sJ h9 d7 c7');
    const safeView = viewOf({ mine, history, counts: [7, 6, 6, 6] });
    const hardMove = bot.decide(safeView, 'hard');
    assertLegal(safeView, hardMove);
    assert.deepEqual(hardMove.cards, [c('sQ')], hardMove.reason);
    assert.match(hardMove.reason, /记牌倒推/);

    // 对手剩 2 张时，两层逼顶 S_total = [1, 1] 子集和含 2，必须拦截
    const unsafeView = viewOf({ mine, history, counts: [7, 2, 6, 6] });
    const blockedMove = bot.decide(unsafeView, 'hard');
    assertLegal(unsafeView, blockedMove);
    assert.notDeepEqual(blockedMove.cards, [c('sQ')]);

    // 普通档不启用动态兑子
    const normalMove = bot.decide(safeView, 'normal');
    assertLegal(safeView, normalMove);
    assert.notDeepEqual(normalMove.cards, [c('sQ')]);

    // 跟牌逼顶：桌面出 ♠A，场外仅剩 ♥2 > ♣2，持 ♠2 ♣2 + 777（对手 ≥ 4 张）时跟出 ♣2 逼 ♥2
    const followBaitView = viewOf({
        mine: hand('s2 c2 s7 h7 c7'),
        counts: [5, 5, 6, 6],
        lead: { seat: 1, cards: [c('sA')] },
    });
    const followHard = bot.decide(followBaitView, 'hard');
    assertLegal(followBaitView, followHard);
    assert.deepEqual(followHard.cards, [c('c2')], followHard.reason);
    assert.match(followHard.reason, /记牌倒推/);
});

// 构造满足 52 张完整牌堆守恒的中残局真实状态（供多步对抗回归推演）
function buildConservedState({
    mine,
    oppCounts = [6, 6, 6],
    oppFixed = [[], [], []],
    playedCards = [],
    mustStayUnseen = [],
    currentSeat = 0,
    lead = null,
}) {
    const used = new Set([...mine, ...playedCards]);
    oppFixed.forEach(list => list.forEach(card => {
        assert.ok(!used.has(card), `重复分配牌: ${cards.cardLabel(card)}`);
        used.add(card);
    }));
    const leadCards = lead ? lead.cards.slice() : [];
    leadCards.forEach(card => used.add(card));

    const remainingDesc = cards.createDeck().filter(card => !used.has(card)).sort((a, b) => b - a);
    const priority = new Set(mustStayUnseen.filter(card => !used.has(card)));
    const ordered = [
        ...remainingDesc.filter(card => priority.has(card)),
        ...remainingDesc.filter(card => !priority.has(card)),
    ];

    const oppHands = oppFixed.map(list => list.slice());
    let cursor = 0;
    for (let i = 0; i < 3; i += 1) {
        while (oppHands[i].length < oppCounts[i]) {
            oppHands[i].push(ordered[cursor]);
            cursor += 1;
        }
    }
    const earlier = [...ordered.slice(cursor), ...playedCards.filter(card => !leadCards.includes(card))];
    const history = earlier.map((card, idx) => ({
        seq: idx + 1,
        seat_index: (idx % 3) + 1,
        actor: 'human',
        action: 'play',
        cards: [card],
        combo: cards.identify([card]),
    }));

    let leadObj = null;
    if (lead) {
        const combo = cards.identify(leadCards);
        leadObj = { seat_index: lead.seat, cards: combo.cards, combo };
        history.push({ seq: history.length + 1, seat_index: lead.seat, actor: 'human', action: 'play', cards: combo.cards, combo });
    }
    return {
        status: 'playing',
        hands: [cards.sortCards(mine), ...oppHands.map(list => cards.sortCards(list))],
        dealtHands: [[], [], [], []],
        leaderSeat: lead ? lead.seat : currentSeat,
        requiredCard: null,
        currentSeat,
        lead: leadObj,
        passCount: 0,
        history,
        playCounts: [1, 1, 1, 1],
        winnerSeat: null,
    };
}

function greedyOpponent(state, seat) {
    const myHand = state.hands[seat];
    const lead = state.lead && state.lead.seat_index !== seat ? state.lead.combo : null;
    const plays = cards.generatePlays(myHand, lead, state.requiredCard);
    if (!plays.length) return { action: 'pass' };
    const finish = plays.find(p => p.cards.length === myHand.length);
    if (finish) return { action: 'play', cards: finish.cards };
    if (!lead) {
        const bySize = plays.slice().sort((a, b) => b.combo.size - a.combo.size || cards.compareCombos(b.combo, a.combo));
        return { action: 'play', cards: bySize[0].cards };
    }
    return { action: 'play', cards: plays.at(-1).cards };
}

function simulateHardAgainst(initialState, policy, label = '') {
    const state = JSON.parse(JSON.stringify(initialState));
    let steps = 0;
    while (state.status === 'playing') {
        steps += 1;
        assert.ok(steps < 200, `${label} 步数超限`);
        const seat = state.currentSeat;
        const view = deepFreeze(engine.buildSeatView(state, seat));
        const decision = seat === 0 ? bot.decide(view, 'hard') : policy(state, seat, view);
        if (seat === 0) assertLegal(view, decision);
        engine.applyAction(state, seat, { action: decision.action, cards: decision.cards }, {
            actor: seat === 0 ? 'bot' : 'human',
            reason: decision.reason || null,
        });
    }
    assert.equal(state.winnerSeat, 0, `${label}: seat 0 应当清空手牌获胜`);
    assert.equal(state.hands[0].length, 0);
    return state;
}

test('隐忍反例 1 [五张尾手隐忍] 持 ♠2 ♣2 ♦2 ♦3 + 葫芦7：对手直接压顶 / 首轮隐忍后出中间牌 / 全程隐忍 均 100% 获胜', () => {
    const state = buildConservedState({
        mine: hand('s2 c2 d2 d3 s7 h7 c7 s4 h4'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('h2 d9 c9 h9 s9 d5'), [], []],
        mustStayUnseen: [c('h2')],
    });
    // 1A：对手积极压顶
    simulateHardAgainst(state, greedyOpponent, '反例1-压顶');

    // 1B：对手首轮对 ♦2 全部 pass；次轮我方出 ♦3 时对手 1 先用中间单牌 ♦5 压（留 ♥2 阻击 ♣2）
    let passedFirst = false;
    let playedMid = false;
    simulateHardAgainst(state, (st, seat) => {
        if (st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('d2')) {
            passedFirst = true;
            return { action: 'pass' };
        }
        if (seat === 1 && !playedMid && st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('d3')) {
            playedMid = true;
            return { action: 'play', cards: [c('d5')] };
        }
        if (seat !== 1 && st.lead && st.lead.cards[0] === c('d5')) return { action: 'pass' };
        return greedyOpponent(st, seat);
    }, '反例1-隐忍+中间单牌');
    assert.equal(passedFirst, true);
    assert.equal(playedMid, true);

    // 1C：首轮对 ♦2 全部 pass，次轮对手直接用 ♥2 压 ♦3
    simulateHardAgainst(state, (st, seat) => {
        if (st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('d2')) return { action: 'pass' };
        return greedyOpponent(st, seat);
    }, '反例1-隐忍+直压♥2');

    // 1D：全程隐忍 pass
    simulateHardAgainst(state, (st, seat) => (st.lead ? { action: 'pass' } : greedyOpponent(st, seat)), '反例1-全pass');
});

test('隐忍反例 2 [高过桥单张 > 对子尾手] 持 ♠2 ♠A ♠K ♦10 + 对7：首轮 ♠K 被 pass 后次轮必先走 ♦10 而非对 7', () => {
    const state = buildConservedState({
        mine: hand('s2 sA sK d10 d7 c7'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('h2 sQ d9 c9 h9 s9'), [], []],
        playedCards: hand('d2 c2 hA cA dA'),
        mustStayUnseen: [c('h2'), c('sQ')],
    });
    // 2A：直接压顶
    simulateHardAgainst(state, greedyOpponent, '反例2-压顶');

    // 2B：首轮对 ♠K 全 pass；次轮我方出 ♦10 时对手 1 出中间单牌 ♠Q，再对 ♠A 出 ♥2
    let midTriggered = false;
    simulateHardAgainst(state, (st, seat) => {
        if (st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('sK')) return { action: 'pass' };
        if (seat === 1 && !midTriggered && st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('d10')) {
            midTriggered = true;
            return { action: 'play', cards: [c('sQ')] };
        }
        if (seat !== 1 && st.lead && st.lead.cards[0] === c('sQ')) return { action: 'pass' };
        return greedyOpponent(st, seat);
    }, '反例2-隐忍+中间牌♠Q');
    assert.equal(midTriggered, true);

    // 2C：全程隐忍 pass
    simulateHardAgainst(state, (st, seat) => (st.lead ? { action: 'pass' } : greedyOpponent(st, seat)), '反例2-全pass');
});

test('隐忍反例 3 [minOpp === 3 隐忍与 3 张全单对手中间牌跟逼] 绝不白扔唯一顶牌 ♠2，且对手出中间牌剩 2 张时跟逼稳赢', () => {
    // 3-I：对手 1（3 张）持 ♥2 + 对9
    const statePairThreat = buildConservedState({
        mine: hand('s2 sA sK d3 d7 c7'),
        oppCounts: [3, 6, 6],
        oppFixed: [hand('h2 d9 c9'), [], []],
        playedCards: hand('d2 c2 hA cA dA'),
        mustStayUnseen: [c('h2')],
    });
    simulateHardAgainst(statePairThreat, greedyOpponent, '反例3I-压顶');
    simulateHardAgainst(statePairThreat, (st, seat) => {
        if (st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('sK')) return { action: 'pass' };
        return greedyOpponent(st, seat);
    }, '反例3I-首轮隐忍');

    // 3-II：对手 1（3 张）持 ♥2 + ♠Q + ♦8（3 张单牌）：首轮 pass ♠K，次轮用 ♦8 压 ♦3（剩 2 张），再用 ♥2 压 ♠A（剩 1 张）
    const stateTripleSingles = buildConservedState({
        mine: hand('s2 sA sK d3 d7 c7'),
        oppCounts: [3, 6, 6],
        oppFixed: [hand('h2 sQ d8'), [], []],
        playedCards: hand('d2 c2 hA cA dA'),
        mustStayUnseen: [c('h2'), c('sQ')],
    });
    let usedD8 = false;
    simulateHardAgainst(stateTripleSingles, (st, seat) => {
        if (st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('sK')) return { action: 'pass' };
        if (seat === 1 && !usedD8 && st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('d3')) {
            usedD8 = true;
            return { action: 'play', cards: [c('d8')] };
        }
        if (seat !== 1 && st.lead && st.lead.cards[0] === c('d8')) return { action: 'pass' };
        return greedyOpponent(st, seat);
    }, '反例3II-3张对手出中间牌剩2张跟逼');
    assert.equal(usedD8, true);
});

test('隐忍反例 4 [两级级联五张尾手隐忍] 原反例 ♠2 ♦2 ♠A ♣A ♠K + 葫芦7 及纯单张两级级联在隐忍/中间牌/压顶全分支均 100% 获胜', () => {
    // 4-I：Review 原反例（♣2 ♦A 已出，持 ♠2 ♦2 ♠A ♣A ♠K + 葫芦7，保留明大对 A 先走受保护低单 ♠K 仅 5 手稳赢）
    const stateOrig = buildConservedState({
        mine: hand('s2 d2 sA cA sK s7 h7 c7 s4 h4'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('h2 hA d9 c9 h9 s9'), [], []],
        playedCards: hand('c2 dA'),
        mustStayUnseen: [c('h2'), c('hA')],
    });
    simulateHardAgainst(stateOrig, greedyOpponent, '反例4I-压顶');
    // 首轮隐忍 pass，次轮或遇到单张时先用中间牌 ♥A 阻击、留 ♥2 反压
    let origUsedHeartAce = false;
    simulateHardAgainst(stateOrig, (st, seat) => {
        if (st.history.filter(e => e.seat_index === 0 && e.action === 'play').length === 1 && st.lead && st.lead.seat_index === 0) {
            return { action: 'pass' };
        }
        if (seat === 1 && !origUsedHeartAce && st.lead && st.lead.seat_index === 0 && st.lead.combo.size === 1 && c('hA') > st.lead.cards[0]) {
            origUsedHeartAce = true;
            return { action: 'play', cards: [c('hA')] };
        }
        if (seat !== 1 && st.lead && st.lead.cards[0] === c('hA')) return { action: 'pass' };
        return greedyOpponent(st, seat);
    }, '反例4I-首轮隐忍');
    // 首轮不隐忍，直接用中间牌 ♥A 压 ♠K（留 ♥2 再压 ♦2）
    let origMidDirect = false;
    simulateHardAgainst(stateOrig, (st, seat) => {
        if (seat === 1 && !origMidDirect && st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('sK')) {
            origMidDirect = true;
            return { action: 'play', cards: [c('hA')] };
        }
        if (seat !== 1 && st.lead && st.lead.cards[0] === c('hA')) return { action: 'pass' };
        return greedyOpponent(st, seat);
    }, '反例4I-中间牌♥A压♠K');
    assert.equal(origMidDirect, true);
    simulateHardAgainst(stateOrig, (st, seat) => (st.lead ? { action: 'pass' } : greedyOpponent(st, seat)), '反例4I-全pass');

    // 4-II：五异点数纯两级单张级联（♦A ♥K ♠Q ♠J ♥9 + 葫芦7，场外大于 ♥9 仅 ♠K 与 ♥Q，无任何对子捷径）
    const statePureCascade = buildConservedState({
        mine: hand('dA hK sQ sJ h9 s7 h7 c7 s4 h4'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('sK hQ d8 c8 h8 s8'), [], []],
        playedCards: hand('s2 h2 c2 d2 sA hA cA cK dK cQ dQ hJ cJ dJ s10 h10 c10 d10 s9'),
        mustStayUnseen: [c('sK'), c('hQ')],
    });
    // 积极压顶两级兑子
    simulateHardAgainst(statePureCascade, greedyOpponent, '反例4II-两级压顶');
    // 第 1 轮对 ♠Q 全 pass；第 2 轮我方必出 ♥9，对手 1 用中间牌 ♥Q 压（留 ♠K 再压 ♥K）
    let usedHeartQueen = false;
    simulateHardAgainst(statePureCascade, (st, seat) => {
        if (st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('sQ')) return { action: 'pass' };
        if (seat === 1 && !usedHeartQueen && st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('h9')) {
            usedHeartQueen = true;
            return { action: 'play', cards: [c('hQ')] };
        }
        if (seat !== 1 && st.lead && st.lead.cards[0] === c('hQ')) return { action: 'pass' };
        return greedyOpponent(st, seat);
    }, '反例4II-隐忍1轮+出♥Q');
    assert.equal(usedHeartQueen, true);
    // 连续隐忍 ♠Q 与 ♥9 两轮后，第 3 轮我方必出 ♠J，对手 1 用 ♥Q 压（留 ♠K 再压 ♥K）
    let thirdRoundQueen = false;
    simulateHardAgainst(statePureCascade, (st, seat) => {
        if (st.lead && st.lead.seat_index === 0 && (st.lead.cards[0] === c('sQ') || st.lead.cards[0] === c('h9'))) {
            return { action: 'pass' };
        }
        if (seat === 1 && !thirdRoundQueen && st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('sJ')) {
            thirdRoundQueen = true;
            return { action: 'play', cards: [c('hQ')] };
        }
        if (seat !== 1 && st.lead && st.lead.cards[0] === c('hQ')) return { action: 'pass' };
        return greedyOpponent(st, seat);
    }, '反例4II-隐忍2轮+出♥Q');
    assert.equal(thirdRoundQueen, true);
    // 全程隐忍 pass
    simulateHardAgainst(statePureCascade, (st, seat) => (st.lead ? { action: 'pass' } : greedyOpponent(st, seat)), '反例4II-全pass');
});

test('隐忍反例 5 [跟牌逼顶被 pass 后续走 + 假跟牌逼顶 Minimax 拦截]', () => {
    // 5-I：上家（座位 3）首出 ♠A，我方持 ♠2 ♣2 ♥A ♦3 + 葫芦7（♦2 已出）
    const state = buildConservedState({
        mine: hand('s2 c2 hA d3 s7 h7 c7 s4 h4'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('h2 sK d9 c9 h9 s9'), [], []],
        playedCards: [c('d2')],
        mustStayUnseen: [c('h2'), c('sK')],
        currentSeat: 0,
        lead: { seat: 3, cards: [c('sA')] },
    });
    // 5A：跟出 ♣2 后对手直接用 ♥2 反压
    simulateHardAgainst(state, greedyOpponent, '反例5-直接反压♥2');

    // 5B：跟出 ♣2 后三家全部 pass；次轮我方首出 ♦3，对手 1 用中间牌 ♠K 压，我方跟 ♥A 逼 ♥2 收尾
    let midKingUsed = false;
    simulateHardAgainst(state, (st, seat) => {
        if (st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('c2')) return { action: 'pass' };
        if (seat === 1 && !midKingUsed && st.lead && st.lead.seat_index === 0 && st.lead.cards[0] === c('d3')) {
            midKingUsed = true;
            return { action: 'play', cards: [c('sK')] };
        }
        if (seat !== 1 && st.lead && st.lead.cards[0] === c('sK')) return { action: 'pass' };
        return greedyOpponent(st, seat);
    }, '反例5-跟逼被pass+次轮中间牌♠K');
    assert.equal(midKingUsed, true);

    // 5C：全程隐忍 pass
    simulateHardAgainst(state, (st, seat) => (st.lead ? { action: 'pass' } : greedyOpponent(st, seat)), '反例5-全pass');

    // 5-II（Minimax 反向校验）：场外同时有 ♥2 与 ♦2（可组对 2）时，持 ♠2 ♣2 + 对A + 对6 + 对7 跟 ♠A：
    // 若只看兑子分支（假设对手拆 ♥2 压 ♣2）会误以为 对A 能晋升对子明大；但对手握 对2 隐忍 pass 后我方必败，必须拦截！
    const falseFollowState = buildConservedState({
        mine: hand('s2 c2 hA cA d6 c6 d7 c7'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('h2 d2 d9 c9 h9 s9'), [], []],
        mustStayUnseen: [c('h2'), c('d2')],
        currentSeat: 0,
        lead: { seat: 3, cards: [c('sA')] },
    });
    const falseFollowView = deepFreeze(engine.buildSeatView(falseFollowState, 0));
    const falseFollowDecision = bot.decide(falseFollowView, 'hard');
    assertLegal(falseFollowView, falseFollowDecision);
    assert.equal(/记牌倒推/.test(falseFollowDecision.reason), false, `隐忍分支必败时不得误判动态必胜: ${falseFollowDecision.reason}`);
});
