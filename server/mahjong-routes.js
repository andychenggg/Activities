// 麻将通用零和筹码记分台 API 与服务层：
// 支持 A 模式（host_only 单机记分 + 只读看账链接）与 B 模式（multi_confirm 多人入座全桌确认、线下席位、游客认领座位、流局免确认）。
// 所有状态变更在 SQLite IMMEDIATE 事务内完成并强制校验全桌筹码守恒。

const crypto = require('crypto');
const { getAuthenticatedSession, hashToken } = require('./auth');
const {
    FORBIDDEN_GAME_FIELDS,
    ONLINE_WINDOW_MS,
    MahjongError,
    assertConservation,
    assertNoForbiddenFields,
    buildSettlement,
    isPureLiujuRound,
    normalizeGameName,
    normalizeNote,
    normalizePlayerName,
    normalizeReason,
    normalizeRoundEvents,
    parsePositiveInt,
    parseSeatIndex,
    recomputeAndAssertConservation,
    validateCreateGameInput,
} = require('./mahjong');

// 确认、驳回、代确认改为校验 proposalId + proposalVersion（不绑 expectedRevision），避免并发确认互相 409；heartbeat 同样免校验。
const NO_REVISION_COMMANDS = new Set([
    'heartbeat',
    'confirm_proposal',
    'reject_proposal',
    'proxy_confirm_proposal',
]);

function randomToken() {
    return crypto.randomBytes(24).toString('base64url');
}

function parseId(value, label = '编号') {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) {
        throw new MahjongError(400, 'INVALID_PARAMS', `${label}无效`);
    }
    return id;
}

function parseExpectedRevision(value) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        throw new MahjongError(400, 'INVALID_REVISION', '缺少有效的 expectedRevision');
    }
    return value;
}

function parseProposalVersion(body) {
    const raw = body?.proposalVersion !== undefined ? body.proposalVersion : body?.version;
    if (raw === undefined || raw === null) return 1;
    if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) {
        throw new MahjongError(400, 'INVALID_PARAMS', 'proposalVersion 必须为正整数');
    }
    return raw;
}

function optionalUser(db, req) {
    const session = getAuthenticatedSession(db, req);
    if (!session) return null;
    return {
        userId: Number(session.user_id),
        username: session.username,
        nickname: session.nickname || session.username,
    };
}

function parseJsonSafe(value, fallback = null) {
    if (value === null || value === undefined || value === '') return fallback;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}

function respondError(res, error) {
    if (error instanceof MahjongError) {
        return res.status(error.status).json({
            error: error.message,
            code: error.code,
            ...error.details,
        });
    }
    console.error(error);
    return res.status(500).json({ error: '麻将记分操作失败', code: 'INTERNAL_ERROR' });
}

