const SCORE_MODES = new Set(['winner_only', 'zero_sum']);
const MULTIPLIER_RULES = new Set(['add_base', 'double']);
const WINNER_CAMPS = new Set(['landlord', 'farmers']);
const SPRING_TYPES = new Set(['none', 'spring', 'reverse_spring']);
const MAX_EXTRA_DOUBLE_COUNT = 9;
const MAX_SETTLEMENT_UNIT_SCORE = 999999999;

function toSafeInteger(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
}

function calculateRound({ baseScore, bombRule, springRule, bombCounts, springType }) {
    const base = toSafeInteger(baseScore);
    if (!base || base < 1) return { error: '底分必须为正整数' };
    if (!MULTIPLIER_RULES.has(bombRule) || !MULTIPLIER_RULES.has(springRule)) {
        return { error: '倍率规则无效' };
    }
    if (!SPRING_TYPES.has(springType)) return { error: '春天状态无效' };

    const bombTotal = bombCounts.reduce((total, value) => total + Number(value || 0), 0);
    if (!Number.isSafeInteger(bombTotal) || bombTotal < 0) return { error: '炸弹次数无效' };
    const springTriggered = springType !== 'none' ? 1 : 0;
    const addTriggers = (bombRule === 'add_base' ? bombTotal : 0)
        + (springRule === 'add_base' ? springTriggered : 0);
    const doubleTriggers = (bombRule === 'double' ? bombTotal : 0)
        + (springRule === 'double' ? springTriggered : 0);
    const unitScore = base * (1 + addTriggers) * (2 ** doubleTriggers);
    if (!Number.isSafeInteger(unitScore) || unitScore > 999999999) {
        return { error: '本把倍率过高，请减少炸弹次数或底分' };
    }
    return {
        base_score: base,
        bomb_total: bombTotal,
        add_triggers: addTriggers,
        double_triggers: doubleTriggers,
        multiplier: unitScore / base,
        unit_score: unitScore,
    };
}

function calculateScoreChanges({ players, landlordPlayerId, winnerCamp, unitScore, scoreMode, extraDoubleCounts = [] }) {
    const landlordId = Number(landlordPlayerId);
    const changes = new Map(players.map(player => [Number(player.id), 0]));
    const extraCountByPlayer = new Map();
    for (let index = 0; index < players.length; index += 1) {
        const count = toSafeInteger(extraDoubleCounts[index] ?? 0);
        if (count === null || count < 0 || count > MAX_EXTRA_DOUBLE_COUNT) {
            return { error: `每位玩家的额外翻倍次数必须为 0-${MAX_EXTRA_DOUBLE_COUNT} 的整数` };
        }
        extraCountByPlayer.set(Number(players[index].id), count);
    }
    if (scoreMode !== 'zero_sum' && Array.from(extraCountByPlayer.values()).some(count => count > 0)) {
        return { error: '胜方只加分模式不支持额外翻倍' };
    }

    const landlordWon = winnerCamp === 'landlord';
    const landlordExtraCount = extraCountByPlayer.get(landlordId) || 0;
    const pairUnitScores = new Map();

    players.filter(player => Number(player.id) !== landlordId).forEach(player => {
        const playerId = Number(player.id);
        const pairUnitScore = unitScore * (2 ** (landlordExtraCount + (extraCountByPlayer.get(playerId) || 0)));
        pairUnitScores.set(playerId, pairUnitScore);
    });
    if (Array.from(pairUnitScores.values()).some(value => !Number.isSafeInteger(value) || value > MAX_SETTLEMENT_UNIT_SCORE)) {
        return { error: '本把额外翻倍后的单人结算单价过高，请减少翻倍次数或底分' };
    }

    const landlordStake = Array.from(pairUnitScores.values()).reduce((total, value) => total + value, 0);
    changes.set(landlordId, landlordWon ? landlordStake : (scoreMode === 'zero_sum' ? -landlordStake : 0));
    pairUnitScores.forEach((pairUnitScore, playerId) => {
        const change = landlordWon ? (scoreMode === 'zero_sum' ? -pairUnitScore : 0) : pairUnitScore;
        changes.set(playerId, change);
    });
    return {
        changes,
        extraCountByPlayer,
        pairUnitScores,
        highestSettlementUnitScore: Math.max(0, ...pairUnitScores.values()),
    };
}

