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
        assert.ok(activationAudits.data.some(log => (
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
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
