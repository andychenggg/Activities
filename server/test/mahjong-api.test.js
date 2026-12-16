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

async function createTestApp() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-mahjong-api-'));
    const dbPath = path.join(tempDir, 'mahjong.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    const insertUser = db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    insertUser.run('alice', bcrypt.hashSync('password123', 4), '小明');
    insertUser.run('bob', bcrypt.hashSync('password123', 4), '小红');
    insertUser.run('carol', bcrypt.hashSync('password123', 4), '小刚');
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

    const request = async (route, { method = 'GET', body, cookie, origin, headers = {} } = {}) => {
        const res = await fetch(`${baseUrl}${route}`, {
            method,
            headers: {
                ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
                ...(cookie ? { cookie } : {}),
                ...(origin ? { origin } : {}),
                ...headers,
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const text = await res.text();
        let data = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = text;
        }
        return { status: res.status, data, headers: res.headers };
    };

    const login = async (username) => {
        const res = await request('/login', { method: 'POST', body: { username, password: 'password123' } });
        assert.equal(res.status, 200);
        return cookieFrom(res);
    };

    const close = async () => {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    };

    return { request, login, close, baseUrl };
}

test('AC-01~AC-12, AC-22, AC-23, AC-29, AC-32: host_only full lifecycle, readonly boundary, reopen, and 3-player game', async () => {
    const { request, login, close } = await createTestApp();
    try {
        const cookieA = await login('alice');
        const cookieB = await login('bob');

        // AC-01: 未登录 401 & 跨站 Origin 403
        assert.equal((await request('/mahjong/games')).status, 401);
        assert.equal((await request('/mahjong/games', {
            method: 'POST',
            body: { name: 'anon', recordMode: 'host_only', seatCount: 4, initialBuyIn: 100, playerNames: ['A', 'B', 'C', 'D'] },
        })).status, 401);
        assert.equal((await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            origin: 'https://evil.example',
            body: { name: 'csrf', recordMode: 'host_only', seatCount: 4, initialBuyIn: 100, playerNames: ['A', 'B', 'C', 'D'] },
        })).status, 403);

        // AC-02 & AC-29: 建桌校验 + 禁止辅助算分字段
        assert.equal((await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { recordMode: 'host_only', seatCount: 2, initialBuyIn: 100, playerNames: ['A', 'B'] },
        })).status, 400);
        assert.equal((await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { recordMode: 'host_only', seatCount: 5, initialBuyIn: 100, playerNames: ['1', '2', '3', '4', '5'] },
        })).status, 400);
        assert.equal((await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { recordMode: 'host_only', seatCount: 4, initialBuyIn: 10.5, playerNames: ['A', 'B', 'C', 'D'] },
        })).status, 400);
        const badFanCreate = await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { recordMode: 'host_only', seatCount: 4, initialBuyIn: 100, playerNames: ['A', 'B', 'C', 'D'], baseScore: 2 },
        });
        assert.equal(badFanCreate.status, 400);
        assert.equal(badFanCreate.data.code, 'UNKNOWN_FIELD');

        // 合法创建 4 人 A 模式
        const createdRes = await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { name: 'A模式4人', recordMode: 'host_only', seatCount: 4, initialBuyIn: 100, playerNames: ['东家', '南家', '西家', '北家'] },
        });
        assert.equal(createdRes.status, 201);
        const { id: gameId, readonlyToken, inviteToken, snapshot: s0 } = createdRes.data;
        assert.equal(inviteToken, null);
        assert.ok(readonlyToken && readonlyToken.length >= 16);
        assert.equal(s0.game.status, 'active');
        assert.equal('base_score' in s0.game, false);
        assert.equal('fan_calc_mode' in s0.game, false);
        assert.equal('score_cap' in s0.game, false);
        assert.deepEqual(s0.players.map(p => p.current_chips), [100, 100, 100, 100]);

        // AC-01: 跨用户隔离 404
        assert.equal((await request(`/mahjong/games/${gameId}`, { cookie: cookieB })).status, 404);
        assert.equal((await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'settle_game', expectedRevision: 1 },
        })).status, 404);
        assert.equal((await request(`/mahjong/games/${gameId}`, { method: 'DELETE', cookie: cookieB })).status, 404);

        // AC-04: 公开只读链接权限边界与轮换
        const pubRo = await request(`/public/mahjong/${readonlyToken}`);
        assert.equal(pubRo.status, 200);
        assert.equal(pubRo.data.viewer.kind, 'readonly');
        assert.equal(pubRo.data.viewer.can_act, false);
        assert.equal(pubRo.data.viewer.can_join, false);
        assert.equal('owner_id' in pubRo.data.game, false);
        assert.ok(pubRo.data.players.every(p => !('user_id' in p) && !('participant_token_hash' in p)));
        assert.ok(pubRo.data.audit_logs.every(l => !('actor_user_id' in l)));

        const roJoin = await request(`/public/mahjong/${readonlyToken}/join`, {
            method: 'POST',
            body: { seatIndex: 1, name: '闯入者' },
        });
        assert.equal(roJoin.status, 403);
        assert.equal(roJoin.data.code, 'READONLY_LINK_FORBIDDEN');

        const roCmd = await request(`/public/mahjong/${readonlyToken}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'rebuy', expectedRevision: 1, seatIndex: 0, amount: 100 },
        });
        assert.equal(roCmd.status, 403);
        assert.equal(roCmd.data.code, 'READONLY_LINK_FORBIDDEN');

        let rev = s0.game.revision;
        const rotRes = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'rotate_link', expectedRevision: rev, linkType: 'readonly' },
        });
        assert.equal(rotRes.status, 200);
        rev = rotRes.data.revision;
        const newRoToken = rotRes.data.token;
        assert.equal((await request(`/public/mahjong/${readonlyToken}`)).status, 404);
        assert.equal((await request(`/public/mahjong/${newRoToken}`)).status, 200);

        // sinceRevision 轻量返回
        const unchangedRes = await request(`/mahjong/games/${gameId}?sinceRevision=${rev}`, { cookie: cookieA });
        assert.equal(unchangedRes.status, 200);
        assert.deepEqual(unchangedRes.data, { unchanged: true, revision: rev });

        // AC-29: 事件里传 fan / base_score / capped -> 400 UNKNOWN_FIELD
        const fanEventRes = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'zimo', winner_seat: 0, unit_score: 8, fan: 3 }] },
        });
        assert.equal(fanEventRes.status, 400);
        assert.equal(fanEventRes.data.code, 'UNKNOWN_FIELD');

        // AC-05 & AC-06: 7类事件 + 复合把
        let res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'zimo', winner_seat: 0, unit_score: 8, note: '清一色' }] },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [124, 92, 92, 92]);

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: {
                command: 'submit_round',
                expectedRevision: rev,
                events: [{ type: 'dianpao', loser_seat: 2, winners: [{ seat_index: 0, amount: 16 }, { seat_index: 1, amount: 8 }] }],
            },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [140, 100, 68, 92]);

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: {
                command: 'submit_round',
                expectedRevision: rev,
                events: [
                    { type: 'an_gang', winner_seat: 1, unit_score: 2 },
                    { type: 'ming_gang', winner_seat: 3, payer_seat: 0, amount: 4 },
                    { type: 'bu_gang', winner_seat: 2, unit_score: 1 },
                    { type: 'zimo', winner_seat: 0, unit_score: 10, payer_seats: [1, 3] },
                ],
            },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [153, 95, 69, 83]);

        // AC-07: 非零和与空事件拒绝
        const nonZero = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'free_transfer', deltas: [10, -5, 0, 0] }] },
        });
        assert.equal(nonZero.status, 400);
        assert.equal(nonZero.data.code, 'ZERO_SUM_VIOLATION');
        const emptyEv = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: rev, events: [] },
        });
        assert.equal(emptyEv.status, 400);
        assert.equal(emptyEv.data.code, 'EMPTY_ROUND_EVENTS');

        // AC-08: 负余额不卡牌局
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'free_transfer', deltas: [120, 0, -120, 0] }] },
        });
        rev = res.data.revision;
        assert.equal(res.data.snapshot.players[2].current_chips, -51);
        assert.equal(res.data.snapshot.players[2].is_negative, true);

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'dianpao', loser_seat: 2, winners: [{ seat_index: 3, amount: 19 }] }] },
        });
        rev = res.data.revision;
        const round5Id = res.data.roundId;
        assert.equal(res.data.snapshot.players[2].current_chips, -70);

        // AC-09: 一键补码 + 自定义补码 + 撤销补码
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'rebuy', expectedRevision: rev, seatIndex: 2 },
        });
        rev = res.data.revision;
        assert.equal(res.data.snapshot.players[2].total_buy_in, 200);
        assert.equal(res.data.snapshot.players[2].current_chips, 30);
        assert.equal(res.data.snapshot.players[2].net_profit, -170);

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'rebuy', expectedRevision: rev, seatIndex: 2, amount: 50 },
        });
        rev = res.data.revision;
        const extraRebuyId = res.data.rebuyId;
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'void_rebuy', expectedRevision: rev, rebuyId: extraRebuyId, reason: '点重了' },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.equal(res.data.snapshot.players[2].total_buy_in, 200);

        // AC-10: 乐观锁
        const stale = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: rev - 1, events: [{ type: 'liuju' }] },
        });
        assert.equal(stale.status, 409);
        assert.equal(stale.data.code, 'REVISION_CONFLICT');
        assert.equal(stale.data.revision, rev);

        const missingRev = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', events: [{ type: 'liuju' }] },
        });
        assert.equal(missingRev.status, 400);
        assert.equal(missingRev.data.code, 'INVALID_REVISION');

        // AC-11 & AC-12: 修改已入账 + 撤销已入账 + 防二次撤销
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: {
                command: 'edit_round',
                expectedRevision: rev,
                roundId: round5Id,
                reason: '少算 10 分',
                events: [{ type: 'dianpao', loser_seat: 2, winners: [{ seat_index: 3, amount: 29 }] }],
            },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [273, 95, 20, 112]);
        assert.ok(res.data.snapshot.audit_logs.some(l => l.action === 'round_edited' && l.reason === '少算 10 分' && l.before.deltas[2] === -19 && l.after.deltas[2] === -29));

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'void_round', expectedRevision: rev, roundId: round5Id, reason: '该把作废' },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [273, 95, 49, 83]);

        assert.equal((await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'void_round', expectedRevision: rev, roundId: round5Id, reason: '重复' },
        })).status, 409);

        // AC-22: 结算
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'settle_game', expectedRevision: rev },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.equal(res.data.snapshot.game.status, 'settled');
        assert.equal(res.data.snapshot.settlement.transfers.length, 3);
        assert.equal((await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'liuju' }] },
        })).status, 409);

        // AC-32: 结算后房主重开 -> 再记一把自摸 S=5 -> 再结算按新账本平账；非房主 reopen 404/403
        assert.equal((await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'reopen_game', expectedRevision: rev },
        })).status, 404);

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'reopen_game', expectedRevision: rev, reason: '漏记一把' },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.equal(res.data.snapshot.game.status, 'active');
        assert.equal(res.data.snapshot.game.settled_at, null);
        assert.ok(res.data.snapshot.audit_logs.some(l => l.action === 'game_reopened' && l.reason === '漏记一把'));

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'zimo', winner_seat: 1, unit_score: 5 }] },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        // 原 chips [273, 95, 49, 83] + [-5, +15, -5, -5] => [268, 110, 44, 78], net [+168, +10, -156, -22]
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [268, 110, 44, 78]);

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'settle_game', expectedRevision: rev },
        });
        assert.equal(res.status, 200);
        assert.equal(res.data.snapshot.conservation.balanced, true);
        assert.equal(res.data.snapshot.conservation.net_sum, 0);
        assert.equal(res.data.snapshot.settlement.transfers.reduce((s, t) => s + t.amount, 0), 178);

        // AC-23: 3 人局闭环
        const g3 = await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { name: '3人局', recordMode: 'host_only', seatCount: 3, initialBuyIn: 100, playerNames: ['东', '南', '西'] },
        });
        assert.equal(g3.status, 201);
        let r3 = g3.data.snapshot.game.revision;
        res = await request(`/mahjong/games/${g3.data.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: r3, events: [{ type: 'zimo', winner_seat: 0, unit_score: 15 }] },
        });
        r3 = res.data.revision;
        res = await request(`/mahjong/games/${g3.data.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: r3, events: [{ type: 'dianpao', loser_seat: 1, winners: [{ seat_index: 2, amount: 25 }] }, { type: 'an_gang', winner_seat: 2, unit_score: 5 }] },
        });
        r3 = res.data.revision;
        res = await request(`/mahjong/games/${g3.data.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: r3, events: [{ type: 'dianpao', loser_seat: 1, winners: [{ seat_index: 0, amount: 80 }] }] },
        });
        r3 = res.data.revision;
        assert.equal(res.data.snapshot.players[1].current_chips, -25);
        res = await request(`/mahjong/games/${g3.data.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'rebuy', expectedRevision: r3, seatIndex: 1 },
        });
        r3 = res.data.revision;
        res = await request(`/mahjong/games/${g3.data.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'settle_game', expectedRevision: r3 },
        });
        assert.deepEqual(res.data.snapshot.settlement.transfers, [
            { from_seat: 1, from: '南', to_seat: 0, to: '东', amount: 105 },
            { from_seat: 1, from: '南', to_seat: 2, to: '西', amount: 20 },
        ]);
    } finally {
        await close();
    }
});

