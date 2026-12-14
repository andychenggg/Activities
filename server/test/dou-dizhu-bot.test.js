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

const ranksOf = cards => cards.map(card => (card >= 52 ? card - 36 : Math.floor(card / 4) + 3)).sort((a, b) => a - b);

test('a bomb is kept for last: bomb + a pair leads the pair, bomb + two plays leads one of them', () => {
    for (const level of ['normal', 'hard']) {
        const pairFirst = bot.decide(playingView({ me: hand(9, 9, 9, 9, 4, 4), counts: [6, 10, 10] }), level);
        assert.deepEqual(ranksOf(pairFirst.cards), [4, 4], `${level}：先出对子，炸弹最后出才翻倍`);
        assert.match(pairFirst.reason, /炸弹/);
        const oneFirst = bot.decide(playingView({ me: hand(9, 9, 9, 9, 4, 6), counts: [6, 10, 10] }), level);
        assert.deepEqual(ranksOf(oneFirst.cards), [4]);
    }
    // 对手剩的张数正好能接这手走完时，先炸再出
    const risky = bot.decide(playingView({ me: hand(9, 9, 9, 9, 4, 4), counts: [6, 2, 10] }), 'normal');
    assert.notDeepEqual(ranksOf(risky.cards), [4, 4]);
});

test('farmers feed a teammate who has two cards left with the smallest pair', () => {
    const decision = bot.decide(playingView({ me: hand(3, 5, 5, 8, 8, 10, 12), mySeat: 1, landlord: 0, counts: [15, 7, 2] }), 'normal');
    assert.deepEqual(ranksOf(decision.cards), [5, 5]);
    assert.match(decision.reason, /队友只剩 2 张/);
});

test('a weak landlord keeps the big joker instead of beating a single 2', () => {
    const weak = hand(17, 3, 5, 7, 9, 11, 4, 4, 8, 8, 6, 6);
    const landlord = bot.decide(playingView({ me: weak, mySeat: 0, landlord: 0, counts: [12, 15, 17], lead: { seat: 1, cards: hand(15) } }), 'normal');
    assert.equal(landlord.action, 'pass');
    assert.match(landlord.reason, /牌力不够|小王/);
});

test('no skipping levels: with the small joker still out nobody spends the big joker on a single 2 or lower', () => {
    const cards = hand(17, 3, 5, 7, 9, 11, 4, 4, 8, 8, 6, 6);
    // 农民：地主出单 2，小王还在外面、地主还有 15 张 → 不拿大王去打
    const farmer = bot.decide(playingView({ me: cards, mySeat: 1, landlord: 0, counts: [15, 12, 17], lead: { seat: 0, cards: hand(15) } }), 'hard');
    assert.equal(farmer.action, 'pass');
    assert.match(farmer.reason, /不越级/);
    // 小王已经出过：大王就是最大的单张，照常压
    const jokerGone = [{ seat_index: 2, action: 'play', cards: [52] }, { seat_index: 0, action: 'play', cards: hand(15) }];
    const free = bot.decide(playingView({ me: cards, mySeat: 1, landlord: 0, counts: [15, 12, 16], lead: { seat: 0, cards: hand(15) }, history: jokerGone }), 'hard');
    assert.deepEqual(free.cards, [53]);
    // 地主快走完（3 张）：顾不上留大王
    const urgent = bot.decide(playingView({ me: cards, mySeat: 1, landlord: 0, counts: [3, 12, 17], lead: { seat: 0, cards: hand(15) } }), 'normal');
    assert.deepEqual(urgent.cards, [53]);
    // 对方出单 A：手里有 2 用 2 压，不拿大王
    const withTwo = hand(17, 15, 3, 5, 7, 9, 11, 4, 4, 8, 8, 6, 6);
    const overAce = bot.decide(playingView({ me: withTwo, mySeat: 1, landlord: 0, counts: [15, 13, 17], lead: { seat: 0, cards: hand(14) } }), 'normal');
    assert.equal(overAce.action, 'play');
    assert.notDeepEqual(overAce.cards, [53]);
});

test('farmers lead pairs when the landlord just passed on a small pair', () => {
    const pair = hand(6, 6);
    const history = [
        { seq: 1, seat_index: 2, action: 'play', cards: pair, combo: identify(pair)[0] },
        { seq: 2, seat_index: 0, action: 'pass' },
        { seq: 3, seat_index: 1, action: 'pass' },
    ];
    const me = hand(3, 5, 7, 9, 4, 4, 13, 15);
    const plain = bot.decide(playingView({ me, mySeat: 1, landlord: 0, counts: [15, 8, 12] }), 'normal');
    assert.deepEqual(ranksOf(plain.cards), [3], '没有线索时先调小单');
    const dodge = bot.decide(playingView({ me, mySeat: 1, landlord: 0, counts: [15, 8, 12], history }), 'normal');
    assert.deepEqual(ranksOf(dodge.cards), [4, 4]);
    assert.match(dodge.reason, /对子没要/);
});

test('hard farmer: with the teammate as the main runner the door seat blocks the landlord', () => {
    const me = hand(13, 3, 5, 7, 9, 4, 4, 8, 8, 10, 10);
    const decision = bot.decide(playingView({ me, mySeat: 2, landlord: 0, counts: [15, 4, 11], lead: { seat: 0, cards: hand(12) } }), 'hard');
    assert.deepEqual(ranksOf(decision.cards), [13]);
    assert.match(decision.reason, /主跑/);
});

test('hard farmer next to the landlord keeps the smallest single for a teammate close to finishing', () => {
    const decision = bot.decide(playingView({ me: hand(3, 5, 9, 11, 4, 4), mySeat: 1, landlord: 0, counts: [15, 6, 4] }), 'hard');
    assert.deepEqual(ranksOf(decision.cards), [5]);
    assert.match(decision.reason, /留着/);
    const normal = bot.decide(playingView({ me: hand(3, 5, 9, 11, 4, 4), mySeat: 1, landlord: 0, counts: [15, 6, 4] }), 'normal');
    assert.deepEqual(ranksOf(normal.cards), [3]);
});

