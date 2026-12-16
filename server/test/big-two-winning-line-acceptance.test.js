// 锄大D必胜状态（倒推收尾）3 项盲区独立黑盒验收测试
// 约束：只通过公开 API（big-two-cards / big-two-online / big-two-bot / big-two-online-routes）调用
// decide 与真实 hintsFor（buildResponse.hints），不耦合任何 big-two-bot 内部私有函数名。
const test = require('node:test');
const assert = require('node:assert/strict');
const cards = require('../big-two-cards');
const engine = require('../big-two-online');
const bot = require('../big-two-bot');
const { createOnlineService } = require('../big-two-online-routes');

const SUIT = { d: 0, c: 1, h: 2, s: 3 };
const RANK = { 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14, 2: 15 };
const c = (text) => cards.cardId(RANK[text.slice(1)], SUIT[text[0]]);
const hand = (text) => text.split(/\s+/).filter(Boolean).map(c);
const sameSet = (a, b) => a.length === b.length && a.slice().sort((x, y) => x - y).every((v, i) => v === b.slice().sort((x, y) => x - y)[i]);

function seeded(seed) {
    let value = seed;
    return (max) => {
        value = (value * 1103515245 + 12345) % 2147483648;
        return value % max;
    };
}

function deepFreeze(value) {
    if (value && typeof value === 'object') {
        Object.values(value).forEach(deepFreeze);
        Object.freeze(value);
    }
    return value;
}

function assertLegalDecision(view, decision, label = '') {
    const prefix = label ? `${label}: ` : '';
    assert.ok(decision && typeof decision === 'object', `${prefix}返回动作对象`);
    assert.ok(typeof decision.reason === 'string' && /[一-龥]/.test(decision.reason), `${prefix}理由须为非空中文`);
    const lead = view.hand.lead && view.hand.lead.seat_index !== view.me.seat_index ? view.hand.lead.combo : null;
    if (decision.action === 'pass') {
        assert.ok(lead, `${prefix}首出不能 pass`);
        return;
    }
    assert.equal(decision.action, 'play', `${prefix}action 须为 play 或 pass`);
    assert.ok(Array.isArray(decision.cards) && decision.cards.length > 0, `${prefix}出牌非空`);
    decision.cards.forEach(card => assert.ok(view.me.cards.includes(card), `${prefix}只能出自己手里的牌`));
    const resolved = cards.resolvePlay(decision.cards, lead, view.hand.required_card);
    assert.equal(resolved.error, undefined, `${prefix}${resolved.error || ''}`);
}

// 构造满足 52 张完整牌堆守恒的真实中盘/残局状态：
// - seat 0 持有 mine；
// - playedCards 放入早期出牌历史；
// - 其余未出过的 2 与高牌（A/K/Q 等，保证外场仍有大单/大对/金刚，不因填历史意外抬高明大）优先分配进三家对手手牌；
// - 多余低牌自动归入早期 history，确保 hands[0..3] ⊔ history === 52 张完整副牌！
function buildRealMidgameState({
    mine,
    oppCounts = [8, 8, 8],
    oppFixed = [[], [], []],
    playedCards = [],
    mustStayUnseen = [],
    currentSeat = 0,
    lead = null, // { seat: 1, cards: [...] }
    requiredCard = null,
}) {
    const used = new Set([...mine, ...playedCards]);
    oppFixed.forEach(list => list.forEach(card => {
        assert.ok(!used.has(card), `牌重复分配: ${cards.cardLabel(card)}`);
        used.add(card);
    }));
    mustStayUnseen.forEach(card => assert.ok(!playedCards.includes(card), `mustStayUnseen 与 playedCards 冲突: ${cards.cardLabel(card)}`));

    // 若有当前桌面 lead，确保 lead 的牌也记录在最后一条 history 中（与真实 applyAction 一致）
    const leadCards = lead ? lead.cards.slice() : [];
    leadCards.forEach(card => {
        if (!used.has(card)) used.add(card);
    });

    // 剩余可用牌按从大到小排序：把所有没显式打出的 2、A、K、Q 及 mustStayUnseen 优先塞进对手暗牌，绝不误放进 filler history
    const remainingDesc = cards.createDeck().filter(card => !used.has(card)).sort((a, b) => b - a);
    const prioritySet = new Set(mustStayUnseen.filter(card => !used.has(card)));
    const prioritized = [
        ...remainingDesc.filter(card => prioritySet.has(card)),
        ...remainingDesc.filter(card => !prioritySet.has(card)),
    ];

    const oppHands = oppFixed.map(list => list.slice());
    let cursor = 0;
    for (let idx = 0; idx < 3; idx += 1) {
        assert.ok(oppHands[idx].length <= oppCounts[idx], `对手 ${idx + 1} 固定牌数超出 oppCounts`);
        while (oppHands[idx].length < oppCounts[idx]) {
            assert.ok(cursor < prioritized.length, '牌堆余牌不足以填满 oppCounts');
            oppHands[idx].push(prioritized[cursor]);
            cursor += 1;
        }
    }
    const fillerHistoryCards = prioritized.slice(cursor);
    // 校验所有未显式打出的 2 都留在场外对手手里（除非对手总张数极小装不下）
    const totalOppSlots = oppCounts[0] + oppCounts[1] + oppCounts[2];
    if (totalOppSlots >= 4) {
        fillerHistoryCards.forEach(card => {
            assert.notEqual(cards.cardRank(card), cards.RANK_TWO, `未指定已出的 2 (${cards.cardLabel(card)}) 不应落入填充历史`);
        });
    }

    const history = [];
    const allEarlierPlayed = [...fillerHistoryCards, ...playedCards.filter(card => !leadCards.includes(card))];
    allEarlierPlayed.forEach((card, idx) => {
        const combo = cards.identify([card]);
        history.push({
            seq: idx + 1,
            seat_index: (idx % 3) + 1,
            actor: 'human',
            action: 'play',
            cards: [card],
            combo,
        });
    });

    let leadObj = null;
    if (lead) {
        const combo = cards.identify(leadCards);
        assert.ok(combo, 'lead 必须是合法牌型');
        leadObj = { seat_index: lead.seat, cards: combo.cards, combo };
        history.push({
            seq: history.length + 1,
            seat_index: lead.seat,
            actor: 'human',
            action: 'play',
            cards: combo.cards,
            combo,
        });
    }

    const state = {
        status: 'playing',
        hands: [
            cards.sortCards(mine),
            cards.sortCards(oppHands[0]),
            cards.sortCards(oppHands[1]),
            cards.sortCards(oppHands[2]),
        ],
        dealtHands: [[], [], [], []],
        leaderSeat: currentSeat,
        requiredCard,
        currentSeat,
        lead: leadObj,
        passCount: 0,
        history,
        playCounts: [1, 1, 1, 1],
        winnerSeat: null,
    };

    // 52 张牌完整性校验
    const seenInHands = state.hands.flat();
    const seenInHistory = state.history.flatMap(entry => entry.cards || []);
    assert.equal(seenInHands.length + seenInHistory.length, 52, '场上余牌 + 历史出牌应恰好 52 张');
    assert.equal(new Set([...seenInHands, ...seenInHistory]).size, 52, '52 张牌互不重复');

    return state;
}