test('AC-13~AC-21, AC-31, AC-34, AC-35: multi_confirm full flow, concurrent confirms, proposalVersion conflict, and liuju auto-commit', async () => {
    const { request, login, close } = await createTestApp();
    try {
        const cookieA = await login('alice');
        const cookieB = await login('bob');

        // allowGuests = false 拒绝游客入座
        const noGuest = await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { name: '仅登录', recordMode: 'multi_confirm', seatCount: 4, initialBuyIn: 100, allowGuests: false },
        });
        assert.equal(noGuest.status, 201);
        const guestDenied = await request(`/public/mahjong/${noGuest.data.inviteToken}/join`, {
            method: 'POST',
            body: { seatIndex: 1, name: '游客甲' },
        });
        assert.equal(guestDenied.status, 403);
        assert.equal(guestDenied.data.code, 'GUESTS_DISABLED');

        // B 模式 4 人：房主(Seat 0) + 登录用户 Bob(Seat 1) + 游客2(Seat 2) + 游客3(Seat 3)
        const created = await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { name: 'B模式并发局', recordMode: 'multi_confirm', seatCount: 4, initialBuyIn: 100, allowGuests: true },
        });
        assert.equal(created.status, 201);
        const gameId = created.data.id;
        const inviteToken = created.data.inviteToken;
        const readonlyToken = created.data.readonlyToken;
        let rev = created.data.snapshot.game.revision;

        // 只读链接禁止 join
        assert.equal((await request(`/public/mahjong/${readonlyToken}/join`, {
            method: 'POST',
            body: { seatIndex: 1, name: '错链接' },
        })).status, 403);

        // 未满座开局 409；观战写命令 403
        assert.equal((await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'start_game', expectedRevision: rev },
        })).status, 409);
        assert.equal((await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'liuju' }] },
        })).status, 403);

        // 入座
        let joinRes = await request(`/public/mahjong/${inviteToken}/join`, {
            method: 'POST',
            cookie: cookieB,
            body: { seatIndex: 1 },
        });
        assert.equal(joinRes.status, 201);
        assert.equal(joinRes.data.participantToken, null);
        assert.equal((await request(`/mahjong/games/${gameId}`, { cookie: cookieB })).status, 200);

        joinRes = await request(`/public/mahjong/${inviteToken}/join`, {
            method: 'POST',
            body: { seatIndex: 2, name: '小西' },
        });
        assert.equal(joinRes.status, 201);
        const tok2 = joinRes.data.participantToken;

        joinRes = await request(`/public/mahjong/${inviteToken}/join`, {
            method: 'POST',
            body: { seatIndex: 3, name: '小北' },
        });
        assert.equal(joinRes.status, 201);
        const tok3 = joinRes.data.participantToken;
        rev = joinRes.data.snapshot.game.revision;

        // 开局锁座
        let res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'start_game', expectedRevision: rev },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;

        // 开局后禁止离座和再入座
        assert.equal((await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'leave_seat', expectedRevision: rev, participantToken: tok2 },
        })).status, 409);
        assert.equal((await request(`/public/mahjong/${inviteToken}/join`, {
            method: 'POST',
            body: { seatIndex: 2, name: '顶座' },
        })).status, 409);

        // AC-34: B 模式流局免全桌确认直接入账，提交人或房主直接撤销，第三方 403
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'liuju', note: '荒庄1' }] },
        });
        assert.equal(res.status, 200);
        assert.equal(res.data.applied, true);
        assert.equal(res.data.autoCommitted, true);
        assert.equal(res.data.snapshot.pending_proposal, null);
        assert.equal(res.data.snapshot.rounds.length, 1);
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [100, 100, 100, 100]);
        assert.equal(res.data.snapshot.audit_logs[0].meta.auto_committed, true);
        const liujuRoundId = res.data.roundId;
        rev = res.data.revision;

        // 非提交人非房主（Seat 2）试图撤销流局 -> 403
        assert.equal((await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'void_round', expectedRevision: rev, participantToken: tok2, roundId: liujuRoundId },
        })).status, 403);

        // 提交人（Bob, Seat 1）直接撤销流局，不走提案，写 round_voided
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'void_round', expectedRevision: rev, roundId: liujuRoundId },
        });
        assert.equal(res.status, 200);
        assert.equal(res.data.autoCommitted, true);
        assert.equal(res.data.snapshot.pending_proposal, null);
        assert.equal(res.data.snapshot.rounds[0].status, 'voided');
        assert.ok(res.data.snapshot.audit_logs.some(l => l.action === 'round_voided' && l.target_id === liujuRoundId));
        rev = res.data.revision;

        // AC-14 & AC-15 & AC-34(pending阻止流局): Seat 1 提交非零把进入 pending
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'zimo', winner_seat: 1, unit_score: 10 }] },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        const prop1Id = res.data.proposalId;
        assert.equal(res.data.snapshot.pending_proposal.confirmed_count, 1);
        assert.equal(res.data.snapshot.pending_proposal.version, 1);
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [100, 100, 100, 100]);

        // 有 pending 时再提交流局或补码均返回 409 PENDING_PROPOSAL_EXISTS
        const liujuBlocked = await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'submit_round', expectedRevision: rev, participantToken: tok2, events: [{ type: 'liuju' }] },
        });
        assert.equal(liujuBlocked.status, 409);
        assert.equal(liujuBlocked.data.code, 'PENDING_PROPOSAL_EXISTS');

        const rebuyBlocked = await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'rebuy', expectedRevision: rev, participantToken: tok2, seatIndex: 2, amount: 100 },
        });
        assert.equal(rebuyBlocked.status, 409);
        assert.equal(rebuyBlocked.data.code, 'PENDING_PROPOSAL_EXISTS');

        // AC-16: 发起人自驳 403；空原因 400；Seat 2 填原因驳回成功
        assert.equal((await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'reject_proposal', proposalId: prop1Id, proposalVersion: 1, reason: '自驳' },
        })).status, 403);
        assert.equal((await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'reject_proposal', participantToken: tok2, proposalId: prop1Id, proposalVersion: 1, reason: '  ' },
        })).status, 400);
        res = await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'reject_proposal', participantToken: tok2, proposalId: prop1Id, proposalVersion: 1, reason: '应为 20 分' },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.equal(res.data.snapshot.pending_proposal, null);
        assert.equal(res.data.snapshot.last_rejected_proposal.reject_reason, '应为 20 分');

        // AC-17: 撤回权限测试（使用非零把）
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'submit_round', expectedRevision: rev, events: [{ type: 'ming_gang', winner_seat: 1, payer_seat: 2, amount: 2 }] },
        });
        rev = res.data.revision;
        const cancelPid = res.data.proposalId;
        assert.equal((await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'cancel_proposal', expectedRevision: rev, participantToken: tok2, proposalId: cancelPid },
        })).status, 403);
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'cancel_proposal', expectedRevision: rev, proposalId: cancelPid },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.equal(res.data.snapshot.pending_proposal, null);

        // AC-35: 提案修改版本 +1 清空确认 -> 旧 proposalVersion 确认返回 409 -> 3人同一时刻并发确认：零 409/500，只入账一次！
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'submit_round', expectedRevision: rev, parentProposalId: prop1Id, events: [{ type: 'zimo', winner_seat: 1, unit_score: 12 }] },
        });
        rev = res.data.revision;
        const prop2Id = res.data.proposalId;

        // Seat 0 先确认 v1
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'confirm_proposal', proposalId: prop2Id, proposalVersion: 1 },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.equal(res.data.snapshot.pending_proposal.confirmed_count, 2);

        // 发起人修改待确认提案内容 -> version 变为 2，清空 Seat 0 的确认
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'update_proposal', expectedRevision: rev, proposalId: prop2Id, events: [{ type: 'zimo', winner_seat: 1, unit_score: 20 }] },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.equal(res.data.proposalVersion, 2);
        assert.equal(res.data.snapshot.pending_proposal.version, 2);
        assert.equal(res.data.snapshot.pending_proposal.confirmed_count, 1);

        // 拿旧 proposalVersion=1 确认返回 409 PROPOSAL_VERSION_CONFLICT
        const staleVer = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'confirm_proposal', proposalId: prop2Id, proposalVersion: 1 },
        });
        assert.equal(staleVer.status, 409);
        assert.equal(staleVer.data.code, 'PROPOSAL_VERSION_CONFLICT');
        assert.equal(staleVer.data.proposalVersion, 2);

        // 3 个座位（Seat 0, Seat 2, Seat 3）同一时刻并发确认 proposalVersion=2（外加 Seat 2 重复并发点击测试幂等）
        const [c0, c2, c3, c2Dup] = await Promise.all([
            request(`/mahjong/games/${gameId}/commands`, {
                method: 'POST',
                cookie: cookieA,
                body: { command: 'confirm_proposal', proposalId: prop2Id, proposalVersion: 2 },
            }),
            request(`/public/mahjong/${inviteToken}/commands`, {
                method: 'POST',
                body: { command: 'confirm_proposal', participantToken: tok2, proposalId: prop2Id, proposalVersion: 2 },
            }),
            request(`/public/mahjong/${inviteToken}/commands`, {
                method: 'POST',
                body: { command: 'confirm_proposal', participantToken: tok3, proposalId: prop2Id, proposalVersion: 2 },
            }),
            request(`/public/mahjong/${inviteToken}/commands`, {
                method: 'POST',
                body: { command: 'confirm_proposal', participantToken: tok2, proposalId: prop2Id, proposalVersion: 2 },
            }),
        ]);
        for (const r of [c0, c2, c3, c2Dup]) {
            assert.equal(r.status, 200, `Concurrent confirm should return 200, got ${r.status}: ${JSON.stringify(r.data)}`);
        }

        const afterConcurrent = await request(`/mahjong/games/${gameId}`, { cookie: cookieA });
        assert.equal(afterConcurrent.data.pending_proposal, null);
        const committedRounds = afterConcurrent.data.rounds.filter(r => r.status === 'committed');
        assert.equal(committedRounds.length, 1, 'Must commit strictly once');
        assert.deepEqual(afterConcurrent.data.players.map(p => p.current_chips), [80, 160, 80, 80]);
        rev = afterConcurrent.data.game.revision;
        const roundId = committedRounds[0].id;

        // AC-18 & AC-31: 房主代确认不需等掉线（目标刚活跃 target_was_offline=false），不填原因 400，非房主 403，填原因留痕入账
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'edit_round', expectedRevision: rev, roundId, reason: '改回10分', events: [{ type: 'zimo', winner_seat: 1, unit_score: 10 }] },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        const editPid = res.data.proposalId;
        // 确认前原把与筹码不变
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [80, 160, 80, 80]);

        // Seat 3 刚发心跳保持在线
        await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'heartbeat', participantToken: tok3 },
        });
        // 非房主代确认 403；房主空原因 400
        assert.equal((await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'proxy_confirm_proposal', participantToken: tok2, proposalId: editPid, proposalVersion: 1, targetSeatIndex: 3, reason: '代点' },
        })).status, 403);
        assert.equal((await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'proxy_confirm_proposal', proposalId: editPid, proposalVersion: 1, targetSeatIndex: 3, reason: '' },
        })).status, 400);

        await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'confirm_proposal', proposalId: editPid, proposalVersion: 1 },
        });
        await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'confirm_proposal', participantToken: tok2, proposalId: editPid, proposalVersion: 1 },
        });
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'proxy_confirm_proposal', proposalId: editPid, proposalVersion: 1, targetSeatIndex: 3, reason: '手机没电掉线' },
        });
        assert.equal(res.status, 200);
        assert.equal(res.data.applied, true);
        rev = res.data.revision;
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [90, 130, 90, 90]);
        const editedRound = res.data.snapshot.rounds.find(r => r.id === roundId);
        assert.equal(editedRound.version, 2);
        assert.equal(editedRound.has_proxy_confirm, true);
        assert.ok(editedRound.proxy_confirmations.some(p => p.seat_index === 3 && p.proxy_reason === '手机没电掉线'));
        const proxyAudit = res.data.snapshot.audit_logs.find(l => l.action === 'proposal_proxy_confirmed');
        assert.ok(proxyAudit);
        assert.equal(proxyAudit.reason, '手机没电掉线');
        assert.equal(proxyAudit.meta.target_was_offline, false);

        // AC-20: B 模式撤销非零把需全桌确认
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'void_round', expectedRevision: rev, roundId, reason: '误录作废' },
        });
        assert.equal(res.status, 200);
        const voidPid = res.data.proposalId;
        assert.equal(res.data.snapshot.rounds.find(r => r.id === roundId).status, 'committed');
        await Promise.all([
            request(`/mahjong/games/${gameId}/commands`, { method: 'POST', cookie: cookieB, body: { command: 'confirm_proposal', proposalId: voidPid, proposalVersion: 1 } }),
            request(`/public/mahjong/${inviteToken}/commands`, { method: 'POST', body: { command: 'confirm_proposal', participantToken: tok2, proposalId: voidPid, proposalVersion: 1 } }),
            request(`/public/mahjong/${inviteToken}/commands`, { method: 'POST', body: { command: 'confirm_proposal', participantToken: tok3, proposalId: voidPid, proposalVersion: 1 } }),
        ]);
        const afterVoid = await request(`/mahjong/games/${gameId}`, { cookie: cookieA });
        assert.equal(afterVoid.data.rounds.find(r => r.id === roundId).status, 'voided');
        assert.deepEqual(afterVoid.data.players.map(p => p.current_chips), [100, 100, 100, 100]);
        rev = afterVoid.data.game.revision;

        // AC-21: B 模式补码需全桌确认，且待确认时禁止 settle_game
        res = await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'rebuy', expectedRevision: rev, participantToken: tok2, seatIndex: 2, amount: 100, note: '补一手' },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        const rebuyPid = res.data.proposalId;
        assert.equal(res.data.snapshot.players[2].total_buy_in, 100);

        const settleBlocked = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'settle_game', expectedRevision: rev },
        });
        assert.equal(settleBlocked.status, 409);

        await Promise.all([
            request(`/mahjong/games/${gameId}/commands`, { method: 'POST', cookie: cookieA, body: { command: 'confirm_proposal', proposalId: rebuyPid, proposalVersion: 1 } }),
            request(`/mahjong/games/${gameId}/commands`, { method: 'POST', cookie: cookieB, body: { command: 'confirm_proposal', proposalId: rebuyPid, proposalVersion: 1 } }),
            request(`/public/mahjong/${inviteToken}/commands`, { method: 'POST', body: { command: 'confirm_proposal', participantToken: tok3, proposalId: rebuyPid, proposalVersion: 1 } }),
        ]);
        const afterRebuy = await request(`/mahjong/games/${gameId}`, { cookie: cookieA });
        assert.equal(afterRebuy.data.players[2].total_buy_in, 200);
        assert.equal(afterRebuy.data.players[2].current_chips, 200);
        assert.equal(afterRebuy.data.players[2].net_profit, 0);
        assert.equal(afterRebuy.data.conservation.balanced, true);
    } finally {
        await close();
    }
});

