const test = require('node:test');
const assert = require('node:assert/strict');
const { stackDeck, startHarness } = require('./helpers/texas-online-harness');

function mySeat(snapshot) {
    return snapshot.seats.find(seat => seat.id === snapshot.actor_seat_id);
}

function handPlayer(view, seatId) {
    return view.players.find(player => player.seat_id === seatId);
}

test('online heads-up: auto blinds, turn order, 409s, showdown, next hand, timeouts and sit-out', async () => {
    const h = await startHarness();
    try {
        const cookie = await h.login('alice');
        const created = await h.createGame(cookie, { seatCount: 3 });
        assert.equal(created.status, 201);
        const gameId = created.data.id;
        const invite = created.data.inviteToken;

        const joined = await h.joinGuest(invite, 'Bob');
        const bob = joined.data.participantToken;
        assert.equal((await h.publicCommand(invite, bob, 'sit_down', { seatIndex: 1 })).status, 200);

        let snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.game.play_mode, 'online');
        assert.equal(snapshot.online.hand, null);
        const hostSeat = snapshot.actor_seat_id;
        const bobSeat = snapshot.seats.find(seat => seat.seat_index === 1).id;

        // 按钮在创建者（seat 0）：单挑时按钮是小盲；先发给按钮左手的 Bob
        h.setDeck(stackDeck([['As', 'Ah'], ['7c', '2d']], ['Kd', '9s', '4h', '3c', '8d']));
        const started = await h.hostCommand(cookie, gameId, 'start_game');
        assert.equal(started.status, 200);
        let hand = started.data.snapshot.online.hand;
        assert.equal(hand.hand_number, 1);
        assert.equal(hand.current_seat_id, hostSeat);
        assert.equal(handPlayer(hand, hostSeat).bet, 10);
        assert.equal(handPlayer(hand, bobSeat).bet, 20);
        assert.deepEqual(handPlayer(hand, hostSeat).hole, ['7c', '2d']);
        assert.equal(handPlayer(hand, bobSeat).hole, null);
        assert.equal(hand.legal_actions.call_amount, 10);
        assert.ok(hand.action_deadline_ms > h.clock.now);

        // 非当前行动者被拒；旧 revision 被拒
        const outOfTurn = await h.publicCommand(invite, bob, 'act', { action: 'check' });
        assert.equal(outOfTurn.status, 409);
        const stale = await h.request(`/texas-holdem/games/${gameId}/commands`, {
            method: 'POST', cookie, body: { command: 'act', action: 'call', expectedRevision: started.data.snapshot.game.revision - 1 },
        });
        assert.equal(stale.status, 409);
        const illegal = await h.hostCommand(cookie, gameId, 'act', { action: 'raise', amount: 30 });
        assert.equal(illegal.status, 400);
        assert.match(illegal.data.error, /最少需要加注到 40/);

        assert.equal((await h.hostCommand(cookie, gameId, 'act', { action: 'call' })).status, 200);
        assert.equal((await h.publicCommand(invite, bob, 'act', { action: 'check' })).status, 200);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand.street, 'flop');
        assert.deepEqual(snapshot.online.hand.board, ['Kd', '9s', '4h']);
        assert.equal(snapshot.online.hand.current_seat_id, bobSeat);
        assert.equal((await h.publicCommand(invite, bob, 'act', { action: 'bet', amount: 40 })).status, 200);
        assert.equal((await h.hostCommand(cookie, gameId, 'act', { action: 'call' })).status, 200);
        assert.equal((await h.publicCommand(invite, bob, 'act', { action: 'check' })).status, 200);
        assert.equal((await h.hostCommand(cookie, gameId, 'act', { action: 'check' })).status, 200);
        assert.equal((await h.publicCommand(invite, bob, 'act', { action: 'bet', amount: 100 })).status, 200);
        const finished = await h.hostCommand(cookie, gameId, 'act', { action: 'call' });
        assert.equal(finished.status, 200);

        snapshot = finished.data.snapshot;
        assert.equal(snapshot.online.hand, null);
        const last = snapshot.online.last_hand;
        assert.equal(last.street, 'complete');
        assert.equal(last.result.payouts[bobSeat], 320);
        // 河牌主动下注者 Bob 先亮且获胜；输家创建者自动盖牌
        assert.deepEqual(handPlayer(last, bobSeat).hole, ['As', 'Ah']);
        assert.equal(handPlayer(last, bobSeat).shown, true);
        assert.equal(handPlayer(last, hostSeat).shown, false);
        assert.equal(snapshot.seats.find(seat => seat.id === hostSeat).current_stack, 840);
        assert.equal(snapshot.seats.find(seat => seat.id === bobSeat).current_stack, 1160);
        const bobStats = snapshot.stats.find(item => item.name === 'Bob');
        assert.equal(bobStats.hands_played, 1);
        assert.equal(bobStats.wins, 1);
        assert.equal(bobStats.net_result, 160);
        assert.equal(snapshot.stats.find(item => item.name === 'Alice').net_result, -160);
        assert.equal(snapshot.online.next_hand_at_ms, h.clock.now + 5000);

        // 结果展示期间不开下一手；到时后轮询自动开第 2 手，按钮轮到 Bob
        h.tick(4000);
        assert.equal((await h.hostGet(cookie, gameId)).online.hand, null);
        h.tick(1000);
        snapshot = await h.hostGet(cookie, gameId);
        hand = snapshot.online.hand;
        assert.equal(hand.hand_number, 2);
        assert.equal(hand.button_seat_index, 1);
        assert.equal(hand.current_seat_id, bobSeat);

        // 超时：不能过牌时自动弃牌
        h.tick(29_000);
        assert.equal((await h.hostGet(cookie, gameId)).online.hand.current_seat_id, bobSeat);
        h.tick(1_001);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand, null);
        const timeoutFold = snapshot.online.last_hand.actions.find(action => action.auto === 'timeout');
        assert.equal(timeoutFold.type, 'fold');
        assert.equal(snapshot.seats.find(seat => seat.id === bobSeat).timeout_streak, 1);
        assert.equal(snapshot.seats.find(seat => seat.id === bobSeat).status, 'seated');

        // 第 3 手：Bob 再次超时（能过牌则过牌），连续两手超时后本手剩余自动处理、手末站起留座
        h.tick(5000);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand.hand_number, 3);
        assert.equal((await h.hostCommand(cookie, gameId, 'act', { action: 'call' })).status, 200);
        h.tick(30_001);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand.street, 'flop');
        // Bob 先行动：本手已第二次超时，立即自动过牌
        h.tick(1);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand.current_seat_id, hostSeat);
        for (const street of ['flop', 'turn', 'river']) {
            snapshot = await h.hostGet(cookie, gameId);
            assert.equal(snapshot.online.hand.street, street);
            assert.equal((await h.hostCommand(cookie, gameId, 'act', { action: 'check' })).status, 200);
            h.tick(1);
        }
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand, null);
        assert.equal(snapshot.seats.find(seat => seat.id === bobSeat).status, 'left');
        assert.equal(snapshot.online.last_hand.actions.filter(action => action.auto).length >= 3, true);

        // 只剩一人可上桌：不开新手，回到座位后自动继续
        h.tick(10_000);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand, null);
        assert.equal(snapshot.online.waiting_reason, 'need_players');
        const back = await h.publicCommand(invite, bob, 'rejoin');
        assert.equal(back.status, 200);
        assert.equal(mySeat(back.data.snapshot).status, 'seated');
        assert.equal(mySeat(back.data.snapshot).timeout_streak, 0);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand.hand_number, 4);

        // 线下专用命令在线上桌被拒
        assert.equal((await h.hostCommand(cookie, gameId, 'submit_street', { totalContribution: 20 })).status, 409);
        assert.equal((await h.hostCommand(cookie, gameId, 'start_next_hand')).status, 409);

        // 结束牌局：进行中的手退回起始筹码，筹码守恒
        const ended = await h.hostCommand(cookie, gameId, 'end_game');
        assert.equal(ended.status, 200);
        const seats = ended.data.snapshot.seats.filter(seat => seat.participant_id !== null && seat.status !== 'empty');
        assert.equal(seats.reduce((sum, seat) => sum + seat.current_stack, 0), 2000);
        assert.equal(ended.data.snapshot.game.status, 'settled');
    } finally {
        await h.close();
    }
});

