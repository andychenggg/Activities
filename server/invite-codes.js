const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { createSession, getAuthenticatedSession, setSessionCookie } = require('./auth');
const { getMembership, isoTimestamp, timestampMs } = require('./membership');
const {
    MAX_NICKNAME_LENGTH,
    insertAudit,
    insertNotification,
    normalizeNickname,
    validatePassword,
} = require('./user-system');

const DEFAULT_STANDARD_INVITE_QUOTA = 3;
const DEFAULT_MEMBER_INVITE_QUOTA = 10;
const MAX_QUOTA_OVERRIDE = 1000;
const MAX_USES_LIMIT = 1000;
const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 8;
const USERNAME_PATTERN = /^[A-Za-z0-9_-]{3,24}$/;
const ISO_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

class HttpError extends Error {
    constructor(status, message, code = null) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

function pairFor(firstId, secondId) {
    const first = Number(firstId);
    const second = Number(secondId);
    return first < second ? [first, second] : [second, first];
}

function normalizeInviteCode(value) {
    if (typeof value !== 'string') return '';
    return value.trim().replace(/[\s-]+/g, '').toUpperCase();
}

function formatInviteCode(code) {
    if (typeof code !== 'string') return '';
    const normalized = normalizeInviteCode(code);
    if (normalized.length === 8) {
        return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
    }
    return normalized;
}

function generateInviteCodeString() {
    let result = '';
    for (let i = 0; i < INVITE_CODE_LENGTH; i += 1) {
        result += INVITE_CODE_ALPHABET[crypto.randomInt(0, INVITE_CODE_ALPHABET.length)];
    }
    return result;
}

function generateUniqueInviteCode(db) {
    const existsStmt = db.prepare(`SELECT 1 FROM invite_codes WHERE code = ?`);
    for (let attempt = 0; attempt < 20; attempt += 1) {
        const candidate = generateInviteCodeString();
        if (!existsStmt.get(candidate)) return candidate;
    }
    throw new HttpError(500, '邀请码生成失败，请稍后重试');
}

function inviteCodeStatus(row, nowMs = Date.now()) {
    if (!row) return 'invalid';
    if (row.revoked_at) return 'revoked';
    if (row.expires_at) {
        const expiresMs = timestampMs(row.expires_at);
        if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) return 'expired';
    }
    if (row.max_uses !== null && row.max_uses !== undefined && Number(row.used_count) >= Number(row.max_uses)) {
        return 'exhausted';
    }
    return 'active';
}

function parseOptionalExpiresAt(value, nowMs = Date.now()) {
    if (value === undefined || value === null || value === '') {
        return { expiresAt: null };
    }
    if (typeof value !== 'string' || !ISO_DATETIME_PATTERN.test(value)) {
        return { error: '过期时间格式无效' };
    }
    const expiresMs = timestampMs(value);
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
        return { error: '过期时间必须晚于当前时间' };
    }
    return { expiresAt: new Date(expiresMs).toISOString() };
}

function parseOptionalNote(value) {
    if (value === undefined || value === null) return { note: null };
    if (typeof value !== 'string') return { error: '备注格式无效' };
    const trimmed = value.trim();
    if (!trimmed) return { note: null };
    if (Array.from(trimmed).length > 100) return { error: '备注不能超过 100 个字符' };
    return { note: trimmed };
}

function parseStrictInteger(value) {
    if (typeof value === 'number') return Number.isInteger(value) ? value : NaN;
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
    return NaN;
}

function parseMaxUses(value, { allowUnlimited = false } = {}) {
    if (value === undefined) return { maxUses: 1 };
    if (value === null || value === '') {
        if (allowUnlimited) return { maxUses: null };
        return { error: '普通用户不能创建不限次数的邀请码' };
    }
    const parsed = parseStrictInteger(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_USES_LIMIT) {
        return { error: `可用次数需为 1-${MAX_USES_LIMIT} 的整数` };
    }
    return { maxUses: parsed };
}

function validateRegistrationUsername(value) {
    if (typeof value !== 'string') {
        return { error: '请输入用户名' };
    }
    const normalized = value.trim();
    if (!USERNAME_PATTERN.test(normalized)) {
        return { error: '用户名需为 3-24 位字母、数字、下划线或连字符' };
    }
    return { username: normalized };
}

