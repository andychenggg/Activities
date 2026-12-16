// 掼蛋线下记分后端 API 验收测试（覆盖验收标准 1-13 及首页进行中、并发确认、审计日志与权限边界）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { initializeFreshDatabase } = require('../migrations');
const { CLAIM_SECRET_HEADER, GUEST_TOKEN_HEADER } = require('../guandan-score');

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

async function startTestServer() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-guandan-score-'));
    const dbPath = path.join(tempDir, 'score.db');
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

    const req = async (route, { method = 'GET', body, cookie, guestToken, claimSecret } = {}) => {
        const headers = {};
        if (body !== undefined) headers['content-type'] = 'application/json';
        if (cookie) headers.cookie = cookie;
        if (guestToken) headers[GUEST_TOKEN_HEADER] = guestToken;
        if (claimSecret) headers[CLAIM_SECRET_HEADER] = claimSecret;
        const response = await fetch(`${baseUrl}${route}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const text = await response.text();
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch { data = text; }
        return { status: response.status, data, headers: response.headers };
    };

    const login = async (username) => {
        const res = await req('/login', { method: 'POST', body: { username, password: 'password123' } });
        assert.equal(res.status, 200);
        return cookieFrom(res);
    };

    const close = async () => {
        await new Promise(resolve => server.close(resolve));
        const appDb = require('../db');
        if (appDb && appDb.open) appDb.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    };

    return { req, login, close, dbPath };
}

test('验收 1-5 & 13：建桌 4 人限制、名次与非法名次 400、三人真实并发确认零 409/500、提案修改/撤销/驳回、进贡与增量轮询', async () => {
    const ctx = await startTestServer();
    try {
        const alice = await ctx.login('alice');
        const bob = await ctx.login('bob');
        const carol = await ctx.login('carol');

        // 未登录访问 /rooms 返回 401
        assert.equal((await ctx.req('/guandan-score/rooms')).status, 401);

        // 房主建桌
        const created = await ctx.req('/guandan-score/rooms', {
            method: 'POST',
            cookie: alice,
            body: { name: '周五掼蛋线下桌', failARule: 'keep_a' },
        });
        assert.equal(created.status, 201);
        const roomId = created.data.room.id;
        const inviteCode = created.data.room.inviteCode;
        assert.equal(created.data.room.status, 'lobby');
        assert.equal(created.data.room.failARule, 'keep_a');
        assert.equal(created.data.seats.length, 4);
        assert.equal(created.data.seats[0].displayName, 'Alice');
        assert.equal(created.data.seats[0].isOwner, true);

        // 未登录访问公开邀请链接绝不返回 401
        const anonInvite = await ctx.req(`/guandan-score/invite/${inviteCode}`);
        assert.equal(anonInvite.status, 200);
        assert.equal(anonInvite.data.me.role, 'viewer');

        // 增量轮询 sinceRevision
        const unchanged = await ctx.req(`/guandan-score/rooms/${roomId}?sinceRevision=${created.data.room.revision}`, { cookie: alice });
        assert.equal(unchanged.status, 200);
        assert.deepEqual(unchanged.data, { unchanged: true, revision: created.data.room.revision });

        // 非成员访问 /rooms/:id 返回 403
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}`, { cookie: carol })).status, 403);

        // 未满 4 人不能开局
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/rounds/start`, { method: 'POST', cookie: alice })).status, 409);

        // Bob（登录用户）坐 1 号位，游客 G2 坐 2 号位，游客 G3 坐 3 号位
        const bobJoin = await ctx.req(`/guandan-score/invite/${inviteCode}/join`, {
            method: 'POST',
            cookie: bob,
            body: { seatIndex: 1 },
        });
        assert.equal(bobJoin.status, 201);
        assert.equal(bobJoin.data.guestToken, null);

        const g2Join = await ctx.req(`/guandan-score/invite/${inviteCode}/join`, {
            method: 'POST',
            body: { seatIndex: 2, displayName: '老王' },
        });
        assert.equal(g2Join.status, 201);
        assert.ok(g2Join.data.guestToken);
        const g2Token = g2Join.data.guestToken;

        const g3Join = await ctx.req(`/guandan-score/invite/${inviteCode}/join`, {
            method: 'POST',
            body: { seatIndex: 3, displayName: '小李' },
        });
        assert.equal(g3Join.status, 201);
        const g3Token = g3Join.data.guestToken;

        // 满 4 人后第 5 人不能加入，非法座位 4 返回 400
        assert.equal((await ctx.req(`/guandan-score/invite/${inviteCode}/join`, {
            method: 'POST',
            cookie: carol,
            body: {},
        })).status, 409);
        assert.equal((await ctx.req(`/guandan-score/invite/${inviteCode}/join`, {
            method: 'POST',
            body: { seatIndex: 4, displayName: '超员' },
        })).status, 400);

        // 首页进行中：房主 Alice 和已登录参与者 Bob 均可见，未参与的 Carol 不可见
        const aliceDash = await ctx.req('/dashboard/in-progress', { cookie: alice });
        const bobDash = await ctx.req('/dashboard/in-progress', { cookie: bob });
        const carolDash = await ctx.req('/dashboard/in-progress', { cookie: carol });
        assert.ok(aliceDash.data.some(item => item.module === 'guandan-score' && item.id === roomId));
        assert.ok(bobDash.data.some(item => item.module === 'guandan-score' && item.id === roomId));
        assert.ok(!carolDash.data.some(item => item.module === 'guandan-score' && item.id === roomId));

        // 房主开第 1 局：双 2、第一把打 2
        const started = await ctx.req(`/guandan-score/rooms/${roomId}/rounds/start`, { method: 'POST', cookie: alice });
        assert.equal(started.status, 201);
        assert.equal(started.data.room.status, 'playing');
        assert.equal(started.data.currentRound.team0Level, 2);
        assert.equal(started.data.currentRound.team1Level, 2);
        assert.equal(started.data.currentRound.currentPlayLevel, 2);

        // 验收 3：非法名次在 preview 和 proposals 均返回 400 INVALID_RANKINGS
        for (const badRankings of [[0, 2], [0, 0, 1, 2], [0, 1, 2, 4], [0, 1, 2, 3, 0]]) {
            const pBad = await ctx.req(`/guandan-score/rooms/${roomId}/preview`, {
                method: 'POST',
                cookie: alice,
                body: { type: 'record_hand', rankings: badRankings },
            });
            assert.equal(pBad.status, 400);
            assert.equal(pBad.data.code, 'INVALID_RANKINGS');

            const propBad = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
                method: 'POST',
                guestToken: g2Token,
                body: { type: 'record_hand', rankings: badRankings },
            });
            assert.equal(propBad.status, 400);
            assert.equal(propBad.data.code, 'INVALID_RANKINGS');
        }

        // 预览合法双下 [0,2,1,3]（不落库、不改 revision）
        const revBeforePreview = started.data.room.revision;
        const preview1 = await ctx.req(`/guandan-score/rooms/${roomId}/preview`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'record_hand', rankings: [0, 2, 1, 3] },
        });
        assert.equal(preview1.status, 200);
        assert.equal(preview1.data.preview.after.team0Level, 5);
        assert.equal(preview1.data.preview.nextTributeHint.type, 'double');
        const checkRev = await ctx.req(`/guandan-score/rooms/${roomId}?sinceRevision=${revBeforePreview}`, { cookie: alice });
        assert.equal(checkRev.data.unchanged, true);

        // 验收 4 & 5：发起提案未全确认前级数不变；待确认期再提被拒；修改提案升版本后旧版本确认被拒；三人真实并发确认
        const prop1 = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'record_hand', rankings: [0, 1, 3, 2] }, // 先录个升 1
        });
        assert.equal(prop1.status, 201);
        assert.equal(prop1.data.applied, false);
        const proposalId = prop1.data.proposal.id;
        assert.equal(prop1.data.snapshot.currentRound.team0Level, 2); // 未全确认级数不变
        assert.equal(prop1.data.snapshot.currentRound.hands.length, 0);

        // 待确认期间再提交第二个提案被拒 409
        const dupProp = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            cookie: bob,
            body: { type: 'record_hand', rankings: [0, 2, 1, 3] },
        });
        assert.equal(dupProp.status, 409);
        assert.equal(dupProp.data.code, 'PENDING_PROPOSAL_EXISTS');

        // 验收 12：有待确认时不能结束整场
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/finish`, { method: 'POST', cookie: alice })).status, 409);

        // Bob 先确认 v1
        const bobConfirmV1 = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${proposalId}/confirm`, {
            method: 'POST',
            cookie: bob,
            body: { version: 1 },
        });
        assert.equal(bobConfirmV1.status, 200);
        assert.equal(bobConfirmV1.data.applied, false);
        assert.equal(bobConfirmV1.data.snapshot.pendingProposal.confirmations.length, 2);

        // Alice 修改提案为双下 [0,2,1,3] → version 升到 2、清空 Bob 的确认
        const patched = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${proposalId}`, {
            method: 'PATCH',
            cookie: alice,
            body: { version: 1, rankings: [0, 2, 1, 3] },
        });
        assert.equal(patched.status, 200);
        assert.equal(patched.data.proposal.version, 2);
        assert.equal(patched.data.proposal.confirmations.length, 1);

        // 拿旧版本 v1 确认/驳回均被拒 409 PROPOSAL_VERSION_MISMATCH
        const staleConfirm = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${proposalId}/confirm`, {
            method: 'POST',
            guestToken: g2Token,
            body: { version: 1 },
        });
        assert.equal(staleConfirm.status, 409);
        assert.equal(staleConfirm.data.code, 'PROPOSAL_VERSION_MISMATCH');
        assert.equal(staleConfirm.data.currentVersion, 2);

        // 驳回不写原因 → 400
        const rejectNoReason = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${proposalId}/reject`, {
            method: 'POST',
            cookie: bob,
            body: { version: 2, reason: '   ' },
        });
        assert.equal(rejectNoReason.status, 400);

        // 三人（Bob、G2、G3）同一时刻并发确认 v2 + G3 重发一次幂等确认：零 409/500，只入账一次！
        const concurrentResults = await Promise.all([
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${proposalId}/confirm`, {
                method: 'POST',
                cookie: bob,
                body: { version: 2 },
            }),
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${proposalId}/confirm`, {
                method: 'POST',
                guestToken: g2Token,
                body: { version: 2 },
            }),
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${proposalId}/confirm`, {
                method: 'POST',
                guestToken: g3Token,
                body: { version: 2 },
            }),
        ]);
        for (const r of concurrentResults) {
            assert.equal(r.status, 200);
        }
        assert.equal(concurrentResults.filter(r => r.data.applied && !r.data.alreadyApproved).length, 1);

        // 重复重发同版本确认依然幂等 200
        const duplicateConfirm = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${proposalId}/confirm`, {
            method: 'POST',
            guestToken: g3Token,
            body: { version: 2 },
        });
        assert.equal(duplicateConfirm.status, 200);
        assert.equal(duplicateConfirm.data.alreadyApproved, true);

        // 核对仅入账 1 把：甲队升到 5，双下进贡提示正确
        const afterH1 = await ctx.req(`/guandan-score/rooms/${roomId}`, { cookie: alice });
        assert.equal(afterH1.data.pendingProposal, null);
        assert.equal(afterH1.data.currentRound.hands.length, 1);
        assert.equal(afterH1.data.currentRound.team0Level, 5);
        assert.equal(afterH1.data.currentRound.team1Level, 2);
        assert.equal(afterH1.data.currentRound.nextTributeHint.type, 'double');
        assert.equal(
            afterH1.data.auditLogs.filter(a => a.action === 'proposal_approved' && a.proposalId === proposalId).length,
            1,
        );

        // 验收 5：测试撤销与带原因驳回后级数不变、可再提交
        const propCancel = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            cookie: bob,
            body: { type: 'record_hand', rankings: [0, 1, 2, 3] },
        });
        assert.equal(propCancel.status, 201);
        const cancelled = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${propCancel.data.proposal.id}/cancel`, {
            method: 'POST',
            cookie: bob,
            body: { version: 1 },
        });
        assert.equal(cancelled.status, 200);
        assert.equal(cancelled.data.pendingProposal, null);

        const propReject = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            guestToken: g2Token,
            body: { type: 'record_hand', rankings: [0, 1, 2, 3] },
        });
        assert.equal(propReject.status, 201);
        const rejected = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${propReject.data.proposal.id}/reject`, {
            method: 'POST',
            cookie: bob,
            body: { version: 1, reason: '三游记错了' },
        });
        assert.equal(rejected.status, 200);
        assert.equal(rejected.data.pendingProposal, null);
        assert.equal(rejected.data.currentRound.team0Level, 5);
        assert.equal(rejected.data.currentRound.hands.length, 1);
        assert.equal(rejected.data.auditLogs[0].action, 'proposal_rejected');
        assert.equal(rejected.data.auditLogs[0].details.rejectReason, '三游记错了');

        // 再录第 2 把 [0,1,2,3]（升 2 到 7，单贡 3→0）
        const p2 = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'record_hand', rankings: [0, 1, 2, 3] },
        });
        await Promise.all([
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${p2.data.proposal.id}/confirm`, { method: 'POST', cookie: bob, body: { version: 1 } }),
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${p2.data.proposal.id}/confirm`, { method: 'POST', guestToken: g2Token, body: { version: 1 } }),
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${p2.data.proposal.id}/confirm`, { method: 'POST', guestToken: g3Token, body: { version: 1 } }),
        ]);
        const afterH2 = await ctx.req(`/guandan-score/rooms/${roomId}`, { cookie: alice });
        assert.equal(afterH2.data.currentRound.team0Level, 7);
        assert.equal(afterH2.data.currentRound.nextTributeHint.type, 'single');
        assert.deepEqual(afterH2.data.currentRound.nextTributeHint.payers.map(x => x.seatIndex), [3]);
        assert.deepEqual(afterH2.data.currentRound.nextTributeHint.receivers.map(x => x.seatIndex), [0]);

        // 验收 13 补测：头游与末游同队（升 1 级）由对方三游向头游进贡
        const previewSameTeam = await ctx.req(`/guandan-score/rooms/${roomId}/preview`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'record_hand', rankings: [1, 0, 2, 3] },
        });
        assert.equal(previewSameTeam.status, 200);
        assert.equal(previewSameTeam.data.preview.handDelta.upgrade, 1);
        assert.equal(previewSameTeam.data.preview.nextTributeHint.type, 'single');
        assert.deepEqual(previewSameTeam.data.preview.nextTributeHint.payers.map(x => x.seatIndex), [2]);
        assert.deepEqual(previewSameTeam.data.preview.nextTributeHint.receivers.map(x => x.seatIndex), [1]);

        // 录第 3 把 [1,0,2,3]（乙队头游 1、末游 3 同队，升 1 到 3，下把由对方三游 2 向头游 1 单贡）
        const p3 = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'record_hand', rankings: [1, 0, 2, 3] },
        });
        await Promise.all([
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${p3.data.proposal.id}/confirm`, { method: 'POST', cookie: bob, body: { version: 1 } }),
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${p3.data.proposal.id}/confirm`, { method: 'POST', guestToken: g2Token, body: { version: 1 } }),
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${p3.data.proposal.id}/confirm`, { method: 'POST', guestToken: g3Token, body: { version: 1 } }),
        ]);
        const afterH3 = await ctx.req(`/guandan-score/rooms/${roomId}`, { cookie: alice });
        assert.equal(afterH3.data.currentRound.team1Level, 3);
        assert.equal(afterH3.data.currentRound.currentPlayTeam, 1);
        assert.equal(afterH3.data.currentRound.nextTributeHint.type, 'single');
        assert.deepEqual(afterH3.data.currentRound.nextTributeHint.payers.map(x => x.seatIndex), [2]);
        assert.deepEqual(afterH3.data.currentRound.nextTributeHint.receivers.map(x => x.seatIndex), [1]);
    } finally {
        await ctx.close();
    }
});

