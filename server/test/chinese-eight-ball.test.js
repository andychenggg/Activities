const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { buildSummary, getScoreForType } = require('../chinese-eight-ball');
const { initializeFreshDatabase } = require('../migrations');

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

test('chinese eight-ball calculation totals score types and detects race winner', () => {
    const game = {
        player_one_name: '阿明', player_two_name: '阿珍',
        normal_score: 1, break_and_run_score: 3, come_from_behind_score: 2,
        end_mode: 'race_to_score', race_target: 4,
    };
    assert.deepEqual(getScoreForType(game, 'break_and_run'), { value: 3 });
    const summary = buildSummary(game, [
        { id: 1, side_index: 0, score_type: 'normal', score_delta: 1 },
        { id: 2, side_index: 1, score_type: 'come_from_behind', score_delta: 2 },
        { id: 3, side_index: 0, score_type: 'break_and_run', score_delta: 3 },
        { id: 4, side_index: 0, score_type: 'manual_deduction', score_delta: 0, adjustment_data: '{"target_score":3,"mutations":[]}' },
    ]);
    assert.deepEqual(summary.sides, [
        { side_index: 0, name: '阿明', score: 4, normal_count: 1, break_and_run_count: 1, come_from_behind_count: 0 },
        { side_index: 1, name: '阿珍', score: 2, normal_count: 0, break_and_run_count: 0, come_from_behind_count: 1 },
    ]);
    assert.deepEqual(summary.race, { enabled: true, target: 4, reached: true, winner_side_index: 0 });
    assert.equal(summary.event_count, 4);
    assert.equal(summary.events[3].manual_adjustment, true);
});

