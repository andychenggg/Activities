// 线上斗地主每一把的纯状态机：发牌 → 叫分 → （加倍）→ 出牌 → 结束。
// 不访问数据库；状态是可 JSON 序列化的普通对象，持久化与计时由路由层负责。
// buildSeatView 是唯一的视图裁剪入口：真人客户端和电脑决策拿到的都是它的输出。
const {
    BIG_JOKER,
    BOMB_TIER,
    SMALL_JOKER,
    cardRank,
    deal,
    identify,
    isValidCardId,
    pickWildRank,
    resolvePlay,
    sortCards,
} = require('./dou-dizhu-cards');

class GameRuleError extends Error {
    constructor(message, status = 400, details = {}) {
        super(message);
        this.status = status;
        this.details = details;
    }
}

function nextSeat(seat) {
    return (seat + 1) % 3;
}

function createHandState({ variant = 'classic', doublingEnabled = false, firstBidder = 0, randomInt } = {}) {
    const dealt = deal(variant, randomInt);
    return {
        status: 'bidding',
        variant,
        doublingEnabled: Boolean(doublingEnabled),
        hands: dealt.hands.map(cards => cards.slice()),
        dealtHands: dealt.hands.map(cards => cards.slice()),
        bottom: dealt.bottom.slice(),
        firstBidder,
        currentSeat: firstBidder,
        bids: [],
        bidValue: 0,
        landlordSeat: null,
        wildRank: null,
        doubles: [null, null, null],
        canDouble: [false, false, false],
        lead: null,
        passCount: 0,
        history: [],
        playCounts: [0, 0, 0],
        bombUnits: [0, 0, 0],
        winnerSeat: null,
        winnerCamp: null,
        springType: null,
    };
}

function pushHistory(state, entry) {
    state.history.push({ seq: state.history.length + 1, ...entry });
}

function becomeLandlord(state, seat, randomInt) {
    state.landlordSeat = seat;
    state.hands[seat] = sortCards(state.hands[seat].concat(state.bottom));
    if (state.variant === 'laizi') state.wildRank = pickWildRank(randomInt);
    // 加倍只给没轮到叫分的农民（有人直接叫 3 分，后面的人就没有叫分机会）；地主和叫过分（含不叫）的人不能加倍
    const bidders = new Set(state.bids.map(item => item.seat_index));
    state.canDouble = [0, 1, 2].map(item => state.doublingEnabled && item !== seat && !bidders.has(item));
    state.doubles = state.canDouble.map(can => (can ? null : 0));
    if (state.canDouble.some(Boolean)) {
        state.status = 'doubling';
        state.currentSeat = null;
    } else {
        state.status = 'playing';
        state.currentSeat = seat;
    }
}

function bombUnitsFor(combo, variant) {
    if (combo.type !== 'bomb' && combo.type !== 'rocket') return 0;
    if (variant !== 'laizi') return 1;
    return combo.bombTier === BOMB_TIER.soft ? 1 : 2;
}

// 手里还没出的炸弹折合几次翻倍（地主投降时把农民手里的炸弹算进倍数）。
// 只数天然的四张同点和王炸，不用癞子凑软炸；癞子玩法里它们是硬炸/四癞子/王炸，各记 2 次。
function heldBombUnits(cards, variant, wildRank) {
    const groups = new Map();
    cards.filter(card => card !== SMALL_JOKER && card !== BIG_JOKER).forEach(card => {
        const rank = cardRank(card);
        groups.set(rank, (groups.get(rank) || []).concat(card));
    });
    const candidates = [...groups.values()].filter(group => group.length === 4);
    if (cards.includes(SMALL_JOKER) && cards.includes(BIG_JOKER)) candidates.push([SMALL_JOKER, BIG_JOKER]);
    return candidates.reduce((total, group) => {
        const bombs = identify(group, wildRank).filter(combo => combo.type === 'bomb' || combo.type === 'rocket');
        return total + (bombs.length ? Math.max(...bombs.map(combo => bombUnitsFor(combo, variant))) : 0);
    }, 0);
}

// winnerCamp 只在地主投降时传入（没有人出完牌）。
function finishHand(state, winnerSeat, winnerCamp = null) {
    state.status = 'finished';
    state.currentSeat = null;
    state.winnerSeat = winnerSeat;
    state.winnerCamp = winnerCamp || (winnerSeat === state.landlordSeat ? 'landlord' : 'farmers');
    const farmerPlays = [0, 1, 2].filter(seat => seat !== state.landlordSeat)
        .reduce((total, seat) => total + state.playCounts[seat], 0);
    if (state.winnerCamp === 'landlord' && farmerPlays === 0) state.springType = 'spring';
    else if (state.winnerCamp === 'farmers' && state.playCounts[state.landlordSeat] === 1) state.springType = 'reverse_spring';
    else state.springType = 'none';
}