test('auto-play is the simplest strategy: smallest legal play or pass, never bids or doubles', () => {
    const lead = (cards, seat = 0) => ({ seat, cards });
    assert.deepEqual(ranksOf(bot.decideAutoPlay(playingView({ me: hand(3, 6, 6, 8), mySeat: 1 })).cards), [3]);
    assert.deepEqual(ranksOf(bot.decideAutoPlay(playingView({ me: hand(3, 6, 6, 8), mySeat: 1, lead: lead(hand(5, 5)) })).cards), [6, 6]);
    assert.equal(bot.decideAutoPlay(playingView({ me: hand(3, 6, 6, 8), mySeat: 1, lead: lead(hand(13, 13)) })).action, 'pass');
    // 队友出的也压（托管不分队友），炸弹排在普通牌后面
    assert.deepEqual(ranksOf(bot.decideAutoPlay(playingView({ me: hand(3, 6, 9, 9, 9, 9), mySeat: 1, lead: lead(hand(5), 2) })).cards), [6]);
    assert.deepEqual(ranksOf(bot.decideAutoPlay(playingView({ me: hand(3, 6, 9, 9, 9, 9), mySeat: 1, lead: lead(hand(10)) })).cards), [9, 9, 9, 9]);
    const bidding = playingView({ me: hand(17, 16, 15, 15), mySeat: 1 });
    bidding.hand.status = 'bidding';
    assert.deepEqual(bot.decideAutoPlay(bidding).value, 0);
    bidding.hand.status = 'doubling';
    assert.equal(bot.decideAutoPlay(bidding).action, 'double');
    assert.equal(bot.decideAutoPlay(bidding).value, 0);
});

test('farmers infer landlord cards from the shown bottom cards (and, on hard, from a teammate pair)', () => {
    // 我是座位 2（农民），队友座位 1 出过对 Q，我手里一张 Q：剩下那张 Q 只能在地主手里
    const view = playingView({
        me: [c(12, 2), ...hand(3, 5, 9)], mySeat: 2, landlord: 0, counts: [15, 12, 4],
        history: [{ seat_index: 1, action: 'play', cards: [c(12, 0), c(12, 1)], combo: identify([c(12, 0), c(12, 1)])[0] }],
    });
    view.hand.bottom_cards = [c(14, 0), c(7, 0), c(7, 1)];
    const hard = bot.landlordKnownRanks(view, true);
    assert.equal(hard.get(12), 1, '对 Q 出了、我有一张，剩下的 Q 在地主手里');
    assert.equal(hard.get(7), 2, '底牌两张 7');
    assert.equal(hard.get(14), 1);
    const normal = bot.landlordKnownRanks(view, false);
    assert.equal(normal.get(12), undefined, '普通只看底牌');
    // 地主出掉的底牌不再算
    view.hand.history.push({ seat_index: 0, action: 'play', cards: [c(14, 0)], combo: identify([c(14, 0)])[0] });
    assert.equal(bot.landlordKnownRanks(view, false).get(14), undefined);
});

test('the landlord plays shown bottom cards first among cards of the same rank', () => {
    const me = [c(5, 0), c(5, 1), c(9, 0), c(9, 3), c(13, 0)];
    const view = playingView({ me, mySeat: 0, landlord: 0, counts: [5, 17, 17] });
    view.hand.bottom_cards = [c(9, 3), c(13, 0), c(3, 0)];
    const decision = bot.decideAutoPlay(playingView({ me, mySeat: 0, landlord: 0, counts: [5, 17, 17], lead: { seat: 1, cards: hand(8) } }));
    assert.deepEqual(ranksOf(decision.cards), [9]);
    const withBottom = bot.decideAutoPlay({ ...view, hand: { ...view.hand, lead: { seat_index: 1, cards: hand(8), combo: identify(hand(8))[0] } } });
    assert.deepEqual(withBottom.cards, [c(9, 3)], '同是 9，先出底牌那张');
});

test('hard door seat blocks a card it knows the landlord holds (bottom card or deduced from a teammate pair)', () => {
    const play = (cards, seat) => ({ seat_index: seat, action: 'play', cards, combo: identify(cards)[0] });
    // 底牌里有 K：队友出单 J，门板顶 K（不用 Q，地主拿 K 就能压），普通档不管
    const view = playingView({ me: hand(3, 5, 7, 9, 12, 13, 14), mySeat: 2, landlord: 0, counts: [15, 12, 7], lead: { seat: 1, cards: hand(11) } });
    view.hand.bottom_cards = [c(13, 1), c(4, 1), c(6, 1)];
    const hard = bot.decide(view, 'hard');
    assert.deepEqual(ranksOf(hard.cards), [13]);
    assert.match(hard.reason, /卡住/);
    assert.equal(bot.decide(view, 'normal').action, 'pass');
    // 队友出过对 Q、我有一张 Q：剩下那张 Q 在地主手里，队友出单 J 时门板用 Q 卡住
    const deduced = playingView({
        me: [c(12, 2), ...hand(3, 5, 7, 9, 14)], mySeat: 2, landlord: 0, counts: [15, 10, 6],
        lead: { seat: 1, cards: hand(11) },
        history: [play([c(12, 0), c(12, 1)], 1), { seat_index: 2, action: 'pass' }, { seat_index: 0, action: 'pass' }, play(hand(11), 1)],
    });
    deduced.hand.bottom_cards = [c(4, 1), c(6, 1), c(8, 1)];
    const decision = bot.decide(deduced, 'hard');
    assert.deepEqual(ranksOf(decision.cards), [12]);
    assert.match(decision.reason, /队友出过/);
});

test('the door seat leads a middle single (9-J) instead of the smallest; the other farmer still leads small', () => {
    const cards = hand(3, 5, 10, 7, 7, 13, 13, 17);
    const door = bot.decide(playingView({ me: cards, mySeat: 2, landlord: 0, counts: [17, 17, 8] }), 'normal');
    assert.equal(door.action, 'play');
    assert.deepEqual(ranksOf(door.cards), [10]);
    assert.match(door.reason, /门板/);
    const other = bot.decide(playingView({ me: cards, mySeat: 1, landlord: 0, counts: [17, 8, 17] }), 'normal');
    assert.deepEqual(ranksOf(other.cards), [3]);
});