test('online bots: host-only add/remove, at least one human, bots act after a delay, removal waits for hand end', async () => {
    const h = await startHarness();
    try {
        const cookie = await h.login('alice');
        const created = await h.createGame(cookie, { seatCount: 4 });
        const gameId = created.data.id;
        const invite = created.data.inviteToken;
        const guest = (await h.joinGuest(invite, 'Carol')).data.participantToken;

        assert.equal((await h.publicCommand(invite, guest, 'add_bot', { level: 'easy' })).status, 403);
        assert.equal((await h.hostCommand(cookie, gameId, 'add_bot', { level: 'genius' })).status, 400);
        const added = await h.hostCommand(cookie, gameId, 'add_bot', { level: 'easy' });
        assert.equal(added.status, 200);
        const botSeat = added.data.snapshot.seats.find(seat => seat.is_bot);
        assert.equal(botSeat.seat_index, 1);
        assert.equal(botSeat.bot_level, 'easy');
        assert.match(botSeat.name, /电脑A·简单/);
        assert.equal(botSeat.current_stack, 1000);
        assert.equal((await h.hostCommand(cookie, gameId, 'add_bot', { level: 'hard', seatIndex: 3 })).status, 200);
        let snapshot = await h.hostGet(cookie, gameId);
        assert.deepEqual(snapshot.online.bots.map(bot => bot.level), ['easy', 'hard']);

        // 两手之间移除立即生效
        const hardSeat = snapshot.seats.find(seat => seat.bot_level === 'hard');
        assert.equal((await h.hostCommand(cookie, gameId, 'remove_bot', { seatId: hardSeat.id })).status, 200);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.seats.find(seat => seat.id === hardSeat.id).status, 'empty');
        assert.equal((await h.hostCommand(cookie, gameId, 'remove_bot', { seatId: snapshot.actor_seat_id })).status, 400);

        // 没有真人在座时不能加电脑，也不能只靠电脑开局
        assert.equal((await h.hostCommand(cookie, gameId, 'stand_up')).status, 200);
        assert.equal((await h.hostCommand(cookie, gameId, 'add_bot', { level: 'normal' })).status, 409);
        assert.equal((await h.hostCommand(cookie, gameId, 'start_game')).status, 409);
        assert.equal((await h.hostCommand(cookie, gameId, 'sit_down', { seatIndex: 0 })).status, 200);

        const started = await h.hostCommand(cookie, gameId, 'start_game');
        assert.equal(started.status, 200);
        snapshot = started.data.snapshot;
        const hostSeat = snapshot.actor_seat_id;
        // 创建者是按钮/小盲先行动；跟注后轮到电脑
        assert.equal(snapshot.online.hand.current_seat_id, hostSeat);
        assert.equal((await h.hostCommand(cookie, gameId, 'act', { action: 'call' })).status, 200);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand.current_seat_id, botSeat.id);
        const deadline = snapshot.online.hand.action_deadline_ms;
        assert.equal(deadline, h.clock.now + 1000);

        // 手中移除电脑：本手照常打完
        const removing = await h.hostCommand(cookie, gameId, 'remove_bot', { seatId: botSeat.id });
        assert.equal(removing.status, 200);
        assert.equal(removing.data.snapshot.seats.find(seat => seat.id === botSeat.id).leave_requested, 1);
        assert.equal((await h.hostGet(cookie, gameId)).online.hand.current_seat_id, botSeat.id);
        h.tick(1000);
        snapshot = await h.hostGet(cookie, gameId);
        const botAction = snapshot.online.hand ? snapshot.online.hand.actions.at(-1) : snapshot.online.last_hand.actions.at(-1);
        assert.equal(botAction.seat_id, botSeat.id);
        assert.equal(botAction.auto, undefined);

        let guard = 0;
        while ((await h.hostGet(cookie, gameId)).online.hand && guard < 20) {
            guard += 1;
            snapshot = await h.hostGet(cookie, gameId);
            if (snapshot.online.hand.current_seat_id === hostSeat) {
                const legal = snapshot.online.hand.legal_actions;
                await h.hostCommand(cookie, gameId, 'act', { action: legal.can_check ? 'check' : 'call' });
            } else {
                h.tick(2000);
            }
        }
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand, null);
        assert.equal(snapshot.seats.find(seat => seat.id === botSeat.id).status, 'empty');
        // 电脑离开后只剩一人：等待玩家
        h.tick(6000);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.waiting_reason, 'need_players');
        // 电脑的战绩仍留在本桌统计里
        assert.equal(snapshot.stats.some(item => item.is_bot && item.hands_played === 1), true);
    } finally {
        await h.close();
    }
});

