// 线上德州扑克纯逻辑引擎：洗牌发牌、牌型评估、合法动作、街道推进与摊牌分池。
// 不访问数据库；状态为可 JSON 序列化的普通对象，其中含牌堆和全部底牌，只能留在服务端。
// 对外（真人客户端、游客、电脑玩家）一律通过 buildSeatView 裁剪后的视图。
const crypto = require('crypto');
const { buildPots } = require('./texas-holdem');

const RANKS = '23456789TJQKA';
const SUITS = 'shdc';
// 玩法：holdem 标准 52 张；short_deck 短牌 36 张（6-A），Triton 规则
const VARIANTS = ['holdem', 'short_deck'];
// 牌型排序（power）：下标为 category，值为比较时的大小。短牌：同花 > 葫芦，三条 > 顺子
const CATEGORY_POWER = {
    holdem: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    short_deck: [0, 1, 2, 4, 3, 6, 5, 7, 8],
};
// 最小顺子的最大点数：标准 A-2-3-4-5（5），短牌 A-6-7-8-9（9）
const LOW_STRAIGHT_HIGH = { holdem: 5, short_deck: 9 };

function normalizeVariant(variant) {
    return variant === 'short_deck' ? 'short_deck' : 'holdem';
}

// 牌型 category 在该玩法下的比较大小（电脑按此排序估算牌力）
function categoryPower(category, variant = 'holdem') {
    return CATEGORY_POWER[normalizeVariant(variant)][category];
}
const BETTING_STREETS = ['preflop', 'flop', 'turn', 'river'];
const CATEGORY_NAMES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺'];
const ACTION_TYPES = ['fold', 'check', 'call', 'bet', 'raise', 'all_in'];

class EngineError extends Error {}

function createDeck(variant = 'holdem') {
    const ranks = normalizeVariant(variant) === 'short_deck' ? RANKS.slice(4) : RANKS;
    const deck = [];
    for (const suit of SUITS) {
        for (const rank of ranks) deck.push(`${rank}${suit}`);
    }
    return deck;
}

