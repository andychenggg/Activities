// 线上德扑前端提示用：自己的底牌 + 已发公共牌当前能组成的最好牌型名称（与服务端 CATEGORY_NAMES 一致）。
// variant = "short_deck" 时按短牌 Triton 规则：同花 > 葫芦、三条 > 顺子，A-6-7-8-9 为最小顺子。
// 只用于展示，比牌和分池一律以服务端结果为准。
const RANK_VALUES = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, T: 10, J: 11, Q: 12, K: 13, A: 14 };

// 最小顺子的最大点数：标准 A-2-3-4-5 为 5，短牌 A-6-7-8-9 为 9；A 补在最小点下面一位
function straightHigh(values, lowHigh) {
    const set = new Set(values);
    if (set.has(14)) set.add(lowHigh - 4);
    for (let high = 14; high >= lowHigh; high -= 1) {
        let ok = true;
        for (let step = 0; step < 5; step += 1) {
            if (!set.has(high - step)) { ok = false; break; }
        }
        if (ok) return high;
    }
    return 0;
}

export function currentHandName(cards, variant = "holdem") {
    const shortDeck = variant === "short_deck";
    const lowHigh = shortDeck ? 9 : 5;
    const valid = (cards || []).filter(card => card && RANK_VALUES[card[0]]);
    if (valid.length < 2) return "";
    const values = valid.map(card => RANK_VALUES[card[0]]);
    const bySuit = new Map();
    valid.forEach(card => bySuit.set(card[1], [...(bySuit.get(card[1]) || []), RANK_VALUES[card[0]]]));
    const flushValues = [...bySuit.values()].find(list => list.length >= 5);
    if (flushValues && straightHigh(flushValues, lowHigh)) return "同花顺";
    const counts = new Map();
    values.forEach(value => counts.set(value, (counts.get(value) || 0) + 1));
    const groups = [...counts.values()].sort((a, b) => b - a);
    if (groups[0] >= 4) return "四条";
    if (shortDeck && flushValues) return "同花";
    if (groups[0] >= 3 && groups[1] >= 2) return "葫芦";
    if (flushValues) return "同花";
    if (shortDeck && groups[0] >= 3) return "三条";
    if (straightHigh(values, lowHigh)) return "顺子";
    if (groups[0] >= 3) return "三条";
    if (groups[0] >= 2 && groups[1] >= 2) return "两对";
    if (groups[0] >= 2) return "一对";
    return "高牌";
}
