// 线上短牌德州 API：建局校验、前注 + 按钮盲、行动顺序、Triton 比牌、统计口径与视图裁剪
const test = require('node:test');
const assert = require('node:assert/strict');
const { stackDeck, startHarness } = require('./helpers/texas-online-harness');

const SHORT = { gameVariant: 'short_deck', ante: 10, buttonBlind: 20 };
const handPlayer = (view, seatId) => view.players.find(player => player.seat_id === seatId);

test('short deck creation validates online-only, seat count 2-6 and button blind > ante', async () => {
    const h = await startHarness();
    try {
        const cookie = await h.login('alice');
        const offline = await h.createGame(cookie, { ...SHORT, playMode: 'offline' });
        assert.equal(offline.status, 400);
        assert.match(offline.data.error, /短牌只支持线上对局/);
        const tooMany = await h.createGame(cookie, { ...SHORT, seatCount: 7 });
        assert.equal(tooMany.status, 400);
        assert.match(tooMany.data.error, /2-6/);
        const badBlind = await h.createGame(cookie, { ...SHORT, buttonBlind: 10 });
        assert.equal(badBlind.status, 400);
        assert.match(badBlind.data.error, /按钮盲必须大于前注/);
        const unknown = await h.createGame(cookie, { gameVariant: 'omaha' });
        assert.equal(unknown.status, 400);
        // 只填前注：按钮盲默认 2 倍
        const created = await h.createGame(cookie, { gameVariant: 'short_deck', ante: 15, seatCount: 6 });
        assert.equal(created.status, 201);
        const snapshot = await h.hostGet(cookie, created.data.id);
        assert.equal(snapshot.game.game_variant, 'short_deck');
        assert.equal(snapshot.game.small_blind, 15);
        assert.equal(snapshot.game.big_blind, 30);
        const standard = await h.createGame(cookie, {});
        assert.equal((await h.hostGet(cookie, standard.data.id)).game.game_variant, 'holdem');
    } finally {
        await h.close();
    }
});

test('short deck hand: antes, button blind, button acts last, flush beats full house, guests only see their own cards', async () => {
    const h = await startHarness();
    try {
        const cookie = await h.login('alice');
        const created = await h.createGame(cookie, { ...SHORT, seatCount: 3 });
        const gameId = created.data.id;
        const invite = created.data.inviteToken;
        const bob = (await h.joinGuest(invite, 'Bob')).data.participantToken;
        assert.equal((await h.publicCommand(invite, bob, 'sit_down', { seatIndex: 1 })).status, 200);
        let snapshot = await h.hostGet(cookie, gameId);
        const hostSeat = snapshot.actor_seat_id;
        const bobSeat = snapshot.seats.find(seat => seat.seat_index === 1).id;

        // 庄位在创建者（seat 0），发牌从 Bob 开始。Bob：同花；创建者：葫芦
        h.setDeck(stackDeck([['Ah', 'Th'], ['Kd', 'Ks']], ['9h', '7h', '6h', 'Kc', '9c'], 'short_deck'));
        const started = await h.hostCommand(cookie, gameId, 'start_game');
        assert.equal(started.status, 200);
        let hand = started.data.snapshot.online.hand;
        assert.equal(hand.variant, 'short_deck');
        assert.equal(hand.button_blind_seat_id, hostSeat);
        assert.equal(hand.small_blind_seat_id, null);
        assert.equal(handPlayer(hand, hostSeat).bet, 20);
        assert.equal(handPlayer(hand, hostSeat).total, 30);
        assert.equal(handPlayer(hand, bobSeat).total, 10);
        assert.equal(hand.pot_total, 40);
        // 翻牌前庄位左边（Bob）先行动
        assert.equal(hand.current_seat_id, bobSeat);
        assert.deepEqual(hand.actions.map(action => action.type), ['ante', 'ante', 'button_blind']);
        assert.deepEqual(handPlayer(hand, hostSeat).hole, ['Kd', 'Ks']);
        assert.equal(handPlayer(hand, bobSeat).hole, null);
        const guestView = await h.publicGet(invite, bob);
        assert.deepEqual(handPlayer(guestView.online.hand, bobSeat).hole, ['Ah', 'Th']);
        assert.equal(handPlayer(guestView.online.hand, hostSeat).hole, null);
        assert.equal(JSON.stringify(guestView).includes('"deck"'), false);

        assert.equal((await h.publicCommand(invite, bob, 'act', { action: 'call' })).status, 200);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand.current_seat_id, hostSeat);
        assert.equal(snapshot.online.hand.legal_actions.can_check, true);
        assert.equal((await h.hostCommand(cookie, gameId, 'act', { action: 'check' })).status, 200);
        for (let street = 0; street < 3; street += 1) {
            assert.equal((await h.publicCommand(invite, bob, 'act', { action: 'check' })).status, 200);
            const response = await h.hostCommand(cookie, gameId, 'act', { action: 'check' });
            assert.equal(response.status, 200);
            snapshot = response.data.snapshot;
        }
        const last = snapshot.online.last_hand;
        assert.equal(last.result.hands[bobSeat].name, '同花');
        // 底池 = 两人前注 10 + 按钮盲 20 + Bob 跟注 20
        assert.equal(last.result.payouts[bobSeat], 60);
        assert.equal(snapshot.seats.find(seat => seat.id === bobSeat).current_stack, 1030);
        assert.equal(snapshot.seats.find(seat => seat.id === hostSeat).current_stack, 970);
        // 统计：前注与按钮盲计入输赢
        const bobStats = snapshot.stats.find(item => item.name === 'Bob');
        assert.equal(bobStats.net_result, 30);
        assert.equal(snapshot.stats.find(item => item.name === 'Alice').net_result, -30);
    } finally {
        await h.close();
    }
});

