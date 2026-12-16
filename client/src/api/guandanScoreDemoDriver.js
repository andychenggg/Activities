// 仅开发环境且显式带 ?demo=1 时启用的本地演示数据源（生产构建不启用，默认严格走真实后端 API）。
// 返回数据结构、字段名、错误码与后端契约 feat/guandan-score-backend (781b4ef) 100% 一致。

import {
    FAIL_A_RULES,
    applyOfflineHandResult,
    levelLabel,
    normalizeAceRule,
    previewMutationReplay,
    replayHands,
    teamName,
    teamOf,
    validateFinishOrder,
} from "../utils/guandanScoreRules";

function nowIso() {
    return new Date().toISOString();
}

function makeEmptySeat(seatIndex) {
    return {
        seatIndex,
        team: teamOf(seatIndex),
        type: null,
        playerId: null,
        playerKey: null,
        userId: null,
        displayName: null,
        isOwner: false,
        isOffline: false,
    };
}

function makeHttpError(status, message, code = null, extra = {}) {
    const err = new Error(message);
    err.response = {
        status,
        data: { error: message, ...(code ? { code } : {}), ...extra },
    };
    return err;
}

function createSeedRooms() {
    const t0 = "2026-12-16T01:30:00.000Z";
    const t1 = "2026-12-16T01:45:00.000Z";
    const t2 = "2026-12-16T02:00:00.000Z";

    // 1. 大厅态房间（3 人入座含 1 线下席位 + 1 游客待审批认领申请）
    const lobbyRoom = {
        room: {
            id: 901,
            name: "周五客厅掼蛋局",
            status: "lobby",
            inviteCode: "demo-lobby-code-2026",
            failARule: FAIL_A_RULES.RESET_TO_2,
            revision: 4,
            createdBy: 1001,
            createdByName: "小明",
            createdAt: t0,
            updatedAt: t2,
            finishedAt: null,
        },
        seats: [
            { seatIndex: 0, team: 0, type: "user", playerId: 101, playerKey: "user:1001", userId: 1001, displayName: "小明", isOwner: true, isOffline: false },
            { seatIndex: 1, team: 1, type: "guest", playerId: 102, playerKey: "player:102", userId: null, displayName: "老王", isOwner: false, isOffline: false, _guestToken: "guest-tok-laowang" },
            { seatIndex: 2, team: 0, type: "offline", playerId: 103, playerKey: "player:103", userId: null, displayName: "张阿姨", isOwner: false, isOffline: true },
            makeEmptySeat(3),
        ],
        claimRequests: [
            {
                id: 701,
                seatIndex: 1,
                targetPlayerId: 102,
                targetDisplayName: "老王",
                note: "换手机重新打开链接",
                status: "pending",
                createdAt: t2,
                _claimSecret: "demo-claim-secret-701",
                _issuedGuestToken: null,
                _claimed: false,
            },
        ],
        currentRound: null,
        pendingProposal: null,
        rounds: [],
        auditLogs: [
            {
                id: 1,
                action: "room_created",
                roundId: null,
                proposalId: null,
                targetHandId: null,
                actorSeatIndex: 0,
                actorPlayerId: 101,
                actorName: "小明",
                summary: "小明创建了记分桌「周五客厅掼蛋局」",
                details: { failARule: FAIL_A_RULES.RESET_TO_2 },
                createdAt: t0,
            },
        ],
    };

    // 2. 进行中房间（第 2 局，打 A 三次不过退 2，甲队到 A 且失败 2/3 次，存在 1 条待确认提案，已有第 1 局战绩）
    const round1Seats = [
        { seatIndex: 0, team: 0, playerId: 201, playerKey: "user:1001", displayName: "小明", type: "user" },
        { seatIndex: 1, team: 1, playerId: 203, playerKey: "player:203", displayName: "小刚", type: "guest" },
        { seatIndex: 2, team: 0, playerId: 202, playerKey: "user:1002", displayName: "小红", type: "user" },
        { seatIndex: 3, team: 1, playerId: 204, playerKey: "player:204", displayName: "小美", type: "offline" },
    ];
    const round2Seats = [
        { seatIndex: 0, team: 0, playerId: 201, playerKey: "user:1001", displayName: "小明", type: "user" },
        { seatIndex: 1, team: 1, playerId: 202, playerKey: "user:1002", displayName: "小红", type: "user" },
        { seatIndex: 2, team: 0, playerId: 203, playerKey: "player:203", displayName: "小刚", type: "guest" },
        { seatIndex: 3, team: 1, playerId: 204, playerKey: "player:204", displayName: "小美", type: "offline" },
    ];

    const playingRoom = {
        room: {
            id: 902,
            name: "周末老友记掼蛋",
            status: "playing",
            inviteCode: "demo-playing-code-2026",
            failARule: FAIL_A_RULES.RESET_TO_2,
            revision: 15,
            createdBy: 1001,
            createdByName: "小明",
            createdAt: t0,
            updatedAt: t2,
            finishedAt: null,
        },
        seats: [
            { seatIndex: 0, team: 0, type: "user", playerId: 201, playerKey: "user:1001", userId: 1001, displayName: "小明", isOwner: true, isOffline: false },
            { seatIndex: 1, team: 1, type: "user", playerId: 202, playerKey: "user:1002", userId: 1002, displayName: "小红", isOwner: false, isOffline: false },
            { seatIndex: 2, team: 0, type: "guest", playerId: 203, playerKey: "player:203", userId: null, displayName: "小刚", isOwner: false, isOffline: false, _guestToken: "guest-tok-xiaogang" },
            { seatIndex: 3, team: 1, type: "offline", playerId: 204, playerKey: "player:204", userId: null, displayName: "小美", isOwner: false, isOffline: true },
        ],
        claimRequests: [],
        rounds: [
            {
                id: 501,
                roundNumber: 1,
                status: "finished",
                finishReason: "passed_a",
                winnerTeam: 0,
                seats: round1Seats,
                hands: [
                    { id: 1001, handNumber: 1, status: "active", rankings: [0, 2, 1, 3], createdAt: t0, updatedAt: t0, voidedAt: null },
                    { id: 1002, handNumber: 2, status: "active", rankings: [0, 2, 1, 3], createdAt: t0, updatedAt: t0, voidedAt: null },
                    { id: 1003, handNumber: 3, status: "active", rankings: [0, 2, 1, 3], createdAt: t0, updatedAt: t0, voidedAt: null },
                    { id: 1004, handNumber: 4, status: "active", rankings: [0, 2, 1, 3], createdAt: t0, updatedAt: t0, voidedAt: null },
                    { id: 1005, handNumber: 5, status: "active", rankings: [0, 1, 2, 3], createdAt: t0, updatedAt: t0, voidedAt: null },
                ],
                createdAt: t0,
                finishedAt: t1,
            },
            {
                id: 502,
                roundNumber: 2,
                status: "playing",
                finishReason: null,
                winnerTeam: null,
                seats: round2Seats,
                hands: [
                    { id: 2001, handNumber: 1, status: "active", rankings: [0, 2, 1, 3], createdAt: t1, updatedAt: t1, voidedAt: null },
                    { id: 2002, handNumber: 2, status: "active", rankings: [0, 2, 1, 3], createdAt: t1, updatedAt: t1, voidedAt: null },
                    { id: 2003, handNumber: 3, status: "active", rankings: [0, 2, 1, 3], createdAt: t1, updatedAt: t1, voidedAt: null },
                    { id: 2004, handNumber: 4, status: "active", rankings: [0, 2, 1, 3], createdAt: t1, updatedAt: t1, voidedAt: null },
                    { id: 2005, handNumber: 5, status: "active", rankings: [0, 1, 3, 2], createdAt: t2, updatedAt: t2, voidedAt: null },
                ],
                createdAt: t1,
                finishedAt: null,
            },
        ],
        currentRoundId: 502,
        pendingProposal: {
            id: 301,
            version: 1,
            type: "record_hand",
            roundId: 502,
            targetHandId: null,
            payload: { rankings: [0, 1, 2, 3], reason: "" },
            proposedBySeat: 2,
            proposedByPlayerId: 203,
            proposedByName: "小刚",
            confirmations: [
                { seatIndex: 2, playerId: 203, displayName: "小刚", confirmedAt: t2, isProxy: false, proxyByPlayerId: null, proxyByName: null },
            ],
            createdAt: t2,
            updatedAt: t2,
        },
        auditLogs: [
            {
                id: 402,
                action: "proposal_approved",
                roundId: 502,
                proposalId: 299,
                targetHandId: 2005,
                actorSeatIndex: 1,
                actorPlayerId: 202,
                actorName: "小红",
                summary: "修改第 5 把生效（甲队打 A 第 1 次未过，含房主代确认：小美）",
                details: {
                    proposalType: "edit_hand",
                    proposalVersion: 1,
                    handNumber: 5,
                    proposedByName: "小红",
                    confirmations: [
                        { seatIndex: 0, displayName: "小明", isProxy: false, proxyByName: null, label: "本人确认" },
                        { seatIndex: 1, displayName: "小红", isProxy: false, proxyByName: null, label: "本人确认" },
                        { seatIndex: 2, displayName: "小刚", isProxy: false, proxyByName: null, label: "本人确认" },
                        { seatIndex: 3, displayName: "小美", isProxy: true, proxyByName: "小明", label: "房主代确认" },
                    ],
                    before: { team0Level: 14, team1Level: 2, currentPlayTeam: 0, currentPlayLevel: 14, rankings: [0, 3, 1, 2] },
                    after: { team0Level: 14, team1Level: 2, currentPlayTeam: 0, currentPlayLevel: 14, rankings: [0, 1, 3, 2] },
                    rejectReason: null,
                },
                createdAt: t2,
            },
            {
                id: 401,
                action: "proposal_rejected",
                roundId: 502,
                proposalId: 298,
                targetHandId: null,
                actorSeatIndex: 1,
                actorPlayerId: 202,
                actorName: "小红",
                summary: "小红驳回了小刚提交的「录一把」提案",
                details: {
                    proposalType: "record_hand",
                    proposalVersion: 1,
                    proposedByName: "小刚",
                    confirmations: [],
                    before: null,
                    after: null,
                    rejectReason: "二游和三游顺序记反了",
                },
                createdAt: t1,
            },
        ],
    };

    // 3. 已结束只读战绩房间
    const finishedRoom = {
        room: {
            id: 903,
            name: "周六家庭掼蛋赛",
            status: "finished",
            inviteCode: "demo-finished-code-2026",
            failARule: FAIL_A_RULES.KEEP_A,
            revision: 28,
            createdBy: 1001,
            createdByName: "小明",
            createdAt: t0,
            updatedAt: t2,
            finishedAt: t2,
        },
        seats: playingRoom.seats.map(s => ({ ...s })),
        claimRequests: [],
        rounds: [
            playingRoom.rounds[0],
            {
                id: 602,
                roundNumber: 2,
                status: "finished",
                finishReason: "passed_a",
                winnerTeam: 0,
                seats: round2Seats,
                hands: [
                    { id: 3001, handNumber: 1, status: "active", rankings: [0, 2, 1, 3], createdAt: t1, updatedAt: t1, voidedAt: null },
                    { id: 3002, handNumber: 2, status: "active", rankings: [0, 2, 1, 3], createdAt: t1, updatedAt: t1, voidedAt: null },
                    { id: 3003, handNumber: 3, status: "active", rankings: [0, 2, 1, 3], createdAt: t1, updatedAt: t1, voidedAt: null },
                    { id: 3004, handNumber: 4, status: "active", rankings: [0, 2, 1, 3], createdAt: t1, updatedAt: t1, voidedAt: null },
                    { id: 3005, handNumber: 5, status: "active", rankings: [0, 2, 1, 3], createdAt: t2, updatedAt: t2, voidedAt: null },
                ],
                createdAt: t1,
                finishedAt: t2,
            },
        ],
        currentRoundId: 602,
        pendingProposal: null,
        auditLogs: [
            {
                id: 501,
                action: "room_finished",
                roundId: 602,
                proposalId: null,
                targetHandId: null,
                actorSeatIndex: 0,
                actorPlayerId: 201,
                actorName: "小明",
                summary: "房主小明结束了整场牌局，邀请链接已切换为只读战绩",
                details: {},
                createdAt: t2,
            },
        ],
    };

    return { 901: lobbyRoom, 902: playingRoom, 903: finishedRoom };
}

