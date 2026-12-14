const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { initializeFreshDatabase } = require('../migrations');
const bot = require('../big-two-bot');
const engine = require('../big-two-online');

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

// 视图里出现的所有牌号（手牌、出牌记录、上一手、结束后的剩牌）
function cardIdsIn(value) {
    const ids = [];
    JSON.stringify(value, (key, item) => {
        if (['cards', 'remaining_cards'].includes(key) && Array.isArray(item)) ids.push(...item);
        return item;
    });
    return ids;
}

// 断言：视图里除了自己的手牌外，只出现已经公开的牌（出过的牌、结束后的剩余手牌）
function assertNoHiddenCards(table, viewerSeat, label) {
    if (!table) return;
    const allowed = new Set(viewerSeat === null ? [] : table.me.cards);
    table.hand.history.forEach(item => (item.cards || []).forEach(card => allowed.add(card)));
    table.seats.forEach(seat => (seat.remaining_cards || []).forEach(card => allowed.add(card)));
    if (table.hand.status !== 'finished') table.seats.forEach(seat => assert.equal(seat.remaining_cards, undefined, label));
    cardIdsIn(table).forEach(card => assert.ok(allowed.has(card), `${label}: 牌 ${card} 不应可见`));
    if (viewerSeat === null) assert.equal(table.me, null, label);
}

// 默认规则的罚分：剩 8/10/13 张 ×2/×3/×4，每张 2 再翻倍
function defaultPenalty(cards, twos) {
    const threshold = cards >= 13 ? 4 : cards >= 10 ? 3 : cards >= 8 ? 2 : 1;
    return cards * threshold * 2 ** twos;
}

