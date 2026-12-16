CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    nickname TEXT,
    allow_friend_requests INTEGER NOT NULL DEFAULT 1 CHECK (allow_friend_requests IN (0, 1)),
    invite_quota_override INTEGER CHECK (invite_quota_override IS NULL OR (invite_quota_override >= 0 AND invite_quota_override <= 1000)),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_login_at DATETIME
);

CREATE TABLE IF NOT EXISTS user_memberships (
    user_id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('timed', 'lifetime')),
    started_at DATETIME NOT NULL,
    expires_at DATETIME,
    revoked_at DATETIME,
    updated_by_user_id INTEGER,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (kind = 'timed' AND expires_at IS NOT NULL)
        OR (kind = 'lifetime' AND expires_at IS NULL)
    ),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(updated_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS stock_cost_books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    market TEXT NOT NULL CHECK (market IN ('CN', 'HK', 'US', 'OTHER')),
    symbol TEXT NOT NULL,
    name TEXT NOT NULL,
    currency TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE(owner_id, market, symbol)
);

CREATE TABLE IF NOT EXISTS stock_cost_operations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_id INTEGER NOT NULL,
    operation_type TEXT NOT NULL CHECK (operation_type IN ('split', 'merge')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'undone')),
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    undone_at DATETIME,
    FOREIGN KEY(book_id) REFERENCES stock_cost_books(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS stock_cost_positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    fixed_quantity TEXT NOT NULL,
    opening_quantity TEXT NOT NULL DEFAULT '0',
    opening_total_buy TEXT NOT NULL DEFAULT '0',
    opening_total_sell TEXT NOT NULL DEFAULT '0',
    opening_profit_rate_basis TEXT NOT NULL DEFAULT '0',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed', 'transformed')),
    created_from_operation_id INTEGER,
    closed_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(book_id) REFERENCES stock_cost_books(id) ON DELETE CASCADE,
    FOREIGN KEY(created_from_operation_id) REFERENCES stock_cost_operations(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS stock_cost_trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    position_id INTEGER NOT NULL,
    sequence_no INTEGER NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
    price TEXT NOT NULL,
    traded_at DATETIME NOT NULL,
    note TEXT,
    entry_source TEXT NOT NULL DEFAULT 'manual' CHECK (entry_source IN ('manual', 'close')),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(position_id) REFERENCES stock_cost_positions(id) ON DELETE CASCADE,
    UNIQUE(position_id, sequence_no)
);

CREATE TABLE IF NOT EXISTS stock_cost_lineage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    operation_id INTEGER NOT NULL,
    source_position_id INTEGER NOT NULL,
    target_position_id INTEGER NOT NULL,
    transferred_quantity TEXT NOT NULL,
    transferred_total_buy TEXT NOT NULL,
    transferred_total_sell TEXT NOT NULL,
    transferred_profit_rate_basis TEXT NOT NULL,
    FOREIGN KEY(operation_id) REFERENCES stock_cost_operations(id) ON DELETE CASCADE,
    FOREIGN KEY(source_position_id) REFERENCES stock_cost_positions(id) ON DELETE CASCADE,
    FOREIGN KEY(target_position_id) REFERENCES stock_cost_positions(id) ON DELETE CASCADE,
    UNIQUE(operation_id, source_position_id, target_position_id)
);

CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    owner_id INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS persons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    activity_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    weight REAL DEFAULT 1.0,
    FOREIGN KEY(activity_id) REFERENCES activities(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    activity_id INTEGER NOT NULL,
    person_id INTEGER NOT NULL,
    amount REAL NOT NULL,
    note TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(activity_id) REFERENCES activities(id) ON DELETE CASCADE,
    FOREIGN KEY(person_id) REFERENCES persons(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS configs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS config_persons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    config_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    weight REAL DEFAULT 1.0,
    FOREIGN KEY(config_id) REFERENCES configs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS share_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    activity_id INTEGER NOT NULL,
    token TEXT UNIQUE NOT NULL,
    expires_at DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(activity_id) REFERENCES activities(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS big_two_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    player_count INTEGER NOT NULL CHECK (player_count BETWEEN 2 AND 4),
    score_mode TEXT NOT NULL CHECK (score_mode IN ('manual', 'rules')),
    rules_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled')),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    settled_at DATETIME,
    play_mode TEXT NOT NULL DEFAULT 'offline' CHECK (play_mode IN ('offline', 'online')),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
    online_turn_seconds INTEGER CHECK (online_turn_seconds IS NULL OR online_turn_seconds IN (15, 30, 60)),
    online_allow_guests INTEGER NOT NULL DEFAULT 1 CHECK (online_allow_guests IN (0, 1)),
    online_status TEXT CHECK (online_status IS NULL OR online_status IN ('lobby', 'playing')),
    online_paused_at_ms INTEGER,
    online_paused_by TEXT,
    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS big_two_players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    seat_index INTEGER NOT NULL CHECK (seat_index BETWEEN 0 AND 3),
    name TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    participant_token_hash TEXT,
    is_bot INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1)),
    bot_level TEXT CHECK (bot_level IS NULL OR bot_level IN ('easy', 'normal', 'hard')),
    auto_play INTEGER NOT NULL DEFAULT 0 CHECK (auto_play IN (0, 1)),
    ready INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0, 1)),
    last_seen_ms INTEGER,
    FOREIGN KEY(game_id) REFERENCES big_two_games(id) ON DELETE CASCADE,
    UNIQUE(game_id, seat_index)
);

CREATE TABLE IF NOT EXISTS big_two_rounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    round_number INTEGER NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(game_id) REFERENCES big_two_games(id) ON DELETE CASCADE,
    UNIQUE(game_id, round_number)
);

CREATE TABLE IF NOT EXISTS big_two_round_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    round_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    remaining_cards INTEGER NOT NULL CHECK (remaining_cards BETWEEN 0 AND 999),
    caught_twos INTEGER NOT NULL DEFAULT 0 CHECK (caught_twos BETWEEN 0 AND 4),
    FOREIGN KEY(round_id) REFERENCES big_two_rounds(id) ON DELETE CASCADE,
    FOREIGN KEY(player_id) REFERENCES big_two_players(id) ON DELETE CASCADE,
    UNIQUE(round_id, player_id)
);

CREATE TABLE IF NOT EXISTS big_two_summary_shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    token TEXT NOT NULL UNIQUE,
    expires_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(game_id) REFERENCES big_two_games(id) ON DELETE CASCADE,
    FOREIGN KEY(player_id) REFERENCES big_two_players(id) ON DELETE CASCADE,
    UNIQUE(game_id, player_id)
);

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

CREATE TABLE IF NOT EXISTS dou_dizhu_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    default_base_score INTEGER NOT NULL CHECK (default_base_score > 0),
    score_mode TEXT NOT NULL CHECK (score_mode IN ('winner_only', 'zero_sum')),
    bomb_rule TEXT NOT NULL CHECK (bomb_rule IN ('add_base', 'double')),
    spring_rule TEXT NOT NULL CHECK (spring_rule IN ('add_base', 'double')),
    extra_multiplier_enabled INTEGER NOT NULL DEFAULT 0 CHECK (extra_multiplier_enabled IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'settled')),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    settled_at DATETIME,
    play_mode TEXT NOT NULL DEFAULT 'offline' CHECK (play_mode IN ('offline', 'online')),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
    online_variant TEXT CHECK (online_variant IS NULL OR online_variant IN ('classic', 'laizi', 'no_shuffle')),
    online_turn_seconds INTEGER CHECK (online_turn_seconds IS NULL OR online_turn_seconds IN (15, 30, 60)),
    online_allow_guests INTEGER NOT NULL DEFAULT 1 CHECK (online_allow_guests IN (0, 1)),
    online_status TEXT CHECK (online_status IS NULL OR online_status IN ('lobby', 'playing')),
    online_paused_at_ms INTEGER,
    online_paused_by TEXT,
    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS dou_dizhu_players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    seat_index INTEGER NOT NULL CHECK (seat_index BETWEEN 0 AND 2),
    name TEXT NOT NULL,
    initial_score INTEGER NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    participant_token_hash TEXT,
    is_bot INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1)),
    bot_level TEXT CHECK (bot_level IS NULL OR bot_level IN ('easy', 'normal', 'hard')),
    auto_play INTEGER NOT NULL DEFAULT 0 CHECK (auto_play IN (0, 1)),
    ready INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0, 1)),
    last_seen_ms INTEGER,
    FOREIGN KEY(game_id) REFERENCES dou_dizhu_games(id) ON DELETE CASCADE,
    UNIQUE(game_id, seat_index)
);

