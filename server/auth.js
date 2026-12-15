const crypto = require('crypto');
const { membershipRecordFromJoinedRow, membershipSnapshot, timestampMs } = require('./membership');

const SESSION_COOKIE = 'scorehub_session';
const LEGACY_SESSION_COOKIE = 'session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_USER_AGENT_LENGTH = 512;

function hashToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}

function createSession(db, userId, req) {
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    const rawUserAgent = req.get('user-agent');
    const trimmedUserAgent = typeof rawUserAgent === 'string' ? rawUserAgent.trim() : '';
    const userAgent = trimmedUserAgent ? trimmedUserAgent.slice(0, MAX_USER_AGENT_LENGTH) : null;
    const result = db.prepare(`
        INSERT INTO sessions (user_id, token_hash, user_agent, expires_at)
        VALUES (?, ?, ?, ?)
    `).run(userId, hashToken(token), userAgent, expiresAt);

    return { id: result.lastInsertRowid, token, expiresAt };
}

function setSessionCookie(res, token) {
    res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        maxAge: SESSION_TTL_MS,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
    });
    res.clearCookie(LEGACY_SESSION_COOKIE, { path: '/' });
}

function clearSessionCookies(res) {
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.clearCookie(LEGACY_SESSION_COOKIE, { path: '/' });
}

function getAuthenticatedSession(db, req) {
    const token = req.cookies[SESSION_COOKIE];
    if (!token || typeof token !== 'string') return null;

    const session = db.prepare(`
        SELECT
            s.id AS session_id,
            s.user_id,
            s.expires_at,
            s.last_seen_at,
            u.username,
            u.nickname,
            u.role,
            u.allow_friend_requests,
            m.kind AS membership_kind,
            m.started_at AS membership_started_at,
            m.expires_at AS membership_expires_at,
            m.revoked_at AS membership_revoked_at
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        LEFT JOIN user_memberships m ON m.user_id = u.id
        WHERE s.token_hash = ?
    `).get(hashToken(token));

    if (!session) return null;
    const expiresMs = timestampMs(session.expires_at);
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
        db.prepare(`DELETE FROM sessions WHERE id = ?`).run(session.session_id);
        return null;
    }

    const lastSeen = timestampMs(session.last_seen_at);
    if (!Number.isFinite(lastSeen) || Date.now() - lastSeen > 5 * 60 * 1000) {
        db.prepare(`UPDATE sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?`).run(session.session_id);
    }

    return {
        ...session,
        membership: membershipSnapshot(membershipRecordFromJoinedRow(session)),
    };
}

function createRequireLogin(db) {
    return (req, res, next) => {
        const session = getAuthenticatedSession(db, req);
        if (!session) {
            clearSessionCookies(res);
            return res.status(401).json({ error: '未登录或会话已过期' });
        }

        req.userId = Number(session.user_id);
        req.sessionId = Number(session.session_id);
        req.currentUser = {
            id: Number(session.user_id),
            username: session.username,
            nickname: session.nickname || session.username,
            role: session.role,
            allow_friend_requests: Boolean(session.allow_friend_requests),
            membership: session.membership,
        };
        next();
    };
}

function createRequireAdmin() {
    return (req, res, next) => {
        if (!req.currentUser || req.currentUser.role !== 'admin') {
            return res.status(403).json({ error: '需要管理员权限' });
        }
        next();
    };
}

module.exports = {
    MAX_USER_AGENT_LENGTH,
    SESSION_COOKIE,
    clearSessionCookies,
    createRequireAdmin,
    createRequireLogin,
    createSession,
    getAuthenticatedSession,
    hashToken,
    setSessionCookie,
};
