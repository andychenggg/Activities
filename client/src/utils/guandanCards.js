// 掼蛋前端牌型与划牌提牌工具（ESM），规则与 server/guandan-cards.js 完全一致。

export const SINGLE_DECK_SIZE = 54;
export const DECK_SIZE = 108;
export const SUIT_HEART = 2;
export const RANK_ACE = 14;
export const RANK_LEVEL_ORDER = 15;
export const RANK_SMALL_JOKER = 16;
export const RANK_BIG_JOKER = 17;

export const SUITS = ["♦", "♣", "♥", "♠"];
export const RANK_LABELS = {
    2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "10",
    11: "J", 12: "Q", 13: "K", 14: "A", 16: "小王", 17: "大王",
};
export const NATURAL_RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
export const CARD_RATIO = 564 / 384;
const CARD_SIZES = { xs: 28, sm: 38, md: 50, lg: 62 };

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

const STRAIGHT_SEQUENCES = [
    { ranks: [14, 2, 3, 4, 5], top: 5 },
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map(start => ({
        ranks: [start, start + 1, start + 2, start + 3, start + 4],
        top: start + 4,
    })),
];

const PAIR_STRAIGHT_SEQUENCES = [
    { ranks: [14, 2, 3], top: 3 },
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(start => ({
        ranks: [start, start + 1, start + 2],
        top: start + 2,
    })),
];

const TRIPLE_STRAIGHT_SEQUENCES = [
    { ranks: [14, 2], top: 2 },
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(start => ({
        ranks: [start, start + 1],
        top: start + 1,
    })),
];

export function cardWidthOf(size = "md") {
    return typeof size === "number" ? size : (CARD_SIZES[size] || CARD_SIZES.md);
}

export function isValidCardId(id) {
    return Number.isInteger(id) && id >= 0 && id < DECK_SIZE;
}

export function cardId(rank, suit, deck = 0) {
    const base = deck * SINGLE_DECK_SIZE;
    if (rank === RANK_SMALL_JOKER) return base + 52;
    if (rank === RANK_BIG_JOKER) return base + 53;
    return base + (rank - 2) * 4 + suit;
}

export function cardRank(id) {
    const local = id % SINGLE_DECK_SIZE;
    if (local === 52) return RANK_SMALL_JOKER;
    if (local === 53) return RANK_BIG_JOKER;
    return Math.floor(local / 4) + 2;
}

export function cardSuit(id) {
    const local = id % SINGLE_DECK_SIZE;
    if (local >= 52) return null;
    return local % 4;
}

export function rankLabel(rank) {
    return RANK_LABELS[rank] || "?";
}

export function orderRankLabel(orderVal, level) {
    if (orderVal === RANK_LEVEL_ORDER) return rankLabel(level);
    return rankLabel(orderVal);
}

export function cardLabel(id) {
    const rank = cardRank(id);
    if (rank === RANK_SMALL_JOKER) return "小王";
    if (rank === RANK_BIG_JOKER) return "大王";
    return `${SUITS[cardSuit(id)]}${rankLabel(rank)}`;
}

// 映射到 public/cards/poker/<0..53>.webp（斗地主编号：3..K,A=14,2=15；花色 0♠ 1♥ 2♣ 3♦；52小王 53大王）
export function cardAssetId(id) {
    const rank = cardRank(id);
    if (rank === RANK_SMALL_JOKER) return 52;
    if (rank === RANK_BIG_JOKER) return 53;
    const suit = cardSuit(id);
    const assetRank = rank === 2 ? 15 : rank;
    const assetSuit = [3, 2, 1, 0][suit];
    return (assetRank - 3) * 4 + assetSuit;
}

export function cardImageUrl(id) {
    const base = (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.BASE_URL) || "/";
    return `${base}cards/poker/${cardAssetId(id)}.webp`;
}

export function isWild(id, level) {
    return isValidCardId(id) && cardSuit(id) === SUIT_HEART && cardRank(id) === level;
}

export function orderValue(rank, level) {
    if (rank === RANK_SMALL_JOKER || rank === RANK_BIG_JOKER) return rank;
    if (rank === level) return RANK_LEVEL_ORDER;
    return rank;
}

