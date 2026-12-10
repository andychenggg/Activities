const fs = require('fs');
const path = require('path');

const LATEST_SCHEMA_VERSION = 17;

function tableExists(db, tableName) {
    return Boolean(db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(tableName));
}

function columnExists(db, tableName, columnName) {
    return db.prepare(`PRAGMA table_info(${tableName})`).all().some(column => column.name === columnName);
}

function ensureMigrationTable(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);
}

function getCurrentVersion(db) {
    if (!tableExists(db, 'schema_migrations')) return 0;
    const row = db.prepare(`SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations`).get();
    return Number(row.version || 0);
}

function addColumnIfMissing(db, tableName, columnName, definition) {
    if (!columnExists(db, tableName, columnName)) {
        db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
    }
}

const migrations = [
    {
        version: 1,
        name: 'user_social_and_secure_sessions',
        up(db) {
            addColumnIfMissing(db, 'users', 'nickname', 'TEXT');
            addColumnIfMissing(db, 'users', 'allow_friend_requests', 'INTEGER NOT NULL DEFAULT 1');
            addColumnIfMissing(db, 'users', 'created_at', 'DATETIME');
            addColumnIfMissing(db, 'users', 'updated_at', 'DATETIME');
            addColumnIfMissing(db, 'users', 'last_login_at', 'DATETIME');

            db.exec(`
                UPDATE users
                SET nickname = COALESCE(NULLIF(TRIM(nickname), ''), username),
                    allow_friend_requests = COALESCE(allow_friend_requests, 1),
                    created_at = COALESCE(created_at, CURRENT_TIMESTAMP),
                    updated_at = COALESCE(updated_at, CURRENT_TIMESTAMP)
            `);

            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
        },
    },
    {
        version: 2,
        name: 'big_two_scoring',
        up(db) {
            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
        },
    },
    {
        version: 3,
        name: 'texas_holdem_cash_table',
        up(db) {
            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
        },
    },
    {
        version: 4,
        name: 'texas_holdem_spectators_and_seat_occupancy',
        up(db) {
            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
            addColumnIfMissing(db, 'texas_holdem_seats', 'participant_id', 'INTEGER');
            addColumnIfMissing(db, 'texas_holdem_hand_players', 'participant_id', 'INTEGER');
            db.exec(`
                INSERT OR IGNORE INTO texas_holdem_participants
                    (game_id, user_id, name, participant_token_hash, status, current_stack, total_buy_in, last_seen_at, joined_at)
                SELECT game_id, user_id, COALESCE(NULLIF(name, ''), '玩家'), participant_token_hash,
                       CASE WHEN status IN ('seated', 'waiting') THEN 'seated' ELSE 'spectator' END,
                       current_stack, total_buy_in, last_seen_at, COALESCE(joined_at, CURRENT_TIMESTAMP)
                FROM texas_holdem_seats
                WHERE status <> 'empty' OR participant_token_hash IS NOT NULL OR user_id IS NOT NULL
            `);
            db.exec(`
                UPDATE texas_holdem_seats
                SET participant_id = (
                    SELECT p.id
                    FROM texas_holdem_participants p
                    WHERE p.game_id = texas_holdem_seats.game_id
                      AND ((p.participant_token_hash IS NOT NULL AND p.participant_token_hash = texas_holdem_seats.participant_token_hash)
                           OR (p.user_id IS NOT NULL AND p.user_id = texas_holdem_seats.user_id))
                    ORDER BY p.id
                    LIMIT 1
                )
                WHERE status <> 'empty' OR participant_token_hash IS NOT NULL OR user_id IS NOT NULL
            `);
            db.exec(`
                UPDATE texas_holdem_hand_players
                SET participant_id = (
                    SELECT s.participant_id FROM texas_holdem_seats s WHERE s.id = texas_holdem_hand_players.seat_id
                )
                WHERE participant_id IS NULL
            `);
            db.exec(`
                UPDATE texas_holdem_seats
                SET participant_id = NULL, user_id = NULL, name = NULL, participant_token_hash = NULL,
                    status = 'empty', current_stack = 0, total_buy_in = 0, leave_requested = 0,
                    last_seen_at = NULL, joined_at = NULL, left_at = NULL
                WHERE status = 'left'
            `);
            db.exec(`UPDATE texas_holdem_seats SET participant_token_hash = NULL WHERE participant_id IS NOT NULL`);
        },
    },
    {
        version: 5,
        name: 'texas_holdem_host_initialized_loans',
        up(db) {
            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
        },
    },
    {
        version: 6,
        name: 'texas_holdem_stack_adjustments',
        up(db) {
            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
        },
    },
    {
        version: 7,
        name: 'dou_dizhu_scoring',
        up(db) {
            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
        },
    },
    {
        version: 8,
        name: 'chinese_eight_ball_scoring',
        up(db) {
            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
        },
    },
    {
        version: 9,
        name: 'chase_score_scoring',
        up(db) {
            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
        },
    },
    {
        version: 10,
        name: 'chinese_eight_ball_manual_score_adjustments',
        up(db) {
            db.exec(`
                CREATE TABLE chinese_eight_ball_score_events_next (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    side_index INTEGER NOT NULL CHECK (side_index IN (0, 1)),
                    score_type TEXT NOT NULL CHECK (score_type IN ('normal', 'break_and_run', 'come_from_behind', 'manual_deduction')),
                    score_delta INTEGER NOT NULL,
                    adjustment_data TEXT,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES chinese_eight_ball_games(id) ON DELETE CASCADE,
                    CHECK (
                        (score_type IN ('normal', 'break_and_run', 'come_from_behind') AND score_delta > 0 AND adjustment_data IS NULL)
                        OR (score_type = 'manual_deduction' AND score_delta = 0 AND adjustment_data IS NOT NULL)
                    )
                );
                INSERT INTO chinese_eight_ball_score_events_next (id, game_id, side_index, score_type, score_delta, created_at)
                SELECT id, game_id, side_index, score_type, score_delta, created_at
                FROM chinese_eight_ball_score_events;
                DROP TABLE chinese_eight_ball_score_events;
                ALTER TABLE chinese_eight_ball_score_events_next RENAME TO chinese_eight_ball_score_events;
            `);
        },
    },
    {
        version: 11,
        name: 'chase_score_manual_adjustments',
        up(db) {
            addColumnIfMissing(db, 'chase_score_events', 'is_manual', 'INTEGER NOT NULL DEFAULT 0 CHECK (is_manual IN (0, 1))');
        },
    },
    {
        version: 12,
        name: 'billiards_match_timers_and_completion',
        up(db) {
            addColumnIfMissing(db, 'chinese_eight_ball_games', 'timer_elapsed_ms', 'INTEGER NOT NULL DEFAULT 0 CHECK (timer_elapsed_ms >= 0)');
            addColumnIfMissing(db, 'chinese_eight_ball_games', 'timer_started_at_ms', 'INTEGER CHECK (timer_started_at_ms IS NULL OR timer_started_at_ms > 0)');
            addColumnIfMissing(db, 'chase_score_games', 'status', "TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed'))");
            addColumnIfMissing(db, 'chase_score_games', 'timer_elapsed_ms', 'INTEGER NOT NULL DEFAULT 0 CHECK (timer_elapsed_ms >= 0)');
            addColumnIfMissing(db, 'chase_score_games', 'timer_started_at_ms', 'INTEGER CHECK (timer_started_at_ms IS NULL OR timer_started_at_ms > 0)');
            addColumnIfMissing(db, 'chase_score_games', 'completed_at', 'DATETIME');
        },
    },
    {
        version: 13,
        name: 'user_membership_identity',
        up(db) {
            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
        },
    },
    {
        version: 14,
        name: 'stock_position_cost_analysis',
        up(db) {
            const schemaPath = path.join(__dirname, '..', 'schema.sql');
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
        },
    },
    {
        version: 15,
        name: 'dou_dizhu_individual_extra_doubles',
        up(db) {
            addColumnIfMissing(db, 'dou_dizhu_games', 'extra_multiplier_enabled', 'INTEGER NOT NULL DEFAULT 0 CHECK (extra_multiplier_enabled IN (0, 1))');
            addColumnIfMissing(db, 'dou_dizhu_round_bombs', 'extra_double_count', 'INTEGER NOT NULL DEFAULT 0 CHECK (extra_double_count BETWEEN 0 AND 9)');
        },
    },
    {
        // v16 由线上德扑占用（另一分支）；若本分支先合并，按约定顺延/调整版本号后重新测试。
        version: 17,
        name: 'dou_dizhu_online_play',
        up(db) {
            addColumnIfMissing(db, 'dou_dizhu_games', 'play_mode', "TEXT NOT NULL DEFAULT 'offline' CHECK (play_mode IN ('offline', 'online'))");
            addColumnIfMissing(db, 'dou_dizhu_games', 'revision', 'INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)');
            addColumnIfMissing(db, 'dou_dizhu_games', 'online_variant', "TEXT CHECK (online_variant IS NULL OR online_variant IN ('classic', 'laizi', 'no_shuffle'))");
            addColumnIfMissing(db, 'dou_dizhu_games', 'online_turn_seconds', 'INTEGER CHECK (online_turn_seconds IS NULL OR online_turn_seconds IN (15, 30, 60))');
            addColumnIfMissing(db, 'dou_dizhu_games', 'online_allow_guests', 'INTEGER NOT NULL DEFAULT 1 CHECK (online_allow_guests IN (0, 1))');
            addColumnIfMissing(db, 'dou_dizhu_games', 'online_status', "TEXT CHECK (online_status IS NULL OR online_status IN ('lobby', 'playing'))");
            addColumnIfMissing(db, 'dou_dizhu_players', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
            addColumnIfMissing(db, 'dou_dizhu_players', 'participant_token_hash', 'TEXT');
            addColumnIfMissing(db, 'dou_dizhu_players', 'is_bot', 'INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1))');
            addColumnIfMissing(db, 'dou_dizhu_players', 'bot_level', "TEXT CHECK (bot_level IS NULL OR bot_level IN ('easy', 'normal', 'hard'))");
            addColumnIfMissing(db, 'dou_dizhu_players', 'auto_play', 'INTEGER NOT NULL DEFAULT 0 CHECK (auto_play IN (0, 1))');
            addColumnIfMissing(db, 'dou_dizhu_players', 'ready', 'INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0, 1))');
            addColumnIfMissing(db, 'dou_dizhu_players', 'last_seen_ms', 'INTEGER');
            db.exec(`
                CREATE TABLE IF NOT EXISTS dou_dizhu_online_invites (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    token_hash TEXT NOT NULL UNIQUE,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    revoked_at DATETIME,
                    FOREIGN KEY(game_id) REFERENCES dou_dizhu_games(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS dou_dizhu_online_hands (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    hand_number INTEGER NOT NULL CHECK (hand_number > 0),
                    status TEXT NOT NULL CHECK (status IN ('bidding', 'doubling', 'playing', 'finished', 'redeal', 'abandoned')),
                    current_seat INTEGER CHECK (current_seat IS NULL OR current_seat BETWEEN 0 AND 2),
                    turn_started_ms INTEGER NOT NULL,
                    turn_deadline_ms INTEGER,
                    finished_ms INTEGER,
                    state_json TEXT NOT NULL,
                    round_id INTEGER,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES dou_dizhu_games(id) ON DELETE CASCADE,
                    FOREIGN KEY(round_id) REFERENCES dou_dizhu_rounds(id) ON DELETE SET NULL,
                    UNIQUE(game_id, hand_number)
                );
                CREATE INDEX IF NOT EXISTS idx_dou_dizhu_players_user ON dou_dizhu_players(user_id);
                CREATE INDEX IF NOT EXISTS idx_dou_dizhu_online_invites_game ON dou_dizhu_online_invites(game_id);
            `);
        },
    },
];

function initializeFreshDatabase(db) {
    const schemaPath = path.join(__dirname, '..', 'schema.sql');
    db.exec(fs.readFileSync(schemaPath, 'utf8'));
    ensureMigrationTable(db);
    db.prepare(`INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)`)
        .run(LATEST_SCHEMA_VERSION, migrations[migrations.length - 1].name);
}

function runPendingMigrations(db) {
    ensureMigrationTable(db);
    let currentVersion = getCurrentVersion(db);
    const applied = [];

    for (const migration of migrations) {
        if (migration.version <= currentVersion) continue;

        db.transaction(() => {
            migration.up(db);
            db.prepare(`INSERT INTO schema_migrations (version, name) VALUES (?, ?)`)
                .run(migration.version, migration.name);
        })();

        currentVersion = migration.version;
        applied.push(migration);
    }

    return applied;
}

function getTableCounts(db) {
    const tables = [
        'users', 'user_memberships',
        'stock_cost_books', 'stock_cost_positions', 'stock_cost_trades', 'stock_cost_operations', 'stock_cost_lineage',
        'activities', 'persons', 'expenses', 'configs', 'share_links',
        'big_two_games', 'big_two_players', 'big_two_rounds', 'big_two_round_results', 'big_two_summary_shares',
        'dou_dizhu_games', 'dou_dizhu_players', 'dou_dizhu_rounds', 'dou_dizhu_round_bombs',
        'dou_dizhu_online_invites', 'dou_dizhu_online_hands',
        'chinese_eight_ball_games', 'chinese_eight_ball_score_events',
        'chase_score_games', 'chase_score_players', 'chase_score_events', 'chase_score_event_results',
        'texas_holdem_games', 'texas_holdem_invites', 'texas_holdem_seats', 'texas_holdem_hands',
        'texas_holdem_participants',
        'texas_holdem_hand_players', 'texas_holdem_street_entries', 'texas_holdem_take_results',
        'texas_holdem_loans', 'texas_holdem_loan_confirmations', 'texas_holdem_bankroll_votes', 'texas_holdem_stack_adjustments', 'texas_holdem_events',
    ];
    return Object.fromEntries(tables.map(table => {
        const count = tableExists(db, table) ? db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count : 0;
        return [table, count];
    }));
}

module.exports = {
    LATEST_SCHEMA_VERSION,
    getCurrentVersion,
    getTableCounts,
    initializeFreshDatabase,
    runPendingMigrations,
    tableExists,
};
