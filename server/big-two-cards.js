// 锄大D牌型纯函数：编码、洗牌、牌型识别、比较与合法出牌枚举。不访问数据库。
// 牌号 0-51：id = (点数 - 3) * 4 + 花色；点数 3..13 为 3..K，14 为 A，15 为 2；
// 花色 0..3 依次为 ♦ ♣ ♥ ♠（从小到大）。因此单张大小就是牌号大小，方块 3 是 0 号。
const crypto = require('crypto');

const DECK_SIZE = 52;
const RANK_ACE = 14;
const RANK_TWO = 15;
const DIAMOND_THREE = 0;
const SUITS = ['♦', '♣', '♥', '♠'];
const RANK_LABELS = {
    3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
    11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2',
};

// 五张牌型从小到大
const FIVE_CATEGORY = { straight: 1, flush: 2, full_house: 3, four_of_a_kind: 4, straight_flush: 5 };
const TYPE_LABELS = {
    single: '单张',
    pair: '对子',
    triple: '三条',
    straight: '顺子',
    flush: '同花',
    full_house: '葫芦',
    four_of_a_kind: '金刚',
    straight_flush: '同花顺',
};

// 顺子从小到大：34567 … 10JQKA，然后 A2345、23456；JQKA2 等绕圈不算。
// top 为“顶张”点数：同一顺序的两手顺子比顶张花色。
const SEQUENCES = [
    ...[3, 4, 5, 6, 7, 8, 9, 10].map(start => ({ ranks: [0, 1, 2, 3, 4].map(offset => start + offset), top: start + 4 })),
    { ranks: [14, 15, 3, 4, 5], top: RANK_TWO },
    { ranks: [15, 3, 4, 5, 6], top: RANK_TWO },
];

function cardRank(id) {
    return Math.floor(id / 4) + 3;
}

function cardSuit(id) {
    return id % 4;
}

function cardId(rank, suit) {
    return (rank - 3) * 4 + suit;
}

function isValidCardId(id) {
    return Number.isInteger(id) && id >= 0 && id < DECK_SIZE;
}

function cardLabel(id) {
    return `${SUITS[cardSuit(id)]}${RANK_LABELS[cardRank(id)]}`;
}

function rankLabel(rank) {
    return RANK_LABELS[rank] || '?';
}

function createDeck() {
    return Array.from({ length: DECK_SIZE }, (_, index) => index);
}

function defaultRandomInt(maxExclusive) {
    return crypto.randomInt(maxExclusive);
}

function shuffle(cards, randomInt = defaultRandomInt) {
    const result = cards.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
        const swap = randomInt(index + 1);
        [result[index], result[swap]] = [result[swap], result[index]];
    }
    return result;
}

// 从大到小排序（手牌展示顺序）
function sortCards(cards) {
    return cards.slice().sort((a, b) => b - a);
}

function deal(randomInt = defaultRandomInt) {
    const deck = shuffle(createDeck(), randomInt);
    return [0, 1, 2, 3].map(seat => sortCards(deck.slice(seat * 13, seat * 13 + 13)));
}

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
        const rank = cardRank(card);
        if (!groups.has(rank)) groups.set(rank, []);
        groups.get(rank).push(card);
    });
    return groups;
}

function sequenceIndex(cards) {
    const ranks = new Set(cards.map(cardRank));
    if (ranks.size !== 5) return -1;
    return SEQUENCES.findIndex(sequence => sequence.ranks.every(rank => ranks.has(rank)));
}

function sequenceLabel(index) {
    const { ranks } = SEQUENCES[index];
    return `${rankLabel(ranks[0])}-${rankLabel(ranks[4])}`;
}

function makeCombo(type, cards, value, label) {
    return {
        type,
        size: cards.length,
        category: FIVE_CATEGORY[type] || 0,
        value,
        label,
        cards: sortCards(cards),
    };
}