// 通过真实 big-two-online-routes 的 createOnlineService 读取服务端下发给该座位的 hints（即 hintsFor 输出）
function realHintsFor(state, viewerSeat = 0) {
    const now = 100000;
    const stubDb = {
        transaction: fn => (...args) => fn(...args),
        prepare: (sql) => ({
            get: () => {
                if (sql.includes('FROM big_two_games')) {
                    return {
                        id: 1, owner_id: viewerSeat + 1, name: '验收测试桌', status: 'active',
                        online_status: 'playing', online_turn_seconds: 30, online_allow_guests: 1,
                        score_mode: 'rules', rules_json: '{}', revision: 1, online_paused_at_ms: null,
                    };
                }
                if (sql.includes('FROM big_two_online_hands')) {
                    return {
                        id: 1, hand_number: 2, status: state.status, current_seat: state.currentSeat,
                        turn_started_ms: now, turn_deadline_ms: now + 30000, state_json: JSON.stringify(state),
                    };
                }
                return null;
            },
            all: () => {
                if (sql.includes('FROM big_two_players')) {
                    return [0, 1, 2, 3].map(seat => ({
                        id: seat + 1, seat_index: seat, name: `玩家${seat}`, user_id: seat + 1,
                        is_bot: 0, bot_level: null, auto_play: 0, ready: 0, last_seen_ms: now,
                    }));
                }
                return [];
            },
            run: () => ({ changes: 1 }),
        }),
    };
    const service = createOnlineService(stubDb);
    const snapshot = service.buildResponse(1, { userId: viewerSeat + 1 }, now);
    return snapshot.hints;
}

// 运行四人对局直到结束：seat 0 使用指定档位 bot.decide，其余三家使用可定制的对抗策略（默认优先压牌并尽快跑完）
function playOutWithAdversary(initialState, seat0Level, opponentPolicy) {
    const state = JSON.parse(JSON.stringify(initialState));
    let steps = 0;
    while (state.status === 'playing') {
        steps += 1;
        assert.ok(steps < 200, '对局步数异常超限');
        const seat = state.currentSeat;
        const view = deepFreeze(engine.buildSeatView(state, seat));
        let decision;
        if (seat === 0) {
            decision = bot.decide(view, seat0Level);
            assertLegalDecision(view, decision, `step ${steps} (${seat0Level})`);
        } else {
            decision = opponentPolicy(state, seat, view);
        }
        engine.applyAction(state, seat, { action: decision.action, cards: decision.cards }, {
            actor: seat === 0 ? 'bot' : 'human',
            reason: decision.reason || null,
        });
    }
    return state;
}

// 通用贪心对抗对手：若能一手出完立即出完；跟牌时若有指定必压牌或能压过则积极压制；首出时优先打五张/多张加速跑牌
function aggressiveAdversary(state, seat) {
    const myHand = state.hands[seat];
    const lead = state.lead && state.lead.seat_index !== seat ? state.lead.combo : null;
    const plays = cards.generatePlays(myHand, lead, state.requiredCard);
    if (!plays.length) return { action: 'pass' };
    const finish = plays.find(p => p.cards.length === myHand.length);
    if (finish) return { action: 'play', cards: finish.cards };
    if (!lead) {
        // 首出优先打五张 → 三条 → 对子 → 最大单张，逼死失去牌权的一方
        const bySizeDesc = plays.slice().sort((a, b) => b.combo.size - a.combo.size || cards.compareCombos(b.combo, a.combo));
        return { action: 'play', cards: bySizeDesc[0].cards };
    }
    // 跟牌：用最大能压的牌抢下出牌权（模拟最强阻击）
    return { action: 'play', cards: plays.at(-1).cards };
}

/* ============================================================================
 * 组 A：Bug 1 防截胡张数约束（normal + hard + hintsFor）
 * ========================================================================== */