CREATE TABLE IF NOT EXISTS dou_dizhu_rounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    round_number INTEGER NOT NULL,
    base_score INTEGER NOT NULL CHECK (base_score > 0),
    landlord_player_id INTEGER NOT NULL,
    winner_camp TEXT NOT NULL CHECK (winner_camp IN ('landlord', 'farmers')),
    spring_type TEXT NOT NULL DEFAULT 'none' CHECK (spring_type IN ('none', 'spring', 'reverse_spring')),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(game_id) REFERENCES dou_dizhu_games(id) ON DELETE CASCADE,
    FOREIGN KEY(landlord_player_id) REFERENCES dou_dizhu_players(id) ON DELETE CASCADE,
    UNIQUE(game_id, round_number)
);

CREATE TABLE IF NOT EXISTS dou_dizhu_round_bombs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    round_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    bomb_count INTEGER NOT NULL DEFAULT 0 CHECK (bomb_count >= 0),
    extra_double_count INTEGER NOT NULL DEFAULT 0 CHECK (extra_double_count BETWEEN 0 AND 9),
    FOREIGN KEY(round_id) REFERENCES dou_dizhu_rounds(id) ON DELETE CASCADE,
    FOREIGN KEY(player_id) REFERENCES dou_dizhu_players(id) ON DELETE CASCADE,
    UNIQUE(round_id, player_id)
);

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

