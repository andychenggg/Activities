const SCORE_TYPES = new Set(['normal', 'break_and_run', 'come_from_behind']);
const MANUAL_DEDUCTION_TYPE = 'manual_deduction';
const END_MODES = new Set(['none', 'race_to_score']);

const SCORE_FIELD_BY_TYPE = Object.freeze({
    normal: 'normal_score',
    break_and_run: 'break_and_run_score',
    come_from_behind: 'come_from_behind_score',
});

const SCORE_LABELS = Object.freeze({
    normal: '普胜',
    break_and_run: '炸清',
    come_from_behind: '接清',
    [MANUAL_DEDUCTION_TYPE]: '手动减分',
});

function toSafeInteger(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
}

function getScoreForType(game, scoreType) {
    if (!SCORE_TYPES.has(scoreType)) return { error: '得分类型无效' };
    const score = toSafeInteger(game[SCORE_FIELD_BY_TYPE[scoreType]]);
    if (!score || score < 1) return { error: '球局得分设置无效' };
    return { value: score };
}

function createSide(index, name) {
    return {
        side_index: index,
        name,
        score: 0,
        normal_count: 0,
        break_and_run_count: 0,
        come_from_behind_count: 0,
    };
}

function buildSummary(game, events) {
    const sides = [
        createSide(0, game.player_one_name),
        createSide(1, game.player_two_name),
    ];
    const endMode = game.end_mode;
    const raceTarget = toSafeInteger(game.race_target);
    const canRace = endMode === 'race_to_score' && raceTarget && raceTarget > 0;
    let winnerSideIndex = null;

    const decoratedEvents = [...events]
        .sort((left, right) => Number(left.id) - Number(right.id))
        .map((event) => {
            const sideIndex = Number(event.side_index);
            const scoreDelta = toSafeInteger(event.score_delta);
            const manualDeduction = event.score_type === MANUAL_DEDUCTION_TYPE && scoreDelta === 0;
            if (manualDeduction) {
                return {
                    ...event,
                    valid: true,
                    manual_adjustment: true,
                    score_label: SCORE_LABELS[MANUAL_DEDUCTION_TYPE],
                };
            }
            const valid = (sideIndex === 0 || sideIndex === 1)
                && SCORE_TYPES.has(event.score_type)
                && scoreDelta
                && scoreDelta > 0;
            if (!valid) return { ...event, valid: false };

            const side = sides[sideIndex];
            side.score += scoreDelta;
            side[`${event.score_type}_count`] += 1;
            if (canRace && winnerSideIndex === null && side.score >= raceTarget) {
                winnerSideIndex = sideIndex;
            }
            return {
                ...event,
                valid: true,
                score_label: SCORE_LABELS[event.score_type],
            };
        });

    return {
        sides,
        events: decoratedEvents,
        event_count: decoratedEvents.filter(event => event.valid).length,
        race: {
            enabled: canRace,
            target: canRace ? raceTarget : null,
            reached: winnerSideIndex !== null,
            winner_side_index: winnerSideIndex,
        },
    };
}

module.exports = {
    END_MODES,
    MANUAL_DEDUCTION_TYPE,
    SCORE_FIELD_BY_TYPE,
    SCORE_LABELS,
    SCORE_TYPES,
    buildSummary,
    getScoreForType,
    toSafeInteger,
};
