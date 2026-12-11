// 斗地主纯规则：牌编码、发牌、牌型识别、比较与出牌枚举。
// 不访问数据库；所有随机数可注入，便于测试。
const crypto = require('crypto');

// 牌编号 0-51：点数 3..2（rank 3..15）各 4 张，id = (rank - 3) * 4 + 花色；52 小王，53 大王。
const SMALL_JOKER = 52;
const BIG_JOKER = 53;
const RANK_TWO = 15;
const RANK_SMALL_JOKER = 16;
const RANK_BIG_JOKER = 17;
const MAX_SEQUENCE_RANK = 14; // 顺子、连对、飞机最大到 A
const VARIANTS = ['classic', 'laizi', 'no_shuffle'];

const RANK_LABELS = {
    3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
    11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王',
};

const TYPE_LABELS = {
    single: '单张',
    pair: '对子',
    triple: '三张',
    triple_single: '三带一',
    triple_pair: '三带一对',
    straight: '顺子',
    pair_straight: '连对',
    plane: '飞机',
    plane_single: '飞机带单',
    plane_pair: '飞机带对',
    four_two_single: '四带二',
    four_two_pair: '四带两对',
    bomb: '炸弹',
    rocket: '王炸',
};

const BOMB_TIER = { soft: 1, hard: 2, laizi: 3, rocket: 4 };

function cardRank(id) {
    if (id === SMALL_JOKER) return RANK_SMALL_JOKER;
    if (id === BIG_JOKER) return RANK_BIG_JOKER;
    return Math.floor(id / 4) + 3;
}

function cardSuit(id) {
    return id >= SMALL_JOKER ? null : id % 4;
}

function isValidCardId(id) {
    return Number.isInteger(id) && id >= 0 && id <= BIG_JOKER;
}

