// 线上斗地主 API：创建者登录端（按牌局 ID）与邀请端（按邀请令牌，游客或登录用户）。
// 所有状态变更走事务 + revision 乐观锁；电脑与超时在请求/轮询时惰性推进，不需要后台进程。
const crypto = require('crypto');
const { getAuthenticatedSession, hashToken } = require('./auth');
const bot = require('./dou-dizhu-bot');
const engine = require('./dou-dizhu-online');
const { VARIANTS, generatePlays } = require('./dou-dizhu-cards');
const { MULTIPLIER_RULES, SCORE_MODES, buildSummary, calculateRound, calculateScoreChanges, toSafeInteger } = require('./dou-dizhu');

const TURN_SECONDS = [15, 30, 60];
const BOT_NAMES = ['电脑甲', '电脑乙'];
const MAX_HINTS = 15;
const ONLINE_WINDOW_MS = 20000;

function adjustDeadline(currentDeadlineMs, oldSeconds, newSeconds, effectiveNow) {
    if (currentDeadlineMs === null || currentDeadlineMs === undefined) return null;
    const oldMs = Number(oldSeconds) * 1000;
    const newMs = Number(newSeconds) * 1000;
    const current = Number(currentDeadlineMs);
    if (newMs > oldMs) return current + (newMs - oldMs);
    if (newMs < oldMs) return Math.min(current, effectiveNow + newMs);
    return current;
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
        botDelayMs: read('DOU_DIZHU_BOT_DELAY_MS', 1200),
        resultDelayMs: read('DOU_DIZHU_RESULT_DELAY_MS', 8000),
    };
}

function parseId(value, label = '编号') {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) throw new OnlineError(400, `${label}无效`);
    return id;
}

function randomToken() {
    return crypto.randomBytes(24).toString('base64url');
}

