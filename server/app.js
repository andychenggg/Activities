const express = require('express');
const cors = require('cors');
const db = require('./db');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const {
    clearSessionCookies,
    createRequireAdmin,
    createRequireLogin,
    createSession,
    getAuthenticatedSession,
    setSessionCookie,
} = require('./auth');
const {
    MAX_NICKNAME_LENGTH,
    insertAudit,
    insertNotification,
    normalizeNickname,
    registerUserSystemRoutes,
    validatePassword,
} = require('./user-system');
const {
    getInvitedBySummary,
    getUserInviteQuota,
    registerInviteCodeRoutes,
    validateRegistrationUsername,
} = require('./invite-codes');
const { buildSummary, normalizeRules, parseRules } = require('./big-two');
const { registerDouDizhuRoutes } = require('./dou-dizhu-routes');
const { registerBigTwoOnlineRoutes } = require('./big-two-online-routes');
const { registerDouDizhuOnlineRoutes } = require('./dou-dizhu-online-routes');
const { registerGuandanOnlineRoutes } = require('./guandan-online-routes');
const { registerGuandanScoreRoutes } = require('./guandan-score');
const { registerMahjongRoutes } = require('./mahjong-routes');
const { registerChineseEightBallRoutes } = require('./chinese-eight-ball-routes');
const { registerChaseScoreRoutes } = require('./chase-score-routes');
const { registerDashboardRoutes } = require('./dashboard-routes');
const { registerTexasHoldemRoutes } = require('./texas-holdem-routes');
const { createRequireActiveMember } = require('./membership');
const { registerStockPositionCostRoutes } = require('./stock-position-cost-routes');
const { createOriginPolicy } = require('./security');
const { createSlowRequestLogger } = require('./request-timing');

const app = express();
// 来源白名单见 server/security.js（SCOREHUB_ALLOWED_ORIGINS 可覆盖默认值）
const originPolicy = createOriginPolicy();
app.disable('x-powered-by');
// 慢请求日志（默认 ≥ 500 ms，可用 SCOREHUB_SLOW_REQUEST_MS 调整），放在最前面以覆盖完整耗时
app.use(createSlowRequestLogger());
app.use(cors(originPolicy.corsOptions));
app.use(originPolicy.requireTrustedOrigin);
app.use(express.json());
app.use(cookieParser());

const requireLogin = createRequireLogin(db);
const requireAdmin = createRequireAdmin();
const requireStockCostMember = createRequireActiveMember('stock_position_cost');

// 用户名不存在时也比较一次，使响应耗时与“密码错误”一致，避免枚举用户名
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

// 登录
app.post('/login', (req, res) => {
    const { username, password } = req.body;

    if (typeof username !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: '请输入用户名和密码' });
    }

    const user = db.prepare(`
        SELECT * FROM users WHERE username = ?
    `).get(username.trim());

    const passwordMatches = bcrypt.compareSync(password, user ? user.password : DUMMY_PASSWORD_HASH);
    if (!user || !passwordMatches) {
        return res.status(401).json({ error: "用户名或密码错误" });
    }

    const session = db.transaction(() => {
        const existingSession = getAuthenticatedSession(db, req);
        if (existingSession) {
            db.prepare(`DELETE FROM sessions WHERE id = ?`).run(existingSession.session_id);
        }
        db.prepare(`UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?`).run(user.id);
        db.prepare(`DELETE FROM sessions WHERE julianday(expires_at) <= julianday('now')`).run();
        return createSession(db, user.id, req);
    })();
    setSessionCookie(res, session.token);

    res.json({
        success: true,
        role: user.role || 'user',
        nickname: user.nickname || user.username,
    });
});

app.post('/logout', (req, res) => {
    const session = getAuthenticatedSession(db, req);
    if (session) db.prepare(`DELETE FROM sessions WHERE id = ?`).run(session.session_id);
    clearSessionCookies(res);
    res.json({ success: true });
});

// 会话/角色检查
app.get('/auth/status', (req, res) => {
    const session = getAuthenticatedSession(db, req);
    if (!session) {
        clearSessionCookies(res);
        return res.json({ authenticated: false, role: null });
    }
    res.json({
        authenticated: true,
        id: session.user_id,
        username: session.username,
        nickname: session.nickname || session.username,
        role: session.role,
        membership: session.membership,
    });
});

/* ======================================================
   ADMIN API
   ====================================================== */