function buildSummary(players, rounds, game) {
    const summaries = new Map(players.map(player => [Number(player.id), {
        player_id: Number(player.id),
        name: player.name,
        seat_index: Number(player.seat_index),
        initial_score: Number(player.initial_score),
        total_change: 0,
        current_score: Number(player.initial_score),
        rounds_played: 0,
        landlord_rounds: 0,
        farmer_rounds: 0,
        landlord_wins: 0,
        farmer_wins: 0,
        bomb_count: 0,
        extra_double_count: 0,
        spring_wins: 0,
        reverse_spring_wins: 0,
        highest_gain: 0,
        largest_loss: 0,
    }]));

    let totalBombs = 0;
    let totalExtraDoubles = 0;
    let springCount = 0;
    let reverseSpringCount = 0;
    let highestUnitScore = 0;
    const decoratedRounds = rounds.map(round => {
        const bombByPlayer = new Map((round.bombs || []).map(item => [Number(item.player_id), Number(item.bomb_count)]));
        const extraDoubleByPlayer = new Map((round.bombs || []).map(item => [Number(item.player_id), Number(item.extra_double_count || 0)]));
        const calculation = calculateRound({
            baseScore: round.base_score,
            bombRule: game.bomb_rule,
            springRule: game.spring_rule,
            bombCounts: players.map(player => bombByPlayer.get(Number(player.id)) || 0),
            springType: round.spring_type,
        });
        if (calculation.error) throw new Error(calculation.error);
        const scoring = calculateScoreChanges({
            players,
            landlordPlayerId: round.landlord_player_id,
            winnerCamp: round.winner_camp,
            unitScore: calculation.unit_score,
            scoreMode: game.score_mode,
            extraDoubleCounts: players.map(player => extraDoubleByPlayer.get(Number(player.id)) || 0),
        });
        if (scoring.error) throw new Error(scoring.error);
        const { changes } = scoring;
        totalBombs += calculation.bomb_total;
        totalExtraDoubles += Array.from(extraDoubleByPlayer.values()).reduce((total, count) => total + count, 0);
        highestUnitScore = Math.max(highestUnitScore, scoring.highestSettlementUnitScore);
        if (round.spring_type === 'spring') springCount += 1;
        if (round.spring_type === 'reverse_spring') reverseSpringCount += 1;

        const results = players.map(player => {
            const playerId = Number(player.id);
            const summary = summaries.get(playerId);
            const change = changes.get(playerId) || 0;
            const isLandlord = playerId === Number(round.landlord_player_id);
            const won = round.winner_camp === 'landlord' ? isLandlord : !isLandlord;
            const bombCount = bombByPlayer.get(playerId) || 0;
            const extraDoubleCount = extraDoubleByPlayer.get(playerId) || 0;
            summary.total_change += change;
            summary.current_score += change;
            summary.rounds_played += 1;
            summary.bomb_count += bombCount;
            summary.extra_double_count += extraDoubleCount;
            if (isLandlord) summary.landlord_rounds += 1;
            else summary.farmer_rounds += 1;
            if (won && isLandlord) summary.landlord_wins += 1;
            if (won && !isLandlord) summary.farmer_wins += 1;
            if (won && isLandlord && round.spring_type === 'spring') summary.spring_wins += 1;
            if (won && !isLandlord && round.spring_type === 'reverse_spring') summary.reverse_spring_wins += 1;
            summary.highest_gain = Math.max(summary.highest_gain, change);
            summary.largest_loss = Math.min(summary.largest_loss, change);
            return {
                player_id: playerId,
                name: player.name,
                bomb_count: bombCount,
                extra_double_count: extraDoubleCount,
                settlement_unit_score: isLandlord ? null : scoring.pairUnitScores.get(playerId),
                score_change: change,
                role: isLandlord ? 'landlord' : 'farmer',
                won,
            };
        });
        return {
            ...round,
            ...calculation,
            landlord_extra_double_count: scoring.extraCountByPlayer.get(Number(round.landlord_player_id)) || 0,
            highest_settlement_unit_score: scoring.highestSettlementUnitScore,
            results,
        };
    });

    const summary = Array.from(summaries.values()).sort((a, b) => (
        b.current_score - a.current_score || a.seat_index - b.seat_index
    ));
    summary.forEach((item, index) => { item.rank = index + 1; });
    return {
        rounds: decoratedRounds,
        summary,
        overall: {
            round_count: decoratedRounds.length,
            total_bombs: totalBombs,
            total_extra_doubles: totalExtraDoubles,
            spring_count: springCount,
            reverse_spring_count: reverseSpringCount,
            highest_unit_score: highestUnitScore,
        },
    };
}

module.exports = {
    MULTIPLIER_RULES,
    MAX_EXTRA_DOUBLE_COUNT,
    SCORE_MODES,
    SPRING_TYPES,
    WINNER_CAMPS,
    buildSummary,
    calculateRound,
    calculateScoreChanges,
    toSafeInteger,
};
