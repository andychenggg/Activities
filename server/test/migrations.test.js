const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const { getCurrentVersion, getTableCounts, runPendingMigrations } = require('../migrations');

test('legacy database migrates without losing rows and migration is idempotent', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-legacy-'));
    const dbPath = path.join(tempDir, 'legacy.db');
    const db = new Database(dbPath);
    db.exec(`
        CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL);
        CREATE TABLE activities (id INTEGER PRIMARY KEY, name TEXT NOT NULL, owner_id INTEGER NOT NULL);
        CREATE TABLE persons (id INTEGER PRIMARY KEY, activity_id INTEGER NOT NULL, name TEXT NOT NULL, weight REAL);
        CREATE TABLE expenses (id INTEGER PRIMARY KEY, activity_id INTEGER NOT NULL, person_id INTEGER NOT NULL, amount REAL NOT NULL);
        CREATE TABLE configs (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, name TEXT NOT NULL);
        CREATE TABLE config_persons (id INTEGER PRIMARY KEY, config_id INTEGER NOT NULL, name TEXT NOT NULL, weight REAL);
        CREATE TABLE share_links (id INTEGER PRIMARY KEY, activity_id INTEGER NOT NULL, token TEXT UNIQUE NOT NULL, expires_at TEXT NOT NULL);
        INSERT INTO users VALUES (1, 'alice', 'hash', 'user');
        INSERT INTO activities VALUES (1, 'trip', 1);
        INSERT INTO persons VALUES (1, 1, 'Alice', 1);
        INSERT INTO expenses VALUES (1, 1, 1, 10);
        INSERT INTO configs VALUES (1, 1, 'default');
        INSERT INTO share_links VALUES (1, 1, 'token', '2099-01-01');
    `);

    const before = getTableCounts(db);
    const applied = runPendingMigrations(db);
    const after = getTableCounts(db);

    assert.equal(applied.length, 7);
    assert.equal(getCurrentVersion(db), 7);
    assert.deepEqual(after, before);
    assert.equal(db.prepare(`SELECT nickname FROM users WHERE id = 1`).get().nickname, 'alice');
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);
    assert.equal(runPendingMigrations(db).length, 0);

    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});
