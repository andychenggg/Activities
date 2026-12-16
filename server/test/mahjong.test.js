const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const {
    MahjongError,
    buildSettlement,
    computeTransfers,
    normalizeRoundEvents,
    recomputePlayersFromLedger,
    validateCreateGameInput,
} = require('../mahjong');

test('validateCreateGameInput enforces seatCount, buy-in, unique names, and rejects forbidden fan/cap fields (AC-02, AC-29)', () => {
    const validA = validateCreateGameInput({
        name: '周五麻将',
        recordMode: 'host_only',
        seatCount: 4,
        initialBuyIn: 100,
        playerNames: ['东', '南', '西', '北'],
    });
    assert.equal(validA.seatCount, 4);
    assert.equal(validA.initialBuyIn, 100);
    assert.deepEqual(validA.playerNames, ['东', '南', '西', '北']);

    const validB = validateCreateGameInput({
        recordMode: 'multi_confirm',
        seatCount: 3,
        initialBuyIn: 200,
        allowGuests: false,
    });
    assert.equal(validB.seatCount, 3);
    assert.equal(validB.allowGuests, false);
    assert.ok(validB.name.startsWith('麻将记分'));

    // 非法座位数
    for (const badSeats of [2, 5, 3.5, '4']) {
        assert.throws(
            () => validateCreateGameInput({ seatCount: badSeats, initialBuyIn: 100, playerNames: ['A', 'B', 'C', 'D'] }),
            err => err instanceof MahjongError && err.status === 400 && err.code === 'INVALID_PARAMS',
        );
    }

    // 非法初始带入（0 / 负 / 小数 / 字符串）
    for (const badBuyIn of [0, -100, 12.5, '100', null]) {
        assert.throws(
            () => validateCreateGameInput({ seatCount: 4, initialBuyIn: badBuyIn, playerNames: ['A', 'B', 'C', 'D'] }),
            err => err instanceof MahjongError && err.status === 400 && err.code === 'INVALID_PARAMS',
        );
    }

    // A 模式重名拒绝
    assert.throws(
        () => validateCreateGameInput({ seatCount: 4, initialBuyIn: 100, playerNames: ['小明', '小明', '小刚', '小强'] }),
        err => err instanceof MahjongError && err.status === 400 && err.code === 'INVALID_PARAMS',
    );

    // 禁用字段返回 400 UNKNOWN_FIELD（AC-29）
    for (const field of ['baseScore', 'base_score', 'fanCalcMode', 'fan_calc_mode', 'scoreCap', 'score_cap']) {
        assert.throws(
            () => validateCreateGameInput({
                seatCount: 4,
                initialBuyIn: 100,
                playerNames: ['A', 'B', 'C', 'D'],
                [field]: 1,
            }),
            err => err instanceof MahjongError && err.status === 400 && err.code === 'UNKNOWN_FIELD',
            `Expected UNKNOWN_FIELD for ${field}`,
        );
    }
});

test('normalizeRoundEvents accurately computes all 7 event types and multi-event compound rounds (AC-05, AC-06, AC-23)', () => {
    // 1. 自摸 unit_score（4人）
    const r1 = normalizeRoundEvents([{ type: 'zimo', winner_seat: 0, unit_score: 8, note: '清一色' }], 4);
    assert.deepEqual(r1.deltas, [24, -8, -8, -8]);
    assert.equal(r1.isLiuju, false);

    // 2. 自摸 payer_amounts（血战各家不同）
    const r1b = normalizeRoundEvents([{ type: 'zimo', winner_seat: 1, payer_amounts: { '0': 6, '2': 10 } }], 4);
    assert.deepEqual(r1b.deltas, [-6, 16, -10, 0]);

    // 3. 点炮一炮双响
    const r2 = normalizeRoundEvents([{
        type: 'dianpao',
        loser_seat: 2,
        winners: [{ seat_index: 0, amount: 16 }, { seat_index: 1, amount: 8 }],
    }], 4);
    assert.deepEqual(r2.deltas, [16, 8, -24, 0]);

    // 4. 复合把：暗杠 + 明杠 + 补杠 + 指定付家自摸
    const r3 = normalizeRoundEvents([
        { type: 'an_gang', winner_seat: 1, unit_score: 2 },
        { type: 'ming_gang', winner_seat: 3, payer_seat: 0, amount: 4 },
        { type: 'bu_gang', winner_seat: 2, unit_score: 1 },
        { type: 'zimo', winner_seat: 0, unit_score: 10, payer_seats: [1, 3] },
    ], 4, [13, -5, 1, -9]);
    assert.deepEqual(r3.deltas, [13, -5, 1, -9]);

    // 5. 补杠单家付（点碰者独付）
    const r4 = normalizeRoundEvents([{ type: 'bu_gang', winner_seat: 2, unit_score: 3, payer_seats: [0] }], 4);
    assert.deepEqual(r4.deltas, [-3, 0, 3, 0]);

    // 6. 流局
    const r5 = normalizeRoundEvents([{ type: 'liuju', note: '荒庄' }], 4);
    assert.deepEqual(r5.deltas, [0, 0, 0, 0]);
    assert.equal(r5.isLiuju, true);

    // 7. 自由录入
    const r6 = normalizeRoundEvents([{ type: 'free_transfer', deltas: [120, 0, -120, 0] }], 4);
    assert.deepEqual(r6.deltas, [120, 0, -120, 0]);
    assert.equal(r6.isLiuju, false);

    // 3 人自摸与暗杠
    const r3p = normalizeRoundEvents([
        { type: 'zimo', winner_seat: 0, unit_score: 15 },
        { type: 'an_gang', winner_seat: 2, unit_score: 5 },
    ], 3);
    assert.deepEqual(r3p.deltas, [25, -20, -5]);
});

