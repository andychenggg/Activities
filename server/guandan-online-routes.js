// 线上掼蛋 API 与服务层：创建者/已入座登录用户端（按牌局 ID）与邀请端（按邀请令牌，游客或登录用户）。
// 所有状态变更走事务 + revision 乐观锁；电脑、超时与开下一把在请求/轮询时惰性推进，不需要后台进程。
const crypto = require('crypto');
const { getAuthenticatedSession, hashToken } = require('./auth');
const bot = require('./guandan-bot');
const engine = require('./guandan-online');
const rules = require('./guandan-rules');
const { generatePlays } = require('./guandan-cards');

const SEAT_COUNT = 4;
const TURN_SECONDS = [15, 30, 60];
const BOT_NAMES = ['电脑甲', '电脑乙', '电脑丙'];
const MAX_HINTS = 15;
const ONLINE_WINDOW_MS = 20000;
const NO_REVISION_COMMANDS = new Set(['set_auto', 'pause', 'resume', 'update_settings']);
const OWNER_COMMANDS = new Set(['rotate_invite', 'update_settings', 'end_game', 'add_bot', 'set_bot_level', 'remove_seat', 'start']);
const SEAT_COMMANDS = new Set(['leave_seat', 'pause', 'resume', 'set_auto', 'ready', 'play', 'pass', 'tribute', 'return']);

function isStrictInt(value) {
    return typeof value === 'number' && Number.isInteger(value);
}

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function adjustDeadline(currentDeadlineMs, turnStartedMs, oldSeconds, newSeconds, effectiveNow) {
    if (currentDeadlineMs === null || currentDeadlineMs === undefined) return null;
    const oldMs = Number(oldSeconds) * 1000;
    const newMs = Number(newSeconds) * 1000;
    const current = Number(currentDeadlineMs);
    const started = Number(turnStartedMs);
    const maxDeadline = Number.isFinite(started) ? started + newMs : Infinity;
    let next = current;
    if (newMs > oldMs) next = current + (newMs - oldMs);
    else if (newMs < oldMs) next = Math.min(current, effectiveNow + newMs);
    return Math.min(next, maxDeadline);
}

class OnlineError extends Error {
    constructor(status, message, details = {}) {
        super(message);
        this.status = status;
        this.details = details;
    }
}

function readTiming() {
    const read = (name, fallback) => {
        const value = Number(process.env[name]);
        return Number.isFinite(value) && value >= 0 ? value : fallback;
    };
    return {
        botDelayMs: read('GUANDAN_BOT_DELAY_MS', 1200),
        resultDelayMs: read('GUANDAN_RESULT_DELAY_MS', 8000),
    };
}

function parseId(value, label = '编号') {
    if (typeof value === 'string' && !/^\d+$/.test(value)) throw new OnlineError(400, `${label}无效`);
    if (typeof value !== 'string' && typeof value !== 'number') throw new OnlineError(400, `${label}无效`);
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) throw new OnlineError(400, `${label}无效`);
    return id;
}

function randomToken() {
    return crypto.randomBytes(24).toString('base64url');
}

