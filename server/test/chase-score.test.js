const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { buildSummary } = require('../chase-score');
const { initializeFreshDatabase } = require('../migrations');

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

test('chase score summary preserves one event count when two opponents are selected', () => {
    const game = {};
    const players = [
        { id: 1, player_index: 0, name: '甲', initial_score: 0 },
        { id: 2, player_index: 1, name: '乙', initial_score: 0 },
        { id: 3, player_index: 2, name: '丙', initial_score: 0 },
    ];
    const summary = buildSummary(game, players, [
        { id: 1, actor_player_id: 1, score_type: 'big_gold' },
        { id: 2, actor_player_id: 2, score_type: 'foul' },
        { id: 3, actor_player_id: 3, score_type: 'normal_win', is_manual: 1 },
    ], [
        { event_id: 1, player_id: 1, score_delta: 20 },
        { event_id: 1, player_id: 2, score_delta: -10 },
        { event_id: 1, player_id: 3, score_delta: -10 },
        { event_id: 2, player_id: 2, score_delta: -3 },
        { event_id: 3, player_id: 3, score_delta: 5 },
    ]);
    assert.deepEqual(summary.players.map(player => [player.score, player.big_gold_count, player.foul_count]), [
        [20, 1, 0], [-13, 0, 1], [-5, 0, 0],
    ]);
    assert.equal(summary.players[2].normal_win_count, 0);
    assert.equal(summary.events[2].score_label, '手动改分');
    assert.equal(summary.event_count, 3);
    assert.equal(summary.events[0].results.length, 3);
});

