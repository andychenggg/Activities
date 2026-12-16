import { buildTransferPlan } from "./accountingSettlement.js";

/**
 * 麻将通用零和筹码记分台（mahjong-score）纯前端核心计算与校验逻辑
 *
 * 严格对齐 future/mahjong-score/plan/PLAN.md（commit aa7d2da）：
 * - 只直接填整数分：无底分、无番数计算器、无封顶、无金额/汇率换算
 * - 单把支持 1～20 笔零和事件（7 类：zimo / dianpao / ming_gang / bu_gang / an_gang / liuju / free_transfer）
 * - 允许筹码余额为负（不卡牌局），全桌时刻守恒 Σ(current_chips - total_buy_in) === 0
 * - 终局最少转账方案直接复用 client/src/utils/accountingSettlement.js 的 buildTransferPlan
 */

export const MAX_EVENT_SCORE = 1_000_000;
export const MAX_EVENTS_PER_ROUND = 20;

export const EVENT_TYPE_META = {
    zimo: { label: "自摸", shortLabel: "自摸", category: "hu" },
    dianpao: { label: "点炮 / 一炮多响", shortLabel: "点炮", category: "hu" },
    ming_gang: { label: "明杠", shortLabel: "明杠", category: "gang" },
    bu_gang: { label: "补杠", shortLabel: "补杠", category: "gang" },
    an_gang: { label: "暗杠", shortLabel: "暗杠", category: "gang" },
    liuju: { label: "流局", shortLabel: "流局", category: "draw" },
    free_transfer: { label: "自由录入", shortLabel: "自由录入", category: "free" },
};

export const PROPOSAL_TYPE_LABELS = {
    new_round: "记一把",
    edit_round: "修改已入账牌局",
    void_round: "撤销已入账牌局",
    rebuy: "补码",
    void_rebuy: "撤销补码",
};

export const AUDIT_ACTION_META = {
    game_created: { label: "创建牌局", tone: "primary" },
    game_started: { label: "开始记分", tone: "primary" },
    round_committed: { label: "入账一把", tone: "success" },
    round_edited: { label: "修改已入账", tone: "warning" },
    round_voided: { label: "撤销已入账", tone: "error" },
    rebuy_committed: { label: "补码入账", tone: "info" },
    rebuy_voided: { label: "撤销补码", tone: "error" },
    proposal_created: { label: "发起提案", tone: "primary" },
    proposal_confirmed: { label: "确认提案", tone: "success" },
    proposal_proxy_confirmed: { label: "房主代确认", tone: "warning" },
    proposal_rejected: { label: "驳回提案", tone: "error" },
    proposal_cancelled: { label: "撤回提案", tone: "default" },
    settings_updated: { label: "更新设置", tone: "default" },
    game_settled: { label: "结束并结算", tone: "success" },
    game_reopened: { label: "重新打开牌局", tone: "warning" },
    offline_seat_added: { label: "添加线下席位", tone: "default" },
    seat_claim_requested: { label: "申请认领座位", tone: "info" },
    seat_claim_approved: { label: "批准认领座位", tone: "success" },
    seat_claim_rejected: { label: "拒绝认领座位", tone: "error" },
};

/**
 * 严格正整数解析：仅允许 1..MAX_EVENT_SCORE 的纯整数，拒绝小数、0、负数、科学计数法与非法字符。
 */
export function parseStrictPositiveInt(value, maxVal = MAX_EVENT_SCORE) {
    if (typeof value === "number") {
        if (!Number.isSafeInteger(value) || value <= 0 || value > maxVal) {
            return { ok: false, value: null, error: value === 0 ? "分数必须大于 0" : "请输入正整数" };
        }
        return { ok: true, value, error: "" };
    }
    const raw = String(value ?? "").trim();
    if (!raw) {
        return { ok: false, value: null, error: "请输入正整数" };
    }
    if (raw.includes(".")) {
        return { ok: false, value: null, error: "分数仅支持整数，不能输入小数" };
    }
    if (raw.startsWith("-")) {
        return { ok: false, value: null, error: "此处必须为正整数，不能为负数" };
    }
    if (!/^\d+$/.test(raw)) {
        return { ok: false, value: null, error: "请输入有效的正整数" };
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > maxVal) {
        return {
            ok: false,
            value: null,
            error: parsed === 0 ? "分数必须大于 0" : `数值不能超过 ${formatScore(maxVal)}`,
        };
    }
    return { ok: true, value: parsed, error: "" };
}