export function sortCards(cards, level = 2) {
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

export function bombTier(combo) {
    if (!combo) return 0;
    if (combo.type === "joker_bomb") return 9;
    if (combo.type === "straight_flush") return 3;
    if (combo.type === "bomb") return combo.size <= 5 ? combo.size - 3 : combo.size - 2;
    return 0;
}

export function beats(play, lead) {
    if (!play || !lead) return false;
    const playTier = bombTier(play);
    const leadTier = bombTier(lead);
    if (playTier > 0 || leadTier > 0) {
        if (playTier !== leadTier) return playTier > leadTier;
        return play.rank > lead.rank;
    }
    return play.type === lead.type && play.size === lead.size && play.rank > lead.rank;
}

export function compareCombos(a, b) {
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
        case "single":
            key = `single:${rank}`;
            label = `单张 ${cardLabel(sorted[0])}`;
            break;
        case "pair":
            key = `pair:${rank}`;
            label = `对 ${orderRankLabel(rank, level)}`;
            break;
        case "triple":
            key = `triple:${rank}`;
            label = `三条 ${orderRankLabel(rank, level)}`;
            break;
        case "full_house":
            key = `full_house:${rank}`;
            label = `三带二 ${orderRankLabel(rank, level)}`;
            break;
        case "straight":
            key = `straight:${rank}`;
            label = `顺子 ${sequenceRangeText(seqRanks)}`;
            break;
        case "pair_straight":
            key = `pair_straight:${rank}`;
            label = `三连对 ${sequenceRangeText(seqRanks)}`;
            break;
        case "triple_straight":
            key = `triple_straight:${rank}`;
            label = `钢板 ${sequenceRangeText(seqRanks)}`;
            break;
        case "bomb":
            key = `bomb:${size}:${rank}`;
            label = `${size}张炸 ${orderRankLabel(rank, level)}`;
            break;
        case "straight_flush":
            key = `straight_flush:${rank}`;
            label = `同花顺 ${sequenceRangeText(seqRanks)}`;
            break;
        case "joker_bomb":
            key = "joker_bomb";
            label = "天王炸";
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

export function interpretations(cardIds, level) {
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
        add(makeCombo("single", cardIds, orderValue(cardRank(cardIds[0]), level), level));
        return [...byKey.values()];
    }

    if (len === 2) {
        if (wCount === 2) {
            add(makeCombo("pair", cardIds, RANK_LEVEL_ORDER, level));
        } else if (wCount === 1) {
            if (!hasJoker) add(makeCombo("pair", cardIds, orderValue(cardRank(naturals[0]), level), level));
        } else if (cardRank(naturals[0]) === cardRank(naturals[1])) {
            add(makeCombo("pair", cardIds, orderValue(cardRank(naturals[0]), level), level));
        }
        return [...byKey.values()];
    }

    if (len === 3) {
        if (!hasJoker && naturals.length >= 1) {
            const r0 = cardRank(naturals[0]);
            if (naturals.every(id => cardRank(id) === r0)) {
                add(makeCombo("triple", cardIds, orderValue(r0, level), level));
            }
        }
        return [...byKey.values()];
    }

    const counts = countByRank(naturals);

    if (len === 4) {
        if (wCount === 0 && counts.get(RANK_SMALL_JOKER) === 2 && counts.get(RANK_BIG_JOKER) === 2) {
            add(makeCombo("joker_bomb", cardIds, RANK_BIG_JOKER, level));
        }
        if (!hasJoker && counts.size === 1) {
            const [r] = counts.keys();
            add(makeCombo("bomb", cardIds, orderValue(r, level), level));
        }
        return [...byKey.values()].sort(compareCombos);
    }

    if (len === 5) {
        if (!hasJoker && counts.size === 1) {
            const [r] = counts.keys();
            add(makeCombo("bomb", cardIds, orderValue(r, level), level));
        }

        if (counts.size === 1) {
            const [[r, c]] = counts.entries();
            if (r < RANK_SMALL_JOKER && c === 3 && wCount === 2) {
                add(makeCombo("full_house", cardIds, orderValue(r, level), level));
            }
        } else if (counts.size === 2) {
            const entries = [...counts.entries()];
            const tryFullHouse = (tRank, tCount, pRank, pCount) => {
                if (tRank >= RANK_SMALL_JOKER) return;
                if (tCount > 3 || pCount > 2) return;
                if (pRank >= RANK_SMALL_JOKER && pCount !== 2) return;
                if ((3 - tCount) + (2 - pCount) === wCount) {
                    add(makeCombo("full_house", cardIds, orderValue(tRank, level), level));
                }
            };
            tryFullHouse(entries[0][0], entries[0][1], entries[1][0], entries[1][1]);
            tryFullHouse(entries[1][0], entries[1][1], entries[0][0], entries[0][1]);
        }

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
                if (allSameSuit) add(makeCombo("straight_flush", cardIds, seq.top, level, seq.ranks));
                if (!allSameSuit || wCount > 0) add(makeCombo("straight", cardIds, seq.top, level, seq.ranks));
            }
        }

        return [...byKey.values()].sort(compareCombos);
    }

    if (len === 6) {
        if (!hasJoker) {
            if (counts.size === 1) {
                const [r] = counts.keys();
                add(makeCombo("bomb", cardIds, orderValue(r, level), level));
            }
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
                    if (ok) add(makeCombo("pair_straight", cardIds, seq.top, level, seq.ranks));
                }
            }
            if (maxCount <= 3) {
                for (let i = 0; i < TRIPLE_STRAIGHT_SEQUENCES.length; i += 1) {
                    const seq = TRIPLE_STRAIGHT_SEQUENCES[i];
                    let ok = true;
                    for (const r of counts.keys()) {
                        if (!seq.ranks.includes(r)) { ok = false; break; }
                    }
                    if (ok) add(makeCombo("triple_straight", cardIds, seq.top, level, seq.ranks));
                }
            }
        }
        return [...byKey.values()].sort(compareCombos);
    }

    if (!hasJoker && counts.size === 1) {
        const [r] = counts.keys();
        add(makeCombo("bomb", cardIds, orderValue(r, level), level));
    }
    return [...byKey.values()].sort(compareCombos);
}

