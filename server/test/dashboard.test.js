const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { initializeFreshDatabase } = require('../migrations');
const { IN_PROGRESS_LIMIT } = require('../dashboard-routes');

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

test('dashboard in-progress lists only the owner\'s unfinished games, newest first', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-dashboard-'));
    const dbPath = path.join(tempDir, 'dashboard.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    const insertUser = db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    const aliceId = insertUser.run('alice', bcrypt.hashSync('password123', 4), 'Alice').lastInsertRowid;
    const bobId = insertUser.run('bob', bcrypt.hashSync('password123', 4), 'Bob').lastInsertRowid;

    const at = minutesAgo => new Date(Date.now() - minutesAgo * 60000).toISOString().replace('T', ' ').slice(0, 19);
    const bigTwo = db.prepare(`INSERT INTO big_two_games (owner_id, name, player_count, score_mode, status, updated_at) VALUES (?, ?, 4, 'rules', ?, ?)`);
    const douDizhu = db.prepare(`INSERT INTO dou_dizhu_games (owner_id, name, default_base_score, score_mode, bomb_rule, spring_rule, status, updated_at) VALUES (?, ?, 1, 'zero_sum', 'double', 'double', ?, ?)`);
    const texas = db.prepare(`INSERT INTO texas_holdem_games (owner_id, name, seat_count, initial_stack, small_blind, big_blind, status, updated_at) VALUES (?, ?, 6, 1000, 5, 10, ?, ?)`);
    const eightBall = db.prepare(`INSERT INTO chinese_eight_ball_games (owner_id, name, player_one_name, player_two_name, normal_score, break_and_run_score, come_from_behind_score, end_mode, race_target, status, updated_at) VALUES (?, ?, '甲', '乙', 1, 3, 2, 'none', NULL, ?, ?)`);
    const chase = db.prepare(`INSERT INTO chase_score_games (owner_id, name, player_count, score_mode, normal_win_score, small_gold_score, big_gold_score, golden_nine_score, foul_score, status, updated_at) VALUES (?, ?, 2, 'individual', 1, 2, 3, 4, 1, ?, ?)`);

    const bigTwoActive = bigTwo.run(aliceId, '周五锄大D', 'active', at(30)).lastInsertRowid;
    bigTwo.run(aliceId, '已结算锄大D', 'settled', at(1));
    const douDizhuActive = douDizhu.run(aliceId, '斗地主夜场', 'active', at(5)).lastInsertRowid;
    const texasWaiting = texas.run(aliceId, '德扑等人', 'waiting', at(10)).lastInsertRowid;
    texas.run(aliceId, '德扑已结算', 'settled', at(2));
    const eightBallActive = eightBall.run(aliceId, '八球练习', 'active', at(20)).lastInsertRowid;
    eightBall.run(aliceId, '八球打完', 'completed', at(3));
    const chaseActive = chase.run(aliceId, '追分', 'active', at(40)).lastInsertRowid;
    douDizhu.run(bobId, 'Bob 的斗地主', 'active', at(0));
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
    const request = (route, { method = 'GET', body, cookie } = {}) => fetch(`${baseUrl}${route}`, {
        method,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });

    try {
        assert.equal((await request('/dashboard/in-progress')).status, 401);

        const login = await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } });
        assert.equal(login.status, 200);
        const cookie = cookieFrom(login);

        const response = await request('/dashboard/in-progress', { cookie });
        assert.equal(response.status, 200);
        const games = await response.json();
        assert.deepEqual(games.map(game => [game.module, game.id]), [
            ['dou-dizhu', douDizhuActive],
            ['texas-holdem', texasWaiting],
            ['chinese-eight-ball', eightBallActive],
            ['big-two', bigTwoActive],
            ['chase-score', chaseActive],
        ]);
        assert.ok(games.every(game => !['settled', 'completed'].includes(game.status)));
        assert.ok(!games.some(game => game.name === 'Bob 的斗地主'));
        assert.equal(games.find(game => game.module === 'big-two').round_count, 0);
        assert.equal(games.find(game => game.module === 'chase-score').round_count, null);

        const fill = new Database(dbPath);
        const extra = fill.prepare(`INSERT INTO big_two_games (owner_id, name, player_count, score_mode, status) VALUES (?, ?, 3, 'rules', 'active')`);
        for (let index = 0; index < IN_PROGRESS_LIMIT + 3; index += 1) extra.run(aliceId, `批量 ${index}`);
        fill.close();
        const limited = await (await request('/dashboard/in-progress', { cookie })).json();
        assert.equal(limited.length, IN_PROGRESS_LIMIT);
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('dashboard in-progress includes mahjong games for both host and logged-in seated participants, and reflects settle/reopen', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-dashboard-mahjong-'));
    const dbPath = path.join(tempDir, 'dashboard.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    const insertUser = db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    insertUser.run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    insertUser.run('bob', bcrypt.hashSync('password123', 4), 'Bob');
    insertUser.run('carol', bcrypt.hashSync('password123', 4), 'Carol');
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
    const request = (route, { method = 'GET', body, cookie } = {}) => fetch(`${baseUrl}${route}`, {
        method,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });

    try {
        const cookieA = cookieFrom(await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } }));
        const cookieB = cookieFrom(await request('/login', { method: 'POST', body: { username: 'bob', password: 'password123' } }));
        const cookieC = cookieFrom(await request('/login', { method: 'POST', body: { username: 'carol', password: 'password123' } }));

        const createRes = await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { name: '周末麻将', recordMode: 'multi_confirm', seatCount: 3, initialBuyIn: 100 },
        });
        assert.equal(createRes.status, 201);
        const created = await createRes.json();

        // Bob 入座 1 号位，加线下席位 2 号位
        assert.equal((await request(`/public/mahjong/${created.inviteToken}/join`, {
            method: 'POST',
            cookie: cookieB,
            body: { seatIndex: 1 },
        })).status, 201);

        let rev = (await (await request(`/mahjong/games/${created.id}`, { cookie: cookieA })).json()).game.revision;
        let res = await request(`/mahjong/games/${created.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'add_offline_seat', expectedRevision: rev, seatIndex: 2, name: '老王' },
        });
        assert.equal(res.status, 200);
        rev = (await res.json()).revision;

        // waiting 阶段：Alice 和 Bob 都能在进行中看到，未入座的 Carol 看不到
        const inProgA = await (await request('/dashboard/in-progress', { cookie: cookieA })).json();
        const inProgB = await (await request('/dashboard/in-progress', { cookie: cookieB })).json();
        const inProgC = await (await request('/dashboard/in-progress', { cookie: cookieC })).json();
        assert.ok(inProgA.some(g => g.module === 'mahjong' && g.id === created.id && g.status === 'waiting'));
        assert.ok(inProgB.some(g => g.module === 'mahjong' && g.id === created.id && g.status === 'waiting'));
        assert.equal(inProgA.filter(g => g.module === 'mahjong' && g.id === created.id).length, 1);
        assert.ok(!inProgC.some(g => g.module === 'mahjong' && g.id === created.id));

        // 开局 -> 结算 -> 从进行中移除
        res = await request(`/mahjong/games/${created.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'start_game', expectedRevision: rev },
        });
        rev = (await res.json()).revision;
        res = await request(`/mahjong/games/${created.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'settle_game', expectedRevision: rev },
        });
        assert.equal(res.status, 200);
        rev = (await res.json()).revision;

        const afterSettleA = await (await request('/dashboard/in-progress', { cookie: cookieA })).json();
        const afterSettleB = await (await request('/dashboard/in-progress', { cookie: cookieB })).json();
        assert.ok(!afterSettleA.some(g => g.module === 'mahjong' && g.id === created.id));
        assert.ok(!afterSettleB.some(g => g.module === 'mahjong' && g.id === created.id));

        // 房主重开 -> 重新出现在进行中
        res = await request(`/mahjong/games/${created.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'reopen_game', expectedRevision: rev },
        });
        assert.equal(res.status, 200);
        const afterReopenB = await (await request('/dashboard/in-progress', { cookie: cookieB })).json();
        assert.ok(afterReopenB.some(g => g.module === 'mahjong' && g.id === created.id && g.status === 'active'));
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
