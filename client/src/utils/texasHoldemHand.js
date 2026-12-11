// 线上德扑前端提示用：自己的底牌 + 已发公共牌当前能组成的最好牌型名称（与服务端 CATEGORY_NAMES 一致）。
// 只用于展示，比牌和分池一律以服务端结果为准。
const RANK_VALUES = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, T: 10, J: 11, Q: 12, K: 13, A: 14 };

function straightHigh(values) {
    const set = new Set(values);
    if (set.has(14)) set.add(1);
    for (let high = 14; high >= 5; high -= 1) {
        let ok = true;
        for (let step = 0; step < 5; step += 1) {
            if (!set.has(high - step)) { ok = false; break; }
        }
        if (ok) return high;
    }
    return 0;
}

export function currentHandName(cards) {
    const valid = (cards || []).filter(card => card && RANK_VALUES[card[0]]);
    if (valid.length < 2) return "";
    const values = valid.map(card => RANK_VALUES[card[0]]);
    const bySuit = new Map();
    valid.forEach(card => bySuit.set(card[1], [...(bySuit.get(card[1]) || []), RANK_VALUES[card[0]]]));
    const flushValues = [...bySuit.values()].find(list => list.length >= 5);
    if (flushValues && straightHigh(flushValues)) return "同花顺";
    const counts = new Map();
    values.forEach(value => counts.set(value, (counts.get(value) || 0) + 1));
    const groups = [...counts.values()].sort((a, b) => b - a);
    if (groups[0] >= 4) return "四条";
    if (groups[0] >= 3 && groups[1] >= 2) return "葫芦";
    if (flushValues) return "同花";
    if (straightHigh(values)) return "顺子";
    if (groups[0] >= 3) return "三条";
    if (groups[0] >= 2 && groups[1] >= 2) return "两对";
    if (groups[0] >= 2) return "一对";
    return "高牌";
}
