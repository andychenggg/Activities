const test = require('node:test');
const assert = require('node:assert/strict');
const {
    allLivePlayersAllIn,
    buildPots,
    computeNetResults,
    getBlindAssignments,
    getPositionAssignments,
    getNextButtonSeat,
    resolveButtonSeat,
    validateTakeTotals,
} = require('../texas-holdem');

test('calculates blinds and rotates button, including heads-up', () => {
    const players = [
        { id: 1, seat_index: 0, status: 'seated' },
        { id: 2, seat_index: 1, status: 'seated' },
        { id: 3, seat_index: 2, status: 'seated' },
    ];
    const blinds = getBlindAssignments(players, 0);
    assert.equal(blinds.button.id, 1);
    assert.equal(blinds.smallBlind.id, 2);
    assert.equal(blinds.bigBlind.id, 3);
    assert.equal(getNextButtonSeat(players, 0), 1);
    assert.equal(getNextButtonSeat(players, 2), 0);
    // 原按钮玩家已离座：从他的座位顺时针往后数，不跳回最小座位号
    const afterLeave = [
        { id: 1, seat_index: 0, status: 'seated' },
        { id: 2, seat_index: 1, status: 'seated' },
        { id: 3, seat_index: 2, status: 'left' },
        { id: 4, seat_index: 3, status: 'seated' },
    ];
    assert.equal(getNextButtonSeat(afterLeave, 2), 3);
    assert.equal(getNextButtonSeat(afterLeave, 3), 0);
    // 开新一手时预定按钮座位没人：顺延到下一个在座玩家
    const seatedOnly = afterLeave.filter(player => player.status === 'seated');
    assert.equal(resolveButtonSeat(seatedOnly, 2), 3);
    assert.equal(resolveButtonSeat(seatedOnly, 1), 1);
    assert.equal(resolveButtonSeat(seatedOnly, 5), 0);

    const headsUp = getBlindAssignments(players.slice(0, 2), 0);
    assert.equal(headsUp.smallBlind.id, 1);
    assert.equal(headsUp.bigBlind.id, 2);

    const positions = getPositionAssignments(players, 0);
    assert.equal(positions.button.id, 1);
    assert.equal(positions.smallBlind.id, 2);
    assert.equal(positions.bigBlind.id, 3);
    assert.equal(positions.underTheGun.id, 1);

    const headsUpPositions = getPositionAssignments(players.slice(0, 2), 0);
    assert.equal(headsUpPositions.button.id, 1);
    assert.equal(headsUpPositions.smallBlind.id, 1);
    assert.equal(headsUpPositions.bigBlind.id, 2);
    assert.equal(headsUpPositions.underTheGun.id, 1);
});

test('builds main and side pots while excluding folded players from eligibility', () => {
    const pots = buildPots([
        { id: 1, total_contribution: 50, folded: true },
        { id: 2, total_contribution: 100, folded: false },
        { id: 3, total_contribution: 150, folded: false },
        { id: 4, total_contribution: 150, folded: false },
    ]);
    // 50 和 100 两层资格相同（2、3、4），合并为主池；只有玩家 2 全下 100 后才出现边池
    assert.deepEqual(pots.map(pot => pot.amount), [350, 100]);
    assert.deepEqual(pots.map(pot => pot.eligible_player_ids), [[2, 3, 4], [3, 4]]);
    assert.deepEqual(pots.map(pot => pot.pot_index), [0, 1]);
});

test('folded players contributing less than callers do not create side pots', () => {
    // 小盲 10 弃牌、大盲 60 后弃牌、两人各 160 打到摊牌：只有一个主池
    const pots = buildPots([
        { id: 1, total_contribution: 160, folded: false },
        { id: 2, total_contribution: 10, folded: true },
        { id: 3, total_contribution: 60, folded: true },
        { id: 4, total_contribution: 160, folded: false },
    ]);
    assert.deepEqual(pots.map(pot => ({ amount: pot.amount, eligible: pot.eligible_player_ids })), [{ amount: 390, eligible: [1, 4] }]);
});

test('validates total Take amounts against pool eligibility and returns pool allocations', () => {
    const players = [
        { id: 1, total_contribution: 50, folded: true },
        { id: 2, total_contribution: 100, folded: false },
        { id: 3, total_contribution: 150, folded: false },
    ];
    const pots = buildPots(players);
    const valid = validateTakeTotals(players, pots, [
        { playerId: 2, amount: 150 },
        { playerId: 3, amount: 150 },
    ]);
    assert.equal(valid.valid, true);
    assert.equal(valid.allocations.reduce((sum, item) => sum + item.amount, 0), 300);

    const invalid = validateTakeTotals(players, pots, [
        { playerId: 1, amount: 1 },
        { playerId: 2, amount: 149 },
        { playerId: 3, amount: 150 },
    ]);
    assert.equal(invalid.valid, false);
});

test('computes loan-adjusted net results and detects all-in players', () => {
    const result = computeNetResults([
        { id: 1, name: 'A', final_stack: 20, total_buy_in: 100, current_stack: 0 },
        { id: 2, name: 'B', final_stack: 180, total_buy_in: 100, current_stack: 180 },
    ], [{ borrower_id: 1, lender_id: 2, amount: 50 }]);
    assert.deepEqual(result.map(item => item.net_result), [-130, 130]);
    assert.equal(allLivePlayersAllIn([
        { folded: false, status: 'seated', current_stack: 0 },
        { folded: false, status: 'seated', current_stack: 0 },
    ]), true);
});
