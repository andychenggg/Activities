// 线上德扑电脑玩家：规则型策略，三档只差策略。
// 唯一的牌面输入是该座位的裁剪视图（engine.buildSeatView）：自己底牌、公共牌、筹码、底池、公开行动记录。
// 本模块不访问数据库、不接触引擎完整状态，因此结构上拿不到牌堆和他人底牌。
//   简单：只看自身牌力。
//   普通：自身牌力 + 底池赔率 + 位置。
//   困难：再加对手公开行动倾向 + 蒙特卡洛胜率（只对“自己看不到的牌”抽样）。
const crypto = require('crypto');
const { createDeck, evaluateHand, evaluateStrength } = require('./texas-holdem-engine');

const BOT_LEVELS = ['easy', 'normal', 'hard'];
const RANKS = '23456789TJQKA';
// 蒙特卡洛上限：手牌评估总次数有上限，保证单次决策轻量
const MAX_EVALUATIONS = 1600;
const MIN_ITERATIONS = 40;
const MAX_ITERATIONS = 240;

const rankOf = card => RANKS.indexOf(card[0]) + 2;

// Chen 公式起手牌评分，归一化到 0-1
function preflopStrength(hole) {
    const [a, b] = hole.map(rankOf).sort((x, y) => y - x);
    const suited = hole[0][1] === hole[1][1];
    const points = rank => ({ 14: 10, 13: 8, 12: 7, 11: 6 }[rank] ?? rank / 2);
    let score = points(a);
    if (a === b) {
        score = Math.max(5, score * 2);
    } else {
        if (suited) score += 2;
        const gap = a - b - 1;
        score -= [0, 1, 2, 4][gap] ?? 5;
        if (gap <= 1 && a < 12) score += 1;
    }
    return Math.max(0, Math.min(1, (score + 1) / 21));
}

function boardCategory(board) {
    if (board.length >= 5) return evaluateHand(board).category;
    const counts = {};
    board.forEach(card => { counts[card[0]] = (counts[card[0]] || 0) + 1; });
    const groups = Object.values(counts).sort((x, y) => y - x);
    if (groups[0] === 4) return 7;
    if (groups[0] === 3) return 3;
    if (groups[0] === 2 && groups[1] === 2) return 2;
    if (groups[0] === 2) return 1;
    return 0;
}

function drawBonus(hole, board) {
    if (board.length >= 5) return 0;
    const cards = [...hole, ...board];
    let bonus = 0;
    const suits = {};
    cards.forEach(card => { suits[card[1]] = (suits[card[1]] || 0) + 1; });
    const flushSuit = Object.keys(suits).find(suit => suits[suit] === 4);
    if (flushSuit && hole.some(card => card[1] === flushSuit)) bonus += 0.12;
    const ranks = new Set(cards.map(rankOf));
    if (ranks.has(14)) ranks.add(1);
    for (let low = 1; low <= 10; low += 1) {
        const run = [0, 1, 2, 3].every(step => ranks.has(low + step));
        if (run && !ranks.has(low - 1) && !ranks.has(low + 4) && low + 4 <= 14 && low > 1) { bonus += 0.08; break; }
    }
    return bonus;
}

// 只依据自己的底牌与公共牌估算的成牌强度（0-1）
function madeHandStrength(hole, board) {
    if (board.length === 0) return preflopStrength(hole);
    const evaluation = evaluateHand([...hole, ...board]);
    const base = [0.15, 0.4, 0.62, 0.75, 0.82, 0.86, 0.92, 0.97, 0.99][evaluation.category];
    const holeHigh = Math.max(...hole.map(rankOf));
    let strength;
    if (evaluation.category <= boardCategory(board)) {
        // 牌力全在公共牌上：按自己的高牌给一点分
        strength = 0.08 + (holeHigh / 14) * 0.14;
    } else if (evaluation.category === 1) {
        const pairRank = evaluation.values[0];
        const boardHigh = Math.max(...board.map(rankOf));
        if (pairRank > boardHigh) strength = 0.62;          // 超对
        else if (pairRank === boardHigh) strength = 0.52 + (evaluation.values[1] / 14) * 0.06; // 顶对，看踢脚
        else strength = 0.3 + (pairRank / boardHigh) * 0.1;  // 中小对
    } else {
        strength = base;
    }
    return Math.min(1, strength + drawBonus(hole, board));
}

