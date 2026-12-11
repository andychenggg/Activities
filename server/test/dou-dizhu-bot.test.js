const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const bot = require('../dou-dizhu-bot');
const engine = require('../dou-dizhu-online');
const { identify, resolvePlay } = require('../dou-dizhu-cards');

const c = (rank, suit = 0) => (rank === 16 ? 52 : rank === 17 ? 53 : (rank - 3) * 4 + suit);
const hand = (...ranks) => {
    const used = new Map();
    return ranks.map(rank => {
        const suit = used.get(rank) || 0;
        used.set(rank, suit + 1);
        return c(rank, suit);
    });
};

// 构造一个出牌阶段的视图（形状与 buildSeatView 一致）
function playingView({ me, mySeat = 0, landlord = 0, counts = [17, 17, 17], lead = null, history = [], wild = null }) {
    return {
        me: { seat_index: mySeat, role: mySeat === landlord ? 'landlord' : 'farmer', cards: me },
        seats: [0, 1, 2].map(seat => ({ seat_index: seat, card_count: seat === mySeat ? me.length : counts[seat], role: seat === landlord ? 'landlord' : 'farmer' })),
        hand: {
            status: 'playing', landlord_seat: landlord, wild_rank: wild, current_seat: mySeat, bids: [],
            lead: lead ? { seat_index: lead.seat, cards: lead.cards, combo: identify(lead.cards, wild)[0] } : null,
            history,
        },
    };
}

function runGame({ levels, variant = 'classic', doublingEnabled = false, firstBidder = 0, onDecision }) {
    let state = engine.createHandState({ variant, doublingEnabled, firstBidder });
    let guard = 0;
    while (state.status !== 'finished') {
        if (state.status === 'redeal') {
            state = engine.createHandState({ variant, doublingEnabled, firstBidder: (state.firstBidder + 1) % 3 });
            continue;
        }
        const seats = state.status === 'doubling' ? [0, 1, 2].filter(seat => state.doubles[seat] === null) : [state.currentSeat];
        for (const seat of seats) {
            const view = engine.buildSeatView(state, seat);
            const decision = bot.decide(view, levels[seat]);
            onDecision?.(seat, view, decision, state);
            engine.applyAction(state, seat, decision, { actor: 'bot', reason: decision.reason });
        }
        guard += 1;
        assert.ok(guard < 400, '对局应在有限步内结束');
    }
    return state;
}

