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
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