export function identify(cardIds, level) {
    const list = interpretations(cardIds, level);
    return list.length ? list[list.length - 1] : null;
}

export function resolvePlay(cardIds, level, lead = null, chosenKey = null) {
    const list = interpretations(cardIds, level);
    if (!list.length) return { error: "这几张牌不是合法牌型" };
    if (chosenKey !== null && chosenKey !== undefined) {
        const matched = list.find(item => item.key === chosenKey);
        if (!matched) return { error: "指定的牌型解释无效" };
        if (lead && !beats(matched, lead)) return { error: `${matched.label}压不过${lead.label}` };
        return { combo: matched };
    }
    if (!lead) return { combo: list[list.length - 1] };
    const beating = list.filter(item => beats(item, lead));
    if (!beating.length) return { error: `${list[list.length - 1].label}压不过${lead.label}` };
    return { combo: beating[beating.length - 1] };
}

export function generatePlays(hand, level, lead = null) {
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

    if (wantType("single")) {
        for (const [r, list] of byRank.entries()) {
            const chosen = [list[0]];
            record(chosen, makeCombo("single", chosen, orderValue(r, level), level), 0);
        }
        if (wTotal > 0) {
            const chosen = [wilds[0]];
            record(chosen, makeCombo("single", chosen, RANK_LEVEL_ORDER, level), 1);
        }
    }

    if (wantType("pair")) {
        for (let i = 0; i < NATURAL_RANKS.length; i += 1) {
            const r = NATURAL_RANKS[i];
            const list = byRank.get(r) || [];
            if (list.length >= 2) {
                const chosen = [list[0], list[1]];
                record(chosen, makeCombo("pair", chosen, orderValue(r, level), level), 0);
            } else if (list.length === 1 && wTotal >= 1) {
                const chosen = [list[0], wilds[0]];
                record(chosen, makeCombo("pair", chosen, orderValue(r, level), level), 1);
            }
        }
        if (wTotal === 2) {
            const chosen = [wilds[0], wilds[1]];
            record(chosen, makeCombo("pair", chosen, RANK_LEVEL_ORDER, level), 2);
        }
        if (smallJokers.length === 2) record(smallJokers, makeCombo("pair", smallJokers, RANK_SMALL_JOKER, level), 0);
        if (bigJokers.length === 2) record(bigJokers, makeCombo("pair", bigJokers, RANK_BIG_JOKER, level), 0);
    }

    if (wantType("triple")) {
        for (let i = 0; i < NATURAL_RANKS.length; i += 1) {
            const r = NATURAL_RANKS[i];
            const list = byRank.get(r) || [];
            if (list.length === 0) continue;
            const need = Math.max(0, 3 - list.length);
            if (need <= wTotal) {
                const chosen = [...list.slice(0, 3), ...wilds.slice(0, need)];
                record(chosen, makeCombo("triple", chosen, orderValue(r, level), level), need);
            }
        }
    }

    if (wantType("full_house")) {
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

            const pairEntry = naturalPairs.find(([pRank]) => pRank !== tRank);
            if (pairEntry) {
                const chosen = [...tripleCards, pairEntry[1][0], pairEntry[1][1]];
                record(chosen, makeCombo("full_house", chosen, orderValue(tRank, level), level), wT);
                continue;
            }
            if (remW >= 1) {
                const singleEntry = naturalSingles.find(([pRank]) => pRank !== tRank);
                if (singleEntry) {
                    const chosen = [...tripleCards, singleEntry[1][0], wilds[wT]];
                    record(chosen, makeCombo("full_house", chosen, orderValue(tRank, level), level), wT + 1);
                    continue;
                }
            }
            if (remW >= 2) {
                const chosen = [...tripleCards, wilds[wT], wilds[wT + 1]];
                record(chosen, makeCombo("full_house", chosen, orderValue(tRank, level), level), wT + 2);
            }
        }
    }

    if (wantType("straight")) {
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
                    record(picked, makeCombo("straight", picked, seq.top, level, seq.ranks), 0);
                } else if (wTotal >= 1) {
                    const chosen = [...picked.slice(0, 4), wilds[0]];
                    record(chosen, makeCombo("straight", chosen, seq.top, level, seq.ranks), 1);
                }
            } else {
                const picked = presentLists.map(list => list[0]);
                const chosen = [...picked, ...wilds.slice(0, need)];
                record(chosen, makeCombo("straight", chosen, seq.top, level, seq.ranks), need);
            }
        }
    }

    if (wantType("pair_straight")) {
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
                record(chosen, makeCombo("pair_straight", chosen, seq.top, level, seq.ranks), need);
            }
        }
    }

    if (wantType("triple_straight")) {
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
                record(chosen, makeCombo("triple_straight", chosen, seq.top, level, seq.ranks), need);
            }
        }
    }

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
                    record(chosen, makeCombo("straight_flush", chosen, seq.top, level, seq.ranks), need);
                }
            }
        }
    }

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
                    record(chosen, makeCombo("bomb", chosen, orderValue(r, level), level), wUse);
                }
            }
        }
    }

    if (smallJokers.length === 2 && bigJokers.length === 2) {
        const chosen = [...smallJokers, ...bigJokers];
        record(chosen, makeCombo("joker_bomb", chosen, RANK_BIG_JOKER, level), 0);
    }

    return [...bestByKey.values()]
        .sort((a, b) => compareCombos(a.combo, b.combo))
        .map(({ cards, combo }) => ({ cards, combo }));
}

