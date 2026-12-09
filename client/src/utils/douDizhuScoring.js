// 斗地主前端计分：与 server/dou-dizhu.js 的 calculateRound / calculateScoreChanges 保持一致，
// 只用于建局默认规则卡、新增一把的实时预览和指南示例；最终结果以后端为准。

export const DOU_DIZHU_DEFAULTS = {
    defaultBaseScore: 3,
    scoreMode: "zero_sum",
    bombRule: "double",
    springRule: "double",
    extraMultiplierEnabled: false,
};

export const SCORE_MODE_TEXT = {
    zero_sum: "三人互补",
    winner_only: "胜方只加分",
};

export const MULTIPLIER_RULE_TEXT = {
    double: "每次翻倍",
    add_base: "每次加一倍底分",
};

/** 本把公共单价：底分 ×(1+加底分次数)× 2^翻倍次数 */
export function calculateUnitScore({ baseScore, bombRule, springRule, bombTotal, springType }) {
    const base = Number(baseScore);
    const bombs = Number(bombTotal) || 0;
    if (!Number.isSafeInteger(base) || base < 1 || !Number.isSafeInteger(bombs) || bombs < 0) return null;
    const spring = springType && springType !== "none" ? 1 : 0;
    const addTriggers = (bombRule === "add_base" ? bombs : 0) + (springRule === "add_base" ? spring : 0);
    const doubleTriggers = (bombRule === "double" ? bombs : 0) + (springRule === "double" ? spring : 0);
    return base * (1 + addTriggers) * (2 ** doubleTriggers);
}

/**
 * 预览一把的每人得失。
 * players: [{ id }]; entries: [{ playerId, bombCount, extraDoubleCount }]
 * 返回 { unitScore, changes: Map(playerId → 变动) } 或 null（输入不完整/无效）。
 */
export function previewRound({ players, landlordPlayerId, winnerCamp, springType, baseScore, entries, rules }) {
    const byId = new Map((entries || []).map(item => [Number(item.playerId), item]));
    const bombTotal = (entries || []).reduce((sum, item) => sum + (Number(item.bombCount) || 0), 0);
    const unitScore = calculateUnitScore({ baseScore, bombRule: rules.bombRule, springRule: rules.springRule, bombTotal, springType });
    const landlordId = Number(landlordPlayerId);
    if (!unitScore || !players.some(player => Number(player.id) === landlordId)) return null;
    const zeroSum = rules.scoreMode === "zero_sum";
    const extra = (playerId) => (zeroSum ? Number(byId.get(playerId)?.extraDoubleCount) || 0 : 0);
    const landlordWon = winnerCamp === "landlord";
    const changes = new Map();
    let landlordStake = 0;
    players.forEach(player => {
        const playerId = Number(player.id);
        if (playerId === landlordId) return;
        const pair = unitScore * (2 ** (extra(landlordId) + extra(playerId)));
        landlordStake += pair;
        changes.set(playerId, landlordWon ? (zeroSum ? -pair : 0) : pair);
    });
    changes.set(landlordId, landlordWon ? landlordStake : (zeroSum ? -landlordStake : 0));
    return { unitScore, changes };
}

/** 一句话描述本局规则，用于默认规则卡和规则弹窗。 */
export function describeDouDizhuRules({ defaultBaseScore, scoreMode, bombRule, springRule }) {
    const multiplier = bombRule === springRule
        ? `炸弹和春天${MULTIPLIER_RULE_TEXT[bombRule]}`
        : `炸弹${MULTIPLIER_RULE_TEXT[bombRule]}、春天${MULTIPLIER_RULE_TEXT[springRule]}`;
    const mode = scoreMode === "zero_sum"
        ? "输赢互补：地主赢了两个农民各给一份，输了赔两份，三人总分始终为 0"
        : "胜方只加分：赢的人加分，输的人不扣分";
    return `每把底分 ${defaultBaseScore}，${multiplier}；${mode}。`;
}
