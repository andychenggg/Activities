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

    assert.equal(applied.length, 23);
    assert.equal(getCurrentVersion(db), 23);
    assert.deepEqual(after, before);
    assert.equal(db.prepare(`SELECT nickname FROM users WHERE id = 1`).get().nickname, 'alice');
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);
    assert.equal(runPendingMigrations(db).length, 0);

    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test('v8 database migrates chase score tables through v15', () => {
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
    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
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

    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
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
    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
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

    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
    assert.deepEqual(db.prepare(`
        SELECT timer_elapsed_ms, timer_started_at_ms FROM chinese_eight_ball_games WHERE id = 1
    `).get(), { timer_elapsed_ms: 0, timer_started_at_ms: null });
    assert.deepEqual(db.prepare(`
        SELECT status, timer_elapsed_ms, timer_started_at_ms, completed_at FROM chase_score_games WHERE id = 1
    `).get(), { status: 'active', timer_elapsed_ms: 0, timer_started_at_ms: null, completed_at: null });
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    db.close();
});

test('v12 database adds membership identity and stock cost tables without changing existing users', () => {
    const db = new Database(':memory:');
    initializeFreshDatabase(db);
    db.exec(`
        DROP TABLE user_memberships;
        DELETE FROM schema_migrations;
        INSERT INTO schema_migrations (version, name) VALUES (12, 'billiards_match_timers_and_completion');
        INSERT INTO users (username, password, role, nickname) VALUES ('alice', 'hash', 'user', 'Alice');
    `);

    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
    assert.equal(tableExists(db, 'user_memberships'), true);
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM user_memberships`).get().count, 0);
    assert.equal(db.prepare(`SELECT nickname FROM users WHERE username = 'alice'`).get().nickname, 'Alice');
    assert.equal(runPendingMigrations(db).length, 0);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);
    db.close();
});

test('v13 database adds stock position cost tables without changing memberships', () => {
    const db = new Database(':memory:');
    initializeFreshDatabase(db);
    db.exec(`
        DROP TABLE stock_cost_lineage;
        DROP TABLE stock_cost_trades;
        DROP TABLE stock_cost_positions;
        DROP TABLE stock_cost_operations;
        DROP TABLE stock_cost_books;
        DELETE FROM schema_migrations;
        INSERT INTO schema_migrations (version, name) VALUES (13, 'user_membership_identity');
        INSERT INTO users (id, username, password, role, nickname) VALUES (1, 'alice', 'hash', 'user', 'Alice');
        INSERT INTO user_memberships (user_id, kind, started_at, updated_by_user_id)
        VALUES (1, 'lifetime', CURRENT_TIMESTAMP, NULL);
    `);

    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
    ['stock_cost_books', 'stock_cost_positions', 'stock_cost_trades', 'stock_cost_operations', 'stock_cost_lineage']
        .forEach(table => assert.equal(tableExists(db, table), true));
    assert.equal(db.prepare(`SELECT kind FROM user_memberships WHERE user_id = 1`).get().kind, 'lifetime');
    assert.equal(runPendingMigrations(db).length, 0);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);
    db.close();
});

test('v14 database adds disabled dou dizhu extra doubles without changing existing rounds', () => {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO schema_migrations (version, name) VALUES (14, 'stock_position_cost_analysis');
        CREATE TABLE dou_dizhu_games (
            id INTEGER PRIMARY KEY,
            score_mode TEXT NOT NULL
        );
        CREATE TABLE dou_dizhu_round_bombs (
            id INTEGER PRIMARY KEY,
            round_id INTEGER NOT NULL,
            player_id INTEGER NOT NULL,
            bomb_count INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE dou_dizhu_players (id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL);
        INSERT INTO dou_dizhu_games (id, score_mode) VALUES (1, 'zero_sum');
        INSERT INTO dou_dizhu_round_bombs (id, round_id, player_id, bomb_count) VALUES (1, 1, 1, 2);
    `);

    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [15, 16, 17, 18, 19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
    assert.deepEqual(db.prepare(`SELECT extra_multiplier_enabled FROM dou_dizhu_games WHERE id = 1`).get(), {
        extra_multiplier_enabled: 0,
    });
    assert.deepEqual(db.prepare(`SELECT bomb_count, extra_double_count FROM dou_dizhu_round_bombs WHERE id = 1`).get(), {
        bomb_count: 2, extra_double_count: 0,
    });
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    db.close();
});