function getUserInviteQuota(db, userId, nowMs = Date.now()) {
    const user = db.prepare(`
        SELECT id, role, invite_quota_override
        FROM users WHERE id = ?
    `).get(userId);
    if (!user) return null;

    const rows = db.prepare(`
        SELECT max_uses, used_count, expires_at, revoked_at
        FROM invite_codes
        WHERE created_by_user_id = ?
    `).all(userId);

    let usedSlots = 0;
    let reservedSlots = 0;
    for (const row of rows) {
        const used = Number(row.used_count || 0);
        usedSlots += used;
        if (row.max_uses !== null && row.max_uses !== undefined && inviteCodeStatus(row, nowMs) === 'active') {
            reservedSlots += Math.max(0, Number(row.max_uses) - used);
        }
    }

    if (user.role === 'admin') {
        return {
            unlimited: true,
            effective_quota: null,
            default_quota: null,
            quota_override: null,
            quota_source: 'admin',
            used_slots: usedSlots,
            reserved_slots: null,
            remaining_slots: null,
        };
    }

    const membership = getMembership(db, userId, { nowMs });
    const defaultQuota = membership.is_member ? DEFAULT_MEMBER_INVITE_QUOTA : DEFAULT_STANDARD_INVITE_QUOTA;
    const quotaOverride = user.invite_quota_override === null || user.invite_quota_override === undefined
        ? null
        : Number(user.invite_quota_override);
    const effectiveQuota = quotaOverride !== null ? quotaOverride : defaultQuota;
    const quotaSource = quotaOverride !== null
        ? 'override'
        : membership.is_member ? 'member' : 'standard';

    return {
        unlimited: false,
        effective_quota: effectiveQuota,
        default_quota: defaultQuota,
        quota_override: quotaOverride,
        quota_source: quotaSource,
        used_slots: usedSlots,
        reserved_slots: reservedSlots,
        remaining_slots: Math.max(0, effectiveQuota - usedSlots - reservedSlots),
    };
}

function getInvitedBySummary(db, userId) {
    const row = db.prepare(`
        SELECT
            ic.id AS invite_code_id,
            ic.code,
            icu.used_at,
            inviter.id AS inviter_id,
            inviter.username AS inviter_username,
            COALESCE(inviter.nickname, inviter.username) AS inviter_nickname,
            inviter.role AS inviter_role
        FROM invite_code_uses icu
        JOIN invite_codes ic ON ic.id = icu.invite_code_id
        LEFT JOIN users inviter ON inviter.id = ic.created_by_user_id
        WHERE icu.used_by_user_id = ?
    `).get(userId);
    if (!row) return null;
    return {
        invite_code_id: Number(row.invite_code_id),
        code: row.code,
        formatted_code: formatInviteCode(row.code),
        used_at: isoTimestamp(row.used_at),
        inviter: row.inviter_id ? {
            id: Number(row.inviter_id),
            username: row.inviter_username,
            nickname: row.inviter_nickname,
            role: row.inviter_role,
        } : null,
    };
}

function serializeInviteCode(row, uses = [], nowMs = Date.now()) {
    const maxUses = row.max_uses === null || row.max_uses === undefined ? null : Number(row.max_uses);
    const usedCount = Number(row.used_count || 0);
    return {
        id: Number(row.id),
        code: row.code,
        formatted_code: formatInviteCode(row.code),
        status: inviteCodeStatus(row, nowMs),
        max_uses: maxUses,
        used_count: usedCount,
        remaining_uses: maxUses === null ? null : Math.max(0, maxUses - usedCount),
        note: row.note || null,
        expires_at: isoTimestamp(row.expires_at),
        revoked_at: isoTimestamp(row.revoked_at),
        created_at: isoTimestamp(row.created_at),
        updated_at: isoTimestamp(row.updated_at),
        creator: row.creator_id ? {
            id: Number(row.creator_id),
            username: row.creator_username,
            nickname: row.creator_nickname,
            role: row.creator_role,
        } : null,
        revoked_by: row.revoked_by_user_id ? {
            id: Number(row.revoked_by_user_id),
            username: row.revoked_by_username,
            nickname: row.revoked_by_nickname,
        } : null,
        uses: uses.map(use => ({
            id: Number(use.id),
            user_id: Number(use.used_by_user_id),
            username: use.username,
            nickname: use.nickname,
            used_at: isoTimestamp(use.used_at),
        })),
    };
}

