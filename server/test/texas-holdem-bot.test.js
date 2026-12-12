const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const engine = require('../texas-holdem-engine');
const { BOT_LEVELS, decideBotAction, estimateEquity, madeHandStrength, preflopStrength } = require('../texas-holdem-bot');

function seat(id, index, stack) {
    return { seat_id: id, seat_index: index, stack };
}

test('bot module has no route to hidden state: no database, routes or online-state imports', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'texas-holdem-bot.js'), 'utf8');
    const requires = [...source.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map(match => match[1]).sort();
    assert.deepEqual(requires, ['./texas-holdem-engine', 'crypto']);
    assert.equal(/state_json|\.deck\b|db\.prepare/.test(source), false);
});

test('decision depends only on the cropped view: changing hidden opponent cards changes nothing', () => {
    const makeState = opponentHole => {
        const used = new Set(['As', 'Kd', ...opponentHole]);
        const rest = engine.createDeck().filter(card => !used.has(card));
        // 发牌从按钮左手开始：seat 2（电脑）先拿牌
        const deck = ['As', opponentHole[0], 'Kd', opponentHole[1], ...rest];
        return engine.startHand({ players: [seat(1, 0, 1000), seat(2, 1, 1000)], buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck });
    };
    const strongOpponent = engine.applyAction(makeState(['Ac', 'Ad']), 1, { type: 'raise', amount: 60 });
    const weakOpponent = engine.applyAction(makeState(['7c', '2d']), 1, { type: 'raise', amount: 60 });
    const viewA = engine.buildSeatView(strongOpponent, 2);
    const viewB = engine.buildSeatView(weakOpponent, 2);
    assert.deepEqual(viewA, viewB);
    for (const level of BOT_LEVELS) {
        const seeded = () => {
            let counter = 0;
            return (a, b) => {
                counter += 1;
                const max = b === undefined ? a : b - a;
                const min = b === undefined ? 0 : a;
                return min + (counter * 7919) % max;
            };
        };
        assert.deepEqual(
            decideBotAction({ view: viewA, level, randomInt: seeded() }),
            decideBotAction({ view: viewB, level, randomInt: seeded() }),
            level,
        );
    }
});

test('Monte Carlo samples only cards the bot cannot see', () => {
    const hole = ['As', 'Ah'];
    const board = ['Kd', '7c', '2h'];
    const known = ['Qs', 'Qh'];
    const drawn = new Set();
    const spy = max => {
        const value = crypto.randomInt(max);
        drawn.add(max);
        return value;
    };
    const equity = estimateEquity({ hole, board, opponents: 1, knownCards: known, randomInt: spy, iterations: 50 });
    assert.ok(equity > 0.7 && equity <= 1);
    // 未知牌 = 52 - 2 - 3 - 2 = 45，第一次抽样范围不超过 45
    assert.equal(Math.max(...drawn), 45);
    assert.equal(estimateEquity({ hole, board, opponents: 0 }), 1);
    const aa = estimateEquity({ hole: ['As', 'Ah'], board: [], opponents: 1, iterations: 400 });
    const trash = estimateEquity({ hole: ['7c', '2d'], board: [], opponents: 1, iterations: 400 });
    assert.ok(aa > 0.75, `AA 单挑胜率 ${aa}`);
    assert.ok(trash < 0.45, `72o 单挑胜率 ${trash}`);
});

test('hand strength heuristics order hands sensibly', () => {
    assert.ok(preflopStrength(['As', 'Ah']) > preflopStrength(['Ks', 'Qs']));
    assert.ok(preflopStrength(['Ks', 'Qs']) > preflopStrength(['Ks', 'Qd']));
    assert.ok(preflopStrength(['Ks', 'Qd']) > preflopStrength(['7c', '2d']));
    assert.equal(preflopStrength(['As', 'Ah']), 1);
    assert.ok(madeHandStrength(['As', 'Kd'], ['Ah', '7c', '2d']) > madeHandStrength(['9s', '8d'], ['Ah', '7c', '2d']));
    // 公共牌上的对子不算自己的牌力
    assert.ok(madeHandStrength(['9s', '8d'], ['Kh', 'Kc', '2d']) < 0.3);
    assert.ok(madeHandStrength(['Qs', 'Jd'], ['Th', '9c', '2d']) > madeHandStrength(['Qs', '4d'], ['Th', '8c', '2d']));
});

test('premium hands do not fold, trash folds to a big shove at every level', () => {
    const shove = (hole, botStack = 1000) => {
        const used = new Set(['Kc', 'Kd', ...hole]);
        const rest = engine.createDeck().filter(card => !used.has(card));
        const deck = [hole[0], 'Kc', hole[1], 'Kd', ...rest];
        let state = engine.startHand({ players: [seat(1, 0, 1000), seat(2, 1, botStack)], buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck });
        state = engine.applyAction(state, 1, { type: 'all_in' });
        return engine.buildSeatView(state, 2);
    };
    for (const level of BOT_LEVELS) {
        for (let trial = 0; trial < 10; trial += 1) {
            assert.notEqual(decideBotAction({ view: shove(['As', 'Ah']), level }).type, 'fold', `${level} AA`);
            assert.equal(decideBotAction({ view: shove(['7c', '2d']), level }).type, 'fold', `${level} 72o`);
        }
    }
});

