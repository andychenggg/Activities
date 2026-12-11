// 线上德扑 API 测试共用：临时数据库、可控时钟与牌堆、登录与命令封装
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { initializeFreshDatabase } = require('../../migrations');
const { createDeck } = require('../../texas-holdem-engine');

// 按引擎发牌顺序构造牌堆：holes 按“按钮左手第一位起”的顺序给出；variant 为 short_deck 时用 36 张短牌补位
function stackDeck(holes, board = [], variant = 'holdem') {
    const used = new Set([...holes.flat(), ...board]);
    const filler = createDeck(variant).filter(card => !used.has(card));
    const deck = [];
    holes.forEach(hole => deck.push(hole[0]));
    holes.forEach(hole => deck.push(hole[1]));
    const take = () => filler.shift();
    const [f1, f2, f3, turn, river] = board;
    deck.push(take(), f1 || take(), f2 || take(), f3 || take(), take(), turn || take(), take(), river || take());
    return [...deck, ...filler];
}

async function startHarness(users = [['alice', 'Alice'], ['bob', 'Bob']]) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-texas-online-'));
    const dbPath = path.join(tempDir, 'texas-online.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    users.forEach(([username, nickname]) => {
        db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`).run(username, bcrypt.hashSync('password123', 4), nickname);
    });
    db.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    delete require.cache[require.resolve('../../db')];
    delete require.cache[require.resolve('../../app')];
    const app = require('../../app');
    const online = require('../../texas-holdem-online');
    // step > 0 时每次读时间都前进 step 毫秒，模拟一次请求内部真实时间在流逝
    const clock = { now: 1_000_000_000, step: 0 };
    let deck = null;
    online.setTestHooks({
        now: () => { const value = clock.now; clock.now += clock.step; return value; },
        random: (a, b) => (b === undefined ? 0 : a),
        deck: variant => (deck ? [...deck] : undefined) || require('../../texas-holdem-engine').createDeck(variant),
    });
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
        return { status: response.status, data: text ? JSON.parse(text) : null, text };
    };
    const login = async username => {
        const response = await fetch(`${baseUrl}/login`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ username, password: 'password123' }),
        });
        return response.headers.get('set-cookie')?.split(';')[0] || '';
    };

    const harness = {
        db: new Database(dbPath),
        clock,
        request,
        login,
        setDeck(next) { deck = next; },
        tick(ms) { clock.now += ms; },
        async createGame(cookie, body) {
            const created = await request('/texas-holdem/games', {
                method: 'POST', cookie,
                body: { name: '线上桌', seatCount: 4, initialStack: 1000, smallBlind: 10, bigBlind: 20, playMode: 'online', ...body },
            });
            return created;
        },
        hostGet: async (cookie, gameId) => (await request(`/texas-holdem/games/${gameId}`, { cookie })).data,
        async hostCommand(cookie, gameId, command, extra = {}) {
            const snapshot = await harness.hostGet(cookie, gameId);
            return request(`/texas-holdem/games/${gameId}/commands`, {
                method: 'POST', cookie, body: { command, expectedRevision: snapshot.game.revision, ...extra },
            });
        },
        publicGet: async (invite, token) => (await request(`/public/texas-holdem/${invite}${token ? `?participantToken=${encodeURIComponent(token)}` : ''}`)).data,
        async publicCommand(invite, token, command, extra = {}) {
            const snapshot = await harness.publicGet(invite, token);
            return request(`/public/texas-holdem/${invite}/commands`, {
                method: 'POST', body: { command, participantToken: token, expectedRevision: snapshot.game.revision, ...extra },
            });
        },
        async joinGuest(invite, name, cookie) {
            return request(`/public/texas-holdem/${invite}/join`, { method: 'POST', body: { name }, cookie });
        },
        async close() {
            harness.db.close();
            online.setTestHooks();
            await new Promise(resolve => server.close(resolve));
        },
    };
    return harness;
}

module.exports = { stackDeck, startHarness };