test('normalizeRoundEvents rejects non-zero-sum, empty/excess events, decimals/negatives, and forbidden fields (AC-07, AC-29)', () => {
    // 非零和
    assert.throws(
        () => normalizeRoundEvents([{ type: 'free_transfer', deltas: [10, -5, 0, 0] }], 4),
        err => err instanceof MahjongError && err.status === 400 && err.code === 'ZERO_SUM_VIOLATION',
    );

    // 空事件或超 20 笔
    assert.throws(
        () => normalizeRoundEvents([], 4),
        err => err instanceof MahjongError && err.status === 400 && err.code === 'EMPTY_ROUND_EVENTS',
    );
    const twentyOne = Array.from({ length: 21 }, () => ({ type: 'liuju' }));
    assert.throws(
        () => normalizeRoundEvents(twentyOne, 4),
        err => err instanceof MahjongError && err.status === 400 && err.code === 'EMPTY_ROUND_EVENTS',
    );

    // 禁用字段 fan / base_score / capped -> 400 UNKNOWN_FIELD
    for (const bad of [
        { type: 'zimo', winner_seat: 0, unit_score: 8, fan: 3 },
        { type: 'zimo', winner_seat: 0, unit_score: 8, base_score: 2 },
        { type: 'zimo', winner_seat: 0, unit_score: 8, capped: true },
        { type: 'dianpao', loser_seat: 1, winners: [{ seat_index: 0, amount: 10, fan: 2 }] },
    ]) {
        assert.throws(
            () => normalizeRoundEvents([bad], 4),
            err => err instanceof MahjongError && err.status === 400 && err.code === 'UNKNOWN_FIELD',
        );
    }

    // 小数、0、负数分数全部 400
    for (const badScore of [0, -8, 2.5, '8']) {
        assert.throws(
            () => normalizeRoundEvents([{ type: 'zimo', winner_seat: 0, unit_score: badScore }], 4),
            err => err instanceof MahjongError && err.status === 400 && err.code === 'INVALID_PARAMS',
        );
        assert.throws(
            () => normalizeRoundEvents([{ type: 'dianpao', loser_seat: 1, winners: [{ seat_index: 0, amount: badScore }] }], 4),
            err => err instanceof MahjongError && err.status === 400 && err.code === 'INVALID_PARAMS',
        );
    }
    assert.throws(
        () => normalizeRoundEvents([{ type: 'free_transfer', deltas: [1.5, -1.5, 0, 0] }], 4),
        err => err instanceof MahjongError && err.status === 400 && err.code === 'INVALID_PARAMS',
    );
    // expectedDeltas 不匹配
    assert.throws(
        () => normalizeRoundEvents([{ type: 'zimo', winner_seat: 0, unit_score: 8 }], 4, [20, -8, -6, -6]),
        err => err instanceof MahjongError && err.status === 400 && err.code === 'INVALID_PARAMS',
    );
});

test('recomputePlayersFromLedger maintains negative balances and strict conservation', () => {
    const players = [
        { id: 1, seat_index: 0, name: '东', initial_buy_in: 100 },
        { id: 2, seat_index: 1, name: '南', initial_buy_in: 100 },
        { id: 3, seat_index: 2, name: '西', initial_buy_in: 100 },
        { id: 4, seat_index: 3, name: '北', initial_buy_in: 100 },
    ];
    const rounds = [
        { id: 1, round_number: 1, deltas: [150, 0, -150, 0] },
        { id: 2, round_number: 2, deltas: [0, 20, -20, 0] },
    ];
    const rebuys = [{ id: 1, seat_index: 2, amount: 100 }];

    const res = recomputePlayersFromLedger(players, rounds, rebuys, 4);
    assert.equal(res.conservation.balanced, true);
    assert.equal(res.conservation.total_buy_in, 500);
    assert.equal(res.conservation.total_chips, 500);
    assert.equal(res.conservation.net_sum, 0);
    assert.deepEqual(res.players.map(p => p.current_chips), [250, 120, 30, 100]);
    assert.deepEqual(res.players.map(p => p.net_profit), [150, 20, -170, 0]);

    // 破坏零和的非法流水必须抛错回滚
    assert.throws(
        () => recomputePlayersFromLedger(players, [{ id: 1, round_number: 1, deltas: [10, -5, 0, 0] }], [], 4),
        /非零和/,
    );
});