let store = createSeedRooms();
let seqId = 4000;

function computeRoundDetail(round, failARule) {
    if (!round) return null;
    const replayed = replayHands(round.hands, failARule, round.seats);
    const hands = replayed.steps.map(step => {
        if (step.voided) {
            return {
                id: step.id,
                handNumber: step.handNumber,
                status: "voided",
                rankings: step.rankings,
                playingTeam: null,
                playingLevel: null,
                winnerTeam: null,
                upgrade: null,
                doubleDown: null,
                teamLevelsBefore: null,
                teamLevelsAfter: null,
                passedA: null,
                failedATeam: null,
                failACountsBefore: null,
                failACountsAfter: null,
                resetTo2: null,
                nextPlayTeam: null,
                nextPlayLevel: null,
                nextTributeHint: null,
                createdAt: step.raw?.createdAt || null,
                updatedAt: step.raw?.updatedAt || null,
                voidedAt: step.raw?.voidedAt || null,
            };
        }
        return {
            id: step.id,
            handNumber: step.handNumber,
            status: "active",
            rankings: step.rankings,
            playingTeam: step.playingTeamBefore,
            playingLevel: step.levelBefore,
            winnerTeam: step.winnerTeam,
            upgrade: step.upgrade,
            doubleDown: step.doubleDown,
            teamLevelsBefore: step.teamLevelsBefore,
            teamLevelsAfter: step.teamLevelsAfter,
            passedA: step.passedAce,
            failedATeam: step.aceFailedTeam,
            failACountsBefore: step.aceFailCountsBefore,
            failACountsAfter: step.aceFailCountsAfter,
            failACountAfter: step.aceFailed ? step.aceFailCountReached : null,
            resetTo2: step.aceResetToTwo,
            nextPlayTeam: step.playingTeamAfter,
            nextPlayLevel: step.nextLevel,
            nextTributeHint: step.tributeHint,
            createdAt: step.raw?.createdAt || null,
            updatedAt: step.raw?.updatedAt || null,
            voidedAt: null,
        };
    });

    const fs = replayed.finalState;
    const isFinished = round.status === "finished" || fs.gameWinner !== null;
    const winnerTeam = round.finishReason === "manual" ? null : (round.winnerTeam ?? fs.gameWinner);

    return {
        id: round.id,
        roundNumber: round.roundNumber,
        status: isFinished ? "finished" : "playing",
        team0Level: fs.teamLevels[0],
        team1Level: fs.teamLevels[1],
        currentPlayTeam: fs.playingTeam,
        currentPlayLevel: fs.currentLevel,
        team0FailACount: fs.aceFailCounts[0],
        team1FailACount: fs.aceFailCounts[1],
        winnerTeam,
        finishReason: round.finishReason || (fs.gameWinner !== null ? "passed_a" : null),
        seats: round.seats,
        nextTributeHint: isFinished
            ? { type: "none", payers: [], receivers: [], text: "", antiTributeText: "" }
            : fs.lastTributeHint,
        hands,
        createdAt: round.createdAt,
        finishedAt: round.finishedAt,
    };
}