test('组A-1 [Bug 1 防报单截胡] 对手剩 1 张时，持 ♠2 ♥2 ♦3 ♣4 + 对7 绝不先垫 ♦3 或 ♣4（normal / hard / hintsFor）', () => {
    const state = buildRealMidgameState({
        mine: hand('s2 h2 d3 c4 s7 h7'),
        oppCounts: [1, 8, 8],
        oppFixed: [[c('sA')], [], []],
    });
    const view = deepFreeze(engine.buildSeatView(state, 0));
    const forbiddenSingles = new Set([c('d3'), c('c4')]);

    for (const level of ['normal', 'hard']) {
        const decision = bot.decide(view, level);
        assertLegalDecision(view, decision, level);
        const fedLowSingle = decision.cards.length === 1 && forbiddenSingles.has(decision.cards[0]);
        assert.equal(fedLowSingle, false, `${level} 在对手报单时误走假必胜垫小单 ${decision.cards.map(cards.cardLabel).join('')} (${decision.reason})`);
    }

    const hints = realHintsFor(state, 0);
    assert.ok(hints.length > 0, '轮到自己出牌时应有提示');
    const firstHint = hints[0];
    const hintFedLowSingle = firstHint.cards.length === 1 && forbiddenSingles.has(firstHint.cards[0]);
    assert.equal(hintFedLowSingle, false, `hintsFor 首条建议误垫小单 ${firstHint.cards.map(cards.cardLabel).join('')}`);
});

test('组A-2 [Bug 1 防剩 2 张连垫单张被截胡] 对手剩 2 张时，持 ♠2 ♥2 ♦3 ♣4 + 对7 绝不走假必胜先垫 ♦3 或 ♣4（normal / hard / hintsFor）', () => {
    const state = buildRealMidgameState({
        mine: hand('s2 h2 d3 c4 s7 h7'),
        oppCounts: [2, 8, 8],
        oppFixed: [hand('d8 sK'), [], []],
    });
    const view = deepFreeze(engine.buildSeatView(state, 0));
    const forbiddenSingles = new Set([c('d3'), c('c4')]);

    for (const level of ['normal', 'hard']) {
        const decision = bot.decide(view, level);
        assertLegalDecision(view, decision, level);
        const fedLowSingle = decision.cards.length === 1 && forbiddenSingles.has(decision.cards[0]);
        assert.equal(fedLowSingle, false, `${level} 在对手剩 2 张时误垫小单 ${decision.cards.map(cards.cardLabel).join('')} (${decision.reason})`);
    }

    const hints = realHintsFor(state, 0);
    const hintFedLowSingle = hints[0].cards.length === 1 && forbiddenSingles.has(hints[0].cards[0]);
    assert.equal(hintFedLowSingle, false, `hintsFor 首条建议在对手剩 2 张时误垫小单 ${hints[0].cards.map(cards.cardLabel).join('')}`);
});

test('组A-3 [Bug 1 防剩 2 张喂非明大对子] 对手剩 2 张时，绝不喂出非明大的 对7 送走对手（normal / hard / hintsFor）', () => {
    // 子场景 A3a：持 ♠2 ♥2 ♦3 + 对7（对手剩 2 张握 对8）：不能贪 3 手把非明大 对7 当过桥牌喂给 2 张对手
    const statePairBridge = buildRealMidgameState({
        mine: hand('s2 h2 d3 d7 c7'),
        oppCounts: [2, 8, 8],
        oppFixed: [hand('d8 c8'), [], []],
    });
    const viewA = deepFreeze(engine.buildSeatView(statePairBridge, 0));
    const pair7 = hand('d7 c7');

    for (const level of ['normal', 'hard']) {
        const decision = bot.decide(viewA, level);
        assertLegalDecision(viewA, decision, `A3a-${level}`);
        assert.equal(sameSet(decision.cards, pair7), false, `A3a ${level} 误把非明大 对7 喂给剩 2 张的对手 (${decision.reason})`);
        // 拆开 ♠2 ♥2 先空打 ♠2 → ♦3 → ♥2 → 对7 实际可 100% 稳赢（对手剩 2 张接完 1 张 ♦3 仍剩 1 张）
        const finalState = playOutWithAdversary(statePairBridge, level, aggressiveAdversary);
        assert.equal(finalState.winnerSeat, 0, `A3a ${level} 应避免被 2 张对手截胡并拿下必胜局`);
    }
    assert.equal(sameSet(realHintsFor(statePairBridge, 0)[0].cards, pair7), false, 'A3a hintsFor 首条建议不得喂出 对7');

    // 子场景 A3b：持 ♠2 ♥2 ♣2 ♦3 ♣4 + 对7（222 + 3 + 4 + 对7，对手剩 2 张）：既不能喂 对7，也不能连垫 ♦3/♣4
    const stateTripleTwo = buildRealMidgameState({
        mine: hand('s2 h2 c2 d3 c4 d7 c7'),
        oppCounts: [2, 8, 8],
        oppFixed: [hand('d8 c8'), [], []],
    });
    const viewB = deepFreeze(engine.buildSeatView(stateTripleTwo, 0));
    const forbiddenSingles = new Set([c('d3'), c('c4')]);
    for (const level of ['normal', 'hard']) {
        const decision = bot.decide(viewB, level);
        assertLegalDecision(viewB, decision, `A3b-${level}`);
        assert.equal(sameSet(decision.cards, pair7), false, `A3b ${level} 不得喂出 对7`);
        assert.equal(decision.cards.length === 1 && forbiddenSingles.has(decision.cards[0]), false, `A3b ${level} 不得垫小单 ♦3/♣4`);
    }
});

