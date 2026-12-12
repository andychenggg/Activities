// 掼蛋电脑决策验收测试（第 3 轮，Claude 编写；实现见 server/guandan-bot.js）。
// 接口约定：
//   decide(view, difficulty) → 动作对象，可直接交给 guandan-online.applyAction，并带 reason（一句中文理由）：
//     { action: 'play', cards, chosenKey?, reason } | { action: 'pass', reason }
//     { action: 'tribute', card, reason } | { action: 'return', card, reason }
//   view 只能是 buildSeatView(state, 自己的座位) 的输出；difficulty ∈ 'easy' | 'normal' | 'hard'。
//   不得读取 view 以外的任何信息（测试传入深度冻结的视图，且 decide 只有这两个参数）。
//   三档要求（PLAN.md“电脑”一节）：
//     easy：能一手出完就出完；跟牌时用能压过的最小一手（优先非炸弹），压不过就不要；首出出最小的一手。
//     normal：在 easy 基础上——不压队友的牌（除非能一手出完）；对手只剩 1 张时首出不出单张（有别的可出时）；
//             尽量不拆炸弹和顺子类，小牌先走，炸弹留到关键时刻。
//     hard：在 normal 基础上记牌（只用 history 里已出的牌推算外面剩什么），优先出外面没人要得起的牌。
//   性能：单次 decide 不超过 100ms。
const test = require('node:test');
const assert = require('node:assert/strict');
const bot = require('../guandan-bot');
const online = require('../guandan-online');
const rules = require('../guandan-rules');
const { cardId } = require('../guandan-cards');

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
const LEVELS = ['easy', 'normal', 'hard'];

function lcg(seed) {
    let value = seed;
    return (max) => { value = (value * 1103515245 + 12345) % 2147483648; return value % max; };
}

function deepFreeze(node) {
    if (node && typeof node === 'object' && !Object.isFrozen(node)) {
        Object.freeze(node);
        Object.values(node).forEach(deepFreeze);
    }
    return node;
}

// 电脑唯一的输入：本座位的裁剪视图（深度冻结，防止改写）
function ask(state, seat, difficulty) {
    const view = deepFreeze(JSON.parse(JSON.stringify(online.buildSeatView(state, seat))));
    const started = Date.now();
    const decision = bot.decide(view, difficulty);
    const spent = Date.now() - started;
    assert.ok(spent <= 100, `${difficulty} 决策用时 ${spent}ms`);
    assert.ok(decision && typeof decision.reason === 'string' && /[一-龥]/.test(decision.reason), '每步都要有中文理由');
    return decision;
}

function act(state, seat, difficulty) {
    const decision = ask(state, seat, difficulty);
    online.applyAction(state, seat, decision, { actor: 'bot', reason: decision.reason });
    return decision;
}

test('decide 只接受视图和难度两个参数', () => {
    assert.equal(typeof bot.decide, 'function');
    assert.ok(bot.decide.length <= 2);
});

test('能一手出完就出完（三档都是）', () => {
    LEVELS.forEach(level => {
        const leading = online.createHandState({ level: 2, leaderSeat: 0, hands: hands('s3 d3 c3 s4 d4', 's5 s6', 's7 s8', 's9 s10') });
        const first = ask(leading, 0, level);
        assert.equal(first.action, 'play', level);
        assert.deepEqual(sorted(first.cards), sorted(hand('s3 d3 c3 s4 d4')), `${level} 首出应一手出完`);

        const following = online.createHandState({ level: 2, leaderSeat: 3, hands: hands('sK dK', 's5 s6', 's7 s8', 's9 d9 s10') });
        online.applyAction(following, 3, { action: 'play', cards: hand('s9 d9') });
        const answer = ask(following, 0, level);
        assert.equal(answer.action, 'play', level);
        assert.deepEqual(sorted(answer.cards), sorted(hand('sK dK')), `${level} 跟牌也应一手出完`);
    });
});

test('easy：跟牌用能压过的最小一手', () => {
    const state = online.createHandState({ level: 2, leaderSeat: 3, hands: hands('sA s3 d6 c8 hJ', 's4 s5', 's9* sQ', 's9 s7') });
    online.applyAction(state, 3, { action: 'play', cards: hand('s9') });
    const decision = ask(state, 0, 'easy');
    assert.equal(decision.action, 'play');
    assert.deepEqual(decision.cards, hand('hJ'));
});