// 重置用户密码（管理员）
app.post('/admin/users/reset-password', requireLogin, requireAdmin, (req, res) => {
    const { username, newPassword, newPasswordConfirm } = req.body || {};
    if (
        typeof username !== 'string'
        || typeof newPassword !== 'string'
        || typeof newPasswordConfirm !== 'string'
    ) {
        return res.status(400).json({ error: '缺少用户名或两次新密码' });
    }
    const normalizedUsername = username.trim();
    if (!normalizedUsername || !newPassword || !newPasswordConfirm) {
        return res.status(400).json({ error: '缺少用户名或两次新密码' });
    }
    if (newPassword !== newPasswordConfirm) return res.status(400).json({ error: '两次输入的新密码不一致' });
    const passwordError = validatePassword(newPassword);
    if (passwordError) return res.status(400).json({ error: passwordError });

    const user = db.prepare(`SELECT id, role FROM users WHERE username = ?`).get(normalizedUsername);
    if (!user) {
        return res.status(404).json({ error: "用户不存在" });
    }

    const hashed = bcrypt.hashSync(newPassword, 10);
    db.transaction(() => {
        db.prepare(`UPDATE users SET password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(hashed, user.id);
        db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(user.id);
        insertAudit(db, {
            actorUserId: req.userId,
            targetUserId: user.id,
            action: 'admin.password_reset',
        });
        insertNotification(db, {
            recipientId: user.id,
            actorId: req.userId,
            type: 'admin_password_reset',
        });
    })();
    if (Number(user.id) === req.userId) clearSessionCookies(res);
    res.json({ success: true });
});

// 创建普通用户（管理员）
app.post('/admin/users', requireLogin, requireAdmin, (req, res) => {
    const { username, password, passwordConfirm, nickname } = req.body || {};
    if (
        typeof username !== 'string'
        || typeof password !== 'string'
        || typeof passwordConfirm !== 'string'
        || !username.trim()
        || !password
        || !passwordConfirm
    ) {
        return res.status(400).json({ error: '缺少用户名或两次密码' });
    }
    if (password !== passwordConfirm) return res.status(400).json({ error: '两次输入的密码不一致' });
    const passwordError = validatePassword(password);
    if (passwordError) return res.status(400).json({ error: passwordError });

    const usernameCheck = validateRegistrationUsername(username);
    if (usernameCheck.error) {
        return res.status(400).json({ error: usernameCheck.error });
    }
    const normalizedUsername = usernameCheck.username;

    let normalizedNickname = normalizedUsername;
    if (nickname !== undefined && nickname !== null) {
        if (typeof nickname !== 'string') {
            return res.status(400).json({ error: `昵称长度需为 1-${MAX_NICKNAME_LENGTH} 个字符` });
        }
        if (nickname.trim() !== '') {
            const parsedNickname = normalizeNickname(nickname);
            if (!parsedNickname) {
                return res.status(400).json({ error: `昵称长度需为 1-${MAX_NICKNAME_LENGTH} 个字符` });
            }
            normalizedNickname = parsedNickname;
        }
    }

    const existingPreCheck = db.prepare(`SELECT 1 FROM users WHERE LOWER(username) = LOWER(?)`).get(normalizedUsername);
    if (existingPreCheck) {
        return res.status(409).json({ error: '用户名已存在' });
    }

    const hashed = bcrypt.hashSync(password, 10);
    try {
        const result = db.transaction(() => {
            const existing = db.prepare(`SELECT 1 FROM users WHERE LOWER(username) = LOWER(?)`).get(normalizedUsername);
            if (existing) {
                return { conflict: true };
            }
            const insertion = db.prepare(`
                INSERT INTO users (username, password, role, nickname, created_at, updated_at)
                VALUES (?, ?, 'user', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            `).run(normalizedUsername, hashed, normalizedNickname);
            insertAudit(db, {
                actorUserId: req.userId,
                targetUserId: insertion.lastInsertRowid,
                action: 'admin.user_created',
            });
            return { conflict: false, id: insertion.lastInsertRowid };
        })();
        if (result.conflict) {
            return res.status(409).json({ error: "用户名已存在" });
        }
        res.json({ success: true, id: result.id, role: 'user' });
    } catch (err) {
        if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
            return res.status(409).json({ error: "用户名已存在" });
        }
        console.error(err);
        res.status(500).json({ error: "创建用户失败" });
    }
});

registerUserSystemRoutes(app, { db, requireLogin, requireAdmin, getUserInviteQuota, getInvitedBySummary });
registerInviteCodeRoutes(app, { db, requireLogin, requireAdmin });

/* ======================================================
   ACTIVITIES API
   ====================================================== */

// 获取全部活动
// 获取全部活动（动态计算人数）
app.get('/activities', requireLogin, (req, res) => {
    const activities = db.prepare(`
        SELECT
            a.*,
            (
                SELECT COUNT(*)
                FROM persons p
                WHERE p.activity_id = a.id
            ) AS num_people
        FROM activities a
        WHERE a.owner_id = ?
        ORDER BY a.created_at DESC
    `).all(req.userId);

    res.json(activities);
});



// 创建活动
app.post('/activities', requireLogin, (req, res) => {
    const { name } = req.body;

    const stmt = db.prepare(`
        INSERT INTO activities (name, owner_id)
        VALUES (?, ?)
    `);

    const result = stmt.run(name, req.userId);
    res.json({ id: result.lastInsertRowid });
});


// 删除活动（级联删除人员与支出）
app.delete('/activities/:id', requireLogin, (req, res) => {
    const stmt = db.prepare(`
        DELETE FROM activities
        WHERE id = ? AND owner_id = ?
    `);

    const result = stmt.run(req.params.id, req.userId);

    if (result.changes === 0) {
        return res.status(403).json({ error: "无权限删除" });
    }

    res.json({ success: true });
});

// 修改活动名称  <-- 新增接口
app.put('/activities/:id', requireLogin, (req, res) => {
    const { name } = req.body;
    const activityId = req.params.id;

    if (!name || !name.trim()) {
        return res.status(400).json({ error: "活动名称不能为空" });
    }

    const stmt = db.prepare(`
        UPDATE activities
        SET name = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND owner_id = ?
    `);

    const result = stmt.run(name.trim(), activityId, req.userId);

    if (result.changes === 0) {
        return res.status(404).json({ error: "未找到活动或无权限修改" });
    }

    res.json({ success: true });
});


// 获取活动详情（metadata + persons + expenses）
app.get('/activities/:id', requireLogin, (req, res) => {
    const id = req.params.id;

    const activity = db.prepare(`
        SELECT * FROM activities
        WHERE id = ? AND owner_id = ?
    `).get(id, req.userId);

    if (!activity) return res.status(404).json({ error: "Activity not found or no permission" });

    const persons = db.prepare(`
        SELECT * FROM persons WHERE activity_id = ?
    `).all(id);

    const expenses = db.prepare(`
        SELECT * FROM expenses WHERE activity_id = ?
    `).all(id);

    res.json({ activity, persons, expenses });
});

// 创建活动的公开查看链接（指定有效天数）
app.post('/activities/:id/share', requireLogin, (req, res) => {
    const activityId = req.params.id;
    const { validDays } = req.body;
    const days = parseInt(validDays, 10);
    if (!days || days <= 0 || days > 365) {
        return res.status(400).json({ error: "有效期天数必须在 1-365 之间" });
    }

    const owned = db.prepare(`SELECT id FROM activities WHERE id = ? AND owner_id = ?`).get(activityId, req.userId);
    if (!owned) return res.status(403).json({ error: "无权限或活动不存在" });

    const token = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + days);

    db.prepare(`
        INSERT INTO share_links (activity_id, token, expires_at)
        VALUES (?, ?, ?)
    `).run(activityId, token, expiresAt.toISOString());

    res.json({
        token,
        expires_at: expiresAt.toISOString()
    });
});

// 公共查看：根据 token 返回活动（只读）
app.get('/public/activities/:token', (req, res) => {
    const { token } = req.params;
    const link = db.prepare(`
        SELECT activity_id, expires_at
        FROM share_links
        WHERE token = ?
    `).get(token);

    if (!link) return res.status(404).json({ error: "链接不存在" });

    const now = new Date();
    const expires = new Date(link.expires_at);
    if (isNaN(expires.getTime()) || now > expires) {
        return res.status(410).json({ error: "链接已过期" });
    }

    const activity = db.prepare(`
        SELECT * FROM activities WHERE id = ?
    `).get(link.activity_id);
    if (!activity) return res.status(404).json({ error: "活动不存在" });

    const persons = db.prepare(`SELECT * FROM persons WHERE activity_id = ?`).all(link.activity_id);
    const expenses = db.prepare(`SELECT * FROM expenses WHERE activity_id = ?`).all(link.activity_id);

    res.json({
        activity,
        persons,
        expenses,
        expires_at: link.expires_at
    });
});

/* ======================================================
   CONFIGS (TEMPLATES) API  <-- 新增部分
   ====================================================== */

// 获取所有配置（包含里面的人员列表）
app.get('/configs', requireLogin, (req, res) => {
    // 1. 获取该用户的所有配置
    const configs = db.prepare(`
        SELECT * FROM configs 
        WHERE owner_id = ? 
        ORDER BY created_at DESC
    `).all(req.userId);

    // 2. 为每个配置获取详细人员名单
    // (由于配置数量通常不多，这里用循环查询简单直接)
    const getPersonsStmt = db.prepare(`SELECT * FROM config_persons WHERE config_id = ?`);

    for (const config of configs) {
        config.persons = getPersonsStmt.all(config.id);
    }

    res.json(configs);
});

// 创建新配置
app.post('/configs', requireLogin, (req, res) => {
    const { name, persons } = req.body; // persons 应该是 [{name: 'A', weight: 1}, ...]

    if (!name) return res.status(400).json({ error: "配置名称不能为空" });

    // 使用事务确保同时插入配置和人员
    const createTransaction = db.transaction((configName, personList) => {
        // 1. 插入配置头
        const result = db.prepare(`
            INSERT INTO configs (name, owner_id) VALUES (?, ?)
        `).run(configName, req.userId);
        
        const configId = result.lastInsertRowid;

        // 2. 插入所有人员
        const insertPerson = db.prepare(`
            INSERT INTO config_persons (config_id, name, weight) VALUES (?, ?, ?)
        `);
        
        if (personList && Array.isArray(personList)) {
            for (const p of personList) {
                insertPerson.run(configId, p.name, Number(p.weight) || 1);
            }
        }
        return configId;
    });

    try {
        const newId = createTransaction(name, persons);
        res.json({ id: newId, success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "创建配置失败" });
    }
});

// 删除配置
app.delete('/configs/:id', requireLogin, (req, res) => {
    const stmt = db.prepare(`DELETE FROM configs WHERE id = ? AND owner_id = ?`);
    const result = stmt.run(req.params.id, req.userId);
    
    if (result.changes === 0) return res.status(404).json({ error: "未找到配置或无权限" });
    res.json({ success: true });
});

// 更新配置 (采用全量替换人员的策略)
app.put('/configs/:id', requireLogin, (req, res) => {
    const configId = req.params.id;
    const { name, persons } = req.body;

    // 验证所有权
    const existing = db.prepare(`SELECT id FROM configs WHERE id = ? AND owner_id = ?`).get(configId, req.userId);
    if (!existing) return res.status(404).json({ error: "未找到配置或无权限" });

    const updateTransaction = db.transaction(() => {
        // 1. 更新名称
        db.prepare(`UPDATE configs SET name = ? WHERE id = ?`).run(name, configId);

        // 2. 删除旧的人员 (Wipe)
        db.prepare(`DELETE FROM config_persons WHERE config_id = ?`).run(configId);

        // 3. 插入新的人员 (Replace)
        const insertPerson = db.prepare(`
            INSERT INTO config_persons (config_id, name, weight) VALUES (?, ?, ?)
        `);
        
        if (persons && Array.isArray(persons)) {
            for (const p of persons) {
                insertPerson.run(configId, p.name, Number(p.weight) || 1);
            }
        }
    });

    try {
        updateTransaction();
        res.json({ success: true });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "更新失败" });
    }
});

/* ======================================================
   BATCH IMPORT API (优化功能)
   ====================================================== */

// 批量添加人员到活动 (用于从配置导入时，一次性写入)
app.post('/activities/:id/persons/batch', requireLogin, (req, res) => {
    const activityId = req.params.id;
    const { persons } = req.body; // Expect: [{name: 'xx', weight: 1}, ...]

    // 验证活动权限
    const activity = db.prepare(`SELECT id FROM activities WHERE id = ? AND owner_id = ?`).get(activityId, req.userId);
    if (!activity) return res.status(403).json({ error: "无权限" });

    if (!persons || !Array.isArray(persons) || persons.length === 0) {
        return res.json({ success: true, count: 0 }); // 没什么可加的
    }

    const batchInsert = db.transaction(() => {
        const stmt = db.prepare(`
            INSERT INTO persons (activity_id, name, weight)
            VALUES (?, ?, ?)
        `);
        for (const p of persons) {
            stmt.run(activityId, p.name, Number(p.weight) || 1);
        }
    });

    try {
        batchInsert();
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "批量导入失败" });
    }
});

/* ======================================================
   PERSONS API
   ====================================================== */

// 算账资源归属：只返回当前用户拥有的活动/人员/支出
function getOwnedActivityId(activityId, userId) {
    const row = db.prepare(`SELECT id FROM activities WHERE id = ? AND owner_id = ?`).get(activityId, userId);
    return row ? row.id : null;
}

function getOwnedPerson(personId, userId) {
    return db.prepare(`
        SELECT p.id, p.activity_id
        FROM persons p
        JOIN activities a ON a.id = p.activity_id
        WHERE p.id = ? AND a.owner_id = ?
    `).get(personId, userId);
}

function getOwnedExpense(expenseId, userId) {
    return db.prepare(`
        SELECT e.id, e.activity_id
        FROM expenses e
        JOIN activities a ON a.id = e.activity_id
        WHERE e.id = ? AND a.owner_id = ?
    `).get(expenseId, userId);
}

function personBelongsToActivity(personId, activityId) {
    return Boolean(db.prepare(`SELECT 1 FROM persons WHERE id = ? AND activity_id = ?`).get(personId, activityId));
}

function parsePersonInput(body, { requireWeight = false } = {}) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) return { error: '人员名称不能为空' };
    if (body.weight === undefined && !requireWeight) return { name, weight: 1 };
    const weight = Number(body.weight);
    if (!Number.isFinite(weight) || weight <= 0) return { error: '权重必须为正数' };
    return { name, weight };
}

function parseExpenseInput(body) {
    const personId = parseAccountingId(body.person_id);
    const amount = Number(body.amount);
    if (!personId || !Number.isFinite(amount) || amount <= 0) return { error: '参数错误' };
    const note = typeof body.note === 'string' ? body.note : '';
    return { personId, amount, note };
}

function parseAccountingId(value) {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
}

// 添加人员
app.post('/activities/:id/persons', requireLogin, (req, res) => {
    const activityId = getOwnedActivityId(parseAccountingId(req.params.id), req.userId);
    if (!activityId) return res.status(403).json({ error: "无权限" });

    const input = parsePersonInput(req.body || {});
    if (input.error) return res.status(400).json({ error: input.error });

    const result = db.prepare(`
        INSERT INTO persons (activity_id, name, weight)
        VALUES (?, ?, ?)
    `).run(activityId, input.name, input.weight);
    res.json({ id: result.lastInsertRowid });
});

// 更新人员信息（名字或权重）
app.put('/persons/:id', requireLogin, (req, res) => {
    const person = getOwnedPerson(parseAccountingId(req.params.id), req.userId);
    if (!person) return res.status(404).json({ error: "人员不存在或无权限" });

    const input = parsePersonInput(req.body || {}, { requireWeight: true });
    if (input.error) return res.status(400).json({ error: input.error });

    db.prepare(`
        UPDATE persons
        SET name = ?, weight = ?
        WHERE id = ?
    `).run(input.name, input.weight, person.id);
    res.json({ success: true });
});

// 删除人员（级联删除 TA 的支出）
app.delete('/persons/:id', requireLogin, (req, res) => {
    const person = getOwnedPerson(parseAccountingId(req.params.id), req.userId);
    if (!person) return res.status(404).json({ error: "人员不存在或无权限" });

    db.prepare(`DELETE FROM persons WHERE id = ?`).run(person.id);
    res.json({ success: true });
});

/* ======================================================
   EXPENSES API
   ====================================================== */

// 添加支出
app.post('/activities/:id/expenses', requireLogin, (req, res) => {
    const activityId = getOwnedActivityId(parseAccountingId(req.params.id), req.userId);
    if (!activityId) return res.status(403).json({ error: "无权限" });

    const input = parseExpenseInput(req.body || {});
    if (input.error) return res.status(400).json({ error: input.error });
    if (!personBelongsToActivity(input.personId, activityId)) {
        return res.status(400).json({ error: "人员不属于该活动" });
    }

    const result = db.prepare(`
        INSERT INTO expenses (activity_id, person_id, amount, note)
        VALUES (?, ?, ?, ?)
    `).run(activityId, input.personId, input.amount, input.note);
    res.json({ id: result.lastInsertRowid });
});

// 删除支出
app.delete('/expenses/:id', requireLogin, (req, res) => {
    const expense = getOwnedExpense(parseAccountingId(req.params.id), req.userId);
    if (!expense) return res.status(404).json({ error: "支出不存在或无权限" });

    db.prepare(`DELETE FROM expenses WHERE id = ?`).run(expense.id);
    res.json({ success: true });
});

// 修改支出
app.put('/expenses/:id', requireLogin, (req, res) => {
    const input = parseExpenseInput(req.body || {});
    if (input.error) return res.status(400).json({ error: input.error });

    const expense = getOwnedExpense(parseAccountingId(req.params.id), req.userId);
    if (!expense) return res.status(404).json({ error: "支出不存在或无权限" });

    if (!personBelongsToActivity(input.personId, expense.activity_id)) {
        return res.status(400).json({ error: "人员不属于该活动" });
    }

    db.prepare(`
        UPDATE expenses
        SET person_id = ?, amount = ?, note = ?
        WHERE id = ?
    `).run(input.personId, input.amount, input.note, expense.id);

    res.json({ success: true });
});

/* ======================================================
   BIG TWO API
   ====================================================== */

function parsePositiveId(value) {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
}

function getOwnedBigTwoGame(gameId, userId) {
    return db.prepare(`SELECT * FROM big_two_games WHERE id = ? AND owner_id = ?`).get(gameId, userId);
}

// 线上对局的玩家（非创建者）也能查看记录与排名。
function getReadableBigTwoGame(gameId, userId) {
    return db.prepare(`
        SELECT g.* FROM big_two_games g
        WHERE g.id = ? AND (g.owner_id = ? OR (g.play_mode = 'online' AND EXISTS (
            SELECT 1 FROM big_two_players p WHERE p.game_id = g.id AND p.user_id = ?
        )))
    `).get(gameId, userId, userId);
}

const BIG_TWO_ONLINE_LOCKED = '线上对局的记录由系统自动生成，不能手动修改';

function getBigTwoDetail(game) {
    const players = db.prepare(`
        SELECT id, game_id, seat_index, name
        FROM big_two_players
        WHERE game_id = ?
        ORDER BY seat_index ASC
    `).all(game.id);
    const rounds = db.prepare(`
        SELECT id, game_id, round_number, created_at, updated_at
        FROM big_two_rounds
        WHERE game_id = ?
        ORDER BY round_number DESC
    `).all(game.id);
    const results = db.prepare(`
        SELECT r.id, r.round_id, r.player_id, r.remaining_cards, r.caught_twos
        FROM big_two_round_results r
        JOIN big_two_rounds round ON round.id = r.round_id
        WHERE round.game_id = ?
        ORDER BY r.player_id ASC
    `).all(game.id);
    const resultsByRound = new Map(rounds.map(round => [round.id, []]));
    results.forEach(result => resultsByRound.get(result.round_id)?.push(result));
    const withResults = rounds.map(round => ({ ...round, results: resultsByRound.get(round.id) || [] }));
    const rules = parseRules(game.rules_json);
    const computed = buildSummary(players, withResults, game.score_mode, rules);

    return {
        game: { ...game, rules },
        players,
        rounds: computed.rounds,
        summary: computed.summary,
    };
}

function validateBigTwoResults(results, players, scoreMode) {
    if (!Array.isArray(results) || results.length !== players.length) {
        return { error: '每把必须包含全部玩家的记录' };
    }

    const playerIds = new Set(players.map(player => Number(player.id)));
    const seen = new Set();
    const normalized = [];
    for (const item of results) {
        const playerId = Number(item?.playerId ?? item?.player_id);
        const remainingCards = Number(item?.remainingCards ?? item?.remaining_cards);
        const caughtTwos = Number(item?.caughtTwos ?? item?.caught_twos ?? 0);
        if (!playerIds.has(playerId) || seen.has(playerId)) return { error: '玩家记录不匹配' };
        if (!Number.isInteger(remainingCards) || remainingCards < 0 || remainingCards > 999) {
            return { error: '剩余牌张数必须为 0-999 的整数' };
        }
        if (!Number.isInteger(caughtTwos) || caughtTwos < 0 || caughtTwos > 4) {
            return { error: '被抓 2 数量必须为 0-4 的整数' };
        }
        if (caughtTwos > remainingCards) {
            return { error: '被抓 2 数量不能超过剩余牌张数' };
        }
        if (scoreMode === 'manual' && caughtTwos !== 0) {
            return { error: '手动模式不记录被抓 2' };
        }
        seen.add(playerId);
        normalized.push({ playerId, remainingCards, caughtTwos });
    }
    return { results: normalized };
}

app.get('/big-two/games', requireLogin, (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 50) : '';
    const games = db.prepare(`
        SELECT
            g.*,
            (SELECT COUNT(*) FROM big_two_rounds r WHERE r.game_id = g.id) AS round_count,
            GROUP_CONCAT(p.name, ' / ') AS player_names
        FROM big_two_games g
        LEFT JOIN big_two_players p ON p.game_id = g.id
        WHERE (g.owner_id = ? OR (g.play_mode = 'online' AND EXISTS (
            SELECT 1 FROM big_two_players mine WHERE mine.game_id = g.id AND mine.user_id = ?
        ))) AND (? = '' OR g.name LIKE '%' || ? || '%')
        GROUP BY g.id
        ORDER BY g.updated_at DESC, g.id DESC
    `).all(req.userId, req.userId, query, query);
    res.json(games.map(game => ({ ...game, rules: parseRules(game.rules_json), is_owner: Number(game.owner_id) === Number(req.userId) })));
});

app.post('/big-two/games', requireLogin, (req, res) => {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const playerCount = Number(req.body.playerCount);
    const scoreMode = req.body.scoreMode;
    const playerNames = req.body.playerNames;
    if (!name || Array.from(name).length > 50) return res.status(400).json({ error: '牌局名称不能为空且不能超过 50 个字符' });
    if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 4) {
        return res.status(400).json({ error: '玩家人数必须为 2-4 人' });
    }
    if (!['manual', 'rules'].includes(scoreMode)) return res.status(400).json({ error: '记分模式无效' });
    if (!Array.isArray(playerNames) || playerNames.length !== playerCount) {
        return res.status(400).json({ error: '请填写全部玩家名称' });
    }
    const names = playerNames.map(item => typeof item === 'string' ? item.trim() : '');
    if (names.some(item => !item || Array.from(item).length > 20)) {
        return res.status(400).json({ error: '玩家名称不能为空且不能超过 20 个字符' });
    }
    const rulesResult = normalizeRules(scoreMode, req.body.rules);
    if (rulesResult.error) return res.status(400).json({ error: rulesResult.error });

    const created = db.transaction(() => {
        const game = db.prepare(`
            INSERT INTO big_two_games (owner_id, name, player_count, score_mode, rules_json)
            VALUES (?, ?, ?, ?, ?)
        `).run(req.userId, name, playerCount, scoreMode, JSON.stringify(rulesResult.rules));
        const insertPlayer = db.prepare(`INSERT INTO big_two_players (game_id, seat_index, name) VALUES (?, ?, ?)`);
        names.forEach((playerName, index) => insertPlayer.run(game.lastInsertRowid, index, playerName));
        return game.lastInsertRowid;
    })();
    res.status(201).json({ id: created });
});

app.get('/big-two/games/:gameId', requireLogin, (req, res) => {
    const gameId = parsePositiveId(req.params.gameId);
    if (!gameId) return res.status(400).json({ error: '牌局编号无效' });
    const game = getReadableBigTwoGame(gameId, req.userId);
    if (!game) return res.status(404).json({ error: '牌局不存在或无权限访问' });
    res.json({ ...getBigTwoDetail(game), is_owner: Number(game.owner_id) === Number(req.userId) });
});

app.post('/big-two/games/:gameId/rounds', requireLogin, (req, res) => {
    const gameId = parsePositiveId(req.params.gameId);
    if (!gameId) return res.status(400).json({ error: '牌局编号无效' });
    const game = getOwnedBigTwoGame(gameId, req.userId);
    if (!game) return res.status(404).json({ error: '牌局不存在或无权限访问' });
    if (game.play_mode === 'online') return res.status(409).json({ error: BIG_TWO_ONLINE_LOCKED });
    if (game.status === 'settled') return res.status(409).json({ error: '牌局已结算，请先重新开启' });
    const players = db.prepare(`SELECT id FROM big_two_players WHERE game_id = ?`).all(gameId);
    const validated = validateBigTwoResults(req.body.results, players, game.score_mode);
    if (validated.error) return res.status(400).json({ error: validated.error });

    const roundId = db.transaction(() => {
        const nextNumber = db.prepare(`SELECT COALESCE(MAX(round_number), 0) + 1 AS next_number FROM big_two_rounds WHERE game_id = ?`).get(gameId).next_number;
        const round = db.prepare(`INSERT INTO big_two_rounds (game_id, round_number) VALUES (?, ?)`).run(gameId, nextNumber);
        const insertResult = db.prepare(`
            INSERT INTO big_two_round_results (round_id, player_id, remaining_cards, caught_twos)
            VALUES (?, ?, ?, ?)
        `);
        validated.results.forEach(item => insertResult.run(round.lastInsertRowid, item.playerId, item.remainingCards, item.caughtTwos));
        db.prepare(`UPDATE big_two_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
        return round.lastInsertRowid;
    })();
    res.status(201).json({ id: roundId });
});

app.put('/big-two/games/:gameId/rounds/:roundId', requireLogin, (req, res) => {
    const gameId = parsePositiveId(req.params.gameId);
    const roundId = parsePositiveId(req.params.roundId);
    if (!gameId || !roundId) return res.status(400).json({ error: '牌局或记录编号无效' });
    const game = getOwnedBigTwoGame(gameId, req.userId);
    if (!game) return res.status(404).json({ error: '牌局不存在或无权限访问' });
    if (game.play_mode === 'online') return res.status(409).json({ error: BIG_TWO_ONLINE_LOCKED });
    if (game.status === 'settled') return res.status(409).json({ error: '牌局已结算，请先重新开启' });
    const round = db.prepare(`SELECT id FROM big_two_rounds WHERE id = ? AND game_id = ?`).get(roundId, gameId);
    if (!round) return res.status(404).json({ error: '该把记录不存在' });
    const players = db.prepare(`SELECT id FROM big_two_players WHERE game_id = ?`).all(gameId);
    const validated = validateBigTwoResults(req.body.results, players, game.score_mode);
    if (validated.error) return res.status(400).json({ error: validated.error });

    db.transaction(() => {
        const updateResult = db.prepare(`
            UPDATE big_two_round_results
            SET remaining_cards = ?, caught_twos = ?
            WHERE round_id = ? AND player_id = ?
        `);
        validated.results.forEach(item => updateResult.run(item.remainingCards, item.caughtTwos, roundId, item.playerId));
        db.prepare(`UPDATE big_two_rounds SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(roundId);
        db.prepare(`UPDATE big_two_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
    })();
    res.json({ success: true });
});

app.delete('/big-two/games/:gameId/rounds/:roundId', requireLogin, (req, res) => {
    const gameId = parsePositiveId(req.params.gameId);
    const roundId = parsePositiveId(req.params.roundId);
    if (!gameId || !roundId) return res.status(400).json({ error: '牌局或记录编号无效' });
    const game = getOwnedBigTwoGame(gameId, req.userId);
    if (!game) return res.status(404).json({ error: '牌局不存在或无权限访问' });
    if (game.play_mode === 'online') return res.status(409).json({ error: BIG_TWO_ONLINE_LOCKED });
    if (game.status === 'settled') return res.status(409).json({ error: '牌局已结算，请先重新开启' });
    const deleted = db.transaction(() => {
        const result = db.prepare(`DELETE FROM big_two_rounds WHERE id = ? AND game_id = ?`).run(roundId, gameId);
        if (result.changes) db.prepare(`UPDATE big_two_games SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
        return result.changes;
    })();
    if (!deleted) return res.status(404).json({ error: '该把记录不存在' });
    res.json({ success: true });
});

app.post('/big-two/games/:gameId/settle', requireLogin, (req, res) => {
    const gameId = parsePositiveId(req.params.gameId);
    if (!gameId) return res.status(400).json({ error: '牌局编号无效' });
    const game = getOwnedBigTwoGame(gameId, req.userId);
    if (!game) return res.status(404).json({ error: '牌局不存在或无权限访问' });
    if (game.play_mode === 'online') return res.status(409).json({ error: '线上对局请在牌桌里结束' });
    db.prepare(`UPDATE big_two_games SET status = 'settled', settled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
    res.json({ success: true });
});

app.post('/big-two/games/:gameId/reopen', requireLogin, (req, res) => {
    const gameId = parsePositiveId(req.params.gameId);
    if (!gameId) return res.status(400).json({ error: '牌局编号无效' });
    const game = getOwnedBigTwoGame(gameId, req.userId);
    if (!game) return res.status(404).json({ error: '牌局不存在或无权限访问' });
    if (game.play_mode === 'online') return res.status(409).json({ error: '线上对局请在牌桌里结束' });
    db.prepare(`UPDATE big_two_games SET status = 'active', settled_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(gameId);
    res.json({ success: true });
});

app.post('/big-two/games/:gameId/players/:playerId/share', requireLogin, (req, res) => {
    const gameId = parsePositiveId(req.params.gameId);
    const playerId = parsePositiveId(req.params.playerId);
    if (!gameId || !playerId) return res.status(400).json({ error: '牌局或玩家编号无效' });
    const game = getOwnedBigTwoGame(gameId, req.userId);
    if (!game) return res.status(404).json({ error: '牌局不存在或无权限访问' });
    const player = db.prepare(`SELECT id FROM big_two_players WHERE id = ? AND game_id = ?`).get(playerId, gameId);
    if (!player) return res.status(404).json({ error: '玩家不存在' });
    const token = crypto.randomBytes(18).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    db.transaction(() => {
        db.prepare(`DELETE FROM big_two_summary_shares WHERE game_id = ? AND player_id = ?`).run(gameId, playerId);
        db.prepare(`
            INSERT INTO big_two_summary_shares (game_id, player_id, token, expires_at)
            VALUES (?, ?, ?, ?)
        `).run(gameId, playerId, token, expiresAt);
    })();
    res.status(201).json({ token, expires_at: expiresAt });
});

app.get('/public/big-two/summary/:token', (req, res) => {
    const share = db.prepare(`
        SELECT s.game_id, s.player_id, s.expires_at
        FROM big_two_summary_shares s
        WHERE s.token = ?
    `).get(req.params.token);
    if (!share) return res.status(404).json({ error: '战绩链接不存在' });
    if (new Date(share.expires_at).getTime() <= Date.now()) return res.status(410).json({ error: '战绩链接已过期' });
    const game = db.prepare(`SELECT * FROM big_two_games WHERE id = ?`).get(share.game_id);
    if (!game) return res.status(404).json({ error: '牌局不存在' });
    const detail = getBigTwoDetail(game);
    const player = detail.players.find(item => Number(item.id) === Number(share.player_id));
    const stats = detail.summary.find(item => Number(item.player_id) === Number(share.player_id));
    if (!player || !stats) return res.status(404).json({ error: '玩家不存在' });
    res.json({
        game: {
            name: game.name,
            player_count: game.player_count,
            status: game.status,
            settled_at: game.settled_at,
            round_count: detail.rounds.length,
        },
        player: { name: player.name, ...stats },
        expires_at: share.expires_at,
    });
});

/* ======================================================
   STATISTICS API
   ====================================================== */

// 获取某活动的所有统计值（核心）
app.get('/activities/:id/stats', requireLogin, (req, res) => {
    const activity_id = req.params.id;

    const activity = db.prepare(`
        SELECT * FROM activities
        WHERE id = ? AND owner_id = ?
    `).get(activity_id, req.userId);

    if (!activity) return res.status(404).json({ error: "无权限访问" });

    // 获取人员
    const persons = db.prepare(`
        SELECT * FROM persons WHERE activity_id = ?
    `).all(activity_id);

    // 获取支出
    const expenses = db.prepare(`
        SELECT * FROM expenses WHERE activity_id = ?
    `).all(activity_id);

    // 计算个人总支出
    const personTotals = {};
    for (const p of persons) {
        personTotals[p.id] = 0;
    }
    for (const e of expenses) {
        personTotals[e.person_id] += e.amount;
    }

    // 总支出
    const totalExpense = expenses.reduce((s, e) => s + e.amount, 0);

    // 权重总和
    const totalWeight = persons.reduce((s, p) => s + p.weight, 0);

    // 计算每人应支付金额/应收金额
    const results = persons.map((p) => {
        const payShould = totalExpense * (p.weight / totalWeight);
        const personTotal = personTotals[p.id];
        const recvShould = personTotal - payShould;

        return {
            person_id: p.id,
            name: p.name,
            weight: p.weight,
            total_spent: personTotal,
            should_pay: payShould,
            should_receive: recvShould
        };
    });

    res.json({
        totalExpense,
        totalWeight,
        persons: results
    });
});

registerDouDizhuRoutes(app, { db, requireLogin });
registerBigTwoOnlineRoutes(app, { db, requireLogin });
registerDouDizhuOnlineRoutes(app, { db, requireLogin });
registerGuandanOnlineRoutes(app, { db, requireLogin });
registerGuandanScoreRoutes(app, { db, requireLogin });
registerMahjongRoutes(app, { db, requireLogin });
registerChineseEightBallRoutes(app, { db, requireLogin });
registerChaseScoreRoutes(app, { db, requireLogin });
registerDashboardRoutes(app, { db, requireLogin });
registerTexasHoldemRoutes(app, { db, requireLogin });
registerStockPositionCostRoutes(app, { db, requireLogin, requireActiveMember: requireStockCostMember });

/* ======================================================
   SERVER START
   ====================================================== */

app.get('/', (req, res) => res.send("Accounting API is running."));

// 统一将请求体解析错误（畸形 JSON / 超大请求体）返回为 JSON 格式，避免默认 HTML 错误页
app.use((err, req, res, next) => {
    if (!err) return next();
    if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
        return res.status(413).json({ error: '请求体过大' });
    }
    if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && (err.status === 400 || err.statusCode === 400))) {
        return res.status(400).json({ error: '请求体不是合法的 JSON 格式' });
    }
    return next(err);
});

const PORT = process.env.PORT || 3001;

if (require.main === module) {
    const server = app.listen(PORT, () => {
        console.log(`Server running at http://localhost:${PORT}`);
    });

    // 容器里 node 是 PID 1，不处理 SIGTERM 时 docker stop 会等 10 秒后 SIGKILL，
    // WAL 来不及合并。这里先停止接收新请求，再关闭数据库（最后一个连接关闭时 SQLite 会 checkpoint）。
    let shuttingDown = false;
    const shutdown = (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`收到 ${signal}，正在关闭后端...`);
        const forceExit = setTimeout(() => {
            console.error('等待请求结束超时，强制关闭数据库并退出');
            closeDatabaseAndExit(1);
        }, 5000);
        forceExit.unref();
        server.close(() => closeDatabaseAndExit(0));
        server.closeIdleConnections?.();
    };
    const closeDatabaseAndExit = (code) => {
        try {
            if (db.open) db.close();
        } catch (error) {
            console.error('关闭数据库失败', error);
            code = 1;
        }
        process.exit(code);
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = app;