// Fisher-Yates；随机源默认 crypto.randomInt，测试可注入
function shuffleDeck(deck, randomInt = crypto.randomInt) {
    const cards = [...deck];
    for (let i = cards.length - 1; i > 0; i -= 1) {
        const j = randomInt(i + 1);
        [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
}

function cardRank(card) {
    const rank = RANKS.indexOf(card[0]);
    if (rank < 0 || !SUITS.includes(card[1]) || card.length !== 2) throw new EngineError(`无效的牌 ${card}`);
    return rank + 2;
}

// 5 张牌评估为 { category, values, power }，values 按比较优先级排列，power 为按玩法排序后的牌型大小
function evaluateFive(cards, variant = 'holdem') {
    const rules = normalizeVariant(variant);
    const ranks = cards.map(cardRank).sort((a, b) => b - a);
    const flush = cards.every(card => card[1] === cards[0][1]);
    const unique = [...new Set(ranks)];
    const lowHigh = LOW_STRAIGHT_HIGH[rules];
    let straightHigh = 0;
    if (unique.length === 5) {
        if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
        // 最小顺子：A 当最小点（标准 A-2-3-4-5，短牌 A-6-7-8-9）
        else if (ranks[0] === 14 && ranks[1] === lowHigh && ranks[1] - ranks[4] === 3) straightHigh = lowHigh;
    }
    return withPower(classifyFive(ranks, flush, straightHigh), rules);
}

function withPower(evaluation, variant) {
    return { ...evaluation, power: CATEGORY_POWER[normalizeVariant(variant)][evaluation.category] };
}

function classifyFive(ranks, flush, straightHigh) {
    const counts = new Map();
    ranks.forEach(rank => counts.set(rank, (counts.get(rank) || 0) + 1));
    // 按 张数 desc、点数 desc 排列
    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const groupRanks = groups.map(([rank]) => rank);

    if (straightHigh && flush) return { category: 8, values: [straightHigh] };
    if (groups[0][1] === 4) return { category: 7, values: groupRanks };
    if (groups[0][1] === 3 && groups[1][1] === 2) return { category: 6, values: groupRanks };
    if (flush) return { category: 5, values: ranks };
    if (straightHigh) return { category: 4, values: [straightHigh] };
    if (groups[0][1] === 3) return { category: 3, values: groupRanks };
    if (groups[0][1] === 2 && groups[1][1] === 2) return { category: 2, values: groupRanks };
    if (groups[0][1] === 2) return { category: 1, values: groupRanks };
    return { category: 0, values: ranks };
}

function powerOf(evaluation) {
    return evaluation.power ?? evaluation.category;
}

function compareEvaluations(a, b) {
    if (powerOf(a) !== powerOf(b)) return powerOf(a) - powerOf(b);
    for (let i = 0; i < Math.max(a.values.length, b.values.length); i += 1) {
        const diff = (a.values[i] || 0) - (b.values[i] || 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

function handName(evaluation) {
    if (evaluation.category === 8 && evaluation.values[0] === 14) return '皇家同花顺';
    return CATEGORY_NAMES[evaluation.category];
}

const FIVE_OF_SEVEN = [];
(function buildCombinations() {
    for (let a = 0; a < 7; a += 1)
        for (let b = a + 1; b < 7; b += 1)
            for (let c = b + 1; c < 7; c += 1)
                for (let d = c + 1; d < 7; d += 1)
                    for (let e = d + 1; e < 7; e += 1) FIVE_OF_SEVEN.push([a, b, c, d, e]);
})();

// 5-7 张牌中取最佳 5 张
function evaluateHand(cards, variant = 'holdem') {
    if (!Array.isArray(cards) || cards.length < 5 || cards.length > 7) throw new EngineError('评估需要 5-7 张牌');
    let best = null;
    let bestCards = null;
    const combos = cards.length === 7 ? FIVE_OF_SEVEN : combinations(cards.length, 5);
    for (const combo of combos) {
        const hand = combo.map(index => cards[index]);
        const evaluation = evaluateFive(hand, variant);
        if (!best || compareEvaluations(evaluation, best) > 0) {
            best = evaluation;
            bestCards = hand;
        }
    }
    return { ...best, name: handName(best), cards: bestCards };
}

// 直接评估 5-7 张牌的牌力（不枚举组合），结果与 evaluateHand 的 category/values/power 一致；供电脑蒙特卡洛高频调用
function straightHighFrom(present, lowHigh = 5) {
    // 最小顺子里比最小点还小的那一位由 A 充当（标准 1 → A，短牌 5 → A）
    const aceSlot = lowHigh - 4;
    for (let high = 14; high >= lowHigh; high -= 1) {
        let ok = true;
        for (let rank = high; rank > high - 5; rank -= 1) {
            if (!present[rank === aceSlot ? 14 : rank]) { ok = false; break; }
        }
        if (ok) return high;
    }
    return 0;
}

function evaluateStrength(cards, variant = 'holdem') {
    const rules = normalizeVariant(variant);
    return withPower(strengthCategory(cards, rules), rules);
}

function strengthCategory(cards, rules) {
    const lowHigh = LOW_STRAIGHT_HIGH[rules];
    const shortDeck = rules === 'short_deck';
    const counts = new Array(15).fill(0);
    const suitRanks = { s: [], h: [], d: [], c: [] };
    for (const card of cards) {
        const rank = RANKS.indexOf(card[0]) + 2;
        counts[rank] += 1;
        suitRanks[card[1]].push(rank);
    }
    const flushSuit = Object.keys(suitRanks).find(suit => suitRanks[suit].length >= 5);
    if (flushSuit) {
        const present = new Array(15).fill(false);
        suitRanks[flushSuit].forEach(rank => { present[rank] = true; });
        const high = straightHighFrom(present, lowHigh);
        if (high) return { category: 8, values: [high] };
    }
    const quads = [];
    const trips = [];
    const pairs = [];
    const singles = [];
    for (let rank = 14; rank >= 2; rank -= 1) {
        if (counts[rank] === 4) quads.push(rank);
        else if (counts[rank] === 3) trips.push(rank);
        else if (counts[rank] === 2) pairs.push(rank);
        else if (counts[rank] === 1) singles.push(rank);
    }
    const kickers = (exclude, n) => {
        const result = [];
        for (let rank = 14; rank >= 2 && result.length < n; rank -= 1) {
            if (counts[rank] > 0 && !exclude.includes(rank)) result.push(rank);
        }
        return result;
    };
    if (quads.length) return { category: 7, values: [quads[0], ...kickers([quads[0]], 1)] };
    const flush = flushSuit ? { category: 5, values: [...suitRanks[flushSuit]].sort((a, b) => b - a).slice(0, 5) } : null;
    // 短牌同花大于葫芦
    if (shortDeck && flush) return flush;
    if (trips.length && (trips.length > 1 || pairs.length)) {
        const pair = Math.max(trips[1] || 0, pairs[0] || 0);
        return { category: 6, values: [trips[0], pair] };
    }
    if (flush) return flush;
    const tripsHand = trips.length ? { category: 3, values: [trips[0], ...kickers([trips[0]], 2)] } : null;
    // 短牌三条大于顺子
    if (shortDeck && tripsHand) return tripsHand;
    const present = counts.map(count => count > 0);
    const straight = straightHighFrom(present, lowHigh);
    if (straight) return { category: 4, values: [straight] };
    if (tripsHand) return tripsHand;
    if (pairs.length >= 2) return { category: 2, values: [pairs[0], pairs[1], ...kickers([pairs[0], pairs[1]], 1)] };
    if (pairs.length) return { category: 1, values: [pairs[0], ...kickers([pairs[0]], 3)] };
    return { category: 0, values: singles.slice(0, 5) };
}

function combinations(n, k) {
    const result = [];
    const walk = (start, picked) => {
        if (picked.length === k) { result.push([...picked]); return; }
        for (let i = start; i < n; i += 1) { picked.push(i); walk(i + 1, picked); picked.pop(); }
    };
    walk(0, []);
    return result;
}

// ---------- 牌局状态 ----------

function clone(state) {
    return JSON.parse(JSON.stringify(state));
}

function playerBySeat(state, seatId) {
    return state.players.find(player => player.seat_id === Number(seatId));
}

function seatOrderIndex(state, seatId) {
    return state.players.findIndex(player => player.seat_id === Number(seatId));
}

function canAct(player) {
    return !player.folded && !player.all_in;
}

function livePlayers(state) {
    return state.players.filter(player => !player.folded);
}

// 从 fromIndex 之后（不含）按座位顺时针找第一个满足条件的玩家
function nextPlayerIndex(state, fromIndex, predicate) {
    const count = state.players.length;
    for (let step = 1; step <= count; step += 1) {
        const index = (fromIndex + step) % count;
        if (predicate(state.players[index])) return index;
    }
    return -1;
}

function commit(state, player, amount) {
    const chips = Math.min(amount, player.stack);
    player.stack -= chips;
    player.bet += chips;
    player.total += chips;
    player.contrib[state.street] = (player.contrib[state.street] || 0) + chips;
    if (player.stack === 0) player.all_in = true;
    return chips;
}

/**
 * 开始一手牌。players: [{ seat_id, seat_index, stack }]（筹码 > 0，至少 2 人），deck 为已洗好的牌堆。
 * 发牌从按钮左手第一位开始逐张发两轮；公共牌每街先烧一张。
 */
// 短牌前注：只进总投入（死钱），不算本街下注，不影响跟注额
function commitAnte(state, player, amount) {
    const chips = Math.min(amount, player.stack);
    player.stack -= chips;
    player.total += chips;
    player.contrib[state.street] = (player.contrib[state.street] || 0) + chips;
    if (player.stack === 0) player.all_in = true;
    return chips;
}

/**
 * variant = 'short_deck' 时：smallBlind 为每人前注、bigBlind 为庄位按钮盲；翻牌前从庄位左边开始、庄位最后行动。
 */
function startHand({ players, buttonSeatIndex, smallBlind, bigBlind, deck, variant = 'holdem' }) {
    const seated = [...players]
        .map(player => ({ ...player, seat_id: Number(player.seat_id), seat_index: Number(player.seat_index), stack: Number(player.stack) }))
        .sort((a, b) => a.seat_index - b.seat_index);
    if (seated.length < 2) throw new EngineError('至少需要两名玩家');
    if (seated.some(player => !Number.isSafeInteger(player.stack) || player.stack <= 0)) throw new EngineError('参与玩家筹码必须大于 0');
    if (!Number.isSafeInteger(smallBlind) || !Number.isSafeInteger(bigBlind) || smallBlind <= 0 || bigBlind <= smallBlind) throw new EngineError('盲注无效');
    const cards = [...deck];
    if (cards.length < seated.length * 2 + 8) throw new EngineError('牌堆不足');

    let buttonIndex = seated.findIndex(player => player.seat_index === Number(buttonSeatIndex));
    if (buttonIndex < 0) buttonIndex = 0;
    const state = {
        version: 1,
        variant: normalizeVariant(variant),
        street: 'preflop',
        small_blind: smallBlind,
        big_blind: bigBlind,
        button_seat_index: seated[buttonIndex].seat_index,
        deck: cards,
        board: [],
        players: seated.map(player => ({
            seat_id: player.seat_id,
            seat_index: player.seat_index,
            participant_id: player.participant_id == null ? null : Number(player.participant_id),
            starting_stack: player.stack,
            stack: player.stack,
            bet: 0,
            total: 0,
            contrib: {},
            forced: 0,
            folded: false,
            all_in: false,
            acted: false,
            raise_locked: false,
            timed_out: false,
            shown: false,
            hole: [],
        })),
        current_seat_id: null,
        current_bet: 0,
        min_raise: bigBlind,
        street_aggressor_seat_id: null,
        early_reveal: false,
        actions: [],
        result: null,
    };

    const count = seated.length;
    if (state.variant === 'short_deck') return startShortDeckHand(state, buttonIndex, smallBlind, bigBlind);
    const sbIndex = count === 2 ? buttonIndex : (buttonIndex + 1) % count;
    const bbIndex = (sbIndex + 1) % count;
    state.small_blind_seat_id = state.players[sbIndex].seat_id;
    state.big_blind_seat_id = state.players[bbIndex].seat_id;

    dealHoleCards(state, buttonIndex);

    const sb = state.players[sbIndex];
    const bb = state.players[bbIndex];
    sb.forced = commit(state, sb, smallBlind);
    bb.forced = commit(state, bb, bigBlind);
    logAction(state, sb, 'small_blind', sb.forced);
    logAction(state, bb, 'big_blind', bb.forced);
    state.current_bet = bigBlind;
    state.min_raise = bigBlind;

    const first = nextPlayerIndex(state, bbIndex, canAct);
    state.current_seat_id = first >= 0 ? state.players[first].seat_id : null;
    settleIfRoundComplete(state);
    return state;
}

function dealHoleCards(state, buttonIndex) {
    const count = state.players.length;
    for (let round = 0; round < 2; round += 1) {
        for (let step = 1; step <= count; step += 1) {
            state.players[(buttonIndex + step) % count].hole.push(state.deck.shift());
        }
    }
}

function startShortDeckHand(state, buttonIndex, ante, buttonBlind) {
    state.small_blind_seat_id = null;
    state.big_blind_seat_id = null;
    state.button_blind_seat_id = state.players[buttonIndex].seat_id;
    state.ante = ante;
    dealHoleCards(state, buttonIndex);
    // 前注从庄位左边起依次交，最后庄位交前注和按钮盲
    const count = state.players.length;
    for (let step = 1; step <= count; step += 1) {
        const player = state.players[(buttonIndex + step) % count];
        player.forced = commitAnte(state, player, ante);
        logAction(state, player, 'ante', player.forced);
    }
    const button = state.players[buttonIndex];
    const blind = commit(state, button, buttonBlind);
    button.forced += blind;
    logAction(state, button, 'button_blind', blind);
    state.current_bet = buttonBlind;
    state.min_raise = buttonBlind;
    const first = nextPlayerIndex(state, buttonIndex, canAct);
    state.current_seat_id = first >= 0 ? state.players[first].seat_id : null;
    settleIfRoundComplete(state);
    return state;
}

function logAction(state, player, type, amount, auto = null) {
    state.actions.push({
        seq: state.actions.length + 1,
        street: state.street,
        seat_id: player.seat_id,
        type,
        amount,
        to: player.bet,
        all_in: player.all_in,
        ...(auto ? { auto } : {}),
    });
}

function othersCanRespond(state, player) {
    return state.players.some(other => other !== player && canAct(other));
}

function getLegalActions(state, seatId) {
    if (state.street === 'complete' || state.current_seat_id !== Number(seatId)) return null;
    const player = playerBySeat(state, seatId);
    if (!player || !canAct(player)) return null;
    const toCall = Math.max(0, state.current_bet - player.bet);
    const callAmount = Math.min(toCall, player.stack);
    const maxTo = player.bet + player.stack;
    const canRaise = !player.raise_locked && maxTo > state.current_bet && othersCanRespond(state, player);
    const fullMinTo = state.current_bet === 0 ? state.big_blind : state.current_bet + state.min_raise;
    return {
        seat_id: player.seat_id,
        can_fold: true,
        can_check: toCall === 0,
        can_call: toCall > 0,
        call_amount: callAmount,
        can_raise: canRaise,
        is_bet: state.current_bet === 0,
        min_to: canRaise ? Math.min(fullMinTo, maxTo) : null,
        max_to: canRaise ? maxTo : null,
        current_bet: state.current_bet,
        bet: player.bet,
        stack: player.stack,
    };
}

function applyRaiseTo(state, player, target) {
    const previousBet = state.current_bet;
    const increment = target - previousBet;
    const added = commit(state, player, target - player.bet);
    state.current_bet = Math.max(state.current_bet, player.bet);
    if (increment >= state.min_raise) {
        // 完整加注：重新打开所有人的行动与再加注权
        state.min_raise = increment;
        state.players.forEach(other => {
            if (other !== player && canAct(other)) {
                other.acted = false;
                other.raise_locked = false;
            }
        });
    } else {
        // 不足最小加注的全下：已行动者需要再表态，但只能跟注或弃牌
        state.players.forEach(other => {
            if (other !== player && canAct(other) && other.acted) {
                other.acted = false;
                other.raise_locked = true;
            }
        });
    }
    state.street_aggressor_seat_id = player.seat_id;
    return added;
}

/**
 * 执行一个动作并自动推进（下一位行动者、下一街、摊牌）。返回新状态，不修改入参。
 * action: { type: fold|check|call|bet|raise|all_in, amount?（bet/raise 为本街加注到的总额）}
 */
function applyAction(input, seatId, action, { auto = null } = {}) {
    const state = clone(input);
    const legal = getLegalActions(state, seatId);
    if (!legal) throw new EngineError('还没轮到该玩家行动');
    const player = playerBySeat(state, seatId);
    const type = action?.type;
    if (!ACTION_TYPES.includes(type)) throw new EngineError('未知动作');

    if (type === 'fold') {
        player.folded = true;
        logAction(state, player, 'fold', 0, auto);
    } else if (type === 'check') {
        if (!legal.can_check) throw new EngineError('当前需要跟注，不能过牌');
        logAction(state, player, 'check', 0, auto);
    } else if (type === 'call') {
        if (!legal.can_call) throw new EngineError('当前无需跟注，可以过牌');
        const added = commit(state, player, legal.call_amount);
        logAction(state, player, 'call', added, auto);
    } else if (type === 'bet' || type === 'raise') {
        if (!legal.can_raise) throw new EngineError('当前不能下注或加注');
        const target = Number(action.amount);
        if (!Number.isSafeInteger(target)) throw new EngineError('下注金额必须为整数');
        if (target > legal.max_to) throw new EngineError('下注金额超过可用筹码');
        if (target < legal.min_to) throw new EngineError(`最少需要${legal.is_bet ? '下注' : '加注到'} ${legal.min_to}`);
        const added = applyRaiseTo(state, player, target);
        logAction(state, player, legal.is_bet ? 'bet' : 'raise', added, auto);
    } else if (type === 'all_in') {
        const target = player.bet + player.stack;
        if (target > state.current_bet) {
            if (!legal.can_raise) throw new EngineError('当前只能跟注或弃牌');
            const added = applyRaiseTo(state, player, target);
            logAction(state, player, 'all_in', added, auto);
        } else {
            const added = commit(state, player, player.stack);
            logAction(state, player, 'all_in', added, auto);
        }
    }
    player.acted = true;
    if (auto === 'timeout') player.timed_out = true;
    advance(state, player);
    return state;
}

// 超时或离座的自动动作：能过牌就过牌，否则弃牌
function applyAutoAction(state, seatId, reason = 'timeout') {
    const legal = getLegalActions(state, seatId);
    if (!legal) throw new EngineError('还没轮到该玩家行动');
    return applyAction(state, seatId, { type: legal.can_check ? 'check' : 'fold' }, { auto: reason });
}

function roundComplete(state) {
    const actors = state.players.filter(canAct);
    if (actors.length === 0) return true;
    // 其余未弃牌玩家都已全下：剩下这一位只要已跟平就无人可再行动
    if (actors.length === 1 && actors[0].bet >= state.current_bet) return true;
    return actors.every(player => player.acted && player.bet === state.current_bet);
}

function returnUncalled(state) {
    const sorted = [...state.players].sort((a, b) => b.bet - a.bet);
    const top = sorted[0];
    const second = sorted[1]?.bet || 0;
    const excess = top.bet - second;
    if (excess > 0) {
        top.bet -= excess;
        top.total -= excess;
        top.stack += excess;
        top.contrib[state.street] -= excess;
        if (top.stack > 0) top.all_in = false;
        state.actions.push({ seq: state.actions.length + 1, street: state.street, seat_id: top.seat_id, type: 'uncalled_return', amount: excess, to: top.bet, all_in: false });
    }
}

function dealStreet(state, street) {
    state.deck.shift(); // 烧牌
    const count = street === 'flop' ? 3 : 1;
    for (let i = 0; i < count; i += 1) state.board.push(state.deck.shift());
    state.street = street;
    state.players.forEach(player => {
        player.bet = 0;
        player.acted = false;
        player.raise_locked = false;
    });
    state.current_bet = 0;
    state.min_raise = state.big_blind;
    state.street_aggressor_seat_id = null;
}

function advance(state, lastPlayer) {
    if (livePlayers(state).length === 1) {
        returnUncalled(state);
        finishUncontested(state);
        return;
    }
    if (!roundComplete(state)) {
        const next = nextPlayerIndex(state, seatOrderIndex(state, lastPlayer.seat_id), player => canAct(player) && !(player.acted && player.bet === state.current_bet));
        state.current_seat_id = next >= 0 ? state.players[next].seat_id : null;
        if (next >= 0) return;
    }
    settleRound(state);
}

function settleIfRoundComplete(state) {
    if (roundComplete(state)) settleRound(state);
}

// 一轮下注结束：退回无人跟注的部分，推进下一街或摊牌
function settleRound(state) {
    returnUncalled(state);
    while (true) {
        const actors = state.players.filter(canAct);
        const street = state.street;
        if (street === 'river') {
            showdown(state);
            return;
        }
        if (actors.length <= 1 && !state.early_reveal) {
            // 无人可再行动：按惯例提前亮牌再发完公共牌
            state.early_reveal = true;
            livePlayers(state).forEach(player => { player.shown = true; });
        }
        dealStreet(state, BETTING_STREETS[BETTING_STREETS.indexOf(street) + 1]);
        if (!state.early_reveal) {
            const buttonIndex = state.players.findIndex(player => player.seat_index === state.button_seat_index);
            const first = nextPlayerIndex(state, buttonIndex, canAct);
            state.current_seat_id = state.players[first].seat_id;
            return;
        }
        state.current_seat_id = null;
    }
}

function finishUncontested(state) {
    const winner = livePlayers(state)[0];
    const potTotal = state.players.reduce((sum, player) => sum + player.total, 0);
    winner.stack += potTotal;
    state.current_seat_id = null;
    state.street_ended = state.street;
    state.street = 'complete';
    state.result = {
        uncontested: true,
        pots: [{ pot_index: 0, amount: potTotal, eligible_seat_ids: [winner.seat_id], winners: [{ seat_id: winner.seat_id, amount: potTotal }], hand_name: null }],
        payouts: { [winner.seat_id]: potTotal },
        hands: {},
    };
}

function showdown(state) {
    const live = livePlayers(state);
    const evaluations = new Map(live.map(player => [player.seat_id, evaluateHand([...player.hole, ...state.board], state.variant)]));
    const pots = buildPots(state.players.map(player => ({ player_id: player.seat_id, total_contribution: player.total, folded: player.folded })));
    const buttonIndex = state.players.findIndex(player => player.seat_index === state.button_seat_index);
    // 零头从按钮左手第一位起依次分配
    const clockwiseFromButton = seatIds => [...seatIds].sort((a, b) => {
        const count = state.players.length;
        const da = (seatOrderIndex(state, a) - buttonIndex + count - 1) % count;
        const db = (seatOrderIndex(state, b) - buttonIndex + count - 1) % count;
        return da - db;
    });
    const payouts = {};
    const resultPots = pots.map(pot => {
        const eligible = pot.eligible_player_ids;
        let best = null;
        let winners = [];
        eligible.forEach(seatId => {
            const evaluation = evaluations.get(seatId);
            const diff = best ? compareEvaluations(evaluation, best) : 1;
            if (diff > 0) { best = evaluation; winners = [seatId]; } else if (diff === 0) winners.push(seatId);
        });
        const ordered = clockwiseFromButton(winners);
        const share = Math.floor(pot.amount / ordered.length);
        let remainder = pot.amount - share * ordered.length;
        const amounts = ordered.map(seatId => {
            const amount = share + (remainder > 0 ? 1 : 0);
            if (remainder > 0) remainder -= 1;
            payouts[seatId] = (payouts[seatId] || 0) + amount;
            return { seat_id: seatId, amount };
        });
        return { pot_index: pot.pot_index, amount: pot.amount, eligible_seat_ids: eligible, winners: amounts, hand_name: eligible.length > 1 ? best.name : null };
    });

    // 亮牌：最后一街的主动下注者先亮，否则按钮左手第一位；之后依次只有能打平或胜过已亮牌者才亮，其余自动盖牌；赢家必亮
    if (!state.early_reveal && live.length > 1) {
        const aggressor = state.street_aggressor_seat_id && !playerBySeat(state, state.street_aggressor_seat_id)?.folded
            ? seatOrderIndex(state, state.street_aggressor_seat_id)
            : nextPlayerIndex(state, buttonIndex, player => !player.folded);
        let best = null;
        for (let step = 0; step < state.players.length; step += 1) {
            const player = state.players[(aggressor + step) % state.players.length];
            if (player.folded) continue;
            const evaluation = evaluations.get(player.seat_id);
            if (!best || compareEvaluations(evaluation, best) >= 0) {
                player.shown = true;
                best = evaluation;
            }
        }
        // 只在自己唯一有资格的边池（退回性质）中“获胜”的玩家不算被跟注的赢家
        resultPots.forEach(pot => {
            if (pot.eligible_seat_ids.length > 1) pot.winners.forEach(winner => { playerBySeat(state, winner.seat_id).shown = true; });
        });
    }

    Object.entries(payouts).forEach(([seatId, amount]) => { playerBySeat(state, seatId).stack += amount; });
    const hands = {};
    state.players.filter(player => player.shown && !player.folded).forEach(player => {
        const evaluation = evaluations.get(player.seat_id);
        hands[player.seat_id] = { name: evaluation.name, cards: evaluation.cards };
    });
    state.current_seat_id = null;
    state.street_ended = 'river';
    state.street = 'complete';
    state.result = { uncontested: false, pots: resultPots, payouts, hands };
}

function potTotal(state) {
    return state.players.reduce((sum, player) => sum + player.total, 0);
}

/**
 * 按观看者裁剪的视图：真人客户端、游客、公开只读端和电脑玩家都只拿这一份。
 * 只包含观看者自己的底牌与按规则已亮出的底牌；不包含牌堆。
 * viewerSeatId 为 null 表示观众。
 */
function buildSeatView(state, viewerSeatId = null) {
    const viewer = viewerSeatId == null ? null : Number(viewerSeatId);
    return {
        variant: normalizeVariant(state.variant),
        street: state.street,
        board: [...state.board],
        ante: state.ante ?? null,
        button_blind_seat_id: state.button_blind_seat_id ?? null,
        small_blind: state.small_blind,
        big_blind: state.big_blind,
        button_seat_index: state.button_seat_index,
        small_blind_seat_id: state.small_blind_seat_id,
        big_blind_seat_id: state.big_blind_seat_id,
        current_seat_id: state.current_seat_id,
        current_bet: state.current_bet,
        min_raise: state.min_raise,
        pot_total: potTotal(state),
        early_reveal: Boolean(state.early_reveal),
        viewer_seat_id: viewer,
        players: state.players.map(player => {
            const visible = player.seat_id === viewer || (player.shown && !player.folded);
            return {
                seat_id: player.seat_id,
                seat_index: player.seat_index,
                starting_stack: player.starting_stack,
                stack: player.stack,
                bet: player.bet,
                total: player.total,
                folded: player.folded,
                all_in: player.all_in,
                acted: player.acted,
                shown: Boolean(player.shown && !player.folded),
                hole: visible ? [...player.hole] : null,
            };
        }),
        actions: state.actions.map(action => ({ ...action })),
        result: state.result ? clone(state.result) : null,
        legal_actions: viewer == null ? null : getLegalActions(state, viewer),
    };
}

module.exports = {
    ACTION_TYPES,
    BETTING_STREETS,
    VARIANTS,
    EngineError,
    applyAction,
    applyAutoAction,
    buildSeatView,
    categoryPower,
    compareEvaluations,
    createDeck,
    evaluateFive,
    evaluateHand,
    evaluateStrength,
    getLegalActions,
    normalizeVariant,
    potTotal,
    shuffleDeck,
    startHand,
};
