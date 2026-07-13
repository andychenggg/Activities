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

test('big two games calculate penalties, protect ownership and rotate public summaries', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-big-two-'));
    const dbPath = path.join(tempDir, 'big-two.db');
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

        const created = await request('/big-two/games', {
            method: 'POST',
            cookie: aliceCookie,
            body: {
                name: '周末锄大D',
                playerCount: 4,
                playerNames: ['阿明', '阿珍', '阿强', '阿丽'],
                scoreMode: 'rules',
                rules: {
                    twoRule: 'double',
                    twoCardBonus: 1,
                    thresholds: { 8: 2, 10: 3, 13: 4 },
                },
            },
        });
        assert.equal(created.response.status, 201);
        const gameId = created.data.id;

        const forbidden = await request(`/big-two/games/${gameId}`, { cookie: bobCookie });
        assert.equal(forbidden.response.status, 404);

        const detail = await request(`/big-two/games/${gameId}`, { cookie: aliceCookie });
        const playerIds = detail.data.players.map(player => player.id);
        const invalid = await request(`/big-two/games/${gameId}/rounds`, {
            method: 'POST', cookie: aliceCookie,
            body: { results: playerIds.map(playerId => ({ playerId, remainingCards: 1, caughtTwos: 5 })) },
        });
        assert.equal(invalid.response.status, 400);

        const added = await request(`/big-two/games/${gameId}/rounds`, {
            method: 'POST', cookie: aliceCookie,
            body: {
                results: [
                    { playerId: playerIds[0], remainingCards: 8, caughtTwos: 1 },
                    { playerId: playerIds[1], remainingCards: 0, caughtTwos: 0 },
                    { playerId: playerIds[2], remainingCards: 10, caughtTwos: 0 },
                    { playerId: playerIds[3], remainingCards: 13, caughtTwos: 2 },
                ],
            },
        });
        assert.equal(added.response.status, 201);

        const scored = await request(`/big-two/games/${gameId}`, { cookie: aliceCookie });
        const penalties = Object.fromEntries(scored.data.summary.map(item => [item.name, item.total_penalty]));
        assert.deepEqual(penalties, { 阿珍: 0, 阿强: 30, 阿明: 32, 阿丽: 208 });
        const winnerStats = scored.data.summary.find(item => item.name === '阿珍');
        assert.equal(winnerStats.wins, 1);
        assert.equal(winnerStats.twos_captured, 3);
        assert.equal(winnerStats.average_penalty, 0);

        const edited = await request(`/big-two/games/${gameId}/rounds/${added.data.id}`, {
            method: 'PUT', cookie: aliceCookie,
            body: {
                results: [
                    { playerId: playerIds[0], remainingCards: 4, caughtTwos: 0 },
                    { playerId: playerIds[1], remainingCards: 0, caughtTwos: 0 },
                    { playerId: playerIds[2], remainingCards: 10, caughtTwos: 0 },
                    { playerId: playerIds[3], remainingCards: 13, caughtTwos: 2 },
                ],
            },
        });
        assert.equal(edited.response.status, 200);

        const settled = await request(`/big-two/games/${gameId}/settle`, { method: 'POST', cookie: aliceCookie });
        assert.equal(settled.response.status, 200);
        const blocked = await request(`/big-two/games/${gameId}/rounds`, {
            method: 'POST', cookie: aliceCookie,
            body: { results: playerIds.map(playerId => ({ playerId, remainingCards: 0, caughtTwos: 0 })) },
        });
        assert.equal(blocked.response.status, 409);
        const reopened = await request(`/big-two/games/${gameId}/reopen`, { method: 'POST', cookie: aliceCookie });
        assert.equal(reopened.response.status, 200);

        const firstShare = await request(`/big-two/games/${gameId}/players/${playerIds[0]}/share`, { method: 'POST', cookie: aliceCookie });
        assert.equal(firstShare.response.status, 201);
        const publicSummary = await request(`/public/big-two/summary/${firstShare.data.token}`);
        assert.equal(publicSummary.response.status, 200);
        assert.equal(publicSummary.data.player.total_penalty, 4);
        const secondShare = await request(`/big-two/games/${gameId}/players/${playerIds[0]}/share`, { method: 'POST', cookie: aliceCookie });
        assert.equal(secondShare.response.status, 201);
        const oldLink = await request(`/public/big-two/summary/${firstShare.data.token}`);
        assert.equal(oldLink.response.status, 404);
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
