// 掼蛋牌型纯函数：编码、洗牌发牌、级牌与逢人配、牌型识别、比较与合法出牌枚举。不访问数据库。
// 牌号 0-107：两副牌，deck = id < 54 ? 0 : 1，local = id % 54；
// local 0-51：点数 rank = Math.floor(local / 4) + 2（2..14，14 为 A），花色 suit = local % 4（0 ♦ 1 ♣ 2 ♥ 3 ♠）；
// local 52 为小王（rank 16），53 为大王（rank 17），王的花色为 null。
// level 为本把级数 2..14；红桃级牌（suit === 2 && rank === level）是逢人配（万能牌）。
const crypto = require('crypto');

const SINGLE_DECK_SIZE = 54;
const DECK_SIZE = 108;
const HAND_SIZE = 27;
const SUIT_HEART = 2;
const RANK_ACE = 14;
const RANK_LEVEL_ORDER = 15;
const RANK_SMALL_JOKER = 16;
const RANK_BIG_JOKER = 17;

const SUITS = ['♦', '♣', '♥', '♠'];
const RANK_LABELS = {
    2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
    11: 'J', 12: 'Q', 13: 'K', 14: 'A', 16: '小王', 17: '大王',
};
const NATURAL_RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

const TYPE_ORDER = {
    single: 1,
    pair: 2,
    triple: 3,
    full_house: 4,
    straight: 5,
    pair_straight: 6,
    triple_straight: 7,
    bomb: 8,
    straight_flush: 9,
    joker_bomb: 10,
};

const TYPE_LABELS = {
    single: '单张',
    pair: '对子',
    triple: '三条',
    full_house: '三带二',
    straight: '顺子',
    pair_straight: '三连对',
    triple_straight: '钢板',
    bomb: '炸弹',
    straight_flush: '同花顺',
    joker_bomb: '天王炸',
};

// 顺子（5 张）：A2345 (顶 5) .. 10JQKA (顶 14)
const STRAIGHT_SEQUENCES = [
    { ranks: [14, 2, 3, 4, 5], top: 5 },
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map(start => ({
        ranks: [start, start + 1, start + 2, start + 3, start + 4],
        top: start + 4,
    })),
];

// 三连对（6 张，3 个连续对子）：AA2233 (顶 3) .. QQKKAA (顶 14)
const PAIR_STRAIGHT_SEQUENCES = [
    { ranks: [14, 2, 3], top: 3 },
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(start => ({
        ranks: [start, start + 1, start + 2],
        top: start + 2,
    })),
];

// 二连三 / 钢板（6 张，2 个连续三条）：AAA222 (顶 2) .. KKKAAA (顶 14)
const TRIPLE_STRAIGHT_SEQUENCES = [
    { ranks: [14, 2], top: 2 },
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(start => ({
        ranks: [start, start + 1],
        top: start + 1,
    })),
];

function isValidCardId(id) {
    return Number.isInteger(id) && id >= 0 && id < DECK_SIZE;
}

function cardId(rank, suit, deck = 0) {
    const base = deck * SINGLE_DECK_SIZE;
    if (rank === RANK_SMALL_JOKER) return base + 52;
    if (rank === RANK_BIG_JOKER) return base + 53;
    return base + (rank - 2) * 4 + suit;
}

function cardRank(id) {
    const local = id % SINGLE_DECK_SIZE;
    if (local === 52) return RANK_SMALL_JOKER;
    if (local === 53) return RANK_BIG_JOKER;
    return Math.floor(local / 4) + 2;
}

function cardSuit(id) {
    const local = id % SINGLE_DECK_SIZE;
    if (local >= 52) return null;
    return local % 4;
}

function rankLabel(rank) {
    return RANK_LABELS[rank] || '?';
}

function orderRankLabel(orderVal, level) {
    if (orderVal === RANK_LEVEL_ORDER) return rankLabel(level);
    return rankLabel(orderVal);
}

function cardLabel(id) {
    const rank = cardRank(id);
    if (rank === RANK_SMALL_JOKER) return '小王';
    if (rank === RANK_BIG_JOKER) return '大王';
    return `${SUITS[cardSuit(id)]}${rankLabel(rank)}`;
}

function isWild(id, level) {
    return isValidCardId(id) && cardSuit(id) === SUIT_HEART && cardRank(id) === level;
}

