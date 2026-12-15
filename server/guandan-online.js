// 掼蛋每一把的纯状态机：发牌 → 进贡/还贡（或抗贡）→ 出牌（含接风）→ 一队出完即结束。
// 不访问数据库；状态是可 JSON 序列化的普通对象，持久化与计时由路由层负责。
// buildSeatView 是唯一的视图裁剪入口：真人客户端、观众和电脑决策拿到的都是它的输出。
const crypto = require('crypto');
const {
    deal,
    isValidCardId,
    resolvePlay,
    sortCards,
} = require('./guandan-cards');
const {
    SEATS,
    assignTribute,
    completeFinishOrder,
    isHandOver,
    partnerOf,
    planTribute,
    returnCandidates,
    tributeCandidates,
} = require('./guandan-rules');

class GameRuleError extends Error {
    constructor(message, status = 400, details = {}) {
        super(message);
        this.status = status;
        this.details = details;
    }
}

function defaultRandomInt(maxExclusive) {
    return crypto.randomInt(maxExclusive);
}

function nextActiveSeat(state, fromSeat) {
    const finished = new Set(state.finishOrder);
    for (let offset = 1; offset <= 4; offset += 1) {
        const candidate = (fromSeat + offset) % 4;
        if (!finished.has(candidate)) return candidate;
    }
    return null;
}

function createHandState({ level = 2, prevFinishOrder = null, leaderSeat = null, hands = null, randomInt = defaultRandomInt } = {}) {
    const rawHands = hands
        ? hands.map(list => sortCards(list, level))
        : deal(randomInt).map(list => sortCards(list, level));

    const state = {
        phase: 'playing',
        level,
        hands: rawHands,
        currentSeat: null,
        finishOrder: [],
        lead: null,
        passedSeats: [],
        history: [],
        tribute: null,
        windPickup: null,
    };

    if (!prevFinishOrder) {
        const leader = (leaderSeat !== null && leaderSeat !== undefined) ? leaderSeat : randomInt(4);
        state.phase = 'playing';
        state.currentSeat = leader;
        return state;
    }

    const plan = planTribute(prevFinishOrder, state.hands, level);
    if (plan.payers.length === 0) {
        // 头游与末游同队（升 1 级）：不进贡，由上把头游直接首出
        state.phase = 'playing';
        state.currentSeat = prevFinishOrder[0];
        state.tribute = null;
        return state;
    }

    state.tribute = {
        prevFinishOrder: prevFinishOrder.slice(),
        anti: plan.anti,
        payers: plan.payers.slice(),
        receivers: plan.receivers.slice(),
        payments: [],
        transfers: null,
        returns: [],
        leaderSeat: plan.anti ? prevFinishOrder[0] : null,
    };

    if (plan.anti) {
        state.phase = 'playing';
        state.currentSeat = prevFinishOrder[0];
    } else {
        state.phase = 'tribute';
        state.currentSeat = null;
    }
    return state;
}

function actingSeats(state) {
    if (state.phase === 'finished' || state.phase === 'abandoned') return [];
    if (state.phase === 'playing') {
        return state.currentSeat !== null && state.currentSeat !== undefined ? [state.currentSeat] : [];
    }
    if (state.phase === 'tribute' && state.tribute) {
        const paid = new Set(state.tribute.payments.map(item => item.from));
        return state.tribute.payers.filter(seat => !paid.has(seat));
    }
    if (state.phase === 'return' && state.tribute && state.tribute.transfers) {
        const returned = new Set(state.tribute.returns.map(item => item.from));
        return state.tribute.transfers.map(item => item.to).filter(seat => !returned.has(seat));
    }
    return [];
}

function pushHistory(state, entry) {
    state.history.push({ seq: state.history.length + 1, ...entry });
}

function removeCard(hand, card) {
    const idx = hand.indexOf(card);
    if (idx < 0) return hand;
    return [...hand.slice(0, idx), ...hand.slice(idx + 1)];
}

