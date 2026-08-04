const {
    END_MODES,
    MANUAL_DEDUCTION_TYPE,
    SCORE_TYPES,
    buildSummary,
    getScoreForType,
    toSafeInteger,
} = require('./chinese-eight-ball');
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
    return `中式八球 · ${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function normalizeName(value, label, maxLength) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name || Array.from(name).length > maxLength) return { error: `${label}不能为空且不能超过 ${maxLength} 个字符` };
    return { value: name };
}

function normalizeGameInput(body, { allowAutoName = false } = {}) {
    const providedName = typeof body.name === 'string' ? body.name.trim() : '';
    const nameResult = providedName
        ? normalizeName(providedName, '球局名称', 50)
        : (allowAutoName ? { value: autoGameName() } : { error: '球局名称不能为空且不能超过 50 个字符' });
    if (nameResult.error) return nameResult;
    const playerOne = normalizeName(body.playerOneName, '甲方昵称', 20);
    const playerTwo = normalizeName(body.playerTwoName, '乙方昵称', 20);
    if (playerOne.error || playerTwo.error) return playerOne.error ? playerOne : playerTwo;
    if (playerOne.value.toLocaleLowerCase('zh-CN') === playerTwo.value.toLocaleLowerCase('zh-CN')) {
        return { error: '双方昵称不能相同' };
    }

    const normalScore = toSafeInteger(body.normalScore);
    const breakAndRunScore = toSafeInteger(body.breakAndRunScore);
    const comeFromBehindScore = toSafeInteger(body.comeFromBehindScore);
    if (!normalScore || normalScore < 1 || !breakAndRunScore || breakAndRunScore < 1 || !comeFromBehindScore || comeFromBehindScore < 1) {
        return { error: '普胜、炸清和接清分值必须为正整数' };
    }

    const endMode = body.endMode || 'none';
    if (!END_MODES.has(endMode)) return { error: '结束判定无效' };
    const raceTarget = endMode === 'race_to_score' ? toSafeInteger(body.raceTarget) : null;
    if (endMode === 'race_to_score' && (!raceTarget || raceTarget < 1)) return { error: '抢分目标必须为正整数' };

    return {
        value: {
            name: nameResult.value,
            playerOneName: playerOne.value,
            playerTwoName: playerTwo.value,
            normalScore,
            breakAndRunScore,
            comeFromBehindScore,
            endMode,
            raceTarget,
        },
    };
}

function parseManualTarget(value) {
    if (value === '' || value === null || value === undefined) return null;
    const target = toSafeInteger(value);
    return target !== null && target >= 0 ? target : null;
}

function registerChineseEightBallRoutes(app, { db, requireLogin }) {
    const getOwnedGame = (gameId, userId) => db.prepare(`
        SELECT * FROM chinese_eight_ball_games WHERE id = ? AND owner_id = ?
    `).get(gameId, userId);

    const getEvents = (gameId) => db.prepare(`
        SELECT id, game_id, side_index, score_type, score_delta, adjustment_data, created_at
        FROM chinese_eight_ball_score_events
        WHERE game_id = ?
        ORDER BY id ASC
    `).all(gameId);

    const getDetail = (game) => {
        const summary = buildSummary(game, getEvents(game.id));
        return {
            game,
            timer: timerSnapshot(game),
            sides: summary.sides,
            events: summary.events,
            event_count: summary.event_count,
            race: summary.race,
        };
    };

    const stopTimer = (gameId, game, now = Date.now()) => {
        const frozen = freezeTimer(game, now);
        db.prepare(`
            UPDATE chinese_eight_ball_games
            SET timer_elapsed_ms = ?, timer_started_at_ms = NULL, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(frozen.elapsedMs, gameId);
        return frozen;
    };

    const completeIfRaceReached = (gameId, game) => {
        const summary = buildSummary(game, getEvents(gameId));
        if (game.status === 'active' && summary.race.reached) {
            const frozen = freezeTimer(game);
            db.prepare(`
                UPDATE chinese_eight_ball_games
                SET status = 'completed', completed_at = CURRENT_TIMESTAMP,
                    timer_elapsed_ms = ?, timer_started_at_ms = NULL, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(frozen.elapsedMs, gameId);
        }
        return summary;
    };

    const restoreManualDeduction = (event) => {
        let adjustment;
        try {
            adjustment = JSON.parse(event.adjustment_data || '');
        } catch {
            return false;
        }
        if (!Array.isArray(adjustment?.mutations)) return false;

        const restoreDeleted = db.prepare(`
            INSERT INTO chinese_eight_ball_score_events (
                id, game_id, side_index, score_type, score_delta, adjustment_data, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        const restoreUpdated = db.prepare(`
            UPDATE chinese_eight_ball_score_events
            SET score_delta = ?
            WHERE id = ? AND game_id = ?
        `);
        for (const mutation of adjustment.mutations) {
            if (mutation?.kind === 'deleted' && mutation.event) {
                const restored = mutation.event;
                restoreDeleted.run(
                    restored.id, restored.game_id, restored.side_index, restored.score_type,
                    restored.score_delta, restored.adjustment_data || null, restored.created_at,
                );
            } else if (mutation?.kind === 'updated' && Number.isInteger(mutation.id) && Number.isInteger(mutation.previous_score_delta)) {
                restoreUpdated.run(mutation.previous_score_delta, mutation.id, event.game_id);
            } else {
                return false;
            }
        }
        return true;
    };

    app.get('/chinese-eight-ball/games', requireLogin, (req, res) => {
        const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 50) : '';
        const games = db.prepare(`
            SELECT g.*,
                COUNT(e.id) AS event_count,
                COALESCE(SUM(CASE WHEN e.side_index = 0 THEN e.score_delta ELSE 0 END), 0) AS player_one_score,
                COALESCE(SUM(CASE WHEN e.side_index = 1 THEN e.score_delta ELSE 0 END), 0) AS player_two_score
            FROM chinese_eight_ball_games g
            LEFT JOIN chinese_eight_ball_score_events e ON e.game_id = g.id
            WHERE g.owner_id = ?
              AND (? = '' OR g.name LIKE '%' || ? || '%' OR g.player_one_name LIKE '%' || ? || '%' OR g.player_two_name LIKE '%' || ? || '%')
            GROUP BY g.id
            ORDER BY g.updated_at DESC, g.id DESC
        `).all(req.userId, query, query, query, query);
        res.json(games);
    });

    app.post('/chinese-eight-ball/games', requireLogin, (req, res) => {
        const normalized = normalizeGameInput(req.body || {}, { allowAutoName: true });
        if (normalized.error) return res.status(400).json({ error: normalized.error });
        const input = normalized.value;
        const created = db.prepare(`
            INSERT INTO chinese_eight_ball_games (
                owner_id, name, player_one_name, player_two_name, normal_score,
                break_and_run_score, come_from_behind_score, end_mode, race_target
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            req.userId, input.name, input.playerOneName, input.playerTwoName, input.normalScore,
            input.breakAndRunScore, input.comeFromBehindScore, input.endMode, input.raceTarget,
        );
        res.status(201).json({ id: Number(created.lastInsertRowid) });
    });

    app.get('/chinese-eight-ball/games/:gameId', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        res.json(getDetail(game));
    });

    app.put('/chinese-eight-ball/games/:gameId', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        const normalized = normalizeGameInput(req.body || {});
        if (normalized.error) return res.status(400).json({ error: normalized.error });
        const input = normalized.value;

        db.transaction(() => {
            db.prepare(`
                UPDATE chinese_eight_ball_games
                SET name = ?, player_one_name = ?, player_two_name = ?, normal_score = ?,
                    break_and_run_score = ?, come_from_behind_score = ?, end_mode = ?, race_target = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(
                input.name, input.playerOneName, input.playerTwoName, input.normalScore,
                input.breakAndRunScore, input.comeFromBehindScore, input.endMode, input.raceTarget, gameId,
            );
            if (game.status === 'active') {
                completeIfRaceReached(gameId, { ...game, end_mode: input.endMode, race_target: input.raceTarget });
            }
        })();
        res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chinese-eight-ball/games/:gameId/score-events', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已结束，请先重新开启' });
        const sideIndex = toSafeInteger(req.body?.sideIndex);
        const scoreType = req.body?.scoreType;
        if (sideIndex !== 0 && sideIndex !== 1) return res.status(400).json({ error: '请选择得分方' });
        if (!SCORE_TYPES.has(scoreType)) return res.status(400).json({ error: '得分类型无效' });
        const scoreResult = getScoreForType(game, scoreType);
        if (scoreResult.error) return res.status(400).json({ error: scoreResult.error });

        db.transaction(() => {
            db.prepare(`
                INSERT INTO chinese_eight_ball_score_events (game_id, side_index, score_type, score_delta)
                VALUES (?, ?, ?, ?)
            `).run(gameId, sideIndex, scoreType, scoreResult.value);
            db.prepare(`UPDATE chinese_eight_ball_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
            completeIfRaceReached(gameId, game);
        })();
        res.status(201).json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chinese-eight-ball/games/:gameId/manual-score', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已结束，请先重新开启' });
        const sideIndex = toSafeInteger(req.body?.sideIndex);
        const targetScore = parseManualTarget(req.body?.targetScore);
        if (sideIndex !== 0 && sideIndex !== 1) return res.status(400).json({ error: '请选择得分方' });
        if (targetScore === null) return res.status(400).json({ error: '修改后的总分必须为非负整数' });

        const result = db.transaction(() => {
            const beforeSummary = buildSummary(game, getEvents(gameId));
            const currentScore = beforeSummary.sides[sideIndex].score;
            if (targetScore === currentScore) return { changed: false };

            if (targetScore > currentScore) {
                db.prepare(`
                    INSERT INTO chinese_eight_ball_score_events (game_id, side_index, score_type, score_delta)
                    VALUES (?, ?, 'normal', ?)
                `).run(gameId, sideIndex, targetScore - currentScore);
            } else {
                let remaining = currentScore - targetScore;
                const mutations = [];
                const selectCandidates = db.prepare(`
                    SELECT id, game_id, side_index, score_type, score_delta, adjustment_data, created_at
                    FROM chinese_eight_ball_score_events
                    WHERE game_id = ? AND side_index = ? AND score_type = ?
                    ORDER BY id DESC
                `);
                const deleteEvent = db.prepare(`DELETE FROM chinese_eight_ball_score_events WHERE id = ? AND game_id = ?`);
                const reduceEvent = db.prepare(`UPDATE chinese_eight_ball_score_events SET score_delta = ? WHERE id = ? AND game_id = ?`);
                for (const scoreType of ['normal', 'come_from_behind', 'break_and_run']) {
                    for (const event of selectCandidates.all(gameId, sideIndex, scoreType)) {
                        if (remaining <= 0) break;
                        const eventScore = Number(event.score_delta);
                        if (eventScore <= remaining) {
                            mutations.push({ kind: 'deleted', event });
                            deleteEvent.run(event.id, gameId);
                            remaining -= eventScore;
                        } else {
                            mutations.push({ kind: 'updated', id: event.id, previous_score_delta: eventScore });
                            reduceEvent.run(eventScore - remaining, event.id, gameId);
                            remaining = 0;
                        }
                    }
                    if (remaining <= 0) break;
                }
                if (remaining !== 0) throw new Error('手动减分无法匹配现有得分记录');
                db.prepare(`
                    INSERT INTO chinese_eight_ball_score_events (game_id, side_index, score_type, score_delta, adjustment_data)
                    VALUES (?, ?, ?, 0, ?)
                `).run(gameId, sideIndex, MANUAL_DEDUCTION_TYPE, JSON.stringify({ target_score: targetScore, mutations }));
            }
            db.prepare(`UPDATE chinese_eight_ball_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
            completeIfRaceReached(gameId, game);
            return { changed: true };
        })();
        if (!result.changed) return res.json(getDetail(getOwnedGame(gameId, req.userId)));
        res.status(201).json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chinese-eight-ball/games/:gameId/undo', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已结束，请先重新开启' });
        const undone = db.transaction(() => {
            const latest = db.prepare(`
                SELECT id, game_id, score_type, adjustment_data
                FROM chinese_eight_ball_score_events
                WHERE game_id = ?
                ORDER BY id DESC
                LIMIT 1
            `).get(gameId);
            if (!latest) return false;
            if (latest.score_type === MANUAL_DEDUCTION_TYPE && !restoreManualDeduction(latest)) return false;
            db.prepare(`DELETE FROM chinese_eight_ball_score_events WHERE id = ? AND game_id = ?`).run(latest.id, gameId);
            db.prepare(`UPDATE chinese_eight_ball_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
            return true;
        })();
        if (!undone) return res.status(409).json({ error: '还没有可以回退的得分记录' });
        res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chinese-eight-ball/games/:gameId/timer/start', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已结束，请先重新开启' });
        if (timerSnapshot(game).running) return res.status(409).json({ error: '计时已经开始' });
        db.prepare(`
            UPDATE chinese_eight_ball_games
            SET timer_started_at_ms = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(Date.now(), gameId);
        return res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chinese-eight-ball/games/:gameId/timer/stop', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已结束，请先重新开启' });
        if (!timerSnapshot(game).running) return res.status(409).json({ error: '计时尚未开始' });
        stopTimer(gameId, game);
        return res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chinese-eight-ball/games/:gameId/finish', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        if (game.status !== 'active') return res.status(409).json({ error: '球局已经结束' });
        db.transaction(() => {
            const frozen = freezeTimer(game);
            db.prepare(`
                UPDATE chinese_eight_ball_games
                SET status = 'completed', completed_at = CURRENT_TIMESTAMP,
                    timer_elapsed_ms = ?, timer_started_at_ms = NULL, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(frozen.elapsedMs, gameId);
        })();
        return res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.post('/chinese-eight-ball/games/:gameId/reopen', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const game = getOwnedGame(gameId, req.userId);
        if (!game) return res.status(404).json({ error: '球局不存在或无权限访问' });
        db.prepare(`
            UPDATE chinese_eight_ball_games
            SET status = 'active', completed_at = NULL, timer_started_at_ms = NULL,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(gameId);
        res.json(getDetail(getOwnedGame(gameId, req.userId)));
    });

    app.delete('/chinese-eight-ball/games/:gameId', requireLogin, (req, res) => {
        const gameId = parsePositiveId(req.params.gameId);
        if (!gameId) return res.status(400).json({ error: '球局编号无效' });
        const deleted = db.prepare(`
            DELETE FROM chinese_eight_ball_games WHERE id = ? AND owner_id = ?
        `).run(gameId, req.userId);
        if (!deleted.changes) return res.status(404).json({ error: '球局不存在或无权限访问' });
        res.json({ success: true });
    });
}

module.exports = { registerChineseEightBallRoutes };
