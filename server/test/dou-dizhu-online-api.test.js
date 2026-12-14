const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { initializeFreshDatabase } = require('../migrations');
const bot = require('../dou-dizhu-bot');
const engine = require('../dou-dizhu-online');

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

// 视图里出现的所有牌号（手牌、出牌记录、底牌、上一手）
function cardIdsIn(value) {
    const ids = [];
    JSON.stringify(value, (key, item) => {
        if (['cards', 'bottom_cards', 'remaining_cards'].includes(key) && Array.isArray(item)) ids.push(...item);
        return item;
    });
    return ids;
}

// 断言：视图里除了自己的手牌外，只出现已经公开的牌（出过的牌、亮出的底牌、结束后的剩余手牌）
function assertNoHiddenCards(table, viewerSeat, label) {
    if (!table) return;
    const allowed = new Set(viewerSeat === null ? [] : table.me.cards);
    table.hand.history.forEach(item => (item.cards || []).forEach(card => allowed.add(card)));
    (table.hand.bottom_cards || []).forEach(card => allowed.add(card));
    table.seats.forEach(seat => (seat.remaining_cards || []).forEach(card => allowed.add(card)));
    if (table.hand.status !== 'finished') table.seats.forEach(seat => assert.equal(seat.remaining_cards, undefined, label));
    cardIdsIn(table).forEach(card => assert.ok(allowed.has(card), `${label}: 牌 ${card} 不应可见`));
    if (viewerSeat === null) assert.equal(table.me, null, label);
}

