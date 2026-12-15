const bcrypt = require('bcryptjs');
const { clearSessionCookies } = require('./auth');
const {
    ACTIVE_MEMBERSHIP_SQL,
    getMembership,
    isoTimestamp,
    membershipSnapshot,
    timestampMs,
} = require('./membership');

const MAX_NICKNAME_LENGTH = 20;

const MEMBERSHIP_JOIN_COLUMNS = `
    m.kind AS membership_kind,
    m.started_at AS membership_started_at,
    m.expires_at AS membership_expires_at,
    m.revoked_at AS membership_revoked_at
`;

function withMembership(row, { includeRevokedAt = false } = {}) {
    if (!row) return row;
    const {
        membership_kind,
        membership_started_at,
        membership_expires_at,
        membership_revoked_at,
        ...user
    } = row;
    return {
        ...user,
        ...(Object.hasOwn(user, 'created_at') ? { created_at: isoTimestamp(user.created_at) } : {}),
        ...(Object.hasOwn(user, 'updated_at') ? { updated_at: isoTimestamp(user.updated_at) } : {}),
        ...(Object.hasOwn(user, 'last_login_at') ? { last_login_at: isoTimestamp(user.last_login_at) } : {}),
        membership: membershipSnapshot({
            kind: membership_kind,
            started_at: membership_started_at,
            expires_at: membership_expires_at,
            revoked_at: membership_revoked_at,
        }, { includeRevokedAt }),
    };
}

function validatePassword(password) {
    if (typeof password !== 'string' || Array.from(password).length < 8) {
        return '密码至少需要 8 个字符';
    }
    if (Buffer.byteLength(password, 'utf8') > 72) {
        return '密码不能超过 72 个 UTF-8 字节';
    }
    return null;
}

function truncateNickname(value, maxLength = MAX_NICKNAME_LENGTH) {
    if (typeof value !== 'string') return '';
    return Array.from(value.trim()).slice(0, maxLength).join('');
}

function normalizeNickname(value) {
    if (typeof value !== 'string') return null;
    const nickname = value.trim();
    const length = Array.from(nickname).length;
    if (length < 1 || length > MAX_NICKNAME_LENGTH) return null;
    return nickname;
}

function pairFor(firstId, secondId) {
    const first = Number(firstId);
    const second = Number(secondId);
    return first < second ? [first, second] : [second, first];
}