test('组A-4 [Bug 1 正向回归] 所有对手剩牌充足（≥ 4 张）时，♠2 ♥2 ♦3 ♣4 + 对7 正确按垫小回大必胜链打赢', () => {
    const state = buildRealMidgameState({
        mine: hand('s2 h2 d3 c4 s7 h7'),
        oppCounts: [5, 6, 6],
        oppFixed: [hand('sA hA d9 c9 h9'), hand('c2 d2 dK cK hK s6'), []],
    });
    const view = deepFreeze(engine.buildSeatView(state, 0));
    const lowBridges = new Set([c('d3'), c('c4')]);

    for (const level of ['normal', 'hard']) {
        const decision = bot.decide(view, level);
        assertLegalDecision(view, decision, level);
        assert.equal(decision.cards.length, 1, `${level} 首手应先垫单张过桥，不拆打对子`);
        assert.ok(lowBridges.has(decision.cards[0]), `${level} 首手应先垫 ♦3 或 ♣4，不浪费先打 2 (${decision.reason})`);
        const finished = playOutWithAdversary(state, level, aggressiveAdversary);
        assert.equal(finished.winnerSeat, 0, `${level} 应完整走通垫小回大必胜链获胜`);
    }
});

test('组A-5 [Bug 1 纯明大不受张数限制] 持 ♠2 ♥2 + 对7（无非明大过桥牌）即使对手剩 1 张仍直接空打明大必胜', () => {
    const state = buildRealMidgameState({
        mine: hand('s2 h2 d7 c7'),
        oppCounts: [1, 8, 8],
        oppFixed: [[c('c2')], hand('sA hA dK cK hK sK dQ cQ'), []],
    });
    const view = deepFreeze(engine.buildSeatView(state, 0));

    for (const level of ['normal', 'hard']) {
        const decision = bot.decide(view, level);
        assertLegalDecision(view, decision, level);
        // 首手必须是明大对 2 或单张 ♠2/♥2，绝不能先出 对7
        assert.ok(decision.cards.every(card => cards.cardRank(card) === cards.RANK_TWO), `${level} 首手应直接打明大 2`);
        const finished = playOutWithAdversary(state, level, aggressiveAdversary);
        assert.equal(finished.winnerSeat, 0, `${level} 纯明大连出应在对手报单下 100% 获胜`);
    }
});

/* ============================================================================
 * 组 B：Bug 2 拆牌变体不吞 2 / 控牌进五张（normal + hard + hintsFor）
 * ========================================================================== */

test('组B-1 [Bug 2 尾手三条不吞 2 进葫芦] ♠2 ♥2 ♦3 ♣4 + 777 首出与跟牌均不把 22 吞进葫芦 7（normal / hard / hintsFor）', () => {
    // 子场景 B1a：首出 ♠2 ♥2 ♦3 ♣4 + ♠7 ♥7 ♣7（对手均 ≥ 6 张），首轮即识别倒推必胜链（先走较大过桥牌 ♣4，留 777 收尾）
    const stateLead = buildRealMidgameState({
        mine: hand('s2 h2 d3 c4 s7 h7 c7'),
        oppCounts: [6, 7, 7],
        oppFixed: [hand('sA hA d9 c9 h9 s9'), [], []],
    });
    const viewLead = deepFreeze(engine.buildSeatView(stateLead, 0));
    for (const level of ['normal', 'hard']) {
        const decision = bot.decide(viewLead, level);
        assertLegalDecision(viewLead, decision, `B1a-${level}`);
        assert.deepEqual(decision.cards, [c('c4')], `B1a ${level} 首轮应识别必胜链先垫 ♣4（而非漏认必胜退回小牌先走出 ♦3）: ${decision.reason}`);
    }
    assert.deepEqual(realHintsFor(stateLead, 0)[0].cards, [c('c4')], 'B1a hintsFor 首条建议应同步识别必胜链');

    // 子场景 B1b（纯黑盒端到端胜负验证）：持 ♠2 ♥2 ♣2 + ♦8 ♣9 ♦10 + 777（9 张，3 张单 2 全覆盖 3 单张 + 777 收尾）
    // 对手 1 持 ♠A + 金刚 4 + 对 6：若我方跟牌回合把剩余两张 2 吞进 葫芦 7 误 pass 给对手出牌权，对手将直接跑完金刚+对子获胜！
    const stateE2E = buildRealMidgameState({
        mine: hand('s2 h2 c2 d8 c9 d10 s7 h7 c7'),
        oppCounts: [8, 8, 8],
        oppFixed: [hand('sA d4 c4 h4 s4 d5 d6 c6'), [], []],
    });
    for (const level of ['normal', 'hard']) {
        const finished = playOutWithAdversary(stateE2E, level, aggressiveAdversary);
        assert.equal(finished.winnerSeat, 0, `B1b ${level} 严禁在跟牌时把 22 吞进葫芦 7 误 pass 输掉必胜局`);
    }
});

test('组B-2 [Bug 2 四张同花色不吞 ♠2 拆尾手] 4 张黑桃 + ♠2 不拼同花拆碎葫芦尾手（normal / hard / hintsFor）', () => {
    // 手牌：♠2 ♥2 ♣2 + ♠4 ♠6 + ♠8 ♥8 ♣8 + ♠J ♥J（10 张）
    // 保留 ♠2 ♥2 ♣2 作 3 张单张明大时：余牌为 葫芦 8(♠8♥8♣8♠J♥J) + ♠4 + ♠6（1 张闲置明大 ♠2 + 2 张回手覆盖 ♠6/♠4 + 葫芦 8 收尾，100% 必胜！）
    // 旧代码贪心拼出 同花 ♠2(♠2♠J♠8♠6♠4) 拆碎 葫芦 8，首手误出 对 8(♥8♣8) 直接葬送好局！
    const state = buildRealMidgameState({
        mine: hand('s2 h2 c2 s4 s6 s8 h8 c8 sJ hJ'),
        oppCounts: [8, 8, 8],
        oppFixed: [hand('sA d9 c9 h9 s9 d5 dK cK'), [], []],
    });
    const view = deepFreeze(engine.buildSeatView(state, 0));

    for (const level of ['normal', 'hard']) {
        const decision = bot.decide(view, level);
        assertLegalDecision(view, decision, `B2-${level}`);
        assert.equal(decision.cards.length, 1, `B2 ${level} 应保留葫芦 8 尾手并走单张控牌必胜链，绝不拆出 对 8 (${decision.reason})`);
        assert.deepEqual(decision.cards, [c('s2')], `B2 ${level} 有闲置单张明大 ♠2 应优先空打 (${decision.reason})`);
        const finished = playOutWithAdversary(state, level, aggressiveAdversary);
        assert.equal(finished.winnerSeat, 0, `B2 ${level} 应完整走通必胜链赢得对局`);
    }
    assert.deepEqual(realHintsFor(state, 0)[0].cards, [c('s2')], 'B2 hintsFor 首条建议不应吞 ♠2 进同花');
});