/**
 * 严格整数解析（支持负整数、0、正整数，允许可选前导 +）：拒绝小数与非数字。
 */
export function parseStrictInt(value, maxAbs = MAX_EVENT_SCORE) {
    if (typeof value === "number") {
        if (!Number.isSafeInteger(value) || Math.abs(value) > maxAbs) {
            return { ok: false, value: null, error: "请输入有效整数" };
        }
        return { ok: true, value: value === 0 ? 0 : value, error: "" };
    }
    const raw = String(value ?? "").trim();
    if (!raw) {
        return { ok: false, value: null, error: "请输入整数" };
    }
    if (raw.includes(".")) {
        return { ok: false, value: null, error: "分数仅支持整数，不能输入小数" };
    }
    if (!/^[+-]?\d+$/.test(raw)) {
        return { ok: false, value: null, error: "请输入有效整数" };
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || Math.abs(parsed) > maxAbs) {
        return { ok: false, value: null, error: `单家变动绝对值不能超过 ${formatScore(maxAbs)}` };
    }
    return { ok: true, value: parsed === 0 ? 0 : parsed, error: "" };
}

export function formatScore(value) {
    const num = Number(value || 0);
    if (!Number.isFinite(num)) return "0";
    return new Intl.NumberFormat("zh-CN").format(Math.trunc(num));
}

export function formatSignedScore(value) {
    const num = Math.trunc(Number(value || 0));
    if (num > 0) return `+${formatScore(num)}`;
    return formatScore(num);
}

/**
 * 计算单笔零和事件并返回规范化事件对象 + 长度为 seatCount 的整数 deltas 数组。
 * 严格不包含任何 fan / base_score / capped 字段。
 */