function insertNotification(db, { recipientId, actorId = null, type, entityType = null, entityId = null, data = null }) {
    db.prepare(`
        INSERT INTO notifications (recipient_id, actor_id, type, entity_type, entity_id, data)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(recipientId, actorId, type, entityType, entityId, data ? JSON.stringify(data) : null);
}

function insertAudit(db, { actorUserId = null, targetUserId = null, action, metadata = null }) {
    db.prepare(`
        INSERT INTO audit_logs (actor_user_id, target_user_id, action, metadata)
        VALUES (?, ?, ?, ?)
    `).run(actorUserId, targetUserId, action, metadata ? JSON.stringify(metadata) : null);
}

function safeJson(value) {
    if (!value) return null;
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}

function registerUserSystemRoutes(app, { db, requireLogin, requireAdmin, getUserInviteQuota = null, getInvitedBySummary = null }) {
    app.get('/me', requireLogin, (req, res) => {
        const user = db.prepare(`
            SELECT id, username, COALESCE(nickname, username) AS nickname, role,
                   allow_friend_requests, created_at, updated_at, last_login_at
            FROM users WHERE id = ?
        `).get(req.userId);
        if (!user) return res.status(404).json({ error: '用户不存在' });
        res.json({
            ...user,
            created_at: isoTimestamp(user.created_at),
            updated_at: isoTimestamp(user.updated_at),
            last_login_at: isoTimestamp(user.last_login_at),
            allow_friend_requests: Boolean(user.allow_friend_requests),
            membership: req.currentUser.membership,
        });
    });

    app.patch('/me/profile', requireLogin, (req, res) => {
        const nickname = normalizeNickname(req.body?.nickname);
        if (!nickname) return res.status(400).json({ error: `昵称长度需为 1-${MAX_NICKNAME_LENGTH} 个字符` });

        db.prepare(`UPDATE users SET nickname = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
            .run(nickname, req.userId);
        res.json({ success: true, nickname });
    });

    app.patch('/me/privacy', requireLogin, (req, res) => {
        if (typeof req.body.allowFriendRequests !== 'boolean') {
            return res.status(400).json({ error: 'allowFriendRequests 必须是布尔值' });
        }
        db.prepare(`UPDATE users SET allow_friend_requests = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
            .run(req.body.allowFriendRequests ? 1 : 0, req.userId);
        res.json({ success: true, allow_friend_requests: req.body.allowFriendRequests });
    });

    app.post('/me/password', requireLogin, (req, res) => {
        const { currentPassword, newPassword, newPasswordConfirm } = req.body || {};
        if (
            typeof currentPassword !== 'string'
            || typeof newPassword !== 'string'
            || typeof newPasswordConfirm !== 'string'
            || !currentPassword
            || !newPassword
            || !newPasswordConfirm
        ) {
            return res.status(400).json({ error: '请完整填写当前密码和两次新密码' });
        }
        if (newPassword !== newPasswordConfirm) {
            return res.status(400).json({ error: '两次输入的新密码不一致' });
        }
        const passwordError = validatePassword(newPassword);
        if (passwordError) return res.status(400).json({ error: passwordError });

        const user = db.prepare(`SELECT password FROM users WHERE id = ?`).get(req.userId);
        if (!user || !bcrypt.compareSync(currentPassword, user.password)) {
            return res.status(400).json({ error: '当前密码错误' });
        }

        const hashed = bcrypt.hashSync(newPassword, 10);
        db.transaction(() => {
            db.prepare(`UPDATE users SET password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
                .run(hashed, req.userId);
            insertAudit(db, {
                actorUserId: req.userId,
                targetUserId: req.userId,
                action: 'user.password_changed',
            });
            insertNotification(db, {
                recipientId: req.userId,
                actorId: req.userId,
                type: 'security_password_changed',
            });
            db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(req.userId);
        })();

        clearSessionCookies(res);
        res.json({ success: true, reauthRequired: true });
    });

    app.get('/me/sessions', requireLogin, (req, res) => {
        const sessions = db.prepare(`
            SELECT id, user_agent, created_at, last_seen_at, expires_at
            FROM sessions
            WHERE user_id = ? AND julianday(expires_at) > julianday('now')
            ORDER BY last_seen_at DESC
        `).all(req.userId).map(session => ({
            ...session,
            created_at: isoTimestamp(session.created_at),
            last_seen_at: isoTimestamp(session.last_seen_at),
            expires_at: isoTimestamp(session.expires_at),
            is_current: Number(session.id) === req.sessionId,
        }));
        res.json(sessions);
    });

    app.delete('/me/sessions/others', requireLogin, (req, res) => {
        const result = db.prepare(`DELETE FROM sessions WHERE user_id = ? AND id <> ?`)
            .run(req.userId, req.sessionId);
        res.json({ success: true, revoked: result.changes });
    });

    app.delete('/me/sessions/:id', requireLogin, (req, res) => {
        const sessionId = Number(req.params.id);
        if (!Number.isInteger(sessionId)) return res.status(400).json({ error: '无效会话 ID' });

        const result = db.prepare(`DELETE FROM sessions WHERE id = ? AND user_id = ?`)
            .run(sessionId, req.userId);
        if (result.changes === 0) return res.status(404).json({ error: '会话不存在' });

        const revokedCurrent = sessionId === req.sessionId;
        if (revokedCurrent) clearSessionCookies(res);
        res.json({ success: true, revokedCurrent });
    });

    app.get('/users/lookup', requireLogin, (req, res) => {
        if (req.currentUser.role === 'admin') {
            return res.status(403).json({ error: '管理员账号不支持好友功能' });
        }
        const username = typeof req.query.username === 'string' ? req.query.username.trim() : '';
        if (!username) return res.status(400).json({ error: '请输入用户名' });

        const user = db.prepare(`
            SELECT id, username, COALESCE(nickname, username) AS nickname, allow_friend_requests
            FROM users WHERE username = ? AND id <> ? AND role = 'user'
        `).get(username, req.userId);
        if (!user) return res.status(404).json({ error: '未找到用户' });

        const blocked = db.prepare(`
            SELECT 1 FROM user_blocks
            WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
        `).get(req.userId, user.id, user.id, req.userId);
        if (blocked) return res.status(404).json({ error: '未找到用户' });

        const [lowId, highId] = pairFor(req.userId, user.id);
        const friendship = db.prepare(`SELECT 1 FROM friendships WHERE user_low_id = ? AND user_high_id = ?`)
            .get(lowId, highId);
        const request = db.prepare(`
            SELECT sender_id, receiver_id FROM friend_requests
            WHERE status = 'pending'
              AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
        `).get(req.userId, user.id, user.id, req.userId);

        let relationship = 'none';
        if (friendship) relationship = 'friends';
        else if (request?.sender_id === req.userId) relationship = 'outgoing_pending';
        else if (request) relationship = 'incoming_pending';

        res.json({
            id: user.id,
            username: user.username,
            nickname: user.nickname,
            allow_friend_requests: Boolean(user.allow_friend_requests),
            relationship,
        });
    });

    app.get('/friends', requireLogin, (req, res) => {
        const friends = db.prepare(`
            SELECT
                u.id,
                u.username,
                COALESCE(u.nickname, u.username) AS nickname,
                f.created_at AS friends_since
            FROM friendships f
            JOIN users u ON u.id = CASE WHEN f.user_low_id = ? THEN f.user_high_id ELSE f.user_low_id END
            WHERE f.user_low_id = ? OR f.user_high_id = ?
            ORDER BY LOWER(COALESCE(u.nickname, u.username)), u.username
        `).all(req.userId, req.userId, req.userId).map(friend => ({
            ...friend,
            friends_since: isoTimestamp(friend.friends_since),
        }));
        res.json(friends);
    });

    app.get('/friend-requests', requireLogin, (req, res) => {
        const incoming = db.prepare(`
            SELECT r.id, r.created_at, u.id AS user_id, u.username,
                   COALESCE(u.nickname, u.username) AS nickname
            FROM friend_requests r
            JOIN users u ON u.id = r.sender_id
            WHERE r.receiver_id = ? AND r.status = 'pending'
            ORDER BY r.created_at DESC
        `).all(req.userId).map(item => ({
            ...item,
            created_at: isoTimestamp(item.created_at),
        }));
        const outgoing = db.prepare(`
            SELECT r.id, r.created_at, u.id AS user_id, u.username,
                   COALESCE(u.nickname, u.username) AS nickname
            FROM friend_requests r
            JOIN users u ON u.id = r.receiver_id
            WHERE r.sender_id = ? AND r.status = 'pending'
            ORDER BY r.created_at DESC
        `).all(req.userId).map(item => ({
            ...item,
            created_at: isoTimestamp(item.created_at),
        }));
        res.json({ incoming, outgoing });
    });

    app.post('/friend-requests', requireLogin, (req, res) => {
        if (req.currentUser.role === 'admin') {
            return res.status(403).json({ error: '管理员账号不支持好友功能' });
        }
        const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
        if (!username) return res.status(400).json({ error: '请输入用户名' });

        const target = db.prepare(`
            SELECT id, username, COALESCE(nickname, username) AS nickname, allow_friend_requests
            FROM users WHERE username = ? AND role = 'user'
        `).get(username);
        if (!target) return res.status(404).json({ error: '未找到用户' });

        const blocked = db.prepare(`
            SELECT 1 FROM user_blocks
            WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
        `).get(req.userId, target.id, target.id, req.userId);
        if (blocked) return res.status(404).json({ error: '未找到用户' });

        if (target.id === req.userId) return res.status(400).json({ error: '不能添加自己为好友' });
        if (!target.allow_friend_requests) return res.status(403).json({ error: '对方当前不接受好友申请' });

        const [lowId, highId] = pairFor(req.userId, target.id);
        if (db.prepare(`SELECT 1 FROM friendships WHERE user_low_id = ? AND user_high_id = ?`).get(lowId, highId)) {
            return res.status(409).json({ error: '你们已经是好友', code: 'already_friends' });
        }

        const pending = db.prepare(`
            SELECT id, sender_id FROM friend_requests
            WHERE status = 'pending'
              AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
        `).get(req.userId, target.id, target.id, req.userId);
        if (pending) {
            const code = pending.sender_id === req.userId ? 'outgoing_pending' : 'incoming_pending';
            return res.status(409).json({
                error: code === 'outgoing_pending' ? '好友申请已发送' : '对方已有一条待你处理的申请',
                code,
                requestId: pending.id,
            });
        }

        const requestId = db.transaction(() => {
            const result = db.prepare(`
                INSERT INTO friend_requests (sender_id, receiver_id) VALUES (?, ?)
            `).run(req.userId, target.id);
            insertNotification(db, {
                recipientId: target.id,
                actorId: req.userId,
                type: 'friend_request',
                entityType: 'friend_request',
                entityId: result.lastInsertRowid,
            });
            return result.lastInsertRowid;
        })();

        res.status(201).json({ success: true, id: requestId });
    });

    app.post('/friend-requests/:id/accept', requireLogin, (req, res) => {
        const request = db.prepare(`
            SELECT * FROM friend_requests WHERE id = ? AND receiver_id = ? AND status = 'pending'
        `).get(req.params.id, req.userId);
        if (!request) return res.status(404).json({ error: '待处理申请不存在' });

        const [lowId, highId] = pairFor(request.sender_id, request.receiver_id);
        db.transaction(() => {
            db.prepare(`INSERT OR IGNORE INTO friendships (user_low_id, user_high_id) VALUES (?, ?)`)
                .run(lowId, highId);
            db.prepare(`UPDATE friend_requests SET status = 'accepted', responded_at = CURRENT_TIMESTAMP WHERE id = ?`)
                .run(request.id);
            insertNotification(db, {
                recipientId: request.sender_id,
                actorId: req.userId,
                type: 'friend_accepted',
                entityType: 'user',
                entityId: req.userId,
            });
        })();
        res.json({ success: true });
    });

    app.post('/friend-requests/:id/reject', requireLogin, (req, res) => {
        const request = db.prepare(`
            SELECT * FROM friend_requests WHERE id = ? AND receiver_id = ? AND status = 'pending'
        `).get(req.params.id, req.userId);
        if (!request) return res.status(404).json({ error: '待处理申请不存在' });

        db.transaction(() => {
            db.prepare(`UPDATE friend_requests SET status = 'rejected', responded_at = CURRENT_TIMESTAMP WHERE id = ?`)
                .run(request.id);
            insertNotification(db, {
                recipientId: request.sender_id,
                actorId: req.userId,
                type: 'friend_rejected',
                entityType: 'user',
                entityId: req.userId,
            });
        })();
        res.json({ success: true });
    });

    app.delete('/friend-requests/:id', requireLogin, (req, res) => {
        const result = db.prepare(`
            UPDATE friend_requests
            SET status = 'cancelled', responded_at = CURRENT_TIMESTAMP
            WHERE id = ? AND sender_id = ? AND status = 'pending'
        `).run(req.params.id, req.userId);
        if (result.changes === 0) return res.status(404).json({ error: '待撤回申请不存在' });
        res.json({ success: true });
    });

    app.delete('/friends/:userId', requireLogin, (req, res) => {
        const targetId = Number(req.params.userId);
        if (!Number.isInteger(targetId) || targetId === req.userId) {
            return res.status(400).json({ error: '无效用户 ID' });
        }
        const [lowId, highId] = pairFor(req.userId, targetId);
        const result = db.transaction(() => {
            const deletion = db.prepare(`DELETE FROM friendships WHERE user_low_id = ? AND user_high_id = ?`)
                .run(lowId, highId);
            if (deletion.changes > 0) {
                insertNotification(db, {
                    recipientId: targetId,
                    actorId: req.userId,
                    type: 'friend_removed',
                    entityType: 'user',
                    entityId: req.userId,
                });
            }
            return deletion;
        })();
        if (result.changes === 0) return res.status(404).json({ error: '好友关系不存在' });
        res.json({ success: true });
    });

    app.get('/blocks', requireLogin, (req, res) => {
        const blocked = db.prepare(`
            SELECT u.id, u.username, COALESCE(u.nickname, u.username) AS nickname, b.created_at
            FROM user_blocks b JOIN users u ON u.id = b.blocked_id
            WHERE b.blocker_id = ? ORDER BY b.created_at DESC
        `).all(req.userId).map(item => ({
            ...item,
            created_at: isoTimestamp(item.created_at),
        }));
        res.json(blocked);
    });

    app.post('/blocks', requireLogin, (req, res) => {
        if (req.currentUser.role === 'admin') {
            return res.status(403).json({ error: '管理员账号不支持拉黑功能' });
        }
        const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
        if (!username) return res.status(400).json({ error: '请输入用户名' });
        const target = db.prepare(`SELECT id FROM users WHERE username = ? AND role = 'user'`).get(username);
        if (!target) return res.status(404).json({ error: '未找到用户' });
        if (target.id === req.userId) return res.status(400).json({ error: '不能拉黑自己' });

        db.transaction(() => {
            db.prepare(`INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)`)
                .run(req.userId, target.id);
            const [lowId, highId] = pairFor(req.userId, target.id);
            db.prepare(`DELETE FROM friendships WHERE user_low_id = ? AND user_high_id = ?`).run(lowId, highId);
            db.prepare(`
                UPDATE friend_requests SET status = 'cancelled', responded_at = CURRENT_TIMESTAMP
                WHERE status = 'pending'
                  AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
            `).run(req.userId, target.id, target.id, req.userId);
        })();
        res.status(201).json({ success: true });
    });

    app.delete('/blocks/:userId', requireLogin, (req, res) => {
        const result = db.prepare(`DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?`)
            .run(req.userId, req.params.userId);
        if (result.changes === 0) return res.status(404).json({ error: '拉黑记录不存在' });
        res.json({ success: true });
    });

    app.get('/notifications', requireLogin, (req, res) => {
        const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
        const cursor = Number(req.query.cursor);
        const unreadOnly = req.query.unreadOnly === 'true';
        const conditions = ['n.recipient_id = ?'];
        const params = [req.userId];
        if (Number.isInteger(cursor) && cursor > 0) {
            conditions.push('n.id < ?');
            params.push(cursor);
        }
        if (unreadOnly) conditions.push('n.read_at IS NULL');
        params.push(limit);

        const notifications = db.prepare(`
            SELECT n.id, n.type, n.entity_type, n.entity_id, n.data, n.read_at, n.created_at,
                   u.id AS actor_id, u.username AS actor_username,
                   COALESCE(u.nickname, u.username) AS actor_nickname
            FROM notifications n
            LEFT JOIN users u ON u.id = n.actor_id
            WHERE ${conditions.join(' AND ')}
            ORDER BY n.id DESC LIMIT ?
        `).all(...params).map(item => ({
            ...item,
            data: safeJson(item.data),
            created_at: isoTimestamp(item.created_at),
            read_at: isoTimestamp(item.read_at),
        }));
        res.json({
            items: notifications,
            nextCursor: notifications.length === limit ? notifications[notifications.length - 1].id : null,
        });
    });

    app.get('/notifications/unread-count', requireLogin, (req, res) => {
        const row = db.prepare(`SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND read_at IS NULL`)
            .get(req.userId);
        res.json({ count: row.count });
    });

    app.patch('/notifications/:id/read', requireLogin, (req, res) => {
        const result = db.prepare(`
            UPDATE notifications SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
            WHERE id = ? AND recipient_id = ?
        `).run(req.params.id, req.userId);
        if (result.changes === 0) return res.status(404).json({ error: '通知不存在' });
        res.json({ success: true });
    });

    app.post('/notifications/read-all', requireLogin, (req, res) => {
        const result = db.prepare(`
            UPDATE notifications SET read_at = CURRENT_TIMESTAMP
            WHERE recipient_id = ? AND read_at IS NULL
        `).run(req.userId);
        res.json({ success: true, updated: result.changes });
    });

    app.get('/admin/stats', requireLogin, requireAdmin, (req, res) => {
        const scalar = sql => db.prepare(sql).get().count;
        res.json({
            users: scalar(`SELECT COUNT(*) AS count FROM users`),
            normalUsers: scalar(`SELECT COUNT(*) AS count FROM users WHERE role = 'user'`),
            admins: scalar(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`),
            activeMembers: scalar(`
                SELECT COUNT(*) AS count
                FROM user_memberships m JOIN users u ON u.id = m.user_id
                WHERE u.role = 'user' AND ${ACTIVE_MEMBERSHIP_SQL}
            `),
            expiringMembers30d: scalar(`
                SELECT COUNT(*) AS count
                FROM user_memberships m JOIN users u ON u.id = m.user_id
                WHERE u.role = 'user' AND ${ACTIVE_MEMBERSHIP_SQL}
                  AND m.kind = 'timed'
                  AND julianday(m.expires_at) <= julianday('now', '+30 day')
            `),
            newUsers7d: scalar(`SELECT COUNT(*) AS count FROM users WHERE datetime(created_at) >= datetime('now', '-7 day')`),
            activeUsers7d: scalar(`SELECT COUNT(*) AS count FROM users WHERE datetime(last_login_at) >= datetime('now', '-7 day')`),
            activeUsers30d: scalar(`SELECT COUNT(*) AS count FROM users WHERE datetime(last_login_at) >= datetime('now', '-30 day')`),
            activities: scalar(`SELECT COUNT(*) AS count FROM activities`),
            expenses: scalar(`SELECT COUNT(*) AS count FROM expenses`),
            friendships: scalar(`SELECT COUNT(*) AS count FROM friendships`),
            pendingFriendRequests: scalar(`SELECT COUNT(*) AS count FROM friend_requests WHERE status = 'pending'`),
            activeInviteCodes: scalar(`
                SELECT COUNT(*) AS count FROM invite_codes
                WHERE revoked_at IS NULL
                  AND (expires_at IS NULL OR julianday(expires_at) > julianday('now'))
                  AND (max_uses IS NULL OR used_count < max_uses)
            `),
            invitedUsers: scalar(`SELECT COUNT(*) AS count FROM invite_code_uses`),
            bigTwoGames: scalar(`SELECT COUNT(*) AS count FROM big_two_games`),
            douDizhuGames: scalar(`SELECT COUNT(*) AS count FROM dou_dizhu_games`),
            texasHoldemGames: scalar(`SELECT COUNT(*) AS count FROM texas_holdem_games`),
            guandanGames: scalar(`SELECT COUNT(*) AS count FROM guandan_games`),
            chineseEightBallGames: scalar(`SELECT COUNT(*) AS count FROM chinese_eight_ball_games`),
            chaseScoreGames: scalar(`SELECT COUNT(*) AS count FROM chase_score_games`),
            stockCostBooks: scalar(`SELECT COUNT(*) AS count FROM stock_cost_books`),
            activeSessions: scalar(`SELECT COUNT(*) AS count FROM sessions WHERE julianday(expires_at) > julianday('now')`),
        });
    });

    app.get('/admin/users', requireLogin, requireAdmin, (req, res) => {
        const page = Math.max(Number(req.query.page) || 1, 1);
        const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
        const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';
        const role = ['user', 'admin'].includes(req.query.role) ? req.query.role : null;
        const membership = ['member', 'standard'].includes(req.query.membership) ? req.query.membership : null;
        const conditions = [];
        const params = [];
        if (query) {
            conditions.push(`(u.username LIKE ? OR COALESCE(u.nickname, u.username) LIKE ?)`);
            params.push(`%${query}%`, `%${query}%`);
        }
        if (role) {
            conditions.push(`u.role = ?`);
            params.push(role);
        }
        if (membership) conditions.push(`u.role = 'user'`);
        if (membership === 'member') conditions.push(`COALESCE((${ACTIVE_MEMBERSHIP_SQL}), 0) = 1`);
        if (membership === 'standard') conditions.push(`COALESCE((${ACTIVE_MEMBERSHIP_SQL}), 0) = 0`);
        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const total = db.prepare(`
            SELECT COUNT(*) AS count FROM users u
            LEFT JOIN user_memberships m ON m.user_id = u.id
            ${where}
        `).get(...params).count;
        const rows = db.prepare(`
            SELECT u.id, u.username, COALESCE(u.nickname, u.username) AS nickname, u.role,
                   u.allow_friend_requests, u.created_at, u.updated_at, u.last_login_at,
                   ${MEMBERSHIP_JOIN_COLUMNS},
                   (SELECT COUNT(*) FROM activities a WHERE a.owner_id = u.id) AS activity_count,
                   (SELECT COUNT(*) FROM expenses e JOIN activities a ON a.id = e.activity_id WHERE a.owner_id = u.id) AS expense_count,
                   (SELECT COUNT(*) FROM configs c WHERE c.owner_id = u.id) AS config_count,
                   (SELECT COUNT(*) FROM friendships f WHERE f.user_low_id = u.id OR f.user_high_id = u.id) AS friend_count,
                   (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND julianday(s.expires_at) > julianday('now')) AS session_count
            FROM users u
            LEFT JOIN user_memberships m ON m.user_id = u.id
            ${where}
            ORDER BY u.id ASC LIMIT ? OFFSET ?
        `).all(...params, limit, (page - 1) * limit).map(row => withMembership(row));
        res.json({ items: rows, page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1) });
    });

    app.get('/admin/users/:id', requireLogin, requireAdmin, (req, res) => {
        const user = db.prepare(`
            SELECT u.id, u.username, COALESCE(u.nickname, u.username) AS nickname, u.role,
                   u.allow_friend_requests, u.created_at, u.updated_at, u.last_login_at,
                   ${MEMBERSHIP_JOIN_COLUMNS},
                   (SELECT COUNT(*) FROM activities a WHERE a.owner_id = u.id) AS activity_count,
                   (SELECT COUNT(*) FROM expenses e JOIN activities a ON a.id = e.activity_id WHERE a.owner_id = u.id) AS expense_count,
                   (SELECT COUNT(*) FROM configs c WHERE c.owner_id = u.id) AS config_count,
                   (SELECT COUNT(*) FROM share_links sl JOIN activities a ON a.id = sl.activity_id WHERE a.owner_id = u.id) AS share_count,
                   (SELECT COUNT(*) FROM friendships f WHERE f.user_low_id = u.id OR f.user_high_id = u.id) AS friend_count,
                   (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND julianday(s.expires_at) > julianday('now')) AS session_count,
                   (SELECT COUNT(*) FROM big_two_games g WHERE g.owner_id = u.id) AS big_two_game_count,
                   (SELECT COUNT(*) FROM dou_dizhu_games g WHERE g.owner_id = u.id) AS dou_dizhu_game_count,
                   (SELECT COUNT(*) FROM texas_holdem_games g WHERE g.owner_id = u.id) AS texas_holdem_game_count,
                   (SELECT COUNT(*) FROM guandan_games g WHERE g.owner_id = u.id) AS guandan_game_count,
                   (SELECT COUNT(*) FROM chinese_eight_ball_games g WHERE g.owner_id = u.id) AS chinese_eight_ball_game_count,
                   (SELECT COUNT(*) FROM chase_score_games g WHERE g.owner_id = u.id) AS chase_score_game_count,
                   (SELECT COUNT(*) FROM stock_cost_books b WHERE b.owner_id = u.id) AS stock_cost_book_count
            FROM users u
            LEFT JOIN user_memberships m ON m.user_id = u.id
            WHERE u.id = ?
        `).get(req.params.id);
        if (!user) return res.status(404).json({ error: '用户不存在' });
        const payload = withMembership(user, { includeRevokedAt: true });
        if (getUserInviteQuota) payload.invite_quota = getUserInviteQuota(db, user.id);
        if (getInvitedBySummary) payload.invited_by = getInvitedBySummary(db, user.id);
        res.json(payload);
    });

    app.delete('/admin/users/:id/sessions', requireLogin, requireAdmin, (req, res) => {
        const targetId = Number(req.params.id);
        if (!Number.isInteger(targetId) || targetId <= 0) {
            return res.status(400).json({ error: '无效用户 ID' });
        }
        if (targetId === req.userId) {
            return res.status(400).json({ error: '请前往“我的安全”注销自己的登录设备' });
        }
        const target = db.prepare(`SELECT id, role FROM users WHERE id = ?`).get(targetId);
        if (!target) return res.status(404).json({ error: '用户不存在' });

        const revoked = db.transaction(() => {
            const deletion = db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(targetId);
            insertAudit(db, {
                actorUserId: req.userId,
                targetUserId: targetId,
                action: 'admin.sessions_revoked',
                metadata: { revoked: deletion.changes },
            });
            if (target.role === 'user' && deletion.changes > 0) {
                insertNotification(db, {
                    recipientId: targetId,
                    actorId: req.userId,
                    type: 'admin_sessions_revoked',
                    data: { revoked: deletion.changes },
                });
            }
            return deletion.changes;
        })();

        res.json({ success: true, revoked });
    });

    app.patch('/admin/users/:id/membership', requireLogin, requireAdmin, (req, res) => {
        const targetId = Number(req.params.id);
        if (!Number.isInteger(targetId) || targetId <= 0) return res.status(400).json({ error: '无效用户 ID' });

        const target = db.prepare(`SELECT id, role FROM users WHERE id = ?`).get(targetId);
        if (!target) return res.status(404).json({ error: '用户不存在' });
        if (target.role !== 'user') return res.status(400).json({ error: '管理员账号不适用会员身份' });

        const action = req.body?.action;
        if (!['extend', 'setExpiry', 'setLifetime', 'revoke'].includes(action)) {
            return res.status(400).json({ error: '不支持的会员操作' });
        }

        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const before = getMembership(db, targetId, { includeRevokedAt: true, nowMs });
        let nextRecord = null;

        if (action === 'extend') {
            const durationDays = Number(req.body.durationDays);
            if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650) {
                return res.status(400).json({ error: '续期天数需为 1-3650 的整数' });
            }
            if (before.is_member && before.kind === 'lifetime') {
                return res.status(409).json({ error: '永久会员无需续期' });
            }
            const baseMs = before.is_member && before.kind === 'timed'
                ? Math.max(timestampMs(before.expires_at), nowMs)
                : nowMs;
            nextRecord = {
                kind: 'timed',
                started_at: before.is_member ? before.started_at : nowIso,
                expires_at: new Date(baseMs + durationDays * 24 * 60 * 60 * 1000).toISOString(),
            };
        }

        if (action === 'setExpiry') {
            const expiresAt = req.body.expiresAt;
            const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
            const expiresMs = typeof expiresAt === 'string' && isoPattern.test(expiresAt)
                ? timestampMs(expiresAt)
                : NaN;
            if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
                return res.status(400).json({ error: '到期时间必须晚于当前时间' });
            }
            nextRecord = {
                kind: 'timed',
                started_at: before.is_member ? before.started_at : nowIso,
                expires_at: new Date(expiresMs).toISOString(),
            };
        }

        if (action === 'setLifetime') {
            nextRecord = {
                kind: 'lifetime',
                started_at: before.is_member ? before.started_at : nowIso,
                expires_at: null,
            };
        }

        if (action === 'revoke' && !before.is_member) {
            return res.status(409).json({ error: '该用户当前不是有效会员' });
        }

        const result = db.transaction(() => {
            if (action === 'revoke') {
                db.prepare(`
                    UPDATE user_memberships
                    SET revoked_at = ?, updated_by_user_id = ?, updated_at = ?
                    WHERE user_id = ?
                `).run(nowIso, req.userId, nowIso, targetId);
            } else {
                db.prepare(`
                    INSERT INTO user_memberships
                        (user_id, kind, started_at, expires_at, revoked_at, updated_by_user_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, NULL, ?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET
                        kind = excluded.kind,
                        started_at = excluded.started_at,
                        expires_at = excluded.expires_at,
                        revoked_at = NULL,
                        updated_by_user_id = excluded.updated_by_user_id,
                        updated_at = excluded.updated_at
                `).run(
                    targetId,
                    nextRecord.kind,
                    nextRecord.started_at,
                    nextRecord.expires_at,
                    req.userId,
                    nowIso,
                    nowIso,
                );
            }

            const after = getMembership(db, targetId, { includeRevokedAt: true, nowMs });
            const event = action === 'revoke'
                ? 'revoked'
                : before.is_member ? 'updated' : 'activated';
            const metadata = { operation: action, before, after };

            insertAudit(db, {
                actorUserId: req.userId,
                targetUserId: targetId,
                action: `admin.membership_${event}`,
                metadata,
            });
            insertNotification(db, {
                recipientId: targetId,
                actorId: req.userId,
                type: `membership_${event}`,
                entityType: 'user_membership',
                entityId: targetId,
                data: { membership: after },
            });
            return after;
        })();

        res.json({ success: true, membership: result });
    });

    app.get('/admin/audit-logs', requireLogin, requireAdmin, (req, res) => {
        const page = Math.max(Math.floor(Number(req.query.page)) || 1, 1);
        const limit = Math.min(Math.max(Math.floor(Number(req.query.limit)) || 20, 1), 100);
        const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
        const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';

        const conditions = [];
        const params = [];
        if (action) {
            conditions.push(`l.action = ?`);
            params.push(action);
        }
        if (query) {
            const pattern = `%${query}%`;
            conditions.push(`(
                COALESCE(actor.username, '') LIKE ?
                OR COALESCE(actor.nickname, actor.username, '') LIKE ?
                OR COALESCE(target.username, '') LIKE ?
                OR COALESCE(target.nickname, target.username, '') LIKE ?
            )`);
            params.push(pattern, pattern, pattern, pattern);
        }
        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

        const total = db.prepare(`
            SELECT COUNT(*) AS count
            FROM audit_logs l
            LEFT JOIN users actor ON actor.id = l.actor_user_id
            LEFT JOIN users target ON target.id = l.target_user_id
            ${where}
        `).get(...params).count;

        const items = db.prepare(`
            SELECT l.id, l.action, l.metadata, l.created_at,
                   actor.username AS actor_username,
                   COALESCE(actor.nickname, actor.username) AS actor_nickname,
                   target.username AS target_username,
                   COALESCE(target.nickname, target.username) AS target_nickname
            FROM audit_logs l
            LEFT JOIN users actor ON actor.id = l.actor_user_id
            LEFT JOIN users target ON target.id = l.target_user_id
            ${where}
            ORDER BY l.id DESC LIMIT ? OFFSET ?
        `).all(...params, limit, (page - 1) * limit).map(log => ({
            ...log,
            metadata: safeJson(log.metadata),
            created_at: isoTimestamp(log.created_at),
        }));

        res.json({
            items,
            page,
            limit,
            total,
            totalPages: Math.max(Math.ceil(total / limit), 1),
        });
    });
}

module.exports = {
    MAX_NICKNAME_LENGTH,
    insertAudit,
    insertNotification,
    normalizeNickname,
    registerUserSystemRoutes,
    truncateNickname,
    validatePassword,
};
