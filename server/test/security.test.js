const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { initializeFreshDatabase } = require('../migrations');
const { isSameOrigin, parseAllowedOrigins } = require('../security');

test('allowed origins default per environment and can be overridden', () => {
    assert.deepEqual([...parseAllowedOrigins({ NODE_ENV: 'production' })], ['https://www.flowbyte.page']);
    const dev = parseAllowedOrigins({ NODE_ENV: 'development' });
    assert.ok(dev.has('http://127.0.0.1:5173'));
    assert.ok(dev.has('http://localhost:5179'));
    assert.ok(!dev.has('http://127.0.0.1:5180'));
    assert.deepEqual(
        [...parseAllowedOrigins({ NODE_ENV: 'production', SCOREHUB_ALLOWED_ORIGINS: ' https://a.example/ , https://b.example ' })],
        ['https://a.example', 'https://b.example'],
    );
});

test('same-origin check tolerates proxies that drop the port from Host', () => {
    assert.ok(isSameOrigin('https://www.flowbyte.page', 'www.flowbyte.page'));
    assert.ok(isSameOrigin('http://127.0.0.1:18080', '127.0.0.1:18080'));
    assert.ok(isSameOrigin('http://127.0.0.1:18080', '127.0.0.1'));
    assert.ok(!isSameOrigin('http://127.0.0.1:18080', '127.0.0.1:3001'));
    assert.ok(!isSameOrigin('https://evil.example', 'www.flowbyte.page'));
    assert.ok(!isSameOrigin('https://www.flowbyte.page.evil.example', 'www.flowbyte.page'));
    assert.ok(!isSameOrigin('null', 'www.flowbyte.page'));
    assert.ok(!isSameOrigin('https://www.flowbyte.page', undefined));
});

test('cross-site writes are rejected while trusted and same-origin requests pass', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-security-'));
    const dbPath = path.join(tempDir, 'security.db');
    const setupDb = new Database(dbPath);
    setupDb.pragma('foreign_keys = ON');
    setupDb.transaction(() => initializeFreshDatabase(setupDb))();
    setupDb.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`)
        .run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    setupDb.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    delete process.env.SCOREHUB_ALLOWED_ORIGINS;
    delete require.cache[require.resolve('../db')];
    delete require.cache[require.resolve('../app')];
    const app = require('../app');
    const db = require('../db');
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const request = (route, { method = 'GET', body, headers = {} } = {}) => fetch(`${baseUrl}${route}`, {
        method,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
    });
    const login = { username: 'alice', password: 'password123' };

    try {
        // 跨站写请求：拒绝，且不会登录成功
        const evil = await request('/login', { method: 'POST', body: login, headers: { origin: 'https://evil.example' } });
        assert.equal(evil.status, 403);
        assert.equal(evil.headers.get('set-cookie'), null);
        assert.equal(evil.headers.get('access-control-allow-origin'), null);
        assert.equal((await request('/logout', { method: 'POST', headers: { origin: 'null' } })).status, 403);

        // 白名单来源：放行并返回 CORS 头
        const trusted = await request('/login', { method: 'POST', body: login, headers: { origin: 'http://127.0.0.1:5173' } });
        assert.equal(trusted.status, 200);
        assert.equal(trusted.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');
        assert.equal(trusted.headers.get('access-control-allow-credentials'), 'true');

        // 预检：白名单回显来源，非白名单不给 CORS 头
        const preflightOk = await request('/activities', { method: 'OPTIONS', headers: { origin: 'http://localhost:5174', 'access-control-request-method': 'POST' } });
        assert.equal(preflightOk.headers.get('access-control-allow-origin'), 'http://localhost:5174');
        const preflightBad = await request('/activities', { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } });
        assert.equal(preflightBad.headers.get('access-control-allow-origin'), null);

        // 同源（Origin 主机与 Host 一致，即 Nginx 反代的生产场景）与无 Origin：放行
        assert.equal((await request('/login', { method: 'POST', body: login, headers: { origin: baseUrl } })).status, 200);
        assert.equal((await request('/login', { method: 'POST', body: login })).status, 200);

        // 跨站读请求不拦截，但拿不到 CORS 头，浏览器无法读取响应
        const crossRead = await request('/auth/status', { headers: { origin: 'https://evil.example' } });
        assert.equal(crossRead.status, 200);
        assert.equal(crossRead.headers.get('access-control-allow-origin'), null);
        assert.equal(crossRead.headers.get('x-powered-by'), null);

        // 不存在的用户与错误密码返回同样的结果
        const noUser = await request('/login', { method: 'POST', body: { username: 'nobody', password: 'password123' } });
        const badPass = await request('/login', { method: 'POST', body: { username: 'alice', password: 'wrong-pass' } });
        assert.equal(noUser.status, 401);
        assert.equal(badPass.status, 401);
        assert.deepEqual(await noUser.json(), await badPass.json());
    } finally {
        await new Promise(resolve => server.close(resolve));
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
