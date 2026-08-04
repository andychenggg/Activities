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