const INVITE_SELECT_BASE = `
    SELECT
        ic.*,
        creator.id AS creator_id,
        creator.username AS creator_username,
        COALESCE(creator.nickname, creator.username) AS creator_nickname,
        creator.role AS creator_role,
        revoker.username AS revoked_by_username,
        COALESCE(revoker.nickname, revoker.username) AS revoked_by_nickname
    FROM invite_codes ic
    JOIN users creator ON creator.id = ic.created_by_user_id
    LEFT JOIN users revoker ON revoker.id = ic.revoked_by_user_id
`;

function attachInviteUses(db, rows, nowMs = Date.now()) {
    if (!rows.length) return [];
    const ids = rows.map(row => Number(row.id));
    const placeholders = ids.map(() => '?').join(', ');
    const uses = db.prepare(`
        SELECT
            icu.id,
            icu.invite_code_id,
            icu.used_by_user_id,
            icu.used_at,
            u.username,
            COALESCE(u.nickname, u.username) AS nickname
        FROM invite_code_uses icu
        JOIN users u ON u.id = icu.used_by_user_id
        WHERE icu.invite_code_id IN (${placeholders})
        ORDER BY icu.id DESC
    `).all(...ids);

    const usesByCodeId = new Map();
    for (const use of uses) {
        const key = Number(use.invite_code_id);
        if (!usesByCodeId.has(key)) usesByCodeId.set(key, []);
        usesByCodeId.get(key).push(use);
    }

    return rows.map(row => serializeInviteCode(row, usesByCodeId.get(Number(row.id)) || [], nowMs));
}

function getSerializedInviteById(db, inviteId, nowMs = Date.now()) {
    const row = db.prepare(`${INVITE_SELECT_BASE} WHERE ic.id = ?`).get(inviteId);
    if (!row) return null;
    return attachInviteUses(db, [row], nowMs)[0];
}

function assertInviteUsable(invite, nowMs) {
    if (!invite) {
        throw new HttpError(400, '邀请码无效，请核对后重试', 'invite_invalid');
    }
    const status = inviteCodeStatus(invite, nowMs);
    if (status === 'revoked') {
        throw new HttpError(410, '该邀请码已撤销', 'invite_revoked');
    }
    if (status === 'expired') {
        throw new HttpError(410, '该邀请码已过期', 'invite_expired');
    }
    if (status === 'exhausted') {
        throw new HttpError(410, '该邀请码已达到使用次数上限', 'invite_exhausted');
    }
}

function statusConditionSql(status) {
    switch (status) {
        case 'revoked':
            return { sql: `ic.revoked_at IS NOT NULL`, params: [] };
        case 'expired':
            return { sql: `ic.revoked_at IS NULL AND ic.expires_at IS NOT NULL AND julianday(ic.expires_at) <= julianday(?)`, params: ['NOW'] };
        case 'exhausted':
            return {
                sql: `ic.revoked_at IS NULL AND (ic.expires_at IS NULL OR julianday(ic.expires_at) > julianday(?)) AND ic.max_uses IS NOT NULL AND ic.used_count >= ic.max_uses`,
                params: ['NOW'],
            };
        case 'active':
            return {
                sql: `ic.revoked_at IS NULL AND (ic.expires_at IS NULL OR julianday(ic.expires_at) > julianday(?)) AND (ic.max_uses IS NULL OR ic.used_count < ic.max_uses)`,
                params: ['NOW'],
            };
        default:
            return null;
    }
}

function sendError(res, err, fallback) {
    if (err instanceof HttpError) {
        return res.status(err.status).json(err.code ? { error: err.message, code: err.code } : { error: err.message });
    }
    if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: '用户名已存在' });
    }
    console.error(err);
    return res.status(500).json({ error: fallback });
}

