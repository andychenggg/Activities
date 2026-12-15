// 掼蛋全量测试问题 19 项 + 复审 3 项回归测试（先红后绿 TDD）
// 覆盖：严重-1/2/3/7、一般-1/2/3/4、优化-1/2/3/4/5、补充-1/2/3/4/6、复审-1/2/3（补充-5 见 big-two-winning-line-acceptance.test.js）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { initializeFreshDatabase } = require('../migrations');
const cards = require('../guandan-cards');
const rules = require('../guandan-rules');
const engine = require('../guandan-online');
const bot = require('../guandan-bot');
const { createOnlineService } = require('../guandan-online-routes');

const SUIT = { d: 0, c: 1, h: 2, s: 3 };
const RANK = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
function c(text) {
    const second = text.endsWith('*');
    const body = second ? text.slice(0, -1) : text;
    const deck = second ? 1 : 0;
    if (body === 'SJ') return deck * 54 + 52;
    if (body === 'BJ') return deck * 54 + 53;
    return cards.cardId(RANK[body.slice(1)], SUIT[body[0]], deck);
}
const hand = (text) => text.split(/\s+/).filter(Boolean).map(c);
const hands = (...list) => list.map(hand);
const sorted = (list) => list.slice().sort((a, b) => a - b);

const CLIENT_FILE = path.join(__dirname, '../../client/src/utils/guandanCards.js');
const loadClient = () => import(pathToFileURL(CLIENT_FILE).href);
const skipClient = fs.existsSync(CLIENT_FILE) ? false : '只挂载了 server 目录，找不到前端 guandanCards.js';

function tempDb(prefix) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    const dbPath = path.join(tempDir, 'guandan.db');
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    db.transaction(() => initializeFreshDatabase(db))();
    return { tempDir, dbPath, db };
}

function cookieFrom(response) {
    return response.headers.get('set-cookie')?.split(';')[0] || '';
}

function makeRng(seed) {
    let a = seed >>> 0;
    return (max) => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        const f = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        return max !== undefined ? Math.floor(f * max) : f;
    };
}

/* ============================================================================
 * 1. 严重-1：还贡候选排除红桃级牌和打 2-10 时的级牌（前后端、引擎、兜底与三档 AI）
 * ========================================================================== */

test('严重-1：returnCandidates(hand, level) 排除红桃逢人配与打 2-10 级牌，极端牌型分级兜底不强迫交逢人配或刚收级牌', async () => {
    // 场景 A：常规手牌含红桃级牌 h5 与非红桃级牌 s5（打 5）
    assert.deepEqual(
        sorted(rules.returnCandidates(hand('h5 s5 d6 c10 sQ BJ'), 5)),
        sorted(hand('d6 c10')),
        '打 5 时正常还贡应排除红桃逢人配 h5 和非红桃级牌 s5',
    );
    // 场景 B：除红桃逢人配外全是 J/Q/K/A，绝不强迫交出红桃逢人配
    assert.deepEqual(
        sorted(rules.returnCandidates(hand('h5 sJ dQ cK sA'), 5)),
        sorted(hand('sJ dQ cK sA')),
        '全手无 2-10 非级牌时兜底优先 J/Q/K/A，不得强迫还红桃逢人配',
    );
    // 场景 C：收到非红桃级牌 s5 贡牌且其余全是 J/Q/K/A/大王，绝不强迫原路退还 s5
    assert.deepEqual(
        sorted(rules.returnCandidates(hand('s5 sJ dQ cK sA BJ'), 5)),
        sorted(hand('sJ dQ cK sA')),
        '兜底优先非级牌非王，不强迫退还刚收到的级牌贡牌',
    );
    // 场景 D：只有级牌与王时，优先非红桃级牌，仍不交红桃逢人配
    assert.deepEqual(
        sorted(rules.returnCandidates(hand('h5 s5 BJ SJ'), 5)),
        sorted(hand('s5')),
        '仅剩级牌与王时兜底非红桃级牌',
    );
    // 场景 E：仅剩红桃逢人配与王时，允许还红桃逢人配
    assert.deepEqual(
        sorted(rules.returnCandidates(hand('h5 BJ SJ'), 5)),
        sorted(hand('h5')),
    );
    // 场景 F：全王兜底全手
    assert.deepEqual(
        sorted(rules.returnCandidates(hand('BJ SJ'), 5)),
        sorted(hand('BJ SJ')),
    );

    // 引擎校验与兜底 + 三档电脑均不交出红桃逢人配或级牌
    const stA = engine.createHandState({
        level: 5,
        prevFinishOrder: [0, 1, 2, 3],
        hands: hands('h5 s5 d6 sQ', 's7', 's8', 'sA s3'),
    });
    engine.applyAction(stA, 3, { action: 'tribute', card: c('sA') });
    assert.throws(() => engine.applyAction(stA, 0, { action: 'return', card: c('h5') }), /还贡/);
    assert.throws(() => engine.applyAction(stA, 0, { action: 'return', card: c('s5') }), /还贡/);
    assert.equal(engine.fallbackAction(stA, 0).card, c('d6'));

    const stB = engine.createHandState({
        level: 5,
        prevFinishOrder: [0, 1, 2, 3],
        hands: hands('h5 sJ dQ cK sA', 's7', 's8', 'sA* s3'),
    });
    engine.applyAction(stB, 3, { action: 'tribute', card: c('sA*') });
    assert.notEqual(engine.fallbackAction(stB, 0).card, c('h5'), '兜底不应交出红桃逢人配');
    const viewB = engine.buildSeatView(stB, 0);
    for (const diff of bot.LEVELS) {
        const dec = bot.decide(viewB, diff);
        assert.notEqual(dec.card, c('h5'), `${diff} 电脑不应交出红桃逢人配`);
    }

    if (!skipClient) {
        const client = await loadClient();
        for (const [sample, lv] of [
            [hand('h5 s5 d6 c10 sQ BJ'), 5],
            [hand('h5 sJ dQ cK sA'), 5],
            [hand('s5 sJ dQ cK sA BJ'), 5],
            [hand('h5 s5 BJ SJ'), 5],
            [hand('h5 BJ SJ'), 5],
            [hand('BJ SJ'), 5],
        ]) {
            assert.deepEqual(
                sorted(client.returnCandidates(sample, lv)),
                sorted(rules.returnCandidates(sample, lv)),
                '前端 returnCandidates(hand, level) 必须与服务端完全一致',
            );
        }
    }
});

/* ============================================================================
 * 2. 严重-2 + 优化-5（服务端）：set_auto 幂等不刷新倒计时，开托管清倒计时，非布尔 400
 * ========================================================================== */

