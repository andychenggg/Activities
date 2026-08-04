const SCORE_TYPES = new Set(['normal_win', 'small_gold', 'big_gold', 'golden_nine', 'foul']);
const SCORE_MODES = new Set(['individual', 'zero_sum']);

const SCORE_FIELD_BY_TYPE = Object.freeze({
    normal_win: 'normal_win_score',
    small_gold: 'small_gold_score',
    big_gold: 'big_gold_score',
    golden_nine: 'golden_nine_score',
    foul: 'foul_score',
});

const SCORE_LABELS = Object.freeze({
    normal_win: '普胜',
    small_gold: '小金',
    big_gold: '大金',
    golden_nine: '黄金九',
    foul: '犯规',
});

function toSafeInteger(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
}

function getBaseScoreForType(game, scoreType) {
    if (!SCORE_TYPES.has(scoreType)) return { error: '得分类型无效' };
    const score = toSafeInteger(game[SCORE_FIELD_BY_TYPE[scoreType]]);
    if (!score || score < 1) return { error: '球局底分设置无效' };
    return { value: score };
}

function createPlayer(player) {
    return {
        id: Number(player.id),
        player_index: Number(player.player_index),
        name: player.name,
        initial_score: Number(player.initial_score),
        score: Number(player.initial_score),
        normal_win_count: 0,
        small_gold_count: 0,
        big_gold_count: 0,
        golden_nine_count: 0,
        foul_count: 0,
    };
}

function buildSummary(game, players, events, results) {
    const summaryPlayers = players
        .slice()
        .sort((left, right) => Number(left.player_index) - Number(right.player_index))
        .map(createPlayer);
    const playerById = new Map(summaryPlayers.map(player => [player.id, player]));
    const resultsByEventId = new Map();
    for (const result of results) {
        const eventId = Number(result.event_id);
        const bucket = resultsByEventId.get(eventId) || [];
        bucket.push(result);
        resultsByEventId.set(eventId, bucket);
    }

    const decoratedEvents = events
        .slice()
        .sort((left, right) => Number(left.id) - Number(right.id))
        .map((event) => {
            const actor = playerById.get(Number(event.actor_player_id));
            const isManual = Number(event.is_manual) === 1;
            const eventResults = (resultsByEventId.get(Number(event.id)) || [])
                .map((result) => {
                    const player = playerById.get(Number(result.player_id));
                    const scoreDelta = toSafeInteger(result.score_delta);
                    if (!player || scoreDelta === null || scoreDelta === 0) return null;
                    player.score += scoreDelta;
                    return {
                        player_id: player.id,
                        player_index: player.player_index,
                        player_name: player.name,
                        score_delta: scoreDelta,
                    };
                })
                .filter(Boolean)
                .sort((left, right) => left.player_index - right.player_index);
            const valid = actor && (isManual || SCORE_TYPES.has(event.score_type)) && eventResults.length > 0;
            if (!valid) return { ...event, valid: false, results: eventResults };
            if (!isManual) actor[`${event.score_type}_count`] += 1;
            return {
                ...event,
                valid: true,
                actor_name: actor.name,
                is_manual: isManual,
                score_label: isManual ? '手动改分' : SCORE_LABELS[event.score_type],
                results: eventResults,
            };
        });

    return {
        players: summaryPlayers,
        events: decoratedEvents,
        event_count: decoratedEvents.filter(event => event.valid).length,
    };
}

module.exports = {
    SCORE_FIELD_BY_TYPE,
    SCORE_LABELS,
    SCORE_MODES,
    SCORE_TYPES,
    buildSummary,
    getBaseScoreForType,
    toSafeInteger,
};
