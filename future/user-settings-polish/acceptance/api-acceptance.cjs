#!/usr/bin/env node
'use strict';

// 模拟非 UTC 时区（东八区），确保能真正复现并拦截 SQLite 无 Z 时间戳被误按本地时区解析的 Bug
process.env.TZ = process.env.TZ || 'Asia/Shanghai';

/**
 * 用户设置体验修复（user-settings-polish）后端黑盒验收脚本
 * 覆盖 ACCEPTANCE.md 的 AC-01 ~ AC-07（不含 AC-08 全量 npm test 与 AC-11~18 前端项）。
 *
 * 特点：
 * - 完全隔离：在系统临时目录创建全新 v21 SQLite 数据库并进程内启动 server/app.js 随机端口。
 * - 零副作用：不碰生产库、不碰共享开发库、不需要任何真实/测试密码，结束后自动清理临时目录。
 *
 * 运行方式（需 Node 20 且 better-sqlite3 ABI 匹配；推荐在 --own-backend 容器内执行）：
 *   node future/user-settings-polish/acceptance/api-acceptance.cjs
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SERVER_DIR = path.resolve(__dirname, '../../../server');
const bcrypt = require(path.join(SERVER_DIR, 'node_modules/bcryptjs'));
const Database = require(path.join(SERVER_DIR, 'node_modules/better-sqlite3'));
const { initializeFreshDatabase } = require(path.join(SERVER_DIR, 'migrations'));

const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

function assertIsoUtc(value, label) {
    assert.equal(typeof value, 'string', `${label} 应为 ISO UTC 字符串，实际为 ${typeof value}: ${value}`);
    assert.match(value, ISO_UTC_RE, `${label} 格式不符合 ISO UTC: ${value}`);
}

async function main() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-user-settings-ac-'));
    const dbPath = path.join(tempDir, 'acceptance.db');

    const seedDb = new Database(dbPath);
    seedDb.pragma('foreign_keys = ON');
    seedDb.transaction(() => initializeFreshDatabase(seedDb))();

    const hash = (pw) => bcrypt.hashSync(pw, 4);
    const insertUser = seedDb.prepare(`
        INSERT INTO users (username, password, role, nickname) VALUES (?, ?, ?, ?)
    `);
    const aliceId = Number(insertUser.run('alice', hash('temp-pass-111'), 'user', 'Alice').lastInsertRowid);
    const bobId = Number(insertUser.run('bob', hash('temp-pass-111'), 'user', 'Bob').lastInsertRowid);
    const charlieId = Number(insertUser.run('charlie', hash('temp-pass-111'), 'user', 'Charlie').lastInsertRowid);
    const legacyLongId = Number(
        insertUser.run('legacy_long', hash('temp-pass-111'), 'user', '历史超长昵称测试一二三四五六七八九十甲乙丙丁戊己').lastInsertRowid
    );
    const adminId = Number(insertUser.run('admin', hash('temp-admin-999'), 'admin', 'Admin').lastInsertRowid);
    seedDb.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'no-seed.json');
    process.env.NODE_ENV = 'test';

    const app = require(path.join(SERVER_DIR, 'app'));
    const runtimeDb = require(path.join(SERVER_DIR, 'db'));
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const request = async (route, { method = 'GET', body, cookie, headers = {} } = {}) => {
        const response = await fetch(`${baseUrl}${route}`, {
            method,
            headers: {
                ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
                ...(cookie ? { cookie } : {}),
                ...headers,
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const text = await response.text();
        let data = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = text;
        }
        return { response, status: response.status, data };
    };

    const login = async (username, password, userAgent) => {
        const res = await request('/login', {
            method: 'POST',
            body: { username, password },
            headers: userAgent ? { 'user-agent': userAgent } : {},
        });
        assert.equal(res.status, 200, `登录 ${username} 失败: ${JSON.stringify(res.data)}`);
        return cookieFrom(res.response);
    };

    let passed = 0;
    let failed = 0;

    async function runAc(id, title, fn) {
        process.stdout.write(`\n[${id}] ${title}\n`);
        try {
            await fn();
            passed += 1;
            process.stdout.write(`=> ${id} PASS\n`);
        } catch (err) {
            failed += 1;
            process.stdout.write(`=> ${id} FAIL: ${err.message}\n`);
        }
    }

    try {
        const adminCookie = await login('admin', 'temp-admin-999', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0');
        let aliceCookie = await login('alice', 'temp-pass-111', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1');
        let bobCookie = await login('bob', 'temp-pass-111', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0');
        const charlieCookie = await login('charlie', 'temp-pass-111', 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0');

        // ------------------------------------------------------------------
        // AC-01: 第 1 条 — 全量时间字段 ISO-8601 UTC + auth.js timestampMs
        // ------------------------------------------------------------------
        await runAc('AC-01', '用户系统全部时间字段输出标准 ISO UTC 且会话 last_seen_at 解析准确', async () => {
            // 构造一条好友申请和拉黑以覆盖全部列表接口的时间字段
            const reqRes = await request('/friend-requests', {
                method: 'POST',
                cookie: aliceCookie,
                body: { username: 'bob' },
            });
            assert.equal(reqRes.status, 201);

            const me = await request('/me', { cookie: aliceCookie });
            assert.equal(me.status, 200);
            assertIsoUtc(me.data.created_at, 'GET /me created_at');
            assertIsoUtc(me.data.updated_at, 'GET /me updated_at');
            assertIsoUtc(me.data.last_login_at, 'GET /me last_login_at');

            const sessions = await request('/me/sessions', { cookie: aliceCookie });
            assert.equal(sessions.status, 200);
            assert.ok(sessions.data.length >= 1);
            assertIsoUtc(sessions.data[0].created_at, 'GET /me/sessions created_at');
            assertIsoUtc(sessions.data[0].last_seen_at, 'GET /me/sessions last_seen_at');
            assertIsoUtc(sessions.data[0].expires_at, 'GET /me/sessions expires_at');

            const friendReqs = await request('/friend-requests', { cookie: bobCookie });
            assert.equal(friendReqs.status, 200);
            assertIsoUtc(friendReqs.data.incoming[0].created_at, 'GET /friend-requests incoming.created_at');

            // 接受好友以验证 GET /friends
            const acc = await request(`/friend-requests/${friendReqs.data.incoming[0].id}/accept`, {
                method: 'POST',
                cookie: bobCookie,
            });
            assert.equal(acc.status, 200);
            const friends = await request('/friends', { cookie: aliceCookie });
            assertIsoUtc(friends.data[0].friends_since, 'GET /friends friends_since');

            // 拉黑 charlie 以验证 GET /blocks
            assert.equal((await request('/blocks', { method: 'POST', cookie: aliceCookie, body: { username: 'charlie' } })).status, 201);
            const blocks = await request('/blocks', { cookie: aliceCookie });
            assertIsoUtc(blocks.data[0].created_at, 'GET /blocks created_at');

            // 通知时间字段（未读与已读）
            const notifs = await request('/notifications', { cookie: bobCookie });
            assert.ok(notifs.data.items.length >= 1);
            assertIsoUtc(notifs.data.items[0].created_at, 'GET /notifications created_at');
            assert.equal(notifs.data.items[0].read_at, null);
            assert.equal((await request(`/notifications/${notifs.data.items[0].id}/read`, { method: 'PATCH', cookie: bobCookie })).status, 200);
            const notifsAfterRead = await request('/notifications', { cookie: bobCookie });
            assertIsoUtc(notifsAfterRead.data.items[0].read_at, 'GET /notifications read_at');

            // 管理员用户列表、详情与审计日志时间字段
            const adminUsers = await request('/admin/users', { cookie: adminCookie });
            const aliceItem = adminUsers.data.items.find((u) => u.id === aliceId);
            assertIsoUtc(aliceItem.created_at, 'GET /admin/users created_at');
            assertIsoUtc(aliceItem.last_login_at, 'GET /admin/users last_login_at');

            const aliceDetail = await request(`/admin/users/${aliceId}`, { cookie: adminCookie });
            assertIsoUtc(aliceDetail.data.created_at, 'GET /admin/users/:id created_at');
            assertIsoUtc(aliceDetail.data.last_login_at, 'GET /admin/users/:id last_login_at');

            // 验证 auth.js:getAuthenticatedSession 不会因无 Z 的 CURRENT_TIMESTAMP 误判 5 分钟节流
            const oneMinAgoUtc = new Date(Date.now() - 60_000).toISOString().slice(0, 19).replace('T', ' ');
            runtimeDb.prepare(`UPDATE sessions SET last_seen_at = ? WHERE user_id = ?`).run(oneMinAgoUtc, aliceId);
            await request('/auth/status', { cookie: aliceCookie });
            const rowAfterRecent = runtimeDb.prepare(`SELECT last_seen_at FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1`).get(aliceId);
            assert.equal(rowAfterRecent.last_seen_at, oneMinAgoUtc, '1 分钟内的无 Z UTC last_seen_at 不应被误刷新');

            // 清理临时拉黑
            assert.equal((await request(`/blocks/${charlieId}`, { method: 'DELETE', cookie: aliceCookie })).status, 200);
        });

        // ------------------------------------------------------------------
        // AC-02: 第 4 条后端 — UA 截断、登录清理旧会话、currentPassword 类型校验
        // ------------------------------------------------------------------
        await runAc('AC-02', 'UA 512 截断、登录覆盖清理旧会话、改密入参防 500', async () => {
            const hugeUa = 'X'.repeat(1200);
            const longUaCookie = await login('alice', 'temp-pass-111', hugeUa);
            const sessions = await request('/me/sessions', { cookie: longUaCookie });
            const current = sessions.data.find((s) => s.is_current);
            assert.ok(current, '应存在当前会话');
            assert.ok(current.user_agent.length <= 512, `user_agent 应截断至 ≤512，实际 ${current.user_agent.length}`);

            // 携带 longUaCookie 在同一浏览器切号登录 bob：旧 alice 会话必须被清理
            const switchedRes = await request('/login', {
                method: 'POST',
                cookie: longUaCookie,
                body: { username: 'bob', password: 'temp-pass-111' },
            });
            assert.equal(switchedRes.status, 200);
            const oldStatus = await request('/auth/status', { cookie: longUaCookie });
            assert.equal(oldStatus.data.authenticated, false, '切号登录后原浏览器旧会话应已删除');
            bobCookie = cookieFrom(switchedRes.response);

            // POST /me/password 传入非字符串 currentPassword 返回 400 而非 500
            for (const badVal of [{ evil: true }, ['arr'], 12345678]) {
                const res = await request('/me/password', {
                    method: 'POST',
                    cookie: aliceCookie,
                    body: { currentPassword: badVal, newPassword: 'newpassword123', newPasswordConfirm: 'newpassword123' },
                });
                assert.equal(res.status, 400, `非法 currentPassword(${typeof badVal}) 应返回 400，实际 ${res.status}`);
            }
        });

        // ------------------------------------------------------------------
        // AC-03: 第 5 条 — 建号校验、重置密码 trim+通知、拉黑防泄露、管理员社交隔离
        // ------------------------------------------------------------------
        await runAc('AC-03', '后端用户校验统一、防拉黑状态探测、屏蔽管理员社交', async () => {
            // 管理员建号：非法用户名 400
            for (const badUsername of ['ab', 'bad name', '中文名', 'user@1']) {
                const res = await request('/admin/users', {
                    method: 'POST',
                    cookie: adminCookie,
                    body: { username: badUsername, password: 'validpass123', passwordConfirm: 'validpass123' },
                });
                assert.equal(res.status, 400, `非法用户名 ${badUsername} 应返回 400`);
            }
            // 管理员建号：大小写重复 409
            const dupCase = await request('/admin/users', {
                method: 'POST',
                cookie: adminCookie,
                body: { username: 'ALICE', password: 'validpass123', passwordConfirm: 'validpass123' },
            });
            assert.equal(dupCase.status, 409, '大小写重复用户名应返回 409');

            // 管理员重置密码支持 username 前后空白 .trim() 并发送站内通知
            const resetRes = await request('/admin/users/reset-password', {
                method: 'POST',
                cookie: adminCookie,
                body: { username: '  charlie  ', newPassword: 'newcharliepass', newPasswordConfirm: 'newcharliepass' },
            });
            assert.equal(resetRes.status, 200, '带空格用户名重置密码应成功');
            assert.equal((await request('/auth/status', { cookie: charlieCookie })).data.authenticated, false, '重置后旧会话应全部失效');
            const newCharlieCookie = await login('charlie', 'newcharliepass');
            const charlieNotifs = await request('/notifications', { cookie: newCharlieCookie });
            assert.ok(
                charlieNotifs.data.items.some((n) => n.type === 'admin_password_reset'),
                '管理员重置密码后目标用户应收到 admin_password_reset 通知'
            );

            // 防拉黑探测：alice 拉黑 charlie 后，charlie 查 alice / 给 alice 发好友申请 与 不存在用户 响应完全一致（404 未找到用户）
            assert.equal((await request('/blocks', { method: 'POST', cookie: aliceCookie, body: { username: 'charlie' } })).status, 201);
            const notFoundLookup = await request('/users/lookup?username=nobody_here_999', { cookie: newCharlieCookie });
            const blockedLookup = await request('/users/lookup?username=alice', { cookie: newCharlieCookie });
            assert.equal(blockedLookup.status, 404);
            assert.equal(blockedLookup.data.error, notFoundLookup.data.error);

            const notFoundReq = await request('/friend-requests', {
                method: 'POST',
                cookie: newCharlieCookie,
                body: { username: 'nobody_here_999' },
            });
            const blockedReq = await request('/friend-requests', {
                method: 'POST',
                cookie: newCharlieCookie,
                body: { username: 'alice' },
            });
            assert.equal(blockedReq.status, 404, '被拉黑时发好友申请应返回 404，不暴露拉黑状态');
            assert.equal(blockedReq.data.error, notFoundReq.data.error);

            // 屏蔽管理员社交
            assert.equal((await request('/users/lookup?username=admin', { cookie: aliceCookie })).status, 404);
            assert.equal((await request('/friend-requests', { method: 'POST', cookie: aliceCookie, body: { username: 'admin' } })).status, 404);
            assert.equal((await request('/blocks', { method: 'POST', cookie: aliceCookie, body: { username: 'admin' } })).status, 404);

            // 管理员调用社交写接口被拒绝
            assert.equal((await request('/friend-requests', { method: 'POST', cookie: adminCookie, body: { username: 'bob' } })).status, 403);
            assert.equal((await request('/blocks', { method: 'POST', cookie: adminCookie, body: { username: 'bob' } })).status, 403);
        });

        // ------------------------------------------------------------------
        // AC-04: 第 7 条后端 — GET /admin/stats & GET /admin/users/:id 全模块统计
        // ------------------------------------------------------------------
        await runAc('AC-04', '管理员概览与用户详情包含 6 个游戏模块和股票账本统计', async () => {
            // 为 alice 准备少量各模块数据（经合法接口）
            const c8 = await request('/chinese-eight-ball/games', {
                method: 'POST',
                cookie: aliceCookie,
                body: { name: '八球验收', playerOneName: 'Alice', playerTwoName: 'Bob', normalScore: 1, breakAndRunScore: 2, comeFromBehindScore: 2 },
            });
            assert.equal(c8.status, 201);
            const th = await request('/texas-holdem/games', {
                method: 'POST',
                cookie: aliceCookie,
                body: { name: '德扑统计验收', seatCount: 4, initialStack: 1000, smallBlind: 10, bigBlind: 20, playMode: 'online' },
            });
            assert.equal(th.status, 201);
            const gd = await request('/guandan/online/games', {
                method: 'POST',
                cookie: aliceCookie,
                body: { name: '掼蛋统计验收', turnSeconds: 30, allowGuests: true },
            });
            assert.equal(gd.status, 201);

            const stats = await request('/admin/stats', { cookie: adminCookie });
            assert.equal(stats.status, 200);
            for (const key of [
                'bigTwoGames',
                'douDizhuGames',
                'texasHoldemGames',
                'guandanGames',
                'chineseEightBallGames',
                'chaseScoreGames',
                'stockCostBooks',
                'activeSessions',
            ]) {
                assert.equal(typeof stats.data[key], 'number', `GET /admin/stats 缺少数字字段 ${key}`);
            }
            assert.equal(stats.data.chineseEightBallGames, 1);
            assert.equal(stats.data.texasHoldemGames, 1);
            assert.equal(stats.data.guandanGames, 1);
            assert.ok(stats.data.activeSessions >= 1);

            const userDetail = await request(`/admin/users/${aliceId}`, { cookie: adminCookie });
            assert.equal(userDetail.status, 200);
            assert.equal(userDetail.data.chinese_eight_ball_game_count, 1);
            assert.equal(userDetail.data.texas_holdem_game_count, 1);
            assert.equal(userDetail.data.guandan_game_count, 1);
            for (const key of [
                'big_two_game_count',
                'dou_dizhu_game_count',
                'chase_score_game_count',
                'stock_cost_book_count',
            ]) {
                assert.equal(typeof userDetail.data[key], 'number', `GET /admin/users/:id 缺少字段 ${key}`);
            }
        });

        // ------------------------------------------------------------------
        // AC-05: 第 7 条后端 — DELETE /admin/users/:id/sessions 强制下线
        // ------------------------------------------------------------------
        await runAc('AC-05', '管理员强制下线权限边界、清空全部会话并写审计与通知', async () => {
            // 权限与边界校验
            assert.equal((await request(`/admin/users/${bobId}/sessions`, { method: 'DELETE' })).status, 401);
            assert.equal((await request(`/admin/users/${bobId}/sessions`, { method: 'DELETE', cookie: aliceCookie })).status, 403);
            assert.equal((await request('/admin/users/abc/sessions', { method: 'DELETE', cookie: adminCookie })).status, 400);
            assert.equal((await request('/admin/users/999999/sessions', { method: 'DELETE', cookie: adminCookie })).status, 404);
            assert.equal((await request(`/admin/users/${adminId}/sessions`, { method: 'DELETE', cookie: adminCookie })).status, 400);

            // 给 bob 建两台设备会话
            const bobDevice1 = await login('bob', 'temp-pass-111', 'Device-1');
            const bobDevice2 = await login('bob', 'temp-pass-111', 'Device-2');
            const kicked = await request(`/admin/users/${bobId}/sessions`, { method: 'DELETE', cookie: adminCookie });
            assert.equal(kicked.status, 200);
            assert.equal(kicked.data.success, true);
            assert.ok(kicked.data.revoked >= 2, `期望清除 ≥2 个会话，实际 ${kicked.data.revoked}`);

            assert.equal((await request('/auth/status', { cookie: bobDevice1 })).data.authenticated, false);
            assert.equal((await request('/auth/status', { cookie: bobDevice2 })).data.authenticated, false);

            // 重新登录后应能看到 admin_sessions_revoked 通知
            bobCookie = await login('bob', 'temp-pass-111', 'Device-After-Kick');
            const bobNotifs = await request('/notifications', { cookie: bobCookie });
            assert.ok(
                bobNotifs.data.items.some((n) => n.type === 'admin_sessions_revoked'),
                '被强制下线的普通用户应收到 admin_sessions_revoked 通知'
            );
        });

        // ------------------------------------------------------------------
        // AC-06: 第 7 条后端 — GET /admin/audit-logs 分页、动作筛选与关键字搜索
        // ------------------------------------------------------------------
        await runAc('AC-06', '审计日志支持分页、action 筛选与用户关键字检索', async () => {
            const page1 = await request('/admin/audit-logs?page=1&limit=1', { cookie: adminCookie });
            assert.equal(page1.status, 200);
            assert.ok(Array.isArray(page1.data.items), 'GET /admin/audit-logs 应返回 { items, page, limit, total, totalPages }');
            assert.equal(page1.data.page, 1);
            assert.equal(page1.data.limit, 1);
            assert.ok(page1.data.total >= 2, `期望至少 2 条审计日志，实际 ${page1.data.total}`);
            assert.equal(page1.data.items.length, 1);
            assertIsoUtc(page1.data.items[0].created_at, 'audit log created_at');

            const page2 = await request('/admin/audit-logs?page=2&limit=1', { cookie: adminCookie });
            assert.equal(page2.status, 200);
            assert.equal(page2.data.items.length, 1);
            assert.notEqual(page2.data.items[0].id, page1.data.items[0].id, '第 1 页与第 2 页记录不应重复');

            const byAction = await request('/admin/audit-logs?action=admin.sessions_revoked', { cookie: adminCookie });
            assert.equal(byAction.status, 200);
            assert.ok(byAction.data.items.length >= 1);
            assert.ok(byAction.data.items.every((item) => item.action === 'admin.sessions_revoked'));
            assert.ok(byAction.data.items[0].metadata?.revoked >= 2);

            const byQuery = await request('/admin/audit-logs?query=charlie', { cookie: adminCookie });
            assert.equal(byQuery.status, 200);
            assert.ok(byQuery.data.items.length >= 1);
            assert.ok(byQuery.data.items.every((item) => item.target_username === 'charlie' || item.actor_username === 'charlie'));
        });

        // ------------------------------------------------------------------
        // AC-07: 第 9 条后端 — 德扑公开链接登录态对齐 & 全站昵称 20 字上限
        // ------------------------------------------------------------------
        await runAc('AC-07', '德扑公开链接返回登录态/昵称且严守隐私，全站昵称统一 20 字并兼容历史超长昵称', async () => {
            const gameRes = await request('/texas-holdem/games', {
                method: 'POST',
                cookie: aliceCookie,
                body: { name: '公开登录态验收桌', seatCount: 4, initialStack: 1000, smallBlind: 10, bigBlind: 20, playMode: 'online' },
            });
            assert.equal(gameRes.status, 201);
            const { id: gameId, inviteToken } = gameRes.data;

            // 1. 匿名访问
            const anonGet = await request(`/public/texas-holdem/${inviteToken}`);
            assert.equal(anonGet.status, 200);
            assert.equal(anonGet.data.logged_in, false);
            assert.equal(anonGet.data.logged_in_nickname, null);
            assert.equal(anonGet.data.game_path, null);
            // 匿名不填 name 仍应 400
            const anonEmptyJoin = await request(`/public/texas-holdem/${inviteToken}/join`, { method: 'POST', body: {} });
            assert.equal(anonEmptyJoin.status, 400);

            // 2. 已登录非房主访问与免填 name 加入
            const bobGet = await request(`/public/texas-holdem/${inviteToken}`, { cookie: bobCookie });
            assert.equal(bobGet.status, 200);
            assert.equal(bobGet.data.logged_in, true);
            assert.equal(bobGet.data.logged_in_nickname, 'Bob');
            assert.equal(bobGet.data.game_path, null, '非房主登录用户 game_path 必须为 null（避免跳 owner 接口 404）');

            const bobAutoJoin = await request(`/public/texas-holdem/${inviteToken}/join`, {
                method: 'POST',
                cookie: bobCookie,
                body: {},
            });
            assert.equal(bobAutoJoin.status, 201, '已登录用户省略 name 加入应自动采用账号昵称');
            assert.equal(bobAutoJoin.data.snapshot.logged_in, true);
            assert.equal(bobAutoJoin.data.snapshot.logged_in_nickname, 'Bob');

            // 3. 房主访问公开 GET：返回 game_path，但绝不绕过 participantToken 返回房主 actor_seat_id
            const ownerPublicGet = await request(`/public/texas-holdem/${inviteToken}`, { cookie: aliceCookie });
            assert.equal(ownerPublicGet.status, 200);
            assert.equal(ownerPublicGet.data.logged_in, true);
            assert.equal(ownerPublicGet.data.game_path, `/games/texas-holdem/online/${gameId}`);
            assert.equal(ownerPublicGet.data.actor_seat_id, null, '公开 GET 不得借房主 cookie 越权解析 actor_seat_id');

            // 4. 全站昵称 20 字上限（按 Unicode 码点计，支持 Emoji）+ 兼容历史 >20 字账号
            const emoji20 = '😀'.repeat(20);
            const emoji21 = '😀'.repeat(21);
            assert.equal((await request('/me/profile', { method: 'PATCH', cookie: bobCookie, body: { nickname: emoji20 } })).status, 200);
            assert.equal((await request('/me/profile', { method: 'PATCH', cookie: bobCookie, body: { nickname: emoji21 } })).status, 400);

            // 历史 24 字账号仍可登录、读 /me、且建德扑局不报错（房主名截断为 20 字）
            const legacyCookie = await login('legacy_long', 'temp-pass-111');
            const legacyMe = await request('/me', { cookie: legacyCookie });
            assert.equal(legacyMe.status, 200);
            assert.ok(Array.from(legacyMe.data.nickname).length > 20);
            const legacyGame = await request('/texas-holdem/games', {
                method: 'POST',
                cookie: legacyCookie,
                body: { name: '历史长名建局', seatCount: 2, initialStack: 1000, smallBlind: 10, bigBlind: 20, playMode: 'online' },
            });
            assert.equal(legacyGame.status, 201);
            const legacySnap = await request(`/texas-holdem/games/${legacyGame.data.id}`, { cookie: legacyCookie });
            const hostSeat = legacySnap.data.seats.find((s) => s.seat_index === 0);
            assert.ok(Array.from(hostSeat.name).length <= 20, '历史超长昵称建德扑局应安全截断至 ≤20 字');
        });
    } finally {
        await new Promise((resolve) => server.close(resolve));
        try {
            runtimeDb.close();
        } catch {
            // ignore
        }
        fs.rmSync(tempDir, { recursive: true, force: true });
    }

    process.stdout.write(`\n汇总：PASS=${passed} FAIL=${failed}\n`);
    if (failed > 0) process.exit(1);
}

main().catch((err) => {
    console.error('验收脚本异常中止：', err);
    process.exit(1);
});