CREATE TABLE IF NOT EXISTS chinese_eight_ball_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    player_one_name TEXT NOT NULL,
    player_two_name TEXT NOT NULL,
    normal_score INTEGER NOT NULL CHECK (normal_score > 0),
    break_and_run_score INTEGER NOT NULL CHECK (break_and_run_score > 0),
    come_from_behind_score INTEGER NOT NULL CHECK (come_from_behind_score > 0),
    end_mode TEXT NOT NULL DEFAULT 'none' CHECK (end_mode IN ('none', 'race_to_score')),
    race_target INTEGER CHECK (race_target IS NULL OR race_target > 0),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
    timer_elapsed_ms INTEGER NOT NULL DEFAULT 0 CHECK (timer_elapsed_ms >= 0),
    timer_started_at_ms INTEGER CHECK (timer_started_at_ms IS NULL OR timer_started_at_ms > 0),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME,
    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE,
    CHECK ((end_mode = 'none' AND race_target IS NULL) OR (end_mode = 'race_to_score' AND race_target IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS chinese_eight_ball_score_events (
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

CREATE TABLE IF NOT EXISTS chase_score_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    player_count INTEGER NOT NULL CHECK (player_count IN (2, 3)),
    score_mode TEXT NOT NULL CHECK (score_mode IN ('individual', 'zero_sum')),
    normal_win_score INTEGER NOT NULL CHECK (normal_win_score > 0),
    small_gold_score INTEGER NOT NULL CHECK (small_gold_score > 0),
    big_gold_score INTEGER NOT NULL CHECK (big_gold_score > 0),
    golden_nine_score INTEGER NOT NULL CHECK (golden_nine_score > 0),
    foul_score INTEGER NOT NULL CHECK (foul_score > 0),
    multiplier_enabled INTEGER NOT NULL DEFAULT 0 CHECK (multiplier_enabled IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
    timer_elapsed_ms INTEGER NOT NULL DEFAULT 0 CHECK (timer_elapsed_ms >= 0),
    timer_started_at_ms INTEGER CHECK (timer_started_at_ms IS NULL OR timer_started_at_ms > 0),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME,
    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS chase_score_players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    player_index INTEGER NOT NULL CHECK (player_index IN (0, 1, 2)),
    name TEXT NOT NULL,
    initial_score INTEGER NOT NULL,
    FOREIGN KEY(game_id) REFERENCES chase_score_games(id) ON DELETE CASCADE,
    UNIQUE(game_id, player_index)
);

CREATE TABLE IF NOT EXISTS chase_score_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    actor_player_id INTEGER NOT NULL,
    score_type TEXT NOT NULL CHECK (score_type IN ('normal_win', 'small_gold', 'big_gold', 'golden_nine', 'foul')),
    score_mode TEXT NOT NULL CHECK (score_mode IN ('individual', 'zero_sum')),
    base_score INTEGER NOT NULL CHECK (base_score > 0),
    multiplier INTEGER NOT NULL DEFAULT 1 CHECK (multiplier > 0),
    is_manual INTEGER NOT NULL DEFAULT 0 CHECK (is_manual IN (0, 1)),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(game_id) REFERENCES chase_score_games(id) ON DELETE CASCADE,
    FOREIGN KEY(actor_player_id) REFERENCES chase_score_players(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS chase_score_event_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    score_delta INTEGER NOT NULL CHECK (score_delta <> 0),
    FOREIGN KEY(event_id) REFERENCES chase_score_events(id) ON DELETE CASCADE,
    FOREIGN KEY(player_id) REFERENCES chase_score_players(id) ON DELETE CASCADE,
    UNIQUE(event_id, player_id)
);

CREATE TABLE IF NOT EXISTS texas_holdem_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    seat_count INTEGER NOT NULL CHECK (seat_count BETWEEN 2 AND 10),
    initial_stack INTEGER NOT NULL CHECK (initial_stack > 0),
    small_blind INTEGER NOT NULL CHECK (small_blind > 0),
    big_blind INTEGER NOT NULL CHECK (big_blind > small_blind),
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'active', 'settled')),
    button_seat INTEGER NOT NULL DEFAULT 0 CHECK (button_seat BETWEEN 0 AND 9),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at DATETIME,
    settled_at DATETIME,
    play_mode TEXT NOT NULL DEFAULT 'offline' CHECK (play_mode IN ('offline', 'online')),
    action_timeout_seconds INTEGER NOT NULL DEFAULT 30 CHECK (action_timeout_seconds IN (15, 30, 60)),
    guest_can_sit INTEGER NOT NULL DEFAULT 1 CHECK (guest_can_sit IN (0, 1)),
    online_next_hand_at INTEGER,
    online_paused_at INTEGER,
    -- 玩法：holdem 标准；short_deck 短牌（仅线上，small_blind 存前注、big_blind 存按钮盲）
    game_variant TEXT NOT NULL DEFAULT 'holdem' CHECK (game_variant IN ('holdem', 'short_deck')),
    FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS texas_holdem_invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL UNIQUE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at DATETIME,
    FOREIGN KEY(game_id) REFERENCES texas_holdem_games(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS texas_holdem_participants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    user_id INTEGER,
    name TEXT NOT NULL,
    participant_token_hash TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'spectator' CHECK (status IN ('spectator', 'seated')),
    current_stack INTEGER NOT NULL DEFAULT 0 CHECK (current_stack >= 0),
    total_buy_in INTEGER NOT NULL DEFAULT 0 CHECK (total_buy_in >= 0),
    last_seen_at DATETIME,
    joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_bot INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1)),
    bot_level TEXT CHECK (bot_level IS NULL OR bot_level IN ('easy', 'normal', 'hard')),
    FOREIGN KEY(game_id) REFERENCES texas_holdem_games(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE(game_id, user_id)
);

