// 线上德扑数据库层：开局发牌、行动落库、超时/电脑行动推进、手末处理和按观看者裁剪的快照。
// 完整引擎状态（含牌堆与全部底牌）只存在 texas_holdem_online_hands.state_json，
// 任何对外数据都只能来自 buildOnlineView → engine.buildSeatView。
const crypto = require('crypto');
const engine = require('./texas-holdem-engine');
const bot = require('./texas-holdem-bot');
const { getNextButtonSeat, resolveButtonSeat } = require('./texas-holdem');

const { BOT_LEVELS } = bot;

class TexasError extends Error {
    constructor(status, message, details = {}) {
        super(message);
        this.status = status;
        this.details = details;
    }
}

// 结果展示时长：摊牌要留够时间看清各家亮出的牌；无人跟注直接收池的手可以快一些
// 结果展示时长：倒计时只是提示，创建者可随时点「下一手」提前开始
const SHOWDOWN_DISPLAY_MS = 10000;
const UNCONTESTED_DISPLAY_MS = 10000;
const BOT_MIN_DELAY_MS = 1000;
const BOT_MAX_DELAY_MS = 2000;
const TIMEOUT_SIT_OUT_STREAK = 2;
const MAX_ADVANCE_STEPS = 40;
const TIMEOUT_OPTIONS = [15, 30, 60];
const BOT_LEVEL_LABELS = { easy: '简单', normal: '普通', hard: '困难' };

// 时钟、随机源和牌堆可在测试中替换
let clock = () => Date.now();
let randomInt = crypto.randomInt;
let deckFactory = variant => engine.shuffleDeck(engine.createDeck(variant));

function nowMs() {
    return clock();
}

function setTestHooks({ now, random, deck } = {}) {
    clock = now || (() => Date.now());
    randomInt = random || crypto.randomInt;
    deckFactory = deck || (variant => engine.shuffleDeck(engine.createDeck(variant)));
}

function isOnline(game) {
    return game?.play_mode === 'online';
}

function getGame(db, gameId) {
    return db.prepare(`SELECT * FROM texas_holdem_games WHERE id = ?`).get(gameId);
}

function getCurrentHand(db, gameId) {
    return db.prepare(`
        SELECT * FROM texas_holdem_hands
        WHERE game_id = ? AND status <> 'completed'
        ORDER BY id DESC LIMIT 1
    `).get(gameId);
}

function getOnlineRow(db, handId) {
    return db.prepare(`SELECT * FROM texas_holdem_online_hands WHERE hand_id = ?`).get(handId);
}

function loadState(row) {
    return JSON.parse(row.state_json);
}

function getSeats(db, gameId) {
    return db.prepare(`
        SELECT s.*, COALESCE(p.is_bot, 0) AS is_bot, p.bot_level
        FROM texas_holdem_seats s
        LEFT JOIN texas_holdem_participants p ON p.id = s.participant_id
        WHERE s.game_id = ?
        ORDER BY s.seat_index
    `).all(gameId);
}

function getSeat(db, seatId) {
    return db.prepare(`
        SELECT s.*, COALESCE(p.is_bot, 0) AS is_bot, p.bot_level
        FROM texas_holdem_seats s
        LEFT JOIN texas_holdem_participants p ON p.id = s.participant_id
        WHERE s.id = ?
    `).get(seatId);
}

function playableSeats(seats) {
    return seats.filter(seat => seat.status === 'seated' && !seat.leave_requested && Number(seat.current_stack) > 0);
}

// 输光、还在座位上等创建者决定补码或移走的电脑
function isBustedBot(seat) {
    return Boolean(seat.is_bot) && Boolean(seat.participant_id) && seat.status === 'left' && !seat.leave_requested && Number(seat.current_stack) === 0;
}

// 开一手的条件：输光的电脑已由创建者处理（补码或移走），至少两名可上桌玩家，且至少一名真人
function onlineStartBlocker(seats) {
    if (seats.some(isBustedBot)) return 'bot_decision';
    const playable = playableSeats(seats);
    if (playable.length < 2) return 'need_players';
    if (!playable.some(seat => !seat.is_bot)) return 'need_human';
    return null;
}

