const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { initializeFreshDatabase } = require('../migrations');
const {
    DEFAULT_MEMBER_INVITE_QUOTA,
    DEFAULT_STANDARD_INVITE_QUOTA,
    formatInviteCode,
    inviteCodeStatus,
    normalizeInviteCode,
    validateRegistrationUsername,
} = require('../invite-codes');

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

test('invite code pure helpers normalize, format, validate username and compute status', () => {
    assert.equal(normalizeInviteCode(' abcd-ef23 '), 'ABCDEF23');
    assert.equal(formatInviteCode('abcdef23'), 'ABCD-EF23');
    assert.equal(validateRegistrationUsername('alice_01-x').username, 'alice_01-x');
    assert.ok(validateRegistrationUsername('ab').error);
    assert.ok(validateRegistrationUsername('a'.repeat(25)).error);
    assert.ok(validateRegistrationUsername('中文用户').error);
    assert.ok(validateRegistrationUsername('bad space').error);

    const nowMs = Date.parse('2026-12-11T00:00:00.000Z');
    assert.equal(inviteCodeStatus({ max_uses: 1, used_count: 0, expires_at: null, revoked_at: null }, nowMs), 'active');
    assert.equal(inviteCodeStatus({ max_uses: null, used_count: 99, expires_at: null, revoked_at: null }, nowMs), 'active');
    assert.equal(inviteCodeStatus({ max_uses: 2, used_count: 2, expires_at: null, revoked_at: null }, nowMs), 'exhausted');
    assert.equal(inviteCodeStatus({ max_uses: 2, used_count: 0, expires_at: '2026-12-10T23:59:59.000Z', revoked_at: null }, nowMs), 'expired');
    assert.equal(inviteCodeStatus({ max_uses: 2, used_count: 0, expires_at: null, revoked_at: '2026-12-10T12:00:00.000Z' }, nowMs), 'revoked');
});