CREATE TABLE IF NOT EXISTS texas_holdem_seats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    seat_index INTEGER NOT NULL CHECK (seat_index BETWEEN 0 AND 9),
    participant_id INTEGER UNIQUE,
    user_id INTEGER,
    name TEXT,
    participant_token_hash TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'empty' CHECK (status IN ('empty', 'seated', 'waiting', 'left')),
    current_stack INTEGER NOT NULL DEFAULT 0 CHECK (current_stack >= 0),
    total_buy_in INTEGER NOT NULL DEFAULT 0 CHECK (total_buy_in >= 0),
    leave_requested INTEGER NOT NULL DEFAULT 0 CHECK (leave_requested IN (0, 1)),
    last_seen_at DATETIME,
    joined_at DATETIME,
    left_at DATETIME,
    timeout_streak INTEGER NOT NULL DEFAULT 0 CHECK (timeout_streak >= 0),
    rebuy_requested_at INTEGER,
    FOREIGN KEY(game_id) REFERENCES texas_holdem_games(id) ON DELETE CASCADE,
    FOREIGN KEY(participant_id) REFERENCES texas_holdem_participants(id) ON DELETE SET NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE(game_id, seat_index),
    UNIQUE(game_id, user_id)
);

CREATE TABLE IF NOT EXISTS texas_holdem_hands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    hand_number INTEGER NOT NULL,
    button_seat INTEGER NOT NULL CHECK (button_seat BETWEEN 0 AND 9),
    status TEXT NOT NULL CHECK (status IN ('preflop', 'street_review', 'flop', 'turn', 'river', 'take_entry', 'take_review', 'completed', 'bankroll_decision')),
    current_street TEXT NOT NULL CHECK (current_street IN ('preflop', 'flop', 'turn', 'river')),
    phase_revision INTEGER NOT NULL DEFAULT 0 CHECK (phase_revision >= 0),
    pot_snapshot_json TEXT NOT NULL DEFAULT '[]',
    take_allocations_json TEXT NOT NULL DEFAULT '[]',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME,
    FOREIGN KEY(game_id) REFERENCES texas_holdem_games(id) ON DELETE CASCADE,
    UNIQUE(game_id, hand_number)
);

CREATE TABLE IF NOT EXISTS texas_holdem_hand_players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hand_id INTEGER NOT NULL,
    seat_id INTEGER NOT NULL,
    participant_id INTEGER NOT NULL,
    starting_stack INTEGER NOT NULL CHECK (starting_stack >= 0),
    ending_stack INTEGER,
    folded INTEGER NOT NULL DEFAULT 0 CHECK (folded IN (0, 1)),
    FOREIGN KEY(hand_id) REFERENCES texas_holdem_hands(id) ON DELETE CASCADE,
    FOREIGN KEY(seat_id) REFERENCES texas_holdem_seats(id) ON DELETE CASCADE,
    FOREIGN KEY(participant_id) REFERENCES texas_holdem_participants(id) ON DELETE RESTRICT,
    UNIQUE(hand_id, seat_id)
);

CREATE TABLE IF NOT EXISTS texas_holdem_street_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hand_id INTEGER NOT NULL,
    seat_id INTEGER NOT NULL,
    street TEXT NOT NULL CHECK (street IN ('preflop', 'flop', 'turn', 'river')),
    forced_amount INTEGER NOT NULL DEFAULT 0 CHECK (forced_amount >= 0),
    contribution INTEGER NOT NULL DEFAULT 0 CHECK (contribution >= 0),
    folded INTEGER NOT NULL DEFAULT 0 CHECK (folded IN (0, 1)),
    submitted INTEGER NOT NULL DEFAULT 0 CHECK (submitted IN (0, 1)),
    confirmed INTEGER NOT NULL DEFAULT 0 CHECK (confirmed IN (0, 1)),
    decision TEXT CHECK (decision IN ('next', 'take')),
    is_forced_blind INTEGER NOT NULL DEFAULT 0 CHECK (is_forced_blind IN (0, 1)),
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(hand_id) REFERENCES texas_holdem_hands(id) ON DELETE CASCADE,
    FOREIGN KEY(seat_id) REFERENCES texas_holdem_seats(id) ON DELETE CASCADE,
    UNIQUE(hand_id, seat_id, street)
);

