const crypto = require('crypto');
const { getAuthenticatedSession, hashToken } = require('./auth');
const { MAX_NICKNAME_LENGTH, truncateNickname } = require('./user-system');
const {
    STREETS,
    allLivePlayersAllIn,
    buildPots,
    computeNetResults,
    getBlindAssignments,
    getPositionAssignments,
    getNextButtonSeat,
    resolveButtonSeat,
    validateTakeTotals,
} = require('./texas-holdem');
const online = require('./texas-holdem-online');
const { VARIANTS: GAME_VARIANTS } = require('./texas-holdem-engine');

const { TexasError } = online;

function parseId(value, label = '编号') {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) throw new TexasError(400, `${label}无效`);
    return id;
}

function parseAmount(value, label) {
    const amount = Number(value);
    if (!Number.isSafeInteger(amount) || amount < 0) throw new TexasError(400, `${label}必须为非负整数`);
    return amount;
}

function parseRevision(value) {
    const revision = Number(value);
    if (!Number.isSafeInteger(revision) || revision < 0) throw new TexasError(400, '缺少有效的 revision');
    return revision;
}

function randomToken() {
    return crypto.randomBytes(24).toString('base64url');
}

function parseJson(value, fallback) {
    try {
        return value ? JSON.parse(value) : fallback;
    } catch {
        return fallback;
    }
}

function getGame(db, gameId) {
    return db.prepare(`SELECT * FROM texas_holdem_games WHERE id = ?`).get(gameId);
}

function getOwnedGame(db, gameId, userId) {
    return db.prepare(`SELECT * FROM texas_holdem_games WHERE id = ? AND owner_id = ?`).get(gameId, userId);
}

function getInvite(db, token) {
    if (typeof token !== 'string' || token.length < 16) return null;
    return db.prepare(`
        SELECT i.*, g.status AS game_status
        FROM texas_holdem_invites i
        JOIN texas_holdem_games g ON g.id = i.game_id
        WHERE i.token_hash = ? AND i.revoked_at IS NULL
    `).get(hashToken(token));
}

function getCurrentHand(db, gameId) {
    return db.prepare(`
        SELECT * FROM texas_holdem_hands
        WHERE game_id = ? AND status <> 'completed'
        ORDER BY id DESC
        LIMIT 1
    `).get(gameId);
}

function getHandPlayers(db, handId) {
    return db.prepare(`
        SELECT hp.*, s.game_id, s.seat_index, s.name, s.status AS seat_status,
               s.current_stack, s.total_buy_in, s.leave_requested, s.user_id,
               s.participant_id
        FROM texas_holdem_hand_players hp
        JOIN texas_holdem_seats s ON s.id = hp.seat_id
        WHERE hp.hand_id = ?
        ORDER BY s.seat_index ASC
    `).all(handId);
}

function getEntries(db, handId) {
    return db.prepare(`
        SELECT e.*, s.seat_index, s.name, s.current_stack
        FROM texas_holdem_street_entries e
        JOIN texas_holdem_seats s ON s.id = e.seat_id
        WHERE e.hand_id = ?
        ORDER BY CASE e.street WHEN 'preflop' THEN 0 WHEN 'flop' THEN 1 WHEN 'turn' THEN 2 ELSE 3 END, s.seat_index
    `).all(handId);
}

function getContributionMap(entries) {
    const map = new Map();
    entries.forEach(entry => {
        map.set(entry.seat_id, (map.get(entry.seat_id) || 0) + Number(entry.forced_amount || 0) + Number(entry.contribution || 0));
    });
    return map;
}

function getLiveHandPlayers(handPlayers) {
    return handPlayers.filter(player => !player.folded && player.seat_status !== 'left');
}