test('hard door seat after holding a trick and runner passing steps down mid-high singles instead of leading a low single', () => {
    const play = (cards, seat, wild = null) => ({ seat_index: seat, action: 'play', cards, combo: identify(cards, wild)[0] });
    const pass = seat => ({ seat_index: seat, action: 'pass' });

    // 门板（座位 2）刚用 A 顶住地主（座位 0），地主和顺跑位（座位 1）均 pass；门板牌不整且无炸弹，手里有 3、5、Q 和小对 → 降点出 Q，绝不出 3
    const afterAceHistory = [play(hand(4), 0), pass(1), play(hand(14), 2), pass(0), pass(1)];
    const messyWithQueen = hand(3, 5, 12, 6, 6, 8, 8);
    const stepToQueen = bot.decide(playingView({
        me: messyWithQueen, mySeat: 2, landlord: 0, counts: [14, 15, 7], history: afterAceHistory,
    }), 'hard');
    assert.equal(stepToQueen.action, 'play');
    assert.deepEqual(ranksOf(stepToQueen.cards), [12], '从 A 逐步降点到 Q，不能直接丢小单 3');
    assert.match(stepToQueen.reason, /降点/);

    // 门板刚顶 K 后顺跑位不接，手里同时有 J 和 9 和小单 3、5 → 按阶梯从高到低先降到 J（高于 9、低于 K）
    const afterKingHistory = [play(hand(6), 0), pass(1), play(hand(13), 2), pass(0), pass(1)];
    const messyWithJackAndNine = hand(3, 5, 9, 11, 6, 6, 7, 7);
    const stepToJack = bot.decide(playingView({
        me: messyWithJackAndNine, mySeat: 2, landlord: 0, counts: [14, 15, 8], history: afterKingHistory,
    }), 'hard');
    assert.equal(stepToJack.action, 'play');
    assert.deepEqual(ranksOf(stepToJack.cards), [11], '从 K 阶梯降点先出 J');

    // 门板刚用小王（16）或 2（15）扛住地主大牌后顺跑位不接，手里无 8-Q 单张但有单张 K 和小单 3、5 → 降点出 K，不直接跳小单 3
    const afterJokerHistory = [play(hand(15), 0), pass(1), play([c(16)], 2), pass(0), pass(1)];
    const messyWithKing = hand(3, 5, 13, 6, 6, 8, 8);
    const stepFromJokerToKing = bot.decide(playingView({
        me: messyWithKing, mySeat: 2, landlord: 0, counts: [13, 15, 7], history: afterJokerHistory,
    }), 'hard');
    assert.equal(stepFromJokerToKing.action, 'play');
    assert.deepEqual(ranksOf(stepFromJokerToKing.cards), [13], '小王扛牌后无 8-Q 单张时降点出单 K，不丢小单 3');
});

test('hard door seat splits a mid-high pair (QQ/JJ/1010/AA) to pass lead when it has no mid-high single, bomb, or neat structure', () => {
    const play = (cards, seat) => ({ seat_index: seat, action: 'play', cards, combo: identify(cards)[0] });
    const pass = seat => ({ seat_index: seat, action: 'pass' });

    // 门板顶 K 后顺跑位 pass：无 8-Q 单张，只有小单 3、5 与对 QQ、小对 66 → 拆对 QQ 出单 Q 传牌，不出小单 3
    const afterKing = [play(hand(4), 0), pass(1), play(hand(13), 2), pass(0), pass(1)];
    const splitQueenView = playingView({
        me: hand(3, 5, 12, 12, 6, 6), mySeat: 2, landlord: 0, counts: [13, 14, 6], history: afterKing,
    });
    const splitQueen = bot.decide(splitQueenView, 'hard');
    assert.equal(splitQueen.action, 'play');
    assert.deepEqual(ranksOf(splitQueen.cards), [12], '主动拆对 QQ 出单 Q');
    assert.match(splitQueen.reason, /拆对子 QQ/);

    // 门板顶 Q 后顺跑位 pass：手里有对 KK（高于 Q 不可降）与对 1010（低于 Q）和小单 3、4 → 拆低于 Q 的对 1010 出单 10
    const afterQueen = [play(hand(5), 0), pass(1), play(hand(12), 2), pass(0), pass(1)];
    const splitTen = bot.decide(playingView({
        me: hand(3, 4, 6, 10, 10, 13, 13), mySeat: 2, landlord: 0, counts: [13, 14, 7], history: afterQueen,
    }), 'hard');
    assert.equal(splitTen.action, 'play');
    assert.deepEqual(ranksOf(splitTen.cards), [10], '按上一轮 Q 向下挑最近可拆对 1010 出单 10');
    assert.match(splitTen.reason, /拆对子 10 10/);

    // 门板用 2 扛牌后顺跑位 pass：手里无 8-K 单/对，只有对 AA 和小单 3、5、小对 66 → 允许拆 AA 出单 A，不丢小单 3
    const afterTwo = [play(hand(14), 0), pass(1), play(hand(15), 2), pass(0), pass(1)];
    const splitAce = bot.decide(playingView({
        me: hand(3, 5, 14, 14, 6, 6), mySeat: 2, landlord: 0, counts: [12, 14, 6], history: afterTwo,
    }), 'hard');
    assert.equal(splitAce.action, 'play');
    assert.deepEqual(ranksOf(splitAce.cards), [14]);
});

test('hard door seat steps down continuously across multiple rounds without getting stuck or cliff-dropping to 3', () => {
    const play = (cards, seat) => ({ seat_index: seat, action: 'play', cards, combo: identify(cards)[0] });
    const pass = seat => ({ seat_index: seat, action: 'pass' });

    // 第 1 轮刚顶 A 没人接 → 第 2 轮降到 Q → 同伴仍不接 → 第 3 轮拆 JJ 降到 J → 同伴仍不接 → 第 4 轮出单 9
    const history1 = [play(hand(4), 0), pass(1), play(hand(14), 2), pass(0), pass(1)];
    const cards1 = [c(3, 0), c(5, 0), c(9, 0), c(11, 0), c(11, 1), c(12, 0), c(6, 0), c(6, 1)];
    const d1 = bot.decide(playingView({ me: cards1, mySeat: 2, landlord: 0, counts: [14, 15, 8], history: history1 }), 'hard');
    assert.deepEqual(ranksOf(d1.cards), [12], '第一级从 A 降到 Q');

    const cards2 = cards1.filter(id => id !== d1.cards[0]);
    const history2 = [...history1, play(d1.cards, 2), pass(0), pass(1)];
    const d2 = bot.decide(playingView({ me: cards2, mySeat: 2, landlord: 0, counts: [14, 15, 7], history: history2 }), 'hard');
    assert.deepEqual(ranksOf(d2.cards), [9], '第二级先用现成中单 9（不无故先拆 JJ）');

    // 若没有现成中单 9，则从 A → Q → 拆 JJ 出 J → 过渡单 7，全程不跳 3
    const chainCards1 = [c(3, 0), c(5, 0), c(7, 0), c(11, 0), c(11, 1), c(12, 0), c(6, 0), c(6, 1)];
    const c1 = bot.decide(playingView({ me: chainCards1, mySeat: 2, landlord: 0, counts: [14, 15, 8], history: history1 }), 'hard');
    assert.deepEqual(ranksOf(c1.cards), [12]);

    const chainCards2 = chainCards1.filter(id => id !== c1.cards[0]);
    const chainHist2 = [...history1, play(c1.cards, 2), pass(0), pass(1)];
    const c2 = bot.decide(playingView({ me: chainCards2, mySeat: 2, landlord: 0, counts: [14, 15, 7], history: chainHist2 }), 'hard');
    assert.deepEqual(ranksOf(c2.cards), [11], 'Q 仍无人接时拆 JJ 降到 J');
    assert.match(c2.reason, /拆对子 JJ/);

    const chainCards3 = chainCards2.filter(id => id !== c2.cards[0]);
    const chainHist3 = [...chainHist2, play(c2.cards, 2), pass(0), pass(1)];
    const c3 = bot.decide(playingView({ me: chainCards3, mySeat: 2, landlord: 0, counts: [14, 15, 6], history: chainHist3 }), 'hard');
    assert.deepEqual(ranksOf(c3.cards), [7], 'J 仍无人接时继续降到 7（不直接出剩下的另一张 J，也不跳到 3）');
});