test('v15 database adds offline-default texas holdem online columns and tables without changing existing games', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.exec(`
        CREATE TABLE schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO schema_migrations (version, name) VALUES (15, 'dou_dizhu_individual_extra_doubles');
        CREATE TABLE texas_holdem_games (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            owner_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            seat_count INTEGER NOT NULL,
            initial_stack INTEGER NOT NULL,
            small_blind INTEGER NOT NULL,
            big_blind INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'waiting',
            revision INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE texas_holdem_participants (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            game_id INTEGER NOT NULL,
            name TEXT NOT NULL
        );
        CREATE TABLE texas_holdem_seats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            game_id INTEGER NOT NULL,
            seat_index INTEGER NOT NULL
        );
        CREATE TABLE texas_holdem_hands (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            game_id INTEGER NOT NULL
        );
        INSERT INTO texas_holdem_games (id, owner_id, name, seat_count, initial_stack, small_blind, big_blind, status, revision)
        VALUES (1, 1, '老牌桌', 6, 1000, 5, 10, 'active', 42);
        INSERT INTO texas_holdem_participants (id, game_id, name) VALUES (1, 1, 'Alice');
        INSERT INTO texas_holdem_seats (id, game_id, seat_index) VALUES (1, 1, 0);
        INSERT INTO texas_holdem_hands (id, game_id) VALUES (1, 1);
    `);

    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [16, 17, 18, 19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
    assert.deepEqual(db.prepare(`SELECT play_mode, action_timeout_seconds, guest_can_sit, online_next_hand_at, online_paused_at, revision FROM texas_holdem_games WHERE id = 1`).get(), {
        play_mode: 'offline', action_timeout_seconds: 30, guest_can_sit: 1, online_next_hand_at: null, online_paused_at: null, revision: 42,
    });
    assert.deepEqual(db.prepare(`SELECT is_bot, bot_level FROM texas_holdem_participants WHERE id = 1`).get(), { is_bot: 0, bot_level: null });
    assert.deepEqual(db.prepare(`SELECT timeout_streak, rebuy_requested_at FROM texas_holdem_seats WHERE id = 1`).get(), { timeout_streak: 0, rebuy_requested_at: null });
    db.prepare(`INSERT INTO texas_holdem_rebuy_approvals (seat_id, voter_participant_id) VALUES (1, 1)`).run();
    assert.throws(() => db.prepare(`INSERT INTO texas_holdem_rebuy_approvals (seat_id, voter_participant_id) VALUES (1, 1)`).run(), /UNIQUE/);
    assert.throws(() => db.prepare(`UPDATE texas_holdem_games SET play_mode = 'casino' WHERE id = 1`).run(), /CHECK/);
    assert.throws(() => db.prepare(`UPDATE texas_holdem_games SET action_timeout_seconds = 5 WHERE id = 1`).run(), /CHECK/);
    // v20：旧牌局默认标准玩法，玩法只能是 holdem / short_deck
    assert.equal(db.prepare(`SELECT game_variant FROM texas_holdem_games WHERE id = 1`).get().game_variant, 'holdem');
    assert.throws(() => db.prepare(`UPDATE texas_holdem_games SET game_variant = 'omaha' WHERE id = 1`).run(), /CHECK/);
    db.prepare(`INSERT INTO texas_holdem_online_hands (hand_id, state_json, current_seat_id) VALUES (1, '{}', 1)`).run();
    db.prepare(`INSERT INTO texas_holdem_actions (game_id, hand_id, seq, street, seat_id, participant_id, action, amount, to_amount) VALUES (1, 1, 1, 'preflop', 1, 1, 'call', 10, 10)`).run();
    assert.throws(() => db.prepare(`INSERT INTO texas_holdem_actions (game_id, hand_id, seq, street, action) VALUES (1, 1, 1, 'preflop', 'check')`).run(), /UNIQUE/);
    db.prepare(`DELETE FROM texas_holdem_hands WHERE id = 1`).run();
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM texas_holdem_online_hands`).get().count, 0);
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM texas_holdem_actions`).get().count, 0);
    assert.equal(runPendingMigrations(db).length, 0);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    db.close();
});