test('bots play short deck hands to completion without errors', async () => {
    const h = await startHarness();
    try {
        const cookie = await h.login('alice');
        const created = await h.createGame(cookie, { ...SHORT, seatCount: 6 });
        const gameId = created.data.id;
        for (const level of ['easy', 'normal', 'hard', 'hard']) {
            assert.equal((await h.hostCommand(cookie, gameId, 'add_bot', { level })).status, 200);
        }
        assert.equal((await h.hostCommand(cookie, gameId, 'start_game')).status, 200);
        let completed = 0;
        for (let step = 0; step < 400 && completed < 3; step += 1) {
            const snapshot = await h.hostGet(cookie, gameId);
            const hand = snapshot.online.hand;
            if (hand?.legal_actions) {
                const legal = hand.legal_actions;
                const response = await h.hostCommand(cookie, gameId, 'act', { action: legal.can_check ? 'check' : 'call' });
                assert.equal(response.status, 200, response.text);
            } else if (!hand && snapshot.online.last_hand) {
                assert.equal((await h.hostCommand(cookie, gameId, 'deal_next_hand')).status, 200);
            } else {
                h.tick(3000);
            }
            completed = (await h.hostGet(cookie, gameId)).online.last_hand?.hand_number || 0;
        }
        assert.ok(completed >= 3, `只完成了 ${completed} 手`);
        const snapshot = await h.hostGet(cookie, gameId);
        const chips = snapshot.seats.reduce((sum, seat) => sum + Number(seat.current_stack), 0)
            + (snapshot.online.hand ? snapshot.online.hand.players.reduce((sum, player) => sum + player.total, 0) : 0);
        assert.equal(chips, 5000);
    } finally {
        await h.close();
    }
});

test('a human who busts against bots sees why no hand starts, and a rebuy with no other humans resumes play', async () => {
    const h = await startHarness();
    try {
        const cookie = await h.login('alice');
        const gameId = (await h.createGame(cookie, { ...SHORT, seatCount: 2 })).data.id;
        // 测试钩子把随机数固定成常数，困难档的蒙特卡洛会失真，这里用普通档
        assert.equal((await h.hostCommand(cookie, gameId, 'add_bot', { level: 'normal' })).status, 200);
        // 发牌从庄位（Alice）左手的电脑开始：电脑 AA，Alice 76，公共牌不给 Alice 成顺
        h.setDeck(stackDeck([['As', 'Ah'], ['7c', '6d']], ['Ks', 'Kd', '9h', '8c', 'Jd'], 'short_deck'));
        assert.equal((await h.hostCommand(cookie, gameId, 'start_game')).status, 200);
        let snapshot = await h.hostGet(cookie, gameId);
        const aliceSeat = snapshot.actor_seat_id;
        assert.deepEqual(handPlayer(snapshot.online.hand, aliceSeat).hole, ['7c', '6d']);
        for (let step = 0; step < 60 && snapshot.online.hand; step += 1) {
            const legal = snapshot.online.hand.legal_actions;
            if (legal) assert.equal((await h.hostCommand(cookie, gameId, 'act', { action: legal.can_raise || legal.can_bet ? 'all_in' : 'call' })).status, 200);
            else h.tick(3000);
            snapshot = await h.hostGet(cookie, gameId);
        }
        assert.equal(snapshot.online.hand, null);
        assert.equal(snapshot.seats.find(seat => seat.id === aliceSeat).current_stack, 0);
        // 结果展示时间过后：只剩一台电脑，不发下一手，并给出原因（前端据此提示补码）
        h.tick(20_000);
        snapshot = await h.hostGet(cookie, gameId);
        assert.equal(snapshot.online.hand, null);
        assert.equal(snapshot.online.waiting_reason, 'need_players');
        // 桌上没有其他真人：补码直接入账，再由创建者手动开下一手
        assert.equal((await h.hostCommand(cookie, gameId, 'request_rebuy')).status, 200);
        assert.equal((await h.hostCommand(cookie, gameId, 'deal_next_hand')).status, 200);
        snapshot = await h.hostGet(cookie, gameId);
        assert.ok(snapshot.online.hand, '补码并点下一手后应开始下一手');
        assert.equal(snapshot.online.hand.hand_number, 2);
    } finally {
        await h.close();
    }
});