test('bot module is pure: it never touches the database or the deck', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'dou-dizhu-bot.js'), 'utf8');
    assert.doesNotMatch(source, /require\(['"]\.\/db['"]\)|better-sqlite3|dou-dizhu-online|state\.hands|dealtHands/);
});

test('bots always make legal moves and finish games in every variant and level', () => {
    const combos = [
        ['easy', 'easy', 'easy'], ['normal', 'normal', 'normal'], ['hard', 'hard', 'hard'], ['easy', 'normal', 'hard'],
    ];
    for (const variant of ['classic', 'laizi', 'no_shuffle']) {
        for (const levels of combos) {
            for (let round = 0; round < 12; round += 1) {
                const state = runGame({ levels, variant, doublingEnabled: round % 2 === 0, firstBidder: round % 3 });
                assert.equal(state.status, 'finished');
                assert.equal(state.hands[state.winnerSeat].length, 0);
            }
        }
    }
});

test('every bot decision carries a Chinese reason', () => {
    runGame({
        levels: ['easy', 'normal', 'hard'],
        onDecision: (seat, view, decision) => {
            assert.equal(typeof decision.reason, 'string');
            assert.ok(decision.reason.length >= 4, decision.reason);
            assert.match(decision.reason, /[一-龥]/);
        },
    });
});

test('bot input is exactly the seat view and contains no hidden cards', () => {
    runGame({
        levels: ['hard', 'normal', 'easy'],
        variant: 'laizi',
        doublingEnabled: true,
        onDecision: (seat, view, decision, state) => {
            assert.deepEqual(view, engine.buildSeatView(state, seat));
            const visible = new Set(view.me.cards);
            view.hand.history.forEach(item => (item.cards || []).forEach(card => visible.add(card)));
            (view.hand.bottom_cards || []).forEach(card => visible.add(card));
            const mentioned = JSON.stringify(view);
            for (const other of [0, 1, 2].filter(item => item !== seat)) {
                assert.equal(view.seats[other].remaining_cards, undefined);
                const hidden = state.hands[other].filter(card => !visible.has(card));
                assert.ok(!('cards' in view.seats[other]));
                // 视图里出现的所有牌号都来自自己的手牌、出牌记录或亮出的底牌
                hidden.forEach(card => assert.ok(!view.me.cards.includes(card)));
            }
            const ids = [];
            JSON.parse(mentioned, (key, value) => {
                if ((key === 'cards' || key === 'bottom_cards') && Array.isArray(value)) ids.push(...value);
                return value;
            });
            ids.forEach(card => assert.ok(visible.has(card), `牌 ${card} 不应出现在座位 ${seat} 的视图里`));
            if (decision.action === 'play') decision.cards.forEach(card => assert.ok(view.me.cards.includes(card)));
        },
    });
});

test('bids follow hand strength and never undercut the current bid', () => {
    const strong = { me: { seat_index: 0, cards: hand(16, 17, 15, 15, 15, 14, 14, 13, 12, 11, 10, 9, 8, 7, 7, 4, 3) }, seats: [], hand: { status: 'bidding', bids: [] } };
    const weak = { me: { seat_index: 0, cards: hand(3, 3, 4, 5, 6, 6, 7, 8, 9, 9, 10, 11, 11, 12, 13, 4, 8) }, seats: [], hand: { status: 'bidding', bids: [] } };
    assert.equal(bot.decideBid(strong, 'normal').value, 3);
    assert.match(bot.decideBid(strong, 'normal').reason, /王炸/);
    assert.equal(bot.decideBid(weak, 'normal').value, 0);
    const medium = { ...strong, me: { seat_index: 0, cards: hand(17, 15, 15, 14, 13, 12, 11, 10, 9, 9, 8, 7, 6, 5, 4, 3, 3) } };
    const decision = bot.decideBid({ ...medium, hand: { status: 'bidding', bids: [{ seat_index: 2, value: 3 }] } }, 'normal');
    assert.equal(decision.value, 0);
});

test('normal bot does not beat its teammate but does beat the landlord', () => {
    const me = hand(5, 8, 9, 13, 15);
    const teammateLead = playingView({ me, mySeat: 1, landlord: 0, lead: { seat: 2, cards: hand(4) } });
    assert.equal(bot.decidePlay(teammateLead, 'normal').action, 'pass');
    assert.match(bot.decidePlay(teammateLead, 'normal').reason, /队友/);
    const easy = bot.decidePlay(teammateLead, 'easy');
    assert.equal(easy.action, 'play', '简单电脑不区分队友');
    // 地主下家（座位 1）过小牌：用刚好压过的小牌
    const landlordLead = playingView({ me, mySeat: 1, landlord: 0, lead: { seat: 0, cards: hand(4) } });
    const decision = bot.decidePlay(landlordLead, 'normal');
    assert.equal(decision.action, 'play');
    assert.deepEqual(decision.cards, [c(5)]);
});

test('the door seat (landlord 上家) tops small cards; the landlord 下家 plays small over small', () => {
    const me = hand(5, 8, 9, 13, 15);
    // 地主出小单传到门板（座位 2）
    const single = bot.decidePlay(playingView({ me, mySeat: 2, landlord: 0, lead: { seat: 0, cards: hand(4) } }), 'normal');
    assert.equal(single.action, 'play');
    assert.deepEqual(single.cards, [c(13)], '顶一张 K，不用 5 也不用 2');
    assert.match(single.reason, /门板/);
    const pairs = hand(5, 5, 7, 7, 12, 12, 9, 15);
    const pair = bot.decidePlay(playingView({ me: pairs, mySeat: 2, landlord: 0, lead: { seat: 0, cards: hand(3, 3) } }), 'hard');
    assert.equal(pair.action, 'play');
    assert.deepEqual(pair.cards.map(card => Math.floor(card / 4) + 3), [12, 12]);
    // 队友（地主下家）出小单、地主马上要跟：门板先顶
    const teamTop = bot.decidePlay(playingView({ me, mySeat: 2, landlord: 0, counts: [15, 12, 5], lead: { seat: 1, cards: hand(4) } }), 'normal');
    assert.equal(teamTop.action, 'play');
    assert.deepEqual(teamTop.cards, [c(13)]);
    // 地主下家（座位 1）面对地主小单：过小牌，不顶
    const lower = bot.decidePlay(playingView({ me, mySeat: 1, landlord: 0, lead: { seat: 0, cards: hand(4) } }), 'normal');
    assert.deepEqual(lower.cards, [c(5)]);
    // 地主下家不会去顶门板队友的牌
    const teammate = bot.decidePlay(playingView({ me, mySeat: 1, landlord: 0, lead: { seat: 2, cards: hand(4) } }), 'normal');
    assert.equal(teammate.action, 'pass');
});

test('the split prefers fewer singles over the longest straight', () => {
    const labels = bot.bestDecomposition(hand(3, 3, 4, 4, 5, 6, 7, 8, 8, 9)).map(item => item.combo.label).sort();
    assert.deepEqual(labels, ['单张 8', '对子 33', '对子 44', '顺子 5-9'].sort());
});

test('leading: small singles first (pairs if there are more), never a straight or big cards first', () => {
    const me = hand(3, 3, 4, 4, 5, 6, 7, 8, 8, 9, 11, 15, 17);
    const decision = bot.decidePlay(playingView({ me, mySeat: 0, landlord: 0, counts: [13, 17, 17] }), 'normal');
    assert.equal(decision.action, 'play');
    assert.equal(decision.cards.length, 1, '先调单');
    assert.equal(Math.floor(decision.cards[0] / 4) + 3, 8, '最小的弱单是 8（3、4 成对，5-9 成顺子）');
    const pairsHand = hand(3, 3, 5, 5, 9, 9, 12, 14, 15);
    const pairLead = bot.decidePlay(playingView({ me: pairsHand, mySeat: 0, landlord: 0, counts: [9, 17, 17] }), 'normal');
    assert.deepEqual(pairLead.cards.map(card => Math.floor(card / 4) + 3), [3, 3], '小对比小单多就打对');
});

test('endgame: with a farmer at 2 cards the landlord leads small singles and keeps big pairs to cover', () => {
    const me = hand(3, 4, 6, 8, 15, 15, 14, 14, 13, 13);
    const view = playingView({ me, mySeat: 0, landlord: 0, counts: [10, 2, 9] });
    for (const level of ['normal', 'hard']) {
        const decision = bot.decidePlay(view, level);
        assert.equal(decision.action, 'play');
        assert.deepEqual(decision.cards, [c(3)], `${level} 应先出单 3`);
    }
    // 对手剩 1 张：不出单张，出对子
    const one = bot.decidePlay(playingView({ me, mySeat: 0, landlord: 0, counts: [10, 1, 9] }), 'normal');
    assert.equal(one.cards.length, 2);
});

test('the landlord breaks a pair chain to stop a small pair instead of passing', () => {
    const me = hand(14, 14, 13, 13, 12, 12, 6, 8, 10);
    const view = playingView({ me, mySeat: 0, landlord: 0, counts: [9, 15, 16], lead: { seat: 1, cards: hand(3, 3) } });
    for (const level of ['normal', 'hard']) {
        const decision = bot.decidePlay(view, level);
        assert.equal(decision.action, 'play', `${level} 不应放过对 3`);
        assert.equal(decision.cards.length, 2);
        assert.ok(decision.cards.every(card => Math.floor(card / 4) + 3 >= 12));
    }
});

test('bots take over when the play is unbeatable and the rest can run out', () => {
    // 外面已出完所有 2、王和可能成炸弹的牌：只剩每个点数最多 3 张
    const me = hand(15, 15, 9, 9, 9, 4);
    const playedRanks = [];
    for (let rank = 3; rank <= 14; rank += 1) playedRanks.push(rank);
    const history = [
        { seq: 1, seat_index: 1, action: 'play', cards: [...hand(15, 15), c(16), c(17)].map((card, index) => (index < 2 ? c(15, index + 2) : card)) },
        { seq: 2, seat_index: 2, action: 'play', cards: playedRanks.map(rank => c(rank, 3)) },
    ];
    const view = playingView({ me, mySeat: 2, landlord: 1, counts: [10, 6, 6], lead: { seat: 1, cards: [c(14, 2)] }, history });
    view.hand.lead.cards = [c(14, 2)];
    const decision = bot.decidePlay(view, 'normal');
    assert.equal(decision.action, 'play');
    assert.equal(Math.floor(decision.cards[0] / 4) + 3, 15, '用 2 接管');
    assert.match(decision.reason, /接管/);
    // 队友出的牌，能必胜也会接过来
    const teammateView = playingView({ me, mySeat: 2, landlord: 0, counts: [10, 6, 6], lead: { seat: 1, cards: [c(14, 2)] }, history });
    const teammateDecision = bot.decidePlay(teammateView, 'normal');
    assert.equal(teammateDecision.action, 'play');
    assert.match(teammateDecision.reason, /队友的牌也接过来/);
});

test('bots finish in one play when the whole hand is a legal combo', () => {
    const view = playingView({ me: hand(9, 9, 9, 4, 4), mySeat: 0, landlord: 0 });
    const decision = bot.decidePlay(view, 'easy');
    assert.equal(decision.action, 'play');
    assert.equal(decision.cards.length, 5);
    assert.match(decision.reason, /出完/);
});

test('normal bot keeps bombs unless the opponent is close to winning', () => {
    const me = hand(6, 6, 6, 6, 3, 5, 8, 10, 12);
    const early = playingView({ me, mySeat: 0, landlord: 0, counts: [9, 15, 15], lead: { seat: 1, cards: hand(15) } });
    assert.equal(bot.decidePlay(early, 'normal').action, 'pass');
    assert.match(bot.decidePlay(early, 'normal').reason, /炸弹/);
    const late = playingView({ me, mySeat: 0, landlord: 0, counts: [9, 2, 15], lead: { seat: 1, cards: hand(15) } });
    const decision = bot.decidePlay(late, 'normal');
    assert.equal(decision.action, 'play');
    assert.equal(decision.cards.length, 4);
});

test('when the opponent has one card left the bot avoids leading a small single', () => {
    const view = playingView({ me: hand(3, 7, 7, 9, 9, 14), mySeat: 1, landlord: 0, counts: [1, 6, 17] });
    const decision = bot.decidePlay(view, 'normal');
    assert.notDeepEqual(decision.cards, [c(3)]);
});

test('hard bot uses only played cards to know a single 2 is now the boss card', () => {
    // 大小王都已出过；困难电脑知道 2 外面无人能压
    const history = [
        { seq: 1, seat_index: 1, action: 'play', cards: [c(16)] },
        { seq: 2, seat_index: 2, action: 'play', cards: [c(17)] },
        { seq: 3, seat_index: 0, action: 'pass' },
    ];
    const view = playingView({ me: hand(15, 4, 4), mySeat: 0, landlord: 0, counts: [3, 8, 8], history });
    const decision = bot.decidePlay(view, 'hard');
    assert.equal(decision.action, 'play');
    assert.deepEqual(decision.cards, [c(15)]);
    assert.match(decision.reason, /记牌/);
    assert.equal(bot.unseenCards(view).includes(c(16)), false);
});

test('bot plays are accepted by the rule engine with their combo key', () => {
    const view = playingView({ me: [c(3), c(3, 1), c(3, 2), c(9)], mySeat: 0, landlord: 0, wild: 9, counts: [4, 10, 10] });
    const decision = bot.decidePlay(view, 'hard');
    const resolved = resolvePlay(decision.cards, 9, null, decision.comboKey);
    assert.ok(resolved.combo, JSON.stringify(decision));
});

test('explanation text tells players the bot cannot see their cards', () => {
    const text = bot.BOT_EXPLANATION.join('');
    assert.match(text, /从不把别人的手牌/);
    assert.deepEqual(bot.LEVELS, ['easy', 'normal', 'hard']);
});
