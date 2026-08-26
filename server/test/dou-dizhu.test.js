const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { buildSummary, calculateRound, calculateScoreChanges } = require('../dou-dizhu');
const { initializeFreshDatabase } = require('../migrations');

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

test('dou dizhu calculation combines independent multiplier rules and score modes', () => {
    const mixed = calculateRound({
        baseScore: 10,
        bombRule: 'add_base',
        springRule: 'double',
        bombCounts: [2, 1, 0],
        springType: 'spring',
    });
    assert.deepEqual(mixed, {
        base_score: 10, bomb_total: 3, add_triggers: 3, double_triggers: 1, multiplier: 8, unit_score: 80,
    });

    const players = [
        { id: 1, seat_index: 0, name: '甲', initial_score: 10 },
        { id: 2, seat_index: 1, name: '乙', initial_score: 0 },
        { id: 3, seat_index: 2, name: '丙', initial_score: -10 },
    ];
    const result = buildSummary(players, [{
        id: 1, round_number: 1, base_score: 2, landlord_player_id: 1,
        winner_camp: 'landlord', spring_type: 'spring', bombs: [
            { player_id: 1, bomb_count: 1 }, { player_id: 2, bomb_count: 0 }, { player_id: 3, bomb_count: 0 },
        ],
    }], { score_mode: 'zero_sum', bomb_rule: 'double', spring_rule: 'add_base' });
    const scores = Object.fromEntries(result.summary.map(item => [item.name, item.current_score]));
    assert.deepEqual(scores, { 甲: 26, 乙: -8, 丙: -18 });
    assert.equal(result.rounds[0].unit_score, 8);
    assert.equal(result.summary[0].name, '甲');
});

test('dou dizhu extra doubles settle each farmer independently and cap the final unit score', () => {
    const players = [
        { id: 1, seat_index: 0, name: '地主', initial_score: 0 },
        { id: 2, seat_index: 1, name: '农民甲', initial_score: 0 },
        { id: 3, seat_index: 2, name: '农民乙', initial_score: 0 },
    ];
    const result = buildSummary(players, [{
        id: 1, round_number: 1, base_score: 3, landlord_player_id: 1,
        winner_camp: 'landlord', spring_type: 'none', bombs: [
            { player_id: 1, bomb_count: 0, extra_double_count: 1 },
            { player_id: 2, bomb_count: 0, extra_double_count: 1 },
            { player_id: 3, bomb_count: 0, extra_double_count: 0 },
        ],
    }], { score_mode: 'zero_sum', bomb_rule: 'double', spring_rule: 'double' });

    assert.deepEqual(Object.fromEntries(result.summary.map(item => [item.name, item.current_score])), {
        地主: 18, 农民乙: -6, 农民甲: -12,
    });
    assert.equal(result.rounds[0].unit_score, 3);
    assert.equal(result.rounds[0].highest_settlement_unit_score, 12);
    assert.deepEqual(Object.fromEntries(result.rounds[0].results.filter(item => item.role === 'farmer').map(item => [item.name, item.settlement_unit_score])), {
        农民甲: 12, 农民乙: 6,
    });
    assert.equal(result.overall.total_extra_doubles, 2);
    assert.equal(result.overall.highest_unit_score, 12);

    assert.match(calculateScoreChanges({
        players, landlordPlayerId: 1, winnerCamp: 'landlord', unitScore: 1,
        scoreMode: 'winner_only', extraDoubleCounts: [1, 0, 0],
    }).error, /不支持额外翻倍/);
    assert.match(calculateScoreChanges({
        players, landlordPlayerId: 1, winnerCamp: 'landlord', unitScore: 999999999,
        scoreMode: 'zero_sum', extraDoubleCounts: [1, 0, 0],
    }).error, /结算单价过高/);
});

