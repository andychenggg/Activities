const fs = require('fs');
const path = require('path');

const LATEST_SCHEMA_VERSION = 23;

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
        version: 16,
        name: 'texas_holdem_online_play',
        up(db) {
            // 新库在更早的 migration 中已用 schema.sql 建好全部德扑表；极简测试库可能没有，按存在性处理
            if (!tableExists(db, 'texas_holdem_games')) return;
            addColumnIfMissing(db, 'texas_holdem_games', 'play_mode', "TEXT NOT NULL DEFAULT 'offline' CHECK (play_mode IN ('offline', 'online'))");
            addColumnIfMissing(db, 'texas_holdem_games', 'action_timeout_seconds', 'INTEGER NOT NULL DEFAULT 30 CHECK (action_timeout_seconds IN (15, 30, 60))');
            addColumnIfMissing(db, 'texas_holdem_games', 'guest_can_sit', 'INTEGER NOT NULL DEFAULT 1 CHECK (guest_can_sit IN (0, 1))');
            addColumnIfMissing(db, 'texas_holdem_games', 'online_next_hand_at', 'INTEGER');
            addColumnIfMissing(db, 'texas_holdem_participants', 'is_bot', 'INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1))');
            addColumnIfMissing(db, 'texas_holdem_participants', 'bot_level', "TEXT CHECK (bot_level IS NULL OR bot_level IN ('easy', 'normal', 'hard'))");
            addColumnIfMissing(db, 'texas_holdem_games', 'online_paused_at', 'INTEGER');
            addColumnIfMissing(db, 'texas_holdem_seats', 'timeout_streak', 'INTEGER NOT NULL DEFAULT 0 CHECK (timeout_streak >= 0)');
            addColumnIfMissing(db, 'texas_holdem_seats', 'rebuy_requested_at', 'INTEGER');
            db.exec(`
                CREATE TABLE IF NOT EXISTS texas_holdem_online_hands (
                    hand_id INTEGER PRIMARY KEY,
                    state_json TEXT NOT NULL,
                    current_seat_id INTEGER,
                    action_deadline_ms INTEGER,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(hand_id) REFERENCES texas_holdem_hands(id) ON DELETE CASCADE,
                    FOREIGN KEY(current_seat_id) REFERENCES texas_holdem_seats(id) ON DELETE SET NULL
                );
                CREATE TABLE IF NOT EXISTS texas_holdem_rebuy_approvals (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    seat_id INTEGER NOT NULL,
                    voter_participant_id INTEGER NOT NULL,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(seat_id) REFERENCES texas_holdem_seats(id) ON DELETE CASCADE,
                    FOREIGN KEY(voter_participant_id) REFERENCES texas_holdem_participants(id) ON DELETE CASCADE,
                    UNIQUE(seat_id, voter_participant_id)
                );
                CREATE TABLE IF NOT EXISTS texas_holdem_actions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    hand_id INTEGER NOT NULL,
                    seq INTEGER NOT NULL CHECK (seq > 0),
                    street TEXT NOT NULL CHECK (street IN ('preflop', 'flop', 'turn', 'river')),
                    seat_id INTEGER,
                    participant_id INTEGER,
                    action TEXT NOT NULL CHECK (action IN ('small_blind', 'big_blind', 'fold', 'check', 'call', 'bet', 'raise', 'all_in', 'uncalled_return')),
                    amount INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
                    to_amount INTEGER NOT NULL DEFAULT 0 CHECK (to_amount >= 0),
                    auto_reason TEXT CHECK (auto_reason IS NULL OR auto_reason IN ('timeout', 'away')),
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES texas_holdem_games(id) ON DELETE CASCADE,
                    FOREIGN KEY(hand_id) REFERENCES texas_holdem_hands(id) ON DELETE CASCADE,
                    FOREIGN KEY(seat_id) REFERENCES texas_holdem_seats(id) ON DELETE SET NULL,
                    FOREIGN KEY(participant_id) REFERENCES texas_holdem_participants(id) ON DELETE SET NULL,
                    UNIQUE(hand_id, seq)
                );
                CREATE INDEX IF NOT EXISTS idx_texas_holdem_actions_game_participant ON texas_holdem_actions(game_id, participant_id);
            `);
        },
    },
    {
        version: 17,
        name: 'dou_dizhu_online_play',
        up(db) {
            // 新库已由 schema.sql 建好斗地主表；只含其他模块的极简测试库没有，按存在性处理
            if (!tableExists(db, 'dou_dizhu_games')) return;
            addColumnIfMissing(db, 'dou_dizhu_games', 'play_mode', "TEXT NOT NULL DEFAULT 'offline' CHECK (play_mode IN ('offline', 'online'))");
            addColumnIfMissing(db, 'dou_dizhu_games', 'revision', 'INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)');
            addColumnIfMissing(db, 'dou_dizhu_games', 'online_variant', "TEXT CHECK (online_variant IS NULL OR online_variant IN ('classic', 'laizi', 'no_shuffle'))");
            addColumnIfMissing(db, 'dou_dizhu_games', 'online_turn_seconds', 'INTEGER CHECK (online_turn_seconds IS NULL OR online_turn_seconds IN (15, 30, 60))');
            addColumnIfMissing(db, 'dou_dizhu_games', 'online_allow_guests', 'INTEGER NOT NULL DEFAULT 1 CHECK (online_allow_guests IN (0, 1))');
            addColumnIfMissing(db, 'dou_dizhu_games', 'online_status', "TEXT CHECK (online_status IS NULL OR online_status IN ('lobby', 'playing'))");
            addColumnIfMissing(db, 'dou_dizhu_games', 'online_paused_at_ms', 'INTEGER');
            addColumnIfMissing(db, 'dou_dizhu_games', 'online_paused_by', 'TEXT');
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
    {
        version: 18,
        name: 'big_two_online_play',
        up(db) {
            // 新库已由 schema.sql 建好锄大D表；只含其他模块的极简测试库没有，按存在性处理
            if (!tableExists(db, 'big_two_games')) return;
            addColumnIfMissing(db, 'big_two_games', 'play_mode', "TEXT NOT NULL DEFAULT 'offline' CHECK (play_mode IN ('offline', 'online'))");
            addColumnIfMissing(db, 'big_two_games', 'revision', 'INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)');
            addColumnIfMissing(db, 'big_two_games', 'online_turn_seconds', 'INTEGER CHECK (online_turn_seconds IS NULL OR online_turn_seconds IN (15, 30, 60))');
            addColumnIfMissing(db, 'big_two_games', 'online_allow_guests', 'INTEGER NOT NULL DEFAULT 1 CHECK (online_allow_guests IN (0, 1))');
            addColumnIfMissing(db, 'big_two_games', 'online_status', "TEXT CHECK (online_status IS NULL OR online_status IN ('lobby', 'playing'))");
            addColumnIfMissing(db, 'big_two_games', 'online_paused_at_ms', 'INTEGER');
            addColumnIfMissing(db, 'big_two_games', 'online_paused_by', 'TEXT');
            addColumnIfMissing(db, 'big_two_players', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
            addColumnIfMissing(db, 'big_two_players', 'participant_token_hash', 'TEXT');
            addColumnIfMissing(db, 'big_two_players', 'is_bot', 'INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1))');
            addColumnIfMissing(db, 'big_two_players', 'bot_level', "TEXT CHECK (bot_level IS NULL OR bot_level IN ('easy', 'normal', 'hard'))");
            addColumnIfMissing(db, 'big_two_players', 'auto_play', 'INTEGER NOT NULL DEFAULT 0 CHECK (auto_play IN (0, 1))');
            addColumnIfMissing(db, 'big_two_players', 'ready', 'INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0, 1))');
            addColumnIfMissing(db, 'big_two_players', 'last_seen_ms', 'INTEGER');
            db.exec(`
                CREATE TABLE IF NOT EXISTS big_two_online_invites (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    token_hash TEXT NOT NULL UNIQUE,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    revoked_at DATETIME,
                    FOREIGN KEY(game_id) REFERENCES big_two_games(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS big_two_online_hands (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    hand_number INTEGER NOT NULL CHECK (hand_number > 0),
                    status TEXT NOT NULL CHECK (status IN ('playing', 'finished', 'abandoned')),
                    current_seat INTEGER CHECK (current_seat IS NULL OR current_seat BETWEEN 0 AND 3),
                    turn_started_ms INTEGER NOT NULL,
                    turn_deadline_ms INTEGER,
                    finished_ms INTEGER,
                    state_json TEXT NOT NULL,
                    round_id INTEGER,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES big_two_games(id) ON DELETE CASCADE,
                    FOREIGN KEY(round_id) REFERENCES big_two_rounds(id) ON DELETE SET NULL,
                    UNIQUE(game_id, hand_number)
                );
                CREATE INDEX IF NOT EXISTS idx_big_two_players_user ON big_two_players(user_id);
                CREATE INDEX IF NOT EXISTS idx_big_two_online_invites_game ON big_two_online_invites(game_id);
            `);
        },
    },
    {
        version: 19,
        name: 'invite_code_registration',
        up(db) {
            if (tableExists(db, 'users')) {
                addColumnIfMissing(
                    db,
                    'users',
                    'invite_quota_override',
                    'INTEGER CHECK (invite_quota_override IS NULL OR (invite_quota_override >= 0 AND invite_quota_override <= 1000))'
                );
            }
            db.exec(`
                CREATE TABLE IF NOT EXISTS invite_codes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT UNIQUE NOT NULL,
                    created_by_user_id INTEGER NOT NULL,
                    max_uses INTEGER CHECK (max_uses IS NULL OR (max_uses >= 1 AND max_uses <= 1000)),
                    used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0 AND (max_uses IS NULL OR used_count <= max_uses)),
                    note TEXT,
                    expires_at DATETIME,
                    revoked_at DATETIME,
                    revoked_by_user_id INTEGER,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(created_by_user_id) REFERENCES users(id) ON DELETE CASCADE,
                    FOREIGN KEY(revoked_by_user_id) REFERENCES users(id) ON DELETE SET NULL
                );
                CREATE TABLE IF NOT EXISTS invite_code_uses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    invite_code_id INTEGER NOT NULL,
                    used_by_user_id INTEGER UNIQUE NOT NULL,
                    used_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(invite_code_id) REFERENCES invite_codes(id) ON DELETE CASCADE,
                    FOREIGN KEY(used_by_user_id) REFERENCES users(id) ON DELETE CASCADE
                );
                CREATE INDEX IF NOT EXISTS idx_invite_codes_creator_created ON invite_codes(created_by_user_id, id DESC);
                CREATE INDEX IF NOT EXISTS idx_invite_code_uses_code ON invite_code_uses(invite_code_id, id DESC);
            `);
        },
    },
    {
        version: 20,
        name: 'texas_holdem_short_deck',
        up(db) {
            // 线上短牌德州：旧牌局一律为标准玩法
            if (tableExists(db, 'texas_holdem_games')) {
                addColumnIfMissing(
                    db,
                    'texas_holdem_games',
                    'game_variant',
                    "TEXT NOT NULL DEFAULT 'holdem' CHECK (game_variant IN ('holdem', 'short_deck'))"
                );
            }
        },
    },
    {
        version: 21,
        name: 'guandan_online_play',
        up(db) {
            db.exec(`
                CREATE TABLE IF NOT EXISTS guandan_games (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    owner_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'playing', 'completed')),
                    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
                    turn_seconds INTEGER NOT NULL DEFAULT 30 CHECK (turn_seconds IN (15, 30, 60)),
                    allow_guests INTEGER NOT NULL DEFAULT 1 CHECK (allow_guests IN (0, 1)),
                    team_levels_json TEXT NOT NULL DEFAULT '[2,2]',
                    playing_team INTEGER NOT NULL DEFAULT 0 CHECK (playing_team IN (0, 1)),
                    winner_team INTEGER CHECK (winner_team IS NULL OR winner_team IN (0, 1)),
                    paused_at_ms INTEGER,
                    paused_by TEXT,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    completed_at DATETIME,
                    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS guandan_players (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
                    name TEXT NOT NULL,
                    user_id INTEGER,
                    participant_token_hash TEXT,
                    is_bot INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1)),
                    bot_level TEXT CHECK (bot_level IS NULL OR bot_level IN ('easy', 'normal', 'hard')),
                    auto_play INTEGER NOT NULL DEFAULT 0 CHECK (auto_play IN (0, 1)),
                    ready INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0, 1)),
                    last_seen_ms INTEGER,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES guandan_games(id) ON DELETE CASCADE,
                    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
                    UNIQUE(game_id, seat_index)
                );
                CREATE TABLE IF NOT EXISTS guandan_online_invites (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    token_hash TEXT UNIQUE NOT NULL,
                    revoked_at DATETIME,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES guandan_games(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS guandan_online_hands (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    hand_number INTEGER NOT NULL CHECK (hand_number >= 1),
                    phase TEXT NOT NULL CHECK (phase IN ('tribute', 'return', 'playing', 'finished', 'abandoned')),
                    current_seat INTEGER CHECK (current_seat IS NULL OR (current_seat >= 0 AND current_seat <= 3)),
                    turn_started_ms INTEGER NOT NULL,
                    turn_deadline_ms INTEGER,
                    finished_ms INTEGER,
                    state_json TEXT NOT NULL,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES guandan_games(id) ON DELETE CASCADE,
                    UNIQUE(game_id, hand_number)
                );
                CREATE TABLE IF NOT EXISTS guandan_hand_records (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    hand_number INTEGER NOT NULL CHECK (hand_number >= 1),
                    level INTEGER NOT NULL CHECK (level >= 2 AND level <= 14),
                    playing_team INTEGER NOT NULL CHECK (playing_team IN (0, 1)),
                    finish_order_json TEXT NOT NULL,
                    winner_team INTEGER NOT NULL CHECK (winner_team IN (0, 1)),
                    upgrade INTEGER NOT NULL CHECK (upgrade IN (1, 2, 3)),
                    team_levels_after_json TEXT NOT NULL,
                    anti_tribute INTEGER NOT NULL DEFAULT 0 CHECK (anti_tribute IN (0, 1)),
                    game_winner INTEGER CHECK (game_winner IS NULL OR game_winner IN (0, 1)),
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES guandan_games(id) ON DELETE CASCADE,
                    UNIQUE(game_id, hand_number)
                );
                CREATE INDEX IF NOT EXISTS idx_guandan_games_owner_updated ON guandan_games(owner_id, updated_at DESC);
                CREATE INDEX IF NOT EXISTS idx_guandan_players_user ON guandan_players(user_id);
                CREATE INDEX IF NOT EXISTS idx_guandan_online_invites_game ON guandan_online_invites(game_id);
                CREATE INDEX IF NOT EXISTS idx_guandan_online_hands_game ON guandan_online_hands(game_id, id DESC);
                CREATE INDEX IF NOT EXISTS idx_guandan_hand_records_game ON guandan_hand_records(game_id, hand_number ASC);
            `);
        },
    },
    {
        version: 22,
        name: 'mahjong_scoring',
        up(db) {
            db.exec(`
                CREATE TABLE IF NOT EXISTS mahjong_games (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    owner_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    record_mode TEXT NOT NULL DEFAULT 'host_only' CHECK (record_mode IN ('host_only', 'multi_confirm')),
                    seat_count INTEGER NOT NULL DEFAULT 4 CHECK (seat_count IN (3, 4)),
                    initial_buy_in INTEGER NOT NULL CHECK (initial_buy_in > 0),
                    allow_guests INTEGER NOT NULL DEFAULT 1 CHECK (allow_guests IN (0, 1)),
                    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('waiting', 'active', 'settled')),
                    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    started_at DATETIME,
                    settled_at DATETIME,
                    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS mahjong_players (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
                    name TEXT NOT NULL,
                    user_id INTEGER,
                    participant_token_hash TEXT UNIQUE,
                    initial_buy_in INTEGER NOT NULL CHECK (initial_buy_in > 0),
                    total_buy_in INTEGER NOT NULL CHECK (total_buy_in >= initial_buy_in),
                    current_chips INTEGER NOT NULL,
                    is_offline_seat INTEGER NOT NULL DEFAULT 0 CHECK (is_offline_seat IN (0, 1)),
                    last_seen_ms INTEGER,
                    joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE,
                    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
                    UNIQUE(game_id, seat_index),
                    UNIQUE(game_id, name)
                );
                CREATE TABLE IF NOT EXISTS mahjong_links (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    link_type TEXT NOT NULL CHECK (link_type IN ('readonly', 'invite')),
                    token_hash TEXT NOT NULL UNIQUE,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    revoked_at DATETIME,
                    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS mahjong_rounds (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    round_number INTEGER NOT NULL CHECK (round_number >= 1),
                    status TEXT NOT NULL DEFAULT 'committed' CHECK (status IN ('committed', 'voided')),
                    events_json TEXT NOT NULL,
                    deltas_json TEXT NOT NULL,
                    note TEXT NOT NULL DEFAULT '',
                    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
                    created_by_seat INTEGER NOT NULL CHECK (created_by_seat >= 0 AND created_by_seat <= 3),
                    void_reason TEXT,
                    voided_at DATETIME,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE,
                    UNIQUE(game_id, round_number)
                );
                CREATE TABLE IF NOT EXISTS mahjong_rebuys (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
                    amount INTEGER NOT NULL CHECK (amount > 0),
                    status TEXT NOT NULL DEFAULT 'committed' CHECK (status IN ('committed', 'voided')),
                    note TEXT NOT NULL DEFAULT '',
                    created_by_seat INTEGER NOT NULL CHECK (created_by_seat >= 0 AND created_by_seat <= 3),
                    void_reason TEXT,
                    voided_at DATETIME,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS mahjong_proposals (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    proposal_type TEXT NOT NULL CHECK (proposal_type IN ('new_round', 'edit_round', 'void_round', 'rebuy', 'void_rebuy')),
                    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
                    proposer_seat INTEGER NOT NULL CHECK (proposer_seat >= 0 AND proposer_seat <= 3),
                    target_round_id INTEGER,
                    target_rebuy_id INTEGER,
                    result_round_id INTEGER,
                    result_rebuy_id INTEGER,
                    target_seat_index INTEGER CHECK (target_seat_index IS NULL OR (target_seat_index >= 0 AND target_seat_index <= 3)),
                    parent_proposal_id INTEGER,
                    before_json TEXT,
                    payload_json TEXT NOT NULL,
                    reason TEXT NOT NULL DEFAULT '',
                    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
                    rejected_by_seat INTEGER CHECK (rejected_by_seat IS NULL OR (rejected_by_seat >= 0 AND rejected_by_seat <= 3)),
                    reject_reason TEXT,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    resolved_at DATETIME,
                    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE,
                    FOREIGN KEY(target_round_id) REFERENCES mahjong_rounds(id) ON DELETE SET NULL,
                    FOREIGN KEY(target_rebuy_id) REFERENCES mahjong_rebuys(id) ON DELETE SET NULL,
                    FOREIGN KEY(result_round_id) REFERENCES mahjong_rounds(id) ON DELETE SET NULL,
                    FOREIGN KEY(result_rebuy_id) REFERENCES mahjong_rebuys(id) ON DELETE SET NULL,
                    FOREIGN KEY(parent_proposal_id) REFERENCES mahjong_proposals(id) ON DELETE SET NULL
                );
                CREATE TABLE IF NOT EXISTS mahjong_proposal_votes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    proposal_id INTEGER NOT NULL,
                    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
                    decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'confirmed', 'rejected')),
                    is_proxy INTEGER NOT NULL DEFAULT 0 CHECK (is_proxy IN (0, 1)),
                    confirmed_by_seat INTEGER CHECK (confirmed_by_seat IS NULL OR (confirmed_by_seat >= 0 AND confirmed_by_seat <= 3)),
                    proxy_reason TEXT,
                    target_was_offline INTEGER CHECK (target_was_offline IS NULL OR target_was_offline IN (0, 1)),
                    decided_at DATETIME,
                    FOREIGN KEY(proposal_id) REFERENCES mahjong_proposals(id) ON DELETE CASCADE,
                    UNIQUE(proposal_id, seat_index),
                    CHECK (
                        (is_proxy = 0 AND proxy_reason IS NULL)
                        OR (is_proxy = 1 AND confirmed_by_seat = 0 AND proxy_reason IS NOT NULL AND TRIM(proxy_reason) <> '')
                    )
                );
                CREATE TABLE IF NOT EXISTS mahjong_audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    revision INTEGER NOT NULL CHECK (revision >= 1),
                    action TEXT NOT NULL CHECK (action IN (
                        'game_created', 'game_started',
                        'round_committed', 'round_edited', 'round_voided',
                        'rebuy_committed', 'rebuy_voided',
                        'proposal_created', 'proposal_confirmed', 'proposal_proxy_confirmed',
                        'proposal_rejected', 'proposal_cancelled',
                        'settings_updated', 'game_settled', 'game_reopened',
                        'offline_seat_added', 'seat_claim_requested', 'seat_claim_approved', 'seat_claim_rejected'
                    )),
                    actor_seat INTEGER CHECK (actor_seat IS NULL OR (actor_seat >= 0 AND actor_seat <= 3)),
                    actor_name TEXT NOT NULL,
                    actor_user_id INTEGER,
                    target_type TEXT CHECK (target_type IS NULL OR target_type IN ('game', 'round', 'rebuy', 'proposal', 'player')),
                    target_id INTEGER,
                    before_json TEXT,
                    after_json TEXT,
                    reason TEXT NOT NULL DEFAULT '',
                    meta_json TEXT NOT NULL DEFAULT '{}',
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE,
                    FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE SET NULL
                );
                CREATE TABLE IF NOT EXISTS mahjong_seat_claims (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id INTEGER NOT NULL,
                    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
                    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
                    claim_token_hash TEXT NOT NULL UNIQUE,
                    note TEXT NOT NULL DEFAULT '',
                    reject_reason TEXT,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    resolved_at DATETIME,
                    FOREIGN KEY(game_id) REFERENCES mahjong_games(id) ON DELETE CASCADE
                );
                CREATE INDEX IF NOT EXISTS idx_mahjong_games_owner_updated ON mahjong_games(owner_id, updated_at DESC);
                CREATE INDEX IF NOT EXISTS idx_mahjong_players_user ON mahjong_players(user_id);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_mahjong_players_game_user
                    ON mahjong_players(game_id, user_id) WHERE user_id IS NOT NULL;
                CREATE INDEX IF NOT EXISTS idx_mahjong_links_game ON mahjong_links(game_id);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_mahjong_links_active_type
                    ON mahjong_links(game_id, link_type) WHERE revoked_at IS NULL;
                CREATE INDEX IF NOT EXISTS idx_mahjong_rounds_game_number ON mahjong_rounds(game_id, round_number ASC);
                CREATE INDEX IF NOT EXISTS idx_mahjong_rebuys_game_id ON mahjong_rebuys(game_id, id ASC);
                CREATE INDEX IF NOT EXISTS idx_mahjong_proposals_game_id ON mahjong_proposals(game_id, id DESC);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_mahjong_proposals_one_pending
                    ON mahjong_proposals(game_id) WHERE status = 'pending';
                CREATE INDEX IF NOT EXISTS idx_mahjong_proposal_votes_proposal ON mahjong_proposal_votes(proposal_id, seat_index ASC);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_mahjong_seat_claims_one_pending
                    ON mahjong_seat_claims(game_id, seat_index) WHERE status = 'pending';
                CREATE INDEX IF NOT EXISTS idx_mahjong_audit_logs_game_id ON mahjong_audit_logs(game_id, id DESC);
            `);
        },
    },
    {
        version: 23,
        name: 'guandan_score',
        up(db) {
            db.exec(`
                CREATE TABLE IF NOT EXISTS guandan_score_rooms (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    owner_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'playing', 'finished')),
                    invite_code TEXT UNIQUE NOT NULL,
                    fail_a_rule TEXT NOT NULL DEFAULT 'keep_a' CHECK (fail_a_rule IN ('keep_a', 'reset_to_2')),
                    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    finished_at DATETIME,
                    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS guandan_score_players (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_id INTEGER NOT NULL,
                    seat_index INTEGER CHECK (seat_index IS NULL OR (seat_index >= 0 AND seat_index <= 3)),
                    player_type TEXT NOT NULL CHECK (player_type IN ('user', 'guest', 'offline')),
                    user_id INTEGER,
                    display_name TEXT NOT NULL,
                    guest_token_hash TEXT,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(room_id) REFERENCES guandan_score_rooms(id) ON DELETE CASCADE,
                    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
                );
                CREATE TABLE IF NOT EXISTS guandan_score_claim_requests (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_id INTEGER NOT NULL,
                    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
                    target_player_id INTEGER NOT NULL,
                    claim_secret_hash TEXT NOT NULL,
                    note TEXT,
                    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
                    issued_guest_token TEXT,
                    claimed_at DATETIME,
                    reject_reason TEXT,
                    resolved_by_user_id INTEGER,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    resolved_at DATETIME,
                    FOREIGN KEY(room_id) REFERENCES guandan_score_rooms(id) ON DELETE CASCADE,
                    FOREIGN KEY(target_player_id) REFERENCES guandan_score_players(id) ON DELETE CASCADE,
                    FOREIGN KEY(resolved_by_user_id) REFERENCES users(id) ON DELETE SET NULL
                );
                CREATE TABLE IF NOT EXISTS guandan_score_rounds (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_id INTEGER NOT NULL,
                    round_number INTEGER NOT NULL CHECK (round_number >= 1),
                    status TEXT NOT NULL DEFAULT 'playing' CHECK (status IN ('playing', 'finished')),
                    winner_team INTEGER CHECK (winner_team IS NULL OR winner_team IN (0, 1)),
                    finish_reason TEXT CHECK (finish_reason IS NULL OR finish_reason IN ('passed_a', 'manual')),
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    finished_at DATETIME,
                    FOREIGN KEY(room_id) REFERENCES guandan_score_rooms(id) ON DELETE CASCADE,
                    UNIQUE(room_id, round_number)
                );
                CREATE TABLE IF NOT EXISTS guandan_score_round_seats (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    round_id INTEGER NOT NULL,
                    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
                    team_index INTEGER NOT NULL CHECK (team_index IN (0, 1)),
                    player_id INTEGER NOT NULL,
                    display_name TEXT NOT NULL,
                    FOREIGN KEY(round_id) REFERENCES guandan_score_rounds(id) ON DELETE CASCADE,
                    FOREIGN KEY(player_id) REFERENCES guandan_score_players(id) ON DELETE CASCADE,
                    UNIQUE(round_id, seat_index)
                );
                CREATE TABLE IF NOT EXISTS guandan_score_hands (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    round_id INTEGER NOT NULL,
                    hand_number INTEGER NOT NULL CHECK (hand_number >= 1),
                    rankings_json TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
                    created_by_player_id INTEGER,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    voided_at DATETIME,
                    FOREIGN KEY(round_id) REFERENCES guandan_score_rounds(id) ON DELETE CASCADE,
                    FOREIGN KEY(created_by_player_id) REFERENCES guandan_score_players(id) ON DELETE SET NULL,
                    UNIQUE(round_id, hand_number)
                );
                CREATE TABLE IF NOT EXISTS guandan_score_proposals (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_id INTEGER NOT NULL,
                    round_id INTEGER NOT NULL,
                    type TEXT NOT NULL CHECK (type IN ('record_hand', 'edit_hand', 'void_hand', 'finish_round')),
                    target_hand_id INTEGER,
                    payload_json TEXT NOT NULL,
                    preview_json TEXT NOT NULL,
                    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
                    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
                    proposed_by_seat INTEGER NOT NULL CHECK (proposed_by_seat >= 0 AND proposed_by_seat <= 3),
                    proposed_by_player_id INTEGER NOT NULL,
                    reject_reason TEXT,
                    resolved_by_player_id INTEGER,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    resolved_at DATETIME,
                    FOREIGN KEY(room_id) REFERENCES guandan_score_rooms(id) ON DELETE CASCADE,
                    FOREIGN KEY(round_id) REFERENCES guandan_score_rounds(id) ON DELETE CASCADE,
                    FOREIGN KEY(target_hand_id) REFERENCES guandan_score_hands(id) ON DELETE SET NULL,
                    FOREIGN KEY(proposed_by_player_id) REFERENCES guandan_score_players(id) ON DELETE CASCADE,
                    FOREIGN KEY(resolved_by_player_id) REFERENCES guandan_score_players(id) ON DELETE SET NULL
                );
                CREATE TABLE IF NOT EXISTS guandan_score_proposal_confirmations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    proposal_id INTEGER NOT NULL,
                    proposal_version INTEGER NOT NULL CHECK (proposal_version >= 1),
                    seat_index INTEGER NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
                    player_id INTEGER NOT NULL,
                    is_proxy INTEGER NOT NULL DEFAULT 0 CHECK (is_proxy IN (0, 1)),
                    proxy_by_player_id INTEGER,
                    confirmed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(proposal_id) REFERENCES guandan_score_proposals(id) ON DELETE CASCADE,
                    FOREIGN KEY(player_id) REFERENCES guandan_score_players(id) ON DELETE CASCADE,
                    FOREIGN KEY(proxy_by_player_id) REFERENCES guandan_score_players(id) ON DELETE SET NULL,
                    UNIQUE(proposal_id, proposal_version, seat_index)
                );
                CREATE TABLE IF NOT EXISTS guandan_score_audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_id INTEGER NOT NULL,
                    round_id INTEGER,
                    proposal_id INTEGER,
                    target_hand_id INTEGER,
                    action TEXT NOT NULL,
                    actor_seat_index INTEGER CHECK (actor_seat_index IS NULL OR (actor_seat_index >= 0 AND actor_seat_index <= 3)),
                    actor_player_id INTEGER,
                    actor_name TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    details_json TEXT NOT NULL DEFAULT '{}',
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(room_id) REFERENCES guandan_score_rooms(id) ON DELETE CASCADE,
                    FOREIGN KEY(round_id) REFERENCES guandan_score_rounds(id) ON DELETE SET NULL,
                    FOREIGN KEY(proposal_id) REFERENCES guandan_score_proposals(id) ON DELETE SET NULL,
                    FOREIGN KEY(target_hand_id) REFERENCES guandan_score_hands(id) ON DELETE SET NULL,
                    FOREIGN KEY(actor_player_id) REFERENCES guandan_score_players(id) ON DELETE SET NULL
                );
                CREATE INDEX IF NOT EXISTS idx_guandan_score_rooms_owner_updated ON guandan_score_rooms(owner_id, updated_at DESC);
                CREATE INDEX IF NOT EXISTS idx_guandan_score_players_room ON guandan_score_players(room_id);
                CREATE INDEX IF NOT EXISTS idx_guandan_score_players_user ON guandan_score_players(user_id);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_guandan_score_players_active_seat
                    ON guandan_score_players(room_id, seat_index)
                    WHERE seat_index IS NOT NULL;
                CREATE UNIQUE INDEX IF NOT EXISTS idx_guandan_score_players_room_user
                    ON guandan_score_players(room_id, user_id)
                    WHERE user_id IS NOT NULL;
                CREATE INDEX IF NOT EXISTS idx_guandan_score_claim_requests_room_status ON guandan_score_claim_requests(room_id, status, id DESC);
                CREATE INDEX IF NOT EXISTS idx_guandan_score_rounds_room ON guandan_score_rounds(room_id, round_number ASC);
                CREATE INDEX IF NOT EXISTS idx_guandan_score_round_seats_player ON guandan_score_round_seats(player_id);
                CREATE INDEX IF NOT EXISTS idx_guandan_score_hands_round ON guandan_score_hands(round_id, hand_number ASC);
                CREATE UNIQUE INDEX IF NOT EXISTS idx_guandan_score_proposals_pending_room
                    ON guandan_score_proposals(room_id)
                    WHERE status = 'pending';
                CREATE INDEX IF NOT EXISTS idx_guandan_score_proposals_room ON guandan_score_proposals(room_id, id DESC);
                CREATE INDEX IF NOT EXISTS idx_guandan_score_audit_logs_room ON guandan_score_audit_logs(room_id, id DESC);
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
        'texas_holdem_online_hands', 'texas_holdem_actions', 'texas_holdem_rebuy_approvals',
        'invite_codes', 'invite_code_uses',
        'guandan_games', 'guandan_players', 'guandan_online_invites', 'guandan_online_hands', 'guandan_hand_records',
        'mahjong_games', 'mahjong_players', 'mahjong_links', 'mahjong_rounds', 'mahjong_rebuys',
        'mahjong_proposals', 'mahjong_proposal_votes', 'mahjong_audit_logs', 'mahjong_seat_claims',
        'guandan_score_rooms', 'guandan_score_players', 'guandan_score_claim_requests',
        'guandan_score_rounds', 'guandan_score_round_seats', 'guandan_score_hands',
        'guandan_score_proposals', 'guandan_score_proposal_confirmations', 'guandan_score_audit_logs',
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