test('guest seating can be restricted to logged-in users; offline tables reject online commands', async () => {
    const h = await startHarness();
    try {
        const alice = await h.login('alice');
        const bobCookie = await h.login('bob');
        const created = await h.createGame(alice, { seatCount: 3, guestCanSit: false, actionTimeoutSeconds: 15 });
        assert.equal(created.status, 201);
        const gameId = created.data.id;
        const invite = created.data.inviteToken;
        let snapshot = await h.hostGet(alice, gameId);
        assert.equal(snapshot.game.guest_can_sit, false);
        assert.equal(snapshot.game.action_timeout_seconds, 15);

        const guest = (await h.joinGuest(invite, '路人')).data.participantToken;
        const denied = await h.publicCommand(invite, guest, 'sit_down', { seatIndex: 1 });
        assert.equal(denied.status, 403);
        assert.match(denied.data.error, /仅允许登录用户坐下/);

        const bobJoin = await h.joinGuest(invite, 'Bob', bobCookie);
        assert.equal(bobJoin.status, 201);
        const bob = bobJoin.data.participantToken;
        assert.equal((await h.publicCommand(invite, bob, 'sit_down', { seatIndex: 1 })).status, 200);
        // 同一登录用户再次加入：换发令牌，仍是同一参与者
        const again = await h.joinGuest(invite, 'Bob', bobCookie);
        assert.equal(again.data.participantId, bobJoin.data.participantId);
        assert.equal(again.data.mode, 'player');

        // 创建者可以重新开放游客坐下
        assert.equal((await h.hostCommand(alice, gameId, 'update_online_settings', { guestCanSit: true })).status, 200);
        assert.equal((await h.publicCommand(invite, guest, 'sit_down', { seatIndex: 2 })).status, 200);
        assert.equal((await h.hostCommand(alice, gameId, 'update_online_settings', { actionTimeoutSeconds: 45 })).status, 400);
        assert.equal((await h.publicCommand(invite, guest, 'update_online_settings', { guestCanSit: false })).status, 403);

        // 15 秒行动时限
        h.setDeck(null);
        snapshot = (await h.hostCommand(alice, gameId, 'start_game')).data.snapshot;
        assert.equal(snapshot.online.hand.action_deadline_ms, h.clock.now + 15_000);

        // 线下牌桌：默认模式，不接受线上命令
        const offline = await h.request('/texas-holdem/games', {
            method: 'POST', cookie: alice,
            body: { name: '线下桌', seatCount: 2, initialStack: 1000, smallBlind: 10, bigBlind: 20 },
        });
        const offlineSnapshot = await h.hostGet(alice, offline.data.id);
        assert.equal(offlineSnapshot.game.play_mode, 'offline');
        assert.equal(offlineSnapshot.online, null);
        assert.equal((await h.hostCommand(alice, offline.data.id, 'add_bot', { level: 'easy' })).status, 409);
        assert.equal((await h.hostCommand(alice, offline.data.id, 'act', { action: 'check' })).status, 409);
        assert.equal((await h.request('/texas-holdem/games', {
            method: 'POST', cookie: alice,
            body: { name: '坏桌', seatCount: 2, initialStack: 1000, smallBlind: 10, bigBlind: 20, playMode: 'casino' },
        })).status, 400);
    } finally {
        await h.close();
    }
});