function incrementGame(db, game, eventType, actor, payload = {}, handId = null) {
    const revision = Number(game.revision) + 1;
    db.prepare(`UPDATE texas_holdem_games SET revision = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(revision, game.id);
    db.prepare(`
        INSERT INTO texas_holdem_events (game_id, hand_id, revision, event_type, actor_user_id, actor_seat_id, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(game.id, handId, revision, eventType, actor?.user_id || null, actor?.id || null, JSON.stringify(payload));
    return revision;
}

function getActor(db, gameId, req, participantToken) {
    let participant = null;
    if (req.userId) participant = db.prepare(`SELECT * FROM texas_holdem_participants WHERE game_id = ? AND user_id = ?`).get(gameId, req.userId);
    if (!participant && typeof participantToken === 'string' && participantToken) {
        participant = db.prepare(`SELECT * FROM texas_holdem_participants WHERE game_id = ? AND participant_token_hash = ?`).get(gameId, hashToken(participantToken));
    }
    if (!participant) return null;
    const seat = db.prepare(`SELECT * FROM texas_holdem_seats WHERE game_id = ? AND participant_id = ?`).get(gameId, participant.id);
    return {
        ...participant,
        ...(seat || {}),
        participant_id: participant.id,
        id: seat?.id || null,
        seat_id: seat?.id || null,
        participant_status: participant.status,
        status: seat?.status || participant.status,
        name: participant.name,
        current_stack: seat?.current_stack ?? participant.current_stack,
        total_buy_in: seat?.total_buy_in ?? participant.total_buy_in,
        is_host: Number(participant.user_id) === Number(req.userId) && Number(participant.user_id) === Number((db.prepare(`SELECT owner_id FROM texas_holdem_games WHERE id = ?`).get(gameId) || {}).owner_id),
    };
}

function touchActor(db, actor) {
    if (!actor) return;
    db.prepare(`UPDATE texas_holdem_participants SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?`).run(actor.participant_id);
    if (actor.id) db.prepare(`UPDATE texas_holdem_seats SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?`).run(actor.id);
}

function assertExpectedRevision(game, body) {
    const expected = parseRevision(body.expectedRevision ?? body.expected_revision);
    if (expected !== Number(game.revision)) {
        throw new TexasError(409, '牌局状态已更新，请刷新后重试', { revision: game.revision });
    }
}

function insertStreetRows(db, hand, seats, currentStreet) {
    const insert = db.prepare(`
        INSERT INTO texas_holdem_street_entries
            (hand_id, seat_id, street, forced_amount, contribution, folded, submitted, confirmed, is_forced_blind)
        VALUES (?, ?, ?, ?, 0, 0, ?, 0, ?)
    `);
    seats.forEach(seat => insert.run(hand.id, seat.id, currentStreet, 0, Number(seat.current_stack) === 0 ? 1 : 0, 0));
}

function createHand(db, game) {
    const seats = db.prepare(`
        SELECT * FROM texas_holdem_seats
        WHERE game_id = ? AND status = 'seated' AND leave_requested = 0
        ORDER BY seat_index
    `).all(game.id);
    if (seats.length < 2) return null;

    const buttonSeat = resolveButtonSeat(seats, game.button_seat);
    const handNumber = db.prepare(`SELECT COALESCE(MAX(hand_number), 0) + 1 AS next FROM texas_holdem_hands WHERE game_id = ?`).get(game.id).next;
    const handResult = db.prepare(`
        INSERT INTO texas_holdem_hands (game_id, hand_number, button_seat, status, current_street)
        VALUES (?, ?, ?, 'preflop', 'preflop')
    `).run(game.id, handNumber, buttonSeat);
    const hand = { id: Number(handResult.lastInsertRowid), game_id: game.id, button_seat: buttonSeat };
    const insertPlayer = db.prepare(`
        INSERT INTO texas_holdem_hand_players (hand_id, seat_id, participant_id, starting_stack)
        VALUES (?, ?, ?, ?)
    `);
    seats.forEach(seat => insertPlayer.run(hand.id, seat.id, seat.participant_id, seat.current_stack));

    const blinds = getBlindAssignments(seats, buttonSeat);
    const insertEntry = db.prepare(`
        INSERT INTO texas_holdem_street_entries
            (hand_id, seat_id, street, forced_amount, contribution, submitted, confirmed, is_forced_blind)
        VALUES (?, ?, 'preflop', ?, 0, ?, 0, ?)
    `);
    seats.forEach(seat => {
        let blind = 0;
        if (blinds.smallBlind && seat.id === blinds.smallBlind.id) blind = Math.min(Number(seat.current_stack), Number(game.small_blind));
        if (blinds.bigBlind && seat.id === blinds.bigBlind.id) blind = Math.min(Number(seat.current_stack), Number(game.big_blind));
        const nextStack = Number(seat.current_stack) - blind;
        db.prepare(`UPDATE texas_holdem_seats SET current_stack = ? WHERE id = ?`).run(nextStack, seat.id);
        insertEntry.run(hand.id, seat.id, blind, nextStack === 0 ? 1 : 0, blind > 0 ? 1 : 0);
    });
    return hand;
}

function enterNextStreet(db, hand, street) {
    const seats = db.prepare(`
        SELECT s.*
        FROM texas_holdem_hand_players hp
        JOIN texas_holdem_seats s ON s.id = hp.seat_id
        WHERE hp.hand_id = ? AND hp.folded = 0 AND s.status = 'seated'
        ORDER BY s.seat_index
    `).all(hand.id);
    db.prepare(`UPDATE texas_holdem_hands SET status = ?, current_street = ?, phase_revision = phase_revision + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(street, street, hand.id);
    insertStreetRows(db, hand, seats, street);
    const live = getLiveHandPlayers(getHandPlayers(db, hand.id));
    if (allLivePlayersAllIn(live)) {
        db.prepare(`UPDATE texas_holdem_hands SET status = 'take_entry', phase_revision = phase_revision + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(hand.id);
    }
}

function getHandPots(db, handId) {
    const handPlayers = getHandPlayers(db, handId);
    const entries = getEntries(db, handId);
    const totals = getContributionMap(entries);
    return buildPots(handPlayers.map(player => ({
        id: player.seat_id,
        total_contribution: totals.get(player.seat_id) || 0,
        folded: Boolean(player.folded),
    })));
}

function ensureCurrentHand(db, game) {
    const hand = getCurrentHand(db, game.id);
    if (!hand) throw new TexasError(409, '当前没有进行中的牌');
    return hand;
}

function finalizeHand(db, game, hand, allocations, takeTotals) {
    const entries = getEntries(db, hand.id);
    const pots = getHandPots(db, hand.id);
    const handPlayers = getHandPlayers(db, hand.id);
    const takeMap = new Map(takeTotals.map(item => [Number(item.player_id ?? item.playerId), Number(item.amount)]));
    handPlayers.forEach(player => {
        const amount = takeMap.get(player.seat_id) || 0;
        if (amount > 0) db.prepare(`UPDATE texas_holdem_seats SET current_stack = current_stack + ? WHERE id = ?`).run(amount, player.seat_id);
        const ending = db.prepare(`SELECT current_stack FROM texas_holdem_seats WHERE id = ?`).get(player.seat_id).current_stack;
        db.prepare(`UPDATE texas_holdem_hand_players SET ending_stack = ? WHERE id = ?`).run(ending, player.id);
        if (player.leave_requested) {
            db.prepare(`UPDATE texas_holdem_seats SET status = 'left', left_at = CURRENT_TIMESTAMP WHERE id = ?`).run(player.seat_id);
        }
    });
    db.prepare(`
        UPDATE texas_holdem_hands
        SET status = 'completed', completed_at = CURRENT_TIMESTAMP, pot_snapshot_json = ?, take_allocations_json = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(JSON.stringify(pots), JSON.stringify(allocations), hand.id);

    db.prepare(`UPDATE texas_holdem_seats SET status = 'seated' WHERE game_id = ? AND status = 'waiting' AND leave_requested = 0`).run(game.id);
    const activeBeforeNext = db.prepare(`SELECT * FROM texas_holdem_seats WHERE game_id = ? AND status = 'seated' ORDER BY seat_index`).all(game.id);
    if (activeBeforeNext.length < 2) {
        db.prepare(`UPDATE texas_holdem_games SET status = 'settled', settled_at = CURRENT_TIMESTAMP WHERE id = ?`).run(game.id);
        return 'settled';
    }
    const nextButton = getNextButtonSeat(activeBeforeNext, hand.button_seat);
    db.prepare(`UPDATE texas_holdem_games SET button_seat = ? WHERE id = ?`).run(nextButton, game.id);
    db.prepare(`UPDATE texas_holdem_hands SET status = 'bankroll_decision', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(hand.id);
    db.prepare(`DELETE FROM texas_holdem_stack_adjustments WHERE hand_id = ?`).run(hand.id);
    const insertAdjustment = db.prepare(`
        INSERT INTO texas_holdem_stack_adjustments (hand_id, seat_id, proposed_stack, submitted, confirmed, applied)
        VALUES (?, ?, ?, 1, 0, 0)
    `);
    activeBeforeNext.forEach(seat => insertAdjustment.run(hand.id, seat.id, seat.current_stack));
    return 'bankroll_decision';
}

function completeBankrollDecision(db, game, hand) {
    db.prepare(`UPDATE texas_holdem_hands SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(hand.id);
    db.prepare(`UPDATE texas_holdem_seats SET status = 'seated' WHERE game_id = ? AND status = 'waiting' AND leave_requested = 0`).run(game.id);
    const active = db.prepare(`SELECT * FROM texas_holdem_seats WHERE game_id = ? AND status = 'seated' ORDER BY seat_index`).all(game.id);
    if (active.length < 2) {
        db.prepare(`UPDATE texas_holdem_games SET status = 'settled', settled_at = CURRENT_TIMESTAMP WHERE id = ?`).run(game.id);
        return 'settled';
    }
    const nextButton = getNextButtonSeat(active, hand.button_seat);
    db.prepare(`UPDATE texas_holdem_games SET button_seat = ? WHERE id = ?`).run(nextButton, game.id);
    return 'awaiting_next_hand';
}

function startGame(db, game) {
    const seated = db.prepare(`SELECT * FROM texas_holdem_seats WHERE game_id = ? AND status = 'seated' ORDER BY seat_index`).all(game.id);
    if (seated.length < 2) throw new TexasError(409, '至少需要两名玩家入座才能开始');
    if (!seated.some(seat => Number(seat.seat_index) === Number(game.button_seat))) {
        throw new TexasError(409, '第一手按钮位需要先有人入座');
    }
    db.prepare(`UPDATE texas_holdem_games SET status = 'active', started_at = CURRENT_TIMESTAMP WHERE id = ?`).run(game.id);
    createHand(db, game);
}

function getStats(db, game) {
    const participants = db.prepare(`
        SELECT p.*, s.id AS seat_id, s.status AS seat_status, s.current_stack AS seat_stack, s.total_buy_in AS seat_total_buy_in
        FROM texas_holdem_participants p
        LEFT JOIN texas_holdem_seats s ON s.participant_id = p.id
        WHERE p.game_id = ?
        ORDER BY p.id
    `).all(game.id);
    const contributionRows = db.prepare(`
        SELECT hp.participant_id, COALESCE(SUM(e.forced_amount + e.contribution), 0) AS total_contributed
        FROM texas_holdem_street_entries e
        JOIN texas_holdem_hands h ON h.id = e.hand_id
        JOIN texas_holdem_hand_players hp ON hp.hand_id = e.hand_id AND hp.seat_id = e.seat_id
        WHERE h.game_id = ? AND h.status = 'completed'
        GROUP BY hp.participant_id
    `).all(game.id);
    const takeRows = db.prepare(`
        SELECT hp.participant_id, COALESCE(SUM(t.amount), 0) AS total_taken
        FROM texas_holdem_take_results t
        JOIN texas_holdem_hands h ON h.id = t.hand_id
        JOIN texas_holdem_hand_players hp ON hp.hand_id = t.hand_id AND hp.seat_id = t.seat_id
        WHERE h.game_id = ? AND h.status = 'completed'
        GROUP BY hp.participant_id
    `).all(game.id);
    const handRows = db.prepare(`
        SELECT hp.participant_id, COUNT(*) AS hands_played,
               SUM(CASE WHEN t.amount > 0 THEN 1 ELSE 0 END) AS wins
        FROM texas_holdem_hand_players hp
        JOIN texas_holdem_hands h ON h.id = hp.hand_id
        LEFT JOIN texas_holdem_take_results t ON t.hand_id = hp.hand_id AND t.seat_id = hp.seat_id
        WHERE h.game_id = ? AND h.status = 'completed'
        GROUP BY hp.participant_id
    `).all(game.id);
    const loans = db.prepare(`
        SELECT borrower.participant_id AS borrower_id, lender.participant_id AS lender_id, l.amount
        FROM texas_holdem_loans l
        JOIN texas_holdem_hand_players borrower ON borrower.hand_id = l.hand_id AND borrower.seat_id = l.borrower_seat_id
        JOIN texas_holdem_hand_players lender ON lender.hand_id = l.hand_id AND lender.seat_id = l.lender_seat_id
        WHERE l.game_id = ? AND l.status = 'confirmed'
    `).all(game.id);
    const currentHand = getCurrentHand(db, game.id);
    const currentHandContributionMap = currentHand && currentHand.status !== 'bankroll_decision'
        ? getContributionMap(getEntries(db, currentHand.id))
        : new Map();
    const net = computeNetResults(participants.map(participant => ({
        id: participant.id,
        name: participant.name,
        final_stack: (participant.seat_stack ?? participant.current_stack)
            + (currentHandContributionMap.get(participant.seat_id) || 0),
        total_buy_in: participant.seat_total_buy_in ?? participant.total_buy_in,
    })), loans.map(loan => ({
        borrower_id: loan.borrower_id,
        lender_id: loan.lender_id,
        amount: loan.amount,
    })));
    const contributionMap = new Map(contributionRows.map(row => [row.participant_id, Number(row.total_contributed)]));
    const takeMap = new Map(takeRows.map(row => [row.participant_id, Number(row.total_taken)]));
    const handMap = new Map(handRows.map(row => [row.participant_id, row]));
    return net.map(item => ({
        ...item,
        status: participants.find(participant => participant.id === item.player_id)?.seat_status || 'spectator',
        is_bot: Boolean(participants.find(participant => participant.id === item.player_id)?.is_bot),
        total_contributed: contributionMap.get(item.player_id) || 0,
        total_taken: takeMap.get(item.player_id) || 0,
        hands_played: Number(handMap.get(item.player_id)?.hands_played || 0),
        wins: Number(handMap.get(item.player_id)?.wins || 0),
    }));
}

function getSnapshot(db, game, viewerParticipantId = null) {
    const seats = db.prepare(`
        SELECT s.id, s.game_id, s.seat_index, s.user_id, s.name, s.status, s.current_stack, s.total_buy_in, s.leave_requested,
               s.last_seen_at, s.joined_at, s.left_at, s.timeout_streak, s.rebuy_requested_at,
               COALESCE(p.is_bot, 0) AS is_bot, p.bot_level
        FROM texas_holdem_seats s
        LEFT JOIN texas_holdem_participants p ON p.id = s.participant_id
        WHERE s.game_id = ? ORDER BY s.seat_index
    `).all(game.id).map(seat => ({ ...seat, is_bot: Boolean(seat.is_bot) }));
    const hand = getCurrentHand(db, game.id);
    let currentHand = null;
    if (hand) {
        const handPlayers = getHandPlayers(db, hand.id);
        const positions = getPositionAssignments(handPlayers, hand.button_seat);
        const entries = getEntries(db, hand.id);
        const currentEntries = entries.filter(entry => entry.street === hand.current_street);
        const takeResults = db.prepare(`SELECT * FROM texas_holdem_take_results WHERE hand_id = ? ORDER BY seat_id`).all(hand.id);
        const stackAdjustments = db.prepare(`
            SELECT a.*, s.seat_index, s.name, s.status AS seat_status, s.current_stack
            FROM texas_holdem_stack_adjustments a
            JOIN texas_holdem_seats s ON s.id = a.seat_id
            WHERE a.hand_id = ?
            ORDER BY s.seat_index
        `).all(hand.id);
        const votes = db.prepare(`SELECT * FROM texas_holdem_bankroll_votes WHERE hand_id = ? ORDER BY seat_id`).all(hand.id);
        const loans = db.prepare(`SELECT * FROM texas_holdem_loans WHERE hand_id = ? AND status <> 'cancelled' ORDER BY id DESC`).all(hand.id);
        const loanConfirmations = db.prepare(`
            SELECT c.loan_id, c.seat_id, c.confirmed
            FROM texas_holdem_loan_confirmations c
            JOIN texas_holdem_loans l ON l.id = c.loan_id
            WHERE l.hand_id = ? AND l.status = 'pending'
            ORDER BY c.seat_id
        `).all(hand.id);
        const pots = getHandPots(db, hand.id);
        const entriesByStreet = Object.fromEntries(STREETS.map(street => [street, entries.filter(entry => entry.street === street).map(entry => ({
            seat_id: entry.seat_id,
            seat_index: entry.seat_index,
            name: entry.name,
            forced_amount: Number(entry.forced_amount),
            contribution: Number(entry.contribution),
            total_contribution: Number(entry.forced_amount) + Number(entry.contribution),
            folded: Boolean(entry.folded),
            submitted: Boolean(entry.submitted),
            confirmed: Boolean(entry.confirmed),
            decision: entry.decision || null,
        }))]));
        const contributionMap = getContributionMap(entries);
        currentHand = {
            id: hand.id,
            hand_number: hand.hand_number,
            button_seat: hand.button_seat,
            positions: {
                button_seat: positions.button?.seat_index ?? null,
                small_blind_seat: positions.smallBlind?.seat_index ?? null,
                big_blind_seat: positions.bigBlind?.seat_index ?? null,
                under_the_gun_seat: positions.underTheGun?.seat_index ?? null,
            },
            status: hand.status,
            current_street: hand.current_street,
            phase_revision: hand.phase_revision,
            pots,
            pot_total: pots.reduce((sum, pot) => sum + pot.amount, 0),
            streets: entriesByStreet,
            players: handPlayers.map(player => ({
                seat_id: player.seat_id,
                seat_index: player.seat_index,
                name: player.name,
                starting_stack: player.starting_stack,
                current_stack: seats.find(seat => seat.id === player.seat_id)?.current_stack || 0,
                total_contribution: contributionMap.get(player.seat_id) || 0,
                folded: Boolean(player.folded),
            })),
            current_entries: currentEntries.map(entry => ({
                seat_id: entry.seat_id,
                seat_index: entry.seat_index,
                name: entry.name,
                forced_amount: Number(entry.forced_amount),
                contribution: Number(entry.contribution),
                total_contribution: Number(entry.forced_amount) + Number(entry.contribution),
                folded: Boolean(entry.folded),
                submitted: Boolean(entry.submitted),
                confirmed: Boolean(entry.confirmed),
                decision: entry.decision || null,
                updated_at: entry.updated_at,
            })),
            take_results: takeResults.map(result => ({ ...result, amount: Number(result.amount), submitted: Boolean(result.submitted), confirmed: Boolean(result.confirmed) })),
            stack_adjustments: stackAdjustments.map(adjustment => ({
                seat_id: adjustment.seat_id,
                seat_index: adjustment.seat_index,
                name: adjustment.name,
                proposed_stack: Number(adjustment.proposed_stack),
                submitted: Boolean(adjustment.submitted),
                confirmed: Boolean(adjustment.confirmed),
                applied: Boolean(adjustment.applied),
                current_stack: Number(adjustment.current_stack),
            })),
            stack_adjustment_complete: stackAdjustments.length > 0 && stackAdjustments.every(adjustment => adjustment.submitted && adjustment.confirmed && adjustment.applied),
            bankroll_votes: votes.map(vote => ({ seat_id: vote.seat_id, choice: vote.choice })),
            loans: loans.map(loan => ({
                ...loan,
                amount: Number(loan.amount),
                borrower_confirmed: Boolean(loan.borrower_confirmed),
                lender_confirmed: Boolean(loan.lender_confirmed),
                confirmations: loanConfirmations.filter(confirmation => confirmation.loan_id === loan.id).map(confirmation => ({
                    seat_id: confirmation.seat_id,
                    confirmed: Boolean(confirmation.confirmed),
                })),
            })),
            saved_allocations: parseJson(hand.take_allocations_json, []),
        };
    }
    const publicGame = {
        id: game.id,
        owner_id: game.owner_id,
        name: game.name,
        seat_count: game.seat_count,
        initial_stack: game.initial_stack,
        small_blind: game.small_blind,
        big_blind: game.big_blind,
        status: game.status,
        button_seat: game.button_seat,
        revision: game.revision,
        play_mode: game.play_mode || 'offline',
        game_variant: game.game_variant || 'holdem',
        action_timeout_seconds: game.action_timeout_seconds,
        guest_can_sit: Boolean(game.guest_can_sit),
        created_at: game.created_at,
        updated_at: game.updated_at,
        started_at: game.started_at,
        settled_at: game.settled_at,
    };
    const spectators = db.prepare(`
        SELECT id, name FROM texas_holdem_participants
        WHERE game_id = ? AND status = 'spectator'
        ORDER BY id
    `).all(game.id);
    return {
        game: publicGame,
        seats,
        spectators,
        current_hand: currentHand,
        stats: getStats(db, game),
        online: online.buildOnlineView(db, game, viewerParticipantId),
    };
}

// 本街需要提交/确认的人：本街开始时仍在手中（有本街记录）且未离桌的玩家。
// 本街弃牌的玩家仍有本街记录，需要确认；之前街道已弃牌的玩家没有本街记录，不再参与。
function currentStreetParticipants(db, hand, entries) {
    return getHandPlayers(db, hand.id)
        .filter(player => player.seat_status !== 'left' && entries.some(entry => entry.seat_id === player.seat_id));
}

function allCurrentEntriesSubmitted(db, hand) {
    const entries = db.prepare(`SELECT * FROM texas_holdem_street_entries WHERE hand_id = ? AND street = ?`).all(hand.id, hand.current_street);
    const participants = currentStreetParticipants(db, hand, entries);
    return participants.length > 0 && participants.every(player => entries.find(entry => entry.seat_id === player.seat_id)?.submitted);
}

function allCurrentEntriesConfirmed(db, hand) {
    const entries = db.prepare(`SELECT * FROM texas_holdem_street_entries WHERE hand_id = ? AND street = ?`).all(hand.id, hand.current_street);
    const participants = currentStreetParticipants(db, hand, entries);
    return participants.length > 0 && participants.every(player => {
        const entry = entries.find(item => item.seat_id === player.seat_id);
        return entry?.submitted && entry.confirmed;
    });
}

function allStackAdjustmentsSubmitted(db, hand) {
    const adjustments = db.prepare(`SELECT * FROM texas_holdem_stack_adjustments WHERE hand_id = ?`).all(hand.id);
    return adjustments.length > 0 && adjustments.every(adjustment => adjustment.submitted);
}

function allStackAdjustmentsConfirmed(db, hand) {
    const adjustments = db.prepare(`SELECT * FROM texas_holdem_stack_adjustments WHERE hand_id = ?`).all(hand.id);
    return adjustments.length > 0 && adjustments.every(adjustment => adjustment.submitted && adjustment.confirmed);
}

function stackAdjustmentsComplete(db, hand) {
    const adjustments = db.prepare(`SELECT * FROM texas_holdem_stack_adjustments WHERE hand_id = ?`).all(hand.id);
    return adjustments.length > 0 && adjustments.every(adjustment => adjustment.submitted && adjustment.confirmed && adjustment.applied);
}

function applyStackAdjustments(db, hand) {
    const adjustments = db.prepare(`SELECT * FROM texas_holdem_stack_adjustments WHERE hand_id = ?`).all(hand.id);
    adjustments.forEach(adjustment => {
        db.prepare(`UPDATE texas_holdem_seats SET current_stack = ? WHERE id = ?`).run(adjustment.proposed_stack, adjustment.seat_id);
        db.prepare(`UPDATE texas_holdem_hand_players SET ending_stack = ? WHERE hand_id = ? AND seat_id = ?`).run(adjustment.proposed_stack, hand.id, adjustment.seat_id);
    });
    db.prepare(`UPDATE texas_holdem_stack_adjustments SET applied = 1, updated_at = CURRENT_TIMESTAMP WHERE hand_id = ?`).run(hand.id);
}

function allTakeSubmitted(db, hand) {
    const live = getLiveHandPlayers(getHandPlayers(db, hand.id));
    const results = db.prepare(`SELECT * FROM texas_holdem_take_results WHERE hand_id = ?`).all(hand.id);
    return live.every(player => results.find(result => result.seat_id === player.seat_id)?.submitted);
}

function allTakeConfirmed(db, hand) {
    const live = getLiveHandPlayers(getHandPlayers(db, hand.id));
    const results = db.prepare(`SELECT * FROM texas_holdem_take_results WHERE hand_id = ?`).all(hand.id);
    return live.every(player => results.find(result => result.seat_id === player.seat_id)?.confirmed);
}

function autoWinner(db, game, hand, eventPayload) {
    const live = getLiveHandPlayers(getHandPlayers(db, hand.id));
    if (live.length !== 1) return false;
    const pots = getHandPots(db, hand.id);
    const total = pots.reduce((sum, pot) => sum + pot.amount, 0);
    const take = [{ player_id: live[0].seat_id, amount: total }];
    db.prepare(`INSERT OR REPLACE INTO texas_holdem_take_results (hand_id, seat_id, amount, submitted, confirmed) VALUES (?, ?, ?, 1, 1)`).run(hand.id, live[0].seat_id, total);
    finalizeHand(db, game, hand, pots.flatMap(pot => [{ pot_index: pot.pot_index, player_id: live[0].seat_id, amount: pot.amount }]), take);
    eventPayload.auto_winner = live[0].seat_id;
    return true;
}

function endGame(db, game, hand) {
    if (hand) {
        if (hand.status === 'bankroll_decision') {
            db.prepare(`UPDATE texas_holdem_loans SET status = 'cancelled' WHERE hand_id = ? AND status = 'pending'`).run(hand.id);
            db.prepare(`UPDATE texas_holdem_hands SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(hand.id);
        } else {
            const handPlayers = getHandPlayers(db, hand.id);
            handPlayers.forEach(player => {
                db.prepare(`UPDATE texas_holdem_seats SET current_stack = ?, leave_requested = 0 WHERE id = ?`).run(player.starting_stack, player.seat_id);
            });
            db.prepare(`DELETE FROM texas_holdem_hands WHERE id = ?`).run(hand.id);
        }
    }
    db.prepare(`UPDATE texas_holdem_games SET status = 'settled', settled_at = CURRENT_TIMESTAMP WHERE id = ?`).run(game.id);
}

function releaseParticipantSeat(db, actor) {
    if (!actor?.id || !actor.participant_id) throw new TexasError(409, '当前没有可站起的座位');
    const seat = db.prepare(`SELECT * FROM texas_holdem_seats WHERE id = ?`).get(actor.id);
    if (!seat) throw new TexasError(409, '座位不存在');
    db.prepare(`
        UPDATE texas_holdem_participants
        SET status = 'spectator', current_stack = ?, total_buy_in = ?, last_seen_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(seat.current_stack, seat.total_buy_in, actor.participant_id);
    db.prepare(`
        UPDATE texas_holdem_seats
        SET participant_id = NULL, user_id = NULL, name = NULL, participant_token_hash = NULL,
            status = 'empty', current_stack = 0, total_buy_in = 0, leave_requested = 0,
            last_seen_at = NULL, joined_at = NULL, left_at = NULL
        WHERE id = ?
    `).run(seat.id);
    return seat;
}

function occupyParticipantSeat(db, participant, target, status) {
    if (!target || target.status !== 'empty') throw new TexasError(409, '该座位已被占用');
    db.prepare(`
        UPDATE texas_holdem_participants
        SET status = 'seated', current_stack = ?, total_buy_in = ?, last_seen_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(participant.current_stack, participant.total_buy_in, participant.participant_id || participant.id);
    db.prepare(`
        UPDATE texas_holdem_seats
        SET participant_id = ?, user_id = ?, name = ?, status = ?, current_stack = ?, total_buy_in = ?,
            leave_requested = 0, last_seen_at = CURRENT_TIMESTAMP, joined_at = COALESCE(joined_at, CURRENT_TIMESTAMP), left_at = NULL
        WHERE id = ?
    `).run(
        participant.participant_id || participant.id,
        participant.user_id || null,
        participant.name,
        status,
        participant.current_stack,
        participant.total_buy_in,
        target.id,
    );
}

const OFFLINE_ONLY_COMMANDS = new Set([
    'start_next_hand', 'submit_street', 'confirm_street', 'street_decision', 'back_to_street_decision',
    'submit_take', 'confirm_take', 'submit_stack_adjustment', 'confirm_stack_adjustment', 'bankroll_vote',
    'propose_loan', 'confirm_loan',
]);
const ONLINE_ONLY_COMMANDS = new Set(['act', 'add_bot', 'remove_bot', 'rebuy_bot', 'deal_next_hand', 'request_rebuy', 'respond_rebuy', 'cancel_rebuy', 'pause_game', 'resume_game', 'update_online_settings']);

function executeCommand(db, gameId, req, body, publicToken) {
    return db.transaction(() => {
        const game = getGame(db, gameId);
        if (!game) throw new TexasError(404, '牌局不存在');
        assertExpectedRevision(game, body);
        const actor = getActor(db, gameId, req, publicToken || body.participantToken || body.participant_token);
        const command = body.command;
        const isOnline = online.isOnline(game);
        if (isOnline && OFFLINE_ONLY_COMMANDS.has(command)) throw new TexasError(409, '线上对局自动推进，不需要此操作');
        if (!isOnline && ONLINE_ONLY_COMMANDS.has(command)) throw new TexasError(409, '线下记分牌桌不支持此操作');
        const hostCommands = new Set(['start_game', 'start_next_hand', 'end_game', 'rotate_invite', 'kick_player', 'back_to_street_decision', 'add_bot', 'remove_bot', 'rebuy_bot', 'deal_next_hand', 'update_online_settings', 'pause_game', 'resume_game']);
        if (hostCommands.has(command) && (!actor || !actor.is_host)) throw new TexasError(403, '只有创建者可以执行此操作');
        if (!actor && !hostCommands.has(command)) throw new TexasError(401, '需要有效的玩家令牌');
        if (actor) touchActor(db, actor);
        let hand = getCurrentHand(db, game.id);
        const payload = {};

        if (command === 'heartbeat') {
            return { revision: game.revision };
        }
        if (command === 'start_game') {
            if (game.status !== 'waiting') throw new TexasError(409, '牌局已经开始或结束');
            if (isOnline) online.startOnlineGame(db, game);
            else startGame(db, game);
            hand = getCurrentHand(db, game.id);
            payload.action = command;
        } else if (command === 'act') {
            if (game.status !== 'active') throw new TexasError(409, '牌局尚未开始或已经结束');
            const handId = online.actOnline(db, game, actor, body);
            hand = { id: handId };
            payload.action = body.action;
            payload.amount = body.amount ?? null;
        } else if (command === 'add_bot') {
            if (game.status === 'settled') throw new TexasError(409, '牌局已经结束');
            Object.assign(payload, online.addBot(db, game, body), { action: command });
        } else if (command === 'remove_bot') {
            if (game.status === 'settled') throw new TexasError(409, '牌局已经结束');
            Object.assign(payload, online.removeBot(db, game, body), { action: command });
        } else if (command === 'deal_next_hand') {
            Object.assign(payload, online.dealNextHandNow(db, game), { action: command });
        } else if (command === 'rebuy_bot') {
            if (game.status === 'settled') throw new TexasError(409, '牌局已经结束');
            Object.assign(payload, online.rebuyBot(db, game, body), { action: command });
        } else if (command === 'request_rebuy' || command === 'respond_rebuy' || command === 'cancel_rebuy') {
            if (game.status === 'settled') throw new TexasError(409, '牌局已经结束');
            const result = command === 'request_rebuy' ? online.requestRebuy(db, game, actor)
                : command === 'respond_rebuy' ? online.respondRebuy(db, game, actor, body)
                    : online.cancelRebuy(db, actor);
            Object.assign(payload, result, { action: command });
        } else if (command === 'pause_game' || command === 'resume_game') {
            Object.assign(payload, command === 'pause_game' ? online.pauseGame(db, game) : online.resumeGame(db, game), { action: command });
        } else if (command === 'update_online_settings') {
            if (game.status === 'settled') throw new TexasError(409, '牌局已经结束');
            Object.assign(payload, online.updateOnlineSettings(db, game, body), { action: command });
        } else if (command === 'start_next_hand') {
            if (game.status !== 'active') throw new TexasError(409, '牌局当前不能继续');
            if (hand) {
                if (hand.status !== 'bankroll_decision') throw new TexasError(409, '当前手牌尚未完成');
                if (!stackAdjustmentsComplete(db, hand)) throw new TexasError(409, '手末筹码调整尚未完成全员确认');
                const pendingLoan = db.prepare(`SELECT id FROM texas_holdem_loans WHERE hand_id = ? AND status = 'pending' LIMIT 1`).get(hand.id);
                if (pendingLoan) throw new TexasError(409, '待确认借贷尚未完成');
                const activeAfterHand = db.prepare(`SELECT * FROM texas_holdem_seats WHERE game_id = ? AND status = 'seated' ORDER BY seat_index`).all(game.id);
                if (activeAfterHand.some(seat => Number(seat.current_stack) === 0)) throw new TexasError(409, '筹码归零需要先完成补码决策');
                completeBankrollDecision(db, game, hand);
                hand = null;
            }
            const active = db.prepare(`SELECT * FROM texas_holdem_seats WHERE game_id = ? AND status = 'seated' ORDER BY seat_index`).all(game.id);
            if (active.length < 2) throw new TexasError(409, '至少需要两名玩家才能继续牌局');
            if (!createHand(db, getGame(db, game.id))) throw new TexasError(409, '无法创建下一手牌');
            payload.action = command;
        } else if (command === 'end_game') {
            if (game.status !== 'active') throw new TexasError(409, '牌局当前不能结束');
            endGame(db, game, hand);
            db.prepare(`UPDATE texas_holdem_games SET online_next_hand_at = NULL, online_paused_at = NULL WHERE id = ?`).run(game.id);
            db.prepare(`UPDATE texas_holdem_seats SET rebuy_requested_at = NULL WHERE game_id = ?`).run(game.id);
            db.prepare(`DELETE FROM texas_holdem_rebuy_approvals WHERE seat_id IN (SELECT id FROM texas_holdem_seats WHERE game_id = ?)`).run(game.id);
            hand = null;
            payload.action = command;
        } else if (command === 'rotate_invite') {
            const token = randomToken();
            db.prepare(`UPDATE texas_holdem_invites SET token_hash = ?, created_at = CURRENT_TIMESTAMP WHERE game_id = ?`).run(hashToken(token), game.id);
            payload.action = command;
            const revision = incrementGame(db, game, command, actor, payload, hand?.id);
            return { revision, inviteToken: token };
        } else if (command === 'sit_down' || command === 'change_seat') {
            if (game.status === 'settled') throw new TexasError(409, '牌局已经结束');
            if (!actor || actor.status !== 'spectator') throw new TexasError(409, '当前身份已经在桌上');
            if (isOnline && !game.guest_can_sit && !actor.user_id) throw new TexasError(403, '本桌仅允许登录用户坐下，游客可以观战');
            const targetSeatIndex = Number(body.seatIndex ?? body.seat_index);
            if (!Number.isInteger(targetSeatIndex) || targetSeatIndex < 0 || targetSeatIndex >= Number(game.seat_count)) {
                throw new TexasError(400, '目标座位无效');
            }
            const target = db.prepare(`SELECT * FROM texas_holdem_seats WHERE game_id = ? AND seat_index = ?`).get(game.id, targetSeatIndex);
            const seatStatus = game.status === 'active' && hand ? 'waiting' : 'seated';
            const firstBuyIn = Number(actor.total_buy_in) === 0 ? game.initial_stack : actor.total_buy_in;
            occupyParticipantSeat(db, { ...actor, current_stack: Number(actor.total_buy_in) === 0 ? game.initial_stack : actor.current_stack, total_buy_in: firstBuyIn }, target, seatStatus);
            payload.action = command;
            payload.from_seat = actor.seat_index ?? null;
            payload.to_seat = targetSeatIndex;
        } else if (command === 'stand_up') {
            if (game.status === 'settled') throw new TexasError(409, '牌局已经结束');
            if (!actor || !actor.id) throw new TexasError(409, '当前已经是观战状态');
            const handPlayer = hand && db.prepare(`SELECT id FROM texas_holdem_hand_players WHERE hand_id = ? AND seat_id = ?`).get(hand.id, actor.id);
            if (hand && handPlayer && hand.status !== 'completed') throw new TexasError(409, '当前手及补码决策完成后才能站起');
            const seat = releaseParticipantSeat(db, actor);
            payload.action = command;
            payload.seat_index = seat.seat_index;
        } else if (command === 'kick_player') {
            if (game.status === 'settled') throw new TexasError(409, '牌局已经结束');
            if (!actor?.is_host) throw new TexasError(403, '只有创建者可以踢出玩家');
            const targetSeatId = parseId(body.seatId ?? body.seat_id, '目标座位');
            const targetSeat = db.prepare(`SELECT * FROM texas_holdem_seats WHERE id = ? AND game_id = ?`).get(targetSeatId, game.id);
            if (!targetSeat || !targetSeat.participant_id || targetSeat.participant_id === actor.participant_id) throw new TexasError(400, '不能踢出该座位');
            const handPlayer = hand && db.prepare(`SELECT id FROM texas_holdem_hand_players WHERE hand_id = ? AND seat_id = ?`).get(hand.id, targetSeat.id);
            if (hand && handPlayer && hand.status !== 'completed') throw new TexasError(409, '当前手及补码决策完成后才能踢出玩家');
            const targetParticipant = db.prepare(`SELECT * FROM texas_holdem_participants WHERE id = ?`).get(targetSeat.participant_id);
            releaseParticipantSeat(db, { ...targetParticipant, ...targetSeat, participant_id: targetParticipant.id, id: targetSeat.id });
            payload.action = command;
            payload.seat_index = targetSeat.seat_index;
        } else if (command === 'submit_street') {
            hand = ensureCurrentHand(db, game);
            if (!['preflop', 'flop', 'turn', 'river'].includes(hand.status) && hand.status !== 'street_review') throw new TexasError(409, '当前不在街道录入阶段');
            const hp = db.prepare(`SELECT * FROM texas_holdem_hand_players WHERE hand_id = ? AND seat_id = ?`).get(hand.id, actor.id);
            if (!hp || actor.status !== 'seated') throw new TexasError(409, '当前玩家不能提交这一街');
            const entry = db.prepare(`SELECT * FROM texas_holdem_street_entries WHERE hand_id = ? AND seat_id = ? AND street = ?`).get(hand.id, actor.id, hand.current_street);
            if (!entry) throw new TexasError(409, '当前街记录不存在');
            if (entry.confirmed) throw new TexasError(409, '本街已经确认，不能再修改');
            const totalContribution = parseAmount(body.totalContribution ?? body.total_contribution ?? body.contribution, '本街总入池额');
            const folded = Boolean(body.folded);
            const forcedAmount = Number(entry.forced_amount);
            const contribution = totalContribution - forcedAmount;
            if (contribution < 0) throw new TexasError(400, `本街总入池额不能低于自动盲注 ${forcedAmount}`);
            const available = Number(actor.current_stack) + Number(entry.contribution);
            if (contribution > available) throw new TexasError(400, '本街总入池额不能超过当前可用筹码');
            db.prepare(`UPDATE texas_holdem_seats SET current_stack = ? WHERE id = ?`).run(available - contribution, actor.id);
            db.prepare(`
                UPDATE texas_holdem_street_entries
                SET contribution = ?, folded = ?, submitted = 1, confirmed = 0, decision = NULL, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(contribution, folded ? 1 : 0, entry.id);
            db.prepare(`UPDATE texas_holdem_hand_players SET folded = ? WHERE id = ?`).run(folded ? 1 : 0, hp.id);
            if (hand.status === 'street_review') {
                db.prepare(`UPDATE texas_holdem_street_entries SET confirmed = 0, decision = NULL WHERE hand_id = ? AND street = ?`).run(hand.id, hand.current_street);
            }
            if (allCurrentEntriesSubmitted(db, hand)) db.prepare(`UPDATE texas_holdem_hands SET status = 'street_review', phase_revision = phase_revision + 1 WHERE id = ?`).run(hand.id);
        } else if (command === 'confirm_street') {
            hand = ensureCurrentHand(db, game);
            if (hand.status !== 'street_review') throw new TexasError(409, '当前不在街道复核阶段');
            const hp = db.prepare(`SELECT * FROM texas_holdem_hand_players WHERE hand_id = ? AND seat_id = ?`).get(hand.id, actor.id);
            const entry = db.prepare(`SELECT * FROM texas_holdem_street_entries WHERE hand_id = ? AND seat_id = ? AND street = ?`).get(hand.id, actor.id, hand.current_street);
            if (!hp || !entry || !entry.submitted) throw new TexasError(409, '当前玩家还没有提交本街记录');
            if (!allCurrentEntriesSubmitted(db, hand)) throw new TexasError(409, '仍有玩家未提交');
            if (getLiveHandPlayers(getHandPlayers(db, hand.id)).length === 0) throw new TexasError(400, '至少需要一名未弃牌玩家');
            db.prepare(`UPDATE texas_holdem_street_entries SET confirmed = 1 WHERE hand_id = ? AND seat_id = ? AND street = ?`).run(hand.id, actor.id, hand.current_street);
            if (allCurrentEntriesConfirmed(db, hand) && autoWinner(db, game, hand, payload)) payload.action = 'auto_winner';
        } else if (command === 'street_decision') {
            hand = ensureCurrentHand(db, game);
            if (hand.status !== 'street_review') throw new TexasError(409, '当前不在街道复核阶段');
            if (!actor?.is_host) throw new TexasError(403, '只有创建者可以决定下一街或进入 Take');
            const choice = body.choice;
            if (!['next', 'take'].includes(choice)) throw new TexasError(400, '街道决定无效');
            if (!allCurrentEntriesConfirmed(db, hand)) throw new TexasError(409, '需要所有玩家先确认本街记录');
            const index = STREETS.indexOf(hand.current_street);
            if (choice === 'next' && index === STREETS.length - 1) throw new TexasError(400, '河牌后只能进入 Take');
            db.prepare(`UPDATE texas_holdem_street_entries SET decision = ? WHERE hand_id = ? AND seat_id = ? AND street = ?`).run(choice, hand.id, actor.id, hand.current_street);
            if (choice === 'take') db.prepare(`UPDATE texas_holdem_hands SET status = 'take_entry', phase_revision = phase_revision + 1 WHERE id = ?`).run(hand.id);
            if (choice === 'next') enterNextStreet(db, hand, STREETS[index + 1]);
        } else if (command === 'back_to_street_decision') {
            hand = ensureCurrentHand(db, game);
            if (!actor?.is_host) throw new TexasError(403, '只有创建者可以返回街道选择');
            if (!['take_entry', 'take_review'].includes(hand.status)) throw new TexasError(409, '当前不在可返回的 Take 阶段');
            const takeDecision = db.prepare(`SELECT id FROM texas_holdem_street_entries WHERE hand_id = ? AND street = ? AND decision = 'take' LIMIT 1`).get(hand.id, hand.current_street);
            if (!takeDecision) throw new TexasError(409, '当前 Take 不是由创建者主动选择进入，不能返回街道选择');
            db.prepare(`DELETE FROM texas_holdem_take_results WHERE hand_id = ?`).run(hand.id);
            db.prepare(`UPDATE texas_holdem_street_entries SET decision = NULL WHERE hand_id = ? AND street = ?`).run(hand.id, hand.current_street);
            db.prepare(`UPDATE texas_holdem_hands SET status = 'street_review', phase_revision = phase_revision + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(hand.id);
            payload.action = command;
        } else if (command === 'submit_take') {
            hand = ensureCurrentHand(db, game);
            if (!['take_entry', 'take_review'].includes(hand.status)) throw new TexasError(409, '当前不在 Take 阶段');
            const hp = db.prepare(`SELECT * FROM texas_holdem_hand_players WHERE hand_id = ? AND seat_id = ?`).get(hand.id, actor.id);
            if (!hp || hp.folded) throw new TexasError(409, '弃牌玩家不能填写 Take');
            const amount = parseAmount(body.amount, 'Take 金额');
            const existing = db.prepare(`SELECT * FROM texas_holdem_take_results WHERE hand_id = ? AND seat_id = ?`).get(hand.id, actor.id);
            if (existing) db.prepare(`UPDATE texas_holdem_take_results SET amount = ?, submitted = 1, confirmed = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(amount, existing.id);
            else db.prepare(`INSERT INTO texas_holdem_take_results (hand_id, seat_id, amount, submitted, confirmed) VALUES (?, ?, ?, 1, 0)`).run(hand.id, actor.id, amount);
            if (hand.status === 'take_review') db.prepare(`UPDATE texas_holdem_take_results SET confirmed = 0 WHERE hand_id = ?`).run(hand.id);
            if (allTakeSubmitted(db, hand)) db.prepare(`UPDATE texas_holdem_hands SET status = 'take_review', phase_revision = phase_revision + 1 WHERE id = ?`).run(hand.id);
        } else if (command === 'confirm_take') {
            hand = ensureCurrentHand(db, game);
            if (hand.status !== 'take_review') throw new TexasError(409, '当前不在 Take 复核阶段');
            const hp = db.prepare(`SELECT * FROM texas_holdem_hand_players WHERE hand_id = ? AND seat_id = ?`).get(hand.id, actor.id);
            if (!hp || hp.folded) throw new TexasError(409, '弃牌玩家不参与 Take 复核');
            if (!allTakeSubmitted(db, hand)) throw new TexasError(409, '仍有玩家未填写 Take');
            db.prepare(`UPDATE texas_holdem_take_results SET confirmed = 1 WHERE hand_id = ? AND seat_id = ?`).run(hand.id, actor.id);
            if (allTakeConfirmed(db, hand)) {
                const players = getHandPlayers(db, hand.id).map(player => ({ id: player.seat_id, total_contribution: 0, folded: Boolean(player.folded) }));
                const totals = getContributionMap(getEntries(db, hand.id));
                players.forEach(player => { player.total_contribution = totals.get(player.id) || 0; });
                const takeTotals = db.prepare(`SELECT seat_id AS player_id, amount FROM texas_holdem_take_results WHERE hand_id = ?`).all(hand.id);
                const validation = validateTakeTotals(players, getHandPots(db, hand.id), takeTotals);
                if (!validation.valid) throw new TexasError(400, validation.error);
                finalizeHand(db, game, hand, validation.allocations, takeTotals);
                payload.allocations = validation.allocations;
            }
        } else if (command === 'submit_stack_adjustment') {
            hand = ensureCurrentHand(db, game);
            if (hand.status !== 'bankroll_decision') throw new TexasError(409, '当前没有手末筹码调整');
            if (!actor?.is_host) throw new TexasError(403, '只有创建者可以提交手末筹码调整');
            if (db.prepare(`SELECT id FROM texas_holdem_loans WHERE hand_id = ? AND status = 'pending' LIMIT 1`).get(hand.id)) throw new TexasError(409, '待确认借贷尚未完成');
            const adjustments = body.adjustments ?? body.stackAdjustments ?? body.stack_adjustments;
            if (!Array.isArray(adjustments)) throw new TexasError(400, '缺少手末筹码调整记录');
            const active = db.prepare(`SELECT * FROM texas_holdem_seats WHERE game_id = ? AND status = 'seated' ORDER BY seat_index`).all(game.id);
            if (adjustments.length !== active.length) throw new TexasError(400, '必须填写所有当前在桌玩家的筹码');
            const activeIds = new Set(active.map(seat => seat.id));
            const values = new Map();
            adjustments.forEach(item => {
                const seatId = parseId(item.seatId ?? item.seat_id, '调整座位');
                if (!activeIds.has(seatId) || values.has(seatId)) throw new TexasError(400, '手末筹码调整座位不匹配');
                values.set(seatId, parseAmount(item.stack ?? item.proposedStack ?? item.proposed_stack, '调整后筹码'));
            });
            if (values.size !== active.length) throw new TexasError(400, '必须填写所有当前在桌玩家的筹码');
            db.prepare(`DELETE FROM texas_holdem_stack_adjustments WHERE hand_id = ?`).run(hand.id);
            const insertAdjustment = db.prepare(`
                INSERT INTO texas_holdem_stack_adjustments (hand_id, seat_id, proposed_stack, submitted, confirmed, applied)
                VALUES (?, ?, ?, 1, 0, 0)
            `);
            active.forEach(seat => insertAdjustment.run(hand.id, seat.id, values.get(seat.id)));
            db.prepare(`DELETE FROM texas_holdem_bankroll_votes WHERE hand_id = ?`).run(hand.id);
            payload.action = command;
        } else if (command === 'confirm_stack_adjustment') {
            hand = ensureCurrentHand(db, game);
            if (hand.status !== 'bankroll_decision') throw new TexasError(409, '当前没有手末筹码调整');
            if (db.prepare(`SELECT id FROM texas_holdem_loans WHERE hand_id = ? AND status = 'pending' LIMIT 1`).get(hand.id)) throw new TexasError(409, '待确认借贷尚未完成');
            const adjustment = db.prepare(`SELECT * FROM texas_holdem_stack_adjustments WHERE hand_id = ? AND seat_id = ?`).get(hand.id, actor.id);
            if (!adjustment) throw new TexasError(409, '当前玩家不在手末筹码调整名单中');
            if (!allStackAdjustmentsSubmitted(db, hand)) throw new TexasError(409, '创建者尚未提交完整的筹码调整');
            db.prepare(`UPDATE texas_holdem_stack_adjustments SET confirmed = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(adjustment.id);
            if (allStackAdjustmentsConfirmed(db, hand)) {
                applyStackAdjustments(db, hand);
                payload.action = 'stack_adjustment_applied';
            }
        } else if (command === 'bankroll_vote') {
            hand = ensureCurrentHand(db, game);
            if (hand.status !== 'bankroll_decision') throw new TexasError(409, '当前没有补码决策');
            if (!stackAdjustmentsComplete(db, hand)) throw new TexasError(409, '手末筹码调整尚未完成全员确认');
            if (!['end', 'topup'].includes(body.choice)) throw new TexasError(400, '补码决定无效');
            const active = db.prepare(`SELECT * FROM texas_holdem_seats WHERE game_id = ? AND status = 'seated'`).all(game.id);
            if (!active.some(seat => seat.id === actor.id)) throw new TexasError(409, '当前玩家不在牌局中');
            if (!active.some(seat => Number(seat.current_stack) === 0)) throw new TexasError(409, '当前没有筹码归零玩家');
            if (db.prepare(`SELECT id FROM texas_holdem_loans WHERE hand_id = ? AND status = 'pending' LIMIT 1`).get(hand.id)) throw new TexasError(409, '待确认借贷尚未完成');
            db.prepare(`INSERT INTO texas_holdem_bankroll_votes (hand_id, seat_id, choice) VALUES (?, ?, ?) ON CONFLICT(hand_id, seat_id) DO UPDATE SET choice = excluded.choice`).run(hand.id, actor.id, body.choice);
            const votes = db.prepare(`SELECT * FROM texas_holdem_bankroll_votes WHERE hand_id = ?`).all(hand.id);
            if (votes.length === active.length && votes.every(vote => vote.choice === votes[0].choice)) {
                if (votes[0].choice === 'end') {
                    if (!active.some(seat => Number(seat.user_id) === Number(game.owner_id) && seat.id === actor.id) && !active.some(seat => Number(seat.user_id) === Number(game.owner_id) && votes.some(vote => vote.seat_id === seat.id))) {
                        throw new TexasError(403, '结束牌局需要创建者参与投票');
                    }
                    db.prepare(`UPDATE texas_holdem_hands SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(hand.id);
                    db.prepare(`UPDATE texas_holdem_games SET status = 'settled', settled_at = CURRENT_TIMESTAMP WHERE id = ?`).run(game.id);
                } else {
                    active.forEach(seat => db.prepare(`UPDATE texas_holdem_seats SET current_stack = current_stack + ?, total_buy_in = total_buy_in + ? WHERE id = ?`).run(game.initial_stack, game.initial_stack, seat.id));
                    completeBankrollDecision(db, game, hand);
                }
            }
        } else if (command === 'propose_loan') {
            hand = ensureCurrentHand(db, game);
            if (hand.status !== 'bankroll_decision') throw new TexasError(409, '借贷只能在一手牌结束后发起');
            if (!stackAdjustmentsComplete(db, hand)) throw new TexasError(409, '手末筹码调整尚未完成全员确认');
            if (!actor?.is_host) throw new TexasError(403, '只有创建者可以初始化借贷');
            const borrowerId = parseId(body.borrowerSeatId ?? body.borrower_seat_id, '借款人座位');
            const lenderId = parseId(body.lenderSeatId ?? body.lender_seat_id, '出借人座位');
            const amount = parseAmount(body.amount, '借贷金额');
            if (borrowerId === lenderId) throw new TexasError(400, '借款人与出借人不能是同一人');
            const borrower = db.prepare(`SELECT * FROM texas_holdem_seats WHERE id = ? AND game_id = ? AND status = 'seated'`).get(borrowerId, game.id);
            const lender = db.prepare(`SELECT * FROM texas_holdem_seats WHERE id = ? AND game_id = ? AND status = 'seated'`).get(lenderId, game.id);
            if (!borrower || !lender || Number(borrower.current_stack) !== 0) throw new TexasError(400, '借款人必须是当前筹码归零的玩家');
            if (amount <= 0 || amount > Number(lender.current_stack)) throw new TexasError(400, '借贷金额超过出借人当前筹码');
            db.prepare(`UPDATE texas_holdem_loans SET status = 'cancelled' WHERE hand_id = ? AND status = 'pending'`).run(hand.id);
            const loanResult = db.prepare(`INSERT INTO texas_holdem_loans (game_id, hand_id, borrower_seat_id, lender_seat_id, amount) VALUES (?, ?, ?, ?, ?)`).run(game.id, hand.id, borrowerId, lenderId, amount);
            const confirmationSeats = db.prepare(`SELECT id FROM texas_holdem_seats WHERE game_id = ? AND status = 'seated' AND (user_id IS NULL OR user_id <> ?) ORDER BY seat_index`).all(game.id, game.owner_id);
            const insertConfirmation = db.prepare(`INSERT INTO texas_holdem_loan_confirmations (loan_id, seat_id) VALUES (?, ?)`);
            confirmationSeats.forEach(seat => insertConfirmation.run(loanResult.lastInsertRowid, seat.id));
            db.prepare(`DELETE FROM texas_holdem_bankroll_votes WHERE hand_id = ?`).run(hand.id);
        } else if (command === 'confirm_loan') {
            hand = ensureCurrentHand(db, game);
            if (hand.status !== 'bankroll_decision') throw new TexasError(409, '当前没有待确认借贷');
            const loan = db.prepare(`SELECT * FROM texas_holdem_loans WHERE hand_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1`).get(hand.id);
            const confirmation = loan && actor?.id ? db.prepare(`SELECT * FROM texas_holdem_loan_confirmations WHERE loan_id = ? AND seat_id = ?`).get(loan.id, actor.id) : null;
            if (!loan || !confirmation) throw new TexasError(403, '只有创建者以外的在桌玩家可以确认借贷');
            db.prepare(`UPDATE texas_holdem_loan_confirmations SET confirmed = 1, confirmed_at = CURRENT_TIMESTAMP WHERE id = ?`).run(confirmation.id);
            const updated = db.prepare(`SELECT * FROM texas_holdem_loans WHERE id = ?`).get(loan.id);
            const confirmations = db.prepare(`SELECT * FROM texas_holdem_loan_confirmations WHERE loan_id = ?`).all(loan.id);
            if (confirmations.length > 0 && confirmations.every(item => item.confirmed)) {
                const lender = db.prepare(`SELECT current_stack FROM texas_holdem_seats WHERE id = ?`).get(updated.lender_seat_id);
                if (!lender || lender.current_stack < updated.amount) throw new TexasError(409, '出借人当前筹码不足');
                db.prepare(`UPDATE texas_holdem_seats SET current_stack = current_stack + ? WHERE id = ?`).run(updated.amount, updated.borrower_seat_id);
                db.prepare(`UPDATE texas_holdem_seats SET current_stack = current_stack - ? WHERE id = ?`).run(updated.amount, updated.lender_seat_id);
                db.prepare(`UPDATE texas_holdem_loans SET status = 'confirmed', confirmed_at = CURRENT_TIMESTAMP WHERE id = ?`).run(loan.id);
                completeBankrollDecision(db, game, hand);
            }
        } else if (command === 'rejoin') {
            if (!actor || (actor.is_host && !isOnline) || actor.status !== 'left') throw new TexasError(409, '当前座位不能重新入座');
            if (game.status === 'settled') throw new TexasError(409, '牌局已经结束');
            if (isOnline && Number(actor.current_stack) === 0) throw new TexasError(409, '筹码为 0，请先补码');
            // 线上对局在两手之间回座可直接参与下一手
            const nextStatus = game.status === 'active' && (!isOnline || hand) ? 'waiting' : 'seated';
            db.prepare(`UPDATE texas_holdem_seats SET status = ?, leave_requested = 0, timeout_streak = 0, left_at = NULL, last_seen_at = CURRENT_TIMESTAMP WHERE id = ?`).run(nextStatus, actor.id);
        } else if (command === 'cancel_leave') {
            if (!actor || (actor.is_host && !isOnline) || actor.status !== 'seated' || !actor.leave_requested) throw new TexasError(409, '当前没有待处理的离桌请求');
            db.prepare(`UPDATE texas_holdem_seats SET leave_requested = 0, last_seen_at = CURRENT_TIMESTAMP WHERE id = ?`).run(actor.id);
            if (isOnline) online.restoreDeadlineIfCurrent(db, game, actor.id);
        } else if (command === 'leave') {
            if (!actor || (actor.is_host && !isOnline)) throw new TexasError(400, '创建者不能通过游客离桌命令离开');
            if (isOnline && (!actor.id || !['seated', 'waiting'].includes(actor.status))) throw new TexasError(409, '当前没有可离开的座位');
            if (isOnline) online.expediteIfCurrent(db, actor.id);
            hand = getCurrentHand(db, game.id);
            const handPlayer = hand && db.prepare(`SELECT id FROM texas_holdem_hand_players WHERE hand_id = ? AND seat_id = ?`).get(hand.id, actor.id);
            if (hand && handPlayer && !['completed', 'bankroll_decision'].includes(hand.status)) db.prepare(`UPDATE texas_holdem_seats SET leave_requested = 1 WHERE id = ?`).run(actor.id);
            else db.prepare(`UPDATE texas_holdem_seats SET status = 'left', left_at = CURRENT_TIMESTAMP WHERE id = ?`).run(actor.id);
        } else {
            throw new TexasError(400, '未知牌局命令');
        }

        const revision = incrementGame(db, game, command, actor, payload, hand?.id || null);
        return { revision };
    })();
}

function respondError(res, error) {
    if (error instanceof TexasError) return res.status(error.status).json({ error: error.message, ...error.details });
    console.error(error);
    return res.status(500).json({ error: '德州扑克操作失败' });
}

function registerTexasHoldemRoutes(app, { db, requireLogin }) {
    app.get('/texas-holdem/games', requireLogin, (req, res) => {
        const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 50) : '';
        const games = db.prepare(`
            SELECT g.*, COUNT(CASE WHEN s.status = 'seated' THEN 1 END) AS seated_count,
                   COUNT(CASE WHEN s.status = 'waiting' THEN 1 END) AS waiting_count,
                   (SELECT COUNT(*) FROM texas_holdem_hands h WHERE h.game_id = g.id AND h.status = 'completed') AS round_count
            FROM texas_holdem_games g
            LEFT JOIN texas_holdem_seats s ON s.game_id = g.id
            WHERE g.owner_id = ? AND (? = '' OR g.name LIKE '%' || ? || '%')
            GROUP BY g.id
            ORDER BY g.updated_at DESC, g.id DESC
        `).all(req.userId, query, query);
        res.json(games);
    });

    app.post('/texas-holdem/games', requireLogin, (req, res) => {
        try {
            const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
            const seatCount = Number(req.body.seatCount ?? req.body.seat_count);
            const initialStack = parseAmount(req.body.initialStack ?? req.body.initial_stack, '初始筹码');
            const playMode = req.body.playMode ?? req.body.play_mode ?? 'offline';
            if (!['offline', 'online'].includes(playMode)) throw new TexasError(400, '牌桌模式无效');
            const gameVariant = req.body.gameVariant ?? req.body.game_variant ?? 'holdem';
            if (!GAME_VARIANTS.includes(gameVariant)) throw new TexasError(400, '玩法无效');
            const shortDeck = gameVariant === 'short_deck';
            if (shortDeck && playMode !== 'online') throw new TexasError(400, '短牌只支持线上对局');
            // 短牌：small_blind 存每人前注，big_blind 存庄位按钮盲
            const smallBlind = shortDeck
                ? parseAmount(req.body.ante ?? req.body.smallBlind ?? req.body.small_blind, '前注')
                : parseAmount(req.body.smallBlind ?? req.body.small_blind, '小盲');
            const bigBlind = shortDeck
                ? parseAmount(req.body.buttonBlind ?? req.body.button_blind ?? (smallBlind * 2), '按钮盲')
                : parseAmount(req.body.bigBlind ?? req.body.big_blind, '大盲');
            if (!name || Array.from(name).length > 50) throw new TexasError(400, '牌局名称不能为空且不能超过 50 个字符');
            const maxSeats = shortDeck ? 6 : 10;
            if (!Number.isInteger(seatCount) || seatCount < 2 || seatCount > maxSeats) throw new TexasError(400, `座位数量必须为 2-${maxSeats} 人`);
            if (shortDeck) {
                if (!initialStack || !smallBlind || !bigBlind || bigBlind <= smallBlind) throw new TexasError(400, '请填写有效的初始筹码和前注，且按钮盲必须大于前注');
                if (initialStack < bigBlind + smallBlind) throw new TexasError(400, '初始筹码不能少于前注加按钮盲');
            } else {
                if (!initialStack || !smallBlind || !bigBlind || bigBlind <= smallBlind) throw new TexasError(400, '请填写有效的初始筹码和盲注，且大盲必须大于小盲');
                if (initialStack < bigBlind) throw new TexasError(400, '初始筹码不能少于大盲');
            }
            const actionTimeout = Number(req.body.actionTimeoutSeconds ?? req.body.action_timeout_seconds ?? 30);
            if (!online.TIMEOUT_OPTIONS.includes(actionTimeout)) throw new TexasError(400, '行动时限只能是 15、30 或 60 秒');
            const guestCanSitInput = req.body.guestCanSit ?? req.body.guest_can_sit;
            const guestCanSit = guestCanSitInput === undefined ? 1 : (guestCanSitInput ? 1 : 0);
            const token = randomToken();
            const result = db.transaction(() => {
                const game = db.prepare(`
                    INSERT INTO texas_holdem_games (owner_id, name, seat_count, initial_stack, small_blind, big_blind, play_mode, action_timeout_seconds, guest_can_sit, game_variant)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `).run(req.userId, name, seatCount, initialStack, smallBlind, bigBlind, playMode, actionTimeout, guestCanSit, gameVariant);
                const gameId = Number(game.lastInsertRowid);
                const hostName = truncateNickname(req.currentUser.nickname || '') || truncateNickname(req.currentUser.username || '') || '房主';
                const insertSeat = db.prepare(`INSERT INTO texas_holdem_seats (game_id, seat_index, user_id, name, status, current_stack, total_buy_in, joined_at) VALUES (?, ?, ?, ?, 'seated', ?, ?, CURRENT_TIMESTAMP)`);
                const hostSeat = insertSeat.run(gameId, 0, req.userId, hostName, initialStack, initialStack);
                const hostParticipant = db.prepare(`INSERT INTO texas_holdem_participants (game_id, user_id, name, status, current_stack, total_buy_in) VALUES (?, ?, ?, 'seated', ?, ?)`)
                    .run(gameId, req.userId, hostName, initialStack, initialStack);
                db.prepare(`UPDATE texas_holdem_seats SET participant_id = ? WHERE id = ?`).run(hostParticipant.lastInsertRowid, hostSeat.lastInsertRowid);
                const emptySeat = db.prepare(`INSERT INTO texas_holdem_seats (game_id, seat_index) VALUES (?, ?)`);
                for (let index = 1; index < seatCount; index += 1) emptySeat.run(gameId, index);
                db.prepare(`INSERT INTO texas_holdem_invites (game_id, token_hash) VALUES (?, ?)`).run(gameId, hashToken(token));
                const created = getGame(db, gameId);
                incrementGame(db, created, 'game_created', { user_id: req.userId, id: Number(hostSeat.lastInsertRowid) }, null);
                return gameId;
            })();
            res.status(201).json({ id: result, inviteToken: token });
        } catch (error) {
            respondError(res, error);
        }
    });

    app.get('/texas-holdem/games/:gameId', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            if (!getOwnedGame(db, gameId, req.userId)) throw new TexasError(404, '牌局不存在或无权限访问');
            online.advanceOnlineGame(db, gameId);
            const game = getGame(db, gameId);
            const actor = getActor(db, gameId, req, null);
            const snapshot = getSnapshot(db, game, actor?.participant_id ?? null);
            res.json({ ...snapshot, actor_seat_id: actor?.id || null, actor_status: actor?.status || null });
        } catch (error) {
            respondError(res, error);
        }
    });

    app.delete('/texas-holdem/games/:gameId', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            const game = getOwnedGame(db, gameId, req.userId);
            if (!game) throw new TexasError(404, '牌局不存在或无权限访问');
            if (game.status !== 'settled') throw new TexasError(409, '只能删除已经结束的牌局');
            db.transaction(() => {
                db.prepare(`DELETE FROM texas_holdem_games WHERE id = ?`).run(gameId);
            })();
            res.json({ deleted: true, id: gameId });
        } catch (error) {
            respondError(res, error);
        }
    });

    app.post('/texas-holdem/games/:gameId/commands', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            if (!getOwnedGame(db, gameId, req.userId)) throw new TexasError(404, '牌局不存在或无权限访问');
            online.advanceOnlineGame(db, gameId);
            const result = executeCommand(db, gameId, req, req.body || {});
            const game = getGame(db, gameId);
            const actor = getActor(db, gameId, req, null);
            const snapshot = getSnapshot(db, game, actor?.participant_id ?? null);
            res.json({ ...result, snapshot: { ...snapshot, actor_seat_id: actor?.id || null, actor_status: actor?.status || null } });
        } catch (error) {
            respondError(res, error);
        }
    });

    app.post('/texas-holdem/games/:gameId/invite/rotate', requireLogin, (req, res) => {
        try {
            const gameId = parseId(req.params.gameId, '牌局编号');
            if (!getOwnedGame(db, gameId, req.userId)) throw new TexasError(404, '牌局不存在或无权限访问');
            const result = executeCommand(db, gameId, req, { ...(req.body || {}), command: 'rotate_invite' });
            res.status(201).json(result);
        } catch (error) {
            respondError(res, error);
        }
    });

    function buildPublicAuthMeta(game, req, session = getAuthenticatedSession(db, req)) {
        const loggedInNickname = session
            ? (truncateNickname(session.nickname || '') || truncateNickname(session.username || ''))
            : null;
        const gamePath = session && Number(session.user_id) === Number(game.owner_id)
            ? (online.isOnline(game) ? `/games/texas-holdem/online/${game.id}` : `/games/texas-holdem/${game.id}`)
            : null;
        return {
            logged_in: Boolean(session),
            logged_in_nickname: loggedInNickname,
            game_path: gamePath,
        };
    }

    app.get('/public/texas-holdem/:inviteToken', (req, res) => {
        try {
            const invite = getInvite(db, req.params.inviteToken);
            if (!invite) throw new TexasError(404, '邀请链接不存在或已失效');
            online.advanceOnlineGame(db, invite.game_id);
            const game = getGame(db, invite.game_id);
            const actor = getActor(db, game.id, {}, req.query.participantToken);
            if (actor) touchActor(db, actor);
            const snapshot = getSnapshot(db, game, actor?.participant_id ?? null);
            const authMeta = buildPublicAuthMeta(game, req);
            res.json({
                ...snapshot,
                ...authMeta,
                actor_seat_id: actor?.id || null,
                actor_status: actor?.status || null,
                actor_user_linked: Boolean(actor?.user_id),
                seats: snapshot.seats.map(({ user_id, ...seat }) => seat),
                mode: game.status === 'settled' ? 'readonly' : actor ? (actor.status === 'spectator' ? 'spectator' : 'player') : 'join',
            });
        } catch (error) {
            respondError(res, error);
        }
    });

    app.post('/public/texas-holdem/:inviteToken/join', (req, res) => {
        try {
            const invite = getInvite(db, req.params.inviteToken);
            if (!invite) throw new TexasError(404, '邀请链接不存在或已失效');
            const body = req.body || {};
            const session = getAuthenticatedSession(db, req);
            const rawName = typeof body.name === 'string' ? body.name.trim() : '';
            const hasExplicitName = body.name !== undefined && body.name !== null && (typeof body.name !== 'string' || rawName !== '');
            if (hasExplicitName && typeof body.name !== 'string') {
                throw new TexasError(400, `昵称不能为空且不能超过 ${MAX_NICKNAME_LENGTH} 个字符`);
            }
            const name = hasExplicitName
                ? rawName
                : (session ? (truncateNickname(session.nickname || '') || truncateNickname(session.username || '')) : '');
            if (!name || Array.from(name).length > MAX_NICKNAME_LENGTH) {
                throw new TexasError(400, `昵称不能为空且不能超过 ${MAX_NICKNAME_LENGTH} 个字符`);
            }
            const result = db.transaction(() => {
                const game = getGame(db, invite.game_id);
                if (!game || game.status === 'settled') throw new TexasError(409, '牌局已经结束，当前链接只读');
                const existingToken = body.participantToken || body.participant_token;
                const existing = getActor(db, game.id, {}, existingToken);
                if (existing) return { participantToken: existingToken, participantId: existing.participant_id, seatId: existing.id, status: existing.status, mode: existing.status === 'spectator' ? 'spectator' : 'player' };
                const token = randomToken();
                // 线上对局记录登录身份，用于“仅登录用户可坐下”；同一用户再次加入时换发令牌
                const sessionUserId = online.isOnline(game) ? Number(session?.user_id) || null : null;
                if (sessionUserId) {
                    const mine = db.prepare(`SELECT * FROM texas_holdem_participants WHERE game_id = ? AND user_id = ?`).get(game.id, sessionUserId);
                    if (mine) {
                        db.prepare(`UPDATE texas_holdem_participants SET participant_token_hash = ?, last_seen_at = CURRENT_TIMESTAMP WHERE id = ?`).run(hashToken(token), mine.id);
                        const mineActor = getActor(db, game.id, {}, token);
                        return { participantToken: token, participantId: mine.id, seatId: mineActor.id, status: mineActor.status, mode: mineActor.status === 'spectator' ? 'spectator' : 'player' };
                    }
                }
                const participant = db.prepare(`
                    INSERT INTO texas_holdem_participants
                        (game_id, user_id, name, participant_token_hash, status, current_stack, total_buy_in, last_seen_at)
                    VALUES (?, ?, ?, ?, 'spectator', 0, 0, CURRENT_TIMESTAMP)
                `).run(game.id, sessionUserId, name, hashToken(token));
                incrementGame(db, game, 'guest_joined_as_spectator', { id: null }, { participant_id: participant.lastInsertRowid }, null);
                return { participantToken: token, participantId: Number(participant.lastInsertRowid), seatId: null, status: 'spectator', mode: 'spectator' };
            })();
            const game = getGame(db, invite.game_id);
            const snapshot = getSnapshot(db, game, result.participantId);
            const authMeta = buildPublicAuthMeta(game, req, session);
            res.status(201).json({
                ...result,
                snapshot: {
                    ...snapshot,
                    ...authMeta,
                    actor_seat_id: result.seatId,
                    actor_status: result.status,
                    actor_user_linked: Boolean(getActor(db, game.id, {}, result.participantToken)?.user_id),
                    seats: snapshot.seats.map(({ user_id, ...seat }) => seat),
                    mode: result.mode,
                },
            });
        } catch (error) {
            respondError(res, error);
        }
    });

    app.post('/public/texas-holdem/:inviteToken/commands', (req, res) => {
        try {
            const invite = getInvite(db, req.params.inviteToken);
            if (!invite) throw new TexasError(404, '邀请链接不存在或已失效');
            const gameId = invite.game_id;
            online.advanceOnlineGame(db, gameId);
            const result = executeCommand(db, gameId, {}, req.body || {}, null);
            const game = getGame(db, gameId);
            const actor = getActor(db, gameId, {}, req.body?.participantToken || req.body?.participant_token);
            const snapshot = getSnapshot(db, game, actor?.participant_id ?? null);
            const authMeta = buildPublicAuthMeta(game, req);
            res.json({
                ...result,
                snapshot: {
                    ...snapshot,
                    ...authMeta,
                    actor_seat_id: actor?.id || null,
                    actor_status: actor?.status || null,
                    actor_user_linked: Boolean(actor?.user_id),
                    seats: snapshot.seats.map(({ user_id, ...seat }) => seat),
                    mode: actor?.status === 'spectator' ? 'spectator' : actor ? 'player' : snapshot.game.status === 'settled' ? 'readonly' : 'join',
                },
            });
        } catch (error) {
            respondError(res, error);
        }
    });
}

module.exports = { registerTexasHoldemRoutes };