export function calculateSingleEvent(eventInput, seatCount) {
    if (seatCount !== 3 && seatCount !== 4) {
        return { valid: false, deltas: [], event: null, error: "人数仅支持 3 人或 4 人" };
    }
    if (!eventInput || typeof eventInput !== "object") {
        return { valid: false, deltas: [], event: null, error: "无效的事件数据" };
    }

    const type = eventInput.type;
    const note = String(eventInput.note || "").trim();
    const deltas = Array(seatCount).fill(0);
    const validSeat = (idx) => Number.isInteger(idx) && idx >= 0 && idx < seatCount;

    if (type === "zimo") {
        const winnerSeat = Number(eventInput.winner_seat);
        if (!validSeat(winnerSeat)) {
            return { valid: false, deltas, event: null, error: "请选择自摸赢家" };
        }
        const payers = Array.isArray(eventInput.payer_seats) && eventInput.payer_seats.length > 0
            ? [...new Set(eventInput.payer_seats.map(Number))]
            : Array.from({ length: seatCount }, (_, i) => i).filter((i) => i !== winnerSeat);

        if (payers.length === 0 || payers.some((p) => !validSeat(p) || p === winnerSeat)) {
            return { valid: false, deltas, event: null, error: "请至少选择 1 位非赢家作为付家" };
        }
        const parsed = parseStrictPositiveInt(eventInput.unit_score);
        if (!parsed.ok) {
            return { valid: false, deltas, event: null, error: parsed.error };
        }
        const unit = parsed.value;
        const winTotal = unit * payers.length;
        if (winTotal > MAX_EVENT_SCORE) {
            return { valid: false, deltas, event: null, error: "单笔赢分超出上限" };
        }
        for (const p of payers) deltas[p] = -unit;
        deltas[winnerSeat] = winTotal;

        const normalizedEvent = {
            type: "zimo",
            winner_seat: winnerSeat,
            unit_score: unit,
            ...(payers.length !== seatCount - 1 ? { payer_seats: payers.sort((a, b) => a - b) } : {}),
            ...(note ? { note } : {}),
        };
        return { valid: true, deltas, event: normalizedEvent, error: "" };
    }

    if (type === "dianpao") {
        const loserSeat = Number(eventInput.loser_seat);
        if (!validSeat(loserSeat)) {
            return { valid: false, deltas, event: null, error: "请选择放炮者" };
        }
        const rawWinners = Array.isArray(eventInput.winners) ? eventInput.winners : [];
        if (rawWinners.length === 0) {
            return { valid: false, deltas, event: null, error: "请至少选择 1 名赢家" };
        }
        const seen = new Set();
        const winners = [];
        let totalLoss = 0;
        for (const w of rawWinners) {
            const seatIdx = Number(w.seat_index);
            if (!validSeat(seatIdx) || seatIdx === loserSeat) {
                return { valid: false, deltas, event: null, error: "赢家不能与放炮者相同" };
            }
            if (seen.has(seatIdx)) {
                return { valid: false, deltas, event: null, error: "赢家座位不能重复" };
            }
            seen.add(seatIdx);
            const parsed = parseStrictPositiveInt(w.amount);
            if (!parsed.ok) {
                return { valid: false, deltas, event: null, error: parsed.error };
            }
            winners.push({ seat_index: seatIdx, amount: parsed.value });
            deltas[seatIdx] = parsed.value;
            totalLoss += parsed.value;
        }
        if (totalLoss > MAX_EVENT_SCORE) {
            return { valid: false, deltas, event: null, error: "放炮总扣分超出上限" };
        }
        deltas[loserSeat] = -totalLoss;
        return {
            valid: true,
            deltas,
            event: {
                type: "dianpao",
                loser_seat: loserSeat,
                winners,
                ...(note ? { note } : {}),
            },
            error: "",
        };
    }

    if (type === "ming_gang") {
        const winnerSeat = Number(eventInput.winner_seat);
        const payerSeat = Number(eventInput.payer_seat);
        if (!validSeat(winnerSeat)) {
            return { valid: false, deltas, event: null, error: "请选择杠牌赢家" };
        }
        if (!validSeat(payerSeat) || payerSeat === winnerSeat) {
            return { valid: false, deltas, event: null, error: "请选择非赢家作为点杠者" };
        }
        const parsed = parseStrictPositiveInt(eventInput.amount);
        if (!parsed.ok) {
            return { valid: false, deltas, event: null, error: parsed.error };
        }
        deltas[winnerSeat] = parsed.value;
        deltas[payerSeat] = -parsed.value;
        return {
            valid: true,
            deltas,
            event: {
                type: "ming_gang",
                winner_seat: winnerSeat,
                payer_seat: payerSeat,
                amount: parsed.value,
                ...(note ? { note } : {}),
            },
            error: "",
        };
    }

    if (type === "bu_gang" || type === "an_gang") {
        const winnerSeat = Number(eventInput.winner_seat);
        if (!validSeat(winnerSeat)) {
            return { valid: false, deltas, event: null, error: "请选择杠牌赢家" };
        }
        const payers = Array.isArray(eventInput.payer_seats) && eventInput.payer_seats.length > 0
            ? [...new Set(eventInput.payer_seats.map(Number))]
            : Array.from({ length: seatCount }, (_, i) => i).filter((i) => i !== winnerSeat);

        if (payers.length === 0 || payers.some((p) => !validSeat(p) || p === winnerSeat)) {
            return { valid: false, deltas, event: null, error: "请至少选择 1 位非赢家作为付家" };
        }
        const parsed = parseStrictPositiveInt(eventInput.unit_score);
        if (!parsed.ok) {
            return { valid: false, deltas, event: null, error: parsed.error };
        }
        const unit = parsed.value;
        const winTotal = unit * payers.length;
        if (winTotal > MAX_EVENT_SCORE) {
            return { valid: false, deltas, event: null, error: "单笔杠分超出上限" };
        }
        for (const p of payers) deltas[p] = -unit;
        deltas[winnerSeat] = winTotal;
        return {
            valid: true,
            deltas,
            event: {
                type,
                winner_seat: winnerSeat,
                unit_score: unit,
                ...(payers.length !== seatCount - 1 ? { payer_seats: payers.sort((a, b) => a - b) } : {}),
                ...(note ? { note } : {}),
            },
            error: "",
        };
    }

    if (type === "liuju") {
        return {
            valid: true,
            deltas,
            event: {
                type: "liuju",
                ...(note ? { note } : {}),
            },
            error: "",
        };
    }

    if (type === "free_transfer") {
        const rawDeltas = Array.isArray(eventInput.deltas) ? eventInput.deltas : [];
        if (rawDeltas.length !== seatCount) {
            return { valid: false, deltas, event: null, error: "自由录入必须覆盖全部座位" };
        }
        const parsedDeltas = [];
        for (let i = 0; i < seatCount; i += 1) {
            const p = parseStrictInt(rawDeltas[i]);
            if (!p.ok) {
                return { valid: false, deltas, event: null, error: p.error };
            }
            parsedDeltas.push(p.value);
        }
        const sum = parsedDeltas.reduce((acc, v) => acc + v, 0);
        if (sum !== 0) {
            return {
                valid: false,
                deltas: parsedDeltas,
                event: null,
                error: `当前总和为 ${formatSignedScore(sum)} 分，需归零后才能提交（还差 ${formatSignedScore(-sum)} 分）`,
            };
        }
        if (parsedDeltas.every((v) => v === 0)) {
            return {
                valid: false,
                deltas: parsedDeltas,
                event: null,
                error: "全员变动均为 0 分，流局请使用「流局」类型",
            };
        }
        return {
            valid: true,
            deltas: parsedDeltas,
            event: {
                type: "free_transfer",
                deltas: parsedDeltas,
                ...(note ? { note } : {}),
            },
            error: "",
        };
    }

    return { valid: false, deltas, event: null, error: "不支持的事件类型" };
}

