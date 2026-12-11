// 线上德扑电脑玩家：规则型策略，三档只差策略。
// 唯一的牌面输入是该座位的裁剪视图（engine.buildSeatView）：自己底牌、公共牌、筹码、底池、公开行动记录。
// 本模块不访问数据库、不接触引擎完整状态，因此结构上拿不到牌堆和他人底牌。
//   简单：只看自身牌力。
//   普通：自身牌力 + 底池赔率 + 位置。
//   困难：再加对手公开行动倾向 + 蒙特卡洛胜率（只对“自己看不到的牌”抽样）。
// 短牌（view.variant = 'short_deck'）：36 张牌抽样、Triton 牌型顺序、A-6-7-8-9 顺子，起手牌评分更看重同花与连张。
const crypto = require('crypto');
const { categoryPower, compareEvaluations, createDeck, evaluateHand, evaluateStrength } = require('./texas-holdem-engine');

const BOT_LEVELS = ['easy', 'normal', 'hard'];
const RANKS = '23456789TJQKA';
// 蒙特卡洛上限：手牌评估总次数有上限，保证单次决策轻量
const MAX_EVALUATIONS = 1600;
const MIN_ITERATIONS = 40;
const MAX_ITERATIONS = 240;

const rankOf = card => RANKS.indexOf(card[0]) + 2;

// Chen 公式起手牌评分，归一化到 0-1。
// 短牌没有 2-5：牌力差距小、同花更难凑也更值钱（同花大于葫芦）、连张成顺更容易，因此同花/连张加分、整体压缩到 0.2 以上
function preflopStrength(hole, variant = 'holdem') {
    const shortDeck = variant === 'short_deck';
    const [a, b] = hole.map(rankOf).sort((x, y) => y - x);
    const suited = hole[0][1] === hole[1][1];
    const points = rank => ({ 14: 10, 13: 8, 12: 7, 11: 6 }[rank] ?? rank / 2);
    let score = points(a);
    if (a === b) {
        score = Math.max(shortDeck ? 6 : 5, score * 2);
    } else {
        if (suited) score += shortDeck ? 3 : 2;
        // 短牌 A 与 9 以下的牌可经 A-6-7-8-9 连成顺子，按与 5 的间隔算
        const gap = shortDeck && a === 14 && b <= 9 ? b - 6 : a - b - 1;
        score -= [0, 1, 2, 4][gap] ?? 5;
        if (gap <= 1 && a < 12) score += shortDeck ? 2 : 1;
    }
    const normalized = Math.max(0, Math.min(1, (score + 1) / 21));
    return shortDeck ? 0.2 + normalized * 0.8 : normalized;
}

// 公共牌本身的牌型大小（按玩法排序后的 power）
function boardPower(board, variant = 'holdem') {
    if (board.length >= 5) return evaluateHand(board, variant).power;
    return categoryPower(boardCategory(board), variant);
}

function boardCategory(board) {
    const counts = {};
    board.forEach(card => { counts[card[0]] = (counts[card[0]] || 0) + 1; });
    const groups = Object.values(counts).sort((x, y) => y - x);
    if (groups[0] === 4) return 7;
    if (groups[0] === 3) return 3;
    if (groups[0] === 2 && groups[1] === 2) return 2;
    if (groups[0] === 2) return 1;
    return 0;
}

function drawBonus(hole, board, variant = 'holdem') {
    if (board.length >= 5) return 0;
    const cards = [...hole, ...board];
    let bonus = 0;
    const suits = {};
    cards.forEach(card => { suits[card[1]] = (suits[card[1]] || 0) + 1; });
    const flushSuit = Object.keys(suits).find(suit => suits[suit] === 4);
    if (flushSuit && hole.some(card => card[1] === flushSuit)) bonus += 0.12;
    const ranks = new Set(cards.map(rankOf));
    // A 当最小点：标准接 2（记为 1），短牌接 6（记为 5）
    const aceLow = variant === 'short_deck' ? 5 : 1;
    if (ranks.has(14)) ranks.add(aceLow);
    for (let low = aceLow; low <= 10; low += 1) {
        const run = [0, 1, 2, 3].every(step => ranks.has(low + step));
        if (run && !ranks.has(low - 1) && !ranks.has(low + 4) && low + 4 <= 14 && low > aceLow) { bonus += 0.08; break; }
    }
    return bonus;
}