CREATE TABLE IF NOT EXISTS texas_holdem_take_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hand_id INTEGER NOT NULL,
    seat_id INTEGER NOT NULL,
    amount INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
    submitted INTEGER NOT NULL DEFAULT 0 CHECK (submitted IN (0, 1)),
    confirmed INTEGER NOT NULL DEFAULT 0 CHECK (confirmed IN (0, 1)),
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(hand_id) REFERENCES texas_holdem_hands(id) ON DELETE CASCADE,
    FOREIGN KEY(seat_id) REFERENCES texas_holdem_seats(id) ON DELETE CASCADE,
    UNIQUE(hand_id, seat_id)
);

CREATE TABLE IF NOT EXISTS texas_holdem_stack_adjustments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hand_id INTEGER NOT NULL,
    seat_id INTEGER NOT NULL,
    proposed_stack INTEGER NOT NULL CHECK (proposed_stack >= 0),
    submitted INTEGER NOT NULL DEFAULT 1 CHECK (submitted IN (0, 1)),
    confirmed INTEGER NOT NULL DEFAULT 0 CHECK (confirmed IN (0, 1)),
    applied INTEGER NOT NULL DEFAULT 0 CHECK (applied IN (0, 1)),
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(hand_id) REFERENCES texas_holdem_hands(id) ON DELETE CASCADE,
    FOREIGN KEY(seat_id) REFERENCES texas_holdem_seats(id) ON DELETE CASCADE,
    UNIQUE(hand_id, seat_id)
);

CREATE TABLE IF NOT EXISTS texas_holdem_loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    hand_id INTEGER,
    borrower_seat_id INTEGER NOT NULL,
    lender_seat_id INTEGER NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    borrower_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (borrower_confirmed IN (0, 1)),
    lender_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (lender_confirmed IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled')),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    confirmed_at DATETIME,
    FOREIGN KEY(game_id) REFERENCES texas_holdem_games(id) ON DELETE CASCADE,
    FOREIGN KEY(hand_id) REFERENCES texas_holdem_hands(id) ON DELETE SET NULL,
    FOREIGN KEY(borrower_seat_id) REFERENCES texas_holdem_seats(id) ON DELETE CASCADE,
    FOREIGN KEY(lender_seat_id) REFERENCES texas_holdem_seats(id) ON DELETE CASCADE,
    CHECK (borrower_seat_id <> lender_seat_id)
);

CREATE TABLE IF NOT EXISTS texas_holdem_loan_confirmations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loan_id INTEGER NOT NULL,
    seat_id INTEGER NOT NULL,
    confirmed INTEGER NOT NULL DEFAULT 0 CHECK (confirmed IN (0, 1)),
    confirmed_at DATETIME,
    FOREIGN KEY(loan_id) REFERENCES texas_holdem_loans(id) ON DELETE CASCADE,
    FOREIGN KEY(seat_id) REFERENCES texas_holdem_seats(id) ON DELETE CASCADE,
    UNIQUE(loan_id, seat_id)
);

CREATE TABLE IF NOT EXISTS texas_holdem_bankroll_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hand_id INTEGER NOT NULL,
    seat_id INTEGER NOT NULL,
    choice TEXT NOT NULL CHECK (choice IN ('end', 'topup')),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(hand_id) REFERENCES texas_holdem_hands(id) ON DELETE CASCADE,
    FOREIGN KEY(seat_id) REFERENCES texas_holdem_seats(id) ON DELETE CASCADE,
    UNIQUE(hand_id, seat_id)
);

CREATE TABLE IF NOT EXISTS texas_holdem_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    hand_id INTEGER,
    revision INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    actor_user_id INTEGER,
    actor_seat_id INTEGER,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(game_id) REFERENCES texas_holdem_games(id) ON DELETE CASCADE,
    FOREIGN KEY(hand_id) REFERENCES texas_holdem_hands(id) ON DELETE SET NULL,
    FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY(actor_seat_id) REFERENCES texas_holdem_seats(id) ON DELETE SET NULL
);

