const test = require('node:test');
const assert = require('node:assert/strict');
const { stackDeck, startHarness } = require('./helpers/texas-online-harness');

// 断言响应 JSON 中不出现任何给定的牌
function assertHidden(payload, cards, label) {
    const text = JSON.stringify(payload);
    cards.forEach(card => assert.equal(text.includes(`"${card}"`), false, `${label} 泄露了 ${card}`));
}

function assertVisible(payload, cards, label) {
    const text = JSON.stringify(payload);
    cards.forEach(card => assert.equal(text.includes(`"${card}"`), true, `${label} 应该看到 ${card}`));
}

const ALICE = ['Ac', 'Ad'];
const BOB = ['Kc', 'Kd'];
const CAROL = ['7h', '2s'];
const FLOP = ['Qs', 'Jh', '3d'];
const TURN = '9c';
const RIVER = '4s';

test('no viewer ever receives another player\'s unrevealed hole cards or undealt cards', async () => {
    const h = await startHarness([['alice', 'Alice'], ['carol', 'Carol'], ['mallory', 'Mallory']]);
    try {
        const alice = await h.login('alice');
        const carolCookie = await h.login('carol');
        const mallory = await h.login('mallory');
        const created = await h.createGame(alice, { seatCount: 5 });
        const gameId = created.data.id;
        const invite = created.data.inviteToken;
        const bob = (await h.joinGuest(invite, 'Bob')).data.participantToken;
        const carol = (await h.joinGuest(invite, 'Carol', carolCookie)).data.participantToken;
        const dave = (await h.joinGuest(invite, 'Dave')).data.participantToken; // 观众
        await h.publicCommand(invite, bob, 'sit_down', { seatIndex: 1 });
        await h.publicCommand(invite, carol, 'sit_down', { seatIndex: 2 });

        // 按钮 Alice(seat0)、小盲 Bob、大盲 Carol；发牌从 Bob 开始
        const deck = stackDeck([BOB, CAROL, ALICE], [...FLOP, TURN, RIVER]);
        const undealtAfterHoles = deck.slice(6);
        h.setDeck(deck);
        await h.hostCommand(alice, gameId, 'start_game');

        const views = async () => ({
            alice: await h.hostGet(alice, gameId),
            bob: await h.publicGet(invite, bob),
            carol: await h.publicGet(invite, carol),
            dave: await h.publicGet(invite, dave),
            anonymous: await h.publicGet(invite),
            forgedToken: await h.publicGet(invite, 'x'.repeat(32)),
        });

        // 翻牌前：每人只看到自己的底牌；观众、匿名、伪造令牌什么都看不到；未发出的牌不出现
        let v = await views();
        assertVisible(v.alice, ALICE, 'alice');
        assertHidden(v.alice, [...BOB, ...CAROL, ...undealtAfterHoles], 'alice 翻牌前');
        assertVisible(v.bob, BOB, 'bob');
        assertHidden(v.bob, [...ALICE, ...CAROL, ...undealtAfterHoles], 'bob 翻牌前');
        assertHidden(v.carol, [...ALICE, ...BOB, ...undealtAfterHoles], 'carol 翻牌前');
        for (const viewer of ['dave', 'anonymous', 'forgedToken']) {
            assertHidden(v[viewer], [...ALICE, ...BOB, ...CAROL, ...undealtAfterHoles], `${viewer} 翻牌前`);
            assert.equal(v[viewer].online.hand.legal_actions, null);
        }
        assert.equal(JSON.stringify(v).includes('"deck"'), false);
        assert.equal(JSON.stringify(v).includes('state_json'), false);

        // 房主或已登录玩家携带 session cookie 访问公开 GET/commands（未带 participantToken）：
        // getActor 仅认 participantToken，绝不借 cookie 越权暴露 actor_seat_id、底牌或允许代为行动
        const hostCookiePublic = await h.request(`/public/texas-holdem/${invite}`, { cookie: alice });
        assert.equal(hostCookiePublic.status, 200);
        assert.equal(hostCookiePublic.data.logged_in, true);
        assert.equal(hostCookiePublic.data.logged_in_nickname, 'Alice');
        assert.equal(hostCookiePublic.data.game_path, `/games/texas-holdem/online/${gameId}`);
        assert.equal(hostCookiePublic.data.actor_seat_id, null);
        assert.equal(hostCookiePublic.data.mode, 'join');
        assert.equal(hostCookiePublic.data.online.hand.legal_actions, null);
        assertHidden(hostCookiePublic.data, [...ALICE, ...BOB, ...CAROL, ...undealtAfterHoles], '房主 Cookie 公开 GET');

        const carolCookiePublic = await h.request(`/public/texas-holdem/${invite}`, { cookie: carolCookie });
        assert.equal(carolCookiePublic.status, 200);
        assert.equal(carolCookiePublic.data.logged_in, true);
        assert.equal(carolCookiePublic.data.game_path, null);
        assert.equal(carolCookiePublic.data.actor_seat_id, null);
        assertHidden(carolCookiePublic.data, [...ALICE, ...BOB, ...CAROL, ...undealtAfterHoles], 'Carol Cookie 公开 GET');

        const hostCookiePublicAct = await h.request(`/public/texas-holdem/${invite}/commands`, {
            method: 'POST',
            cookie: alice,
            body: { command: 'act', action: 'call', expectedRevision: v.alice.game.revision },
        });
        assert.notEqual(hostCookiePublicAct.status, 200);
        assertHidden(hostCookiePublicAct.data, [...ALICE, ...BOB, ...CAROL, ...undealtAfterHoles], '房主 Cookie 无 token 公开 commands');

        // 非创建者的登录用户不能走创建者接口
        assert.equal((await h.request(`/texas-holdem/games/${gameId}`, { cookie: mallory })).status, 404);
        assert.equal((await h.request(`/texas-holdem/games/${gameId}/commands`, { method: 'POST', cookie: mallory, body: { command: 'heartbeat', expectedRevision: 0 } })).status, 404);
        // 游客令牌不能冒充他人行动
        const impersonate = await h.publicCommand(invite, dave, 'act', { action: 'call' });
        assert.notEqual(impersonate.status, 200);

        // 命令响应同样裁剪
        const aliceCall = await h.hostCommand(alice, gameId, 'act', { action: 'call' });
        assertHidden(aliceCall.data, [...BOB, ...CAROL, ...undealtAfterHoles], 'alice 命令响应');
        const bobCall = await h.publicCommand(invite, bob, 'act', { action: 'call' });
        assertHidden(bobCall.data, [...ALICE, ...CAROL, ...undealtAfterHoles], 'bob 命令响应');
        await h.publicCommand(invite, carol, 'act', { action: 'check' });

        // 翻牌：公共牌公开，转牌河牌仍不可见
        v = await views();
        Object.entries(v).forEach(([viewer, snapshot]) => {
            assertVisible(snapshot, FLOP, viewer);
            assertHidden(snapshot, [TURN, RIVER], `${viewer} 翻牌圈`);
        });
        await h.publicCommand(invite, bob, 'act', { action: 'check' });
        await h.publicCommand(invite, carol, 'act', { action: 'check' });
        await h.hostCommand(alice, gameId, 'act', { action: 'bet', amount: 40 });
        await h.publicCommand(invite, bob, 'act', { action: 'call' });
        await h.publicCommand(invite, carol, 'act', { action: 'fold' });
        // 弃牌后的 Carol 仍只看到自己的牌
        assertHidden(await h.publicGet(invite, carol), [...ALICE, ...BOB], 'carol 弃牌后');
        await h.publicCommand(invite, bob, 'act', { action: 'check' });
        await h.hostCommand(alice, gameId, 'act', { action: 'check' });
        await h.publicCommand(invite, bob, 'act', { action: 'check' });
        await h.hostCommand(alice, gameId, 'act', { action: 'bet', amount: 100 });
        await h.publicCommand(invite, bob, 'act', { action: 'call' });

        // 摊牌：打到摊牌的 Alice 与 Bob 同时亮牌（输家 Bob 也亮）；弃牌的 Carol 永不公开
        v = await views();
        assert.equal(v.alice.online.hand, null);
        assert.equal(v.alice.online.last_hand.result.payouts[v.alice.actor_seat_id] > 0, true);
        for (const viewer of ['alice', 'carol', 'dave', 'anonymous', 'forgedToken']) {
            assertVisible(v[viewer], ALICE, `${viewer} 摊牌后`);
            assertVisible(v[viewer], BOB, `${viewer} 摊牌后`);
        }
        for (const viewer of ['alice', 'bob', 'dave', 'anonymous', 'forgedToken']) {
            assertHidden(v[viewer], CAROL, `${viewer} 摊牌后`);
        }
        assertVisible(v.bob, BOB, 'bob 看自己');
        assertVisible(v.carol, CAROL, 'carol 看自己');
        const deckAfterRiver = deck.slice(6 + 8);
        Object.entries(v).forEach(([viewer, snapshot]) => assertHidden(snapshot, deckAfterRiver, `${viewer} 剩余牌堆`));

        // 换人坐进弃牌的 Carol 的座位：新玩家看不到上一手 Carol 弃掉的牌
        assert.equal((await h.publicCommand(invite, carol, 'stand_up')).status, 200);
        const eve = (await h.joinGuest(invite, 'Eve')).data.participantToken;
        assert.equal((await h.publicCommand(invite, eve, 'sit_down', { seatIndex: 2 })).status, 200);
        const eveView = await h.publicGet(invite, eve);
        assert.equal(eveView.actor_seat_id, v.carol.actor_seat_id);
        assertHidden(eveView, CAROL, 'eve 坐进旧座位');
        // 站起成观众的 Carol 仍能看到自己上一手的牌
        assertVisible(await h.publicGet(invite, carol), CAROL, 'carol 观众');

        // 牌局结束后的只读页面同样遵守亮牌规则
        await h.hostCommand(alice, gameId, 'end_game');
        const readonly = await h.publicGet(invite);
        assert.equal(readonly.mode, 'readonly');
        assertVisible(readonly, ALICE, '只读页');
        assertVisible(readonly, BOB, '只读页');
        assertHidden(readonly, [...CAROL, ...deckAfterRiver], '只读页');
        assertHidden(await h.hostGet(alice, gameId), CAROL, '创建者结束后');
    } finally {
        await h.close();
    }
});