function buildPreview(rec, { type, rankings, targetHandId }) {
    const curRaw = rec.rounds.find(r => r.id === rec.currentRoundId);
    if (!curRaw) throw makeHttpError(409, "当前没有进行中的牌局");
    const cur = computeRoundDetail(curRaw, rec.room.failARule);
    const before = {
        team0Level: cur.team0Level,
        team1Level: cur.team1Level,
        currentPlayTeam: cur.currentPlayTeam,
        currentPlayLevel: cur.currentPlayLevel,
        team0FailACount: cur.team0FailACount,
        team1FailACount: cur.team1FailACount,
        roundStatus: cur.status,
        winnerTeam: cur.winnerTeam,
    };

    if (type === "finish_round") {
        if (cur.status !== "playing") throw makeHttpError(409, "本局已结束");
        return {
            type,
            before,
            after: { ...before, roundStatus: "finished", winnerTeam: null, finishReason: "manual" },
            handDelta: null,
            nextTributeHint: { type: "none", payers: [], receivers: [], text: "", antiTributeText: "" },
            affectedHandCount: 0,
        };
    }

    if (type === "record_hand") {
        if (cur.status !== "playing") throw makeHttpError(409, "本局已结束");
        const check = validateFinishOrder(rankings);
        if (!check.valid) throw makeHttpError(400, check.error, "INVALID_RANKINGS");
        const step = applyOfflineHandResult(
            {
                teamLevels: [cur.team0Level, cur.team1Level],
                playingTeam: cur.currentPlayTeam,
                aceFailCounts: [cur.team0FailACount, cur.team1FailACount],
            },
            check.order,
            rec.room.failARule,
            cur.seats,
        );
        return {
            type,
            before,
            after: {
                team0Level: step.teamLevelsAfter[0],
                team1Level: step.teamLevelsAfter[1],
                currentPlayTeam: step.playingTeamAfter,
                currentPlayLevel: step.nextLevel,
                team0FailACount: step.aceFailCountsAfter[0],
                team1FailACount: step.aceFailCountsAfter[1],
                roundStatus: step.gameWinner !== null ? "finished" : "playing",
                winnerTeam: step.gameWinner,
                finishReason: step.gameWinner !== null ? "passed_a" : null,
            },
            handDelta: {
                rankings: check.order,
                winnerTeam: step.winnerTeam,
                upgrade: step.upgrade,
                doubleDown: step.doubleDown,
                passedA: step.passedAce,
                failedATeam: step.aceFailedTeam,
                failACountAfter: step.aceFailed ? step.aceFailCountReached : null,
                resetTo2: step.aceResetToTwo,
                nextPlayTeam: step.playingTeamAfter,
                nextPlayLevel: step.nextLevel,
                nextTributeHint: step.tributeHint,
            },
            nextTributeHint: step.tributeHint,
            affectedHandCount: 1,
        };
    }

    if (type === "edit_hand" || type === "void_hand") {
        const target = curRaw.hands.find(h => String(h.id) === String(targetHandId));
        if (!target) throw makeHttpError(404, "目标把次不存在");
        if (target.status === "voided") throw makeHttpError(409, "该把已作废");
        if (type === "edit_hand") {
            const check = validateFinishOrder(rankings);
            if (!check.valid) throw makeHttpError(400, check.error, "INVALID_RANKINGS");
        }
        const sim = previewMutationReplay(
            curRaw.hands,
            { type, targetHandId, rankings },
            rec.room.failARule,
            curRaw.seats,
        );
        if (!sim.valid) {
            throw makeHttpError(400, sim.error || "重放冲突", sim.conflict?.code || "HANDS_AFTER_GAME_WIN");
        }
        const fs = sim.after.finalState;
        return {
            type,
            before,
            after: {
                team0Level: fs.teamLevels[0],
                team1Level: fs.teamLevels[1],
                currentPlayTeam: fs.playingTeam,
                currentPlayLevel: fs.currentLevel,
                team0FailACount: fs.aceFailCounts[0],
                team1FailACount: fs.aceFailCounts[1],
                roundStatus: fs.gameWinner !== null ? "finished" : "playing",
                winnerTeam: fs.gameWinner,
                finishReason: fs.gameWinner !== null ? "passed_a" : null,
            },
            handDelta: null,
            nextTributeHint: fs.lastTributeHint,
            affectedHandCount: curRaw.hands.filter(h => h.status === "active" && h.handNumber >= target.handNumber).length,
        };
    }

    throw makeHttpError(400, "不支持的提案类型");
}