test('AC-30 & AC-33: offline seat auto-proxy confirmation and guest seat claim flow', async () => {
    const { request, login, close } = await createTestApp();
    try {
        const cookieA = await login('alice');
        const cookieB = await login('bob');

        const created = await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { name: '线下与认领局', recordMode: 'multi_confirm', seatCount: 3, initialBuyIn: 100, allowGuests: true },
        });
        assert.equal(created.status, 201);
        const gameId = created.data.id;
        const inviteToken = created.data.inviteToken;
        let rev = created.data.snapshot.game.revision;

        // 游客入座 Seat 1
        const joinGuest = await request(`/public/mahjong/${inviteToken}/join`, {
            method: 'POST',
            body: { seatIndex: 1, name: '游客阿强' },
        });
        assert.equal(joinGuest.status, 201);
        const oldGuestToken = joinGuest.data.participantToken;
        rev = joinGuest.data.snapshot.game.revision;

        // 房主添加线下席位“老王”在 Seat 2（AC-30）
        const addOffline = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'add_offline_seat', expectedRevision: rev, seatIndex: 2, name: '老王' },
        });
        assert.equal(addOffline.status, 200);
        rev = addOffline.data.revision;
        assert.equal(addOffline.data.snapshot.players[2].is_offline_seat, true);
        assert.equal(addOffline.data.snapshot.players[2].claimable, false);
        assert.ok(addOffline.data.snapshot.audit_logs.some(l => l.action === 'offline_seat_added'));

        // 开局
        let res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'start_game', expectedRevision: rev },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;

        // AC-30: 任何提案创建时（由非房主游客发起），线下席位“老王”自动写为房主代确认、原因“线下席位”，并写 proposal_proxy_confirmed 审计
        res = await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: {
                command: 'submit_round',
                expectedRevision: rev,
                participantToken: oldGuestToken,
                events: [{ type: 'zimo', winner_seat: 2, unit_score: 10 }],
            },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        const propId = res.data.proposalId;
        const pending = res.data.snapshot.pending_proposal;
        assert.equal(pending.confirmed_count, 2); // 发起人(Seat 1) + 线下席位老王(Seat 2)
        const laoWangVote = pending.votes.find(v => v.seat_index === 2);
        assert.equal(laoWangVote.decision, 'confirmed');
        assert.equal(laoWangVote.is_proxy, true);
        assert.equal(laoWangVote.confirmed_by_seat, 0);
        assert.equal(laoWangVote.proxy_reason, '线下席位');
        assert.ok(res.data.snapshot.audit_logs.some(
            l => l.action === 'proposal_proxy_confirmed' && l.reason === '线下席位' && l.meta.target_seat_index === 2,
        ));

        // 房主确认自己后全员确认落账，Round 1 含房主代确认“线下席位”
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'confirm_proposal', proposalId: propId, proposalVersion: 1 },
        });
        assert.equal(res.status, 200);
        assert.equal(res.data.applied, true);
        assert.equal(res.data.snapshot.rounds[0].has_proxy_confirm, true);
        assert.ok(res.data.snapshot.rounds[0].proxy_confirmations.some(p => p.seat_index === 2 && p.proxy_reason === '线下席位'));
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [90, 90, 120]);
        rev = res.data.revision;

        // AC-33: 游客清空本地令牌后申请认领座位
        // 不可认领登录用户座位(Seat 0)或线下席位(Seat 2)
        assert.equal((await request(`/public/mahjong/${inviteToken}/claim`, {
            method: 'POST',
            body: { seatIndex: 0, note: '尝试认领房主' },
        })).status, 400);
        assert.equal((await request(`/public/mahjong/${inviteToken}/claim`, {
            method: 'POST',
            body: { seatIndex: 2, note: '尝试认领老王' },
        })).status, 400);

        // 认领游客座位 Seat 1
        const claim1 = await request(`/public/mahjong/${inviteToken}/claim`, {
            method: 'POST',
            body: { seatIndex: 1, note: '换新手机了' },
        });
        assert.equal(claim1.status, 201);
        const claim1Id = claim1.data.claimId;
        const claim1Token = claim1.data.participantToken;
        rev = claim1.data.revision;

        // 同一座位第二个 pending 认领返回 409
        const dupClaim = await request(`/public/mahjong/${inviteToken}/claim`, {
            method: 'POST',
            body: { seatIndex: 1, note: '重复申请' },
        });
        assert.equal(dupClaim.status, 409);

        // 房主能看到 pending_claims，但未批准前新令牌不可操作，旧令牌仍有效
        const hostSnap = await request(`/mahjong/games/${gameId}`, { cookie: cookieA });
        assert.equal(hostSnap.data.pending_claims.length, 1);
        assert.equal(hostSnap.data.pending_claims[0].id, claim1Id);
        assert.equal((await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'heartbeat', participantToken: claim1Token },
        })).status, 403);

        // 房主驳回认领后，旧令牌仍有效
        const rejClaim = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'reject_seat_claim', expectedRevision: rev, claimId: claim1Id, reason: '先确认一下本人' },
        });
        assert.equal(rejClaim.status, 200);
        rev = rejClaim.data.revision;
        assert.ok(rejClaim.data.snapshot.audit_logs.some(l => l.action === 'seat_claim_rejected'));
        assert.equal((await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'heartbeat', participantToken: oldGuestToken },
        })).status, 200);

        // 再次认领并由房主批准
        const claim2 = await request(`/public/mahjong/${inviteToken}/claim`, {
            method: 'POST',
            body: { seatIndex: 1, note: '确认是我本人' },
        });
        assert.equal(claim2.status, 201);
        const claim2Id = claim2.data.claimId;
        const newGuestToken = claim2.data.participantToken;
        rev = claim2.data.revision;

        // 非房主不能批准
        assert.equal((await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'approve_seat_claim', expectedRevision: rev, claimId: claim2Id },
        })).status, 404);

        const approveClaim = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'approve_seat_claim', expectedRevision: rev, claimId: claim2Id },
        });
        assert.equal(approveClaim.status, 200);
        rev = approveClaim.data.revision;
        assert.ok(approveClaim.data.snapshot.audit_logs.some(l => l.action === 'seat_claim_approved'));

        // 旧令牌立即失效返回 403；新令牌立即可提交命令！
        const oldDenied = await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'submit_round', expectedRevision: rev, participantToken: oldGuestToken, events: [{ type: 'liuju' }] },
        });
        assert.equal(oldDenied.status, 403);

        const oldView = await request(`/public/mahjong/${inviteToken}?participantToken=${encodeURIComponent(oldGuestToken)}`);
        assert.equal(oldView.status, 200);
        assert.equal(oldView.data.viewer.seat_index, null);
        assert.equal(oldView.data.viewer.token_invalidated, true);

        const newAllowed = await request(`/public/mahjong/${inviteToken}/commands`, {
            method: 'POST',
            body: { command: 'submit_round', expectedRevision: rev, participantToken: newGuestToken, events: [{ type: 'liuju', note: '新设备流局' }] },
        });
        assert.equal(newAllowed.status, 200);
        assert.equal(newAllowed.data.autoCommitted, true);
    } finally {
        await close();
    }
});