function autoGameName() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date()).filter(item => item.type !== 'literal').map(item => [item.type, item.value]));
    return `线上掼蛋 · ${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function normalizeName(value, label = '昵称') {
    if (typeof value !== 'string') throw new OnlineError(400, `${label}不能为空且不能超过 20 个字`);
    const name = value.trim();
    if (!name || Array.from(name).length > 20) throw new OnlineError(400, `${label}不能为空且不能超过 20 个字`);
    return name;
}

function normalizeCreateInput(body) {
    if (body !== undefined && !isPlainObject(body)) throw new OnlineError(400, '请求参数无效');
    const input = body || {};
    const turnSeconds = input.turnSeconds === undefined ? 30 : input.turnSeconds;
    if (!isStrictInt(turnSeconds) || !TURN_SECONDS.includes(turnSeconds)) {
        throw new OnlineError(400, '出牌时限只能是 15、30 或 60 秒');
    }
    if (input.allowGuests !== undefined && typeof input.allowGuests !== 'boolean') {
        throw new OnlineError(400, '游客设置无效');
    }
    let customName;
    if (input.name === undefined) {
        customName = autoGameName();
    } else if (typeof input.name !== 'string') {
        throw new OnlineError(400, '牌局名称必须是字符串');
    } else {
        const trimmed = input.name.trim();
        if (!trimmed) customName = autoGameName();
        else if (Array.from(trimmed).length > 20) throw new OnlineError(400, '牌局名称不能超过 20 个字');
        else customName = trimmed;
    }
    return { name: customName, turnSeconds, allowGuests: input.allowGuests !== false };
}

function respondError(res, error) {
    if (error instanceof OnlineError || error instanceof engine.GameRuleError) {
        return res.status(error.status).json({ error: error.message, ...error.details });
    }
    console.error(error);
    return res.status(500).json({ error: '线上掼蛋操作失败' });
}

function optionalUser(db, req) {
    const session = getAuthenticatedSession(db, req);
    return session ? { userId: Number(session.user_id), nickname: session.nickname || session.username } : null;
}

function formatRecord(row) {
    return {
        hand_number: Number(row.hand_number),
        level: Number(row.level),
        playing_team: Number(row.playing_team),
        finish_order: JSON.parse(row.finish_order_json),
        winner_team: Number(row.winner_team),
        upgrade: Number(row.upgrade),
        team_levels_after: JSON.parse(row.team_levels_after_json),
        anti_tribute: Boolean(Number(row.anti_tribute)),
        game_winner: row.game_winner === null || row.game_winner === undefined ? null : Number(row.game_winner),
    };
}

function formatGameSummary(game) {
    return {
        id: game.id,
        name: game.name,
        status: game.status,
        revision: Number(game.revision),
        turn_seconds: Number(game.turn_seconds),
        allow_guests: Boolean(Number(game.allow_guests)),
        team_levels: JSON.parse(game.team_levels_json),
        playing_team: Number(game.playing_team),
        winner_team: game.winner_team === null || game.winner_team === undefined ? null : Number(game.winner_team),
        paused: game.paused_at_ms !== null && game.paused_at_ms !== undefined,
        paused_by: game.paused_by || null,
        paused_at_ms: game.paused_at_ms === null || game.paused_at_ms === undefined ? null : Number(game.paused_at_ms),
    };
}

function createOnlineService(db) {
    const getGame = gameId => db.prepare(`SELECT * FROM guandan_games WHERE id = ?`).get(gameId);
    const getSeats = gameId => db.prepare(`SELECT * FROM guandan_players WHERE game_id = ? ORDER BY seat_index`).all(gameId);
    const getLatestHand = gameId => db.prepare(`SELECT * FROM guandan_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(gameId);
    const getRecords = gameId => db.prepare(`SELECT * FROM guandan_hand_records WHERE game_id = ? ORDER BY hand_number ASC`).all(gameId).map(formatRecord);
    const getInviteGame = (token) => {
        if (typeof token !== 'string' || token.length < 16) return null;
        const invite = db.prepare(`SELECT game_id FROM guandan_online_invites WHERE token_hash = ? AND revoked_at IS NULL`).get(hashToken(token));
        return invite ? getGame(invite.game_id) : null;
    };

    const bumpRevision = (game) => {
        db.prepare(`UPDATE guandan_games SET revision = revision + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(game.id);
        game.revision = Number(game.revision) + 1;
        return game.revision;
    };

    function resolveIdentity(game, { userId = null, participantToken = null } = {}) {
        const seats = getSeats(game.id);
        let seat = null;
        if (userId) seat = seats.find(item => Number(item.user_id) === Number(userId)) || null;
        if (!seat && typeof participantToken === 'string' && participantToken) {
            const tokenHash = hashToken(participantToken);
            seat = seats.find(item => item.participant_token_hash === tokenHash) || null;
        }
        const isOwner = Boolean(userId) && Number(userId) === Number(game.owner_id);
        return { userId, seat, isOwner, kind: isOwner ? 'owner' : seat ? 'player' : 'spectator' };
    }

    const isAutomated = seat => Boolean(Number(seat.is_bot) || Number(seat.auto_play));

    function timingFor(state, game, now) {
        const turnMs = Number(game.turn_seconds || 30) * 1000;
        if (state.phase === 'finished') return { started: now, deadline: null, finished: now };
        const acting = engine.actingSeats(state);
        if (!acting.length) return { started: now, deadline: null, finished: null };
        const seats = getSeats(game.id);
        const hasWaitingHuman = acting.some(seatIdx => {
            const seat = seats.find(item => item.seat_index === seatIdx);
            return seat && !isAutomated(seat);
        });
        return { started: now, deadline: hasWaitingHuman ? now + turnMs : null, finished: null };
    }

    function saveHand(hand, state, game, now) {
        const time = timingFor(state, game, now);
        hand.phase = state.phase;
        hand.current_seat = state.currentSeat;
        hand.turn_started_ms = time.started;
        hand.turn_deadline_ms = time.deadline;
        if (time.finished !== null && hand.finished_ms === null) hand.finished_ms = time.finished;
        db.prepare(`
            UPDATE guandan_online_hands
            SET phase = ?, current_seat = ?, turn_started_ms = ?, turn_deadline_ms = ?, finished_ms = COALESCE(finished_ms, ?),
                state_json = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(state.phase, state.currentSeat, time.started, time.deadline, time.finished, JSON.stringify(state), hand.id);
    }

    function startHand(game, prevFinishOrder, now) {
        const previous = getLatestHand(game.id);
        const handNumber = (previous?.hand_number || 0) + 1;
        const teamLevels = JSON.parse(game.team_levels_json);
        const level = teamLevels[Number(game.playing_team)];
        const state = engine.createHandState({ level, prevFinishOrder });
        const time = timingFor(state, game, now);
        db.prepare(`UPDATE guandan_players SET ready = 0 WHERE game_id = ?`).run(game.id);
        db.prepare(`
            INSERT INTO guandan_online_hands (game_id, hand_number, phase, current_seat, turn_started_ms, turn_deadline_ms, state_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(game.id, handNumber, state.phase, state.currentSeat, time.started, time.deadline, JSON.stringify(state));
    }

    function recordHandResult(game, hand, state) {
        const { finishOrder } = engine.handResult(state);
        const teamLevels = JSON.parse(game.team_levels_json);
        const playingTeam = Number(game.playing_team);
        const outcome = rules.applyHandResult({ teamLevels, playingTeam }, finishOrder);
        const antiTribute = state.tribute && state.tribute.anti ? 1 : 0;

        db.prepare(`
            INSERT INTO guandan_hand_records (
                game_id, hand_number, level, playing_team, finish_order_json,
                winner_team, upgrade, team_levels_after_json, anti_tribute, game_winner
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            game.id,
            hand.hand_number,
            state.level,
            playingTeam,
            JSON.stringify(finishOrder),
            outcome.winnerTeam,
            outcome.upgrade,
            JSON.stringify(outcome.teamLevels),
            antiTribute,
            outcome.gameWinner,
        );

        const nextLevelsJson = JSON.stringify(outcome.teamLevels);
        if (outcome.gameWinner !== null) {
            db.prepare(`
                UPDATE guandan_games
                SET team_levels_json = ?, playing_team = ?, winner_team = ?, status = 'completed',
                    completed_at = CURRENT_TIMESTAMP, paused_at_ms = NULL, paused_by = NULL, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(nextLevelsJson, outcome.playingTeam, outcome.gameWinner, game.id);
            game.status = 'completed';
            game.winner_team = outcome.gameWinner;
            game.paused_at_ms = null;
            game.paused_by = null;
        } else {
            db.prepare(`
                UPDATE guandan_games
                SET team_levels_json = ?, playing_team = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(nextLevelsJson, outcome.playingTeam, game.id);
        }
        game.team_levels_json = nextLevelsJson;
        game.playing_team = outcome.playingTeam;
    }

    function applyAndPersist(game, hand, state, seatIndex, action, meta, now) {
        engine.applyAction(state, seatIndex, action, meta);
        saveHand(hand, state, game, now);
        if (state.phase === 'finished') recordHandResult(game, hand, state);
        bumpRevision(game);
    }

    // 电脑（或托管）决策：输入严格来自 buildSeatView；通过模块属性 bot.decide 调用，便于测试拦截。
    function automatedMove(game, hand, state, seat, now, actor) {
        const view = engine.buildSeatView(state, seat.seat_index);
        const difficulty = Number(seat.is_bot) ? (seat.bot_level || 'normal') : 'normal';
        try {
            const { reason, ...action } = bot.decide(view, difficulty);
            applyAndPersist(game, hand, state, seat.seat_index, action, { actor, reason }, now);
        } catch (error) {
            if (!(error instanceof engine.GameRuleError)) throw error;
            const fallback = engine.fallbackAction(state, seat.seat_index);
            applyAndPersist(game, hand, state, seat.seat_index, fallback, { actor, reason: '按兜底规则行动' }, now);
        }
    }

    // 惰性推进：电脑到点行动、真人超时转托管、一把结束后自动开下一把。
    function tick(game, now) {
        const timing = readTiming();
        for (let step = 0; step < 16; step += 1) {
            if (game.status !== 'playing') return;
            if (game.paused_at_ms !== null && game.paused_at_ms !== undefined) return;
            const hand = getLatestHand(game.id);
            if (!hand) return;
            const state = JSON.parse(hand.state_json);
            const seats = getSeats(game.id);

            if (state.phase === 'finished') {
                const humans = seats.filter(seat => !Number(seat.is_bot) && !Number(seat.auto_play));
                const allReady = humans.length > 0 && humans.every(seat => Number(seat.ready));
                if (now >= Number(hand.finished_ms) + timing.resultDelayMs || allReady) {
                    const { finishOrder } = engine.handResult(state);
                    startHand(game, finishOrder, now);
                    bumpRevision(game);
                    continue;
                }
                return;
            }

            const acting = engine.actingSeats(state);
            if (!acting.length) return;

            // 先检查是否有电脑或已托管的座位需要行动
            const autoSeatIndex = acting.find(idx => {
                const s = seats.find(item => item.seat_index === idx);
                return s && isAutomated(s);
            });
            if (autoSeatIndex !== undefined) {
                if (now < Number(hand.turn_started_ms) + timing.botDelayMs) return;
                const seat = seats.find(item => item.seat_index === autoSeatIndex);
                automatedMove(game, hand, state, seat, now, Number(seat.is_bot) ? 'bot' : 'auto');
                continue;
            }

            // 全是需要等待的真人：检查是否超时
            if (hand.turn_deadline_ms !== null && now >= Number(hand.turn_deadline_ms)) {
                const timedOutSeats = acting
                    .map(idx => seats.find(item => item.seat_index === idx))
                    .filter(s => s && !isAutomated(s));
                if (!timedOutSeats.length) return;
                timedOutSeats.forEach(s => {
                    db.prepare(`UPDATE guandan_players SET auto_play = 1 WHERE id = ?`).run(s.id);
                });
                const firstSeat = timedOutSeats[0];
                automatedMove(game, hand, state, { ...firstSeat, auto_play: 1 }, now, 'auto');
                continue;
            }
            return;
        }
    }

    function requireSeat(identity) {
        if (!identity.seat) throw new OnlineError(403, '你还没有坐下，只能观战');
        return identity.seat;
    }

    function requireOwner(identity) {
        if (!identity.isOwner) throw new OnlineError(403, '只有创建者可以这样做');
    }

    function uniqueName(gameId, name) {
        const taken = new Set(getSeats(gameId).map(seat => seat.name));
        if (!taken.has(name)) return name;
        for (let index = 2; index < 10; index += 1) {
            const candidate = `${Array.from(name).slice(0, 17).join('')}(${index})`;
            if (!taken.has(candidate)) return candidate;
        }
        return `${Array.from(name).slice(0, 14).join('')}-${crypto.randomInt(1000)}`;
    }

    function parseSeatIndex(value) {
        if (!isStrictInt(value) || value < 0 || value >= SEAT_COUNT) throw new OnlineError(400, '座位无效');
        return value;
    }

    function createGame(user, body) {
        const input = normalizeCreateInput(body);
        const token = randomToken();
        const gameId = db.transaction(() => {
            const created = db.prepare(`
                INSERT INTO guandan_games (
                    owner_id, name, status, turn_seconds, allow_guests, team_levels_json, playing_team
                ) VALUES (?, ?, 'lobby', ?, ?, '[2,2]', 0)
            `).run(user.userId, input.name, input.turnSeconds, input.allowGuests ? 1 : 0);
            const id = Number(created.lastInsertRowid);
            db.prepare(`INSERT INTO guandan_players (game_id, seat_index, name, user_id, last_seen_ms) VALUES (?, 0, ?, ?, ?)`)
                .run(id, normalizeName(Array.from(user.nickname || '我').slice(0, 20).join('') || '我'), user.userId, Date.now());
            db.prepare(`INSERT INTO guandan_online_invites (game_id, token_hash) VALUES (?, ?)`).run(id, hashToken(token));
            return id;
        })();
        return { id: gameId, inviteToken: token };
    }

    function join(game, { user, participantToken, name, seatIndex }) {
        return db.transaction(() => {
            const fresh = getGame(game.id);
            if (!fresh) throw new OnlineError(404, '牌局不存在');
            const identity = resolveIdentity(fresh, { userId: user?.userId, participantToken });
            if (identity.seat) return { participantToken: identity.seat.participant_token_hash ? participantToken : null, seatIndex: identity.seat.seat_index };
            if (fresh.status !== 'lobby') throw new OnlineError(409, fresh.status === 'completed' ? '牌局已经结束' : '牌局已经开始，只能观战');
            if (!user && !Number(fresh.allow_guests)) throw new OnlineError(403, '创建者设置了仅登录用户可坐下，游客只能观战');
            const target = parseSeatIndex(seatIndex);
            if (getSeats(fresh.id).some(seat => seat.seat_index === target)) throw new OnlineError(409, '这个座位已经有人了');
            const displayName = uniqueName(fresh.id, normalizeName(user ? Array.from(user.nickname || '').slice(0, 20).join('') || '玩家' : name));
            let token = null;
            if (user) {
                db.prepare(`INSERT INTO guandan_players (game_id, seat_index, name, user_id, last_seen_ms) VALUES (?, ?, ?, ?, ?)`)
                    .run(fresh.id, target, displayName, user.userId, Date.now());
            } else {
                token = randomToken();
                db.prepare(`INSERT INTO guandan_players (game_id, seat_index, name, participant_token_hash, last_seen_ms) VALUES (?, ?, ?, ?, ?)`)
                    .run(fresh.id, target, displayName, hashToken(token), Date.now());
            }
            bumpRevision(fresh);
            return { participantToken: token, seatIndex: target };
        })();
    }

    function executeCommand(gameId, identityInput, body, now = Date.now()) {
        if (!isPlainObject(body)) throw new OnlineError(400, '请求参数无效');
        const command = body.command;
        if (typeof command !== 'string' || (!OWNER_COMMANDS.has(command) && !SEAT_COMMANDS.has(command))) {
            throw new OnlineError(400, '未知操作');
        }

        // 先判存在性与权限（404/403），未授权请求绝不推进 tick、不判 revision、不泄露最新 revision
        const preGame = getGame(gameId);
        if (!preGame) throw new OnlineError(404, '牌局不存在');
        const preIdentity = resolveIdentity(preGame, identityInput);
        if (OWNER_COMMANDS.has(command)) requireOwner(preIdentity);
        else requireSeat(preIdentity);

        // 先在独立事务中提交到点的惰性推进，保证若随后返回 409，客户端拿到的最新 revision 与库内一致
        db.transaction(() => {
            const current = getGame(gameId);
            if (current) tick(current, now);
        })();

        return db.transaction(() => {
            const game = getGame(gameId);
            if (!game) throw new OnlineError(404, '牌局不存在');
            const identity = resolveIdentity(game, identityInput);
            if (OWNER_COMMANDS.has(command)) requireOwner(identity);
            else requireSeat(identity);

            if (!NO_REVISION_COMMANDS.has(command)) {
                const expected = body.expectedRevision;
                if (!isStrictInt(expected) || !Number.isSafeInteger(expected) || expected < 0) {
                    throw new OnlineError(400, '缺少有效的 revision');
                }
                if (expected !== Number(game.revision)) {
                    throw new OnlineError(409, '牌局状态已更新，请刷新后重试', { revision: Number(game.revision) });
                }
            }

            if (game.status === 'completed') throw new OnlineError(409, '牌局已经结束');

            if (command === 'rotate_invite') {
                requireOwner(identity);
                const token = randomToken();
                db.prepare(`UPDATE guandan_online_invites SET revoked_at = CURRENT_TIMESTAMP WHERE game_id = ? AND revoked_at IS NULL`).run(game.id);
                db.prepare(`INSERT INTO guandan_online_invites (game_id, token_hash) VALUES (?, ?)`).run(game.id, hashToken(token));
                return { revision: bumpRevision(game), inviteToken: token };
            }

            if (command === 'update_settings') {
                requireOwner(identity);
                const rawTurnSeconds = body.turnSeconds !== undefined ? body.turnSeconds : body.turn_seconds;
                if (!isStrictInt(rawTurnSeconds) || !TURN_SECONDS.includes(rawTurnSeconds)) {
                    throw new OnlineError(400, '出牌时限只能是 15、30 或 60 秒');
                }
                const turnSeconds = rawTurnSeconds;
                const oldSeconds = Number(game.turn_seconds || 30);
                db.prepare(`UPDATE guandan_games SET turn_seconds = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(turnSeconds, game.id);
                game.turn_seconds = turnSeconds;
                const hand = getLatestHand(game.id);
                if (hand && hand.turn_deadline_ms !== null && hand.turn_deadline_ms !== undefined && hand.phase !== 'finished' && hand.phase !== 'abandoned') {
                    const effectiveNow = game.paused_at_ms !== null && game.paused_at_ms !== undefined ? Number(game.paused_at_ms) : now;
                    const nextDeadline = adjustDeadline(hand.turn_deadline_ms, hand.turn_started_ms, oldSeconds, turnSeconds, effectiveNow);
                    db.prepare(`UPDATE guandan_online_hands SET turn_deadline_ms = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(nextDeadline, hand.id);
                }
                return { revision: bumpRevision(game) };
            }

            if (command === 'end_game') {
                requireOwner(identity);
                const hand = getLatestHand(game.id);
                if (hand && hand.phase !== 'finished' && hand.phase !== 'abandoned') {
                    const handState = JSON.parse(hand.state_json);
                    handState.phase = 'abandoned';
                    handState.currentSeat = null;
                    handState.windPickup = null;
                    db.prepare(`
                        UPDATE guandan_online_hands
                        SET phase = 'abandoned', current_seat = NULL, turn_deadline_ms = NULL,
                            state_json = ?, updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(JSON.stringify(handState), hand.id);
                }
                db.prepare(`
                    UPDATE guandan_games
                    SET status = 'completed', completed_at = CURRENT_TIMESTAMP, paused_at_ms = NULL, paused_by = NULL, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                `).run(game.id);
                game.status = 'completed';
                game.paused_at_ms = null;
                game.paused_by = null;
                return { revision: bumpRevision(game) };
            }

            if (game.status === 'lobby') {
                if (command === 'add_bot') {
                    requireOwner(identity);
                    const seatIndex = parseSeatIndex(body.seatIndex);
                    const level = body.level === undefined ? 'normal' : body.level;
                    if (typeof level !== 'string' || !bot.LEVELS.includes(level)) throw new OnlineError(400, '电脑难度无效');
                    const seats = getSeats(game.id);
                    if (seats.some(seat => seat.seat_index === seatIndex)) throw new OnlineError(409, '这个座位已经有人了');
                    const usedNames = new Set(seats.map(seat => seat.name));
                    const name = uniqueName(game.id, BOT_NAMES.find(item => !usedNames.has(item)) || '电脑');
                    db.prepare(`INSERT INTO guandan_players (game_id, seat_index, name, is_bot, bot_level) VALUES (?, ?, ?, 1, ?)`)
                        .run(game.id, seatIndex, name, level);
                    return { revision: bumpRevision(game) };
                }
                if (command === 'set_bot_level') {
                    requireOwner(identity);
                    const seatIndex = parseSeatIndex(body.seatIndex);
                    if (typeof body.level !== 'string' || !bot.LEVELS.includes(body.level)) throw new OnlineError(400, '电脑难度无效');
                    const changed = db.prepare(`UPDATE guandan_players SET bot_level = ? WHERE game_id = ? AND seat_index = ? AND is_bot = 1`).run(body.level, game.id, seatIndex);
                    if (!changed.changes) throw new OnlineError(404, '这个座位不是电脑');
                    return { revision: bumpRevision(game) };
                }
                if (command === 'remove_seat') {
                    requireOwner(identity);
                    const seatIndex = parseSeatIndex(body.seatIndex);
                    if (seatIndex === 0) throw new OnlineError(400, '创建者的座位不能移除');
                    const removed = db.prepare(`DELETE FROM guandan_players WHERE game_id = ? AND seat_index = ?`).run(game.id, seatIndex);
                    if (!removed.changes) throw new OnlineError(404, '这个座位是空的');
                    return { revision: bumpRevision(game) };
                }
                if (command === 'leave_seat') {
                    const seat = requireSeat(identity);
                    if (identity.isOwner || seat.seat_index === 0) throw new OnlineError(400, '创建者不能离开座位');
                    db.prepare(`DELETE FROM guandan_players WHERE id = ?`).run(seat.id);
                    return { revision: bumpRevision(game) };
                }
                if (command === 'start') {
                    requireOwner(identity);
                    const seats = getSeats(game.id);
                    if (seats.length !== SEAT_COUNT) throw new OnlineError(409, '四个座位都坐满才能开局，可以让电脑补位');
                    db.prepare(`UPDATE guandan_games SET status = 'playing', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(game.id);
                    game.status = 'playing';
                    startHand(game, null, now);
                    return { revision: bumpRevision(game) };
                }
                throw new OnlineError(409, '牌局还没开始');
            }

            // playing 阶段
            const seat = requireSeat(identity);
            const hand = getLatestHand(game.id);
            const state = JSON.parse(hand.state_json);
            const paused = game.paused_at_ms !== null && game.paused_at_ms !== undefined;

            if (command === 'pause') {
                if (Number(seat.is_bot)) throw new OnlineError(403, '电脑不能暂停');
                if (paused) throw new OnlineError(409, '牌局已经暂停');
                db.prepare(`UPDATE guandan_games SET paused_at_ms = ?, paused_by = ? WHERE id = ?`).run(now, seat.name, game.id);
                game.paused_at_ms = now;
                game.paused_by = seat.name;
                return { revision: bumpRevision(game) };
            }
            if (command === 'resume') {
                if (!paused) throw new OnlineError(409, '牌局没有暂停');
                const delta = Math.max(0, now - Number(game.paused_at_ms));
                db.prepare(`
                    UPDATE guandan_online_hands
                    SET turn_started_ms = turn_started_ms + ?,
                        turn_deadline_ms = CASE WHEN turn_deadline_ms IS NULL THEN NULL ELSE turn_deadline_ms + ? END,
                        finished_ms = CASE WHEN finished_ms IS NULL THEN NULL ELSE finished_ms + ? END
                    WHERE id = ?
                `).run(delta, delta, delta, hand.id);
                db.prepare(`UPDATE guandan_games SET paused_at_ms = NULL, paused_by = NULL WHERE id = ?`).run(game.id);
                game.paused_at_ms = null;
                game.paused_by = null;
                return { revision: bumpRevision(game) };
            }
            if (paused) throw new OnlineError(409, '牌局已暂停，继续后才能操作');

            if (command === 'set_auto') {
                if (typeof body.on !== 'boolean') throw new OnlineError(400, '托管开关必须是布尔值');
                const on = body.on;
                const wasAuto = Boolean(Number(seat.auto_play));
                if (on === wasAuto) {
                    return { revision: Number(game.revision) };
                }
                db.prepare(`UPDATE guandan_players SET auto_play = ? WHERE id = ?`).run(on ? 1 : 0, seat.id);
                const acting = engine.actingSeats(state);
                if (!on && acting.includes(seat.seat_index)) {
                    saveHand(hand, state, game, now);
                } else if (on) {
                    const seatsAfter = getSeats(game.id);
                    const hasWaitingHuman = acting.some(idx => {
                        const s = seatsAfter.find(item => item.seat_index === idx);
                        return s && !isAutomated(s);
                    });
                    if (hasWaitingHuman) {
                        db.prepare(`UPDATE guandan_online_hands SET turn_started_ms = MIN(turn_started_ms, ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(now, hand.id);
                    } else {
                        db.prepare(`UPDATE guandan_online_hands SET turn_started_ms = MIN(turn_started_ms, ?), turn_deadline_ms = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(now, hand.id);
                    }
                }
                return { revision: bumpRevision(game) };
            }

            if (command === 'ready') {
                if (state.phase !== 'finished') throw new OnlineError(409, '这一把还没结束');
                db.prepare(`UPDATE guandan_players SET ready = 1 WHERE id = ?`).run(seat.id);
                const revision = bumpRevision(game);
                tick(game, now);
                return { revision: Math.max(revision, Number(game.revision)) };
            }

            if (command === 'play' || command === 'pass' || command === 'tribute' || command === 'return') {
                if (Number(seat.auto_play)) {
                    db.prepare(`UPDATE guandan_players SET auto_play = 0 WHERE id = ?`).run(seat.id);
                }
                let action;
                if (command === 'play') {
                    action = body.chosenKey !== undefined
                        ? { action: 'play', cards: body.cards, chosenKey: body.chosenKey }
                        : { action: 'play', cards: body.cards };
                } else if (command === 'pass') action = { action: 'pass' };
                else if (command === 'tribute') action = { action: 'tribute', card: body.card };
                else action = { action: 'return', card: body.card };
                applyAndPersist(game, hand, state, seat.seat_index, action, { actor: 'human' }, now);
                return { revision: game.revision };
            }

            throw new OnlineError(400, '未知操作');
        })();
    }

    // 轮到本人出牌时的合法出法提示（不调用 bot.decide，避免污染电脑决策记录）
    function hintsFor(game, state, viewerSeat) {
        if (game.status !== 'playing' || !state || viewerSeat === null) return [];
        if (state.phase !== 'playing' || state.currentSeat !== viewerSeat) return [];
        const view = engine.buildSeatView(state, viewerSeat);
        const leadCombo = view.hand.lead && view.hand.lead.seat_index !== viewerSeat ? view.hand.lead.combo : null;
        return generatePlays(view.me.cards, state.level, leadCombo).slice(0, MAX_HINTS);
    }

    function buildPlayersView(game, seats, viewerSeat, now) {
        return seats.map(seat => ({
            seat_index: seat.seat_index,
            name: seat.name,
            is_bot: Boolean(Number(seat.is_bot)),
            bot_level: seat.bot_level,
            auto_play: Boolean(Number(seat.auto_play)),
            ready: Boolean(Number(seat.ready)),
            is_guest: !seat.user_id && !Number(seat.is_bot),
            is_owner: Number(seat.user_id) === Number(game.owner_id),
            is_me: viewerSeat === seat.seat_index,
            online: Number(seat.is_bot) ? true : now - Number(seat.last_seen_ms || 0) < ONLINE_WINDOW_MS,
        }));
    }

    function buildResponse(gameId, identityInput, now = Date.now()) {
        return db.transaction(() => {
            const game = getGame(gameId);
            if (!game) throw new OnlineError(404, '牌局不存在');
            tick(game, now);
            const identity = resolveIdentity(game, identityInput);
            if (identity.seat && now - Number(identity.seat.last_seen_ms || 0) > 5000) {
                db.prepare(`UPDATE guandan_players SET last_seen_ms = ? WHERE id = ?`).run(now, identity.seat.id);
                identity.seat.last_seen_ms = now;
            }
            const seats = getSeats(game.id);
            const hand = getLatestHand(game.id);
            const state = hand ? JSON.parse(hand.state_json) : null;
            const viewerSeat = identity.seat ? identity.seat.seat_index : null;
            const table = state ? engine.buildSeatView(state, viewerSeat) : null;
            const timing = readTiming();
            return {
                game: formatGameSummary(game),
                viewer: { kind: identity.kind, seat_index: viewerSeat, can_manage: identity.isOwner },
                logged_in: Boolean(identity.userId),
                players: buildPlayersView(game, seats, viewerSeat, now),
                table,
                hand: hand ? {
                    id: hand.id,
                    number: hand.hand_number,
                    turn_started_ms: Number(hand.turn_started_ms),
                    deadline_ms: hand.turn_deadline_ms === null ? null : Number(hand.turn_deadline_ms),
                    next_hand_at_ms: (hand.phase === 'finished' && game.status === 'playing')
                        ? Number(hand.finished_ms) + timing.resultDelayMs
                        : null,
                    abandoned: hand.phase === 'abandoned',
                } : null,
                hints: hintsFor(game, state, viewerSeat),
                records: getRecords(game.id),
                server_now_ms: now,
            };
        })();
    }

    function listGamesForUser(userId) {
        const rows = db.prepare(`
            SELECT DISTINCT g.*,
                (SELECT COUNT(*) FROM guandan_hand_records r WHERE r.game_id = g.id) AS hand_count
            FROM guandan_games g
            LEFT JOIN guandan_players p ON p.game_id = g.id AND p.user_id = ?
            WHERE g.owner_id = ? OR p.user_id = ?
            ORDER BY julianday(g.updated_at) DESC, g.id DESC
        `).all(userId, userId, userId);
        return rows.map(row => ({
            id: row.id,
            name: row.name,
            status: row.status,
            is_owner: Number(row.owner_id) === Number(userId),
            team_levels: JSON.parse(row.team_levels_json),
            winner_team: row.winner_team === null || row.winner_team === undefined ? null : Number(row.winner_team),
            hand_count: Number(row.hand_count || 0),
        }));
    }

    function getGameDetail(gameId, userId) {
        const game = getGame(gameId);
        if (!game) throw new OnlineError(404, '牌局不存在或无权限访问');
        const identity = resolveIdentity(game, { userId });
        if (!identity.isOwner && !identity.seat) throw new OnlineError(404, '牌局不存在或无权限访问');
        const seats = getSeats(game.id);
        return {
            game: {
                ...formatGameSummary(game),
                created_at: game.created_at,
                updated_at: game.updated_at,
                completed_at: game.completed_at,
            },
            players: buildPlayersView(game, seats, identity.seat ? identity.seat.seat_index : null, Date.now()),
            records: getRecords(game.id),
        };
    }

    return {
        buildResponse,
        createGame,
        executeCommand,
        getGame,
        getGameDetail,
        getInviteGame,
        join,
        listGamesForUser,
        resolveIdentity,
        tick,
    };
}

function registerGuandanOnlineRoutes(app, { db, requireLogin }) {
    const service = createOnlineService(db);
    const loggedIdentity = req => ({ userId: req.userId });
    const assertMember = (gameId, req) => {
        const game = service.getGame(gameId);
        if (!game) throw new OnlineError(404, '牌局不存在或无权限访问');
        const identity = service.resolveIdentity(game, loggedIdentity(req));
        if (!identity.isOwner && !identity.seat) throw new OnlineError(404, '牌局不存在或无权限访问');
        return game;
    };

    app.post('/guandan/online/games', requireLogin, (req, res) => {
        try {
            res.status(201).json(service.createGame({ userId: req.userId, nickname: req.currentUser.nickname }, req.body));
        } catch (error) { respondError(res, error); }
    });

    app.get('/guandan/games', requireLogin, (req, res) => {
        try {
            res.json(service.listGamesForUser(req.userId));
        } catch (error) { respondError(res, error); }
    });

    app.get('/guandan/games/:gameId', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            res.json(service.getGameDetail(gameId, req.userId));
        } catch (error) { respondError(res, error); }
    });

    app.get('/guandan/online/games/:gameId', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            assertMember(gameId, req);
            res.json(service.buildResponse(gameId, loggedIdentity(req)));
        } catch (error) { respondError(res, error); }
    });

    app.post('/guandan/online/games/:gameId/commands', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            assertMember(gameId, req);
            const result = service.executeCommand(gameId, loggedIdentity(req), req.body || {});
            res.json({ ...result, snapshot: service.buildResponse(gameId, loggedIdentity(req)) });
        } catch (error) { respondError(res, error); }
    });

    const publicIdentity = (req, participantToken) => {
        const user = optionalUser(db, req);
        return { user, identity: { userId: user?.userId || null, participantToken } };
    };

    const parseOptionalParticipantToken = (value) => {
        if (value === undefined || value === null || value === '') return null;
        if (typeof value !== 'string') throw new OnlineError(400, '参与者令牌无效');
        return value;
    };

    const resolvePublicGamePath = (game, user, identity) => {
        if (!user) return null;
        const resolved = service.resolveIdentity(game, identity);
        if (resolved.isOwner || resolved.seat) return `/games/guandan/online/${game.id}`;
        return '/games/guandan';
    };

    const buildPublicSnapshot = (game, user, identity) => ({
        ...service.buildResponse(game.id, identity),
        logged_in: Boolean(user),
        game_path: resolvePublicGamePath(game, user, identity),
    });

    app.get('/public/guandan/online/:inviteToken', (req, res) => {
        try {
            const game = service.getInviteGame(req.params.inviteToken);
            if (!game) throw new OnlineError(404, '邀请链接不存在或已失效');
            const token = typeof req.query.participantToken === 'string' && req.query.participantToken ? req.query.participantToken : null;
            const { user, identity } = publicIdentity(req, token);
            res.json(buildPublicSnapshot(game, user, identity));
        } catch (error) { respondError(res, error); }
    });

    app.post('/public/guandan/online/:inviteToken/join', (req, res) => {
        try {
            const game = service.getInviteGame(req.params.inviteToken);
            if (!game) throw new OnlineError(404, '邀请链接不存在或已失效');
            if (!isPlainObject(req.body)) throw new OnlineError(400, '请求参数无效');
            const token = parseOptionalParticipantToken(req.body.participantToken);
            const { user } = publicIdentity(req, token);
            const result = service.join(game, { user, participantToken: token, name: req.body.name, seatIndex: req.body.seatIndex });
            const identity = { userId: user?.userId || null, participantToken: result.participantToken || token };
            res.status(201).json({ ...result, snapshot: buildPublicSnapshot(game, user, identity) });
        } catch (error) { respondError(res, error); }
    });

    app.post('/public/guandan/online/:inviteToken/commands', (req, res) => {
        try {
            const game = service.getInviteGame(req.params.inviteToken);
            if (!game) throw new OnlineError(404, '邀请链接不存在或已失效');
            if (!isPlainObject(req.body)) throw new OnlineError(400, '请求参数无效');
            const token = parseOptionalParticipantToken(req.body.participantToken);
            const { user, identity } = publicIdentity(req, token);
            const result = service.executeCommand(game.id, identity, req.body);
            res.json({ ...result, snapshot: buildPublicSnapshot(game, user, identity) });
        } catch (error) { respondError(res, error); }
    });
}

module.exports = {
    OnlineError,
    createOnlineService,
    registerGuandanOnlineRoutes,
};