/**
 * 聚合整把 1～20 笔零和事件并校验全局总和为 0。
 */
export function aggregateRoundEvents(events = [], seatCount = 4) {
    if (!Array.isArray(events) || events.length === 0) {
        return { valid: false, deltas: Array(seatCount).fill(0), normalizedEvents: [], isPureLiuju: false, error: "请至少录入 1 笔事件" };
    }
    if (events.length > MAX_EVENTS_PER_ROUND) {
        return { valid: false, deltas: Array(seatCount).fill(0), normalizedEvents: [], isPureLiuju: false, error: `单把最多支持 ${MAX_EVENTS_PER_ROUND} 笔事件` };
    }

    const totalDeltas = Array(seatCount).fill(0);
    const normalizedEvents = [];

    for (let i = 0; i < events.length; i += 1) {
        const res = calculateSingleEvent(events[i], seatCount);
        if (!res.valid) {
            return {
                valid: false,
                deltas: totalDeltas,
                normalizedEvents: [],
                isPureLiuju: false,
                error: events.length > 1 ? `第 ${i + 1} 笔事件有误：${res.error}` : res.error,
            };
        }
        normalizedEvents.push(res.event);
        for (let s = 0; s < seatCount; s += 1) {
            totalDeltas[s] += res.deltas[s];
        }
    }

    const sum = totalDeltas.reduce((acc, v) => acc + v, 0);
    if (sum !== 0) {
        return {
            valid: false,
            deltas: totalDeltas,
            normalizedEvents: [],
            isPureLiuju: false,
            error: `整把分值总和为 ${formatSignedScore(sum)}，不满足零和守恒`,
        };
    }

    const isPureLiuju = normalizedEvents.length === 1 && normalizedEvents[0].type === "liuju";

    return {
        valid: true,
        deltas: totalDeltas,
        normalizedEvents,
        isPureLiuju,
        error: "",
    };
}

