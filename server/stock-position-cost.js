const Decimal = require('decimal.js');

Decimal.set({
    precision: 40,
    rounding: Decimal.ROUND_HALF_UP,
    toExpNeg: -30,
    toExpPos: 30,
});

const INPUT_DECIMAL_PATTERN = /^\d+(?:\.\d{1,6})?$/;

function decimalText(value, decimalPlaces = 12) {
    const decimal = new Decimal(value || 0).toDecimalPlaces(decimalPlaces);
    const text = decimal.toFixed(decimalPlaces).replace(/\.?0+$/, '');
    return text === '-0' || text === '' ? '0' : text;
}

function normalizeInputDecimal(value, label, { allowZero = false } = {}) {
    const text = typeof value === 'number' ? String(value) : String(value ?? '').trim();
    if (!INPUT_DECIMAL_PATTERN.test(text)) {
        throw new Error(`${label}必须是最多 6 位小数的数字`);
    }
    const decimal = new Decimal(text);
    if (allowZero ? decimal.isNegative() : !decimal.isPositive()) {
        throw new Error(`${label}必须${allowZero ? '大于或等于' : '大于'} 0`);
    }
    return decimalText(decimal, 6);
}

function positionSnapshot(position, trades = []) {
    const fixedQuantity = new Decimal(position.fixed_quantity);
    let currentQuantity = new Decimal(position.opening_quantity || 0);
    let totalBuy = new Decimal(position.opening_total_buy || 0);
    let totalSell = new Decimal(position.opening_total_sell || 0);
    let profitRateBasis = new Decimal(position.opening_profit_rate_basis || 0);
    let nextSide = currentQuantity.isZero() ? 'buy' : 'sell';

    const orderedTrades = [...trades].sort((first, second) => first.sequence_no - second.sequence_no);
    for (const trade of orderedTrades) {
        if (trade.side !== nextSide) throw new Error('仓位交易顺序无效');
        const amount = fixedQuantity.mul(trade.price);
        if (trade.side === 'buy') {
            currentQuantity = currentQuantity.plus(fixedQuantity);
            totalBuy = totalBuy.plus(amount);
            if (profitRateBasis.isZero()) profitRateBasis = amount;
            nextSide = 'sell';
        } else {
            currentQuantity = currentQuantity.minus(fixedQuantity);
            totalSell = totalSell.plus(amount);
            nextSide = 'buy';
        }
        if (!currentQuantity.eq(0) && !currentQuantity.eq(fixedQuantity)) {
            throw new Error('仓位数量账本不守恒');
        }
    }

    const netCost = totalBuy.minus(totalSell);
    let state;
    if (position.status === 'transformed') state = 'transformed';
    else if (position.status === 'closed') state = 'closed';
    else state = currentQuantity.isZero() ? 'not_bought' : 'held';

    const closedProfit = state === 'closed' ? netCost.negated() : null;
    const closedProfitRate = closedProfit && !profitRateBasis.isZero()
        ? closedProfit.div(profitRateBasis).mul(100)
        : null;

    return {
        id: position.id,
        book_id: position.book_id,
        name: position.name,
        status: position.status,
        state,
        fixed_quantity: decimalText(fixedQuantity, 6),
        current_quantity: decimalText(currentQuantity, 6),
        total_buy: decimalText(totalBuy),
        total_sell: decimalText(totalSell),
        net_cost: decimalText(netCost),
        diluted_cost: currentQuantity.isZero() ? null : decimalText(netCost.div(currentQuantity)),
        profit_rate_basis: decimalText(profitRateBasis),
        closed_profit: closedProfit ? decimalText(closedProfit) : null,
        closed_profit_rate: closedProfitRate ? decimalText(closedProfitRate) : null,
        next_trade_side: state === 'held' || state === 'not_bought' ? nextSide : null,
        created_from_operation_id: position.created_from_operation_id || null,
        closed_at: position.closed_at || null,
        created_at: position.created_at,
        updated_at: position.updated_at,
        trades: orderedTrades.map(trade => ({
            ...trade,
            price: decimalText(trade.price, 6),
            quantity: decimalText(fixedQuantity, 6),
            amount: decimalText(fixedQuantity.mul(trade.price)),
        })),
    };
}

function bookSummary(positionSnapshots) {
    const active = positionSnapshots.filter(position => position.status === 'active');
    const closed = positionSnapshots.filter(position => position.status === 'closed');
    const totalQuantity = active.reduce(
        (total, position) => total.plus(position.current_quantity),
        new Decimal(0),
    );
    const activeNetCost = active.reduce(
        (total, position) => total.plus(position.net_cost),
        new Decimal(0),
    );
    const closedProfit = closed.reduce(
        (total, position) => total.plus(position.closed_profit || 0),
        new Decimal(0),
    );

    return {
        active_position_count: active.length,
        held_position_count: active.filter(position => position.state === 'held').length,
        not_bought_position_count: active.filter(position => position.state === 'not_bought').length,
        closed_position_count: closed.length,
        total_quantity: decimalText(totalQuantity, 6),
        active_net_cost: decimalText(activeNetCost),
        diluted_cost: totalQuantity.isZero() ? null : decimalText(activeNetCost.div(totalQuantity)),
        closed_profit: decimalText(closedProfit),
    };
}

function allocateProportionally(totalValue, quantities, totalQuantity) {
    const total = new Decimal(totalValue || 0);
    const denominator = new Decimal(totalQuantity);
    let allocated = new Decimal(0);

    return quantities.map((quantity, index) => {
        if (index === quantities.length - 1) return decimalText(total.minus(allocated));
        const value = total.mul(quantity).div(denominator).toDecimalPlaces(12);
        allocated = allocated.plus(value);
        return decimalText(value);
    });
}

module.exports = {
    Decimal,
    allocateProportionally,
    bookSummary,
    decimalText,
    normalizeInputDecimal,
    positionSnapshot,
};