function applyAction(state, seat, action, { actor = 'human', reason = null } = {}) {
    if (!SEATS.includes(seat)) throw new GameRuleError('座位无效', 400);
    if (state.phase === 'finished' || state.phase === 'abandoned') throw new GameRuleError('这一把已经结束', 409);

    const type = action?.action;

    if (type === 'tribute') {
        if (state.phase !== 'tribute') throw new GameRuleError('当前不在进贡阶段', 409);
        if (!actingSeats(state).includes(seat)) throw new GameRuleError('当前不需要你进贡', 409);
        const card = action.card;
        if (typeof card !== 'number' || !isValidCardId(card) || !state.hands[seat].includes(card)) {
            throw new GameRuleError('请选择自己手里的牌进贡', 400);
        }
        const allowed = tributeCandidates(state.hands[seat], state.level);
        if (!allowed.includes(card)) {
            throw new GameRuleError('必须进贡除红桃级牌外最大的一张牌', 400);
        }
        state.tribute.payments.push({ from: seat, card });
        if (state.tribute.payments.length === state.tribute.payers.length) {
            const assigned = assignTribute(state.tribute.prevFinishOrder, state.tribute.payments, state.level);
            state.tribute.transfers = assigned.transfers;
            state.tribute.leaderSeat = assigned.leaderSeat;
            // 所有人交齐后一次性转移牌并公开贡牌
            for (let i = 0; i < assigned.transfers.length; i += 1) {
                const { from, to, card: paidCard } = assigned.transfers[i];
                state.hands[from] = removeCard(state.hands[from], paidCard);
                state.hands[to] = sortCards([...state.hands[to], paidCard], state.level);
            }
            state.phase = 'return';
            state.currentSeat = null;
        }
        return state;
    }

    if (type === 'return') {
        if (state.phase !== 'return') throw new GameRuleError('当前不在还贡阶段', 409);
        if (!actingSeats(state).includes(seat)) throw new GameRuleError('当前不需要你还贡', 409);
        const card = action.card;
        if (typeof card !== 'number' || !isValidCardId(card) || !state.hands[seat].includes(card)) {
            throw new GameRuleError('请选择自己手里的牌还贡', 400);
        }
        const allowed = returnCandidates(state.hands[seat], state.level);
        if (!allowed.includes(card)) {
            throw new GameRuleError('还贡必须选择自然点数 2-10 且非级牌/非逢人配的牌', 400);
        }
        const transfer = state.tribute.transfers.find(item => item.to === seat);
        state.hands[seat] = removeCard(state.hands[seat], card);
        state.hands[transfer.from] = sortCards([...state.hands[transfer.from], card], state.level);
        state.tribute.returns.push({ from: seat, to: transfer.from, card });
        if (state.tribute.returns.length === state.tribute.transfers.length) {
            state.phase = 'playing';
            state.currentSeat = state.tribute.leaderSeat;
        }
        return state;
    }

    if (type === 'pass') {
        if (state.phase !== 'playing') throw new GameRuleError('当前不在出牌阶段', 409);
        if (state.currentSeat !== seat) throw new GameRuleError('还没轮到你', 409);
        if (!state.lead || state.lead.seat_index === seat) throw new GameRuleError('你是首出，必须出牌', 400);

        const base = { seat_index: seat, actor, ...(reason ? { reason } : {}) };
        pushHistory(state, { ...base, action: 'pass' });
        if (!state.passedSeats.includes(seat)) state.passedSeats.push(seat);

        const finished = new Set(state.finishOrder);
        const leadSeat = state.lead.seat_index;

        if (!finished.has(leadSeat)) {
            const othersActive = SEATS.filter(s => !finished.has(s) && s !== leadSeat);
            const allOthersPassed = othersActive.every(s => state.passedSeats.includes(s));
            if (allOthersPassed) {
                state.lead = null;
                state.passedSeats = [];
                state.windPickup = null;
                state.currentSeat = leadSeat;
            } else {
                state.currentSeat = nextActiveSeat(state, seat);
            }
            return state;
        }

        // 接风：出完最后一手的人（头游或二游）之后，其余所有在手敌方都不要 → 立即由队友自动接风首出
        const partner = partnerOf(leadSeat);
        const activeEnemies = SEATS.filter(s => !finished.has(s) && s !== leadSeat && s !== partner);
        const allEnemiesPassed = activeEnemies.every(s => state.passedSeats.includes(s));
        if (allEnemiesPassed) {
            state.lead = null;
            state.passedSeats = [];
            if (!finished.has(partner)) {
                state.currentSeat = partner;
                state.windPickup = { from_seat: leadSeat, to_seat: partner, seq: state.history.length };
            } else {
                state.currentSeat = nextActiveSeat(state, leadSeat);
                state.windPickup = null;
            }
        } else {
            state.currentSeat = nextActiveSeat(state, seat);
        }
        return state;
    }

    if (type === 'play') {
        if (state.phase !== 'playing') throw new GameRuleError('当前不在出牌阶段', 409);
        if (state.currentSeat !== seat) throw new GameRuleError('还没轮到你', 409);

        if (!Array.isArray(action.cards) || action.cards.length === 0) {
            throw new GameRuleError('请选择要出的牌', 400);
        }
        const cards = action.cards;
        if (!cards.every(id => typeof id === 'number' && isValidCardId(id)) || new Set(cards).size !== cards.length) {
            throw new GameRuleError('请选择要出的牌', 400);
        }
        const hand = state.hands[seat];
        if (!cards.every(card => hand.includes(card))) {
            throw new GameRuleError('只能出自己手里的牌', 400);
        }
        const leadCombo = state.lead && state.lead.seat_index !== seat ? state.lead.combo : null;
        let chosenKey = null;
        if (action.chosenKey !== undefined) {
            if (typeof action.chosenKey !== 'string' || !action.chosenKey.trim()) {
                throw new GameRuleError('指定的牌型解释无效', 400);
            }
            chosenKey = action.chosenKey;
        }
        const resolved = resolvePlay(cards, state.level, leadCombo, chosenKey);
        if (resolved.error) throw new GameRuleError(resolved.error, 400);

        const { combo } = resolved;
        const playedSet = new Set(cards);
        const played = sortCards(cards, state.level);
        state.hands[seat] = hand.filter(card => !playedSet.has(card));
        const slimCombo = {
            type: combo.type,
            size: combo.size,
            rank: combo.rank,
            key: combo.key,
            label: combo.label,
        };
        state.lead = { seat_index: seat, cards: played, combo: slimCombo };
        state.passedSeats = [];
        state.windPickup = null;

        const base = { seat_index: seat, actor, ...(reason ? { reason } : {}) };
        pushHistory(state, { ...base, action: 'play', cards: played, combo: { ...slimCombo } });

        if (state.hands[seat].length === 0) {
            state.finishOrder.push(seat);
            if (isHandOver(state.finishOrder)) {
                state.phase = 'finished';
                state.currentSeat = null;
                state.windPickup = null;
                return state;
            }
        }
        state.currentSeat = nextActiveSeat(state, seat);
        return state;
    }

    throw new GameRuleError('未知动作', 400);
}