function createDeck() {
    return Array.from({ length: 54 }, (_, index) => index);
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

// 手牌显示顺序：点数从大到小，同点数按花色。
function sortCards(cards) {
    return cards.slice().sort((a, b) => cardRank(b) - cardRank(a) || b - a);
}

function dealClassic(randomInt = defaultRandomInt) {
    const deck = shuffle(createDeck(), randomInt);
    return {
        hands: [0, 1, 2].map(seat => sortCards(deck.slice(seat * 17, seat * 17 + 17))),
        bottom: sortCards(deck.slice(51)),
    };
}

// 不洗牌（多炸）：同点数先成团，少量牌随机打散，再按 2-5 张一叠轮流发。
function dealClustered(randomInt = defaultRandomInt) {
    const groups = shuffle(Array.from({ length: 13 }, (_, index) => index), randomInt)
        .map(rankIndex => shuffle([0, 1, 2, 3].map(suit => rankIndex * 4 + suit), randomInt));
    groups.splice(randomInt(groups.length + 1), 0, [SMALL_JOKER, BIG_JOKER]);
    let deck = groups.flat();
    const displaced = [];
    deck = deck.filter(card => {
        if (randomInt(100) < 15) { displaced.push(card); return false; }
        return true;
    });
    displaced.forEach(card => deck.splice(randomInt(deck.length + 1), 0, card));
    const cut = randomInt(deck.length);
    deck = deck.slice(cut).concat(deck.slice(0, cut));

    const bottomStart = randomInt(deck.length - 2);
    const bottom = deck.splice(bottomStart, 3);
    const hands = [[], [], []];
    let seat = randomInt(3);
    let position = 0;
    while (position < deck.length) {
        while (hands[seat].length >= 17) seat = (seat + 1) % 3;
        const size = Math.min(2 + randomInt(4), 17 - hands[seat].length, deck.length - position);
        hands[seat].push(...deck.slice(position, position + size));
        position += size;
        seat = (seat + 1) % 3;
    }
    return { hands: hands.map(sortCards), bottom: sortCards(bottom) };
}

function deal(variant, randomInt = defaultRandomInt) {
    return variant === 'no_shuffle' ? dealClustered(randomInt) : dealClassic(randomInt);
}

function pickWildRank(randomInt = defaultRandomInt) {
    return 3 + randomInt(13);
}

function countBombs(cards) {
    const counts = rankCounts(cards);
    let bombs = 0;
    for (let rank = 3; rank <= RANK_TWO; rank += 1) if (counts[rank] === 4) bombs += 1;
    if (counts[RANK_SMALL_JOKER] && counts[RANK_BIG_JOKER]) bombs += 1;
    return bombs;
}

function rankCounts(cards, wildRank = null) {
    const counts = new Array(18).fill(0);
    cards.forEach(card => {
        const rank = cardRank(card);
        if (rank !== wildRank) counts[rank] += 1;
    });
    return counts;
}

function rangeRanks(start, length) {
    return Array.from({ length }, (_, index) => start + index);
}

function repeatLabel(rank, times) {
    const label = RANK_LABELS[rank];
    return label.length > 1 ? Array(times).fill(label).join(' ') : label.repeat(times);
}

function sequenceLabel(start, length, repeat) {
    const parts = rangeRanks(start, length).map(rank => repeatLabel(rank, repeat));
    return parts.some(part => part.includes(' ')) || parts.some(part => part.length > repeat) ? parts.join(' ') : parts.join('');
}

function comboLabel(combo) {
    const label = TYPE_LABELS[combo.type];
    const main = { repeat: times => repeatLabel(combo.mainRank, times) };
    switch (combo.type) {
    case 'single':
    case 'pair':
    case 'triple':
        return `${label} ${main.repeat(combo.type === 'single' ? 1 : combo.type === 'pair' ? 2 : 3)}`;
    case 'triple_single':
    case 'triple_pair':
        return `${label} ${main.repeat(3)}`;
    case 'straight':
        return `${label} ${RANK_LABELS[combo.mainRank]}-${RANK_LABELS[combo.mainRank + combo.length - 1]}`;
    case 'pair_straight':
        return `${label} ${sequenceLabel(combo.mainRank, combo.length, 2)}`;
    case 'plane':
    case 'plane_single':
    case 'plane_pair':
        return `${label} ${sequenceLabel(combo.mainRank, combo.length, 3)}`;
    case 'four_two_single':
    case 'four_two_pair':
        return `${label} ${main.repeat(4)}`;
    case 'bomb': {
        const prefix = combo.bombTier === BOMB_TIER.soft ? '软炸' : combo.bombTier === BOMB_TIER.laizi ? '癞子炸' : '炸弹';
        return `${prefix} ${main.repeat(4)}`;
    }
    case 'rocket':
        return '王炸';
    default:
        return label;
    }
}

function makeCombo(type, mainRank, length, size, extra = {}) {
    const combo = { type, mainRank, length, size, ...extra };
    combo.key = type === 'bomb' ? `bomb:${mainRank}:${combo.bombTier}` : `${type}:${mainRank}:${length}`;
    combo.label = comboLabel(combo);
    return combo;
}

// 在 counts（非癞子牌按点数计数）上用 wilds 张癞子补齐主体：ranks 中每个点数凑 repeat 张。
function fillBody(counts, wilds, ranks, repeat) {
    let deficit = 0;
    const wildAs = [];
    for (const rank of ranks) {
        if (counts[rank] > repeat) return null;
        const need = repeat - counts[rank];
        deficit += need;
        for (let index = 0; index < need; index += 1) wildAs.push(rank);
    }
    if (deficit > wilds) return null;
    const rest = counts.slice();
    ranks.forEach(rank => { rest[rank] = 0; });
    return { rest, restWilds: wilds - deficit, wildAs };
}

function restTotal(rest) {
    return rest.reduce((total, value) => total + value, 0);
}

function kickersAsSingles(rest, restWilds, count) {
    if (restTotal(rest) + restWilds !== count) return false;
    if (rest[RANK_SMALL_JOKER] && rest[RANK_BIG_JOKER]) return false;
    return rest.every(value => value < 4);
}

function kickersAsPairs(rest, restWilds, count) {
    if (restTotal(rest) + restWilds !== count * 2) return false;
    if (rest[RANK_SMALL_JOKER] || rest[RANK_BIG_JOKER]) return false;
    let wildsLeft = restWilds;
    for (let rank = 3; rank <= RANK_TWO; rank += 1) {
        if (rest[rank] >= 4) return false;
        if (rest[rank] % 2 === 1) wildsLeft -= 1;
    }
    return wildsLeft >= 0 && wildsLeft % 2 === 0;
}

// 识别一组牌的全部可能解释；wildRank 为癞子点数（经典玩法为 null）。
function identify(cardIds, wildRank = null) {
    if (!Array.isArray(cardIds) || cardIds.length === 0) return [];
    if (!cardIds.every(isValidCardId) || new Set(cardIds).size !== cardIds.length) return [];
    const size = cardIds.length;
    const ranks = cardIds.map(cardRank);
    const wildTotal = wildRank === null ? 0 : ranks.filter(rank => rank === wildRank).length;
    const allWild = wildTotal === size;
    // 全是癞子时按本身点数出；四张癞子是癞子炸。
    const effectiveWild = allWild ? null : wildRank;
    const wilds = allWild ? 0 : wildTotal;
    const counts = rankCounts(cardIds, effectiveWild);
    const results = [];
    const push = (combo) => { if (!results.some(item => item.key === combo.key)) results.push(combo); };

    if (size === 2 && counts[RANK_SMALL_JOKER] === 1 && counts[RANK_BIG_JOKER] === 1) {
        push(makeCombo('rocket', RANK_BIG_JOKER, 1, 2, { bombTier: BOMB_TIER.rocket, wildAs: [] }));
        return results;
    }

    const normalRanks = rangeRanks(3, 13); // 3..15

    if (size === 1) {
        const rank = ranks[0];
        push(makeCombo('single', rank, 1, 1, { wildAs: [] }));
        return results;
    }

    const tryBody = (type, ranksList, repeat, kicker) => {
        const filled = fillBody(counts, wilds, ranksList, repeat);
        if (!filled) return;
        const groups = ranksList.length;
        if (kicker === 'none' && (restTotal(filled.rest) !== 0 || filled.restWilds !== 0)) return;
        if (kicker === 'single' && !kickersAsSingles(filled.rest, filled.restWilds, type.startsWith('four') ? 2 : groups)) return;
        if (kicker === 'pair' && !kickersAsPairs(filled.rest, filled.restWilds, type.startsWith('four') ? 2 : groups)) return;
        const extra = { wildAs: filled.wildAs };
        if (type === 'bomb') {
            extra.bombTier = allWild ? BOMB_TIER.laizi : filled.wildAs.length > 0 ? BOMB_TIER.soft : BOMB_TIER.hard;
        }
        push(makeCombo(type, ranksList[0], groups, size, extra));
    };

    for (const rank of normalRanks) {
        if (size === 2) tryBody('pair', [rank], 2, 'none');
        if (size === 3) tryBody('triple', [rank], 3, 'none');
        if (size === 4) tryBody('bomb', [rank], 4, 'none');
        if (size === 4) tryBody('triple_single', [rank], 3, 'single');
        if (size === 5) tryBody('triple_pair', [rank], 3, 'pair');
        if (size === 6) tryBody('four_two_single', [rank], 4, 'single');
        if (size === 8) tryBody('four_two_pair', [rank], 4, 'pair');
    }

    const sequenceStarts = (length) => rangeRanks(3, Math.max(0, MAX_SEQUENCE_RANK - length - 1));
    if (size >= 5 && size <= 12) {
        for (const start of sequenceStarts(size)) tryBody('straight', rangeRanks(start, size), 1, 'none');
    }
    if (size >= 6 && size % 2 === 0) {
        const length = size / 2;
        for (const start of sequenceStarts(length)) tryBody('pair_straight', rangeRanks(start, length), 2, 'none');
    }
    if (size >= 6 && size % 3 === 0) {
        const length = size / 3;
        for (const start of sequenceStarts(length)) tryBody('plane', rangeRanks(start, length), 3, 'none');
    }
    if (size >= 8 && size % 4 === 0) {
        const length = size / 4;
        for (const start of sequenceStarts(length)) tryBody('plane_single', rangeRanks(start, length), 3, 'single');
    }
    if (size >= 10 && size % 5 === 0) {
        const length = size / 5;
        for (const start of sequenceStarts(length)) tryBody('plane_pair', rangeRanks(start, length), 3, 'pair');
    }
    return results;
}

function isBombLike(combo) {
    return combo.type === 'bomb' || combo.type === 'rocket';
}

function beats(play, lead) {
    if (!lead) return true;
    if (isBombLike(play) || isBombLike(lead)) {
        if (!isBombLike(play)) return false;
        if (!isBombLike(lead)) return true;
        if (play.bombTier !== lead.bombTier) return play.bombTier > lead.bombTier;
        return play.mainRank > lead.mainRank;
    }
    return play.type === lead.type && play.length === lead.length && play.size === lead.size && play.mainRank > lead.mainRank;
}

// 解析一手出牌：返回 { combo } / { error } / { choices }（多种牌型需出牌人选择）。
function resolvePlay(cardIds, wildRank, lead, chosenKey = null) {
    let options = identify(cardIds, wildRank);
    if (options.length === 0) return { error: '这几张牌不能组成合法牌型' };
    if (lead) {
        options = options.filter(option => beats(option, lead));
        if (options.length === 0) return { error: `要大过上家的${lead.label}` };
    }
    if (chosenKey) {
        const chosen = options.find(option => option.key === chosenKey);
        return chosen ? { combo: chosen } : { error: '所选牌型无效，请重新选择' };
    }
    const types = new Set(options.map(option => option.type === 'bomb' ? 'bomb' : `${option.type}:${option.length}`));
    if (types.size > 1) {
        return { choices: options.map(option => ({ key: option.key, label: option.label })) };
    }
    const best = options.slice().sort((a, b) => (b.bombTier || 0) - (a.bombTier || 0) || b.mainRank - a.mainRank)[0];
    return { combo: best };
}

/* ---------------- 出牌枚举（电脑与提示使用） ---------------- */

function handIndex(hand, wildRank) {
    const byRank = new Map();
    const wildCards = [];
    sortCards(hand).reverse().forEach(card => {
        const rank = cardRank(card);
        if (wildRank !== null && rank === wildRank) { wildCards.push(card); return; }
        if (!byRank.has(rank)) byRank.set(rank, []);
        byRank.get(rank).push(card);
    });
    return { byRank, wildCards };
}

function countOf(index, rank) {
    return index.byRank.get(rank)?.length || 0;
}

// 用自然牌优先、癞子补齐的方式取出主体牌；不足返回 null。
function takeBody(index, ranks, repeat, usedWilds = 0) {
    const cards = [];
    let wildsUsed = usedWilds;
    for (const rank of ranks) {
        const natural = index.byRank.get(rank) || [];
        const take = Math.min(repeat, natural.length);
        cards.push(...natural.slice(0, take));
        const need = repeat - take;
        if (need > 0) {
            if (wildsUsed + need > index.wildCards.length) return null;
            cards.push(...index.wildCards.slice(wildsUsed, wildsUsed + need));
            wildsUsed += need;
        }
    }
    return { cards, wildsUsed };
}

// 选择最“便宜”的带牌：优先单独的小牌，不用王和 2，最后才拆对子或用癞子。
function pickKickers(index, excludeRanks, count, kind, usedWilds) {
    const exclude = new Set(excludeRanks);
    const candidates = [];
    for (const [rank, cards] of index.byRank.entries()) {
        if (exclude.has(rank)) continue;
        if (kind === 'pair' && (rank >= RANK_SMALL_JOKER || cards.length < 2)) continue;
        const unit = kind === 'pair' ? cards.slice(0, 2) : cards.slice(0, 1);
        const breaking = kind === 'pair' ? cards.length > 2 : cards.length > 1;
        const cost = (breaking ? 30 : 0) + (rank >= RANK_TWO ? 20 : 0) + rank;
        candidates.push({ rank, unit, cost });
        if (kind === 'single' && cards.length >= 2) {
            candidates.push({ rank, unit: cards.slice(1, 2), cost: cost + 40, second: true });
        }
        if (kind === 'pair' && cards.length === 4) {
            candidates.push({ rank, unit: cards.slice(2, 4), cost: cost + 60, second: true });
        }
    }
    candidates.sort((a, b) => a.cost - b.cost);
    const chosen = [];
    const usedRanks = new Map();
    let jokerCount = 0;
    for (const candidate of candidates) {
        if (chosen.length >= count) break;
        if (candidate.second && !usedRanks.has(candidate.rank)) continue;
        if (candidate.rank >= RANK_SMALL_JOKER) {
            if (jokerCount >= 1) continue;
            jokerCount += 1;
        }
        chosen.push(candidate.unit);
        usedRanks.set(candidate.rank, (usedRanks.get(candidate.rank) || 0) + candidate.unit.length);
        if ([...usedRanks.values()].some(value => value >= 4)) return null;
    }
    let wildsUsed = usedWilds;
    while (chosen.length < count) {
        const need = kind === 'pair' ? 2 : 1;
        if (wildsUsed + need > index.wildCards.length) return null;
        chosen.push(index.wildCards.slice(wildsUsed, wildsUsed + need));
        wildsUsed += need;
    }
    return { cards: chosen.flat(), wildsUsed };
}

// 枚举手牌能出的牌（每种牌型/点数一种取法）；lead 不为空时只返回能大过它的。
function generatePlays(hand, wildRank = null, lead = null) {
    const index = handIndex(hand, wildRank);
    const plays = [];
    const seen = new Set();
    const add = (cards, expectedType) => {
        if (!cards) return;
        const sortedKey = cards.slice().sort((a, b) => a - b).join(',');
        const options = identify(cards, wildRank).filter(option => (
            option.type === expectedType && (!lead || beats(option, lead))
        ));
        if (!options.length) return;
        const combo = options.sort((a, b) => (b.bombTier || 0) - (a.bombTier || 0) || b.mainRank - a.mainRank)[0];
        const dedupe = `${combo.key}|${sortedKey}`;
        if (seen.has(dedupe) || plays.some(play => play.combo.key === combo.key)) return;
        seen.add(dedupe);
        plays.push({ cards: sortCards(cards), combo });
    };
    const wildCount = index.wildCards.length;
    const want = (type) => !lead || lead.type === type || type === 'bomb' || type === 'rocket';

    if (want('single')) {
        for (let rank = 3; rank <= RANK_BIG_JOKER; rank += 1) {
            if (countOf(index, rank)) add([index.byRank.get(rank)[0]], 'single');
        }
        if (wildCount) add([index.wildCards[0]], 'single');
    }
    for (let rank = 3; rank <= RANK_TWO; rank += 1) {
        const natural = countOf(index, rank);
        if (want('pair') && natural >= 1 && natural + wildCount >= 2) add(takeBody(index, [rank], 2)?.cards, 'pair');
        if (want('triple') && natural >= 1 && natural + wildCount >= 3) add(takeBody(index, [rank], 3)?.cards, 'triple');
        if (natural >= 1 && natural + wildCount >= 4) add(takeBody(index, [rank], 4)?.cards, 'bomb');
        if ((want('triple_single') || want('triple_pair')) && natural >= 1 && natural + wildCount >= 3) {
            const body = takeBody(index, [rank], 3);
            if (body && want('triple_single')) {
                const kick = pickKickers(index, [rank], 1, 'single', body.wildsUsed);
                if (kick) add(body.cards.concat(kick.cards), 'triple_single');
            }
            if (body && want('triple_pair')) {
                const kick = pickKickers(index, [rank], 1, 'pair', body.wildsUsed);
                if (kick) add(body.cards.concat(kick.cards), 'triple_pair');
            }
        }
        if ((want('four_two_single') || want('four_two_pair')) && natural === 4) {
            const body = takeBody(index, [rank], 4);
            if (want('four_two_single')) {
                const kick = pickKickers(index, [rank], 2, 'single', body.wildsUsed);
                if (kick) add(body.cards.concat(kick.cards), 'four_two_single');
            }
            if (want('four_two_pair')) {
                const kick = pickKickers(index, [rank], 2, 'pair', body.wildsUsed);
                if (kick) add(body.cards.concat(kick.cards), 'four_two_pair');
            }
        }
    }
    if (wildCount >= 2 && want('pair')) add(index.wildCards.slice(0, 2), 'pair');
    if (wildCount >= 3 && want('triple')) add(index.wildCards.slice(0, 3), 'triple');
    if (wildCount === 4) add(index.wildCards.slice(0, 4), 'bomb');
    if (countOf(index, RANK_SMALL_JOKER) && countOf(index, RANK_BIG_JOKER)) add([SMALL_JOKER, BIG_JOKER], 'rocket');

    const sequences = [
        ['straight', 1, 5, 12, 'none'],
        ['pair_straight', 2, 3, 10, 'none'],
        ['plane', 3, 2, 6, 'none'],
        ['plane_single', 3, 2, 5, 'single'],
        ['plane_pair', 3, 2, 4, 'pair'],
    ];
    for (const [type, repeat, minLength, maxLength, kicker] of sequences) {
        for (let length = minLength; length <= maxLength; length += 1) {
            if (lead && !(lead.type === type && lead.length === length)) continue;
            for (let start = 3; start + length - 1 <= MAX_SEQUENCE_RANK; start += 1) {
                const ranks = rangeRanks(start, length);
                if (!ranks.some(rank => countOf(index, rank) > 0)) continue;
                const body = takeBody(index, ranks, repeat);
                if (!body) continue;
                if (kicker === 'none') { add(body.cards, type); continue; }
                const kick = pickKickers(index, ranks, length, kicker, body.wildsUsed);
                if (kick) add(body.cards.concat(kick.cards), type);
            }
        }
    }
    return plays;
}

function describeCards(cards) {
    return sortCards(cards).map(card => RANK_LABELS[cardRank(card)]).join(' ');
}

module.exports = {
    BIG_JOKER,
    BOMB_TIER,
    MAX_SEQUENCE_RANK,
    RANK_LABELS,
    RANK_TWO,
    SMALL_JOKER,
    TYPE_LABELS,
    VARIANTS,
    beats,
    cardRank,
    cardSuit,
    countBombs,
    createDeck,
    deal,
    dealClassic,
    dealClustered,
    describeCards,
    generatePlays,
    identify,
    isBombLike,
    isValidCardId,
    pickWildRank,
    rankCounts,
    resolvePlay,
    shuffle,
    sortCards,
};