test('online rebuy is self-service between hands and busted players sit out until they rebuy', async () => {
    const h = await startHarness();
    try {
        const cookie = await h.login('alice');
        const created = await h.createGame(cookie, { seatCount: 2 });
        const gameId = created.data.id;
        const invite = created.data.inviteToken;
        const bob = (await h.joinGuest(invite, 'Bob')).data.participantToken;
        await h.publicCommand(invite, bob, 'sit_down', { seatIndex: 1 });
        // Bob AA 对创建者 72：全下后 Bob 赢走全部
        h.setDeck(stackDeck([['As', 'Ah'], ['7c', '2d']], ['Kd', '9s', '4h', '3c', '8d']));
        await h.hostCommand(cookie, gameId, 'start_game');
        assert.equal((await h.publicCommand(invite, bob, 'rebuy')).status, 409); // 手中不能补码
        assert.equal((await h.hostCommand(cookie, gameId, 'act', { action: 'all_in' })).status, 200);
        const called = await h.publicCommand(invite, bob, 'act', { action: 'call' });
        assert.equal(called.status, 200);
        let snapshot = called.data.snapshot;
        const last = snapshot.online.last_hand;
        assert.equal(last.early_reveal, true);
        // 全下提前亮牌：观众也能看到双方底牌
        const spectatorView = await h.publicGet(invite);
        assert.equal(spectatorView.online.last_hand.players.every(player => Array.isArray(player.hole)), true);

        snapshot = await h.hostGet(cookie, gameId);
        const host = mySeat(snapshot);
        assert.equal(host.current_stack, 0);
        assert.equal(host.status, 'left');
        assert.equal((await h.hostCommand(cookie, gameId, 'rejoin')).status, 409);
        assert.equal((await h.publicCommand(invite, bob, 'rebuy')).status, 409); // 筹码不少于初始筹码
        const rebought = await h.hostCommand(cookie, gameId, 'rebuy');
        assert.equal(rebought.status, 200);
        assert.equal(mySeat(rebought.data.snapshot).current_stack, 1000);
        assert.equal(mySeat(rebought.data.snapshot).total_buy_in, 2000);
        assert.equal(mySeat(rebought.data.snapshot).status, 'seated');
        h.tick(5000);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand.hand_number, 2);
        const aliceStats = snapshot.stats.find(item => item.name === 'Alice');
        assert.equal(aliceStats.total_buy_in, 2000);
    } finally {
        await h.close();
    }
});

