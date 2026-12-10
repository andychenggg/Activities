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