export function tributeCandidates(hand, level) {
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

export function returnCandidates(hand, level = null) {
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

// 划牌提牌：
// 只划了一张 → 那一张；整段本身是合法出牌 → 整手；
// 跟牌 → 能压过的最小一手（优先非炸弹）；首出 → 张数最多的一手（同张数取最小）；
// 首出只能凑出单张、或跟牌压不过 → []。
export function smartPick(swiped, { level = 2, lead = null } = {}) {
    const cards = Array.isArray(swiped) ? [...new Set(swiped.filter(isValidCardId))] : [];
    if (cards.length === 0) return [];
    if (cards.length === 1) return cards;

    const whole = resolvePlay(cards, level, lead);
    if (!whole.error) return whole.combo.cards.slice();

    const plays = generatePlays(cards, level, lead);
    if (plays.length === 0) return [];

    if (lead) {
        const nonBombs = plays.filter(item => bombTier(item.combo) === 0);
        return (nonBombs.length ? nonBombs[0] : plays[0]).cards.slice();
    }

    const multi = plays.filter(item => item.cards.length >= 2);
    if (multi.length === 0) return [];
    let best = multi[0];
    for (let i = 1; i < multi.length; i += 1) {
        if (multi[i].cards.length > best.cards.length) best = multi[i];
    }
    return best.cards.slice();
}
