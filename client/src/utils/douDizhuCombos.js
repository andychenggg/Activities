// 斗地主牌型识别与前端出牌预校验（纯 ESM，无浏览器依赖，供提牌实时校验与乐观出牌门控使用）。
// 规则与 server/dou-dizhu-cards.js 完全一致，服务端仍保留最终权威校验。
// server/test/dou-dizhu-combos-parity.test.js 锁定两边一致。
// 牌编号 0-51：点数 3..2（rank 3..15）各 4 张，id = (rank - 3) * 4 + 花色；52 小王，53 大王。

const SMALL_JOKER = 52;
const BIG_JOKER = 53;
const RANK_TWO = 15;
const RANK_SMALL_JOKER = 16;
const RANK_BIG_JOKER = 17;
const MAX_SEQUENCE_RANK = 14; // 顺子、连对、飞机最大到 A

const RANK_LABELS = {
    3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "10",
    11: "J", 12: "Q", 13: "K", 14: "A", 15: "2", 16: "小王", 17: "大王",
};

const TYPE_LABELS = {
    single: "单张",
    pair: "对子",
    triple: "三张",
    triple_single: "三带一",
    triple_pair: "三带一对",
    straight: "顺子",
    pair_straight: "连对",
    plane: "飞机",
    plane_single: "飞机带单",
    plane_pair: "飞机带对",
    four_two_single: "四带二",
    four_two_pair: "四带两对",
    bomb: "炸弹",
    rocket: "王炸",
};

export const BOMB_TIER = { soft: 1, hard: 2, laizi: 3, rocket: 4 };

const cardRank = (id) => (id === SMALL_JOKER ? RANK_SMALL_JOKER : id === BIG_JOKER ? RANK_BIG_JOKER : Math.floor(id / 4) + 3);
const isValidCardId = (id) => Number.isInteger(id) && id >= 0 && id <= BIG_JOKER;
const rangeRanks = (start, length) => Array.from({ length }, (_, index) => start + index);

function rankCounts(cards, wildRank = null) {
    const counts = new Array(18).fill(0);
    cards.forEach(card => {
        const rank = cardRank(card);
        if (rank !== wildRank) counts[rank] += 1;
    });
    return counts;
}

function repeatLabel(rank, times) {
    const label = RANK_LABELS[rank];
    return label.length > 1 ? Array(times).fill(label).join(" ") : label.repeat(times);
}

function sequenceLabel(start, length, repeat) {
    const parts = rangeRanks(start, length).map(rank => repeatLabel(rank, repeat));
    return parts.some(part => part.includes(" ")) || parts.some(part => part.length > repeat) ? parts.join(" ") : parts.join("");
}

function comboLabel(combo) {
    const label = TYPE_LABELS[combo.type];
    const main = { repeat: times => repeatLabel(combo.mainRank, times) };
    switch (combo.type) {
    case "single":
    case "pair":
    case "triple":
        return `${label} ${main.repeat(combo.type === "single" ? 1 : combo.type === "pair" ? 2 : 3)}`;
    case "triple_single":
    case "triple_pair":
        return `${label} ${main.repeat(3)}`;
    case "straight":
        return `${label} ${RANK_LABELS[combo.mainRank]}-${RANK_LABELS[combo.mainRank + combo.length - 1]}`;
    case "pair_straight":
        return `${label} ${sequenceLabel(combo.mainRank, combo.length, 2)}`;
    case "plane":
    case "plane_single":
    case "plane_pair":
        return `${label} ${sequenceLabel(combo.mainRank, combo.length, 3)}`;
    case "four_two_single":
    case "four_two_pair":
        return `${label} ${main.repeat(4)}`;
    case "bomb": {
        const prefix = combo.bombTier === BOMB_TIER.soft ? "软炸" : combo.bombTier === BOMB_TIER.laizi ? "癞子炸" : "炸弹";
        return `${prefix} ${main.repeat(4)}`;
    }
    case "rocket":
        return "王炸";
    default:
        return label;
    }
}

function makeCombo(type, mainRank, length, size, extra = {}) {
    const combo = { type, mainRank, length, size, ...extra };
    combo.key = type === "bomb" ? `bomb:${mainRank}:${combo.bombTier}` : `${type}:${mainRank}:${length}`;
    combo.label = comboLabel(combo);
    return combo;
}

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