/**
 * 判断一条已入账把是否为纯流局（仅 1 笔 liuju 事件且 deltas 全 0）。
 */
export function isPureLiujuRound(round) {
    if (!round) return false;
    const events = Array.isArray(round.events) ? round.events : [];
    const deltas = Array.isArray(round.deltas) ? round.deltas : [];
    return events.length === 1 && events[0]?.type === "liuju" && deltas.every((d) => Number(d) === 0);
}

/**
 * 自由录入（free_transfer）实时自动补齐逻辑：
 * - rawInputs: 长度等于 seatCount 的字符串数组
 * - lockedSeats: Set<number> 或 number[]（已手动输入并锁定的座位下标）
 * 当恰有 N-1 个已锁定座位均为合法整数时，自动补齐最后 1 个未锁定座位为 -sum。
 */
export function computeFreeTransferState({ seatCount = 4, rawInputs = [], lockedSeats = [] }) {
    const lockedSet = new Set(Array.from(lockedSeats, Number));
    const displayValues = Array.from({ length: seatCount }, (_, i) => String(rawInputs[i] ?? ""));
    const fieldErrors = {};
    const parsedValues = Array(seatCount).fill(null);

    for (let i = 0; i < seatCount; i += 1) {
        const trimmed = displayValues[i].trim();
        if (lockedSet.has(i) || trimmed !== "") {
            const p = parseStrictInt(trimmed);
            if (!p.ok) {
                fieldErrors[i] = p.error;
            } else {
                parsedValues[i] = p.value;
            }
        }
    }

    const unlockedIndices = Array.from({ length: seatCount }, (_, i) => i).filter((i) => !lockedSet.has(i));
    let autoSeatIndex = null;

    if (unlockedIndices.length === 1 && Object.keys(fieldErrors).length === 0) {
        const target = unlockedIndices[0];
        const othersReady = Array.from({ length: seatCount }, (_, i) => i)
            .filter((i) => i !== target)
            .every((i) => parsedValues[i] !== null);
        if (othersReady) {
            const othersSum = Array.from({ length: seatCount }, (_, i) => i)
                .filter((i) => i !== target)
                .reduce((acc, i) => acc + parsedValues[i], 0);
            const autoVal = othersSum === 0 ? 0 : -othersSum;
            if (Math.abs(autoVal) <= MAX_EVENT_SCORE) {
                autoSeatIndex = target;
                parsedValues[target] = autoVal;
                displayValues[target] = String(autoVal);
            } else {
                fieldErrors[target] = "自动补齐值超出上限";
            }
        }
    }

    const allFilled = parsedValues.every((v) => v !== null);
    const deltas = parsedValues.map((v) => (v === null ? 0 : v));
    const sum = deltas.reduce((acc, v) => acc + v, 0);
    const allZero = allFilled && deltas.every((v) => v === 0);

    let error = "";
    if (Object.keys(fieldErrors).length > 0) {
        error = Object.values(fieldErrors)[0];
    } else if (!allFilled) {
        const remaining = parsedValues.filter((v) => v === null).length;
        error = remaining > 1
            ? `请继续填分（再填 ${remaining - 1} 家即可自动补齐最后一家）`
            : "请完成所有座位填分";
    } else if (sum !== 0) {
        error = `当前总和为 ${formatSignedScore(sum)} 分，需归零后才能提交（还差 ${formatSignedScore(-sum)} 分）`;
    } else if (allZero) {
        error = "全员均为 0 分，流局请切换到「流局」录入";
    }

    return {
        valid: !error && allFilled && sum === 0 && !allZero,
        autoSeatIndex,
        displayValues,
        deltas,
        sum,
        allZero,
        fieldErrors,
        error,
    };
}

/**
 * 复用活动算账现有 buildTransferPlan(stats) 计算终局纯筹码最少转账方案。
 * 映射：total_spent = current_chips，should_pay = total_buy_in => balance = net_profit。
 */