test('hard door seat exception: allows leading a small single when holding a bomb or a highly neat hand', () => {
    const play = (cards, seat) => ({ seat_index: seat, action: 'play', cards, combo: identify(cards)[0] });
    const pass = seat => ({ seat_index: seat, action: 'pass' });
    const afterKing = [play(hand(4), 0), pass(1), play(hand(13), 2), pass(0), pass(1)];

    // 1) 持有炸弹兜底：允许先出小单 3 按自己节奏进攻（即便手里也有 10 / Q）
    const withBomb = hand(8, 8, 8, 8, 3, 5, 10, 6, 6);
    const bombLead = bot.decide(playingView({
        me: withBomb, mySeat: 2, landlord: 0, counts: [14, 14, 9], history: afterKing,
    }), 'hard');
    assert.equal(bombLead.action, 'play');
    assert.deepEqual(ranksOf(bombLead.cards), [3]);
    assert.match(bombLead.reason, /炸弹/);

    // 2) 无炸弹但牌型整齐度高（顺子 5-9 + 对 JJ + 控制单 2 + 仅 1 张散小单 3，共 4 手）：不拆对 JJ，允许直接走小单 3
    const neatHand = hand(3, 5, 6, 7, 8, 9, 11, 11, 15);
    const neatLead = bot.decide(playingView({
        me: neatHand, mySeat: 2, landlord: 0, counts: [14, 14, 9], history: afterKing,
    }), 'hard');
    assert.equal(neatLead.action, 'play');
    assert.deepEqual(ranksOf(neatLead.cards), [3]);
    assert.match(neatLead.reason, /牌型整齐/);
});

test('hard runner seat cooperates with door seat: actively takes over when playable, waits when scattered until rank drops', () => {
    const play = (cards, seat) => ({ seat_index: seat, action: 'play', cards, combo: identify(cards)[0] });
    const pass = seat => ({ seat_index: seat, action: 'pass' });

    // 门板（座位 2）刚从 K 降点到单 10 传牌，地主（座位 0）pass：顺跑位（座位 1）牌较整时主动用 Q 接过牌权
    const stepDownHistory = [
        play(hand(4), 0), pass(1), play(hand(13), 2), pass(0), pass(1),
        play(hand(10), 2), pass(0),
    ];
    const playableRunner = hand(4, 12, 6, 6, 7, 7, 7, 5, 15);
    const takeDecision = bot.decide(playingView({
        me: playableRunner, mySeat: 1, landlord: 0, counts: [13, 9, 11],
        lead: { seat: 2, cards: hand(10) }, history: stepDownHistory,
    }), 'hard');
    assert.equal(takeDecision.action, 'play');
    assert.deepEqual(ranksOf(takeDecision.cards), [12], '顺跑位主动用 Q 接过门板降点传来的 10');
    assert.match(takeDecision.reason, /顺跑位/);

    // 顺跑位手牌极散（无顺子、无三张、无炸弹、无控制大牌，多手散小牌仅一张孤 K）：门板出 J 时不乱接，暂 pass
    const scatteredRunner = hand(3, 4, 8, 10, 13, 5, 5, 9, 9);
    const scatteredDecision = bot.decide(playingView({
        me: scatteredRunner, mySeat: 1, landlord: 0, counts: [13, 9, 11],
        lead: { seat: 2, cards: hand(11) },
        history: [play(hand(4), 0), pass(1), play(hand(13), 2), pass(0), pass(1), play(hand(11), 2), pass(0)],
    }), 'hard');
    assert.equal(scatteredDecision.action, 'pass', '顺跑位手牌极散时保留孤张 K，不盲目抢接');

    // 顺跑位需要保 A：门板从 A 降到 Q 时顺跑位有 6 手（无控制大牌）只剩 A 能压 → 暂 pass 保 A；等门板再降到 9 时顺跑位用 10 顺手接过
    const waitRunner = hand(3, 3, 4, 6, 8, 10, 14, 11, 11, 11);
    const passOnQueen = bot.decide(playingView({
        me: waitRunner, mySeat: 1, landlord: 0, counts: [13, 10, 11],
        lead: { seat: 2, cards: hand(12) },
        history: [play(hand(4), 0), pass(1), play(hand(14), 2), pass(0), pass(1), play(hand(12), 2), pass(0)],
    }), 'hard');
    assert.equal(passOnQueen.action, 'pass', '不轻易耗掉唯一的 A 去接门板的 Q');

    const takeOnNine = bot.decide(playingView({
        me: waitRunner, mySeat: 1, landlord: 0, counts: [13, 10, 10],
        lead: { seat: 2, cards: hand(9) },
        history: [
            play(hand(4), 0), pass(1), play(hand(14), 2), pass(0), pass(1),
            play(hand(12), 2), pass(0), pass(1),
            play(hand(9), 2), pass(0),
        ],
    }), 'hard');
    assert.equal(takeOnNine.action, 'play');
    assert.deepEqual(ranksOf(takeOnNine.cards), [10], '门板继续降到 9 后，顺跑位顺手用 10 接牌并保住 A');

    // 对称配合 1：顺跑位喂小单给主跑门板（门板接完只剩最后 1 手三带二可冲刺），门板主动用中单 10 接过来收尾；若门板只剩单 2 加两张散单（非必胜），则不耗 2 抢队友牌
    const mainRunnerDoor = hand(10, 7, 7, 7, 4, 4);
    const acceptFeed = bot.decide(playingView({
        me: mainRunnerDoor, mySeat: 2, landlord: 0, counts: [12, 11, 6],
        lead: { seat: 1, cards: hand(3) },
    }), 'hard');
    assert.equal(acceptFeed.action, 'play');
    assert.deepEqual(ranksOf(acceptFeed.cards), [10], '主跑门板主动接过顺跑位喂来的小单 3');
    assert.match(acceptFeed.reason, /主跑/);

    const scatteredShortDoor = hand(15, 4, 7);
    const holdTwoOnTeammate = bot.decide(playingView({
        me: scatteredShortDoor, mySeat: 2, landlord: 0, counts: [12, 11, 3],
        lead: { seat: 1, cards: hand(6) },
    }), 'hard');
    assert.equal(holdTwoOnTeammate.action, 'pass', '主跑门板剩单 2 加两张散单时不盲目交 2 抢队友小牌');

    // 对称配合 2：门板此前已在 <= J 的单张上 pass（顶不住单牌）且地主剩牌不多（4 张），顺跑位牌不整且无炸弹时不盲目放小单直通地主
    const doorExhaustedHistory = [play(hand(10), 0), pass(1), pass(2)];
    const runnerControlLead = bot.decide(playingView({
        me: hand(3, 5, 10, 6, 6, 8, 8), mySeat: 1, landlord: 0, counts: [4, 7, 10],
        history: doorExhaustedHistory,
    }), 'hard');
    assert.equal(runnerControlLead.action, 'play');
    assert.notDeepEqual(ranksOf(runnerControlLead.cards), [3], '门板已顶不住单牌且地主剩 4 张，顺跑位不盲目放小单 3');
});

