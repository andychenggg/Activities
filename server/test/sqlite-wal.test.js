const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');

const { checkpointDatabase, snapshotDatabase } = require('../scripts/migrate-db');
const { createSlowRequestLogger, resolveThreshold } = require('../request-timing');

function makeTempDir(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-wal-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

// 打开一个 WAL 写入方，写入的数据只在 -wal 里（关闭自动 checkpoint）
function openWalWriter(dbPath, rows = 50) {
    const writer = new Database(dbPath);
    writer.pragma('journal_mode = WAL');
    writer.pragma('wal_autocheckpoint = 0');
    writer.exec('CREATE TABLE items (id INTEGER PRIMARY KEY, label TEXT)');
    const insert = writer.prepare('INSERT INTO items (label) VALUES (?)');
    for (let i = 0; i < rows; i += 1) insert.run(`item-${i}`);
    return writer;
}

function countItems(dbPath) {
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
        return db.prepare('SELECT COUNT(*) AS c FROM items').get().c;
    } finally {
        db.close();
    }
}

test('db.js 启用 WAL、busy_timeout 和 synchronous=NORMAL', (t) => {
    const dir = makeTempDir(t);
    process.env.DB_PATH = path.join(dir, 'app.db');
    process.env.USERS_SEED_PATH = path.join(dir, 'missing-seed.json');
    const db = require('../db');
    t.after(() => db.close());

    assert.equal(db.pragma('journal_mode', { simple: true }), 'wal');
    assert.equal(db.pragma('busy_timeout', { simple: true }), 5000);
    assert.equal(db.pragma('synchronous', { simple: true }), 1);
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
});

test('只复制 .db 会丢失 WAL 中的数据（说明为什么需要快照）', (t) => {
    const dir = makeTempDir(t);
    const source = path.join(dir, 'source.db');
    const writer = openWalWriter(source);
    t.after(() => writer.close());
    assert.ok(fs.statSync(`${source}-wal`).size > 0);

    const naive = path.join(dir, 'naive.db');
    fs.copyFileSync(source, naive);
    const db = new Database(naive, { readonly: true });
    t.after(() => db.close());
    assert.throws(() => db.prepare('SELECT COUNT(*) FROM items').get(), /no such table/);
});

test('snapshotDatabase 在写入方存活时通过 backup API 拿到完整数据', async (t) => {
    const dir = makeTempDir(t);
    const source = path.join(dir, 'source.db');
    const writer = openWalWriter(source, 40);
    t.after(() => writer.close());

    const target = path.join(dir, 'snapshot.db');
    const method = await snapshotDatabase(source, target);
    assert.equal(method, 'backup');
    // 快照是单个自包含文件（先检查：随后的只读打开会创建空的 -wal/-shm）
    assert.equal(fs.existsSync(`${target}-wal`), false);
    assert.equal(fs.existsSync(`${target}-shm`), false);
    assert.equal(countItems(target), 40);
});

test('snapshotDatabase 能从被强杀后残留的 .db + -wal 恢复完整数据', async (t) => {
    const dir = makeTempDir(t);
    const source = path.join(dir, 'source.db');
    const writer = openWalWriter(source, 30);
    t.after(() => writer.close());

    // 模拟写入方被 SIGKILL：只留下 .db 和 -wal，没有 -shm
    const crashedDir = path.join(dir, 'crashed');
    fs.mkdirSync(crashedDir);
    const crashed = path.join(crashedDir, 'source.db');
    fs.copyFileSync(source, crashed);
    fs.copyFileSync(`${source}-wal`, `${crashed}-wal`);

    const target = path.join(dir, 'snapshot.db');
    await snapshotDatabase(crashed, target);
    assert.equal(countItems(target), 30);
});

test('snapshotDatabase 对没有 WAL 文件的库直接复制', async (t) => {
    const dir = makeTempDir(t);
    const source = path.join(dir, 'source.db');
    openWalWriter(source, 5).close();
    assert.equal(fs.existsSync(`${source}-wal`), false);

    const target = path.join(dir, 'snapshot.db');
    assert.equal(await snapshotDatabase(source, target), 'copy');
    assert.equal(countItems(target), 5);
});

test('checkpointDatabase 合并 -wal 后只复制 .db 也是完整数据', (t) => {
    const dir = makeTempDir(t);
    const source = path.join(dir, 'source.db');
    const writer = openWalWriter(source, 25);
    const crashed = path.join(dir, 'crashed.db');
    fs.copyFileSync(source, crashed);
    fs.copyFileSync(`${source}-wal`, `${crashed}-wal`);
    writer.close();

    const result = checkpointDatabase(crashed);
    assert.equal(result.busy, 0);
    assert.equal(fs.existsSync(`${crashed}-wal`), false);

    const copy = path.join(dir, 'copy.db');
    fs.copyFileSync(crashed, copy);
    assert.equal(countItems(copy), 25);
});

function fakeRequest({ method = 'GET', baseUrl = '', routePath } = {}) {
    return { method, baseUrl, route: routePath ? { path: routePath } : undefined };
}

function runLogger(logger, req, { statusCode = 200 } = {}) {
    const res = new EventEmitter();
    res.statusCode = statusCode;
    let nextCalled = false;
    logger(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    res.emit('finish');
}

test('慢请求日志只记录路由模板，不记录含令牌的原始 URL', () => {
    const lines = [];
    let clock = 0n;
    const logger = createSlowRequestLogger({
        thresholdMs: 500,
        log: line => lines.push(JSON.parse(line)),
        now: () => clock,
    });

    const req = fakeRequest({ method: 'POST', baseUrl: '', routePath: '/api/public/invite/:token/commands' });
    req.originalUrl = '/api/public/invite/secret-token-123/commands';
    const res = new EventEmitter();
    res.statusCode = 409;
    logger(req, res, () => {});
    clock = 750_000_000n;
    res.emit('finish');

    assert.deepEqual(lines, [{
        type: 'slow_request',
        method: 'POST',
        route: '/api/public/invite/:token/commands',
        status: 409,
        durationMs: 750,
    }]);
    assert.ok(!JSON.stringify(lines).includes('secret-token-123'));
});

test('低于阈值的请求不记录，未匹配路由记为 (unmatched)', () => {
    const lines = [];
    let clock = 0n;
    const logger = createSlowRequestLogger({ thresholdMs: 500, log: line => lines.push(JSON.parse(line)), now: () => clock });

    runLogger(logger, fakeRequest({ routePath: '/fast' }));
    assert.equal(lines.length, 0);

    const res = new EventEmitter();
    res.statusCode = 404;
    logger(fakeRequest(), res, () => {});
    clock = 600_000_000n;
    res.emit('finish');
    assert.equal(lines[0].route, '(unmatched)');
});

test('慢请求阈值解析：非法值回退默认 500', () => {
    assert.equal(resolveThreshold(undefined), 500);
    assert.equal(resolveThreshold(''), 500);
    assert.equal(resolveThreshold('abc'), 500);
    assert.equal(resolveThreshold('-1'), 500);
    assert.equal(resolveThreshold('200'), 200);
    assert.equal(resolveThreshold('0'), 0);
});
