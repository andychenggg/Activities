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

test('stock cost APIs enforce membership, ownership, ledger order and branch conservation', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-stock-cost-'));
    const dbPath = path.join(tempDir, 'stock-cost.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    const insertUser = db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    const password = bcrypt.hashSync('password123', 4);
    const memberId = Number(insertUser.run('member', password, 'Member').lastInsertRowid);
    const standardId = Number(insertUser.run('standard', password, 'Standard').lastInsertRowid);
    insertUser.run('other', password, 'Other');
    db.prepare(`
        INSERT INTO user_memberships (user_id, kind, started_at)
        VALUES (?, 'lifetime', CURRENT_TIMESTAMP)
    `).run(memberId);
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

    const request = async (url, { method = 'GET', body, cookie } = {}) => {
        const response = await fetch(`${baseUrl}${url}`, {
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

    const login = async username => {
        const result = await request('/login', { method: 'POST', body: { username, password: 'password123' } });
        return cookieFrom(result.response);
    };

    try {
        const memberCookie = await login('member');
        const standardCookie = await login('standard');
        const otherCookie = await login('other');
        const firstTradeAt = '2026-01-01T09:30:00.000Z';

        const standardList = await request('/stock-cost/books', { cookie: standardCookie });
        assert.equal(standardList.response.status, 200);
        assert.equal(standardList.data.read_only, true);
        const standardWrite = await request('/stock-cost/books', {
            method: 'POST', cookie: standardCookie,
            body: { market: 'US', symbol: 'AAPL', name: 'Apple', currency: 'USD' },
        });
        assert.equal(standardWrite.response.status, 403);
        assert.equal(standardWrite.data.code, 'membership_required');
        assert.equal(standardWrite.data.feature, 'stock_position_cost');

        const createdBook = await request('/stock-cost/books', {
            method: 'POST', cookie: memberCookie,
            body: { market: 'US', symbol: 'aapl', name: 'Apple', currency: 'USD' },
        });
        assert.equal(createdBook.response.status, 201);
        assert.equal(createdBook.data.symbol, 'AAPL');
        const bookId = createdBook.data.id;
        const duplicateBook = await request('/stock-cost/books', {
            method: 'POST', cookie: memberCookie,
            body: { market: 'US', symbol: 'AAPL', name: 'Duplicate', currency: 'USD' },
        });
        assert.equal(duplicateBook.response.status, 409);

        const unnamedBook = await request('/stock-cost/books', {
            method: 'POST', cookie: memberCookie,
            body: { market: 'US', symbol: 'TSLA', currency: 'USD' },
        });
        assert.equal(unnamedBook.response.status, 201);
        assert.equal(unnamedBook.data.name, 'TSLA');

        const otherRead = await request(`/stock-cost/books/${bookId}`, { cookie: otherCookie });
        assert.equal(otherRead.response.status, 404);

        const firstPosition = await request(`/stock-cost/books/${bookId}/positions`, {
            method: 'POST', cookie: memberCookie,
            body: { name: '核心仓', quantity: '100', firstBuyPrice: '10', tradedAt: firstTradeAt, note: '首次买入' },
        });
        assert.equal(firstPosition.response.status, 201);
        assert.equal(firstPosition.data.state, 'held');
        assert.equal(firstPosition.data.diluted_cost, '10');
        const firstPositionId = firstPosition.data.id;

        const unnamedPosition = await request(`/stock-cost/books/${bookId}/positions`, {
            method: 'POST', cookie: memberCookie,
            body: { quantity: '25', firstBuyPrice: '8', tradedAt: firstTradeAt },
        });
        assert.equal(unnamedPosition.response.status, 201);
        assert.equal(unnamedPosition.data.name, '仓位 2');

        const wrongSide = await request(`/stock-cost/positions/${firstPositionId}/trades`, {
            method: 'POST', cookie: memberCookie,
            body: { side: 'buy', price: '9', tradedAt: '2026-01-02T09:30:00.000Z' },
        });
        assert.equal(wrongSide.response.status, 409);

        const sold = await request(`/stock-cost/positions/${firstPositionId}/trades`, {
            method: 'POST', cookie: memberCookie,
            body: { side: 'sell', price: '12', tradedAt: '2026-01-02T09:30:00.000Z' },
        });
        assert.equal(sold.data.state, 'not_bought');
        assert.equal(sold.data.net_cost, '-200');
        const boughtBack = await request(`/stock-cost/positions/${firstPositionId}/trades`, {
            method: 'POST', cookie: memberCookie,
            body: { side: 'buy', price: '11', tradedAt: '2026-01-03T09:30:00.000Z' },
        });
        assert.equal(boughtBack.data.diluted_cost, '9');

        const editedFirstTrade = await request(`/stock-cost/positions/${firstPositionId}/trades/${boughtBack.data.trades[0].id}`, {
            method: 'PATCH', cookie: memberCookie, body: { price: '9' },
        });
        assert.equal(editedFirstTrade.data.profit_rate_basis, '900');
        assert.equal(editedFirstTrade.data.diluted_cost, '8');

        const deletedLatest = await request(`/stock-cost/positions/${firstPositionId}/trades/${boughtBack.data.trades.at(-1).id}`, {
            method: 'DELETE', cookie: memberCookie,
        });
        assert.equal(deletedLatest.data.state, 'not_bought');
        const deleteInitial = await request(`/stock-cost/positions/${firstPositionId}/trades/${deletedLatest.data.trades[0].id}`, {
            method: 'DELETE', cookie: memberCookie,
        });
        assert.equal(deleteInitial.response.status, 409);
        await request(`/stock-cost/positions/${firstPositionId}/trades`, {
            method: 'POST', cookie: memberCookie,
            body: { side: 'buy', price: '11', tradedAt: '2026-01-03T09:30:00.000Z' },
        });

        const secondPosition = await request(`/stock-cost/books/${bookId}/positions`, {
            method: 'POST', cookie: memberCookie,
            body: { name: '机动仓', quantity: '50', firstBuyPrice: '20', tradedAt: firstTradeAt },
        });
        const secondPositionId = secondPosition.data.id;

        const firstSplit = await request(`/stock-cost/books/${bookId}/splits`, {
            method: 'POST', cookie: memberCookie,
            body: {
                sourcePositionId: firstPositionId,
                branches: [{ name: '分支甲', quantity: '30' }, { name: '分支乙', quantity: '70' }],
            },
        });
        assert.equal(firstSplit.response.status, 201);
        const firstSplitTargets = firstSplit.data.book.positions.filter(position => position.created_from_operation_id === firstSplit.data.operation_id);
        assert.deepEqual(firstSplitTargets.map(position => position.fixed_quantity), ['30', '70']);
        assert.equal(firstSplitTargets.reduce((sum, position) => sum + Number(position.net_cost), 0), 800);
        const undoneSplit = await request(`/stock-cost/books/${bookId}/operations/${firstSplit.data.operation_id}/undo`, {
            method: 'POST', cookie: memberCookie,
        });
        assert.equal(undoneSplit.response.status, 200);
        assert.equal(undoneSplit.data.positions.find(position => position.id === firstPositionId).status, 'active');

        const secondSplit = await request(`/stock-cost/books/${bookId}/splits`, {
            method: 'POST', cookie: memberCookie,
            body: {
                sourcePositionId: firstPositionId,
                branches: [{ name: '分支甲', quantity: '30' }, { name: '分支乙', quantity: '70' }],
            },
        });
        const splitTargets = secondSplit.data.book.positions.filter(position => position.created_from_operation_id === secondSplit.data.operation_id);
        const merged = await request(`/stock-cost/books/${bookId}/merges`, {
            method: 'POST', cookie: memberCookie,
            body: { name: '合并仓', sourcePositionIds: splitTargets.map(position => position.id) },
        });
        assert.equal(merged.response.status, 201);
        const mergedPosition = merged.data.book.positions.find(position => position.created_from_operation_id === merged.data.operation_id);
        assert.equal(mergedPosition.fixed_quantity, '100');
        assert.equal(mergedPosition.net_cost, '800');
        assert.equal(mergedPosition.profit_rate_basis, '900');

        const undoMerge = await request(`/stock-cost/books/${bookId}/operations/${merged.data.operation_id}/undo`, {
            method: 'POST', cookie: memberCookie,
        });
        assert.equal(undoMerge.response.status, 200);
        const restoredTarget = undoMerge.data.positions.find(position => position.id === splitTargets[0].id);
        const targetSell = await request(`/stock-cost/positions/${restoredTarget.id}/trades`, {
            method: 'POST', cookie: memberCookie,
            body: { side: 'sell', price: '13', tradedAt: '2026-01-04T09:30:00.000Z' },
        });
        assert.equal(targetSell.data.state, 'not_bought');
        const unsafeUndo = await request(`/stock-cost/books/${bookId}/operations/${secondSplit.data.operation_id}/undo`, {
            method: 'POST', cookie: memberCookie,
        });
        assert.equal(unsafeUndo.response.status, 409);

        const closed = await request(`/stock-cost/positions/${secondPositionId}/close`, {
            method: 'POST', cookie: memberCookie,
            body: { price: '25', tradedAt: '2026-01-05T09:30:00.000Z' },
        });
        assert.equal(closed.data.state, 'closed');
        assert.equal(closed.data.closed_profit, '250');
        assert.equal(closed.data.closed_profit_rate, '25');
        assert.equal(closed.data.trades.at(-1).entry_source, 'close');
        const reopened = await request(`/stock-cost/positions/${secondPositionId}/reopen`, {
            method: 'POST', cookie: memberCookie,
        });
        assert.equal(reopened.data.state, 'held');
        assert.equal(reopened.data.trades.length, 1);

        const secondBook = await request('/stock-cost/books', {
            method: 'POST', cookie: memberCookie,
            body: { market: 'HK', symbol: '00700', name: '腾讯', currency: 'HKD' },
        });
        const foreignPosition = await request(`/stock-cost/books/${secondBook.data.id}/positions`, {
            method: 'POST', cookie: memberCookie,
            body: { name: '港股仓', quantity: '10.5', firstBuyPrice: '500.123456', tradedAt: firstTradeAt },
        });
        const crossBookMerge = await request(`/stock-cost/books/${bookId}/merges`, {
            method: 'POST', cookie: memberCookie,
            body: { name: '非法合仓', sourcePositionIds: [secondPositionId, foreignPosition.data.id] },
        });
        assert.equal(crossBookMerge.response.status, 400);

        const archived = await request(`/stock-cost/books/${bookId}`, {
            method: 'PATCH', cookie: memberCookie, body: { status: 'archived' },
        });
        assert.equal(archived.data.status, 'archived');
        const archivedWrite = await request(`/stock-cost/books/${bookId}/positions`, {
            method: 'POST', cookie: memberCookie,
            body: { name: '不可写', quantity: '10', firstBuyPrice: '10', tradedAt: firstTradeAt },
        });
        assert.equal(archivedWrite.response.status, 409);
        await request(`/stock-cost/books/${bookId}`, {
            method: 'PATCH', cookie: memberCookie, body: { status: 'active' },
        });

        const runtimeDb = require('../db');
        runtimeDb.prepare(`
            UPDATE user_memberships SET kind = 'timed', expires_at = ?, revoked_at = NULL WHERE user_id = ?
        `).run('2026-01-01T00:00:00.000Z', memberId);
        const expiredRead = await request(`/stock-cost/books/${bookId}`, { cookie: memberCookie });
        assert.equal(expiredRead.response.status, 200);
        assert.equal(expiredRead.data.read_only, true);
        const expiredWrite = await request(`/stock-cost/books/${bookId}`, {
            method: 'PATCH', cookie: memberCookie, body: { name: '不能修改' },
        });
        assert.equal(expiredWrite.response.status, 403);
        assert.equal(expiredWrite.data.code, 'membership_required');

        const standardRuntime = runtimeDb.prepare(`SELECT COUNT(*) AS count FROM stock_cost_books WHERE owner_id = ?`).get(standardId);
        assert.equal(standardRuntime.count, 0);
        assert.equal(runtimeDb.pragma('foreign_key_check').length, 0);
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