function buildPlayerStats(rec) {
    const map = new Map();
    const ensure = (p) => {
        if (!map.has(p.playerKey)) {
            map.set(p.playerKey, {
                playerId: p.playerId,
                playerKey: p.playerKey,
                displayName: p.displayName,
                type: p.type || "guest",
                userId: p.userId ?? null,
                currentSeatIndex: null,
                wins: 0,
                roundsPlayed: 0,
            });
        }
        return map.get(p.playerKey);
    };

    for (const s of rec.seats) {
        if (s.type) {
            const st = ensure(s);
            st.currentSeatIndex = s.seatIndex;
        }
    }

    for (const rRaw of rec.rounds) {
        const rd = computeRoundDetail(rRaw, rec.room.failARule);
        if (rd.status !== "finished") continue;
        for (const s of rd.seats) {
            const st = ensure(s);
            st.roundsPlayed += 1;
            if (rd.winnerTeam !== null && s.team === rd.winnerTeam) {
                st.wins += 1;
            }
        }
    }

    return [...map.values()].sort((a, b) => b.wins - a.wins || a.displayName.localeCompare(b.displayName, "zh-CN"));
}

function buildSnapshot(rec, { isPublic = false, guestToken = "" } = {}) {
    let me;
    if (!isPublic) {
        const hostSeat = rec.seats.find(s => s.isOwner);
        me = {
            role: "owner",
            seatIndex: hostSeat ? hostSeat.seatIndex : 0,
            playerId: hostSeat ? hostSeat.playerId : 101,
            playerKey: hostSeat ? hostSeat.playerKey : "user:1001",
            displayName: hostSeat ? hostSeat.displayName : "小明",
            loggedIn: true,
            canManage: true,
            canProxyConfirm: true,
            guestTokenInvalid: false,
        };
    } else if (guestToken) {
        const matched = rec.seats.find(s => s.type === "guest" && s._guestToken === guestToken);
        if (matched) {
            me = {
                role: "guest",
                seatIndex: matched.seatIndex,
                playerId: matched.playerId,
                playerKey: matched.playerKey,
                displayName: matched.displayName,
                loggedIn: false,
                canManage: false,
                canProxyConfirm: false,
                guestTokenInvalid: false,
            };
        } else {
            me = {
                role: "viewer",
                seatIndex: null,
                playerId: null,
                playerKey: null,
                displayName: null,
                loggedIn: false,
                canManage: false,
                canProxyConfirm: false,
                guestTokenInvalid: true,
            };
        }
    } else {
        me = {
            role: "viewer",
            seatIndex: null,
            playerId: null,
            playerKey: null,
            displayName: null,
            loggedIn: false,
            canManage: false,
            canProxyConfirm: false,
            guestTokenInvalid: false,
        };
    }

    const currentRoundRaw = rec.rounds.find(r => r.id === rec.currentRoundId) || null;
    const currentRound = computeRoundDetail(currentRoundRaw, rec.room.failARule);
    const allSeated = rec.seats.every(s => s.type !== null);
    const canManageSeats = rec.room.status !== "finished"
        && (!currentRound || currentRound.status === "finished")
        && !rec.pendingProposal;
    const canStartRound = canManageSeats && allSeated;

    let pendingProposal = null;
    if (rec.pendingProposal) {
        const p = rec.pendingProposal;
        const confirmedSet = new Set(p.confirmations.map(c => c.seatIndex));
        let preview = null;
        try {
            preview = buildPreview(rec, { type: p.type, rankings: p.payload.rankings, targetHandId: p.targetHandId });
        } catch {
            preview = null;
        }
        pendingProposal = {
            id: p.id,
            version: p.version,
            type: p.type,
            roundId: p.roundId,
            targetHandId: p.targetHandId,
            payload: { ...p.payload },
            preview,
            proposedBySeat: p.proposedBySeat,
            proposedByPlayerId: p.proposedByPlayerId,
            proposedByName: p.proposedByName,
            confirmations: p.confirmations.map(c => ({ ...c })),
            requiredSeats: [0, 1, 2, 3],
            pendingSeats: [0, 1, 2, 3].filter(s => !confirmedSet.has(s)),
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
        };
    }

    const rounds = rec.rounds.map(rRaw => {
        const rd = computeRoundDetail(rRaw, rec.room.failARule);
        return {
            id: rd.id,
            roundNumber: rd.roundNumber,
            status: rd.status,
            team0Level: rd.team0Level,
            team1Level: rd.team1Level,
            team0FailACount: rd.team0FailACount,
            team1FailACount: rd.team1FailACount,
            winnerTeam: rd.winnerTeam,
            finishReason: rd.finishReason,
            handCount: rd.hands.filter(h => h.status === "active").length,
            seats: rd.seats,
            createdAt: rd.createdAt,
            finishedAt: rd.finishedAt,
        };
    });

    return {
        unchanged: false,
        room: {
            ...rec.room,
            canManageSeats,
            canStartRound,
        },
        me,
        seats: rec.seats.map(s => ({
            seatIndex: s.seatIndex,
            team: s.team,
            type: s.type,
            playerId: s.playerId,
            playerKey: s.playerKey,
            userId: s.userId,
            displayName: s.displayName,
            isOwner: s.isOwner,
            isOffline: s.isOffline,
            isMe: me.seatIndex === s.seatIndex,
        })),
        claimRequests: rec.claimRequests
            .filter(c => c.status === "pending")
            .map(c => ({
                id: c.id,
                seatIndex: c.seatIndex,
                targetPlayerId: c.targetPlayerId,
                targetDisplayName: c.targetDisplayName,
                note: c.note,
                status: c.status,
                createdAt: c.createdAt,
            })),
        currentRound,
        pendingProposal,
        rounds,
        playerStats: buildPlayerStats(rec),
        auditLogs: rec.auditLogs.slice(),
    };
}

function findRoom(id) {
    const rec = store[Number(id)] || store[String(id)];
    if (!rec) throw makeHttpError(404, "记分桌不存在");
    return rec;
}

function findInvite(inviteCode) {
    const rec = Object.values(store).find(r => r.room.inviteCode === inviteCode);
    if (!rec) throw makeHttpError(404, "邀请链接不存在或已重置");
    return rec;
}