function autoGameName() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date()).filter(item => item.type !== 'literal').map(item => [item.type, item.value]));
    return `线上斗地主 · ${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function normalizeName(value) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name || Array.from(name).length > 20) throw new OnlineError(400, '昵称不能为空且不能超过 20 个字符');
    return name;
}

function normalizeCreateInput(body) {
    const defaultBaseScore = toSafeInteger(body.defaultBaseScore ?? 1);
    if (!defaultBaseScore || defaultBaseScore < 1 || defaultBaseScore > 100) throw new OnlineError(400, '每分底分必须为 1-100 的整数');
    const scoreMode = body.scoreMode ?? 'zero_sum';
    if (!SCORE_MODES.has(scoreMode)) throw new OnlineError(400, '积分模式无效');
    const bombRule = body.bombRule ?? 'double';
    const springRule = body.springRule ?? 'double';
    if (!MULTIPLIER_RULES.has(bombRule) || !MULTIPLIER_RULES.has(springRule)) throw new OnlineError(400, '倍率规则无效');
    const variant = body.variant ?? 'classic';
    if (!VARIANTS.includes(variant)) throw new OnlineError(400, '玩法无效');
    const turnSeconds = Number(body.turnSeconds ?? 15);
    if (!TURN_SECONDS.includes(turnSeconds)) throw new OnlineError(400, '出牌时限只能是 15、30 或 60 秒');
    if (body.doublingEnabled !== undefined && typeof body.doublingEnabled !== 'boolean') throw new OnlineError(400, '加倍设置无效');
    if (body.allowGuests !== undefined && typeof body.allowGuests !== 'boolean') throw new OnlineError(400, '游客设置无效');
    const doublingEnabled = body.doublingEnabled === true;
    if (doublingEnabled && scoreMode !== 'zero_sum') throw new OnlineError(400, '加倍仅支持三人互补记分');
    return { defaultBaseScore, scoreMode, bombRule, springRule, variant, turnSeconds, doublingEnabled, allowGuests: body.allowGuests !== false };
}

function respondError(res, error) {
    if (error instanceof OnlineError || error instanceof engine.GameRuleError) {
        return res.status(error.status).json({ error: error.message, ...error.details });
    }
    console.error(error);
    return res.status(500).json({ error: '线上斗地主操作失败' });
}

function optionalUserId(db, req) {
    const session = getAuthenticatedSession(db, req);
    return session ? { userId: Number(session.user_id), nickname: session.nickname || session.username } : null;
}

function createOnlineService(db) {
    const timing = readTiming();

    const getGame = gameId => db.prepare(`SELECT * FROM dou_dizhu_games WHERE id = ? AND play_mode = 'online'`).get(gameId);
    const getSeats = gameId => db.prepare(`SELECT * FROM dou_dizhu_players WHERE game_id = ? ORDER BY seat_index`).all(gameId);
    const getLatestHand = gameId => db.prepare(`SELECT * FROM dou_dizhu_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(gameId);
    const getInviteGame = (token) => {
        if (typeof token !== 'string' || token.length < 16) return null;
        const invite = db.prepare(`SELECT game_id FROM dou_dizhu_online_invites WHERE token_hash = ? AND revoked_at IS NULL`).get(hashToken(token));
        return invite ? getGame(invite.game_id) : null;
    };

    const bumpRevision = (game) => {
        db.prepare(`UPDATE dou_dizhu_games SET revision = revision + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(game.id);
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

    function timingFor(state, seats, now) {
        const turnMs = Number(seats.game.online_turn_seconds || 15) * 1000;
        if (state.status === 'bidding' || state.status === 'playing') {
            const seat = seats.list[state.currentSeat];
            return { started: now, deadline: seat && !isAutomated(seat) ? now + turnMs : null, finished: null };
        }
        if (state.status === 'doubling') return { started: now, deadline: now + turnMs, finished: null };
        if (state.status === 'finished') return { started: now, deadline: null, finished: now };
        return { started: now, deadline: null, finished: null };
    }

    function saveHand(hand, state, game, now) {
        const seats = { game, list: getSeats(game.id) };
        // 加倍阶段三家同时选择，共用同一个截止时间，不因别人先选而顺延。
        const time = state.status === 'doubling' && hand.status === 'doubling'
            ? { started: Number(hand.turn_started_ms), deadline: hand.turn_deadline_ms, finished: null }
            : timingFor(state, seats, now);
        hand.status = state.status;
        hand.turn_started_ms = time.started;
        hand.turn_deadline_ms = time.deadline;
        db.prepare(`
            UPDATE dou_dizhu_online_hands
            SET status = ?, current_seat = ?, turn_started_ms = ?, turn_deadline_ms = ?, finished_ms = COALESCE(finished_ms, ?),
                state_json = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(state.status, state.currentSeat, time.started, time.deadline, time.finished, JSON.stringify(state), hand.id);
    }

    function startHand(game, firstBidder, now) {
        const previous = getLatestHand(game.id);
        const handNumber = (previous?.hand_number || 0) + 1;
        const state = engine.createHandState({
            variant: game.online_variant || 'classic',
            doublingEnabled: Boolean(Number(game.extra_multiplier_enabled)),
            firstBidder,
        });
        const seats = { game, list: getSeats(game.id) };
        const time = timingFor(state, seats, now);
        db.prepare(`UPDATE dou_dizhu_players SET ready = 0 WHERE game_id = ?`).run(game.id);
        db.prepare(`
            INSERT INTO dou_dizhu_online_hands (game_id, hand_number, status, current_seat, turn_started_ms, turn_deadline_ms, state_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(game.id, handNumber, state.status, state.currentSeat, time.started, time.deadline, JSON.stringify(state));
    }

    // 结束的一把写入与线下共用的逐把记录；倍率溢出时从多到少削减炸弹次数。
    function recordRound(game, hand, state) {
        const seats = getSeats(game.id);
        const input = engine.settlementInput(state);
        const players = seats.map(seat => ({ id: seat.id, seat_index: seat.seat_index, name: seat.name, initial_score: seat.initial_score }));
        const baseScore = input.bidValue * Number(game.default_base_score);
        const bombs = input.bombUnits.slice();
        const extras = Number(game.extra_multiplier_enabled) ? input.extraDoubles : [0, 0, 0];
        const valid = () => {
            const calculated = calculateRound({ baseScore, bombRule: game.bomb_rule, springRule: game.spring_rule, bombCounts: bombs, springType: input.springType });
            if (calculated.error) return false;
            return !calculateScoreChanges({
                players, landlordPlayerId: seats[input.landlordSeat].id, winnerCamp: input.winnerCamp,
                unitScore: calculated.unit_score, scoreMode: game.score_mode, extraDoubleCounts: extras,
            }).error;
        };
        while (!valid() && bombs.some(value => value > 0)) {
            const largest = bombs.indexOf(Math.max(...bombs));
            bombs[largest] -= 1;
        }
        const nextNumber = db.prepare(`SELECT COALESCE(MAX(round_number), 0) + 1 AS value FROM dou_dizhu_rounds WHERE game_id = ?`).get(game.id).value;
        const round = db.prepare(`
            INSERT INTO dou_dizhu_rounds (game_id, round_number, base_score, landlord_player_id, winner_camp, spring_type)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(game.id, nextNumber, baseScore, seats[input.landlordSeat].id, input.winnerCamp, input.springType);
        const insertBomb = db.prepare(`INSERT INTO dou_dizhu_round_bombs (round_id, player_id, bomb_count, extra_double_count) VALUES (?, ?, ?, ?)`);
        seats.forEach(seat => insertBomb.run(round.lastInsertRowid, seat.id, bombs[seat.seat_index], extras[seat.seat_index]));
        db.prepare(`UPDATE dou_dizhu_online_hands SET round_id = ? WHERE id = ?`).run(round.lastInsertRowid, hand.id);
    }

    // 对当前状态应用一个动作，并处理一把结束/重发。
    function applyAndPersist(game, hand, state, seatIndex, action, meta, now) {
        engine.applyAction(state, seatIndex, action, meta);
        saveHand(hand, state, game, now);
        if (state.status === 'finished') recordRound(game, hand, state);
        if (state.status === 'redeal') startHand(game, engine.nextSeat(state.firstBidder), now);
        bumpRevision(game);
    }

    // 电脑（或托管）为该座位做决定：输入只有 buildSeatView 的输出。
    function automatedMove(game, hand, state, seat, now, actor) {
        const view = engine.buildSeatView(state, seat.seat_index);
        let decision;
        try {
            // 电脑按自己的难度；真人托管（含超时转托管）用最简单的打法：有能出的最小牌就出，没有就不出
            decision = Number(seat.is_bot) ? bot.decide(view, seat.bot_level || 'normal') : bot.decideAutoPlay(view);
            const { reason, ...action } = decision;
            applyAndPersist(game, hand, state, seat.seat_index, action, { actor, reason }, now);
        } catch (error) {
            if (!(error instanceof engine.GameRuleError)) throw error;
            const fallback = engine.fallbackAction(state, seat.seat_index);
            applyAndPersist(game, hand, state, seat.seat_index, fallback, { actor, reason: '按最稳妥的方式出牌' }, now);
        }
    }

    // 惰性推进：电脑到点行动、真人超时转托管、一把结束后自动开下一把。
    function tick(game, now) {
        for (let step = 0; step < 8; step += 1) {
            if (game.status !== 'active' || game.online_status !== 'playing') return;
            if (game.online_paused_at_ms !== null && game.online_paused_at_ms !== undefined) return;
            const hand = getLatestHand(game.id);
            if (!hand) return;
            const state = JSON.parse(hand.state_json);
            const seats = getSeats(game.id);
            if (state.status === 'finished') {
                // 一把结束后不倒计时自动开下一把，由创建者手动选择“下一把”或“结束牌局”
                return;
            }
            if (state.status === 'redeal') {
                startHand(game, engine.nextSeat(state.firstBidder), now);
                bumpRevision(game);
                continue;
            }
            if (!['bidding', 'doubling', 'playing'].includes(state.status)) return;
            const pending = state.status === 'doubling'
                ? seats.filter(seat => state.doubles[seat.seat_index] === null)
                : [seats[state.currentSeat]];
            let acted = false;
            for (const seat of pending) {
                if (!seat) continue;
                if (isAutomated(seat)) {
                    if (now < Number(hand.turn_started_ms) + timing.botDelayMs) continue;
                    automatedMove(game, hand, state, seat, now, Number(seat.is_bot) ? 'bot' : 'auto');
                    acted = true;
                    break;
                }
                if (hand.turn_deadline_ms !== null && now >= Number(hand.turn_deadline_ms)) {
                    db.prepare(`UPDATE dou_dizhu_players SET auto_play = 1 WHERE id = ?`).run(seat.id);
                    state.history.push({ seq: state.history.length + 1, seat_index: seat.seat_index, action: 'timeout', actor: 'system', reason: '超时，进入托管' });
                    automatedMove(game, hand, state, { ...seat, auto_play: 1 }, now, 'auto');
                    acted = true;
                    break;
                }
            }
            if (!acted) return;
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
        const seatIndex = Number(value);
        if (![0, 1, 2].includes(seatIndex)) throw new OnlineError(400, '座位无效');
        return seatIndex;
    }

    function createGame(user, body) {
        const input = normalizeCreateInput(body || {});
        const token = randomToken();
        const gameId = db.transaction(() => {
            const created = db.prepare(`
                INSERT INTO dou_dizhu_games (
                    owner_id, name, default_base_score, score_mode, bomb_rule, spring_rule, extra_multiplier_enabled,
                    play_mode, online_variant, online_turn_seconds, online_allow_guests, online_status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'online', ?, ?, ?, 'lobby')
            `).run(
                user.userId, autoGameName(), input.defaultBaseScore, input.scoreMode, input.bombRule, input.springRule,
                input.doublingEnabled ? 1 : 0, input.variant, input.turnSeconds, input.allowGuests ? 1 : 0,
            );
            const id = Number(created.lastInsertRowid);
            db.prepare(`INSERT INTO dou_dizhu_players (game_id, seat_index, name, initial_score, user_id) VALUES (?, 0, ?, 0, ?)`)
                .run(id, normalizeName(Array.from(user.nickname || '我').slice(0, 20).join('')), user.userId);
            db.prepare(`INSERT INTO dou_dizhu_online_invites (game_id, token_hash) VALUES (?, ?)`).run(id, hashToken(token));
            return id;
        })();
        return { id: gameId, inviteToken: token };
    }

    function join(game, { user, participantToken, name, seatIndex }) {
        return db.transaction(() => {
            const fresh = getGame(game.id);
            const identity = resolveIdentity(fresh, { userId: user?.userId, participantToken });
            if (identity.seat) return { participantToken: identity.seat.participant_token_hash ? participantToken : null, seatIndex: identity.seat.seat_index };
            if (fresh.status !== 'active') throw new OnlineError(409, '牌局已经结束');
            if (fresh.online_status !== 'lobby') throw new OnlineError(409, '牌局已经开始，只能观战');
            if (!user && !Number(fresh.online_allow_guests)) throw new OnlineError(403, '创建者设置了仅登录用户可坐下，游客只能观战');
            const target = parseSeatIndex(seatIndex);
            if (getSeats(fresh.id).some(seat => seat.seat_index === target)) throw new OnlineError(409, '这个座位已经有人了');
            const displayName = uniqueName(fresh.id, normalizeName(user ? Array.from(user.nickname || '').slice(0, 20).join('') || '玩家' : name));
            let token = null;
            if (user) {
                db.prepare(`INSERT INTO dou_dizhu_players (game_id, seat_index, name, initial_score, user_id, last_seen_ms) VALUES (?, ?, ?, 0, ?, ?)`)
                    .run(fresh.id, target, displayName, user.userId, Date.now());
            } else {
                token = randomToken();
                db.prepare(`INSERT INTO dou_dizhu_players (game_id, seat_index, name, initial_score, participant_token_hash, last_seen_ms) VALUES (?, ?, ?, 0, ?, ?)`)
                    .run(fresh.id, target, displayName, hashToken(token), Date.now());
            }
            bumpRevision(fresh);
            return { participantToken: token, seatIndex: target };
        })();
    }

    // 托管开关、暂停/继续、下一把、结束牌局只表达意图，与当前局面无关，不做乐观锁比较
    // 地主投降也一样：电脑刚出过牌不影响投降的意图，能否投降由引擎按当前局面判断
    const INTENT_COMMANDS = new Set(['set_auto', 'pause', 'resume', 'ready', 'next_hand', 'end_game', 'surrender', 'update_settings']);

    function executeCommand(gameId, identityInput, body, now = Date.now()) {
        return db.transaction(() => {
            const game = getGame(gameId);
            if (!game) throw new OnlineError(404, '牌局不存在');
            // 惰性推进前的 revision：玩家看到的是推进前的局面，请求里顺带推进的电脑/超时动作不应让他的操作作废，
            // 否则电脑刚出完牌时点暂停、取消托管都会撞上 409。
            const baseRevision = Number(game.revision);
            tick(game, now);
            const identity = resolveIdentity(game, identityInput);
            const command = body?.command;
            const expected = Number(body?.expectedRevision);
            if (!Number.isSafeInteger(expected) || expected < 0) throw new OnlineError(400, '缺少有效的 revision');
            const stale = expected !== baseRevision && expected !== Number(game.revision);
            if (stale && !INTENT_COMMANDS.has(command)) throw new OnlineError(409, '牌局状态已更新，请刷新后重试', { revision: game.revision });
            if (game.status !== 'active') throw new OnlineError(409, '牌局已经结束');

            if (command === 'rotate_invite') {
                requireOwner(identity);
                const token = randomToken();
                db.prepare(`UPDATE dou_dizhu_online_invites SET revoked_at = CURRENT_TIMESTAMP WHERE game_id = ? AND revoked_at IS NULL`).run(game.id);
                db.prepare(`INSERT INTO dou_dizhu_online_invites (game_id, token_hash) VALUES (?, ?)`).run(game.id, hashToken(token));
                return { revision: bumpRevision(game), inviteToken: token };
            }
            if (command === 'update_settings') {
                requireOwner(identity);
                const turnSeconds = Number(body.turnSeconds ?? body.turn_seconds);
                if (!TURN_SECONDS.includes(turnSeconds)) throw new OnlineError(400, '出牌时限只能是 15、30 或 60 秒');
                const oldSeconds = Number(game.online_turn_seconds || 15);
                db.prepare(`UPDATE dou_dizhu_games SET online_turn_seconds = ? WHERE id = ?`).run(turnSeconds, game.id);
                game.online_turn_seconds = turnSeconds;
                const hand = getLatestHand(game.id);
                if (hand && hand.turn_deadline_ms !== null && hand.turn_deadline_ms !== undefined && !['finished', 'redeal', 'abandoned'].includes(hand.status)) {
                    const effectiveNow = game.online_paused_at_ms !== null && game.online_paused_at_ms !== undefined ? Number(game.online_paused_at_ms) : now;
                    const nextDeadline = adjustDeadline(hand.turn_deadline_ms, oldSeconds, turnSeconds, effectiveNow);
                    db.prepare(`UPDATE dou_dizhu_online_hands SET turn_deadline_ms = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(nextDeadline, hand.id);
                }
                return { revision: bumpRevision(game) };
            }
            if (command === 'end_game') {
                requireOwner(identity);
                const hand = getLatestHand(game.id);
                if (hand && !['finished', 'redeal', 'abandoned'].includes(hand.status)) {
                    const state = JSON.parse(hand.state_json);
                    state.status = 'abandoned';
                    state.currentSeat = null;
                    db.prepare(`
                        UPDATE dou_dizhu_online_hands
                        SET status = 'abandoned', current_seat = NULL, turn_deadline_ms = NULL, state_json = ?, updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                    `).run(JSON.stringify(state), hand.id);
                }
                db.prepare(`UPDATE dou_dizhu_games SET status = 'settled', settled_at = CURRENT_TIMESTAMP, online_paused_at_ms = NULL, online_paused_by = NULL WHERE id = ?`).run(game.id);
                return { revision: bumpRevision(game) };
            }

            if (game.online_status === 'lobby') {
                if (command === 'add_bot') {
                    requireOwner(identity);
                    const seatIndex = parseSeatIndex(body.seatIndex);
                    const level = body.level ?? 'normal';
                    if (!bot.LEVELS.includes(level)) throw new OnlineError(400, '电脑难度无效');
                    const seats = getSeats(game.id);
                    if (seats.some(seat => seat.seat_index === seatIndex)) throw new OnlineError(409, '这个座位已经有人了');
                    const botCount = seats.filter(seat => Number(seat.is_bot)).length;
                    const name = uniqueName(game.id, BOT_NAMES[botCount] || '电脑');
                    db.prepare(`INSERT INTO dou_dizhu_players (game_id, seat_index, name, initial_score, is_bot, bot_level) VALUES (?, ?, ?, 0, 1, ?)`)
                        .run(game.id, seatIndex, name, level);
                    return { revision: bumpRevision(game) };
                }
                if (command === 'set_bot_level') {
                    requireOwner(identity);
                    const seatIndex = parseSeatIndex(body.seatIndex);
                    if (!bot.LEVELS.includes(body.level)) throw new OnlineError(400, '电脑难度无效');
                    const changed = db.prepare(`UPDATE dou_dizhu_players SET bot_level = ? WHERE game_id = ? AND seat_index = ? AND is_bot = 1`).run(body.level, game.id, seatIndex);
                    if (!changed.changes) throw new OnlineError(404, '这个座位不是电脑');
                    return { revision: bumpRevision(game) };
                }
                if (command === 'remove_seat') {
                    requireOwner(identity);
                    const seatIndex = parseSeatIndex(body.seatIndex);
                    if (seatIndex === 0) throw new OnlineError(400, '创建者的座位不能移除');
                    const removed = db.prepare(`DELETE FROM dou_dizhu_players WHERE game_id = ? AND seat_index = ?`).run(game.id, seatIndex);
                    if (!removed.changes) throw new OnlineError(404, '这个座位是空的');
                    return { revision: bumpRevision(game) };
                }
                if (command === 'leave_seat') {
                    const seat = requireSeat(identity);
                    if (identity.isOwner || seat.seat_index === 0) throw new OnlineError(400, '创建者不能离开座位');
                    db.prepare(`DELETE FROM dou_dizhu_players WHERE id = ?`).run(seat.id);
                    return { revision: bumpRevision(game) };
                }
                if (command === 'start') {
                    requireOwner(identity);
                    const seats = getSeats(game.id);
                    if (seats.length !== 3) throw new OnlineError(409, '三个座位都坐满才能开局，可以让电脑补位');
                    db.prepare(`UPDATE dou_dizhu_games SET online_status = 'playing' WHERE id = ?`).run(game.id);
                    game.online_status = 'playing';
                    startHand(game, crypto.randomInt(3), now);
                    return { revision: bumpRevision(game) };
                }
                throw new OnlineError(409, '牌局还没开始');
            }

            const hand = getLatestHand(game.id);
            const state = JSON.parse(hand.state_json);
            const paused = game.online_paused_at_ms !== null;
            if (command === 'next_hand') {
                requireOwner(identity);
                if (paused) throw new OnlineError(409, '牌局已暂停，继续后才能操作');
                if (state.status !== 'finished') throw new OnlineError(409, '这一把还没结束');
                startHand(game, engine.nextSeat(state.firstBidder), now);
                return { revision: bumpRevision(game) };
            }

            const seat = requireSeat(identity);
            if (command === 'pause') {
                if (Number(seat.is_bot)) throw new OnlineError(403, '电脑不能暂停');
                if (paused) throw new OnlineError(409, '牌局已经暂停');
                db.prepare(`UPDATE dou_dizhu_games SET online_paused_at_ms = ?, online_paused_by = ? WHERE id = ?`).run(now, seat.name, game.id);
                return { revision: bumpRevision(game) };
            }
            if (command === 'resume') {
                if (!paused) throw new OnlineError(409, '牌局没有暂停');
                // 暂停期间不计时：把本把的出牌计时、截止时间和结果展示时间整体顺延
                const delta = Math.max(0, now - Number(game.online_paused_at_ms));
                db.prepare(`
                    UPDATE dou_dizhu_online_hands
                    SET turn_started_ms = turn_started_ms + ?,
                        turn_deadline_ms = CASE WHEN turn_deadline_ms IS NULL THEN NULL ELSE turn_deadline_ms + ? END,
                        finished_ms = CASE WHEN finished_ms IS NULL THEN NULL ELSE finished_ms + ? END
                    WHERE id = ?
                `).run(delta, delta, delta, hand.id);
                db.prepare(`UPDATE dou_dizhu_games SET online_paused_at_ms = NULL, online_paused_by = NULL WHERE id = ?`).run(game.id);
                game.online_paused_at_ms = null;
                return { revision: bumpRevision(game) };
            }
            if (paused) throw new OnlineError(409, '牌局已暂停，继续后才能操作');
            if (command === 'set_auto') {
                db.prepare(`UPDATE dou_dizhu_players SET auto_play = ? WHERE id = ?`).run(body.on ? 1 : 0, seat.id);
                if (!body.on && state.currentSeat === seat.seat_index) saveHand(hand, state, game, now);
                if (body.on) db.prepare(`UPDATE dou_dizhu_online_hands SET turn_started_ms = MIN(turn_started_ms, ?) WHERE id = ?`).run(now, hand.id);
                const revision = bumpRevision(game);
                // 开托管时如果正轮到自己且已经等过电脑思考时间，同一个请求里就让电脑代打，不用等下一次轮询
                if (body.on) tick(game, now);
                return { revision: Math.max(revision, Number(game.revision)) };
            }
            if (command === 'ready') {
                if (state.status !== 'finished') throw new OnlineError(409, '这一把还没结束');
                db.prepare(`UPDATE dou_dizhu_players SET ready = 1 WHERE id = ?`).run(seat.id);
                const revision = bumpRevision(game);
                tick(game, now);
                return { revision: Math.max(revision, Number(game.revision)) };
            }
            if (command === 'surrender') {
                if (Number(seat.is_bot)) throw new OnlineError(403, '电脑不能投降');
                applyAndPersist(game, hand, state, seat.seat_index, { action: 'surrender' }, { actor: 'human' }, now);
                return { revision: game.revision };
            }
            if (['bid', 'double', 'play', 'pass'].includes(command)) {
                if (Number(seat.auto_play)) db.prepare(`UPDATE dou_dizhu_players SET auto_play = 0 WHERE id = ?`).run(seat.id);
                const action = { action: command };
                if (command === 'bid' || command === 'double') action.value = body.value;
                if (command === 'play') { action.cards = body.cards; action.comboKey = body.comboKey || null; }
                applyAndPersist(game, hand, state, seat.seat_index, action, { actor: 'human' }, now);
                return { revision: game.revision };
            }
            throw new OnlineError(400, '未知操作');
        })();
    }

    function hintsFor(state, seatIndex) {
        if (state.status !== 'playing' || state.currentSeat !== seatIndex) return [];
        const lead = state.lead && state.lead.seat_index !== seatIndex ? state.lead.combo : null;
        const view = engine.buildSeatView(state, seatIndex);
        const plays = generatePlays(view.me.cards, state.wildRank, lead)
            .sort((a, b) => ((a.combo.bombTier || 0) - (b.combo.bombTier || 0)) || a.combo.mainRank - b.combo.mainRank || b.cards.length - a.cards.length);
        const suggestion = bot.decide(view, 'normal');
        const list = [];
        if (suggestion.action === 'play') list.push({ cards: suggestion.cards, key: suggestion.comboKey, label: plays.find(play => play.combo.key === suggestion.comboKey)?.combo.label || '建议' });
        plays.forEach(play => {
            if (list.length >= MAX_HINTS) return;
            if (list.some(item => item.key === play.combo.key && item.cards.join() === play.cards.join())) return;
            list.push({ cards: play.cards, key: play.combo.key, label: play.combo.label });
        });
        return list;
    }

    function buildResponse(gameId, identityInput, now = Date.now()) {
        return db.transaction(() => {
            const game = getGame(gameId);
            if (!game) throw new OnlineError(404, '牌局不存在');
            tick(game, now);
            const identity = resolveIdentity(game, identityInput);
            if (identity.seat && now - Number(identity.seat.last_seen_ms || 0) > 5000) {
                db.prepare(`UPDATE dou_dizhu_players SET last_seen_ms = ? WHERE id = ?`).run(now, identity.seat.id);
                identity.seat.last_seen_ms = now;
            }
            const seats = getSeats(game.id);
            const hand = getLatestHand(game.id);
            const state = hand ? JSON.parse(hand.state_json) : null;
            const viewerSeat = identity.seat ? identity.seat.seat_index : null;
            const table = state ? engine.buildSeatView(state, viewerSeat) : null;
            let summary = null;
            if (seats.length === 3 && game.online_status === 'playing') {
                const rounds = db.prepare(`SELECT * FROM dou_dizhu_rounds WHERE game_id = ? ORDER BY round_number`).all(game.id);
                const bombs = db.prepare(`
                    SELECT b.* FROM dou_dizhu_round_bombs b JOIN dou_dizhu_rounds r ON r.id = b.round_id WHERE r.game_id = ?
                `).all(game.id);
                const computed = buildSummary(seats, rounds.map(round => ({ ...round, bombs: bombs.filter(item => item.round_id === round.id) })), game);
                summary = {
                    players: computed.summary,
                    round_count: computed.overall.round_count,
                    last_round: computed.rounds.at(-1) || null,
                };
            }
            return {
                game: {
                    id: game.id,
                    name: game.name,
                    status: game.status,
                    online_status: game.online_status,
                    variant: game.online_variant,
                    turn_seconds: game.online_turn_seconds,
                    allow_guests: Boolean(Number(game.online_allow_guests)),
                    doubling_enabled: Boolean(Number(game.extra_multiplier_enabled)),
                    score_mode: game.score_mode,
                    bomb_rule: game.bomb_rule,
                    spring_rule: game.spring_rule,
                    default_base_score: game.default_base_score,
                    paused: game.online_paused_at_ms !== null,
                    paused_at_ms: game.online_paused_at_ms === null ? null : Number(game.online_paused_at_ms),
                    paused_by: game.online_paused_by || null,
                    revision: game.revision,
                },
                players: seats.map(seat => ({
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
                })),
                viewer: { kind: identity.kind, seat_index: viewerSeat, can_manage: identity.isOwner },
                hand: hand ? {
                    id: hand.id,
                    number: hand.hand_number,
                    turn_started_ms: Number(hand.turn_started_ms),
                    deadline_ms: hand.turn_deadline_ms === null ? null : Number(hand.turn_deadline_ms),
                    next_hand_at_ms: null,
                    abandoned: hand.status === 'abandoned',
                } : null,
                table,
                hints: state && viewerSeat !== null ? hintsFor(state, viewerSeat) : [],
                summary,
                server_now_ms: now,
            };
        })();
    }

    return { buildResponse, createGame, executeCommand, getGame, getInviteGame, join, resolveIdentity, tick };
}

function registerDouDizhuOnlineRoutes(app, { db, requireLogin }) {
    const service = createOnlineService(db);
    const loggedIdentity = req => ({ userId: req.userId });
    const assertMember = (gameId, req) => {
        const game = service.getGame(gameId);
        if (!game) throw new OnlineError(404, '牌局不存在或无权限访问');
        const identity = service.resolveIdentity(game, loggedIdentity(req));
        if (!identity.isOwner && !identity.seat) throw new OnlineError(404, '牌局不存在或无权限访问');
        return game;
    };

    app.post('/dou-dizhu/online/games', requireLogin, (req, res) => {
        try {
            res.status(201).json(service.createGame({ userId: req.userId, nickname: req.currentUser.nickname }, req.body));
        } catch (error) { respondError(res, error); }
    });

    app.get('/dou-dizhu/online/games/:gameId', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            assertMember(gameId, req);
            res.json(service.buildResponse(gameId, loggedIdentity(req)));
        } catch (error) { respondError(res, error); }
    });

    app.post('/dou-dizhu/online/games/:gameId/commands', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            assertMember(gameId, req);
            const result = service.executeCommand(gameId, loggedIdentity(req), req.body || {});
            res.json({ ...result, snapshot: service.buildResponse(gameId, loggedIdentity(req)) });
        } catch (error) { respondError(res, error); }
    });

    const publicIdentity = (req, participantToken) => {
        const user = optionalUserId(db, req);
        return { user, identity: { userId: user?.userId || null, participantToken } };
    };

    app.get('/public/dou-dizhu/:inviteToken', (req, res) => {
        try {
            const game = service.getInviteGame(req.params.inviteToken);
            if (!game) throw new OnlineError(404, '邀请链接不存在或已失效');
            const token = typeof req.query.participantToken === 'string' ? req.query.participantToken : null;
            const { user, identity } = publicIdentity(req, token);
            res.json({ ...service.buildResponse(game.id, identity), logged_in: Boolean(user), game_path: user ? `/games/dou-dizhu/${game.id}` : null });
        } catch (error) { respondError(res, error); }
    });

    app.post('/public/dou-dizhu/:inviteToken/join', (req, res) => {
        try {
            const game = service.getInviteGame(req.params.inviteToken);
            if (!game) throw new OnlineError(404, '邀请链接不存在或已失效');
            const token = req.body?.participantToken || null;
            const { user } = publicIdentity(req, token);
            const result = service.join(game, { user, participantToken: token, name: req.body?.name, seatIndex: req.body?.seatIndex });
            const identity = { userId: user?.userId || null, participantToken: result.participantToken || token };
            res.status(201).json({ ...result, snapshot: service.buildResponse(game.id, identity) });
        } catch (error) { respondError(res, error); }
    });

    app.post('/public/dou-dizhu/:inviteToken/commands', (req, res) => {
        try {
            const game = service.getInviteGame(req.params.inviteToken);
            if (!game) throw new OnlineError(404, '邀请链接不存在或已失效');
            const token = req.body?.participantToken || null;
            const { identity } = publicIdentity(req, token);
            const result = service.executeCommand(game.id, identity, req.body || {});
            res.json({ ...result, snapshot: service.buildResponse(game.id, identity) });
        } catch (error) { respondError(res, error); }
    });
}

module.exports = { createOnlineService, registerDouDizhuOnlineRoutes };