test('严重-2：未托管反复 set_auto { on: false } 不刷新倒计时，非布尔 on 返回 400', () => {
    const { tempDir, db } = tempDb('scorehub-gd-auto-');
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    process.env.GUANDAN_BOT_DELAY_MS = '5000';
    process.env.GUANDAN_RESULT_DELAY_MS = '8000';
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, { turnSeconds: 15 });
        let now = 5_000_000;
        let snap = service.buildResponse(id, host, now);
        for (const seatIndex of [1, 2, 3]) {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        }
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);
        for (let step = 0; step < 30; step += 1) {
            snap = service.buildResponse(id, host, now);
            if (snap.table.hand.acting_seats.includes(0)) break;
            now += 5500;
        }
        assert.ok(snap.table.hand.acting_seats.includes(0), '应轮到真人座位 0');
        const originalDeadline = snap.hand.deadline_ms;
        const originalStarted = snap.hand.turn_started_ms;
        assert.ok(originalDeadline > now);

        for (const bad of ['false', 0, 1, null, undefined, [], {}]) {
            assert.throws(
                () => service.executeCommand(id, host, { command: 'set_auto', on: bad }, now + 1000),
                err => err.status === 400,
                `set_auto on=${JSON.stringify(bad)} 应返回 400`,
            );
        }

        // 已临近超时（过了 12 秒），未托管时反复发 set_auto { on: false } 绝不延长倒计时
        now += 12_000;
        service.executeCommand(id, host, { command: 'set_auto', on: false }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.hand.deadline_ms, originalDeadline, '未托管时 set_auto { on: false } 不得刷新 deadline_ms');
        assert.equal(snap.hand.turn_started_ms, originalStarted, '未托管时 set_auto { on: false } 不得刷新 turn_started_ms');

        // 真正从托管切回手动（true -> false，且尚在 botDelayMs 内未代打）才重置思考倒计时：
        // 推进到下一次轮到已托管的座位 0，在其回合刚启动 500ms（< botDelayMs 5000ms）时取消托管
        service.executeCommand(id, host, { command: 'set_auto', on: true }, now);
        // 立刻触发一次 tick 让托管代打出完这一手
        snap = service.buildResponse(id, host, now);
        // 推进直到再次轮到座位 0（此时座位 0 仍处于 auto_play = true）
        for (let step = 0; step < 30; step += 1) {
            if (snap.table.hand.acting_seats.includes(0)) break;
            now += 5500;
            snap = service.buildResponse(id, host, now);
        }
        assert.ok(snap.table.hand.acting_seats.includes(0), '应再次轮到托管中的座位 0');
        assert.equal(snap.players[0].auto_play, true);
        now += 500; // < botDelayMs 5000ms，尚未代打
        service.executeCommand(id, host, { command: 'set_auto', on: false }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.players[0].auto_play, false);
        assert.equal(snap.hand.deadline_ms, now + 15_000, '从托管切回手动应重新计时 15 秒');
    } finally {
        delete process.env.GUANDAN_BOT_DELAY_MS;
        delete process.env.GUANDAN_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('优化-5(托管倒计时)：开启托管 set_auto { on: true } 清除当前 turn_deadline_ms', () => {
    const { tempDir, db } = tempDb('scorehub-gd-auto-clear-');
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    process.env.GUANDAN_BOT_DELAY_MS = '5000';
    process.env.GUANDAN_RESULT_DELAY_MS = '8000';
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, { turnSeconds: 15 });
        let now = 5_100_000;
        let snap = service.buildResponse(id, host, now);
        for (const seatIndex of [1, 2, 3]) {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        }
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);
        for (let step = 0; step < 30; step += 1) {
            snap = service.buildResponse(id, host, now);
            if (snap.table.hand.acting_seats.includes(0)) break;
            now += 5500;
        }
        assert.ok(snap.hand.deadline_ms > now);
        now += 500; // < botDelayMs 5000ms
        service.executeCommand(id, host, { command: 'set_auto', on: true }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.players[0].auto_play, true);
        assert.equal(snap.hand.deadline_ms, null, '开启托管后应清除 turn_deadline_ms');
    } finally {
        delete process.env.GUANDAN_BOT_DELAY_MS;
        delete process.env.GUANDAN_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

/* ============================================================================
 * 3. 严重-3：中途 end_game 同步更新 state_json，区分已出完与未出完，且不覆写已 finished 把
 * ========================================================================== */

test('严重-3：中途 end_game 同步更新 state_json 为 abandoned、acting_seats 为空、seats 精确区分已出完与剩 N 张', () => {
    const { tempDir, db } = tempDb('scorehub-gd-end-');
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    process.env.GUANDAN_BOT_DELAY_MS = '0';
    process.env.GUANDAN_RESULT_DELAY_MS = '60000';
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, {});
        let now = 6_000_000;
        let snap = service.buildResponse(id, host, now);
        for (const seatIndex of [1, 2, 3]) {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        }
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);

        // 注入一个 0 号已出完（头游）、其余三家未出完的进行中状态
        const handRow = db.prepare(`SELECT id, state_json FROM guandan_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(id);
        const state = engine.createHandState({ level: 2, leaderSeat: 0, hands: hands('s3', 's4 s5 s6', 's7 s8', 's9 s10 sJ sQ') });
        engine.applyAction(state, 0, { action: 'play', cards: hand('s3') }); // 0 出完头游，轮到 1
        db.prepare(`UPDATE guandan_online_hands SET phase = ?, current_seat = ?, state_json = ? WHERE id = ?`)
            .run(state.phase, state.currentSeat, JSON.stringify(state), handRow.id);

        // 暂停或直接中途 end_game（先把 1-3 号设成非托管不让 tick 跑完）
        db.prepare(`UPDATE guandan_players SET is_bot = 0 WHERE game_id = ?`).run(id);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.table.hand.phase, 'playing');

        service.executeCommand(id, host, { command: 'end_game', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id, host, now);

        assert.equal(snap.game.status, 'completed');
        assert.equal(snap.game.winner_team, null);
        assert.equal(snap.hand.abandoned, true);
        assert.equal(snap.hand.deadline_ms, null);
        assert.equal(snap.hand.next_hand_at_ms, null);
        assert.equal(snap.table.hand.phase, 'abandoned', 'state_json 与 table.hand.phase 必须同步为 abandoned');
        assert.equal(snap.table.hand.current_seat, null);
        assert.deepEqual(snap.table.hand.acting_seats, []);
        assert.deepEqual(snap.hints, []);
        assert.equal(snap.records.length, 0, '中途废弃把不写入 records');

        // 校验 seats 区分已出完与中途未出完，且不泄露 remaining_cards
        const s0 = snap.table.seats.find(s => s.seat_index === 0);
        const s1 = snap.table.seats.find(s => s.seat_index === 1);
        const s2 = snap.table.seats.find(s => s.seat_index === 2);
        const s3 = snap.table.seats.find(s => s.seat_index === 3);
        assert.deepEqual({ card_count: s0.card_count, finished: s0.finished, finish_rank: s0.finish_rank, remaining_cards: s0.remaining_cards },
            { card_count: 0, finished: true, finish_rank: 1, remaining_cards: undefined });
        assert.deepEqual({ card_count: s1.card_count, finished: s1.finished, finish_rank: s1.finish_rank, remaining_cards: s1.remaining_cards },
            { card_count: 3, finished: false, finish_rank: null, remaining_cards: undefined });
        assert.deepEqual({ card_count: s2.card_count, finished: s2.finished, finish_rank: s2.finish_rank, remaining_cards: s2.remaining_cards },
            { card_count: 2, finished: false, finish_rank: null, remaining_cards: undefined });
        assert.deepEqual({ card_count: s3.card_count, finished: s3.finished, finish_rank: s3.finish_rank, remaining_cards: s3.remaining_cards },
            { card_count: 4, finished: false, finish_rank: null, remaining_cards: undefined });

        // 边界：已 finished 的把等待开下一把期间调用 end_game，不应覆写为 abandoned
        const { id: id2 } = service.createGame({ userId: 1, nickname: '房主' }, {});
        snap = service.buildResponse(id2, host, now);
        for (const seatIndex of [1, 2, 3]) {
            service.executeCommand(id2, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id2, host, now);
        }
        service.executeCommand(id2, host, { command: 'start', expectedRevision: snap.game.revision }, now);
        service.executeCommand(id2, host, { command: 'set_auto', on: true }, now);
        for (let step = 0; step < 500; step += 1) {
            snap = service.buildResponse(id2, host, now);
            if (snap.table.hand.phase === 'finished') break;
            now += 10;
        }
        assert.equal(snap.table.hand.phase, 'finished');
        assert.equal(snap.records.length, 1);
        service.executeCommand(id2, host, { command: 'end_game', expectedRevision: snap.game.revision }, now);
        snap = service.buildResponse(id2, host, now);
        assert.equal(snap.game.status, 'completed');
        assert.equal(snap.hand.abandoned, false, '已打完的把不应被覆写为 abandoned');
        assert.equal(snap.table.hand.phase, 'finished');
        assert.equal(snap.hand.next_hand_at_ms, null);
    } finally {
        delete process.env.GUANDAN_BOT_DELAY_MS;
        delete process.env.GUANDAN_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

/* ============================================================================
 * 4. 严重-7：generatePlays 凑三带二带对优先级（前后端同步）
 * ========================================================================== */

test('严重-7：generatePlays 三带二副牌严格按 孤对 -> 拆三条 -> 级牌对/对王 -> 炸弹 排序且前后端同构', async () => {
    // 1. 有干净孤对 99 时绝不拆 4 炸 3333、不拆三条 444、不拆级牌 22
    const h1 = hand('s3 d3 c3 h3 s4 d4 c4 s2 d2 s8 d8 c8 s9 d9 s5');
    const plays1 = cards.generatePlays(h1, 2, null);
    const fh8 = plays1.find(p => p.combo.key === 'full_house:8');
    assert.ok(fh8, '应生成 full_house:8');
    const kickers1 = fh8.cards.filter(id => cards.cardRank(id) !== 8);
    assert.ok(kickers1.every(id => cards.cardRank(id) === 9), `应优先带孤对 99，实际带了 ${kickers1.map(cards.cardLabel).join(' ')}`);

    // 2. 无孤对、有三条 666 和级牌对 22 和 4 炸 3333：应拆非级牌三条 666，不拆级牌 22 或炸弹 3333
    const h2 = hand('s3 d3 c3 h3 s2 d2 s6 d6 c6 s8 d8 c8');
    const fh8_2 = cards.generatePlays(h2, 2, null).find(p => p.combo.key === 'full_house:8');
    const kickers2 = fh8_2.cards.filter(id => cards.cardRank(id) !== 8);
    assert.ok(kickers2.every(id => cards.cardRank(id) === 6), `无孤对时应拆非级牌三条 666，实际带了 ${kickers2.map(cards.cardLabel).join(' ')}`);

    // 3. 无非级牌孤对/三条，有 2 张级牌 22、3 张级牌 555（打5时）、对王与 4 炸 3333：级牌对(2张) -> 级牌三条(3张) -> 对小王 -> 对大王 -> 炸弹
    const h3 = hand('s3 d3 c3 h3 s5 d5 SJ SJ* s8 d8 c8'); // 打 5，s5 d5 为 2 张级牌
    const fh8_3 = cards.generatePlays(h3, 5, null).find(p => p.combo.key === 'full_house:8');
    assert.ok(fh8_3.cards.filter(id => cards.cardRank(id) !== 8).every(id => cards.cardRank(id) === 5), '级牌孤对优先于对小王与炸弹');

    const h4 = hand('s3 d3 c3 h3 SJ SJ* BJ BJ* s8 d8 c8');
    const fh8_4 = cards.generatePlays(h4, 5, null).find(p => p.combo.key === 'full_house:8');
    assert.ok(fh8_4.cards.filter(id => cards.cardRank(id) !== 8).every(id => cards.cardRank(id) === cards.RANK_SMALL_JOKER), '对小王优先于对大王与炸弹');

    // 4. 实在只有炸弹（5 炸 3 与 4 炸 4）：按炸弹张数升序兜底拆 4 炸 4，不拆 5 炸 3
    const h5 = hand('s3 d3 c3 h3 s3* s4 d4 c4 h4 s8 d8 c8');
    const fh8_5 = cards.generatePlays(h5, 2, null).find(p => p.combo.key === 'full_house:8');
    assert.ok(fh8_5.cards.filter(id => cards.cardRank(id) !== 8).every(id => cards.cardRank(id) === 4), '兜底拆炸弹时应先拆 4 炸 4 再拆 5 炸 3');

    // 5. 含红桃逢人配 + 干净孤对：既不拆炸弹也不浪费逢人配
    const h6 = hand('h5 s3 d3 c3 h3 s8 d8 c8 s9 d9 s4');
    const fh8_6 = cards.generatePlays(h6, 5, null).find(p => p.combo.key === 'full_house:8');
    assert.ok(!fh8_6.cards.includes(c('h5')), '有干净孤对时不浪费逢人配');
    assert.ok(fh8_6.cards.filter(id => cards.cardRank(id) !== 8).every(id => cards.cardRank(id) === 9));

    if (!skipClient) {
        const client = await loadClient();
        for (const [sample, lv] of [[h1, 2], [h2, 2], [h3, 5], [h4, 5], [h5, 2], [h6, 5]]) {
            const sPlays = cards.generatePlays(sample, lv, null);
            const cPlays = client.generatePlays(sample, lv, null);
            assert.deepEqual(cPlays, sPlays, '前后端 generatePlays 三带二选对必须完全一致');
        }
    }
});

/* ============================================================================
 * 5. 一般-1：困难电脑队友出完后不误甩大牌、不拆 5 炸、不白丢唯一大王，且镜像胜率 > 50%
 * ========================================================================== */

test('一般-1：hard 队友已出完(0张)时不误甩大王，队友剩1张时送小单助攻，跟牌不拆 5 张级牌炸弹', () => {
    // 场景 A：队友(座位 3)已出完（partnerCards === 0），座位 1 剩 8 张含大王，不应盲目甩唯一控制牌大王
    const stA = engine.createHandState({
        level: 2,
        leaderSeat: 3,
        hands: hands('s6 s7 s8 s9 s10', 'BJ s2 sQ dQ sJ sJ* c9 d9', 'sK sA s4 s5 s6*', 's3'),
    });
    engine.applyAction(stA, 3, { action: 'play', cards: hand('s3') }); // 3 出完
    engine.applyAction(stA, 0, { action: 'pass' });
    engine.applyAction(stA, 1, { action: 'pass' });
    engine.applyAction(stA, 2, { action: 'pass' }); // 1 接风首出
    assert.equal(stA.currentSeat, 1);
    const decA = bot.decide(engine.buildSeatView(stA, 1), 'hard');
    assert.notDeepEqual(decA.cards, hand('BJ'), `队友已出完且手牌还多，hard 不应盲目首出唯一大王: ${decA.reason}`);

    // 场景 B：队友剩 1 张报单、对手均多张，hard 应送小单助攻而非甩大王卡死队友
    const stB = engine.createHandState({
        level: 2,
        leaderSeat: 0,
        hands: hands('BJ d3 s9 d10 cJ', 's6 s7 s8 sQ', 'sK', 's4 s5 s10 dQ'),
    });
    const decB = bot.decide(engine.buildSeatView(stB, 0), 'hard');
    assert.equal(decB.action, 'play');
    assert.deepEqual(decB.cards, hand('d3'), `队友剩 1 张时 hard 应送小单 ♦3 助攻，实际出了 ${decB.cards.map(cards.cardLabel)} (${decB.reason})`);

    // 场景 C1：原 Suite 3C 牌例，hard 绝不拆 5 张级牌炸弹成普通三条 3（triple:15）
    const stC1 = engine.createHandState({
        level: 3,
        leaderSeat: 1,
        hands: hands('sK sQ sJ s10 s9 s8', 's2 d2 c2 s4 s5 s7 s8* s9* s10*', 'BJ h3 h3* c3 c3* d3 d10 d9 s6 h6 d6', 'sA dA cA sQ*'),
    });
    engine.applyAction(stC1, 1, { action: 'play', cards: hand('s2 d2 c2') });
    const decC1 = bot.decide(engine.buildSeatView(stC1, 2), 'hard');
    assert.equal(decC1.action, 'play');
    assert.notEqual(decC1.chosenKey, 'triple:15', `hard 绝不应拆 5 张级牌炸弹打三条 3，实际 ${decC1.chosenKey} (${decC1.reason})`);

    // 场景 C2：无同花顺收尾干扰时，持 5 张级牌 3 炸弹 + 普通三条 6，hard 直接跟出三条 6 保留 5 炸
    const stC2 = engine.createHandState({
        level: 3,
        leaderSeat: 1,
        hands: hands('sK sQ sJ s10 s9 s8', 's2 d2 c2 s4 s5 s7 s8* s9* s10*', 'BJ h3 h3* c3 c3* d3 s10* c9 s6 h6 d6', 'sA dA cA sQ*'),
    });
    engine.applyAction(stC2, 1, { action: 'play', cards: hand('s2 d2 c2') });
    const decC2 = bot.decide(engine.buildSeatView(stC2, 2), 'hard');
    assert.equal(decC2.action, 'play');
    assert.equal(decC2.chosenKey, 'triple:6', `有普通三条 6 可压且无更好炸弹收尾时，hard 应保留 5 张级牌炸弹，实际 ${decC2.chosenKey} (${decC2.reason})`);
});

/* ============================================================================
 * 6. 一般-2：首出含逢人配时不把同花顺降级成顺子、不把 5 炸降级成三带二
 * ========================================================================== */

test('一般-2：首出含逢人配的同花顺/5 炸绝不降级成普通顺子/三带二打出', () => {
    const stSF = engine.createHandState({
        level: 5,
        leaderSeat: 0,
        hands: hands('h5 d3 d4 d6 d7 s8', 'sK sQ sJ s10', 'sA dA', 's9 d9 c9'),
    });
    const viewSF = engine.buildSeatView(stSF, 0);
    for (const diff of bot.LEVELS) {
        const dec = bot.decide(viewSF, diff);
        assert.equal(dec.action, 'play');
        assert.notEqual(dec.chosenKey, 'straight:7', `${diff} 绝不能把同花顺降级成顺子打出`);
        if (diff !== 'easy') {
            assert.equal(dec.chosenKey, 'straight_flush:7', `${diff} 两手收尾应直接以同花顺打出，实际 ${dec.chosenKey}`);
        }
    }

    // 3 张 8 + 2 张红桃逢人配 + 1 张单牌：绝不能把 5 炸 8 降级成 full_house:8
    const st5B = engine.createHandState({
        level: 5,
        leaderSeat: 0,
        hands: hands('s8 d8 c8 h5 h5* s3', 'sK sQ sJ s10', 'sA dA', 's9 d9 c9'),
    });
    const view5B = engine.buildSeatView(st5B, 0);
    for (const diff of bot.LEVELS) {
        const dec = bot.decide(view5B, diff);
        assert.notEqual(dec.chosenKey, 'full_house:8', `${diff} 绝不能把 5 炸 8 降级成三带二 8`);
    }
});

/* ============================================================================
 * 7. 一般-3 + 19. 补充-6：所有命令与建局参数严格类型校验 + 牌局名称超 20 字文案
 * ========================================================================== */

test('补充-6：新建牌局名称超过 20 字报牌局名称错误（不含昵称），20 字合法，非字符串 400，游客昵称超长仍报昵称错误', () => {
    const { tempDir, db } = tempDb('scorehub-gd-name-');
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    const service = createOnlineService(db);
    try {
        assert.throws(
            () => service.createGame({ userId: 1, nickname: '房主' }, { name: '一二三四五六七八九十一二三四五六七八九十一' }),
            err => err.status === 400 && !err.message.includes('昵称') && /牌局|房间/.test(err.message),
            '牌局名称超 20 字应报牌局名称错误而非昵称',
        );
        const ok20 = service.createGame({ userId: 1, nickname: '房主' }, { name: '一二三四五六七八九十一二三四五六七八九十' });
        assert.ok(ok20.id > 0, '恰好 20 字的牌局名称应合法');
        for (const badName of [123, true, [], {}, null]) {
            assert.throws(
                () => service.createGame({ userId: 1, nickname: '房主' }, { name: badName }),
                err => err.status === 400,
                `name=${JSON.stringify(badName)} 应返回 400`,
            );
        }
        assert.throws(
            () => service.join(service.getGame(ok20.id), { user: null, seatIndex: 1, name: '一二三四五六七八九十一二三四五六七八九十一' }),
            err => err.status === 400 && err.message.includes('昵称'),
            '游客昵称超 20 字应保留昵称报错文案',
        );
    } finally {
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('一般-3：所有命令与建局数值/布尔/字符串参数严格类型校验（拒绝 true/false/null/[]/{}/数字字符串）', () => {
    const { tempDir, db } = tempDb('scorehub-gd-types-');
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    process.env.GUANDAN_BOT_DELAY_MS = '0';
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        // 建局 turnSeconds 严格整数
        for (const badTs of ['30', true, false, null, [], {}]) {
            assert.throws(
                () => service.createGame({ userId: 1, nickname: '房主' }, { turnSeconds: badTs }),
                err => err.status === 400,
                `createGame turnSeconds=${JSON.stringify(badTs)} 应返回 400`,
            );
        }

        const { id } = service.createGame({ userId: 1, nickname: '房主' }, {});
        const rev = service.buildResponse(id, host).game.revision;
        assert.equal(rev, 1);

        // join seatIndex 严格整数
        for (const badSeat of [true, false, null, '1', '', [], {}]) {
            assert.throws(
                () => service.join(service.getGame(id), { user: null, name: '游客', seatIndex: badSeat }),
                err => err.status === 400,
                `join seatIndex=${JSON.stringify(badSeat)} 应返回 400`,
            );
        }

        // add_bot: seatIndex / expectedRevision / level 严格类型
        assert.throws(
            () => service.executeCommand(id, host, { command: 'add_bot', seatIndex: true, level: 'easy', expectedRevision: true }),
            err => err.status === 400,
            'seatIndex: true 和 expectedRevision: true 必须 400',
        );
        for (const badRev of ['1', true, false, null, [], {}]) {
            assert.throws(
                () => service.executeCommand(id, host, { command: 'add_bot', seatIndex: 1, level: 'easy', expectedRevision: badRev }),
                err => err.status === 400,
                `expectedRevision=${JSON.stringify(badRev)} 应返回 400`,
            );
        }
        for (const badSeat of [true, false, null, '1', '', [], {}]) {
            assert.throws(
                () => service.executeCommand(id, host, { command: 'add_bot', seatIndex: badSeat, level: 'easy', expectedRevision: rev }),
                err => err.status === 400,
                `add_bot seatIndex=${JSON.stringify(badSeat)} 应返回 400`,
            );
        }
        assert.throws(
            () => service.executeCommand(id, host, { command: 'add_bot', seatIndex: 1, level: null, expectedRevision: rev }),
            err => err.status === 400,
        );

        // update_settings turnSeconds 严格整数
        for (const badTs of ['15', true, null, [], {}]) {
            assert.throws(
                () => service.executeCommand(id, host, { command: 'update_settings', turnSeconds: badTs }),
                err => err.status === 400,
                `update_settings turnSeconds=${JSON.stringify(badTs)} 应返回 400`,
            );
        }

        // play cards[] 元素、chosenKey、tribute/return card 严格类型
        const stPlay = engine.createHandState({ level: 2, leaderSeat: 0, hands: hands('d2 c2 s3', 's4', 's5', 's6') });
        for (const badCards of [[null], [false], [true], ['0'], [''], [[]], '0', null]) {
            assert.throws(
                () => engine.applyAction(stPlay, 0, { action: 'play', cards: badCards }),
                err => err.status === 400,
                `play cards=${JSON.stringify(badCards)} 应返回 400`,
            );
        }
        for (const badKey of ['', '   ', 123, true, [], {}]) {
            assert.throws(
                () => engine.applyAction(stPlay, 0, { action: 'play', cards: [0], chosenKey: badKey }),
                err => err.status === 400,
                `play chosenKey=${JSON.stringify(badKey)} 应返回 400`,
            );
        }
        const stTrib = engine.createHandState({ level: 5, prevFinishOrder: [0, 1, 2, 3], hands: hands('d2 sK', 's4', 's5', 'd2* s3') });
        for (const badCard of [false, true, null, '0', '', [], {}]) {
            assert.throws(
                () => engine.applyAction(stTrib, 3, { action: 'tribute', card: badCard }),
                err => err.status === 400,
                `tribute card=${JSON.stringify(badCard)} 应返回 400`,
            );
        }
        const stRet = engine.createHandState({ level: 5, prevFinishOrder: [0, 1, 2, 3], hands: hands('d2 sK', 's4', 's5', 'sA s3') });
        engine.applyAction(stRet, 3, { action: 'tribute', card: c('sA') });
        for (const badCard of [false, true, null, '0', '', [], {}]) {
            assert.throws(
                () => engine.applyAction(stRet, 0, { action: 'return', card: badCard }),
                err => err.status === 400,
                `return card=${JSON.stringify(badCard)} 应返回 400`,
            );
        }
    } finally {
        delete process.env.GUANDAN_BOT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

/* ============================================================================
 * 8. 一般-4：tick 推进 revision 后，带旧 revision 的命令必须返回 409
 * ========================================================================== */

test('一般-4：tick 推进了电脑出牌导致 revision 递增后，带旧 revision 的 play/pass 必须返回 409', () => {
    const { tempDir, db } = tempDb('scorehub-gd-rev-');
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    process.env.GUANDAN_BOT_DELAY_MS = '1000';
    process.env.GUANDAN_RESULT_DELAY_MS = '8000';
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, {});
        let now = 7_000_000;
        let snap = service.buildResponse(id, host, now);
        for (const seatIndex of [1, 2, 3]) {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        }
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);

        // 注入让座位 3（电脑）首出、座位 0（真人）下家持大王的状态
        const handRow = db.prepare(`SELECT id FROM guandan_online_hands WHERE game_id = ? ORDER BY id DESC LIMIT 1`).get(id);
        const state = engine.createHandState({ level: 2, leaderSeat: 3, hands: hands('BJ sK sQ', 's5 s6', 's7 s8', 's3 s9') });
        db.prepare(`UPDATE guandan_online_hands SET phase = 'playing', current_seat = 3, turn_started_ms = ?, turn_deadline_ms = NULL, state_json = ? WHERE id = ?`)
            .run(now, JSON.stringify(state), handRow.id);

        snap = service.buildResponse(id, host, now);
        assert.equal(snap.table.hand.current_seat, 3);
        const staleRevision = snap.game.revision;

        // 过了 2000ms (> botDelayMs 1000ms)，tick 会先让 3 号电脑出牌并把 revision 推高；
        // 座位 0 带着旧 staleRevision 发 play [BJ] 必须返回 409（不能放行！）
        assert.throws(
            () => service.executeCommand(id, host, { command: 'play', cards: hand('BJ'), expectedRevision: staleRevision }, now + 2000),
            err => err.status === 409 && err.details.revision > staleRevision,
            'tick 推进 revision 后，带旧 revision 的 play 必须返回 409',
        );
    } finally {
        delete process.env.GUANDAN_BOT_DELAY_MS;
        delete process.env.GUANDAN_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

/* ============================================================================
 * 9. 优化-1：对手剩 1-2 张且队友牌太小压不住时，normal/hard 压队友阻击
 * ========================================================================== */

test('优化-1：下家对手报单(1张)或报双(2张)且队友领出小牌时，normal/hard 压队友阻击', () => {
    // 场景 A：下家对手 1 仅剩 1 张，队友 2 出小单 s3，我方 0 持大单 BJ/sA/dK
    const st1 = engine.createHandState({
        level: 2,
        leaderSeat: 2,
        hands: hands('BJ sA dK s8 s7', 's9', 's3 s4 s5 s6 s10 sJ sQ', 'd8 c8 sK dQ'),
    });
    engine.applyAction(st1, 2, { action: 'play', cards: hand('s3') });
    engine.applyAction(st1, 3, { action: 'pass' });
    const v1 = engine.buildSeatView(st1, 0);
    for (const diff of ['normal', 'hard']) {
        const dec = bot.decide(v1, diff);
        assert.equal(dec.action, 'play', `下家报单、队友出小单 3 时，${diff} 应压队友顶大牌，实际 pass`);
        assert.ok(dec.cards.length === 1 && cards.orderValue(cards.cardRank(dec.cards[0]), 2) >= 13, `${diff} 应顶大单`);
    }

    // 场景 B：下家对手 1 仅剩 2 张，队友 2 出小对 d3 c3，我方 0 持大对 sA dA
    const st2 = engine.createHandState({
        level: 2,
        leaderSeat: 2,
        hands: hands('sA dA s7 s8 s9', 'sQ dQ', 'd3 c3 s4 s5 s6 s10', 'sK dK sJ dJ'),
    });
    engine.applyAction(st2, 2, { action: 'play', cards: hand('d3 c3') });
    engine.applyAction(st2, 3, { action: 'pass' });
    const v2 = engine.buildSeatView(st2, 0);
    for (const diff of ['normal', 'hard']) {
        const dec = bot.decide(v2, diff);
        assert.equal(dec.action, 'play', `下家剩 2 张、队友出小对 3 时，${diff} 应压队友阻击，实际 pass`);
        assert.deepEqual(sorted(dec.cards), sorted(hand('sA dA')));
    }
});

/* ============================================================================
 * 10. 优化-2：normal/hard 还贡不拆现成同花顺
 * ========================================================================== */

test('优化-2：normal/hard 还贡感知同花顺结构，不拆 ♦2-♦6 同花顺而是还孤单 ♠7', () => {
    const st = engine.createHandState({
        level: 10,
        prevFinishOrder: [0, 1, 2, 3],
        hands: hands('d2 d3 d4 d5 d6 s7 sK sA', 's8', 's9', 'BJ s4'),
    });
    engine.applyAction(st, 3, { action: 'tribute', card: c('BJ') });
    const view = engine.buildSeatView(st, 0);
    for (const diff of ['normal', 'hard']) {
        const dec = bot.decide(view, diff);
        assert.equal(dec.action, 'return');
        assert.equal(dec.card, c('s7'), `${diff} 不应拆 ♦2-♦6 同花顺，应还 ♠7，实际还了 ${cards.cardLabel(dec.card)}`);
    }
});

/* ============================================================================
 * 11. 优化-3 + 契约 #4：二游出完、对手都不出后自动接风，且 wind_pickup 显性字段准确
 * ========================================================================== */

test('优化-3：二游出完、唯一对手 pass 后自动触发接风无需队友多点不出，且 wind_pickup 准确更新与清除', () => {
    const st = engine.createHandState({
        level: 2,
        leaderSeat: 0,
        hands: hands('s3', 's9', 's5 sK', 's4 s6'),
    });
    engine.applyAction(st, 0, { action: 'play', cards: hand('s3') }); // 0 头游
    engine.applyAction(st, 1, { action: 'play', cards: hand('s9') }); // 1 二游
    engine.applyAction(st, 2, { action: 'pass' }); // 唯一在手对手 2 pass → 自动接风给 3！

    assert.equal(st.currentSeat, 3, '应直接轮到二游队友 3');
    assert.equal(st.lead, null, '二游出完且对手全部 pass 后应自动清空 lead 触发接风');
    const view3 = engine.buildSeatView(st, 3);
    assert.deepEqual(view3.hand.wind_pickup, { from_seat: 1, to_seat: 3, seq: st.history.length });

    // 3 可直接首出任意小牌 ♠4，无需先 pass
    engine.applyAction(st, 3, { action: 'play', cards: hand('s4') });
    assert.equal(engine.buildSeatView(st, 3).hand.wind_pickup, null, '出牌后应清除 wind_pickup');

    // 头游接风同样设置 wind_pickup
    const stFirst = engine.createHandState({
        level: 2,
        leaderSeat: 0,
        hands: hands('s3', 's4 d9', 'c5 dK', 's6 cK'),
    });
    engine.applyAction(stFirst, 0, { action: 'play', cards: hand('s3') });
    engine.applyAction(stFirst, 1, { action: 'pass' });
    engine.applyAction(stFirst, 2, { action: 'pass' });
    engine.applyAction(stFirst, 3, { action: 'pass' });
    assert.equal(stFirst.currentSeat, 2);
    assert.equal(stFirst.lead, null);
    assert.deepEqual(engine.buildSeatView(stFirst, 2).hand.wind_pickup, { from_seat: 0, to_seat: 2, seq: stFirst.history.length });
});

/* ============================================================================
 * 12. 优化-4：观众/无权限者带旧 revision 发命令优先返回 403，不返回 409 也不泄露 revision
 * ========================================================================== */

test('优化-4：观战者或非房主带旧 revision 发命令优先返回 403 且不泄露最新 revision', () => {
    const { tempDir, db } = tempDb('scorehub-gd-perm-');
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('spectator', 'x', 'user', '路人')`).run();
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const spectator = { userId: 2 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, {});
        let snap = service.buildResponse(id, host);
        const guest = service.join(service.getGame(id), { user: null, name: '游客', seatIndex: 1 });
        snap = service.buildResponse(id, host);
        const currentRev = snap.game.revision;

        // 观战者带过期 revision 发命令 → 必须 403 且无 details.revision
        for (const cmd of [
            { command: 'pass', expectedRevision: 0 },
            { command: 'play', cards: [0], expectedRevision: 0 },
            { command: 'set_auto', on: true },
            { command: 'add_bot', seatIndex: 2, level: 'normal', expectedRevision: 0 },
            { command: 'end_game', expectedRevision: 0 },
        ]) {
            assert.throws(
                () => service.executeCommand(id, spectator, cmd),
                err => err.status === 403 && err.details.revision === undefined,
                `观战者发 ${cmd.command}(旧 rev=0) 必须返回 403 不泄露 revision`,
            );
        }

        // 跨房无效 participantToken 带旧 revision → 403
        assert.throws(
            () => service.executeCommand(id, { userId: null, participantToken: 'invalid-cross-room-token' }, { command: 'pass', expectedRevision: 0 }),
            err => err.status === 403 && err.details.revision === undefined,
        );

        // 已入座游客带旧 revision 发房主命令 → 403（而非 409）
        assert.throws(
            () => service.executeCommand(id, { userId: null, participantToken: guest.participantToken }, { command: 'end_game', expectedRevision: currentRev - 1 }),
            err => err.status === 403 && err.details.revision === undefined,
        );
    } finally {
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

/* ============================================================================
 * 13. 优化-5（AI 部分）：hard 补齐明大同花顺/明大炸弹判断，并在首出启用
 * ========================================================================== */

test('优化-5(AI)：hard 记牌能识别明大同花顺（皇家同花顺无天王炸/6炸）并在首出与跟牌正确运用', () => {
    // 构造 history：大小王（4 张王）已全出，且各点已出多张使外面不可能有 6 炸
    const st = engine.createHandState({
        level: 2,
        leaderSeat: 0,
        hands: hands('d10 dJ dQ dK dA s3', 's4 d4 c4 h4 s5', 's6 s7', 's8 s9'),
    });
    // 把 4 张王和部分高牌放进历史，确认外面无天王炸且无 6 炸
    st.history.push({ seq: 1, seat_index: 1, action: 'play', cards: hand('SJ SJ* BJ BJ*'), combo: cards.identify(hand('SJ SJ* BJ BJ*'), 2) });
    // 补更多历史牌确保每个点数未见张数 <= 3 且红桃级牌 2 也已全出
    const used = new Set([...st.hands.flat(), ...hand('SJ SJ* BJ BJ*')]);
    const extraPlayed = cards.createDeck().filter(id => !used.has(id));
    st.history.push({ seq: 2, seat_index: 2, action: 'play', cards: extraPlayed, combo: cards.identify([extraPlayed[0]], 2) });

    // 验证 isUnbeatableBomb（通过 computeUnseen 或直接导出/首出行为）
    const view0 = engine.buildSeatView(st, 0);
    const unseen = bot.computeUnseen(view0);
    assert.equal(unseen.hasJokerBomb, false);
    assert.ok(unseen.maxNaturalBomb < 6);
    const sfCombo = cards.identify(hand('d10 dJ dQ dK dA'), 2);
    assert.equal(typeof bot.isUnbeatableBomb, 'function', '应导出 isUnbeatableBomb 便于单测校验');
    assert.equal(bot.isUnbeatableBomb(sfCombo, unseen), true, '外面无天王炸与 6 炸时皇家同花顺应判定为明大炸弹');

    // 首出：持明大皇家同花顺 + 单 3，hard 应直接先打皇家同花顺锁定两手必胜
    const dec = bot.decide(view0, 'hard');
    assert.equal(dec.action, 'play');
    assert.equal(dec.chosenKey, 'straight_flush:14', `持明大皇家同花顺+单3，hard 应直接出同花顺收尾，实际 ${dec.chosenKey}`);
});

/* ============================================================================
 * 14. 补充-1（2026-12-16 规则确认修订）：头游与末游同队（升 1 级）由对方三游向头游进贡
 * ========================================================================== */

test('补充-1（规则确认修订）：头游与末游同队（升 1 级）由对方三游向头游进贡，还贡后对方三游首出；对方三游双大王抗贡则头游首出', () => {
    const empty = [[], [], [], []];
    // [0, 1, 3, 2]：0(甲)头游、1(乙)二游、3(乙)三游、2(甲)末游 → 甲队升 1 级，对方三游 3 向头游 0 进贡
    assert.deepEqual(rules.planTribute([0, 1, 3, 2], empty, 3), { anti: false, payers: [3], receivers: [0] });
    // [1, 0, 2, 3]：1(乙)头游、0(甲)二游、2(甲)三游、3(乙)末游 → 乙队升 1 级，对方三游 2 向头游 1 进贡
    assert.deepEqual(rules.planTribute([1, 0, 2, 3], empty, 2), { anti: false, payers: [2], receivers: [1] });

    // 1. 常规进贡：对方三游 2 进贡最大牌给头游 1 → 头游 1 还贡 → 对方三游 2 首出
    const stNormal = engine.createHandState({
        level: 3,
        prevFinishOrder: [1, 0, 2, 3],
        hands: hands('sA s4', 'd5 s9', 'BJ s6', 's7 s8'),
    });
    assert.equal(stNormal.phase, 'tribute', '头游+末游同队常规应进入 tribute 阶段');
    assert.deepEqual(engine.actingSeats(stNormal), [2], '应由对方三游 2 进贡');
    assert.equal(stNormal.tribute.anti, false);
    assert.deepEqual(stNormal.tribute.payers, [2]);
    assert.deepEqual(stNormal.tribute.receivers, [1]);
    engine.applyAction(stNormal, 2, { action: 'tribute', card: c('BJ') });
    assert.equal(stNormal.phase, 'return');
    assert.deepEqual(engine.actingSeats(stNormal), [1], '应由头游 1 还贡');
    assert.deepEqual(stNormal.tribute.transfers, [{ from: 2, to: 1, card: c('BJ') }]);
    engine.applyAction(stNormal, 1, { action: 'return', card: c('d5') });
    assert.equal(stNormal.phase, 'playing');
    assert.equal(stNormal.currentSeat, 2, '还贡完成后应由进贡方（对方三游 2）首出');

    // 2. 抗贡：对方三游 2 持双大王 → 免贡、anti = true、上把头游 1 首出
    const stAnti = engine.createHandState({
        level: 3,
        prevFinishOrder: [1, 0, 2, 3],
        hands: hands('sA s4', 'd5 s9', 'BJ BJ* s6', 's7 s8'),
    });
    assert.equal(stAnti.phase, 'playing', '对方三游持双大王应抗贡直接进入 playing');
    assert.equal(stAnti.currentSeat, 1, '抗贡应由上把头游 1 首出');
    assert.equal(stAnti.tribute.anti, true);
    assert.deepEqual(stAnti.tribute.payers, [2]);
    assert.deepEqual(stAnti.tribute.receivers, [1]);
    assert.equal(stAnti.tribute.leaderSeat, 1);

    // 3. 非进贡方持双大王或分散持双大王均不抗贡
    for (const [label, sampleHands] of [
        ['末游队友 3 持双大王', hands('sA s4', 'd5 s9', 'sK s6', 'BJ BJ* s8')],
        ['对方二游 0 持双大王', hands('BJ BJ* s4', 'd5 s9', 'sK s6', 's7 s8')],
        ['对方二游 0 与三游 2 各持一大王', hands('BJ s4', 'd5 s9', 'BJ* s6', 's7 s8')],
    ]) {
        const stNoAnti = engine.createHandState({
            level: 3,
            prevFinishOrder: [1, 0, 2, 3],
            hands: sampleHands,
        });
        assert.equal(stNoAnti.tribute.anti, false, `${label}不应抗贡`);
        assert.equal(stNoAnti.phase, 'tribute', `${label}应进入 tribute 阶段`);
        assert.deepEqual(engine.actingSeats(stNoAnti), [2], `${label}仍由对方三游 2 进贡`);
    }
});

/* ============================================================================
 * 15. 补充-2 & 17. 补充-4：公开邀请接口 game_path 方案 A + 畸形 JSON/超大请求体 JSON 错误
 * ========================================================================== */

test('补充-2：公开邀请接口 game_path 区分游客(null)、未入座登录观战者(/games/guandan)与成员(/games/guandan/online/:id)', async () => {
    const { tempDir, dbPath, db: setup } = tempDb('scorehub-gd-gpath-');
    const insertUser = setup.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    insertUser.run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    insertUser.run('bob', bcrypt.hashSync('password123', 4), 'Bob');
    setup.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    delete require.cache[require.resolve('../db')];
    delete require.cache[require.resolve('../app')];
    const app = require('../app');
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
        const login = async (username) => {
            const res = await fetch(`${baseUrl}/login`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ username, password: 'password123' }),
            });
            return cookieFrom(res);
        };
        const alice = await login('alice');
        const bob = await login('bob');

        const createRes = await fetch(`${baseUrl}/guandan/online/games`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: alice },
            body: JSON.stringify({}),
        });
        const { id: gameId, inviteToken } = await createRes.json();

        const guestView = await (await fetch(`${baseUrl}/public/guandan/online/${inviteToken}`)).json();
        assert.equal(guestView.game_path, null);

        const bobSpec = await (await fetch(`${baseUrl}/public/guandan/online/${inviteToken}`, { headers: { cookie: bob } })).json();
        assert.equal(bobSpec.logged_in, true);
        assert.equal(bobSpec.game_path, '/games/guandan');

        const aliceView = await (await fetch(`${baseUrl}/public/guandan/online/${inviteToken}`, { headers: { cookie: alice } })).json();
        assert.equal(aliceView.game_path, `/games/guandan/online/${gameId}`);

        const bobJoinRes = await fetch(`${baseUrl}/public/guandan/online/${inviteToken}/join`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: bob },
            body: JSON.stringify({ seatIndex: 1 }),
        });
        assert.equal(bobJoinRes.status, 201);
        const bobJoin = await bobJoinRes.json();
        assert.equal(bobJoin.snapshot.game_path, `/games/guandan/online/${gameId}`);

        const bobLeaveRes = await fetch(`${baseUrl}/public/guandan/online/${inviteToken}/commands`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: bob },
            body: JSON.stringify({ command: 'leave_seat', expectedRevision: bobJoin.snapshot.game.revision }),
        });
        assert.equal(bobLeaveRes.status, 200);
        const bobLeave = await bobLeaveRes.json();
        assert.equal(bobLeave.snapshot.game_path, '/games/guandan');
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

