// 功能中心汇总接口：只读查询各模块中当前用户拥有的未结束牌局，供“进行中”栏快速继续。
// 可见范围与各模块列表接口一致（owner_id），不修改任何模块数据。

const IN_PROGRESS_LIMIT = 12;

const IN_PROGRESS_SQL = `
    SELECT * FROM (
        SELECT 'big-two' AS module, g.id, g.name, g.status, g.updated_at,
            (SELECT COUNT(*) FROM big_two_rounds r WHERE r.game_id = g.id) AS round_count
        FROM big_two_games g WHERE g.owner_id = @userId AND g.status = 'active'
        UNION ALL
        SELECT 'dou-dizhu', g.id, g.name, g.status, g.updated_at,
            (SELECT COUNT(*) FROM dou_dizhu_rounds r WHERE r.game_id = g.id)
        FROM dou_dizhu_games g WHERE g.owner_id = @userId AND g.status = 'active'
        UNION ALL
        SELECT 'texas-holdem', g.id, g.name, g.status, g.updated_at,
            (SELECT COUNT(*) FROM texas_holdem_hands h WHERE h.game_id = g.id AND h.status = 'completed')
        FROM texas_holdem_games g WHERE g.owner_id = @userId AND g.status IN ('waiting', 'active')
        UNION ALL
        SELECT 'chinese-eight-ball', g.id, g.name, g.status, g.updated_at, NULL
        FROM chinese_eight_ball_games g WHERE g.owner_id = @userId AND g.status = 'active'
        UNION ALL
        SELECT 'chase-score', g.id, g.name, g.status, g.updated_at, NULL
        FROM chase_score_games g WHERE g.owner_id = @userId AND g.status = 'active'
        UNION ALL
        SELECT 'guandan', g.id, g.name, g.status, g.updated_at,
            (SELECT COUNT(*) FROM guandan_hand_records r WHERE r.game_id = g.id)
        FROM guandan_games g WHERE g.owner_id = @userId AND g.status IN ('lobby', 'playing')
        UNION ALL
        SELECT 'guandan-score', r.id, r.name, r.status, r.updated_at,
            (SELECT COUNT(*) FROM guandan_score_rounds rd WHERE rd.room_id = r.id)
        FROM guandan_score_rooms r
        WHERE r.status IN ('lobby', 'playing')
          AND (
              r.owner_id = @userId
              OR EXISTS (
                  SELECT 1 FROM guandan_score_players p
                  WHERE p.room_id = r.id AND p.user_id = @userId AND p.seat_index IS NOT NULL
              )
          )
        UNION ALL
        SELECT 'mahjong', g.id, g.name, g.status, g.updated_at,
            (SELECT COUNT(*) FROM mahjong_rounds r WHERE r.game_id = g.id AND r.status = 'committed')
        FROM mahjong_games g
        WHERE g.status IN ('waiting', 'active')
          AND (
              g.owner_id = @userId
              OR EXISTS (
                  SELECT 1 FROM mahjong_players p
                  WHERE p.game_id = g.id AND p.user_id = @userId
              )
          )
    )
    ORDER BY julianday(updated_at) DESC, module ASC, id DESC
    LIMIT @limit
`;

function registerDashboardRoutes(app, { db, requireLogin }) {
    const inProgressStatement = db.prepare(IN_PROGRESS_SQL);

    app.get('/dashboard/in-progress', requireLogin, (req, res) => {
        const games = inProgressStatement.all({ userId: req.userId, limit: IN_PROGRESS_LIMIT });
        res.json(games);
    });
}

module.exports = { registerDashboardRoutes, IN_PROGRESS_LIMIT };