// 识别一组牌的全部可能解释；wildRank 为癞子点数（经典/不洗牌玩法为 null）。
export function identify(cardIds, wildRank = null) {
    if (!Array.isArray(cardIds) || cardIds.length === 0) return [];
    if (!cardIds.every(isValidCardId) || new Set(cardIds).size !== cardIds.length) return [];
    const size = cardIds.length;
    const ranks = cardIds.map(cardRank);
    const wildTotal = wildRank === null || wildRank === undefined ? 0 : ranks.filter(rank => rank === wildRank).length;
    const allWild = wildTotal === size;
    const effectiveWild = allWild ? null : (wildRank ?? null);
    const wilds = allWild ? 0 : wildTotal;
    const counts = rankCounts(cardIds, effectiveWild);
    const results = [];
    const push = (combo) => { if (!results.some(item => item.key === combo.key)) results.push(combo); };

    if (size === 2 && counts[RANK_SMALL_JOKER] === 1 && counts[RANK_BIG_JOKER] === 1) {
        push(makeCombo("rocket", RANK_BIG_JOKER, 1, 2, { bombTier: BOMB_TIER.rocket, wildAs: [] }));
        return results;
    }

    if (size === 1) {
        push(makeCombo("single", ranks[0], 1, 1, { wildAs: [] }));
        return results;
    }

    const normalRanks = rangeRanks(3, 13); // 3..15

    const tryBody = (type, ranksList, repeat, kicker) => {
        const filled = fillBody(counts, wilds, ranksList, repeat);
        if (!filled) return;
        const groups = ranksList.length;
        if (kicker === "none" && (restTotal(filled.rest) !== 0 || filled.restWilds !== 0)) return;
        if (kicker === "single" && !kickersAsSingles(filled.rest, filled.restWilds, type.startsWith("four") ? 2 : groups)) return;
        if (kicker === "pair" && !kickersAsPairs(filled.rest, filled.restWilds, type.startsWith("four") ? 2 : groups)) return;
        const extra = { wildAs: filled.wildAs };
        if (type === "bomb") {
            extra.bombTier = allWild ? BOMB_TIER.laizi : filled.wildAs.length > 0 ? BOMB_TIER.soft : BOMB_TIER.hard;
        }
        push(makeCombo(type, ranksList[0], groups, size, extra));
    };

    for (const rank of normalRanks) {
        if (size === 2) tryBody("pair", [rank], 2, "none");
        if (size === 3) tryBody("triple", [rank], 3, "none");
        if (size === 4) tryBody("bomb", [rank], 4, "none");
        if (size === 4) tryBody("triple_single", [rank], 3, "single");
        if (size === 5) tryBody("triple_pair", [rank], 3, "pair");
        if (size === 6) tryBody("four_two_single", [rank], 4, "single");
        if (size === 8) tryBody("four_two_pair", [rank], 4, "pair");
    }

    const sequenceStarts = (length) => rangeRanks(3, Math.max(0, MAX_SEQUENCE_RANK - length - 1));
    if (size >= 5 && size <= 12) {
        for (const start of sequenceStarts(size)) tryBody("straight", rangeRanks(start, size), 1, "none");
    }
    if (size >= 6 && size % 2 === 0) {
        const length = size / 2;
        for (const start of sequenceStarts(length)) tryBody("pair_straight", rangeRanks(start, length), 2, "none");
    }
    if (size >= 6 && size % 3 === 0) {
        const length = size / 3;
        for (const start of sequenceStarts(length)) tryBody("plane", rangeRanks(start, length), 3, "none");
    }
    if (size >= 8 && size % 4 === 0) {
        const length = size / 4;
        for (const start of sequenceStarts(length)) tryBody("plane_single", rangeRanks(start, length), 3, "single");
    }
    if (size >= 10 && size % 5 === 0) {
        const length = size / 5;
        for (const start of sequenceStarts(length)) tryBody("plane_pair", rangeRanks(start, length), 3, "pair");
    }
    return results;
}

function isBombLike(combo) {
    return combo.type === "bomb" || combo.type === "rocket";
}

export function beats(play, lead) {
    if (!lead) return true;
    if (isBombLike(play) || isBombLike(lead)) {
        if (!isBombLike(play)) return false;
        if (!isBombLike(lead)) return true;
        if (play.bombTier !== lead.bombTier) return play.bombTier > lead.bombTier;
        return play.mainRank > lead.mainRank;
    }
    return play.type === lead.type && play.length === lead.length && play.size === lead.size && play.mainRank > lead.mainRank;
}

// 解析一手出牌：返回 { combo } / { error } / { choices }（多种牌型需出牌人选择），与服务端完全一致。
export function resolvePlay(cardIds, wildRank = null, lead = null, chosenKey = null) {
    let options = identify(cardIds, wildRank);
    if (options.length === 0) return { error: "这几张牌不能组成合法牌型" };
    if (lead) {
        options = options.filter(option => beats(option, lead));
        if (options.length === 0) return { error: `要大过上家的${lead.label}` };
    }
    if (chosenKey) {
        const chosen = options.find(option => option.key === chosenKey);
        return chosen ? { combo: chosen } : { error: "所选牌型无效，请重新选择" };
    }
    const types = new Set(options.map(option => (option.type === "bomb" ? "bomb" : `${option.type}:${option.length}`)));
    if (types.size > 1) {
        return { choices: options.map(option => ({ key: option.key, label: option.label })) };
    }
    const best = options.slice().sort((a, b) => (b.bombTier || 0) - (a.bombTier || 0) || b.mainRank - a.mainRank)[0];
    return { combo: best };
}