test('lobby management, list search, all-offline auto-commit, B-mode void_rebuy, and B-mode reopen permission (AC-30, AC-32, AC-35)', async () => {
    const { request, login, close } = await createTestApp();
    try {
        const cookieA = await login('alice');
        const cookieB = await login('bob');

        // 1) 大厅换座、离座、移除、改设置、列表检索
        const created = await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { name: '大厅测试桌', recordMode: 'multi_confirm', seatCount: 3, initialBuyIn: 100 },
        });
        const gameId = created.data.id;
        const inviteToken = created.data.inviteToken;
        let rev = created.data.snapshot.game.revision;

        // Bob 入座 1 -> 换座到 2 -> 离座 -> 再入座 1
        let joinB = await request(`/public/mahjong/${inviteToken}/join`, { method: 'POST', cookie: cookieB, body: { seatIndex: 1 } });
        assert.equal(joinB.status, 201);
        rev = joinB.data.snapshot.game.revision;

        let res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'change_seat', expectedRevision: rev, seatIndex: 2 },
        });
        assert.equal(res.status, 200);
        assert.equal(res.data.seatIndex, 2);
        rev = res.data.revision;

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'leave_seat', expectedRevision: rev },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;

        joinB = await request(`/public/mahjong/${inviteToken}/join`, { method: 'POST', cookie: cookieB, body: { seatIndex: 1 } });
        rev = joinB.data.snapshot.game.revision;

        // 加线下席位再移除，再重新加上
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'add_offline_seat', expectedRevision: rev, seatIndex: 2, name: '临时线下' },
        });
        rev = res.data.revision;
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'remove_seat', expectedRevision: rev, seatIndex: 2 },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'update_settings', expectedRevision: rev, name: '改名大厅桌', allowGuests: false },
        });
        assert.equal(res.status, 200);
        rev = res.data.revision;
        assert.equal(res.data.snapshot.game.name, '改名大厅桌');
        assert.equal(res.data.snapshot.game.allow_guests, false);

        // 列表检索对房主和在座登录用户都生效
        const listB = await request('/mahjong/games?q=改名大厅', { cookie: cookieB });
        assert.equal(listB.status, 200);
        assert.equal(listB.data.length, 1);
        assert.equal(listB.data[0].is_owner, false);

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'add_offline_seat', expectedRevision: rev, seatIndex: 2, name: '老王' },
        });
        rev = res.data.revision;
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'start_game', expectedRevision: rev },
        });
        rev = res.data.revision;

        // B 模式补码 -> 全桌确认 -> void_rebuy -> 全桌确认
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'rebuy', expectedRevision: rev, seatIndex: 2, amount: 50, note: '帮老王补码' },
        });
        assert.equal(res.status, 200);
        const rebuyPid = res.data.proposalId;
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'confirm_proposal', proposalId: rebuyPid, proposalVersion: 1 },
        });
        assert.equal(res.status, 200);
        assert.equal(res.data.applied, true);
        const rebuyId = res.data.rebuyId;
        rev = res.data.revision;
        assert.equal(res.data.snapshot.players[2].total_buy_in, 150);

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'void_rebuy', expectedRevision: rev, rebuyId, reason: '补多了' },
        });
        assert.equal(res.status, 200);
        const voidRebuyPid = res.data.proposalId;
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'confirm_proposal', proposalId: voidRebuyPid, proposalVersion: 1 },
        });
        assert.equal(res.status, 200);
        assert.equal(res.data.applied, true);
        rev = res.data.revision;
        assert.equal(res.data.snapshot.players[2].total_buy_in, 100);

        // 结算 -> 已入座非房主 Bob 调用 reopen_game 返回 403 OWNER_ONLY -> 房主 reopen 成功
        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'settle_game', expectedRevision: rev },
        });
        rev = res.data.revision;

        const nonOwnerReopen = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieB,
            body: { command: 'reopen_game', expectedRevision: rev },
        });
        assert.equal(nonOwnerReopen.status, 403);
        assert.equal(nonOwnerReopen.data.code, 'OWNER_ONLY');

        res = await request(`/mahjong/games/${gameId}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'reopen_game', expectedRevision: rev },
        });
        assert.equal(res.status, 200);
        assert.equal(res.data.snapshot.game.status, 'active');

        // 2) 全桌除房主外均为线下席位：房主提交提案时全部线下席位自动代确认并原子落账
        const solo = await request('/mahjong/games', {
            method: 'POST',
            cookie: cookieA,
            body: { name: '全线下桌', recordMode: 'multi_confirm', seatCount: 3, initialBuyIn: 100 },
        });
        let sRev = solo.data.snapshot.game.revision;
        res = await request(`/mahjong/games/${solo.data.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'add_offline_seat', expectedRevision: sRev, name: '线下甲' },
        });
        sRev = res.data.revision;
        res = await request(`/mahjong/games/${solo.data.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'add_offline_seat', expectedRevision: sRev, name: '线下乙' },
        });
        sRev = res.data.revision;
        res = await request(`/mahjong/games/${solo.data.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'start_game', expectedRevision: sRev },
        });
        sRev = res.data.revision;
        res = await request(`/mahjong/games/${solo.data.id}/commands`, {
            method: 'POST',
            cookie: cookieA,
            body: { command: 'submit_round', expectedRevision: sRev, events: [{ type: 'zimo', winner_seat: 0, unit_score: 5 }] },
        });
        assert.equal(res.status, 200);
        assert.equal(res.data.applied, true);
        assert.equal(res.data.snapshot.rounds.length, 1);
        assert.equal(res.data.snapshot.rounds[0].has_proxy_confirm, true);
        assert.equal(res.data.snapshot.rounds[0].proxy_confirmations.length, 2);
        assert.deepEqual(res.data.snapshot.players.map(p => p.current_chips), [110, 95, 95]);
    } finally {
        await close();
    }
});
