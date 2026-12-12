// 锄大D理牌：把顺子 / 同花 / 葫芦 / 四条 / 同花顺 从手牌里理出来放到最左边。
// 只影响本机显示顺序和“提示”的先后，不影响能不能出（以服务端为准）。
import { beats, generatePlays, identify } from "./bigTwoCombos";

export const ARRANGE_TYPES = [
    { key: "straight", label: "顺子" },
    { key: "flush", label: "同花" },
    { key: "full_house", label: "葫芦" },
    { key: "four", label: "四条" },
    { key: "straight_flush", label: "同花顺" },
];
export const ARRANGE_LABELS = Object.fromEntries(ARRANGE_TYPES.map(item => [item.key, item.label]));

const rankOf = id => Math.floor(id / 4) + 3;

// 某种牌型在这些牌里的所有理法，从小到大。
// 顺子按点数组合去重（同一串点数只留最小的一种花色搭配），葫芦按“三条点数 + 对子点数”去重；四条只理出 4 张，带的单张出牌时再选。
export function arrangeCandidates(type, cards) {
    if (type === "four") {
        const byRank = new Map();
        cards.forEach(card => byRank.set(rankOf(card), [...(byRank.get(rankOf(card)) || []), card]));
        return [...byRank.entries()].filter(([, list]) => list.length === 4).sort((a, b) => a[0] - b[0]).map(([, list]) => list.slice().sort((a, b) => b - a));
    }
    if (cards.length < 5) return [];
    const plays = generatePlays(cards).filter(play => play.combo.type === type);
    const seen = new Set();
    const keyOf = play => {
        if (type === "straight") return [...new Set(play.cards.map(rankOf))].sort((a, b) => a - b).join();
        if (type === "full_house") {
            const counts = new Map();
            play.cards.forEach(card => counts.set(rankOf(card), (counts.get(rankOf(card)) || 0) + 1));
            return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([rank]) => rank).join();
        }
        return play.cards.join();
    };
    return plays.filter(play => {
        const key = keyOf(play);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).map(play => play.cards);
}

// 按一次理牌按钮：同一个按钮连按就换下一种理法（替换最后理出的那组），换了按钮就从剩下的牌里再理一组。
// 返回新的 { groups, last } 或 null（理不出来）。groups: [{ type, cards }]，last: { type, index }。
export function applyArrange({ groups, last }, type, hand) {
    const repeat = last?.type === type && groups.length > 0 && groups[groups.length - 1].type === type;
    const kept = repeat ? groups.slice(0, -1) : groups;
    const used = new Set(kept.flatMap(group => group.cards));
    const free = hand.filter(card => !used.has(card));
    const candidates = arrangeCandidates(type, free);
    if (!candidates.length) return null;
    const index = repeat ? (last.index + 1) % candidates.length : 0;
    return { groups: [...kept, { type, cards: candidates[index] }], last: { type, index } };
}

// 手牌变化（出过牌）后，去掉已经不完整的组
export function pruneGroups(groups, hand) {
    const inHand = new Set(hand);
    return groups.filter(group => group.cards.every(card => inHand.has(card)));
}

// 显示顺序：理出的组依次放最左边，其余按原排序；breaks 是每组最后一张的下标，用来在组之间留一点空
export function arrangedOrder(groups, sortedHand) {
    const used = new Set(groups.flatMap(group => group.cards));
    const order = [];
    const breaks = new Set();
    groups.forEach(group => {
        order.push(...group.cards);
        breaks.add(order.length - 1);
    });
    order.push(...sortedHand.filter(card => !used.has(card)));
    if (order.length) breaks.delete(order.length - 1);
    return { order, breaks };
}

const sameCards = (a, b) => a.length === b.length && a.every(card => b.includes(card));

// “提示”优先理好的牌：按理牌顺序（从左到右）把能出的组先提出来——要能压过上家、第一手要带 ♦3；
// 四条只理了 4 张，提示时配上最小的一张闲牌凑成“四条带一”。之后才是服务端给的提示（已经提过的去掉）。
export function arrangedHints({ groups, hand, hints = [], lead = null, requiredCard = null }) {
    const list = [];
    const grouped = new Set(groups.flatMap(group => group.cards));
    groups.forEach(group => {
        let cards = group.cards;
        if (group.type === "four") {
            const spare = hand.filter(card => !grouped.has(card)).sort((a, b) => a - b)[0]
                ?? hand.filter(card => !cards.includes(card)).sort((a, b) => a - b)[0];
            if (spare === undefined) return;
            cards = [...cards, spare];
        }
        if (requiredCard !== null && requiredCard !== undefined && !cards.includes(requiredCard)) return;
        const combo = identify(cards);
        if (!combo || (lead && !beats(combo, lead))) return;
        if (!list.some(item => sameCards(item.cards, cards))) list.push({ cards, label: combo.type });
    });
    const rest = hints.filter(hint => !list.some(item => sameCards(item.cards, hint.cards)));
    return [...list, ...prioritizeHints(rest, groups)];
}

// 服务端提示里：包含整组的（如四条带一张）排前面，其余保持原顺序
export function prioritizeHints(hints, groups) {
    if (!groups.length) return hints;
    const rankFor = hint => (groups.some(group => group.cards.every(card => hint.cards.includes(card))) ? 0 : 1);
    return hints.map((hint, index) => ({ hint, index, rank: rankFor(hint) }))
        .sort((a, b) => a.rank - b.rank || a.index - b.index)
        .map(item => item.hint);
}