function resolveActor(rec, guestToken) {
    if (guestToken) {
        const seat = rec.seats.find(s => s.type === "guest" && s._guestToken === guestToken);
        if (!seat) throw makeHttpError(403, "游客令牌已失效，请重新认领座位", "GUEST_TOKEN_INVALID");
        return { seat, isOwner: false };
    }
    const hostSeat = rec.seats.find(s => s.isOwner) || rec.seats[0];
    return { seat: hostSeat, isOwner: true };
}

function tryFinalizeProposal(rec, actor) {
    const p = rec.pendingProposal;
    if (!p) return false;
    if (p.confirmations.length < 4) return false;

    const preview = buildPreview(rec, { type: p.type, rankings: p.payload.rankings, targetHandId: p.targetHandId });
    const curRaw = rec.rounds.find(r => r.id === p.roundId);
    const now = nowIso();
    let targetHandId = p.targetHandId;
    let handNumber = null;
    let beforeRankings = null;
    let afterRankings = null;

    if (p.type === "record_hand") {
        const nextNum = curRaw.hands.length + 1;
        const newHand = {
            id: ++seqId,
            handNumber: nextNum,
            status: "active",
            rankings: p.payload.rankings.slice(),
            createdAt: now,
            updatedAt: now,
            voidedAt: null,
        };
        curRaw.hands.push(newHand);
        targetHandId = newHand.id;
        handNumber = nextNum;
        afterRankings = newHand.rankings.slice();
    } else if (p.type === "edit_hand") {
        const h = curRaw.hands.find(item => String(item.id) === String(p.targetHandId));
        if (h) {
            handNumber = h.handNumber;
            beforeRankings = h.rankings.slice();
            h.rankings = p.payload.rankings.slice();
            h.updatedAt = now;
            afterRankings = h.rankings.slice();
        }
    } else if (p.type === "void_hand") {
        const h = curRaw.hands.find(item => String(item.id) === String(p.targetHandId));
        if (h) {
            handNumber = h.handNumber;
            beforeRankings = h.rankings.slice();
            h.status = "voided";
            h.voidedAt = now;
            h.updatedAt = now;
        }
    } else if (p.type === "finish_round") {
        curRaw.status = "finished";
        curRaw.finishReason = "manual";
        curRaw.winnerTeam = null;
        curRaw.finishedAt = now;
    }

    if (p.type !== "finish_round") {
        const replayed = replayHands(curRaw.hands, rec.room.failARule, curRaw.seats);
        if (replayed.finalState.gameWinner !== null) {
            curRaw.status = "finished";
            curRaw.finishReason = "passed_a";
            curRaw.winnerTeam = replayed.finalState.gameWinner;
            curRaw.finishedAt = now;
        } else {
            curRaw.status = "playing";
            curRaw.finishReason = null;
            curRaw.winnerTeam = null;
            curRaw.finishedAt = null;
        }
    }

    const proxyNames = p.confirmations.filter(c => c.isProxy).map(c => c.displayName);
    const proxySuffix = proxyNames.length ? `（含房主代确认：${proxyNames.join("、")}）` : "";
    const actionLabel = p.type === "record_hand"
        ? `录第 ${handNumber} 把生效：${teamName(preview.handDelta?.winnerTeam)}升 ${preview.handDelta?.upgrade} 级 → 甲 ${levelLabel(preview.after.team0Level)} / 乙 ${levelLabel(preview.after.team1Level)}`
        : p.type === "edit_hand"
            ? `修改第 ${handNumber} 把生效并完成重放`
            : p.type === "void_hand"
                ? `作废第 ${handNumber} 把生效并完成重放`
                : `手动结束第 ${curRaw.roundNumber} 局生效`;

    rec.auditLogs.unshift({
        id: ++seqId,
        action: "proposal_approved",
        roundId: curRaw.id,
        proposalId: p.id,
        targetHandId,
        actorSeatIndex: actor.seat.seatIndex,
        actorPlayerId: actor.seat.playerId,
        actorName: actor.seat.displayName,
        summary: `${actionLabel}${proxySuffix}`,
        details: {
            proposalType: p.type,
            proposalVersion: p.version,
            handNumber,
            proposedByName: p.proposedByName,
            confirmations: p.confirmations.map(c => ({
                seatIndex: c.seatIndex,
                displayName: c.displayName,
                isProxy: c.isProxy,
                proxyByName: c.proxyByName,
                label: c.isProxy ? "房主代确认" : "本人确认",
            })),
            before: { ...preview.before, rankings: beforeRankings, isVoided: false },
            after: { ...preview.after, rankings: afterRankings, isVoided: p.type === "void_hand" },
            rejectReason: null,
        },
        createdAt: now,
    });

    rec.pendingProposal = null;
    return true;
}