function orderValue(rank, level) {
    if (rank === RANK_SMALL_JOKER || rank === RANK_BIG_JOKER) return rank;
    if (rank === level) return RANK_LEVEL_ORDER;
    return rank;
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

// 从大到小排序（手牌展示顺序）：大王 > 小王 > 级牌(红桃逢人配在前) > A > K > … > 2
function sortCards(cards, level = 2) {
    return cards.slice().sort((a, b) => {
        const valDiff = orderValue(cardRank(b), level) - orderValue(cardRank(a), level);
        if (valDiff !== 0) return valDiff;
        const wildDiff = (isWild(b, level) ? 1 : 0) - (isWild(a, level) ? 1 : 0);
        if (wildDiff !== 0) return wildDiff;
        const suitDiff = (cardSuit(b) ?? -1) - (cardSuit(a) ?? -1);
        if (suitDiff !== 0) return suitDiff;
        return b - a;
    });
}

function deal(randomInt = defaultRandomInt) {
    const deck = shuffle(createDeck(), randomInt);
    return [0, 1, 2, 3].map(seat => deck.slice(seat * HAND_SIZE, (seat + 1) * HAND_SIZE));
}

// 炸弹层级：非炸弹 0；4 炸 1；5 炸 2；同花顺 3；6..10 炸 4..8；天王炸 9
function bombTier(combo) {
    if (!combo) return 0;
    if (combo.type === 'joker_bomb') return 9;
    if (combo.type === 'straight_flush') return 3;
    if (combo.type === 'bomb') return combo.size <= 5 ? combo.size - 3 : combo.size - 2;
    return 0;
}

function beats(play, lead) {
    if (!play || !lead) return false;
    const playTier = bombTier(play);
    const leadTier = bombTier(lead);
    if (playTier > 0 || leadTier > 0) {
        if (playTier !== leadTier) return playTier > leadTier;
        return play.rank > lead.rank;
    }
    return play.type === lead.type && play.size === lead.size && play.rank > lead.rank;
}

// 升序比较（非炸弹在前，炸弹按威力递增；同类型按 rank 递增）
function compareCombos(a, b) {
    const tierDiff = bombTier(a) - bombTier(b);
    if (tierDiff !== 0) return tierDiff;
    if (a.type !== b.type) return (TYPE_ORDER[a.type] || 0) - (TYPE_ORDER[b.type] || 0);
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.size !== b.size) return a.size - b.size;
    return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0);
}

function sequenceRangeText(ranks) {
    return `${rankLabel(ranks[0])}-${rankLabel(ranks[ranks.length - 1])}`;
}

function makeCombo(type, cards, rank, level, seqRanks = null) {
    const size = cards.length;
    const sorted = sortCards(cards, level);
    let key;
    let label;
    switch (type) {
        case 'single':
            key = `single:${rank}`;
            label = `单张 ${cardLabel(sorted[0])}`;
            break;
        case 'pair':
            key = `pair:${rank}`;
            label = `对 ${orderRankLabel(rank, level)}`;
            break;
        case 'triple':
            key = `triple:${rank}`;
            label = `三条 ${orderRankLabel(rank, level)}`;
            break;
        case 'full_house':
            key = `full_house:${rank}`;
            label = `三带二 ${orderRankLabel(rank, level)}`;
            break;
        case 'straight':
            key = `straight:${rank}`;
            label = `顺子 ${sequenceRangeText(seqRanks)}`;
            break;
        case 'pair_straight':
            key = `pair_straight:${rank}`;
            label = `三连对 ${sequenceRangeText(seqRanks)}`;
            break;
        case 'triple_straight':
            key = `triple_straight:${rank}`;
            label = `钢板 ${sequenceRangeText(seqRanks)}`;
            break;
        case 'bomb':
            key = `bomb:${size}:${rank}`;
            label = `${size}张炸 ${orderRankLabel(rank, level)}`;
            break;
        case 'straight_flush':
            key = `straight_flush:${rank}`;
            label = `同花顺 ${sequenceRangeText(seqRanks)}`;
            break;
        case 'joker_bomb':
            key = 'joker_bomb';
            label = '天王炸';
            break;
        default:
            throw new Error(`Unknown combo type: ${type}`);
    }
    return { type, size, rank, key, label, cards: sorted };
}