test('invite code registration, quotas, revocations, admin controls, notifications and audits work end to end', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-invites-'));
    const dbPath = path.join(tempDir, 'invites.db');
    const setupDb = new Database(dbPath);
    setupDb.pragma('foreign_keys = ON');
    setupDb.transaction(() => initializeFreshDatabase(setupDb))();
    const insertUser = setupDb.prepare(`
        INSERT INTO users (username, password, role, nickname) VALUES (?, ?, ?, ?)
    `);
    insertUser.run('alice', bcrypt.hashSync('oldpass123', 4), 'user', 'Alice');
    insertUser.run('bob', bcrypt.hashSync('oldpass123', 4), 'user', 'Bob');
    insertUser.run('admin', bcrypt.hashSync('adminpass123', 4), 'admin', 'Admin');
    setupDb.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    delete require.cache[require.resolve('../db')];
    delete require.cache[require.resolve('../app')];
    const app = require('../app');
    const db = require('../db');
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const request = async (route, { method = 'GET', body, cookie, origin } = {}) => {
        const response = await fetch(`${baseUrl}${route}`, {
            method,
            headers: {
                ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
                ...(cookie ? { cookie } : {}),
                ...(origin ? { origin } : {}),
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const data = await response.json();
        return { response, data };
    };

    try {
        // 未登录访问个人与管理接口被拒
        assert.equal((await request('/me/invites')).response.status, 401);
        assert.equal((await request('/admin/invites')).response.status, 401);

        // 跨站 Origin 调用注册接口返回 403
        const crossOriginReg = await request('/register', {
            method: 'POST',
            origin: 'https://evil.example',
            body: { inviteCode: 'ABCD2345', username: 'charlie', password: 'password123', passwordConfirm: 'password123' },
        });
        assert.equal(crossOriginReg.response.status, 403);

        // 登录 alice、bob、admin
        const aliceCookie = cookieFrom((await request('/login', { method: 'POST', body: { username: 'alice', password: 'oldpass123' } })).response);
        const bobCookie = cookieFrom((await request('/login', { method: 'POST', body: { username: 'bob', password: 'oldpass123' } })).response);
        const adminCookie = cookieFrom((await request('/login', { method: 'POST', body: { username: 'admin', password: 'adminpass123' } })).response);

        // 普通用户不能访问管理员邀请接口
        assert.equal((await request('/admin/invites', { cookie: aliceCookie })).response.status, 403);
        assert.equal((await request('/admin/users/1/invite-quota', {
            method: 'PATCH',
            cookie: aliceCookie,
            body: { quotaOverride: 20 },
        })).response.status, 403);

        // 普通用户默认额度为 3
        const initialInvites = await request('/me/invites', { cookie: aliceCookie });
        assert.equal(initialInvites.response.status, 200);
        assert.deepEqual(initialInvites.data.quota, {
            unlimited: false,
            effective_quota: DEFAULT_STANDARD_INVITE_QUOTA,
            default_quota: DEFAULT_STANDARD_INVITE_QUOTA,
            quota_override: null,
            quota_source: 'standard',
            used_slots: 0,
            reserved_slots: 0,
            remaining_slots: 3,
        });

        // 普通用户不可创建不限次数邀请码，且不可超出剩余额度
        const unlimitedAttempt = await request('/me/invites', {
            method: 'POST',
            cookie: aliceCookie,
            body: { maxUses: null },
        });
        assert.equal(unlimitedAttempt.response.status, 400);

        const overQuotaAttempt = await request('/me/invites', {
            method: 'POST',
            cookie: aliceCookie,
            body: { maxUses: 4 },
        });
        assert.equal(overQuotaAttempt.response.status, 400);

        const pastExpiryAttempt = await request('/me/invites', {
            method: 'POST',
            cookie: aliceCookie,
            body: { maxUses: 1, expiresAt: '2020-01-01T00:00:00.000Z' },
        });
        assert.equal(pastExpiryAttempt.response.status, 400);

        // Alice 创建一个可用 2 次的邀请码，剩余名额变为 1
        const aliceCodeRes = await request('/me/invites', {
            method: 'POST',
            cookie: aliceCookie,
            body: { maxUses: 2, note: '给球友用' },
        });
        assert.equal(aliceCodeRes.response.status, 201);
        const aliceInvite = aliceCodeRes.data.invite;
        assert.equal(aliceInvite.max_uses, 2);
        assert.equal(aliceInvite.used_count, 0);
        assert.equal(aliceInvite.status, 'active');
        assert.equal(aliceCodeRes.data.quota.reserved_slots, 2);
        assert.equal(aliceCodeRes.data.quota.remaining_slots, 1);

        // Bob 越权撤销 Alice 的邀请码必须被拒
        const crossRevoke = await request(`/me/invites/${aliceInvite.id}/revoke`, {
            method: 'POST',
            cookie: bobCookie,
        });
        assert.equal(crossRevoke.response.status, 404);

        // 注册参数校验：缺少邀请码、无效邀请码、弱密码、密码不一致、非法用户名、大小写重复用户名
        assert.equal((await request('/register', {
            method: 'POST',
            body: { inviteCode: '', username: 'charlie', password: 'password123', passwordConfirm: 'password123' },
        })).response.status, 400);

        assert.equal((await request('/register', {
            method: 'POST',
            body: { inviteCode: 'ZZZZ9999', username: 'charlie', password: 'password123', passwordConfirm: 'password123' },
        })).response.status, 400);

        assert.equal((await request('/register', {
            method: 'POST',
            body: { inviteCode: aliceInvite.formatted_code, username: 'ab', password: 'password123', passwordConfirm: 'password123' },
        })).response.status, 400);

        assert.equal((await request('/register', {
            method: 'POST',
            body: { inviteCode: aliceInvite.formatted_code, username: 'charlie', password: 'short', passwordConfirm: 'short' },
        })).response.status, 400);

        assert.equal((await request('/register', {
            method: 'POST',
            body: { inviteCode: aliceInvite.formatted_code, username: 'charlie', password: 'password123', passwordConfirm: 'password124' },
        })).response.status, 400);

        // 大小写不敏感查重：ALICE 与已有的 alice 冲突
        const duplicateCase = await request('/register', {
            method: 'POST',
            body: { inviteCode: aliceInvite.formatted_code, username: 'ALICE', password: 'password123', passwordConfirm: 'password123' },
        });
        assert.equal(duplicateCase.response.status, 409);

        // 注册昵称上限为 1-20 个 Unicode 码点（拒绝 21 个 Emoji 与非字符串）
        const longNicknameReg = await request('/register', {
            method: 'POST',
            body: {
                inviteCode: aliceInvite.formatted_code,
                username: 'nick_too_long',
                nickname: '😀'.repeat(21),
                password: 'password123',
                passwordConfirm: 'password123',
            },
        });
        assert.equal(longNicknameReg.response.status, 400);
        assert.equal(longNicknameReg.data.error, '昵称长度需为 1-20 个字符');

        const nonStringNicknameReg = await request('/register', {
            method: 'POST',
            body: {
                inviteCode: aliceInvite.formatted_code,
                username: 'nick_bad_type',
                nickname: { bad: 1 },
                password: 'password123',
                passwordConfirm: 'password123',
            },
        });
        assert.equal(nonStringNicknameReg.response.status, 400);

        // 使用带连字符与小写的邀请码成功注册 Charlie，并自动签发登录会话
        const charlieReg = await request('/register', {
            method: 'POST',
            body: {
                inviteCode: ` ${aliceInvite.formatted_code.toLowerCase()} `,
                username: 'charlie_01',
                nickname: '小查',
                password: 'password123',
                passwordConfirm: 'password123',
            },
        });
        assert.equal(charlieReg.response.status, 201);
        assert.equal(charlieReg.data.role, 'user');
        assert.equal(charlieReg.data.nickname, '小查');
        assert.equal(charlieReg.data.auto_friended, true);
        const charlieCookie = cookieFrom(charlieReg.response);
        assert.match(charlieCookie, /^scorehub_session=/);

        // 新会话立即生效，且与邀请人 Alice 自动成为双向好友
        const charlieStatus = await request('/auth/status', { cookie: charlieCookie });
        assert.equal(charlieStatus.data.authenticated, true);
        assert.equal(charlieStatus.data.username, 'charlie_01');
        assert.equal(charlieStatus.data.role, 'user');

        const aliceFriends = await request('/friends', { cookie: aliceCookie });
        assert.ok(aliceFriends.data.some(friend => friend.username === 'charlie_01'));
        const charlieFriends = await request('/friends', { cookie: charlieCookie });
        assert.ok(charlieFriends.data.some(friend => friend.username === 'alice'));
        const charlieNotifs = await request('/notifications', { cookie: charlieCookie });
        assert.ok(charlieNotifs.data.items.some(item => item.type === 'invite_auto_friended'));

        // Alice 收到站内通知，且配额变为 used=1, reserved=1, remaining=1
        const aliceNotifications = await request('/notifications', { cookie: aliceCookie });
        assert.ok(aliceNotifications.data.items.some(item => (
            item.type === 'invite_code_used' && item.data.username === 'charlie_01' && item.data.auto_friended === true
        )));
        const aliceAfterUse = await request('/me/invites', { cookie: aliceCookie });
        assert.equal(aliceAfterUse.data.quota.used_slots, 1);
        assert.equal(aliceAfterUse.data.quota.reserved_slots, 1);
        assert.equal(aliceAfterUse.data.quota.remaining_slots, 1);
        assert.equal(aliceAfterUse.data.items[0].uses.length, 1);
        assert.equal(aliceAfterUse.data.items[0].uses[0].username, 'charlie_01');

        // Alice 撤销尚未用完的邀请码 -> 未用 1 个名额退回，used=1, reserved=0, remaining=2
        const revokeRes = await request(`/me/invites/${aliceInvite.id}/revoke`, {
            method: 'POST',
            cookie: aliceCookie,
        });
        assert.equal(revokeRes.response.status, 200);
        assert.equal(revokeRes.data.invite.status, 'revoked');
        assert.equal(revokeRes.data.quota.used_slots, 1);
        assert.equal(revokeRes.data.quota.reserved_slots, 0);
        assert.equal(revokeRes.data.quota.remaining_slots, 2);

        // 重复撤销返回 409
        assert.equal((await request(`/me/invites/${aliceInvite.id}/revoke`, {
            method: 'POST',
            cookie: aliceCookie,
        })).response.status, 409);

        // 已撤销的邀请码不可再注册（返回 410）
        const regWithRevoked = await request('/register', {
            method: 'POST',
            body: { inviteCode: aliceInvite.code, username: 'david_01', password: 'password123', passwordConfirm: 'password123' },
        });
        assert.equal(regWithRevoked.response.status, 410);

        // 有效会员默认额度提升至 10
        const memberRes = await request('/admin/users/1/membership', {
            method: 'PATCH',
            cookie: adminCookie,
            body: { action: 'extend', durationDays: 30 },
        });
        assert.equal(memberRes.response.status, 200);
        const memberQuotaRes = await request('/me/invites', { cookie: aliceCookie });
        assert.equal(memberQuotaRes.data.quota.default_quota, DEFAULT_MEMBER_INVITE_QUOTA);
        assert.equal(memberQuotaRes.data.quota.effective_quota, DEFAULT_MEMBER_INVITE_QUOTA);
        assert.equal(memberQuotaRes.data.quota.quota_source, 'member');
        assert.equal(memberQuotaRes.data.quota.remaining_slots, 9);

        // 管理员为 Alice 设置自定义额度 5（覆盖会员默认 10），再设为 0，再恢复默认 null
        const setOverride = await request('/admin/users/1/invite-quota', {
            method: 'PATCH',
            cookie: adminCookie,
            body: { quotaOverride: 5 },
        });
        assert.equal(setOverride.response.status, 200);
        assert.equal(setOverride.data.invite_quota.effective_quota, 5);
        assert.equal(setOverride.data.invite_quota.quota_source, 'override');
        assert.equal(setOverride.data.invite_quota.remaining_slots, 4);

        // 管理员设置 0 时禁止再发码，且非数字（如空串、布尔值）返回 400
        assert.equal((await request('/admin/users/1/invite-quota', {
            method: 'PATCH',
            cookie: adminCookie,
            body: { quotaOverride: '' },
        })).response.status, 400);
        assert.equal((await request('/admin/users/1/invite-quota', {
            method: 'PATCH',
            cookie: adminCookie,
            body: { quotaOverride: true },
        })).response.status, 400);
        assert.equal((await request('/admin/users/3/invite-quota', {
            method: 'PATCH',
            cookie: adminCookie,
            body: { quotaOverride: 5 },
        })).response.status, 400);

        const zeroOverride = await request('/admin/users/1/invite-quota', {
            method: 'PATCH',
            cookie: adminCookie,
            body: { quotaOverride: 0 },
        });
        assert.equal(zeroOverride.response.status, 200);
        assert.equal(zeroOverride.data.invite_quota.remaining_slots, 0);
        assert.equal((await request('/me/invites', {
            method: 'POST',
            cookie: aliceCookie,
            body: { maxUses: 1 },
        })).response.status, 400);

        const resetOverride = await request('/admin/users/1/invite-quota', {
            method: 'PATCH',
            cookie: adminCookie,
            body: { quotaOverride: null },
        });
        assert.equal(resetOverride.response.status, 200);
        assert.equal(resetOverride.data.invite_quota.quota_source, 'member');
        assert.equal(resetOverride.data.invite_quota.effective_quota, 10);

        // Alice 收到额度调整通知
        const quotaNotifs = await request('/notifications', { cookie: aliceCookie });
        assert.ok(quotaNotifs.data.items.some(item => item.type === 'invite_quota_updated'));

        // 过期邀请码自动释放普通用户预留名额，且不可注册（410）
        const bobCodeRes = await request('/me/invites', {
            method: 'POST',
            cookie: bobCookie,
            body: { maxUses: 2, expiresAt: new Date(Date.now() + 60_000).toISOString() },
        });
        assert.equal(bobCodeRes.response.status, 201);
        assert.equal(bobCodeRes.data.quota.remaining_slots, 1);
        db.prepare(`UPDATE invite_codes SET expires_at = ? WHERE id = ?`)
            .run('2020-01-01T00:00:00.000Z', bobCodeRes.data.invite.id);
        const bobAfterExpiry = await request('/me/invites', { cookie: bobCookie });
        assert.equal(bobAfterExpiry.data.items[0].status, 'expired');
        assert.equal(bobAfterExpiry.data.quota.reserved_slots, 0);
        assert.equal(bobAfterExpiry.data.quota.remaining_slots, 3);
        assert.equal((await request('/register', {
            method: 'POST',
            body: { inviteCode: bobCodeRes.data.invite.code, username: 'expired_user', password: 'password123', passwordConfirm: 'password123' },
        })).response.status, 410);

        // 管理员创建单次码和不限次数码
        const adminSingleRes = await request('/admin/invites', {
            method: 'POST',
            cookie: adminCookie,
            body: { maxUses: 1, note: '单次邀请' },
        });
        assert.equal(adminSingleRes.response.status, 201);
        const adminSingle = adminSingleRes.data.invite;

        const daveReg = await request('/register', {
            method: 'POST',
            cookie: charlieCookie,
            body: { inviteCode: adminSingle.code, username: 'dave_01', password: 'password123', passwordConfirm: 'password123' },
        });
        assert.equal(daveReg.response.status, 201);
        assert.equal(daveReg.data.nickname, 'dave_01');
        assert.equal(daveReg.data.auto_friended, false);
        const daveCookie = cookieFrom(daveReg.response);

        // 携带旧会话调用 /register 时会注销旧会话并切换到新账号，且管理员发码不建立好友关系
        const oldCharlieStatus = await request('/auth/status', { cookie: charlieCookie });
        assert.equal(oldCharlieStatus.data.authenticated, false);
        const daveFriends = await request('/friends', { cookie: daveCookie });
        assert.equal(daveFriends.data.length, 0);

        // 次数用尽后不可再次注册（410）
        const overUseReg = await request('/register', {
            method: 'POST',
            body: { inviteCode: adminSingle.code, username: 'erin_01', password: 'password123', passwordConfirm: 'password123' },
        });
        assert.equal(overUseReg.response.status, 410);

        // 管理员不限次数邀请码可连续注册多次，直到管理员撤销
        const adminUnlimitedRes = await request('/admin/invites', {
            method: 'POST',
            cookie: adminCookie,
            body: { maxUses: null, note: '活动通用码' },
        });
        assert.equal(adminUnlimitedRes.response.status, 201);
        const adminUnlimited = adminUnlimitedRes.data.invite;
        assert.equal(adminUnlimited.max_uses, null);
        assert.equal(adminUnlimited.remaining_uses, null);

        assert.equal((await request('/register', {
            method: 'POST',
            body: { inviteCode: adminUnlimited.code, username: 'erin_01', password: 'password123', passwordConfirm: 'password123' },
        })).response.status, 201);
        assert.equal((await request('/register', {
            method: 'POST',
            body: { inviteCode: adminUnlimited.code, username: 'frank_01', password: 'password123', passwordConfirm: 'password123' },
        })).response.status, 201);

        // 管理员列表、筛选、用户详情与统计验证
        const activeAdminInvites = await request('/admin/invites?status=active', { cookie: adminCookie });
        assert.equal(activeAdminInvites.response.status, 200);
        assert.equal(activeAdminInvites.data.total, 1);
        assert.equal(activeAdminInvites.data.items[0].id, adminUnlimited.id);
        assert.equal(activeAdminInvites.data.items[0].used_count, 2);

        const searchByCode = await request(`/admin/invites?query=${encodeURIComponent(adminSingle.formatted_code)}`, { cookie: adminCookie });
        assert.equal(searchByCode.data.total, 1);
        assert.equal(searchByCode.data.items[0].status, 'exhausted');

        const adminRevokeUnlimited = await request(`/admin/invites/${adminUnlimited.id}/revoke`, {
            method: 'POST',
            cookie: adminCookie,
        });
        assert.equal(adminRevokeUnlimited.response.status, 200);
        assert.equal(adminRevokeUnlimited.data.invite.status, 'revoked');

        const statsRes = await request('/admin/stats', { cookie: adminCookie });
        assert.equal(statsRes.data.activeInviteCodes, 0);
        assert.equal(statsRes.data.invitedUsers, 4);

        const charlieDetail = await request(`/admin/users/${charlieReg.data.id}`, { cookie: adminCookie });
        assert.equal(charlieDetail.response.status, 200);
        assert.equal(charlieDetail.data.invited_by.code, aliceInvite.code);
        assert.equal(charlieDetail.data.invited_by.inviter.username, 'alice');
        assert.equal(charlieDetail.data.invite_quota.effective_quota, 3);

        // 审计日志包含关键事件（返回分页对象）
        const audits = await request('/admin/audit-logs?limit=50', { cookie: adminCookie });
        assert.equal(audits.response.status, 200);
        assert.ok(Array.isArray(audits.data.items));
        assert.equal(audits.data.page, 1);
        assert.equal(audits.data.limit, 50);
        assert.ok(audits.data.total >= 6);
        const actions = new Set(audits.data.items.map(item => item.action));
        for (const expected of [
            'invite.created',
            'invite.revoked',
            'user.registered_with_invite',
            'admin.invite_created',
            'admin.invite_revoked',
            'admin.invite_quota_updated',
        ]) {
            assert.ok(actions.has(expected), `missing audit action ${expected}`);
        }
    } finally {
        server.close();
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});