export function buildMahjongTransferPlan(players = []) {
    const validPlayers = players.filter((p) => p && p.name);
    if (validPlayers.length === 0) return [];
    const byName = new Map(validPlayers.map((p) => [p.name, p]));
    const plan = buildTransferPlan({
        persons: validPlayers.map((p) => ({
            name: p.name,
            total_spent: Math.trunc(Number(p.current_chips ?? 0)),
            should_pay: Math.trunc(Number(p.total_buy_in ?? 0)),
        })),
    });
    return plan.map((item) => ({
        from_seat: byName.get(item.from)?.seat_index ?? null,
        from: item.from,
        to_seat: byName.get(item.to)?.seat_index ?? null,
        to: item.to,
        amount: Math.round(Number(item.amount || 0)),
    }));
}

/**
 * 计算全桌守恒校验摘要。
 */
export function computeTableConservation(players = []) {
    const totalBuyIn = players.reduce((acc, p) => acc + Math.trunc(Number(p.total_buy_in || 0)), 0);
    const totalChips = players.reduce((acc, p) => acc + Math.trunc(Number(p.current_chips || 0)), 0);
    const netSum = players.reduce((acc, p) => acc + Math.trunc(Number(p.net_profit ?? ((p.current_chips || 0) - (p.total_buy_in || 0)))), 0);
    const balanced = totalChips === totalBuyIn && netSum === 0;
    return {
        total_buy_in: totalBuyIn,
        total_chips: totalChips,
        net_sum: netSum,
        balanced,
    };
}

/**
 * 权威自适应轮询间隔（严格对齐 PLAN.md §5.5）：
 * - settled：停止轮询 (null)
 * - B 模式（multi_confirm）waiting/active 且有 pending_proposal 或 pending_seat_claims：1500ms
 * - B 模式（multi_confirm）waiting/active 无待确认：2000ms
 * - A 模式（host_only）公开只读看板（active）：3000ms
 * - A 模式（host_only）房主本人页：null（不开启高频轮询，命令响应直出最新快照，切回前台刷新一次）
 */
export function getMahjongPollInterval(snapshot) {
    if (!snapshot?.game) return null;
    const { status, record_mode: recordMode } = snapshot.game;
    if (status === "settled") return null;

    if (recordMode === "multi_confirm") {
        const hasPendingProposal = Boolean(snapshot.pending_proposal);
        const claims = snapshot.pending_claims || snapshot.seat_claims || [];
        const hasPendingClaims = Array.isArray(claims)
            && claims.some((c) => !c.status || c.status === "pending");
        return hasPendingProposal || hasPendingClaims ? 1500 : 2000;
    }

    // A 模式 host_only：仅公开只读看板按 3s 轮询，房主本人页不开启定时轮询
    if (snapshot.viewer?.kind === "readonly" && status === "active") {
        return 3000;
    }
    return null;
}

/**
 * 单笔事件中文摘要（用于流水卡片、待确认提案与审计对比）。
 */