function randomUnit(randomInt) {
    return randomInt(0, 1_000_000) / 1_000_000;
}

/**
 * 蒙特卡洛胜率：未知牌 = 整副牌 − 自己底牌 − 公共牌 − 视图中已亮出的牌。
 * 每次抽样只为对手随机发未知牌并补完公共牌，不读取任何真实的他人底牌。
 */
function estimateEquity({ hole, board, opponents, knownCards = [], randomInt = crypto.randomInt, iterations }) {
    if (opponents <= 0) return 1;
    const known = new Set([...hole, ...board, ...knownCards]);
    const unknown = createDeck().filter(card => !known.has(card));
    const need = opponents * 2 + (5 - board.length);
    const rounds = iterations ?? Math.max(MIN_ITERATIONS, Math.min(MAX_ITERATIONS, Math.floor(MAX_EVALUATIONS / (opponents + 1))));
    let score = 0;
    for (let round = 0; round < rounds; round += 1) {
        const pool = [...unknown];
        for (let i = 0; i < need; i += 1) {
            const j = i + randomInt(pool.length - i);
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        const fullBoard = [...board, ...pool.slice(opponents * 2, need)];
        const mine = evaluateStrength([...hole, ...fullBoard]);
        let beaten = false;
        let ties = 0;
        for (let k = 0; k < opponents && !beaten; k += 1) {
            const theirs = evaluateStrength([pool[k * 2], pool[k * 2 + 1], ...fullBoard]);
            const diff = mine.category - theirs.category || compareValues(mine.values, theirs.values);
            if (diff < 0) beaten = true;
            else if (diff === 0) ties += 1;
        }
        if (!beaten) score += 1 / (ties + 1);
    }
    return score / rounds;
}

function compareValues(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
        const diff = (a[i] || 0) - (b[i] || 0);
        if (diff) return diff;
    }
    return 0;
}

// 位置：0 = 最先行动，1 = 按钮（最后行动）
function positionFactor(view, me) {
    const live = view.players.filter(player => !player.folded);
    if (live.length <= 1) return 1;
    const ordered = [...live].sort((a, b) => a.seat_index - b.seat_index);
    const afterButton = ordered.findIndex(player => player.seat_index > view.button_seat_index);
    const rotated = afterButton < 0 ? ordered : [...ordered.slice(afterButton), ...ordered.slice(0, afterButton)];
    return rotated.findIndex(player => player.seat_id === me.seat_id) / (rotated.length - 1);
}

// 对手公开倾向汇总：激进度与弃牌率
function opponentProfile(view, me, history = {}) {
    const opponents = view.players.filter(player => player.seat_id !== me.seat_id && !player.folded);
    let aggressive = 0;
    let passive = 0;
    let folds = 0;
    let hands = 0;
    opponents.forEach(player => {
        const record = history[player.seat_id];
        if (!record) return;
        aggressive += record.aggressive;
        passive += record.calls + record.checks;
        folds += record.folds;
        hands += record.hands;
    });
    return {
        aggression: aggressive + passive > 0 ? aggressive / (aggressive + passive) : 0.3,
        foldRate: hands > 0 ? Math.min(1, folds / hands) : 0.4,
        sample: hands,
    };
}

function sizeTo(legal, view, fraction) {
    const pot = view.pot_total;
    const raw = legal.is_bet ? pot * fraction : legal.current_bet + Math.max(view.min_raise, (pot + legal.call_amount) * fraction);
    return Math.max(legal.min_to, Math.min(legal.max_to, Math.round(raw)));
}

function raiseAction(legal, to) {
    if (to >= legal.max_to) return { type: 'all_in' };
    return { type: legal.is_bet ? 'bet' : 'raise', amount: to };
}

/**
 * 决策入口。只接收：view（本座位裁剪视图）、level、history（对手公开行动倾向）、randomInt。
 * 返回 { type, amount? }，由服务端再经引擎校验。
 */
