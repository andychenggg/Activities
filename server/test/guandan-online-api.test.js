// 掼蛋线上对局 API / 服务层 / migration 验收测试（第 4 轮，Claude 编写）。
// 实现：server/guandan-online-routes.js（服务层 + 路由）、migration v21 `guandan_online_play`、schema.sql、app.js 注册、dashboard-routes.js、server.Dockerfile。
// 结构完全参照线上锄大D（server/big-two-online-routes.js 与 test/big-two-online-api.test.js）。
//
// 路由：
//   登录端  POST /guandan/online/games { turnSeconds?: 15|30|60 (默认 30), allowGuests?: boolean (默认 true) } → 201 { id, inviteToken }
//           GET  /guandan/games                  我创建的或我以登录身份坐下的牌局 [{ id, name, status, is_owner, team_levels, winner_team, hand_count }]
//           GET  /guandan/games/:id              { game, players, records }；非创建者且未入座的登录用户 → 404
//           GET  /guandan/online/games/:id       快照；同上 404
//           POST /guandan/online/games/:id/commands
//   邀请端  GET  /public/guandan/online/:invite[?participantToken=]   快照；无效邀请 404
//           POST /public/guandan/online/:invite/join { name?, seatIndex } → 201 { participantToken|null, snapshot }
//           POST /public/guandan/online/:invite/commands { participantToken?, command, ... }
//   命令（都带 expectedRevision；旧 revision → 409，但 set_auto / pause / resume 不校验 revision）：
//     add_bot { seatIndex, level: easy|normal|hard } / set_bot_level / remove_seat { seatIndex } / leave_seat / start / rotate_invite / end_game
//     —— 只有创建者能 add_bot、set_bot_level、remove_seat、start、rotate_invite、end_game（其他人 403）
//     play { cards, chosenKey? } / pass / tribute { card } / return { card } / ready / set_auto { on } / pause / resume
//   快照：{ game: { id, name, status: lobby|playing|completed, revision, turn_seconds, allow_guests,
//                   team_levels: [l0, l1], playing_team, winner_team, paused, paused_by, paused_at_ms },
//           viewer: { kind: owner|player|spectator, seat_index }, logged_in,
//           players: [{ seat_index, name, is_bot, bot_level, auto_play, ready }]（按座位，空座不出现），
//           table: buildSeatView(当前一把 state, 观看者座位) | null（大厅时 null），
//           hand: { number, deadline_ms } | null,
//           hints: [{ cards, combo }]（轮到本人出牌时给出，观众永远 []），
//           records: [{ hand_number, level, playing_team, finish_order, winner_team, upgrade, team_levels_after, anti_tribute, game_winner }] }
//   第一把 playing_team 为 0（两队都是 2 级）；之后每把的 level = 开局时 team_levels[playing_team]。
//   有一队过 A：game.status = 'completed'、winner_team 写入，不再开下一把；end_game 也置为 completed。
//   完成的一把写入记录表（如 guandan_hand_records），快照 records 与 GET /guandan/games/:id 的 records 一致。
//   服务层：createOnlineService(db) → { createGame(user, body), getGame(id), join(game, { user, name, seatIndex }),
//           buildResponse(id, identity, nowMs), executeCommand(id, identity, command, nowMs) }，
//           identity 为 { userId } 或 { userId: null, participantToken }。
//   电脑与超时在请求内惰性推进；延时读环境变量 GUANDAN_BOT_DELAY_MS（默认 1200）、GUANDAN_RESULT_DELAY_MS（默认 8000）。
//   路由层必须通过 `bot.decide(...)`（模块属性）调用电脑，便于测试拦截；电脑输入必须是 buildSeatView 的输出。
//   超时：轮到的真人（含进贡/还贡阶段需要行动的真人）超过 turn_seconds 未行动 → 由普通电脑代打并 auto_play = true。
//   GET /dashboard/in-progress 包含创建者未结束的掼蛋牌局：{ module: 'guandan', id, name, status, round_count = 已完成把数 }。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { initializeFreshDatabase, LATEST_SCHEMA_VERSION } = require('../migrations');
const bot = require('../guandan-bot');
const cardsLib = require('../guandan-cards');
const engine = require('../guandan-online');
const rules = require('../guandan-rules');

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

// 视图里出现的所有牌号
function cardIdsIn(value) {
    const ids = [];
    JSON.stringify(value, (key, item) => {
        if (key === 'card' && Number.isInteger(item)) ids.push(item);
        if (/cards$/.test(key) && Array.isArray(item)) ids.push(...item.filter(Number.isInteger));
        return item;
    });
    return ids;
}

// 视图里除了自己的手牌外，只能出现已经公开的牌：出过的牌、公开的贡牌、与自己有关的还贡牌、结束后的剩牌
function assertNoHiddenCards(table, viewerSeat, label) {
    if (!table) return;
    const allowed = new Set(viewerSeat === null ? [] : table.me.cards);
    table.hand.history.forEach(item => (item.cards || []).forEach(card => allowed.add(card)));
    table.seats.forEach(seat => (seat.remaining_cards || []).forEach(card => allowed.add(card)));
    const tribute = table.hand.tribute;
    if (tribute) {
        (tribute.transfers || []).forEach(item => allowed.add(item.card));
        (tribute.returns || []).forEach(item => {
            assert.ok(viewerSeat !== null && (item.from === viewerSeat || item.to === viewerSeat), `${label}: 不应看到别人的还贡`);
            allowed.add(item.card);
        });
    }
    if (table.hand.phase !== 'finished') table.seats.forEach(seat => assert.equal(seat.remaining_cards, undefined, label));
    cardIdsIn(table).forEach(card => assert.ok(allowed.has(card), `${label}: 牌 ${card} 不应可见`));
    if (viewerSeat === null) assert.equal(table.me, null, label);
}

function tempDb(prefix) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    const dbPath = path.join(tempDir, 'guandan.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    return { tempDir, dbPath, db };
}

