// 锄大D牌型识别与前端出牌预校验（用于“划牌自动提牌”和提牌实时检验）。
// 逻辑与 server/big-two-cards.js 一致，服务端仍保留最终权威校验。
// server/test/big-two-combos-parity.test.js 锁定两边一致。
// 牌编号 id = (点数 - 3) * 4 + 花色，花色 0-3 为 ♦♣♥♠；点数 3..15（14 = A，15 = 2）。

const RANK_TWO = 15;
const SUITS = ["♦", "♣", "♥", "♠"];
const RANK_LABELS = {
    3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "10",
    11: "J", 12: "Q", 13: "K", 14: "A", 15: "2",
};
const FIVE_CATEGORY = { straight: 1, flush: 2, full_house: 3, four_of_a_kind: 4, straight_flush: 5 };
const SEQUENCES = [
    ...[3, 4, 5, 6, 7, 8, 9, 10].map(start => ({ ranks: [0, 1, 2, 3, 4].map(offset => start + offset), top: start + 4 })),
    { ranks: [14, 15, 3, 4, 5], top: RANK_TWO },
    { ranks: [15, 3, 4, 5, 6], top: RANK_TWO },
];

const rankOf = id => Math.floor(id / 4) + 3;
const suitOf = id => id % 4;
const isValid = id => Number.isInteger(id) && id >= 0 && id < 52;
const desc = cards => cards.slice().sort((a, b) => b - a);
const rankLabel = rank => RANK_LABELS[rank] || "?";
const cardLabel = id => `${SUITS[suitOf(id)]}${rankLabel(rankOf(id))}`;
const sequenceLabel = index => {
    const { ranks } = SEQUENCES[index];
    return `${rankLabel(ranks[0])}-${rankLabel(ranks[4])}`;
};

function compareArrays(a, b) {
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
        const diff = (a[index] ?? -1) - (b[index] ?? -1);
        if (diff !== 0) return diff;
    }
    return 0;
}

function rankGroups(cards) {
    const groups = new Map();
    cards.forEach(card => {
        const rank = rankOf(card);
        if (!groups.has(rank)) groups.set(rank, []);
        groups.get(rank).push(card);
    });
    return groups;
}

const combo = (type, cards, value, label) => ({ type, size: cards.length, category: FIVE_CATEGORY[type] || 0, value, label, cards: desc(cards) });

// 识别一手牌，不是合法牌型返回 null
export function identify(cardIds) {
    const cards = Array.isArray(cardIds) ? cardIds.slice() : [];
    if (!cards.length || !cards.every(isValid) || new Set(cards).size !== cards.length) return null;
    const groups = rankGroups(cards);
    const counts = [...groups.values()].map(list => list.length).sort((a, b) => b - a);
    if (cards.length === 1) return combo("single", cards, [cards[0]], `单张 ${cardLabel(cards[0])}`);
    if (cards.length === 2 && counts[0] === 2) {
        const rank = rankOf(cards[0]);
        return combo("pair", cards, [rank, Math.max(...cards.map(suitOf))], `对 ${rankLabel(rank)}`);
    }
    if (cards.length === 3 && counts[0] === 3) {
        const rank = rankOf(cards[0]);
        return combo("triple", cards, [rank], `三条 ${rankLabel(rank)}`);
    }
    if (cards.length !== 5) return null;
    const flush = new Set(cards.map(suitOf)).size === 1;
    const ranks = new Set(cards.map(rankOf));
    const sequence = ranks.size === 5 ? SEQUENCES.findIndex(item => item.ranks.every(rank => ranks.has(rank))) : -1;
    if (sequence >= 0) {
        const topCard = cards.find(card => rankOf(card) === SEQUENCES[sequence].top);
        const label = flush
            ? `同花顺 ${SUITS[suitOf(topCard)]}${sequenceLabel(sequence)}`
            : `顺子 ${sequenceLabel(sequence)}`;
        return combo(flush ? "straight_flush" : "straight", cards, [sequence, suitOf(topCard)], label);
    }
    if (counts[0] === 4) {
        const rank = [...groups.entries()].find(([, list]) => list.length === 4)[0];
        return combo("four_of_a_kind", cards, [rank], `金刚 ${rankLabel(rank)}`);
    }
    if (counts[0] === 3 && counts[1] === 2) {
        const rank = [...groups.entries()].find(([, list]) => list.length === 3)[0];
        return combo("full_house", cards, [rank], `葫芦 ${rankLabel(rank)}`);
    }
    if (flush) {
        const sortedRanks = cards.map(rankOf).sort((a, b) => b - a);
        return combo("flush", cards, [...sortedRanks, suitOf(cards[0])], `同花 ${SUITS[suitOf(cards[0])]}${rankLabel(sortedRanks[0])}`);
    }
    return null;
}

