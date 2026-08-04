const {
    SCORE_MODES,
    SCORE_TYPES,
    buildSummary,
    getBaseScoreForType,
    toSafeInteger,
} = require('./chase-score');
const { freezeTimer, timerSnapshot } = require('./billiards-match-timer');

function parsePositiveId(value) {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
}

function autoGameName() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date()).filter(item => item.type !== 'literal').map(item => [item.type, item.value]));
    return `追分 · ${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function normalizeName(value, label, maxLength) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name || Array.from(name).length > maxLength) return { error: `${label}不能为空且不能超过 ${maxLength} 个字符` };
    return { value: name };
}

function normalizePositiveScore(value, label) {
    const score = toSafeInteger(value);
    if (!score || score < 1) return { error: `${label}必须为正整数` };
    return { value: score };
}

function normalizeGameInput(body, { expectedPlayerCount = null, allowAutoName = false } = {}) {
    const providedName = typeof body.name === 'string' ? body.name.trim() : '';
    const nameResult = providedName
        ? normalizeName(providedName, '球局名称', 50)
        : (allowAutoName ? { value: autoGameName() } : { error: '球局名称不能为空且不能超过 50 个字符' });
    if (nameResult.error) return nameResult;

    const requestedPlayerCount = toSafeInteger(body.playerCount);
    const playerCount = expectedPlayerCount || requestedPlayerCount;
    if (playerCount !== 2 && playerCount !== 3) return { error: '玩家人数仅支持 2 人或 3 人' };
    if (expectedPlayerCount && requestedPlayerCount !== null && requestedPlayerCount !== expectedPlayerCount) {
        return { error: '已有得分账本的球局不能修改玩家人数' };
    }
    if (!Array.isArray(body.players) || body.players.length !== playerCount) {
        return { error: `请完整填写 ${playerCount} 位玩家` };
    }
    const players = [];
    const normalizedNames = new Set();
    for (let index = 0; index < playerCount; index += 1) {
        const nameResultForPlayer = normalizeName(body.players[index]?.name, `玩家 ${index + 1} 昵称`, 20);
        if (nameResultForPlayer.error) return nameResultForPlayer;
        const normalizedName = nameResultForPlayer.value.toLocaleLowerCase('zh-CN');
        if (normalizedNames.has(normalizedName)) return { error: '玩家昵称不能相同' };
        normalizedNames.add(normalizedName);
        const initialScore = toSafeInteger(body.players[index]?.initialScore);
        if (initialScore === null) return { error: `玩家 ${index + 1} 初始分必须为整数` };
        players.push({ name: nameResultForPlayer.value, initialScore });
    }

    const scoreMode = body.scoreMode;
    if (!SCORE_MODES.has(scoreMode)) return { error: '算分方式无效' };
    if (typeof body.multiplierEnabled !== 'boolean') return { error: '额外翻倍开关无效' };

    const normalWin = normalizePositiveScore(body.normalWinScore, '普胜底分');
    const smallGold = normalizePositiveScore(body.smallGoldScore, '小金底分');
    const bigGold = normalizePositiveScore(body.bigGoldScore, '大金底分');
    const goldenNine = normalizePositiveScore(body.goldenNineScore, '黄金九底分');
    const foul = normalizePositiveScore(body.foulScore, '犯规底分');
    const scoreError = [normalWin, smallGold, bigGold, goldenNine, foul].find(result => result.error);
    if (scoreError) return scoreError;

    return {
        value: {
            name: nameResult.value,
            playerCount,
            players,
            scoreMode,
            normalWinScore: normalWin.value,
            smallGoldScore: smallGold.value,
            bigGoldScore: bigGold.value,
            goldenNineScore: goldenNine.value,
            foulScore: foul.value,
            multiplierEnabled: body.multiplierEnabled,
        },
    };
}

function registerChaseScoreRoutes(app, { db, requireLogin }) {
    const getOwnedGame = (gameId, userId) => db.prepare(`
        SELECT * FROM chase_score_games WHERE id = ? AND owner_id = ?
    `).get(gameId, userId);

    const getPlayers = (gameId) => db.prepare(`
        SELECT id, game_id, player_index, name, initial_score
        FROM chase_score_players
        WHERE game_id = ?
        ORDER BY player_index ASC
    `).all(gameId);

    const getEvents = (gameId) => db.prepare(`
        SELECT id, game_id, actor_player_id, score_type, score_mode, base_score, multiplier, is_manual, created_at
        FROM chase_score_events
        WHERE game_id = ?
        ORDER BY id ASC
    `).all(gameId);

    const getResults = (gameId) => db.prepare(`
        SELECT r.event_id, r.player_id, r.score_delta
        FROM chase_score_event_results r
        INNER JOIN chase_score_events e ON e.id = r.event_id
        WHERE e.game_id = ?
        ORDER BY r.id ASC
    `).all(gameId);

    const getDetail = (game) => {
        const summary = buildSummary(game, getPlayers(game.id), getEvents(game.id), getResults(game.id));
        return {
            game,
            timer: timerSnapshot(game),
            players: summary.players,
            events: summary.events,
            event_count: summary.event_count,
        };
    };

    app.get('/chase-score/games', requireLogin, (req, res) => {
        const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 50) : '';
        const games = db.prepare(`
            SELECT DISTINCT g.*
            FROM chase_score_games g
            LEFT JOIN chase_score_players p ON p.game_id = g.id
            WHERE g.owner_id = ?
              AND (? = '' OR g.name LIKE '%' || ? || '%' OR p.name LIKE '%' || ? || '%')
            ORDER BY g.updated_at DESC, g.id DESC
        `).all(req.userId, query, query, query);
        res.json(games.map((game) => {
            const detail = getDetail(game);
            return { ...game, players: detail.players, event_count: detail.event_count };
        }));
    });

    app.post('/chase-score/games', requireLogin, (req, res) => {
        const normalized = normalizeGameInput(req.body || {}, { allowAutoName: true });
        if (normalized.error) return res.status(400).json({ error: normalized.error });
        const input = normalized.value;
        const created = db.transaction(() => {
            const game = db.prepare(`
                INSERT INTO chase_score_games (
                    owner_id, name, player_count, score_mode, normal_win_score, small_gold_score,
                    big_gold_score, golden_nine_score, foul_score, multiplier_enabled
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                req.userId, input.name, input.playerCount, input.scoreMode, input.normalWinScore,
                input.smallGoldScore, input.bigGoldScore, input.goldenNineScore, input.foulScore,
                input.multiplierEnabled ? 1 : 0,
            );
            const gameId = Number(game.lastInsertRowid);
            const insertPlayer = db.prepare(`
                INSERT INTO chase_score_players (game_id, player_index, name, initial_score)
                VALUES (?, ?, ?, ?)
            `);
            input.players.forEach((player, index) => insertPlayer.run(gameId, index, player.name, player.initialScore));
            return gameId;
        })();
        res.status(201).json({ id: created });
    });

    app.get('/chase-score/games/:gameId', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        res.json(getDetail(game));
    });

    app.put('/chase-score/games/:gameId', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        const normalized = normalizeGameInput(req.body || {}, { expectedPlayerCount: Number(game.player_count) });
        if (normalized.error) return res.status(400).json({ error: normalized.error });
        const input = normalized.value;
        const existingPlayers = getPlayers(gameId);

        db.transaction(() => {
            db.prepare(`
                UPDATE chase_score_games
                SET name = ?, score_mode = ?, normal_win_score = ?, small_gold_score = ?, big_gold_score = ?,
                    golden_nine_score = ?, foul_score = ?, multiplier_enabled = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(
                input.name, input.scoreMode, input.normalWinScore, input.smallGoldScore, input.bigGoldScore,
                input.goldenNineScore, input.foulScore, input.multiplierEnabled ? 1 : 0, gameId,
            );
            const updatePlayer = db.prepare(`
                UPDATE chase_score_players SET name = ?, initial_score = ? WHERE id = ? AND game_id = ?
            `);
            input.players.forEach((player, index) => updatePlayer.run(player.name, player.initialScore, existingPlayers[index].id, gameId));
        })();
        res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chase-score/games/:gameId/score-events', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已结束，请先重新开启' });
        const actorPlayerId = parsePositiveId(req.body?.actorPlayerId);
        const scoreType = req.body?.scoreType;
        const players = getPlayers(gameId);
        const playerIds = new Set(players.map(player => Number(player.id)));
        if (!actorPlayerId || !playerIds.has(actorPlayerId)) return res.status(400).json({ error: '请选择记分玩家' });
        if (!SCORE_TYPES.has(scoreType)) return res.status(400).json({ error: '得分类型无效' });
        const baseScoreResult = getBaseScoreForType(game, scoreType);
        if (baseScoreResult.error) return res.status(400).json({ error: baseScoreResult.error });
        const multiplier = Number(game.multiplier_enabled) ? toSafeInteger(req.body?.multiplier ?? 1) : 1;
        if (!multiplier || multiplier < 1) return res.status(400).json({ error: '自定义翻倍数必须为正整数' });
        const unitScore = baseScoreResult.value * multiplier;
        if (!Number.isSafeInteger(unitScore)) return res.status(400).json({ error: '本次得分超出支持范围' });

        let opponentIds = [];
        if (game.score_mode === 'individual') {
            if (Object.prototype.hasOwnProperty.call(req.body || {}, 'opponentPlayerIds')) {
                return res.status(400).json({ error: '个人增减模式无需选择对手' });
            }
        } else {
            if (!Array.isArray(req.body?.opponentPlayerIds)) return res.status(400).json({ error: '请选择对手' });
            opponentIds = req.body.opponentPlayerIds.map(parsePositiveId);
            if (opponentIds.some(id => !id) || new Set(opponentIds).size !== opponentIds.length || opponentIds.includes(actorPlayerId)) {
                return res.status(400).json({ error: '对手选择无效' });
            }
            const allowedOpponents = players.filter(player => Number(player.id) !== actorPlayerId).map(player => Number(player.id));
            if (opponentIds.some(id => !allowedOpponents.includes(id))) return res.status(400).json({ error: '对手不属于当前球局' });
            if ((Number(game.player_count) === 2 && opponentIds.length !== 1)
                || (Number(game.player_count) === 3 && (opponentIds.length < 1 || opponentIds.length > 2))) {
                return res.status(400).json({ error: '请按当前人数选择有效对手' });
            }
        }

        const isFoul = scoreType === 'foul';
        const signedUnit = isFoul ? -unitScore : unitScore;
        const resultRows = game.score_mode === 'individual'
            ? [{ playerId: actorPlayerId, scoreDelta: signedUnit }]
            : [
                { playerId: actorPlayerId, scoreDelta: signedUnit * opponentIds.length },
                ...opponentIds.map(playerId => ({ playerId, scoreDelta: -signedUnit })),
            ];
        if (resultRows.some(row => !Number.isSafeInteger(row.scoreDelta) || row.scoreDelta === 0)) {
            return res.status(400).json({ error: '本次得分超出支持范围' });
        }

        db.transaction(() => {
            const created = db.prepare(`
                INSERT INTO chase_score_events (game_id, actor_player_id, score_type, score_mode, base_score, multiplier)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(gameId, actorPlayerId, scoreType, game.score_mode, baseScoreResult.value, multiplier);
            const eventId = Number(created.lastInsertRowid);
            const insertResult = db.prepare(`
                INSERT INTO chase_score_event_results (event_id, player_id, score_delta) VALUES (?, ?, ?)
            `);
            resultRows.forEach(row => insertResult.run(eventId, row.playerId, row.scoreDelta));
            db.prepare(`UPDATE chase_score_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
        })();
        res.status(201).json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chase-score/games/:gameId/manual-score-events', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已结束，请先重新开启' });
        const playerId = parsePositiveId(req.body?.playerId);
        const rawTargetScore = req.body?.targetScore;
        const targetScore = rawTargetScore === '' || rawTargetScore === null || typeof rawTargetScore === 'undefined'
            ? null
            : toSafeInteger(rawTargetScore);
        if (!playerId) return res.status(400).json({ error: '请选择要修改分数的玩家' });
        if (targetScore === null) return res.status(400).json({ error: '修改后的总分必须为整数' });

        const result = db.transaction(() => {
            const currentGame = getOwnedGame(gameId, req.userId);
            const detail = getDetail(currentGame);
            const player = detail.players.find(item => Number(item.id) === playerId);
            if (!player) return { error: '玩家不属于当前球局' };
            const scoreDelta = targetScore - Number(player.score);
            if (!Number.isSafeInteger(scoreDelta) || scoreDelta === 0) return { error: '修改后的总分需要与当前分数不同' };
            const created = db.prepare(`
                INSERT INTO chase_score_events (game_id, actor_player_id, score_type, score_mode, base_score, multiplier, is_manual)
                VALUES (?, ?, 'normal_win', 'individual', ?, 1, 1)
            `).run(gameId, playerId, Math.abs(scoreDelta));
            db.prepare(`
                INSERT INTO chase_score_event_results (event_id, player_id, score_delta) VALUES (?, ?, ?)
            `).run(Number(created.lastInsertRowid), playerId, scoreDelta);
            db.prepare(`UPDATE chase_score_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
            return { detail: getDetail(currentGame) };
        })();
        if (result.error) return res.status(400).json({ error: result.error });
        return res.status(201).json(result.detail);
    });

    app.post('/chase-score/games/:gameId/undo', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已结束，请先重新开启' });
        const undone = db.transaction(() => {
            const latest = db.prepare(`SELECT id FROM chase_score_events WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(gameId);
            if (!latest) return false;
            db.prepare(`DELETE FROM chase_score_events WHERE id = ? AND game_id = ?`).run(latest.id, gameId);
            db.prepare(`UPDATE chase_score_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
            return true;
        })();
        if (!undone) return res.status(409).json({ error: '还没有可以回退的记分记录' });
        res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chase-score/games/:gameId/timer/start', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已结束，请先重新开启' });
        if (timerSnapshot(game).running) return res.status(409).json({ error: '计时已经开始' });
        db.prepare(`
            UPDATE chase_score_games
            SET timer_started_at_ms = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(Date.now(), gameId);
        return res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chase-score/games/:gameId/timer/stop', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已结束，请先重新开启' });
        if (!timerSnapshot(game).running) return res.status(409).json({ error: '计时尚未开始' });
        const frozen = freezeTimer(game);
        db.prepare(`
            UPDATE chase_score_games
            SET timer_elapsed_ms = ?, timer_started_at_ms = NULL, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(frozen.elapsedMs, gameId);
        return res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chase-score/games/:gameId/finish', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已经结束' });
        db.transaction(() => {
            const frozen = freezeTimer(game);
            db.prepare(`
                UPDATE chase_score_games
                SET status = 'completed', completed_at = CURRENT_TIMESTAMP,
                    timer_elapsed_ms = ?, timer_started_at_ms = NULL, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(frozen.elapsedMs, gameId);
        })();
        return res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chase-score/games/:gameId/reopen', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status === 'active') return res.status(409).json({ error: '球局仍在进行中' });
        db.prepare(`
            UPDATE chase_score_games
            SET status = 'active', completed_at = NULL, timer_started_at_ms = NULL,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(gameId);
        return res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.delete('/chase-score/games/:gameId', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const deleted = db.prepare(`DELETE FROM chase_score_games WHERE id = ? AND owner_id = ?`).run(gameId, req.userId);
        if (!deleted.changes) return res.status(404).json({ error: '球局不存在或无权限访问' });
        res.json({ success: true });
    });
}

module.exports = { registerChaseScoreRoutes };
