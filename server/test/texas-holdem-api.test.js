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

        const stale = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST', cookie,
            body: { command: 'heartbeat', expectedRevision: snapshot.game.revision - 1 },
        });
        assert.equal(stale.response.status, 409);

        const hostSubmit = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST', cookie,
            body: { command: 'submit_street', expectedRevision: snapshot.game.revision, contribution: 100, folded: false },
        });
        assert.equal(hostSubmit.response.status, 200);
        snapshot = hostSubmit.data.snapshot;

        const guestSubmit = await request(`/public/texas-holdem/${invite}/commands`, {
            method: 'POST', body: { command: 'submit_street', participantToken: guestToken, expectedRevision: snapshot.game.revision, contribution: 100, folded: false },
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

        const takeCommands = [
            [`/texas-holdem/games/${gameId}/commands`, cookie, { amount: 0 }],
            [`/public/texas-holdem/${invite}/commands`, null, { participantToken: guestToken, amount: 230 }],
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
        assert.equal(snapshot.stats.find(item => item.name === 'Bob').total_taken, 230);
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
        const partialNextHand = await request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST',
            cookie,
            body: { command: 'submit_street', expectedRevision: snapshot.game.revision, contribution: 10, folded: false },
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

        const loanGame = await request('/texas-holdem/games', { method: 'POST', cookie, body: {
            name: '借贷测试桌', seatCount: 4, initialStack: 10, smallBlind: 5, bigBlind: 10,
        } });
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
        const loanHostSubmit = await request(`/texas-holdem/games/${loanGame.data.id}/commands`, { method: 'POST', cookie, body: { command: 'submit_street', expectedRevision: loanSnapshot.game.revision, contribution: 10, folded: false } });
        loanSnapshot = loanHostSubmit.data.snapshot;
        const loanGuestSubmit = await request(`/public/texas-holdem/${loanInvite}/commands`, { method: 'POST', body: { command: 'submit_street', participantToken: loanGuestToken, expectedRevision: loanSnapshot.game.revision, contribution: 0, folded: false } });
        loanSnapshot = loanGuestSubmit.data.snapshot;
        const loanThirdSubmit = await request(`/public/texas-holdem/${loanInvite}/commands`, { method: 'POST', body: { command: 'submit_street', participantToken: loanGuestTokenTwo, expectedRevision: loanSnapshot.game.revision, contribution: 5, folded: false } });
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
