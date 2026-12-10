const STREETS = ['preflop', 'flop', 'turn', 'river'];

function integer(value, label) {
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < 0) {
        throw new Error(`${label} 必须为非负整数`);
    }
    return number;
}

function getActivePlayers(players) {
    return players
        .filter(player => (player.status ?? player.seat_status) === 'seated')
        .sort((a, b) => Number(a.seat_index) - Number(b.seat_index));
}

function getBlindAssignments(players, buttonSeat) {
    const active = getActivePlayers(players);
    if (active.length < 2) return { button: null, smallBlind: null, bigBlind: null };

    const buttonIndex = active.findIndex(player => Number(player.seat_index) === Number(buttonSeat));
    const normalizedIndex = buttonIndex >= 0 ? buttonIndex : 0;
    const smallBlindIndex = active.length === 2 ? normalizedIndex : (normalizedIndex + 1) % active.length;
    const bigBlindIndex = (smallBlindIndex + 1) % active.length;
    return {
        button: active[normalizedIndex],
        smallBlind: active[smallBlindIndex],
        bigBlind: active[bigBlindIndex],
    };
}

function getPositionAssignments(players, buttonSeat) {
    const active = getActivePlayers(players);
    if (active.length < 2) {
        return { button: null, smallBlind: null, bigBlind: null, underTheGun: null };
    }

    const blinds = getBlindAssignments(active, buttonSeat);
    const bigBlindIndex = active.findIndex(player => player === blinds.bigBlind);
    const underTheGun = active[(bigBlindIndex + 1) % active.length];
    return {
        button: blinds.button,
        smallBlind: blinds.smallBlind,
        bigBlind: blinds.bigBlind,
        underTheGun,
    };
}

// 按钮顺时针移到下一个在座玩家。原按钮玩家已离座（站起、被踢、输光、暂离）时也从他的座位往后数，
// 不能退回座位号最小的人，否则会有人被跳过按钮和盲注
function getNextButtonSeat(players, currentButtonSeat) {
    const active = getActivePlayers(players);
    if (active.length < 2) return currentButtonSeat;
    return (active.find(player => Number(player.seat_index) > Number(currentButtonSeat)) || active[0]).seat_index;
}

// 开新一手时确定按钮：预定的按钮座位没人了，就顺延到它顺时针方向的下一个在座玩家
function resolveButtonSeat(players, intendedButtonSeat) {
    const active = [...players].sort((a, b) => Number(a.seat_index) - Number(b.seat_index));
    if (active.length === 0) return intendedButtonSeat;
    return Number((active.find(player => Number(player.seat_index) >= Number(intendedButtonSeat)) || active[0]).seat_index);
}

function buildPots(players) {
    const normalized = players.map(player => ({
        player_id: Number(player.player_id ?? player.id),
        total_contribution: integer(player.total_contribution ?? player.contributed_amount ?? 0, '投入金额'),
        folded: Boolean(player.folded),
    }));
    const levels = [...new Set(normalized.map(player => player.total_contribution).filter(value => value > 0))]
        .sort((a, b) => a - b);
    const pots = [];
    let previous = 0;
    levels.forEach(level => {
        const contributors = normalized.filter(player => player.total_contribution >= level);
        const eligible = contributors.filter(player => !player.folded);
        const amount = (level - previous) * contributors.length;
        const eligibleIds = eligible.map(player => player.player_id);
        const last = pots[pots.length - 1];
        // 弃牌玩家投入少只会产生资格相同的分层，合并成同一个池；只有资格不同（有人全下）才拆边池
        if (amount > 0 && last && last.eligible_player_ids.join(',') === eligibleIds.join(',')) {
            last.level_to = level;
            last.amount += amount;
        } else if (amount > 0) {
            pots.push({
                pot_index: pots.length,
                level_from: previous,
                level_to: level,
                amount,
                contributor_ids: contributors.map(player => player.player_id),
                eligible_player_ids: eligibleIds,
            });
        }
        previous = level;
    });
    return pots;
}

function addFlowEdge(graph, from, to, capacity) {
    const forward = { to, capacity, flow: 0, reverse: null };
    const backward = { to: from, capacity: 0, flow: 0, reverse: forward };
    forward.reverse = backward;
    graph[from].push(forward);
    graph[to].push(backward);
    return forward;
}