const CLIENT_SETTLEMENT_FILE = path.join(__dirname, '../../client/src/utils/accountingSettlement.js');
// 发布预检只把 server 目录挂进容器，没有挂载 client 目录时跳过前端平账交叉比对
const skipClientSettlement = fs.existsSync(CLIENT_SETTLEMENT_FILE)
    ? false
    : '只挂载了 server 目录，找不到前端 accountingSettlement.js';

test('computeTransfers yields optimal minimal transfers and matches accountingSettlement.buildTransferPlan (AC-22)', async (t) => {
    const cases = [
        // 4 人对称配对 [-30, -10, +30, +10] 严格 2 笔
        {
            players: [
                { seat_index: 0, name: '东', initial_buy_in: 100, total_buy_in: 100, current_chips: 70 },
                { seat_index: 1, name: '南', initial_buy_in: 100, total_buy_in: 100, current_chips: 90 },
                { seat_index: 2, name: '西', initial_buy_in: 100, total_buy_in: 100, current_chips: 130 },
                { seat_index: 3, name: '北', initial_buy_in: 100, total_buy_in: 100, current_chips: 110 },
            ],
            expectedTransfers: [
                { from_seat: 0, from: '东', to_seat: 2, to: '西', amount: 30 },
                { from_seat: 1, from: '南', to_seat: 3, to: '北', amount: 10 },
            ],
        },
        // AC-22 A 模式筹码（含补码与负利润）
        {
            players: [
                { seat_index: 0, name: '东家', initial_buy_in: 100, total_buy_in: 100, current_chips: 273 },
                { seat_index: 1, name: '南家', initial_buy_in: 100, total_buy_in: 100, current_chips: 95 },
                { seat_index: 2, name: '西家', initial_buy_in: 100, total_buy_in: 200, current_chips: 49 },
                { seat_index: 3, name: '北家', initial_buy_in: 100, total_buy_in: 100, current_chips: 83 },
            ],
            expectedTransfers: [
                { from_seat: 2, from: '西家', to_seat: 0, to: '东家', amount: 151 },
                { from_seat: 3, from: '北家', to_seat: 0, to: '东家', amount: 17 },
                { from_seat: 1, from: '南家', to_seat: 0, to: '东家', amount: 5 },
            ],
        },
        // 负余额终局
        {
            players: [
                { seat_index: 0, name: '东', initial_buy_in: 100, total_buy_in: 100, current_chips: 250 },
                { seat_index: 1, name: '南', initial_buy_in: 100, total_buy_in: 100, current_chips: -50 },
                { seat_index: 2, name: '西', initial_buy_in: 100, total_buy_in: 100, current_chips: 100 },
            ],
            expectedTransfers: [
                { from_seat: 1, from: '南', to_seat: 0, to: '东', amount: 150 },
            ],
        },
    ];

    await t.test('computeTransfers yields optimal minimal transfers', () => {
        // 验证对称配对恰好 2 笔
        const symTransfers = computeTransfers(cases[0].players);
        assert.equal(symTransfers.length, 2);
        assert.deepEqual(symTransfers, cases[0].expectedTransfers);

        for (const { players, expectedTransfers } of cases) {
            assert.deepEqual(computeTransfers(players), expectedTransfers);
            const settlement = buildSettlement(players);
            assert.deepEqual(settlement.transfers, expectedTransfers);
            assert.ok(settlement.transfers.length <= players.length - 1);
            assert.equal(/yuan|money|currency|rate|price/i.test(JSON.stringify(settlement)), false);
        }
    });

    await t.test('matches accountingSettlement.buildTransferPlan', { skip: skipClientSettlement }, async () => {
        const settlementMod = await import(pathToFileURL(CLIENT_SETTLEMENT_FILE).href);
        for (const { players } of cases) {
            const settlement = buildSettlement(players);
            const expected = settlementMod.buildTransferPlan({
                persons: settlement.players.map(p => ({
                    name: p.name,
                    total_spent: p.current_chips,
                    should_pay: p.total_buy_in,
                })),
            });
            const actual = settlement.transfers.map(item => ({ from: item.from, to: item.to, amount: item.amount }));
            assert.deepEqual(actual, expected);
        }
    });
});