test('验收 8 & 9 & 10：线下席位房主自动代确认与审计、游客认领旧令牌立即失效、改/作废中间把全量重放及审计改前改后 rankings', async () => {
    const ctx = await startTestServer();
    try {
        const alice = await ctx.login('alice');

        // 建桌（规则② reset_to_2）
        const created = await ctx.req('/guandan-score/rooms', {
            method: 'POST',
            cookie: alice,
            body: { name: '线下与认领验证桌', failARule: 'reset_to_2' },
        });
        const roomId = created.data.room.id;
        const inviteCode = created.data.room.inviteCode;

        // 座位 1：游客；座位 2、3：两个线下席位
        const g1Join = await ctx.req(`/guandan-score/invite/${inviteCode}/join`, {
            method: 'POST',
            body: { seatIndex: 1, displayName: '游客甲' },
        });
        assert.equal(g1Join.status, 201);
        const oldGuestToken = g1Join.data.guestToken;

        const off2 = await ctx.req(`/guandan-score/rooms/${roomId}/seats/offline`, {
            method: 'POST',
            cookie: alice,
            body: { seatIndex: 2, displayName: '线下张三' },
        });
        assert.equal(off2.status, 201);
        const off3 = await ctx.req(`/guandan-score/rooms/${roomId}/seats/offline`, {
            method: 'POST',
            cookie: alice,
            body: { seatIndex: 3, displayName: '线下李四' },
        });
        assert.equal(off3.status, 201);

        // 先测删再加线下席位
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/seats/3/offline`, { method: 'DELETE', cookie: alice })).status, 200);
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/seats/1/offline`, { method: 'DELETE', cookie: alice })).status, 400);
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/seats/offline`, {
            method: 'POST',
            cookie: alice,
            body: { seatIndex: 3, displayName: '线下李四' },
        })).status, 201);

        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/rounds/start`, { method: 'POST', cookie: alice })).status, 201);

        // 验收 9：游客发起提案 → 房主确认时自动代确认两个线下席位直接生效，审计显示“房主代确认”
        const p1 = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            guestToken: oldGuestToken,
            body: { type: 'record_hand', rankings: [0, 2, 1, 3] }, // 甲升 3 → 5
        });
        assert.equal(p1.status, 201);
        assert.equal(p1.data.applied, false);

        const c1 = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${p1.data.proposal.id}/confirm`, {
            method: 'POST',
            cookie: alice,
            body: { version: 1 },
        });
        assert.equal(c1.status, 200);
        assert.equal(c1.data.applied, true);
        assert.equal(c1.data.snapshot.currentRound.team0Level, 5);
        const approvedLog = c1.data.snapshot.auditLogs.find(a => a.action === 'proposal_approved');
        assert.match(approvedLog.summary, /房主代确认/);
        const proxiedItems = approvedLog.details.confirmations.filter(c => c.isProxy);
        assert.equal(proxiedItems.length, 2);
        assert.ok(proxiedItems.every(c => c.label === '房主代确认'));

        // 验收 10：游客清除本地存储后认领座位，房主批准后旧令牌立刻 403 失效，新令牌一次性领取生效
        const claimRes = await ctx.req(`/guandan-score/invite/${inviteCode}/claim-requests`, {
            method: 'POST',
            body: { seatIndex: 1, note: '换手机了' },
        });
        assert.equal(claimRes.status, 201);
        const { id: claimId, claimSecret } = claimRes.data;

        // 错密钥轮询 403
        assert.equal((await ctx.req(`/guandan-score/invite/${inviteCode}/claim-requests/${claimId}`, {
            claimSecret: 'wrong-secret',
        })).status, 403);
        // 正确密钥在审批前返回 pending
        const pollPending = await ctx.req(`/guandan-score/invite/${inviteCode}/claim-requests/${claimId}`, { claimSecret });
        assert.equal(pollPending.status, 200);
        assert.equal(pollPending.data.status, 'pending');

        // 房主批准认领
        const approvedClaim = await ctx.req(`/guandan-score/rooms/${roomId}/claim-requests/${claimId}/approve`, {
            method: 'POST',
            cookie: alice,
        });
        assert.equal(approvedClaim.status, 200);

        // 旧令牌在房主批准瞬间即刻失效（写操作与 /rooms/:id 返回 403 GUEST_TOKEN_INVALID；/invite/:code 返回 200 且 guestTokenInvalid=true）
        const oldWrite = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            guestToken: oldGuestToken,
            body: { type: 'record_hand', rankings: [0, 2, 1, 3] },
        });
        assert.equal(oldWrite.status, 403);
        assert.equal(oldWrite.data.code, 'GUEST_TOKEN_INVALID');

        const oldReadRoom = await ctx.req(`/guandan-score/rooms/${roomId}`, { guestToken: oldGuestToken });
        assert.equal(oldReadRoom.status, 403);
        assert.equal(oldReadRoom.data.code, 'GUEST_TOKEN_INVALID');

        const oldReadInvite = await ctx.req(`/guandan-score/invite/${inviteCode}`, { guestToken: oldGuestToken });
        assert.equal(oldReadInvite.status, 200);
        assert.equal(oldReadInvite.data.me.role, 'viewer');
        assert.equal(oldReadInvite.data.me.guestTokenInvalid, true);

        // 新设备一次性领取新令牌
        const pollApproved = await ctx.req(`/guandan-score/invite/${inviteCode}/claim-requests/${claimId}`, { claimSecret });
        assert.equal(pollApproved.status, 200);
        assert.equal(pollApproved.data.status, 'approved');
        const newGuestToken = pollApproved.data.guestToken;
        assert.ok(newGuestToken && newGuestToken !== oldGuestToken);

        // 重复领取被拒 409 CLAIM_ALREADY_CONSUMED
        const pollAgain = await ctx.req(`/guandan-score/invite/${inviteCode}/claim-requests/${claimId}`, { claimSecret });
        assert.equal(pollAgain.status, 409);
        assert.equal(pollAgain.data.code, 'CLAIM_ALREADY_CONSUMED');

        // 辅助函数：房主发起提案（自动确认 0、2、3），新游客令牌确认 1 即刻生效
        const recordQuick = async (rankings) => {
            const p = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
                method: 'POST',
                cookie: alice,
                body: { type: 'record_hand', rankings },
            });
            assert.equal(p.status, 201);
            const c = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${p.data.proposal.id}/confirm`, {
                method: 'POST',
                guestToken: newGuestToken,
                body: { version: 1 },
            });
            assert.equal(c.status, 200);
            assert.equal(c.data.applied, true);
            return c.data.snapshot;
        };

        // 再录 5 把：推到甲队打 A 并失败 2 次
        await recordQuick([0, 2, 1, 3]); // h2: 5→8
        await recordQuick([0, 2, 1, 3]); // h3: 8→11
        await recordQuick([0, 2, 1, 3]); // h4: 11→14(A)
        const s5 = await recordQuick([0, 1, 3, 2]); // h5: 打 A 失败 #1
        const s6 = await recordQuick([1, 0, 2, 3]); // h6: 打 A 失败 #2（乙升 1→3）
        assert.equal(s5.currentRound.team0FailACount, 1);
        assert.equal(s6.currentRound.team0FailACount, 2);

        const hand2Id = s6.currentRound.hands[1].id;
        const hand5Id = s6.currentRound.hands[4].id;
        const hand6Id = s6.currentRound.hands[5].id;

        // 验收 8：把第 5 把改成过 A [0,2,1,3]，但后面还有第 6 把 → 拒绝 400 HANDS_AFTER_GAME_WIN
        const badEdit = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'edit_hand', targetHandId: hand5Id, rankings: [0, 2, 1, 3] },
        });
        assert.equal(badEdit.status, 400);
        assert.equal(badEdit.data.code, 'HANDS_AFTER_GAME_WIN');

        // 改第 2 把（原 [0,2,1,3] → 改为 [0,1,3,2] 只升 1）：全量重放后级数与失败次数全重算，且审计带 handNumber + before/after rankings
        const editProp = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'edit_hand', targetHandId: hand2Id, rankings: [0, 1, 3, 2], reason: '记错了实际单升' },
        });
        assert.equal(editProp.status, 201);
        // 确认前原记录仍生效
        assert.equal(editProp.data.snapshot.currentRound.team0Level, 14);
        assert.equal(editProp.data.snapshot.currentRound.team0FailACount, 2);

        const editConfirmed = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${editProp.data.proposal.id}/confirm`, {
            method: 'POST',
            guestToken: newGuestToken,
            body: { version: 1 },
        });
        assert.equal(editConfirmed.status, 200);
        assert.equal(editConfirmed.data.applied, true);
        // 重放结果：h1(2→5), h2(5→6), h3(6→9), h4(9→12), h5(12→13), h6(乙 2→3)；此时甲还没到 A，失败次数变回 0！
        assert.equal(editConfirmed.data.snapshot.currentRound.team0Level, 13);
        assert.equal(editConfirmed.data.snapshot.currentRound.team1Level, 3);
        assert.equal(editConfirmed.data.snapshot.currentRound.team0FailACount, 0);

        const editAudit = editConfirmed.data.snapshot.auditLogs[0];
        assert.equal(editAudit.action, 'proposal_approved');
        assert.equal(editAudit.details.handNumber, 2);
        assert.deepEqual(editAudit.details.before.rankings, [0, 2, 1, 3]);
        assert.deepEqual(editAudit.details.after.rankings, [0, 1, 3, 2]);
        assert.equal(editAudit.details.before.team0Level, 14);
        assert.equal(editAudit.details.after.team0Level, 13);

        // 作废第 6 把：审计包含 handNumber、before.rankings、after.rankings=null、after.isVoided=true
        const voidProp = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'void_hand', targetHandId: hand6Id, reason: '多录了一把' },
        });
        assert.equal(voidProp.status, 201);
        const voidConfirmed = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${voidProp.data.proposal.id}/confirm`, {
            method: 'POST',
            guestToken: newGuestToken,
            body: { version: 1 },
        });
        assert.equal(voidConfirmed.status, 200);
        assert.equal(voidConfirmed.data.snapshot.currentRound.team1Level, 2);
        assert.equal(voidConfirmed.data.snapshot.currentRound.hands[5].status, 'voided');

        const voidAudit = voidConfirmed.data.snapshot.auditLogs[0];
        assert.equal(voidAudit.action, 'proposal_approved');
        assert.equal(voidAudit.details.handNumber, 6);
        assert.deepEqual(voidAudit.details.before.rankings, [1, 0, 2, 3]);
        assert.equal(voidAudit.details.after.rankings, null);
        assert.equal(voidAudit.details.after.isVoided, true);
    } finally {
        await ctx.close();
    }
});