test('组B-3 [Bug 2 222+对7 不吞进葫芦 2] 持 ♠2 ♥2 ♣2 + ♦3 ♣4 + 对7 识别 3 单 2 必胜链先打闲置明大 ♠2（normal / hard / hintsFor）', () => {
    const state = buildRealMidgameState({
        mine: hand('s2 h2 c2 d3 c4 s7 h7'),
        oppCounts: [7, 8, 8],
        oppFixed: [hand('sA hA d9 c9 h9 s9 dK'), [], []],
    });
    const view = deepFreeze(engine.buildSeatView(state, 0));

    for (const level of ['normal', 'hard']) {
        const decision = bot.decide(view, level);
        assertLegalDecision(view, decision, `B3-${level}`);
        assert.deepEqual(decision.cards, [c('s2')], `B3 ${level} 应拆出 3 张单 2 明大并先空打闲置明大 ♠2（而非吞进葫芦 2 退回出 ♦3）: ${decision.reason}`);
        const finished = playOutWithAdversary(state, level, aggressiveAdversary);
        assert.equal(finished.winnerSeat, 0, `B3 ${level} 应 100% 获胜`);
    }
    assert.deepEqual(realHintsFor(state, 0)[0].cards, [c('s2')], 'B3 hintsFor 首条建议应先打闲置明大 ♠2');
});

/* ============================================================================
 * 组 C：Bug 3 动态“逼顶兑子晋升”必胜链（仅 hard 开启）
 * ========================================================================== */

test('组C-1 [Bug 3 经典单张逼顶兑子晋升] 场外剩 ♥2、持 ♠2 ♣2 ♦2 ♦3 + 对7：hard 首出逼顶牌并在反压/隐忍双分支均打赢整把', () => {
    // 座位 1 握有 ♥2 + ♠A + 金刚 9（6 张）：一旦座位 0 乱出 ♦3 或交掉 ♠2 丢牌权，座位 1 立即打金刚 9 跑完！
    const state = buildRealMidgameState({
        mine: hand('s2 c2 d2 d3 d7 c7'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('h2 sA d9 c9 h9 s9'), [], []],
        mustStayUnseen: [c('h2'), c('sA')],
    });
    const view = deepFreeze(engine.buildSeatView(state, 0));
    const first = bot.decide(view, 'hard');
    assertLegalDecision(view, first, 'C1-hard-first');

    const validBaits = new Set([c('d2'), c('c2')]);
    assert.equal(first.cards.length, 1, `C1 hard 首手应打单张逼顶牌，实际打了 ${first.cards.map(cards.cardLabel).join('')} (${first.reason})`);
    assert.ok(validBaits.has(first.cards[0]), `C1 hard 首手应出逼顶牌 ♦2 或 ♣2（不能浪费 ♠2 或乱出 ♦3）: ${first.cards.map(cards.cardLabel).join('')}`);

    // 分支 B 验证：下家用 ♥2 压住我方逼顶牌 → 跟牌回合 hard 必须果断用 ♠2 反压 → 剩余 2 动态晋升明大护送 ♦3 → 对7 获胜
    const branchB = JSON.parse(JSON.stringify(state));
    engine.applyAction(branchB, 0, { action: 'play', cards: first.cards }, { actor: 'bot', reason: first.reason });
    engine.applyAction(branchB, 1, { action: 'play', cards: [c('h2')] }, { actor: 'human' });
    engine.applyAction(branchB, 2, { action: 'pass' }, { actor: 'human' });
    engine.applyAction(branchB, 3, { action: 'pass' }, { actor: 'human' });

    const followView = deepFreeze(engine.buildSeatView(branchB, 0));
    const recapture = bot.decide(followView, 'hard');
    assertLegalDecision(followView, recapture, 'C1-hard-recapture');
    assert.deepEqual(recapture.cards, [c('s2')], `对手出 ♥2 后 hard 必须用 ♠2 压回 (${recapture.reason})`);

    const finishedB = playOutWithAdversary(state, 'hard', aggressiveAdversary);
    assert.equal(finishedB.winnerSeat, 0, 'C1 分支 B（对手用 ♥2 积极压牌）hard 应完整走通必胜链获胜');

    // 分支 A 验证：持 ♥2 的对手在第一轮隐忍不压（pass），后续再用 ♠A / ♥2 阻击，hard 依然连贯打赢整把
    let duckedOnce = false;
    const finishedA = playOutWithAdversary(state, 'hard', (st, seat) => {
        if (seat === 1 && !duckedOnce && st.lead && validBaits.has(st.lead.cards[0])) {
            duckedOnce = true;
            return { action: 'pass' };
        }
        return aggressiveAdversary(st, seat);
    });
    assert.equal(duckedOnce, true, '应触发对手首轮隐忍分支');
    assert.equal(finishedA.winnerSeat, 0, 'C1 分支 A（对手首轮隐忍不交 ♥2）hard 应同样连贯打赢整把');
});