// 识别一手牌；不是合法牌型返回 null。锄大D每组牌最多只有一种解释。
function identify(cardIds) {
    const cards = Array.isArray(cardIds) ? cardIds.slice() : [];
    if (!cards.length || !cards.every(isValidCardId) || new Set(cards).size !== cards.length) return null;
    const groups = rankGroups(cards);
    const counts = [...groups.values()].map(list => list.length).sort((a, b) => b - a);

    if (cards.length === 1) {
        return makeCombo('single', cards, [cards[0]], `单张 ${cardLabel(cards[0])}`);
    }
    if (cards.length === 2 && counts[0] === 2) {
        const rank = cardRank(cards[0]);
        return makeCombo('pair', cards, [rank, Math.max(...cards.map(cardSuit))], `对 ${rankLabel(rank)}`);
    }
    if (cards.length === 3 && counts[0] === 3) {
        const rank = cardRank(cards[0]);
        return makeCombo('triple', cards, [rank], `三条 ${rankLabel(rank)}`);
    }
    if (cards.length !== 5) return null;

    const flush = new Set(cards.map(cardSuit)).size === 1;
    const sequence = sequenceIndex(cards);
    if (sequence >= 0) {
        const topCard = cards.find(card => cardRank(card) === SEQUENCES[sequence].top);
        if (flush) {
            return makeCombo('straight_flush', cards, [sequence, cardSuit(topCard)], `同花顺 ${SUITS[cardSuit(topCard)]}${sequenceLabel(sequence)}`);
        }
        return makeCombo('straight', cards, [sequence, cardSuit(topCard)], `顺子 ${sequenceLabel(sequence)}`);
    }
    if (counts[0] === 4) {
        const rank = [...groups.entries()].find(([, list]) => list.length === 4)[0];
        return makeCombo('four_of_a_kind', cards, [rank], `金刚 ${rankLabel(rank)}`);
    }
    if (counts[0] === 3 && counts[1] === 2) {
        const rank = [...groups.entries()].find(([, list]) => list.length === 3)[0];
        return makeCombo('full_house', cards, [rank], `葫芦 ${rankLabel(rank)}`);
    }
    if (flush) {
        const ranks = cards.map(cardRank).sort((a, b) => b - a);
        return makeCombo('flush', cards, [...ranks, cardSuit(cards[0])], `同花 ${SUITS[cardSuit(cards[0])]}${rankLabel(ranks[0])}`);
    }
    return null;
}

// play 能否压过 lead：张数必须相同；五张先比牌型再比大小。
function beats(play, lead) {
    if (!play || !lead || play.size !== lead.size) return false;
    if (play.size === 5 && play.category !== lead.category) return play.category > lead.category;
    return compareArrays(play.value, lead.value) > 0;
}

// 同张数比较（排序用）：负数表示 a 更小
function compareCombos(a, b) {
    if (a.size !== b.size) return a.size - b.size;
    if (a.size === 5 && a.category !== b.category) return a.category - b.category;
    return compareArrays(a.value, b.value);
}

// 校验一次出牌：返回 { combo } 或 { error }。requiredCard 为首把首手必须包含的牌。
function resolvePlay(cardIds, lead = null, requiredCard = null) {
    const combo = identify(cardIds);
    if (!combo) return { error: '这几张牌不是合法牌型：只能出单张、对子、三条或五张（顺子、同花、葫芦、金刚、同花顺）' };
    if (requiredCard !== null && requiredCard !== undefined && !cardIds.includes(requiredCard)) {
        return { error: `第一手必须包含${cardLabel(requiredCard)}` };
    }
    if (lead) {
        if (combo.size !== lead.size) return { error: `上家出的是 ${lead.size} 张，要出同样张数的牌` };
        if (!beats(combo, lead)) return { error: `${combo.label}压不过${lead.label}` };
    }
    return { combo };
}

function combinations(items, size, visit) {
    const chosen = [];
    const walk = (start) => {
        if (chosen.length === size) { visit(chosen.slice()); return; }
        for (let index = start; index <= items.length - (size - chosen.length); index += 1) {
            chosen.push(items[index]);
            walk(index + 1);
            chosen.pop();
        }
    };
    walk(0);
}