test('dou dizhu APIs enforce ownership, recalculate records, settle and cascade delete', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-dou-dizhu-'));
    const dbPath = path.join(tempDir, 'dou-dizhu.db');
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
        const created = await request('/dou-dizhu/games', {
            method: 'POST', cookie: aliceCookie,
            body: {
                playerNames: ['阿明', '阿珍', '阿强'], initialScores: [10, 0, -10], defaultBaseScore: 2,
                scoreMode: 'zero_sum', bombRule: 'double', springRule: 'add_base',
            },
        });
        assert.equal(created.response.status, 201);
        const gameId = created.data.id;
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { cookie: bobCookie })).response.status, 404);

        const detail = await request(`/dou-dizhu/games/${gameId}`, { cookie: aliceCookie });
        const playerIds = detail.data.players.map(player => player.id);
        assert.equal(detail.data.game.extra_multiplier_enabled, 0);
        const rejectedWinnerOnly = await request('/dou-dizhu/games', {
            method: 'POST', cookie: aliceCookie,
            body: {
                playerNames: ['一', '二', '三'], initialScores: [0, 0, 0], defaultBaseScore: 3,
                scoreMode: 'winner_only', bombRule: 'double', springRule: 'double', extraMultiplierEnabled: true,
            },
        });
        assert.equal(rejectedWinnerOnly.response.status, 400);
        const rejectedWhileDisabled = await request(`/dou-dizhu/games/${gameId}/rounds`, {
            method: 'POST', cookie: aliceCookie,
            body: {
                baseScore: 3, landlordPlayerId: playerIds[0], winnerCamp: 'landlord', springType: 'none',
                bombs: playerIds.map((playerId, index) => ({ playerId, bombCount: 0, extraDoubleCount: index === 0 ? 1 : 0 })),
            },
        });
        assert.equal(rejectedWhileDisabled.response.status, 400);
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { method: 'PUT', cookie: bobCookie, body: { extraMultiplierEnabled: true } })).response.status, 404);
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { method: 'PUT', cookie: aliceCookie, body: { extraMultiplierEnabled: true } })).response.status, 200);
        const extraRound = await request(`/dou-dizhu/games/${gameId}/rounds`, {
            method: 'POST', cookie: aliceCookie,
            body: {
                baseScore: 3, landlordPlayerId: playerIds[0], winnerCamp: 'landlord', springType: 'none',
                bombs: playerIds.map((playerId, index) => ({ playerId, bombCount: 0, extraDoubleCount: index < 2 ? 1 : 0 })),
            },
        });
        assert.equal(extraRound.response.status, 201);
        const extraScored = await request(`/dou-dizhu/games/${gameId}`, { cookie: aliceCookie });
        assert.deepEqual(Object.fromEntries(extraScored.data.summary.map(item => [item.name, item.current_score])), { 阿明: 28, 阿强: -16, 阿珍: -12 });
        assert.equal(extraScored.data.rounds[0].highest_settlement_unit_score, 12);
        assert.equal(extraScored.data.overall.total_extra_doubles, 2);
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { method: 'PUT', cookie: aliceCookie, body: { extraMultiplierEnabled: false } })).response.status, 200);
        const preservedUpdate = await request(`/dou-dizhu/games/${gameId}/rounds/${extraRound.data.id}`, {
            method: 'PUT', cookie: aliceCookie,
            body: {
                baseScore: 3, landlordPlayerId: playerIds[0], winnerCamp: 'landlord', springType: 'none',
                bombs: playerIds.map(playerId => ({ playerId, bombCount: 0 })),
            },
        });
        assert.equal(preservedUpdate.response.status, 200);
        const preserved = await request(`/dou-dizhu/games/${gameId}`, { cookie: aliceCookie });
        assert.equal(preserved.data.overall.total_extra_doubles, 2);
        assert.equal((await request(`/dou-dizhu/games/${gameId}/rounds/${extraRound.data.id}`, { method: 'DELETE', cookie: aliceCookie })).response.status, 200);
        const invalidSpring = await request(`/dou-dizhu/games/${gameId}/rounds`, {
            method: 'POST', cookie: aliceCookie,
            body: { baseScore: 2, landlordPlayerId: playerIds[0], winnerCamp: 'landlord', springType: 'reverse_spring', bombs: playerIds.map(playerId => ({ playerId, bombCount: 0 })) },
        });
        assert.equal(invalidSpring.response.status, 400);
        const added = await request(`/dou-dizhu/games/${gameId}/rounds`, {
            method: 'POST', cookie: aliceCookie,
            body: {
                baseScore: 2, landlordPlayerId: playerIds[0], winnerCamp: 'landlord', springType: 'spring',
                bombs: [{ playerId: playerIds[0], bombCount: 1 }, { playerId: playerIds[1], bombCount: 0 }, { playerId: playerIds[2], bombCount: 0 }],
            },
        });
        assert.equal(added.response.status, 201);
        const scored = await request(`/dou-dizhu/games/${gameId}`, { cookie: aliceCookie });
        assert.deepEqual(Object.fromEntries(scored.data.summary.map(item => [item.name, item.current_score])), { 阿明: 26, 阿珍: -8, 阿强: -18 });
        assert.equal(scored.data.rounds[0].unit_score, 8);
        const listed = await request('/dou-dizhu/games', { cookie: aliceCookie });
        assert.equal(listed.data.length, 1);
        assert.equal(listed.data[0].round_count, 1);
        assert.equal(listed.data[0].player_names, '阿明 / 阿珍 / 阿强');

        const updated = await request(`/dou-dizhu/games/${gameId}/rounds/${added.data.id}`, {
            method: 'PUT', cookie: aliceCookie,
            body: { baseScore: 2, landlordPlayerId: playerIds[0], winnerCamp: 'farmers', springType: 'none', bombs: playerIds.map(playerId => ({ playerId, bombCount: 0 })) },
        });
        assert.equal(updated.response.status, 200);
        const edited = await request(`/dou-dizhu/games/${gameId}`, { cookie: aliceCookie });
        assert.deepEqual(Object.fromEntries(edited.data.summary.map(item => [item.name, item.current_score])), { 阿珍: 2, 阿明: 6, 阿强: -8 });

        assert.equal((await request(`/dou-dizhu/games/${gameId}/rounds/${added.data.id}`, { method: 'DELETE', cookie: aliceCookie })).response.status, 200);
        const cleared = await request(`/dou-dizhu/games/${gameId}`, { cookie: aliceCookie });
        assert.deepEqual(Object.fromEntries(cleared.data.summary.map(item => [item.name, item.current_score])), { 阿明: 10, 阿珍: 0, 阿强: -10 });
        const secondRound = await request(`/dou-dizhu/games/${gameId}/rounds`, {
            method: 'POST', cookie: aliceCookie,
            body: { baseScore: 1, landlordPlayerId: playerIds[1], winnerCamp: 'farmers', springType: 'reverse_spring', bombs: playerIds.map(playerId => ({ playerId, bombCount: 0 })) },
        });
        assert.equal(secondRound.response.status, 201);
        assert.equal((await request(`/dou-dizhu/games/${gameId}/settle`, { method: 'POST', cookie: aliceCookie })).response.status, 200);
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { method: 'PUT', cookie: aliceCookie, body: { extraMultiplierEnabled: true } })).response.status, 409);
        assert.equal((await request(`/dou-dizhu/games/${gameId}/rounds`, { method: 'POST', cookie: aliceCookie, body: { baseScore: 1, landlordPlayerId: playerIds[0], winnerCamp: 'landlord', springType: 'none', bombs: playerIds.map(playerId => ({ playerId, bombCount: 0 })) } })).response.status, 409);
        assert.equal((await request(`/dou-dizhu/games/${gameId}/reopen`, { method: 'POST', cookie: aliceCookie })).response.status, 200);
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { method: 'DELETE', cookie: bobCookie })).response.status, 404);
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { method: 'DELETE', cookie: aliceCookie })).response.status, 200);
        assert.equal((await request(`/dou-dizhu/games/${gameId}`, { cookie: aliceCookie })).response.status, 404);
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