test('验收 11 & 12：多局换座换搭档按人统计胜局数、重置邀请码、整场结束后邀请链接公开只读', async () => {
    const ctx = await startTestServer();
    try {
        const alice = await ctx.login('alice');
        const bob = await ctx.login('bob');
        const carol = await ctx.login('carol');

        const created = await ctx.req('/guandan-score/rooms', {
            method: 'POST',
            cookie: alice,
            body: { name: '多局换搭档桌', failARule: 'keep_a' },
        });
        const roomId = created.data.room.id;
        let inviteCode = created.data.room.inviteCode;

        // 初始阵容：seat0=Alice(甲), seat1=Bob(乙), seat2=Carol(甲), seat3=线下丁(乙)
        await ctx.req(`/guandan-score/invite/${inviteCode}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 1 } });
        await ctx.req(`/guandan-score/invite/${inviteCode}/join`, { method: 'POST', cookie: carol, body: { seatIndex: 2 } });
        await ctx.req(`/guandan-score/rooms/${roomId}/seats/offline`, {
            method: 'POST',
            cookie: alice,
            body: { seatIndex: 3, displayName: '丁(线下)' },
        });

        // 测试重置邀请码：旧码 404，新码 200
        const resetRes = await ctx.req(`/guandan-score/rooms/${roomId}/reset-invite`, { method: 'POST', cookie: alice });
        assert.equal(resetRes.status, 200);
        const oldInviteCode = inviteCode;
        inviteCode = resetRes.data.inviteCode;
        assert.equal((await ctx.req(`/guandan-score/invite/${oldInviteCode}`)).status, 404);
        assert.equal((await ctx.req(`/guandan-score/invite/${inviteCode}`)).status, 200);

        // 开第 1 局
        const r1Start = await ctx.req(`/guandan-score/rooms/${roomId}/rounds/start`, { method: 'POST', cookie: alice });
        assert.equal(r1Start.status, 201);
        const round1Id = r1Start.data.currentRound.id;

        // 局中禁止换座
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/seats/swap`, {
            method: 'POST',
            cookie: alice,
            body: { fromSeat: 1, toSeat: 2 },
        })).status, 409);

        // 辅助：快速完成一把（房主提交自动确认 0 和线下 3，Bob+Carol 并发确认 1、2）
        const playHand = async (rankings) => {
            const p = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
                method: 'POST',
                cookie: alice,
                body: { type: 'record_hand', rankings },
            });
            assert.equal(p.status, 201);
            const [c1, c2] = await Promise.all([
                ctx.req(`/guandan-score/rooms/${roomId}/proposals/${p.data.proposal.id}/confirm`, { method: 'POST', cookie: bob, body: { version: 1 } }),
                ctx.req(`/guandan-score/rooms/${roomId}/proposals/${p.data.proposal.id}/confirm`, { method: 'POST', cookie: carol, body: { version: 1 } }),
            ]);
            assert.equal(c1.status, 200);
            assert.equal(c2.status, 200);
            return (await ctx.req(`/guandan-score/rooms/${roomId}`, { cookie: alice })).data;
        };

        // 第 1 局：甲队（Alice + Carol）连赢 5 把双下过 A 获胜
        let snap;
        for (let i = 0; i < 5; i += 1) {
            snap = await playHand([0, 2, 1, 3]);
        }
        assert.equal(snap.currentRound.status, 'finished');
        assert.equal(snap.currentRound.winnerTeam, 0);
        assert.equal(snap.currentRound.finishReason, 'passed_a');

        // 局间换座换搭档：Bob(1) 和 Carol(2) 互换 → 新阵容：seat0=Alice(甲), seat2=Bob(甲), seat1=Carol(乙), seat3=丁(乙)
        const swapped = await ctx.req(`/guandan-score/rooms/${roomId}/seats/swap`, {
            method: 'POST',
            cookie: alice,
            body: { fromSeat: 1, toSeat: 2 },
        });
        assert.equal(swapped.status, 200);
        assert.equal(swapped.data.seats[2].displayName, 'Bob');
        assert.equal(swapped.data.seats[1].displayName, 'Carol');

        // 再来一局（第 2 局）：两队重新从 2 开始
        const r2Start = await ctx.req(`/guandan-score/rooms/${roomId}/rounds/start`, { method: 'POST', cookie: alice });
        assert.equal(r2Start.status, 201);
        assert.equal(r2Start.data.currentRound.roundNumber, 2);
        assert.equal(r2Start.data.currentRound.team0Level, 2);
        assert.equal(r2Start.data.currentRound.team1Level, 2);
        assert.equal(r2Start.data.currentRound.currentPlayLevel, 2);

        // 第 2 局：新甲队（Alice + Bob）连赢 5 把双下过 A 获胜
        for (let i = 0; i < 5; i += 1) {
            snap = await playHand([0, 2, 1, 3]);
        }
        assert.equal(snap.currentRound.status, 'finished');
        assert.equal(snap.currentRound.winnerTeam, 0);

        // 核对按人统计胜局数：Alice=2胜2局，Bob=1胜2局，Carol=1胜2局，丁=0胜2局
        const statByName = Object.fromEntries(snap.playerStats.map(s => [s.displayName, s]));
        assert.deepEqual(
            { wins: statByName.Alice.wins, roundsPlayed: statByName.Alice.roundsPlayed },
            { wins: 2, roundsPlayed: 2 },
        );
        assert.deepEqual(
            { wins: statByName.Bob.wins, roundsPlayed: statByName.Bob.roundsPlayed },
            { wins: 1, roundsPlayed: 2 },
        );
        assert.deepEqual(
            { wins: statByName.Carol.wins, roundsPlayed: statByName.Carol.roundsPlayed },
            { wins: 1, roundsPlayed: 2 },
        );
        assert.deepEqual(
            { wins: statByName['丁(线下)'].wins, roundsPlayed: statByName['丁(线下)'].roundsPlayed },
            { wins: 0, roundsPlayed: 2 },
        );

        // 第 1 局历史详情保留原阵容（seat2=Carol）
        const r1Detail = await ctx.req(`/guandan-score/rooms/${roomId}/rounds/${round1Id}`, { cookie: alice });
        assert.equal(r1Detail.status, 200);
        assert.equal(r1Detail.data.seats[2].displayName, 'Carol');

        // 开第 3 局并测试通过 finish_round 提案手动结束本局（不判胜方）
        await ctx.req(`/guandan-score/rooms/${roomId}/rounds/start`, { method: 'POST', cookie: alice });
        const finProp = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'finish_round', reason: '时间到了' },
        });
        assert.equal(finProp.status, 201);
        // 有待确认提案时不能开新局或结束整场
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/rounds/start`, { method: 'POST', cookie: alice })).status, 409);
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/finish`, { method: 'POST', cookie: alice })).status, 409);

        await Promise.all([
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${finProp.data.proposal.id}/confirm`, { method: 'POST', cookie: bob, body: { version: 1 } }),
            ctx.req(`/guandan-score/rooms/${roomId}/proposals/${finProp.data.proposal.id}/confirm`, { method: 'POST', cookie: carol, body: { version: 1 } }),
        ]);

        // 房主结束整场
        const finished = await ctx.req(`/guandan-score/rooms/${roomId}/finish`, { method: 'POST', cookie: alice });
        assert.equal(finished.status, 200);
        assert.equal(finished.data.room.status, 'finished');
        assert.ok(finished.data.room.finishedAt);

        // 整场结束后：公开邀请链接无需登录、无需令牌只读可见完整战绩
        const publicReadonly = await ctx.req(`/guandan-score/invite/${inviteCode}`);
        assert.equal(publicReadonly.status, 200);
        assert.equal(publicReadonly.data.room.status, 'finished');
        assert.equal(publicReadonly.data.me.role, 'viewer');
        assert.equal(publicReadonly.data.rounds.length, 3);
        assert.equal(publicReadonly.data.playerStats.find(p => p.displayName === 'Alice').wins, 2);
        assert.equal(publicReadonly.data.playerStats.find(p => p.displayName === 'Alice').roundsPlayed, 3);

        // 结束后写操作均被拒绝 409
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/rounds/start`, { method: 'POST', cookie: alice })).status, 409);
        assert.equal((await ctx.req(`/guandan-score/invite/${inviteCode}/join`, { method: 'POST', body: { displayName: '晚来' } })).status, 409);

        // 结束后不再出现在首页“进行中”
        const aliceDashAfter = await ctx.req('/dashboard/in-progress', { cookie: alice });
        assert.ok(!aliceDashAfter.data.some(item => item.module === 'guandan-score' && item.id === roomId));
    } finally {
        await ctx.close();
    }
});

