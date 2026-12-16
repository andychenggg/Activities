// 掼蛋线下记分纯规则与全量重放引擎：复用 server/guandan-rules.js，不访问数据库。
const { RANK_ACE, rankLabel } = require('./guandan-cards');
const { applyHandResult, handOutcome, planTribute, teamOf } = require('./guandan-rules');

const INITIAL_LEVEL = 2;
const ACE_LEVEL = RANK_ACE; // 14
const RESET_A_FAIL_LIMIT = 3;
const FAIL_A_RULES = ['keep_a', 'reset_to_2'];

class ScoreRuleError extends Error {
    constructor(status, message, code = null, details = {}) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

function validateFailARule(rule) {
    if (!FAIL_A_RULES.includes(rule)) {
        throw new ScoreRuleError(400, '打 A 规则无效，仅支持 keep_a 或 reset_to_2', 'INVALID_FAIL_A_RULE');
    }
    return rule;
}

// 严格校验 rankings 必须是 0/1/2/3 四个座位的完整排列
function validateRankings(rankings) {
    if (!Array.isArray(rankings) || rankings.length !== 4) {
        throw new ScoreRuleError(400, '名次必须是 4 个座位的完整排列', 'INVALID_RANKINGS');
    }
    const seen = new Set();
    const normalized = [];
    for (let i = 0; i < 4; i += 1) {
        const seat = rankings[i];
        if (!Number.isInteger(seat) || seat < 0 || seat > 3) {
            throw new ScoreRuleError(400, '名次中的座位号必须是 0 到 3 的整数', 'INVALID_RANKINGS');
        }
        if (seen.has(seat)) {
            throw new ScoreRuleError(400, '名次中存在重复座位', 'INVALID_RANKINGS');
        }
        seen.add(seat);
        normalized.push(seat);
    }
    return normalized;
}

function seatDisplayName(seatIndex, seatNameMap) {
    if (seatNameMap && typeof seatNameMap[seatIndex] === 'string' && seatNameMap[seatIndex].trim()) {
        return seatNameMap[seatIndex].trim();
    }
    return `${seatIndex + 1}号位`;
}

// 复用 guandan-rules.js 的 handOutcome / planTribute 生成下一把进贡方向提示（不记录抗贡）：
// - 双下（升 3 级）：输方两人（三游、末游）向头游、二游进贡；
// - 队友三游（升 2 级）：输方末游向头游进贡；
// - 头游与末游同队（升 1 级）：由对方三游（输方最后出完者）向头游进贡。
function buildTributeHint(rankings, seatNameMap = null, { roundEnded = false, finishReason = null } = {}) {
    if (roundEnded) {
        const text = finishReason === 'manual' ? '本局已手动结束，无需进贡' : '本局已过 A 结束，无需进贡';
        return { type: 'none', payers: [], receivers: [], text };
    }
    if (!rankings) {
        return { type: 'none', payers: [], receivers: [], text: '' };
    }
    const order4 = validateRankings(rankings);
    const { doubleDown } = handOutcome(order4);
    const plan = planTribute(order4, null, INITIAL_LEVEL);
    const payers = plan.payers.map(seatIndex => ({
        seatIndex,
        displayName: seatDisplayName(seatIndex, seatNameMap),
    }));
    const receivers = plan.receivers.map(seatIndex => ({
        seatIndex,
        displayName: seatDisplayName(seatIndex, seatNameMap),
    }));
    if (doubleDown) {
        return {
            type: 'double',
            payers,
            receivers,
            text: `下把双贡：${payers[0].displayName}、${payers[1].displayName} → ${receivers[0].displayName}（大牌）、${receivers[1].displayName}（小牌）`,
        };
    }
    return {
        type: 'single',
        payers,
        receivers,
        text: `下把单贡：${payers[0].displayName} → ${receivers[0].displayName}`,
    };
}

function initialRoundState() {
    return {
        teamLevels: [INITIAL_LEVEL, INITIAL_LEVEL],
        currentPlayTeam: 0,
        currentPlayLevel: INITIAL_LEVEL,
        failACounts: [0, 0],
        winnerTeam: null,
    };
}

// 单把推进纯函数：包装 guandan-rules.js 的 handOutcome / applyHandResult，不改动原函数对线上的行为
function applyOfflineHandResult(state, rankings, failARule = 'keep_a', seatNameMap = null) {
    validateFailARule(failARule);
    const order4 = validateRankings(rankings);
    const { winnerTeam, upgrade, doubleDown } = handOutcome(order4);
    const playingTeam = state.currentPlayTeam;
    const playingLevel = state.teamLevels[playingTeam];
    const teamLevelsBefore = [state.teamLevels[0], state.teamLevels[1]];
    const failACountsBefore = [state.failACounts[0], state.failACounts[1]];

    const base = applyHandResult({ teamLevels: teamLevelsBefore, playingTeam }, order4);
    const nextLevels = [base.teamLevels[0], base.teamLevels[1]];
    const nextFailACounts = [failACountsBefore[0], failACountsBefore[1]];
    const passedA = base.gameWinner !== null;

    let failedATeam = null;
    let failACountAfter = null;
    let resetTo2 = false;

    if (playingLevel === ACE_LEVEL && !passedA) {
        failedATeam = playingTeam;
        nextFailACounts[playingTeam] += 1;
        failACountAfter = nextFailACounts[playingTeam];
        if (failARule === 'reset_to_2' && nextFailACounts[playingTeam] >= RESET_A_FAIL_LIMIT) {
            nextLevels[playingTeam] = INITIAL_LEVEL;
            nextFailACounts[playingTeam] = 0;
            resetTo2 = true;
        }
    }

    const nextPlayTeam = base.playingTeam;
    const nextPlayLevel = nextLevels[nextPlayTeam];
    const nextTributeHint = buildTributeHint(order4, seatNameMap, {
        roundEnded: passedA,
        finishReason: passedA ? 'passed_a' : null,
    });

    return {
        nextState: {
            teamLevels: nextLevels,
            currentPlayTeam: nextPlayTeam,
            currentPlayLevel: nextPlayLevel,
            failACounts: nextFailACounts,
            winnerTeam: base.gameWinner,
        },
        handDelta: {
            rankings: order4,
            playingTeam,
            playingLevel,
            winnerTeam,
            upgrade,
            doubleDown,
            teamLevelsBefore,
            teamLevelsAfter: nextLevels.slice(),
            passedA,
            failedATeam,
            failACountsBefore,
            failACountsAfter: nextFailACounts.slice(),
            failACountAfter,
            resetTo2,
            nextPlayTeam,
            nextPlayLevel,
            nextTributeHint,
        },
    };
}

// 从本局第 1 把开始按 handNumber 升序全量重放
function replayRound(hands, { failARule = 'keep_a', seatNameMap = null, manualFinished = false } = {}) {
    validateFailARule(failARule);
    const ordered = (hands || []).slice().sort((a, b) => Number(a.handNumber) - Number(b.handNumber));
    let state = initialRoundState();
    let wonHandNumber = null;
    let lastTributeHint = buildTributeHint(null, seatNameMap, { roundEnded: false });
    let activeHandCount = 0;
    const computedHands = [];

    for (const hand of ordered) {
        const rankings = Array.isArray(hand.rankings) ? hand.rankings : JSON.parse(hand.rankings_json);
        if (hand.status === 'voided') {
            computedHands.push({
                id: hand.id ?? null,
                handNumber: Number(hand.handNumber),
                status: 'voided',
                rankings,
                playingTeam: null,
                playingLevel: null,
                winnerTeam: null,
                upgrade: null,
                doubleDown: null,
                teamLevelsBefore: null,
                teamLevelsAfter: null,
                passedA: false,
                failedATeam: null,
                failACountsBefore: null,
                failACountsAfter: null,
                failACountAfter: null,
                resetTo2: false,
                nextPlayTeam: null,
                nextPlayLevel: null,
                nextTributeHint: null,
                createdAt: hand.createdAt ?? null,
                updatedAt: hand.updatedAt ?? null,
                voidedAt: hand.voidedAt ?? null,
            });
            continue;
        }

        if (wonHandNumber !== null) {
            throw new ScoreRuleError(
                400,
                `修改后第 ${wonHandNumber} 把已过 A 结束本局，但其后仍有第 ${hand.handNumber} 把记录，请先作废后面的把`,
                'HANDS_AFTER_GAME_WIN',
                { wonHandNumber, extraHandNumber: Number(hand.handNumber) },
            );
        }

        const { nextState, handDelta } = applyOfflineHandResult(state, rankings, failARule, seatNameMap);
        state = nextState;
        activeHandCount += 1;
        lastTributeHint = handDelta.nextTributeHint;
        if (handDelta.passedA) {
            wonHandNumber = Number(hand.handNumber);
        }

        computedHands.push({
            id: hand.id ?? null,
            handNumber: Number(hand.handNumber),
            status: 'active',
            rankings: handDelta.rankings,
            playingTeam: handDelta.playingTeam,
            playingLevel: handDelta.playingLevel,
            winnerTeam: handDelta.winnerTeam,
            upgrade: handDelta.upgrade,
            doubleDown: handDelta.doubleDown,
            teamLevelsBefore: handDelta.teamLevelsBefore,
            teamLevelsAfter: handDelta.teamLevelsAfter,
            passedA: handDelta.passedA,
            failedATeam: handDelta.failedATeam,
            failACountsBefore: handDelta.failACountsBefore,
            failACountsAfter: handDelta.failACountsAfter,
            failACountAfter: handDelta.failACountAfter,
            resetTo2: handDelta.resetTo2,
            nextPlayTeam: handDelta.nextPlayTeam,
            nextPlayLevel: handDelta.nextPlayLevel,
            nextTributeHint: handDelta.nextTributeHint,
            createdAt: hand.createdAt ?? null,
            updatedAt: hand.updatedAt ?? null,
            voidedAt: null,
        });
    }

    let status = 'playing';
    let finishReason = null;
    if (state.winnerTeam !== null) {
        status = 'finished';
        finishReason = 'passed_a';
    } else if (manualFinished) {
        status = 'finished';
        finishReason = 'manual';
        lastTributeHint = buildTributeHint(null, seatNameMap, { roundEnded: true, finishReason: 'manual' });
    }

    return {
        status,
        team0Level: state.teamLevels[0],
        team1Level: state.teamLevels[1],
        currentPlayTeam: state.currentPlayTeam,
        currentPlayLevel: state.teamLevels[state.currentPlayTeam],
        team0FailACount: state.failACounts[0],
        team1FailACount: state.failACounts[1],
        winnerTeam: state.winnerTeam,
        finishReason,
        nextTributeHint: lastTributeHint,
        hands: computedHands,
        activeHandCount,
    };
}

function summarizeRoundState(replay) {
    return {
        team0Level: replay.team0Level,
        team1Level: replay.team1Level,
        currentPlayTeam: replay.currentPlayTeam,
        currentPlayLevel: replay.currentPlayLevel,
        team0FailACount: replay.team0FailACount,
        team1FailACount: replay.team1FailACount,
        roundStatus: replay.status,
        winnerTeam: replay.winnerTeam,
        finishReason: replay.finishReason,
    };
}

function toPublicHandDelta(delta) {
    if (!delta) return null;
    return {
        rankings: delta.rankings,
        winnerTeam: delta.winnerTeam,
        upgrade: delta.upgrade,
        doubleDown: delta.doubleDown,
        passedA: delta.passedA,
        failedATeam: delta.failedATeam,
        failACountAfter: delta.failACountAfter ?? (delta.failedATeam !== null
            ? (delta.resetTo2 ? RESET_A_FAIL_LIMIT : delta.failACountsAfter[delta.failedATeam])
            : null),
        resetTo2: delta.resetTo2,
        nextPlayTeam: delta.nextPlayTeam,
        nextPlayLevel: delta.nextPlayLevel,
        nextTributeHint: delta.nextTributeHint,
    };
}

// 预览提案（纯计算，不落库）
function previewProposal(existingHands, spec, { failARule = 'keep_a', seatNameMap = null, manualFinished = false } = {}) {
    const beforeReplay = replayRound(existingHands, { failARule, seatNameMap, manualFinished });
    const type = spec?.type;

    if (type === 'record_hand') {
        if (beforeReplay.status !== 'playing') {
            throw new ScoreRuleError(409, '本局已结束，不能继续录把', 'ROUND_ALREADY_FINISHED');
        }
        const rankings = validateRankings(spec.rankings);
        const nextHandNumber = existingHands.reduce((max, item) => Math.max(max, Number(item.handNumber || 0)), 0) + 1;
        const nextHands = [
            ...existingHands,
            { id: null, handNumber: nextHandNumber, rankings, status: 'active' },
        ];
        const afterReplay = replayRound(nextHands, { failARule, seatNameMap, manualFinished: false });
        const recorded = afterReplay.hands[afterReplay.hands.length - 1];
        return {
            preview: {
                type,
                before: summarizeRoundState(beforeReplay),
                after: summarizeRoundState(afterReplay),
                handDelta: toPublicHandDelta(recorded),
                nextTributeHint: afterReplay.nextTributeHint,
                affectedHandCount: 1,
            },
            beforeReplay,
            afterReplay,
        };
    }

    if (type === 'edit_hand') {
        const rankings = validateRankings(spec.rankings);
        const targetId = Number(spec.targetHandId);
        const target = existingHands.find(h => Number(h.id) === targetId);
        if (!target) {
            throw new ScoreRuleError(404, '目标记录不存在', 'HAND_NOT_FOUND');
        }
        if (target.status !== 'active') {
            throw new ScoreRuleError(409, '已作废的记录不能修改', 'HAND_ALREADY_VOIDED');
        }
        const nextHands = existingHands.map(h => (
            Number(h.id) === targetId ? { ...h, rankings } : h
        ));
        const afterReplay = replayRound(nextHands, { failARule, seatNameMap, manualFinished });
        const edited = afterReplay.hands.find(h => Number(h.id) === targetId);
        const affectedHandCount = afterReplay.hands.filter(
            h => h.status === 'active' && Number(h.handNumber) >= Number(target.handNumber)
        ).length;
        return {
            preview: {
                type,
                before: summarizeRoundState(beforeReplay),
                after: summarizeRoundState(afterReplay),
                handDelta: toPublicHandDelta(edited),
                nextTributeHint: afterReplay.nextTributeHint,
                affectedHandCount,
            },
            beforeReplay,
            afterReplay,
        };
    }

    if (type === 'void_hand') {
        const targetId = Number(spec.targetHandId);
        const target = existingHands.find(h => Number(h.id) === targetId);
        if (!target) {
            throw new ScoreRuleError(404, '目标记录不存在', 'HAND_NOT_FOUND');
        }
        if (target.status !== 'active') {
            throw new ScoreRuleError(409, '该记录已经作废', 'HAND_ALREADY_VOIDED');
        }
        const nextHands = existingHands.map(h => (
            Number(h.id) === targetId ? { ...h, status: 'voided' } : h
        ));
        const afterReplay = replayRound(nextHands, { failARule, seatNameMap, manualFinished });
        const affectedHandCount = 1 + afterReplay.hands.filter(
            h => h.status === 'active' && Number(h.handNumber) > Number(target.handNumber)
        ).length;
        return {
            preview: {
                type,
                before: summarizeRoundState(beforeReplay),
                after: summarizeRoundState(afterReplay),
                handDelta: null,
                nextTributeHint: afterReplay.nextTributeHint,
                affectedHandCount,
            },
            beforeReplay,
            afterReplay,
        };
    }

    if (type === 'finish_round') {
        if (beforeReplay.status !== 'playing') {
            throw new ScoreRuleError(409, '本局已经结束', 'ROUND_ALREADY_FINISHED');
        }
        const afterReplay = replayRound(existingHands, { failARule, seatNameMap, manualFinished: true });
        return {
            preview: {
                type,
                before: summarizeRoundState(beforeReplay),
                after: summarizeRoundState(afterReplay),
                handDelta: null,
                nextTributeHint: afterReplay.nextTributeHint,
                affectedHandCount: 0,
            },
            beforeReplay,
            afterReplay,
        };
    }

    throw new ScoreRuleError(400, '提案类型无效', 'INVALID_PROPOSAL_TYPE');
}

function teamLabel(team) {
    return team === 0 ? '甲队' : '乙队';
}

function levelLabel(level) {
    return rankLabel(level);
}

module.exports = {
    ACE_LEVEL,
    FAIL_A_RULES,
    INITIAL_LEVEL,
    RESET_A_FAIL_LIMIT,
    ScoreRuleError,
    applyOfflineHandResult,
    buildTributeHint,
    initialRoundState,
    levelLabel,
    previewProposal,
    replayRound,
    summarizeRoundState,
    teamLabel,
    teamOf,
    validateFailARule,
    validateRankings,
};