function assertTurn(state, seat) {
    if (state.currentSeat !== seat) throw new GameRuleError('还没轮到你', 409);
}

// 应用一个动作；会直接修改并返回 state。actor: 'human' | 'bot' | 'auto'。
function applyAction(state, seat, action, { randomInt, actor = 'human', reason = null } = {}) {
    if (![0, 1, 2].includes(seat)) throw new GameRuleError('座位无效');
    const type = action?.action;
    const base = { seat_index: seat, actor, ...(reason ? { reason } : {}) };

    if (type === 'bid') {
        if (state.status !== 'bidding') throw new GameRuleError('现在不是叫分阶段', 409);
        assertTurn(state, seat);
        const value = Number(action.value);
        if (![0, 1, 2, 3].includes(value)) throw new GameRuleError('叫分只能是不叫或 1-3 分');
        if (value > 0 && value <= state.bidValue) throw new GameRuleError(`要叫比 ${state.bidValue} 分更高的分`);
        state.bids.push({ seat_index: seat, value });
        pushHistory(state, { ...base, action: 'bid', value });
        if (value > 0) state.bidValue = value;
        if (value === 3) {
            becomeLandlord(state, seat, randomInt);
        } else if (state.bids.length === 3) {
            if (state.bidValue === 0) {
                state.status = 'redeal';
                state.currentSeat = null;
            } else {
                const winner = state.bids.find(item => item.value === state.bidValue).seat_index;
                becomeLandlord(state, winner, randomInt);
            }
        } else {
            state.currentSeat = nextSeat(seat);
        }
        return state;
    }

    if (type === 'double') {
        if (state.status !== 'doubling') throw new GameRuleError('现在不是加倍阶段', 409);
        if (state.canDouble && !state.canDouble[seat]) throw new GameRuleError('只有没轮到叫分的农民可以加倍', 409);
        if (state.doubles[seat] !== null) throw new GameRuleError('你已经选过了', 409);
        const value = action.value ? 1 : 0;
        state.doubles[seat] = value;
        pushHistory(state, { ...base, action: 'double', value });
        if (state.doubles.every(item => item !== null)) {
            state.status = 'playing';
            state.currentSeat = state.landlordSeat;
        }
        return state;
    }

    if (type === 'pass') {
        if (state.status !== 'playing') throw new GameRuleError('现在不是出牌阶段', 409);
        assertTurn(state, seat);
        if (!state.lead || state.lead.seat_index === seat) throw new GameRuleError('你是首出，必须出牌');
        state.passCount += 1;
        pushHistory(state, { ...base, action: 'pass' });
        state.currentSeat = nextSeat(seat);
        if (state.passCount >= 2) {
            state.lead = null;
            state.passCount = 0;
        }
        return state;
    }

    if (type === 'play') {
        if (state.status !== 'playing') throw new GameRuleError('现在不是出牌阶段', 409);
        assertTurn(state, seat);
        const cards = Array.isArray(action.cards) ? action.cards.map(Number) : [];
        if (!cards.length || !cards.every(isValidCardId) || new Set(cards).size !== cards.length) {
            throw new GameRuleError('请选择要出的牌');
        }
        const hand = state.hands[seat];
        if (!cards.every(card => hand.includes(card))) throw new GameRuleError('只能出自己手里的牌');
        const lead = state.lead && state.lead.seat_index !== seat ? state.lead.combo : null;
        const resolved = resolvePlay(cards, state.wildRank, lead, action.comboKey || null);
        if (resolved.error) throw new GameRuleError(resolved.error);
        if (resolved.choices) throw new GameRuleError('这手牌有多种出法，请选择', 400, { choices: resolved.choices });
        const combo = resolved.combo;
        state.hands[seat] = hand.filter(card => !cards.includes(card));
        state.lead = { seat_index: seat, cards: sortCards(cards), combo };
        state.passCount = 0;
        state.playCounts[seat] += 1;
        state.bombUnits[seat] += bombUnitsFor(combo, state.variant);
        pushHistory(state, { ...base, action: 'play', cards: sortCards(cards), combo });
        if (state.hands[seat].length === 0) finishHand(state, seat);
        else state.currentSeat = nextSeat(seat);
        return state;
    }

    if (type === 'surrender') {
        // 地主投降：出过第二手后随时可以（不必轮到自己），按农民胜结束；农民手里没出的炸弹也算进倍数，地主手里的不算。
        // 只出过一手时不许投降（那就是反春天，得打完），所以投降局不会是春天或反春天。
        if (state.status !== 'playing') throw new GameRuleError('现在不是出牌阶段', 409);
        if (seat !== state.landlordSeat) throw new GameRuleError('只有地主可以投降', 403);
        if (state.playCounts[seat] < 2) throw new GameRuleError('出过第二手牌后才能投降', 409);
        const held = [0, 1, 2].map(item => (item === seat ? 0 : heldBombUnits(state.hands[item], state.variant, state.wildRank)));
        held.forEach((units, item) => { state.bombUnits[item] += units; });
        state.surrender = { seat_index: seat, held_bomb_units: held };
        pushHistory(state, { ...base, action: 'surrender', held_bomb_units: held });
        finishHand(state, null, 'farmers');
        return state;
    }

    throw new GameRuleError('未知动作');
}