export const guandanScoreDemoDriver = {
    reset() {
        store = createSeedRooms();
    },

    async listRooms() {
        const list = Object.values(store).map(rec => {
            const curRaw = rec.rounds.find(r => r.id === rec.currentRoundId) || null;
            const cur = computeRoundDetail(curRaw, rec.room.failARule);
            return {
                id: rec.room.id,
                name: rec.room.name,
                status: rec.room.status,
                failARule: rec.room.failARule,
                isOwner: true,
                seatCount: rec.seats.filter(s => s.type !== null).length,
                roundCount: rec.rounds.length,
                currentRound: cur ? {
                    roundNumber: cur.roundNumber,
                    status: cur.status,
                    team0Level: cur.team0Level,
                    team1Level: cur.team1Level,
                    winnerTeam: cur.winnerTeam,
                } : null,
                createdAt: rec.room.createdAt,
                updatedAt: rec.room.updatedAt,
                finishedAt: rec.room.finishedAt,
            };
        });
        return { data: list };
    },

    async createRoom({ name, failARule }) {
        const id = ++seqId;
        const now = nowIso();
        const rule = normalizeAceRule(failARule);
        const rec = {
            room: {
                id,
                name: String(name || "").trim() || "掼蛋记分桌",
                status: "lobby",
                inviteCode: `demo-code-${id}`,
                failARule: rule,
                revision: 1,
                createdBy: 1001,
                createdByName: "小明",
                createdAt: now,
                updatedAt: now,
                finishedAt: null,
            },
            seats: [
                { seatIndex: 0, team: 0, type: "user", playerId: ++seqId, playerKey: "user:1001", userId: 1001, displayName: "小明", isOwner: true, isOffline: false },
                makeEmptySeat(1),
                makeEmptySeat(2),
                makeEmptySeat(3),
            ],
            claimRequests: [],
            rounds: [],
            currentRoundId: null,
            pendingProposal: null,
            auditLogs: [
                { id: ++seqId, action: "room_created", roundId: null, proposalId: null, targetHandId: null, actorSeatIndex: 0, actorPlayerId: 1001, actorName: "小明", summary: "创建记分桌", details: { failARule: rule }, createdAt: now },
            ],
        };
        store[id] = rec;
        return { data: buildSnapshot(rec) };
    },

    async getRoom(id, { sinceRevision, guestToken } = {}) {
        const rec = findRoom(id);
        if (guestToken) {
            const ok = rec.seats.some(s => s.type === "guest" && s._guestToken === guestToken);
            if (!ok) throw makeHttpError(403, "游客令牌已失效", "GUEST_TOKEN_INVALID");
        }
        if (sinceRevision !== undefined && sinceRevision !== null && Number(sinceRevision) === rec.room.revision) {
            return { data: { unchanged: true, revision: rec.room.revision } };
        }
        return { data: buildSnapshot(rec, { isPublic: Boolean(guestToken), guestToken }) };
    },

    async getInvite(inviteCode, { sinceRevision, guestToken } = {}) {
        const rec = findInvite(inviteCode);
        const invalidGuest = Boolean(guestToken && !rec.seats.some(s => s.type === "guest" && s._guestToken === guestToken));
        if (!invalidGuest && sinceRevision !== undefined && sinceRevision !== null && Number(sinceRevision) === rec.room.revision) {
            return { data: { unchanged: true, revision: rec.room.revision } };
        }
        return { data: buildSnapshot(rec, { isPublic: true, guestToken }) };
    },

    async getRoundDetail({ roomId, inviteCode, roundId }) {
        const rec = inviteCode ? findInvite(inviteCode) : findRoom(roomId);
        const rRaw = rec.rounds.find(r => String(r.id) === String(roundId));
        if (!rRaw) throw makeHttpError(404, "该局记录不存在");
        return { data: computeRoundDetail(rRaw, rec.room.failARule) };
    },

    async resetInvite(roomId) {
        const rec = findRoom(roomId);
        if (rec.room.status === "finished") throw makeHttpError(409, "整场已结束");
        rec.room.inviteCode = `demo-reset-${++seqId}`;
        rec.room.revision += 1;
        rec.room.updatedAt = nowIso();
        return { data: { inviteCode: rec.room.inviteCode, revision: rec.room.revision, snapshot: buildSnapshot(rec) } };
    },

    async joinInvite(inviteCode, { seatIndex, displayName, guestToken }) {
        const rec = findInvite(inviteCode);
        const snap = buildSnapshot(rec, { isPublic: true, guestToken });
        if (!snap.room.canManageSeats) throw makeHttpError(409, "当前不在入座阶段");
        const targetIdx = seatIndex !== undefined && seatIndex !== null
            ? Number(seatIndex)
            : rec.seats.findIndex(s => s.type === null);
        if (targetIdx < 0 || targetIdx > 3 || rec.seats[targetIdx].type !== null) {
            throw makeHttpError(409, "该座位已被占用或已满 4 人");
        }
        const name = String(displayName || "").trim();
        if (!name) throw makeHttpError(400, "请输入昵称");
        const newGuestToken = `guest-tok-${++seqId}`;
        const playerId = ++seqId;
        rec.seats[targetIdx] = {
            seatIndex: targetIdx,
            team: teamOf(targetIdx),
            type: "guest",
            playerId,
            playerKey: `player:${playerId}`,
            userId: null,
            displayName: name,
            isOwner: false,
            isOffline: false,
            _guestToken: newGuestToken,
        };
        rec.room.revision += 1;
        rec.room.updatedAt = nowIso();
        return {
            data: {
                roomId: rec.room.id,
                seatIndex: targetIdx,
                playerId,
                guestToken: newGuestToken,
                snapshot: buildSnapshot(rec, { isPublic: true, guestToken: newGuestToken }),
            },
        };
    },

    async swapSeats(roomId, { fromSeat, toSeat }) {
        const rec = findRoom(roomId);
        const a = { ...rec.seats[fromSeat], seatIndex: toSeat, team: teamOf(toSeat) };
        const b = { ...rec.seats[toSeat], seatIndex: fromSeat, team: teamOf(fromSeat) };
        rec.seats[toSeat] = a;
        rec.seats[fromSeat] = b;
        rec.room.revision += 1;
        rec.room.updatedAt = nowIso();
        return { data: buildSnapshot(rec) };
    },

    async kickSeat(roomId, seatIndex) {
        const rec = findRoom(roomId);
        if (rec.seats[seatIndex]?.isOwner) throw makeHttpError(400, "不能移出房主自己");
        rec.seats[seatIndex] = makeEmptySeat(seatIndex);
        rec.room.revision += 1;
        rec.room.updatedAt = nowIso();
        return { data: buildSnapshot(rec) };
    },

    async addOfflineSeat(roomId, { seatIndex, displayName }) {
        const rec = findRoom(roomId);
        const idx = seatIndex !== undefined && seatIndex !== null
            ? Number(seatIndex)
            : rec.seats.findIndex(s => s.type === null);
        if (idx < 0 || idx > 3 || rec.seats[idx].type !== null) throw makeHttpError(409, "该座位已有玩家");
        const name = String(displayName || "").trim();
        if (!name) throw makeHttpError(400, "请输入昵称");
        const pid = ++seqId;
        rec.seats[idx] = {
            seatIndex: idx,
            team: teamOf(idx),
            type: "offline",
            playerId: pid,
            playerKey: `player:${pid}`,
            userId: null,
            displayName: name,
            isOwner: false,
            isOffline: true,
        };
        rec.room.revision += 1;
        rec.room.updatedAt = nowIso();
        return { data: buildSnapshot(rec) };
    },

    async removeOfflineSeat(roomId, seatIndex) {
        const rec = findRoom(roomId);
        if (!rec.seats[seatIndex]?.isOffline) throw makeHttpError(400, "目标不是线下席位");
        rec.seats[seatIndex] = makeEmptySeat(seatIndex);
        rec.room.revision += 1;
        rec.room.updatedAt = nowIso();
        return { data: buildSnapshot(rec) };
    },

    async createClaimRequest(inviteCode, { seatIndex, note = "" }) {
        const rec = findInvite(inviteCode);
        const seat = rec.seats[seatIndex];
        if (!seat || seat.type !== "guest") throw makeHttpError(400, "只能认领已入座的游客席位");
        const req = {
            id: ++seqId,
            seatIndex,
            targetPlayerId: seat.playerId,
            targetDisplayName: seat.displayName,
            note: String(note || "").trim(),
            status: "pending",
            createdAt: nowIso(),
            _claimSecret: `claim-sec-${++seqId}`,
            _issuedGuestToken: null,
            _claimed: false,
        };
        rec.claimRequests.push(req);
        rec.room.revision += 1;
        return {
            data: {
                id: req.id,
                roomId: rec.room.id,
                seatIndex: req.seatIndex,
                status: "pending",
                claimSecret: req._claimSecret,
                createdAt: req.createdAt,
            },
        };
    },

    async pollClaimRequest(inviteCode, requestId, claimSecret) {
        const rec = findInvite(inviteCode);
        const req = rec.claimRequests.find(c => String(c.id) === String(requestId));
        if (!req) throw makeHttpError(404, "认领申请不存在");
        if (req._claimSecret !== claimSecret) throw makeHttpError(403, "认领密钥无效", "INVALID_CLAIM_SECRET");
        if (req.status === "pending") return { data: { id: req.id, seatIndex: req.seatIndex, status: "pending" } };
        if (req.status === "rejected") return { data: { id: req.id, seatIndex: req.seatIndex, status: "rejected", rejectReason: req.rejectReason || "" } };
        if (req._claimed) throw makeHttpError(409, "新令牌已被领取", "CLAIM_ALREADY_CONSUMED");
        req._claimed = true;
        const tok = req._issuedGuestToken;
        req._issuedGuestToken = null;
        return { data: { id: req.id, roomId: rec.room.id, seatIndex: req.seatIndex, playerId: req.targetPlayerId, status: "approved", guestToken: tok } };
    },

    async approveClaim(roomId, requestId) {
        const rec = findRoom(roomId);
        const req = rec.claimRequests.find(c => String(c.id) === String(requestId));
        if (!req || req.status !== "pending") throw makeHttpError(409, "该认领申请已处理");
        const newTok = `guest-tok-reclaimed-${++seqId}`;
        if (rec.seats[req.seatIndex]) rec.seats[req.seatIndex]._guestToken = newTok;
        req.status = "approved";
        req._issuedGuestToken = newTok;
        rec.room.revision += 1;
        return { data: buildSnapshot(rec) };
    },

    async rejectClaim(roomId, requestId, { reason = "" } = {}) {
        const rec = findRoom(roomId);
        const req = rec.claimRequests.find(c => String(c.id) === String(requestId));
        if (!req || req.status !== "pending") throw makeHttpError(409, "该认领申请已处理");
        req.status = "rejected";
        req.rejectReason = String(reason || "").trim();
        rec.room.revision += 1;
        return { data: buildSnapshot(rec) };
    },

    async startRound(roomId) {
        const rec = findRoom(roomId);
        if (rec.pendingProposal) throw makeHttpError(409, "存在待确认提案，不能开新局", "PENDING_PROPOSAL_EXISTS");
        if (rec.seats.some(s => s.type === null)) throw makeHttpError(409, "需要坐满 4 人才能开局");
        const nextNum = rec.rounds.length + 1;
        const now = nowIso();
        const newRound = {
            id: ++seqId,
            roundNumber: nextNum,
            status: "playing",
            finishReason: null,
            winnerTeam: null,
            seats: rec.seats.map(s => ({ seatIndex: s.seatIndex, team: s.team, playerId: s.playerId, playerKey: s.playerKey, displayName: s.displayName, type: s.type })),
            hands: [],
            createdAt: now,
            finishedAt: null,
        };
        rec.rounds.push(newRound);
        rec.currentRoundId = newRound.id;
        rec.room.status = "playing";
        rec.room.revision += 1;
        rec.room.updatedAt = now;
        return { data: buildSnapshot(rec) };
    },

    async preview(roomId, payload, guestToken = "") {
        const rec = findRoom(roomId);
        resolveActor(rec, guestToken);
        return { data: { preview: buildPreview(rec, payload) } };
    },

    async createProposal(roomId, payload, guestToken = "") {
        const rec = findRoom(roomId);
        const actor = resolveActor(rec, guestToken);
        if (rec.pendingProposal) throw makeHttpError(409, "全桌已有待确认提案，请先处理", "PENDING_PROPOSAL_EXISTS");
        buildPreview(rec, payload);
        const now = nowIso();
        const confirmations = [{
            seatIndex: actor.seat.seatIndex,
            playerId: actor.seat.playerId,
            displayName: actor.seat.displayName,
            confirmedAt: now,
            isProxy: false,
            proxyByPlayerId: null,
            proxyByName: null,
        }];
        if (actor.isOwner) {
            for (const s of rec.seats) {
                if (s.isOffline && s.seatIndex !== actor.seat.seatIndex) {
                    confirmations.push({
                        seatIndex: s.seatIndex,
                        playerId: s.playerId,
                        displayName: s.displayName,
                        confirmedAt: now,
                        isProxy: true,
                        proxyByPlayerId: actor.seat.playerId,
                        proxyByName: actor.seat.displayName,
                    });
                }
            }
        }
        rec.pendingProposal = {
            id: ++seqId,
            version: 1,
            type: payload.type,
            roundId: rec.currentRoundId,
            targetHandId: payload.targetHandId ?? null,
            payload: { rankings: payload.rankings ? payload.rankings.slice() : null, reason: String(payload.reason || "").trim() },
            proposedBySeat: actor.seat.seatIndex,
            proposedByPlayerId: actor.seat.playerId,
            proposedByName: actor.seat.displayName,
            confirmations,
            createdAt: now,
            updatedAt: now,
        };
        const applied = tryFinalizeProposal(rec, actor);
        rec.room.revision += 1;
        rec.room.updatedAt = now;
        const snapshot = buildSnapshot(rec, { isPublic: Boolean(guestToken), guestToken });
        return { data: { proposal: snapshot.pendingProposal, applied, snapshot } };
    },

    async updateProposal(roomId, proposalId, payload, guestToken = "") {
        const rec = findRoom(roomId);
        const actor = resolveActor(rec, guestToken);
        const p = rec.pendingProposal;
        if (!p || String(p.id) !== String(proposalId)) throw makeHttpError(409, "提案已结束或不存在", "PROPOSAL_ALREADY_RESOLVED");
        if (payload.version !== undefined && Number(payload.version) !== p.version) {
            throw makeHttpError(409, "提案版本已变化，请刷新后再试", "PROPOSAL_VERSION_MISMATCH", { currentVersion: p.version });
        }
        buildPreview(rec, { type: p.type, rankings: payload.rankings || p.payload.rankings, targetHandId: p.targetHandId });
        const now = nowIso();
        p.version += 1;
        if (payload.rankings) p.payload.rankings = payload.rankings.slice();
        if (payload.reason !== undefined) p.payload.reason = String(payload.reason || "").trim();
        p.confirmations = [{
            seatIndex: actor.seat.seatIndex,
            playerId: actor.seat.playerId,
            displayName: actor.seat.displayName,
            confirmedAt: now,
            isProxy: false,
            proxyByPlayerId: null,
            proxyByName: null,
        }];
        if (actor.isOwner) {
            for (const s of rec.seats) {
                if (s.isOffline && s.seatIndex !== actor.seat.seatIndex) {
                    p.confirmations.push({
                        seatIndex: s.seatIndex,
                        playerId: s.playerId,
                        displayName: s.displayName,
                        confirmedAt: now,
                        isProxy: true,
                        proxyByPlayerId: actor.seat.playerId,
                        proxyByName: actor.seat.displayName,
                    });
                }
            }
        }
        p.updatedAt = now;
        const applied = tryFinalizeProposal(rec, actor);
        rec.room.revision += 1;
        const snapshot = buildSnapshot(rec, { isPublic: Boolean(guestToken), guestToken });
        return { data: { proposal: snapshot.pendingProposal, applied, snapshot } };
    },

    async confirmProposal(roomId, proposalId, { version, proxySeatIndex }, guestToken = "") {
        const rec = findRoom(roomId);
        const actor = resolveActor(rec, guestToken);
        const p = rec.pendingProposal;
        if (!p || String(p.id) !== String(proposalId)) throw makeHttpError(409, "该提案已被处理", "PROPOSAL_ALREADY_RESOLVED");
        if (Number(version) !== p.version) {
            throw makeHttpError(409, "提案内容已修改，请核对最新版本后再确认", "PROPOSAL_VERSION_MISMATCH", { currentVersion: p.version });
        }
        const now = nowIso();
        const addConfirm = (seatIdx, isProxy) => {
            if (p.confirmations.some(c => c.seatIndex === seatIdx)) return;
            const seat = rec.seats[seatIdx];
            p.confirmations.push({
                seatIndex: seatIdx,
                playerId: seat.playerId,
                displayName: seat.displayName,
                confirmedAt: now,
                isProxy,
                proxyByPlayerId: isProxy ? actor.seat.playerId : null,
                proxyByName: isProxy ? actor.seat.displayName : null,
            });
        };
        if (proxySeatIndex !== undefined && proxySeatIndex !== null) {
            if (!actor.isOwner) throw makeHttpError(403, "仅房主可代确认其他座位");
            addConfirm(Number(proxySeatIndex), true);
        } else {
            addConfirm(actor.seat.seatIndex, false);
            if (actor.isOwner) {
                for (const s of rec.seats) {
                    if (s.isOffline) addConfirm(s.seatIndex, true);
                }
            }
        }
        const applied = tryFinalizeProposal(rec, actor);
        rec.room.revision += 1;
        const snapshot = buildSnapshot(rec, { isPublic: Boolean(guestToken), guestToken });
        return { data: { applied, alreadyApproved: false, snapshot } };
    },

    async rejectProposal(roomId, proposalId, { version, reason }, guestToken = "") {
        const rec = findRoom(roomId);
        const actor = resolveActor(rec, guestToken);
        const p = rec.pendingProposal;
        if (!p || String(p.id) !== String(proposalId)) throw makeHttpError(409, "该提案已被处理", "PROPOSAL_ALREADY_RESOLVED");
        if (Number(version) !== p.version) {
            throw makeHttpError(409, "提案内容已更新，请刷新后重试", "PROPOSAL_VERSION_MISMATCH", { currentVersion: p.version });
        }
        const text = String(reason || "").trim();
        if (!text) throw makeHttpError(400, "驳回必须填写原因");
        rec.auditLogs.unshift({
            id: ++seqId,
            action: "proposal_rejected",
            roundId: p.roundId,
            proposalId: p.id,
            targetHandId: p.targetHandId,
            actorSeatIndex: actor.seat.seatIndex,
            actorPlayerId: actor.seat.playerId,
            actorName: actor.seat.displayName,
            summary: `${actor.seat.displayName}驳回了${p.proposedByName}提交的提案`,
            details: { proposalType: p.type, proposalVersion: p.version, proposedByName: p.proposedByName, confirmations: [], before: null, after: null, rejectReason: text },
            createdAt: nowIso(),
        });
        rec.pendingProposal = null;
        rec.room.revision += 1;
        return { data: buildSnapshot(rec, { isPublic: Boolean(guestToken), guestToken }) };
    },

    async cancelProposal(roomId, proposalId, { version } = {}, guestToken = "") {
        const rec = findRoom(roomId);
        const actor = resolveActor(rec, guestToken);
        const p = rec.pendingProposal;
        if (!p || String(p.id) !== String(proposalId)) throw makeHttpError(409, "该提案已被处理", "PROPOSAL_ALREADY_RESOLVED");
        if (version !== undefined && Number(version) !== p.version) {
            throw makeHttpError(409, "提案版本已变化", "PROPOSAL_VERSION_MISMATCH", { currentVersion: p.version });
        }
        rec.auditLogs.unshift({
            id: ++seqId,
            action: "proposal_cancelled",
            roundId: p.roundId,
            proposalId: p.id,
            targetHandId: p.targetHandId,
            actorSeatIndex: actor.seat.seatIndex,
            actorPlayerId: actor.seat.playerId,
            actorName: actor.seat.displayName,
            summary: `${actor.seat.displayName}撤销了待确认提案`,
            details: { proposalType: p.type, proposalVersion: p.version, proposedByName: p.proposedByName },
            createdAt: nowIso(),
        });
        rec.pendingProposal = null;
        rec.room.revision += 1;
        return { data: buildSnapshot(rec, { isPublic: Boolean(guestToken), guestToken }) };
    },

    async finishRoom(roomId) {
        const rec = findRoom(roomId);
        if (rec.pendingProposal) throw makeHttpError(409, "存在待确认提案，无法结束整场", "PENDING_PROPOSAL_EXISTS");
        const now = nowIso();
        const curRaw = rec.rounds.find(r => r.id === rec.currentRoundId);
        if (curRaw && curRaw.status === "playing") {
            curRaw.status = "finished";
            curRaw.finishReason = "manual";
            curRaw.winnerTeam = null;
            curRaw.finishedAt = now;
        }
        rec.room.status = "finished";
        rec.room.finishedAt = now;
        rec.room.revision += 1;
        rec.auditLogs.unshift({
            id: ++seqId,
            action: "room_finished",
            roundId: rec.currentRoundId,
            proposalId: null,
            targetHandId: null,
            actorSeatIndex: 0,
            actorPlayerId: 201,
            actorName: "小明",
            summary: "房主结束了整场牌局，邀请链接已切换为只读战绩",
            details: {},
            createdAt: now,
        });
        return { data: buildSnapshot(rec) };
    },
};