test('补充边界：房主显式代确认、全线下席位提交即入账、规则②端到端退回 2、踢人与认领拒绝、改回过 A 恢复进行中', async () => {
    const ctx = await startTestServer();
    try {
        const alice = await ctx.login('alice');
        const bob = await ctx.login('bob');

        const created = await ctx.req('/guandan-score/rooms', {
            method: 'POST',
            cookie: alice,
            body: { name: '边界验证桌', failARule: 'reset_to_2' },
        });
        const roomId = created.data.room.id;
        const inviteCode = created.data.room.inviteCode;

        // Bob 入座 1，游客入座 2，线下席位入座 3
        const bobJoin1 = await ctx.req(`/guandan-score/invite/${inviteCode}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 1 } });
        const bobPlayerId = bobJoin1.data.playerId;
        const guestJoin = await ctx.req(`/guandan-score/invite/${inviteCode}/join`, { method: 'POST', body: { seatIndex: 2, displayName: '游客丙' } });
        const guestToken = guestJoin.data.guestToken;
        await ctx.req(`/guandan-score/rooms/${roomId}/seats/offline`, { method: 'POST', cookie: alice, body: { seatIndex: 3, displayName: '线下丁' } });

        // 不可踢房主（400）
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/seats/0/kick`, { method: 'POST', cookie: alice })).status, 400);

        // 踢掉 Bob 再重新加入，复用原 playerId
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/seats/1/kick`, { method: 'POST', cookie: alice })).status, 200);
        const bobJoin2 = await ctx.req(`/guandan-score/invite/${inviteCode}/join`, { method: 'POST', cookie: bob, body: { seatIndex: 1 } });
        assert.equal(bobJoin2.data.playerId, bobPlayerId);

        // 游客认领被房主拒绝
        const claimRej = await ctx.req(`/guandan-score/invite/${inviteCode}/claim-requests`, { method: 'POST', body: { seatIndex: 2 } });
        assert.equal(claimRej.status, 201);
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/claim-requests/${claimRej.data.id}/reject`, {
            method: 'POST',
            cookie: alice,
            body: { reason: '点错了' },
        })).status, 200);
        const polledRej = await ctx.req(`/guandan-score/invite/${inviteCode}/claim-requests/${claimRej.data.id}`, {
            claimSecret: claimRej.data.claimSecret,
        });
        assert.equal(polledRej.status, 200);
        assert.equal(polledRej.data.status, 'rejected');
        assert.equal(polledRej.data.rejectReason, '点错了');

        // 开局
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/rounds/start`, { method: 'POST', cookie: alice })).status, 201);

        // 房主显式代确认在线席位（proxySeatIndex），非房主传 proxySeatIndex 返回 403
        const prop = await ctx.req(`/guandan-score/rooms/${roomId}/proposals`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'record_hand', rankings: [0, 2, 1, 3] },
        });
        assert.equal(prop.status, 201);
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${prop.data.proposal.id}/confirm`, {
            method: 'POST',
            cookie: bob,
            body: { version: 1, proxySeatIndex: 2 },
        })).status, 403);
        const proxyBob = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${prop.data.proposal.id}/confirm`, {
            method: 'POST',
            cookie: alice,
            body: { version: 1, proxySeatIndex: 1 },
        });
        assert.equal(proxyBob.status, 200);
        assert.equal(proxyBob.data.applied, false);
        const proxyGuest = await ctx.req(`/guandan-score/rooms/${roomId}/proposals/${prop.data.proposal.id}/confirm`, {
            method: 'POST',
            cookie: alice,
            body: { version: 1, proxySeatIndex: 2 },
        });
        assert.equal(proxyGuest.status, 200);
        assert.equal(proxyGuest.data.applied, true);
        assert.match(proxyGuest.data.snapshot.auditLogs[0].summary, /房主代确认/);

        // 建另一桌：1 房主 + 3 线下席位，提交即自动 4 席确认直接生效
        const soloCreated = await ctx.req('/guandan-score/rooms', {
            method: 'POST',
            cookie: alice,
            body: { name: '全线下桌', failARule: 'reset_to_2' },
        });
        const soloId = soloCreated.data.room.id;
        await ctx.req(`/guandan-score/rooms/${soloId}/seats/offline`, { method: 'POST', cookie: alice, body: { displayName: '线1' } });
        await ctx.req(`/guandan-score/rooms/${soloId}/seats/offline`, { method: 'POST', cookie: alice, body: { displayName: '线2' } });
        await ctx.req(`/guandan-score/rooms/${soloId}/seats/offline`, { method: 'POST', cookie: alice, body: { displayName: '线3' } });
        await ctx.req(`/guandan-score/rooms/${soloId}/rounds/start`, { method: 'POST', cookie: alice });

        const instantRecord = async (rankings) => {
            const res = await ctx.req(`/guandan-score/rooms/${soloId}/proposals`, {
                method: 'POST',
                cookie: alice,
                body: { type: 'record_hand', rankings },
            });
            assert.equal(res.status, 201);
            assert.equal(res.data.applied, true);
            return res.data.snapshot;
        };

        // 4 把双下到 A，然后 3 次失败（混合本队头游队友末游 + 对方头游）→ 退回 2
        await instantRecord([0, 2, 1, 3]); // 5
        await instantRecord([0, 2, 1, 3]); // 8
        await instantRecord([0, 2, 1, 3]); // 11
        await instantRecord([0, 2, 1, 3]); // 14(A)
        let snap = await instantRecord([0, 1, 3, 2]); // 失败 #1
        assert.equal(snap.currentRound.team0Level, 14);
        assert.equal(snap.currentRound.team0FailACount, 1);
        snap = await instantRecord([0, 1, 3, 2]); // 失败 #2
        assert.equal(snap.currentRound.team0Level, 14);
        assert.equal(snap.currentRound.team0FailACount, 2);
        snap = await instantRecord([1, 0, 2, 3]); // 失败 #3（乙升 1 到 3）→ 甲退回 2、失败清零、下把打乙 3
        assert.equal(snap.currentRound.team0Level, 2);
        assert.equal(snap.currentRound.team1Level, 3);
        assert.equal(snap.currentRound.team0FailACount, 0);
        assert.equal(snap.currentRound.currentPlayTeam, 1);
        assert.equal(snap.currentRound.currentPlayLevel, 3);

        // 把第 7 把改为过 A [0,2,1,3]（第 6 把后仍是甲打 A）→ 过 A 结束；再改回 [0,1,3,2] → 恢复 playing！
        const h7Id = snap.currentRound.hands[6].id;
        const winEdit = await ctx.req(`/guandan-score/rooms/${soloId}/proposals`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'edit_hand', targetHandId: h7Id, rankings: [0, 2, 1, 3] },
        });
        assert.equal(winEdit.status, 201);
        assert.equal(winEdit.data.snapshot.currentRound.status, 'finished');
        assert.equal(winEdit.data.snapshot.currentRound.winnerTeam, 0);

        const revertEdit = await ctx.req(`/guandan-score/rooms/${soloId}/proposals`, {
            method: 'POST',
            cookie: alice,
            body: { type: 'edit_hand', targetHandId: h7Id, rankings: [0, 1, 3, 2] },
        });
        assert.equal(revertEdit.status, 201);
        assert.equal(revertEdit.data.snapshot.currentRound.status, 'playing');
        assert.equal(revertEdit.data.snapshot.currentRound.team0Level, 2);
        assert.equal(revertEdit.data.snapshot.currentRound.winnerTeam, null);

        // 确认 rooms 列表返回 alice 的两桌
        const list = await ctx.req('/guandan-score/rooms', { cookie: alice });
        assert.equal(list.status, 200);
        assert.equal(list.data.length, 2);

        // 确认踢掉游客后旧令牌 403（对未开局的房间也可直接验证）
        const kickRoom = await ctx.req('/guandan-score/rooms', { method: 'POST', cookie: alice, body: { name: '踢游客测试' } });
        const krId = kickRoom.data.room.id;
        const krInv = kickRoom.data.room.inviteCode;
        const gj = await ctx.req(`/guandan-score/invite/${krInv}/join`, { method: 'POST', body: { seatIndex: 1, displayName: '临时客' } });
        assert.equal((await ctx.req(`/guandan-score/rooms/${krId}/seats/1/kick`, { method: 'POST', cookie: alice })).status, 200);
        const afterKick = await ctx.req(`/guandan-score/rooms/${krId}`, { guestToken: gj.data.guestToken });
        assert.equal(afterKick.status, 403);
        assert.equal(afterKick.data.code, 'GUEST_TOKEN_INVALID');

        // 顺手确认 guestToken 仍可用于原房间读快照
        assert.equal((await ctx.req(`/guandan-score/rooms/${roomId}`, { guestToken })).status, 200);
    } finally {
        await ctx.close();
    }
});