export function beats(play, lead) {
    if (!play || !lead || play.size !== lead.size) return false;
    if (play.size === 5 && play.category !== lead.category) return play.category > lead.category;
    return compareArrays(play.value, lead.value) > 0;
}

// 校验一手出牌：返回 { combo } 或 { error }（文案与 server/big-two-cards.js 保持一致）。
export function resolvePlay(cardIds, lead = null, requiredCard = null) {
    const found = identify(cardIds);
    if (!found) return { error: "这几张牌不是合法牌型：只能出单张、对子、三条或五张（顺子、同花、葫芦、金刚、同花顺）" };
    if (requiredCard !== null && requiredCard !== undefined && !cardIds.includes(requiredCard)) {
        return { error: `第一手必须包含${cardLabel(requiredCard)}` };
    }
    if (lead) {
        if (found.size !== lead.size) return { error: `上家出的是 ${lead.size} 张，要出同样张数的牌` };
        if (!beats(found, lead)) return { error: `${found.label}压不过${lead.label}` };
    }
    return { combo: found };
}

export function compareCombos(a, b) {
    if (a.size !== b.size) return a.size - b.size;
    if (a.size === 5 && a.category !== b.category) return a.category - b.category;
    return compareArrays(a.value, b.value);
}

function combinations(items, size, visit) {
    const chosen = [];
    const walk = start => {
        if (chosen.length === size) { visit(chosen.slice()); return; }
        for (let index = start; index <= items.length - (size - chosen.length); index += 1) {
            chosen.push(items[index]);
            walk(index + 1);
            chosen.pop();
        }
    };
    walk(0);
}

// 枚举一组牌里所有合法出法（可限定要压过 lead、必须带某张牌），从小到大
export function generatePlays(hand, lead = null, requiredCard = null) {
    const cards = desc(hand).reverse();
    const sizes = lead ? [lead.size] : [1, 2, 3, 5];
    const plays = [];
    const consider = list => {
        if (requiredCard !== null && requiredCard !== undefined && !list.includes(requiredCard)) return;
        const found = identify(list);
        if (!found || (lead && !beats(found, lead))) return;
        plays.push({ cards: found.cards, combo: found });
    };
    const groups = rankGroups(cards);
    sizes.forEach(size => {
        if (size === 1) cards.forEach(card => consider([card]));
        if (size === 2 || size === 3) groups.forEach(list => { if (list.length >= size) combinations(list, size, consider); });
        if (size === 5 && cards.length >= 5) combinations(cards, 5, consider);
    });
    return plays.sort((a, b) => compareCombos(a.combo, b.combo));
}

// 划牌后自动提牌：
// - 划过的牌本身就是一手能出的牌：整手选中；
// - 跟牌：从划过的牌里挑能压过上家的最小一手；
// - 首出：挑张数最多的牌型（五张 > 三条 > 对子），同张数里选最小的一手，把大牌留着；
// - 凑不出能出的牌（首出时凑不出两张以上的牌型、跟牌时压不过）：返回空数组，由界面提示。
export function smartPick(swiped, { lead = null, requiredCard = null } = {}) {
    if (swiped.length < 2) return swiped.slice();
    const hasRequired = list => requiredCard === null || requiredCard === undefined || list.includes(requiredCard);
    const whole = identify(swiped);
    if (whole && (!lead || beats(whole, lead)) && hasRequired(swiped)) return swiped.slice();
    const plays = generatePlays(swiped, lead, requiredCard);
    if (lead) return plays.length ? plays[0].cards : [];
    const biggest = Math.max(0, ...plays.map(play => play.cards.length));
    if (biggest < 2) return [];
    return plays.find(play => play.cards.length === biggest).cards;
}