test('normal / hard：不压队友', () => {
    ['normal', 'hard'].forEach(level => {
        const state = online.createHandState({ level: 2, leaderSeat: 2, hands: hands('sA s3 d6 c8 hJ', 's4 s5', 's9 sQ', 's6 s7') });
        online.applyAction(state, 2, { action: 'play', cards: hand('s9') });
        online.applyAction(state, 3, { action: 'pass' });
        assert.equal(ask(state, 0, level).action, 'pass', `${level} 不应压队友的 9`);
    });
});

test('normal / hard：对手只剩 1 张时首出不出单张', () => {
    ['normal', 'hard'].forEach(level => {
        const state = online.createHandState({ level: 2, leaderSeat: 0, hands: hands('s3 d3 s7 d7 sK', 's4', 's5 s6 s8', 's9 s10 sJ') });
        const decision = ask(state, 0, level);
        assert.equal(decision.action, 'play');
        assert.ok(decision.cards.length >= 2, `${level} 下家报单，不应出单张`);
    });
});

test('进贡与还贡：选合法的牌并给出理由', () => {
    LEVELS.forEach(level => {
        const state = online.createHandState({
            level: 5,
            prevFinishOrder: [0, 1, 2, 3],
            hands: hands('BJ d6 sQ c10', 's7', 's8', 'sA dA h5 s3 d4'),
        });
        const tribute = act(state, 3, level);
        assert.equal(tribute.action, 'tribute');
        assert.ok(hand('sA dA').includes(tribute.card), `${level} 进贡必须是 A`);
        const giveBack = act(state, 0, level);
        assert.equal(giveBack.action, 'return');
        assert.ok(hand('d6 c10').includes(giveBack.card), `${level} 只能还 10 以下`);
        assert.equal(state.phase, 'playing');
    });
});

function playHand(state, strategyOf) {
    let steps = 0;
    while (state.phase !== 'finished') {
        online.actingSeats(state).forEach(seat => {
            if (state.phase !== 'finished' && online.actingSeats(state).includes(seat)) act(state, seat, strategyOf(seat));
        });
        steps += 1;
        assert.ok(steps < 1500, '一把不能无限进行');
    }
    return online.handResult(state).finishOrder;
}

test('三档混坐整局模拟：每一步都合法，能连续打完多把（含进贡）', () => {
    const randomInt = lcg(77);
    let prev = null;
    let level = 2;
    for (let round = 0; round < 12; round += 1) {
        const state = online.createHandState({ level, prevFinishOrder: prev, randomInt });
        prev = playHand(state, seat => LEVELS[(seat + round) % 3]);
        assert.equal(new Set(prev).size, 4);
        level = 2 + randomInt(13);
    }
});

function matchUp(strong, weak, hands, seed) {
    const randomInt = lcg(seed);
    let strongWins = 0;
    let prev = null;
    const teamLevels = [2, 2];
    let playingTeam = 0;
    for (let round = 0; round < hands; round += 1) {
        const strongTeam = round % 2; // 轮换座位，抵消座位与发牌影响
        const state = online.createHandState({ level: teamLevels[playingTeam], prevFinishOrder: prev, randomInt });
        prev = playHand(state, seat => (rules.teamOf(seat) === strongTeam ? strong : weak));
        if (rules.handOutcome(prev).winnerTeam === strongTeam) strongWins += 1;
        const result = rules.applyHandResult({ teamLevels, playingTeam }, prev);
        if (result.gameWinner !== null) { teamLevels[0] = 2; teamLevels[1] = 2; playingTeam = 0; prev = null; } else {
            teamLevels[0] = result.teamLevels[0]; teamLevels[1] = result.teamLevels[1]; playingTeam = result.playingTeam;
        }
    }
    return strongWins;
}

test('棋力：normal 队对 easy 队、hard 队对 easy 队，40 把至少赢 24 把', () => {
    const normalWins = matchUp('normal', 'easy', 40, 2026);
    assert.ok(normalWins >= 24, `normal 只赢了 ${normalWins}/40`);
    const hardWins = matchUp('hard', 'easy', 40, 1212);
    assert.ok(hardWins >= 24, `hard 只赢了 ${hardWins}/40`);
});
