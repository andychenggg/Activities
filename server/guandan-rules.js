// 掼蛋局间与进贡纯规则：队伍、名次补全、升级、过 A、进贡/还贡候选、进贡计划与分配。不访问数据库。
const {
    RANK_ACE,
    RANK_BIG_JOKER,
    RANK_SMALL_JOKER,
    cardRank,
    isWild,
    orderValue,
} = require('./guandan-cards');

const SEATS = [0, 1, 2, 3];

function teamOf(seat) {
    return seat % 2;
}

function partnerOf(seat) {
    return (seat + 2) % 4;
}

// 顺时针/逆时针座次距离：从 baseSeat 的下家起算，0 表示紧邻下家
function seatDistanceAfter(seat, baseSeat) {
    return (seat - baseSeat - 1 + 4) % 4;
}

// 某队两人都已出完则一把结束
function isHandOver(finishOrder) {
    const done = new Set(finishOrder);
    return (done.has(0) && done.has(2)) || (done.has(1) && done.has(3));
}

// 补全为 4 人名次：未出完者按剩牌少者在前，相同则从最后出完者的下家起按座位顺序
function completeFinishOrder(finishOrder, cardCounts) {
    const result = finishOrder.slice();
    if (result.length >= 4) return result.slice(0, 4);
    const done = new Set(result);
    const lastFinished = result.length > 0 ? result[result.length - 1] : 3;
    const remaining = SEATS.filter(seat => !done.has(seat));
    remaining.sort((a, b) => {
        const countDiff = (cardCounts[a] || 0) - (cardCounts[b] || 0);
        if (countDiff !== 0) return countDiff;
        return seatDistanceAfter(a, lastFinished) - seatDistanceAfter(b, lastFinished);
    });
    return [...result, ...remaining];
}

// 单把名次 → 胜方、升级幅度与是否双下
function handOutcome(order4) {
    const first = order4[0];
    const winnerTeam = teamOf(first);
    const partnerIndex = order4.indexOf(partnerOf(first));
    if (partnerIndex === 1) return { winnerTeam, upgrade: 3, doubleDown: true };
    if (partnerIndex === 2) return { winnerTeam, upgrade: 2, doubleDown: false };
    return { winnerTeam, upgrade: 1, doubleDown: false };
}

// 应用一把结果到整局级数：A 封顶；本把打 A 且该队拿头游、队友非末游则过 A 获胜
function applyHandResult({ teamLevels, playingTeam }, order4) {
    const { winnerTeam, upgrade } = handOutcome(order4);
    const nextLevels = [teamLevels[0], teamLevels[1]];
    const wonPlayingAce = winnerTeam === playingTeam
        && teamLevels[playingTeam] === RANK_ACE
        && upgrade >= 2;
    if (wonPlayingAce) {
        return {
            teamLevels: nextLevels,
            playingTeam: winnerTeam,
            winnerTeam,
            upgrade,
            gameWinner: winnerTeam,
        };
    }
    nextLevels[winnerTeam] = Math.min(RANK_ACE, nextLevels[winnerTeam] + upgrade);
    return {
        teamLevels: nextLevels,
        playingTeam: winnerTeam,
        winnerTeam,
        upgrade,
        gameWinner: null,
    };
}

// 进贡候选：除红桃级牌外单张最大的那些牌（同大小均可）
function tributeCandidates(hand, level) {
    if (!Array.isArray(hand) || hand.length === 0) return [];
    const nonWild = hand.filter(id => !isWild(id, level));
    const pool = nonWild.length > 0 ? nonWild : hand;
    let maxVal = -1;
    for (let i = 0; i < pool.length; i += 1) {
        const val = orderValue(cardRank(pool[i]), level);
        if (val > maxVal) maxVal = val;
    }
    return pool.filter(id => orderValue(cardRank(id), level) === maxVal);
}

// 还贡候选：自然点数 2-10 且非级牌/非红桃逢人配；无合法牌时按 非王非级牌 → 非王非逢人配 → 非王 → 全手 分级兜底
function returnCandidates(hand, level = null) {
    if (!Array.isArray(hand) || hand.length === 0) return [];
    const hasLevel = Number.isInteger(level) && level >= 2 && level <= RANK_ACE;
    const low = hand.filter(id => {
        const r = cardRank(id);
        return r >= 2 && r <= 10 && (!hasLevel || r !== level);
    });
    if (low.length > 0) return low;
    if (hasLevel) {
        const nonLevelNonJoker = hand.filter(id => {
            const r = cardRank(id);
            return r < RANK_SMALL_JOKER && r !== level;
        });
        if (nonLevelNonJoker.length > 0) return nonLevelNonJoker;
        const nonWildNonJoker = hand.filter(id => cardRank(id) < RANK_SMALL_JOKER && !isWild(id, level));
        if (nonWildNonJoker.length > 0) return nonWildNonJoker;
    }
    const nonJokers = hand.filter(id => cardRank(id) < RANK_SMALL_JOKER);
    return nonJokers.length > 0 ? nonJokers : hand.slice();
}

// 进贡计划：
// - 双下（升 3 级）：输方两人给头游/二游；
// - 单下（升 2 级）：输方末游给头游；
// - 头游与末游同队（升 1 级）：不进贡（payers/receivers 为空），由头游先出；
// - payers 合计两张大王抗贡。
function planTribute(prevOrder4, hands, level) { // eslint-disable-line no-unused-vars
    const { winnerTeam, upgrade, doubleDown } = handOutcome(prevOrder4);
    if (upgrade === 1) {
        return {
            anti: false,
            payers: [],
            receivers: [],
        };
    }
    const losers = prevOrder4.filter(seat => teamOf(seat) !== winnerTeam);
    const payers = doubleDown ? losers.slice() : [losers[losers.length - 1]];
    const receivers = doubleDown ? [prevOrder4[0], prevOrder4[1]] : [prevOrder4[0]];

    let bigJokerCount = 0;
    for (let i = 0; i < payers.length; i += 1) {
        const payerHand = (hands && hands[payers[i]]) || [];
        for (let j = 0; j < payerHand.length; j += 1) {
            if (cardRank(payerHand[j]) === RANK_BIG_JOKER) bigJokerCount += 1;
        }
    }
    return {
        anti: bigJokerCount >= 2,
        payers,
        receivers,
    };
}

// 进贡分配：双下时大的给头游、小的给二游；一样大时从头游下家起按座位顺序先遇到的给头游；给头游进贡者首出
function assignTribute(prevOrder4, payments, level) {
    const first = prevOrder4[0];
    const second = prevOrder4[1];
    if (payments.length === 1) {
        const [p] = payments;
        return {
            transfers: [{ from: p.from, to: first, card: p.card }],
            leaderSeat: p.from,
        };
    }
    const ordered = payments.slice().sort((a, b) => {
        const valDiff = orderValue(cardRank(b.card), level) - orderValue(cardRank(a.card), level);
        if (valDiff !== 0) return valDiff;
        return seatDistanceAfter(a.from, first) - seatDistanceAfter(b.from, first);
    });
    return {
        transfers: [
            { from: ordered[0].from, to: first, card: ordered[0].card },
            { from: ordered[1].from, to: second, card: ordered[1].card },
        ],
        leaderSeat: ordered[0].from,
    };
}

module.exports = {
    SEATS,
    applyHandResult,
    assignTribute,
    completeFinishOrder,
    handOutcome,
    isHandOver,
    partnerOf,
    planTribute,
    returnCandidates,
    seatDistanceAfter,
    teamOf,
    tributeCandidates,
};