test('online dou dizhu: lobby, privacy, bots, turn order, scoring and guest rules', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-ddz-online-'));
    const dbPath = path.join(tempDir, 'ddz.db');
    const setup = new Database(dbPath);
    setup.pragma('foreign_keys = ON');
    setup.transaction(() => initializeFreshDatabase(setup))();
    const insertUser = setup.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    insertUser.run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    insertUser.run('bob', bcrypt.hashSync('password123', 4), 'Bob');
    setup.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    process.env.DOU_DIZHU_BOT_DELAY_MS = '0';
    process.env.DOU_DIZHU_RESULT_DELAY_MS = '600000';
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
    const reader = new Database(dbPath, { readonly: true });
    const latestState = gameId => JSON.parse(reader.prepare(`SELECT state_json FROM dou_dizhu_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(gameId).state_json);

    const originalDecide = bot.decide;
    const botViews = [];
    bot.decide = (view, level) => {
        botViews.push(JSON.parse(JSON.stringify(view)));
        return originalDecide(view, level);
    };

    try {
        const alice = cookieFrom((await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } })).response);
        const bob = cookieFrom((await request('/login', { method: 'POST', body: { username: 'bob', password: 'password123' } })).response);

        assert.equal((await request('/dou-dizhu/online/games', { method: 'POST', body: {} })).response.status, 401);
        assert.equal((await request('/dou-dizhu/online/games', { method: 'POST', cookie: alice, body: { turnSeconds: 20 } })).response.status, 400);
        assert.equal((await request('/dou-dizhu/online/games', { method: 'POST', cookie: alice, body: { scoreMode: 'winner_only', doublingEnabled: true } })).response.status, 400);
        assert.equal((await request('/dou-dizhu/online/games', { method: 'POST', cookie: alice, body: { variant: 'wild' } })).response.status, 400);

        const created = await request('/dou-dizhu/online/games', { method: 'POST', cookie: alice, body: { variant: 'classic', defaultBaseScore: 2 } });
        assert.equal(created.response.status, 201);
        const gameId = created.data.id;
        const invite = created.data.inviteToken;
        assert.ok(invite.length >= 24);

        // 非成员、线下接口一律拒绝
        assert.equal((await request(`/dou-dizhu/online/games/${gameId}`, { cookie: bob })).response.status, 404);
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { cookie: bob })).response.status, 404);
        assert.equal((await request(`/dou-dizhu/games/${gameId}/settle`, { method: 'POST', cookie: alice })).response.status, 409);
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { method: 'PUT', cookie: alice, body: { extraMultiplierEnabled: true } })).response.status, 409);
        assert.equal((await request('/public/dou-dizhu/not-a-real-invite-token-123')).response.status, 404);

        const lobby = await request(`/dou-dizhu/online/games/${gameId}`, { cookie: alice });
        assert.equal(lobby.data.game.online_status, 'lobby');
        assert.equal(lobby.data.viewer.kind, 'owner');
        assert.equal(lobby.data.players.length, 1);
        assert.equal(lobby.data.players[0].name, 'Alice');
        assert.equal(lobby.data.table, null);

        const spectatorLobby = await request(`/public/dou-dizhu/${invite}`);
        assert.equal(spectatorLobby.data.viewer.kind, 'spectator');
        assert.equal(spectatorLobby.data.logged_in, false);

        // 游客坐 1 号位
        assert.equal((await request(`/public/dou-dizhu/${invite}/join`, { method: 'POST', body: { name: '', seatIndex: 1 } })).response.status, 400);
        const guestJoin = await request(`/public/dou-dizhu/${invite}/join`, { method: 'POST', body: { name: '小游客', seatIndex: 1 } });
        assert.equal(guestJoin.response.status, 201);
        const guestToken = guestJoin.data.participantToken;
        assert.equal(guestJoin.data.snapshot.viewer.seat_index, 1);
        assert.equal((await request(`/public/dou-dizhu/${invite}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 1 } })).response.status, 409);

        const guestCommand = (body) => request(`/public/dou-dizhu/${invite}/commands`, { method: 'POST', body: { ...body, participantToken: guestToken } });
        const aliceCommand = (body) => request(`/dou-dizhu/online/games/${gameId}/commands`, { method: 'POST', cookie: alice, body });
        let revision = guestJoin.data.snapshot.game.revision;

        assert.equal((await aliceCommand({ command: 'add_bot', seatIndex: 2, level: 'hard', expectedRevision: revision - 1 })).response.status, 409);
        assert.equal((await guestCommand({ command: 'add_bot', seatIndex: 2, level: 'hard', expectedRevision: revision })).response.status, 403);
        assert.equal((await aliceCommand({ command: 'start', expectedRevision: revision })).response.status, 409);
        const added = await aliceCommand({ command: 'add_bot', seatIndex: 2, level: 'hard', expectedRevision: revision });
        assert.equal(added.response.status, 200);
        assert.equal(added.data.snapshot.players[2].is_bot, true);
        revision = added.data.revision;
        assert.equal((await guestCommand({ command: 'start', expectedRevision: revision })).response.status, 403);
        const started = await aliceCommand({ command: 'start', expectedRevision: revision });
        assert.equal(started.response.status, 200);
        assert.equal(started.data.snapshot.game.online_status, 'playing');
        assert.equal((await request(`/public/dou-dizhu/${invite}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 2 } })).response.status, 409);

        // 打完一整把：真人（alice 0 号、游客 1 号）也按普通电脑的建议操作
        const views = {
            0: () => request(`/dou-dizhu/online/games/${gameId}`, { cookie: alice }),
            1: () => request(`/public/dou-dizhu/${invite}?participantToken=${encodeURIComponent(guestToken)}`),
        };
        let finished = null;
        let illegalChecked = false;
        for (let step = 0; step < 200 && !finished; step += 1) {
            const [a, g, s] = await Promise.all([views[0](), views[1](), request(`/public/dou-dizhu/${invite}`)]);
            assertNoHiddenCards(a.data.table, 0, 'alice');
            assertNoHiddenCards(g.data.table, 1, 'guest');
            assertNoHiddenCards(s.data.table, null, 'spectator');
            const state = latestState(gameId);
            // API 下发的就是 buildSeatView 的结果（电脑决策使用同一个函数）
            assert.deepEqual(a.data.table, engine.buildSeatView(state, 0));
            assert.deepEqual(g.data.table, engine.buildSeatView(state, 1));
            assert.deepEqual(s.data.table, engine.buildSeatView(state, null));
            if (a.data.table.hand.status === 'finished') { finished = a.data; break; }
            const current = a.data.table.hand.current_seat;
            const status = a.data.table.hand.status;
            const actors = status === 'doubling' ? [0, 1].filter(seat => a.data.table.seats[seat].doubled === null) : [current];
            for (const seat of actors.filter(item => item === 0 || item === 1)) {
                const own = seat === 0 ? a.data : g.data;
                const send = seat === 0 ? aliceCommand : guestCommand;
                const other = seat === 0 ? guestCommand : aliceCommand;
                if (!illegalChecked && status === 'playing') {
                    const wrong = await other({ command: 'pass', expectedRevision: own.game.revision });
                    assert.equal(wrong.response.status, 409);
                    const stale = await send({ command: 'pass', expectedRevision: own.game.revision - 1 });
                    assert.equal(stale.response.status, 409);
                    illegalChecked = true;
                }
                if (status === 'playing') {
                    assert.ok(own.hints.length > 0 || own.table.hand.lead, '首出时一定有出牌提示');
                    own.hints.forEach(hint => hint.cards.forEach(card => assert.ok(own.table.me.cards.includes(card))));
                }
                const decision = originalDecide(own.table, 'normal');
                const { reason, action, ...rest } = decision;
                void reason;
                const result = await send({ command: action, ...rest, expectedRevision: own.game.revision });
                assert.equal(result.response.status, 200, JSON.stringify(result.data));
                break;
            }
        }
        assert.ok(finished, '一把应该能打完');
        assert.ok(illegalChecked);
        assert.equal(finished.table.seats.every(seat => Array.isArray(seat.remaining_cards)), true);
        assert.equal(finished.summary.round_count, 1);
        const totals = finished.summary.players.map(item => item.current_score);
        assert.equal(totals.reduce((sum, value) => sum + value, 0), 0, '三人互补记分总和为 0');
        const finalState = latestState(gameId);
        const lastRound = finished.summary.last_round;
        assert.equal(lastRound.base_score, finalState.bidValue * 2);
        assert.equal(lastRound.winner_camp, finalState.winnerCamp);
        assert.equal(lastRound.spring_type, finalState.springType);
        assert.equal(lastRound.bomb_total, finalState.bombUnits.reduce((sum, value) => sum + value, 0));
        const detail = await request(`/dou-dizhu/games/${gameId}`, { cookie: alice });
        assert.equal(detail.data.rounds.length, 1);
        assert.equal(detail.data.game.play_mode, 'online');
        assert.equal((await request(`/dou-dizhu/games/${gameId}/rounds/${detail.data.rounds[0].id}`, { method: 'DELETE', cookie: alice })).response.status, 409);

        // 电脑每次决策的输入，与按出牌记录重放到那一刻时 buildSeatView 给 2 号座位的视图完全一致
        const botSeatViews = botViews.filter(view => view.me.seat_index === 2);
        assert.ok(botSeatViews.length > 0);
        const replay = engine.createHandState({ variant: 'classic', firstBidder: finalState.firstBidder });
        replay.hands = finalState.dealtHands.map(cards => cards.slice());
        replay.dealtHands = finalState.dealtHands.map(cards => cards.slice());
        replay.bottom = finalState.bottom.slice();
        let botIndex = 0;
        for (const entry of finalState.history) {
            if (entry.action === 'timeout') { replay.history.push({ ...entry }); continue; }
            if (entry.seat_index === 2 && entry.actor === 'bot') {
                assert.deepEqual(botSeatViews[botIndex], engine.buildSeatView(replay, 2), `第 ${botIndex + 1} 次电脑决策的输入`);
                assertNoHiddenCards(botSeatViews[botIndex], 2, 'bot');
                botIndex += 1;
            }
            const action = { action: entry.action, value: entry.value, cards: entry.cards, comboKey: entry.combo?.key };
            engine.applyAction(replay, entry.seat_index, action, { actor: entry.actor, reason: entry.reason });
        }
        assert.equal(botIndex, botSeatViews.length);
        assert.deepEqual(replay.hands, finalState.hands);

        // 一把结束后不倒计时自动开下一把；游客无权开下一把；房主点「下一把」开启第 2 把
        let snapshot = (await views[0]()).data;
        assert.equal(snapshot.hand.next_hand_at_ms, null);
        const guestNext = await guestCommand({ command: 'next_hand', expectedRevision: snapshot.game.revision });
        assert.equal(guestNext.response.status, 403);
        const hostNext = await aliceCommand({ command: 'next_hand', expectedRevision: snapshot.game.revision });
        assert.equal(hostNext.response.status, 200);
        assert.equal(hostNext.data.snapshot.hand.number, finished.hand.number + 1);
        assert.notEqual(hostNext.data.snapshot.table.hand.status, 'finished');

        // 托管：手动开启后由电脑代打，自己再出手即恢复
        snapshot = hostNext.data.snapshot;
        const autoOn = await guestCommand({ command: 'set_auto', on: true, expectedRevision: snapshot.game.revision });
        assert.equal(autoOn.data.snapshot.players[1].auto_play, true);
        const autoOff = await guestCommand({ command: 'set_auto', on: false, expectedRevision: autoOn.data.snapshot.game.revision });
        assert.equal(autoOff.data.snapshot.players[1].auto_play, false);

        // 超时即托管：直接用服务层把时间拨到截止之后
        const { createOnlineService } = require('../dou-dizhu-online-routes');
        const serviceDb = new Database(dbPath);
        serviceDb.pragma('foreign_keys = ON');
        const service = createOnlineService(serviceDb);
        const beforeTimeout = service.buildResponse(gameId, { userId: null, participantToken: guestToken });
        const humanTurn = beforeTimeout.hand.deadline_ms;
        assert.ok(humanTurn, '电脑立即行动后应轮到真人，并有截止时间');
        {
            const waiting = beforeTimeout.table.hand.status === 'doubling'
                ? [0, 1].filter(seat => beforeTimeout.table.seats[seat].doubled === null)
                : [beforeTimeout.table.hand.current_seat];
            const later = service.buildResponse(gameId, { userId: null, participantToken: guestToken }, humanTurn + 1);
            waiting.filter(seat => seat !== 2).forEach(seat => assert.equal(later.players[seat].auto_play, true, `座位 ${seat} 超时后应进入托管`));
            // 托管一律不叫：叫分阶段超时后可能三家都不叫而重新发牌（新开一把），所以到这局的每一把记录里找“超时”
            const timedOut = serviceDb.prepare('SELECT state_json FROM dou_dizhu_online_hands WHERE game_id = ?').all(gameId)
                .some(row => JSON.parse(row.state_json).history.some(item => item.action === 'timeout'));
            assert.ok(timedOut || later.table.hand.history.some(item => item.action === 'timeout'));
        }
        serviceDb.close();

        // 结束牌局：只有创建者能结束，结束后只读
        snapshot = (await views[0]()).data;
        assert.equal((await guestCommand({ command: 'end_game', expectedRevision: snapshot.game.revision })).response.status, 403);
        const ended = await aliceCommand({ command: 'end_game', expectedRevision: snapshot.game.revision });
        assert.equal(ended.response.status, 200);
        assert.equal(ended.data.snapshot.game.status, 'settled');
        assert.deepEqual(ended.data.snapshot.hints, []);
        assert.equal((await aliceCommand({ command: 'pass', expectedRevision: ended.data.snapshot.game.revision })).response.status, 409);

        // 仅登录用户可坐下 + 轮换邀请链接
        const loginOnly = await request('/dou-dizhu/online/games', { method: 'POST', cookie: alice, body: { allowGuests: false, variant: 'laizi', doublingEnabled: true, turnSeconds: 30 } });
        const invite2 = loginOnly.data.inviteToken;
        assert.equal((await request(`/public/dou-dizhu/${invite2}/join`, { method: 'POST', body: { name: '游客', seatIndex: 1 } })).response.status, 403);
        const bobJoin = await request(`/public/dou-dizhu/${invite2}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 2 } });
        assert.equal(bobJoin.response.status, 201);
        assert.equal(bobJoin.data.participantToken, null);
        assert.equal(bobJoin.data.snapshot.players.find(player => player.seat_index === 2).name, 'Bob');
        assert.equal((await request(`/dou-dizhu/online/games/${loginOnly.data.id}`, { cookie: bob })).data.viewer.kind, 'player');
        const bobList = await request('/dou-dizhu/games', { cookie: bob });
        assert.deepEqual(bobList.data.map(game => [game.id, game.is_owner]), [[loginOnly.data.id, false]]);
        let rev2 = bobJoin.data.snapshot.game.revision;
        const bobLeave = await request(`/dou-dizhu/online/games/${loginOnly.data.id}/commands`, { method: 'POST', cookie: bob, body: { command: 'leave_seat', expectedRevision: rev2 } });
        assert.equal(bobLeave.response.status, 200);
        rev2 = bobLeave.data.revision;
        assert.equal((await request(`/dou-dizhu/online/games/${loginOnly.data.id}`, { cookie: bob })).response.status, 404);
        const rotated = await request(`/dou-dizhu/online/games/${loginOnly.data.id}/commands`, { method: 'POST', cookie: alice, body: { command: 'rotate_invite', expectedRevision: rev2 } });
        assert.equal(rotated.response.status, 200);
        assert.equal((await request(`/public/dou-dizhu/${invite2}`)).response.status, 404);
        assert.equal((await request(`/public/dou-dizhu/${rotated.data.inviteToken}`)).response.status, 200);

        // 删除整局级联清理线上数据
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { method: 'DELETE', cookie: alice })).response.status, 200);
        assert.equal(reader.prepare(`SELECT COUNT(*) AS count FROM dou_dizhu_online_hands WHERE game_id = ?`).get(gameId).count, 0);
    } finally {
        bot.decide = originalDecide;
        reader.close();
        await new Promise(resolve => server.close(resolve));
        delete process.env.DOU_DIZHU_BOT_DELAY_MS;
        delete process.env.DOU_DIZHU_RESULT_DELAY_MS;
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('two bots and one human can play several full hands with laizi and doubling', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-ddz-bots-'));
    const db = new Database(path.join(tempDir, 'bots.db'));
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('solo', 'x', 'user', '独行侠')`).run();
    process.env.DOU_DIZHU_BOT_DELAY_MS = '1000';
    process.env.DOU_DIZHU_RESULT_DELAY_MS = '5000';
    const { createOnlineService } = require('../dou-dizhu-online-routes');
    const service = createOnlineService(db);
    try {
        const { id } = service.createGame({ userId: 1, nickname: '独行侠' }, { variant: 'laizi', doublingEnabled: true });
        const me = { userId: 1 };
        let now = 1_000_000;
        let snap = service.buildResponse(id, me, now);
        service.executeCommand(id, me, { command: 'add_bot', seatIndex: 1, level: 'easy', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, me, now);
        service.executeCommand(id, me, { command: 'add_bot', seatIndex: 2, level: 'normal', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, me, now);
        service.executeCommand(id, me, { command: 'start', expectedRevision: snap.game.revision }, now);
        let rounds = 0;
        for (let step = 0; step < 3000 && rounds < 3; step += 1) {
            now += 400;
            snap = service.buildResponse(id, me, now);
            assertNoHiddenCards(snap.table, 0, 'solo');
            const hand = snap.table.hand;
            if (hand.status === 'finished') {
                rounds = snap.summary.round_count;
                if (rounds < 3) {
                    service.executeCommand(id, me, { command: 'next_hand', expectedRevision: snap.game.revision }, now);
                }
                continue;
            }
            const myTurn = (hand.status === 'doubling' && snap.table.seats[0].doubled === null)
                || ((hand.status === 'bidding' || hand.status === 'playing') && hand.current_seat === 0);
            if (!myTurn) continue;
            const { reason, action, ...rest } = bot.decide(snap.table, 'hard');
            void reason;
            service.executeCommand(id, me, { command: action, ...rest, expectedRevision: snap.game.revision }, now);
        }
        assert.ok(rounds >= 3, `应打完至少 3 把，实际 ${rounds}`);
        const total = snap.summary.players.reduce((sum, item) => sum + item.current_score, 0);
        assert.equal(total, 0);
        const doubles = db.prepare(`SELECT SUM(extra_double_count) AS total FROM dou_dizhu_round_bombs`).get().total;
        assert.ok(doubles >= 0);
    } finally {
        delete process.env.DOU_DIZHU_BOT_DELAY_MS;
        delete process.env.DOU_DIZHU_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('a seated player can pause: bots, timeouts and the next hand all wait, and resume shifts the clock', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-ddz-pause-'));
    const db = new Database(path.join(tempDir, 'pause.db'));
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('solo', 'x', 'user', '独行侠')`).run();
    process.env.DOU_DIZHU_BOT_DELAY_MS = '1000';
    const { createOnlineService } = require('../dou-dizhu-online-routes');
    const service = createOnlineService(db);
    try {
        const { id } = service.createGame({ userId: 1, nickname: '独行侠' }, {});
        const me = { userId: 1 };
        let now = 2_000_000;
        let snap = service.buildResponse(id, me, now);
        assert.throws(() => service.executeCommand(id, me, { command: 'pause', expectedRevision: snap.game.revision }, now), /还没开始/);
        service.executeCommand(id, me, { command: 'add_bot', seatIndex: 1, expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, me, now);
        service.executeCommand(id, me, { command: 'add_bot', seatIndex: 2, expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, me, now);
        service.executeCommand(id, me, { command: 'start', expectedRevision: snap.game.revision }, now);
        // 让到真人（座位 0）的回合
        for (let step = 0; step < 50; step += 1) {
            snap = service.buildResponse(id, me, now);
            if (snap.table.hand.current_seat === 0) break;
            now += 1100;
        }
        assert.equal(snap.table.hand.current_seat, 0);
        const deadline = snap.hand.deadline_ms;
        const historyLength = snap.table.hand.history.length;
        service.executeCommand(id, me, { command: 'pause', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, me, now);
        assert.equal(snap.game.paused, true);
        assert.equal(snap.game.paused_by, '独行侠');
        assert.throws(() => service.executeCommand(id, me, { command: 'pause', expectedRevision: snap.game.revision }, now), /已经暂停/);
        assert.throws(() => service.executeCommand(id, me, { command: 'bid', value: 3, expectedRevision: snap.game.revision }, now), /已暂停/);
        // 暂停期间远超截止时间：不超时、不托管、不推进
        const later = now + 10 * 60 * 1000;
        snap = service.buildResponse(id, me, later);
        assert.equal(snap.table.hand.history.length, historyLength);
        assert.equal(snap.players[0].auto_play, false);
        service.executeCommand(id, me, { command: 'resume', expectedRevision: snap.game.revision }, later);
        snap = service.buildResponse(id, me, later);
        assert.equal(snap.game.paused, false);
        assert.equal(snap.hand.deadline_ms, deadline + 10 * 60 * 1000, '截止时间按暂停时长顺延');
        assert.equal(snap.table.hand.current_seat, 0);
        assert.throws(() => service.executeCommand(id, me, { command: 'resume', expectedRevision: snap.game.revision }, later), /没有暂停/);
    } finally {
        delete process.env.DOU_DIZHU_BOT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('pause, resume and cancel auto-play still work while bots keep moving; stale plays are still rejected', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-ddz-intent-'));
    const db = new Database(path.join(tempDir, 'intent.db'));
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    process.env.DOU_DIZHU_BOT_DELAY_MS = '1000';
    process.env.DOU_DIZHU_RESULT_DELAY_MS = '5000';
    const { createOnlineService } = require('../dou-dizhu-online-routes');
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, {});
        let now = 3_000_000;
        let snap = service.buildResponse(id, host, now);
        [1, 2].forEach(seatIndex => {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        });
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        service.executeCommand(id, host, { command: 'set_auto', on: true, expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        const seen = snap.game.revision;

        // 三个座位都在自动出牌：点击到达时电脑已经又出了牌，暂停仍然成功
        now += 1500;
        service.executeCommand(id, host, { command: 'pause', expectedRevision: seen }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.paused, true, '旧 revision 也能暂停');
        assert.ok(snap.game.revision > seen + 1, '期间电脑确实推进过');
        service.executeCommand(id, host, { command: 'resume', expectedRevision: seen }, now);
        now += 5000;
        service.executeCommand(id, host, { command: 'set_auto', on: false, expectedRevision: seen }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.players.find(seat => seat.seat_index === 0).auto_play, false, '取消托管成功');

        // 请求里顺带推进之前的 revision 仍可用于出牌：玩家看到的就是那个局面
        const later = now + 60_000;
        const before = service.buildResponse(id, host, now).game.revision;
        const hand = db.prepare(`SELECT state_json FROM dou_dizhu_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(id);
        const state = JSON.parse(hand.state_json);
        if (state.status === 'playing' && state.currentSeat === 0 && state.lead && state.lead.seat_index !== 0) {
            service.executeCommand(id, host, { command: 'pass', expectedRevision: before }, now);
        }
        // 出牌仍受乐观锁保护：拿很旧的 revision 出牌被拒
        service.buildResponse(id, host, later);
        assert.throws(() => service.executeCommand(id, host, { command: 'pass', expectedRevision: seen }, later), /状态已更新/);
    } finally {
        delete process.env.DOU_DIZHU_BOT_DELAY_MS;
        delete process.env.DOU_DIZHU_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('the landlord can surrender after the second play: farmers win, their held bombs are recorded, others are refused', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-ddz-surrender-'));
    const db = new Database(path.join(tempDir, 'surrender.db'));
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('friend', 'x', 'user', '朋友')`).run();
    process.env.DOU_DIZHU_BOT_DELAY_MS = '600000';
    const { createOnlineService } = require('../dou-dizhu-online-routes');
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const friend = { userId: 2 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, {});
        const now = 5_000_000;
        service.join(service.getGame(id), { user: { userId: 2 }, seatIndex: 1 });
        let snap = service.buildResponse(id, host, now);
        service.executeCommand(id, host, { command: 'add_bot', seatIndex: 2, level: 'normal', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);

        // 改写成确定的局面：房主（座位 0）是地主，已经出过两手，轮到朋友；朋友手里有 8888，电脑手里有王炸
        const c = (rank, suit = 0) => (rank === 16 ? 52 : rank === 17 ? 53 : (rank - 3) * 4 + suit);
        const hand = db.prepare(`SELECT id, state_json FROM dou_dizhu_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(id);
        const state = JSON.parse(hand.state_json);
        Object.assign(state, {
            status: 'playing', landlordSeat: 0, bidValue: 2, currentSeat: 1, doubles: [0, 0, 0], canDouble: [false, false, false],
            hands: [[c(4), c(5), c(14), c(14, 1), c(14, 2), c(14, 3)], [c(8), c(8, 1), c(8, 2), c(8, 3), c(6)], [c(16), c(17), c(7)]],
            lead: { seat_index: 0, cards: [c(3)], combo: { type: 'single', mainRank: 3, length: 1, size: 1, key: 'single:3:1', label: '3' } },
            playCounts: [2, 0, 0], bombUnits: [0, 0, 0], passCount: 0,
        });
        db.prepare(`UPDATE dou_dizhu_online_hands SET status = 'playing', current_seat = 1, state_json = ? WHERE id = ?`).run(JSON.stringify(state), hand.id);
        db.prepare(`UPDATE dou_dizhu_games SET revision = revision + 1 WHERE id = ?`).run(id);
        snap = service.buildResponse(id, host, now);
        const stale = snap.game.revision - 1;

        assert.throws(() => service.executeCommand(id, friend, { command: 'surrender', expectedRevision: snap.game.revision }, now), /只有地主/);
        // 旧 revision 也能投降（意图命令）
        service.executeCommand(id, host, { command: 'surrender', expectedRevision: stale }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.table.hand.status, 'finished');
        assert.equal(snap.table.hand.winner_camp, 'farmers');
        assert.deepEqual(snap.table.hand.surrender, { seat_index: 0, held_bomb_units: [0, 1, 1] });
        const round = db.prepare(`SELECT id, winner_camp, spring_type, base_score FROM dou_dizhu_rounds WHERE game_id = ?`).get(id);
        assert.equal(round.winner_camp, 'farmers');
        assert.equal(round.spring_type, 'none');
        const bombs = db.prepare(`
            SELECT p.seat_index, b.bomb_count FROM dou_dizhu_round_bombs b JOIN dou_dizhu_players p ON p.id = b.player_id
            WHERE b.round_id = ? ORDER BY p.seat_index
        `).all(round.id).map(row => row.bomb_count);
        assert.deepEqual(bombs, [0, 1, 1], '地主手里的 AAAA 不算，农民手里的 8888 和王炸算');
        assert.throws(() => service.executeCommand(id, host, { command: 'surrender', expectedRevision: snap.game.revision }, now), /不是出牌阶段/);
    } finally {
        delete process.env.DOU_DIZHU_BOT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('owner can update turn_seconds in lobby and mid-game, adjusting current deadline immediately', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-ddz-settings-'));
    const db = new Database(path.join(tempDir, 'settings.db'));
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('friend', 'x', 'user', '朋友')`).run();
    process.env.DOU_DIZHU_BOT_DELAY_MS = '1000';
    const { createOnlineService } = require('../dou-dizhu-online-routes');
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const friend = { userId: 2 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, { turnSeconds: 15 });
        let now = 6_000_000;
        service.join(service.getGame(id), { user: { userId: 2 }, seatIndex: 1 });
        let snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 15);

        // 非房主禁止修改；非法时限 400
        assert.throws(() => service.executeCommand(id, friend, { command: 'update_settings', turnSeconds: 30, expectedRevision: snap.game.revision }, now), /只有创建者/);
        assert.throws(() => service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 45, expectedRevision: snap.game.revision }, now), /15、30 或 60/);

        // 大厅中房主可修改
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 30, expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 30);

        service.executeCommand(id, host, { command: 'add_bot', seatIndex: 2, level: 'normal', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);

        // 推进到轮到真人
        for (let step = 0; step < 10; step += 1) {
            snap = service.buildResponse(id, host, now);
            if (snap.hand.deadline_ms !== null) break;
            now += 1100;
        }
        assert.ok(snap.hand.deadline_ms !== null, '应轮到真人');
        const initialDeadline = snap.hand.deadline_ms;

        // 思考 10 秒后，房主把 30 秒延长到 60 秒（旧 revision 也能改）：当前截止时间立即顺延 +30 秒
        now += 10_000;
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 60, expectedRevision: 0 }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 60);
        assert.equal(snap.hand.deadline_ms, initialDeadline + 30_000);

        // 缩短到 15 秒：不瞬间超时，截止时间封顶为 now + 15 秒
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 15, expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 15);
        assert.equal(snap.hand.deadline_ms, now + 15_000);

        // 暂停期间修改时长，继续后保持新时长下的剩余时间
        now += 5_000; // 剩 10 秒
        service.executeCommand(id, host, { command: 'pause', expectedRevision: snap.game.revision }, now);
        now += 20_000;
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 30, expectedRevision: snap.game.revision }, now);
        service.executeCommand(id, host, { command: 'resume', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 30);
        assert.equal(snap.hand.deadline_ms, now + 25_000, '暂停前剩 10 秒，15→30 秒应多出 15 秒共剩 25 秒');

        // 结束后不能修改
        service.executeCommand(id, host, { command: 'end_game', expectedRevision: snap.game.revision }, now);
        assert.throws(() => service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 60, expectedRevision: snap.game.revision }, now), /已经结束/);
    } finally {
        delete process.env.DOU_DIZHU_BOT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
