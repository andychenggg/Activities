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

test('accounting person and expense writes enforce activity ownership', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-accounting-'));
    const dbPath = path.join(tempDir, 'accounting.db');
    const setupDb = new Database(dbPath);
    setupDb.pragma('foreign_keys = ON');
    setupDb.transaction(() => initializeFreshDatabase(setupDb))();
    const insertUser = setupDb.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    insertUser.run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    insertUser.run('bob', bcrypt.hashSync('password123', 4), 'Bob');
    setupDb.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    delete require.cache[require.resolve('../db')];
    delete require.cache[require.resolve('../app')];
    const app = require('../app');
    const db = require('../db');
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
    const snapshot = () => ({
        persons: db.prepare(`SELECT id, activity_id, name, weight FROM persons ORDER BY id`).all(),
        expenses: db.prepare(`SELECT id, activity_id, person_id, amount, note FROM expenses ORDER BY id`).all(),
    });

    try {
        const alice = cookieFrom((await request('/login', { method: 'POST', body: { username: 'alice', password: 'password123' } })).response);
        const bob = cookieFrom((await request('/login', { method: 'POST', body: { username: 'bob', password: 'password123' } })).response);

        const aliceActivity = (await request('/activities', { method: 'POST', cookie: alice, body: { name: 'Alice 聚餐' } })).data.id;
        const bobActivity = (await request('/activities', { method: 'POST', cookie: bob, body: { name: 'Bob 出游' } })).data.id;

        // 成功路径：本人增改人员和支出
        const addedPerson = await request(`/activities/${aliceActivity}/persons`, { method: 'POST', cookie: alice, body: { name: '阿明', weight: 2 } });
        assert.equal(addedPerson.response.status, 200);
        const alicePerson = addedPerson.data.id;
        const secondPerson = (await request(`/activities/${aliceActivity}/persons`, { method: 'POST', cookie: alice, body: { name: '阿珍' } })).data.id;
        const bobPerson = (await request(`/activities/${bobActivity}/persons`, { method: 'POST', cookie: bob, body: { name: '阿强' } })).data.id;

        assert.equal((await request(`/persons/${alicePerson}`, { method: 'PUT', cookie: alice, body: { name: '阿明明', weight: 1.5 } })).response.status, 200);

        const addedExpense = await request(`/activities/${aliceActivity}/expenses`, { method: 'POST', cookie: alice, body: { person_id: alicePerson, amount: 88.5, note: '晚饭' } });
        assert.equal(addedExpense.response.status, 200);
        const aliceExpense = addedExpense.data.id;
        assert.equal((await request(`/expenses/${aliceExpense}`, { method: 'PUT', cookie: alice, body: { person_id: secondPerson, amount: 90, note: '晚饭' } })).response.status, 200);
        const bobExpense = (await request(`/activities/${bobActivity}/expenses`, { method: 'POST', cookie: bob, body: { person_id: bobPerson, amount: 20 } })).data.id;

        const before = snapshot();
        assert.deepEqual(before.persons.find(p => p.id === alicePerson), { id: alicePerson, activity_id: aliceActivity, name: '阿明明', weight: 1.5 });
        assert.deepEqual(before.persons.find(p => p.id === secondPerson).weight, 1);
        assert.equal(before.expenses.find(e => e.id === aliceExpense).person_id, secondPerson);

        // 越权：Bob 操作 Alice 的活动、人员、支出
        const denied = [
            [`/activities/${aliceActivity}/persons`, 'POST', { name: '入侵者' }, 403],
            [`/persons/${alicePerson}`, 'PUT', { name: '被改', weight: 1 }, 404],
            [`/persons/${alicePerson}`, 'DELETE', undefined, 404],
            [`/activities/${aliceActivity}/expenses`, 'POST', { person_id: alicePerson, amount: 1 }, 403],
            [`/expenses/${aliceExpense}`, 'PUT', { person_id: bobPerson, amount: 1 }, 404],
            [`/expenses/${aliceExpense}`, 'DELETE', undefined, 404],
        ];
        for (const [route, method, body, status] of denied) {
            const result = await request(route, { method, cookie: bob, body });
            assert.equal(result.response.status, status, `${method} ${route}`);
        }
        assert.deepEqual(snapshot(), before);

        // 跨活动引用：Bob 把 Alice 的人员挂到自己活动的支出上
        assert.equal((await request(`/activities/${bobActivity}/expenses`, { method: 'POST', cookie: bob, body: { person_id: alicePerson, amount: 5 } })).response.status, 400);
        assert.equal((await request(`/expenses/${bobExpense}`, { method: 'PUT', cookie: bob, body: { person_id: alicePerson, amount: 5 } })).response.status, 400);
        assert.deepEqual(snapshot(), before);

        // 参数校验
        const invalid = [
            [`/activities/${aliceActivity}/persons`, 'POST', { name: '  ' }],
            [`/activities/${aliceActivity}/persons`, 'POST', { name: '阿丽', weight: 0 }],
            [`/persons/${alicePerson}`, 'PUT', { name: '阿明' }],
            [`/persons/${alicePerson}`, 'PUT', { name: '阿明', weight: -1 }],
            [`/activities/${aliceActivity}/expenses`, 'POST', { person_id: alicePerson, amount: -3 }],
            [`/activities/${aliceActivity}/expenses`, 'POST', { person_id: alicePerson, amount: 'abc' }],
            [`/activities/${aliceActivity}/expenses`, 'POST', { amount: 3 }],
        ];
        for (const [route, method, body] of invalid) {
            const result = await request(route, { method, cookie: alice, body });
            assert.equal(result.response.status, 400, `${method} ${route} ${JSON.stringify(body)}`);
        }
        assert.deepEqual(snapshot(), before);

        // 未登录
        assert.equal((await request(`/expenses/${aliceExpense}`, { method: 'DELETE' })).response.status, 401);

        // 本人删除成功
        assert.equal((await request(`/expenses/${aliceExpense}`, { method: 'DELETE', cookie: alice })).response.status, 200);
        assert.equal((await request(`/persons/${alicePerson}`, { method: 'DELETE', cookie: alice })).response.status, 200);
        const after = snapshot();
        assert.equal(after.expenses.some(e => e.id === aliceExpense), false);
        assert.equal(after.persons.some(p => p.id === alicePerson), false);
        assert.equal(after.expenses.some(e => e.id === bobExpense), true);
    } finally {
        await new Promise(resolve => server.close(resolve));
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