// 只依据自己的底牌与公共牌估算的成牌强度（0-1）；按玩法的牌型顺序（power）给分
function madeHandStrength(hole, board, variant = 'holdem') {
    if (board.length === 0) return preflopStrength(hole, variant);
    const evaluation = evaluateHand([...hole, ...board], variant);
    const base = [0.15, 0.4, 0.62, 0.75, 0.82, 0.86, 0.92, 0.97, 0.99][evaluation.power];
    const holeHigh = Math.max(...hole.map(rankOf));
    let strength;
    if (evaluation.power <= boardPower(board, variant)) {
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
    return Math.min(1, strength + drawBonus(hole, board, variant));
}

function randomUnit(randomInt) {
    return randomInt(0, 1_000_000) / 1_000_000;
}

/**
 * 蒙特卡洛胜率：未知牌 = 整副牌 − 自己底牌 − 公共牌 − 视图中已亮出的牌。
 * 每次抽样只为对手随机发未知牌并补完公共牌，不读取任何真实的他人底牌。
 */
function estimateEquity({ hole, board, opponents, knownCards = [], randomInt = crypto.randomInt, iterations, variant = 'holdem' }) {
    if (opponents <= 0) return 1;
    const known = new Set([...hole, ...board, ...knownCards]);
    const unknown = createDeck(variant).filter(card => !known.has(card));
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
        const mine = evaluateStrength([...hole, ...fullBoard], variant);
        let beaten = false;
        let ties = 0;
        for (let k = 0; k < opponents && !beaten; k += 1) {
            const theirs = evaluateStrength([pool[k * 2], pool[k * 2 + 1], ...fullBoard], variant);
            const diff = compareEvaluations(mine, theirs);
            if (diff < 0) beaten = true;
            else if (diff === 0) ties += 1;
        }
        if (!beaten) score += 1 / (ties + 1);
    }
    return score / rounds;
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
// 各档风格参数：越高档越会选择时机加注、诈唬，并利用位置
const STYLES = {
    easy: { open: 0.45, threeBet: 0.52, valueBet: 0.46, raise: 0.7, shove: 0.8, bluff: 0.2, cbet: 0.35, semi: 0.3, bluffRaise: 0.04, bluff3: 0.05, noise: 0.24 },
    normal: { open: 0.4, threeBet: 0.5, valueBet: 0.46, raise: 0.66, shove: 0.76, bluff: 0.26, cbet: 0.5, semi: 0.45, bluffRaise: 0.06, bluff3: 0.08, noise: 0.08 },
    hard: { open: 0.42, threeBet: 0.62, valueBet: 0.4, raise: 0.62, shove: 1, bluff: 0.3, cbet: 0.65, semi: 0.5, bluffRaise: 0.07, bluff3: 0.07, noise: 0.04 },
};
const AGGRESSIVE = new Set(['bet', 'raise', 'all_in']);

function decideBotAction({ view, level = 'normal', history = {}, randomInt = crypto.randomInt }) {
    const legal = view?.legal_actions;
    if (!legal) return null;
    const me = view.players.find(player => player.seat_id === view.viewer_seat_id);
    if (!me || !Array.isArray(me.hole) || me.hole.length !== 2) return legal.can_check ? { type: 'check' } : { type: 'fold' };
    const style = STYLES[level] || STYLES.normal;
    const variant = view.variant || 'holdem';
    const r = () => randomUnit(randomInt);
    const preflop = view.board.length === 0;
    const bigBlind = Number(view.big_blind) || 1;
    const potAfterCall = view.pot_total + legal.call_amount;
    const potOdds = legal.call_amount > 0 ? legal.call_amount / potAfterCall : 0;
    // 筹码意识：跟注要动用的自己筹码比例越大，要求的牌越好（输光就出局，补码要全桌同意）
    const stackBehind = Math.max(1, Number(me.stack) || 0);
    const risk = Math.min(1, legal.call_amount / stackBehind);
    const opponents = view.players.filter(player => player.seat_id !== me.seat_id && !player.folded).length;
    const position = positionFactor(view, me);
    const streetActions = view.actions.filter(action => action.street === (preflop ? 'preflop' : view.street));
    const raisesThisStreet = streetActions.filter(action => AGGRESSIVE.has(action.type)).length;
    const preflopAggressor = [...view.actions].reverse().find(action => action.street === 'preflop' && AGGRESSIVE.has(action.type))?.seat_id;
    const draw = preflop ? 0 : drawBonus(me.hole, view.board, variant);

    // strength：0-1 的出牌强度；callOk：跟注是否划算
    let strength;
    let callBar;
    let bluffScale = 1;
    if (level === 'hard') {
        const knownCards = view.players.filter(player => player.seat_id !== me.seat_id && Array.isArray(player.hole)).flatMap(player => player.hole);
        // 翻牌前多数人会弃牌，按最多两名实际对手估胜率
        const effective = preflop ? Math.min(opponents, 2) : opponents;
        const equity = estimateEquity({ hole: me.hole, board: view.board, opponents: effective, knownCards, randomInt, variant });
        const fair = 1 / (effective + 1);
        // 胜率相对“平均份额”的优势折算成强度：平均水平约 0.35，AA 约 0.95。
        // 翻牌后还留在牌局里的对手牌通常比随机牌好，按随机牌算的胜率偏高，打七五折
        strength = 0.35 + ((equity - fair) / (1 - fair)) * (preflop ? 1 : 0.7) + position * 0.05;
        const profile = opponentProfile(view, me, history);
        // 对手越激进越可以跟得宽；对手越爱弃牌越多诈唬
        const looseness = profile.sample >= 3 ? (profile.aggression - 0.3) * 0.15 : 0;
        bluffScale = 1 + (profile.sample >= 3 ? Math.max(-0.5, (profile.foldRate - 0.4) * 1.5) : 0);
        callBar = equity >= potOdds * (preflop ? 0.6 : 0.85) + risk * 0.3 + (preflop ? 0.12 : 0.02) - looseness ? -1 : 2;
    } else {
        const raw = madeHandStrength(me.hole, view.board, variant);
        strength = raw + position * 0.06 - Math.max(0, opponents - 2) * 0.015 + (r() - 0.5) * style.noise;
        callBar = level === 'easy'
            ? (preflop ? 0.23 : 0.25) + risk * 0.45
            : (preflop ? 0.18 + potOdds * 0.2 : 0.17 + potOdds * 0.35) + risk * 0.4;
    }
    const canCall = strength >= callBar;
    // 少于 12 个大盲：翻牌前只推或弃
    const shortStack = stackBehind + me.bet <= bigBlind * 12;
    // 诈唬只在对手少时才划算
    const bluffFactor = bluffScale * (opponents <= 1 ? 1.2 : opponents === 2 ? 0.8 : 0.4) * (0.7 + position * 0.6);

    const tooCommitting = to => (to - me.bet) / stackBehind >= 0.6 || stackBehind - (to - me.bet) < view.pot_total * 0.5;
    const aggressive = (fraction) => {
        // 一次要压上大半筹码，或者剩下的不到半个底池：强牌直接全下；其他牌先试小一点的尺度，还不行就不硬推
        if (strength >= style.shove || shortStack) {
            if (tooCommitting(sizeTo(legal, view, fraction))) return { type: 'all_in' };
        }
        for (const size of [fraction, 0.33]) {
            const to = sizeTo(legal, view, size);
            if (!tooCommitting(to)) return raiseAction(legal, to);
        }
        return null;
    };
    const passive = () => (legal.can_check ? { type: 'check' } : canCall ? { type: 'call' } : (risk < 0.1 && potOdds < 0.3 && r() < 0.12) ? { type: 'call' } : { type: 'fold' });

    if (preflop) {
        if (shortStack && legal.can_raise) {
            if (strength >= style.open - 0.06 + (raisesThisStreet > 0 ? 0.1 : 0)) return { type: 'all_in' };
            return legal.can_check ? { type: 'check' } : { type: 'fold' };
        }
        if (legal.can_raise) {
            if (raisesThisStreet === 0) {
                // 无人加注：开池加注（后位更宽），否则跛入/过牌
                if (strength >= style.open - position * 0.08 || (r() < style.bluff3 * 1.5 && position > 0.6)) {
                    const decision = aggressive(0.75 + r() * 0.25);
                    if (decision) return decision;
                }
            } else if (raisesThisStreet === 1) {
                // 面对一次加注：3bet 价值牌，偶尔拿同花连张/带 A 的牌诈唬 3bet
                const speculative = me.hole[0][1] === me.hole[1][1] || me.hole.some(card => card[0] === 'A');
                if (strength >= style.threeBet || (speculative && r() < style.bluff3 * (0.6 + position))) {
                    const decision = aggressive(0.9);
                    if (decision) return decision;
                }
            } else if (strength >= style.shove) {
                // 面对 3bet 及以上：只有顶级牌继续加注（通常就是全下）
                return aggressive(1) || { type: 'all_in' };
            }
        }
        return passive();
    }

    // 翻牌后
    if (legal.can_check) {
        if (legal.can_raise) {
            const cbet = preflopAggressor === me.seat_id && raisesThisStreet === 0 && view.board.length === 3;
            if (strength >= style.valueBet && r() < 0.85) {
                const decision = aggressive(strength >= style.raise ? 0.75 : 0.55);
                if (decision) return decision;
            } else if (draw > 0 && r() < style.semi) {
                const decision = aggressive(0.6);
                if (decision) return decision;
            } else if (r() < (cbet ? style.cbet : style.bluff) * bluffFactor) {
                const decision = aggressive(0.5 + r() * 0.25);
                if (decision) return decision;
            }
        }
        return { type: 'check' };
    }
    if (legal.can_raise) {
        if (strength >= style.raise && r() < 0.7) {
            const decision = aggressive(0.8);
            if (decision) return decision;
        } else if (draw > 0 && risk < 0.25 && r() < style.semi * 0.35) {
            const decision = aggressive(0.7);
            if (decision) return decision;
        } else if (risk < 0.15 && r() < style.bluffRaise * bluffFactor) {
            const decision = aggressive(0.7);
            if (decision) return decision;
        }
    }
    return passive();
}

module.exports = {
    BOT_LEVELS,
    decideBotAction,
    estimateEquity,
    madeHandStrength,
    preflopStrength,
};
