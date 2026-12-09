// 与 server/big-two.js 的 getPenalty 保持一致，仅用于前端预览和引导示意图。
export const BIG_TWO_DEFAULT_RULES = {
    twoRule: "double",
    twoCardBonus: 1,
    thresholds: { 8: 2, 10: 3, 13: 4 },
};

const THRESHOLDS = [13, 10, 8];

export function computeBigTwoPenalty({ remainingCards, caughtTwos = 0 }, scoreMode = "rules", rules = BIG_TWO_DEFAULT_RULES) {
    const cards = Number(remainingCards);
    const twos = Number(caughtTwos || 0);
    if (!Number.isInteger(cards) || cards < 0) return null;
    if (scoreMode === "manual") return { penalty: cards, threshold: null, thresholdMultiplier: 1, twoMultiplier: 1, base: cards };

    const thresholds = { ...BIG_TWO_DEFAULT_RULES.thresholds, ...(rules?.thresholds || {}) };
    const threshold = THRESHOLDS.find(value => cards >= value) || null;
    const thresholdMultiplier = threshold ? Number(thresholds[threshold]) : 1;
    const twoRule = rules?.twoRule || "double";
    let base = cards;
    let twoMultiplier = 1;
    if (twoRule === "double") twoMultiplier = 2 ** twos;
    if (twoRule === "add_multiplier") twoMultiplier = 1 + twos;
    if (twoRule === "add_cards") base += Number(rules?.twoCardBonus || 1) * twos;
    return { penalty: base * thresholdMultiplier * twoMultiplier, threshold, thresholdMultiplier, twoMultiplier, base };
}

// 用一句话描述当前规则，建局弹窗和对局页共用。
export function describeBigTwoRules(scoreMode, rules = BIG_TWO_DEFAULT_RULES) {
    if (scoreMode === "manual") return "剩几张就罚几分，不加任何倍率。";
    const t = { ...BIG_TWO_DEFAULT_RULES.thresholds, ...(rules?.thresholds || {}) };
    const twoText = {
        double: "手里每剩一张 2 再翻一倍",
        add_multiplier: "手里每剩一张 2 多加一倍（×2、×3…）",
        add_cards: `手里每剩一张 2 多算 ${rules?.twoCardBonus || 1} 张`,
    }[rules?.twoRule || "double"];
    return `剩几张罚几分；剩 8 张以上 ×${t[8]}、10 张以上 ×${t[10]}、13 张 ×${t[13]}；${twoText}。`;
}
