// 线上锄大D每一把的纯状态机：发牌 → 出牌 → 有人出完即结束。
// 不访问数据库；状态是可 JSON 序列化的普通对象，持久化与计时由路由层负责。
// buildSeatView 是唯一的视图裁剪入口：真人客户端和电脑决策拿到的都是它的输出。
const {
    DIAMOND_THREE,
    RANK_TWO,
    cardRank,
    deal,
    isValidCardId,
    resolvePlay,
    sortCards,
} = require('./big-two-cards');

const SEATS = [0, 1, 2, 3];

class GameRuleError extends Error {
    constructor(message, status = 400, details = {}) {
        super(message);
        this.status = status;
        this.details = details;
    }
}

function nextSeat(seat) {
    return (seat + 1) % 4;
}

// leaderSeat 为 null 表示第一把：由拿方块 3 的人首出，且第一手必须包含方块 3。
function createHandState({ leaderSeat = null, randomInt } = {}) {
    const hands = deal(randomInt);
    const diamondSeat = hands.findIndex(cards => cards.includes(DIAMOND_THREE));
    const firstHand = leaderSeat === null || leaderSeat === undefined;
    const leader = firstHand ? diamondSeat : leaderSeat;
    return {
        status: 'playing',
        hands: hands.map(cards => cards.slice()),
        dealtHands: hands.map(cards => cards.slice()),
        leaderSeat: leader,
        requiredCard: firstHand ? DIAMOND_THREE : null,
        currentSeat: leader,
        lead: null,
        passCount: 0,
        history: [],
        playCounts: [0, 0, 0, 0],
        winnerSeat: null,
    };
}

function pushHistory(state, entry) {
    state.history.push({ seq: state.history.length + 1, ...entry });
}

function assertTurn(state, seat) {
    if (state.status !== 'playing') throw new GameRuleError('这一把已经结束', 409);
    if (state.currentSeat !== seat) throw new GameRuleError('还没轮到你', 409);
}

// 应用一个动作；会直接修改并返回 state。actor: 'human' | 'bot' | 'auto'。
function applyAction(state, seat, action, { actor = 'human', reason = null } = {}) {
    if (!SEATS.includes(seat)) throw new GameRuleError('座位无效');
    const type = action?.action;
    const base = { seat_index: seat, actor, ...(reason ? { reason } : {}) };

    if (type === 'pass') {
        assertTurn(state, seat);
        if (!state.lead || state.lead.seat_index === seat) throw new GameRuleError('你是首出，必须出牌');
        state.passCount += 1;
        pushHistory(state, { ...base, action: 'pass' });
        state.currentSeat = nextSeat(seat);
        // 其余三家都不要：最后出牌的人重新首出（轮转后正好回到他）
        if (state.passCount >= 3) {
            state.lead = null;
            state.passCount = 0;
        }
        return state;
    }

    if (type === 'play') {
        assertTurn(state, seat);
        const cards = Array.isArray(action.cards) ? action.cards.map(Number) : [];
        if (!cards.length || !cards.every(isValidCardId) || new Set(cards).size !== cards.length) {
            throw new GameRuleError('请选择要出的牌');
        }
        const hand = state.hands[seat];
        if (!cards.every(card => hand.includes(card))) throw new GameRuleError('只能出自己手里的牌');
        const lead = state.lead && state.lead.seat_index !== seat ? state.lead.combo : null;
        const resolved = resolvePlay(cards, lead, state.requiredCard);
        if (resolved.error) throw new GameRuleError(resolved.error);
        const { combo } = resolved;
        const played = sortCards(cards);
        state.hands[seat] = hand.filter(card => !cards.includes(card));
        state.lead = { seat_index: seat, cards: played, combo: { type: combo.type, size: combo.size, category: combo.category, value: combo.value, label: combo.label } };
        state.requiredCard = null;
        state.passCount = 0;
        state.playCounts[seat] += 1;
        pushHistory(state, { ...base, action: 'play', cards: played, combo: { ...state.lead.combo } });
        if (state.hands[seat].length === 0) {
            state.status = 'finished';
            state.currentSeat = null;
            state.winnerSeat = seat;
        } else {
            state.currentSeat = nextSeat(seat);
        }
        return state;
    }

    throw new GameRuleError('未知动作');
}

function twosIn(cards) {
    return cards.filter(card => cardRank(card) === RANK_TWO).length;
}

// 唯一的视图裁剪：viewerSeat 为 null 表示观众。只包含该座位的手牌和公开信息。
function buildSeatView(state, viewerSeat = null) {
    const finished = state.status === 'finished';
    const isSeat = viewerSeat !== null && viewerSeat !== undefined && SEATS.includes(viewerSeat);
    return {
        me: isSeat ? { seat_index: viewerSeat, cards: sortCards(state.hands[viewerSeat]) } : null,
        seats: SEATS.map(seat => ({
            seat_index: seat,
            card_count: state.hands[seat].length,
            play_count: state.playCounts[seat],
            ...(finished ? { remaining_cards: sortCards(state.hands[seat]), caught_twos: twosIn(state.hands[seat]) } : {}),
        })),
        hand: {
            status: state.status,
            leader_seat: state.leaderSeat,
            current_seat: state.currentSeat,
            required_card: state.requiredCard,
            lead: state.lead ? { ...state.lead, cards: state.lead.cards.slice(), combo: { ...state.lead.combo, value: state.lead.combo.value.slice() } } : null,
            pass_count: state.passCount,
            history: state.history.map(item => ({
                ...item,
                ...(item.cards ? { cards: item.cards.slice() } : {}),
                ...(item.combo ? { combo: { ...item.combo, value: item.combo.value.slice() } } : {}),
            })),
            winner_seat: finished ? state.winnerSeat : null,
        },
    };
}

// 结束的一把 → 写入线下共用记分表所需的数据（每个座位剩几张、手里剩几张 2）。
function settlementInput(state) {
    if (state.status !== 'finished') throw new GameRuleError('这一把还没结束', 409);
    return SEATS.map(seat => ({
        seat_index: seat,
        remaining_cards: state.hands[seat].length,
        caught_twos: twosIn(state.hands[seat]),
    }));
}

// 超时或托管时，电脑不可用的兜底：能不要就不要；首出就出最小的一张（第一手是方块 3）。
function fallbackAction(state, seat) {
    if (state.lead && state.lead.seat_index !== seat) return { action: 'pass' };
    const smallest = Math.min(...state.hands[seat]);
    return { action: 'play', cards: [smallest] };
}

module.exports = {
    GameRuleError,
    SEATS,
    applyAction,
    buildSeatView,
    createHandState,
    fallbackAction,
    nextSeat,
    settlementInput,
};