test('hard farmer cooperation respects endgame boundaries, laizi wild cards, and zero hidden-card leakage', () => {
    const play = (cards, seat, wild = null) => ({ seat_index: seat, action: 'play', cards, combo: identify(cards, wild)[0] });
    const pass = seat => ({ seat_index: seat, action: 'pass' });
    const afterKing = [play(hand(4), 0), pass(1), play(hand(13), 2), pass(0), pass(1)];

    // 1) 地主报单（剩 1 张）：门板绝不拆对出单或降点送单，改出对子
    const landlordAtOne = bot.decide(playingView({
        me: hand(3, 5, 11, 11, 6, 6), mySeat: 2, landlord: 0, counts: [1, 10, 6], history: afterKing,
    }), 'hard');
    assert.equal(landlordAtOne.cards.length, 2, '地主报单时严禁拆对出单');

    // 2) 队友报单（剩 1 张）：门板优先喂最小单张 3，不降点卡死队友
    const teammateAtOne = bot.decide(playingView({
        me: hand(3, 5, 11, 6, 6, 8, 8), mySeat: 2, landlord: 0, counts: [10, 1, 7], history: afterKing,
    }), 'hard');
    assert.deepEqual(ranksOf(teammateAtOne.cards), [3], '队友报单必须喂最小单 3');

    // 3) 癞子模式（J=11 为癞子）：单癞子不构成炸弹时，绝不把癞子单张 J 当普通中高单打掉，而是拆天然对 QQ 出单 Q；双癞子凑出软炸时则按有炸弹放行小单
    const laiziAfterAce = [play(hand(4), 0, 11), pass(1), play(hand(14), 2, 11), pass(0), pass(1)];
    const laiziDecision = bot.decide(playingView({
        me: hand(3, 5, 11, 12, 12, 6, 6), mySeat: 2, landlord: 0, counts: [13, 13, 7],
        wild: 11, history: laiziAfterAce,
    }), 'hard');
    assert.equal(laiziDecision.action, 'play');
    assert.deepEqual(ranksOf(laiziDecision.cards), [12], '保护单张癞子 J，主动拆天然对 QQ 出单 Q');
    assert.ok(resolvePlay(laiziDecision.cards, 11, null, laiziDecision.comboKey).combo);

    const laiziSoftBombDecision = bot.decide(playingView({
        me: hand(3, 5, 11, 11, 12, 12, 6, 6), mySeat: 2, landlord: 0, counts: [13, 13, 8],
        wild: 11, history: laiziAfterAce,
    }), 'hard');
    assert.deepEqual(ranksOf(laiziSoftBombDecision.cards), [3], '双癞子 + 对子能组软炸兜底，允许走小单 3');
    assert.ok(resolvePlay(laiziSoftBombDecision.cards, 11, null, laiziSoftBombDecision.comboKey).combo);

    // 4) 零偷牌隐私验证：保持某座位视图不变、随机重洗另外两家暗牌 20 次，困难模式决策 100% 一致
    let state = engine.createHandState({ variant: 'classic', doublingEnabled: false, firstBidder: 0 });
    while (state.status !== 'finished') {
        if (state.status === 'redeal') {
            state = engine.createHandState({ variant: 'classic', doublingEnabled: false, firstBidder: 1 });
            continue;
        }
        const seat = state.currentSeat;
        const baseView = engine.buildSeatView(state, seat);
        const expected = bot.decide(baseView, 'hard');
        if (state.status === 'playing') {
            const others = [0, 1, 2].filter(s => s !== seat);
            const pool = [...state.hands[others[0]], ...state.hands[others[1]]];
            const len0 = state.hands[others[0]].length;
            for (let trial = 0; trial < 10; trial += 1) {
                const shuffled = pool.slice().sort((a, b) => ((a * 31 + trial * 17) % 53) - ((b * 31 + trial * 17) % 53));
                const cloned = JSON.parse(JSON.stringify(state));
                cloned.hands[others[0]] = shuffled.slice(0, len0);
                cloned.hands[others[1]] = shuffled.slice(len0);
                const reshuffledView = engine.buildSeatView(cloned, seat);
                assert.deepEqual(bot.decide(reshuffledView, 'hard'), expected);
            }
        }
        engine.applyAction(state, seat, expected, { actor: 'bot', reason: expected.reason });
    }
});