export function describeMahjongEvent(event, players = []) {
    if (!event) return "";
    const seatName = (idx) => {
        const p = players.find((item) => item.seat_index === idx);
        return p ? p.name : `${Number(idx) + 1}号位`;
    };
    const noteSuffix = event.note ? `（${event.note}）` : "";

    if (event.type === "zimo") {
        const payers = Array.isArray(event.payer_seats) && event.payer_seats.length > 0
            ? event.payer_seats.map(seatName).join("、")
            : "其余各家";
        const unit = event.unit_score ? `每家 ${formatScore(event.unit_score)} 分` : "";
        return `${seatName(event.winner_seat)} 自摸${unit ? `（${payers}各付 ${formatScore(event.unit_score)} 分）` : ""}${noteSuffix}`;
    }
    if (event.type === "dianpao") {
        const winners = Array.isArray(event.winners) ? event.winners : [];
        const winText = winners.map((w) => `${seatName(w.seat_index)} +${formatScore(w.amount)}`).join("、");
        const prefix = winners.length > 1 ? `一炮${winners.length}响` : "点炮";
        return `${seatName(event.loser_seat)} ${prefix} → ${winText}${noteSuffix}`;
    }
    if (event.type === "ming_gang") {
        return `${seatName(event.winner_seat)} 明杠 ${formatScore(event.amount)} 分（${seatName(event.payer_seat)} 点杠）${noteSuffix}`;
    }
    if (event.type === "bu_gang" || event.type === "an_gang") {
        const label = event.type === "bu_gang" ? "补杠" : "暗杠";
        const payers = Array.isArray(event.payer_seats) && event.payer_seats.length > 0
            ? `${event.payer_seats.map(seatName).join("、")}各付`
            : "其余各家付";
        return `${seatName(event.winner_seat)} ${label}（${payers} ${formatScore(event.unit_score)} 分）${noteSuffix}`;
    }
    if (event.type === "liuju") {
        return `流局（0 分）${noteSuffix}`;
    }
    if (event.type === "free_transfer") {
        const parts = (event.deltas || [])
            .map((d, idx) => (d !== 0 ? `${seatName(idx)} ${formatSignedScore(d)}` : null))
            .filter(Boolean);
        return `自由录入：${parts.join("，") || "0 分"}${noteSuffix}`;
    }
    return `${event.type}${noteSuffix}`;
}

export function formatDeltasInline(deltas = [], players = []) {
    return deltas
        .map((delta, idx) => {
            const p = players.find((item) => item.seat_index === idx);
            const name = p ? p.name : `${idx + 1}号位`;
            return `${name} ${formatSignedScore(delta)}`;
        })
        .join(" / ");
}

export function parseDbTime(value) {
    if (!value) return null;
    const text = String(value).trim();
    if (!text) return null;
    const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text.replace(" ", "T") : `${text.replace(" ", "T")}Z`;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value) {
    const date = parseDbTime(value);
    if (!date) return "暂无时间";
    return new Intl.DateTimeFormat("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    }).format(date);
}

export function formatShortTime(value) {
    const date = parseDbTime(value);
    if (!date) return "";
    return new Intl.DateTimeFormat("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    }).format(date);
}

/**
 * 构造纯文字结算单（纯筹码/分数，不含金额换算），方便一键复制发微信群。
 */
export function buildSettlementCopyText(snapshot) {
    if (!snapshot?.game) return "";
    const { game, players = [], rounds = [] } = snapshot;
    const committedRounds = rounds.filter((r) => r.status === "committed").length;
    const sorted = [...players].sort((a, b) => b.net_profit - a.net_profit || a.seat_index - b.seat_index);
    const transfers = buildMahjongTransferPlan(players);
    const conservation = snapshot.conservation || computeTableConservation(players);

    const lines = [
        `【麻将记分结算单】${game.name}`,
        `时间：${formatDateTime(game.settled_at || game.updated_at)}`,
        `人数：${players.length} 人 · 有效 ${committedRounds} 把 · 统一带入 ${formatScore(game.initial_buy_in)} 分（只算分不算钱）`,
        `守恒校验：总筹码 ${formatScore(conservation.total_chips)} = 总投入 ${formatScore(conservation.total_buy_in)}，净胜负和 ${formatScore(conservation.net_sum)}`,
        "",
        "【每人战绩】",
        ...sorted.map((p, idx) => (
            `${idx + 1}. ${p.name}：净胜负 ${formatSignedScore(p.net_profit)} 分｜最终筹码 ${formatScore(p.current_chips)} 分（初始 ${formatScore(p.initial_buy_in)} + 补码 ${formatScore(p.rebuy_total)}）`
        )),
        "",
        "【最少笔数平账方案（纯分数）】",
        ...(transfers.length > 0
            ? transfers.map((t, idx) => `${idx + 1}. ${t.from} → ${t.to}：${formatScore(t.amount)} 分`)
            : ["全员平分，无需转账"]),
    ];
    return lines.join("\n");
}
