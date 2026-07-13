const VALID_TWO_RULES = new Set(['double', 'add_multiplier', 'add_cards']);
const THRESHOLDS = [13, 10, 8];

function parseRules(value) {
    if (!value) return {};
    if (typeof value === 'object') return value;
    try {
        return JSON.parse(value);
    } catch {
        return {};
    }
}

function normalizeRules(scoreMode, rawRules) {
    if (scoreMode === 'manual') return {};

    const source = rawRules && typeof rawRules === 'object' ? rawRules : {};
    const twoRule = source.twoRule || 'double';
    if (!VALID_TWO_RULES.has(twoRule)) return { error: '被抓 2 规则无效' };

    const twoCardBonus = Number(source.twoCardBonus ?? 1);
    if (!Number.isInteger(twoCardBonus) || twoCardBonus < 1 || twoCardBonus > 999) {
        return { error: '每张 2 的追加张数必须在 1-999 之间' };
    }

    const thresholds = {};
    for (const threshold of THRESHOLDS) {
        const multiplier = Number(source.thresholds?.[threshold] ?? ({ 8: 2, 10: 3, 13: 4 })[threshold]);
        if (!Number.isInteger(multiplier) || multiplier < 1 || multiplier > 99) {
            return { error: `${threshold} 张档位倍率必须在 1-99 之间` };
        }
        thresholds[threshold] = multiplier;
    }

    return { rules: { twoRule, twoCardBonus, thresholds } };
}

function getPenalty(result, scoreMode, rawRules) {
    const cards = Number(result.remaining_cards);
    const caughtTwos = Number(result.caught_twos || 0);
    if (scoreMode === 'manual') {
        return { penalty: cards, threshold: null, multiplier: 1 };
    }

    const rules = normalizeRules('rules', parseRules(rawRules)).rules;
    const threshold = THRESHOLDS.find(value => cards >= value) || null;
    const thresholdMultiplier = threshold ? rules.thresholds[threshold] : 1;
    let base = cards;
    let twoMultiplier = 1;

    if (rules.twoRule === 'double') twoMultiplier = 2 ** caughtTwos;
    if (rules.twoRule === 'add_multiplier') twoMultiplier = 1 + caughtTwos;
    if (rules.twoRule === 'add_cards') base += rules.twoCardBonus * caughtTwos;

    return {
        penalty: base * thresholdMultiplier * twoMultiplier,
        threshold,
        multiplier: thresholdMultiplier * twoMultiplier,
    };
}

function buildSummary(players, rounds, scoreMode, rules) {
    const summary = new Map(players.map(player => [player.id, {
        player_id: player.id,
        name: player.name,
        seat_index: player.seat_index,
        total_penalty: 0,
        caught_twos: 0,
        twos_captured: 0,
        wins: 0,
        rounds_played: 0,
        over_limit_count: 0,
        highest_penalty: null,
    }]));

    const decoratedRounds = rounds.map(round => {
        const decoratedResults = round.results.map(result => {
            const scoring = getPenalty(result, scoreMode, rules);
            const player = summary.get(result.player_id);
            player.total_penalty += scoring.penalty;
            player.caught_twos += Number(result.caught_twos);
            player.rounds_played += 1;
            if (scoring.threshold && scoring.multiplier > 1) player.over_limit_count += 1;
            if (!player.highest_penalty || scoring.penalty > player.highest_penalty.penalty) {
                player.highest_penalty = {
                    penalty: scoring.penalty,
                    remaining_cards: Number(result.remaining_cards),
                    caught_twos: Number(result.caught_twos),
                    threshold: scoring.threshold,
                };
            }
            return { ...result, ...scoring };
        });

        const winners = decoratedResults.filter(result => Number(result.remaining_cards) === 0);
        winners.forEach(winner => {
            const player = summary.get(winner.player_id);
            player.wins += 1;
            player.twos_captured += decoratedResults.reduce((total, result) => (
                result.player_id === winner.player_id ? total : total + Number(result.caught_twos)
            ), 0);
        });

        return { ...round, results: decoratedResults };
    });

    const rankings = Array.from(summary.values()).sort((a, b) => (
        a.total_penalty - b.total_penalty || a.seat_index - b.seat_index
    ));
    rankings.forEach((item, index) => {
        item.rank = index + 1;
        item.average_penalty = item.rounds_played > 0
            ? Math.round((item.total_penalty / item.rounds_played) * 10) / 10
            : 0;
    });
    return { rounds: decoratedRounds, summary: rankings };
}

module.exports = {
    buildSummary,
    normalizeRules,
    parseRules,
};