function handResult(state) {
    if (state.phase !== 'finished') throw new GameRuleError('这一把还没结束', 409);
    const counts = SEATS.map(seat => state.hands[seat].length);
    return {
        finishOrder: completeFinishOrder(state.finishOrder, counts),
    };
}

// 唯一视图裁剪入口：viewerSeat 为 null 表示观众。绝不泄露牌堆、他人手牌或未公开的进贡/还贡牌。
function buildSeatView(state, viewerSeat = null) {
    const finished = state.phase === 'finished';
    const isSeat = viewerSeat !== null && viewerSeat !== undefined && SEATS.includes(viewerSeat);
    const fullOrder = finished ? handResult(state).finishOrder : null;

    const seats = SEATS.map(seat => {
        const orderIndex = finished ? fullOrder.indexOf(seat) : state.finishOrder.indexOf(seat);
        const cardCount = state.hands[seat].length;
        return {
            seat_index: seat,
            card_count: cardCount,
            finished: cardCount === 0,
            finish_rank: orderIndex >= 0 ? orderIndex + 1 : null,
            ...(finished ? { remaining_cards: sortCards(state.hands[seat], state.level) } : {}),
        };
    });

    let tributeView = null;
    if (state.tribute) {
        tributeView = {
            anti: state.tribute.anti,
            payers: state.tribute.payers.slice(),
            receivers: state.tribute.receivers.slice(),
            transfers: state.tribute.transfers
                ? state.tribute.transfers.map(item => ({ from: item.from, to: item.to, card: item.card }))
                : null,
            returns: state.tribute.returns
                .filter(item => isSeat && (item.from === viewerSeat || item.to === viewerSeat))
                .map(item => ({ from: item.from, to: item.to, card: item.card })),
        };
    }

    return {
        me: isSeat ? { seat_index: viewerSeat, cards: sortCards(state.hands[viewerSeat], state.level) } : null,
        seats,
        hand: {
            phase: state.phase,
            level: state.level,
            current_seat: state.currentSeat,
            acting_seats: actingSeats(state),
            lead: state.lead
                ? { ...state.lead, cards: state.lead.cards.slice(), combo: { ...state.lead.combo } }
                : null,
            history: state.history.map(item => ({
                ...item,
                ...(item.cards ? { cards: item.cards.slice() } : {}),
                ...(item.combo ? { combo: { ...item.combo } } : {}),
            })),
            finish_order: state.finishOrder.slice(),
            tribute: tributeView,
            wind_pickup: state.windPickup ? { ...state.windPickup } : null,
        },
    };
}

// 超时/托管兜底动作：必须总是合法
function fallbackAction(state, seat) {
    if (state.phase === 'tribute') {
        const candidates = tributeCandidates(state.hands[seat], state.level);
        return { action: 'tribute', card: candidates[0] };
    }
    if (state.phase === 'return') {
        const candidates = returnCandidates(state.hands[seat], state.level);
        const sorted = sortCards(candidates, state.level);
        return { action: 'return', card: sorted[sorted.length - 1] };
    }
    if (state.lead && state.lead.seat_index !== seat) {
        return { action: 'pass' };
    }
    const sorted = sortCards(state.hands[seat], state.level);
    return { action: 'play', cards: [sorted[sorted.length - 1]] };
}

module.exports = {
    GameRuleError,
    SEATS,
    actingSeats,
    applyAction,
    buildSeatView,
    createHandState,
    fallbackAction,
    handResult,
    nextActiveSeat,
};