test('v17 database adds offline-default big two online columns and tables without changing existing games', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-v17-big-two-'));
    const db = new Database(path.join(tempDir, 'v17.db'));
    db.pragma('foreign_keys = ON');
    initializeFreshDatabase(db);
    // 退回 v17 形态：去掉 v18 新增的表和列（SQLite 3.35+ 支持 DROP COLUMN）
    db.exec(`
        DROP TABLE big_two_online_hands;
        DROP TABLE big_two_online_invites;
        DROP INDEX idx_big_two_players_user;
        ALTER TABLE big_two_games DROP COLUMN play_mode;
        ALTER TABLE big_two_games DROP COLUMN revision;
        ALTER TABLE big_two_games DROP COLUMN online_turn_seconds;
        ALTER TABLE big_two_games DROP COLUMN online_allow_guests;
        ALTER TABLE big_two_games DROP COLUMN online_status;
        ALTER TABLE big_two_games DROP COLUMN online_paused_at_ms;
        ALTER TABLE big_two_games DROP COLUMN online_paused_by;
        ALTER TABLE big_two_players DROP COLUMN user_id;
        ALTER TABLE big_two_players DROP COLUMN participant_token_hash;
        ALTER TABLE big_two_players DROP COLUMN is_bot;
        ALTER TABLE big_two_players DROP COLUMN bot_level;
        ALTER TABLE big_two_players DROP COLUMN auto_play;
        ALTER TABLE big_two_players DROP COLUMN ready;
        ALTER TABLE big_two_players DROP COLUMN last_seen_ms;
        DELETE FROM schema_migrations;
        INSERT INTO schema_migrations (version, name) VALUES (17, 'dou_dizhu_online_play');
        INSERT INTO users (id, username, password, role, nickname) VALUES (1, 'alice', 'hash', 'user', 'Alice');
        INSERT INTO big_two_games (id, owner_id, name, player_count, score_mode, rules_json) VALUES (1, 1, '老锄大D', 4, 'rules', '{}');
        INSERT INTO big_two_players (id, game_id, seat_index, name) VALUES (1, 1, 0, 'A'), (2, 1, 1, 'B');
        INSERT INTO big_two_rounds (id, game_id, round_number) VALUES (1, 1, 1);
        INSERT INTO big_two_round_results (round_id, player_id, remaining_cards, caught_twos) VALUES (1, 1, 0, 0), (1, 2, 9, 1);
    `);
    const before = getTableCounts(db);

    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [18, 19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
    const after = getTableCounts(db);
    Object.keys(before).forEach(table => assert.equal(after[table], before[table], table));
    assert.deepEqual(db.prepare(`SELECT play_mode, revision, online_turn_seconds, online_allow_guests, online_status, online_paused_at_ms, online_paused_by FROM big_two_games WHERE id = 1`).get(), {
        play_mode: 'offline', revision: 0, online_turn_seconds: null, online_allow_guests: 1, online_status: null, online_paused_at_ms: null, online_paused_by: null,
    });
    assert.deepEqual(db.prepare(`SELECT user_id, is_bot, bot_level, auto_play, ready FROM big_two_players WHERE id = 1`).get(), {
        user_id: null, is_bot: 0, bot_level: null, auto_play: 0, ready: 0,
    });
    assert.throws(() => db.prepare(`UPDATE big_two_games SET play_mode = 'casino' WHERE id = 1`).run(), /CHECK/);
    assert.throws(() => db.prepare(`UPDATE big_two_games SET online_turn_seconds = 20 WHERE id = 1`).run(), /CHECK/);
    assert.throws(() => db.prepare(`UPDATE big_two_players SET bot_level = 'god' WHERE id = 1`).run(), /CHECK/);
    db.prepare(`INSERT INTO big_two_online_invites (game_id, token_hash) VALUES (1, 'h1')`).run();
    assert.throws(() => db.prepare(`INSERT INTO big_two_online_invites (game_id, token_hash) VALUES (1, 'h1')`).run(), /UNIQUE/);
    db.prepare(`INSERT INTO big_two_online_hands (game_id, hand_number, status, current_seat, turn_started_ms, state_json, round_id) VALUES (1, 1, 'finished', NULL, 0, '{}', 1)`).run();
    assert.throws(() => db.prepare(`INSERT INTO big_two_online_hands (game_id, hand_number, status, turn_started_ms, state_json) VALUES (1, 2, 'bidding', 0, '{}')`).run(), /CHECK/);
    db.prepare(`DELETE FROM big_two_rounds WHERE id = 1`).run();
    assert.equal(db.prepare(`SELECT round_id FROM big_two_online_hands WHERE game_id = 1`).get().round_id, null);
    db.prepare(`DELETE FROM big_two_games WHERE id = 1`).run();
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM big_two_online_hands`).get().count, 0);
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM big_two_online_invites`).get().count, 0);
    assert.equal(runPendingMigrations(db).length, 0);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test('v15 database adds offline-default online dou dizhu columns and tables', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.exec(`
        CREATE TABLE schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO schema_migrations (version, name) VALUES (15, 'dou_dizhu_individual_extra_doubles');
        CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL);
        CREATE TABLE dou_dizhu_games (id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active');
        CREATE TABLE dou_dizhu_players (id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL, seat_index INTEGER NOT NULL, name TEXT NOT NULL, initial_score INTEGER NOT NULL);
        CREATE TABLE dou_dizhu_rounds (id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL);
        INSERT INTO users VALUES (1, 'alice');
        INSERT INTO dou_dizhu_games (id, owner_id, name) VALUES (1, 1, '旧牌局');
        INSERT INTO dou_dizhu_players VALUES (1, 1, 0, '甲', 5);
    `);
    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [16, 17, 18, 19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
    assert.deepEqual(db.prepare(`SELECT play_mode, revision, online_variant, online_status, online_allow_guests, online_paused_at_ms FROM dou_dizhu_games WHERE id = 1`).get(), {
        play_mode: 'offline', revision: 0, online_variant: null, online_status: null, online_allow_guests: 1, online_paused_at_ms: null,
    });
    assert.deepEqual(db.prepare(`SELECT name, initial_score, user_id, is_bot, auto_play FROM dou_dizhu_players WHERE id = 1`).get(), {
        name: '甲', initial_score: 5, user_id: null, is_bot: 0, auto_play: 0,
    });
    assert.ok(tableExists(db, 'dou_dizhu_online_hands'));
    assert.ok(tableExists(db, 'dou_dizhu_online_invites'));
    assert.throws(() => db.prepare(`UPDATE dou_dizhu_games SET play_mode = 'remote' WHERE id = 1`).run(), /CHECK/);
    assert.equal(runPendingMigrations(db).length, 0);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);
    db.close();
});