-- 线上对局每手的完整引擎状态（含牌堆与全部底牌），只在服务端读取，对外必须经按座位裁剪的视图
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

-- 线上对局公开行动日志（不含任何底牌）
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

CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT UNIQUE NOT NULL,
    user_agent TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS friend_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    receiver_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    responded_at DATETIME,
    CHECK (sender_id <> receiver_id),
    FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(receiver_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS friendships (
    user_low_id INTEGER NOT NULL,
    user_high_id INTEGER NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(user_low_id, user_high_id),
    CHECK (user_low_id < user_high_id),
    FOREIGN KEY(user_low_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(user_high_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_blocks (
    blocker_id INTEGER NOT NULL,
    blocked_id INTEGER NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id),
    FOREIGN KEY(blocker_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(blocked_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipient_id INTEGER NOT NULL,
    actor_id INTEGER,
    type TEXT NOT NULL,
    entity_type TEXT,
    entity_id INTEGER,
    data TEXT,
    read_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(recipient_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER,
    target_user_id INTEGER,
    action TEXT NOT NULL,
    metadata TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY(target_user_id) REFERENCES users(id) ON DELETE SET NULL
);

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

-- 掼蛋线上对局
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

-- 麻将通用零和记分台（v22: mahjong_scoring）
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
    -- 刻意不设 >= 0 约束：麻将筹码允许余额为负（标红提示补码，不卡牌局）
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

-- 掼蛋线下记分（v23: guandan_score）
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

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_memberships_expires_at ON user_memberships(expires_at);
CREATE INDEX IF NOT EXISTS idx_stock_cost_books_owner_status ON stock_cost_books(owner_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_cost_positions_book_status ON stock_cost_positions(book_id, status, id);
CREATE INDEX IF NOT EXISTS idx_stock_cost_trades_position_sequence ON stock_cost_trades(position_id, sequence_no);
CREATE INDEX IF NOT EXISTS idx_stock_cost_operations_book ON stock_cost_operations(book_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_stock_cost_lineage_source ON stock_cost_lineage(source_position_id, operation_id);
CREATE INDEX IF NOT EXISTS idx_stock_cost_lineage_target ON stock_cost_lineage(target_position_id, operation_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_friend_requests_receiver_status ON friend_requests(receiver_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_friend_requests_sender_status ON friend_requests(sender_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_friend_requests_pending_pair
ON friend_requests(
    CASE WHEN sender_id < receiver_id THEN sender_id ELSE receiver_id END,
    CASE WHEN sender_id < receiver_id THEN receiver_id ELSE sender_id END
)
WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(recipient_id, read_at, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_texas_holdem_games_owner_updated ON texas_holdem_games(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_texas_holdem_seats_game_status ON texas_holdem_seats(game_id, status, seat_index);
CREATE INDEX IF NOT EXISTS idx_texas_holdem_hands_game_number ON texas_holdem_hands(game_id, hand_number DESC);
CREATE INDEX IF NOT EXISTS idx_texas_holdem_entries_hand_street ON texas_holdem_street_entries(hand_id, street, seat_id);
CREATE INDEX IF NOT EXISTS idx_texas_holdem_events_game_revision ON texas_holdem_events(game_id, revision DESC);
CREATE INDEX IF NOT EXISTS idx_texas_holdem_actions_game_participant ON texas_holdem_actions(game_id, participant_id);
CREATE INDEX IF NOT EXISTS idx_invite_codes_creator_created ON invite_codes(created_by_user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_invite_code_uses_code ON invite_code_uses(invite_code_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_guandan_games_owner_updated ON guandan_games(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_guandan_players_user ON guandan_players(user_id);
CREATE INDEX IF NOT EXISTS idx_guandan_online_invites_game ON guandan_online_invites(game_id);
CREATE INDEX IF NOT EXISTS idx_guandan_online_hands_game ON guandan_online_hands(game_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_guandan_hand_records_game ON guandan_hand_records(game_id, hand_number ASC);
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
