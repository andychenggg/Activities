// 麻将通用零和筹码记分台：纯领域逻辑、事件校验、账本重算与全局守恒、最少转账平账算法。

const RECORD_MODES = ['host_only', 'multi_confirm'];
const SEAT_COUNTS = [3, 4];
const MAX_SCORE = 1_000_000;
const MAX_EVENTS_PER_ROUND = 20;
const ONLINE_WINDOW_MS = 30_000;

// 主人 2026-12-16 确认：不做番数/底分/封顶辅助计算，传入此类字段一律 400 UNKNOWN_FIELD
const FORBIDDEN_GAME_FIELDS = [
    'baseScore',
    'base_score',
    'fanCalcMode',
    'fan_calc_mode',
    'scoreCap',
    'score_cap',
    'fan',
    'capped',
];

const FORBIDDEN_EVENT_FIELDS = [
    'fan',
    'base_score',
    'baseScore',
    'fan_calc_mode',
    'fanCalcMode',
    'score_cap',
    'scoreCap',
    'capped',
];

class MahjongError extends Error {
    constructor(status, code, message, details = {}) {
        super(message);
        this.name = 'MahjongError';
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

function assertNoForbiddenFields(obj, forbiddenFields) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    for (const key of forbiddenFields) {
        if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined) {
            throw new MahjongError(400, 'UNKNOWN_FIELD', `不支持字段：${key}`, { field: key });
        }
    }
}

function parsePositiveInt(value, label, max = MAX_SCORE) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > max) {
        throw new MahjongError(400, 'INVALID_PARAMS', `${label}必须为 1-${max} 的正整数`);
    }
    return value;
}

function parseSafeInt(value, label, maxAbs = MAX_SCORE) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || Math.abs(value) > maxAbs) {
        throw new MahjongError(400, 'INVALID_PARAMS', `${label}必须为有效整数`);
    }
    return value;
}

function parseSeatIndex(value, seatCount, label = '座位') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= seatCount) {
        throw new MahjongError(400, 'INVALID_PARAMS', `${label}无效`);
    }
    return value;
}

function normalizePlayerName(value, label = '玩家昵称') {
    if (typeof value !== 'string') {
        throw new MahjongError(400, 'INVALID_PARAMS', `${label}不能为空且不能超过 20 个字符`);
    }
    const trimmed = value.trim();
    const len = Array.from(trimmed).length;
    if (!len || len > 20) {
        throw new MahjongError(400, 'INVALID_PARAMS', `${label}不能为空且不能超过 20 个字符`);
    }
    return trimmed;
}

function normalizeGameName(value) {
    if (typeof value !== 'string') {
        throw new MahjongError(400, 'INVALID_PARAMS', '牌局名称无效');
    }
    const trimmed = value.trim();
    const len = Array.from(trimmed).length;
    if (!len || len > 50) {
        throw new MahjongError(400, 'INVALID_PARAMS', '牌局名称不能为空且不能超过 50 个字符');
    }
    return trimmed;
}

