// 掼蛋线下记分服务层与 Express 路由：多人手机入座、统一提案全桌确认、全量重放、游客认领与审计日志。
const crypto = require('crypto');
const { getAuthenticatedSession, hashToken } = require('./auth');
const {
    ScoreRuleError,
    levelLabel,
    previewProposal,
    replayRound,
    summarizeRoundState,
    teamLabel,
    teamOf,
    validateFailARule,
    validateRankings,
} = require('./guandan-score-rules');

const SEAT_COUNT = 4;
const REQUIRED_SEATS = [0, 1, 2, 3];
const AUDIT_LIMIT = 100;
const GUEST_TOKEN_HEADER = 'x-guandan-score-guest-token';
const CLAIM_SECRET_HEADER = 'x-guandan-score-claim-secret';

class ScoreHttpError extends Error {
    constructor(status, message, code = null, details = {}) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

function respondError(res, error) {
    if (error instanceof ScoreHttpError || error instanceof ScoreRuleError) {
        const body = { error: error.message };
        if (error.code) body.code = error.code;
        if (error.details && typeof error.details === 'object') Object.assign(body, error.details);
        return res.status(error.status).json(body);
    }
    console.error(error);
    return res.status(500).json({ error: '掼蛋线下记分操作失败' });
}

function toIsoTime(value) {
    if (!value) return null;
    const text = String(value);
    if (text.includes('T') && /[zZ]|[+-]\d\d:?\d\d$/.test(text)) return text;
    const iso = `${text.replace(' ', 'T')}Z`;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? text : date.toISOString();
}

function randomToken(bytes = 24) {
    return crypto.randomBytes(bytes).toString('base64url');
}

function randomInviteCode() {
    return crypto.randomBytes(12).toString('base64url');
}

function autoRoomName() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(new Date()).filter(item => item.type !== 'literal').map(item => [item.type, item.value]));
    return `掼蛋记分 · ${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function parsePositiveInt(value, label = '编号') {
    const num = Number(value);
    if (!Number.isInteger(num) || num <= 0) {
        throw new ScoreHttpError(400, `${label}无效`, 'INVALID_ID');
    }
    return num;
}

function parseSeatIndex(value) {
    const seat = Number(value);
    if (!Number.isInteger(seat) || seat < 0 || seat >= SEAT_COUNT) {
        throw new ScoreHttpError(400, '座位号必须是 0 到 3 的整数', 'INVALID_SEAT');
    }
    return seat;
}

function normalizeDisplayName(value, { label = '昵称', maxLen = 20, required = true } = {}) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) {
        if (required) throw new ScoreHttpError(400, `${label}不能为空`, 'INVALID_NAME');
        return '';
    }
    if (Array.from(text).length > maxLen) {
        throw new ScoreHttpError(400, `${label}不能超过 ${maxLen} 个字符`, 'INVALID_NAME');
    }
    return text;
}

function normalizeOptionalText(value, { label = '说明', maxLen = 200 } = {}) {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') throw new ScoreHttpError(400, `${label}格式无效`, 'INVALID_TEXT');
    const text = value.trim();
    if (!text) return null;
    if (Array.from(text).length > maxLen) {
        throw new ScoreHttpError(400, `${label}不能超过 ${maxLen} 个字符`, 'INVALID_TEXT');
    }
    return text;
}

function playerKeyOf(player) {
    if (!player) return null;
    return player.user_id ? `user:${player.user_id}` : `player:${player.id}`;
}

function optionalUserFromReq(db, req) {
    const session = getAuthenticatedSession(db, req);
    if (!session) return null;
    return {
        userId: Number(session.user_id),
        username: session.username,
        nickname: session.nickname || session.username,
    };
}

function authFromReq(db, req) {
    const user = optionalUserFromReq(db, req);
    const rawGuestToken = req.get(GUEST_TOKEN_HEADER);
    const guestToken = typeof rawGuestToken === 'string' && rawGuestToken.trim() ? rawGuestToken.trim() : null;
    return { user, guestToken };
}

function claimSecretFromReq(req) {
    const headerVal = req.get(CLAIM_SECRET_HEADER);
    if (typeof headerVal === 'string' && headerVal.trim()) return headerVal.trim();
    if (typeof req.query?.claimSecret === 'string' && req.query.claimSecret.trim()) {
        return req.query.claimSecret.trim();
    }
    return null;
}

function createGuandanScoreService(db) {
    const getRoomById = roomId => db.prepare(`SELECT * FROM guandan_score_rooms WHERE id = ?`).get(roomId);
    const getRoomByInviteCode = code => {
        if (typeof code !== 'string' || !code.trim()) return null;
        return db.prepare(`SELECT * FROM guandan_score_rooms WHERE invite_code = ?`).get(code.trim());
    };
    const getPlayersByRoom = roomId => db.prepare(`SELECT * FROM guandan_score_players WHERE room_id = ? ORDER BY id ASC`).all(roomId);
    const getRoundsByRoom = roomId => db.prepare(`SELECT * FROM guandan_score_rounds WHERE room_id = ? ORDER BY round_number ASC`).all(roomId);
    const getLatestRound = roomId => db.prepare(`SELECT * FROM guandan_score_rounds WHERE room_id = ? ORDER BY round_number DESC LIMIT 1`).get(roomId);
    const getRoundSeats = roundId => db.prepare(`SELECT * FROM guandan_score_round_seats WHERE round_id = ? ORDER BY seat_index ASC`).all(roundId);
    const getRoundHands = roundId => db.prepare(`SELECT * FROM guandan_score_hands WHERE round_id = ? ORDER BY hand_number ASC`).all(roundId);
    const getPendingProposal = roomId => db.prepare(`SELECT * FROM guandan_score_proposals WHERE room_id = ? AND status = 'pending' LIMIT 1`).get(roomId);
    const getProposalById = (roomId, proposalId) => db.prepare(`SELECT * FROM guandan_score_proposals WHERE id = ? AND room_id = ?`).get(proposalId, roomId);
    const getConfirmations = (proposalId, version) => db.prepare(`
        SELECT c.*, p.display_name AS seat_display_name, pp.display_name AS proxy_by_name
        FROM guandan_score_proposal_confirmations c
        JOIN guandan_score_players p ON p.id = c.player_id
        LEFT JOIN guandan_score_players pp ON pp.id = c.proxy_by_player_id
        WHERE c.proposal_id = ? AND c.proposal_version = ?
        ORDER BY c.confirmed_at ASC, c.id ASC
    `).all(proposalId, version);

    function bumpRevision(roomId) {
        db.prepare(`UPDATE guandan_score_rooms SET revision = revision + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(roomId);
        const row = db.prepare(`SELECT revision FROM guandan_score_rooms WHERE id = ?`).get(roomId);
        return Number(row.revision);
    }

    function insertAuditLog({
        roomId,
        roundId = null,
        proposalId = null,
        targetHandId = null,
        action,
        actorSeatIndex = null,
        actorPlayerId = null,
        actorName,
        summary,
        details = {},
    }) {
        db.prepare(`
            INSERT INTO guandan_score_audit_logs (
                room_id, round_id, proposal_id, target_hand_id, action,
                actor_seat_index, actor_player_id, actor_name, summary, details_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            roomId,
            roundId,
            proposalId,
            targetHandId,
            action,
            actorSeatIndex,
            actorPlayerId,
            actorName,
            summary,
            JSON.stringify(details || {}),
        );
    }

    function uniqueDisplayName(roomId, desired, excludePlayerId = null) {
        const players = getPlayersByRoom(roomId).filter(p => p.seat_index !== null && Number(p.id) !== Number(excludePlayerId));
        const taken = new Set(players.map(p => p.display_name));
        if (!taken.has(desired)) return desired;
        for (let idx = 2; idx < 20; idx += 1) {
            const candidate = `${Array.from(desired).slice(0, 17).join('')}(${idx})`;
            if (!taken.has(candidate)) return candidate;
        }
        return `${Array.from(desired).slice(0, 14).join('')}-${crypto.randomInt(1000)}`;
    }

    function resolveIdentity(room, auth = {}) {
        const user = auth?.user || null;
        const guestToken = typeof auth?.guestToken === 'string' && auth.guestToken.trim() ? auth.guestToken.trim() : null;
        const players = getPlayersByRoom(room.id);
        const isOwner = Boolean(user) && Number(user.userId) === Number(room.owner_id);

        let userActivePlayer = null;
        let userHistoryPlayer = null;
        if (user) {
            userHistoryPlayer = players.find(p => p.user_id !== null && Number(p.user_id) === Number(user.userId)) || null;
            if (userHistoryPlayer && userHistoryPlayer.seat_index !== null) {
                userActivePlayer = userHistoryPlayer;
            }
        }

        let guestActivePlayer = null;
        let guestTokenInvalid = false;
        if (guestToken) {
            const tokenHash = hashToken(guestToken);
            guestActivePlayer = players.find(
                p => p.seat_index !== null && p.player_type === 'guest' && p.guest_token_hash === tokenHash
            ) || null;
            if (!guestActivePlayer) {
                guestTokenInvalid = true;
            }
        }

        const activeSeatPlayer = userActivePlayer || guestActivePlayer || null;
        let role = 'viewer';
        if (isOwner) role = 'owner';
        else if (activeSeatPlayer) role = activeSeatPlayer.player_type === 'guest' ? 'guest' : 'player';

        return {
            user,
            guestToken,
            isOwner,
            activeSeatPlayer,
            userHistoryPlayer,
            guestTokenInvalid: Boolean(guestTokenInvalid && !userActivePlayer),
            role,
            canManage: isOwner,
            canProxyConfirm: isOwner,
            hasRoomReadAccess: Boolean(isOwner || activeSeatPlayer || userHistoryPlayer),
        };
    }

    function assertRoomReadAccess(room, auth) {
        const identity = resolveIdentity(room, auth);
        if (!auth?.user && !auth?.guestToken) {
            throw new ScoreHttpError(401, '请先登录或使用有效游客令牌访问', 'UNAUTHORIZED');
        }
        if (identity.guestTokenInvalid && !identity.isOwner && !identity.userHistoryPlayer) {
            throw new ScoreHttpError(403, '游客令牌已失效，请重新认领座位', 'GUEST_TOKEN_INVALID');
        }
        if (!identity.hasRoomReadAccess) {
            throw new ScoreHttpError(403, '无权限访问该记分桌', 'FORBIDDEN');
        }
        return identity;
    }

    function requireOwner(room, auth) {
        const identity = resolveIdentity(room, auth);
        if (!auth?.user && !auth?.guestToken) {
            throw new ScoreHttpError(401, '未登录或会话已过期', 'UNAUTHORIZED');
        }
        if (!identity.isOwner) {
            throw new ScoreHttpError(403, '只有房主可以执行此操作', 'OWNER_REQUIRED');
        }
        return identity;
    }

    function requireSeatedPlayer(room, auth) {
        const identity = resolveIdentity(room, auth);
        if (!auth?.user && !auth?.guestToken) {
            throw new ScoreHttpError(401, '未登录或缺少游客令牌', 'UNAUTHORIZED');
        }
        if (identity.guestTokenInvalid) {
            throw new ScoreHttpError(403, '游客令牌已失效，请重新认领座位', 'GUEST_TOKEN_INVALID');
        }
        if (!identity.activeSeatPlayer) {
            throw new ScoreHttpError(403, '你当前未入座，无法执行此操作', 'NOT_SEATED');
        }
        return { identity, seatPlayer: identity.activeSeatPlayer };
    }

    function seatNameMapFromRoundSeats(roundSeats) {
        const map = {};
        for (const s of roundSeats) {
            map[Number(s.seat_index)] = s.display_name;
        }
        return map;
    }

    function formatRoundHandsInput(handRows) {
        return handRows.map(row => ({
            id: Number(row.id),
            handNumber: Number(row.hand_number),
            rankings: JSON.parse(row.rankings_json),
            status: row.status,
            createdAt: toIsoTime(row.created_at),
            updatedAt: toIsoTime(row.updated_at),
            voidedAt: toIsoTime(row.voided_at),
        }));
    }

    function buildRoundView(room, roundRow, playersById) {
        const roundSeatRows = getRoundSeats(roundRow.id);
        const seatNameMap = seatNameMapFromRoundSeats(roundSeatRows);
        const handRows = getRoundHands(roundRow.id);
        const replay = replayRound(formatRoundHandsInput(handRows), {
            failARule: room.fail_a_rule,
            seatNameMap,
            manualFinished: roundRow.finish_reason === 'manual',
        });

        const seats = roundSeatRows.map(rs => {
            const p = playersById.get(Number(rs.player_id));
            return {
                seatIndex: Number(rs.seat_index),
                team: Number(rs.team_index),
                playerId: Number(rs.player_id),
                playerKey: p ? playerKeyOf(p) : `player:${rs.player_id}`,
                displayName: rs.display_name,
                type: p ? p.player_type : 'guest',
            };
        });

        return {
            id: Number(roundRow.id),
            roundNumber: Number(roundRow.round_number),
            status: replay.status,
            team0Level: replay.team0Level,
            team1Level: replay.team1Level,
            currentPlayTeam: replay.currentPlayTeam,
            currentPlayLevel: replay.currentPlayLevel,
            team0FailACount: replay.team0FailACount,
            team1FailACount: replay.team1FailACount,
            winnerTeam: replay.winnerTeam,
            finishReason: replay.finishReason,
            seats,
            nextTributeHint: replay.nextTributeHint,
            hands: replay.hands,
            handCount: replay.activeHandCount,
            createdAt: toIsoTime(roundRow.created_at),
            finishedAt: toIsoTime(roundRow.finished_at),
        };
    }

    function formatProposalView(proposalRow, playersById) {
        if (!proposalRow) return null;
        const confirmRows = getConfirmations(proposalRow.id, proposalRow.version);
        const confirmations = confirmRows.map(c => ({
            seatIndex: Number(c.seat_index),
            playerId: Number(c.player_id),
            displayName: c.seat_display_name,
            confirmedAt: toIsoTime(c.confirmed_at),
            isProxy: Boolean(Number(c.is_proxy)),
            proxyByPlayerId: c.proxy_by_player_id ? Number(c.proxy_by_player_id) : null,
            proxyByName: c.proxy_by_name || null,
        }));
        const confirmedSeatSet = new Set(confirmations.map(c => c.seatIndex));
        const pendingSeats = REQUIRED_SEATS.filter(seat => !confirmedSeatSet.has(seat));
        const proposer = playersById.get(Number(proposalRow.proposed_by_player_id));

        return {
            id: Number(proposalRow.id),
            version: Number(proposalRow.version),
            type: proposalRow.type,
            status: proposalRow.status,
            roundId: Number(proposalRow.round_id),
            targetHandId: proposalRow.target_hand_id ? Number(proposalRow.target_hand_id) : null,
            payload: JSON.parse(proposalRow.payload_json),
            preview: JSON.parse(proposalRow.preview_json),
            proposedBySeat: Number(proposalRow.proposed_by_seat),
            proposedByPlayerId: Number(proposalRow.proposed_by_player_id),
            proposedByName: proposer ? proposer.display_name : `${Number(proposalRow.proposed_by_seat) + 1}号位`,
            confirmations,
            requiredSeats: REQUIRED_SEATS.slice(),
            pendingSeats,
            createdAt: toIsoTime(proposalRow.created_at),
            updatedAt: toIsoTime(proposalRow.updated_at),
        };
    }

    function buildSnapshotForRoom(room, auth, { sinceRevision = null } = {}) {
        const identity = resolveIdentity(room, auth);

        if (sinceRevision !== null && sinceRevision !== undefined && sinceRevision !== '') {
            const since = Number(sinceRevision);
            if (Number.isSafeInteger(since) && since >= 0 && since === Number(room.revision) && !identity.guestTokenInvalid) {
                return { unchanged: true, revision: Number(room.revision) };
            }
        }

        const ownerRow = db.prepare(`SELECT nickname, username FROM users WHERE id = ?`).get(room.owner_id);
        const ownerName = ownerRow ? (ownerRow.nickname || ownerRow.username) : '房主';
        const players = getPlayersByRoom(room.id);
        const playersById = new Map(players.map(p => [Number(p.id), p]));
        const seatedBySeat = new Map();
        for (const p of players) {
            if (p.seat_index !== null) seatedBySeat.set(Number(p.seat_index), p);
        }

        const seats = REQUIRED_SEATS.map(seatIndex => {
            const p = seatedBySeat.get(seatIndex) || null;
            if (!p) {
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
                    isMe: false,
                };
            }
            return {
                seatIndex,
                team: teamOf(seatIndex),
                type: p.player_type,
                playerId: Number(p.id),
                playerKey: playerKeyOf(p),
                userId: p.user_id !== null ? Number(p.user_id) : null,
                displayName: p.display_name,
                isOwner: p.user_id !== null && Number(p.user_id) === Number(room.owner_id),
                isOffline: p.player_type === 'offline',
                isMe: Boolean(identity.activeSeatPlayer && Number(identity.activeSeatPlayer.id) === Number(p.id)),
            };
        });

        const claimRows = db.prepare(`
            SELECT cr.*, p.display_name AS target_display_name
            FROM guandan_score_claim_requests cr
            JOIN guandan_score_players p ON p.id = cr.target_player_id
            WHERE cr.room_id = ? AND cr.status = 'pending'
            ORDER BY cr.id ASC
        `).all(room.id);

        const claimRequests = claimRows.map(cr => ({
            id: Number(cr.id),
            seatIndex: Number(cr.seat_index),
            targetPlayerId: Number(cr.target_player_id),
            targetDisplayName: cr.target_display_name,
            note: cr.note || null,
            status: cr.status,
            createdAt: toIsoTime(cr.created_at),
        }));

        const roundRows = getRoundsByRoom(room.id);
        const roundViews = roundRows.map(r => buildRoundView(room, r, playersById));
        const currentRound = roundViews.length > 0 ? roundViews[roundViews.length - 1] : null;
        const rounds = roundViews.map(rv => ({
            id: rv.id,
            roundNumber: rv.roundNumber,
            status: rv.status,
            team0Level: rv.team0Level,
            team1Level: rv.team1Level,
            team0FailACount: rv.team0FailACount,
            team1FailACount: rv.team1FailACount,
            winnerTeam: rv.winnerTeam,
            finishReason: rv.finishReason,
            handCount: rv.handCount,
            seats: rv.seats.map(s => ({
                seatIndex: s.seatIndex,
                team: s.team,
                playerId: s.playerId,
                playerKey: s.playerKey,
                displayName: s.displayName,
            })),
            createdAt: rv.createdAt,
            finishedAt: rv.finishedAt,
        }));

        const pendingProposalRow = getPendingProposal(room.id);
        const pendingProposal = formatProposalView(pendingProposalRow, playersById);

        // 按人统计胜局数（换搭档后仍按 playerId 精准归属）
        const statsMap = new Map();
        for (const p of players) {
            statsMap.set(Number(p.id), {
                playerId: Number(p.id),
                playerKey: playerKeyOf(p),
                displayName: p.display_name,
                type: p.player_type,
                userId: p.user_id !== null ? Number(p.user_id) : null,
                currentSeatIndex: p.seat_index !== null ? Number(p.seat_index) : null,
                wins: 0,
                roundsPlayed: 0,
            });
        }
        for (const rv of roundViews) {
            if (rv.status !== 'finished') continue;
            for (const s of rv.seats) {
                let entry = statsMap.get(s.playerId);
                if (!entry) {
                    entry = {
                        playerId: s.playerId,
                        playerKey: s.playerKey,
                        displayName: s.displayName,
                        type: s.type,
                        userId: null,
                        currentSeatIndex: null,
                        wins: 0,
                        roundsPlayed: 0,
                    };
                    statsMap.set(s.playerId, entry);
                }
                entry.roundsPlayed += 1;
                if (rv.winnerTeam !== null && s.team === rv.winnerTeam) {
                    entry.wins += 1;
                }
            }
        }
        const playerStats = Array.from(statsMap.values())
            .filter(item => item.currentSeatIndex !== null || item.roundsPlayed > 0)
            .sort((a, b) => (b.wins - a.wins) || (b.roundsPlayed - a.roundsPlayed) || (a.playerId - b.playerId));

        const auditRows = db.prepare(`
            SELECT * FROM guandan_score_audit_logs
            WHERE room_id = ?
            ORDER BY id DESC
            LIMIT ?
        `).all(room.id, AUDIT_LIMIT);
        const auditLogs = auditRows.map(row => ({
            id: Number(row.id),
            action: row.action,
            roundId: row.round_id ? Number(row.round_id) : null,
            proposalId: row.proposal_id ? Number(row.proposal_id) : null,
            targetHandId: row.target_hand_id ? Number(row.target_hand_id) : null,
            actorSeatIndex: row.actor_seat_index !== null ? Number(row.actor_seat_index) : null,
            actorPlayerId: row.actor_player_id ? Number(row.actor_player_id) : null,
            actorName: row.actor_name,
            summary: row.summary,
            details: JSON.parse(row.details_json || '{}'),
            createdAt: toIsoTime(row.created_at),
        }));

        const allSeated = seats.every(s => s.type !== null);
        const canManageSeats = room.status !== 'finished'
            && (!currentRound || currentRound.status === 'finished')
            && !pendingProposal;
        const canStartRound = canManageSeats && allSeated;

        const mePlayer = identity.activeSeatPlayer || identity.userHistoryPlayer || null;

        return {
            unchanged: false,
            room: {
                id: Number(room.id),
                name: room.name,
                status: room.status,
                inviteCode: room.invite_code,
                failARule: room.fail_a_rule,
                revision: Number(room.revision),
                createdBy: Number(room.owner_id),
                createdByName: ownerName,
                createdAt: toIsoTime(room.created_at),
                updatedAt: toIsoTime(room.updated_at),
                finishedAt: toIsoTime(room.finished_at),
                canManageSeats,
                canStartRound,
            },
            me: {
                role: identity.role,
                seatIndex: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.seat_index) : null,
                playerId: mePlayer ? Number(mePlayer.id) : null,
                playerKey: mePlayer ? playerKeyOf(mePlayer) : null,
                displayName: identity.activeSeatPlayer
                    ? identity.activeSeatPlayer.display_name
                    : (identity.user ? identity.user.nickname : null),
                loggedIn: Boolean(identity.user),
                canManage: identity.canManage,
                canProxyConfirm: identity.canProxyConfirm,
                guestTokenInvalid: identity.guestTokenInvalid,
            },
            seats,
            claimRequests,
            currentRound,
            pendingProposal,
            rounds,
            playerStats,
            auditLogs,
        };
    }

    function canManageSeatsNow(room) {
        if (room.status === 'finished') return false;
        if (getPendingProposal(room.id)) return false;
        const latest = getLatestRound(room.id);
        return !latest || latest.status === 'finished';
    }

    function assertCanManageSeats(room) {
        if (room.status === 'finished') {
            throw new ScoreHttpError(409, '整场记分已结束，不能修改座位', 'ROOM_FINISHED');
        }
        if (getPendingProposal(room.id)) {
            throw new ScoreHttpError(409, '当前有待确认提案，请先处理后再调整座位', 'PENDING_PROPOSAL_EXISTS');
        }
        const latest = getLatestRound(room.id);
        if (latest && latest.status === 'playing') {
            throw new ScoreHttpError(409, '本局正在进行中，不能换座或增删席位', 'ROUND_IN_PROGRESS');
        }
    }

    // 校验提案与当前局状态，并返回 { round, roundSeats, existingHands, payload, calc }
    function validateAndPreviewForRoom(room, spec, { allowEditFinishedLatest = true } = {}) {
        const type = spec?.type;
        if (!['record_hand', 'edit_hand', 'void_hand', 'finish_round'].includes(type)) {
            throw new ScoreHttpError(400, '提案类型无效', 'INVALID_PROPOSAL_TYPE');
        }
        const latestRound = getLatestRound(room.id);
        if (!latestRound) {
            throw new ScoreHttpError(409, '尚未开局，不能提交或预览该操作', 'NO_ACTIVE_ROUND');
        }
        if ((type === 'record_hand' || type === 'finish_round') && latestRound.status !== 'playing') {
            throw new ScoreHttpError(409, '本局已结束', 'ROUND_ALREADY_FINISHED');
        }
        if (!allowEditFinishedLatest && latestRound.status !== 'playing') {
            throw new ScoreHttpError(409, '本局已结束', 'ROUND_ALREADY_FINISHED');
        }

        const roundSeats = getRoundSeats(latestRound.id);
        const seatNameMap = seatNameMapFromRoundSeats(roundSeats);
        const existingHands = formatRoundHandsInput(getRoundHands(latestRound.id));

        const payload = {};
        let targetHandId = null;
        if (type === 'record_hand') {
            payload.rankings = validateRankings(spec.rankings);
        } else if (type === 'edit_hand') {
            targetHandId = parsePositiveInt(spec.targetHandId, '目标把编号');
            payload.rankings = validateRankings(spec.rankings);
            const reason = normalizeOptionalText(spec.reason, { label: '修改原因', maxLen: 200 });
            if (reason) payload.reason = reason;
        } else if (type === 'void_hand') {
            targetHandId = parsePositiveInt(spec.targetHandId, '目标把编号');
            const reason = normalizeOptionalText(spec.reason, { label: '作废原因', maxLen: 200 });
            if (reason) payload.reason = reason;
        } else if (type === 'finish_round') {
            const reason = normalizeOptionalText(spec.reason, { label: '结束原因', maxLen: 200 });
            if (reason) payload.reason = reason;
        }

        const calc = previewProposal(
            existingHands,
            { type, targetHandId, rankings: payload.rankings },
            {
                failARule: room.fail_a_rule,
                seatNameMap,
                manualFinished: latestRound.finish_reason === 'manual',
            },
        );

        return {
            round: latestRound,
            roundSeats,
            existingHands,
            targetHandId,
            payload,
            calc,
        };
    }

    function assertRoundRosterMatchesCurrentSeats(roomId, roundSeats) {
        const seated = db.prepare(`SELECT * FROM guandan_score_players WHERE room_id = ? AND seat_index IS NOT NULL ORDER BY seat_index ASC`).all(roomId);
        if (seated.length !== SEAT_COUNT) {
            throw new ScoreHttpError(409, '当前未满 4 人，不能发起提案', 'SEATS_NOT_FULL');
        }
        const bySeat = new Map(seated.map(p => [Number(p.seat_index), Number(p.id)]));
        for (const rs of roundSeats) {
            if (bySeat.get(Number(rs.seat_index)) !== Number(rs.player_id)) {
                throw new ScoreHttpError(409, '座位阵容已变动，不能再修改上一局的记录', 'ROSTER_CHANGED');
            }
        }
        return seated;
    }

    function insertConfirmationsForActor(proposalId, proposalVersion, roomId, actorPlayer, { isOwner, proxySeatIndex = null }) {
        const seated = db.prepare(`SELECT * FROM guandan_score_players WHERE room_id = ? AND seat_index IS NOT NULL ORDER BY seat_index ASC`).all(roomId);
        const bySeat = new Map(seated.map(p => [Number(p.seat_index), p]));
        const targets = [];

        if (proxySeatIndex !== null && proxySeatIndex !== undefined) {
            const targetPlayer = bySeat.get(proxySeatIndex);
            if (!targetPlayer) {
                throw new ScoreHttpError(400, '目标座位没有玩家', 'SEAT_EMPTY');
            }
            targets.push({
                seatIndex: proxySeatIndex,
                player: targetPlayer,
                isProxy: true,
                proxyByPlayerId: actorPlayer.id,
            });
        } else {
            targets.push({
                seatIndex: Number(actorPlayer.seat_index),
                player: actorPlayer,
                isProxy: false,
                proxyByPlayerId: null,
            });
            if (isOwner) {
                for (const p of seated) {
                    if (p.player_type === 'offline' && Number(p.id) !== Number(actorPlayer.id)) {
                        targets.push({
                            seatIndex: Number(p.seat_index),
                            player: p,
                            isProxy: true,
                            proxyByPlayerId: actorPlayer.id,
                        });
                    }
                }
            }
        }

        const insertStmt = db.prepare(`
            INSERT OR IGNORE INTO guandan_score_proposal_confirmations (
                proposal_id, proposal_version, seat_index, player_id, is_proxy, proxy_by_player_id
            ) VALUES (?, ?, ?, ?, ?, ?)
        `);

        const newlyConfirmed = [];
        for (const item of targets) {
            const result = insertStmt.run(
                proposalId,
                proposalVersion,
                item.seatIndex,
                item.player.id,
                item.isProxy ? 1 : 0,
                item.proxyByPlayerId,
            );
            if (result.changes > 0) {
                newlyConfirmed.push(item);
            }
        }
        return newlyConfirmed;
    }

    function buildConfirmationAuditEntries(confirmRows) {
        return confirmRows.map(c => ({
            seatIndex: Number(c.seat_index),
            displayName: c.seat_display_name,
            isProxy: Boolean(Number(c.is_proxy)),
            proxyByName: c.proxy_by_name || null,
            label: Number(c.is_proxy) ? '房主代确认' : '本人确认',
        }));
    }

    function formatProxySuffix(confirmAuditEntries) {
        const proxied = confirmAuditEntries.filter(item => item.isProxy).map(item => item.displayName);
        if (!proxied.length) return '';
        return `（含房主代确认：${proxied.join('、')}）`;
    }

    // 在 BEGIN IMMEDIATE 事务内使集齐 4 席确认的提案正式生效入账
    function finalizeApprovedProposal(room, proposalRow, actorPlayer) {
        const confirmRows = getConfirmations(proposalRow.id, proposalRow.version);
        if (confirmRows.length < SEAT_COUNT) return false;

        // CAS 保证绝对只入账一次
        const cas = db.prepare(`
            UPDATE guandan_score_proposals
            SET status = 'approved', resolved_by_player_id = ?, resolved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'pending' AND version = ?
        `).run(actorPlayer.id, proposalRow.id, proposalRow.version);
        if (cas.changes === 0) return false;

        const payload = JSON.parse(proposalRow.payload_json);
        const spec = {
            type: proposalRow.type,
            targetHandId: proposalRow.target_hand_id ? Number(proposalRow.target_hand_id) : null,
            rankings: payload.rankings,
            reason: payload.reason,
        };
        const { round, existingHands, calc } = validateAndPreviewForRoom(room, spec, { allowEditFinishedLatest: true });
        const { beforeReplay, afterReplay, preview } = calc;

        let targetHandId = proposalRow.target_hand_id ? Number(proposalRow.target_hand_id) : null;
        let handNumber = null;
        let beforeRankings = null;
        let afterRankings = null;
        let afterIsVoided = false;
        let actionDesc = '';

        if (proposalRow.type === 'record_hand') {
            handNumber = existingHands.reduce((max, item) => Math.max(max, Number(item.handNumber || 0)), 0) + 1;
            const inserted = db.prepare(`
                INSERT INTO guandan_score_hands (round_id, hand_number, rankings_json, status, created_by_player_id)
                VALUES (?, ?, ?, 'active', ?)
            `).run(round.id, handNumber, JSON.stringify(payload.rankings), proposalRow.proposed_by_player_id);
            targetHandId = Number(inserted.lastInsertRowid);
            afterRankings = payload.rankings.slice();
            const delta = preview.handDelta;
            const winText = delta.passedA
                ? `${teamLabel(delta.winnerTeam)}过 A 获胜`
                : delta.resetTo2
                    ? `${teamLabel(delta.failedATeam)}打 A 3 次不过退回 2`
                    : `${teamLabel(delta.winnerTeam)}${delta.doubleDown ? '双下' : ''}升 ${delta.upgrade} 级至 ${levelLabel(afterReplay.team0Level)}/${levelLabel(afterReplay.team1Level)}`;
            actionDesc = `录第 ${handNumber} 把生效（${winText}）`;
        } else if (proposalRow.type === 'edit_hand') {
            const oldHand = existingHands.find(h => Number(h.id) === targetHandId);
            handNumber = oldHand ? Number(oldHand.handNumber) : null;
            beforeRankings = oldHand ? oldHand.rankings.slice() : null;
            afterRankings = payload.rankings.slice();
            db.prepare(`
                UPDATE guandan_score_hands
                SET rankings_json = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(JSON.stringify(payload.rankings), targetHandId);
            actionDesc = `修改第 ${handNumber} 把名次生效`;
        } else if (proposalRow.type === 'void_hand') {
            const oldHand = existingHands.find(h => Number(h.id) === targetHandId);
            handNumber = oldHand ? Number(oldHand.handNumber) : null;
            beforeRankings = oldHand ? oldHand.rankings.slice() : null;
            afterRankings = null;
            afterIsVoided = true;
            db.prepare(`
                UPDATE guandan_score_hands
                SET status = 'voided', voided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(targetHandId);
            actionDesc = `作废第 ${handNumber} 把生效`;
        } else if (proposalRow.type === 'finish_round') {
            actionDesc = `手动结束第 ${round.round_number} 局生效`;
        }

        // 同步更新局状态（重放结果作为唯一权威）
        if (afterReplay.status === 'finished') {
            db.prepare(`
                UPDATE guandan_score_rounds
                SET status = 'finished',
                    winner_team = ?,
                    finish_reason = ?,
                    finished_at = COALESCE(finished_at, CURRENT_TIMESTAMP)
                WHERE id = ?
            `).run(afterReplay.winnerTeam, afterReplay.finishReason, round.id);
        } else {
            db.prepare(`
                UPDATE guandan_score_rounds
                SET status = 'playing',
                    winner_team = NULL,
                    finish_reason = NULL,
                    finished_at = NULL
                WHERE id = ?
            `).run(round.id);
        }

        const proposer = db.prepare(`SELECT display_name FROM guandan_score_players WHERE id = ?`).get(proposalRow.proposed_by_player_id);
        const confirmAuditEntries = buildConfirmationAuditEntries(confirmRows);
        const proxySuffix = formatProxySuffix(confirmAuditEntries);

        const beforeSnapshot = {
            ...summarizeRoundState(beforeReplay),
            ...(proposalRow.type === 'record_hand' || proposalRow.type === 'edit_hand' || proposalRow.type === 'void_hand'
                ? { rankings: beforeRankings, isVoided: false }
                : {}),
        };
        const afterSnapshot = {
            ...summarizeRoundState(afterReplay),
            ...(proposalRow.type === 'record_hand' || proposalRow.type === 'edit_hand' || proposalRow.type === 'void_hand'
                ? { rankings: afterRankings, isVoided: afterIsVoided }
                : {}),
        };

        insertAuditLog({
            roomId: room.id,
            roundId: round.id,
            proposalId: proposalRow.id,
            targetHandId,
            action: 'proposal_approved',
            actorSeatIndex: Number(actorPlayer.seat_index),
            actorPlayerId: Number(actorPlayer.id),
            actorName: actorPlayer.display_name,
            summary: `${actionDesc}${proxySuffix}`,
            details: {
                proposalType: proposalRow.type,
                proposalVersion: Number(proposalRow.version),
                ...(handNumber !== null ? { handNumber } : {}),
                proposedByName: proposer ? proposer.display_name : `${Number(proposalRow.proposed_by_seat) + 1}号位`,
                confirmations: confirmAuditEntries,
                before: beforeSnapshot,
                after: afterSnapshot,
                rejectReason: null,
            },
        });

        return true;
    }

    // ======================== 公开业务方法 ========================

    function listRoomsForUser(userId) {
        const rows = db.prepare(`
            SELECT DISTINCT r.*,
                (SELECT COUNT(*) FROM guandan_score_players p WHERE p.room_id = r.id AND p.seat_index IS NOT NULL) AS seat_count,
                (SELECT COUNT(*) FROM guandan_score_rounds rd WHERE rd.room_id = r.id) AS round_count
            FROM guandan_score_rooms r
            LEFT JOIN guandan_score_players p ON p.room_id = r.id AND p.user_id = ?
            WHERE r.owner_id = ? OR p.user_id = ?
            ORDER BY julianday(r.updated_at) DESC, r.id DESC
        `).all(userId, userId, userId);

        return rows.map(row => {
            const latestRound = getLatestRound(row.id);
            let currentRound = null;
            if (latestRound) {
                const roundSeats = getRoundSeats(latestRound.id);
                const replay = replayRound(formatRoundHandsInput(getRoundHands(latestRound.id)), {
                    failARule: row.fail_a_rule,
                    seatNameMap: seatNameMapFromRoundSeats(roundSeats),
                    manualFinished: latestRound.finish_reason === 'manual',
                });
                currentRound = {
                    roundNumber: Number(latestRound.round_number),
                    status: replay.status,
                    team0Level: replay.team0Level,
                    team1Level: replay.team1Level,
                    winnerTeam: replay.winnerTeam,
                };
            }
            return {
                id: Number(row.id),
                name: row.name,
                status: row.status,
                failARule: row.fail_a_rule,
                isOwner: Number(row.owner_id) === Number(userId),
                seatCount: Number(row.seat_count || 0),
                roundCount: Number(row.round_count || 0),
                currentRound,
                createdAt: toIsoTime(row.created_at),
                updatedAt: toIsoTime(row.updated_at),
                finishedAt: toIsoTime(row.finished_at),
            };
        });
    }

    function createRoom(user, body = {}) {
        const failARule = validateFailARule(body?.failARule ?? 'keep_a');
        const customName = normalizeDisplayName(body?.name ?? '', { label: '桌名', maxLen: 30, required: false });
        const roomName = customName || autoRoomName();
        const ownerDisplayName = normalizeDisplayName(
            Array.from(user.nickname || user.username || '房主').slice(0, 20).join('') || '房主',
            { label: '昵称', maxLen: 20, required: true },
        );
        const inviteCode = randomInviteCode();

        const tx = db.transaction(() => {
            const inserted = db.prepare(`
                INSERT INTO guandan_score_rooms (owner_id, name, status, invite_code, fail_a_rule, revision)
                VALUES (?, ?, 'lobby', ?, ?, 1)
            `).run(user.userId, roomName, inviteCode, failARule);
            const roomId = Number(inserted.lastInsertRowid);
            const playerInsert = db.prepare(`
                INSERT INTO guandan_score_players (room_id, seat_index, player_type, user_id, display_name)
                VALUES (?, 0, 'user', ?, ?)
            `).run(roomId, user.userId, ownerDisplayName);
            insertAuditLog({
                roomId,
                action: 'room_created',
                actorSeatIndex: 0,
                actorPlayerId: Number(playerInsert.lastInsertRowid),
                actorName: ownerDisplayName,
                summary: `创建记分桌「${roomName}」（打 A 规则：${failARule === 'reset_to_2' ? '三次不过退回 2' : '一直打 A 直到打过'}）`,
                details: { failARule },
            });
            return roomId;
        });

        const roomId = tx.immediate();
        const room = getRoomById(roomId);
        return buildSnapshotForRoom(room, { user });
    }

    function getRoomSnapshot(roomId, auth, options = {}) {
        const room = getRoomById(roomId);
        if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
        assertRoomReadAccess(room, auth);
        return buildSnapshotForRoom(room, auth, options);
    }

    function getInviteSnapshot(inviteCode, auth, options = {}) {
        const room = getRoomByInviteCode(inviteCode);
        if (!room) throw new ScoreHttpError(404, '邀请链接不存在或已失效', 'INVITE_NOT_FOUND');
        return buildSnapshotForRoom(room, auth, options);
    }

    function getRoundDetailByRoom(roomId, roundId, auth) {
        const room = getRoomById(roomId);
        if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
        assertRoomReadAccess(room, auth);
        const roundRow = db.prepare(`SELECT * FROM guandan_score_rounds WHERE id = ? AND room_id = ?`).get(roundId, room.id);
        if (!roundRow) throw new ScoreHttpError(404, '该局不存在', 'ROUND_NOT_FOUND');
        const playersById = new Map(getPlayersByRoom(room.id).map(p => [Number(p.id), p]));
        return buildRoundView(room, roundRow, playersById);
    }

    function getRoundDetailByInvite(inviteCode, roundId) {
        const room = getRoomByInviteCode(inviteCode);
        if (!room) throw new ScoreHttpError(404, '邀请链接不存在或已失效', 'INVITE_NOT_FOUND');
        const roundRow = db.prepare(`SELECT * FROM guandan_score_rounds WHERE id = ? AND room_id = ?`).get(roundId, room.id);
        if (!roundRow) throw new ScoreHttpError(404, '该局不存在', 'ROUND_NOT_FOUND');
        const playersById = new Map(getPlayersByRoom(room.id).map(p => [Number(p.id), p]));
        return buildRoundView(room, roundRow, playersById);
    }

    function resetInvite(roomId, auth) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const identity = requireOwner(room, auth);
            if (room.status === 'finished') throw new ScoreHttpError(409, '整场已结束，不能重置邀请码', 'ROOM_FINISHED');
            const newCode = randomInviteCode();
            db.prepare(`UPDATE guandan_score_rooms SET invite_code = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(newCode, room.id);
            const revision = bumpRevision(room.id);
            insertAuditLog({
                roomId: room.id,
                action: 'invite_reset',
                actorSeatIndex: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.seat_index) : null,
                actorPlayerId: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.id) : null,
                actorName: identity.activeSeatPlayer?.display_name || identity.user.nickname,
                summary: '房主重置了邀请链接',
            });
            return { newCode, revision };
        });
        const { newCode, revision } = tx.immediate();
        const fresh = getRoomById(roomId);
        return {
            inviteCode: newCode,
            revision,
            snapshot: buildSnapshotForRoom(fresh, auth),
        };
    }

    function joinByInvite(inviteCode, auth, body = {}) {
        const tx = db.transaction(() => {
            const room = getRoomByInviteCode(inviteCode);
            if (!room) throw new ScoreHttpError(404, '邀请链接不存在或已失效', 'INVITE_NOT_FOUND');

            const identity = resolveIdentity(room, auth);
            // 已经在本桌在座：幂等返回
            if (identity.activeSeatPlayer) {
                return {
                    alreadySeated: true,
                    roomId: Number(room.id),
                    seatIndex: Number(identity.activeSeatPlayer.seat_index),
                    playerId: Number(identity.activeSeatPlayer.id),
                    guestToken: identity.activeSeatPlayer.player_type === 'guest' ? auth.guestToken : null,
                };
            }

            assertCanManageSeats(room);

            const seated = db.prepare(`SELECT seat_index FROM guandan_score_players WHERE room_id = ? AND seat_index IS NOT NULL`).all(room.id);
            const occupied = new Set(seated.map(row => Number(row.seat_index)));
            let targetSeat;
            if (body?.seatIndex !== undefined && body?.seatIndex !== null && body?.seatIndex !== '') {
                targetSeat = parseSeatIndex(body.seatIndex);
                if (occupied.has(targetSeat)) {
                    throw new ScoreHttpError(409, '该座位已经有人了', 'SEAT_OCCUPIED');
                }
            } else {
                targetSeat = REQUIRED_SEATS.find(seat => !occupied.has(seat));
                if (targetSeat === undefined) {
                    throw new ScoreHttpError(409, '座位已满 4 人', 'ROOM_FULL');
                }
            }

            let playerId;
            let issuedGuestToken = null;
            let finalDisplayName;

            if (auth?.user) {
                const rawName = normalizeDisplayName(body?.displayName ?? '', { label: '昵称', maxLen: 20, required: false })
                    || normalizeDisplayName(Array.from(auth.user.nickname || auth.user.username || '玩家').slice(0, 20).join('') || '玩家', { label: '昵称', maxLen: 20, required: true });

                const existingUserRow = db.prepare(`SELECT * FROM guandan_score_players WHERE room_id = ? AND user_id = ?`).get(room.id, auth.user.userId);
                if (existingUserRow) {
                    finalDisplayName = uniqueDisplayName(room.id, rawName, existingUserRow.id);
                    db.prepare(`
                        UPDATE guandan_score_players
                        SET seat_index = ?, display_name = ?, updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(targetSeat, finalDisplayName, existingUserRow.id);
                    playerId = Number(existingUserRow.id);
                } else {
                    finalDisplayName = uniqueDisplayName(room.id, rawName);
                    const ins = db.prepare(`
                        INSERT INTO guandan_score_players (room_id, seat_index, player_type, user_id, display_name)
                        VALUES (?, ?, 'user', ?, ?)
                    `).run(room.id, targetSeat, auth.user.userId, finalDisplayName);
                    playerId = Number(ins.lastInsertRowid);
                }
            } else {
                const rawName = normalizeDisplayName(body?.displayName, { label: '昵称', maxLen: 20, required: true });
                finalDisplayName = uniqueDisplayName(room.id, rawName);
                issuedGuestToken = randomToken(24);
                const ins = db.prepare(`
                    INSERT INTO guandan_score_players (room_id, seat_index, player_type, user_id, display_name, guest_token_hash)
                    VALUES (?, ?, 'guest', NULL, ?, ?)
                `).run(room.id, targetSeat, finalDisplayName, hashToken(issuedGuestToken));
                playerId = Number(ins.lastInsertRowid);
            }

            insertAuditLog({
                roomId: room.id,
                action: 'seat_joined',
                actorSeatIndex: targetSeat,
                actorPlayerId: playerId,
                actorName: finalDisplayName,
                summary: `${finalDisplayName} 入座 ${targetSeat + 1} 号位（${teamLabel(teamOf(targetSeat))}）`,
                details: { seatIndex: targetSeat, playerType: auth?.user ? 'user' : 'guest' },
            });
            bumpRevision(room.id);

            return {
                alreadySeated: false,
                roomId: Number(room.id),
                seatIndex: targetSeat,
                playerId,
                guestToken: issuedGuestToken,
            };
        });

        const result = tx.immediate();
        const fresh = getRoomById(result.roomId);
        const effectiveAuth = {
            user: auth?.user || null,
            guestToken: result.guestToken || auth?.guestToken || null,
        };
        return {
            status: result.alreadySeated ? 200 : 201,
            data: {
                roomId: result.roomId,
                seatIndex: result.seatIndex,
                playerId: result.playerId,
                guestToken: result.guestToken,
                snapshot: buildSnapshotForRoom(fresh, effectiveAuth),
            },
        };
    }

    function swapSeats(roomId, auth, body = {}) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const identity = requireOwner(room, auth);
            assertCanManageSeats(room);

            const fromSeat = parseSeatIndex(body?.fromSeat);
            const toSeat = parseSeatIndex(body?.toSeat);
            if (fromSeat === toSeat) {
                throw new ScoreHttpError(400, '源座位与目标座位不能相同', 'INVALID_SWAP');
            }
            const fromPlayer = db.prepare(`SELECT * FROM guandan_score_players WHERE room_id = ? AND seat_index = ?`).get(room.id, fromSeat);
            if (!fromPlayer) {
                throw new ScoreHttpError(400, '源座位为空，无法移动', 'SEAT_EMPTY');
            }
            const toPlayer = db.prepare(`SELECT * FROM guandan_score_players WHERE room_id = ? AND seat_index = ?`).get(room.id, toSeat);

            // 先置空 seat_index 避开部分唯一索引冲突
            db.prepare(`UPDATE guandan_score_players SET seat_index = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(fromPlayer.id);
            if (toPlayer) {
                db.prepare(`UPDATE guandan_score_players SET seat_index = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(fromSeat, toPlayer.id);
                db.prepare(`UPDATE guandan_score_claim_requests SET seat_index = ? WHERE room_id = ? AND target_player_id = ? AND status = 'pending'`)
                    .run(fromSeat, room.id, toPlayer.id);
            }
            db.prepare(`UPDATE guandan_score_players SET seat_index = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(toSeat, fromPlayer.id);
            db.prepare(`UPDATE guandan_score_claim_requests SET seat_index = ? WHERE room_id = ? AND target_player_id = ? AND status = 'pending'`)
                .run(toSeat, room.id, fromPlayer.id);

            const actorName = identity.activeSeatPlayer?.display_name || identity.user.nickname;
            const summary = toPlayer
                ? `交换座位：${fromPlayer.display_name}（${fromSeat + 1}→${toSeat + 1}号位）与 ${toPlayer.display_name}（${toSeat + 1}→${fromSeat + 1}号位）`
                : `移动座位：${fromPlayer.display_name}（${fromSeat + 1}→${toSeat + 1}号位）`;

            insertAuditLog({
                roomId: room.id,
                action: 'seat_swapped',
                actorSeatIndex: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.seat_index) : null,
                actorPlayerId: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.id) : null,
                actorName,
                summary,
                details: { fromSeat, toSeat, fromPlayerId: Number(fromPlayer.id), toPlayerId: toPlayer ? Number(toPlayer.id) : null },
            });
            bumpRevision(room.id);
        });
        tx.immediate();
        return buildSnapshotForRoom(getRoomById(roomId), auth);
    }

    function kickSeat(roomId, seatIndexRaw, auth) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const identity = requireOwner(room, auth);
            assertCanManageSeats(room);

            const seatIndex = parseSeatIndex(seatIndexRaw);
            const target = db.prepare(`SELECT * FROM guandan_score_players WHERE room_id = ? AND seat_index = ?`).get(room.id, seatIndex);
            if (!target) throw new ScoreHttpError(400, '该座位是空的', 'SEAT_EMPTY');
            if (target.user_id !== null && Number(target.user_id) === Number(room.owner_id)) {
                throw new ScoreHttpError(400, '不能将房主移出座位', 'CANNOT_KICK_OWNER');
            }

            db.prepare(`
                UPDATE guandan_score_players
                SET seat_index = NULL,
                    guest_token_hash = CASE WHEN player_type = 'guest' THEN NULL ELSE guest_token_hash END,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(target.id);
            db.prepare(`
                UPDATE guandan_score_claim_requests
                SET status = 'rejected', reject_reason = '座位已被移出', resolved_by_user_id = ?, resolved_at = CURRENT_TIMESTAMP
                WHERE room_id = ? AND target_player_id = ? AND status = 'pending'
            `).run(identity.user.userId, room.id, target.id);

            insertAuditLog({
                roomId: room.id,
                action: 'seat_kicked',
                actorSeatIndex: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.seat_index) : null,
                actorPlayerId: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.id) : null,
                actorName: identity.activeSeatPlayer?.display_name || identity.user.nickname,
                summary: `将 ${target.display_name} 移出 ${seatIndex + 1} 号位`,
                details: { seatIndex, targetPlayerId: Number(target.id), targetName: target.display_name },
            });
            bumpRevision(room.id);
        });
        tx.immediate();
        return buildSnapshotForRoom(getRoomById(roomId), auth);
    }

    function addOfflineSeat(roomId, auth, body = {}) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const identity = requireOwner(room, auth);
            assertCanManageSeats(room);

            const rawName = normalizeDisplayName(body?.displayName, { label: '线下席位昵称', maxLen: 20, required: true });
            const seated = db.prepare(`SELECT seat_index FROM guandan_score_players WHERE room_id = ? AND seat_index IS NOT NULL`).all(room.id);
            const occupied = new Set(seated.map(row => Number(row.seat_index)));

            let targetSeat;
            if (body?.seatIndex !== undefined && body?.seatIndex !== null && body?.seatIndex !== '') {
                targetSeat = parseSeatIndex(body.seatIndex);
                if (occupied.has(targetSeat)) throw new ScoreHttpError(409, '该座位已经有人了', 'SEAT_OCCUPIED');
            } else {
                targetSeat = REQUIRED_SEATS.find(seat => !occupied.has(seat));
                if (targetSeat === undefined) throw new ScoreHttpError(409, '座位已满 4 人', 'ROOM_FULL');
            }

            const displayName = uniqueDisplayName(room.id, rawName);
            const ins = db.prepare(`
                INSERT INTO guandan_score_players (room_id, seat_index, player_type, user_id, display_name)
                VALUES (?, ?, 'offline', NULL, ?)
            `).run(room.id, targetSeat, displayName);

            insertAuditLog({
                roomId: room.id,
                action: 'offline_seat_added',
                actorSeatIndex: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.seat_index) : null,
                actorPlayerId: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.id) : null,
                actorName: identity.activeSeatPlayer?.display_name || identity.user.nickname,
                summary: `添加线下席位「${displayName}」至 ${targetSeat + 1} 号位`,
                details: { seatIndex: targetSeat, playerId: Number(ins.lastInsertRowid), displayName },
            });
            bumpRevision(room.id);
        });
        tx.immediate();
        return buildSnapshotForRoom(getRoomById(roomId), auth);
    }

    function removeOfflineSeat(roomId, seatIndexRaw, auth) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const identity = requireOwner(room, auth);
            assertCanManageSeats(room);

            const seatIndex = parseSeatIndex(seatIndexRaw);
            const target = db.prepare(`SELECT * FROM guandan_score_players WHERE room_id = ? AND seat_index = ?`).get(room.id, seatIndex);
            if (!target || target.player_type !== 'offline') {
                throw new ScoreHttpError(400, '该座位不是线下席位', 'NOT_OFFLINE_SEAT');
            }

            db.prepare(`UPDATE guandan_score_players SET seat_index = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(target.id);
            insertAuditLog({
                roomId: room.id,
                action: 'offline_seat_removed',
                actorSeatIndex: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.seat_index) : null,
                actorPlayerId: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.id) : null,
                actorName: identity.activeSeatPlayer?.display_name || identity.user.nickname,
                summary: `移除 ${seatIndex + 1} 号位线下席位「${target.display_name}」`,
                details: { seatIndex, playerId: Number(target.id), displayName: target.display_name },
            });
            bumpRevision(room.id);
        });
        tx.immediate();
        return buildSnapshotForRoom(getRoomById(roomId), auth);
    }

    // ======================== 游客认领座位 ========================

    function createClaimRequest(inviteCode, body = {}) {
        const tx = db.transaction(() => {
            const room = getRoomByInviteCode(inviteCode);
            if (!room) throw new ScoreHttpError(404, '邀请链接不存在或已失效', 'INVITE_NOT_FOUND');
            if (room.status === 'finished') throw new ScoreHttpError(409, '整场已结束，不能认领座位', 'ROOM_FINISHED');

            const seatIndex = parseSeatIndex(body?.seatIndex);
            const note = normalizeOptionalText(body?.note, { label: '认领备注', maxLen: 100 });
            const target = db.prepare(`SELECT * FROM guandan_score_players WHERE room_id = ? AND seat_index = ?`).get(room.id, seatIndex);
            if (!target || target.player_type !== 'guest') {
                throw new ScoreHttpError(400, '只有游客席位才能发起认领', 'NOT_GUEST_SEAT');
            }

            const claimSecret = randomToken(32);
            const ins = db.prepare(`
                INSERT INTO guandan_score_claim_requests (room_id, seat_index, target_player_id, claim_secret_hash, note, status)
                VALUES (?, ?, ?, ?, ?, 'pending')
            `).run(room.id, seatIndex, target.id, hashToken(claimSecret), note);

            bumpRevision(room.id);
            const created = db.prepare(`SELECT created_at FROM guandan_score_claim_requests WHERE id = ?`).get(ins.lastInsertRowid);
            return {
                id: Number(ins.lastInsertRowid),
                roomId: Number(room.id),
                seatIndex,
                status: 'pending',
                claimSecret,
                createdAt: toIsoTime(created.created_at),
            };
        });
        return tx.immediate();
    }

    function pollClaimRequest(inviteCode, requestIdRaw, claimSecret) {
        const tx = db.transaction(() => {
            const room = getRoomByInviteCode(inviteCode);
            if (!room) throw new ScoreHttpError(404, '邀请链接不存在或已失效', 'INVITE_NOT_FOUND');
            const requestId = parsePositiveInt(requestIdRaw, '认领编号');
            const row = db.prepare(`SELECT * FROM guandan_score_claim_requests WHERE id = ? AND room_id = ?`).get(requestId, room.id);
            if (!row) throw new ScoreHttpError(404, '认领申请不存在', 'CLAIM_NOT_FOUND');
            if (!claimSecret || hashToken(claimSecret) !== row.claim_secret_hash) {
                throw new ScoreHttpError(403, '认领密钥无效', 'INVALID_CLAIM_SECRET');
            }

            if (row.status === 'pending') {
                return { id: Number(row.id), seatIndex: Number(row.seat_index), status: 'pending' };
            }
            if (row.status === 'rejected') {
                return {
                    id: Number(row.id),
                    seatIndex: Number(row.seat_index),
                    status: 'rejected',
                    rejectReason: row.reject_reason || null,
                };
            }

            // approved: 一次性领取
            if (row.claimed_at || !row.issued_guest_token) {
                throw new ScoreHttpError(409, '该认领令牌已被领取，请勿重复获取', 'CLAIM_ALREADY_CONSUMED');
            }
            const cas = db.prepare(`
                UPDATE guandan_score_claim_requests
                SET issued_guest_token = NULL, claimed_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status = 'approved' AND claimed_at IS NULL
            `).run(row.id);
            if (cas.changes === 0) {
                throw new ScoreHttpError(409, '该认领令牌已被领取，请勿重复获取', 'CLAIM_ALREADY_CONSUMED');
            }
            return {
                id: Number(row.id),
                roomId: Number(room.id),
                seatIndex: Number(row.seat_index),
                playerId: Number(row.target_player_id),
                status: 'approved',
                guestToken: row.issued_guest_token,
            };
        });
        return tx.immediate();
    }

    function approveClaimRequest(roomId, requestIdRaw, auth) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const identity = requireOwner(room, auth);
            if (room.status === 'finished') throw new ScoreHttpError(409, '整场已结束，不能审批认领', 'ROOM_FINISHED');

            const requestId = parsePositiveInt(requestIdRaw, '认领编号');
            const claim = db.prepare(`SELECT * FROM guandan_score_claim_requests WHERE id = ? AND room_id = ?`).get(requestId, room.id);
            if (!claim) throw new ScoreHttpError(404, '认领申请不存在', 'CLAIM_NOT_FOUND');
            if (claim.status !== 'pending') throw new ScoreHttpError(409, '该认领申请已处理', 'CLAIM_ALREADY_RESOLVED');

            const targetPlayer = db.prepare(`SELECT * FROM guandan_score_players WHERE id = ? AND room_id = ?`).get(claim.target_player_id, room.id);
            if (!targetPlayer || targetPlayer.seat_index === null || targetPlayer.player_type !== 'guest') {
                throw new ScoreHttpError(409, '目标游客席位已变更，无法批准认领', 'CLAIM_TARGET_INVALID');
            }

            const newGuestToken = randomToken(24);
            // 立即更新 guest_token_hash，使旧令牌即刻失效
            db.prepare(`
                UPDATE guandan_score_players
                SET guest_token_hash = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(hashToken(newGuestToken), targetPlayer.id);

            db.prepare(`
                UPDATE guandan_score_claim_requests
                SET status = 'approved',
                    seat_index = ?,
                    issued_guest_token = ?,
                    resolved_by_user_id = ?,
                    resolved_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(targetPlayer.seat_index, newGuestToken, identity.user.userId, claim.id);

            // 同玩家其余待处理认领一并拒绝
            db.prepare(`
                UPDATE guandan_score_claim_requests
                SET status = 'rejected',
                    reject_reason = '已批准其他认领申请',
                    resolved_by_user_id = ?,
                    resolved_at = CURRENT_TIMESTAMP
                WHERE room_id = ? AND target_player_id = ? AND status = 'pending' AND id <> ?
            `).run(identity.user.userId, room.id, targetPlayer.id, claim.id);

            insertAuditLog({
                roomId: room.id,
                action: 'claim_approved',
                actorSeatIndex: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.seat_index) : null,
                actorPlayerId: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.id) : null,
                actorName: identity.activeSeatPlayer?.display_name || identity.user.nickname,
                summary: `房主批准了 ${Number(targetPlayer.seat_index) + 1} 号位（${targetPlayer.display_name}）的座位认领，旧设备令牌已失效`,
                details: { claimRequestId: Number(claim.id), seatIndex: Number(targetPlayer.seat_index), targetPlayerId: Number(targetPlayer.id) },
            });
            bumpRevision(room.id);
        });
        tx.immediate();
        return buildSnapshotForRoom(getRoomById(roomId), auth);
    }

    function rejectClaimRequest(roomId, requestIdRaw, auth, body = {}) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const identity = requireOwner(room, auth);
            const requestId = parsePositiveInt(requestIdRaw, '认领编号');
            const claim = db.prepare(`SELECT * FROM guandan_score_claim_requests WHERE id = ? AND room_id = ?`).get(requestId, room.id);
            if (!claim) throw new ScoreHttpError(404, '认领申请不存在', 'CLAIM_NOT_FOUND');
            if (claim.status !== 'pending') throw new ScoreHttpError(409, '该认领申请已处理', 'CLAIM_ALREADY_RESOLVED');

            const reason = normalizeOptionalText(body?.reason, { label: '拒绝原因', maxLen: 100 });
            db.prepare(`
                UPDATE guandan_score_claim_requests
                SET status = 'rejected', reject_reason = ?, resolved_by_user_id = ?, resolved_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(reason, identity.user.userId, claim.id);

            insertAuditLog({
                roomId: room.id,
                action: 'claim_rejected',
                actorSeatIndex: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.seat_index) : null,
                actorPlayerId: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.id) : null,
                actorName: identity.activeSeatPlayer?.display_name || identity.user.nickname,
                summary: `房主拒绝了 ${Number(claim.seat_index) + 1} 号位的座位认领${reason ? `（${reason}）` : ''}`,
                details: { claimRequestId: Number(claim.id), seatIndex: Number(claim.seat_index), reason },
            });
            bumpRevision(room.id);
        });
        tx.immediate();
        return buildSnapshotForRoom(getRoomById(roomId), auth);
    }

    // ======================== 开局 / 再来一局 ========================

    function startRound(roomId, auth) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const identity = requireOwner(room, auth);
            if (room.status === 'finished') throw new ScoreHttpError(409, '整场已结束，不能再开新局', 'ROOM_FINISHED');
            if (getPendingProposal(room.id)) {
                throw new ScoreHttpError(409, '当前有待确认提案，不能开新局', 'PENDING_PROPOSAL_EXISTS');
            }
            const latest = getLatestRound(room.id);
            if (latest && latest.status === 'playing') {
                throw new ScoreHttpError(409, '当前局尚未结束，不能开新局', 'ROUND_IN_PROGRESS');
            }

            const seated = db.prepare(`SELECT * FROM guandan_score_players WHERE room_id = ? AND seat_index IS NOT NULL ORDER BY seat_index ASC`).all(room.id);
            if (seated.length !== SEAT_COUNT) {
                throw new ScoreHttpError(409, '必须坐满 4 人才能开局', 'SEATS_NOT_FULL');
            }

            const nextRoundNumber = latest ? Number(latest.round_number) + 1 : 1;
            const ins = db.prepare(`
                INSERT INTO guandan_score_rounds (room_id, round_number, status)
                VALUES (?, ?, 'playing')
            `).run(room.id, nextRoundNumber);
            const roundId = Number(ins.lastInsertRowid);

            const insertSeat = db.prepare(`
                INSERT INTO guandan_score_round_seats (round_id, seat_index, team_index, player_id, display_name)
                VALUES (?, ?, ?, ?, ?)
            `);
            for (const p of seated) {
                insertSeat.run(roundId, p.seat_index, teamOf(Number(p.seat_index)), p.id, p.display_name);
            }

            if (room.status === 'lobby') {
                db.prepare(`UPDATE guandan_score_rooms SET status = 'playing', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(room.id);
            }

            insertAuditLog({
                roomId: room.id,
                roundId,
                action: 'round_started',
                actorSeatIndex: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.seat_index) : null,
                actorPlayerId: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.id) : null,
                actorName: identity.activeSeatPlayer?.display_name || identity.user.nickname,
                summary: `开启第 ${nextRoundNumber} 局（甲队：${seated[0].display_name}、${seated[2].display_name} vs 乙队：${seated[1].display_name}、${seated[3].display_name}）`,
                details: {
                    roundNumber: nextRoundNumber,
                    seats: seated.map(p => ({ seatIndex: Number(p.seat_index), playerId: Number(p.id), displayName: p.display_name })),
                },
            });
            bumpRevision(room.id);
        });
        tx.immediate();
        return buildSnapshotForRoom(getRoomById(roomId), auth);
    }

    // ======================== 预览与统一提案 ========================

    function previewForRoom(roomId, auth, body = {}) {
        const room = getRoomById(roomId);
        if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
        requireSeatedPlayer(room, auth);
        if (room.status === 'finished') throw new ScoreHttpError(409, '整场已结束', 'ROOM_FINISHED');
        const { calc } = validateAndPreviewForRoom(room, body, { allowEditFinishedLatest: true });
        return { preview: calc.preview };
    }

    function createProposal(roomId, auth, body = {}) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const { identity, seatPlayer } = requireSeatedPlayer(room, auth);
            if (room.status === 'finished') throw new ScoreHttpError(409, '整场已结束，不能提交提案', 'ROOM_FINISHED');

            if (getPendingProposal(room.id)) {
                throw new ScoreHttpError(409, '全桌已有待确认提案，请先处理后再提交', 'PENDING_PROPOSAL_EXISTS');
            }

            const { round, roundSeats, targetHandId, payload, calc } = validateAndPreviewForRoom(room, body, { allowEditFinishedLatest: true });
            assertRoundRosterMatchesCurrentSeats(room.id, roundSeats);

            let proposalId;
            try {
                const ins = db.prepare(`
                    INSERT INTO guandan_score_proposals (
                        room_id, round_id, type, target_hand_id, payload_json, preview_json,
                        version, status, proposed_by_seat, proposed_by_player_id
                    ) VALUES (?, ?, ?, ?, ?, ?, 1, 'pending', ?, ?)
                `).run(
                    room.id,
                    round.id,
                    body.type,
                    targetHandId,
                    JSON.stringify(payload),
                    JSON.stringify(calc.preview),
                    seatPlayer.seat_index,
                    seatPlayer.id,
                );
                proposalId = Number(ins.lastInsertRowid);
            } catch (error) {
                if (error && error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
                    throw new ScoreHttpError(409, '全桌已有待确认提案，请先处理后再提交', 'PENDING_PROPOSAL_EXISTS');
                }
                throw error;
            }

            const newlyConfirmed = insertConfirmationsForActor(proposalId, 1, room.id, seatPlayer, { isOwner: identity.isOwner });
            const proposalRow = getProposalById(room.id, proposalId);
            const applied = finalizeApprovedProposal(room, proposalRow, seatPlayer);

            if (!applied) {
                const confirmRows = getConfirmations(proposalId, 1);
                const confirmAuditEntries = buildConfirmationAuditEntries(confirmRows);
                insertAuditLog({
                    roomId: room.id,
                    roundId: round.id,
                    proposalId,
                    targetHandId,
                    action: 'proposal_created',
                    actorSeatIndex: Number(seatPlayer.seat_index),
                    actorPlayerId: Number(seatPlayer.id),
                    actorName: seatPlayer.display_name,
                    summary: `${seatPlayer.display_name} 发起了提案（${body.type}）${formatProxySuffix(confirmAuditEntries)}`,
                    details: {
                        proposalType: body.type,
                        proposalVersion: 1,
                        payload,
                        confirmations: confirmAuditEntries,
                        autoProxiedCount: newlyConfirmed.filter(item => item.isProxy).length,
                    },
                });
            }

            bumpRevision(room.id);
            return { proposalId, applied };
        });

        const { proposalId, applied } = tx.immediate();
        const fresh = getRoomById(roomId);
        const playersById = new Map(getPlayersByRoom(roomId).map(p => [Number(p.id), p]));
        return {
            proposal: formatProposalView(getProposalById(roomId, proposalId), playersById),
            applied,
            snapshot: buildSnapshotForRoom(fresh, auth),
        };
    }

    function updateProposal(roomId, proposalIdRaw, auth, body = {}) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const { identity, seatPlayer } = requireSeatedPlayer(room, auth);
            if (room.status === 'finished') throw new ScoreHttpError(409, '整场已结束', 'ROOM_FINISHED');

            const proposalId = parsePositiveInt(proposalIdRaw, '提案编号');
            const proposal = getProposalById(room.id, proposalId);
            if (!proposal) throw new ScoreHttpError(404, '提案不存在', 'PROPOSAL_NOT_FOUND');
            if (proposal.status !== 'pending') {
                throw new ScoreHttpError(409, '提案已结束，不能修改', 'PROPOSAL_ALREADY_RESOLVED');
            }
            if (!identity.isOwner && Number(proposal.proposed_by_player_id) !== Number(seatPlayer.id)) {
                throw new ScoreHttpError(403, '只有提案发起人或房主可以修改提案', 'FORBIDDEN');
            }
            if (body?.version !== undefined && body?.version !== null) {
                const expectedVersion = parsePositiveInt(body.version, '提案版本');
                if (expectedVersion !== Number(proposal.version)) {
                    throw new ScoreHttpError(409, '提案版本已变更，请刷新后重试', 'PROPOSAL_VERSION_MISMATCH', {
                        currentVersion: Number(proposal.version),
                    });
                }
            }

            const oldPayload = JSON.parse(proposal.payload_json);
            const nextSpec = {
                type: proposal.type,
                targetHandId: proposal.target_hand_id ? Number(proposal.target_hand_id) : null,
                rankings: body?.rankings !== undefined ? body.rankings : oldPayload.rankings,
                reason: body?.reason !== undefined ? body.reason : oldPayload.reason,
            };
            const { round, roundSeats, payload, calc } = validateAndPreviewForRoom(room, nextSpec, { allowEditFinishedLatest: true });
            assertRoundRosterMatchesCurrentSeats(room.id, roundSeats);

            const nextVersion = Number(proposal.version) + 1;
            db.prepare(`
                UPDATE guandan_score_proposals
                SET payload_json = ?, preview_json = ?, version = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status = 'pending'
            `).run(JSON.stringify(payload), JSON.stringify(calc.preview), nextVersion, proposal.id);

            // 清空旧确认记录，重新为修改人（以及房主代确认的线下席位）自动确认
            db.prepare(`DELETE FROM guandan_score_proposal_confirmations WHERE proposal_id = ?`).run(proposal.id);
            insertConfirmationsForActor(proposal.id, nextVersion, room.id, seatPlayer, { isOwner: identity.isOwner });

            const updatedRow = getProposalById(room.id, proposal.id);
            const applied = finalizeApprovedProposal(room, updatedRow, seatPlayer);

            if (!applied) {
                const confirmRows = getConfirmations(proposal.id, nextVersion);
                const confirmAuditEntries = buildConfirmationAuditEntries(confirmRows);
                insertAuditLog({
                    roomId: room.id,
                    roundId: round.id,
                    proposalId: proposal.id,
                    targetHandId: proposal.target_hand_id ? Number(proposal.target_hand_id) : null,
                    action: 'proposal_updated',
                    actorSeatIndex: Number(seatPlayer.seat_index),
                    actorPlayerId: Number(seatPlayer.id),
                    actorName: seatPlayer.display_name,
                    summary: `${seatPlayer.display_name} 修改了提案内容（版本升至 v${nextVersion}，已清空他人确认）${formatProxySuffix(confirmAuditEntries)}`,
                    details: {
                        proposalType: proposal.type,
                        oldVersion: Number(proposal.version),
                        proposalVersion: nextVersion,
                        oldPayload,
                        payload,
                        confirmations: confirmAuditEntries,
                    },
                });
            }

            bumpRevision(room.id);
            return { proposalId: Number(proposal.id), applied };
        });

        const { proposalId, applied } = tx.immediate();
        const fresh = getRoomById(roomId);
        const playersById = new Map(getPlayersByRoom(roomId).map(p => [Number(p.id), p]));
        return {
            proposal: formatProposalView(getProposalById(roomId, proposalId), playersById),
            applied,
            snapshot: buildSnapshotForRoom(fresh, auth),
        };
    }

    function confirmProposal(roomId, proposalIdRaw, auth, body = {}) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const { identity, seatPlayer } = requireSeatedPlayer(room, auth);
            if (room.status === 'finished') throw new ScoreHttpError(409, '整场已结束', 'ROOM_FINISHED');

            const proposalId = parsePositiveInt(proposalIdRaw, '提案编号');
            const expectedVersion = parsePositiveInt(body?.version, '提案版本');

            let proxySeatIndex = null;
            if (body?.proxySeatIndex !== undefined && body?.proxySeatIndex !== null && body?.proxySeatIndex !== '') {
                if (!identity.isOwner) {
                    throw new ScoreHttpError(403, '只有房主可以代确认其他座位', 'OWNER_REQUIRED');
                }
                proxySeatIndex = parseSeatIndex(body.proxySeatIndex);
            }

            const proposal = getProposalById(room.id, proposalId);
            if (!proposal) throw new ScoreHttpError(404, '提案不存在', 'PROPOSAL_NOT_FOUND');

            if (Number(proposal.version) !== expectedVersion) {
                throw new ScoreHttpError(409, '提案内容已更新，请核对最新版本后再确认', 'PROPOSAL_VERSION_MISMATCH', {
                    currentVersion: Number(proposal.version),
                });
            }
            if (proposal.status === 'rejected' || proposal.status === 'cancelled') {
                throw new ScoreHttpError(409, '该提案已被驳回或撤销', 'PROPOSAL_ALREADY_RESOLVED');
            }
            if (proposal.status === 'approved') {
                // 并发确认幂等：同版本已生效，直接成功返回
                return { applied: true, alreadyApproved: true };
            }

            const newlyConfirmed = insertConfirmationsForActor(proposal.id, expectedVersion, room.id, seatPlayer, {
                isOwner: identity.isOwner,
                proxySeatIndex,
            });

            const applied = finalizeApprovedProposal(room, proposal, seatPlayer);
            if (applied) {
                bumpRevision(room.id);
                return { applied: true, alreadyApproved: false };
            }

            if (newlyConfirmed.length > 0) {
                const confirmEntries = newlyConfirmed.map(item => ({
                    seatIndex: item.seatIndex,
                    displayName: item.player.display_name,
                    isProxy: item.isProxy,
                    proxyByName: item.isProxy ? seatPlayer.display_name : null,
                    label: item.isProxy ? '房主代确认' : '本人确认',
                }));
                const hasProxy = confirmEntries.some(item => item.isProxy);
                const names = confirmEntries.map(item => item.displayName).join('、');
                const summary = hasProxy
                    ? `${seatPlayer.display_name} 确认提案（房主代确认：${confirmEntries.filter(i => i.isProxy).map(i => i.displayName).join('、')}）`
                    : `${names} 已确认提案`;

                insertAuditLog({
                    roomId: room.id,
                    roundId: Number(proposal.round_id),
                    proposalId: Number(proposal.id),
                    targetHandId: proposal.target_hand_id ? Number(proposal.target_hand_id) : null,
                    action: 'proposal_confirmed',
                    actorSeatIndex: Number(seatPlayer.seat_index),
                    actorPlayerId: Number(seatPlayer.id),
                    actorName: seatPlayer.display_name,
                    summary,
                    details: {
                        proposalType: proposal.type,
                        proposalVersion: expectedVersion,
                        confirmations: confirmEntries,
                    },
                });
                bumpRevision(room.id);
            }

            return { applied: false, alreadyApproved: false };
        });

        const result = tx.immediate();
        return {
            applied: result.applied,
            alreadyApproved: result.alreadyApproved,
            snapshot: buildSnapshotForRoom(getRoomById(roomId), auth),
        };
    }

    function rejectProposal(roomId, proposalIdRaw, auth, body = {}) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const { seatPlayer } = requireSeatedPlayer(room, auth);
            if (room.status === 'finished') throw new ScoreHttpError(409, '整场已结束', 'ROOM_FINISHED');

            const proposalId = parsePositiveInt(proposalIdRaw, '提案编号');
            const expectedVersion = parsePositiveInt(body?.version, '提案版本');
            const reason = normalizeOptionalText(body?.reason, { label: '驳回原因', maxLen: 200 });
            if (!reason) {
                throw new ScoreHttpError(400, '驳回提案必须填写原因', 'REJECT_REASON_REQUIRED');
            }

            const proposal = getProposalById(room.id, proposalId);
            if (!proposal) throw new ScoreHttpError(404, '提案不存在', 'PROPOSAL_NOT_FOUND');
            if (Number(proposal.version) !== expectedVersion) {
                throw new ScoreHttpError(409, '提案内容已更新，请核对最新版本后再操作', 'PROPOSAL_VERSION_MISMATCH', {
                    currentVersion: Number(proposal.version),
                });
            }
            if (proposal.status !== 'pending') {
                throw new ScoreHttpError(409, '该提案已结束，无法驳回', 'PROPOSAL_ALREADY_RESOLVED');
            }

            db.prepare(`
                UPDATE guandan_score_proposals
                SET status = 'rejected', reject_reason = ?, resolved_by_player_id = ?, resolved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status = 'pending' AND version = ?
            `).run(reason, seatPlayer.id, proposal.id, expectedVersion);

            insertAuditLog({
                roomId: room.id,
                roundId: Number(proposal.round_id),
                proposalId: Number(proposal.id),
                targetHandId: proposal.target_hand_id ? Number(proposal.target_hand_id) : null,
                action: 'proposal_rejected',
                actorSeatIndex: Number(seatPlayer.seat_index),
                actorPlayerId: Number(seatPlayer.id),
                actorName: seatPlayer.display_name,
                summary: `${seatPlayer.display_name} 驳回了提案（原因：${reason}）`,
                details: {
                    proposalType: proposal.type,
                    proposalVersion: expectedVersion,
                    rejectReason: reason,
                },
            });
            bumpRevision(room.id);
        });
        tx.immediate();
        return buildSnapshotForRoom(getRoomById(roomId), auth);
    }

    function cancelProposal(roomId, proposalIdRaw, auth, body = {}) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const { identity, seatPlayer } = requireSeatedPlayer(room, auth);
            if (room.status === 'finished') throw new ScoreHttpError(409, '整场已结束', 'ROOM_FINISHED');

            const proposalId = parsePositiveInt(proposalIdRaw, '提案编号');
            const proposal = getProposalById(room.id, proposalId);
            if (!proposal) throw new ScoreHttpError(404, '提案不存在', 'PROPOSAL_NOT_FOUND');
            if (proposal.status !== 'pending') {
                throw new ScoreHttpError(409, '该提案已结束，无法撤销', 'PROPOSAL_ALREADY_RESOLVED');
            }
            if (!identity.isOwner && Number(proposal.proposed_by_player_id) !== Number(seatPlayer.id)) {
                throw new ScoreHttpError(403, '只有提案发起人或房主可以撤销提案', 'FORBIDDEN');
            }
            if (body?.version !== undefined && body?.version !== null) {
                const expectedVersion = parsePositiveInt(body.version, '提案版本');
                if (expectedVersion !== Number(proposal.version)) {
                    throw new ScoreHttpError(409, '提案版本已变更', 'PROPOSAL_VERSION_MISMATCH', {
                        currentVersion: Number(proposal.version),
                    });
                }
            }

            db.prepare(`
                UPDATE guandan_score_proposals
                SET status = 'cancelled', resolved_by_player_id = ?, resolved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status = 'pending'
            `).run(seatPlayer.id, proposal.id);

            insertAuditLog({
                roomId: room.id,
                roundId: Number(proposal.round_id),
                proposalId: Number(proposal.id),
                targetHandId: proposal.target_hand_id ? Number(proposal.target_hand_id) : null,
                action: 'proposal_cancelled',
                actorSeatIndex: Number(seatPlayer.seat_index),
                actorPlayerId: Number(seatPlayer.id),
                actorName: seatPlayer.display_name,
                summary: `${seatPlayer.display_name} 撤销了提案`,
                details: {
                    proposalType: proposal.type,
                    proposalVersion: Number(proposal.version),
                },
            });
            bumpRevision(room.id);
        });
        tx.immediate();
        return buildSnapshotForRoom(getRoomById(roomId), auth);
    }

    // ======================== 结束整场 ========================

    function finishRoom(roomId, auth) {
        const tx = db.transaction(() => {
            const room = getRoomById(roomId);
            if (!room) throw new ScoreHttpError(404, '记分桌不存在', 'ROOM_NOT_FOUND');
            const identity = requireOwner(room, auth);
            if (room.status === 'finished') throw new ScoreHttpError(409, '整场已经结束', 'ROOM_FINISHED');
            if (getPendingProposal(room.id)) {
                throw new ScoreHttpError(409, '当前有待确认提案，请先处理后再结束整场', 'PENDING_PROPOSAL_EXISTS');
            }

            const latest = getLatestRound(room.id);
            if (latest && latest.status === 'playing') {
                db.prepare(`
                    UPDATE guandan_score_rounds
                    SET status = 'finished', winner_team = NULL, finish_reason = 'manual', finished_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                `).run(latest.id);
            }

            db.prepare(`
                UPDATE guandan_score_claim_requests
                SET status = 'rejected', reject_reason = '整场已结束', resolved_by_user_id = ?, resolved_at = CURRENT_TIMESTAMP
                WHERE room_id = ? AND status = 'pending'
            `).run(identity.user.userId, room.id);

            db.prepare(`
                UPDATE guandan_score_rooms
                SET status = 'finished', finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(room.id);

            insertAuditLog({
                roomId: room.id,
                roundId: latest ? Number(latest.id) : null,
                action: 'room_finished',
                actorSeatIndex: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.seat_index) : null,
                actorPlayerId: identity.activeSeatPlayer ? Number(identity.activeSeatPlayer.id) : null,
                actorName: identity.activeSeatPlayer?.display_name || identity.user.nickname,
                summary: '房主结束了整场记分，邀请链接已切换为只读战绩页',
            });
            bumpRevision(room.id);
        });
        tx.immediate();
        return buildSnapshotForRoom(getRoomById(roomId), auth);
    }

    return {
        addOfflineSeat,
        approveClaimRequest,
        canManageSeatsNow,
        cancelProposal,
        confirmProposal,
        createClaimRequest,
        createProposal,
        createRoom,
        finishRoom,
        getInviteSnapshot,
        getRoomById,
        getRoomByInviteCode,
        getRoomSnapshot,
        getRoundDetailByInvite,
        getRoundDetailByRoom,
        joinByInvite,
        kickSeat,
        listRoomsForUser,
        pollClaimRequest,
        previewForRoom,
        rejectClaimRequest,
        rejectProposal,
        removeOfflineSeat,
        resetInvite,
        startRound,
        swapSeats,
        updateProposal,
    };
}

function registerGuandanScoreRoutes(app, { db, requireLogin }) {
    const service = createGuandanScoreService(db);

    // 3.1 列表与创建
    app.get('/guandan-score/rooms', requireLogin, (req, res) => {
        try {
            res.json(service.listRoomsForUser(req.userId));
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan-score/rooms', requireLogin, (req, res) => {
        try {
            const snapshot = service.createRoom({
                userId: req.userId,
                username: req.currentUser.username,
                nickname: req.currentUser.nickname,
            }, req.body || {});
            res.status(201).json(snapshot);
        } catch (error) { respondError(res, error); }
    });

    // 3.2 详情、邀请查询与重置邀请
    app.get('/guandan-score/rooms/:id', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.getRoomSnapshot(roomId, authFromReq(db, req), { sinceRevision: req.query.sinceRevision }));
        } catch (error) { respondError(res, error); }
    });

    app.get('/guandan-score/rooms/:id/rounds/:roundId', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            const roundId = parsePositiveInt(req.params.roundId, '局编号');
            res.json(service.getRoundDetailByRoom(roomId, roundId, authFromReq(db, req)));
        } catch (error) { respondError(res, error); }
    });

    app.get('/guandan-score/invite/:inviteCode', (req, res) => {
        try {
            res.json(service.getInviteSnapshot(req.params.inviteCode, authFromReq(db, req), { sinceRevision: req.query.sinceRevision }));
        } catch (error) { respondError(res, error); }
    });

    app.get('/guandan-score/invite/:inviteCode/rounds/:roundId', (req, res) => {
        try {
            const roundId = parsePositiveInt(req.params.roundId, '局编号');
            res.json(service.getRoundDetailByInvite(req.params.inviteCode, roundId));
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan-score/rooms/:id/reset-invite', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.resetInvite(roomId, authFromReq(db, req)));
        } catch (error) { respondError(res, error); }
    });

    // 3.3 入座与大厅管理（静态路径排在参数路径之前）
    app.post('/guandan-score/invite/:inviteCode/join', (req, res) => {
        try {
            const result = service.joinByInvite(req.params.inviteCode, authFromReq(db, req), req.body || {});
            res.status(result.status).json(result.data);
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan-score/rooms/:id/seats/swap', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.swapSeats(roomId, authFromReq(db, req), req.body || {}));
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan-score/rooms/:id/seats/offline', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.status(201).json(service.addOfflineSeat(roomId, authFromReq(db, req), req.body || {}));
        } catch (error) { respondError(res, error); }
    });

    app.delete('/guandan-score/rooms/:id/seats/:seatIndex/offline', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.removeOfflineSeat(roomId, req.params.seatIndex, authFromReq(db, req)));
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan-score/rooms/:id/seats/:seatIndex/kick', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.kickSeat(roomId, req.params.seatIndex, authFromReq(db, req)));
        } catch (error) { respondError(res, error); }
    });

    // 3.4 游客认领座位
    app.post('/guandan-score/invite/:inviteCode/claim-requests', (req, res) => {
        try {
            res.status(201).json(service.createClaimRequest(req.params.inviteCode, req.body || {}));
        } catch (error) { respondError(res, error); }
    });

    app.get('/guandan-score/invite/:inviteCode/claim-requests/:requestId', (req, res) => {
        try {
            res.json(service.pollClaimRequest(req.params.inviteCode, req.params.requestId, claimSecretFromReq(req)));
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan-score/rooms/:id/claim-requests/:requestId/approve', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.approveClaimRequest(roomId, req.params.requestId, authFromReq(db, req)));
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan-score/rooms/:id/claim-requests/:requestId/reject', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.rejectClaimRequest(roomId, req.params.requestId, authFromReq(db, req), req.body || {}));
        } catch (error) { respondError(res, error); }
    });

    // 3.5 开局 / 再来一局
    app.post('/guandan-score/rooms/:id/rounds/start', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.status(201).json(service.startRound(roomId, authFromReq(db, req)));
        } catch (error) { respondError(res, error); }
    });

    // 3.6 预览
    app.post('/guandan-score/rooms/:id/preview', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.previewForRoom(roomId, authFromReq(db, req), req.body || {}));
        } catch (error) { respondError(res, error); }
    });

    // 3.7 统一提案与全桌确认
    app.post('/guandan-score/rooms/:id/proposals', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.status(201).json(service.createProposal(roomId, authFromReq(db, req), req.body || {}));
        } catch (error) { respondError(res, error); }
    });

    app.patch('/guandan-score/rooms/:id/proposals/:proposalId', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.updateProposal(roomId, req.params.proposalId, authFromReq(db, req), req.body || {}));
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan-score/rooms/:id/proposals/:proposalId/confirm', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.confirmProposal(roomId, req.params.proposalId, authFromReq(db, req), req.body || {}));
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan-score/rooms/:id/proposals/:proposalId/reject', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.rejectProposal(roomId, req.params.proposalId, authFromReq(db, req), req.body || {}));
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan-score/rooms/:id/proposals/:proposalId/cancel', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.cancelProposal(roomId, req.params.proposalId, authFromReq(db, req), req.body || {}));
        } catch (error) { respondError(res, error); }
    });

    // 3.8 结束整场
    app.post('/guandan-score/rooms/:id/finish', (req, res) => {
        try {
            const roomId = parsePositiveInt(req.params.id, '房间编号');
            res.json(service.finishRoom(roomId, authFromReq(db, req)));
        } catch (error) { respondError(res, error); }
    });
}

module.exports = {
    CLAIM_SECRET_HEADER,
    GUEST_TOKEN_HEADER,
    ScoreHttpError,
    createGuandanScoreService,
    registerGuandanScoreRoutes,
};