test('migration v21：最新版本与掼蛋表', () => {
    assert.ok(LATEST_SCHEMA_VERSION >= 21);
    const { tempDir, db } = tempDb('scorehub-guandan-schema-');
    try {
        const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'guandan_%'`).all().map(row => row.name);
        ['guandan_games', 'guandan_players', 'guandan_online_invites', 'guandan_online_hands', 'guandan_hand_records'].forEach(name => {
            assert.ok(tables.includes(name), `缺少表 ${name}`);
        });
        const latest = db.prepare(`SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1`).get();
        assert.equal(latest.version, LATEST_SCHEMA_VERSION);
        assert.equal(db.pragma('foreign_key_check').length, 0);
    } finally {
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('线上掼蛋 HTTP：大厅、权限、隐私、出牌、进贡、记录、托管、结束、仅登录与换链接', async () => {
    const { tempDir, dbPath, db: setup } = tempDb('scorehub-guandan-api-');
    const insertUser = setup.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    insertUser.run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    insertUser.run('bob', bcrypt.hashSync('password123', 4), 'Bob');
    setup.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    process.env.GUANDAN_BOT_DELAY_MS = '0';
    process.env.GUANDAN_RESULT_DELAY_MS = '600000';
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
    const latestState = gameId => JSON.parse(reader.prepare(`SELECT state_json FROM guandan_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(gameId).state_json);

    const originalDecide = bot.decide;
    const botViews = [];
    bot.decide = (view, level) => {
        botViews.push(JSON.parse(JSON.stringify(view)));
        return originalDecide(view, level);
    };

    try {
        const alice = cookieFrom((await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } })).response);
        const bob = cookieFrom((await request('/login', { method: 'POST', body: { username: 'bob', password: 'password123' } })).response);

        assert.equal((await request('/guandan/online/games', { method: 'POST', body: {} })).response.status, 401);
        assert.equal((await request('/guandan/online/games', { method: 'POST', cookie: alice, body: { turnSeconds: 20 } })).response.status, 400);
        assert.equal((await request('/guandan/online/games', { method: 'POST', cookie: alice, body: { allowGuests: 'yes' } })).response.status, 400);

        const created = await request('/guandan/online/games', { method: 'POST', cookie: alice, body: {} });
        assert.equal(created.response.status, 201);
        const gameId = created.data.id;
        const invite = created.data.inviteToken;
        assert.ok(invite.length >= 24);

        assert.equal((await request(`/guandan/online/games/${gameId}`, { cookie: bob })).response.status, 404);
        assert.equal((await request(`/guandan/games/${gameId}`, { cookie: bob })).response.status, 404);
        assert.equal((await request('/public/guandan/online/not-a-real-invite-token-123')).response.status, 404);

        const lobby = await request(`/guandan/online/games/${gameId}`, { cookie: alice });
        assert.equal(lobby.data.game.status, 'lobby');
        assert.equal(lobby.data.game.turn_seconds, 30);
        assert.deepEqual(lobby.data.game.team_levels, [2, 2]);
        assert.equal(lobby.data.viewer.kind, 'owner');
        assert.equal(lobby.data.players.length, 1);
        assert.equal(lobby.data.players[0].name, 'Alice');
        assert.equal(lobby.data.table, null);

        const dash = await request('/dashboard/in-progress', { cookie: alice });
        assert.ok(dash.data.some(item => item.module === 'guandan' && item.id === gameId), '进行中列表包含掼蛋');

        const spectatorLobby = await request(`/public/guandan/online/${invite}`);
        assert.equal(spectatorLobby.data.viewer.kind, 'spectator');
        assert.equal(spectatorLobby.data.logged_in, false);

        assert.equal((await request(`/public/guandan/online/${invite}/join`, { method: 'POST', body: { name: '', seatIndex: 1 } })).response.status, 400);
        assert.equal((await request(`/public/guandan/online/${invite}/join`, { method: 'POST', body: { name: '游客', seatIndex: 4 } })).response.status, 400);
        const guestJoin = await request(`/public/guandan/online/${invite}/join`, { method: 'POST', body: { name: '小游客', seatIndex: 1 } });
        assert.equal(guestJoin.response.status, 201);
        const guestToken = guestJoin.data.participantToken;
        assert.equal(guestJoin.data.snapshot.viewer.seat_index, 1);
        assert.equal((await request(`/public/guandan/online/${invite}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 1 } })).response.status, 409);

        const guestCommand = (body) => request(`/public/guandan/online/${invite}/commands`, { method: 'POST', body: { ...body, participantToken: guestToken } });
        const aliceCommand = (body) => request(`/guandan/online/games/${gameId}/commands`, { method: 'POST', cookie: alice, body });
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
        revision = result.data.revision;
        assert.equal((await guestCommand({ command: 'start', expectedRevision: revision })).response.status, 403);
        const started = await aliceCommand({ command: 'start', expectedRevision: revision });
        assert.equal(started.response.status, 200);
        assert.equal(started.data.snapshot.game.status, 'playing');
        assert.equal(started.data.snapshot.game.playing_team, 0);
        assert.equal(started.data.snapshot.table.hand.level, 2);
        assert.equal((await request(`/public/guandan/online/${invite}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 2 } })).response.status, 409);

        const views = {
            0: () => request(`/guandan/online/games/${gameId}`, { cookie: alice }),
            1: () => request(`/public/guandan/online/${invite}?participantToken=${encodeURIComponent(guestToken)}`),
        };
        const sends = { 0: aliceCommand, 1: guestCommand };

        // 真人按普通电脑的建议行动，直到这一把结束；全程检查三方视图隐私，且下发的就是 buildSeatView
        async function playUntilFinished(handNumber, checkIllegal) {
            let illegalChecked = !checkIllegal;
            for (let step = 0; step < 800; step += 1) {
                const [a, g, s] = await Promise.all([views[0](), views[1](), request(`/public/guandan/online/${invite}`)]);
                assertNoHiddenCards(a.data.table, 0, 'alice');
                assertNoHiddenCards(g.data.table, 1, 'guest');
                assertNoHiddenCards(s.data.table, null, 'spectator');
                assert.deepEqual(s.data.hints, []);
                assert.equal(a.data.hand.number, handNumber);
                const state = latestState(gameId);
                assert.deepEqual(a.data.table, engine.buildSeatView(state, 0));
                assert.deepEqual(g.data.table, engine.buildSeatView(state, 1));
                assert.deepEqual(s.data.table, engine.buildSeatView(state, null));
                if (a.data.table.hand.phase === 'finished') return { alice: a.data, illegalChecked };
                const acting = a.data.table.hand.acting_seats.filter(seat => seat === 0 || seat === 1);
                for (const seat of acting) {
                    const own = seat === 0 ? (await views[0]()).data : (await views[1]()).data;
                    if (!own.table.hand.acting_seats.includes(seat)) continue;
                    if (!illegalChecked && own.table.hand.phase === 'playing') {
                        const other = sends[seat === 0 ? 1 : 0];
                        assert.equal((await other({ command: 'pass', expectedRevision: own.game.revision })).response.status, 409, '非当前行动者被拒');
                        assert.equal((await sends[seat]({ command: 'pass', expectedRevision: own.game.revision - 1 })).response.status, 409, '旧 revision 被拒');
                        const notMine = latestState(gameId).hands[(seat + 2) % 4][0];
                        assert.equal((await sends[seat]({ command: 'play', cards: [notMine], expectedRevision: own.game.revision })).response.status, 400, '不能出别人的牌');
                        assert.ok(own.hints.length > 0 || own.table.hand.lead, '首出时一定有出牌提示');
                        own.hints.forEach(hint => hint.cards.forEach(card => assert.ok(own.table.me.cards.includes(card))));
                        illegalChecked = true;
                    }
                    const { reason, action, ...rest } = originalDecide(own.table, 'normal');
                    void reason;
                    const sent = await sends[seat]({ command: action, ...rest, expectedRevision: own.game.revision });
                    assert.equal(sent.response.status, 200, JSON.stringify(sent.data));
                }
            }
            throw new Error(`第 ${handNumber} 把没有打完`);
        }

        const first = await playUntilFinished(1, true);
        assert.ok(first.illegalChecked, '应检查过非法操作');
        const firstState = latestState(gameId);
        const firstOrder = engine.handResult(firstState).finishOrder;
        assert.equal(first.alice.records.length, 1);
        const expected = rules.applyHandResult({ teamLevels: [2, 2], playingTeam: 0 }, firstOrder);
        assert.deepEqual(first.alice.records[0], {
            hand_number: 1,
            level: 2,
            playing_team: 0,
            finish_order: firstOrder,
            winner_team: expected.winnerTeam,
            upgrade: expected.upgrade,
            team_levels_after: expected.teamLevels,
            anti_tribute: false,
            game_winner: null,
        });
        assert.deepEqual(first.alice.game.team_levels, expected.teamLevels);
        assert.equal(first.alice.game.playing_team, expected.playingTeam);
        const detail = await request(`/guandan/games/${gameId}`, { cookie: alice });
        assert.deepEqual(detail.data.records, first.alice.records);

        // 电脑每次决策的输入都只含公开信息和它自己的手牌
        assert.ok(botViews.length > 0);
        botViews.forEach((view, index) => {
            assert.ok([2, 3].includes(view.me.seat_index), `第 ${index + 1} 次电脑决策的座位`);
            assertNoHiddenCards(view, view.me.seat_index, `bot#${index + 1}`);
        });
        assert.ok(firstState.history.filter(item => item.actor === 'bot').every(item => item.reason), '电脑每步都有理由');

        // 准备 → 第二把：按上一把名次进贡（或抗贡），打的是胜方的级
        let snapshot = (await views[0]()).data;
        const aliceReady = await aliceCommand({ command: 'ready', expectedRevision: snapshot.game.revision });
        assert.equal(aliceReady.response.status, 200);
        const guestReady = await guestCommand({ command: 'ready', expectedRevision: aliceReady.data.snapshot.game.revision });
        assert.equal(guestReady.response.status, 200);
        assert.equal(guestReady.data.snapshot.hand.number, 2);
        const secondStart = latestState(gameId);
        assert.equal(secondStart.level, expected.teamLevels[expected.playingTeam]);
        assert.ok(secondStart.tribute, '第二把应有进贡信息（含头游末游同队由对方三游进贡）');
        assert.deepEqual(secondStart.tribute.prevFinishOrder, firstOrder);
        const losers = firstOrder.filter(seat => rules.teamOf(seat) !== expected.winnerTeam);
        const expectedPayers = expected.upgrade === 3 ? losers : [losers[losers.length - 1]];
        const expectedReceivers = expected.upgrade === 3 ? [firstOrder[0], firstOrder[1]] : [firstOrder[0]];
        assert.deepEqual(secondStart.tribute.payers, expectedPayers, '第二把进贡方应按名次规则确定');
        assert.deepEqual(secondStart.tribute.receivers, expectedReceivers, '第二把收贡方应按名次规则确定');
        if (secondStart.tribute.anti) {
            assert.equal(secondStart.tribute.leaderSeat, firstOrder[0], '抗贡时应由上把头游先出');
            assert.equal(secondStart.phase, 'playing');
        }
        // 注意：GUANDAN_BOT_DELAY_MS=0 时，ready 内的 tick 可能已同步推进电脑完成进贡/还贡甚至首出，
        // 故已进入 playing 阶段时应按首条出牌记录（尚无出牌时再看 currentSeat）核对首出座位。
        if (secondStart.phase === 'playing') {
            const firstMover = secondStart.history.length > 0 ? secondStart.history[0].seat_index : secondStart.currentSeat;
            assert.equal(firstMover, secondStart.tribute.leaderSeat, '进入出牌阶段后首出座位应与进贡/抗贡规则一致');
        }
        const second = await playUntilFinished(2, false);
        assert.equal(second.alice.records.length, 2);
        assert.equal(second.alice.records[1].level, secondStart.level);
        assert.equal(second.alice.records[1].anti_tribute, secondStart.tribute.anti);
        const secondEnd = latestState(gameId);
        assert.equal(secondEnd.history[0].seat_index, secondEnd.tribute.leaderSeat, '第二把首位出牌者应等于规则决定的先出座位');
        if (secondEnd.tribute.anti) {
            assert.equal(secondEnd.tribute.leaderSeat, firstOrder[0], '抗贡应由上把头游首出');
        } else if (expected.upgrade !== 3) {
            assert.equal(secondEnd.tribute.leaderSeat, expectedPayers[0], '单贡（含升 1 级对方三游进贡）应由进贡方首出');
        }

        // 托管
        snapshot = second.alice;
        const autoOn = await guestCommand({ command: 'set_auto', on: true, expectedRevision: snapshot.game.revision });
        assert.equal(autoOn.data.snapshot.players[1].auto_play, true);
        const autoOff = await guestCommand({ command: 'set_auto', on: false, expectedRevision: 0 });
        assert.equal(autoOff.response.status, 200, 'set_auto 不校验 revision');
        assert.equal(autoOff.data.snapshot.players[1].auto_play, false);

        // 结束牌局：只有创建者能结束，结束后只读
        snapshot = (await views[0]()).data;
        assert.equal((await guestCommand({ command: 'end_game', expectedRevision: snapshot.game.revision })).response.status, 403);
        const ended = await aliceCommand({ command: 'end_game', expectedRevision: snapshot.game.revision });
        assert.equal(ended.response.status, 200);
        assert.equal(ended.data.snapshot.game.status, 'completed');
        assert.deepEqual(ended.data.snapshot.hints, []);
        assert.equal((await aliceCommand({ command: 'pass', expectedRevision: ended.data.snapshot.game.revision })).response.status, 409);
        const dashAfter = await request('/dashboard/in-progress', { cookie: alice });
        assert.ok(!dashAfter.data.some(item => item.module === 'guandan' && item.id === gameId), '结束后不在进行中');

        // 仅登录用户可坐下 + 换链接 + 列表可见性
        const loginOnly = await request('/guandan/online/games', { method: 'POST', cookie: alice, body: { allowGuests: false, turnSeconds: 15 } });
        assert.equal(loginOnly.response.status, 201);
        const invite2 = loginOnly.data.inviteToken;
        assert.equal((await request(`/public/guandan/online/${invite2}/join`, { method: 'POST', body: { name: '游客', seatIndex: 1 } })).response.status, 403);
        const bobJoin = await request(`/public/guandan/online/${invite2}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 2 } });
        assert.equal(bobJoin.response.status, 201);
        assert.equal(bobJoin.data.participantToken, null);
        assert.equal(bobJoin.data.snapshot.players.find(player => player.seat_index === 2).name, 'Bob');
        assert.equal((await request(`/guandan/online/games/${loginOnly.data.id}`, { cookie: bob })).data.viewer.kind, 'player');
        const bobList = await request('/guandan/games', { cookie: bob });
        assert.deepEqual(bobList.data.map(game => [game.id, game.is_owner]), [[loginOnly.data.id, false]]);
        assert.equal((await request(`/guandan/games/${loginOnly.data.id}`, { cookie: bob })).response.status, 200);
        let rev2 = bobJoin.data.snapshot.game.revision;
        assert.equal((await request(`/guandan/online/games/${loginOnly.data.id}/commands`, { method: 'POST', cookie: bob, body: { command: 'remove_seat', seatIndex: 2, expectedRevision: rev2 } })).response.status, 403);
        const bobLeave = await request(`/guandan/online/games/${loginOnly.data.id}/commands`, { method: 'POST', cookie: bob, body: { command: 'leave_seat', expectedRevision: rev2 } });
        assert.equal(bobLeave.response.status, 200);
        rev2 = bobLeave.data.revision;
        assert.equal((await request(`/guandan/online/games/${loginOnly.data.id}`, { cookie: bob })).response.status, 404);
        const rotated = await request(`/guandan/online/games/${loginOnly.data.id}/commands`, { method: 'POST', cookie: alice, body: { command: 'rotate_invite', expectedRevision: rev2 } });
        assert.equal(rotated.response.status, 200);
        assert.equal((await request(`/public/guandan/online/${invite2}`)).response.status, 404);
        assert.equal((await request(`/public/guandan/online/${rotated.data.inviteToken}`)).response.status, 200);
        const aliceList = await request('/guandan/games', { cookie: alice });
        assert.deepEqual(aliceList.data.map(game => game.id).sort((x, y) => x - y), [gameId, loginOnly.data.id].sort((x, y) => x - y));
    } finally {
        bot.decide = originalDecide;
        reader.close();
        await new Promise(resolve => server.close(resolve));
        delete process.env.GUANDAN_BOT_DELAY_MS;
        delete process.env.GUANDAN_RESULT_DELAY_MS;
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('服务层：一名真人托管 + 三台电脑能打完一整局（过 A），记录逐把正确', () => {
    const { tempDir, db } = tempDb('scorehub-guandan-full-');
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('solo', 'x', 'user', '独行侠')`).run();
    process.env.GUANDAN_BOT_DELAY_MS = '0';
    process.env.GUANDAN_RESULT_DELAY_MS = '0';
    const { createOnlineService } = require('../guandan-online-routes');
    const service = createOnlineService(db);
    try {
        const me = { userId: 1 };
        const { id } = service.createGame({ userId: 1, nickname: '独行侠' }, {});
        let now = 1_000_000;
        let snap = service.buildResponse(id, me, now);
        ['easy', 'normal', 'hard'].forEach((level, index) => {
            service.executeCommand(id, me, { command: 'add_bot', seatIndex: index + 1, level, expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, me, now);
        });
        service.executeCommand(id, me, { command: 'start', expectedRevision: snap.game.revision }, now);
        service.executeCommand(id, me, { command: 'set_auto', on: true }, now);
        for (let step = 0; step < 3000 && snap.game.status !== 'completed'; step += 1) {
            now += 1000;
            snap = service.buildResponse(id, me, now);
            assertNoHiddenCards(snap.table, 0, 'solo');
        }
        assert.equal(snap.game.status, 'completed', '应打到有一队过 A');
        assert.ok([0, 1].includes(snap.game.winner_team));
        const records = snap.records;
        assert.ok(records.length >= 5, `至少要打 5 把，实际 ${records.length}`);
        let teamLevels = [2, 2];
        let playingTeam = 0;
        records.forEach((record, index) => {
            assert.equal(record.hand_number, index + 1);
            assert.equal(new Set(record.finish_order).size, 4);
            assert.equal(record.level, teamLevels[playingTeam], `第 ${index + 1} 把级数`);
            assert.equal(record.playing_team, playingTeam);
            const outcome = rules.applyHandResult({ teamLevels, playingTeam }, record.finish_order);
            assert.equal(record.winner_team, outcome.winnerTeam);
            assert.equal(record.upgrade, outcome.upgrade);
            assert.deepEqual(record.team_levels_after, outcome.teamLevels);
            assert.equal(record.game_winner, outcome.gameWinner);
            if (index < records.length - 1) assert.equal(record.game_winner, null, '过 A 之后不应再开下一把');
            teamLevels = outcome.teamLevels;
            playingTeam = outcome.playingTeam;
        });
        assert.equal(records[records.length - 1].game_winner, snap.game.winner_team);
        const rows = db.prepare(`SELECT COUNT(*) AS count FROM guandan_hand_records WHERE game_id = ?`).get(id);
        assert.equal(rows.count, records.length);
        const handCount = db.prepare(`SELECT COUNT(*) AS count FROM guandan_online_hands WHERE game_id = ?`).get(id);
        assert.equal(handCount.count, records.length, '过 A 后不再发新的一把');
    } finally {
        delete process.env.GUANDAN_BOT_DELAY_MS;
        delete process.env.GUANDAN_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('服务层：超时托管、暂停冻结计时、只有入座真人能暂停', () => {
    const { tempDir, db } = tempDb('scorehub-guandan-pause-');
    const insertUser = db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, 'x', 'user', ?)`);
    insertUser.run('host', '房主');
    insertUser.run('friend', '朋友');
    insertUser.run('outsider', '路人');
    process.env.GUANDAN_BOT_DELAY_MS = '1000';
    process.env.GUANDAN_RESULT_DELAY_MS = '5000';
    const { createOnlineService } = require('../guandan-online-routes');
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const friend = { userId: 2 };
        const outsider = { userId: 3 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, {});
        let now = 2_000_000;
        service.join(service.getGame(id), { user: { userId: 2, nickname: '朋友' }, seatIndex: 1 });
        let snap = service.buildResponse(id, host, now);
        [2, 3].forEach(seatIndex => {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        });
        assert.throws(() => service.executeCommand(id, host, { command: 'pause', expectedRevision: snap.game.revision }, now));
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);

        // 推进到轮到某个真人
        for (let step = 0; step < 30; step += 1) {
            snap = service.buildResponse(id, host, now);
            if (snap.table.hand.acting_seats.some(seat => seat === 0 || seat === 1)) break;
            now += 1100;
        }
        const humanSeat = snap.table.hand.acting_seats.find(seat => seat === 0 || seat === 1);
        assert.ok(humanSeat !== undefined, '应轮到真人');
        const deadline = snap.hand.deadline_ms;
        assert.ok(deadline > now, '轮到真人时有截止时间');

        // 路人不能暂停；朋友可以；暂停期间远超时限也不托管
        assert.throws(() => service.executeCommand(id, outsider, { command: 'pause' }, now));
        service.executeCommand(id, friend, { command: 'pause' }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.paused, true);
        assert.equal(snap.game.paused_by, '朋友');
        const historyLength = snap.table.hand.history.length;
        now += 120_000;
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.players.find(player => player.seat_index === humanSeat).auto_play, false);
        assert.equal(snap.table.hand.history.length, historyLength, '暂停期间不出牌');
        service.executeCommand(id, host, { command: 'resume' }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.paused, false);
        assert.equal(snap.hand.deadline_ms, deadline + 120_000, '继续后截止时间顺延');

        // 超过截止时间 → 托管
        snap = service.buildResponse(id, host, snap.hand.deadline_ms + 1);
        assert.equal(snap.players.find(player => player.seat_index === humanSeat).auto_play, true, `座位 ${humanSeat} 超时应进入托管`);
    } finally {
        delete process.env.GUANDAN_BOT_DELAY_MS;
        delete process.env.GUANDAN_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('服务层：房主可在大厅与局中修改思考时长并立即同步当前倒计时', () => {
    const { tempDir, db } = tempDb('scorehub-guandan-settings-');
    const insertUser = db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, 'x', 'user', ?)`);
    insertUser.run('host', '房主');
    insertUser.run('friend', '朋友');
    process.env.GUANDAN_BOT_DELAY_MS = '1000';
    process.env.GUANDAN_RESULT_DELAY_MS = '5000';
    const { createOnlineService } = require('../guandan-online-routes');
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const friend = { userId: 2 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, { turnSeconds: 30 });
        let now = 3_000_000;
        service.join(service.getGame(id), { user: { userId: 2, nickname: '朋友' }, seatIndex: 1 });
        let snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 30);

        assert.throws(() => service.executeCommand(id, friend, { command: 'update_settings', turnSeconds: 60 }, now), /只有创建者/);
        assert.throws(() => service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 45 }, now), /15、30 或 60/);

        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 15 }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 15);

        [2, 3].forEach(seatIndex => {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        });
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);

        for (let step = 0; step < 30; step += 1) {
            snap = service.buildResponse(id, host, now);
            if (snap.hand.deadline_ms !== null) break;
            now += 1100;
        }
        assert.ok(snap.hand.deadline_ms !== null, '应轮到真人');
        const initialDeadline = snap.hand.deadline_ms;

        // 15→60 秒：当前倒计时立即顺延 +45 秒
        now += 5_000;
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 60 }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 60);
        assert.equal(snap.hand.deadline_ms, initialDeadline + 45_000);

        // 60→15 秒：以 turn_started_ms + 15 秒封顶（不刷新已消耗的 5 秒）
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 15 }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 15);
        assert.equal(snap.hand.deadline_ms, initialDeadline);

        // 暂停期间调整，恢复后保持正确剩余时间（暂停前共已消耗 10 秒，切 30 秒恢复后剩 20 秒）
        now += 5_000; // 剩 5 秒（累计已用 10 秒）
        service.executeCommand(id, host, { command: 'pause' }, now);
        now += 40_000;
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 30 }, now);
        service.executeCommand(id, host, { command: 'resume' }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.game.turn_seconds, 30);
        assert.equal(snap.hand.deadline_ms, now + 20_000);

        // 结束后不能修改
        service.executeCommand(id, host, { command: 'end_game', expectedRevision: snap.game.revision }, now);
        assert.throws(() => service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 60 }, now), /已经结束/);
    } finally {
        delete process.env.GUANDAN_BOT_DELAY_MS;
        delete process.env.GUANDAN_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('线上掼蛋 HTTP（确定性）：头游末游同队（升 1 级）对方三游进贡、双电脑同步推进与抗贡首出', async () => {
    const SUIT = { d: 0, c: 1, h: 2, s: 3 };
    const RANK = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
    const cardByText = (text) => {
        const second = text.endsWith('*');
        const body = second ? text.slice(0, -1) : text;
        const deck = second ? 1 : 0;
        if (body === 'SJ') return deck * 54 + 52;
        if (body === 'BJ') return deck * 54 + 53;
        return cardsLib.cardId(RANK[body.slice(1)], SUIT[body[0]], deck);
    };
    const hand = (text) => text.split(/\s+/).filter(Boolean).map(cardByText);
    const dealWithForcedCards = (forcedLists) => {
        const flat = forcedLists.flat();
        const used = new Set(flat);
        assert.equal(used.size, flat.length, '固定测试牌不能重复');
        const rest = cardsLib.createDeck().filter(id => !used.has(id));
        let cursor = 0;
        return forcedLists.map(list => {
            const seatHand = list.slice();
            while (seatHand.length < 27) seatHand.push(rest[cursor++]);
            return seatHand;
        });
    };

    const { tempDir, dbPath, db: setup } = tempDb('scorehub-guandan-upgrade1-');
    const insertUser = setup.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    insertUser.run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    setup.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    process.env.GUANDAN_BOT_DELAY_MS = '0';
    process.env.GUANDAN_RESULT_DELAY_MS = '600000';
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
    const latestState = gameId => JSON.parse(reader.prepare(`SELECT state_json FROM guandan_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(gameId).state_json);

    const originalCreateHandState = engine.createHandState;
    const queuedDeals = [];
    engine.createHandState = (opts = {}) => {
        const next = queuedDeals.shift();
        if (!next) return originalCreateHandState(opts);
        return originalCreateHandState({ ...opts, ...next });
    };

    try {
        const alice = cookieFrom((await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } })).response);

        const setupTable = async () => {
            const created = await request('/guandan/online/games', { method: 'POST', cookie: alice, body: {} });
            assert.equal(created.response.status, 201);
            const { id: gameId, inviteToken: invite } = created.data;
            const guestJoin = await request(`/public/guandan/online/${invite}/join`, { method: 'POST', body: { name: '小游客', seatIndex: 1 } });
            assert.equal(guestJoin.response.status, 201);
            const guestToken = guestJoin.data.participantToken;
            const aliceCommand = (body) => request(`/guandan/online/games/${gameId}/commands`, { method: 'POST', cookie: alice, body });
            const guestCommand = (body) => request(`/public/guandan/online/${invite}/commands`, { method: 'POST', body: { ...body, participantToken: guestToken } });
            const views = {
                0: () => request(`/guandan/online/games/${gameId}`, { cookie: alice }),
                1: () => request(`/public/guandan/online/${invite}?participantToken=${encodeURIComponent(guestToken)}`),
                spec: () => request(`/public/guandan/online/${invite}`),
            };
            let rev = guestJoin.data.snapshot.game.revision;
            rev = (await aliceCommand({ command: 'add_bot', seatIndex: 2, level: 'hard', expectedRevision: rev })).data.revision;
            rev = (await aliceCommand({ command: 'add_bot', seatIndex: 3, level: 'easy', expectedRevision: rev })).data.revision;
            return { gameId, invite, aliceCommand, guestCommand, views, rev };
        };

        // 驱动第一把以 [2, 1, 3, 0] 结束（甲队头游 2 + 末游 0，升 1 级，对方三游为电脑 3）
        const playFirstHandOrder2130 = async (ctx) => {
            queuedDeals.push({
                leaderSeat: 2,
                hands: [hand('d3 c3'), hand('d5 c5 s5'), hand('d4 c4 s4'), hand('s9')],
            });
            const started = await ctx.aliceCommand({ command: 'start', expectedRevision: ctx.rev });
            assert.equal(started.response.status, 200);
            // Bot 2 打出 444 头游，Bot 3 单 9 过，轮到 Alice(0)
            let snap = (await ctx.views[0]()).data;
            assert.equal(snap.table.hand.current_seat, 0);
            let res = await ctx.aliceCommand({ command: 'pass', expectedRevision: snap.game.revision });
            assert.equal(res.response.status, 200);
            // 轮到 Guest(1) 出 555 二游，Bot 3 过，再轮到 Alice(0)
            snap = (await ctx.views[1]()).data;
            res = await ctx.guestCommand({ command: 'play', cards: hand('d5 c5 s5'), expectedRevision: snap.game.revision });
            assert.equal(res.response.status, 200);
            snap = (await ctx.views[0]()).data;
            assert.equal(snap.table.hand.current_seat, 0);
            // Alice(0) 过 → 接风给 Bot 3 打出单 9 三游，乙队两人出完，第 1 把立即结束
            res = await ctx.aliceCommand({ command: 'pass', expectedRevision: snap.game.revision });
            assert.equal(res.response.status, 200);
            assert.equal(res.data.snapshot.table.hand.phase, 'finished');
            assert.deepEqual(res.data.snapshot.records[0].finish_order, [2, 1, 3, 0]);
            assert.equal(res.data.snapshot.records[0].upgrade, 1);
            assert.deepEqual(res.data.snapshot.game.team_levels, [3, 2]);
            return res.data.snapshot;
        };

        // 场景 1：[0, 1, 3, 2]（头游=真人0，末游=电脑2，对方三游=电脑3）常规进贡 → 真人0还贡 → 对方三游3首出
        {
            const ctx = await setupTable();
            queuedDeals.push({
                leaderSeat: 0,
                hands: [hand('s3'), hand('s4'), hand('d3 c3'), hand('s5')],
            });
            let res = await ctx.aliceCommand({ command: 'start', expectedRevision: ctx.rev });
            assert.equal(res.response.status, 200);
            res = await ctx.aliceCommand({ command: 'play', cards: hand('s3'), expectedRevision: res.data.snapshot.game.revision });
            assert.equal(res.response.status, 200);
            res = await ctx.guestCommand({ command: 'play', cards: hand('s4'), expectedRevision: res.data.snapshot.game.revision });
            assert.equal(res.response.status, 200);
            assert.equal(res.data.snapshot.table.hand.phase, 'finished');
            assert.deepEqual(res.data.snapshot.records[0].finish_order, [0, 1, 3, 2]);
            assert.equal(res.data.snapshot.records[0].upgrade, 1);

            queuedDeals.push({ hands: dealWithForcedCards([hand('BJ d4'), [], [], hand('BJ*')]) });
            const aliceReady = await ctx.aliceCommand({ command: 'ready', expectedRevision: res.data.snapshot.game.revision });
            assert.equal(aliceReady.response.status, 200);
            const guestReady = await ctx.guestCommand({ command: 'ready', expectedRevision: aliceReady.data.snapshot.game.revision });
            assert.equal(guestReady.response.status, 200);
            assert.equal(guestReady.data.snapshot.hand.number, 2);

            const [aliceView, guestView, specView] = await Promise.all([ctx.views[0](), ctx.views[1](), ctx.views.spec()]);
            assertNoHiddenCards(aliceView.data.table, 0, 's1-alice');
            assertNoHiddenCards(guestView.data.table, 1, 's1-guest');
            assertNoHiddenCards(specView.data.table, null, 's1-spec');
            assert.equal(aliceView.data.table.hand.level, 3);
            assert.equal(aliceView.data.table.hand.phase, 'return', '电脑 3 进贡后应停在头游 Alice 还贡');
            assert.deepEqual(aliceView.data.table.hand.acting_seats, [0]);
            assert.equal(aliceView.data.table.hand.tribute.anti, false);
            assert.deepEqual(aliceView.data.table.hand.tribute.payers, [3]);
            assert.deepEqual(aliceView.data.table.hand.tribute.receivers, [0]);
            assert.deepEqual(aliceView.data.table.hand.tribute.transfers, [{ from: 3, to: 0, card: cardByText('BJ*') }]);

            // Alice 还贡 d4 → 进入 playing，对方三游 3（电脑）立刻在 tick 中首出，currentSeat 推进到 0
            const retRes = await ctx.aliceCommand({ command: 'return', card: cardByText('d4'), expectedRevision: aliceView.data.game.revision });
            assert.equal(retRes.response.status, 200);
            const state = latestState(ctx.gameId);
            assert.equal(state.phase, 'playing');
            assert.equal(state.tribute.leaderSeat, 3, '进贡完成后应由对方三游 3 首出');
            assert.equal(state.history.length, 1);
            assert.equal(state.history[0].seat_index, 3, '对方三游 3 应实际打出第一手牌');
            assert.equal(state.currentSeat, 0);
            const guestAfter = (await ctx.views[1]()).data;
            assert.deepEqual(guestAfter.table.hand.tribute.returns, [], '还贡牌不对旁观的 1 号位泄露');
        }

        // 场景 2：[2, 1, 3, 0]（头游=电脑2，末游=真人0，对方三游=电脑3；末游队友0持双大王不抗贡）
        // 延时 0ms 下 guestReady 的 tick 会同步完成电脑3进贡、电脑2还贡、电脑3首出，停在真人0
        {
            const ctx = await setupTable();
            const hand1Snap = await playFirstHandOrder2130(ctx);
            queuedDeals.push({ hands: dealWithForcedCards([hand('BJ BJ*'), hand('SJ*'), hand('d4'), hand('SJ')]) });
            const aliceReady = await ctx.aliceCommand({ command: 'ready', expectedRevision: hand1Snap.game.revision });
            const guestReady = await ctx.guestCommand({ command: 'ready', expectedRevision: aliceReady.data.snapshot.game.revision });
            assert.equal(guestReady.response.status, 200);
            assert.equal(guestReady.data.snapshot.hand.number, 2);

            const secondStart = latestState(ctx.gameId);
            assert.equal(secondStart.level, 3);
            assert.equal(secondStart.phase, 'playing');
            assert.equal(secondStart.tribute.anti, false, '末游队友持双大王不应抗贡');
            assert.deepEqual(secondStart.tribute.payers, [3]);
            assert.deepEqual(secondStart.tribute.receivers, [2]);
            assert.deepEqual(secondStart.tribute.transfers, [{ from: 3, to: 2, card: cardByText('SJ') }]);
            assert.equal(secondStart.tribute.returns.length, 1);
            assert.equal(secondStart.tribute.returns[0].from, 2);
            assert.equal(secondStart.tribute.returns[0].to, 3);
            assert.equal(secondStart.tribute.leaderSeat, 3);
            assert.equal(secondStart.history.length, 1);
            assert.equal(secondStart.history[0].seat_index, 3, '双方均为电脑时应由对方三游 3 首出');
            assert.equal(secondStart.currentSeat, 0);
            const [a, g, s] = await Promise.all([ctx.views[0](), ctx.views[1](), ctx.views.spec()]);
            assertNoHiddenCards(a.data.table, 0, 's2-alice');
            assertNoHiddenCards(g.data.table, 1, 's2-guest');
            assertNoHiddenCards(s.data.table, null, 's2-spec');
            assert.deepEqual(a.data.table.hand.tribute.returns, []);
            assert.deepEqual(s.data.table.hand.tribute.returns, []);
        }

        // 场景 3：[2, 1, 3, 0] 抗贡（对方三游电脑3持双大王，头游电脑2先出，延时 0ms —— 稳定复现原 0 !== 2 轨迹）
        {
            const ctx = await setupTable();
            const hand1Snap = await playFirstHandOrder2130(ctx);
            queuedDeals.push({ hands: dealWithForcedCards([[], [], [], hand('BJ BJ*')]) });
            const aliceReady = await ctx.aliceCommand({ command: 'ready', expectedRevision: hand1Snap.game.revision });
            const guestReady = await ctx.guestCommand({ command: 'ready', expectedRevision: aliceReady.data.snapshot.game.revision });
            assert.equal(guestReady.response.status, 200);
            assert.equal(guestReady.data.snapshot.hand.number, 2);

            const secondStart = latestState(ctx.gameId);
            assert.equal(secondStart.level, 3);
            assert.equal(secondStart.phase, 'playing');
            assert.equal(secondStart.tribute.anti, true, '对方三游持双大王应触发抗贡');
            assert.deepEqual(secondStart.tribute.payers, [3]);
            assert.deepEqual(secondStart.tribute.receivers, [2]);
            assert.equal(secondStart.tribute.leaderSeat, 2, '抗贡应由上把头游 2 先出');
            assert.equal(secondStart.history.length, 2, 'GUANDAN_BOT_DELAY_MS=0 时电脑 2 首出、电脑 3 跟牌/过后停在真人 0');
            assert.equal(secondStart.history[0].seat_index, 2, '首出座位必须是上把头游 2');
            assert.equal(secondStart.history[1].seat_index, 3);
            assert.equal(secondStart.currentSeat, 0, '电脑 2、3 行动完毕后当前行动位推进到 0');

            // 打完第 2 把，确认记录 anti_tribute = true
            const sends = { 0: ctx.aliceCommand, 1: ctx.guestCommand };
            for (let step = 0; step < 800; step += 1) {
                const a = (await ctx.views[0]()).data;
                if (a.table.hand.phase === 'finished') {
                    assert.equal(a.records.length, 2);
                    assert.equal(a.records[1].level, 3);
                    assert.equal(a.records[1].anti_tribute, true, '抗贡把结束记录 anti_tribute 应为 true');
                    break;
                }
                const acting = a.table.hand.acting_seats.filter(seat => seat === 0 || seat === 1);
                for (const seat of acting) {
                    const own = (await ctx.views[seat]()).data;
                    if (!own.table.hand.acting_seats.includes(seat)) continue;
                    const { reason, action, ...rest } = bot.decide(own.table, 'normal');
                    void reason;
                    const sent = await sends[seat]({ command: action, ...rest, expectedRevision: own.game.revision });
                    assert.equal(sent.response.status, 200, JSON.stringify(sent.data));
                }
            }
            assert.equal((await ctx.views[0]()).data.records.length, 2, '抗贡第 2 把应正常打完');
        }

        // 场景 4：[2, 1, 3, 0] 抗贡在非零电脑延时下，刚开第 2 把尚未出牌时 currentSeat 精确等于上把头游 2
        {
            const ctx = await setupTable();
            const hand1Snap = await playFirstHandOrder2130(ctx);
            queuedDeals.push({ hands: dealWithForcedCards([[], [], [], hand('BJ BJ*')]) });
            process.env.GUANDAN_BOT_DELAY_MS = '60000';
            const aliceReady = await ctx.aliceCommand({ command: 'ready', expectedRevision: hand1Snap.game.revision });
            const guestReady = await ctx.guestCommand({ command: 'ready', expectedRevision: aliceReady.data.snapshot.game.revision });
            assert.equal(guestReady.response.status, 200);
            const secondStart = latestState(ctx.gameId);
            assert.equal(secondStart.phase, 'playing');
            assert.equal(secondStart.tribute.anti, true);
            assert.equal(secondStart.tribute.leaderSeat, 2);
            assert.equal(secondStart.history.length, 0, '非零延时下电脑 2 尚未出牌');
            assert.equal(secondStart.currentSeat, 2, '初始首出座位应精确等于上把头游 2');
        }
    } finally {
        engine.createHandState = originalCreateHandState;
        reader.close();
        await new Promise(resolve => server.close(resolve));
        delete process.env.GUANDAN_BOT_DELAY_MS;
        delete process.env.GUANDAN_RESULT_DELAY_MS;
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