function doublingView({
    me,
    mySeat = 1,
    landlord = 0,
    variant = 'classic',
    wild = null,
    bottom = null,
}) {
    return {
        me: { seat_index: mySeat, role: mySeat === landlord ? 'landlord' : 'farmer', cards: me },
        seats: [0, 1, 2].map(seat => ({
            seat_index: seat,
            card_count: seat === landlord ? 20 : 17,
            role: seat === landlord ? 'landlord' : 'farmer',
            can_double: seat !== landlord,
        })),
        hand: {
            status: 'doubling',
            variant,
            doubling_enabled: true,
            landlord_seat: landlord,
            bottom_cards: bottom,
            wild_rank: wild,
            bids: [{ seat_index: landlord, value: 3 }],
            bid_value: 3,
            history: [{ seq: 1, seat_index: landlord, action: 'bid', value: 3 }],
        },
    };
}

test('decideDouble fix #1: bomb + 5-turn neat hand doubles on normal and hard (no missed double)', () => {
    // 7777 + 8-9-10-J-Q + KKK带3 + AA + 55（17 张：有炸弹 + 5 手 0 散单整齐，无王无 2）
    const cards = hand(7, 7, 7, 7, 8, 9, 10, 11, 12, 13, 13, 13, 3, 14, 14, 5, 5);
    assert.equal(cards.length, 17);
    const view = doublingView({ me: cards, bottom: [c(4, 1), c(6, 1), c(9, 2)] });

    const normal = bot.decide(view, 'normal');
    assert.equal(normal.action, 'double');
    assert.equal(normal.value, 1);
    assert.match(normal.reason, /有炸弹/);
    assert.match(normal.reason, /牌型整齐（5 手）/);

    const hard = bot.decide(view, 'hard');
    assert.equal(hard.value, 1);
    assert.match(hard.reason, /加倍/);

    // 简单档保持保守：无大牌富余、非三项全占时不盲目加倍
    const easy = bot.decide(view, 'easy');
    assert.equal(easy.value, 0);
    assert.match(easy.reason, /保守/);
});

test('decideDouble fix #2: strong high-card control (including AAA/KKK/QQ) + neat structure doubles without needing a bomb', () => {
    // 用例 A：小王 + 2 + AAA带3 + KKK带4 + 7-8-9-10-J + QQ（AAA+KKK 构成飞机带单 3、4，共 5 手 0 弱单）
    const handA = hand(16, 15, 14, 14, 14, 3, 13, 13, 13, 4, 7, 8, 9, 10, 11, 12, 12);
    assert.equal(handA.length, 17);
    const viewA = doublingView({ me: handA, bottom: [c(5, 1), c(6, 1), c(9, 2)] });
    for (const level of ['normal', 'hard']) {
        const res = bot.decideDouble(viewA, level);
        assert.equal(res.value, 1, `${level} 应对小王+2+AAA+KKK+顺子+QQ 加倍`);
        assert.match(res.reason, /牌力强/);
        assert.match(res.reason, /牌型整齐（5 手）/);
    }

    // 用例 B：22 + AAA带3 + KKK带4 + 7-8-9-10-J + QQ（AAA+KKK 飞机带单 3、4，共 4 手 0 弱单）
    const handB = hand(15, 15, 14, 14, 14, 3, 13, 13, 13, 4, 7, 8, 9, 10, 11, 12, 12);
    assert.equal(handB.length, 17);
    const viewB = doublingView({ me: handB, bottom: [c(5, 1), c(6, 1), c(9, 2)] });
    for (const level of ['normal', 'hard']) {
        const res = bot.decideDouble(viewB, level);
        assert.equal(res.value, 1, `${level} 应对 22+AAA+KKK+顺子+QQ 加倍`);
        assert.match(res.reason, /牌力强/);
        assert.match(res.reason, /牌型整齐（4 手）/);
    }

    // 用例 C：非相邻三张的 6 手整齐好牌（小王 + 2 + AAA带3 + QQQ带4 + 7-8-9-10-J + KK，6 手 0 弱单）
    const handC = hand(16, 15, 14, 14, 14, 3, 12, 12, 12, 4, 7, 8, 9, 10, 11, 13, 13);
    assert.equal(handC.length, 17);
    for (const level of ['normal', 'hard']) {
        const res = bot.decideDouble(doublingView({ me: handC }), level);
        assert.equal(res.value, 1);
        assert.match(res.reason, /牌型整齐（6 手）/);
    }
});

test('decideDouble fix #3: high cards with 11 scattered turns (1 of 3 only) does not recklessly double', () => {
    // 大王 + 22 + 33,44,66,77,99 + 10,J,K,A（17 张：11 手碎牌，仅占牌力强一项）
    const scattered = hand(17, 15, 15, 3, 3, 4, 4, 6, 6, 7, 7, 9, 9, 10, 11, 13, 14);
    assert.equal(scattered.length, 17);
    const view = doublingView({ me: scattered, bottom: [c(5, 0), c(5, 1), c(8, 0)] });
    for (const level of ['easy', 'normal', 'hard']) {
        const res = bot.decideDouble(view, level);
        assert.equal(res.value, 0, `${level} 对 11 手散牌不应加倍`);
        assert.match(res.reason, /11 手/);
        assert.match(res.reason, /不冒险加倍/);
    }
});

