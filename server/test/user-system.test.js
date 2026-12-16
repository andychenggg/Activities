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

test('secure sessions, friends, notifications and admin metadata work together', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-api-'));
    const dbPath = path.join(tempDir, 'api.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    const insertUser = db.prepare(`
        INSERT INTO users (username, password, role, nickname) VALUES (?, ?, ?, ?)
    `);
    insertUser.run('alice', bcrypt.hashSync('oldpass123', 4), 'user', 'Alice');
    insertUser.run('bob', bcrypt.hashSync('oldpass123', 4), 'user', 'Bob');
    insertUser.run('admin', bcrypt.hashSync('adminpass123', 4), 'admin', 'Admin');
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
            headers: {
                ...(body ? { 'content-type': 'application/json' } : {}),
                ...(cookie ? { cookie } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
        });
        const data = await response.json();
        return { response, data };
    };

    try {
        const aliceLogin = await request('/login', { method: 'POST', body: { username: 'alice', password: 'oldpass123' } });
        assert.equal(aliceLogin.response.status, 200);
        const aliceCookie = cookieFrom(aliceLogin.response);
        assert.match(aliceCookie, /^scorehub_session=/);
        assert.doesNotMatch(aliceCookie, /^scorehub_session=\d+$/);
        const initialStatus = await request('/auth/status', { cookie: aliceCookie });
        assert.deepEqual(initialStatus.data.membership, {
            status: 'standard', kind: null, is_member: false, started_at: null, expires_at: null,
        });

        const forged = await request('/auth/status', { cookie: 'scorehub_session=1' });
        assert.equal(forged.data.authenticated, false);

        const profile = await request('/me/profile', { method: 'PATCH', cookie: aliceCookie, body: { nickname: 'Alice New' } });
        assert.equal(profile.response.status, 200);

        const bobLogin = await request('/login', { method: 'POST', body: { username: 'bob', password: 'oldpass123' } });
        const bobCookie = cookieFrom(bobLogin.response);

        const friendRequest = await request('/friend-requests', { method: 'POST', cookie: aliceCookie, body: { username: 'bob' } });
        assert.equal(friendRequest.response.status, 201);
        const bobRequests = await request('/friend-requests', { cookie: bobCookie });
        assert.equal(bobRequests.data.incoming.length, 1);

        const accept = await request(`/friend-requests/${bobRequests.data.incoming[0].id}/accept`, { method: 'POST', cookie: bobCookie });
        assert.equal(accept.response.status, 200);
        const aliceFriends = await request('/friends', { cookie: aliceCookie });
        assert.equal(aliceFriends.data[0].username, 'bob');

        const remove = await request(`/friends/${aliceFriends.data[0].id}`, { method: 'DELETE', cookie: aliceCookie });
        assert.equal(remove.response.status, 200);
        const bobNotifications = await request('/notifications', { cookie: bobCookie });
        assert.ok(bobNotifications.data.items.some(item => item.type === 'friend_removed'));

        const weakPassword = await request('/me/password', {
            method: 'POST', cookie: aliceCookie,
            body: { currentPassword: 'oldpass123', newPassword: 'short', newPasswordConfirm: 'short' },
        });
        assert.equal(weakPassword.response.status, 400);

        const changedPassword = await request('/me/password', {
            method: 'POST', cookie: aliceCookie,
            body: { currentPassword: 'oldpass123', newPassword: 'newpassword123', newPasswordConfirm: 'newpassword123' },
        });
        assert.equal(changedPassword.response.status, 200);
        const oldSession = await request('/auth/status', { cookie: aliceCookie });
        assert.equal(oldSession.data.authenticated, false);

        const adminLogin = await request('/login', { method: 'POST', body: { username: 'admin', password: 'adminpass123' } });
        const adminCookie = cookieFrom(adminLogin.response);
        const adminUsers = await request('/admin/users', { cookie: adminCookie });
        assert.equal(adminUsers.response.status, 200);
        assert.equal(Object.hasOwn(adminUsers.data.items[0], 'password'), false);
        assert.equal(Object.hasOwn(adminUsers.data.items[0], 'token_hash'), false);
        assert.equal(adminUsers.data.items.every(item => item.membership), true);

        const unauthenticatedMembership = await request('/admin/users/2/membership', {
            method: 'PATCH', body: { action: 'extend', durationDays: 30 },
        });
        assert.equal(unauthenticatedMembership.response.status, 401);

        const forbiddenMembership = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: bobCookie, body: { action: 'extend', durationDays: 30 },
        });
        assert.equal(forbiddenMembership.response.status, 403);

        const adminTarget = await request('/admin/users/3/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'setLifetime' },
        });
        assert.equal(adminTarget.response.status, 400);

        const invalidDuration = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'extend', durationDays: 0 },
        });
        assert.equal(invalidDuration.response.status, 400);
        const missingUserMembership = await request('/admin/users/99999/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'extend', durationDays: 30 },
        });
        assert.equal(missingUserMembership.response.status, 404);

        const activation = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'extend', durationDays: 30 },
        });
        assert.equal(activation.response.status, 200);
        assert.equal(activation.data.membership.status, 'active');
        assert.equal(activation.data.membership.kind, 'timed');
        const firstExpiryMs = Date.parse(activation.data.membership.expires_at);

        const bobMemberStatus = await request('/auth/status', { cookie: bobCookie });
        assert.equal(bobMemberStatus.data.membership.is_member, true);
        const bobProfile = await request('/me', { cookie: bobCookie });
        assert.deepEqual(bobProfile.data.membership, bobMemberStatus.data.membership);

        const memberUsers = await request('/admin/users?membership=member', { cookie: adminCookie });
        assert.equal(memberUsers.data.total, 1);
        assert.equal(memberUsers.data.items[0].username, 'bob');
        const memberStats = await request('/admin/stats', { cookie: adminCookie });
        assert.equal(memberStats.data.activeMembers, 1);
        assert.equal(memberStats.data.expiringMembers30d, 1);

        const activationNotifications = await request('/notifications', { cookie: bobCookie });
        assert.ok(activationNotifications.data.items.some(item => (
            item.type === 'membership_activated' && item.data.membership.is_member
        )));
        const activationAudits = await request('/admin/audit-logs', { cookie: adminCookie });
        assert.equal(activationAudits.response.status, 200);
        assert.equal(activationAudits.data.page, 1);
        assert.equal(activationAudits.data.limit, 20);
        assert.ok(Array.isArray(activationAudits.data.items));
        assert.ok(activationAudits.data.items.some(log => (
            log.action === 'admin.membership_activated'
            && log.metadata.before.status === 'standard'
            && log.metadata.after.status === 'active'
        )));

        const extension = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'extend', durationDays: 30 },
        });
        assert.equal(extension.response.status, 200);
        assert.equal(Date.parse(extension.data.membership.expires_at) - firstExpiryMs, 30 * 24 * 60 * 60 * 1000);

        const invalidExpiry = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie,
            body: { action: 'setExpiry', expiresAt: '2020-01-01T00:00:00.000Z' },
        });
        assert.equal(invalidExpiry.response.status, 400);

        const customExpiry = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString();
        const custom = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'setExpiry', expiresAt: customExpiry },
        });
        assert.equal(custom.response.status, 200);
        assert.equal(custom.data.membership.expires_at, customExpiry);

        const lifetime = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'setLifetime' },
        });
        assert.equal(lifetime.data.membership.kind, 'lifetime');
        assert.equal(lifetime.data.membership.expires_at, null);
        const lifetimeExtension = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'extend', durationDays: 30 },
        });
        assert.equal(lifetimeExtension.response.status, 409);

        const revoked = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'revoke' },
        });
        assert.equal(revoked.data.membership.status, 'revoked');
        assert.ok(revoked.data.membership.revoked_at);
        const repeatedRevoke = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'revoke' },
        });
        assert.equal(repeatedRevoke.response.status, 409);

        const reactivated = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'extend', durationDays: 30 },
        });
        assert.equal(reactivated.data.membership.status, 'active');
        assert.equal(reactivated.data.membership.revoked_at, null);

        const runtimeDb = require('../db');
        runtimeDb.prepare(`
            UPDATE user_memberships
            SET kind = 'timed', started_at = ?, expires_at = ?, revoked_at = NULL
            WHERE user_id = 2
        `).run('2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
        const expiredStatus = await request('/auth/status', { cookie: bobCookie });
        assert.equal(expiredStatus.data.membership.status, 'expired');
        const renewedAfterExpiry = await request('/admin/users/2/membership', {
            method: 'PATCH', cookie: adminCookie, body: { action: 'extend', durationDays: 30 },
        });
        assert.equal(renewedAfterExpiry.data.membership.status, 'active');
        assert.ok(Date.parse(renewedAfterExpiry.data.membership.started_at) > Date.now() - 5000);

        const standardUsers = await request('/admin/users?membership=standard', { cookie: adminCookie });
        assert.ok(standardUsers.data.items.every(item => item.role === 'user' && !item.membership.is_member));
    } finally {
        await new Promise(resolve => server.close(resolve));
        try { require('../db').close(); } catch { /* ignore */ }
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('user-settings-polish backend: UTC timestamps, security hardening, validation, admin stats/sessions/audit pagination, and 20-codepoint nicknames', async () => {
    const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    const assertIsoUtc = (value, label) => {
        assert.equal(typeof value, 'string', `${label} should be ISO UTC string`);
        assert.match(value, ISO_UTC_RE, `${label} must match ISO UTC: ${value}`);
    };
    const assertNoLoneSurrogate = (value, label) => {
        for (let i = 0; i < value.length; i += 1) {
            const code = value.charCodeAt(i);
            if (code >= 0xD800 && code <= 0xDBFF) {
                const next = value.charCodeAt(i + 1);
                assert.ok(next >= 0xDC00 && next <= 0xDFFF, `${label} contains broken high surrogate`);
                i += 1;
            } else {
                assert.ok(!(code >= 0xDC00 && code <= 0xDFFF), `${label} contains lone low surrogate`);
            }
        }
    };

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-settings-polish-'));
    const dbPath = path.join(tempDir, 'polish.db');
    const legacyEmoji25 = '😀'.repeat(25);
    const legacyEmoji20 = '😀'.repeat(20);
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    const insertUser = db.prepare(`
        INSERT INTO users (username, password, role, nickname) VALUES (?, ?, ?, ?)
    `);
    const aliceId = Number(insertUser.run('alice', bcrypt.hashSync('oldpass123', 4), 'user', 'Alice').lastInsertRowid);
    const bobId = Number(insertUser.run('bob', bcrypt.hashSync('oldpass123', 4), 'user', 'Bob').lastInsertRowid);
    const charlieId = Number(insertUser.run('charlie', bcrypt.hashSync('oldpass123', 4), 'user', 'Charlie').lastInsertRowid);
    const legacyId = Number(insertUser.run('legacy_emoji', bcrypt.hashSync('oldpass123', 4), 'user', legacyEmoji25).lastInsertRowid);
    const adminId = Number(insertUser.run('admin', bcrypt.hashSync('adminpass123', 4), 'admin', 'Admin').lastInsertRowid);
    db.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    delete require.cache[require.resolve('../db')];
    delete require.cache[require.resolve('../app')];
    const app = require('../app');
    const runtimeDb = require('../db');
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const request = async (route, { method = 'GET', body, cookie, headers = {} } = {}) => {
        const response = await fetch(`${baseUrl}${route}`, {
            method,
            headers: {
                ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
                ...(cookie ? { cookie } : {}),
                ...headers,
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const text = await response.text();
        return { response, status: response.status, data: text ? JSON.parse(text) : null };
    };

    const login = async (username, password, userAgent) => {
        const res = await request('/login', {
            method: 'POST',
            body: { username, password },
            headers: userAgent !== undefined ? { 'user-agent': userAgent } : {},
        });
        assert.equal(res.status, 200, `login ${username} failed: ${JSON.stringify(res.data)}`);
        return cookieFrom(res.response);
    };

    try {
        const adminCookie = await login('admin', 'adminpass123', 'Mac-Admin-Browser');
        const aliceCookie = await login('alice', 'oldpass123', 'iPhone-Alice');
        let bobCookie = await login('bob', 'oldpass123', 'Windows-Bob');
        const charlieCookie = await login('charlie', 'oldpass123', 'Android-Charlie');

        // 第 1 条：所有用户系统接口时间字段均为标准 ISO-8601 UTC + auth.js timestampMs
        assert.equal((await request('/friend-requests', { method: 'POST', cookie: aliceCookie, body: { username: 'bob' } })).status, 201);
        const bobIncoming = await request('/friend-requests', { cookie: bobCookie });
        const aliceOutgoing = await request('/friend-requests', { cookie: aliceCookie });
        assertIsoUtc(bobIncoming.data.incoming[0].created_at, 'incoming.created_at');
        assertIsoUtc(aliceOutgoing.data.outgoing[0].created_at, 'outgoing.created_at');
        assert.equal((await request(`/friend-requests/${bobIncoming.data.incoming[0].id}/accept`, { method: 'POST', cookie: bobCookie })).status, 200);
        const friendsRes = await request('/friends', { cookie: aliceCookie });
        assertIsoUtc(friendsRes.data[0].friends_since, 'friends_since');

        assert.equal((await request('/blocks', { method: 'POST', cookie: aliceCookie, body: { username: 'charlie' } })).status, 201);
        const blocksRes = await request('/blocks', { cookie: aliceCookie });
        assertIsoUtc(blocksRes.data[0].created_at, 'blocks.created_at');

        const meRes = await request('/me', { cookie: aliceCookie });
        assertIsoUtc(meRes.data.created_at, '/me created_at');
        assertIsoUtc(meRes.data.updated_at, '/me updated_at');
        assertIsoUtc(meRes.data.last_login_at, '/me last_login_at');

        const sessionsRes = await request('/me/sessions', { cookie: aliceCookie });
        assertIsoUtc(sessionsRes.data[0].created_at, '/me/sessions created_at');
        assertIsoUtc(sessionsRes.data[0].last_seen_at, '/me/sessions last_seen_at');
        assertIsoUtc(sessionsRes.data[0].expires_at, '/me/sessions expires_at');

        const bobNotifs = await request('/notifications', { cookie: bobCookie });
        assertIsoUtc(bobNotifs.data.items[0].created_at, '/notifications created_at');
        assert.equal(bobNotifs.data.items[0].read_at, null);
        assert.equal((await request(`/notifications/${bobNotifs.data.items[0].id}/read`, { method: 'PATCH', cookie: bobCookie })).status, 200);
        const bobNotifsAfter = await request('/notifications', { cookie: bobCookie });
        assertIsoUtc(bobNotifsAfter.data.items[0].read_at, '/notifications read_at');

        const adminUsersRes = await request('/admin/users', { cookie: adminCookie });
        const aliceRow = adminUsersRes.data.items.find(u => u.id === aliceId);
        assertIsoUtc(aliceRow.created_at, '/admin/users created_at');
        assertIsoUtc(aliceRow.updated_at, '/admin/users updated_at');
        assertIsoUtc(aliceRow.last_login_at, '/admin/users last_login_at');
        const legacyRow = adminUsersRes.data.items.find(u => u.id === legacyId);
        assert.equal(legacyRow.last_login_at, null);

        const aliceDetailRes = await request(`/admin/users/${aliceId}`, { cookie: adminCookie });
        assertIsoUtc(aliceDetailRes.data.created_at, '/admin/users/:id created_at');
        assertIsoUtc(aliceDetailRes.data.updated_at, '/admin/users/:id updated_at');
        assertIsoUtc(aliceDetailRes.data.last_login_at, '/admin/users/:id last_login_at');

        // auth.js: SQLite 无 Z UTC 字符串按 UTC 比较（1 分钟内不刷新，6 分钟前刷新，已过期删除）
        const oneMinAgoUtc = new Date(Date.now() - 60_000).toISOString().slice(0, 19).replace('T', ' ');
        runtimeDb.prepare(`UPDATE sessions SET last_seen_at = ? WHERE user_id = ?`).run(oneMinAgoUtc, aliceId);
        await request('/auth/status', { cookie: aliceCookie });
        assert.equal(
            runtimeDb.prepare(`SELECT last_seen_at FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1`).get(aliceId).last_seen_at,
            oneMinAgoUtc,
        );
        const sixMinAgoUtc = new Date(Date.now() - 6 * 60_000).toISOString().slice(0, 19).replace('T', ' ');
        runtimeDb.prepare(`UPDATE sessions SET last_seen_at = ? WHERE user_id = ?`).run(sixMinAgoUtc, aliceId);
        await request('/auth/status', { cookie: aliceCookie });
        assert.notEqual(
            runtimeDb.prepare(`SELECT last_seen_at FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1`).get(aliceId).last_seen_at,
            sixMinAgoUtc,
        );

        // 第 4 条：UA 512 截断、空白 UA 存 null、同浏览器切号清理旧会话、/me/password 非字符串入参返回 400
        const longUaCookie = await login('alice', 'oldpass123', 'U'.repeat(1200));
        const longUaSessions = await request('/me/sessions', { cookie: longUaCookie });
        const longUaCurrent = longUaSessions.data.find(s => s.is_current);
        assert.equal(longUaCurrent.user_agent.length, 512);

        const blankUaCookie = await login('alice', 'oldpass123', '   ');
        const blankUaSessions = await request('/me/sessions', { cookie: blankUaCookie });
        assert.equal(blankUaSessions.data.find(s => s.is_current).user_agent, null);

        const switchRes = await request('/login', {
            method: 'POST',
            cookie: longUaCookie,
            body: { username: 'bob', password: 'oldpass123' },
        });
        assert.equal(switchRes.status, 200);
        assert.equal((await request('/auth/status', { cookie: longUaCookie })).data.authenticated, false);
        bobCookie = cookieFrom(switchRes.response);

        for (const badVal of [{ evil: true }, ['arr'], 12345678, null]) {
            const badPw = await request('/me/password', {
                method: 'POST',
                cookie: aliceCookie,
                body: { currentPassword: badVal, newPassword: 'newpassword123', newPasswordConfirm: 'newpassword123' },
            });
            assert.equal(badPw.status, 400);
        }

        // 第 5 条：建号统一规则与大小写查重、重置密码 trim+通知、拉黑双向 404（Q4）、屏蔽管理员社交
        for (const badUsername of ['ab', 'bad name', '中文名', 'user@1', 12345]) {
            const badCreate = await request('/admin/users', {
                method: 'POST',
                cookie: adminCookie,
                body: { username: badUsername, password: 'validpass123', passwordConfirm: 'validpass123' },
            });
            assert.equal(badCreate.status, 400);
        }
        assert.equal((await request('/admin/users', {
            method: 'POST',
            cookie: adminCookie,
            body: { username: 'ALICE', password: 'validpass123', passwordConfirm: 'validpass123' },
        })).status, 409);
        assert.equal((await request('/admin/users', {
            method: 'POST',
            cookie: adminCookie,
            body: { username: 'nick_fail', password: 'validpass123', passwordConfirm: 'validpass123', nickname: '😀'.repeat(21) },
        })).status, 400);
        assert.equal((await request('/admin/users', {
            method: 'POST',
            cookie: adminCookie,
            body: { username: 'nick_obj', password: 'validpass123', passwordConfirm: 'validpass123', nickname: { bad: 1 } },
        })).status, 400);
        const goodCreate = await request('/admin/users', {
            method: 'POST',
            cookie: adminCookie,
            body: { username: 'nick_ok', password: 'validpass123', passwordConfirm: 'validpass123', nickname: legacyEmoji20 },
        });
        assert.equal(goodCreate.status, 200);

        // 重置密码非字符串返回 400，带空格 trim 成功并写通知
        assert.equal((await request('/admin/users/reset-password', {
            method: 'POST',
            cookie: adminCookie,
            body: { username: { bad: 1 }, newPassword: 'newcharliepass', newPasswordConfirm: 'newcharliepass' },
        })).status, 400);
        const resetRes = await request('/admin/users/reset-password', {
            method: 'POST',
            cookie: adminCookie,
            body: { username: '  charlie  ', newPassword: 'newcharliepass', newPasswordConfirm: 'newcharliepass' },
        });
        assert.equal(resetRes.status, 200);
        assert.equal((await request('/auth/status', { cookie: charlieCookie })).data.authenticated, false);
        const newCharlieCookie = await login('charlie', 'newcharliepass');
        const charlieNotifs = await request('/notifications', { cookie: newCharlieCookie });
        const resetNotif = charlieNotifs.data.items.find(n => n.type === 'admin_password_reset');
        assert.ok(resetNotif);
        assert.equal(resetNotif.data, null);

        // Q4：alice 已拉黑 charlie；双向均返回 404 未找到用户（即便开启或关闭 allow_friend_requests）
        assert.equal((await request('/me/privacy', { method: 'PATCH', cookie: aliceCookie, body: { allowFriendRequests: false } })).status, 200);
        const notFoundReq = await request('/friend-requests', { method: 'POST', cookie: newCharlieCookie, body: { username: 'nonexistent_999' } });
        const blockedByTargetReq = await request('/friend-requests', { method: 'POST', cookie: newCharlieCookie, body: { username: 'alice' } });
        const blockerToBlockedReq = await request('/friend-requests', { method: 'POST', cookie: aliceCookie, body: { username: 'charlie' } });
        assert.equal(notFoundReq.status, 404);
        assert.equal(blockedByTargetReq.status, 404);
        assert.equal(blockedByTargetReq.data.error, notFoundReq.data.error);
        assert.equal(blockerToBlockedReq.status, 404);
        assert.equal(blockerToBlockedReq.data.error, notFoundReq.data.error);
        assert.equal((await request('/users/lookup?username=alice', { cookie: newCharlieCookie })).status, 404);

        // 管理员社交隔离
        assert.equal((await request('/users/lookup?username=admin', { cookie: aliceCookie })).status, 404);
        assert.equal((await request('/friend-requests', { method: 'POST', cookie: aliceCookie, body: { username: 'admin' } })).status, 404);
        assert.equal((await request('/blocks', { method: 'POST', cookie: aliceCookie, body: { username: 'admin' } })).status, 404);
        assert.equal((await request('/blocks', { method: 'POST', cookie: aliceCookie, body: { username: '   ' } })).status, 400);
        assert.equal((await request('/users/lookup?username=bob', { cookie: adminCookie })).status, 403);
        assert.equal((await request('/friend-requests', { method: 'POST', cookie: adminCookie, body: { username: 'bob' } })).status, 403);
        assert.equal((await request('/blocks', { method: 'POST', cookie: adminCookie, body: { username: 'bob' } })).status, 403);

        // 第 7 条：管理员全模块统计（6 个游戏 + 股票账本 + 有效会话）、强制下线、审计日志分页筛选
        assert.equal((await request('/big-two/online/games', { method: 'POST', cookie: aliceCookie, body: {} })).status, 201);
        assert.equal((await request('/dou-dizhu/online/games', { method: 'POST', cookie: aliceCookie, body: {} })).status, 201);
        assert.equal((await request('/texas-holdem/games', {
            method: 'POST',
            cookie: aliceCookie,
            body: { name: '德扑统计', seatCount: 4, initialStack: 1000, smallBlind: 10, bigBlind: 20, playMode: 'online' },
        })).status, 201);
        assert.equal((await request('/guandan/online/games', { method: 'POST', cookie: aliceCookie, body: { turnSeconds: 30, allowGuests: true } })).status, 201);
        assert.equal((await request('/chinese-eight-ball/games', {
            method: 'POST',
            cookie: aliceCookie,
            body: { name: '八球统计', playerOneName: 'Alice', playerTwoName: 'Bob', normalScore: 1, breakAndRunScore: 2, comeFromBehindScore: 2 },
        })).status, 201);
        assert.equal((await request('/chase-score/games', {
            method: 'POST',
            cookie: aliceCookie,
            body: {
                name: '追分统计',
                playerCount: 2,
                players: [{ name: 'Alice', initialScore: 0 }, { name: 'Bob', initialScore: 0 }],
                scoreMode: 'zero_sum',
                multiplierEnabled: false,
                normalWinScore: 1,
                smallGoldScore: 2,
                bigGoldScore: 4,
                goldenNineScore: 8,
                foulScore: 1,
            },
        })).status, 201);
        runtimeDb.prepare(`
            INSERT INTO stock_cost_books (owner_id, market, symbol, name, currency)
            VALUES (?, 'CN', '600519', '贵州茅台', 'CNY')
        `).run(aliceId);

        const statsRes = await request('/admin/stats', { cookie: adminCookie });
        assert.equal(statsRes.status, 200);
        assert.equal(statsRes.data.bigTwoGames, 1);
        assert.equal(statsRes.data.douDizhuGames, 1);
        assert.equal(statsRes.data.texasHoldemGames, 1);
        assert.equal(statsRes.data.guandanGames, 1);
        assert.equal(statsRes.data.chineseEightBallGames, 1);
        assert.equal(statsRes.data.chaseScoreGames, 1);
        assert.equal(statsRes.data.stockCostBooks, 1);
        assert.ok(statsRes.data.activeSessions >= 1);

        const aliceStatsDetail = await request(`/admin/users/${aliceId}`, { cookie: adminCookie });
        assert.equal(aliceStatsDetail.data.big_two_game_count, 1);
        assert.equal(aliceStatsDetail.data.dou_dizhu_game_count, 1);
        assert.equal(aliceStatsDetail.data.texas_holdem_game_count, 1);
        assert.equal(aliceStatsDetail.data.guandan_game_count, 1);
        assert.equal(aliceStatsDetail.data.chinese_eight_ball_game_count, 1);
        assert.equal(aliceStatsDetail.data.chase_score_game_count, 1);
        assert.equal(aliceStatsDetail.data.stock_cost_book_count, 1);

        // 强制下线权限、自踢拦截、会话清除、审计与通知
        assert.equal((await request(`/admin/users/${bobId}/sessions`, { method: 'DELETE' })).status, 401);
        assert.equal((await request(`/admin/users/${bobId}/sessions`, { method: 'DELETE', cookie: aliceCookie })).status, 403);
        assert.equal((await request('/admin/users/0/sessions', { method: 'DELETE', cookie: adminCookie })).status, 400);
        assert.equal((await request('/admin/users/abc/sessions', { method: 'DELETE', cookie: adminCookie })).status, 400);
        assert.equal((await request('/admin/users/999999/sessions', { method: 'DELETE', cookie: adminCookie })).status, 404);
        assert.equal((await request(`/admin/users/${adminId}/sessions`, { method: 'DELETE', cookie: adminCookie })).status, 400);

        const bobDev1 = await login('bob', 'oldpass123', 'Bob-Dev-1');
        const bobDev2 = await login('bob', 'oldpass123', 'Bob-Dev-2');
        const kickRes = await request(`/admin/users/${bobId}/sessions`, { method: 'DELETE', cookie: adminCookie });
        assert.equal(kickRes.status, 200);
        assert.equal(kickRes.data.success, true);
        assert.ok(kickRes.data.revoked >= 2);
        assert.equal((await request('/auth/status', { cookie: bobDev1 })).data.authenticated, false);
        assert.equal((await request('/auth/status', { cookie: bobDev2 })).data.authenticated, false);

        // 再次强制下线（0 会话）不再发多余通知
        const kickZero = await request(`/admin/users/${bobId}/sessions`, { method: 'DELETE', cookie: adminCookie });
        assert.equal(kickZero.status, 200);
        assert.equal(kickZero.data.revoked, 0);
        bobCookie = await login('bob', 'oldpass123', 'Bob-After-Kick');
        const bobKickNotifs = (await request('/notifications', { cookie: bobCookie })).data.items.filter(n => n.type === 'admin_sessions_revoked');
        assert.equal(bobKickNotifs.length, 1);
        assert.equal(bobKickNotifs[0].data.revoked, kickRes.data.revoked);

        // Q2 审计日志分页、action 筛选与 query 检索（支持 username/nickname）
        const auditPage1 = await request('/admin/audit-logs?page=1&limit=2', { cookie: adminCookie });
        const auditPage2 = await request('/admin/audit-logs?page=2&limit=2', { cookie: adminCookie });
        assert.equal(auditPage1.status, 200);
        assert.equal(auditPage1.data.page, 1);
        assert.equal(auditPage1.data.limit, 2);
        assert.ok(auditPage1.data.total >= 4);
        assert.equal(auditPage1.data.totalPages, Math.ceil(auditPage1.data.total / 2));
        assert.equal(auditPage1.data.items.length, 2);
        assert.ok(auditPage2.data.items.length >= 1);
        assert.notEqual(auditPage1.data.items[0].id, auditPage2.data.items[0].id);
        assertIsoUtc(auditPage1.data.items[0].created_at, 'audit.created_at');

        const auditByAction = await request('/admin/audit-logs?action=admin.sessions_revoked', { cookie: adminCookie });
        assert.equal(auditByAction.status, 200);
        assert.equal(auditByAction.data.total, 2);
        assert.ok(auditByAction.data.items.every(item => item.action === 'admin.sessions_revoked'));

        const auditByQuery = await request('/admin/audit-logs?query=Charlie', { cookie: adminCookie });
        assert.equal(auditByQuery.status, 200);
        assert.ok(auditByQuery.data.items.length >= 1);
        assert.ok(auditByQuery.data.items.every(item => item.target_username === 'charlie' || item.actor_username === 'charlie'));

        // 第 9 条：昵称 1-20 Unicode 码点校验 + 历史 >20 字账号正常登录展示 + 三款线上桌与德扑 20 码点安全截断
        const okEmojiPatch = await request('/me/profile', { method: 'PATCH', cookie: bobCookie, body: { nickname: legacyEmoji20 } });
        assert.equal(okEmojiPatch.status, 200);
        assert.equal(okEmojiPatch.data.nickname, legacyEmoji20);
        const failEmojiPatch = await request('/me/profile', { method: 'PATCH', cookie: bobCookie, body: { nickname: '😀'.repeat(21) } });
        assert.equal(failEmojiPatch.status, 400);
        assert.equal(failEmojiPatch.data.error, '昵称长度需为 1-20 个字符');
        assert.equal((await request('/me/profile', { method: 'PATCH', cookie: bobCookie, body: { nickname: '   ' } })).status, 400);

        const legacyCookie = await login('legacy_emoji', 'oldpass123');
        const legacyStatus = await request('/auth/status', { cookie: legacyCookie });
        assert.equal(legacyStatus.data.authenticated, true);
        assert.equal(legacyStatus.data.nickname, legacyEmoji25);
        const legacyMe = await request('/me', { cookie: legacyCookie });
        assert.equal(legacyMe.status, 200);
        assert.equal(legacyMe.data.nickname, legacyEmoji25);

        // 三款线上桌 + 德扑：历史 25 个 Emoji 昵称（房主建局与已登录入座）均安全截断为 20 码点、不拆断代理对
        const ddCreate = await request('/dou-dizhu/online/games', { method: 'POST', cookie: legacyCookie, body: {} });
        assert.equal(ddCreate.status, 201);
        const ddSnap = await request(`/dou-dizhu/online/games/${ddCreate.data.id}`, { cookie: legacyCookie });
        const ddHostName = ddSnap.data.players.find(p => p.seat_index === 0).name;
        assert.equal(ddHostName, legacyEmoji20);
        assertNoLoneSurrogate(ddHostName, 'dou-dizhu host');

        const ddHostByAlice = await request('/dou-dizhu/online/games', { method: 'POST', cookie: aliceCookie, body: {} });
        assert.equal((await request(`/public/dou-dizhu/${ddHostByAlice.data.inviteToken}/join`, {
            method: 'POST',
            cookie: legacyCookie,
            body: { seatIndex: 1 },
        })).status, 201);
        const ddJoinedSnap = await request(`/dou-dizhu/online/games/${ddHostByAlice.data.id}`, { cookie: aliceCookie });
        const ddJoinName = ddJoinedSnap.data.players.find(p => p.seat_index === 1).name;
        assert.equal(ddJoinName, legacyEmoji20);
        assertNoLoneSurrogate(ddJoinName, 'dou-dizhu join');

        const btCreate = await request('/big-two/online/games', { method: 'POST', cookie: legacyCookie, body: {} });
        assert.equal(btCreate.status, 201);
        const btSnap = await request(`/big-two/online/games/${btCreate.data.id}`, { cookie: legacyCookie });
        const btHostName = btSnap.data.players.find(p => p.seat_index === 0).name;
        assert.equal(btHostName, legacyEmoji20);
        assertNoLoneSurrogate(btHostName, 'big-two host');

        const btHostByAlice = await request('/big-two/online/games', { method: 'POST', cookie: aliceCookie, body: {} });
        assert.equal((await request(`/public/big-two/online/${btHostByAlice.data.inviteToken}/join`, {
            method: 'POST',
            cookie: legacyCookie,
            body: { seatIndex: 1 },
        })).status, 201);
        const btJoinedSnap = await request(`/big-two/online/games/${btHostByAlice.data.id}`, { cookie: aliceCookie });
        const btJoinName = btJoinedSnap.data.players.find(p => p.seat_index === 1).name;
        assert.equal(btJoinName, legacyEmoji20);
        assertNoLoneSurrogate(btJoinName, 'big-two join');

        const gdCreate = await request('/guandan/online/games', { method: 'POST', cookie: legacyCookie, body: { turnSeconds: 30, allowGuests: true } });
        assert.equal(gdCreate.status, 201);
        const gdSnap = await request(`/guandan/online/games/${gdCreate.data.id}`, { cookie: legacyCookie });
        const gdHostName = gdSnap.data.players.find(p => p.seat_index === 0).name;
        assert.equal(gdHostName, legacyEmoji20);
        assertNoLoneSurrogate(gdHostName, 'guandan host');

        const gdHostByAlice = await request('/guandan/online/games', { method: 'POST', cookie: aliceCookie, body: { turnSeconds: 30, allowGuests: true } });
        assert.equal((await request(`/public/guandan/online/${gdHostByAlice.data.inviteToken}/join`, {
            method: 'POST',
            cookie: legacyCookie,
            body: { seatIndex: 1 },
        })).status, 201);
        const gdJoinedSnap = await request(`/guandan/online/games/${gdHostByAlice.data.id}`, { cookie: aliceCookie });
        const gdJoinName = gdJoinedSnap.data.players.find(p => p.seat_index === 1).name;
        assert.equal(gdJoinName, legacyEmoji20);
        assertNoLoneSurrogate(gdJoinName, 'guandan join');

        const thCreate = await request('/texas-holdem/games', {
            method: 'POST',
            cookie: legacyCookie,
            body: { name: 'Emoji截断德扑', seatCount: 2, initialStack: 1000, smallBlind: 10, bigBlind: 20, playMode: 'online' },
        });
        assert.equal(thCreate.status, 201);
        const thSnap = await request(`/texas-holdem/games/${thCreate.data.id}`, { cookie: legacyCookie });
        const thHostName = thSnap.data.seats.find(s => s.seat_index === 0).name;
        assert.equal(thHostName, legacyEmoji20);
        assertNoLoneSurrogate(thHostName, 'texas host');
    } finally {
        await new Promise(resolve => server.close(resolve));
        try { runtimeDb.close(); } catch { /* ignore */ }
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