function countByRank(cards) {
    const counts = new Map();
    for (let i = 0; i < cards.length; i += 1) {
        const r = cardRank(cards[i]);
        counts.set(r, (counts.get(r) || 0) + 1);
    }
    return counts;
}

// 枚举一手牌的所有合法解释（含逢人配），按 compareCombos 从小到大排列。
function interpretations(cardIds, level) {
    if (!Array.isArray(cardIds) || cardIds.length === 0 || cardIds.length > 10) return [];
    const len = cardIds.length;
    const seen = new Set();
    const wilds = [];
    const naturals = [];
    let hasJoker = false;

    for (let i = 0; i < len; i += 1) {
        const id = cardIds[i];
        if (!isValidCardId(id) || seen.has(id)) return [];
        seen.add(id);
        if (isWild(id, level)) {
            wilds.push(id);
        } else {
            naturals.push(id);
            if (cardRank(id) >= RANK_SMALL_JOKER) hasJoker = true;
        }
    }

    const wCount = wilds.length;
    const byKey = new Map();
    const add = (combo) => {
        if (!byKey.has(combo.key)) byKey.set(combo.key, combo);
    };

    if (len === 1) {
        add(makeCombo('single', cardIds, orderValue(cardRank(cardIds[0]), level), level));
        return [...byKey.values()];
    }

    if (len === 2) {
        if (wCount === 2) {
            // 两张逢人配单独成组，按普通级牌对子算
            add(makeCombo('pair', cardIds, RANK_LEVEL_ORDER, level));
        } else if (wCount === 1) {
            if (!hasJoker) {
                add(makeCombo('pair', cardIds, orderValue(cardRank(naturals[0]), level), level));
            }
        } else if (cardRank(naturals[0]) === cardRank(naturals[1])) {
            add(makeCombo('pair', cardIds, orderValue(cardRank(naturals[0]), level), level));
        }
        return [...byKey.values()];
    }

    if (len === 3) {
        if (!hasJoker && naturals.length >= 1) {
            const r0 = cardRank(naturals[0]);
            if (naturals.every(id => cardRank(id) === r0)) {
                add(makeCombo('triple', cardIds, orderValue(r0, level), level));
            }
        }
        return [...byKey.values()];
    }

    const counts = countByRank(naturals);

    if (len === 4) {
        if (wCount === 0 && counts.get(RANK_SMALL_JOKER) === 2 && counts.get(RANK_BIG_JOKER) === 2) {
            add(makeCombo('joker_bomb', cardIds, RANK_BIG_JOKER, level));
        }
        if (!hasJoker && counts.size === 1) {
            const [r] = counts.keys();
            add(makeCombo('bomb', cardIds, orderValue(r, level), level));
        }
        return [...byKey.values()].sort(compareCombos);
    }

    if (len === 5) {
        // 5 张炸
        if (!hasJoker && counts.size === 1) {
            const [r] = counts.keys();
            add(makeCombo('bomb', cardIds, orderValue(r, level), level));
        }

        // 三带二
        if (counts.size === 1) {
            const [[r, c]] = counts.entries();
            // 3 张自然非王 + 2 张逢人配（逢人配作一对其他非王点数）
            if (r < RANK_SMALL_JOKER && c === 3 && wCount === 2) {
                add(makeCombo('full_house', cardIds, orderValue(r, level), level));
            }
        } else if (counts.size === 2) {
            const entries = [...counts.entries()];
            const tryFullHouse = (tRank, tCount, pRank, pCount) => {
                if (tRank >= RANK_SMALL_JOKER) return;
                if (tCount > 3 || pCount > 2) return;
                // 逢人配不能当王
                if (pRank >= RANK_SMALL_JOKER && pCount !== 2) return;
                if ((3 - tCount) + (2 - pCount) === wCount) {
                    add(makeCombo('full_house', cardIds, orderValue(tRank, level), level));
                }
            };
            tryFullHouse(entries[0][0], entries[0][1], entries[1][0], entries[1][1]);
            tryFullHouse(entries[1][0], entries[1][1], entries[0][0], entries[0][1]);
        }

        // 顺子与同花顺
        if (!hasJoker && counts.size === naturals.length) {
            const suits = new Set(naturals.map(cardSuit));
            const allSameSuit = suits.size <= 1;
            for (let i = 0; i < STRAIGHT_SEQUENCES.length; i += 1) {
                const seq = STRAIGHT_SEQUENCES[i];
                let ok = true;
                for (const r of counts.keys()) {
                    if (!seq.ranks.includes(r)) { ok = false; break; }
                }
                if (!ok) continue;
                if (allSameSuit) {
                    add(makeCombo('straight_flush', cardIds, seq.top, level, seq.ranks));
                }
                if (!allSameSuit || wCount > 0) {
                    add(makeCombo('straight', cardIds, seq.top, level, seq.ranks));
                }
            }
        }

        return [...byKey.values()].sort(compareCombos);
    }

    if (len === 6) {
        if (!hasJoker) {
            // 6 张炸
            if (counts.size === 1) {
                const [r] = counts.keys();
                add(makeCombo('bomb', cardIds, orderValue(r, level), level));
            }

            // 三连对
            let maxCount = 0;
            for (const c of counts.values()) {
                if (c > maxCount) maxCount = c;
            }
            if (maxCount <= 2) {
                for (let i = 0; i < PAIR_STRAIGHT_SEQUENCES.length; i += 1) {
                    const seq = PAIR_STRAIGHT_SEQUENCES[i];
                    let ok = true;
                    for (const r of counts.keys()) {
                        if (!seq.ranks.includes(r)) { ok = false; break; }
                    }
                    if (ok) add(makeCombo('pair_straight', cardIds, seq.top, level, seq.ranks));
                }
            }

            // 二连三 / 钢板
            if (maxCount <= 3) {
                for (let i = 0; i < TRIPLE_STRAIGHT_SEQUENCES.length; i += 1) {
                    const seq = TRIPLE_STRAIGHT_SEQUENCES[i];
                    let ok = true;
                    for (const r of counts.keys()) {
                        if (!seq.ranks.includes(r)) { ok = false; break; }
                    }
                    if (ok) add(makeCombo('triple_straight', cardIds, seq.top, level, seq.ranks));
                }
            }
        }
        return [...byKey.values()].sort(compareCombos);
    }

    // 7-10 张：只能是炸弹
    if (!hasJoker && counts.size === 1) {
        const [r] = counts.keys();
        add(makeCombo('bomb', cardIds, orderValue(r, level), level));
    }
    return [...byKey.values()].sort(compareCombos);
}