test('decideDouble prevents double-counting: rocket or 2222 triggering hasBomb is excluded from strongPower', () => {
    // 1) 王炸 + 15 张碎牌（即使剩余牌里含单 2 与对 A，刨除王炸后牌力仅 3.5 < 7.5，且 12 手不整）→ 不加倍
    const rocketScattered = hand(16, 17, 3, 3, 4, 4, 5, 6, 8, 8, 9, 10, 11, 13, 14, 14, 15);
    assert.equal(rocketScattered.length, 17);
    const evalRocket = bot.evaluateDoubleHand(rocketScattered);
    assert.equal(evalRocket.hasBomb, true);
    assert.equal(evalRocket.strongPower, false, '王炸已计入有炸弹，不得重复计入牌力强');
    assert.equal(evalRocket.highNeatness, false);
    for (const level of ['easy', 'normal', 'hard']) {
        const res = bot.decideDouble(doublingView({ me: rocketScattered }), level);
        assert.equal(res.value, 0, `${level} 不得因王炸一牌两吃而误加倍`);
        assert.match(res.reason, /仅有炸弹/);
    }

    // 2) 2222 + 13 张碎牌（即使剩余牌里含大王与对 A，刨除 2222 后牌力 5.5 < 7.5，且 10 手不整）→ 不加倍
    const fourTwosScattered = hand(15, 15, 15, 15, 17, 14, 14, 3, 3, 4, 4, 5, 6, 8, 8, 9, 11);
    assert.equal(fourTwosScattered.length, 17);
    const evalTwos = bot.evaluateDoubleHand(fourTwosScattered);
    assert.equal(evalTwos.hasBomb, true);
    assert.equal(evalTwos.strongPower, false, '2222 已计入有炸弹，不得重复计入牌力强');
    assert.equal(evalTwos.highNeatness, false);
    for (const level of ['easy', 'normal', 'hard']) {
        const res = bot.decideDouble(doublingView({ me: fourTwosScattered }), level);
        assert.equal(res.value, 0, `${level} 不得因 2222 一牌两吃而误加倍`);
        assert.match(res.reason, /仅有炸弹/);
    }

    // 3) 对照：7777 触发“有炸弹”时，额外持有的王炸保留在牌力池中，真实满足“有炸弹 + 牌力强”→ 正常加倍
    const twoRealDimensions = hand(7, 7, 7, 7, 16, 17, 3, 3, 4, 4, 5, 6, 9, 9, 10, 11, 13);
    assert.equal(twoRealDimensions.length, 17);
    const evalBoth = bot.evaluateDoubleHand(twoRealDimensions);
    assert.equal(evalBoth.hasBomb, true);
    assert.equal(evalBoth.strongPower, true);
    assert.equal(bot.decideDouble(doublingView({ me: twoRealDimensions }), 'normal').value, 1);
});

test('decideDouble hard level adjusts borderline 2-of-3 hands using revealed bottom cards', () => {
    // 压线两项好牌（17 张，不含王、3、4、6，只占两张 2）：22 + AAA带5 + KKK带7 + 8-9-10-J-Q + 1010（牌力 8.0 + 5 手整齐，无炸弹）
    const borderline = [
        c(15, 0), c(15, 1),
        c(14, 0), c(14, 1), c(14, 2), c(5, 0),
        c(13, 0), c(13, 1), c(13, 2), c(7, 0),
        c(8, 0), c(9, 0), c(10, 0), c(11, 0), c(12, 0),
        c(10, 1), c(10, 2),
    ];
    assert.equal(borderline.length, 17);
    assert.equal(new Set(borderline).size, 17);

    // 底牌亮出大王 + 小王 + 2：明显补强 3 分地主，hard 收紧不加倍；normal 仍按标准三占二加倍
    const monsterBottom = [53, 52, c(15, 3)];
    const strongBottomView = doublingView({ me: borderline, bottom: monsterBottom });
    const hardTight = bot.decideDouble(strongBottomView, 'hard');
    assert.equal(hardTight.value, 0, '底牌双王+2 时困难档应收紧压线牌');
    assert.match(hardTight.reason, /明底牌.*补强地主/);
    assert.equal(bot.decideDouble(strongBottomView, 'normal').value, 1, '普通档按标准三占二加倍');

    // 同一副手牌，底牌亮出 3 + 4 + 6（无王无 2 无 A）：hard 果断加倍
    const weakBottom = [c(3, 0), c(4, 0), c(6, 0)];
    const weakBottomView = doublingView({ me: borderline, bottom: weakBottom });
    const hardBold = bot.decideDouble(weakBottomView, 'hard');
    assert.equal(hardBold.value, 1, '底牌偏弱时困难档应果断加倍');
    assert.match(hardBold.reason, /明底牌偏弱，果断加倍/);

    // 三项全占的超强牌（7777 + 大王 + 22 + AAA带5 + 8-9-10-J-Q-K），即便底牌亮出小王+双2，hard 与 easy 也都加倍
    const allThree = [
        c(7, 0), c(7, 1), c(7, 2), c(7, 3),
        53, c(15, 0), c(15, 1),
        c(14, 0), c(14, 1), c(14, 2), c(5, 0),
        c(8, 0), c(9, 0), c(10, 0), c(11, 0), c(12, 0), c(13, 0),
    ];
    assert.equal(allThree.length, 17);
    const allThreeView = doublingView({ me: allThree, bottom: [52, c(15, 2), c(15, 3)] });
    for (const level of ['easy', 'normal', 'hard']) {
        const res = bot.decideDouble(allThreeView, level);
        assert.equal(res.value, 1, `${level} 三项全占应加倍`);
        assert.match(res.reason, /三项全占/);
    }
});

