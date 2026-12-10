const {
    MULTIPLIER_RULES,
    MAX_EXTRA_DOUBLE_COUNT,
    SCORE_MODES,
    SPRING_TYPES,
    WINNER_CAMPS,
    buildSummary,
    calculateRound,
    calculateScoreChanges,
    toSafeInteger,
} = require('./dou-dizhu');

const MAX_BOMBS_PER_PLAYER = 9;

function parsePositiveId(value) {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
}

function autoGameName() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date()).filter(item => item.type !== 'literal').map(item => [item.type, item.value]));
    return `斗地主牌局 · ${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function normalizeGameInput(body) {
    const playerNames = body.playerNames;
    const initialScores = body.initialScores;
    const defaultBaseScore = toSafeInteger(body.defaultBaseScore);
    if (!Array.isArray(playerNames) || playerNames.length !== 3) return { error: '请填写三位玩家昵称' };
    if (!Array.isArray(initialScores) || initialScores.length !== 3) return { error: '请填写三位玩家初始积分' };
    const names = playerNames.map(value => typeof value === 'string' ? value.trim() : '');
    if (names.some(name => !name || Array.from(name).length > 20)) return { error: '玩家昵称不能为空且不能超过 20 个字符' };
    const normalizedNames = names.map(name => name.toLocaleLowerCase('zh-CN'));
    if (new Set(normalizedNames).size !== names.length) return { error: '三位玩家昵称不能重复' };
    const scores = initialScores.map(toSafeInteger);
    if (scores.some(value => value === null)) return { error: '初始积分必须为整数' };
    if (!defaultBaseScore || defaultBaseScore < 1) return { error: '默认底分必须为正整数' };
    if (!SCORE_MODES.has(body.scoreMode)) return { error: '积分模式无效' };
    if (!MULTIPLIER_RULES.has(body.bombRule) || !MULTIPLIER_RULES.has(body.springRule)) {
        return { error: '倍率规则无效' };
    }
    if (body.extraMultiplierEnabled !== undefined && typeof body.extraMultiplierEnabled !== 'boolean') {
        return { error: '额外翻倍设置无效' };
    }
    const extraMultiplierEnabled = body.extraMultiplierEnabled === true;
    if (extraMultiplierEnabled && body.scoreMode !== 'zero_sum') {
        return { error: '额外翻倍仅支持三人互补记分' };
    }
    return {
        value: {
            playerNames: names,
            initialScores: scores,
            defaultBaseScore,
            scoreMode: body.scoreMode,
            bombRule: body.bombRule,
            springRule: body.springRule,
            extraMultiplierEnabled,
        },
    };
}

function normalizeRoundInput(body, players, game, existingExtras = null) {
    const baseScore = toSafeInteger(body.baseScore);
    const landlordPlayerId = parsePositiveId(body.landlordPlayerId);
    const winnerCamp = body.winnerCamp;
    const springType = body.springType || 'none';
    const playerIds = new Set(players.map(player => Number(player.id)));
    if (!baseScore || baseScore < 1) return { error: '底分必须为正整数' };
    if (!landlordPlayerId || !playerIds.has(landlordPlayerId)) return { error: '请选择本把地主' };
    if (!WINNER_CAMPS.has(winnerCamp)) return { error: '请选择胜方阵营' };
    if (!SPRING_TYPES.has(springType)) return { error: '春天状态无效' };
    if (springType === 'spring' && winnerCamp !== 'landlord') return { error: '春天只适用于地主胜利' };
    if (springType === 'reverse_spring' && winnerCamp !== 'farmers') return { error: '反春天只适用于农民胜利' };
    if (!Array.isArray(body.bombs) || body.bombs.length !== players.length) return { error: '请填写全部玩家的炸弹次数' };
    const seen = new Set();
    const bombs = [];
    for (const item of body.bombs) {
        const playerId = parsePositiveId(item?.playerId ?? item?.player_id);
        const bombCount = toSafeInteger(item?.bombCount ?? item?.bomb_count);
        if (!playerId || !playerIds.has(playerId) || seen.has(playerId)) return { error: '炸弹记录与玩家不匹配' };
        if (bombCount === null || bombCount < 0 || bombCount > MAX_BOMBS_PER_PLAYER) {
            return { error: `每位玩家的炸弹次数必须为 0-${MAX_BOMBS_PER_PLAYER} 的整数` };
        }
        const extraProvided = item?.extraDoubleCount !== undefined || item?.extra_double_count !== undefined;
        const previousExtraCount = existingExtras?.get(playerId) ?? 0;
        const extraDoubleCount = extraProvided
            ? toSafeInteger(item?.extraDoubleCount ?? item?.extra_double_count)
            : previousExtraCount;
        if (extraDoubleCount === null || extraDoubleCount < 0 || extraDoubleCount > MAX_EXTRA_DOUBLE_COUNT) {
            return { error: `每位玩家的额外翻倍次数必须为 0-${MAX_EXTRA_DOUBLE_COUNT} 的整数` };
        }
        if (!Number(game.extra_multiplier_enabled) && extraDoubleCount !== previousExtraCount) {
            return { error: '牌局当前未允许额外翻倍，请先开启设置' };
        }
        seen.add(playerId);
        bombs.push({ playerId, bombCount, extraDoubleCount });
    }
    const calculated = calculateRound({
        baseScore,
        bombRule: game.bomb_rule,
        springRule: game.spring_rule,
        bombCounts: bombs.map(item => item.bombCount),
        springType,
    });
    if (calculated.error) return calculated;
    const scoring = calculateScoreChanges({
        players,
        landlordPlayerId,
        winnerCamp,
        unitScore: calculated.unit_score,
        scoreMode: game.score_mode,
        extraDoubleCounts: players.map(player => bombs.find(item => item.playerId === Number(player.id))?.extraDoubleCount || 0),
    });
    if (scoring.error) return scoring;
    return { value: { baseScore, landlordPlayerId, winnerCamp, springType, bombs } };
}

function registerDouDizhuRoutes(app, { db, requireLogin }) {
    const getOwnedGame = (gameId, userId) => db.prepare(`
        SELECT * FROM dou_dizhu_games WHERE id = ? AND owner_id = ?
    `).get(gameId, userId);
    // 线上对局的玩家（非创建者）也能查看总结。
    const getReadableGame = (gameId, userId) => db.prepare(`
        SELECT g.* FROM dou_dizhu_games g
        WHERE g.id = ? AND (g.owner_id = ? OR (g.play_mode = 'online' AND EXISTS (
            SELECT 1 FROM dou_dizhu_players p WHERE p.game_id = g.id AND p.user_id = ?
        )))
    `).get(gameId, userId, userId);
    const ONLINE_LOCKED = '线上对局的记录由系统自动生成，不能手动修改';

    const getDetail = (game) => {
        const players = db.prepare(`
            SELECT id, game_id, seat_index, name, initial_score
            FROM dou_dizhu_players WHERE game_id = ? ORDER BY seat_index ASC
        `).all(game.id);
        const rounds = db.prepare(`
            SELECT id, game_id, round_number, base_score, landlord_player_id, winner_camp, spring_type, created_at, updated_at
            FROM dou_dizhu_rounds WHERE game_id = ? ORDER BY round_number ASC
        `).all(game.id);
        const bombs = db.prepare(`
            SELECT b.round_id, b.player_id, b.bomb_count, b.extra_double_count
            FROM dou_dizhu_round_bombs b
            JOIN dou_dizhu_rounds r ON r.id = b.round_id
            WHERE r.game_id = ? ORDER BY b.player_id ASC
        `).all(game.id);
        const bombsByRound = new Map(rounds.map(round => [Number(round.id), []]));
        bombs.forEach(item => bombsByRound.get(Number(item.round_id))?.push(item));
        const withBombs = rounds.map(round => ({ ...round, bombs: bombsByRound.get(Number(round.id)) || [] }));
        const computed = buildSummary(players, withBombs, game);
        return { game, players, ...computed };
    };

    app.get('/dou-dizhu/games', requireLogin, (req, res) => {
        const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 50) : '';
        const games = db.prepare(`
            SELECT g.*,
                (SELECT COUNT(*) FROM dou_dizhu_rounds r WHERE r.game_id = g.id) AS round_count,
                (SELECT GROUP_CONCAT(name, ' / ') FROM (
                    SELECT name FROM dou_dizhu_players p WHERE p.game_id = g.id ORDER BY seat_index ASC
                )) AS player_names
            FROM dou_dizhu_games g
            WHERE (g.owner_id = ? OR (g.play_mode = 'online' AND EXISTS (
                SELECT 1 FROM dou_dizhu_players p WHERE p.game_id = g.id AND p.user_id = ?
            ))) AND (? = '' OR g.name LIKE '%' || ? || '%')
            ORDER BY g.updated_at DESC, g.id DESC
        `).all(req.userId, req.userId, query, query).map(game => ({ ...game, is_owner: Number(game.owner_id) === Number(req.userId) }));
        res.json(games);
    });

    app.post('/dou-dizhu/games', requireLogin, (req, res) => {
        const normalized = normalizeGameInput(req.body || {});
        if (normalized.error) return res.status(400).json({ error: normalized.error });
        const input = normalized.value;
        const gameId = db.transaction(() => {
            const created = db.prepare(`
                INSERT INTO dou_dizhu_games (
                    owner_id, name, default_base_score, score_mode, bomb_rule, spring_rule, extra_multiplier_enabled
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(
                req.userId, autoGameName(), input.defaultBaseScore, input.scoreMode,
                input.bombRule, input.springRule, input.extraMultiplierEnabled ? 1 : 0,
            );
            const insertPlayer = db.prepare(`
                INSERT INTO dou_dizhu_players (game_id, seat_index, name, initial_score) VALUES (?, ?, ?, ?)
            `);
            input.playerNames.forEach((name, index) => insertPlayer.run(created.lastInsertRowid, index, name, input.initialScores[index]));
            return Number(created.lastInsertRowid);
        })();
        res.status(201).json({ id: gameId });
    });

    app.get('/dou-dizhu/games/:gameId', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '牌局编号无效' });
        const game = getReadableGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '牌局不存在或无权限访问' });
        res.json(getDetail(game));
    });

    const ensureEditableGame = (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) { res.status(400).json({ error: '牌局编号无效' }); return null; }
        const game = getOwnedGame(gameId, req.userId);
        if (!game) { res.status(404).json({ error: '牌局不存在或无权限访问' }); return null; }
        if (game.play_mode === 'online') { res.status(409).json({ error: ONLINE_LOCKED }); return null; }
        if (game.status === 'settled') { res.status(409).json({ error: '牌局已结算，请先重新开启' }); return null; }
        return { gameId, game };
    };

    app.put('/dou-dizhu/games/:gameId', requireLogin, (req, res) => {
        const owned = ensureEditableGame(req, res);
        if (!owned) return;
        if (typeof req.body?.extraMultiplierEnabled !== 'boolean') {
            return res.status(400).json({ error: '额外翻倍设置无效' });
        }
        if (req.body.extraMultiplierEnabled && owned.game.score_mode !== 'zero_sum') {
            return res.status(400).json({ error: '额外翻倍仅支持三人互补记分' });
        }
        db.prepare(`
            UPDATE dou_dizhu_games
            SET extra_multiplier_enabled = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(req.body.extraMultiplierEnabled ? 1 : 0, owned.gameId);
        res.json({ success: true, extra_multiplier_enabled: req.body.extraMultiplierEnabled ? 1 : 0 });
    });

    app.post('/dou-dizhu/games/:gameId/rounds', requireLogin, (req, res) => {
        const owned = ensureEditableGame(req, res);
        if (!owned) return;
        const players = db.prepare(`SELECT id, seat_index, name, initial_score FROM dou_dizhu_players WHERE game_id = ? ORDER BY seat_index`).all(owned.gameId);
        const normalized = normalizeRoundInput(req.body || {}, players, owned.game);
        if (normalized.error) return res.status(400).json({ error: normalized.error });
        const input = normalized.value;
        const roundId = db.transaction(() => {
            const nextNumber = db.prepare(`SELECT COALESCE(MAX(round_number), 0) + 1 AS value FROM dou_dizhu_rounds WHERE game_id = ?`).get(owned.gameId).value;
            const round = db.prepare(`
                INSERT INTO dou_dizhu_rounds (game_id, round_number, base_score, landlord_player_id, winner_camp, spring_type)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(owned.gameId, nextNumber, input.baseScore, input.landlordPlayerId, input.winnerCamp, input.springType);
            const insertBomb = db.prepare(`
                INSERT INTO dou_dizhu_round_bombs (round_id, player_id, bomb_count, extra_double_count)
                VALUES (?, ?, ?, ?)
            `);
            input.bombs.forEach(item => insertBomb.run(
                round.lastInsertRowid, item.playerId, item.bombCount, item.extraDoubleCount,
            ));
            db.prepare(`UPDATE dou_dizhu_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(owned.gameId);
            return Number(round.lastInsertRowid);
        })();
        res.status(201).json({ id: roundId });
    });

    app.put('/dou-dizhu/games/:gameId/rounds/:roundId', requireLogin, (req, res) => {
        const owned = ensureEditableGame(req, res);
        const roundId = parsePositiveId(req.params.roundId);
        if (!owned || !roundId) return !roundId ? res.status(400).json({ error: '牌局或记录编号无效' }) : undefined;
        const round = db.prepare(`SELECT id FROM dou_dizhu_rounds WHERE id = ? AND game_id = ?`).get(roundId, owned.gameId);
        if (!round) return res.status(404).json({ error: '该把记录不存在' });
        const players = db.prepare(`SELECT id, seat_index, name, initial_score FROM dou_dizhu_players WHERE game_id = ? ORDER BY seat_index`).all(owned.gameId);
        const existingExtras = new Map(db.prepare(`
            SELECT player_id, extra_double_count FROM dou_dizhu_round_bombs WHERE round_id = ?
        `).all(roundId).map(item => [Number(item.player_id), Number(item.extra_double_count || 0)]));
        const normalized = normalizeRoundInput(req.body || {}, players, owned.game, existingExtras);
        if (normalized.error) return res.status(400).json({ error: normalized.error });
        const input = normalized.value;
        db.transaction(() => {
            db.prepare(`
                UPDATE dou_dizhu_rounds
                SET base_score = ?, landlord_player_id = ?, winner_camp = ?, spring_type = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(input.baseScore, input.landlordPlayerId, input.winnerCamp, input.springType, roundId);
            const updateBomb = db.prepare(`
                UPDATE dou_dizhu_round_bombs
                SET bomb_count = ?, extra_double_count = ?
                WHERE round_id = ? AND player_id = ?
            `);
            input.bombs.forEach(item => updateBomb.run(item.bombCount, item.extraDoubleCount, roundId, item.playerId));
            db.prepare(`UPDATE dou_dizhu_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(owned.gameId);
        })();
        res.json({ success: true });
    });

    app.delete('/dou-dizhu/games/:gameId/rounds/:roundId', requireLogin, (req, res) => {
        const owned = ensureEditableGame(req, res);
        const roundId = parsePositiveId(req.params.roundId);
        if (!owned || !roundId) return !roundId ? res.status(400).json({ error: '牌局或记录编号无效' }) : undefined;
        const deleted = db.transaction(() => {
            const result = db.prepare(`DELETE FROM dou_dizhu_rounds WHERE id = ? AND game_id = ?`).run(roundId, owned.gameId);
            if (result.changes) db.prepare(`UPDATE dou_dizhu_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(owned.gameId);
            return result.changes;
        })();
        if (!deleted) return res.status(404).json({ error: '该把记录不存在' });
        res.json({ success: true });
    });

    app.post('/dou-dizhu/games/:gameId/settle', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '牌局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '牌局不存在或无权限访问' });
        if (game.play_mode === 'online') return res.status(409).json({ error: '线上对局请在牌桌里结束' });
        db.prepare(`UPDATE dou_dizhu_games SET status = 'settled', settled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
        res.json({ success: true });
    });

    app.post('/dou-dizhu/games/:gameId/reopen', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '牌局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '牌局不存在或无权限访问' });
        if (game.play_mode === 'online') return res.status(409).json({ error: '线上对局请在牌桌里结束' });
        db.prepare(`UPDATE dou_dizhu_games SET status = 'active', settled_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
        res.json({ success: true });
    });

    app.delete('/dou-dizhu/games/:gameId', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '牌局编号无效' });
        const deleted = db.prepare(`DELETE FROM dou_dizhu_games WHERE id = ? AND owner_id = ?`).run(gameId, req.userId);
        if (!deleted.changes) return res.status(404).json({ error: '牌局不存在或无权限访问' });
        res.json({ success: true });
    });
}

module.exports = { registerDouDizhuRoutes };