test('组C-2 [Bug 3 非 2 顶牌与跨点数单张兑子晋升] 4 张 2 已出持 ♠A ♣A ♦A ♦3 + 对7（场外剩 ♥A）及跨点数 ♠2 ♣2 ♠A ♦3 + 对7 均走通', () => {
    // 子场景 C2a：4 张 2 全部已出，场外唯一大于 ♦A/♣A 的单张是 ♥A，我方持 ♠A ♣A ♦A ♦3 + 对7
    const stateAces = buildRealMidgameState({
        mine: hand('sA cA dA d3 d7 c7'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('hA sK d9 c9 h9 s9'), [], []],
        playedCards: hand('d2 c2 h2 s2'),
        mustStayUnseen: [c('hA'), c('sK')],
    });
    const viewAces = deepFreeze(engine.buildSeatView(stateAces, 0));
    const firstAces = bot.decide(viewAces, 'hard');
    assertLegalDecision(viewAces, firstAces, 'C2a-hard');
    assert.equal(firstAces.cards.length, 1, `C2a hard 绝不能把 AAA+77 当葫芦 A 打掉 (${firstAces.reason})`);
    assert.ok([c('dA'), c('cA')].includes(firstAces.cards[0]), `C2a hard 首手应出 ♦A 或 ♣A 逼出 ♥A，实际出 ${firstAces.cards.map(cards.cardLabel).join('')}`);
    assert.equal(playOutWithAdversary(stateAces, 'hard', aggressiveAdversary).winnerSeat, 0, 'C2a hard 端到端应获胜');

    // 子场景 C2b：跨点数单张兑子（♦2 已出，场外仅剩 ♥2 大于 ♠A，我方持 ♠2 ♣2 ♠A ♦3 + 对7，♣2 与 ♠A 无法凑对）
    const stateCross = buildRealMidgameState({
        mine: hand('s2 c2 sA d3 d7 c7'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('h2 hA d9 c9 h9 s9'), [], []],
        playedCards: [c('d2')],
        mustStayUnseen: [c('h2'), c('hA')],
    });
    const viewCross = deepFreeze(engine.buildSeatView(stateCross, 0));
    const firstCross = bot.decide(viewCross, 'hard');
    assertLegalDecision(viewCross, firstCross, 'C2b-hard');
    assert.equal(firstCross.cards.length, 1, `C2b hard 首手应出单张逼顶牌 (${firstCross.reason})`);
    assert.ok([c('sA'), c('c2')].includes(firstCross.cards[0]), `C2b hard 首手应出 ♠A 或 ♣2 逼出 ♥2，实际出 ${firstCross.cards.map(cards.cardLabel).join('')}`);
    assert.equal(playOutWithAdversary(stateCross, 'hard', aggressiveAdversary).winnerSeat, 0, 'C2b hard 端到端应获胜');
});

test('组C-3 [Bug 3 反向防假兑子] 对手剩 1~2 张或场外有 2 张更大牌/我方兑子牌不足时，hard 绝不误判动态必胜送头', () => {
    // C3a：同手牌 ♠2 ♣2 ♦2 ♦3 + 对7、场外剩 ♥2，但下家报单（剩 1 张，可能正好是 ♥2！）
    const stateOpp1 = buildRealMidgameState({
        mine: hand('s2 c2 d2 d3 d7 c7'),
        oppCounts: [1, 8, 8],
        oppFixed: [[c('h2')], [], []],
        mustStayUnseen: [c('h2')],
    });
    const viewOpp1 = deepFreeze(engine.buildSeatView(stateOpp1, 0));
    const moveOpp1 = bot.decide(viewOpp1, 'hard');
    assertLegalDecision(viewOpp1, moveOpp1, 'C3a');
    const unsafeSingleOpp1 = moveOpp1.cards.length === 1 && [c('d2'), c('c2'), c('d3')].includes(moveOpp1.cards[0]);
    assert.equal(unsafeSingleOpp1, false, `C3a 对手报单时 hard 绝不能出非明大单张 ${moveOpp1.cards.map(cards.cardLabel).join('')} 送头 (${moveOpp1.reason})`);

    // C3b：同手牌 ♠2 ♣2 ♦2 ♦3 + 对7、场外剩 ♥2，但下家剩 2 张（可能握 ♥2 + ♠A，接完 ♦2 再接 ♦3 直接走完！）
    const stateOpp2 = buildRealMidgameState({
        mine: hand('s2 c2 d2 d3 d7 c7'),
        oppCounts: [2, 8, 8],
        oppFixed: [hand('h2 sA'), [], []],
        mustStayUnseen: [c('h2'), c('sA')],
    });
    const viewOpp2 = deepFreeze(engine.buildSeatView(stateOpp2, 0));
    const moveOpp2 = bot.decide(viewOpp2, 'hard');
    assertLegalDecision(viewOpp2, moveOpp2, 'C3b');
    const falseBaitOpp2 = moveOpp2.cards.length === 1 && [c('d2'), c('c2')].includes(moveOpp2.cards[0]);
    assert.equal(falseBaitOpp2, false, `C3b 对手剩 2 张时 hard 绝不能误判动态必胜去出逼顶牌 ${moveOpp2.cards.map(cards.cardLabel).join('')} (${moveOpp2.reason})`);

    // C3c-1：兑子牌不足（场外剩 ♥2 与 ♠A，我方仅持 ♠2 ♣2 ♦3 + 777，兑掉 ♥2 后无明大护送 ♦3）
    const stateShort = buildRealMidgameState({
        mine: hand('s2 c2 d3 s7 h7 c7'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('h2 sA d9 c9 h9 s9'), [], []],
        mustStayUnseen: [c('h2'), c('sA')],
    });
    const viewShort = deepFreeze(engine.buildSeatView(stateShort, 0));
    const moveShort = bot.decide(viewShort, 'hard');
    assertLegalDecision(viewShort, moveShort, 'C3c-1');
    assert.notDeepEqual(moveShort.cards, [c('c2')], `C3c-1 兑子牌不足时 hard 不得误出 ♣2 假兑子 (${moveShort.reason})`);

    // C3c-2：场外有 2 张更大单牌（♣2 ♦2 已出，但 ♥2 与 ♠A 均在场外，我方持 ♠2 ♥A ♣A ♦3 + 对7，只有 1 张 ♠2 兑不过来）
    const stateTwoBlockers = buildRealMidgameState({
        mine: hand('s2 hA cA d3 d7 c7'),
        oppCounts: [6, 6, 6],
        oppFixed: [hand('h2 sA d9 c9 h9 s9'), [], []],
        playedCards: hand('d2 c2'),
        mustStayUnseen: [c('h2'), c('sA')],
    });
    const viewTwoBlockers = deepFreeze(engine.buildSeatView(stateTwoBlockers, 0));
    const moveTwoBlockers = bot.decide(viewTwoBlockers, 'hard');
    assertLegalDecision(viewTwoBlockers, moveTwoBlockers, 'C3c-2');
    const falseAceBait = moveTwoBlockers.cards.length === 1 && [c('cA'), c('hA')].includes(moveTwoBlockers.cards[0]);
    assert.equal(falseAceBait, false, `C3c-2 场外有 ♥2+♠A 两张更大牌时 hard 不得误出 ${moveTwoBlockers.cards.map(cards.cardLabel).join('')} 假兑子`);
});

