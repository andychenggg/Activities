const fs = require('fs');
const path = require('path');

const LATEST_SCHEMA_VERSION = 7;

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
        'users', 'activities', 'persons', 'expenses', 'configs', 'share_links',
        'big_two_games', 'big_two_players', 'big_two_rounds', 'big_two_round_results', 'big_two_summary_shares',
        'dou_dizhu_games', 'dou_dizhu_players', 'dou_dizhu_rounds', 'dou_dizhu_round_bombs',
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