test('bots decide only from their own cropped seat view', async () => {
    const h = await startHarness();
    const bot = require('../texas-holdem-bot');
    const original = bot.decideBotAction;
    const inputs = [];
    bot.decideBotAction = input => {
        inputs.push(JSON.parse(JSON.stringify(input)));
        return original(input);
    };
    try {
        const alice = await h.login('alice');
        const created = await h.createGame(alice, { seatCount: 3 });
        const gameId = created.data.id;
        await h.hostCommand(alice, gameId, 'add_bot', { level: 'hard' });
        await h.hostCommand(alice, gameId, 'add_bot', { level: 'normal' });
        // 按钮 Alice(seat0)，发牌顺序：seat1 电脑、seat2 电脑、Alice
        const botOne = ['9c', '9d'];
        const botTwo = ['5h', '4h'];
        const deck = stackDeck([botOne, botTwo, ALICE], ['Qs', 'Jh', '3d', '8c', '2c']);
        h.setDeck(deck);
        await h.hostCommand(alice, gameId, 'start_game');
        let snapshot = await h.hostGet(alice, gameId);
        // 电脑可能本手输光离座，先记下座位；只检查第一手（牌堆只预设了这一手）
        const botSeats = snapshot.seats.filter(seat => seat.is_bot).map(seat => seat.id);
        const firstHand = snapshot.online.hand.hand_number;
        // 推进直到本手结束：Alice 一律跟注/过牌，电脑按延迟自动行动
        for (let guard = 0; guard < 40 && snapshot.online.hand?.hand_number === firstHand && !snapshot.online.hand.result; guard += 1) {
            if (snapshot.online.hand.current_seat_id === snapshot.actor_seat_id) {
                const legal = snapshot.online.hand.legal_actions;
                await h.hostCommand(alice, gameId, 'act', { action: legal.can_check ? 'check' : 'call' });
            } else {
                h.tick(2000);
            }
            snapshot = await h.hostGet(alice, gameId);
        }
        assert.ok(inputs.length >= 2, '电脑应至少行动两次');
        const handOrder = [botSeats[0], botSeats[1], snapshot.actor_seat_id];
        const holes = new Map([[handOrder[0], botOne], [handOrder[1], botTwo], [handOrder[2], ALICE]]);
        inputs.forEach(input => {
            const me = input.view.viewer_seat_id;
            assert.ok(botSeats.includes(me));
            assert.equal('deck' in input.view, false);
            // 决策输入只有：裁剪视图、难度、公开行动倾向（randomInt 为函数，序列化后不出现）
            assert.deepEqual(Object.keys(input).sort(), ['history', 'level', 'view']);
            const others = [...holes.entries()].filter(([seatId]) => seatId !== me).flatMap(([, cards]) => cards);
            assertHidden(input, others, `电脑 ${me} 的决策输入`);
            assertVisible(input.view, holes.get(me), `电脑 ${me} 看自己`);
            const dealt = new Set([...input.view.board, ...holes.get(me)]);
            const undealt = deck.slice(6).filter(card => !dealt.has(card));
            assertHidden(input, undealt, `电脑 ${me} 未发出的牌`);
            input.view.players.filter(player => player.seat_id !== me).forEach(player => assert.equal(player.hole, null));
        });
    } finally {
        bot.decideBotAction = original;
        await h.close();
    }
});