function bumpRevision(db, gameId, eventType, payload = {}, handId = null) {
    const game = getGame(db, gameId);
    const revision = Number(game.revision) + 1;
    db.prepare(`UPDATE texas_holdem_games SET revision = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(revision, gameId);
    db.prepare(`
        INSERT INTO texas_holdem_events (game_id, hand_id, revision, event_type, payload_json)
        VALUES (?, ?, ?, ?, ?)
    `).run(gameId, handId, revision, eventType, JSON.stringify(payload));
    return revision;
}

function actionDeadline(game, seat) {
    const now = nowMs();
    if (!seat) return null;
    if (seat.is_bot) return now + randomInt(BOT_MIN_DELAY_MS, BOT_MAX_DELAY_MS + 1);
    if (seat.leave_requested || seat.status === 'left') return now;
    return now + Number(game.action_timeout_seconds || 30) * 1000;
}

// 把引擎状态同步回通用表：座位筹码、逐街投入、弃牌、行动日志、手牌状态；统计与底池计算与线下共用
function persistState(db, game, handId, state) {
    const reached = state.street === 'complete' ? state.street_ended : state.street;
    const reachedIndex = engine.BETTING_STREETS.indexOf(reached);
    const updateStack = db.prepare(`UPDATE texas_holdem_seats SET current_stack = ? WHERE id = ?`);
    const updateFolded = db.prepare(`UPDATE texas_holdem_hand_players SET folded = ? WHERE hand_id = ? AND seat_id = ?`);
    db.prepare(`DELETE FROM texas_holdem_street_entries WHERE hand_id = ?`).run(handId);
    const insertEntry = db.prepare(`
        INSERT INTO texas_holdem_street_entries
            (hand_id, seat_id, street, forced_amount, contribution, folded, submitted, confirmed, is_forced_blind)
        VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?)
    `);
    state.players.forEach(player => {
        updateStack.run(player.stack, player.seat_id);
        updateFolded.run(player.folded ? 1 : 0, handId, player.seat_id);
        engine.BETTING_STREETS.slice(0, reachedIndex + 1).forEach(street => {
            const amount = Number(player.contrib[street] || 0);
            if (street !== 'preflop' && amount === 0 && player.folded) return;
            const forced = street === 'preflop' ? Math.min(player.forced, amount) : 0;
            insertEntry.run(handId, player.seat_id, street, forced, amount - forced, player.folded ? 1 : 0, forced > 0 ? 1 : 0);
        });
    });

    const lastSeq = db.prepare(`SELECT COALESCE(MAX(seq), 0) AS seq FROM texas_holdem_actions WHERE hand_id = ?`).get(handId).seq;
    const insertAction = db.prepare(`
        INSERT INTO texas_holdem_actions (game_id, hand_id, seq, street, seat_id, participant_id, action, amount, to_amount, auto_reason)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    state.actions.filter(action => action.seq > lastSeq).forEach(action => {
        // 短牌：行动表的 action 有 CHECK 约束（不含 ante/button_blind）。前注已作为强制投入记在逐街投入里，这里不落行；
        // 按钮盲记为 big_blind（同为庄家方向的强制下注）。完整行动日志（含 ante/button_blind）在 state_json 里。
        if (action.type === 'ante') return;
        const type = action.type === 'button_blind' ? 'big_blind' : action.type;
        const player = state.players.find(item => item.seat_id === action.seat_id);
        insertAction.run(game.id, handId, action.seq, action.street, action.seat_id, player?.participant_id || null, type, action.amount, action.to, action.auto || null);
    });

    const currentSeat = state.current_seat_id ? getSeat(db, state.current_seat_id) : null;
    db.prepare(`
        UPDATE texas_holdem_online_hands
        SET state_json = ?, current_seat_id = ?, action_deadline_ms = ?, updated_at = CURRENT_TIMESTAMP
        WHERE hand_id = ?
    `).run(JSON.stringify(state), state.current_seat_id, actionDeadline(game, currentSeat), handId);

    if (state.street === 'complete') {
        finishHand(db, game, handId, state);
    } else {
        db.prepare(`
            UPDATE texas_holdem_hands
            SET status = ?, current_street = ?, phase_revision = phase_revision + 1, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(state.street, state.street, handId);
    }
}

function releaseSeat(db, seat) {
    db.prepare(`
        UPDATE texas_holdem_participants
        SET status = 'spectator', current_stack = ?, total_buy_in = ?, last_seen_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(seat.current_stack, seat.total_buy_in, seat.participant_id);
    db.prepare(`
        UPDATE texas_holdem_seats
        SET participant_id = NULL, user_id = NULL, name = NULL, participant_token_hash = NULL,
            status = 'empty', current_stack = 0, total_buy_in = 0, leave_requested = 0, timeout_streak = 0, rebuy_requested_at = NULL,
            last_seen_at = NULL, joined_at = NULL, left_at = NULL
        WHERE id = ?
    `).run(seat.id);
    db.prepare(`DELETE FROM texas_holdem_rebuy_approvals WHERE seat_id = ?`).run(seat.id);
}

const NON_VOLUNTARY = new Set(['small_blind', 'big_blind', 'ante', 'button_blind', 'uncalled_return']);

// 手末：写 Take 结果、超时计数、站起留座、电脑补码/移除、等待者上桌、按钮轮转、排定下一手
function finishHand(db, game, handId, state) {
    const payouts = state.result?.payouts || {};
    const insertTake = db.prepare(`INSERT OR REPLACE INTO texas_holdem_take_results (hand_id, seat_id, amount, submitted, confirmed) VALUES (?, ?, ?, 1, 1)`);
    Object.entries(payouts).forEach(([seatId, amount]) => { if (amount > 0) insertTake.run(handId, Number(seatId), amount); });
    const allocations = (state.result?.pots || []).flatMap(pot => pot.winners.map(winner => ({ pot_index: pot.pot_index, player_id: winner.seat_id, amount: winner.amount })));
    const pots = (state.result?.pots || []).map(pot => ({ pot_index: pot.pot_index, amount: pot.amount, eligible_player_ids: pot.eligible_seat_ids }));
    db.prepare(`
        UPDATE texas_holdem_hands
        SET status = 'completed', current_street = ?, completed_at = CURRENT_TIMESTAMP, pot_snapshot_json = ?, take_allocations_json = ?,
            phase_revision = phase_revision + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(state.street_ended, JSON.stringify(pots), JSON.stringify(allocations), handId);
    db.prepare(`UPDATE texas_holdem_online_hands SET current_seat_id = NULL, action_deadline_ms = NULL WHERE hand_id = ?`).run(handId);

    state.players.forEach(player => {
        db.prepare(`UPDATE texas_holdem_hand_players SET ending_stack = ? WHERE hand_id = ? AND seat_id = ?`).run(player.stack, handId, player.seat_id);
        const seat = getSeat(db, player.seat_id);
        if (!seat || seat.participant_id !== player.participant_id) return;
        if (seat.is_bot) {
            // 创建者要求移走的电脑手末离座；输光的电脑留在座位上暂不上桌，由创建者选择「补码」或「移走」
            if (seat.leave_requested) releaseSeat(db, seat);
            else if (Number(seat.current_stack) === 0) {
                db.prepare(`UPDATE texas_holdem_seats SET status = 'left', left_at = CURRENT_TIMESTAMP WHERE id = ?`).run(seat.id);
            }
            return;
        }
        const voluntary = state.actions.some(action => action.seat_id === player.seat_id && !action.auto && !NON_VOLUNTARY.has(action.type));
        let streak = Number(seat.timeout_streak);
        if (player.timed_out) streak += 1;
        else if (voluntary) streak = 0;
        const sitOut = Boolean(seat.leave_requested) || streak >= TIMEOUT_SIT_OUT_STREAK || Number(seat.current_stack) === 0;
        db.prepare(`
            UPDATE texas_holdem_seats
            SET timeout_streak = ?, leave_requested = 0,
                status = CASE WHEN ? THEN 'left' ELSE status END,
                left_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE left_at END
            WHERE id = ?
        `).run(streak >= TIMEOUT_SIT_OUT_STREAK ? 0 : streak, sitOut ? 1 : 0, sitOut ? 1 : 0, seat.id);
    });

    db.prepare(`UPDATE texas_holdem_seats SET status = 'seated' WHERE game_id = ? AND status = 'waiting' AND leave_requested = 0`).run(game.id);
    const active = db.prepare(`SELECT * FROM texas_holdem_seats WHERE game_id = ? AND status = 'seated' ORDER BY seat_index`).all(game.id);
    const hand = db.prepare(`SELECT button_seat FROM texas_holdem_hands WHERE id = ?`).get(handId);
    const nextButton = getNextButtonSeat(active, hand.button_seat);
    // 一手结束后不再倒计时自动开下一手，由创建者手动选择“下一手”或“结束本场”
    db.prepare(`UPDATE texas_holdem_games SET button_seat = ?, online_next_hand_at = NULL WHERE id = ?`).run(nextButton, game.id);
}

function createOnlineHand(db, game) {
    const seats = getSeats(db, game.id);
    if (onlineStartBlocker(seats)) return null;
    const playable = playableSeats(seats);
    const buttonSeat = resolveButtonSeat(playable, game.button_seat);
    const handNumber = db.prepare(`SELECT COALESCE(MAX(hand_number), 0) + 1 AS next FROM texas_holdem_hands WHERE game_id = ?`).get(game.id).next;
    const handId = Number(db.prepare(`
        INSERT INTO texas_holdem_hands (game_id, hand_number, button_seat, status, current_street)
        VALUES (?, ?, ?, 'preflop', 'preflop')
    `).run(game.id, handNumber, buttonSeat).lastInsertRowid);
    const insertPlayer = db.prepare(`INSERT INTO texas_holdem_hand_players (hand_id, seat_id, participant_id, starting_stack) VALUES (?, ?, ?, ?)`);
    playable.forEach(seat => insertPlayer.run(handId, seat.id, seat.participant_id, seat.current_stack));
    const state = engine.startHand({
        players: playable.map(seat => ({ seat_id: seat.id, seat_index: seat.seat_index, stack: Number(seat.current_stack), participant_id: seat.participant_id })),
        buttonSeatIndex: buttonSeat,
        smallBlind: Number(game.small_blind),
        bigBlind: Number(game.big_blind),
        variant: game.game_variant || 'holdem',
        deck: deckFactory(game.game_variant || 'holdem'),
    });
    db.prepare(`INSERT INTO texas_holdem_online_hands (hand_id, state_json) VALUES (?, '{}')`).run(handId);
    db.prepare(`UPDATE texas_holdem_games SET button_seat = ?, online_next_hand_at = NULL WHERE id = ?`).run(buttonSeat, game.id);
    persistState(db, game, handId, state);
    return handId;
}

function startOnlineGame(db, game) {
    const blocker = onlineStartBlocker(getSeats(db, game.id));
    if (blocker === 'need_players') throw new TexasError(409, '至少需要两名玩家（可含电脑）入座才能开始');
    if (blocker === 'need_human') throw new TexasError(409, '每桌至少需要一名真人玩家');
    db.prepare(`UPDATE texas_holdem_games SET status = 'active', started_at = CURRENT_TIMESTAMP WHERE id = ?`).run(game.id);
    return createOnlineHand(db, getGame(db, game.id));
}

// 对手公开行动倾向：只来自公开行动日志，不含任何底牌
function getPublicTendencies(db, gameId) {
    const rows = db.prepare(`
        SELECT participant_id,
               COUNT(DISTINCT hand_id) AS hands,
               SUM(CASE WHEN action IN ('bet', 'raise', 'all_in') THEN 1 ELSE 0 END) AS aggressive,
               SUM(CASE WHEN action = 'call' THEN 1 ELSE 0 END) AS calls,
               SUM(CASE WHEN action = 'fold' THEN 1 ELSE 0 END) AS folds,
               SUM(CASE WHEN action = 'check' THEN 1 ELSE 0 END) AS checks
        FROM texas_holdem_actions
        WHERE game_id = ? AND participant_id IS NOT NULL AND auto_reason IS NULL
        GROUP BY participant_id
    `).all(gameId);
    return new Map(rows.map(row => [row.participant_id, {
        hands: Number(row.hands), aggressive: Number(row.aggressive), calls: Number(row.calls), folds: Number(row.folds), checks: Number(row.checks),
    }]));
}

function runBot(db, game, state, seat) {
    const view = engine.buildSeatView(state, seat.id);
    const tendencies = getPublicTendencies(db, game.id);
    const history = Object.fromEntries(state.players
        .filter(player => player.seat_id !== seat.id)
        .map(player => [player.seat_id, tendencies.get(player.participant_id) || { hands: 0, aggressive: 0, calls: 0, folds: 0, checks: 0 }]));
    let decision = null;
    try {
        // 电脑只拿到与真人客户端同一份按座位裁剪的视图 + 公开行动倾向
        decision = bot.decideBotAction({ view, level: seat.bot_level || 'normal', history, randomInt });
    } catch (error) {
        console.error('电脑玩家决策失败', error);
    }
    if (decision) {
        try {
            return engine.applyAction(state, seat.id, decision);
        } catch {
            // 策略给出非法动作时退回保守动作
        }
    }
    const legal = view.legal_actions;
    return engine.applyAction(state, seat.id, { type: legal.can_check ? 'check' : 'fold' });
}

// 在请求或轮询中推进到期事件：超时自动过牌/弃牌、电脑行动、开下一手。单独事务；有变化时 revision + 1
function advanceOnlineGame(db, gameId) {
    return db.transaction(() => {
        let game = getGame(db, gameId);
        if (!isOnline(game) || game.status !== 'active') return false;
        let changed = resolveRebuyRequests(db, game) > 0;
        // 暂停：倒计时冻结、电脑不行动、不开下一手
        if (game.online_paused_at != null) {
            if (changed) bumpRevision(db, gameId, 'online_advance');
            return changed;
        }
        for (let step = 0; step < MAX_ADVANCE_STEPS; step += 1) {
            // 每步重新取时间：暂离玩家在本轮推进中刚轮到时截止时间就是“现在”，必须当场代为行动，
            // 不能等下一次轮询，否则他会先收到一次轮到自己的快照（下注条闪现）
            const now = nowMs();
            const hand = getCurrentHand(db, gameId);
            if (hand) {
                const row = getOnlineRow(db, hand.id);
                if (!row || !row.current_seat_id || row.action_deadline_ms == null || Number(row.action_deadline_ms) > now) break;
                const state = loadState(row);
                const seat = getSeat(db, row.current_seat_id);
                let next;
                if (seat.is_bot) {
                    next = runBot(db, game, state, seat);
                } else {
                    const away = Boolean(seat.leave_requested) || seat.status === 'left';
                    next = engine.applyAutoAction(state, seat.id, away ? 'away' : 'timeout');
                    if (!away && Number(seat.timeout_streak) + 1 >= TIMEOUT_SIT_OUT_STREAK) {
                        // 连续第二手超时：本手剩余决策立即自动处理，手末站起留座
                        db.prepare(`UPDATE texas_holdem_seats SET leave_requested = 1 WHERE id = ?`).run(seat.id);
                    }
                }
                persistState(db, game, hand.id, next);
                changed = true;
                continue;
            }
            // 不再倒计时自动发下一手，等待创建者通过 deal_next_hand 决定进入下一手或结束牌局
            break;
        }
        if (changed) bumpRevision(db, gameId, 'online_advance');
        return changed;
    })();
}

// 玩家离座且正轮到他时，不再等满行动时限
function expediteIfCurrent(db, seatId) {
    db.prepare(`
        UPDATE texas_holdem_online_hands SET action_deadline_ms = ?
        WHERE current_seat_id = ? AND action_deadline_ms IS NOT NULL
    `).run(nowMs(), seatId);
}

// 取消暂离且正轮到他时，恢复完整行动时限（否则会按超时被代为行动）
function restoreDeadlineIfCurrent(db, game, seatId) {
    db.prepare(`
        UPDATE texas_holdem_online_hands SET action_deadline_ms = ?
        WHERE current_seat_id = ? AND action_deadline_ms IS NOT NULL
    `).run(nowMs() + Number(game.action_timeout_seconds || 30) * 1000, seatId);
}

function actOnline(db, game, actor, body) {
    if (game.online_paused_at != null) throw new TexasError(409, '牌局已暂停，等创建者继续');
    const hand = getCurrentHand(db, game.id);
    if (!hand) throw new TexasError(409, '当前没有进行中的牌');
    const row = getOnlineRow(db, hand.id);
    if (!row || !actor?.id || Number(row.current_seat_id) !== Number(actor.id)) throw new TexasError(409, '还没轮到你行动');
    const state = loadState(row);
    const player = state.players.find(item => item.seat_id === actor.id);
    if (!player || player.participant_id !== actor.participant_id) throw new TexasError(409, '还没轮到你行动');
    const amount = body.amount == null || body.amount === '' ? undefined : Number(body.amount);
    let next;
    try {
        next = engine.applyAction(state, actor.id, { type: body.action, amount });
    } catch (error) {
        if (error instanceof engine.EngineError) throw new TexasError(400, error.message);
        throw error;
    }
    persistState(db, game, hand.id, next);
    return hand.id;
}

function addBot(db, game, body) {
    const level = body.level ?? body.botLevel ?? 'normal';
    if (!BOT_LEVELS.includes(level)) throw new TexasError(400, '电脑难度无效');
    const seats = getSeats(db, game.id);
    if (!seats.some(seat => !seat.is_bot && seat.participant_id && ['seated', 'waiting'].includes(seat.status))) {
        throw new TexasError(409, '每桌至少需要一名真人在座，才能加入电脑');
    }
    const requested = body.seatIndex ?? body.seat_index;
    const target = requested == null
        ? seats.find(seat => seat.status === 'empty')
        : seats.find(seat => Number(seat.seat_index) === Number(requested));
    if (!target || target.status !== 'empty') throw new TexasError(409, '没有可用的空座位');
    const botCount = db.prepare(`SELECT COUNT(*) AS count FROM texas_holdem_participants WHERE game_id = ? AND is_bot = 1`).get(game.id).count;
    const name = `电脑${String.fromCharCode(65 + (botCount % 26))}·${BOT_LEVEL_LABELS[level]}`;
    const participantId = Number(db.prepare(`
        INSERT INTO texas_holdem_participants (game_id, name, status, current_stack, total_buy_in, is_bot, bot_level, last_seen_at)
        VALUES (?, ?, 'seated', ?, ?, 1, ?, CURRENT_TIMESTAMP)
    `).run(game.id, name, game.initial_stack, game.initial_stack, level).lastInsertRowid);
    const status = getCurrentHand(db, game.id) ? 'waiting' : 'seated';
    db.prepare(`
        UPDATE texas_holdem_seats
        SET participant_id = ?, user_id = NULL, name = ?, status = ?, current_stack = ?, total_buy_in = ?,
            leave_requested = 0, timeout_streak = 0, joined_at = CURRENT_TIMESTAMP, left_at = NULL, last_seen_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(participantId, name, status, game.initial_stack, game.initial_stack, target.id);
    return { seat_index: target.seat_index, level, name };
}

function removeBot(db, game, body) {
    const seatId = Number(body.seatId ?? body.seat_id);
    const seat = Number.isInteger(seatId) ? getSeat(db, seatId) : null;
    if (!seat || seat.game_id !== game.id || !seat.is_bot) throw new TexasError(400, '该座位不是电脑玩家');
    const hand = getCurrentHand(db, game.id);
    const inHand = hand && db.prepare(`SELECT id FROM texas_holdem_hand_players WHERE hand_id = ? AND seat_id = ?`).get(hand.id, seat.id);
    if (inHand) {
        // 只在两手之间生效：本手照常打完，手末离座
        db.prepare(`UPDATE texas_holdem_seats SET leave_requested = 1 WHERE id = ?`).run(seat.id);
        return { seat_index: seat.seat_index, deferred: true };
    }
    releaseSeat(db, seat);
    return { seat_index: seat.seat_index, deferred: false };
}

// 输光的电脑由创建者一人决定补码（真人补码才需要全桌同意）；补一份初始筹码，计入买入
function rebuyBot(db, game, body) {
    const seatId = Number(body.seatId ?? body.seat_id);
    const seat = Number.isInteger(seatId) ? getSeat(db, seatId) : null;
    if (!seat || seat.game_id !== game.id || !seat.is_bot || !seat.participant_id) throw new TexasError(400, '该座位不是电脑玩家');
    if (Number(seat.current_stack) > 0) throw new TexasError(409, '电脑还有筹码，输光后才能补码');
    applyRebuy(db, game, seat);
    return { seat_index: seat.seat_index, amount: Number(game.initial_stack) };
}

// ---- 补码：只有输光的真人能申请，其他在座真人全部同意后才入账 ----

// 有表决权的人：除申请人外、当前在座（含等下一手）的真人
function rebuyVoters(seats, requesterSeatId) {
    return seats.filter(seat => seat.id !== requesterSeatId && !seat.is_bot && seat.participant_id && ['seated', 'waiting'].includes(seat.status));
}

function applyRebuy(db, game, seat) {
    const hand = getCurrentHand(db, game.id);
    db.prepare(`
        UPDATE texas_holdem_seats
        SET current_stack = current_stack + ?, total_buy_in = total_buy_in + ?, status = ?, rebuy_requested_at = NULL,
            leave_requested = 0, timeout_streak = 0, left_at = NULL
        WHERE id = ?
    `).run(game.initial_stack, game.initial_stack, hand ? 'waiting' : 'seated', seat.id);
    db.prepare(`DELETE FROM texas_holdem_rebuy_approvals WHERE seat_id = ?`).run(seat.id);
}

function clearRebuyRequest(db, seatId) {
    db.prepare(`UPDATE texas_holdem_seats SET rebuy_requested_at = NULL WHERE id = ?`).run(seatId);
    db.prepare(`DELETE FROM texas_holdem_rebuy_approvals WHERE seat_id = ?`).run(seatId);
}

// 所有当前有表决权的人都同意了就入账（有人离座后表决人变少，也在这里结算）
function resolveRebuyRequests(db, game) {
    const seats = getSeats(db, game.id);
    let resolved = 0;
    seats.filter(seat => seat.rebuy_requested_at != null).forEach(seat => {
        if (!seat.participant_id || Number(seat.current_stack) > 0) {
            clearRebuyRequest(db, seat.id);
            return;
        }
        const approved = new Set(db.prepare(`SELECT voter_participant_id FROM texas_holdem_rebuy_approvals WHERE seat_id = ?`).all(seat.id).map(row => row.voter_participant_id));
        if (rebuyVoters(seats, seat.id).every(voter => approved.has(voter.participant_id))) {
            applyRebuy(db, game, seat);
            resolved += 1;
        }
    });
    return resolved;
}

function requestRebuy(db, game, actor) {
    if (!actor?.id) throw new TexasError(409, '需要先入座才能补码');
    const seat = getSeat(db, actor.id);
    if (seat.is_bot) throw new TexasError(400, '电脑不能补码');
    if (Number(seat.current_stack) > 0) throw new TexasError(409, '筹码输光后才能申请补码');
    if (seat.rebuy_requested_at != null) throw new TexasError(409, '已经在等大家同意补码');
    db.prepare(`UPDATE texas_holdem_seats SET rebuy_requested_at = ? WHERE id = ?`).run(nowMs(), seat.id);
    db.prepare(`DELETE FROM texas_holdem_rebuy_approvals WHERE seat_id = ?`).run(seat.id);
    const applied = resolveRebuyRequests(db, game) > 0;
    return { amount: Number(game.initial_stack), approved: applied };
}

function respondRebuy(db, game, actor, body) {
    const seatId = Number(body.seatId ?? body.seat_id);
    const target = Number.isInteger(seatId) ? getSeat(db, seatId) : null;
    if (!target || target.game_id !== game.id || target.rebuy_requested_at == null) throw new TexasError(409, '这条补码申请已经处理');
    const voters = rebuyVoters(getSeats(db, game.id), target.id);
    if (!actor?.participant_id || !voters.some(voter => voter.participant_id === actor.participant_id)) throw new TexasError(403, '只有在座的其他玩家可以表决补码');
    const approve = body.approve !== false && body.approve !== 'false';
    if (!approve) {
        clearRebuyRequest(db, target.id);
        return { seat_index: target.seat_index, approve: false, applied: false };
    }
    db.prepare(`INSERT OR IGNORE INTO texas_holdem_rebuy_approvals (seat_id, voter_participant_id) VALUES (?, ?)`).run(target.id, actor.participant_id);
    const applied = resolveRebuyRequests(db, game) > 0;
    return { seat_index: target.seat_index, approve: true, applied };
}

function cancelRebuy(db, actor) {
    if (!actor?.id) throw new TexasError(409, '没有待处理的补码申请');
    const seat = getSeat(db, actor.id);
    if (seat.rebuy_requested_at == null) throw new TexasError(409, '没有待处理的补码申请');
    clearRebuyRequest(db, seat.id);
    return {};
}

function listRebuyRequests(db, game, seats, viewerParticipantId) {
    return seats.filter(seat => seat.rebuy_requested_at != null && seat.participant_id).map(seat => {
        const approved = new Set(db.prepare(`SELECT voter_participant_id FROM texas_holdem_rebuy_approvals WHERE seat_id = ?`).all(seat.id).map(row => row.voter_participant_id));
        const voters = rebuyVoters(seats, seat.id);
        return {
            seat_id: seat.id,
            seat_index: seat.seat_index,
            amount: Number(game.initial_stack),
            requested_at_ms: Number(seat.rebuy_requested_at),
            voter_seat_ids: voters.map(voter => voter.id),
            approved_seat_ids: voters.filter(voter => approved.has(voter.participant_id)).map(voter => voter.id),
            viewer_can_vote: viewerParticipantId != null && voters.some(voter => voter.participant_id === Number(viewerParticipantId)) && !approved.has(Number(viewerParticipantId)),
        };
    });
}

// ---- 暂停：创建者随时暂停；倒计时与下一手时间整体顺延 ----
// 创建者在结果展示期间点「下一手」：不等倒计时，立即开下一手
function dealNextHandNow(db, game) {
    if (game.status !== 'active') throw new TexasError(409, '牌局进行中才能开下一手');
    if (game.online_paused_at != null) throw new TexasError(409, '牌局已暂停，先点继续');
    if (getCurrentHand(db, game.id)) throw new TexasError(409, '这一手还没打完');
    const blocker = onlineStartBlocker(getSeats(db, game.id));
    if (blocker === 'bot_decision') throw new TexasError(409, '先决定输光的电脑补码还是移走');
    if (blocker === 'need_human') throw new TexasError(409, '每桌至少需要一名真人在座');
    if (blocker) throw new TexasError(409, '至少需要两名有筹码的玩家');
    const handId = createOnlineHand(db, game);
    return { hand_id: handId };
}

function pauseGame(db, game) {
    if (game.status !== 'active') throw new TexasError(409, '牌局进行中才能暂停');
    if (game.online_paused_at != null) throw new TexasError(409, '牌局已经暂停');
    db.prepare(`UPDATE texas_holdem_games SET online_paused_at = ? WHERE id = ?`).run(nowMs(), game.id);
    return {};
}

function resumeGame(db, game) {
    if (game.online_paused_at == null) throw new TexasError(409, '牌局没有暂停');
    const delta = Math.max(0, nowMs() - Number(game.online_paused_at));
    const hand = getCurrentHand(db, game.id);
    if (hand) {
        db.prepare(`UPDATE texas_holdem_online_hands SET action_deadline_ms = action_deadline_ms + ? WHERE hand_id = ? AND action_deadline_ms IS NOT NULL`).run(delta, hand.id);
    }
    db.prepare(`
        UPDATE texas_holdem_games
        SET online_paused_at = NULL,
            online_next_hand_at = CASE WHEN online_next_hand_at IS NULL THEN NULL ELSE online_next_hand_at + ? END
        WHERE id = ?
    `).run(delta, game.id);
    return { paused_ms: delta };
}

function updateOnlineSettings(db, game, body) {
    const updates = {};
    if (body.guestCanSit !== undefined || body.guest_can_sit !== undefined) {
        updates.guest_can_sit = (body.guestCanSit ?? body.guest_can_sit) ? 1 : 0;
    }
    if (body.actionTimeoutSeconds !== undefined || body.action_timeout_seconds !== undefined) {
        const seconds = Number(body.actionTimeoutSeconds ?? body.action_timeout_seconds);
        if (!TIMEOUT_OPTIONS.includes(seconds)) throw new TexasError(400, '行动时限只能是 15、30 或 60 秒');
        updates.action_timeout_seconds = seconds;
    }
    if (Object.keys(updates).length === 0) throw new TexasError(400, '没有需要修改的设置');
    const oldSeconds = Number(game.action_timeout_seconds || 30);
    Object.entries(updates).forEach(([column, value]) => {
        db.prepare(`UPDATE texas_holdem_games SET ${column} = ? WHERE id = ?`).run(value, game.id);
        game[column] = value;
    });
    if (updates.action_timeout_seconds !== undefined && updates.action_timeout_seconds !== oldSeconds) {
        const hand = getCurrentHand(db, game.id);
        if (hand) {
            const row = getOnlineRow(db, hand.id);
            const seat = row?.current_seat_id ? getSeat(db, row.current_seat_id) : null;
            if (row && row.action_deadline_ms != null && seat && !seat.is_bot && !seat.leave_requested && seat.status === 'seated') {
                const effectiveNow = game.online_paused_at != null ? Number(game.online_paused_at) : nowMs();
                const oldMs = oldSeconds * 1000;
                const newMs = updates.action_timeout_seconds * 1000;
                const current = Number(row.action_deadline_ms);
                const nextDeadline = newMs > oldMs ? current + (newMs - oldMs) : Math.min(current, effectiveNow + newMs);
                db.prepare(`UPDATE texas_holdem_online_hands SET action_deadline_ms = ?, updated_at = CURRENT_TIMESTAMP WHERE hand_id = ?`).run(nextDeadline, hand.id);
            }
        }
    }
    return updates;
}

// 观看者只按参与者身份匹配（而非座位），避免换人坐进同一座位后看到上一位的底牌
function viewForParticipant(state, participantId, awaySeatIds = new Set()) {
    const me = participantId == null ? null : state.players.find(player => player.participant_id === Number(participantId));
    const view = engine.buildSeatView(state, me ? me.seat_id : null);
    // 暂离中由服务端代为过牌/弃牌，不给他可操作的下注选项
    if (me && awaySeatIds.has(me.seat_id)) view.legal_actions = null;
    return view;
}

function buildOnlineView(db, game, viewerParticipantId) {
    if (!isOnline(game)) return null;
    const seats = getSeats(db, game.id);
    const hand = getCurrentHand(db, game.id);
    let current = null;
    if (hand) {
        const row = getOnlineRow(db, hand.id);
        if (row) {
            current = {
                hand_id: hand.id,
                hand_number: hand.hand_number,
                action_deadline_ms: row.action_deadline_ms == null ? null : Number(row.action_deadline_ms),
                ...viewForParticipant(loadState(row), viewerParticipantId, new Set(seats.filter(seat => seat.leave_requested || seat.status === 'left').map(seat => seat.id))),
            };
        }
    }
    const lastRow = db.prepare(`
        SELECT h.id, h.hand_number, o.state_json
        FROM texas_holdem_hands h
        JOIN texas_holdem_online_hands o ON o.hand_id = h.id
        WHERE h.game_id = ? AND h.status = 'completed'
        ORDER BY h.id DESC LIMIT 1
    `).get(game.id);
    const last = lastRow ? { hand_id: lastRow.id, hand_number: lastRow.hand_number, ...viewForParticipant(loadState(lastRow), viewerParticipantId) } : null;
    if (last) last.legal_actions = null;
    return {
        play_mode: 'online',
        action_timeout_seconds: Number(game.action_timeout_seconds),
        guest_can_sit: Boolean(game.guest_can_sit),
        server_now_ms: nowMs(),
        next_hand_at_ms: null,
        result_display_ms: last?.result?.uncontested ? UNCONTESTED_DISPLAY_MS : SHOWDOWN_DISPLAY_MS,
        paused: game.online_paused_at != null,
        paused_at_ms: game.online_paused_at == null ? null : Number(game.online_paused_at),
        rebuy_requests: listRebuyRequests(db, game, seats, viewerParticipantId),
        waiting_reason: hand ? null : onlineStartBlocker(seats),
        bots: seats.filter(seat => seat.is_bot && seat.participant_id).map(seat => ({ seat_id: seat.id, seat_index: seat.seat_index, level: seat.bot_level, leave_requested: Boolean(seat.leave_requested) })),
        hand: current,
        last_hand: last,
    };
}

module.exports = {
    BOT_LEVELS,
    TIMEOUT_OPTIONS,
    TexasError,
    actOnline,
    addBot,
    advanceOnlineGame,
    buildOnlineView,
    expediteIfCurrent,
    restoreDeadlineIfCurrent,
    cancelRebuy,
    isOnline,
    dealNextHandNow,
    pauseGame,
    rebuyBot,
    removeBot,
    requestRebuy,
    respondRebuy,
    resumeGame,
    setTestHooks,
    startOnlineGame,
    updateOnlineSettings,
};