test('sitting out mid-hand: the away seat is auto-played in the same request and never gets a betting prompt', async () => {
    const h = await startHarness();
    try {
        const cookie = await h.login('alice');
        const created = await h.createGame(cookie, { seatCount: 4 });
        const gameId = created.data.id;
        const invite = created.data.inviteToken;
        const carol = (await h.joinGuest(invite, 'Carol')).data.participantToken;
        assert.equal((await h.hostCommand(cookie, gameId, 'add_bot', { level: 'easy' })).status, 200);
        assert.equal((await h.publicCommand(invite, carol, 'sit_down', { seatIndex: 2 })).status, 200);
        let snapshot = (await h.hostCommand(cookie, gameId, 'start_game')).data.snapshot;
        const hostSeat = snapshot.actor_seat_id;
        const botSeat = snapshot.seats.find(seat => seat.is_bot).id;
        const carolSeat = snapshot.seats.find(seat => seat.seat_index === 2).id;
        // 三人桌：按钮（创建者）先行动，然后小盲电脑，然后大盲 Carol
        assert.equal(snapshot.online.hand.current_seat_id, hostSeat);
        assert.equal((await h.hostCommand(cookie, gameId, 'act', { action: 'call' })).status, 200);
        assert.equal((await h.hostGet(cookie, gameId)).online.hand.current_seat_id, botSeat);

        const left = await h.publicCommand(invite, carol, 'leave');
        assert.equal(left.status, 200);
        assert.equal(left.data.snapshot.seats.find(seat => seat.id === carolSeat).leave_requested, 1);

        // 真实时间在一次请求内部也在走：电脑行动后轮到暂离的 Carol，必须在同一次推进里代为行动
        h.clock.step = 1;
        h.tick(1000);
        snapshot = await h.publicGet(invite, carol);
        const hand = snapshot.online.hand || snapshot.online.last_hand;
        assert.notEqual(snapshot.online.hand?.current_seat_id, carolSeat);
        const carolActions = hand.actions.filter(action => action.seat_id === carolSeat && !['small_blind', 'big_blind'].includes(action.type));
        assert.equal(carolActions.length > 0, true);
        assert.equal(carolActions.every(action => action.auto === 'away'), true);
        if (snapshot.online.hand) assert.equal(snapshot.online.hand.legal_actions, null);

        // 取消暂离：恢复正常行动
        if (snapshot.online.hand) {
            const cancelled = await h.publicCommand(invite, carol, 'cancel_leave');
            assert.equal(cancelled.status, 200);
            assert.equal(cancelled.data.snapshot.seats.find(seat => seat.id === carolSeat).leave_requested, 0);
        }
    } finally {
        await h.close();
    }
});