test('组C-4 [Bug 3 档位隔离] normal 与 easy 模式不启用动态逼顶兑子晋升', () => {
    const stateTwos = buildRealMidgameState({
        mine: hand('s2 c2 d2 d3 d7 c7'),
        oppCounts: [6, 6, 6],
        mustStayUnseen: [c('h2'), c('sA')],
    });
    const viewTwos = deepFreeze(engine.buildSeatView(stateTwos, 0));

    for (const level of ['easy', 'normal']) {
        const decision = bot.decide(viewTwos, level);
        assertLegalDecision(viewTwos, decision, `C4-twos-${level}`);
        const playedDynamicBait = decision.cards.length === 1 && [c('d2'), c('c2')].includes(decision.cards[0]);
        assert.equal(playedDynamicBait, false, `${level} 不应启用 hard 专属的动态逼顶兑子 (${decision.reason})`);
    }

    const stateAces = buildRealMidgameState({
        mine: hand('sA cA dA d3 d7 c7'),
        oppCounts: [6, 6, 6],
        playedCards: hand('d2 c2 h2 s2'),
        mustStayUnseen: [c('hA'), c('sK')],
    });
    const viewAces = deepFreeze(engine.buildSeatView(stateAces, 0));
    for (const level of ['easy', 'normal']) {
        const decision = bot.decide(viewAces, level);
        assertLegalDecision(viewAces, decision, `C4-aces-${level}`);
        const playedDynamicBait = decision.cards.length === 1 && [c('dA'), c('cA')].includes(decision.cards[0]);
        assert.equal(playedDynamicBait, false, `${level} 在非 2 顶牌局面下同样不应启用动态逼顶兑子 (${decision.reason})`);
    }
});

/* ============================================================================
 * 组 D：通用红线（零偷牌隐私 + 首把 required_card ♦3 + 13 张满手性能上限）
 * ========================================================================== */

test('组D-1 [零偷牌隐私红线] 对手暗牌重洗（含将唯一大牌 ♥2 在报单玩家与多牌玩家间转移）时，三档决策输出 100% 一致', () => {
    // 特意测试：下家报单 1 张、其余两家各 8 张，将场外唯一能压 ♦2 的 ♥2 分别放在报单玩家手里 vs 8 张玩家手里！
    // 若 AI 偷看暗牌，见到 ♥2 在 8 张玩家手里就会偷跑 ♦2；严格只读 buildSeatView 则两种暗牌分布下输出必须 100% 相同！
    const stateThreatOnSeat1 = buildRealMidgameState({
        mine: hand('s2 c2 d2 d3 d7 c7'),
        oppCounts: [1, 8, 8],
        oppFixed: [[c('h2')], [c('d5')], []],
        mustStayUnseen: [c('h2'), c('d5')],
    });
    const baseView = deepFreeze(engine.buildSeatView(stateThreatOnSeat1, 0));
    const pool = [1, 2, 3].flatMap(seat => stateThreatOnSeat1.hands[seat]);

    for (let trial = 1; trial <= 20; trial += 1) {
        const shuffledPool = cards.shuffle(pool, seeded(trial * 97 + 13));
        // 第 1 次强制把 d5 放到 1 张对手手里、h2 放到 8 张对手手里
        if (trial === 1) {
            const idxD5 = shuffledPool.indexOf(c('d5'));
            [shuffledPool[0], shuffledPool[idxD5]] = [shuffledPool[idxD5], shuffledPool[0]];
        }
        const altState = JSON.parse(JSON.stringify(stateThreatOnSeat1));
        altState.hands[1] = cards.sortCards(shuffledPool.slice(0, 1));
        altState.hands[2] = cards.sortCards(shuffledPool.slice(1, 9));
        altState.hands[3] = cards.sortCards(shuffledPool.slice(9, 17));

        const altView = deepFreeze(engine.buildSeatView(altState, 0));
        assert.deepEqual(altView, baseView, '不同对手暗牌分布下 buildSeatView 必须完全相同');
        assert.equal(altView.hands, undefined);
        assert.equal(JSON.stringify(altView).includes('remaining_cards'), false);

        for (const level of bot.LEVELS) {
            assert.deepEqual(
                bot.decide(altView, level),
                bot.decide(baseView, level),
                `trial ${trial} (${level}): 决策绝不能依赖对手暗牌分布`,
            );
        }
    }
});

