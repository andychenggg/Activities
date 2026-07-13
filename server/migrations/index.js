const fs = require('fs');
const path = require('path');

const LATEST_SCHEMA_VERSION = 2;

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