test('v18 database adds invite code tables and user quota override without changing existing users', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.exec(`
        CREATE TABLE schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO schema_migrations (version, name) VALUES (18, 'big_two_online_play');
        CREATE TABLE users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
            nickname TEXT,
            allow_friend_requests INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            last_login_at DATETIME
        );
        INSERT INTO users (id, username, password, role, nickname) VALUES (1, 'alice', 'hash', 'user', 'Alice');
        INSERT INTO users (id, username, password, role, nickname) VALUES (2, 'bob', 'hash', 'user', 'Bob');
    `);

    assert.deepEqual(runPendingMigrations(db).map(migration => migration.version), [19, 20, 21, 22, 23]);
    assert.equal(getCurrentVersion(db), 23);
    assert.equal(tableExists(db, 'invite_codes'), true);
    assert.equal(tableExists(db, 'invite_code_uses'), true);
    assert.deepEqual(db.prepare(`SELECT nickname, invite_quota_override FROM users WHERE id = 1`).get(), {
        nickname: 'Alice', invite_quota_override: null,
    });

    assert.throws(() => db.prepare(`UPDATE users SET invite_quota_override = -1 WHERE id = 1`).run(), /CHECK/);
    assert.throws(() => db.prepare(`UPDATE users SET invite_quota_override = 1001 WHERE id = 1`).run(), /CHECK/);
    db.prepare(`UPDATE users SET invite_quota_override = 20 WHERE id = 1`).run();

    db.prepare(`INSERT INTO invite_codes (id, code, created_by_user_id, max_uses, used_count) VALUES (1, 'ABCD2345', 1, 1, 0)`).run();
    assert.throws(() => db.prepare(`INSERT INTO invite_codes (code, created_by_user_id, max_uses) VALUES ('ABCD2345', 1, 1)`).run(), /UNIQUE/);
    assert.throws(() => db.prepare(`INSERT INTO invite_codes (code, created_by_user_id, max_uses) VALUES ('EFGH6789', 1, 0)`).run(), /CHECK/);
    assert.throws(() => db.prepare(`UPDATE invite_codes SET used_count = 2 WHERE id = 1`).run(), /CHECK/);

    db.prepare(`INSERT INTO invite_code_uses (invite_code_id, used_by_user_id) VALUES (1, 2)`).run();
    assert.throws(() => db.prepare(`INSERT INTO invite_code_uses (invite_code_id, used_by_user_id) VALUES (1, 2)`).run(), /UNIQUE/);

    db.prepare(`DELETE FROM invite_codes WHERE id = 1`).run();
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM invite_code_uses`).get().count, 0);
    assert.equal(runPendingMigrations(db).length, 0);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);
    db.close();
});

test('v21 database upgrades cleanly through v22 mahjong_scoring to v23 guandan_score with all constraints and partial unique indexes', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-v21-mahjong-'));
    const db = new Database(path.join(tempDir, 'v21.db'));
    db.pragma('foreign_keys = ON');
    initializeFreshDatabase(db);

    const guandanScoreTables = [
        'guandan_score_audit_logs',
        'guandan_score_proposal_confirmations',
        'guandan_score_proposals',
        'guandan_score_hands',
        'guandan_score_round_seats',
        'guandan_score_rounds',
        'guandan_score_claim_requests',
        'guandan_score_players',
        'guandan_score_rooms',
    ];
    const mahjongTables = [
        'mahjong_seat_claims',
        'mahjong_audit_logs',
        'mahjong_proposal_votes',
        'mahjong_proposals',
        'mahjong_rebuys',
        'mahjong_rounds',
        'mahjong_links',
        'mahjong_players',
        'mahjong_games',
    ];
    guandanScoreTables.forEach(t => db.exec(`DROP TABLE IF EXISTS ${t}`));
    mahjongTables.forEach(t => db.exec(`DROP TABLE IF EXISTS ${t}`));
    db.exec(`
        DELETE FROM schema_migrations;
        INSERT INTO schema_migrations (version, name) VALUES (21, 'guandan_online_play');
        INSERT INTO users (id, username, password, role, nickname) VALUES (1, 'alice', 'hash', 'user', 'Alice');
        INSERT INTO guandan_games (id, owner_id, name) VALUES (1, 1, '保留掼蛋');
    `);
    const before = getTableCounts(db);

    assert.equal(getCurrentVersion(db), 21);
    assert.deepEqual(runPendingMigrations(db).map(m => m.version), [22, 23]);
    assert.equal(getCurrentVersion(db), 23);

    const after = getTableCounts(db);
    Object.keys(before).forEach(table => assert.equal(after[table], before[table], table));
    mahjongTables.forEach(table => assert.equal(tableExists(db, table), true, table));
    guandanScoreTables.forEach(table => assert.equal(tableExists(db, table), true, table));

    const gameCols = db.prepare(`PRAGMA table_info(mahjong_games)`).all().map(c => c.name);
    assert.equal(gameCols.includes('base_score'), false);
    assert.equal(gameCols.includes('fan_calc_mode'), false);
    assert.equal(gameCols.includes('score_cap'), false);

    const playerCols = db.prepare(`PRAGMA table_info(mahjong_players)`).all().map(c => c.name);
    assert.equal(playerCols.includes('is_offline_seat'), true);
    const propCols = db.prepare(`PRAGMA table_info(mahjong_proposals)`).all().map(c => c.name);
    assert.equal(propCols.includes('version'), true);

    db.prepare(`INSERT INTO mahjong_games (id, owner_id, name, record_mode, seat_count, initial_buy_in, status) VALUES (1, 1, '麻将桌', 'multi_confirm', 4, 100, 'active')`).run();
    assert.throws(() => db.prepare(`INSERT INTO mahjong_games (owner_id, name, seat_count, initial_buy_in) VALUES (1, '错人数', 5, 100)`).run(), /CHECK/);
    assert.throws(() => db.prepare(`INSERT INTO mahjong_games (owner_id, name, seat_count, initial_buy_in) VALUES (1, '零带入', 4, 0)`).run(), /CHECK/);

    db.prepare(`INSERT INTO mahjong_players (game_id, seat_index, name, user_id, initial_buy_in, total_buy_in, current_chips, is_offline_seat) VALUES (1, 0, '东', 1, 100, 100, -50, 0)`).run();
    db.prepare(`INSERT INTO mahjong_players (game_id, seat_index, name, initial_buy_in, total_buy_in, current_chips, is_offline_seat) VALUES (1, 1, '老王', 100, 100, 150, 1)`).run();
    assert.throws(() => db.prepare(`INSERT INTO mahjong_players (game_id, seat_index, name, initial_buy_in, total_buy_in, current_chips) VALUES (1, 0, '重座', 100, 100, 100)`).run(), /UNIQUE/);
    assert.throws(() => db.prepare(`INSERT INTO mahjong_players (game_id, seat_index, name, initial_buy_in, total_buy_in, current_chips) VALUES (1, 2, '东', 100, 100, 100)`).run(), /UNIQUE/);

    db.prepare(`INSERT INTO mahjong_proposals (id, game_id, proposal_type, status, proposer_seat, payload_json, version) VALUES (1, 1, 'new_round', 'pending', 0, '{}', 1)`).run();
    assert.throws(() => db.prepare(`INSERT INTO mahjong_proposals (game_id, proposal_type, status, proposer_seat, payload_json, version) VALUES (1, 'rebuy', 'pending', 0, '{}', 1)`).run(), /UNIQUE/);
    db.prepare(`UPDATE mahjong_proposals SET status = 'cancelled' WHERE id = 1`).run();
    db.prepare(`INSERT INTO mahjong_proposals (id, game_id, proposal_type, status, proposer_seat, payload_json, version) VALUES (2, 1, 'new_round', 'pending', 0, '{}', 1)`).run();

    assert.throws(() => db.prepare(`INSERT INTO mahjong_proposal_votes (proposal_id, seat_index, decision, is_proxy, confirmed_by_seat, proxy_reason) VALUES (2, 1, 'confirmed', 1, 0, '   ')`).run(), /CHECK/);
    db.prepare(`INSERT INTO mahjong_proposal_votes (proposal_id, seat_index, decision, is_proxy, confirmed_by_seat, proxy_reason, target_was_offline) VALUES (2, 1, 'confirmed', 1, 0, '线下席位', 1)`).run();

    db.prepare(`INSERT INTO mahjong_seat_claims (id, game_id, seat_index, status, claim_token_hash) VALUES (1, 1, 2, 'pending', 'hash1')`).run();
    assert.throws(() => db.prepare(`INSERT INTO mahjong_seat_claims (game_id, seat_index, status, claim_token_hash) VALUES (1, 2, 'pending', 'hash2')`).run(), /UNIQUE/);

    ['game_reopened', 'offline_seat_added', 'seat_claim_requested', 'seat_claim_approved', 'seat_claim_rejected'].forEach((act, idx) => {
        db.prepare(`INSERT INTO mahjong_audit_logs (game_id, revision, action, actor_name) VALUES (1, ?, ?, 'Alice')`).run(idx + 1, act);
    });

    db.prepare(`DELETE FROM mahjong_games WHERE id = 1`).run();
    mahjongTables.forEach(t => {
        assert.equal(db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c, 0, `${t} should cascade delete`);
    });

    assert.equal(runPendingMigrations(db).length, 0);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test('real v22 (mahjong_scoring) database upgrades cleanly to v23 guandan_score without altering mahjong data', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-v22-guandan-score-'));
    const db = new Database(path.join(tempDir, 'v22.db'));
    db.pragma('foreign_keys = ON');
    initializeFreshDatabase(db);

    const scoreTables = [
        'guandan_score_rooms',
        'guandan_score_players',
        'guandan_score_claim_requests',
        'guandan_score_rounds',
        'guandan_score_round_seats',
        'guandan_score_hands',
        'guandan_score_proposals',
        'guandan_score_proposal_confirmations',
        'guandan_score_audit_logs',
    ];
    const mahjongTables = [
        'mahjong_games',
        'mahjong_players',
        'mahjong_links',
        'mahjong_rounds',
        'mahjong_rebuys',
        'mahjong_proposals',
        'mahjong_proposal_votes',
        'mahjong_audit_logs',
        'mahjong_seat_claims',
    ];

    // 退回至真实 v22（mahjong_scoring）形态：仅移除 v23 的 guandan_score_* 表，保留全部真实 v22 麻将表
    for (const table of [...scoreTables].reverse()) {
        db.exec(`DROP TABLE IF EXISTS ${table}`);
    }
    db.exec(`
        DELETE FROM schema_migrations;
        INSERT INTO schema_migrations (version, name) VALUES (21, 'guandan_online_play');
        INSERT INTO schema_migrations (version, name) VALUES (22, 'mahjong_scoring');
        INSERT INTO users (id, username, password, role, nickname) VALUES (1, 'alice', 'hash', 'user', 'Alice');
        INSERT INTO mahjong_games (id, owner_id, name, record_mode, seat_count, initial_buy_in, status)
        VALUES (1, 1, '真实麻将桌', 'multi_confirm', 4, 100, 'active');
        INSERT INTO mahjong_players (id, game_id, seat_index, name, user_id, initial_buy_in, total_buy_in, current_chips, is_offline_seat)
        VALUES (1, 1, 0, '东', 1, 100, 100, 130, 0),
               (2, 1, 1, '南', NULL, 100, 150, 120, 1);
        INSERT INTO mahjong_links (id, game_id, link_type, token_hash)
        VALUES (1, 1, 'invite', 'mj-invite-hash'),
               (2, 1, 'readonly', 'mj-readonly-hash');
        INSERT INTO mahjong_rounds (id, game_id, round_number, status, events_json, deltas_json, created_by_seat)
        VALUES (1, 1, 1, 'committed', '[]', '[30,-30,0,0]', 0);
        INSERT INTO mahjong_rebuys (id, game_id, seat_index, amount, status, created_by_seat)
        VALUES (1, 1, 1, 50, 'committed', 0);
        INSERT INTO mahjong_proposals (id, game_id, proposal_type, status, proposer_seat, payload_json, version)
        VALUES (1, 1, 'new_round', 'pending', 0, '{"events":[]}', 1);
        INSERT INTO mahjong_proposal_votes (id, proposal_id, seat_index, decision, is_proxy, confirmed_by_seat, proxy_reason, target_was_offline)
        VALUES (1, 1, 0, 'confirmed', 0, 0, NULL, 0),
               (2, 1, 1, 'confirmed', 1, 0, '线下席位代确认', 1);
        INSERT INTO mahjong_audit_logs (id, game_id, revision, action, actor_seat, actor_name, actor_user_id)
        VALUES (1, 1, 1, 'game_created', 0, 'Alice', 1);
        INSERT INTO mahjong_seat_claims (id, game_id, seat_index, status, claim_token_hash, note)
        VALUES (1, 1, 1, 'pending', 'mj-claim-hash', '认领测试');
    `);

    const before = getTableCounts(db);
    assert.equal(getCurrentVersion(db), 22);
    mahjongTables.forEach(t => assert.ok(before[t] >= 1, `precondition ${t} should have rows`));

    assert.deepEqual(runPendingMigrations(db).map(m => m.version), [23]);
    assert.equal(getCurrentVersion(db), 23);

    const after = getTableCounts(db);
    Object.keys(before).forEach(table => assert.equal(after[table], before[table], `table ${table} count changed`));
    scoreTables.forEach(table => assert.equal(tableExists(db, table), true, `missing ${table}`));
    assert.deepEqual(
        db.prepare(`SELECT version, name FROM schema_migrations WHERE version IN (21, 22, 23) ORDER BY version ASC`).all(),
        [
            { version: 21, name: 'guandan_online_play' },
            { version: 22, name: 'mahjong_scoring' },
            { version: 23, name: 'guandan_score' },
        ],
    );

    // 验证部分唯一索引：每桌同时最多 1 个 pending 提案
    db.prepare(`INSERT INTO guandan_score_rooms (id, owner_id, name, invite_code) VALUES (1, 1, '测试桌', 'inv1')`).run();
    db.prepare(`INSERT INTO guandan_score_players (id, room_id, seat_index, player_type, user_id, display_name) VALUES (1, 1, 0, 'user', 1, 'Alice')`).run();
    db.prepare(`INSERT INTO guandan_score_rounds (id, room_id, round_number) VALUES (1, 1, 1)`).run();
    db.prepare(`
        INSERT INTO guandan_score_proposals (room_id, round_id, type, payload_json, preview_json, status, proposed_by_seat, proposed_by_player_id)
        VALUES (1, 1, 'finish_round', '{}', '{}', 'pending', 0, 1)
    `).run();
    assert.throws(() => {
        db.prepare(`
            INSERT INTO guandan_score_proposals (room_id, round_id, type, payload_json, preview_json, status, proposed_by_seat, proposed_by_player_id)
            VALUES (1, 1, 'finish_round', '{}', '{}', 'pending', 0, 1)
        `).run();
    }, /UNIQUE/);
    // 非 pending 状态允许并存
    db.prepare(`
        INSERT INTO guandan_score_proposals (room_id, round_id, type, payload_json, preview_json, status, proposed_by_seat, proposed_by_player_id)
        VALUES (1, 1, 'finish_round', '{}', '{}', 'cancelled', 0, 1)
    `).run();

    assert.equal(runPendingMigrations(db).length, 0);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(db.pragma('foreign_key_check').length, 0);
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});