test('补充-4：畸形 JSON 返回 400 JSON 错误，超大请求体返回 413 JSON 错误', async () => {
    const { tempDir, dbPath, db: setup } = tempDb('scorehub-gd-jsonerr-');
    setup.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('alice', ?, 'user', 'Alice')`).run(bcrypt.hashSync('password123', 4));
    setup.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    delete require.cache[require.resolve('../db')];
    delete require.cache[require.resolve('../app')];
    const app = require('../app');
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
        const loginRes = await fetch(`${baseUrl}/login`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ username: 'alice', password: 'password123' }),
        });
        const alice = cookieFrom(loginRes);

        const badJsonRes = await fetch(`${baseUrl}/guandan/online/games`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: alice },
            body: '{"name": bad',
        });
        assert.equal(badJsonRes.status, 400);
        assert.match(badJsonRes.headers.get('content-type') || '', /application\/json/);
        const badJsonBody = await badJsonRes.json();
        assert.equal(typeof badJsonBody.error, 'string');

        const bigRes = await fetch(`${baseUrl}/guandan/online/games`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: alice },
            body: JSON.stringify({ name: 'a'.repeat(200 * 1024) }),
        });
        assert.equal(bigRes.status, 413);
        assert.match(bigRes.headers.get('content-type') || '', /application\/json/);
        const bigBody = await bigRes.json();
        assert.equal(typeof bigBody.error, 'string');
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

/* ============================================================================
 * 16. 补充-3：update_settings 反复切思考时长不能刷新本回合剩余时间
 * ========================================================================== */

test('补充-3：update_settings 反复在 15/60 秒之间切换不能刷新本回合剩余时间，以 turn_started_ms + 新时长封顶', () => {
    const { tempDir, db } = tempDb('scorehub-gd-turn-cap-');
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES ('host', 'x', 'user', '房主')`).run();
    process.env.GUANDAN_BOT_DELAY_MS = '1000';
    process.env.GUANDAN_RESULT_DELAY_MS = '5000';
    const service = createOnlineService(db);
    try {
        const host = { userId: 1 };
        const { id } = service.createGame({ userId: 1, nickname: '房主' }, { turnSeconds: 15 });
        let now = 8_000_000;
        let snap = service.buildResponse(id, host, now);
        for (const seatIndex of [1, 2, 3]) {
            service.executeCommand(id, host, { command: 'add_bot', seatIndex, level: 'normal', expectedRevision: snap.game.revision }, now);
            snap = service.buildResponse(id, host, now);
        }
        service.executeCommand(id, host, { command: 'start', expectedRevision: snap.game.revision }, now);
        for (let step = 0; step < 30; step += 1) {
            snap = service.buildResponse(id, host, now);
            if (snap.hand.deadline_ms !== null) break;
            now += 1100;
        }
        const turnStart = snap.hand.turn_started_ms;
        const initialDeadline = snap.hand.deadline_ms;
        assert.equal(initialDeadline, turnStart + 15_000);

        // 已消耗 10 秒（仅剩 5 秒），反复 15 -> 60 -> 15 不得续命
        now += 10_000;
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 60 }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.hand.deadline_ms, turnStart + 60_000);

        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 15 }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.hand.deadline_ms, turnStart + 15_000, '切回 15 秒必须以 turn_started_ms + 15s 封顶（剩余 5 秒，而非刷新到 15 秒）');

        // 暂停 40 秒再恢复后修改思考时长，仍按有效已消耗时长正确封顶，不误立即超时
        service.executeCommand(id, host, { command: 'pause' }, now);
        now += 40_000;
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 30 }, now);
        service.executeCommand(id, host, { command: 'resume' }, now);
        snap = service.buildResponse(id, host, now);
        assert.equal(snap.hand.deadline_ms, now + 20_000, '暂停前已用 10 秒，切 30 秒恢复后应剩 20 秒');

        // 切小到已超时的时长时，不倒退刷新续命
        now += 10_000; // 有效已用 20 秒
        service.executeCommand(id, host, { command: 'pause' }, now);
        service.executeCommand(id, host, { command: 'update_settings', turnSeconds: 15 }, now);
        snap = service.buildResponse(id, host, now);
        assert.ok(snap.hand.deadline_ms <= now, '有效已用 20 秒时切到 15 秒，deadline 不应大于当前有效时间');
    } finally {
        delete process.env.GUANDAN_BOT_DELAY_MS;
        delete process.env.GUANDAN_RESULT_DELAY_MS;
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

/* ============================================================================
 * 20. 复审-1：resolvePublicGamePath 按 { userId } 解析，不透传 participantToken
 * ========================================================================== */

test('复审-1：已登录非房主未入座用户携带游客 participantToken 打开公开链接时，game_path 不返回会导致登录端 404 的牌桌路径', async () => {
    const { tempDir, dbPath, db: setup } = tempDb('scorehub-gd-gpath-guest-');
    const insertUser = setup.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`);
    insertUser.run('alice', bcrypt.hashSync('password123', 4), 'Alice');
    insertUser.run('bob', bcrypt.hashSync('password123', 4), 'Bob');
    insertUser.run('carol', bcrypt.hashSync('password123', 4), 'Carol');
    setup.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, 'missing-seed.json');
    process.env.NODE_ENV = 'test';
    delete require.cache[require.resolve('../db')];
    delete require.cache[require.resolve('../app')];
    const app = require('../app');
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
        const login = async (username) => {
            const res = await fetch(`${baseUrl}/login`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ username, password: 'password123' }),
            });
            return cookieFrom(res);
        };
        const alice = await login('alice');
        const bob = await login('bob');
        const carol = await login('carol');

        // 房主 alice 建局（自动占座位 0）
        const createRes = await fetch(`${baseUrl}/guandan/online/games`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: alice },
            body: JSON.stringify({}),
        });
        assert.equal(createRes.status, 201);
        const { id: gameId, inviteToken } = await createRes.json();

        // 1. 纯游客先坐下座位 1，拿到 participantToken
        const guestJoinRes = await fetch(`${baseUrl}/public/guandan/online/${inviteToken}/join`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: '路人游客', seatIndex: 1 }),
        });
        assert.equal(guestJoinRes.status, 201);
        const guestJoin = await guestJoinRes.json();
        const guestToken = guestJoin.participantToken;
        assert.ok(typeof guestToken === 'string' && guestToken.length > 0);
        assert.equal(guestJoin.snapshot.logged_in, false);
        assert.equal(guestJoin.snapshot.game_path, null);
        assert.equal(guestJoin.snapshot.viewer.seat_index, 1);

        // 2. carol 以已登录身份坐下座位 2
        const carolJoinRes = await fetch(`${baseUrl}/public/guandan/online/${inviteToken}/join`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: carol },
            body: JSON.stringify({ seatIndex: 2 }),
        });
        assert.equal(carolJoinRes.status, 201);
        const carolJoin = await carolJoinRes.json();
        assert.equal(carolJoin.snapshot.game_path, `/games/guandan/online/${gameId}`);

        // 3. 同一浏览器切登录为未入座非房主 bob，同时带着本地缓存的游客 participantToken 打开公开链接
        const bobWithGuestTokenRes = await fetch(
            `${baseUrl}/public/guandan/online/${inviteToken}?participantToken=${encodeURIComponent(guestToken)}`,
            { headers: { cookie: bob } },
        );
        assert.equal(bobWithGuestTokenRes.status, 200);
        const bobWithGuestToken = await bobWithGuestTokenRes.json();
        assert.equal(bobWithGuestToken.logged_in, true);
        assert.equal(
            bobWithGuestToken.game_path,
            '/games/guandan',
            '未入座非房主登录用户即使携带游客 participantToken，game_path 也必须返回 /games/guandan 而非登录端会 404 的牌桌路径',
        );

        // 确认登录端牌桌接口对 bob 确实返回 404
        const bobDirectRes = await fetch(`${baseUrl}/guandan/online/games/${gameId}`, { headers: { cookie: bob } });
        assert.equal(bobDirectRes.status, 404);

        // bob 带着游客 participantToken 调用公开 join（复用已有座位分支）时，game_path 同样不得返回 404 路径
        const bobPublicJoinRes = await fetch(`${baseUrl}/public/guandan/online/${inviteToken}/join`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: bob },
            body: JSON.stringify({ seatIndex: 3, participantToken: guestToken }),
        });
        assert.equal(bobPublicJoinRes.status, 201);
        const bobPublicJoin = await bobPublicJoinRes.json();
        assert.equal(bobPublicJoin.snapshot.game_path, '/games/guandan');

        // 4. 回归检查：已登录房主 alice、已登录入座玩家 carol（无论是否携带 guestToken）以及纯游客均不受影响
        const aliceWithToken = await (await fetch(
            `${baseUrl}/public/guandan/online/${inviteToken}?participantToken=${encodeURIComponent(guestToken)}`,
            { headers: { cookie: alice } },
        )).json();
        assert.equal(aliceWithToken.game_path, `/games/guandan/online/${gameId}`);
        assert.equal((await fetch(`${baseUrl}/guandan/online/games/${gameId}`, { headers: { cookie: alice } })).status, 200);

        const carolWithToken = await (await fetch(
            `${baseUrl}/public/guandan/online/${inviteToken}?participantToken=${encodeURIComponent(guestToken)}`,
            { headers: { cookie: carol } },
        )).json();
        assert.equal(carolWithToken.game_path, `/games/guandan/online/${gameId}`);
        assert.equal((await fetch(`${baseUrl}/guandan/online/games/${gameId}`, { headers: { cookie: carol } })).status, 200);

        const pureGuest = await (await fetch(
            `${baseUrl}/public/guandan/online/${inviteToken}?participantToken=${encodeURIComponent(guestToken)}`,
        )).json();
        assert.equal(pureGuest.logged_in, false);
        assert.equal(pureGuest.game_path, null);
        assert.equal(pureGuest.viewer.seat_index, 1);

        // bob 带着游客 participantToken 调用公开 commands 时，game_path 同样返回 /games/guandan
        const bobCmdRes = await fetch(`${baseUrl}/public/guandan/online/${inviteToken}/commands`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: bob },
            body: JSON.stringify({
                command: 'leave_seat',
                participantToken: guestToken,
                expectedRevision: pureGuest.game.revision,
            }),
        });
        assert.equal(bobCmdRes.status, 200);
        const bobCmd = await bobCmdRes.json();
        assert.equal(bobCmd.snapshot.game_path, '/games/guandan');
    } finally {
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
});

/* ============================================================================
 * 21. 复审-2：countCoreBombs 用逢人配凑级牌炸弹后扣减剩余 wilds，杜绝重复计数
 * ========================================================================== */

test('复审-2：countCoreBombs 单张红桃逢人配同时可补级牌炸弹和同花顺时仅计 1 次，不重复计数', () => {
    // 3 张非红桃级牌 5 + 1 张红桃逢人配 h5 + 4 张同花连牌 ♦6♦7♦8♦9：只有 1 张逢人配，最多凑 1 个炸弹
    assert.equal(
        bot.countCoreBombs(hand('s5 d5 c5 h5 d6 d7 d8 d9'), 5),
        1,
        '单张逢人配凑级牌炸弹后必须扣减 wilds，不得在同花顺统计中重复计数',
    );

    // 2 张非红桃级牌 5 + 2 张红桃逢人配 h5 h5* + 4 张同花连牌 ♦6♦7♦8♦9：2 张逢人配全部用于补级牌 4 炸，剩余 0 张
    assert.equal(
        bot.countCoreBombs(hand('s5 d5 h5 h5* d6 d7 d8 d9'), 5),
        1,
        '两张逢人配全部补给 2 张级牌凑 4 炸后剩余 0 张，不得再补同花顺',
    );

    // 3 张非红桃级牌 5 + 2 张红桃逢人配 h5 h5* + 4 张同花连牌 ♦6♦7♦8♦9：1 张补级牌 4 炸、另 1 张补同花顺，真实 2 炸
    assert.equal(
        bot.countCoreBombs(hand('s5 d5 c5 h5 h5* d6 d7 d8 d9'), 5),
        2,
        '两张逢人配 1 张补级牌炸弹、1 张补同花顺应正确计 2 个不重叠炸弹',
    );

    // 4 张非红桃级牌 5（天然 4 炸，耗 0 张逢人配）+ 1 张红桃逢人配 h5 + 4 张同花连牌 ♦6♦7♦8♦9：真实 2 炸
    assert.equal(
        bot.countCoreBombs(hand('s5 s5* d5 c5 h5 d6 d7 d8 d9'), 5),
        2,
        '已有 4 张天然非红桃级牌时不消耗逢人配，逢人配可独立补同花顺共 2 炸',
    );

    // 仅有 1 张逢人配 + 两组 4 张同花连牌（无级牌炸弹）：仅能补 1 个同花顺
    assert.equal(
        bot.countCoreBombs(hand('h5 d6 d7 d8 d9 c6 c7 c8 c9'), 5),
        1,
        '单张逢人配在同花顺分支中也只能使用一次',
    );
});

/* ============================================================================
 * 22. 复审-3：evaluateHandHard / scoreTail 不把大小王对误估为可被逢人配补成 4 炸
 * ========================================================================== */

test('复审-3：evaluateHandHard / scoreTail 排除大小王对被逢人配补 4 炸，自然非王对子仍正常估算', () => {
    // 大王对 + 2 张红桃逢人配：绝不能估算为 4 炸或天王炸
    const bigJokerPair = bot.evaluateHandHard(hand('BJ BJ* h5 h5*'), 5, null);
    assert.equal(bigJokerPair.bombs, 0, '大王对 + 2 张逢人配不能组成炸弹，bombs 必须为 0');

    // 小王对 + 2 张红桃逢人配：同样不能估算为 4 炸
    const smallJokerPair = bot.evaluateHandHard(hand('SJ SJ* h5 h5*'), 5, null);
    assert.equal(smallJokerPair.bombs, 0, '小王对 + 2 张逢人配不能组成炸弹，bombs 必须为 0');

    // 大王对 + 单张小王 + 2 张红桃逢人配：仍不能补成天王炸或 4 炸
    const threeJokers = bot.evaluateHandHard(hand('BJ BJ* SJ h5 h5*'), 5, null);
    assert.equal(threeJokers.bombs, 0, '大小王不能用逢人配补成天王炸或 4 炸');

    // 自然非王对子（普通 88 / KK / 非红桃级牌对 55）+ 2 张红桃逢人配：仍正常估算为 1 个 4 炸
    const pair88 = bot.evaluateHandHard(hand('s8 d8 h5 h5*'), 5, null);
    assert.equal(pair88.bombs, 1, '自然对子 88 + 2 张逢人配应正常估算为 1 个 4 炸');

    const pairKK = bot.evaluateHandHard(hand('sK dK h5 h5*'), 5, null);
    assert.equal(pairKK.bombs, 1, '自然对子 KK + 2 张逢人配应正常估算为 1 个 4 炸');

    const levelPair = bot.evaluateHandHard(hand('s5 d5 h5 h5*'), 5, null);
    assert.equal(levelPair.bombs, 1, '非红桃级牌对 55 + 2 张逢人配应正常估算为 1 个 4 炸');

    // 混合牌型：大王对 + 自然对子 88 + 2 张逢人配 -> 仅把 88 补成 1 个 4 炸，大王对保留为 1 手对子（总计 2 手 1 炸）
    const mixed = bot.evaluateHandHard(hand('BJ BJ* s8 d8 h5 h5*'), 5, null);
    assert.equal(mixed.bombs, 1, '大王对 + 88 + 2 张逢人配应仅估算 1 炸（88 补炸）');
    assert.equal(mixed.turns, 2, '大王对 + 88 + 2 张逢人配应为 2 手（88 补炸 + 大王对）');

    // 真实天王炸（双大王 + 双小王）不受影响
    const realJokerBomb = bot.evaluateHandHard(hand('BJ BJ* SJ SJ*'), 5, null);
    assert.equal(realJokerBomb.bombs, 1, '真实天王炸应正常计为 1 炸');

    // 带真实 unseen 记牌视图时同样不把王对误估为炸弹
    const st = engine.createHandState({
        level: 5,
        leaderSeat: 0,
        hands: hands('BJ BJ* h5 h5*', 's3 s4', 's6 s7', 's8 s9'),
    });
    const unseen = bot.computeUnseen(engine.buildSeatView(st, 0));
    assert.equal(bot.evaluateHandHard(hand('BJ BJ* h5 h5*'), 5, unseen).bombs, 0);
});