// 枚举手里所有合法出法（可选：只要能压过 lead 的、必须包含某张牌的）。返回 [{ cards, combo }]，从小到大。
function generatePlays(hand, lead = null, requiredCard = null) {
    const cards = sortCards(hand).reverse();
    const sizes = lead ? [lead.size] : [1, 2, 3, 5];
    const plays = [];
    const consider = (list) => {
        if (requiredCard !== null && requiredCard !== undefined && !list.includes(requiredCard)) return;
        const combo = identify(list);
        if (!combo) return;
        if (lead && !beats(combo, lead)) return;
        plays.push({ cards: combo.cards, combo });
    };
    const groups = rankGroups(cards);
    sizes.forEach(size => {
        if (size === 1) cards.forEach(card => consider([card]));
        if (size === 2 || size === 3) {
            groups.forEach(list => { if (list.length >= size) combinations(list, size, consider); });
        }
        if (size === 5 && cards.length >= 5) combinations(cards, 5, consider);
    });
    return plays.sort((a, b) => compareCombos(a.combo, b.combo));
}

// 一组牌里每种张数“最强的一手”，用于记牌判断外面有没有人要得起。返回 { 1, 2, 3, 5 } → combo|null。
function strongestBySize(cards) {
    const result = { 1: null, 2: null, 3: null, 5: null };
    if (!cards.length) return result;
    result[1] = identify([Math.max(...cards)]);
    const groups = rankGroups(cards);
    const ranksDesc = [...groups.keys()].sort((a, b) => b - a);
    const pairRank = ranksDesc.find(rank => groups.get(rank).length >= 2);
    if (pairRank !== undefined) result[2] = identify(sortCards(groups.get(pairRank)).slice(0, 2));
    const tripleRank = ranksDesc.find(rank => groups.get(rank).length >= 3);
    if (tripleRank !== undefined) result[3] = identify(sortCards(groups.get(tripleRank)).slice(0, 3));

    const five = [];
    const has = new Set(cards);
    // 同花顺 / 顺子：每个顺序取顶张最大花色
    SEQUENCES.forEach(sequence => {
        for (let suit = 3; suit >= 0; suit -= 1) {
            const list = sequence.ranks.map(rank => cardId(rank, suit));
            if (list.every(card => has.has(card))) { five.push(identify(list)); break; }
        }
        if (sequence.ranks.every(rank => groups.has(rank))) {
            const list = sequence.ranks.map(rank => (rank === sequence.top ? Math.max(...groups.get(rank)) : groups.get(rank)[0]));
            five.push(identify(list));
        }
    });
    const filler = (exclude, count) => cards.filter(card => !exclude.has(cardRank(card))).slice(0, count);
    const quadRank = ranksDesc.find(rank => groups.get(rank).length === 4);
    if (quadRank !== undefined) {
        const kicker = filler(new Set([quadRank]), 1);
        if (kicker.length === 1) five.push(identify([...groups.get(quadRank), ...kicker]));
    }
    if (tripleRank !== undefined) {
        const pair = ranksDesc.find(rank => rank !== tripleRank && groups.get(rank).length >= 2);
        if (pair !== undefined) five.push(identify([...groups.get(tripleRank).slice(0, 3), ...groups.get(pair).slice(0, 2)]));
    }
    for (let suit = 0; suit < 4; suit += 1) {
        const suited = sortCards(cards.filter(card => cardSuit(card) === suit));
        if (suited.length >= 5) five.push(identify(suited.slice(0, 5)));
    }
    result[5] = five.filter(Boolean).sort(compareCombos).at(-1) || null;
    return result;
}

module.exports = {
    DIAMOND_THREE,
    FIVE_CATEGORY,
    RANK_ACE,
    RANK_LABELS,
    RANK_TWO,
    SEQUENCES,
    SUITS,
    TYPE_LABELS,
    beats,
    cardId,
    cardLabel,
    cardRank,
    cardSuit,
    compareCombos,
    createDeck,
    deal,
    generatePlays,
    identify,
    isValidCardId,
    rankLabel,
    resolvePlay,
    shuffle,
    sortCards,
    strongestBySize,
};