function createMahjongService(db) {
    const getGame = gameId => db.prepare(`SELECT * FROM mahjong_games WHERE id = ?`).get(gameId);
    const getPlayers = gameId => db.prepare(`SELECT * FROM mahjong_players WHERE game_id = ? ORDER BY seat_index ASC`).all(gameId);
    const getRounds = gameId => db.prepare(`SELECT * FROM mahjong_rounds WHERE game_id = ? ORDER BY round_number ASC`).all(gameId);
    const getRebuys = gameId => db.prepare(`SELECT * FROM mahjong_rebuys WHERE game_id = ? ORDER BY id ASC`).all(gameId);
    const getPendingProposal = gameId => db.prepare(`SELECT * FROM mahjong_proposals WHERE game_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1`).get(gameId);
    const getProposalVotes = proposalId => db.prepare(`SELECT * FROM mahjong_proposal_votes WHERE proposal_id = ? ORDER BY seat_index ASC`).all(proposalId);
    const getPendingClaims = gameId => db.prepare(`SELECT * FROM mahjong_seat_claims WHERE game_id = ? AND status = 'pending' ORDER BY id ASC`).all(gameId);

    function getActiveLink(token) {
        if (typeof token !== 'string' || token.length < 16) return null;
        return db.prepare(`
            SELECT l.*, g.id AS existing_game_id
            FROM mahjong_links l
            JOIN mahjong_games g ON g.id = l.game_id
            WHERE l.token_hash = ? AND l.revoked_at IS NULL
        `).get(hashToken(token));
    }

    function bumpRevision(game) {
        const nextRevision = Number(game.revision) + 1;
        db.prepare(`
            UPDATE mahjong_games
            SET revision = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(nextRevision, game.id);
        game.revision = nextRevision;
        return nextRevision;
    }

    function insertAuditLog({
        gameId,
        revision,
        action,
        actorSeat = null,
        actorName,
        actorUserId = null,
        targetType = null,
        targetId = null,
        before = null,
        after = null,
        reason = '',
        meta = {},
    }) {
        db.prepare(`
            INSERT INTO mahjong_audit_logs (
                game_id, revision, action, actor_seat, actor_name, actor_user_id,
                target_type, target_id, before_json, after_json, reason, meta_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            gameId,
            revision,
            action,
            actorSeat,
            actorName,
            actorUserId,
            targetType,
            targetId,
            before === null ? null : JSON.stringify(before),
            after === null ? null : JSON.stringify(after),
            reason || '',
            JSON.stringify(meta || {}),
        );
    }

    function resolveIdentity(game, { userId = null, userNickname = null, participantToken = null, linkType = null } = {}) {
        if (linkType === 'readonly') {
            return {
                userId: null,
                userNickname: null,
                seat: null,
                isOwner: false,
                kind: 'readonly',
                linkType: 'readonly',
                myClaim: null,
                tokenInvalidated: false,
            };
        }

        const players = getPlayers(game.id);
        let seat = null;
        if (userId) {
            seat = players.find(p => p.user_id !== null && Number(p.user_id) === Number(userId)) || null;
        }
        let tokenHash = null;
        if (!seat && typeof participantToken === 'string' && participantToken.trim()) {
            tokenHash = hashToken(participantToken.trim());
            seat = players.find(p => p.participant_token_hash === tokenHash) || null;
        }

        let myClaim = null;
        if (!seat && tokenHash) {
            myClaim = db.prepare(`
                SELECT id, seat_index, status, note, reject_reason, created_at, resolved_at
                FROM mahjong_seat_claims
                WHERE game_id = ? AND claim_token_hash = ?
                ORDER BY id DESC LIMIT 1
            `).get(game.id, tokenHash) || null;
        }

        const isOwner = Boolean(userId) && Number(userId) === Number(game.owner_id);
        const kind = isOwner ? 'owner' : seat ? 'player' : 'spectator';
        const tokenInvalidated = Boolean(tokenHash && !seat && !myClaim);

        return {
            userId,
            userNickname,
            seat,
            isOwner,
            kind,
            linkType,
            myClaim,
            tokenInvalidated,
        };
    }

    function uniqueName(gameId, rawName) {
        const base = normalizePlayerName(rawName, '昵称');
        const taken = new Set(getPlayers(gameId).map(p => p.name));
        if (!taken.has(base)) return base;
        for (let suffix = 2; suffix < 100; suffix += 1) {
            const candidate = `${Array.from(base).slice(0, 17).join('')}(${suffix})`;
            if (!taken.has(candidate)) return candidate;
        }
        return `${Array.from(base).slice(0, 14).join('')}-${crypto.randomInt(1000)}`;
    }

    function actorInfoFor(game, identity) {
        if (identity.seat) {
            return {
                seat: Number(identity.seat.seat_index),
                name: identity.seat.name,
                userId: identity.userId || null,
            };
        }
        if (identity.isOwner) {
            const ownerRow = db.prepare(`SELECT username, nickname FROM users WHERE id = ?`).get(game.owner_id);
            const name = identity.userNickname || ownerRow?.nickname || ownerRow?.username || '房主';
            return {
                seat: game.record_mode === 'multi_confirm' ? 0 : null,
                name,
                userId: Number(game.owner_id),
            };
        }
        return { seat: null, name: '游客', userId: identity.userId || null };
    }

    function requireOwner(identity) {
        if (!identity.isOwner) {
            throw new MahjongError(403, 'OWNER_ONLY', '只有房主可以执行此操作');
        }
    }

    function requireSeat(identity) {
        if (!identity.seat) {
            throw new MahjongError(403, 'SEAT_REQUIRED', '你还没有入座或座位令牌已失效');
        }
        if (Number(identity.seat.is_offline_seat) === 1) {
            throw new MahjongError(403, 'FORBIDDEN_ACTION', '线下席位不能主动发起或操作提案');
        }
        return identity.seat;
    }

    function requireMultiConfirm(game) {
        if (game.record_mode !== 'multi_confirm') {
            throw new MahjongError(409, 'MODE_NOT_SUPPORTED', '当前单机记分模式不支持此操作');
        }
    }

    function createGame(user, body, now = Date.now()) {
        const input = validateCreateGameInput(body || {});
        const readonlyToken = randomToken();
        const inviteToken = input.recordMode === 'multi_confirm' ? randomToken() : null;

        const gameId = db.transaction(() => {
            const initialStatus = input.recordMode === 'host_only' ? 'active' : 'waiting';
            const startedAtSql = initialStatus === 'active' ? 'CURRENT_TIMESTAMP' : 'NULL';

            const inserted = db.prepare(`
                INSERT INTO mahjong_games (
                    owner_id, name, record_mode, seat_count, initial_buy_in, allow_guests, status, revision, started_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ${startedAtSql})
            `).run(
                user.userId,
                input.name,
                input.recordMode,
                input.seatCount,
                input.initialBuyIn,
                input.allowGuests ? 1 : 0,
                initialStatus,
            );
            const id = Number(inserted.lastInsertRowid);

            const insertPlayer = db.prepare(`
                INSERT INTO mahjong_players (
                    game_id, seat_index, name, user_id, participant_token_hash,
                    initial_buy_in, total_buy_in, current_chips, is_offline_seat, last_seen_ms
                ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 0, ?)
            `);

            let actorSeat = null;
            let actorName = normalizePlayerName(Array.from(user.nickname || '房主').slice(0, 20).join('') || '房主', '房主昵称');

            if (input.recordMode === 'host_only') {
                input.playerNames.forEach((playerName, idx) => {
                    insertPlayer.run(id, idx, playerName, null, input.initialBuyIn, input.initialBuyIn, input.initialBuyIn, null);
                });
            } else {
                actorSeat = 0;
                insertPlayer.run(id, 0, actorName, user.userId, input.initialBuyIn, input.initialBuyIn, input.initialBuyIn, now);
            }

            db.prepare(`INSERT INTO mahjong_links (game_id, link_type, token_hash) VALUES (?, 'readonly', ?)`)
                .run(id, hashToken(readonlyToken));
            if (inviteToken) {
                db.prepare(`INSERT INTO mahjong_links (game_id, link_type, token_hash) VALUES (?, 'invite', ?)`)
                    .run(id, hashToken(inviteToken));
            }

            assertConservation(db, id);

            insertAuditLog({
                gameId: id,
                revision: 1,
                action: 'game_created',
                actorSeat,
                actorName,
                actorUserId: user.userId,
                targetType: 'game',
                targetId: id,
                after: {
                    name: input.name,
                    record_mode: input.recordMode,
                    seat_count: input.seatCount,
                    initial_buy_in: input.initialBuyIn,
                    status: initialStatus,
                },
            });

            return id;
        }).immediate();

        const snapshot = buildSnapshot(gameId, { userId: user.userId, userNickname: user.nickname }, now);
        return {
            id: gameId,
            readonlyToken,
            inviteToken,
            snapshot,
        };
    }

    function listGamesForUser(userId, query = '') {
        const q = typeof query === 'string' ? query.trim().slice(0, 50) : '';
        const rows = db.prepare(`
            SELECT
                g.*,
                (SELECT COUNT(*) FROM mahjong_players p WHERE p.game_id = g.id) AS seated_count,
                (SELECT COUNT(*) FROM mahjong_rounds r WHERE r.game_id = g.id AND r.status = 'committed') AS round_count,
                EXISTS (
                    SELECT 1 FROM mahjong_proposals pr WHERE pr.game_id = g.id AND pr.status = 'pending'
                ) AS has_pending_proposal
            FROM mahjong_games g
            WHERE (
                g.owner_id = ?
                OR EXISTS (SELECT 1 FROM mahjong_players mp WHERE mp.game_id = g.id AND mp.user_id = ?)
            ) AND (? = '' OR g.name LIKE '%' || ? || '%')
            ORDER BY julianday(g.updated_at) DESC, g.id DESC
        `).all(userId, userId, q, q);

        return rows.map(row => ({
            id: Number(row.id),
            name: row.name,
            record_mode: row.record_mode,
            seat_count: Number(row.seat_count),
            seated_count: Number(row.seated_count || 0),
            initial_buy_in: Number(row.initial_buy_in),
            status: row.status,
            is_owner: Number(row.owner_id) === Number(userId),
            round_count: Number(row.round_count || 0),
            has_pending_proposal: Boolean(Number(row.has_pending_proposal)),
            created_at: row.created_at,
            updated_at: row.updated_at,
        }));
    }

    function joinByInvite(token, { user, participantToken, name, seatIndex }, now = Date.now()) {
        const txn = db.transaction(() => {
            const link = getActiveLink(token);
            if (!link) throw new MahjongError(404, 'NOT_FOUND', '链接不存在或已失效');
            if (link.link_type === 'readonly') {
                throw new MahjongError(403, 'READONLY_LINK_FORBIDDEN', '只读看账链接不允许入座或写入');
            }
            const game = getGame(link.game_id);
            if (!game) throw new MahjongError(404, 'NOT_FOUND', '牌局不存在');
            requireMultiConfirm(game);

            const identity = resolveIdentity(game, {
                userId: user?.userId || null,
                userNickname: user?.nickname || null,
                participantToken,
                linkType: 'invite',
            });

            if (identity.seat) {
                return {
                    gameId: game.id,
                    seatIndex: Number(identity.seat.seat_index),
                    participantToken: identity.seat.user_id ? null : participantToken,
                };
            }

            if (game.status !== 'waiting') {
                throw new MahjongError(409, 'INVALID_GAME_STATE', game.status === 'settled' ? '牌局已结算' : '牌局已开局，座位已锁定');
            }

            if (!user && !Number(game.allow_guests)) {
                throw new MahjongError(403, 'GUESTS_DISABLED', '房主设置了仅登录用户可入座');
            }

            const players = getPlayers(game.id);
            const occupied = new Set(players.map(p => Number(p.seat_index)));

            let targetSeat;
            if (seatIndex !== undefined && seatIndex !== null) {
                targetSeat = parseSeatIndex(seatIndex, Number(game.seat_count), '座位');
                if (occupied.has(targetSeat)) {
                    throw new MahjongError(409, 'SEAT_TAKEN', '该座位已经有人了');
                }
            } else {
                targetSeat = null;
                for (let i = 0; i < Number(game.seat_count); i += 1) {
                    if (!occupied.has(i)) {
                        targetSeat = i;
                        break;
                    }
                }
                if (targetSeat === null) {
                    throw new MahjongError(409, 'SEAT_TAKEN', '座位已满');
                }
            }

            let displayName;
            let issuedToken = null;
            if (user) {
                const rawNick = Array.from(user.nickname || '').slice(0, 20).join('') || '玩家';
                displayName = uniqueName(game.id, rawNick);
                db.prepare(`
                    INSERT INTO mahjong_players (
                        game_id, seat_index, name, user_id, participant_token_hash,
                        initial_buy_in, total_buy_in, current_chips, is_offline_seat, last_seen_ms
                    ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 0, ?)
                `).run(
                    game.id,
                    targetSeat,
                    displayName,
                    user.userId,
                    game.initial_buy_in,
                    game.initial_buy_in,
                    game.initial_buy_in,
                    now,
                );
            } else {
                displayName = uniqueName(game.id, name);
                issuedToken = randomToken();
                db.prepare(`
                    INSERT INTO mahjong_players (
                        game_id, seat_index, name, user_id, participant_token_hash,
                        initial_buy_in, total_buy_in, current_chips, is_offline_seat, last_seen_ms
                    ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 0, ?)
                `).run(
                    game.id,
                    targetSeat,
                    displayName,
                    hashToken(issuedToken),
                    game.initial_buy_in,
                    game.initial_buy_in,
                    game.initial_buy_in,
                    now,
                );
            }

            assertConservation(db, game.id);
            bumpRevision(game);

            return {
                gameId: game.id,
                seatIndex: targetSeat,
                participantToken: issuedToken,
            };
        });

        const joined = txn.immediate();
        const snapshot = buildSnapshot(joined.gameId, {
            userId: user?.userId || null,
            userNickname: user?.nickname || null,
            participantToken: joined.participantToken || participantToken,
            linkType: 'invite',
        }, now);
        return {
            seatIndex: joined.seatIndex,
            participantToken: joined.participantToken,
            snapshot,
        };
    }

    function requestSeatClaim(token, { user, seatIndex, note }, now = Date.now()) {
        const txn = db.transaction(() => {
            const link = getActiveLink(token);
            if (!link) throw new MahjongError(404, 'NOT_FOUND', '链接不存在或已失效');
            if (link.link_type === 'readonly') {
                throw new MahjongError(403, 'READONLY_LINK_FORBIDDEN', '只读看账链接不允许认领座位');
            }
            const game = getGame(link.game_id);
            if (!game) throw new MahjongError(404, 'NOT_FOUND', '牌局不存在');
            requireMultiConfirm(game);
            if (game.status === 'settled') {
                throw new MahjongError(409, 'INVALID_GAME_STATE', '牌局已结算，无法认领座位');
            }

            if (user) {
                const alreadySeated = db.prepare(`SELECT seat_index FROM mahjong_players WHERE game_id = ? AND user_id = ?`).get(game.id, user.userId);
                if (alreadySeated) {
                    throw new MahjongError(409, 'INVALID_GAME_STATE', '你的账号已自动识别座位，无需认领');
                }
            }

            const targetSeat = parseSeatIndex(seatIndex, Number(game.seat_count), '认领座位');
            const cleanNote = normalizeNote(note, 100);
            const player = db.prepare(`SELECT * FROM mahjong_players WHERE game_id = ? AND seat_index = ?`).get(game.id, targetSeat);
            if (!player) {
                throw new MahjongError(404, 'NOT_FOUND', '该座位无人入座');
            }
            if (player.user_id !== null) {
                throw new MahjongError(400, 'INVALID_PARAMS', '登录用户座位按账号自动识别，不能通过游客认领');
            }
            if (Number(player.is_offline_seat) === 1) {
                throw new MahjongError(400, 'INVALID_PARAMS', '线下席位由房主管理，无法认领');
            }

            const existingPending = db.prepare(`
                SELECT id FROM mahjong_seat_claims
                WHERE game_id = ? AND seat_index = ? AND status = 'pending'
            `).get(game.id, targetSeat);
            if (existingPending) {
                throw new MahjongError(409, 'CLAIM_ALREADY_PENDING', '该座位已有待审批的认领申请');
            }

            const claimToken = randomToken();
            let inserted;
            try {
                inserted = db.prepare(`
                    INSERT INTO mahjong_seat_claims (game_id, seat_index, status, claim_token_hash, note)
                    VALUES (?, ?, 'pending', ?, ?)
                `).run(game.id, targetSeat, hashToken(claimToken), cleanNote);
            } catch (err) {
                if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
                    throw new MahjongError(409, 'CLAIM_ALREADY_PENDING', '该座位已有待审批的认领申请');
                }
                throw err;
            }
            const claimId = Number(inserted.lastInsertRowid);
            const revision = bumpRevision(game);

            insertAuditLog({
                gameId: game.id,
                revision,
                action: 'seat_claim_requested',
                actorSeat: null,
                actorName: player.name,
                actorUserId: user?.userId || null,
                targetType: 'player',
                targetId: Number(player.id),
                reason: cleanNote,
                meta: {
                    claim_id: claimId,
                    seat_index: targetSeat,
                    seat_name: player.name,
                },
            });

            return {
                gameId: game.id,
                claimId,
                seatIndex: targetSeat,
                claimToken,
                revision,
            };
        });

        const result = txn.immediate();
        const snapshot = buildSnapshot(result.gameId, {
            userId: user?.userId || null,
            userNickname: user?.nickname || null,
            participantToken: result.claimToken,
            linkType: 'invite',
        }, now);
        return {
            claimId: result.claimId,
            seatIndex: result.seatIndex,
            claimToken: result.claimToken,
            participantToken: result.claimToken,
            status: 'pending',
            revision: result.revision,
            snapshot,
        };
    }

    function collectProxyConfirmations(proposalId, playerNameBySeat) {
        return getProposalVotes(proposalId)
            .filter(v => Number(v.is_proxy) === 1)
            .map(v => ({
                seat_index: Number(v.seat_index),
                seat_name: playerNameBySeat.get(Number(v.seat_index)) || '',
                confirmed_by_seat: Number(v.confirmed_by_seat),
                proxy_reason: v.proxy_reason,
                target_was_offline: Boolean(Number(v.target_was_offline)),
                decided_at: v.decided_at,
            }));
    }

    function applyProposal(game, proposal, actor, revision) {
        const players = getPlayers(game.id);
        const playerNameBySeat = new Map(players.map(p => [Number(p.seat_index), p.name]));
        const proxyConfirmations = collectProxyConfirmations(proposal.id, playerNameBySeat);
        const payload = parseJsonSafe(proposal.payload_json, {});

        const updated = db.prepare(`
            UPDATE mahjong_proposals
            SET status = 'approved', resolved_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'pending'
        `).run(proposal.id);
        if (updated.changes !== 1) {
            throw new MahjongError(409, 'PROPOSAL_NOT_PENDING', '该提案已结束');
        }

        let resultRoundId = null;
        let resultRebuyId = null;

        if (proposal.proposal_type === 'new_round') {
            const nextRoundNumber = Number(
                db.prepare(`SELECT COALESCE(MAX(round_number), 0) + 1 AS next FROM mahjong_rounds WHERE game_id = ?`)
                    .get(game.id).next,
            );
            const inserted = db.prepare(`
                INSERT INTO mahjong_rounds (
                    game_id, round_number, status, events_json, deltas_json, note, version, created_by_seat
                ) VALUES (?, ?, 'committed', ?, ?, ?, 1, ?)
            `).run(
                game.id,
                nextRoundNumber,
                JSON.stringify(payload.events),
                JSON.stringify(payload.deltas),
                payload.note || '',
                Number(proposal.proposer_seat),
            );
            resultRoundId = Number(inserted.lastInsertRowid);
            db.prepare(`UPDATE mahjong_proposals SET result_round_id = ? WHERE id = ?`).run(resultRoundId, proposal.id);
            recomputeAndAssertConservation(db, game.id);

            insertAuditLog({
                gameId: game.id,
                revision,
                action: 'round_committed',
                actorSeat: Number(proposal.proposer_seat),
                actorName: playerNameBySeat.get(Number(proposal.proposer_seat)) || actor.name,
                actorUserId: actor.userId,
                targetType: 'round',
                targetId: resultRoundId,
                before: null,
                after: {
                    round_number: nextRoundNumber,
                    version: 1,
                    events: payload.events,
                    deltas: payload.deltas,
                    note: payload.note || '',
                },
                meta: {
                    proposal_id: Number(proposal.id),
                    proxy_confirmations: proxyConfirmations,
                },
            });
        } else if (proposal.proposal_type === 'edit_round') {
            const target = db.prepare(`SELECT * FROM mahjong_rounds WHERE id = ? AND game_id = ?`)
                .get(proposal.target_round_id, game.id);
            if (!target) throw new MahjongError(404, 'NOT_FOUND', '目标把记录不存在');
            if (target.status !== 'committed') throw new MahjongError(409, 'ROUND_ALREADY_VOIDED', '目标把已撤销，不能修改');

            const expectedBefore = parseJsonSafe(proposal.before_json, null);
            if (expectedBefore && Number(expectedBefore.version) !== Number(target.version)) {
                throw new MahjongError(409, 'INVALID_GAME_STATE', '目标把在此期间已被修改，请重新发起');
            }

            const beforeSnap = {
                round_number: Number(target.round_number),
                version: Number(target.version),
                events: parseJsonSafe(target.events_json, []),
                deltas: parseJsonSafe(target.deltas_json, []),
                note: target.note || '',
            };
            const nextVersion = Number(target.version) + 1;
            const nextNote = payload.note !== undefined ? payload.note : (target.note || '');

            db.prepare(`
                UPDATE mahjong_rounds
                SET events_json = ?, deltas_json = ?, note = ?, version = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(
                JSON.stringify(payload.events),
                JSON.stringify(payload.deltas),
                nextNote,
                nextVersion,
                target.id,
            );
            resultRoundId = Number(target.id);
            db.prepare(`UPDATE mahjong_proposals SET result_round_id = ? WHERE id = ?`).run(resultRoundId, proposal.id);
            recomputeAndAssertConservation(db, game.id);

            insertAuditLog({
                gameId: game.id,
                revision,
                action: 'round_edited',
                actorSeat: Number(proposal.proposer_seat),
                actorName: playerNameBySeat.get(Number(proposal.proposer_seat)) || actor.name,
                actorUserId: actor.userId,
                targetType: 'round',
                targetId: resultRoundId,
                before: beforeSnap,
                after: {
                    round_number: Number(target.round_number),
                    version: nextVersion,
                    events: payload.events,
                    deltas: payload.deltas,
                    note: nextNote,
                },
                reason: proposal.reason || '',
                meta: {
                    proposal_id: Number(proposal.id),
                    proxy_confirmations: proxyConfirmations,
                },
            });
        } else if (proposal.proposal_type === 'void_round') {
            const target = db.prepare(`SELECT * FROM mahjong_rounds WHERE id = ? AND game_id = ?`)
                .get(proposal.target_round_id, game.id);
            if (!target) throw new MahjongError(404, 'NOT_FOUND', '目标把记录不存在');
            if (target.status !== 'committed') throw new MahjongError(409, 'ROUND_ALREADY_VOIDED', '目标把已撤销');

            const beforeSnap = {
                round_number: Number(target.round_number),
                status: target.status,
                version: Number(target.version),
                events: parseJsonSafe(target.events_json, []),
                deltas: parseJsonSafe(target.deltas_json, []),
                note: target.note || '',
            };
            db.prepare(`
                UPDATE mahjong_rounds
                SET status = 'voided', void_reason = ?, voided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(proposal.reason || '', target.id);
            resultRoundId = Number(target.id);
            db.prepare(`UPDATE mahjong_proposals SET result_round_id = ? WHERE id = ?`).run(resultRoundId, proposal.id);
            recomputeAndAssertConservation(db, game.id);

            insertAuditLog({
                gameId: game.id,
                revision,
                action: 'round_voided',
                actorSeat: Number(proposal.proposer_seat),
                actorName: playerNameBySeat.get(Number(proposal.proposer_seat)) || actor.name,
                actorUserId: actor.userId,
                targetType: 'round',
                targetId: resultRoundId,
                before: beforeSnap,
                after: {
                    round_number: Number(target.round_number),
                    status: 'voided',
                    void_reason: proposal.reason || '',
                },
                reason: proposal.reason || '',
                meta: {
                    proposal_id: Number(proposal.id),
                    proxy_confirmations: proxyConfirmations,
                },
            });
        } else if (proposal.proposal_type === 'rebuy') {
            const seatIndex = Number(proposal.target_seat_index);
            const amount = Number(payload.amount);
            const note = payload.note || '';
            const inserted = db.prepare(`
                INSERT INTO mahjong_rebuys (game_id, seat_index, amount, status, note, created_by_seat)
                VALUES (?, ?, ?, 'committed', ?, ?)
            `).run(game.id, seatIndex, amount, note, Number(proposal.proposer_seat));
            resultRebuyId = Number(inserted.lastInsertRowid);
            db.prepare(`UPDATE mahjong_proposals SET result_rebuy_id = ? WHERE id = ?`).run(resultRebuyId, proposal.id);
            recomputeAndAssertConservation(db, game.id);

            insertAuditLog({
                gameId: game.id,
                revision,
                action: 'rebuy_committed',
                actorSeat: Number(proposal.proposer_seat),
                actorName: playerNameBySeat.get(Number(proposal.proposer_seat)) || actor.name,
                actorUserId: actor.userId,
                targetType: 'rebuy',
                targetId: resultRebuyId,
                before: null,
                after: {
                    seat_index: seatIndex,
                    seat_name: playerNameBySeat.get(seatIndex) || '',
                    amount,
                    note,
                },
                meta: {
                    proposal_id: Number(proposal.id),
                    proxy_confirmations: proxyConfirmations,
                },
            });
        } else if (proposal.proposal_type === 'void_rebuy') {
            const target = db.prepare(`SELECT * FROM mahjong_rebuys WHERE id = ? AND game_id = ?`)
                .get(proposal.target_rebuy_id, game.id);
            if (!target) throw new MahjongError(404, 'NOT_FOUND', '目标补码记录不存在');
            if (target.status !== 'committed') throw new MahjongError(409, 'ROUND_ALREADY_VOIDED', '目标补码已撤销');

            const beforeSnap = {
                seat_index: Number(target.seat_index),
                amount: Number(target.amount),
                status: target.status,
                note: target.note || '',
            };
            db.prepare(`
                UPDATE mahjong_rebuys
                SET status = 'voided', void_reason = ?, voided_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(proposal.reason || '', target.id);
            resultRebuyId = Number(target.id);
            db.prepare(`UPDATE mahjong_proposals SET result_rebuy_id = ? WHERE id = ?`).run(resultRebuyId, proposal.id);
            recomputeAndAssertConservation(db, game.id);

            insertAuditLog({
                gameId: game.id,
                revision,
                action: 'rebuy_voided',
                actorSeat: Number(proposal.proposer_seat),
                actorName: playerNameBySeat.get(Number(proposal.proposer_seat)) || actor.name,
                actorUserId: actor.userId,
                targetType: 'rebuy',
                targetId: resultRebuyId,
                before: beforeSnap,
                after: {
                    seat_index: Number(target.seat_index),
                    amount: Number(target.amount),
                    status: 'voided',
                    void_reason: proposal.reason || '',
                },
                reason: proposal.reason || '',
                meta: {
                    proposal_id: Number(proposal.id),
                    proxy_confirmations: proxyConfirmations,
                },
            });
        }

        return { resultRoundId, resultRebuyId };
    }

    function createPendingProposal({
        game,
        actor,
        proposalType,
        proposerSeat,
        targetRoundId = null,
        targetRebuyId = null,
        targetSeatIndex = null,
        parentProposalId = null,
        before = null,
        payload = {},
        reason = '',
    }) {
        if (getPendingProposal(game.id)) {
            throw new MahjongError(409, 'PENDING_PROPOSAL_EXISTS', '当前已有待确认的提案，请先处理或撤回');
        }

        if (parentProposalId !== null && parentProposalId !== undefined) {
            const parentId = parseId(parentProposalId, '原提案编号');
            const parent = db.prepare(`SELECT id, status FROM mahjong_proposals WHERE id = ? AND game_id = ?`).get(parentId, game.id);
            if (!parent) throw new MahjongError(404, 'NOT_FOUND', '引用的原提案不存在');
            parentProposalId = parentId;
        } else {
            parentProposalId = null;
        }

        let inserted;
        try {
            inserted = db.prepare(`
                INSERT INTO mahjong_proposals (
                    game_id, proposal_type, status, proposer_seat,
                    target_round_id, target_rebuy_id, target_seat_index, parent_proposal_id,
                    before_json, payload_json, reason, version
                ) VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, 1)
            `).run(
                game.id,
                proposalType,
                proposerSeat,
                targetRoundId,
                targetRebuyId,
                targetSeatIndex,
                parentProposalId,
                before === null ? null : JSON.stringify(before),
                JSON.stringify(payload),
                reason || '',
            );
        } catch (err) {
            if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
                throw new MahjongError(409, 'PENDING_PROPOSAL_EXISTS', '当前已有待确认的提案，请先处理或撤回');
            }
            throw err;
        }

        const proposalId = Number(inserted.lastInsertRowid);
        const players = getPlayers(game.id);
        const ownerPlayer = players.find(p => Number(p.seat_index) === 0);
        const ownerName = ownerPlayer ? ownerPlayer.name : '房主';
        const revision = bumpRevision(game);

        insertAuditLog({
            gameId: game.id,
            revision,
            action: 'proposal_created',
            actorSeat: proposerSeat,
            actorName: actor.name,
            actorUserId: actor.userId,
            targetType: 'proposal',
            targetId: proposalId,
            before,
            after: payload,
            reason,
            meta: { proposal_type: proposalType, version: 1, parent_proposal_id: parentProposalId },
        });

        const insertVote = db.prepare(`
            INSERT INTO mahjong_proposal_votes (
                proposal_id, seat_index, decision, is_proxy, confirmed_by_seat,
                proxy_reason, target_was_offline, decided_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);

        // 发起人自动确认；线下席位在同一事务内自动由房主代确认（原因固定“线下席位”）并写 proposal_proxy_confirmed 审计
        let confirmedCount = 0;
        for (const p of players) {
            const seatIdx = Number(p.seat_index);
            if (seatIdx === proposerSeat) {
                insertVote.run(proposalId, seatIdx, 'confirmed', 0, proposerSeat, null, null, new Date().toISOString().replace('T', ' ').slice(0, 19));
                confirmedCount += 1;
            } else if (Number(p.is_offline_seat) === 1) {
                insertVote.run(proposalId, seatIdx, 'confirmed', 1, 0, '线下席位', 1, new Date().toISOString().replace('T', ' ').slice(0, 19));
                confirmedCount += 1;
                insertAuditLog({
                    gameId: game.id,
                    revision,
                    action: 'proposal_proxy_confirmed',
                    actorSeat: 0,
                    actorName: ownerName,
                    actorUserId: Number(game.owner_id),
                    targetType: 'proposal',
                    targetId: proposalId,
                    reason: '线下席位',
                    meta: {
                        target_seat_index: seatIdx,
                        target_name: p.name,
                        target_was_offline: true,
                        is_offline_seat: true,
                    },
                });
            } else {
                insertVote.run(proposalId, seatIdx, 'pending', 0, null, null, null, null);
            }
        }

        let applied = false;
        let resultRoundId = null;
        let resultRebuyId = null;
        if (confirmedCount === Number(game.seat_count)) {
            const proposalRow = db.prepare(`SELECT * FROM mahjong_proposals WHERE id = ?`).get(proposalId);
            const applyRes = applyProposal(game, proposalRow, actor, revision);
            applied = true;
            resultRoundId = applyRes.resultRoundId;
            resultRebuyId = applyRes.resultRebuyId;
        }

        return {
            revision,
            proposalId,
            proposalVersion: 1,
            applied,
            ...(resultRoundId ? { roundId: resultRoundId } : {}),
            ...(resultRebuyId ? { rebuyId: resultRebuyId } : {}),
        };
    }

    function executeCommand(gameId, identityInput, body = {}, now = Date.now()) {
        const txn = db.transaction(() => {
            const game = getGame(gameId);
            if (!game) throw new MahjongError(404, 'NOT_FOUND', '牌局不存在');

            const identity = resolveIdentity(game, identityInput);
            const command = body?.command;
            if (typeof command !== 'string' || !command) {
                throw new MahjongError(400, 'INVALID_PARAMS', '缺少 command');
            }

            if (command === 'heartbeat') {
                requireMultiConfirm(game);
                if (!['waiting', 'active'].includes(game.status)) {
                    throw new MahjongError(409, 'INVALID_GAME_STATE', '牌局已结算');
                }
                const seat = requireSeat(identity);
                db.prepare(`UPDATE mahjong_players SET last_seen_ms = ? WHERE id = ?`).run(now, seat.id);
                return { revision: Number(game.revision) };
            }

            // 权限先行：避免观战者或越权调用先触发 revision 错误（与 AC-13 观战 403 对齐）
            if (!identity.isOwner && !identity.seat) {
                throw new MahjongError(403, 'SEAT_REQUIRED', '你还没有入座或座位令牌已失效');
            }

            if (!NO_REVISION_COMMANDS.has(command)) {
                const expectedRevision = parseExpectedRevision(body.expectedRevision);
                if (expectedRevision !== Number(game.revision)) {
                    throw new MahjongError(409, 'REVISION_CONFLICT', '牌局状态已更新，请刷新后重试', {
                        revision: Number(game.revision),
                    });
                }
            }

            if (identity.seat && Number(identity.seat.is_offline_seat) === 0) {
                db.prepare(`UPDATE mahjong_players SET last_seen_ms = ? WHERE id = ?`).run(now, identity.seat.id);
            }

            const actor = actorInfoFor(game, identity);

            // ---------- rotate_link（任意非删除状态，仅房主） ----------
            if (command === 'rotate_link') {
                requireOwner(identity);
                const linkType = body.linkType;
                if (!['readonly', 'invite'].includes(linkType)) {
                    throw new MahjongError(400, 'INVALID_PARAMS', 'linkType 仅支持 readonly 或 invite');
                }
                if (linkType === 'invite' && game.record_mode !== 'multi_confirm') {
                    throw new MahjongError(409, 'MODE_NOT_SUPPORTED', '单机记分模式没有邀请入座链接');
                }
                const nextToken = randomToken();
                db.prepare(`
                    UPDATE mahjong_links
                    SET revoked_at = CURRENT_TIMESTAMP
                    WHERE game_id = ? AND link_type = ? AND revoked_at IS NULL
                `).run(game.id, linkType);
                db.prepare(`INSERT INTO mahjong_links (game_id, link_type, token_hash) VALUES (?, ?, ?)`)
                    .run(game.id, linkType, hashToken(nextToken));
                const revision = bumpRevision(game);
                return { revision, linkType, token: nextToken };
            }

            // ---------- reopen_game（仅 settled 状态，仅房主） ----------
            if (command === 'reopen_game') {
                requireOwner(identity);
                if (game.status !== 'settled') {
                    throw new MahjongError(409, 'INVALID_GAME_STATE', '只有已结算的牌局才能重新打开');
                }
                const reason = normalizeReason(body.reason, { required: false, maxLength: 100, label: '重开原因' });
                const prevSettledAt = game.settled_at;
                db.prepare(`
                    UPDATE mahjong_games
                    SET status = 'active', settled_at = NULL, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                `).run(game.id);
                game.status = 'active';
                game.settled_at = null;
                const revision = bumpRevision(game);
                insertAuditLog({
                    gameId: game.id,
                    revision,
                    action: 'game_reopened',
                    actorSeat: actor.seat,
                    actorName: actor.name,
                    actorUserId: actor.userId,
                    targetType: 'game',
                    targetId: game.id,
                    before: { status: 'settled', settled_at: prevSettledAt },
                    after: { status: 'active', settled_at: null },
                    reason,
                });
                return { revision };
            }

            // ---------- 已结算状态拒绝其余写命令 ----------
            if (game.status === 'settled') {
                throw new MahjongError(409, 'INVALID_GAME_STATE', '牌局已结算，如需继续请由房主先重新打开');
            }

            // ---------- update_settings（waiting / active，仅房主） ----------
            if (command === 'update_settings') {
                requireOwner(identity);
                assertNoForbiddenFields(body, FORBIDDEN_GAME_FIELDS);
                const before = { name: game.name, allow_guests: Boolean(Number(game.allow_guests)) };
                let nextName = game.name;
                let nextAllowGuests = Number(game.allow_guests);

                if (body.name !== undefined) {
                    nextName = normalizeGameName(body.name);
                }
                if (body.allowGuests !== undefined) {
                    requireMultiConfirm(game);
                    if (game.status !== 'waiting') {
                        throw new MahjongError(409, 'INVALID_GAME_STATE', '开局后不能再修改游客入座设置');
                    }
                    if (typeof body.allowGuests !== 'boolean') {
                        throw new MahjongError(400, 'INVALID_PARAMS', 'allowGuests 必须为布尔值');
                    }
                    nextAllowGuests = body.allowGuests ? 1 : 0;
                }

                db.prepare(`
                    UPDATE mahjong_games
                    SET name = ?, allow_guests = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                `).run(nextName, nextAllowGuests, game.id);
                game.name = nextName;
                game.allow_guests = nextAllowGuests;
                const revision = bumpRevision(game);
                insertAuditLog({
                    gameId: game.id,
                    revision,
                    action: 'settings_updated',
                    actorSeat: actor.seat,
                    actorName: actor.name,
                    actorUserId: actor.userId,
                    targetType: 'game',
                    targetId: game.id,
                    before,
                    after: { name: nextName, allow_guests: Boolean(nextAllowGuests) },
                });
                return { revision };
            }

            // ---------- 游客认领座位审批（B 模式 waiting / active，仅房主） ----------
            if (command === 'approve_seat_claim') {
                requireMultiConfirm(game);
                requireOwner(identity);
                const claimId = parseId(body.claimId, '认领编号');
                const claim = db.prepare(`SELECT * FROM mahjong_seat_claims WHERE id = ? AND game_id = ?`).get(claimId, game.id);
                if (!claim) throw new MahjongError(404, 'NOT_FOUND', '认领申请不存在');
                if (claim.status !== 'pending') {
                    throw new MahjongError(409, 'INVALID_GAME_STATE', '该认领申请已处理');
                }
                const player = db.prepare(`SELECT * FROM mahjong_players WHERE game_id = ? AND seat_index = ?`).get(game.id, claim.seat_index);
                if (!player || player.user_id !== null || Number(player.is_offline_seat) === 1) {
                    throw new MahjongError(409, 'INVALID_GAME_STATE', '目标座位已不可认领');
                }

                db.prepare(`
                    UPDATE mahjong_players
                    SET participant_token_hash = ?, last_seen_ms = ?
                    WHERE id = ?
                `).run(claim.claim_token_hash, now, player.id);

                db.prepare(`
                    UPDATE mahjong_seat_claims
                    SET status = 'approved', resolved_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                `).run(claim.id);

                const revision = bumpRevision(game);
                insertAuditLog({
                    gameId: game.id,
                    revision,
                    action: 'seat_claim_approved',
                    actorSeat: 0,
                    actorName: actor.name,
                    actorUserId: actor.userId,
                    targetType: 'player',
                    targetId: Number(player.id),
                    meta: {
                        claim_id: Number(claim.id),
                        seat_index: Number(player.seat_index),
                        seat_name: player.name,
                    },
                });
                return { revision, claimId: Number(claim.id), seatIndex: Number(player.seat_index) };
            }

            if (command === 'reject_seat_claim') {
                requireMultiConfirm(game);
                requireOwner(identity);
                const claimId = parseId(body.claimId, '认领编号');
                const reason = normalizeReason(body.reason, { required: false, maxLength: 100, label: '驳回原因' });
                const claim = db.prepare(`SELECT * FROM mahjong_seat_claims WHERE id = ? AND game_id = ?`).get(claimId, game.id);
                if (!claim) throw new MahjongError(404, 'NOT_FOUND', '认领申请不存在');
                if (claim.status !== 'pending') {
                    throw new MahjongError(409, 'INVALID_GAME_STATE', '该认领申请已处理');
                }
                const player = db.prepare(`SELECT id, name FROM mahjong_players WHERE game_id = ? AND seat_index = ?`).get(game.id, claim.seat_index);

                db.prepare(`
                    UPDATE mahjong_seat_claims
                    SET status = 'rejected', reject_reason = ?, resolved_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                `).run(reason || null, claim.id);

                const revision = bumpRevision(game);
                insertAuditLog({
                    gameId: game.id,
                    revision,
                    action: 'seat_claim_rejected',
                    actorSeat: 0,
                    actorName: actor.name,
                    actorUserId: actor.userId,
                    targetType: 'player',
                    targetId: player ? Number(player.id) : null,
                    reason,
                    meta: {
                        claim_id: Number(claim.id),
                        seat_index: Number(claim.seat_index),
                        seat_name: player?.name || '',
                    },
                });
                return { revision, claimId: Number(claim.id), seatIndex: Number(claim.seat_index) };
            }

            // ---------- B 模式大厅命令（仅 waiting 状态） ----------
            if (['start_game', 'add_offline_seat', 'remove_seat', 'change_seat', 'leave_seat'].includes(command)) {
                requireMultiConfirm(game);
                if (game.status !== 'waiting') {
                    throw new MahjongError(409, 'INVALID_GAME_STATE', '牌局已开局，座位已永久锁定');
                }

                if (command === 'add_offline_seat') {
                    requireOwner(identity);
                    const name = normalizePlayerName(body.name, '线下席位昵称');
                    const players = getPlayers(game.id);
                    if (players.some(p => p.name === name)) {
                        throw new MahjongError(400, 'INVALID_PARAMS', '同桌玩家昵称不能重复');
                    }
                    const occupied = new Set(players.map(p => Number(p.seat_index)));
                    let targetSeat;
                    if (body.seatIndex !== undefined && body.seatIndex !== null) {
                        targetSeat = parseSeatIndex(body.seatIndex, Number(game.seat_count), '座位');
                        if (targetSeat === 0) throw new MahjongError(400, 'INVALID_PARAMS', '0 号位为房主座位');
                        if (occupied.has(targetSeat)) throw new MahjongError(409, 'SEAT_TAKEN', '该座位已经有人了');
                    } else {
                        targetSeat = null;
                        for (let i = 1; i < Number(game.seat_count); i += 1) {
                            if (!occupied.has(i)) {
                                targetSeat = i;
                                break;
                            }
                        }
                        if (targetSeat === null) throw new MahjongError(409, 'SEAT_TAKEN', '座位已满');
                    }

                    const inserted = db.prepare(`
                        INSERT INTO mahjong_players (
                            game_id, seat_index, name, user_id, participant_token_hash,
                            initial_buy_in, total_buy_in, current_chips, is_offline_seat, last_seen_ms
                        ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, 1, NULL)
                    `).run(game.id, targetSeat, name, game.initial_buy_in, game.initial_buy_in, game.initial_buy_in);
                    assertConservation(db, game.id);
                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'offline_seat_added',
                        actorSeat: 0,
                        actorName: actor.name,
                        actorUserId: actor.userId,
                        targetType: 'player',
                        targetId: Number(inserted.lastInsertRowid),
                        after: { seat_index: targetSeat, name, is_offline_seat: true },
                    });
                    return { revision, seatIndex: targetSeat };
                }

                if (command === 'remove_seat') {
                    requireOwner(identity);
                    const targetSeat = parseSeatIndex(body.seatIndex, Number(game.seat_count), '座位');
                    if (targetSeat === 0) {
                        throw new MahjongError(400, 'INVALID_PARAMS', '不能移除房主（0 号位）');
                    }
                    const removed = db.prepare(`DELETE FROM mahjong_players WHERE game_id = ? AND seat_index = ?`)
                        .run(game.id, targetSeat);
                    if (!removed.changes) throw new MahjongError(404, 'NOT_FOUND', '该座位是空的');
                    db.prepare(`UPDATE mahjong_seat_claims SET status = 'cancelled', resolved_at = CURRENT_TIMESTAMP WHERE game_id = ? AND seat_index = ? AND status = 'pending'`)
                        .run(game.id, targetSeat);
                    const revision = bumpRevision(game);
                    return { revision };
                }

                if (command === 'change_seat') {
                    const seat = requireSeat(identity);
                    if (identity.isOwner || Number(seat.seat_index) === 0) {
                        throw new MahjongError(400, 'INVALID_PARAMS', '房主固定在 0 号位，不能换座');
                    }
                    const targetSeat = parseSeatIndex(body.seatIndex, Number(game.seat_count), '目标座位');
                    if (targetSeat === 0) {
                        throw new MahjongError(409, 'SEAT_TAKEN', '0 号位已被房主占用');
                    }
                    if (targetSeat === Number(seat.seat_index)) {
                        return { revision: Number(game.revision) };
                    }
                    const existing = db.prepare(`SELECT id FROM mahjong_players WHERE game_id = ? AND seat_index = ?`).get(game.id, targetSeat);
                    if (existing) throw new MahjongError(409, 'SEAT_TAKEN', '目标座位已经有人了');
                    db.prepare(`UPDATE mahjong_players SET seat_index = ? WHERE id = ?`).run(targetSeat, seat.id);
                    const revision = bumpRevision(game);
                    return { revision, seatIndex: targetSeat };
                }

                if (command === 'leave_seat') {
                    const seat = requireSeat(identity);
                    if (identity.isOwner || Number(seat.seat_index) === 0) {
                        throw new MahjongError(400, 'INVALID_PARAMS', '房主不能离开座位');
                    }
                    db.prepare(`DELETE FROM mahjong_players WHERE id = ?`).run(seat.id);
                    db.prepare(`UPDATE mahjong_seat_claims SET status = 'cancelled', resolved_at = CURRENT_TIMESTAMP WHERE game_id = ? AND seat_index = ? AND status = 'pending'`)
                        .run(game.id, seat.seat_index);
                    const revision = bumpRevision(game);
                    return { revision };
                }

                if (command === 'start_game') {
                    requireOwner(identity);
                    const players = getPlayers(game.id);
                    if (players.length !== Number(game.seat_count)) {
                        throw new MahjongError(409, 'INVALID_GAME_STATE', `需坐满 ${game.seat_count} 人才能开局（当前 ${players.length} 人）`);
                    }
                    recomputeAndAssertConservation(db, game.id);
                    db.prepare(`
                        UPDATE mahjong_games
                        SET status = 'active', started_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(game.id);
                    game.status = 'active';
                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'game_started',
                        actorSeat: 0,
                        actorName: actor.name,
                        actorUserId: actor.userId,
                        targetType: 'game',
                        targetId: game.id,
                        after: {
                            status: 'active',
                            players: players.map(p => ({
                                seat_index: Number(p.seat_index),
                                name: p.name,
                                is_offline_seat: Boolean(Number(p.is_offline_seat)),
                            })),
                        },
                    });
                    return { revision };
                }
            }

            // ---------- 以下均为 active 阶段记分/提案/结算命令 ----------
            if (game.status !== 'active') {
                throw new MahjongError(409, 'INVALID_GAME_STATE', '牌局尚未开局');
            }

            // ---------- settle_game ----------
            if (command === 'settle_game') {
                requireOwner(identity);
                if (getPendingProposal(game.id)) {
                    throw new MahjongError(409, 'PENDING_PROPOSAL_EXISTS', '还有待确认的提案，请先处理或撤回后再结算');
                }
                recomputeAndAssertConservation(db, game.id);
                db.prepare(`
                    UPDATE mahjong_seat_claims
                    SET status = 'cancelled', resolved_at = CURRENT_TIMESTAMP
                    WHERE game_id = ? AND status = 'pending'
                `).run(game.id);
                db.prepare(`
                    UPDATE mahjong_games
                    SET status = 'settled', settled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                `).run(game.id);
                game.status = 'settled';
                const revision = bumpRevision(game);
                const settlement = buildSettlement(getPlayers(game.id));
                insertAuditLog({
                    gameId: game.id,
                    revision,
                    action: 'game_settled',
                    actorSeat: actor.seat,
                    actorName: actor.name,
                    actorUserId: actor.userId,
                    targetType: 'game',
                    targetId: game.id,
                    after: settlement,
                });
                return { revision };
            }

            // ---------- submit_round ----------
            if (command === 'submit_round') {
                const { events, deltas, isLiuju } = normalizeRoundEvents(
                    body.events,
                    Number(game.seat_count),
                    body.expectedDeltas,
                );
                const note = normalizeNote(body.note, 100);

                if (game.record_mode === 'host_only') {
                    requireOwner(identity);
                    const nextRoundNumber = Number(
                        db.prepare(`SELECT COALESCE(MAX(round_number), 0) + 1 AS next FROM mahjong_rounds WHERE game_id = ?`)
                            .get(game.id).next,
                    );
                    const inserted = db.prepare(`
                        INSERT INTO mahjong_rounds (
                            game_id, round_number, status, events_json, deltas_json, note, version, created_by_seat
                        ) VALUES (?, ?, 'committed', ?, ?, ?, 1, 0)
                    `).run(game.id, nextRoundNumber, JSON.stringify(events), JSON.stringify(deltas), note);
                    const roundId = Number(inserted.lastInsertRowid);
                    recomputeAndAssertConservation(db, game.id);
                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'round_committed',
                        actorSeat: 0,
                        actorName: actor.name,
                        actorUserId: actor.userId,
                        targetType: 'round',
                        targetId: roundId,
                        after: { round_number: nextRoundNumber, version: 1, events, deltas, note },
                        meta: { proxy_confirmations: [] },
                    });
                    return { revision, roundId };
                }

                // B 模式
                const seat = requireSeat(identity);
                if (getPendingProposal(game.id)) {
                    throw new MahjongError(409, 'PENDING_PROPOSAL_EXISTS', '当前已有待确认的提案，请先处理或撤回');
                }

                // 3.4：只含一笔 liuju 事件（全 0）直接入账，不进入提案流程
                if (isLiuju) {
                    const nextRoundNumber = Number(
                        db.prepare(`SELECT COALESCE(MAX(round_number), 0) + 1 AS next FROM mahjong_rounds WHERE game_id = ?`)
                            .get(game.id).next,
                    );
                    const inserted = db.prepare(`
                        INSERT INTO mahjong_rounds (
                            game_id, round_number, status, events_json, deltas_json, note, version, created_by_seat
                        ) VALUES (?, ?, 'committed', ?, ?, ?, 1, ?)
                    `).run(game.id, nextRoundNumber, JSON.stringify(events), JSON.stringify(deltas), note, Number(seat.seat_index));
                    const roundId = Number(inserted.lastInsertRowid);
                    recomputeAndAssertConservation(db, game.id);
                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'round_committed',
                        actorSeat: Number(seat.seat_index),
                        actorName: seat.name,
                        actorUserId: actor.userId,
                        targetType: 'round',
                        targetId: roundId,
                        after: { round_number: nextRoundNumber, version: 1, events, deltas, note },
                        meta: { auto_committed: true, proxy_confirmations: [] },
                    });
                    return { revision, roundId, applied: true, autoCommitted: true };
                }

                return createPendingProposal({
                    game,
                    actor,
                    proposalType: 'new_round',
                    proposerSeat: Number(seat.seat_index),
                    parentProposalId: body.parentProposalId ?? null,
                    payload: { events, deltas, note },
                });
            }

            // ---------- edit_round ----------
            if (command === 'edit_round') {
                const roundId = parseId(body.roundId, '把记录编号');
                const reason = normalizeReason(body.reason, { required: true, maxLength: 100, label: '修改原因' });
                const { events, deltas } = normalizeRoundEvents(
                    body.events,
                    Number(game.seat_count),
                    body.expectedDeltas,
                );
                const target = db.prepare(`SELECT * FROM mahjong_rounds WHERE id = ? AND game_id = ?`).get(roundId, game.id);
                if (!target) throw new MahjongError(404, 'NOT_FOUND', '目标把记录不存在');
                if (target.status !== 'committed') {
                    throw new MahjongError(409, 'ROUND_ALREADY_VOIDED', '已撤销的把不能修改');
                }
                const note = body.note !== undefined ? normalizeNote(body.note, 100) : (target.note || '');
                const beforeSnap = {
                    round_number: Number(target.round_number),
                    version: Number(target.version),
                    events: parseJsonSafe(target.events_json, []),
                    deltas: parseJsonSafe(target.deltas_json, []),
                    note: target.note || '',
                };

                if (game.record_mode === 'host_only') {
                    requireOwner(identity);
                    const nextVersion = Number(target.version) + 1;
                    db.prepare(`
                        UPDATE mahjong_rounds
                        SET events_json = ?, deltas_json = ?, note = ?, version = ?, updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(JSON.stringify(events), JSON.stringify(deltas), note, nextVersion, target.id);
                    recomputeAndAssertConservation(db, game.id);
                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'round_edited',
                        actorSeat: 0,
                        actorName: actor.name,
                        actorUserId: actor.userId,
                        targetType: 'round',
                        targetId: Number(target.id),
                        before: beforeSnap,
                        after: { round_number: Number(target.round_number), version: nextVersion, events, deltas, note },
                        reason,
                        meta: { proxy_confirmations: [] },
                    });
                    return { revision, roundId: Number(target.id) };
                }

                const seat = requireSeat(identity);
                return createPendingProposal({
                    game,
                    actor,
                    proposalType: 'edit_round',
                    proposerSeat: Number(seat.seat_index),
                    targetRoundId: Number(target.id),
                    before: beforeSnap,
                    payload: { events, deltas, note },
                    reason,
                });
            }

            // ---------- void_round ----------
            if (command === 'void_round') {
                const roundId = parseId(body.roundId, '把记录编号');
                const target = db.prepare(`SELECT * FROM mahjong_rounds WHERE id = ? AND game_id = ?`).get(roundId, game.id);
                if (!target) throw new MahjongError(404, 'NOT_FOUND', '目标把记录不存在');
                if (target.status !== 'committed') {
                    throw new MahjongError(409, 'ROUND_ALREADY_VOIDED', '该把已撤销');
                }

                const targetEvents = parseJsonSafe(target.events_json, []);
                const targetIsLiuju = isPureLiujuRound(targetEvents);
                const beforeSnap = {
                    round_number: Number(target.round_number),
                    status: target.status,
                    version: Number(target.version),
                    events: targetEvents,
                    deltas: parseJsonSafe(target.deltas_json, []),
                    note: target.note || '',
                };

                if (game.record_mode === 'host_only') {
                    requireOwner(identity);
                    const reason = targetIsLiuju
                        ? (normalizeReason(body.reason, { required: false, maxLength: 100, label: '撤销原因' }) || '撤销流局')
                        : normalizeReason(body.reason, { required: true, maxLength: 100, label: '撤销原因' });
                    db.prepare(`
                        UPDATE mahjong_rounds
                        SET status = 'voided', void_reason = ?, voided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(reason, target.id);
                    recomputeAndAssertConservation(db, game.id);
                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'round_voided',
                        actorSeat: 0,
                        actorName: actor.name,
                        actorUserId: actor.userId,
                        targetType: 'round',
                        targetId: Number(target.id),
                        before: beforeSnap,
                        after: { round_number: Number(target.round_number), status: 'voided', void_reason: reason },
                        reason,
                        meta: { proxy_confirmations: [] },
                    });
                    return { revision, roundId: Number(target.id) };
                }

                // B 模式
                const seat = requireSeat(identity);
                if (targetIsLiuju) {
                    // 3.4：纯流局提交人或房主可直接撤销，不走全桌确认
                    if (!identity.isOwner && Number(seat.seat_index) !== Number(target.created_by_seat)) {
                        throw new MahjongError(403, 'FORBIDDEN_ACTION', '流局仅提交人或房主可直接撤销');
                    }
                    const reason = normalizeReason(body.reason, { required: false, maxLength: 100, label: '撤销原因' }) || '撤销流局';
                    db.prepare(`
                        UPDATE mahjong_rounds
                        SET status = 'voided', void_reason = ?, voided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(reason, target.id);
                    recomputeAndAssertConservation(db, game.id);
                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'round_voided',
                        actorSeat: Number(seat.seat_index),
                        actorName: seat.name,
                        actorUserId: actor.userId,
                        targetType: 'round',
                        targetId: Number(target.id),
                        before: beforeSnap,
                        after: { round_number: Number(target.round_number), status: 'voided', void_reason: reason },
                        reason,
                        meta: { auto_committed: true, proxy_confirmations: [] },
                    });
                    return { revision, roundId: Number(target.id), applied: true, autoCommitted: true };
                }

                const reason = normalizeReason(body.reason, { required: true, maxLength: 100, label: '撤销原因' });
                return createPendingProposal({
                    game,
                    actor,
                    proposalType: 'void_round',
                    proposerSeat: Number(seat.seat_index),
                    targetRoundId: Number(target.id),
                    before: beforeSnap,
                    payload: { round_id: Number(target.id), round_number: Number(target.round_number) },
                    reason,
                });
            }

            // ---------- rebuy ----------
            if (command === 'rebuy') {
                const seatIndex = parseSeatIndex(body.seatIndex, Number(game.seat_count), '补码座位');
                const amount = (body.amount === undefined || body.amount === null)
                    ? Number(game.initial_buy_in)
                    : parsePositiveInt(body.amount, '补码额');
                const note = normalizeNote(body.note, 100);
                const targetPlayer = db.prepare(`SELECT * FROM mahjong_players WHERE game_id = ? AND seat_index = ?`).get(game.id, seatIndex);
                if (!targetPlayer) throw new MahjongError(404, 'NOT_FOUND', '目标座位不存在');

                if (game.record_mode === 'host_only') {
                    requireOwner(identity);
                    const inserted = db.prepare(`
                        INSERT INTO mahjong_rebuys (game_id, seat_index, amount, status, note, created_by_seat)
                        VALUES (?, ?, ?, 'committed', ?, 0)
                    `).run(game.id, seatIndex, amount, note);
                    const rebuyId = Number(inserted.lastInsertRowid);
                    recomputeAndAssertConservation(db, game.id);
                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'rebuy_committed',
                        actorSeat: 0,
                        actorName: actor.name,
                        actorUserId: actor.userId,
                        targetType: 'rebuy',
                        targetId: rebuyId,
                        after: { seat_index: seatIndex, seat_name: targetPlayer.name, amount, note },
                        meta: { proxy_confirmations: [] },
                    });
                    return { revision, rebuyId };
                }

                const seat = requireSeat(identity);
                if (!identity.isOwner && Number(seat.seat_index) !== seatIndex) {
                    throw new MahjongError(403, 'FORBIDDEN_ACTION', '普通玩家只能为自己发起补码');
                }
                return createPendingProposal({
                    game,
                    actor,
                    proposalType: 'rebuy',
                    proposerSeat: Number(seat.seat_index),
                    targetSeatIndex: seatIndex,
                    payload: { seat_index: seatIndex, seat_name: targetPlayer.name, amount, note },
                });
            }

            // ---------- void_rebuy ----------
            if (command === 'void_rebuy') {
                const rebuyId = parseId(body.rebuyId, '补码记录编号');
                const reason = normalizeReason(body.reason, { required: true, maxLength: 100, label: '撤销原因' });
                const target = db.prepare(`SELECT * FROM mahjong_rebuys WHERE id = ? AND game_id = ?`).get(rebuyId, game.id);
                if (!target) throw new MahjongError(404, 'NOT_FOUND', '目标补码记录不存在');
                if (target.status !== 'committed') {
                    throw new MahjongError(409, 'ROUND_ALREADY_VOIDED', '该补码记录已撤销');
                }
                const beforeSnap = {
                    seat_index: Number(target.seat_index),
                    amount: Number(target.amount),
                    status: target.status,
                    note: target.note || '',
                };

                if (game.record_mode === 'host_only') {
                    requireOwner(identity);
                    db.prepare(`
                        UPDATE mahjong_rebuys
                        SET status = 'voided', void_reason = ?, voided_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(reason, target.id);
                    recomputeAndAssertConservation(db, game.id);
                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'rebuy_voided',
                        actorSeat: 0,
                        actorName: actor.name,
                        actorUserId: actor.userId,
                        targetType: 'rebuy',
                        targetId: Number(target.id),
                        before: beforeSnap,
                        after: {
                            seat_index: Number(target.seat_index),
                            amount: Number(target.amount),
                            status: 'voided',
                            void_reason: reason,
                        },
                        reason,
                        meta: { proxy_confirmations: [] },
                    });
                    return { revision, rebuyId: Number(target.id) };
                }

                const seat = requireSeat(identity);
                return createPendingProposal({
                    game,
                    actor,
                    proposalType: 'void_rebuy',
                    proposerSeat: Number(seat.seat_index),
                    targetRebuyId: Number(target.id),
                    before: beforeSnap,
                    payload: { rebuy_id: Number(target.id), seat_index: Number(target.seat_index), amount: Number(target.amount) },
                    reason,
                });
            }

            // ---------- B 模式提案操作命令 ----------
            if (['update_proposal', 'confirm_proposal', 'proxy_confirm_proposal', 'reject_proposal', 'cancel_proposal'].includes(command)) {
                requireMultiConfirm(game);
                const seat = requireSeat(identity);
                const proposalId = parseId(body.proposalId, '提案编号');
                const proposal = db.prepare(`SELECT * FROM mahjong_proposals WHERE id = ? AND game_id = ?`).get(proposalId, game.id);
                if (!proposal) throw new MahjongError(404, 'NOT_FOUND', '提案不存在');

                if (command === 'update_proposal') {
                    if (proposal.status !== 'pending') {
                        throw new MahjongError(409, 'PROPOSAL_NOT_PENDING', '该提案已结束，不能修改');
                    }
                    if (!identity.isOwner && Number(seat.seat_index) !== Number(proposal.proposer_seat)) {
                        throw new MahjongError(403, 'FORBIDDEN_ACTION', '只有发起人或房主可以修改待确认提案');
                    }

                    let nextPayload = parseJsonSafe(proposal.payload_json, {});
                    let nextReason = proposal.reason || '';
                    let nextTargetSeatIndex = proposal.target_seat_index;

                    if (proposal.proposal_type === 'new_round') {
                        const { events, deltas, isLiuju } = normalizeRoundEvents(body.events, Number(game.seat_count), body.expectedDeltas);
                        if (isLiuju) {
                            throw new MahjongError(400, 'INVALID_PARAMS', '流局无需走提案，请撤销提案后直接记录流局');
                        }
                        const note = body.note !== undefined ? normalizeNote(body.note, 100) : (nextPayload.note || '');
                        nextPayload = { events, deltas, note };
                    } else if (proposal.proposal_type === 'edit_round') {
                        const { events, deltas } = normalizeRoundEvents(body.events, Number(game.seat_count), body.expectedDeltas);
                        const note = body.note !== undefined ? normalizeNote(body.note, 100) : (nextPayload.note || '');
                        nextReason = body.reason !== undefined
                            ? normalizeReason(body.reason, { required: true, maxLength: 100, label: '修改原因' })
                            : nextReason;
                        nextPayload = { events, deltas, note };
                    } else if (proposal.proposal_type === 'rebuy') {
                        const seatIndex = body.seatIndex !== undefined
                            ? parseSeatIndex(body.seatIndex, Number(game.seat_count), '补码座位')
                            : Number(proposal.target_seat_index);
                        if (!identity.isOwner && Number(seat.seat_index) !== seatIndex) {
                            throw new MahjongError(403, 'FORBIDDEN_ACTION', '普通玩家只能为自己发起补码');
                        }
                        const amount = body.amount !== undefined
                            ? parsePositiveInt(body.amount, '补码额')
                            : Number(nextPayload.amount);
                        const note = body.note !== undefined ? normalizeNote(body.note, 100) : (nextPayload.note || '');
                        const targetPlayer = db.prepare(`SELECT name FROM mahjong_players WHERE game_id = ? AND seat_index = ?`).get(game.id, seatIndex);
                        nextTargetSeatIndex = seatIndex;
                        nextPayload = { seat_index: seatIndex, seat_name: targetPlayer?.name || '', amount, note };
                    } else {
                        nextReason = normalizeReason(body.reason, { required: true, maxLength: 100, label: '原因' });
                    }

                    const nextVersion = Number(proposal.version) + 1;
                    db.prepare(`
                        UPDATE mahjong_proposals
                        SET payload_json = ?, reason = ?, target_seat_index = ?, version = ?
                        WHERE id = ?
                    `).run(JSON.stringify(nextPayload), nextReason, nextTargetSeatIndex, nextVersion, proposal.id);

                    // 清空除发起人与线下席位外的全部确认
                    const players = getPlayers(game.id);
                    const ownerPlayer = players.find(p => Number(p.seat_index) === 0);
                    const ownerName = ownerPlayer ? ownerPlayer.name : '房主';
                    const proposerSeat = Number(proposal.proposer_seat);
                    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
                    const revision = bumpRevision(game);

                    db.prepare(`DELETE FROM mahjong_proposal_votes WHERE proposal_id = ?`).run(proposal.id);
                    const insertVote = db.prepare(`
                        INSERT INTO mahjong_proposal_votes (
                            proposal_id, seat_index, decision, is_proxy, confirmed_by_seat,
                            proxy_reason, target_was_offline, decided_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    `);

                    let confirmedCount = 0;
                    for (const p of players) {
                        const seatIdx = Number(p.seat_index);
                        if (seatIdx === proposerSeat) {
                            insertVote.run(proposal.id, seatIdx, 'confirmed', 0, proposerSeat, null, null, nowStr);
                            confirmedCount += 1;
                        } else if (Number(p.is_offline_seat) === 1) {
                            insertVote.run(proposal.id, seatIdx, 'confirmed', 1, 0, '线下席位', 1, nowStr);
                            confirmedCount += 1;
                            insertAuditLog({
                                gameId: game.id,
                                revision,
                                action: 'proposal_proxy_confirmed',
                                actorSeat: 0,
                                actorName: ownerName,
                                actorUserId: Number(game.owner_id),
                                targetType: 'proposal',
                                targetId: Number(proposal.id),
                                reason: '线下席位',
                                meta: { target_seat_index: seatIdx, target_name: p.name, target_was_offline: true, is_offline_seat: true, version: nextVersion },
                            });
                        } else {
                            insertVote.run(proposal.id, seatIdx, 'pending', 0, null, null, null, null);
                        }
                    }

                    let applied = false;
                    let resultRoundId = null;
                    let resultRebuyId = null;
                    if (confirmedCount === Number(game.seat_count)) {
                        const freshProp = db.prepare(`SELECT * FROM mahjong_proposals WHERE id = ?`).get(proposal.id);
                        const applyRes = applyProposal(game, freshProp, actor, revision);
                        applied = true;
                        resultRoundId = applyRes.resultRoundId;
                        resultRebuyId = applyRes.resultRebuyId;
                    }

                    return {
                        revision,
                        proposalId: Number(proposal.id),
                        proposalVersion: nextVersion,
                        applied,
                        ...(resultRoundId ? { roundId: resultRoundId } : {}),
                        ...(resultRebuyId ? { rebuyId: resultRebuyId } : {}),
                    };
                }

                if (command === 'cancel_proposal') {
                    if (proposal.status !== 'pending') {
                        throw new MahjongError(409, 'PROPOSAL_NOT_PENDING', '该提案已结束');
                    }
                    if (!identity.isOwner && Number(seat.seat_index) !== Number(proposal.proposer_seat)) {
                        throw new MahjongError(403, 'FORBIDDEN_ACTION', '只有发起人或房主可以撤回待确认提案');
                    }
                    db.prepare(`
                        UPDATE mahjong_proposals
                        SET status = 'cancelled', resolved_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(proposal.id);
                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'proposal_cancelled',
                        actorSeat: Number(seat.seat_index),
                        actorName: seat.name,
                        actorUserId: actor.userId,
                        targetType: 'proposal',
                        targetId: Number(proposal.id),
                        meta: { proposal_type: proposal.proposal_type, version: Number(proposal.version) },
                    });
                    return { revision, proposalId: Number(proposal.id) };
                }

                // confirm_proposal / proxy_confirm_proposal / reject_proposal：校验 proposalId + proposalVersion（不绑 expectedRevision）
                const expectedProposalVersion = parseProposalVersion(body);
                if (expectedProposalVersion !== Number(proposal.version)) {
                    throw new MahjongError(409, 'PROPOSAL_VERSION_CONFLICT', '提案内容已更新，请刷新核对后再操作', {
                        proposalVersion: Number(proposal.version),
                    });
                }

                if (command === 'confirm_proposal') {
                    // 并发与重复点击幂等：同版本已入账且该座位已确认时直接返 200（零 409 / 零 500）
                    if (proposal.status === 'approved') {
                        const myVote = db.prepare(`SELECT decision FROM mahjong_proposal_votes WHERE proposal_id = ? AND seat_index = ?`)
                            .get(proposal.id, seat.seat_index);
                        if (myVote && myVote.decision === 'confirmed') {
                            return {
                                revision: Number(game.revision),
                                proposalId: Number(proposal.id),
                                proposalVersion: Number(proposal.version),
                                applied: true,
                                alreadyConfirmed: true,
                                ...(proposal.result_round_id ? { roundId: Number(proposal.result_round_id) } : {}),
                                ...(proposal.result_rebuy_id ? { rebuyId: Number(proposal.result_rebuy_id) } : {}),
                            };
                        }
                    }
                    if (proposal.status !== 'pending') {
                        throw new MahjongError(409, 'PROPOSAL_NOT_PENDING', '该提案已结束');
                    }

                    const myVote = db.prepare(`SELECT * FROM mahjong_proposal_votes WHERE proposal_id = ? AND seat_index = ?`)
                        .get(proposal.id, seat.seat_index);
                    if (!myVote) {
                        throw new MahjongError(403, 'SEAT_REQUIRED', '你不在该提案确认名单内');
                    }
                    if (myVote.decision === 'confirmed') {
                        return {
                            revision: Number(game.revision),
                            proposalId: Number(proposal.id),
                            proposalVersion: Number(proposal.version),
                            applied: false,
                            alreadyConfirmed: true,
                        };
                    }

                    db.prepare(`
                        UPDATE mahjong_proposal_votes
                        SET decision = 'confirmed', is_proxy = 0, confirmed_by_seat = ?, proxy_reason = NULL, decided_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(Number(seat.seat_index), myVote.id);

                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'proposal_confirmed',
                        actorSeat: Number(seat.seat_index),
                        actorName: seat.name,
                        actorUserId: actor.userId,
                        targetType: 'proposal',
                        targetId: Number(proposal.id),
                        meta: { version: Number(proposal.version) },
                    });

                    const confirmedCount = Number(
                        db.prepare(`SELECT COUNT(*) AS count FROM mahjong_proposal_votes WHERE proposal_id = ? AND decision = 'confirmed'`)
                            .get(proposal.id).count,
                    );
                    let applied = false;
                    let resultRoundId = null;
                    let resultRebuyId = null;
                    if (confirmedCount === Number(game.seat_count)) {
                        const applyRes = applyProposal(game, proposal, actor, revision);
                        applied = true;
                        resultRoundId = applyRes.resultRoundId;
                        resultRebuyId = applyRes.resultRebuyId;
                    }

                    return {
                        revision,
                        proposalId: Number(proposal.id),
                        proposalVersion: Number(proposal.version),
                        applied,
                        alreadyConfirmed: false,
                        ...(resultRoundId ? { roundId: resultRoundId } : {}),
                        ...(resultRebuyId ? { rebuyId: resultRebuyId } : {}),
                    };
                }

                if (command === 'proxy_confirm_proposal') {
                    requireOwner(identity);
                    const targetSeatIndex = parseSeatIndex(body.targetSeatIndex, Number(game.seat_count), '代确认目标座位');
                    const reason = normalizeReason(body.reason, { required: true, maxLength: 60, label: '代确认原因' });

                    if (proposal.status === 'approved') {
                        const vote = db.prepare(`SELECT decision FROM mahjong_proposal_votes WHERE proposal_id = ? AND seat_index = ?`)
                            .get(proposal.id, targetSeatIndex);
                        if (vote && vote.decision === 'confirmed') {
                            return {
                                revision: Number(game.revision),
                                proposalId: Number(proposal.id),
                                proposalVersion: Number(proposal.version),
                                applied: true,
                                alreadyConfirmed: true,
                            };
                        }
                    }
                    if (proposal.status !== 'pending') {
                        throw new MahjongError(409, 'PROPOSAL_NOT_PENDING', '该提案已结束');
                    }
                    if (targetSeatIndex === 0) {
                        throw new MahjongError(400, 'INVALID_PARAMS', '房主确认自己请使用 confirm_proposal');
                    }

                    const targetPlayer = db.prepare(`SELECT * FROM mahjong_players WHERE game_id = ? AND seat_index = ?`)
                        .get(game.id, targetSeatIndex);
                    if (!targetPlayer) throw new MahjongError(404, 'NOT_FOUND', '目标座位不存在');
                    const vote = db.prepare(`SELECT * FROM mahjong_proposal_votes WHERE proposal_id = ? AND seat_index = ?`)
                        .get(proposal.id, targetSeatIndex);
                    if (!vote) throw new MahjongError(404, 'NOT_FOUND', '目标投票记录不存在');
                    if (vote.decision === 'confirmed') {
                        return {
                            revision: Number(game.revision),
                            proposalId: Number(proposal.id),
                            proposalVersion: Number(proposal.version),
                            applied: false,
                            alreadyConfirmed: true,
                        };
                    }

                    const targetWasOffline = (
                        Number(targetPlayer.is_offline_seat) === 1
                        || !targetPlayer.last_seen_ms
                        || (now - Number(targetPlayer.last_seen_ms) >= ONLINE_WINDOW_MS)
                    ) ? 1 : 0;

                    db.prepare(`
                        UPDATE mahjong_proposal_votes
                        SET decision = 'confirmed', is_proxy = 1, confirmed_by_seat = 0,
                            proxy_reason = ?, target_was_offline = ?, decided_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(reason, targetWasOffline, vote.id);

                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'proposal_proxy_confirmed',
                        actorSeat: 0,
                        actorName: actor.name,
                        actorUserId: actor.userId,
                        targetType: 'proposal',
                        targetId: Number(proposal.id),
                        reason,
                        meta: {
                            target_seat_index: targetSeatIndex,
                            target_name: targetPlayer.name,
                            target_was_offline: Boolean(targetWasOffline),
                            version: Number(proposal.version),
                        },
                    });

                    const confirmedCount = Number(
                        db.prepare(`SELECT COUNT(*) AS count FROM mahjong_proposal_votes WHERE proposal_id = ? AND decision = 'confirmed'`)
                            .get(proposal.id).count,
                    );
                    let applied = false;
                    let resultRoundId = null;
                    let resultRebuyId = null;
                    if (confirmedCount === Number(game.seat_count)) {
                        const applyRes = applyProposal(game, proposal, actor, revision);
                        applied = true;
                        resultRoundId = applyRes.resultRoundId;
                        resultRebuyId = applyRes.resultRebuyId;
                    }

                    return {
                        revision,
                        proposalId: Number(proposal.id),
                        proposalVersion: Number(proposal.version),
                        applied,
                        alreadyConfirmed: false,
                        ...(resultRoundId ? { roundId: resultRoundId } : {}),
                        ...(resultRebuyId ? { rebuyId: resultRebuyId } : {}),
                    };
                }

                if (command === 'reject_proposal') {
                    if (proposal.status !== 'pending') {
                        throw new MahjongError(409, 'PROPOSAL_NOT_PENDING', '该提案已结束');
                    }
                    if (Number(seat.seat_index) === Number(proposal.proposer_seat)) {
                        throw new MahjongError(403, 'FORBIDDEN_ACTION', '发起人不能驳回自己的提案，请使用撤回功能');
                    }
                    const reason = normalizeReason(body.reason, { required: true, maxLength: 100, label: '驳回原因' });

                    db.prepare(`
                        UPDATE mahjong_proposals
                        SET status = 'rejected', rejected_by_seat = ?, reject_reason = ?, resolved_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(Number(seat.seat_index), reason, proposal.id);
                    db.prepare(`
                        UPDATE mahjong_proposal_votes
                        SET decision = 'rejected', decided_at = CURRENT_TIMESTAMP
                        WHERE proposal_id = ? AND seat_index = ?
                    `).run(proposal.id, seat.seat_index);

                    const revision = bumpRevision(game);
                    insertAuditLog({
                        gameId: game.id,
                        revision,
                        action: 'proposal_rejected',
                        actorSeat: Number(seat.seat_index),
                        actorName: seat.name,
                        actorUserId: actor.userId,
                        targetType: 'proposal',
                        targetId: Number(proposal.id),
                        reason,
                        meta: { proposal_type: proposal.proposal_type, version: Number(proposal.version) },
                    });
                    return { revision, proposalId: Number(proposal.id) };
                }
            }

            throw new MahjongError(400, 'INVALID_PARAMS', `未知命令：${command}`);
        });

        const result = txn.immediate();
        const snapshot = buildSnapshot(gameId, identityInput, now);
        return { ...result, snapshot };
    }

    function buildSnapshot(gameId, identityInput = {}, now = Date.now(), { sinceRevision = null } = {}) {
        const game = getGame(gameId);
        if (!game) throw new MahjongError(404, 'NOT_FOUND', '牌局不存在');

        const identity = resolveIdentity(game, identityInput);
        if (
            identity.seat
            && Number(identity.seat.is_offline_seat) === 0
            && identity.linkType !== 'readonly'
            && (!identity.seat.last_seen_ms || now - Number(identity.seat.last_seen_ms) > 5000)
        ) {
            db.prepare(`UPDATE mahjong_players SET last_seen_ms = ? WHERE id = ?`).run(now, identity.seat.id);
            identity.seat.last_seen_ms = now;
        }

        if (
            sinceRevision !== null
            && Number.isInteger(sinceRevision)
            && sinceRevision > 0
            && sinceRevision === Number(game.revision)
            && !identity.tokenInvalidated
        ) {
            return { unchanged: true, revision: Number(game.revision) };
        }

        const players = getPlayers(game.id);
        const playerNameBySeat = new Map(players.map(p => [Number(p.seat_index), p.name]));
        const viewerSeat = identity.seat ? Number(identity.seat.seat_index) : null;
        const canManage = identity.isOwner && identity.linkType !== 'readonly';
        const canAct = identity.linkType !== 'readonly' && (
            game.record_mode === 'host_only'
                ? identity.isOwner
                : Boolean(identity.seat && Number(identity.seat.is_offline_seat) === 0)
        );
        const canJoin = identity.linkType === 'invite'
            && game.record_mode === 'multi_confirm'
            && game.status === 'waiting'
            && !identity.seat
            && (Boolean(identity.userId) || Boolean(Number(game.allow_guests)));

        let totalBuyInSum = 0;
        let totalChipsSum = 0;
        let netSum = 0;

        const formattedPlayers = players.map(p => {
            const seatIdx = Number(p.seat_index);
            const initialBuyIn = Number(p.initial_buy_in);
            const totalBuyIn = Number(p.total_buy_in);
            const currentChips = Number(p.current_chips);
            const rebuyTotal = totalBuyIn - initialBuyIn;
            const netProfit = currentChips - totalBuyIn;
            const isOfflineSeat = Boolean(Number(p.is_offline_seat));
            const isOwnerSeat = p.user_id !== null && Number(p.user_id) === Number(game.owner_id);
            const isGuestSeat = game.record_mode === 'multi_confirm' && p.user_id === null && !isOfflineSeat;

            totalBuyInSum += totalBuyIn;
            totalChipsSum += currentChips;
            netSum += netProfit;

            return {
                seat_index: seatIdx,
                name: p.name,
                is_owner: isOwnerSeat,
                is_guest: isGuestSeat,
                is_offline_seat: isOfflineSeat,
                claimable: Boolean(isGuestSeat && game.status !== 'settled' && p.participant_token_hash),
                is_me: viewerSeat === seatIdx,
                initial_buy_in: initialBuyIn,
                rebuy_total: rebuyTotal,
                total_buy_in: totalBuyIn,
                current_chips: currentChips,
                net_profit: netProfit,
                is_negative: currentChips < 0,
                online: game.record_mode === 'multi_confirm' && !isOfflineSeat
                    ? Boolean(p.last_seen_ms && (now - Number(p.last_seen_ms) < ONLINE_WINDOW_MS))
                    : false,
                last_seen_ms: p.last_seen_ms === null || p.last_seen_ms === undefined ? null : Number(p.last_seen_ms),
            };
        });

        const pendingRow = getPendingProposal(game.id);
        let pendingProposal = null;
        if (pendingRow) {
            const votes = getProposalVotes(pendingRow.id).map(v => {
                const seatIdx = Number(v.seat_index);
                const player = players.find(p => Number(p.seat_index) === seatIdx);
                return {
                    seat_index: seatIdx,
                    name: playerNameBySeat.get(seatIdx) || '',
                    is_offline_seat: Boolean(player && Number(player.is_offline_seat) === 1),
                    decision: v.decision,
                    is_proxy: Boolean(Number(v.is_proxy)),
                    confirmed_by_seat: v.confirmed_by_seat === null || v.confirmed_by_seat === undefined ? null : Number(v.confirmed_by_seat),
                    proxy_reason: v.proxy_reason || null,
                    target_was_offline: v.target_was_offline === null || v.target_was_offline === undefined ? null : Boolean(Number(v.target_was_offline)),
                    decided_at: v.decided_at || null,
                };
            });
            pendingProposal = {
                id: Number(pendingRow.id),
                proposal_type: pendingRow.proposal_type,
                status: pendingRow.status,
                version: Number(pendingRow.version),
                proposer_seat: Number(pendingRow.proposer_seat),
                proposer_name: playerNameBySeat.get(Number(pendingRow.proposer_seat)) || '',
                target_round_id: pendingRow.target_round_id === null ? null : Number(pendingRow.target_round_id),
                target_rebuy_id: pendingRow.target_rebuy_id === null ? null : Number(pendingRow.target_rebuy_id),
                target_seat_index: pendingRow.target_seat_index === null ? null : Number(pendingRow.target_seat_index),
                parent_proposal_id: pendingRow.parent_proposal_id === null ? null : Number(pendingRow.parent_proposal_id),
                before: parseJsonSafe(pendingRow.before_json, null),
                payload: parseJsonSafe(pendingRow.payload_json, {}),
                reason: pendingRow.reason || '',
                confirmed_count: votes.filter(v => v.decision === 'confirmed').length,
                required_count: Number(game.seat_count),
                votes,
                created_at: pendingRow.created_at,
            };
        }

        const lastRejectedRow = db.prepare(`
            SELECT * FROM mahjong_proposals
            WHERE game_id = ? AND status = 'rejected'
            ORDER BY id DESC LIMIT 1
        `).get(game.id);
        const lastRejectedProposal = lastRejectedRow ? {
            id: Number(lastRejectedRow.id),
            proposal_type: lastRejectedRow.proposal_type,
            version: Number(lastRejectedRow.version),
            proposer_seat: Number(lastRejectedRow.proposer_seat),
            proposer_name: playerNameBySeat.get(Number(lastRejectedRow.proposer_seat)) || '',
            payload: parseJsonSafe(lastRejectedRow.payload_json, {}),
            reason: lastRejectedRow.reason || '',
            rejected_by_seat: lastRejectedRow.rejected_by_seat === null ? null : Number(lastRejectedRow.rejected_by_seat),
            rejected_by_name: lastRejectedRow.rejected_by_seat === null ? null : (playerNameBySeat.get(Number(lastRejectedRow.rejected_by_seat)) || ''),
            reject_reason: lastRejectedRow.reject_reason || '',
            created_at: lastRejectedRow.created_at,
            resolved_at: lastRejectedRow.resolved_at,
        } : null;

        // 收集每把/每笔补码关联的已通过提案的代确认信息
        const approvedProposals = db.prepare(`
            SELECT id, proposal_type, result_round_id, target_round_id, result_rebuy_id, target_rebuy_id
            FROM mahjong_proposals
            WHERE game_id = ? AND status = 'approved'
            ORDER BY id ASC
        `).all(game.id);
        const proxyByRoundId = new Map();
        const proxyByRebuyId = new Map();
        for (const prop of approvedProposals) {
            const proxies = collectProxyConfirmations(prop.id, playerNameBySeat);
            if (!proxies.length) continue;
            const roundKey = prop.result_round_id ?? prop.target_round_id;
            if (roundKey && ['new_round', 'edit_round', 'void_round'].includes(prop.proposal_type)) {
                const existing = proxyByRoundId.get(Number(roundKey)) || [];
                proxyByRoundId.set(Number(roundKey), [...existing, ...proxies]);
            }
            const rebuyKey = prop.result_rebuy_id ?? prop.target_rebuy_id;
            if (rebuyKey && ['rebuy', 'void_rebuy'].includes(prop.proposal_type)) {
                const existing = proxyByRebuyId.get(Number(rebuyKey)) || [];
                proxyByRebuyId.set(Number(rebuyKey), [...existing, ...proxies]);
            }
        }

        const rounds = getRounds(game.id).map(r => {
            const events = parseJsonSafe(r.events_json, []);
            const deltas = parseJsonSafe(r.deltas_json, []);
            const isLiuju = isPureLiujuRound(events);
            const proxyConfirmations = proxyByRoundId.get(Number(r.id)) || [];
            const canDirectVoid = game.status === 'active'
                && r.status === 'committed'
                && identity.linkType !== 'readonly'
                && (
                    (game.record_mode === 'host_only' && identity.isOwner)
                    || (game.record_mode === 'multi_confirm' && isLiuju && (identity.isOwner || viewerSeat === Number(r.created_by_seat)))
                );
            return {
                id: Number(r.id),
                round_number: Number(r.round_number),
                status: r.status,
                version: Number(r.version),
                events,
                deltas,
                note: r.note || '',
                created_by_seat: Number(r.created_by_seat),
                created_by_name: playerNameBySeat.get(Number(r.created_by_seat)) || '',
                is_liuju: isLiuju,
                can_direct_void: canDirectVoid,
                has_proxy_confirm: proxyConfirmations.length > 0,
                proxy_confirmations: proxyConfirmations,
                void_reason: r.void_reason || null,
                voided_at: r.voided_at || null,
                created_at: r.created_at,
                updated_at: r.updated_at,
            };
        });

        const rebuys = getRebuys(game.id).map(b => {
            const proxyConfirmations = proxyByRebuyId.get(Number(b.id)) || [];
            return {
                id: Number(b.id),
                seat_index: Number(b.seat_index),
                seat_name: playerNameBySeat.get(Number(b.seat_index)) || '',
                amount: Number(b.amount),
                status: b.status,
                note: b.note || '',
                created_by_seat: Number(b.created_by_seat),
                created_by_name: playerNameBySeat.get(Number(b.created_by_seat)) || '',
                has_proxy_confirm: proxyConfirmations.length > 0,
                proxy_confirmations: proxyConfirmations,
                void_reason: b.void_reason || null,
                voided_at: b.voided_at || null,
                created_at: b.created_at,
            };
        });

        const auditRows = db.prepare(`
            SELECT id, revision, action, actor_seat, actor_name, target_type, target_id,
                   before_json, after_json, reason, meta_json, created_at
            FROM mahjong_audit_logs
            WHERE game_id = ?
            ORDER BY id DESC
            LIMIT 200
        `).all(game.id);
        const auditLogs = auditRows.map(row => ({
            id: Number(row.id),
            revision: Number(row.revision),
            action: row.action,
            actor_seat: row.actor_seat === null || row.actor_seat === undefined ? null : Number(row.actor_seat),
            actor_name: row.actor_name,
            target_type: row.target_type || null,
            target_id: row.target_id === null || row.target_id === undefined ? null : Number(row.target_id),
            before: parseJsonSafe(row.before_json, null),
            after: parseJsonSafe(row.after_json, null),
            reason: row.reason || '',
            meta: parseJsonSafe(row.meta_json, {}),
            created_at: row.created_at,
        }));

        const pendingClaims = canManage
            ? getPendingClaims(game.id).map(c => ({
                id: Number(c.id),
                seat_index: Number(c.seat_index),
                seat_name: playerNameBySeat.get(Number(c.seat_index)) || '',
                note: c.note || '',
                created_at: c.created_at,
            }))
            : [];

        const myClaim = identity.myClaim
            ? {
                id: Number(identity.myClaim.id),
                seat_index: Number(identity.myClaim.seat_index),
                seat_name: playerNameBySeat.get(Number(identity.myClaim.seat_index)) || '',
                status: identity.myClaim.status,
                note: identity.myClaim.note || '',
                reject_reason: identity.myClaim.reject_reason || null,
                created_at: identity.myClaim.created_at,
                resolved_at: identity.myClaim.resolved_at || null,
            }
            : null;

        const settlement = buildSettlement(players);

        return {
            game: {
                id: Number(game.id),
                name: game.name,
                record_mode: game.record_mode,
                seat_count: Number(game.seat_count),
                initial_buy_in: Number(game.initial_buy_in),
                allow_guests: Boolean(Number(game.allow_guests)),
                status: game.status,
                revision: Number(game.revision),
                created_at: game.created_at,
                updated_at: game.updated_at,
                started_at: game.started_at || null,
                settled_at: game.settled_at || null,
            },
            viewer: {
                kind: identity.kind,
                seat_index: viewerSeat,
                can_manage: canManage,
                can_act: canAct,
                can_join: canJoin,
                link_type: identity.linkType,
                token_invalidated: identity.tokenInvalidated,
            },
            logged_in: Boolean(identity.userId),
            game_path: (identity.userId && (identity.isOwner || identity.seat) && identity.linkType !== 'readonly')
                ? `/games/mahjong/${game.id}`
                : null,
            players: formattedPlayers,
            conservation: {
                total_buy_in: totalBuyInSum,
                total_chips: totalChipsSum,
                net_sum: netSum,
                balanced: netSum === 0 && totalChipsSum === totalBuyInSum,
            },
            pending_proposal: pendingProposal,
            last_rejected_proposal: lastRejectedProposal,
            pending_claims: pendingClaims,
            my_claim: myClaim,
            rounds,
            rebuys,
            audit_logs: auditLogs,
            settlement,
            server_now_ms: now,
        };
    }

    function deleteGame(gameId, userId) {
        const game = getGame(gameId);
        if (!game || Number(game.owner_id) !== Number(userId)) {
            throw new MahjongError(404, 'NOT_FOUND', '牌局不存在或无权限删除');
        }
        db.transaction(() => {
            db.prepare(`DELETE FROM mahjong_games WHERE id = ?`).run(game.id);
        })();
        return { deleted: true, id: Number(game.id) };
    }

    return {
        buildSnapshot,
        createGame,
        deleteGame,
        executeCommand,
        getActiveLink,
        getGame,
        joinByInvite,
        listGamesForUser,
        requestSeatClaim,
        resolveIdentity,
    };
}

function registerMahjongRoutes(app, { db, requireLogin }) {
    const service = createMahjongService(db);

    const loggedIdentity = req => ({
        userId: req.userId,
        userNickname: req.currentUser?.nickname || req.currentUser?.username,
        linkType: null,
    });

    const assertMember = (gameId, req) => {
        const game = service.getGame(gameId);
        if (!game) throw new MahjongError(404, 'NOT_FOUND', '牌局不存在或无权限访问');
        const identity = service.resolveIdentity(game, loggedIdentity(req));
        if (!identity.isOwner && !identity.seat) {
            throw new MahjongError(404, 'NOT_FOUND', '牌局不存在或无权限访问');
        }
        return game;
    };

    const parseSinceRevision = req => {
        const raw = req.query?.sinceRevision;
        if (raw === undefined || raw === null || raw === '') return null;
        const n = Number(raw);
        return Number.isInteger(n) && n > 0 ? n : null;
    };

    const extractParticipantToken = req => {
        const fromBody = typeof req.body?.participantToken === 'string' ? req.body.participantToken : null;
        const fromQuery = typeof req.query?.participantToken === 'string' ? req.query.participantToken : null;
        const fromHeader = req.get('x-mahjong-token') || null;
        return fromBody || fromQuery || fromHeader || null;
    };

    app.get('/mahjong/games', requireLogin, (req, res) => {
        try {
            res.json(service.listGamesForUser(req.userId, req.query?.q));
        } catch (error) {
            respondError(res, error);
        }
    });

    app.post('/mahjong/games', requireLogin, (req, res) => {
        try {
            const created = service.createGame({
                userId: req.userId,
                username: req.currentUser.username,
                nickname: req.currentUser.nickname || req.currentUser.username,
            }, req.body);
            res.status(201).json(created);
        } catch (error) {
            respondError(res, error);
        }
    });

    app.get('/mahjong/games/:gameId', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            assertMember(gameId, req);
            res.json(service.buildSnapshot(gameId, loggedIdentity(req), Date.now(), {
                sinceRevision: parseSinceRevision(req),
            }));
        } catch (error) {
            respondError(res, error);
        }
    });

    app.post('/mahjong/games/:gameId/commands', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            assertMember(gameId, req);
            res.json(service.executeCommand(gameId, loggedIdentity(req), req.body || {}));
        } catch (error) {
            respondError(res, error);
        }
    });

    app.delete('/mahjong/games/:gameId', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            res.json(service.deleteGame(gameId, req.userId));
        } catch (error) {
            respondError(res, error);
        }
    });

    app.get('/public/mahjong/:token', (req, res) => {
        try {
            const link = service.getActiveLink(req.params.token);
            if (!link) throw new MahjongError(404, 'NOT_FOUND', '链接不存在或已失效');
            const user = link.link_type === 'readonly' ? null : optionalUser(db, req);
            const participantToken = link.link_type === 'readonly' ? null : extractParticipantToken(req);
            res.json(service.buildSnapshot(link.game_id, {
                userId: user?.userId || null,
                userNickname: user?.nickname || null,
                participantToken,
                linkType: link.link_type,
            }, Date.now(), {
                sinceRevision: parseSinceRevision(req),
            }));
        } catch (error) {
            respondError(res, error);
        }
    });

    app.post('/public/mahjong/:token/join', (req, res) => {
        try {
            const user = optionalUser(db, req);
            const participantToken = extractParticipantToken(req);
            const result = service.joinByInvite(req.params.token, {
                user,
                participantToken,
                name: req.body?.name,
                seatIndex: req.body?.seatIndex,
            });
            res.status(201).json(result);
        } catch (error) {
            respondError(res, error);
        }
    });

    app.post('/public/mahjong/:token/claim', (req, res) => {
        try {
            const user = optionalUser(db, req);
            const result = service.requestSeatClaim(req.params.token, {
                user,
                seatIndex: req.body?.seatIndex,
                note: req.body?.note,
            });
            res.status(201).json(result);
        } catch (error) {
            respondError(res, error);
        }
    });

    app.post('/public/mahjong/:token/commands', (req, res) => {
        try {
            const link = service.getActiveLink(req.params.token);
            if (!link) throw new MahjongError(404, 'NOT_FOUND', '链接不存在或已失效');
            if (link.link_type === 'readonly') {
                throw new MahjongError(403, 'READONLY_LINK_FORBIDDEN', '只读看账链接不允许写入操作');
            }
            const user = optionalUser(db, req);
            const participantToken = extractParticipantToken(req);
            res.json(service.executeCommand(link.game_id, {
                userId: user?.userId || null,
                userNickname: user?.nickname || null,
                participantToken,
                linkType: 'invite',
            }, req.body || {}));
        } catch (error) {
            respondError(res, error);
        }
    });
}

module.exports = {
    createMahjongService,
    registerMahjongRoutes,
};