test('online big two: lobby, privacy, bots, turn order, scoring and guest rules', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-big-two-online-'));
    const dbPath = path.join(tempDir, 'big-two.db');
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
    process.env.BIG_TWO_BOT_DELAY_MS = '0';
    process.env.BIG_TWO_RESULT_DELAY_MS = '600000';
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
        const text = await response.text();
        try { return { response, data: JSON.parse(text) }; } catch { throw new Error(`${method} ${route} -> ${response.status} ${text.slice(0, 80)}`); }
    };
    const reader = new Database(dbPath, { readonly: true });
    const latestState = gameId => JSON.parse(reader.prepare(`SELECT state_json FROM big_two_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(gameId).state_json);

    const originalDecide = bot.decide;
    const botViews = [];
    bot.decide = (view, level) => {
        botViews.push(JSON.parse(JSON.stringify(view)));
        return originalDecide(view, level);
    };

    try {
        const alice = cookieFrom((await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } })).response);
        const bob = cookieFrom((await request('/login', { method: 'POST', body: { username: 'bob', password: 'password123' } })).response);

        assert.equal((await request('/big-two/online/games', { method: 'POST', body: {} })).response.status, 401);
        assert.equal((await request('/big-two/online/games', { method: 'POST', cookie: alice, body: { turnSeconds: 20 } })).response.status, 400);
        assert.equal((await request('/big-two/online/games', { method: 'POST', cookie: alice, body: { scoreMode: 'magic' } })).response.status, 400);
        assert.equal((await request('/big-two/online/games', { method: 'POST', cookie: alice, body: { rules: { twoRule: 'triple' } } })).response.status, 400);
        assert.equal((await request('/big-two/online/games', { method: 'POST', cookie: alice, body: { allowGuests: 'yes' } })).response.status, 400);

        const created = await request('/big-two/online/games', { method: 'POST', cookie: alice, body: {} });
        assert.equal(created.response.status, 201);
        const gameId = created.data.id;
        const invite = created.data.inviteToken;
        assert.ok(invite.length >= 24);

        // 非成员、线下写接口一律拒绝
        assert.equal((await request(`/big-two/online/games/${gameId}`, { cookie: bob })).response.status, 404);
        assert.equal((await request(`/big-two/games/${gameId}`, { cookie: bob })).response.status, 404);
        assert.equal((await request(`/big-two/games/${gameId}/settle`, { method: 'POST', cookie: alice })).response.status, 409);
        assert.equal((await request(`/big-two/games/${gameId}/reopen`, { method: 'POST', cookie: alice })).response.status, 409);
        assert.equal((await request(`/big-two/games/${gameId}/rounds`, { method: 'POST', cookie: alice, body: { results: [] } })).response.status, 409);
        assert.equal((await request('/public/big-two/online/not-a-real-invite-token-123')).response.status, 404);

        const lobby = await request(`/big-two/online/games/${gameId}`, { cookie: alice });
        assert.equal(lobby.data.game.online_status, 'lobby');
        assert.equal(lobby.data.game.turn_seconds, 30, '默认 30 秒');
        assert.equal(lobby.data.game.score_mode, 'rules');
        assert.equal(lobby.data.viewer.kind, 'owner');
        assert.equal(lobby.data.players.length, 1);
        assert.equal(lobby.data.players[0].name, 'Alice');
        assert.equal(lobby.data.table, null);

        const spectatorLobby = await request(`/public/big-two/online/${invite}`);
        assert.equal(spectatorLobby.data.viewer.kind, 'spectator');
        assert.equal(spectatorLobby.data.logged_in, false);

        // 游客坐 1 号位
        assert.equal((await request(`/public/big-two/online/${invite}/join`, { method: 'POST', body: { name: '', seatIndex: 1 } })).response.status, 400);
        assert.equal((await request(`/public/big-two/online/${invite}/join`, { method: 'POST', body: { name: '游客', seatIndex: 4 } })).response.status, 400);
        const guestJoin = await request(`/public/big-two/online/${invite}/join`, { method: 'POST', body: { name: '小游客', seatIndex: 1 } });
        assert.equal(guestJoin.response.status, 201);
        const guestToken = guestJoin.data.participantToken;
        assert.equal(guestJoin.data.snapshot.viewer.seat_index, 1);
        assert.equal((await request(`/public/big-two/online/${invite}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 1 } })).response.status, 409);

        const guestCommand = (body) => request(`/public/big-two/online/${invite}/commands`, { method: 'POST', body: { ...body, participantToken: guestToken } });
        const aliceCommand = (body) => request(`/big-two/online/games/${gameId}/commands`, { method: 'POST', cookie: alice, body });
        let revision = guestJoin.data.snapshot.game.revision;

        assert.equal((await aliceCommand({ command: 'add_bot', seatIndex: 2, level: 'hard', expectedRevision: revision - 1 })).response.status, 409);
        assert.equal((await guestCommand({ command: 'add_bot', seatIndex: 2, level: 'hard', expectedRevision: revision })).response.status, 403);
        assert.equal((await aliceCommand({ command: 'add_bot', seatIndex: 2, level: 'genius', expectedRevision: revision })).response.status, 400);
        let result = await aliceCommand({ command: 'add_bot', seatIndex: 2, level: 'hard', expectedRevision: revision });
        assert.equal(result.response.status, 200);
        revision = result.data.revision;
        assert.equal((await aliceCommand({ command: 'start', expectedRevision: revision })).response.status, 409, '没坐满不能开局');
        result = await aliceCommand({ command: 'add_bot', seatIndex: 3, level: 'normal', expectedRevision: revision });
        revision = result.data.revision;
        result = await aliceCommand({ command: 'set_bot_level', seatIndex: 3, level: 'easy', expectedRevision: revision });
        assert.equal(result.data.snapshot.players[3].bot_level, 'easy');
        assert.deepEqual(result.data.snapshot.players.map(player => player.name), ['Alice', '小游客', '电脑甲', '电脑乙']);
        revision = result.data.revision;
        assert.equal((await guestCommand({ command: 'start', expectedRevision: revision })).response.status, 403);
        const started = await aliceCommand({ command: 'start', expectedRevision: revision });
        assert.equal(started.response.status, 200);
        assert.equal(started.data.snapshot.game.online_status, 'playing');
        assert.equal((await request(`/public/big-two/online/${invite}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 2 } })).response.status, 409);
        const firstState = latestState(gameId);
        assert.ok(firstState.dealtHands[firstState.leaderSeat].includes(0), '拿方块 3 的人首出');
        if (firstState.history.length) assert.ok(firstState.history[0].cards.includes(0), '第一手带方块 3');
        else assert.equal(firstState.requiredCard, 0);

        // 打完一整把：真人（alice 0 号、游客 1 号）按普通电脑的建议操作
        const views = {
            0: () => request(`/big-two/online/games/${gameId}`, { cookie: alice }),
            1: () => request(`/public/big-two/online/${invite}?participantToken=${encodeURIComponent(guestToken)}`),
        };
        let finished = null;
        let illegalChecked = false;
        for (let step = 0; step < 400 && !finished; step += 1) {
            const [a, g, s] = await Promise.all([views[0](), views[1](), request(`/public/big-two/online/${invite}`)]);
            assertNoHiddenCards(a.data.table, 0, 'alice');
            assertNoHiddenCards(g.data.table, 1, 'guest');
            assertNoHiddenCards(s.data.table, null, 'spectator');
            assert.deepEqual(s.data.hints, []);
            const state = latestState(gameId);
            // API 下发的就是 buildSeatView 的结果（电脑决策使用同一个函数）
            assert.deepEqual(a.data.table, engine.buildSeatView(state, 0));
            assert.deepEqual(g.data.table, engine.buildSeatView(state, 1));
            assert.deepEqual(s.data.table, engine.buildSeatView(state, null));
            if (a.data.table.hand.status === 'finished') { finished = a.data; break; }
            const current = a.data.table.hand.current_seat;
            if (current !== 0 && current !== 1) continue;
            const own = current === 0 ? a.data : g.data;
            const send = current === 0 ? aliceCommand : guestCommand;
            const other = current === 0 ? guestCommand : aliceCommand;
            if (!illegalChecked) {
                assert.equal((await other({ command: 'pass', expectedRevision: own.game.revision })).response.status, 409, '非当前行动者被拒');
                assert.equal((await send({ command: 'pass', expectedRevision: own.game.revision - 1 })).response.status, 409, '旧 revision 被拒');
                const notMine = state.hands[(current + 2) % 4][0];
                assert.equal((await send({ command: 'play', cards: [notMine], expectedRevision: own.game.revision })).response.status, 400, '不能出别人的牌');
                illegalChecked = true;
            }
            assert.ok(own.hints.length > 0 || own.table.hand.lead, '首出时一定有出牌提示');
            own.hints.forEach(hint => hint.cards.forEach(card => assert.ok(own.table.me.cards.includes(card))));
            const { reason, action, ...rest } = originalDecide(own.table, 'normal');
            void reason;
            const sent = await send({ command: action, ...rest, expectedRevision: own.game.revision });
            assert.equal(sent.response.status, 200, JSON.stringify(sent.data));
        }
        assert.ok(finished, '一把应该能打完');
        assert.ok(illegalChecked);
        assert.equal(finished.table.seats.every(seat => Array.isArray(seat.remaining_cards)), true);
        assert.equal(finished.summary.round_count, 1);
        const finalState = latestState(gameId);
        const lastRound = finished.summary.last_round;
        lastRound.results.forEach(item => {
            const cards = finalState.hands[item.seat_index];
            const twos = cards.filter(card => Math.floor(card / 4) + 3 === 15).length;
            assert.equal(item.remaining_cards, cards.length);
            assert.equal(item.caught_twos, twos);
            assert.equal(item.penalty, defaultPenalty(cards.length, twos), `座位 ${item.seat_index} 罚分`);
        });
        assert.equal(lastRound.results.find(item => item.seat_index === finalState.winnerSeat).remaining_cards, 0);
        const detail = await request(`/big-two/games/${gameId}`, { cookie: alice });
        assert.equal(detail.data.rounds.length, 1);
        assert.equal(detail.data.game.play_mode, 'online');
        assert.equal((await request(`/big-two/games/${gameId}/rounds/${detail.data.rounds[0].id}`, { method: 'DELETE', cookie: alice })).response.status, 409);
        assert.equal((await request(`/big-two/games/${gameId}/rounds/${detail.data.rounds[0].id}`, { method: 'PUT', cookie: alice, body: { results: [] } })).response.status, 409);

        // 电脑每次决策的输入，与按出牌记录重放到那一刻时 buildSeatView 给该座位的视图完全一致
        const botSeatViews = botViews.filter(view => view.me.seat_index === 2 || view.me.seat_index === 3);
        assert.ok(botSeatViews.length > 0);
        const replay = engine.createHandState({});
        replay.hands = finalState.dealtHands.map(cards => cards.slice());
        replay.dealtHands = finalState.dealtHands.map(cards => cards.slice());
        replay.leaderSeat = finalState.leaderSeat;
        replay.currentSeat = finalState.leaderSeat;
        replay.requiredCard = 0;
        let botIndex = 0;
        for (const entry of finalState.history) {
            if (entry.action === 'timeout') { replay.history.push({ ...entry }); continue; }
            if (entry.actor === 'bot') {
                assert.deepEqual(botSeatViews[botIndex], engine.buildSeatView(replay, entry.seat_index), `第 ${botIndex + 1} 次电脑决策的输入`);
                assertNoHiddenCards(botSeatViews[botIndex], entry.seat_index, 'bot');
                botIndex += 1;
            }
            engine.applyAction(replay, entry.seat_index, { action: entry.action, cards: entry.cards }, { actor: entry.actor, reason: entry.reason });
        }
        assert.equal(botIndex, botSeatViews.length);
        assert.deepEqual(replay.hands, finalState.hands);
        assert.ok(finalState.history.filter(item => item.actor === 'bot').every(item => item.reason), '电脑每步都有理由');

        // 一把结束后不倒计时自动开下一把；游客无权开下一把；房主点「下一把」开启第 2 把，上一把的赢家首出且不再要求方块 3
        let snapshot = (await views[0]()).data;
        assert.equal(snapshot.hand.next_hand_at_ms, null);
        const guestNext = await guestCommand({ command: 'next_hand', expectedRevision: snapshot.game.revision });
        assert.equal(guestNext.response.status, 403);
        const hostNext = await aliceCommand({ command: 'next_hand', expectedRevision: snapshot.game.revision });
        assert.equal(hostNext.response.status, 200);
        assert.equal(hostNext.data.snapshot.hand.number, finished.hand.number + 1);
        const secondState = latestState(gameId);
        assert.equal(secondState.leaderSeat, finalState.winnerSeat);
        assert.equal(secondState.requiredCard, null);

        // 托管：手动开启后由电脑代打，再关掉即恢复
        snapshot = hostNext.data.snapshot;
        const autoOn = await guestCommand({ command: 'set_auto', on: true, expectedRevision: snapshot.game.revision });
        assert.equal(autoOn.data.snapshot.players[1].auto_play, true);
        const autoOff = await guestCommand({ command: 'set_auto', on: false, expectedRevision: autoOn.data.snapshot.game.revision });
        assert.equal(autoOff.data.snapshot.players[1].auto_play, false);

        // 超时即托管：直接用服务层把时间拨到截止之后
        const { createOnlineService } = require('../big-two-online-routes');
        const serviceDb = new Database(dbPath);
        serviceDb.pragma('foreign_keys = ON');
        const service = createOnlineService(serviceDb);
        const beforeTimeout = service.buildResponse(gameId, { userId: null, participantToken: guestToken });
        const deadline = beforeTimeout.hand.deadline_ms;
        assert.ok(deadline, '电脑立即行动后应轮到真人，并有截止时间');
        const waitingSeat = beforeTimeout.table.hand.current_seat;
        assert.ok([0, 1].includes(waitingSeat));
        const later = service.buildResponse(gameId, { userId: null, participantToken: guestToken }, deadline + 1);
        assert.equal(later.players[waitingSeat].auto_play, true, `座位 ${waitingSeat} 超时后应进入托管`);
        assert.ok(later.table.hand.history.some(item => item.action === 'timeout' && item.seat_index === waitingSeat));
        serviceDb.close();

        // 结束牌局：只有创建者能结束，结束后只读
        snapshot = (await views[0]()).data;
        assert.equal((await guestCommand({ command: 'end_game', expectedRevision: snapshot.game.revision })).response.status, 403);
        const ended = await aliceCommand({ command: 'end_game', expectedRevision: snapshot.game.revision });
        assert.equal(ended.response.status, 200);
        assert.equal(ended.data.snapshot.game.status, 'settled');
        assert.deepEqual(ended.data.snapshot.hints, []);
        assert.equal((await aliceCommand({ command: 'pass', expectedRevision: ended.data.snapshot.game.revision })).response.status, 409);

        // 仅登录用户可坐下 + 轮换邀请链接 + 列表可见性
        const loginOnly = await request('/big-two/online/games', { method: 'POST', cookie: alice, body: { allowGuests: false, turnSeconds: 15, scoreMode: 'manual' } });
        const invite2 = loginOnly.data.inviteToken;
        assert.equal((await request(`/public/big-two/online/${invite2}/join`, { method: 'POST', body: { name: '游客', seatIndex: 1 } })).response.status, 403);
        const bobJoin = await request(`/public/big-two/online/${invite2}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 2 } });
        assert.equal(bobJoin.response.status, 201);
        assert.equal(bobJoin.data.participantToken, null);
        assert.equal(bobJoin.data.snapshot.players.find(player => player.seat_index === 2).name, 'Bob');
        assert.equal((await request(`/big-two/online/games/${loginOnly.data.id}`, { cookie: bob })).data.viewer.kind, 'player');
        const bobList = await request('/big-two/games', { cookie: bob });
        assert.deepEqual(bobList.data.map(game => [game.id, game.is_owner, game.play_mode]), [[loginOnly.data.id, false, 'online']]);
        assert.equal((await request(`/big-two/games/${loginOnly.data.id}`, { cookie: bob })).response.status, 200, '线上玩家能看记录');
        let rev2 = bobJoin.data.snapshot.game.revision;
        assert.equal((await request(`/big-two/online/games/${loginOnly.data.id}/commands`, { method: 'POST', cookie: bob, body: { command: 'remove_seat', seatIndex: 2, expectedRevision: rev2 } })).response.status, 403);
        const bobLeave = await request(`/big-two/online/games/${loginOnly.data.id}/commands`, { method: 'POST', cookie: bob, body: { command: 'leave_seat', expectedRevision: rev2 } });
        assert.equal(bobLeave.response.status, 200);
        rev2 = bobLeave.data.revision;
        assert.equal((await request(`/big-two/online/games/${loginOnly.data.id}`, { cookie: bob })).response.status, 404);
        assert.equal((await request(`/big-two/games/${loginOnly.data.id}`, { cookie: bob })).response.status, 404);
        const rotated = await request(`/big-two/online/games/${loginOnly.data.id}/commands`, { method: 'POST', cookie: alice, body: { command: 'rotate_invite', expectedRevision: rev2 } });
        assert.equal(rotated.response.status, 200);
        assert.equal((await request(`/public/big-two/online/${invite2}`)).response.status, 404);
        assert.equal((await request(`/public/big-two/online/${rotated.data.inviteToken}`)).response.status, 200);

        // 线下牌局不受影响
        const offline = await request('/big-two/games', {
            method: 'POST', cookie: alice,
            body: { name: '线下局', playerCount: 2, playerNames: ['甲', '乙'], scoreMode: 'rules' },
        });
        assert.equal(offline.response.status, 201);
        assert.equal((await request(`/big-two/online/games/${offline.data.id}`, { cookie: alice })).response.status, 404);
        const offlineDetail = await request(`/big-two/games/${offline.data.id}`, { cookie: alice });
        assert.equal(offlineDetail.data.game.play_mode, 'offline');
        const offlineRound = await request(`/big-two/games/${offline.data.id}/rounds`, {
            method: 'POST', cookie: alice,
            body: { results: offlineDetail.data.players.map((player, index) => ({ playerId: player.id, remainingCards: index ? 5 : 0, caughtTwos: 0 })) },
        });
        assert.equal(offlineRound.response.status, 201);
    } finally {
        bot.decide = originalDecide;
        reader.close();
        await new Promise(resolve => server.close(resolve));
        delete process.env.BIG_TWO_BOT_DELAY_MS;
        delete process.env.BIG_TWO_RESULT_DELAY_MS;
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('one human and three bots can play several full hands through the service', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-big-two-bots-'));
    const db = new Database(path.join(tempDir, 'bots.db'));
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('solo', 'x', 'user', '独行侠')`).run();
    process.env.BIG_TWO_BOT_DELAY_MS = '1000';
    process.env.BIG_TWO_RESULT_DELAY_MS = '5000';
    const { createOnlineService } = require('../big-two-online-routes');
    const service = createOnlineService(db);
    try {
        const { id } = service.createGame({ userId: 1, nickname: '独行侠' }, { rules: { twoRule: 'add_cards', twoCardBonus: 2 } });
        const me = { userId: 1 };
        let now = 1_000_000;
        let snap = service.buildResponse(id, me, now);
        ['easy', 'normal', 'hard'].forEach((level, index) => {
            service.executeCommand(id, me, { command: 'add_bot', seatIndex: index + 1, level, expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, me, now);
        });
        service.executeCommand(id, me, { command: 'start', expectedRevision: snap.game.revision }, now);
        let rounds = 0;
        for (let step = 0; step < 5000 && rounds < 4; step += 1) {
            now += 400;
            snap = service.buildResponse(id, me, now);
            assertNoHiddenCards(snap.table, 0, 'solo');
            const hand = snap.table.hand;
            if (hand.status === 'finished') {
                rounds = snap.summary.round_count;
                if (rounds < 4) {
                    service.executeCommand(id, me, { command: 'next_hand', expectedRevision: snap.game.revision }, now);
                }
                continue;
            }
            if (hand.current_seat !== 0) continue;
            const { reason, action, ...rest } = bot.decide(snap.table, 'hard');
            void reason;
            service.executeCommand(id, me, { command: action, ...rest, expectedRevision: snap.game.revision }, now);
        }
        assert.ok(rounds >= 4, `应打完至少 4 把，实际 ${rounds}`);
        const results = db.prepare(`SELECT r.remaining_cards, r.caught_twos FROM big_two_round_results r`).all();
        assert.equal(results.length, rounds * 4);
        // 每把恰有一人剩 0 张
        const perRound = db.prepare(`SELECT round_id, SUM(remaining_cards = 0) AS winners FROM big_two_round_results GROUP BY round_id`).all();
        perRound.forEach(row => assert.equal(row.winners, 1));
        const summary = snap.summary.players;
        assert.equal(summary.length, 4);
        assert.ok(summary.every(item => item.total_penalty >= 0));
    } finally {
        delete process.env.BIG_TWO_BOT_DELAY_MS;
        delete process.env.BIG_TWO_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('pause freezes timers and bots, resume shifts deadlines, only seated humans can pause', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-big-two-pause-'));
    const db = new Database(path.join(tempDir, 'pause.db'));
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    const insertUser = db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, 'x', 'user', ?)`);
    insertUser.run('host', '房主');
    insertUser.run('friend', '朋友');
    insertUser.run('outsider', '路人');
    process.env.BIG_TWO_BOT_DELAY_MS = '1000';
    process.env.BIG_TWO_RESULT_DELAY_MS = '5000';
    const { createOnlineService } = require('../big-two-online-routes');
    const service = createOnlineService(db);
    const handRow = gameId => db.prepare(`SELECT * FROM big_two_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(gameId);
    try {
        const host = { userId: 1 };
        const friend = { userId: 2 };
        const outsider = { userId: 3 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, {});
        let now = 2_000_000;
        // 朋友坐 1 号，电脑坐 2、3 号
        service.join(service.getGame(id), { user: { userId: 2, nickname: '朋友' }, seatIndex: 1 });
        let snap = service.buildResponse(id, host, now);
        [2, 3].forEach(seatIndex => {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        });
        // 大厅阶段不能暂停
        assert.throws(() => service.executeCommand(id, host, { command: 'pause', expectedRevision: snap.game.revision }, now), /还没开始/);
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.paused, false);

        // 推进到轮到电脑：电脑一出完就会轮到真人或下一个电脑；找一个轮到电脑的时刻
        for (let step = 0; step < 50 && [0, 1].includes(snap.table.hand.current_seat); step += 1) {
            const seat = snap.table.hand.current_seat;
            const actor = seat === 0 ? host : friend;
            const view = service.buildResponse(id, actor, now);
            const { reason, action, ...rest } = bot.decide(view.table, 'normal');
            void reason;
            service.executeCommand(id, actor, { command: action, ...rest, expectedRevision: view.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        }
        assert.ok([2, 3].includes(snap.table.hand.current_seat), '应轮到电脑');

        // 路人（没坐下）不能暂停
        assert.throws(() => service.executeCommand(id, outsider, { command: 'pause', expectedRevision: snap.game.revision }, now), /没有坐下/);
        // 朋友（非创建者）可以暂停
        service.executeCommand(id, friend, { command: 'pause', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.paused, true);
        assert.equal(snap.game.paused_by, '朋友');
        assert.equal(snap.game.paused_at_ms, now);
        assert.throws(() => service.executeCommand(id, host, { command: 'pause', expectedRevision: snap.game.revision }, now), /已经暂停/);

        // 暂停期间电脑不出牌，过很久也不变
        const frozenSeat = snap.table.hand.current_seat;
        const frozenHistory = snap.table.hand.history.length;
        const startedBefore = Number(handRow(id).turn_started_ms);
        now += 60_000;
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.table.hand.current_seat, frozenSeat);
        assert.equal(snap.table.hand.history.length, frozenHistory);
        assert.throws(() => service.executeCommand(id, host, { command: 'set_auto', on: true, expectedRevision: snap.game.revision }, now), /已暂停/);

        // 继续：计时整体顺延 60 秒，电脑到点后才行动
        service.executeCommand(id, host, { command: 'resume', expectedRevision: snap.game.revision }, now);
        assert.equal(Number(handRow(id).turn_started_ms), startedBefore + 60_000);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.paused, false);
        assert.equal(snap.game.paused_by, null);
        assert.throws(() => service.executeCommand(id, host, { command: 'resume', expectedRevision: snap.game.revision }, now), /没有暂停/);
        now += 1500;
        snap = service.buildResponse(id, host, now);
        assert.ok(snap.table.hand.history.length > frozenHistory, '继续后电脑应接着出牌');

        // 轮到真人时暂停：截止时间顺延，出牌被拒绝
        for (let step = 0; step < 20 && ![0, 1].includes(snap.table.hand.current_seat); step += 1) {
            now += 1100;
            snap = service.buildResponse(id, host, now);
        }
        if (snap.table.hand.status === 'playing') {
            const humanSeat = snap.table.hand.current_seat;
            const actor = humanSeat === 0 ? host : friend;
            const deadlineBefore = Number(handRow(id).turn_deadline_ms);
            service.executeCommand(id, host, { command: 'pause', expectedRevision: snap.game.revision }, now);
            let view = service.buildResponse(id, actor, now);
            assert.throws(() => service.executeCommand(id, actor, { command: 'pass', expectedRevision: view.game.revision }, now), /已暂停/);
            now += 120_000; // 远超 30 秒时限也不会转托管
            view = service.buildResponse(id, actor, now);
            assert.equal(view.players.find(player => player.seat_index === humanSeat).auto_play, false);
            service.executeCommand(id, host, { command: 'resume', expectedRevision: view.game.revision }, now);
            assert.equal(Number(handRow(id).turn_deadline_ms), deadlineBefore + 120_000);
        }

        // 结束牌局会清掉暂停
        snap = service.buildResponse(id, host, now);
        service.executeCommand(id, friend, { command: 'pause', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        service.executeCommand(id, host, { command: 'end_game', expectedRevision: snap.game.revision }, now);
        const game = db.prepare(`SELECT status, online_paused_at_ms, online_paused_by FROM big_two_games WHERE id = ?`).get(id);
        assert.deepEqual(game, { status: 'settled', online_paused_at_ms: null, online_paused_by: null });
    } finally {
        delete process.env.BIG_TWO_BOT_DELAY_MS;
        delete process.env.BIG_TWO_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('cancel auto-play and pause still work while bots keep moving; stale plays are still rejected', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-big-two-auto-'));
    const db = new Database(path.join(tempDir, 'auto.db'));
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    process.env.BIG_TWO_BOT_DELAY_MS = '1000';
    process.env.BIG_TWO_RESULT_DELAY_MS = '5000';
    const { createOnlineService } = require('../big-two-online-routes');
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, {});
        let now = 3_000_000;
        let snap = service.buildResponse(id, host, now);
        [1, 2, 3].forEach(seatIndex => {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        });
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        service.executeCommand(id, host, { command: 'set_auto', on: true, expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        const seen = snap.game.revision;
        // 四个座位都在自动出牌：点击到达时电脑已经又出了牌
        now += 1500;
        service.executeCommand(id, host, { command: 'set_auto', on: false, expectedRevision: seen }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.players.find(seat => seat.seat_index === 0).auto_play, false, '取消托管成功');
        assert.ok(snap.game.revision > seen + 1, '期间电脑确实推进过');

        // 再托管，过几步后用很旧的 revision 暂停也能成功
        service.executeCommand(id, host, { command: 'set_auto', on: true, expectedRevision: seen }, now);
        now += 5000;
        service.executeCommand(id, host, { command: 'pause', expectedRevision: seen }, now);
        assert.equal(service.buildResponse(id, host, now).game.paused, true);
        service.executeCommand(id, host, { command: 'resume', expectedRevision: seen }, now);
        service.executeCommand(id, host, { command: 'set_auto', on: false, expectedRevision: seen }, now);

        // 出牌仍受乐观锁保护：拿旧 revision 出牌被拒
        snap = service.buildResponse(id, host, now + 60_000);
        assert.throws(() => service.executeCommand(id, host, { command: 'pass', expectedRevision: seen }, now + 60_000), /状态已更新/);
    } finally {
        delete process.env.BIG_TWO_BOT_DELAY_MS;
        delete process.env.BIG_TWO_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('owner can update turn_seconds in lobby and mid-game, adjusting current deadline immediately', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-big-two-settings-'));
    const db = new Database(path.join(tempDir, 'settings.db'));
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('friend', 'x', 'user', '朋友')`).run();
    process.env.BIG_TWO_BOT_DELAY_MS = '1000';
    const { createOnlineService } = require('../big-two-online-routes');
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const friend = { userId: 2 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, { turnSeconds: 30 });
        let now = 4_000_000;
        service.join(service.getGame(id), { user: { userId: 2 }, seatIndex: 1 });
        let snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 30);

        assert.throws(() => service.executeCommand(id, friend, { command: 'update_settings', turnSeconds: 15, expectedRevision: snap.game.revision }, now), /只有创建者/);
        assert.throws(() => service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 20, expectedRevision: snap.game.revision }, now), /15、30 或 60/);

        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 15, expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 15);

        [2, 3].forEach(seatIndex => {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        });
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);

        for (let step = 0; step < 15; step += 1) {
            snap = service.buildResponse(id, host, now);
            if (snap.hand.deadline_ms !== null) break;
            now += 1100;
        }
        assert.ok(snap.hand.deadline_ms !== null, '应轮到真人');
        const initialDeadline = snap.hand.deadline_ms;

        // 15→60 秒：当前倒计时立即顺延 +45 秒
        now += 5_000;
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 60, expectedRevision: 0 }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 60);
        assert.equal(snap.hand.deadline_ms, initialDeadline + 45_000);

        // 60→15 秒：封顶到 now + 15 秒，不立刻超时
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 15, expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 15);
        assert.equal(snap.hand.deadline_ms, now + 15_000);

        // 暂停期间调整，恢复后保持正确剩余时间
        now += 5_000; // 剩 10 秒
        service.executeCommand(id, host, { command: 'pause', expectedRevision: snap.game.revision }, now);
        now += 30_000;
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 30, expectedRevision: snap.game.revision }, now);
        service.executeCommand(id, host, { command: 'resume', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 30);
        assert.equal(snap.hand.deadline_ms, now + 25_000);

        // 结束后不能修改
        service.executeCommand(id, host, { command: 'end_game', expectedRevision: snap.game.revision }, now);
        assert.throws(() => service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 60, expectedRevision: snap.game.revision }, now), /已经结束/);
    } finally {
        delete process.env.BIG_TWO_BOT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