test('bots always produce legal actions and full bot hands conserve chips within a time budget', () => {
    let decisions = 0;
    let elapsed = 0;
    for (let round = 0; round < 40; round += 1) {
        const count = 2 + (round % 9);
        const players = Array.from({ length: count }, (_, i) => seat(i + 1, i, 200 + ((round * 37 + i * 91) % 1500)));
        const total = players.reduce((sum, player) => sum + player.stack, 0);
        let state = engine.startHand({ players, buttonSeatIndex: round % count, smallBlind: 5, bigBlind: 10, deck: engine.shuffleDeck(engine.createDeck()) });
        let guard = 0;
        while (state.street !== 'complete' && guard < 300) {
            guard += 1;
            const seatId = state.current_seat_id;
            const view = engine.buildSeatView(state, seatId);
            const level = BOT_LEVELS[(seatId + round) % 3];
            const started = process.hrtime.bigint();
            const decision = decideBotAction({ view, level, history: {} });
            elapsed += Number(process.hrtime.bigint() - started) / 1e6;
            decisions += 1;
            state = engine.applyAction(state, seatId, decision);
        }
        assert.equal(state.street, 'complete');
        assert.equal(state.players.reduce((sum, player) => sum + player.stack, 0), total);
    }
    const average = elapsed / decisions;
    assert.ok(average < 40, `平均决策耗时 ${average.toFixed(1)}ms`);
});

test('bots weigh their own stack: a playable hand calls a small raise but folds to a whole-stack shove', () => {
    const facing = action => {
        const hole = ['Ts', '9s'];
        const used = new Set(['Kc', 'Qd', ...hole]);
        const rest = engine.createDeck().filter(card => !used.has(card));
        const deck = [hole[0], 'Kc', hole[1], 'Qd', ...rest];
        let state = engine.startHand({ players: [seat(1, 0, 1000), seat(2, 1, 1000)], buttonSeatIndex: 0, smallBlind: 10, bigBlind: 20, deck });
        state = engine.applyAction(state, 1, action);
        return engine.buildSeatView(state, 2);
    };
    for (const level of BOT_LEVELS) {
        let smallCalls = 0;
        let shoveFolds = 0;
        for (let trial = 0; trial < 20; trial += 1) {
            if (decideBotAction({ view: facing({ type: 'raise', amount: 60 }), level }).type !== 'fold') smallCalls += 1;
            if (decideBotAction({ view: facing({ type: 'all_in' }), level }).type === 'fold') shoveFolds += 1;
        }
        assert.ok(smallCalls >= 18, `${level} T9s 面对小加注应继续：${smallCalls}/20`);
        assert.equal(shoveFolds, 20, `${level} T9s 面对全下整手筹码应弃牌`);
    }
});

test('short deck: Monte Carlo samples only the 36-card deck and hand ranking follows Triton order', () => {
    const drawn = new Set();
    const spy = max => { drawn.add(max); return crypto.randomInt(max); };
    estimateEquity({ hole: ['As', 'Ah'], board: ['Kd', '7c', '6h'], opponents: 1, randomInt: spy, iterations: 30, variant: 'short_deck' });
    // 未知牌 = 36 - 2 - 3 = 31
    assert.equal(Math.max(...drawn), 31);
    // 同花（短牌大于葫芦）的成牌强度高于葫芦
    const flush = madeHandStrength(['Ah', 'Th'], ['9h', '7h', '6h', 'Kc', '9c'], 'short_deck');
    const fullHouse = madeHandStrength(['Kd', 'Ks'], ['9h', '7h', '6h', 'Kc', '9c'], 'short_deck');
    assert.ok(flush > fullHouse, `同花 ${flush} 葫芦 ${fullHouse}`);
    // 标准德州相反
    assert.ok(madeHandStrength(['Ah', 'Th'], ['9h', '7h', '6h', 'Kc', '9c']) < madeHandStrength(['Kd', 'Ks'], ['9h', '7h', '6h', 'Kc', '9c']));
    // 起手牌：同花连张在短牌里加分更多，整体不低于 0.2
    assert.ok(preflopStrength(['9s', '8s'], 'short_deck') > preflopStrength(['9s', '8s']));
    assert.ok(preflopStrength(['7c', '6d'], 'short_deck') >= 0.2);
    assert.ok(preflopStrength(['As', 'Ah'], 'short_deck') > preflopStrength(['Ks', 'Qs'], 'short_deck'));
});

test('short deck bots produce legal actions and conserve chips', () => {
    for (let round = 0; round < 30; round += 1) {
        const count = 2 + (round % 5);
        const players = Array.from({ length: count }, (_, i) => seat(i + 1, i, 200 + ((round * 37 + i * 91) % 1500)));
        const total = players.reduce((sum, player) => sum + player.stack, 0);
        let state = engine.startHand({ players, buttonSeatIndex: round % count, smallBlind: 5, bigBlind: 10, deck: engine.shuffleDeck(engine.createDeck('short_deck')), variant: 'short_deck' });
        let guard = 0;
        while (state.street !== 'complete' && guard < 300) {
            guard += 1;
            const seatId = state.current_seat_id;
            const view = engine.buildSeatView(state, seatId);
            assert.equal(view.variant, 'short_deck');
            const decision = decideBotAction({ view, level: BOT_LEVELS[(seatId + round) % 3], history: {} });
            state = engine.applyAction(state, seatId, decision);
        }
        assert.equal(state.street, 'complete');
        assert.equal(state.players.reduce((sum, player) => sum + player.stack, 0), total);
    }
});
