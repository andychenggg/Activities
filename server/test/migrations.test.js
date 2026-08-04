const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const { getCurrentVersion, getTableCounts, initializeFreshDatabase, runPendingMigrations, tableExists } = require('../migrations');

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

    assert.equal(applied.length, 12);
    assert.equal(getCurrentVersion(db), 12);
    assert.deepEqual(after, before);
    assert.equal(db.prepare(`SELECT nickname FROM users WHERE id = 1`).get().nickname, 'alice');
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);
    assert.equal(runPendingMigrations(db).length, 0);

    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test('v8 database migrates chase score tables through v12', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-v8-'));
    const dbPath = path.join(tempDir, 'v8.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    initializeFreshDatabase(db);
    db.exec(`
        DROP TABLE chase_score_event_results;
        DROP TABLE chase_score_events;
        DROP TABLE chase_score_players;
        DROP TABLE chase_score_games;
        DELETE FROM schema_migrations;
        INSERT INTO schema_migrations (version, name) VALUES (8, 'chinese_eight_ball_scoring');
    `);

    assert.equal(getCurrentVersion(db), 8);
    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [9, 10, 11, 12]);
    assert.equal(getCurrentVersion(db), 12);
    ['chase_score_games', 'chase_score_players', 'chase_score_events', 'chase_score_event_results']
        .forEach(table => assert.equal(tableExists(db, table), true));
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);

    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test('v9 database migrates Chinese eight-ball events for manual score adjustments', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-v9-eight-ball-'));
    const dbPath = path.join(tempDir, 'v9.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    initializeFreshDatabase(db);
    db.exec(`
        DROP TABLE chinese_eight_ball_score_events;
        CREATE TABLE chinese_eight_ball_score_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            game_id INTEGER NOT NULL,
            side_index INTEGER NOT NULL CHECK (side_index IN (0, 1)),
            score_type TEXT NOT NULL CHECK (score_type IN ('normal', 'break_and_run', 'come_from_behind')),
            score_delta INTEGER NOT NULL CHECK (score_delta > 0),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(game_id) REFERENCES chinese_eight_ball_games(id) ON DELETE CASCADE
        );
        DELETE FROM schema_migrations;
        INSERT INTO schema_migrations (version, name) VALUES (9, 'chase_score_scoring');
        INSERT INTO users (id, username, password, role) VALUES (1, 'alice', 'hash', 'user');
        INSERT INTO chinese_eight_ball_games (
            id, owner_id, name, player_one_name, player_two_name, normal_score,
            break_and_run_score, come_from_behind_score, end_mode, race_target
        ) VALUES (1, 1, '旧八球', '甲', '乙', 1, 1, 1, 'none', NULL);
        INSERT INTO chinese_eight_ball_score_events (id, game_id, side_index, score_type, score_delta)
        VALUES (1, 1, 0, 'normal', 1);
    `);

    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [10, 11, 12]);
    assert.equal(getCurrentVersion(db), 12);
    assert.deepEqual(db.prepare(`SELECT score_type, score_delta, adjustment_data FROM chinese_eight_ball_score_events WHERE id = 1`).get(), {
        score_type: 'normal', score_delta: 1, adjustment_data: null,
    });
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);

    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test('v10 database adds the chase manual adjustment marker and billiards lifecycle fields', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-v10-'));
    const dbPath = path.join(tempDir, 'v10.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    initializeFreshDatabase(db);
    db.exec(`
        DROP TABLE chase_score_event_results;
        DROP TABLE chase_score_events;
        CREATE TABLE chase_score_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            game_id INTEGER NOT NULL,
            actor_player_id INTEGER NOT NULL,
            score_type TEXT NOT NULL CHECK (score_type IN ('normal_win', 'small_gold', 'big_gold', 'golden_nine', 'foul')),
            score_mode TEXT NOT NULL CHECK (score_mode IN ('individual', 'zero_sum')),
            base_score INTEGER NOT NULL CHECK (base_score > 0),
            multiplier INTEGER NOT NULL CHECK (multiplier > 0),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(game_id) REFERENCES chase_score_games(id) ON DELETE CASCADE,
            FOREIGN KEY(actor_player_id) REFERENCES chase_score_players(id) ON DELETE CASCADE
        );
        CREATE TABLE chase_score_event_results (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_id INTEGER NOT NULL,
            player_id INTEGER NOT NULL,
            score_delta INTEGER NOT NULL CHECK (score_delta <> 0),
            FOREIGN KEY(event_id) REFERENCES chase_score_events(id) ON DELETE CASCADE,
            FOREIGN KEY(player_id) REFERENCES chase_score_players(id) ON DELETE CASCADE,
            UNIQUE(event_id, player_id)
        );
        DELETE FROM schema_migrations;
        INSERT INTO schema_migrations (version, name) VALUES (10, 'chinese_eight_ball_manual_score_adjustments');
    `);

    assert.equal(getCurrentVersion(db), 10);
    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [11, 12]);
    assert.equal(getCurrentVersion(db), 12);
    assert.equal(db.prepare(`PRAGMA table_info(chase_score_events)`).all().some(column => column.name === 'is_manual'), true);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);

    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test('v11 database adds persistent billiards timers and chase completion state', () => {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO schema_migrations (version, name) VALUES (11, 'chase_score_manual_adjustments');
        CREATE TABLE chinese_eight_ball_games (id INTEGER PRIMARY KEY);
        CREATE TABLE chase_score_games (id INTEGER PRIMARY KEY);
        INSERT INTO chinese_eight_ball_games (id) VALUES (1);
        INSERT INTO chase_score_games (id) VALUES (1);
    `);

    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [12]);
    assert.equal(getCurrentVersion(db), 12);
    assert.deepEqual(db.prepare(`
        SELECT timer_elapsed_ms, timer_started_at_ms FROM chinese_eight_ball_games WHERE id = 1
    `).get(), { timer_elapsed_ms: 0, timer_started_at_ms: null });
    assert.deepEqual(db.prepare(`
        SELECT status, timer_elapsed_ms, timer_started_at_ms, completed_at FROM chase_score_games WHERE id = 1
    `).get(), { status: 'active', timer_elapsed_ms: 0, timer_started_at_ms: null, completed_at: null });
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    db.close();
});