function roleOf(state, seat) {
    if (state.landlordSeat === null || state.landlordSeat === undefined) return null;
    return seat === state.landlordSeat ? 'landlord' : 'farmer';
}

function currentMultiplier(state) {
    const bombs = state.bombUnits.reduce((total, value) => total + value, 0);
    const spring = state.springType && state.springType !== 'none' ? 1 : 0;
    return 2 ** (bombs + spring);
}

// 唯一的视图裁剪：viewerSeat 为 null 表示观众。只包含该座位的手牌和公开信息。
function buildSeatView(state, viewerSeat = null) {
    const finished = state.status === 'finished';
    const landlordKnown = state.landlordSeat !== null && state.landlordSeat !== undefined;
    const seats = [0, 1, 2].map(seat => {
        const bid = state.bids.find(item => item.seat_index === seat);
        return {
            seat_index: seat,
            card_count: state.hands[seat].length,
            role: roleOf(state, seat),
            bid: bid ? bid.value : null,
            doubled: state.doubles[seat],
            can_double: state.canDouble ? Boolean(state.canDouble[seat]) : state.doubles[seat] === null,
            play_count: state.playCounts[seat],
            ...(finished ? { remaining_cards: sortCards(state.hands[seat]) } : {}),
        };
    });
    const isSeat = viewerSeat !== null && viewerSeat !== undefined && [0, 1, 2].includes(viewerSeat);
    return {
        me: isSeat ? {
            seat_index: viewerSeat,
            role: roleOf(state, viewerSeat),
            cards: sortCards(state.hands[viewerSeat]),
        } : null,
        seats,
        hand: {
            status: state.status,
            variant: state.variant,
            doubling_enabled: state.doublingEnabled,
            first_bidder: state.firstBidder,
            current_seat: state.currentSeat,
            bids: state.bids.map(item => ({ ...item })),
            bid_value: state.bidValue,
            landlord_seat: landlordKnown ? state.landlordSeat : null,
            bottom_cards: landlordKnown ? sortCards(state.bottom) : null,
            wild_rank: state.wildRank,
            lead: state.lead ? { ...state.lead, cards: state.lead.cards.slice() } : null,
            pass_count: state.passCount,
            history: state.history.map(item => ({ ...item, ...(item.cards ? { cards: item.cards.slice() } : {}) })),
            bomb_units: state.bombUnits.reduce((total, value) => total + value, 0),
            multiplier: currentMultiplier(state),
            winner_seat: finished ? state.winnerSeat : null,
            winner_camp: finished ? state.winnerCamp : null,
            spring_type: finished ? state.springType : null,
            surrender: finished && state.surrender ? { ...state.surrender, held_bomb_units: state.surrender.held_bomb_units.slice() } : null,
        },
    };
}

// 结束的一把 → 写入线下共用记分表所需的数据。
function settlementInput(state) {
    if (state.status !== 'finished') throw new GameRuleError('这一把还没结束', 409);
    return {
        landlordSeat: state.landlordSeat,
        winnerCamp: state.winnerCamp,
        springType: state.springType,
        bidValue: state.bidValue,
        bombUnits: state.bombUnits.slice(),
        extraDoubles: state.doubles.map(value => (value ? 1 : 0)),
    };
}

// 超时或托管时，玩家能做的最保守动作（电脑不可用时的兜底）。
function fallbackAction(state, seat) {
    if (state.status === 'bidding') return { action: 'bid', value: 0 };
    if (state.status === 'doubling') return { action: 'double', value: 0 };
    if (state.lead && state.lead.seat_index !== seat) return { action: 'pass' };
    const smallest = sortCards(state.hands[seat]).at(-1);
    const options = identify([smallest], state.wildRank);
    return { action: 'play', cards: [smallest], comboKey: options[0]?.key };
}

module.exports = {
    GameRuleError,
    applyAction,
    buildSeatView,
    createHandState,
    currentMultiplier,
    fallbackAction,
    nextSeat,
    settlementInput,
};