function autoGameName(date = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(date).filter(item => item.type !== 'literal').map(item => [item.type, item.value]));
    return `麻将记分 · ${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function normalizeNote(value, maxLength = 100) {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') {
        throw new MahjongError(400, 'INVALID_PARAMS', '备注必须为文本');
    }
    const trimmed = value.trim();
    if (Array.from(trimmed).length > maxLength) {
        throw new MahjongError(400, 'INVALID_PARAMS', `备注不能超过 ${maxLength} 个字符`);
    }
    return trimmed;
}

function normalizeReason(value, { required = true, maxLength = 100, label = '原因' } = {}) {
    if (value === undefined || value === null) {
        if (required) throw new MahjongError(400, 'INVALID_PARAMS', `请填写${label}`);
        return '';
    }
    if (typeof value !== 'string') {
        throw new MahjongError(400, 'INVALID_PARAMS', `${label}必须为文本`);
    }
    const trimmed = value.trim();
    const len = Array.from(trimmed).length;
    if (required && !len) {
        throw new MahjongError(400, 'INVALID_PARAMS', `请填写${label}`);
    }
    if (len > maxLength) {
        throw new MahjongError(400, 'INVALID_PARAMS', `${label}不能超过 ${maxLength} 个字符`);
    }
    return trimmed;
}

function validateCreateGameInput(body = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new MahjongError(400, 'INVALID_PARAMS', '请求体格式错误');
    }
    assertNoForbiddenFields(body, FORBIDDEN_GAME_FIELDS);

    const recordMode = body.recordMode ?? 'host_only';
    if (!RECORD_MODES.includes(recordMode)) {
        throw new MahjongError(400, 'INVALID_PARAMS', '记分模式仅支持 host_only 或 multi_confirm');
    }

    const seatCount = body.seatCount === undefined ? 4 : body.seatCount;
    if (typeof seatCount !== 'number' || !Number.isInteger(seatCount) || !SEAT_COUNTS.includes(seatCount)) {
        throw new MahjongError(400, 'INVALID_PARAMS', '麻将桌人数仅支持 3 人或 4 人');
    }

    const initialBuyIn = parsePositiveInt(body.initialBuyIn, '统一初始带入额', MAX_SCORE);

    const hasName = body.name !== undefined && body.name !== null && (typeof body.name !== 'string' || body.name.trim() !== '');
    const name = hasName ? normalizeGameName(body.name) : autoGameName();

    if (body.allowGuests !== undefined && typeof body.allowGuests !== 'boolean') {
        throw new MahjongError(400, 'INVALID_PARAMS', 'allowGuests 必须为布尔值');
    }
    const allowGuests = body.allowGuests !== false;

    let playerNames = null;
    if (recordMode === 'host_only') {
        if (!Array.isArray(body.playerNames) || body.playerNames.length !== seatCount) {
            throw new MahjongError(400, 'INVALID_PARAMS', `请填写全部 ${seatCount} 位玩家昵称`);
        }
        playerNames = body.playerNames.map((item, idx) => normalizePlayerName(item, `第 ${idx + 1} 位玩家昵称`));
        if (new Set(playerNames).size !== playerNames.length) {
            throw new MahjongError(400, 'INVALID_PARAMS', '同桌玩家昵称不能重复');
        }
    }

    return {
        name,
        recordMode,
        seatCount,
        initialBuyIn,
        allowGuests,
        playerNames,
    };
}

function parsePayerSeats(rawPayers, winnerSeat, seatCount) {
    if (rawPayers === undefined || rawPayers === null) {
        const allOthers = [];
        for (let i = 0; i < seatCount; i += 1) {
            if (i !== winnerSeat) allOthers.push(i);
        }
        return allOthers;
    }
    if (!Array.isArray(rawPayers) || rawPayers.length === 0) {
        throw new MahjongError(400, 'INVALID_PARAMS', '付家座位列表不能为空');
    }
    const seen = new Set();
    const payers = [];
    for (const item of rawPayers) {
        const seat = parseSeatIndex(item, seatCount, '付家座位');
        if (seat === winnerSeat) {
            throw new MahjongError(400, 'INVALID_PARAMS', '赢家不能作为付家');
        }
        if (seen.has(seat)) {
            throw new MahjongError(400, 'INVALID_PARAMS', '付家座位不能重复');
        }
        seen.add(seat);
        payers.push(seat);
    }
    return payers.sort((a, b) => a - b);
}

function normalizeSingleEvent(raw, seq, seatCount) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new MahjongError(400, 'INVALID_PARAMS', `第 ${seq} 笔事件格式无效`);
    }
    assertNoForbiddenFields(raw, FORBIDDEN_EVENT_FIELDS);

    const type = raw.type;
    const note = normalizeNote(raw.note, 100);
    const deltas = Array(seatCount).fill(0);

    if (type === 'zimo') {
        const winnerSeat = parseSeatIndex(raw.winner_seat, seatCount, '自摸赢家座位');
        const hasPayerAmounts = raw.payer_amounts !== undefined && raw.payer_amounts !== null;
        const hasUnitScore = raw.unit_score !== undefined && raw.unit_score !== null;

        if (hasPayerAmounts && hasUnitScore) {
            throw new MahjongError(400, 'INVALID_PARAMS', '自摸事件不能同时传 unit_score 和 payer_amounts');
        }

        if (hasPayerAmounts) {
            if (typeof raw.payer_amounts !== 'object' || Array.isArray(raw.payer_amounts)) {
                throw new MahjongError(400, 'INVALID_PARAMS', 'payer_amounts 格式无效');
            }
            const entries = Object.entries(raw.payer_amounts);
            if (!entries.length) {
                throw new MahjongError(400, 'INVALID_PARAMS', '自摸付家金额不能为空');
            }
            const payerAmounts = {};
            const payerSeats = [];
            let totalWin = 0;
            for (const [key, val] of entries) {
                if (!/^\d+$/.test(key)) {
                    throw new MahjongError(400, 'INVALID_PARAMS', 'payer_amounts 座位键无效');
                }
                const payerSeat = parseSeatIndex(Number(key), seatCount, '付家座位');
                if (payerSeat === winnerSeat) {
                    throw new MahjongError(400, 'INVALID_PARAMS', '自摸赢家不能给自己付分');
                }
                const amount = parsePositiveInt(val, '付家分值');
                payerAmounts[String(payerSeat)] = amount;
                payerSeats.push(payerSeat);
                deltas[payerSeat] = -amount;
                totalWin += amount;
            }
            if (totalWin > MAX_SCORE * (seatCount - 1)) {
                throw new MahjongError(400, 'INVALID_PARAMS', '单笔赢分超出上限');
            }
            deltas[winnerSeat] = totalWin;
            payerSeats.sort((a, b) => a - b);
            return {
                seq,
                type: 'zimo',
                winner_seat: winnerSeat,
                payer_seats: payerSeats,
                payer_amounts: payerAmounts,
                note,
                deltas,
            };
        }

        const unitScore = parsePositiveInt(raw.unit_score, '自摸单家分');
        const payerSeats = parsePayerSeats(raw.payer_seats, winnerSeat, seatCount);
        for (const p of payerSeats) deltas[p] = -unitScore;
        deltas[winnerSeat] = unitScore * payerSeats.length;
        return {
            seq,
            type: 'zimo',
            winner_seat: winnerSeat,
            payer_seats: payerSeats,
            unit_score: unitScore,
            note,
            deltas,
        };
    }

    if (type === 'dianpao') {
        const loserSeat = parseSeatIndex(raw.loser_seat, seatCount, '放炮座位');
        if (!Array.isArray(raw.winners) || raw.winners.length < 1 || raw.winners.length > seatCount - 1) {
            throw new MahjongError(400, 'INVALID_PARAMS', `点炮赢家数量必须为 1-${seatCount - 1} 人`);
        }
        const seen = new Set();
        const winners = [];
        let totalLose = 0;
        for (const item of raw.winners) {
            if (!item || typeof item !== 'object') {
                throw new MahjongError(400, 'INVALID_PARAMS', '点炮赢家项格式无效');
            }
            assertNoForbiddenFields(item, FORBIDDEN_EVENT_FIELDS);
            const seat = parseSeatIndex(item.seat_index, seatCount, '点炮赢家座位');
            if (seat === loserSeat) {
                throw new MahjongError(400, 'INVALID_PARAMS', '放炮者不能是赢家');
            }
            if (seen.has(seat)) {
                throw new MahjongError(400, 'INVALID_PARAMS', '点炮赢家座位不能重复');
            }
            const amount = parsePositiveInt(item.amount, '点炮分值');
            seen.add(seat);
            winners.push({ seat_index: seat, amount });
            deltas[seat] = amount;
            totalLose += amount;
        }
        deltas[loserSeat] = -totalLose;
        return {
            seq,
            type: 'dianpao',
            loser_seat: loserSeat,
            winners,
            note,
            deltas,
        };
    }

    if (type === 'ming_gang') {
        const winnerSeat = parseSeatIndex(raw.winner_seat, seatCount, '明杠赢家座位');
        const payerSeat = parseSeatIndex(raw.payer_seat, seatCount, '点杠座位');
        if (winnerSeat === payerSeat) {
            throw new MahjongError(400, 'INVALID_PARAMS', '明杠赢家与点杠者不能是同一人');
        }
        const amount = parsePositiveInt(raw.amount, '明杠分值');
        deltas[winnerSeat] = amount;
        deltas[payerSeat] = -amount;
        return {
            seq,
            type: 'ming_gang',
            winner_seat: winnerSeat,
            payer_seat: payerSeat,
            amount,
            note,
            deltas,
        };
    }

    if (type === 'bu_gang' || type === 'an_gang') {
        const label = type === 'bu_gang' ? '补杠' : '暗杠';
        const winnerSeat = parseSeatIndex(raw.winner_seat, seatCount, `${label}座位`);
        const unitScore = parsePositiveInt(raw.unit_score, `${label}单家分`);
        const payerSeats = parsePayerSeats(raw.payer_seats, winnerSeat, seatCount);
        for (const p of payerSeats) deltas[p] = -unitScore;
        deltas[winnerSeat] = unitScore * payerSeats.length;
        return {
            seq,
            type,
            winner_seat: winnerSeat,
            payer_seats: payerSeats,
            unit_score: unitScore,
            note,
            deltas,
        };
    }

    if (type === 'liuju') {
        return {
            seq,
            type: 'liuju',
            note,
            deltas,
        };
    }

    if (type === 'free_transfer') {
        if (!Array.isArray(raw.deltas) || raw.deltas.length !== seatCount) {
            throw new MahjongError(400, 'INVALID_PARAMS', `自由录入必须提供长度为 ${seatCount} 的整数数组`);
        }
        let sum = 0;
        for (let i = 0; i < seatCount; i += 1) {
            const d = parseSafeInt(raw.deltas[i], '自由录入分值');
            deltas[i] = d;
            sum += d;
        }
        if (sum !== 0) {
            throw new MahjongError(400, 'ZERO_SUM_VIOLATION', `自由录入各家筹码变动之和必须为 0（当前为 ${sum > 0 ? '+' : ''}${sum}）`);
        }
        if (deltas.every(d => d === 0)) {
            throw new MahjongError(400, 'INVALID_PARAMS', '全员变动为 0 请使用流局事件');
        }
        return {
            seq,
            type: 'free_transfer',
            note,
            deltas,
        };
    }

    throw new MahjongError(400, 'INVALID_PARAMS', `不支持的事件类型：${String(type)}`);
}

function normalizeRoundEvents(rawEvents, seatCount, expectedDeltas = undefined) {
    if (!Array.isArray(rawEvents) || rawEvents.length < 1 || rawEvents.length > MAX_EVENTS_PER_ROUND) {
        throw new MahjongError(400, 'EMPTY_ROUND_EVENTS', `每把至少包含 1 笔事件，最多 ${MAX_EVENTS_PER_ROUND} 笔`);
    }

    const events = rawEvents.map((ev, index) => normalizeSingleEvent(ev, index + 1, seatCount));
    const deltas = Array(seatCount).fill(0);
    for (const ev of events) {
        for (let i = 0; i < seatCount; i += 1) {
            deltas[i] += ev.deltas[i];
        }
    }
    const totalSum = deltas.reduce((acc, v) => acc + v, 0);
    if (totalSum !== 0) {
        throw new MahjongError(400, 'ZERO_SUM_VIOLATION', '整把筹码变动之和必须为 0');
    }

    if (expectedDeltas !== undefined && expectedDeltas !== null) {
        if (
            !Array.isArray(expectedDeltas)
            || expectedDeltas.length !== seatCount
            || expectedDeltas.some((v, idx) => typeof v !== 'number' || !Number.isSafeInteger(v) || v !== deltas[idx])
        ) {
            throw new MahjongError(400, 'INVALID_PARAMS', '前端预览变动值与服务端计算结果不一致');
        }
    }

    const isLiuju = events.length === 1 && events[0].type === 'liuju';
    return { events, deltas, isLiuju };
}

function isPureLiujuRound(events) {
    return Array.isArray(events) && events.length === 1 && events[0]?.type === 'liuju';
}

function recomputePlayersFromLedger(players, committedRounds, committedRebuys, seatCount) {
    const ordered = [...players].sort((a, b) => Number(a.seat_index) - Number(b.seat_index));
    const rebuyBySeat = new Map(ordered.map(p => [Number(p.seat_index), 0]));
    const deltaBySeat = new Map(ordered.map(p => [Number(p.seat_index), 0]));

    for (const rebuy of committedRebuys) {
        const seat = Number(rebuy.seat_index);
        const amount = Number(rebuy.amount);
        if (!Number.isSafeInteger(amount) || amount <= 0) {
            throw new Error(`补码记录 ${rebuy.id} 金额异常：${rebuy.amount}`);
        }
        if (!rebuyBySeat.has(seat)) {
            throw new Error(`补码记录 ${rebuy.id} 指向未知座位 ${seat}`);
        }
        rebuyBySeat.set(seat, rebuyBySeat.get(seat) + amount);
    }

    for (const round of committedRounds) {
        const deltas = Array.isArray(round.deltas) ? round.deltas : JSON.parse(round.deltas_json);
        if (!Array.isArray(deltas) || deltas.length !== seatCount) {
            throw new Error(`第 ${round.round_number} 把变动数组长度异常`);
        }
        let roundSum = 0;
        for (let i = 0; i < seatCount; i += 1) {
            const d = Number(deltas[i]);
            if (!Number.isSafeInteger(d)) {
                throw new Error(`第 ${round.round_number} 把存在非整数变动`);
            }
            roundSum += d;
            if (deltaBySeat.has(i)) {
                deltaBySeat.set(i, deltaBySeat.get(i) + d);
            }
        }
        if (roundSum !== 0) {
            throw new Error(`第 ${round.round_number} 把非零和（sum=${roundSum}）`);
        }
    }

    let totalBuyInSum = 0;
    let totalChipsSum = 0;
    let netSum = 0;

    const computed = ordered.map(player => {
        const seat = Number(player.seat_index);
        const initialBuyIn = Number(player.initial_buy_in);
        const rebuyTotal = rebuyBySeat.get(seat) || 0;
        const totalBuyIn = initialBuyIn + rebuyTotal;
        const netProfit = deltaBySeat.get(seat) || 0;
        const currentChips = totalBuyIn + netProfit;

        totalBuyInSum += totalBuyIn;
        totalChipsSum += currentChips;
        netSum += netProfit;

        return {
            ...player,
            seat_index: seat,
            initial_buy_in: initialBuyIn,
            rebuy_total: rebuyTotal,
            total_buy_in: totalBuyIn,
            current_chips: currentChips,
            net_profit: netProfit,
        };
    });

    if (netSum !== 0 || totalChipsSum !== totalBuyInSum) {
        throw new Error(`全桌筹码不守恒：totalBuyIn=${totalBuyInSum}, totalChips=${totalChipsSum}, netSum=${netSum}`);
    }

    return {
        players: computed,
        conservation: {
            total_buy_in: totalBuyInSum,
            total_chips: totalChipsSum,
            net_sum: netSum,
            balanced: true,
        },
    };
}

function assertConservation(db, gameId) {
    const players = db.prepare(`
        SELECT seat_index, initial_buy_in, total_buy_in, current_chips
        FROM mahjong_players
        WHERE game_id = ?
        ORDER BY seat_index ASC
    `).all(gameId);
    let totalBuyIn = 0;
    let totalChips = 0;
    let netSum = 0;
    for (const p of players) {
        const buyIn = Number(p.total_buy_in);
        const chips = Number(p.current_chips);
        totalBuyIn += buyIn;
        totalChips += chips;
        netSum += (chips - buyIn);
    }
    if (netSum !== 0 || totalChips !== totalBuyIn) {
        throw new Error(`数据库守恒断言失败（gameId=${gameId}）：totalBuyIn=${totalBuyIn}, totalChips=${totalChips}, netSum=${netSum}`);
    }
    return {
        total_buy_in: totalBuyIn,
        total_chips: totalChips,
        net_sum: netSum,
        balanced: true,
    };
}

function recomputeAndAssertConservation(db, gameId) {
    const game = db.prepare(`SELECT id, seat_count FROM mahjong_games WHERE id = ?`).get(gameId);
    if (!game) throw new Error(`牌局 ${gameId} 不存在`);
    const players = db.prepare(`SELECT * FROM mahjong_players WHERE game_id = ? ORDER BY seat_index ASC`).all(gameId);
    const rounds = db.prepare(`SELECT id, round_number, deltas_json FROM mahjong_rounds WHERE game_id = ? AND status = 'committed' ORDER BY round_number ASC`).all(gameId);
    const rebuys = db.prepare(`SELECT id, seat_index, amount FROM mahjong_rebuys WHERE game_id = ? AND status = 'committed' ORDER BY id ASC`).all(gameId);

    const { players: computed } = recomputePlayersFromLedger(players, rounds, rebuys, Number(game.seat_count));
    const updatePlayer = db.prepare(`
        UPDATE mahjong_players
        SET total_buy_in = ?, current_chips = ?
        WHERE id = ?
    `);
    for (const p of computed) {
        updatePlayer.run(p.total_buy_in, p.current_chips, p.id);
    }
    return assertConservation(db, gameId);
}

// 最少笔数纯筹码平账：与 client/src/utils/accountingSettlement.js 的 buildTransferPlan 保持完全一致
// （对 3~4 人零和局，按最大欠款人 ↔ 最大收款人贪心匹配数学上严格达到理论最少笔数）
function computeTransfers(players) {
    const ordered = [...players].sort((a, b) => Number(a.seat_index) - Number(b.seat_index));
    const debtors = [];
    const creditors = [];

    for (const player of ordered) {
        const balance = Number(player.current_chips) - Number(player.total_buy_in);
        if (balance < 0) {
            debtors.push({ seat_index: Number(player.seat_index), name: player.name, amount: balance });
        } else if (balance > 0) {
            creditors.push({ seat_index: Number(player.seat_index), name: player.name, amount: balance });
        }
    }

    debtors.sort((a, b) => a.amount - b.amount);
    creditors.sort((a, b) => b.amount - a.amount);

    const transfers = [];
    let debtorIndex = 0;
    let creditorIndex = 0;

    while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
        const debtor = debtors[debtorIndex];
        const creditor = creditors[creditorIndex];
        const transferAmount = Math.min(Math.abs(debtor.amount), creditor.amount);

        if (transferAmount > 0) {
            transfers.push({
                from_seat: debtor.seat_index,
                from: debtor.name,
                to_seat: creditor.seat_index,
                to: creditor.name,
                amount: transferAmount,
            });
        }

        debtor.amount += transferAmount;
        creditor.amount -= transferAmount;

        if (debtor.amount === 0) debtorIndex += 1;
        if (creditor.amount === 0) creditorIndex += 1;
    }

    return transfers;
}

function buildSettlement(players) {
    const ordered = [...players].sort((a, b) => Number(a.seat_index) - Number(b.seat_index));
    const summaryPlayers = ordered.map(player => {
        const initialBuyIn = Number(player.initial_buy_in);
        const totalBuyIn = Number(player.total_buy_in);
        const currentChips = Number(player.current_chips);
        return {
            seat_index: Number(player.seat_index),
            name: player.name,
            initial_buy_in: initialBuyIn,
            rebuy_total: totalBuyIn - initialBuyIn,
            total_buy_in: totalBuyIn,
            current_chips: currentChips,
            net_profit: currentChips - totalBuyIn,
        };
    });
    const transfers = computeTransfers(summaryPlayers);
    return {
        players: summaryPlayers,
        transfers,
    };
}

module.exports = {
    FORBIDDEN_EVENT_FIELDS,
    FORBIDDEN_GAME_FIELDS,
    MAX_EVENTS_PER_ROUND,
    MAX_SCORE,
    ONLINE_WINDOW_MS,
    RECORD_MODES,
    SEAT_COUNTS,
    MahjongError,
    assertConservation,
    assertNoForbiddenFields,
    autoGameName,
    buildSettlement,
    computeTransfers,
    isPureLiujuRound,
    normalizeGameName,
    normalizeNote,
    normalizePlayerName,
    normalizeReason,
    normalizeRoundEvents,
    normalizeSingleEvent,
    parsePositiveInt,
    parseSafeInt,
    parseSeatIndex,
    recomputeAndAssertConservation,
    recomputePlayersFromLedger,
    validateCreateGameInput,
};
