const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { initializeFreshDatabase } = require('../migrations');

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

test('texas holdem public seating, revision locking, street review and Take flow', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-texas-holdem-'));
    const dbPath = path.join(tempDir, 'texas-holdem.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`).run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    db.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    delete require.cache[require.resolve('../db')];
    delete require.cache[require.resolve('../app')];
    const app = require('../app');
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const request = async (route, { method = 'GET', body, cookie } = {}) => {
        const response = await fetch(`${baseUrl}${route}`, {
            method,
            headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        return { response, data: await response.json() };
    };

    try {
        const login = await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } });
        const cookie = cookieFrom(login.response);
        const created = await request('/texas-holdem/games', {
            method: 'POST', cookie,
            body: { name: '周五现金桌', seatCount: 2, initialStack: 1000, smallBlind: 10, bigBlind: 20 },
        });
        assert.equal(created.response.status, 201);
        const gameId = created.data.id;
        const invite = created.data.inviteToken;

        const beforeJoin = await request(`/public/texas-holdem/${invite}`);
        assert.equal(beforeJoin.data.mode, 'join');
        const joined = await request(`/public/texas-holdem/${invite}/join`, {
            method: 'POST', body: { name: 'Bob' },
        });
        assert.equal(joined.response.status, 201);
        const guestToken = joined.data.participantToken;
        assert.equal(joined.data.snapshot.mode, 'spectator');
        const sat = await request(`/public/texas-holdem/${invite}/commands`, {
            method: 'POST', body: { command: 'sit_down', participantToken: guestToken, expectedRevision: joined.data.snapshot.game.revision, seatIndex: 1 },
        });
        assert.equal(sat.response.status, 200);
        const stood = await request(`/public/texas-holdem/${invite}/commands`, {
            method: 'POST', body: { command: 'stand_up', participantToken: guestToken, expectedRevision: sat.data.snapshot.game.revision },
        });
        assert.equal(stood.response.status, 200);
        assert.equal(stood.data.snapshot.mode, 'spectator');
        assert.equal(stood.data.snapshot.seats.find(seat => seat.seat_index === 1).status, 'empty');
        const rejoined = await request(`/public/texas-holdem/${invite}/commands`, {
            method: 'POST', body: { command: 'sit_down', participantToken: guestToken, expectedRevision: stood.data.snapshot.game.revision, seatIndex: 1 },
        });
        assert.equal(rejoined.response.status, 200);
        assert.equal(rejoined.data.snapshot.actor_seat_id, rejoined.data.snapshot.seats.find(seat => seat.name === 'Bob').id);
        assert.equal(rejoined.data.snapshot.seats.find(seat => seat.name === 'Bob').status, 'seated');
        const hostStanding = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST', cookie,
            body: { command: 'stand_up', expectedRevision: rejoined.data.snapshot.game.revision },
        });
        assert.equal(hostStanding.response.status, 200);
        assert.equal(hostStanding.data.snapshot.seats.find(seat => seat.seat_index === 0).status, 'empty');
        const hostResat = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST', cookie,
            body: { command: 'sit_down', expectedRevision: hostStanding.data.snapshot.game.revision, seatIndex: 0 },
        });
        assert.equal(hostResat.response.status, 200);
        const viewer = await request(`/public/texas-holdem/${invite}`);
        assert.equal(viewer.data.mode, 'join');

        const started = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST', cookie,
            body: { command: 'start_game', expectedRevision: hostResat.data.snapshot.game.revision },
        });
        assert.equal(started.response.status, 200);
        let snapshot = started.data.snapshot;
        const hostSeat = snapshot.seats.find(seat => seat.user_id).id;
        const guestSeat = snapshot.seats.find(seat => seat.name === 'Bob').id;
        assert.deepEqual(snapshot.current_hand.positions, {
            button_seat: 0,
            small_blind_seat: 0,
            big_blind_seat: 1,
            under_the_gun_seat: 0,
        });
        assert.equal(snapshot.stats.find(item => item.name === 'Alice').final_stack, 1000);
        assert.equal(snapshot.stats.find(item => item.name === 'Bob').final_stack, 1000);

        const stale = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST', cookie,
            body: { command: 'heartbeat', expectedRevision: snapshot.game.revision - 1 },
        });
        assert.equal(stale.response.status, 409);

        const foldGame = await request('/texas-holdem/games', { method: 'POST', cookie, body: {
            name: '弃牌确认测试桌', seatCount: 2, initialStack: 1000, smallBlind: 10, bigBlind: 20,
        } });
        const foldInvite = foldGame.data.inviteToken;
        const foldJoin = await request(`/public/texas-holdem/${foldInvite}/join`, { method: 'POST', body: { name: 'FoldGuest' } });
        const foldToken = foldJoin.data.participantToken;
        const foldSit = await request(`/public/texas-holdem/${foldInvite}/commands`, {
            method: 'POST', body: { command: 'sit_down', participantToken: foldToken, expectedRevision: foldJoin.data.snapshot.game.revision, seatIndex: 1 },
        });
        const foldStart = await request(`/texas-holdem/games/${foldGame.data.id}/commands`, {
            method: 'POST', cookie, body: { command: 'start_game', expectedRevision: foldSit.data.snapshot.game.revision },
        });
        let foldSnapshot = foldStart.data.snapshot;
        const foldedSubmit = await request(`/texas-holdem/games/${foldGame.data.id}/commands`, {
            method: 'POST', cookie,
            body: { command: 'submit_street', expectedRevision: foldSnapshot.game.revision, totalContribution: 30, folded: true },
        });
        assert.equal(foldedSubmit.response.status, 200);
        foldSnapshot = foldedSubmit.data.snapshot;
        assert.equal(foldSnapshot.current_hand.status, 'preflop');
        assert.equal(foldSnapshot.current_hand.pot_total, 50);
        assert.equal(foldSnapshot.current_hand.current_entries.find(entry => entry.seat_id === foldSnapshot.actor_seat_id)?.folded, true);
        const liveSubmit = await request(`/public/texas-holdem/${foldInvite}/commands`, {
            method: 'POST', body: { command: 'submit_street', participantToken: foldToken, expectedRevision: foldSnapshot.game.revision, totalContribution: 20, folded: false },
        });
        assert.equal(liveSubmit.response.status, 200);
        foldSnapshot = liveSubmit.data.snapshot;
        assert.equal(foldSnapshot.current_hand.status, 'street_review');
        const hostFoldConfirm = await request(`/texas-holdem/games/${foldGame.data.id}/commands`, {
            method: 'POST', cookie, body: { command: 'confirm_street', expectedRevision: foldSnapshot.game.revision },
        });
        assert.equal(hostFoldConfirm.response.status, 200);
        foldSnapshot = hostFoldConfirm.data.snapshot;
        assert.equal(foldSnapshot.current_hand.status, 'street_review');
        const guestFoldConfirm = await request(`/public/texas-holdem/${foldInvite}/commands`, {
            method: 'POST', body: { command: 'confirm_street', participantToken: foldToken, expectedRevision: foldSnapshot.game.revision },
        });
        assert.equal(guestFoldConfirm.response.status, 200);
        foldSnapshot = guestFoldConfirm.data.snapshot;
        assert.equal(foldSnapshot.current_hand.status, 'bankroll_decision');
        assert.equal(foldSnapshot.stats.find(item => item.name === 'FoldGuest').total_taken, 0);

        const hostSubmit = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST', cookie,
            body: { command: 'submit_street', expectedRevision: snapshot.game.revision, totalContribution: 100, folded: false },
        });
        assert.equal(hostSubmit.response.status, 200);
        snapshot = hostSubmit.data.snapshot;

        const guestSubmit = await request(`/public/texas-holdem/${invite}/commands`, {
            method: 'POST', body: { command: 'submit_street', participantToken: guestToken, expectedRevision: snapshot.game.revision, totalContribution: 100, folded: false },
        });
        assert.equal(guestSubmit.response.status, 200);
        snapshot = guestSubmit.data.snapshot;
        assert.equal(snapshot.current_hand.status, 'street_review');

        for (const [actor, route, actorCookie] of [
            [hostSeat, `/texas-holdem/games/${gameId}/commands`, cookie],
            [guestSeat, `/public/texas-holdem/${invite}/commands`, null],
        ]) {
            const body = { command: 'confirm_street', expectedRevision: snapshot.game.revision };
            if (!actorCookie) body.participantToken = guestToken;
            const confirmed = await request(route, { method: 'POST', cookie: actorCookie || undefined, body });
            assert.equal(confirmed.response.status, 200);
            snapshot = confirmed.data.snapshot;
        }
        const guestDecision = await request(`/public/texas-holdem/${invite}/commands`, {
            method: 'POST',
            body: { command: 'street_decision', choice: 'take', participantToken: guestToken, expectedRevision: snapshot.game.revision },
        });
        assert.equal(guestDecision.response.status, 403);
        const hostDecision = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'street_decision', choice: 'take', expectedRevision: snapshot.game.revision },
        });
        assert.equal(hostDecision.response.status, 200);
        snapshot = hostDecision.data.snapshot;
        assert.equal(snapshot.current_hand.status, 'take_entry');

        const guestBackToStreetDecision = await request(`/public/texas-holdem/${invite}/commands`, {
            method: 'POST',
            body: { command: 'back_to_street_decision', participantToken: guestToken, expectedRevision: snapshot.game.revision },
        });
        assert.equal(guestBackToStreetDecision.response.status, 403);

        const backToStreetDecision = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'back_to_street_decision', expectedRevision: snapshot.game.revision },
        });
        assert.equal(backToStreetDecision.response.status, 200);
        snapshot = backToStreetDecision.data.snapshot;
        assert.equal(snapshot.current_hand.status, 'street_review');
        assert.equal(snapshot.current_hand.take_results.length, 0);
        assert.equal(snapshot.current_hand.current_entries.every(entry => entry.confirmed), true);

        const hostDecisionAgain = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'street_decision', choice: 'take', expectedRevision: snapshot.game.revision },
        });
        assert.equal(hostDecisionAgain.response.status, 200);
        snapshot = hostDecisionAgain.data.snapshot;
        assert.equal(snapshot.current_hand.status, 'take_entry');

        const takeCommands = [
            [`/texas-holdem/games/${gameId}/commands`, cookie, { amount: 0 }],
            [`/public/texas-holdem/${invite}/commands`, null, { participantToken: guestToken, amount: 200 }],
        ];
        for (const [route, actorCookie, extra] of takeCommands) {
            const submitted = await request(route, { method: 'POST', cookie: actorCookie || undefined, body: { command: 'submit_take', expectedRevision: snapshot.game.revision, ...extra } });
            assert.equal(submitted.response.status, 200);
            snapshot = submitted.data.snapshot;
        }
        for (const [route, actorCookie, extra] of [
            [`/texas-holdem/games/${gameId}/commands`, cookie, {}],
            [`/public/texas-holdem/${invite}/commands`, null, { participantToken: guestToken }],
        ]) {
            const confirmed = await request(route, { method: 'POST', cookie: actorCookie || undefined, body: { command: 'confirm_take', expectedRevision: snapshot.game.revision, ...extra } });
            assert.equal(confirmed.response.status, 200);
            snapshot = confirmed.data.snapshot;
        }
        assert.equal(snapshot.current_hand.status, 'bankroll_decision');
        assert.equal(snapshot.stats.find(item => item.name === 'Bob').total_taken, 0);
        const blockedBeforeAdjustment = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST', cookie,
            body: { command: 'start_next_hand', expectedRevision: snapshot.game.revision },
        });
        assert.equal(blockedBeforeAdjustment.response.status, 409);
        const adjustmentValues = snapshot.current_hand.stack_adjustments.map(adjustment => ({ seatId: adjustment.seat_id, stack: adjustment.proposed_stack }));
        const adjustmentOriginalTotal = adjustmentValues.reduce((sum, adjustment) => sum + adjustment.stack, 0);
        adjustmentValues[0].stack += 1;
        const adjustmentSubmit = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST', cookie,
            body: {
                command: 'submit_stack_adjustment',
                expectedRevision: snapshot.game.revision,
                adjustments: adjustmentValues,
            },
        });
        assert.equal(adjustmentSubmit.response.status, 200);
        assert.notEqual(adjustmentValues.reduce((sum, adjustment) => sum + adjustment.stack, 0), adjustmentOriginalTotal);
        snapshot = adjustmentSubmit.data.snapshot;
        for (const [route, actorCookie, extra] of [
            [`/texas-holdem/games/${gameId}/commands`, cookie, {}],
            [`/public/texas-holdem/${invite}/commands`, null, { participantToken: guestToken }],
        ]) {
            const confirmed = await request(route, { method: 'POST', cookie: actorCookie || undefined, body: { command: 'confirm_stack_adjustment', expectedRevision: snapshot.game.revision, ...extra } });
            assert.equal(confirmed.response.status, 200);
            snapshot = confirmed.data.snapshot;
        }
        assert.equal(snapshot.current_hand.stack_adjustment_complete, true);
        assert.equal(snapshot.seats.find(seat => seat.id === adjustmentValues[0].seatId).current_stack, adjustmentValues[0].stack);
        assert.equal(snapshot.seats.find(seat => seat.id === adjustmentValues[1].seatId).current_stack, adjustmentValues[1].stack);
        const guestContinue = await request(`/public/texas-holdem/${invite}/commands`, {
            method: 'POST',
            body: { command: 'start_next_hand', participantToken: guestToken, expectedRevision: snapshot.game.revision },
        });
        assert.equal(guestContinue.response.status, 403);
        const continued = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'start_next_hand', expectedRevision: snapshot.game.revision },
        });
        assert.equal(continued.response.status, 200);
        snapshot = continued.data.snapshot;
        assert.equal(snapshot.current_hand.hand_number, 2);
        const bobStatsBeforeCurrentHand = snapshot.stats.find(item => item.name === 'Bob');
        assert.equal(bobStatsBeforeCurrentHand.total_contributed, 100);
        assert.equal(bobStatsBeforeCurrentHand.total_taken, 200);
        assert.equal(bobStatsBeforeCurrentHand.hands_played, 1);
        const partialNextHand = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'submit_street', expectedRevision: snapshot.game.revision, totalContribution: 20, folded: false },
        });
        assert.equal(partialNextHand.response.status, 200);
        snapshot = partialNextHand.data.snapshot;
        const ended = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'end_game', expectedRevision: snapshot.game.revision },
        });
        assert.equal(ended.response.status, 200);
        assert.equal(ended.data.snapshot.game.status, 'settled');
        assert.equal(ended.data.snapshot.current_hand, null);
        const standAfterEnd = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'stand_up', expectedRevision: ended.data.snapshot.game.revision },
        });
        assert.equal(standAfterEnd.response.status, 409);
        const kickAfterEnd = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'kick_player', seatId: guestSeat.id, expectedRevision: ended.data.snapshot.game.revision },
        });
        assert.equal(kickAfterEnd.response.status, 409);

        const deleted = await request(`/texas-holdem/games/${gameId}`, {
            method: 'DELETE',
            cookie,
        });
        assert.equal(deleted.response.status, 200);
        assert.deepEqual(deleted.data, { deleted: true, id: gameId });
        const deletedView = await request(`/texas-holdem/games/${gameId}`, { cookie });
        assert.equal(deletedView.response.status, 404);
        const deletedPublicView = await request(`/public/texas-holdem/${invite}`);
        assert.equal(deletedPublicView.response.status, 404);

        const loanGame = await request('/texas-holdem/games', { method: 'POST', cookie, body: {
            name: '借贷测试桌', seatCount: 4, initialStack: 10, smallBlind: 5, bigBlind: 10,
        } });
        const deleteWaiting = await request(`/texas-holdem/games/${loanGame.data.id}`, {
            method: 'DELETE',
            cookie,
        });
        assert.equal(deleteWaiting.response.status, 409);
        const loanInvite = loanGame.data.inviteToken;
        const loanJoin = await request(`/public/texas-holdem/${loanInvite}/join`, { method: 'POST', body: { name: 'Bob' } });
        const loanGuestToken = loanJoin.data.participantToken;
        const loanJoinTwo = await request(`/public/texas-holdem/${loanInvite}/join`, { method: 'POST', body: { name: 'Carol' } });
        const loanGuestTokenTwo = loanJoinTwo.data.participantToken;
        const loanSit = await request(`/public/texas-holdem/${loanInvite}/commands`, {
            method: 'POST', body: { command: 'sit_down', participantToken: loanGuestToken, expectedRevision: loanJoinTwo.data.snapshot.game.revision, seatIndex: 1 },
        });
        const loanSitTwo = await request(`/public/texas-holdem/${loanInvite}/commands`, {
            method: 'POST', body: { command: 'sit_down', participantToken: loanGuestTokenTwo, expectedRevision: loanSit.data.snapshot.game.revision, seatIndex: 2 },
        });
        const loanStand = await request(`/public/texas-holdem/${loanInvite}/commands`, {
            method: 'POST', body: { command: 'stand_up', participantToken: loanGuestToken, expectedRevision: loanSitTwo.data.snapshot.game.revision },
        });
        const movedBeforeStart = await request(`/public/texas-holdem/${loanInvite}/commands`, {
            method: 'POST',
            body: { command: 'sit_down', participantToken: loanGuestToken, expectedRevision: loanStand.data.snapshot.game.revision, seatIndex: 3 },
        });
        assert.equal(movedBeforeStart.response.status, 200);
        assert.equal(movedBeforeStart.data.snapshot.seats.find(seat => seat.name === 'Bob').seat_index, 3);
        assert.equal(movedBeforeStart.data.snapshot.seats.find(seat => seat.seat_index === 1).status, 'empty');
        const kicked = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, {
            method: 'POST', cookie,
            body: { command: 'kick_player', expectedRevision: movedBeforeStart.data.snapshot.game.revision, seatId: movedBeforeStart.data.snapshot.seats.find(seat => seat.name === 'Bob').id },
        });
        assert.equal(kicked.response.status, 200);
        const kickedView = await request(`/public/texas-holdem/${loanInvite}?participantToken=${encodeURIComponent(loanGuestToken)}`);
        assert.equal(kickedView.data.mode, 'spectator');
        assert.equal(kickedView.data.seats.find(seat => seat.seat_index === 3).status, 'empty');
        const resatAfterKick = await request(`/public/texas-holdem/${loanInvite}/commands`, {
            method: 'POST',
            body: { command: 'sit_down', participantToken: loanGuestToken, expectedRevision: kicked.data.snapshot.game.revision, seatIndex: 3 },
        });
        assert.equal(resatAfterKick.response.status, 200);
        let loanSnapshot = await request(`/texas-holdem/games/${loanGame.data.id}`, { cookie });
        loanSnapshot = loanSnapshot.data;
        const loanStart = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, { method: 'POST', cookie, body: { command: 'start_game', expectedRevision: loanSnapshot.game.revision } });
        loanSnapshot = loanStart.data.snapshot;
        assert.deepEqual(loanSnapshot.current_hand.positions, {
            button_seat: 0,
            small_blind_seat: 2,
            big_blind_seat: 3,
            under_the_gun_seat: 0,
        });
        const loanHostSeat = loanSnapshot.seats.find(seat => seat.user_id).id;
        const loanGuestSeat = loanSnapshot.seats.find(seat => seat.name === 'Bob').id;
        const loanThirdSeat = loanSnapshot.seats.find(seat => seat.name === 'Carol').id;
        const earlyLoan = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, { method: 'POST', cookie, body: { command: 'propose_loan', expectedRevision: loanSnapshot.game.revision, borrowerSeatId: loanHostSeat, lenderSeatId: loanGuestSeat, amount: 10 } });
        assert.equal(earlyLoan.response.status, 409);
        const movedAfterStart = await request(`/public/texas-holdem/${loanInvite}/commands`, {
            method: 'POST',
            body: { command: 'change_seat', participantToken: loanGuestToken, expectedRevision: loanSnapshot.game.revision, seatIndex: 1 },
        });
        assert.equal(movedAfterStart.response.status, 409);
        const loanHostSubmit = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, { method: 'POST', cookie, body: { command: 'submit_street', expectedRevision: loanSnapshot.game.revision, totalContribution: 10, folded: false } });
        loanSnapshot = loanHostSubmit.data.snapshot;
        const loanGuestSubmit = await request(`/public/texas-holdem/${loanInvite}/commands`, { method: 'POST', body: { command: 'submit_street', participantToken: loanGuestToken, expectedRevision: loanSnapshot.game.revision, totalContribution: 10, folded: false } });
        loanSnapshot = loanGuestSubmit.data.snapshot;
        const loanThirdSubmit = await request(`/public/texas-holdem/${loanInvite}/commands`, { method: 'POST', body: { command: 'submit_street', participantToken: loanGuestTokenTwo, expectedRevision: loanSnapshot.game.revision, totalContribution: 10, folded: false } });
        loanSnapshot = loanThirdSubmit.data.snapshot;
        for (const [route, actorCookie, extra] of [
            [`/texas-holdem/games/${loanGame.data.id}/commands`, cookie, {}],
            [`/public/texas-holdem/${loanInvite}/commands`, null, { participantToken: loanGuestToken }],
            [`/public/texas-holdem/${loanInvite}/commands`, null, { participantToken: loanGuestTokenTwo }],
        ]) {
            const confirmed = await request(route, { method: 'POST', cookie: actorCookie || undefined, body: { command: 'confirm_street', expectedRevision: loanSnapshot.game.revision, ...extra } });
            loanSnapshot = confirmed.data.snapshot;
        }
        const loanDecision = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'street_decision', choice: 'take', expectedRevision: loanSnapshot.game.revision },
        });
        assert.equal(loanDecision.response.status, 200);
        loanSnapshot = loanDecision.data.snapshot;
        for (const [route, actorCookie, extra] of [
            [`/texas-holdem/games/${loanGame.data.id}/commands`, cookie, { amount: 0 }],
            [`/public/texas-holdem/${loanInvite}/commands`, null, { participantToken: loanGuestToken, amount: 10 }],
            [`/public/texas-holdem/${loanInvite}/commands`, null, { participantToken: loanGuestTokenTwo, amount: 20 }],
        ]) {
            const submitted = await request(route, { method: 'POST', cookie: actorCookie || undefined, body: { command: 'submit_take', expectedRevision: loanSnapshot.game.revision, ...extra } });
            loanSnapshot = submitted.data.snapshot;
        }
        for (const [route, actorCookie, extra] of [
            [`/texas-holdem/games/${loanGame.data.id}/commands`, cookie, {}],
            [`/public/texas-holdem/${loanInvite}/commands`, null, { participantToken: loanGuestToken }],
            [`/public/texas-holdem/${loanInvite}/commands`, null, { participantToken: loanGuestTokenTwo }],
        ]) {
            const confirmed = await request(route, { method: 'POST', cookie: actorCookie || undefined, body: { command: 'confirm_take', expectedRevision: loanSnapshot.game.revision, ...extra } });
            assert.equal(confirmed.response.status, 200, JSON.stringify(confirmed.data));
            loanSnapshot = confirmed.data.snapshot;
        }
        assert.equal(loanSnapshot.current_hand.status, 'bankroll_decision');
        const loanBlockedBeforeAdjustment = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, { method: 'POST', cookie, body: { command: 'propose_loan', expectedRevision: loanSnapshot.game.revision, borrowerSeatId: loanHostSeat, lenderSeatId: loanGuestSeat, amount: 10 } });
        assert.equal(loanBlockedBeforeAdjustment.response.status, 409);
        const loanAdjustmentSubmit = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, {
            method: 'POST', cookie,
            body: {
                command: 'submit_stack_adjustment',
                expectedRevision: loanSnapshot.game.revision,
                adjustments: loanSnapshot.current_hand.stack_adjustments.map(adjustment => ({ seatId: adjustment.seat_id, stack: adjustment.proposed_stack })),
            },
        });
        assert.equal(loanAdjustmentSubmit.response.status, 200);
        loanSnapshot = loanAdjustmentSubmit.data.snapshot;
        for (const [route, actorCookie, extra] of [
            [`/texas-holdem/games/${loanGame.data.id}/commands`, cookie, {}],
            [`/public/texas-holdem/${loanInvite}/commands`, null, { participantToken: loanGuestToken }],
            [`/public/texas-holdem/${loanInvite}/commands`, null, { participantToken: loanGuestTokenTwo }],
        ]) {
            const confirmed = await request(route, { method: 'POST', cookie: actorCookie || undefined, body: { command: 'confirm_stack_adjustment', expectedRevision: loanSnapshot.game.revision, ...extra } });
            assert.equal(confirmed.response.status, 200);
            loanSnapshot = confirmed.data.snapshot;
        }
        assert.equal(loanSnapshot.current_hand.stack_adjustment_complete, true);
        const guestCannotInitialize = await request(`/public/texas-holdem/${loanInvite}/commands`, { method: 'POST', body: { command: 'propose_loan', participantToken: loanGuestToken, expectedRevision: loanSnapshot.game.revision, borrowerSeatId: loanHostSeat, lenderSeatId: loanGuestSeat, amount: 10 } });
        assert.equal(guestCannotInitialize.response.status, 403);
        const proposedLoan = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, { method: 'POST', cookie, body: { command: 'propose_loan', expectedRevision: loanSnapshot.game.revision, borrowerSeatId: loanHostSeat, lenderSeatId: loanGuestSeat, amount: 10 } });
        assert.equal(proposedLoan.response.status, 200);
        loanSnapshot = proposedLoan.data.snapshot;
        const hostCannotConfirm = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, { method: 'POST', cookie, body: { command: 'confirm_loan', expectedRevision: loanSnapshot.game.revision } });
        assert.equal(hostCannotConfirm.response.status, 403);
        const lenderConfirmed = await request(`/public/texas-holdem/${loanInvite}/commands`, { method: 'POST', body: { command: 'confirm_loan', participantToken: loanGuestToken, expectedRevision: loanSnapshot.game.revision } });
        assert.equal(lenderConfirmed.response.status, 200);
        loanSnapshot = lenderConfirmed.data.snapshot;
        const otherPlayerConfirmed = await request(`/public/texas-holdem/${loanInvite}/commands`, { method: 'POST', body: { command: 'confirm_loan', participantToken: loanGuestTokenTwo, expectedRevision: loanSnapshot.game.revision } });
        assert.equal(otherPlayerConfirmed.response.status, 200);
        assert.equal(otherPlayerConfirmed.data.snapshot.current_hand, null);
        const loanNext = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'start_next_hand', expectedRevision: otherPlayerConfirmed.data.snapshot.game.revision },
        });
        assert.equal(loanNext.response.status, 200);
        assert.equal(loanNext.data.snapshot.current_hand.hand_number, 2);
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('texas holdem three-handed: a preflop fold does not block later street review', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-texas-holdem-fold-'));
    const dbPath = path.join(tempDir, 'texas-holdem.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`).run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    db.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    delete require.cache[require.resolve('../db')];
    delete require.cache[require.resolve('../app')];
    const app = require('../app');
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const request = async (route, { method = 'GET', body, cookie } = {}) => {
        const response = await fetch(`${baseUrl}${route}`, {
            method,
            headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        return { response, data: await response.json() };
    };

    try {
        const login = await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } });
        const cookie = cookieFrom(login.response);
        const created = await request('/texas-holdem/games', { method: 'POST', cookie, body: { name: '三人桌', seatCount: 3, initialStack: 1000, smallBlind: 10, bigBlind: 20 } });
        const gameId = created.data.id;
        const invite = created.data.inviteToken;
        const tokens = {};
        for (const [name, seatIndex] of [['Bob', 1], ['Cara', 2]]) {
            const joined = await request(`/public/texas-holdem/${invite}/join`, { method: 'POST', body: { name } });
            tokens[name] = joined.data.participantToken;
            const sat = await request(`/public/texas-holdem/${invite}/commands`, { method: 'POST', body: { command: 'sit_down', participantToken: tokens[name], expectedRevision: joined.data.snapshot.game.revision, seatIndex } });
            assert.equal(sat.response.status, 200);
        }
        let snapshot = (await request(`/texas-holdem/games/${gameId}`, { cookie })).data;
        const send = async (name, command, payload = {}) => {
            const route = name === 'Alice' ? `/texas-holdem/games/${gameId}/commands` : `/public/texas-holdem/${invite}/commands`;
            const body = { command, expectedRevision: snapshot.game.revision, ...(name === 'Alice' ? {} : { participantToken: tokens[name] }), ...payload };
            const result = await request(route, { method: 'POST', cookie: name === 'Alice' ? cookie : undefined, body });
            assert.equal(result.response.status, 200, `${name} ${command}: ${result.data.error || ''}`);
            snapshot = result.data.snapshot;
        };

        // Alice 按钮，Bob 小盲，Cara 大盲；Bob 翻牌前弃牌
        await send('Alice', 'start_game');
        await send('Alice', 'submit_street', { totalContribution: 20 });
        await send('Bob', 'submit_street', { totalContribution: 10, folded: true });
        await send('Cara', 'submit_street', { totalContribution: 20 });
        assert.equal(snapshot.current_hand.status, 'street_review');
        for (const name of ['Alice', 'Bob', 'Cara']) await send(name, 'confirm_street');
        await send('Alice', 'street_decision', { choice: 'next' });
        assert.equal(snapshot.current_hand.current_street, 'flop');
        assert.deepEqual(snapshot.current_hand.current_entries.map(entry => entry.name).sort(), ['Alice', 'Cara']);

        // 翻牌只有未弃牌的两人提交/确认，弃牌的 Bob 不再阻塞复核
        await send('Alice', 'submit_street', { totalContribution: 0 });
        await send('Cara', 'submit_street', { totalContribution: 0 });
        assert.equal(snapshot.current_hand.status, 'street_review');
        await send('Alice', 'confirm_street');
        await send('Cara', 'confirm_street');
        await send('Alice', 'street_decision', { choice: 'take' });
        assert.equal(snapshot.current_hand.status, 'take_entry');
        await send('Alice', 'submit_take', { amount: 50 });
        await send('Cara', 'submit_take', { amount: 0 });
        await send('Alice', 'confirm_take');
        await send('Cara', 'confirm_take');
        assert.equal(snapshot.current_hand.status, 'bankroll_decision');
        assert.equal(snapshot.seats.find(seat => seat.name === 'Alice').current_stack, 1030);
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