// 识别一手牌：返回最大解释；不成牌型返回 null。
function identify(cardIds, level) {
    const list = interpretations(cardIds, level);
    return list.length ? list[list.length - 1] : null;
}

// 校验出牌：返回 { combo } 或 { error }。
function resolvePlay(cardIds, level, lead = null, chosenKey = null) {
    const list = interpretations(cardIds, level);
    if (!list.length) return { error: '这几张牌不是合法牌型' };

    if (chosenKey !== null && chosenKey !== undefined) {
        const matched = list.find(item => item.key === chosenKey);
        if (!matched) return { error: '指定的牌型解释无效' };
        if (lead && !beats(matched, lead)) return { error: `${matched.label}压不过${lead.label}` };
        return { combo: matched };
    }

    if (!lead) return { combo: list[list.length - 1] };

    const beating = list.filter(item => beats(item, lead));
    if (!beating.length) {
        return { error: `${list[list.length - 1].label}压不过${lead.label}` };
    }
    return { combo: beating[beating.length - 1] };
}

// 按牌型直接构造手牌中的全部合法出法：按 combo.key 去重（同 key 优先少用逢人配），从小到大。
function generatePlays(hand, level, lead = null) {
    if (!Array.isArray(hand) || hand.length === 0) return [];

    const wilds = [];
    const byRank = new Map();
    const bySuitRank = [new Map(), new Map(), new Map(), new Map()];

    for (let i = 0; i < hand.length; i += 1) {
        const id = hand[i];
        if (!isValidCardId(id)) continue;
        if (isWild(id, level)) {
            wilds.push(id);
            continue;
        }
        const r = cardRank(id);
        if (!byRank.has(r)) byRank.set(r, []);
        byRank.get(r).push(id);
        const s = cardSuit(id);
        if (s !== null) {
            if (!bySuitRank[s].has(r)) bySuitRank[s].set(r, []);
            bySuitRank[s].get(r).push(id);
        }
    }

    const wTotal = wilds.length;
    const smallJokers = byRank.get(RANK_SMALL_JOKER) || [];
    const bigJokers = byRank.get(RANK_BIG_JOKER) || [];
    const leadTier = lead ? bombTier(lead) : 0;

    const bestByKey = new Map();
    const record = (cards, combo, wildUsed) => {
        if (lead && !beats(combo, lead)) return;
        const existing = bestByKey.get(combo.key);
        if (!existing || wildUsed < existing.wildUsed) {
            bestByKey.set(combo.key, { cards: combo.cards, combo, wildUsed });
        }
    };

    const wantType = (type) => {
        if (!lead) return true;
        if (leadTier === 0) return lead.type === type;
        return false;
    };

    // 1. 单张
    if (wantType('single')) {
        for (const [r, list] of byRank.entries()) {
            const chosen = [list[0]];
            record(chosen, makeCombo('single', chosen, orderValue(r, level), level), 0);
        }
        if (wTotal > 0) {
            const chosen = [wilds[0]];
            record(chosen, makeCombo('single', chosen, RANK_LEVEL_ORDER, level), 1);
        }
    }

    // 2. 对子
    if (wantType('pair')) {
        for (let i = 0; i < NATURAL_RANKS.length; i += 1) {
            const r = NATURAL_RANKS[i];
            const list = byRank.get(r) || [];
            if (list.length >= 2) {
                const chosen = [list[0], list[1]];
                record(chosen, makeCombo('pair', chosen, orderValue(r, level), level), 0);
            } else if (list.length === 1 && wTotal >= 1) {
                const chosen = [list[0], wilds[0]];
                record(chosen, makeCombo('pair', chosen, orderValue(r, level), level), 1);
            }
        }
        if (wTotal === 2) {
            const chosen = [wilds[0], wilds[1]];
            record(chosen, makeCombo('pair', chosen, RANK_LEVEL_ORDER, level), 2);
        }
        if (smallJokers.length === 2) {
            record(smallJokers, makeCombo('pair', smallJokers, RANK_SMALL_JOKER, level), 0);
        }
        if (bigJokers.length === 2) {
            record(bigJokers, makeCombo('pair', bigJokers, RANK_BIG_JOKER, level), 0);
        }
    }

    // 3. 三条
    if (wantType('triple')) {
        for (let i = 0; i < NATURAL_RANKS.length; i += 1) {
            const r = NATURAL_RANKS[i];
            const list = byRank.get(r) || [];
            if (list.length === 0) continue;
            const need = Math.max(0, 3 - list.length);
            if (need <= wTotal) {
                const chosen = [...list.slice(0, 3), ...wilds.slice(0, need)];
                record(chosen, makeCombo('triple', chosen, orderValue(r, level), level), need);
            }
        }
    }

    // 4. 三带二
    if (wantType('full_house')) {
        // 副牌对子严格分层：
        // 1. 恰好 2 张的非级牌（按牌力升序）
        // 2. 拆三条（恰好 3 张的非级牌，按牌力升序）
        // 3. 级牌对(2张) -> 级牌三条(3张) -> 对小王 -> 对大王
        // 4. 炸弹（4 张及以上同点牌，按炸弹张数升序，再按牌力升序）
        const pairPriority = (pRank, list) => {
            const val = orderValue(pRank, level);
            const isLevel = pRank === level;
            const isJoker = pRank >= RANK_SMALL_JOKER;
            if (!isLevel && !isJoker && list.length === 2) return [1, 0, val];
            if (!isLevel && !isJoker && list.length === 3) return [2, 0, val];
            if (isLevel && list.length === 2) return [3, 0, val];
            if (isLevel && list.length === 3) return [3, 1, val];
            if (isJoker) return [3, 2, val];
            return [4, list.length, val];
        };
        const naturalPairs = [];
        const naturalSingles = [];
        for (let i = 0; i < NATURAL_RANKS.length; i += 1) {
            const r = NATURAL_RANKS[i];
            const list = byRank.get(r);
            if (!list || list.length === 0) continue;
            if (list.length >= 2) naturalPairs.push([r, list, pairPriority(r, list)]);
            else naturalSingles.push([r, list]);
        }
        if (smallJokers.length === 2) naturalPairs.push([RANK_SMALL_JOKER, smallJokers, pairPriority(RANK_SMALL_JOKER, smallJokers)]);
        if (bigJokers.length === 2) naturalPairs.push([RANK_BIG_JOKER, bigJokers, pairPriority(RANK_BIG_JOKER, bigJokers)]);
        naturalPairs.sort((a, b) => a[2][0] - b[2][0] || a[2][1] - b[2][1] || a[2][2] - b[2][2]);
        naturalSingles.sort((a, b) => {
            const levelDiff = (a[0] === level ? 1 : 0) - (b[0] === level ? 1 : 0);
            if (levelDiff !== 0) return levelDiff;
            return orderValue(a[0], level) - orderValue(b[0], level);
        });

        for (let i = 0; i < NATURAL_RANKS.length; i += 1) {
            const tRank = NATURAL_RANKS[i];
            const tList = byRank.get(tRank);
            if (!tList || tList.length === 0) continue;
            const wT = Math.max(0, 3 - tList.length);
            if (wT > wTotal) continue;
            const remW = wTotal - wT;
            const tripleCards = [...tList.slice(0, 3), ...wilds.slice(0, wT)];

            // 优先配现成对子（按 1->2->3->4 严格分层，0 额外逢人配）
            const pairEntry = naturalPairs.find(([pRank]) => pRank !== tRank);
            if (pairEntry) {
                const chosen = [...tripleCards, pairEntry[1][0], pairEntry[1][1]];
                record(chosen, makeCombo('full_house', chosen, orderValue(tRank, level), level), wT);
                continue;
            }
            // 次选 1 张自然牌 + 1 张逢人配（不能配王，非级牌优先）
            if (remW >= 1) {
                const singleEntry = naturalSingles.find(([pRank]) => pRank !== tRank);
                if (singleEntry) {
                    const chosen = [...tripleCards, singleEntry[1][0], wilds[wT]];
                    record(chosen, makeCombo('full_house', chosen, orderValue(tRank, level), level), wT + 1);
                    continue;
                }
            }
            // 再次选两张逢人配作对子
            if (remW >= 2) {
                const chosen = [...tripleCards, wilds[wT], wilds[wT + 1]];
                record(chosen, makeCombo('full_house', chosen, orderValue(tRank, level), level), wT + 2);
            }
        }
    }

    // 5. 顺子（非同花顺）
    if (wantType('straight')) {
        for (let i = 0; i < STRAIGHT_SEQUENCES.length; i += 1) {
            const seq = STRAIGHT_SEQUENCES[i];
            const presentLists = [];
            for (let j = 0; j < 5; j += 1) {
                const list = byRank.get(seq.ranks[j]);
                if (list && list.length > 0) presentLists.push(list);
            }
            const need = 5 - presentLists.length;
            if (need > wTotal) continue;

            if (need === 0) {
                // 避免 5 张全同花色（全同花色且无逢人配时只能是同花顺）
                const picked = presentLists.map(list => list[0]);
                const firstSuit = cardSuit(picked[0]);
                let allSame = picked.every(id => cardSuit(id) === firstSuit);
                if (allSame) {
                    for (let j = 0; j < 5; j += 1) {
                        const alt = presentLists[j].find(id => cardSuit(id) !== firstSuit);
                        if (alt !== undefined) {
                            picked[j] = alt;
                            allSame = false;
                            break;
                        }
                    }
                }
                if (!allSame) {
                    record(picked, makeCombo('straight', picked, seq.top, level, seq.ranks), 0);
                } else if (wTotal >= 1) {
                    // 仅有一套同花色自然牌时，可用 4 张自然 + 1 张逢人配组成普通顺子
                    const chosen = [...picked.slice(0, 4), wilds[0]];
                    record(chosen, makeCombo('straight', chosen, seq.top, level, seq.ranks), 1);
                }
            } else {
                const picked = presentLists.map(list => list[0]);
                const chosen = [...picked, ...wilds.slice(0, need)];
                record(chosen, makeCombo('straight', chosen, seq.top, level, seq.ranks), need);
            }
        }
    }

    // 6. 三连对
    if (wantType('pair_straight')) {
        for (let i = 0; i < PAIR_STRAIGHT_SEQUENCES.length; i += 1) {
            const seq = PAIR_STRAIGHT_SEQUENCES[i];
            const picked = [];
            for (let j = 0; j < 3; j += 1) {
                const list = byRank.get(seq.ranks[j]);
                if (list) {
                    picked.push(list[0]);
                    if (list.length >= 2) picked.push(list[1]);
                }
            }
            const need = 6 - picked.length;
            if (need <= wTotal) {
                const chosen = [...picked, ...wilds.slice(0, need)];
                record(chosen, makeCombo('pair_straight', chosen, seq.top, level, seq.ranks), need);
            }
        }
    }

    // 7. 二连三 / 钢板
    if (wantType('triple_straight')) {
        for (let i = 0; i < TRIPLE_STRAIGHT_SEQUENCES.length; i += 1) {
            const seq = TRIPLE_STRAIGHT_SEQUENCES[i];
            const picked = [];
            for (let j = 0; j < 2; j += 1) {
                const list = byRank.get(seq.ranks[j]);
                if (list) {
                    const take = Math.min(3, list.length);
                    for (let k = 0; k < take; k += 1) picked.push(list[k]);
                }
            }
            const need = 6 - picked.length;
            if (need <= wTotal) {
                const chosen = [...picked, ...wilds.slice(0, need)];
                record(chosen, makeCombo('triple_straight', chosen, seq.top, level, seq.ranks), need);
            }
        }
    }

    // 8. 同花顺（炸弹层级 3）
    if (leadTier <= 3) {
        for (let suit = 0; suit < 4; suit += 1) {
            const suitMap = bySuitRank[suit];
            for (let i = 0; i < STRAIGHT_SEQUENCES.length; i += 1) {
                const seq = STRAIGHT_SEQUENCES[i];
                const picked = [];
                for (let j = 0; j < 5; j += 1) {
                    const list = suitMap.get(seq.ranks[j]);
                    if (list && list.length > 0) picked.push(list[0]);
                }
                const need = 5 - picked.length;
                if (need <= wTotal) {
                    const chosen = [...picked, ...wilds.slice(0, need)];
                    record(chosen, makeCombo('straight_flush', chosen, seq.top, level, seq.ranks), need);
                }
            }
        }
    }

    // 9. 普通炸弹（4-10 张）
    if (leadTier <= 8) {
        for (let i = 0; i < NATURAL_RANKS.length; i += 1) {
            const r = NATURAL_RANKS[i];
            const list = byRank.get(r);
            if (!list || list.length === 0) continue;
            const maxSize = Math.min(10, list.length + wTotal);
            for (let size = 4; size <= maxSize; size += 1) {
                const natUse = Math.min(list.length, size);
                const wUse = size - natUse;
                if (wUse <= wTotal) {
                    const chosen = [...list.slice(0, natUse), ...wilds.slice(0, wUse)];
                    record(chosen, makeCombo('bomb', chosen, orderValue(r, level), level), wUse);
                }
            }
        }
    }

    // 10. 天王炸（炸弹层级 9）
    if (smallJokers.length === 2 && bigJokers.length === 2) {
        const chosen = [...smallJokers, ...bigJokers];
        record(chosen, makeCombo('joker_bomb', chosen, RANK_BIG_JOKER, level), 0);
    }

    return [...bestByKey.values()]
        .sort((a, b) => compareCombos(a.combo, b.combo))
        .map(({ cards, combo }) => ({ cards, combo }));
}

module.exports = {
    DECK_SIZE,
    HAND_SIZE,
    NATURAL_RANKS,
    PAIR_STRAIGHT_SEQUENCES,
    RANK_ACE,
    RANK_BIG_JOKER,
    RANK_LABELS,
    RANK_LEVEL_ORDER,
    RANK_SMALL_JOKER,
    SINGLE_DECK_SIZE,
    STRAIGHT_SEQUENCES,
    SUIT_HEART,
    SUITS,
    TRIPLE_STRAIGHT_SEQUENCES,
    TYPE_LABELS,
    TYPE_ORDER,
    beats,
    bombTier,
    cardId,
    cardLabel,
    cardRank,
    cardSuit,
    compareCombos,
    createDeck,
    deal,
    generatePlays,
    identify,
    interpretations,
    isValidCardId,
    isWild,
    orderRankLabel,
    orderValue,
    rankLabel,
    resolvePlay,
    shuffle,
    sortCards,
};