test('chase score APIs enforce ownership, mutual settlement, history preservation and undo', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-chase-score-'));
    const dbPath = path.join(tempDir, 'chase-score.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    const insertUser = db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    insertUser.run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    insertUser.run('bob', bcrypt.hashSync('password123', 4), 'Bob');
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
    const baseInput = {
        name: '周末追分', playerCount: 3, scoreMode: 'zero_sum', multiplierEnabled: true,
        normalWinScore: 1, smallGoldScore: 2, bigGoldScore: 5, goldenNineScore: 8, foulScore: 3,
        players: [{ name: '阿明', initialScore: 0 }, { name: '阿珍', initialScore: 0 }, { name: '阿豪', initialScore: 0 }],
    };

    try {
        const aliceLogin = await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } });
        const bobLogin = await request('/login', { method: 'POST', body: { username: 'bob', password: 'password123' } });
        const aliceCookie = cookieFrom(aliceLogin.response);
        const bobCookie = cookieFrom(bobLogin.response);
        const created = await request('/chase-score/games', { method: 'POST', cookie: aliceCookie, body: baseInput });
        assert.equal(created.response.status, 201);
        const gameId = created.data.id;
        assert.equal((await request(`/chase-score/games/${gameId}`, { cookie: bobCookie })).response.status, 404);

        const original = await request(`/chase-score/games/${gameId}`, { cookie: aliceCookie });
        const [ming, zhen, hao] = original.data.players;
        assert.equal(original.data.game.status, 'active');
        assert.deepEqual(original.data.timer, { elapsed_ms: 0, started_at_ms: null, running: false });
        assert.equal((await request(`/chase-score/games/${gameId}/timer/start`, {
            method: 'POST', cookie: bobCookie,
        })).response.status, 404);
        const timerStarted = await request(`/chase-score/games/${gameId}/timer/start`, {
            method: 'POST', cookie: aliceCookie,
        });
        assert.equal(timerStarted.response.status, 200);
        assert.equal(timerStarted.data.timer.running, true);
        await new Promise(resolve => setTimeout(resolve, 15));
        const timerStopped = await request(`/chase-score/games/${gameId}/timer/stop`, {
            method: 'POST', cookie: aliceCookie,
        });
        assert.equal(timerStopped.data.timer.running, false);
        assert.equal(timerStopped.data.timer.elapsed_ms > 0, true);
        const timerResumed = await request(`/chase-score/games/${gameId}/timer/start`, {
            method: 'POST', cookie: aliceCookie,
        });
        assert.equal(timerResumed.data.timer.running, true);
        const finished = await request(`/chase-score/games/${gameId}/finish`, {
            method: 'POST', cookie: aliceCookie,
        });
        assert.equal(finished.response.status, 200);
        assert.equal(finished.data.game.status, 'completed');
        assert.equal(finished.data.timer.running, false);
        assert.equal(finished.data.timer.elapsed_ms >= timerStopped.data.timer.elapsed_ms, true);
        assert.equal((await request(`/chase-score/games/${gameId}/score-events`, {
            method: 'POST', cookie: aliceCookie,
            body: { actorPlayerId: ming.id, scoreType: 'big_gold', opponentPlayerIds: [zhen.id], multiplier: 1 },
        })).response.status, 409);
        assert.equal((await request(`/chase-score/games/${gameId}/manual-score-events`, {
            method: 'POST', cookie: aliceCookie, body: { playerId: hao.id, targetScore: 10 },
        })).response.status, 409);
        assert.equal((await request(`/chase-score/games/${gameId}/undo`, {
            method: 'POST', cookie: aliceCookie,
        })).response.status, 409);
        assert.equal((await request(`/chase-score/games/${gameId}/timer/start`, {
            method: 'POST', cookie: aliceCookie,
        })).response.status, 409);
        const reopened = await request(`/chase-score/games/${gameId}/reopen`, {
            method: 'POST', cookie: aliceCookie,
        });
        assert.equal(reopened.response.status, 200);
        assert.equal(reopened.data.game.status, 'active');
        assert.equal(reopened.data.timer.running, false);
        assert.equal(reopened.data.timer.elapsed_ms, finished.data.timer.elapsed_ms);
        assert.equal((await request(`/chase-score/games/${gameId}/manual-score-events`, {
            method: 'POST', cookie: bobCookie, body: { playerId: hao.id, targetScore: 10 },
        })).response.status, 404);
        const bigGold = await request(`/chase-score/games/${gameId}/score-events`, {
            method: 'POST', cookie: aliceCookie,
            body: { actorPlayerId: ming.id, scoreType: 'big_gold', opponentPlayerIds: [zhen.id, hao.id], multiplier: 2 },
        });
        assert.equal(bigGold.response.status, 201);
        assert.deepEqual(bigGold.data.players.map(player => player.score), [20, -10, -10]);
        assert.equal(bigGold.data.players[0].big_gold_count, 1);
        assert.equal(bigGold.data.players[1].big_gold_count, 0);
        assert.equal(bigGold.data.event_count, 1);

        const foul = await request(`/chase-score/games/${gameId}/score-events`, {
            method: 'POST', cookie: aliceCookie,
            body: { actorPlayerId: zhen.id, scoreType: 'foul', opponentPlayerIds: [ming.id], multiplier: 3 },
        });
        assert.equal(foul.response.status, 201);
        assert.deepEqual(foul.data.players.map(player => player.score), [29, -19, -10]);
        assert.equal(foul.data.players[1].foul_count, 1);
        assert.equal((await request(`/chase-score/games/${gameId}/score-events`, {
            method: 'POST', cookie: aliceCookie,
            body: { actorPlayerId: hao.id, scoreType: 'normal_win', opponentPlayerIds: [], multiplier: 1 },
        })).response.status, 400);

        const updated = await request(`/chase-score/games/${gameId}`, {
            method: 'PUT', cookie: aliceCookie,
            body: {
                ...baseInput,
                name: '周末追分改版', scoreMode: 'individual', multiplierEnabled: false,
                normalWinScore: 4,
                players: [{ name: '阿明', initialScore: 7 }, { name: '阿珍', initialScore: 0 }, { name: '阿豪', initialScore: 0 }],
            },
        });
        assert.equal(updated.response.status, 200);
        assert.deepEqual(updated.data.players.map(player => player.score), [36, -19, -10]);
        const individual = await request(`/chase-score/games/${gameId}/score-events`, {
            method: 'POST', cookie: aliceCookie,
            body: { actorPlayerId: hao.id, scoreType: 'normal_win' },
        });
        assert.equal(individual.response.status, 201);
        assert.deepEqual(individual.data.players.map(player => player.score), [36, -19, -6]);
        assert.equal(individual.data.events.at(-1).multiplier, 1);
        assert.equal(individual.data.players[2].normal_win_count, 1);
        const manualAdjustment = await request(`/chase-score/games/${gameId}/manual-score-events`, {
            method: 'POST', cookie: aliceCookie,
            body: { playerId: hao.id, targetScore: 40 },
        });
        assert.equal(manualAdjustment.response.status, 201);
        assert.deepEqual(manualAdjustment.data.players.map(player => player.score), [36, -19, 40]);
        assert.deepEqual(manualAdjustment.data.players[2] && [
            manualAdjustment.data.players[2].normal_win_count,
            manualAdjustment.data.players[2].small_gold_count,
            manualAdjustment.data.players[2].big_gold_count,
            manualAdjustment.data.players[2].golden_nine_count,
            manualAdjustment.data.players[2].foul_count,
        ], [1, 0, 0, 0, 0]);
        assert.equal(manualAdjustment.data.events.at(-1).is_manual, true);
        assert.equal(manualAdjustment.data.events.at(-1).score_label, '手动改分');
        assert.deepEqual(manualAdjustment.data.events.at(-1).results.map(row => row.score_delta), [46]);
        assert.equal((await request(`/chase-score/games/${gameId}/undo`, { method: 'POST', cookie: aliceCookie })).response.status, 200);
        const afterManualUndo = await request(`/chase-score/games/${gameId}`, { cookie: aliceCookie });
        assert.deepEqual(afterManualUndo.data.players.map(player => player.score), [36, -19, -6]);
        assert.equal(afterManualUndo.data.players[2].normal_win_count, 1);
        assert.equal((await request(`/chase-score/games/${gameId}/undo`, { method: 'POST', cookie: aliceCookie })).response.status, 200);
        const listed = await request('/chase-score/games', { cookie: aliceCookie });
        assert.equal(listed.data.length, 1);
        assert.deepEqual(listed.data[0].players.map(player => player.score), [36, -19, -10]);

        const twoPlayerInput = {
            ...baseInput,
            name: '双人追分',
            playerCount: 2,
            multiplierEnabled: false,
            players: [{ name: '甲方', initialScore: 2 }, { name: '乙方', initialScore: -2 }],
        };
        const twoPlayerCreated = await request('/chase-score/games', { method: 'POST', cookie: aliceCookie, body: twoPlayerInput });
        assert.equal(twoPlayerCreated.response.status, 201);
        const twoPlayerId = twoPlayerCreated.data.id;
        const twoPlayerDetail = await request(`/chase-score/games/${twoPlayerId}`, { cookie: aliceCookie });
        assert.equal(twoPlayerDetail.data.players.length, 2);
        const twoPlayerScore = await request(`/chase-score/games/${twoPlayerId}/score-events`, {
            method: 'POST', cookie: aliceCookie,
            body: { actorPlayerId: twoPlayerDetail.data.players[0].id, scoreType: 'normal_win', opponentPlayerIds: [twoPlayerDetail.data.players[1].id] },
        });
        assert.equal(twoPlayerScore.response.status, 201);
        assert.deepEqual(twoPlayerScore.data.players.map(player => player.score), [3, -3]);
        const twoPlayerUpdated = await request(`/chase-score/games/${twoPlayerId}`, {
            method: 'PUT', cookie: aliceCookie,
            body: { ...twoPlayerInput, name: '双人追分改名' },
        });
        assert.equal(twoPlayerUpdated.response.status, 200);
        assert.equal((await request(`/chase-score/games/${twoPlayerId}`, { method: 'DELETE', cookie: aliceCookie })).response.status, 200);
        assert.equal((await request(`/chase-score/games/${gameId}`, { method: 'DELETE', cookie: bobCookie })).response.status, 404);
        assert.equal((await request(`/chase-score/games/${gameId}`, { method: 'DELETE', cookie: aliceCookie })).response.status, 200);
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
