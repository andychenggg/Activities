const test = require('node:test');
const assert = require('node:assert/strict');
const {
    allocateProportionally,
    bookSummary,
    positionSnapshot,
} = require('../stock-position-cost');

function position(overrides = {}) {
    return {
        id: 1,
        book_id: 1,
        name: '核心仓',
        fixed_quantity: '100',
        opening_quantity: '0',
        opening_total_buy: '0',
        opening_total_sell: '0',
        opening_profit_rate_basis: '0',
        status: 'active',
        created_at: '2026-08-20T00:00:00.000Z',
        updated_at: '2026-08-20T00:00:00.000Z',
        ...overrides,
    };
}

function trade(sequenceNo, side, price) {
    return { id: sequenceNo, position_id: 1, sequence_no: sequenceNo, side, price, traded_at: `2026-08-${20 + sequenceNo}T00:00:00.000Z`, entry_source: 'manual' };
}

test('diluted cost follows fixed-quantity buy and sell cycles', () => {
    const initial = positionSnapshot(position(), [trade(1, 'buy', '10')]);
    assert.equal(initial.state, 'held');
    assert.equal(initial.net_cost, '1000');
    assert.equal(initial.diluted_cost, '10');
    assert.equal(initial.profit_rate_basis, '1000');

    const sold = positionSnapshot(position(), [trade(1, 'buy', '10'), trade(2, 'sell', '12')]);
    assert.equal(sold.state, 'not_bought');
    assert.equal(sold.current_quantity, '0');
    assert.equal(sold.net_cost, '-200');
    assert.equal(sold.diluted_cost, null);

    const boughtBack = positionSnapshot(position(), [
        trade(1, 'buy', '10'), trade(2, 'sell', '12'), trade(3, 'buy', '11'),
    ]);
    assert.equal(boughtBack.state, 'held');
    assert.equal(boughtBack.net_cost, '900');
    assert.equal(boughtBack.diluted_cost, '9');
    assert.equal(boughtBack.profit_rate_basis, '1000');
});

test('negative diluted cost and closing return use the first buy amount', () => {
    const negative = positionSnapshot(position(), [
        trade(1, 'buy', '10'), trade(2, 'sell', '25'), trade(3, 'buy', '5'),
    ]);
    assert.equal(negative.net_cost, '-1000');
    assert.equal(negative.diluted_cost, '-10');

    const closed = positionSnapshot(position({ status: 'closed' }), [trade(1, 'buy', '10'), trade(2, 'sell', '12')]);
    assert.equal(closed.state, 'closed');
    assert.equal(closed.closed_profit, '200');
    assert.equal(closed.closed_profit_rate, '20');
});

test('split allocations and aggregate summaries conserve cost and basis', () => {
    assert.deepEqual(allocateProportionally('900', ['30', '70'], '100'), ['270', '630']);
    assert.deepEqual(allocateProportionally('1000', ['33.333333', '66.666667'], '100'), ['333.33333', '666.66667']);

    const first = positionSnapshot(position({
        id: 2, fixed_quantity: '30', opening_quantity: '30', opening_total_buy: '300',
        opening_total_sell: '30', opening_profit_rate_basis: '300',
    }));
    const second = positionSnapshot(position({
        id: 3, fixed_quantity: '70', opening_quantity: '70', opening_total_buy: '700',
        opening_total_sell: '70', opening_profit_rate_basis: '700',
    }));
    const closed = positionSnapshot(position({ id: 4, status: 'closed' }), [trade(1, 'buy', '10'), trade(2, 'sell', '11')]);
    const summary = bookSummary([first, second, closed]);
    assert.equal(summary.total_quantity, '100');
    assert.equal(summary.active_net_cost, '900');
    assert.equal(summary.diluted_cost, '9');
    assert.equal(summary.closed_profit, '100');
});