test('组D-2 [首把 required_card 约束] required_card === 0 (♦3) 时，开局及含闲置明大残局均必含 ♦3', () => {
    // D2a：随机 15 副真实首把 13 张发牌，三档首出必含 ♦3 (0)
    for (let seed = 1; seed <= 15; seed += 1) {
        const state = engine.createHandState({ randomInt: seeded(seed * 53) });
        assert.equal(state.requiredCard, cards.DIAMOND_THREE);
        const view = deepFreeze(engine.buildSeatView(state, state.currentSeat));
        for (const level of bot.LEVELS) {
            const decision = bot.decide(view, level);
            assertLegalDecision(view, decision, `D2a-seed${seed}-${level}`);
            assert.ok(decision.cards.includes(cards.DIAMOND_THREE), `seed ${seed} (${level}) 首把首出必含 ♦3`);
        }
    }

    // D2b：构造含闲置明大 ♠2 但 ♦3 绑在三条尾手（♠2 + ♦3 ♣3 ♥3）且 required_card === 0：绝不能先打 ♠2 违反必含 ♦3 规则！
    const trickyState = buildRealMidgameState({
        mine: hand('s2 d3 c3 h3'),
        oppCounts: [6, 6, 6],
        requiredCard: cards.DIAMOND_THREE,
    });
    const trickyView = deepFreeze(engine.buildSeatView(trickyState, 0));
    for (const level of bot.LEVELS) {
        const decision = bot.decide(trickyView, level);
        assertLegalDecision(trickyView, decision, `D2b-${level}`);
        assert.ok(decision.cards.includes(cards.DIAMOND_THREE), `D2b (${level}) 有 required_card=0 时绝不能先空打 ♠2 而漏带 ♦3`);
    }
});

test('组D-3 [13 张满手性能上限] 复杂 13 张满手（多张 2 / 同花 / 葫芦 / 顺子 / 三条）在 hard 与 normal 下单次耗时远低于上限', () => {
    const complexHands = [
        hand('s2 h2 c2 s4 s6 s8 s10 h8 c8 sJ hJ d3 c5'),
        hand('s2 c2 d2 sA cA dA d3 c4 h5 s6 d7 d9 c9'),
        hand('s2 h2 d3 c3 h3 d5 c5 h5 d8 c8 s9 sJ sK'),
        hand('s2 h2 c2 d2 sK hK cK sQ hQ s10 s8 s6 s4'),
    ];
    const views = complexHands.map((mine) => {
        const rest = cards.createDeck().filter(card => !mine.includes(card));
        const state = {
            status: 'playing',
            hands: [
                cards.sortCards(mine),
                cards.sortCards(rest.slice(0, 13)),
                cards.sortCards(rest.slice(13, 26)),
                cards.sortCards(rest.slice(26, 39)),
            ],
            dealtHands: [[], [], [], []],
            leaderSeat: 0,
            requiredCard: null,
            currentSeat: 0,
            lead: null,
            passCount: 0,
            history: [],
            playCounts: [0, 0, 0, 0],
            winnerSeat: null,
        };
        return deepFreeze(engine.buildSeatView(state, 0));
    });

    // 追加 46 副随机 13 张满手（无 required_card 以强制进入完整 controlMove 搜索路径）
    for (let seed = 1; seed <= 46; seed += 1) {
        const state = engine.createHandState({ leaderSeat: 0, randomInt: seeded(seed * 101) });
        views.push(deepFreeze(engine.buildSeatView(state, 0)));
    }

    // 先做少量预热，避免 V8 冷启动 JIT 编译抖动干扰单次耗时测量
    for (let i = 0; i < 4; i += 1) {
        bot.decide(views[i], 'normal');
        bot.decide(views[i], 'hard');
    }

    // 用进程实际 CPU 耗时（user + system）作为主防回归指标，避免全量 npm test 并发跑满多核时 OS 调度抢占造成偶发抖动；
    // 同时保留宽松的墙钟时间上限，防止意外阻塞或死循环回归。
    let maxSingleCpuMs = 0;
    let maxSingleWallMs = 0;
    let totalCpuMs = 0;
    const wallStarted = performance.now();
    let totalCalls = 0;
    for (const view of views) {
        for (const level of ['normal', 'hard']) {
            const cpuBefore = process.cpuUsage();
            const t0 = performance.now();
            const decision = bot.decide(view, level);
            const wallElapsed = performance.now() - t0;
            const cpuDiff = process.cpuUsage(cpuBefore);
            const cpuElapsed = (cpuDiff.user + cpuDiff.system) / 1000;
            totalCpuMs += cpuElapsed;
            if (cpuElapsed > maxSingleCpuMs) maxSingleCpuMs = cpuElapsed;
            if (wallElapsed > maxSingleWallMs) maxSingleWallMs = wallElapsed;
            totalCalls += 1;
            assertLegalDecision(view, decision, `perf-${level}`);
        }
    }
    const avgCpuMs = totalCpuMs / totalCalls;
    const avgWallMs = (performance.now() - wallStarted) / totalCalls;
    assert.ok(avgCpuMs < 5, `13 张满手平均单次 CPU 耗时应 < 5ms，实际 ${avgCpuMs.toFixed(2)}ms`);
    assert.ok(maxSingleCpuMs < 50, `13 张满手最大单次 CPU 耗时应 < 50ms，实际 ${maxSingleCpuMs.toFixed(2)}ms`);
    assert.ok(avgWallMs < 100, `13 张满手平均墙钟耗时（含并发调度）应 < 100ms，实际 ${avgWallMs.toFixed(2)}ms`);
    assert.ok(maxSingleWallMs < 1000, `13 张满手最大墙钟耗时（含并发调度）应 < 1000ms，实际 ${maxSingleWallMs.toFixed(2)}ms`);
});