test('chinese eight-ball APIs enforce ownership, preserve historical scores, complete races and undo globally', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-eight-ball-'));
    const dbPath = path.join(tempDir, 'eight-ball.db');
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

    try {
        const aliceLogin = await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } });
        const bobLogin = await request('/login', { method: 'POST', body: { username: 'bob', password: 'password123' } });
        const aliceCookie = cookieFrom(aliceLogin.response);
        const bobCookie = cookieFrom(bobLogin.response);
        const invalid = await request('/chinese-eight-ball/games', {
            method: 'POST', cookie: aliceCookie,
            body: { name: '无效球局', playerOneName: '甲', playerTwoName: '甲', normalScore: 1, breakAndRunScore: 1, comeFromBehindScore: 1, endMode: 'none' },
        });
        assert.equal(invalid.response.status, 400);

        const created = await request('/chinese-eight-ball/games', {
            method: 'POST', cookie: aliceCookie,
            body: {
                name: '周末八球', playerOneName: '阿明', playerTwoName: '阿珍',
                normalScore: 1, breakAndRunScore: 2, comeFromBehindScore: 3, endMode: 'none',
            },
        });
        assert.equal(created.response.status, 201);
        const gameId = created.data.id;
        assert.equal((await request(`/chinese-eight-ball/games/${gameId}`, { cookie: bobCookie })).response.status, 404);

        const initialDetail = await request(`/chinese-eight-ball/games/${gameId}`, { cookie: aliceCookie });
        assert.deepEqual(initialDetail.data.timer, { elapsed_ms: 0, started_at_ms: null, running: false });
        assert.equal((await request(`/chinese-eight-ball/games/${gameId}/timer/start`, {
            method: 'POST', cookie: bobCookie,
        })).response.status, 404);
        const timerStarted = await request(`/chinese-eight-ball/games/${gameId}/timer/start`, {
            method: 'POST', cookie: aliceCookie,
        });
        assert.equal(timerStarted.response.status, 200);
        assert.equal(timerStarted.data.timer.running, true);
        assert.equal(Number.isSafeInteger(timerStarted.data.timer.started_at_ms), true);
        assert.equal((await request(`/chinese-eight-ball/games/${gameId}/timer/start`, {
            method: 'POST', cookie: aliceCookie,
        })).response.status, 409);
        await new Promise(resolve => setTimeout(resolve, 15));
        const timerStopped = await request(`/chinese-eight-ball/games/${gameId}/timer/stop`, {
            method: 'POST', cookie: aliceCookie,
        });
        assert.equal(timerStopped.response.status, 200);
        assert.equal(timerStopped.data.timer.running, false);
        assert.equal(timerStopped.data.timer.elapsed_ms > 0, true);
        assert.equal((await request(`/chinese-eight-ball/games/${gameId}/timer/stop`, {
            method: 'POST', cookie: aliceCookie,
        })).response.status, 409);
        const timerResumed = await request(`/chinese-eight-ball/games/${gameId}/timer/start`, {
            method: 'POST', cookie: aliceCookie,
        });
        assert.equal(timerResumed.data.timer.running, true);

        const firstScore = await request(`/chinese-eight-ball/games/${gameId}/score-events`, {
            method: 'POST', cookie: aliceCookie, body: { sideIndex: 0, scoreType: 'normal' },
        });
        assert.equal(firstScore.response.status, 201);
        assert.equal(firstScore.data.sides[0].score, 1);
        assert.equal(firstScore.data.events[0].score_delta, 1);

        const updated = await request(`/chinese-eight-ball/games/${gameId}`, {
            method: 'PUT', cookie: aliceCookie,
            body: {
                name: '周末八球改版', playerOneName: '阿明', playerTwoName: '阿珍',
                normalScore: 3, breakAndRunScore: 4, comeFromBehindScore: 5, endMode: 'race_to_score', raceTarget: 6,
            },
        });
        assert.equal(updated.response.status, 200);
        assert.equal(updated.data.sides[0].score, 1);
        assert.equal(updated.data.game.status, 'active');

        const secondScore = await request(`/chinese-eight-ball/games/${gameId}/score-events`, {
            method: 'POST', cookie: aliceCookie, body: { sideIndex: 0, scoreType: 'normal' },
        });
        assert.equal(secondScore.response.status, 201);
        assert.equal(secondScore.data.sides[0].score, 4);
        assert.equal(secondScore.data.events[1].score_delta, 3);
        const completed = await request(`/chinese-eight-ball/games/${gameId}/score-events`, {
            method: 'POST', cookie: aliceCookie, body: { sideIndex: 0, scoreType: 'break_and_run' },
        });
        assert.equal(completed.response.status, 201);
        assert.equal(completed.data.sides[0].score, 8);
        assert.equal(completed.data.sides[0].normal_count, 2);
        assert.equal(completed.data.sides[0].break_and_run_count, 1);
        assert.equal(completed.data.game.status, 'completed');
        assert.equal(completed.data.timer.running, false);
        assert.equal(completed.data.timer.elapsed_ms >= timerStopped.data.timer.elapsed_ms, true);
        assert.equal(completed.data.race.winner_side_index, 0);
        assert.equal((await request(`/chinese-eight-ball/games/${gameId}/score-events`, {
            method: 'POST', cookie: aliceCookie, body: { sideIndex: 1, scoreType: 'normal' },
        })).response.status, 409);
        assert.equal((await request(`/chinese-eight-ball/games/${gameId}/undo`, { method: 'POST', cookie: aliceCookie })).response.status, 409);

        const reopened = await request(`/chinese-eight-ball/games/${gameId}/reopen`, { method: 'POST', cookie: aliceCookie });
        assert.equal(reopened.response.status, 200);
        assert.equal(reopened.data.game.status, 'active');
        const undone = await request(`/chinese-eight-ball/games/${gameId}/undo`, { method: 'POST', cookie: aliceCookie });
        assert.equal(undone.response.status, 200);
        assert.equal(undone.data.sides[0].score, 4);
        assert.equal(undone.data.event_count, 2);

        const manualGame = await request('/chinese-eight-ball/games', {
            method: 'POST', cookie: aliceCookie,
            body: {
                name: '手动调分', playerOneName: '甲', playerTwoName: '乙',
                normalScore: 1, breakAndRunScore: 3, comeFromBehindScore: 2, endMode: 'none',
            },
        });
        const manualGameId = manualGame.data.id;
        const manualFinished = await request(`/chinese-eight-ball/games/${manualGameId}/finish`, {
            method: 'POST', cookie: aliceCookie,
        });
        assert.equal(manualFinished.response.status, 200);
        assert.equal(manualFinished.data.game.status, 'completed');
        assert.equal((await request(`/chinese-eight-ball/games/${manualGameId}/manual-score`, {
            method: 'POST', cookie: aliceCookie, body: { sideIndex: 0, targetScore: 1 },
        })).response.status, 409);
        const manualReopened = await request(`/chinese-eight-ball/games/${manualGameId}/reopen`, {
            method: 'POST', cookie: aliceCookie,
        });
        assert.equal(manualReopened.response.status, 200);
        assert.equal(manualReopened.data.timer.running, false);
        for (const scoreType of ['break_and_run', 'come_from_behind', 'normal']) {
            assert.equal((await request(`/chinese-eight-ball/games/${manualGameId}/score-events`, {
                method: 'POST', cookie: aliceCookie, body: { sideIndex: 0, scoreType },
            })).response.status, 201);
        }
        const manualIncrease = await request(`/chinese-eight-ball/games/${manualGameId}/manual-score`, {
            method: 'POST', cookie: aliceCookie, body: { sideIndex: 0, targetScore: 8 },
        });
        assert.equal(manualIncrease.response.status, 201);
        assert.equal(manualIncrease.data.sides[0].score, 8);
        assert.equal(manualIncrease.data.sides[0].normal_count, 2);
        assert.equal(manualIncrease.data.events.at(-1).score_type, 'normal');
        assert.equal(manualIncrease.data.events.at(-1).score_delta, 2);
        assert.equal((await request(`/chinese-eight-ball/games/${manualGameId}/manual-score`, {
            method: 'POST', cookie: aliceCookie, body: { sideIndex: 0, targetScore: -1 },
        })).response.status, 400);

        const manualDecrease = await request(`/chinese-eight-ball/games/${manualGameId}/manual-score`, {
            method: 'POST', cookie: aliceCookie, body: { sideIndex: 0, targetScore: 0 },
        });
        assert.equal(manualDecrease.response.status, 201);
        assert.equal(manualDecrease.data.sides[0].score, 0);
        assert.equal(manualDecrease.data.sides[0].normal_count, 0);
        assert.equal(manualDecrease.data.sides[0].come_from_behind_count, 0);
        assert.equal(manualDecrease.data.sides[0].break_and_run_count, 0);
        const deduction = manualDecrease.data.events.at(-1);
        assert.equal(deduction.score_type, 'manual_deduction');
        assert.deepEqual(JSON.parse(deduction.adjustment_data).mutations.map(mutation => mutation.event?.score_type), [
            'normal', 'normal', 'come_from_behind', 'break_and_run',
        ]);
        const restoreManualDecrease = await request(`/chinese-eight-ball/games/${manualGameId}/undo`, { method: 'POST', cookie: aliceCookie });
        assert.equal(restoreManualDecrease.response.status, 200);
        assert.equal(restoreManualDecrease.data.sides[0].score, 8);
        assert.equal(restoreManualDecrease.data.sides[0].normal_count, 2);
        assert.equal(restoreManualDecrease.data.sides[0].come_from_behind_count, 1);
        assert.equal(restoreManualDecrease.data.sides[0].break_and_run_count, 1);
        const undoManualIncrease = await request(`/chinese-eight-ball/games/${manualGameId}/undo`, { method: 'POST', cookie: aliceCookie });
        assert.equal(undoManualIncrease.response.status, 200);
        assert.equal(undoManualIncrease.data.sides[0].score, 6);

        const listed = await request('/chinese-eight-ball/games', { cookie: aliceCookie });
        assert.equal(listed.data.length, 2);
        assert.equal(listed.data.find(game => game.id === gameId).player_one_score, 4);
        assert.equal((await request(`/chinese-eight-ball/games/${gameId}`, { method: 'DELETE', cookie: bobCookie })).response.status, 404);
        assert.equal((await request(`/chinese-eight-ball/games/${gameId}`, { method: 'DELETE', cookie: aliceCookie })).response.status, 200);
        assert.equal((await request(`/chinese-eight-ball/games/${manualGameId}`, { method: 'DELETE', cookie: aliceCookie })).response.status, 200);
        assert.equal((await request(`/chinese-eight-ball/games/${gameId}`, { cookie: aliceCookie })).response.status, 404);
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