function decideBotAction({ view, level = 'normal', history = {}, randomInt = crypto.randomInt }) {
    const legal = view?.legal_actions;
    if (!legal) return null;
    const me = view.players.find(player => player.seat_id === view.viewer_seat_id);
    if (!me || !Array.isArray(me.hole) || me.hole.length !== 2) return legal.can_check ? { type: 'check' } : { type: 'fold' };
    const r = () => randomUnit(randomInt);
    const preflop = view.board.length === 0;
    const potAfterCall = view.pot_total + legal.call_amount;
    const potOdds = legal.call_amount > 0 ? legal.call_amount / potAfterCall : 0;
    // 筹码意识：跟注要动用的自己筹码比例越大，要求的牌越好（输光就出局，补码要全桌同意）
    const stackBehind = Math.max(1, Number(me.stack) || 0);
    const risk = Math.min(1, legal.call_amount / stackBehind);
    const opponents = view.players.filter(player => player.seat_id !== me.seat_id && !player.folded).length;
    const position = positionFactor(view, me);

    let strength;
    let callBar;
    let raiseBar;
    let bluff;
    let float;
    let fraction;
    if (level === 'easy') {
        // 只看自身牌力，随机波动大；不算底池赔率，但也怕一次输掉大半筹码
        strength = madeHandStrength(me.hole, view.board) + (r() - 0.5) * 0.24;
        callBar = (preflop ? 0.23 : 0.25) + risk * 0.45;
        raiseBar = 0.78;
        bluff = 0.05;
        float = 0.12;
        fraction = 0.5;
    } else if (level === 'hard') {
        const knownCards = view.players.filter(player => player.seat_id !== me.seat_id && Array.isArray(player.hole)).flatMap(player => player.hole);
        // 翻牌前多数人会弃牌，按最多两名实际对手估胜率
        const effective = preflop ? Math.min(opponents, 2) : opponents;
        const equity = estimateEquity({ hole: me.hole, board: view.board, opponents: effective, knownCards, randomInt });
        const profile = opponentProfile(view, me, history);
        strength = equity + position * 0.05;
        // 对手越激进越可以跟得宽；对手越爱弃牌越多诈唬
        const looseness = profile.sample >= 3 ? (profile.aggression - 0.3) * 0.15 : 0;
        const implied = preflop ? 0.6 : 0.85;
        callBar = potOdds * implied + risk * 0.3 + (preflop ? 0.17 : 0.02) - looseness;
        raiseBar = Math.max(0.6, 1 / (effective + 1) + 0.3);
        bluff = 0.08 + (profile.sample >= 3 ? Math.max(0, profile.foldRate - 0.4) * 0.3 : 0) + position * 0.05;
        float = 0.1;
        fraction = 0.55 + r() * 0.25;
    } else {
        // 普通：粗略牌力 + 底池赔率 + 位置 + 筹码比例
        const raw = madeHandStrength(me.hole, view.board);
        strength = raw + position * 0.06 - Math.max(0, opponents - 2) * 0.015;
        callBar = (preflop ? 0.18 + potOdds * 0.2 : 0.2 + potOdds * 0.35) + risk * 0.4;
        raiseBar = 0.7;
        bluff = 0.06 + position * 0.05;
        float = 0.15;
        fraction = 0.6;
    }

    if (legal.can_raise && strength >= raiseBar) {
        const to = sizeTo(legal, view, fraction);
        // 加注要压上大半筹码时只拿真正的强牌去推，否则改为跟注/过牌
        const commit = (to - me.bet) / stackBehind;
        if (commit < 0.5 || strength >= raiseBar + 0.12) return raiseAction(legal, to);
    }
    if (legal.can_check) {
        if (legal.can_raise && r() < bluff) return raiseAction(legal, sizeTo(legal, view, 0.5));
        return { type: 'check' };
    }
    if (strength >= callBar) return { type: 'call' };
    // 便宜的跟注偶尔放行（看一张牌、防被小注打跑），代价大时不放
    if (risk < 0.1 && potOdds < 0.3 && r() < float) return { type: 'call' };
    return { type: 'fold' };
}

module.exports = {
    BOT_LEVELS,
    decideBotAction,
    estimateEquity,
    madeHandStrength,
    preflopStrength,
};
