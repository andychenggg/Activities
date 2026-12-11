function timestampMs(value) {
    if (!value) return NaN;
    const normalized = typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
        ? `${value.replace(' ', 'T')}Z`
        : value;
    return new Date(normalized).getTime();
}

function isoTimestamp(value) {
    const valueMs = timestampMs(value);
    return Number.isFinite(valueMs) ? new Date(valueMs).toISOString() : null;
}

function membershipSnapshot(record, { includeRevokedAt = false, nowMs = Date.now() } = {}) {
    if (!record || !record.kind) {
        return {
            status: 'standard',
            kind: null,
            is_member: false,
            started_at: null,
            expires_at: null,
            ...(includeRevokedAt ? { revoked_at: null } : {}),
        };
    }

    let status = 'active';
    if (record.revoked_at) status = 'revoked';
    else if (record.kind === 'timed') {
        const expiresMs = timestampMs(record.expires_at);
        if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) status = 'expired';
    }

    return {
        status,
        kind: record.kind,
        is_member: status === 'active',
        started_at: isoTimestamp(record.started_at),
        expires_at: isoTimestamp(record.expires_at),
        ...(includeRevokedAt ? { revoked_at: isoTimestamp(record.revoked_at) } : {}),
    };
}

function membershipRecordFromJoinedRow(row) {
    if (!row?.membership_kind) return null;
    return {
        kind: row.membership_kind,
        started_at: row.membership_started_at,
        expires_at: row.membership_expires_at,
        revoked_at: row.membership_revoked_at,
    };
}

function getMembership(db, userId, options) {
    const record = db.prepare(`
        SELECT kind, started_at, expires_at, revoked_at
        FROM user_memberships WHERE user_id = ?
    `).get(userId);
    return membershipSnapshot(record, options);
}

function createRequireActiveMember(feature = 'membership') {
    return (req, res, next) => {
        if (!req.currentUser?.membership?.is_member) {
            return res.status(403).json({
                error: '该功能需要有效会员',
                code: 'membership_required',
                feature,
            });
        }
        next();
    };
}

const ACTIVE_MEMBERSHIP_SQL = `
    m.revoked_at IS NULL
    AND (
        m.kind = 'lifetime'
        OR (m.kind = 'timed' AND julianday(m.expires_at) > julianday('now'))
    )
`;

module.exports = {
    ACTIVE_MEMBERSHIP_SQL,
    createRequireActiveMember,
    getMembership,
    isoTimestamp,
    membershipRecordFromJoinedRow,
    membershipSnapshot,
    timestampMs,
};
