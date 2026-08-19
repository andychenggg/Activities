const test = require('node:test');
const assert = require('node:assert/strict');
const { membershipSnapshot } = require('../membership');

const NOW = Date.parse('2026-08-20T00:00:00.000Z');

test('membership snapshots distinguish standard, active, lifetime, expired and revoked states', () => {
    assert.deepEqual(membershipSnapshot(null, { nowMs: NOW }), {
        status: 'standard',
        kind: null,
        is_member: false,
        started_at: null,
        expires_at: null,
    });

    const active = membershipSnapshot({
        kind: 'timed',
        started_at: '2026-08-01T00:00:00.000Z',
        expires_at: '2026-09-01T00:00:00.000Z',
        revoked_at: null,
    }, { nowMs: NOW });
    assert.equal(active.status, 'active');
    assert.equal(active.is_member, true);

    const lifetime = membershipSnapshot({
        kind: 'lifetime',
        started_at: '2026-08-01 00:00:00',
        expires_at: null,
        revoked_at: null,
    }, { nowMs: NOW });
    assert.equal(lifetime.status, 'active');
    assert.equal(lifetime.is_member, true);
    assert.equal(lifetime.started_at, '2026-08-01T00:00:00.000Z');

    const expired = membershipSnapshot({
        kind: 'timed',
        started_at: '2026-07-01T00:00:00.000Z',
        expires_at: '2026-08-19T23:59:59.000Z',
        revoked_at: null,
    }, { nowMs: NOW });
    assert.equal(expired.status, 'expired');
    assert.equal(expired.is_member, false);

    const revoked = membershipSnapshot({
        kind: 'timed',
        started_at: '2026-08-01T00:00:00.000Z',
        expires_at: '2026-09-01T00:00:00.000Z',
        revoked_at: '2026-08-10T00:00:00.000Z',
    }, { nowMs: NOW, includeRevokedAt: true });
    assert.equal(revoked.status, 'revoked');
    assert.equal(revoked.is_member, false);
    assert.equal(revoked.revoked_at, '2026-08-10T00:00:00.000Z');
});
