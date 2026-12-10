const formatDate = () => new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
}).format(new Date()).replaceAll("/", "-").replace(", ", " ");

const DEFAULT_PLAYERS = [
    { name: "甲方", initialScore: 0 },
    { name: "乙方", initialScore: 0 },
    { name: "丙方", initialScore: 0 },
];

export const createDefaultChaseScoreForm = () => ({
    name: `追分 · ${formatDate()}`,
    playerCount: 2,
    players: DEFAULT_PLAYERS.map(player => ({ ...player })),
    scoreMode: "individual",
    normalWinScore: 4,
    smallGoldScore: 7,
    bigGoldScore: 10,
    goldenNineScore: 4,
    foulScore: 1,
    multiplierEnabled: false,
});

export const formFromChaseScoreGame = (game, players) => ({
    name: game.name,
    playerCount: Number(game.player_count),
    players: players.map(player => ({ name: player.name, initialScore: player.initial_score })),
    scoreMode: game.score_mode,
    normalWinScore: game.normal_win_score,
    smallGoldScore: game.small_gold_score,
    bigGoldScore: game.big_gold_score,
    goldenNineScore: game.golden_nine_score,
    foulScore: game.foul_score,
    multiplierEnabled: Boolean(game.multiplier_enabled),
});

export const chaseScorePayload = (form) => ({
    ...form,
    playerCount: Number(form.playerCount),
    players: form.players.slice(0, Number(form.playerCount)).map(player => ({
        name: player.name,
        initialScore: Number(player.initialScore),
    })),
    normalWinScore: Number(form.normalWinScore),
    smallGoldScore: Number(form.smallGoldScore),
    bigGoldScore: Number(form.bigGoldScore),
    goldenNineScore: Number(form.goldenNineScore),
    foulScore: Number(form.foulScore),
    multiplierEnabled: Boolean(form.multiplierEnabled),
});

export const CHASE_SCORE_RULE_KEYS = ["scoreMode", "normalWinScore", "smallGoldScore", "bigGoldScore", "goldenNineScore", "foulScore", "multiplierEnabled"];

export const isDefaultChaseScoreRules = (form) => {
    const defaults = createDefaultChaseScoreForm();
    const initialScoresAreZero = form.players.slice(0, Number(form.playerCount)).every(player => Number(player.initialScore) === 0);
    return initialScoresAreZero && CHASE_SCORE_RULE_KEYS.every(key => String(form[key]) === String(defaults[key]));
};

/** 一句话说明当前追分规则，建局弹窗的规则卡与指南共用 */
export const describeChaseScoreRules = (form) => {
    const value = (key) => Number(form[key]) || "?";
    const scores = `普胜 +${value("normalWinScore")}、小金 +${value("smallGoldScore")}、大金 +${value("bigGoldScore")}、黄金九 +${value("goldenNineScore")}，犯规 −${value("foulScore")}`;
    const mode = form.scoreMode === "zero_sum"
        ? "增减互补：谁得分就由对手出这份分，所有人总分加起来不变"
        : "个人增减：只改点到的那个人，其他人不动";
    const initial = form.players.slice(0, Number(form.playerCount)).every(player => Number(player.initialScore) === 0) ? "所有人从 0 分开始" : "按各自初始分开始";
    const multiplier = form.multiplierEnabled ? "每次记分可临时填倍数" : "不翻倍";
    return `${initial}；${scores}；${mode}；${multiplier}。`;
};