function registerInviteCodeRoutes(app, { db, requireLogin, requireAdmin }) {
    // 公开邀请码注册
    app.post('/register', (req, res) => {
        const { inviteCode, username, password, passwordConfirm, nickname } = req.body || {};

        const normalizedCode = normalizeInviteCode(inviteCode);
        if (!normalizedCode) {
            return res.status(400).json({ error: '请输入邀请码', code: 'invite_required' });
        }

        const usernameCheck = validateRegistrationUsername(username);
        if (usernameCheck.error) {
            return res.status(400).json({ error: usernameCheck.error });
        }

        if (typeof password !== 'string' || typeof passwordConfirm !== 'string' || !password || !passwordConfirm) {
            return res.status(400).json({ error: '请输入密码和确认密码' });
        }
        if (password !== passwordConfirm) {
            return res.status(400).json({ error: '两次输入的密码不一致' });
        }
        const passwordError = validatePassword(password);
        if (passwordError) {
            return res.status(400).json({ error: passwordError });
        }

        let normalizedNickname = usernameCheck.username;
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

        // 先快速预检，避免无效请求消耗 bcrypt 计算；权威校验仍在下方事务中原子完成
        const preCheckMs = Date.now();
        try {
            const preInvite = db.prepare(`SELECT * FROM invite_codes WHERE code = ?`).get(normalizedCode);
            assertInviteUsable(preInvite, preCheckMs);
            const preExisting = db.prepare(`SELECT 1 FROM users WHERE LOWER(username) = LOWER(?)`).get(usernameCheck.username);
            if (preExisting) {
                return res.status(409).json({ error: '用户名已存在' });
            }
        } catch (err) {
            return sendError(res, err, '注册失败');
        }

        const hashedPassword = bcrypt.hashSync(password, 10);

        try {
            const nowMs = Date.now();
            const nowIso = new Date(nowMs).toISOString();

            const registered = db.transaction(() => {
                const invite = db.prepare(`
                    SELECT ic.*, creator.role AS creator_role
                    FROM invite_codes ic
                    JOIN users creator ON creator.id = ic.created_by_user_id
                    WHERE ic.code = ?
                `).get(normalizedCode);
                assertInviteUsable(invite, nowMs);

                const existingUser = db.prepare(`SELECT 1 FROM users WHERE LOWER(username) = LOWER(?)`).get(usernameCheck.username);
                if (existingUser) {
                    throw new HttpError(409, '用户名已存在');
                }

                const insertion = db.prepare(`
                    INSERT INTO users (username, password, role, nickname, created_at, updated_at, last_login_at)
                    VALUES (?, ?, 'user', ?, ?, ?, ?)
                `).run(usernameCheck.username, hashedPassword, normalizedNickname, nowIso, nowIso, nowIso);
                const newUserId = Number(insertion.lastInsertRowid);

                const consume = db.prepare(`
                    UPDATE invite_codes
                    SET used_count = used_count + 1, updated_at = ?
                    WHERE id = ?
                      AND revoked_at IS NULL
                      AND (expires_at IS NULL OR julianday(expires_at) > julianday(?))
                      AND (max_uses IS NULL OR used_count < max_uses)
                `).run(nowIso, invite.id, nowIso);
                if (consume.changes !== 1) {
                    throw new HttpError(410, '该邀请码已失效或已达到使用次数上限', 'invite_unavailable');
                }

                db.prepare(`
                    INSERT INTO invite_code_uses (invite_code_id, used_by_user_id, used_at)
                    VALUES (?, ?, ?)
                `).run(invite.id, newUserId, nowIso);

                const autoFriended = invite.creator_role === 'user';
                if (autoFriended) {
                    const [lowId, highId] = pairFor(invite.created_by_user_id, newUserId);
                    db.prepare(`
                        INSERT OR IGNORE INTO friendships (user_low_id, user_high_id)
                        VALUES (?, ?)
                    `).run(lowId, highId);
                }

                insertAudit(db, {
                    actorUserId: newUserId,
                    targetUserId: newUserId,
                    action: 'user.registered_with_invite',
                    metadata: {
                        inviteCodeId: Number(invite.id),
                        code: invite.code,
                        inviterUserId: Number(invite.created_by_user_id),
                        autoFriended,
                    },
                });

                if (autoFriended) {
                    insertNotification(db, {
                        recipientId: Number(invite.created_by_user_id),
                        actorId: newUserId,
                        type: 'invite_code_used',
                        entityType: 'invite_code',
                        entityId: Number(invite.id),
                        data: {
                            code: invite.code,
                            formatted_code: formatInviteCode(invite.code),
                            username: usernameCheck.username,
                            nickname: normalizedNickname,
                            auto_friended: true,
                        },
                    });
                    insertNotification(db, {
                        recipientId: newUserId,
                        actorId: Number(invite.created_by_user_id),
                        type: 'invite_auto_friended',
                        entityType: 'user',
                        entityId: Number(invite.created_by_user_id),
                        data: {
                            code: invite.code,
                            formatted_code: formatInviteCode(invite.code),
                        },
                    });
                }

                const existingSession = getAuthenticatedSession(db, req);
                if (existingSession) {
                    db.prepare(`DELETE FROM sessions WHERE id = ?`).run(existingSession.session_id);
                }
                db.prepare(`DELETE FROM sessions WHERE julianday(expires_at) <= julianday('now')`).run();
                const session = createSession(db, newUserId, req);
                return {
                    id: newUserId,
                    username: usernameCheck.username,
                    nickname: normalizedNickname,
                    role: 'user',
                    autoFriended,
                    session,
                };
            })();

            setSessionCookie(res, registered.session.token);
            return res.status(201).json({
                success: true,
                id: registered.id,
                username: registered.username,
                nickname: registered.nickname,
                role: registered.role,
                auto_friended: registered.autoFriended,
            });
        } catch (err) {
            return sendError(res, err, '注册失败');
        }
    });

    // 普通用户查询自己的邀请额度与邀请码列表
    app.get('/me/invites', requireLogin, (req, res) => {
        const nowMs = Date.now();
        const quota = getUserInviteQuota(db, req.userId, nowMs);
        const rows = db.prepare(`
            ${INVITE_SELECT_BASE}
            WHERE ic.created_by_user_id = ?
            ORDER BY ic.id DESC
        `).all(req.userId);
        res.json({
            quota,
            items: attachInviteUses(db, rows, nowMs),
        });
    });

    // 普通用户生成邀请码（受剩余可分配名额限制，不可设不限次数）
    app.post('/me/invites', requireLogin, (req, res) => {
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const { maxUses, error: maxUsesError } = parseMaxUses(req.body?.maxUses, { allowUnlimited: false });
        if (maxUsesError) return res.status(400).json({ error: maxUsesError });

        const { expiresAt, error: expiresError } = parseOptionalExpiresAt(req.body?.expiresAt, nowMs);
        if (expiresError) return res.status(400).json({ error: expiresError });

        const { note, error: noteError } = parseOptionalNote(req.body?.note);
        if (noteError) return res.status(400).json({ error: noteError });

        try {
            const created = db.transaction(() => {
                const quota = getUserInviteQuota(db, req.userId, nowMs);
                if (!quota) throw new HttpError(404, '用户不存在');
                if (!quota.unlimited && maxUses > quota.remaining_slots) {
                    const msg = quota.remaining_slots === 0
                        ? '剩余邀请名额不足，可先撤销未使用的邀请码释放名额'
                        : `当前仅剩 ${quota.remaining_slots} 个可分配邀请名额`;
                    throw new HttpError(400, msg, 'invite_quota_exceeded');
                }

                const code = generateUniqueInviteCode(db);
                const insertion = db.prepare(`
                    INSERT INTO invite_codes (code, created_by_user_id, max_uses, note, expires_at, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                `).run(code, req.userId, maxUses, note, expiresAt, nowIso, nowIso);
                const inviteId = Number(insertion.lastInsertRowid);

                insertAudit(db, {
                    actorUserId: req.userId,
                    targetUserId: req.userId,
                    action: 'invite.created',
                    metadata: { inviteCodeId: inviteId, code, maxUses, expiresAt, note },
                });

                return {
                    invite: getSerializedInviteById(db, inviteId, nowMs),
                    quota: getUserInviteQuota(db, req.userId, nowMs),
                };
            })();

            return res.status(201).json({ success: true, ...created });
        } catch (err) {
            return sendError(res, err, '创建邀请码失败');
        }
    });

    // 普通用户撤销本人创建的有效邀请码（释放未用名额）
    app.post('/me/invites/:id/revoke', requireLogin, (req, res) => {
        const inviteId = Number(req.params.id);
        if (!Number.isInteger(inviteId) || inviteId <= 0) {
            return res.status(400).json({ error: '无效邀请码 ID' });
        }

        try {
            const nowMs = Date.now();
            const nowIso = new Date(nowMs).toISOString();
            const revoked = db.transaction(() => {
                const row = db.prepare(`
                    SELECT * FROM invite_codes
                    WHERE id = ? AND created_by_user_id = ?
                `).get(inviteId, req.userId);
                if (!row) throw new HttpError(404, '邀请码不存在');

                const status = inviteCodeStatus(row, nowMs);
                if (status === 'revoked') throw new HttpError(409, '该邀请码已撤销');
                if (status === 'exhausted') throw new HttpError(409, '该邀请码已用完，无需撤销');
                if (status === 'expired') throw new HttpError(409, '该邀请码已过期，无需撤销');

                db.prepare(`
                    UPDATE invite_codes
                    SET revoked_at = ?, revoked_by_user_id = ?, updated_at = ?
                    WHERE id = ? AND created_by_user_id = ?
                `).run(nowIso, req.userId, nowIso, inviteId, req.userId);

                insertAudit(db, {
                    actorUserId: req.userId,
                    targetUserId: req.userId,
                    action: 'invite.revoked',
                    metadata: {
                        inviteCodeId: inviteId,
                        code: row.code,
                        usedCount: Number(row.used_count),
                        maxUses: row.max_uses === null ? null : Number(row.max_uses),
                    },
                });

                return {
                    invite: getSerializedInviteById(db, inviteId, nowMs),
                    quota: getUserInviteQuota(db, req.userId, nowMs),
                };
            })();

            return res.json({ success: true, ...revoked });
        } catch (err) {
            return sendError(res, err, '撤销邀请码失败');
        }
    });

    // 管理员分页查询全站邀请码
    app.get('/admin/invites', requireLogin, requireAdmin, (req, res) => {
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const page = Math.max(Number(req.query.page) || 1, 1);
        const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
        const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';
        const status = ['active', 'exhausted', 'expired', 'revoked'].includes(req.query.status)
            ? req.query.status
            : null;
        const creatorId = Number(req.query.creatorId);

        const conditions = [];
        const params = [];

        if (query) {
            const normalizedCodeQuery = normalizeInviteCode(query);
            conditions.push(`(ic.code LIKE ? OR COALESCE(ic.note, '') LIKE ? OR creator.username LIKE ? OR COALESCE(creator.nickname, creator.username) LIKE ?)`);
            params.push(`%${normalizedCodeQuery || query}%`, `%${query}%`, `%${query}%`, `%${query}%`);
        }
        if (status) {
            const cond = statusConditionSql(status);
            conditions.push(cond.sql);
            for (const p of cond.params) {
                params.push(p === 'NOW' ? nowIso : p);
            }
        }
        if (Number.isInteger(creatorId) && creatorId > 0) {
            conditions.push(`ic.created_by_user_id = ?`);
            params.push(creatorId);
        }

        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const total = db.prepare(`
            SELECT COUNT(*) AS count
            FROM invite_codes ic
            JOIN users creator ON creator.id = ic.created_by_user_id
            ${where}
        `).get(...params).count;

        const rows = db.prepare(`
            ${INVITE_SELECT_BASE}
            ${where}
            ORDER BY ic.id DESC
            LIMIT ? OFFSET ?
        `).all(...params, limit, (page - 1) * limit);

        res.json({
            items: attachInviteUses(db, rows, nowMs),
            page,
            limit,
            total,
            totalPages: Math.max(Math.ceil(total / limit), 1),
        });
    });

    // 管理员创建邀请码（支持单次 / 多次 / 不限次数）
    app.post('/admin/invites', requireLogin, requireAdmin, (req, res) => {
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const { maxUses, error: maxUsesError } = parseMaxUses(req.body?.maxUses, { allowUnlimited: true });
        if (maxUsesError) return res.status(400).json({ error: maxUsesError });

        const { expiresAt, error: expiresError } = parseOptionalExpiresAt(req.body?.expiresAt, nowMs);
        if (expiresError) return res.status(400).json({ error: expiresError });

        const { note, error: noteError } = parseOptionalNote(req.body?.note);
        if (noteError) return res.status(400).json({ error: noteError });

        try {
            const invite = db.transaction(() => {
                const code = generateUniqueInviteCode(db);
                const insertion = db.prepare(`
                    INSERT INTO invite_codes (code, created_by_user_id, max_uses, note, expires_at, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                `).run(code, req.userId, maxUses, note, expiresAt, nowIso, nowIso);
                const inviteId = Number(insertion.lastInsertRowid);

                insertAudit(db, {
                    actorUserId: req.userId,
                    targetUserId: req.userId,
                    action: 'admin.invite_created',
                    metadata: { inviteCodeId: inviteId, code, maxUses, expiresAt, note },
                });

                return getSerializedInviteById(db, inviteId, nowMs);
            })();

            return res.status(201).json({ success: true, invite });
        } catch (err) {
            return sendError(res, err, '创建邀请码失败');
        }
    });

    // 管理员撤销全站任意有效邀请码
    app.post('/admin/invites/:id/revoke', requireLogin, requireAdmin, (req, res) => {
        const inviteId = Number(req.params.id);
        if (!Number.isInteger(inviteId) || inviteId <= 0) {
            return res.status(400).json({ error: '无效邀请码 ID' });
        }

        try {
            const nowMs = Date.now();
            const nowIso = new Date(nowMs).toISOString();
            const invite = db.transaction(() => {
                const row = db.prepare(`SELECT * FROM invite_codes WHERE id = ?`).get(inviteId);
                if (!row) throw new HttpError(404, '邀请码不存在');

                const status = inviteCodeStatus(row, nowMs);
                if (status === 'revoked') throw new HttpError(409, '该邀请码已撤销');
                if (status === 'exhausted') throw new HttpError(409, '该邀请码已用完，无需撤销');
                if (status === 'expired') throw new HttpError(409, '该邀请码已过期，无需撤销');

                db.prepare(`
                    UPDATE invite_codes
                    SET revoked_at = ?, revoked_by_user_id = ?, updated_at = ?
                    WHERE id = ?
                `).run(nowIso, req.userId, nowIso, inviteId);

                insertAudit(db, {
                    actorUserId: req.userId,
                    targetUserId: Number(row.created_by_user_id),
                    action: 'admin.invite_revoked',
                    metadata: {
                        inviteCodeId: inviteId,
                        code: row.code,
                        creatorUserId: Number(row.created_by_user_id),
                        usedCount: Number(row.used_count),
                        maxUses: row.max_uses === null ? null : Number(row.max_uses),
                    },
                });

                return getSerializedInviteById(db, inviteId, nowMs);
            })();

            return res.json({ success: true, invite });
        } catch (err) {
            return sendError(res, err, '撤销邀请码失败');
        }
    });

    // 管理员调整单个普通用户的邀请总额度（null 表示恢复默认规则）
    app.patch('/admin/users/:id/invite-quota', requireLogin, requireAdmin, (req, res) => {
        const targetId = Number(req.params.id);
        if (!Number.isInteger(targetId) || targetId <= 0) {
            return res.status(400).json({ error: '无效用户 ID' });
        }

        const target = db.prepare(`SELECT id, role FROM users WHERE id = ?`).get(targetId);
        if (!target) return res.status(404).json({ error: '用户不存在' });
        if (target.role !== 'user') return res.status(400).json({ error: '管理员账号不适用邀请额度限制' });

        if (!Object.hasOwn(req.body || {}, 'quotaOverride')) {
            return res.status(400).json({ error: '缺少 quotaOverride 参数' });
        }

        const rawOverride = req.body.quotaOverride;
        let quotaOverride = null;
        if (rawOverride !== null) {
            const parsed = parseStrictInteger(rawOverride);
            if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_QUOTA_OVERRIDE) {
                return res.status(400).json({ error: `自定义邀请额度需为 0-${MAX_QUOTA_OVERRIDE} 的整数，或设为 null 恢复默认` });
            }
            quotaOverride = parsed;
        }

        try {
            const nowMs = Date.now();
            const nowIso = new Date(nowMs).toISOString();
            const after = db.transaction(() => {
                const before = getUserInviteQuota(db, targetId, nowMs);
                db.prepare(`
                    UPDATE users
                    SET invite_quota_override = ?, updated_at = ?
                    WHERE id = ?
                `).run(quotaOverride, nowIso, targetId);

                const nextQuota = getUserInviteQuota(db, targetId, nowMs);
                insertAudit(db, {
                    actorUserId: req.userId,
                    targetUserId: targetId,
                    action: 'admin.invite_quota_updated',
                    metadata: { before, after: nextQuota },
                });
                insertNotification(db, {
                    recipientId: targetId,
                    actorId: req.userId,
                    type: 'invite_quota_updated',
                    entityType: 'user',
                    entityId: targetId,
                    data: { quota: nextQuota },
                });
                return nextQuota;
            })();

            return res.json({ success: true, invite_quota: after });
        } catch (err) {
            return sendError(res, err, '邀请额度更新失败');
        }
    });
}

module.exports = {
    DEFAULT_MEMBER_INVITE_QUOTA,
    DEFAULT_STANDARD_INVITE_QUOTA,
    formatInviteCode,
    getInvitedBySummary,
    getUserInviteQuota,
    inviteCodeStatus,
    normalizeInviteCode,
    registerInviteCodeRoutes,
    validateRegistrationUsername,
};