test('decideDouble adapts to laizi wild patching/soft bombs and tightens single-bomb hands in no_shuffle', () => {
    // 1) 癞子补顺子实现整齐度高（wild = 5）：小王 + 22 + AAA带3 + KKK带4 + 7-8-9-[癞5]-J-Q（牌力强 + 5 手整齐）→ 加倍
    const laiziPatched = hand(16, 15, 15, 14, 14, 14, 3, 13, 13, 13, 4, 7, 8, 9, 5, 11, 12);
    assert.equal(laiziPatched.length, 17);
    const laiziPatchedRes = bot.decideDouble(doublingView({ me: laiziPatched, variant: 'laizi', wild: 5 }), 'normal');
    assert.equal(laiziPatchedRes.value, 1);
    assert.match(laiziPatchedRes.reason, /牌力强.*牌型整齐/);

    // 2) 合理的癞子软炸（wild = 5）：QQQ + 单癞子(5) 组软炸 QQQQ + 7-8-9-10-J + KKK带3 + AA + 44（有炸弹 + 5 手整齐）→ 加倍
    const laiziValidSoftBomb = hand(12, 12, 12, 5, 7, 8, 9, 10, 11, 13, 13, 13, 3, 14, 14, 4, 4);
    assert.equal(laiziValidSoftBomb.length, 17);
    const laiziSoftRes = bot.decideDouble(doublingView({ me: laiziValidSoftBomb, variant: 'laizi', wild: 5 }), 'normal');
    assert.equal(laiziSoftRes.value, 1);
    assert.match(laiziSoftRes.reason, /有炸弹.*牌型整齐/);

    // 3) 拒绝极弱单癞子强凑软炸（wild = 6）：444 + 单癞子(6) + 大王 + 22 + AA + 散牌（仅牌力强一项，不把 444+单癞算炸弹）→ 不加倍
    const laiziWeakForced = hand(4, 4, 4, 6, 17, 15, 15, 14, 14, 3, 3, 5, 8, 9, 11, 13, 13);
    assert.equal(laiziWeakForced.length, 17);
    assert.equal(bot.decideDouble(doublingView({ me: laiziWeakForced, variant: 'laizi', wild: 6 }), 'normal').value, 0);
    assert.equal(bot.decideDouble(doublingView({ me: laiziWeakForced, variant: 'laizi', wild: 6 }), 'hard').value, 0);

    // 4) 拒绝同一张单癞子既凑软炸又补顺子（wild = 5）：JJJ + 单癞子(5) + 3 + 4 + 6-7-8-9 + QQQ + KK + AA → 不加倍
    const laiziSingleWildConflict = hand(11, 11, 11, 5, 3, 4, 6, 7, 8, 9, 12, 12, 12, 13, 13, 14, 14);
    assert.equal(laiziSingleWildConflict.length, 17);
    assert.equal(bot.decideDouble(doublingView({ me: laiziSingleWildConflict, variant: 'laizi', wild: 5 }), 'normal').value, 0);

    // 5) 不洗牌模式：普通单炸 + 5 手整齐但无大牌（7777 + 8-9-10-J-Q + KKK带3 + AA + 55）不泛滥加倍；双炸 + 4 手整齐则正常加倍
    const oneBombNeat = hand(7, 7, 7, 7, 8, 9, 10, 11, 12, 13, 13, 13, 3, 14, 14, 5, 5);
    const noShuffleOneBomb = bot.decideDouble(doublingView({ me: oneBombNeat, variant: 'no_shuffle' }), 'normal');
    assert.equal(noShuffleOneBomb.value, 0, '不洗牌普通单炸+无大牌不应泛滥加倍');

    const twoBombsNeat = hand(6, 6, 6, 6, 7, 7, 7, 7, 8, 9, 10, 11, 12, 13, 13, 13, 3);
    assert.equal(twoBombsNeat.length, 17);
    const noShuffleTwoBombs = bot.decideDouble(doublingView({ me: twoBombsNeat, variant: 'no_shuffle' }), 'normal');
    assert.equal(noShuffleTwoBombs.value, 1, '不洗牌双炸+整齐应加倍');

    // 6) 四癞子炸：四张癞子（wild = 6）+ 牌力强（大王 + 22）→ 有炸弹 + 牌力强加倍，且四张癞子不重复折算进牌力分
    const fourWildBomb = hand(6, 6, 6, 6, 17, 15, 15, 3, 3, 4, 4, 8, 8, 9, 10, 11, 13);
    assert.equal(fourWildBomb.length, 17);
    assert.equal(bot.decideDouble(doublingView({ me: fourWildBomb, variant: 'laizi', wild: 6 }), 'normal').value, 1);
    const fourWildScattered = hand(6, 6, 6, 6, 3, 3, 4, 4, 5, 8, 8, 9, 10, 11, 13, 14, 15);
    assert.equal(fourWildScattered.length, 17);
    assert.equal(bot.decideDouble(doublingView({ me: fourWildScattered, variant: 'laizi', wild: 6 }), 'normal').value, 0, '四癞子炸+散小牌不得一牌两吃');
});

test('decideDouble never leaks hidden cards when reshuffling opponents and leaves decideBid completely unchanged', () => {
    // 构造真实线上加倍阶段：座位 0 直接叫 3 分成为地主，座位 1、2 进入加倍阶段
    const state = engine.createHandState({ variant: 'laizi', doublingEnabled: true, firstBidder: 0 });
    engine.applyAction(state, 0, { action: 'bid', value: 3 }, { actor: 'bot', reason: '叫 3 分' });
    assert.equal(state.status, 'doubling');

    for (const farmerSeat of [1, 2]) {
        const baseView = engine.buildSeatView(state, farmerSeat);
        const baselineDecisions = Object.fromEntries(bot.LEVELS.map(lvl => [lvl, bot.decide(baseView, lvl)]));
        const otherFarmer = farmerSeat === 1 ? 2 : 1;
        const bottomSet = new Set(state.bottom);
        const landlordHidden = state.hands[0].filter(card => !bottomSet.has(card));
        const hiddenPool = [...landlordHidden, ...state.hands[otherFarmer]];

        for (let trial = 0; trial < 20; trial += 1) {
            const shuffled = hiddenPool.slice().sort((a, b) => ((a * 37 + trial * 23) % 53) - ((b * 37 + trial * 23) % 53));
            const cloned = JSON.parse(JSON.stringify(state));
            cloned.hands[0] = [...state.bottom, ...shuffled.slice(0, landlordHidden.length)];
            cloned.hands[otherFarmer] = shuffled.slice(landlordHidden.length);
            const reshuffledView = engine.buildSeatView(cloned, farmerSeat);
            for (const lvl of bot.LEVELS) {
                assert.deepEqual(bot.decide(reshuffledView, lvl), baselineDecisions[lvl], `重洗暗牌第 ${trial} 次 ${lvl} 加倍决策必须完全一致`);
            }
        }
    }

    // decideBid 零回归校验：原叫分分值与阈值（5->1, 7->2, 9->3）保持不变
    const bidZero = { me: { seat_index: 0, cards: hand(17, 3, 3, 4, 4, 6, 6, 7, 7, 9, 9, 10, 10, 11, 13, 14, 14) }, seats: [], hand: { status: 'bidding', bids: [] } };
    const bidOne = { me: { seat_index: 0, cards: hand(17, 15, 3, 3, 4, 4, 6, 6, 7, 7, 9, 9, 10, 11, 13, 14, 8) }, seats: [], hand: { status: 'bidding', bids: [] } };
    const bidTwo = { me: { seat_index: 0, cards: hand(17, 15, 15, 3, 3, 4, 4, 6, 6, 7, 7, 9, 9, 10, 11, 13, 14) }, seats: [], hand: { status: 'bidding', bids: [] } };
    const bidThree = { me: { seat_index: 0, cards: hand(16, 17, 15, 3, 3, 4, 4, 6, 6, 7, 7, 9, 9, 10, 11, 13, 14) }, seats: [], hand: { status: 'bidding', bids: [] } };
    assert.equal(bot.decideBid(bidZero, 'normal').value, 0);
    assert.equal(bot.decideBid(bidOne, 'normal').value, 1);
    assert.equal(bot.decideBid(bidTwo, 'normal').value, 2);
    assert.equal(bot.decideBid(bidThree, 'normal').value, 3);
});