function maxFlow(graph, source, sink) {
    let total = 0;
    while (true) {
        const parent = Array(graph.length).fill(null);
        const queue = [source];
        parent[source] = { edge: null, node: -1 };
        for (let head = 0; head < queue.length && !parent[sink]; head += 1) {
            const node = queue[head];
            graph[node].forEach(edge => {
                if (!parent[edge.to] && edge.capacity - edge.flow > 0) {
                    parent[edge.to] = { edge, node };
                    queue.push(edge.to);
                }
            });
        }
        if (!parent[sink]) break;
        let amount = Number.MAX_SAFE_INTEGER;
        for (let node = sink; node !== source; node = parent[node].node) {
            const edge = parent[node].edge;
            amount = Math.min(amount, edge.capacity - edge.flow);
        }
        for (let node = sink; node !== source; node = parent[node].node) {
            const edge = parent[node].edge;
            edge.flow += amount;
            edge.reverse.flow -= amount;
        }
        total += amount;
    }
    return total;
}

function validateTakeTotals(players, pots, takeTotals) {
    const totals = new Map();
    for (const item of takeTotals || []) {
        const playerId = Number(item.player_id ?? item.playerId);
        const amount = integer(item.amount, 'Take 金额');
        if (totals.has(playerId)) return { valid: false, error: 'Take 中不能重复填写玩家' };
        totals.set(playerId, amount);
    }

    const playerMap = new Map(players.map(player => [Number(player.player_id ?? player.id), player]));
    for (const player of players) {
        const playerId = Number(player.player_id ?? player.id);
        const amount = totals.get(playerId) ?? 0;
        if (player.folded && amount !== 0) return { valid: false, error: '弃牌玩家不能拿取底池' };
    }
    for (const [playerId] of totals) {
        if (!playerMap.has(playerId)) return { valid: false, error: 'Take 玩家记录不匹配' };
    }

    const potTotal = pots.reduce((sum, pot) => sum + pot.amount, 0);
    const takeTotal = [...totals.values()].reduce((sum, amount) => sum + amount, 0);
    if (takeTotal !== potTotal) return { valid: false, error: `Take 总额必须等于底池总额 ${potTotal}` };

    const potCount = pots.length;
    const playerIds = [...playerMap.keys()];
    const playerIndex = new Map(playerIds.map((id, index) => [id, index]));
    const source = 0;
    const potStart = 1;
    const playerStart = potStart + potCount;
    const sink = playerStart + playerIds.length;
    const graph = Array.from({ length: sink + 1 }, () => []);
    const allocationEdges = [];
    pots.forEach((pot, potIndex) => {
        addFlowEdge(graph, source, potStart + potIndex, pot.amount);
        pot.eligible_player_ids.forEach(playerId => {
            const index = playerIndex.get(Number(playerId));
            if (index !== undefined) {
                const edge = addFlowEdge(graph, potStart + potIndex, playerStart + index, pot.amount);
                allocationEdges.push({ pot, playerId: Number(playerId), edge });
            }
        });
    });
    playerIds.forEach(playerId => addFlowEdge(graph, playerStart + playerIndex.get(playerId), sink, totals.get(playerId) || 0));

    if (maxFlow(graph, source, sink) !== potTotal) {
        return { valid: false, error: 'Take 金额无法按主池和边池资格分配' };
    }

    return {
        valid: true,
        total: potTotal,
        allocations: allocationEdges
            .filter(item => item.edge.flow > 0)
            .map(item => ({ pot_index: item.pot.pot_index, player_id: item.playerId, amount: item.edge.flow })),
    };
}

function computeNetResults(players, loans) {
    const result = new Map(players.map(player => [Number(player.id ?? player.player_id), {
        player_id: Number(player.id ?? player.player_id),
        name: player.name,
        final_stack: Number(player.final_stack ?? player.current_stack ?? 0),
        total_buy_in: Number(player.total_buy_in ?? 0),
        borrowed: 0,
        lent: 0,
        net_result: 0,
    }]));
    (loans || []).forEach(loan => {
        const borrower = result.get(Number(loan.borrower_id));
        const lender = result.get(Number(loan.lender_id));
        const amount = integer(loan.amount, '借贷金额');
        if (borrower) borrower.borrowed += amount;
        if (lender) lender.lent += amount;
    });
    result.forEach(item => {
        item.net_result = item.final_stack - item.total_buy_in - item.borrowed + item.lent;
    });
    return [...result.values()];
}

function allLivePlayersAllIn(players) {
    const live = players.filter(player => !player.folded && player.status !== 'left' && player.status !== 'waiting');
    return live.length > 0 && live.every(player => Number(player.current_stack) === 0);
}

module.exports = {
    STREETS,
    allLivePlayersAllIn,
    buildPots,
    computeNetResults,
    getBlindAssignments,
    getPositionAssignments,
    getNextButtonSeat,
    resolveButtonSeat,
    validateTakeTotals,
};
