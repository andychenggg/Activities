import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
    AUDIT_ACTION_META,
    aggregateRoundEvents,
    buildMahjongTransferPlan,
    buildSettlementCopyText,
    calculateSingleEvent,
    computeFreeTransferState,
    computeTableConservation,
    getMahjongPollInterval,
    isPureLiujuRound,
    parseStrictInt,
    parseStrictPositiveInt,
} from "./mahjongScore.js";
import { buildTransferPlan } from "./accountingSettlement.js";
import {
    PROPOSAL_VERSION_COMMANDS,
    buildMahjongCommandBody,
    normalizeMahjongSnapshot,
} from "../api/mahjongScoreApi.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_SRC = path.resolve(__dirname, "..");

test("严格整数与正整数校验：拒绝小数、0、负数与非法字符 (AC-29)", () => {
    assert.equal(parseStrictPositiveInt("100").ok, true);
    assert.equal(parseStrictPositiveInt("100").value, 100);
    assert.equal(parseStrictPositiveInt(1).ok, true);
    assert.equal(parseStrictPositiveInt("0").ok, false);
    assert.equal(parseStrictPositiveInt(0).ok, false);
    assert.equal(parseStrictPositiveInt("-10").ok, false);
    assert.equal(parseStrictPositiveInt("12.5").ok, false);
    assert.equal(parseStrictPositiveInt(12.5).ok, false);
    assert.equal(parseStrictPositiveInt("1e2").ok, false);
    assert.equal(parseStrictPositiveInt("").ok, false);
    assert.equal(parseStrictPositiveInt("1000001").ok, false);

    assert.equal(parseStrictInt("-25").value, -25);
    assert.equal(parseStrictInt("+30").value, 30);
    assert.equal(parseStrictInt("0").value, 0);
    assert.equal(Object.is(parseStrictInt(-0).value, 0), true);
    assert.equal(parseStrictInt("3.14").ok, false);
    assert.equal(parseStrictInt("-").ok, false);
});

test("全部 7 类零和事件精确计算且不含 fan/base_score/capped (AC-05, AC-29)", () => {
    // 1. 自摸 8 分 => [+24, -8, -8, -8]
    const zimo = calculateSingleEvent({ type: "zimo", winner_seat: 0, unit_score: 8 }, 4);
    assert.equal(zimo.valid, true);
    assert.deepEqual(zimo.deltas, [24, -8, -8, -8]);
    assert.equal("fan" in zimo.event, false);
    assert.equal("base_score" in zimo.event, false);
    assert.equal("capped" in zimo.event, false);

    // 2. 一炮双响：seat 2 放炮给 seat 0 (16) 和 seat 1 (8) => [+16, +8, -24, 0]
    const dianpao = calculateSingleEvent({
        type: "dianpao",
        loser_seat: 2,
        winners: [
            { seat_index: 0, amount: 16 },
            { seat_index: 1, amount: 8 },
        ],
    }, 4);
    assert.equal(dianpao.valid, true);
    assert.deepEqual(dianpao.deltas, [16, 8, -24, 0]);

    // 3. 明杠：seat 1 杠 seat 3，6 分 => [0, +6, 0, -6]
    const mingGang = calculateSingleEvent({ type: "ming_gang", winner_seat: 1, payer_seat: 3, amount: 6 }, 4);
    assert.equal(mingGang.valid, true);
    assert.deepEqual(mingGang.deltas, [0, 6, 0, -6]);

    // 4. 补杠：全员付 & 单家付
    const buAll = calculateSingleEvent({ type: "bu_gang", winner_seat: 2, unit_score: 4 }, 4);
    assert.deepEqual(buAll.deltas, [-4, -4, 12, -4]);
    const buSingle = calculateSingleEvent({ type: "bu_gang", winner_seat: 2, unit_score: 4, payer_seats: [0] }, 4);
    assert.deepEqual(buSingle.deltas, [-4, 0, 4, 0]);

    // 5. 暗杠：3 人局 seat 2 暗杠 5 分 => [-5, -5, +10]
    const anGang3 = calculateSingleEvent({ type: "an_gang", winner_seat: 2, unit_score: 5 }, 3);
    assert.deepEqual(anGang3.deltas, [-5, -5, 10]);

    // 6. 流局 => 全 0
    const liuju = calculateSingleEvent({ type: "liuju", note: "荒庄" }, 4);
    assert.equal(liuju.valid, true);
    assert.deepEqual(liuju.deltas, [0, 0, 0, 0]);

    // 7. 自由录入：合法零和通过，非零和或全 0 拒绝
    const freeOk = calculateSingleEvent({ type: "free_transfer", deltas: [15, -5, -10, 0] }, 4);
    assert.equal(freeOk.valid, true);
    assert.deepEqual(freeOk.deltas, [15, -5, -10, 0]);

    const freeBadSum = calculateSingleEvent({ type: "free_transfer", deltas: [10, -5, 0, 0] }, 4);
    assert.equal(freeBadSum.valid, false);

    const freeAllZero = calculateSingleEvent({ type: "free_transfer", deltas: [0, 0, 0, 0] }, 4);
    assert.equal(freeAllZero.valid, false);
});

test("一把多笔零和事件聚合与纯流局判定 (AC-06, AC-07, AC-34)", () => {
    // AC-06 血战多事件：暗杠 + 明杠 + 补杠 + 指定付家自摸(payer_seats=[1,3])
    const multi = aggregateRoundEvents([
        { type: "an_gang", winner_seat: 0, unit_score: 2 }, // [+6, -2, -2, -2]
        { type: "ming_gang", winner_seat: 1, payer_seat: 2, amount: 3 }, // [0, +3, -3, 0]
        { type: "bu_gang", winner_seat: 3, unit_score: 1 }, // [-1, -1, -1, +3]
        { type: "zimo", winner_seat: 0, unit_score: 10, payer_seats: [1, 3] }, // [+20, -10, 0, -10]
    ], 4);
    assert.equal(multi.valid, true);
    assert.deepEqual(multi.deltas, [25, -10, -6, -9]);
    assert.equal(multi.deltas.reduce((a, b) => a + b, 0), 0);
    assert.equal(multi.isPureLiuju, false);

    // 纯流局：仅 1 笔 liuju
    const pureLiuju = aggregateRoundEvents([{ type: "liuju" }], 4);
    assert.equal(pureLiuju.valid, true);
    assert.equal(pureLiuju.isPureLiuju, true);
    assert.equal(isPureLiujuRound({ events: [{ type: "liuju" }], deltas: [0, 0, 0, 0] }), true);

    // 流局 + 查大叫自由录入：非纯流局，仍需全桌确认
    const liujuWithPenalty = aggregateRoundEvents([
        { type: "liuju" },
        { type: "free_transfer", deltas: [10, -10, 0, 0] },
    ], 4);
    assert.equal(liujuWithPenalty.valid, true);
    assert.equal(liujuWithPenalty.isPureLiuju, false);

    // 空事件 / 超 20 笔拒绝
    assert.equal(aggregateRoundEvents([], 4).valid, false);
    assert.equal(aggregateRoundEvents(Array.from({ length: 21 }, () => ({ type: "liuju" })), 4).valid, false);
});

test("自由录入自动补齐最后一名未锁定玩家，并拦截非零/小数/全 0", () => {
    // 4 人填 3 人自动补齐第 4 人
    const auto4 = computeFreeTransferState({
        seatCount: 4,
        rawInputs: ["+30", "-10", "-5", ""],
        lockedSeats: [0, 1, 2],
    });
    assert.equal(auto4.valid, true);
    assert.equal(auto4.autoSeatIndex, 3);
    assert.deepEqual(auto4.deltas, [30, -10, -5, -15]);
    assert.equal(auto4.displayValues[3], "-15");

    // 3 人填 2 人自动补齐中间座位
    const auto3 = computeFreeTransferState({
        seatCount: 3,
        rawInputs: ["-25", "", "10"],
        lockedSeats: [0, 2],
    });
    assert.equal(auto3.valid, true);
    assert.equal(auto3.autoSeatIndex, 1);
    assert.deepEqual(auto3.deltas, [-25, 15, 10]);

    // 全手动输入但总和不为 0：禁用提交并报错
    const badSum = computeFreeTransferState({
        seatCount: 4,
        rawInputs: ["20", "-5", "-5", "-5"],
        lockedSeats: [0, 1, 2, 3],
    });
    assert.equal(badSum.valid, false);
    assert.equal(badSum.sum, 5);
    assert.match(badSum.error, /归零/);

    // 全 0 禁用提交
    const allZero = computeFreeTransferState({
        seatCount: 3,
        rawInputs: ["0", "0", ""],
        lockedSeats: [0, 1],
    });
    assert.equal(allZero.valid, false);
    assert.equal(allZero.allZero, true);
    assert.match(allZero.error, /流局/);

    // 小数禁用提交
    const hasDecimal = computeFreeTransferState({
        seatCount: 3,
        rawInputs: ["10.5", "-10", ""],
        lockedSeats: [0, 1],
    });
    assert.equal(hasDecimal.valid, false);
    assert.match(hasDecimal.error, /整数/);
});

test("守恒校验与最少笔数平账方案：与 accountingSettlement.buildTransferPlan 完全一致 (AC-22, AC-23)", () => {
    // AC-22 4 人局：net_profit = [+173, -5, -151, -17]
    const players4 = [
        { seat_index: 0, name: "东家", initial_buy_in: 100, rebuy_total: 0, total_buy_in: 100, current_chips: 273, net_profit: 173 },
        { seat_index: 1, name: "南家", initial_buy_in: 100, rebuy_total: 0, total_buy_in: 100, current_chips: 95, net_profit: -5 },
        { seat_index: 2, name: "西家", initial_buy_in: 100, rebuy_total: 100, total_buy_in: 200, current_chips: 49, net_profit: -151 },
        { seat_index: 3, name: "北家", initial_buy_in: 100, rebuy_total: 0, total_buy_in: 100, current_chips: 83, net_profit: -17 },
    ];
    const cons4 = computeTableConservation(players4);
    assert.deepEqual(cons4, { total_buy_in: 500, total_chips: 500, net_sum: 0, balanced: true });

    const plan4 = buildMahjongTransferPlan(players4);
    const expected4 = buildTransferPlan({
        persons: players4.map((p) => ({ name: p.name, total_spent: p.current_chips, should_pay: p.total_buy_in })),
    });
    assert.deepEqual(
        plan4.map((t) => ({ from: t.from, to: t.to, amount: t.amount })),
        expected4
    );
    assert.deepEqual(plan4[0], { from_seat: 2, from: "西家", to_seat: 0, to: "东家", amount: 151 });

    // AC-23 3 人局（含负余额后补码）：net_profit = [+105, -125, +20]
    const players3 = [
        { seat_index: 0, name: "东", initial_buy_in: 100, rebuy_total: 0, total_buy_in: 100, current_chips: 205, net_profit: 105 },
        { seat_index: 1, name: "南", initial_buy_in: 100, rebuy_total: 100, total_buy_in: 200, current_chips: 75, net_profit: -125 },
        { seat_index: 2, name: "西", initial_buy_in: 100, rebuy_total: 0, total_buy_in: 100, current_chips: 120, net_profit: 20 },
    ];
    const plan3 = buildMahjongTransferPlan(players3);
    assert.deepEqual(plan3, [
        { from_seat: 1, from: "南", to_seat: 0, to: "东", amount: 105 },
        { from_seat: 1, from: "南", to_seat: 2, to: "西", amount: 20 },
    ]);

    // 文字结算单不含任何金额/货币符号
    const copyText = buildSettlementCopyText({
        game: { name: "周末麻将", initial_buy_in: 100, settled_at: "2026-12-16 12:30:00" },
        players: players3,
        rounds: [{ status: "committed" }],
    });
    assert.doesNotMatch(copyText, /[￥¥元]|汇率/);
    assert.match(copyText, /南 → 东：105 分/);
});

test("自适应轮询间隔策略对齐 PLAN §5.5", () => {
    assert.equal(getMahjongPollInterval(null), null);
    // 结算后停止轮询
    assert.equal(getMahjongPollInterval({ game: { status: "settled", record_mode: "multi_confirm" } }), null);
    assert.equal(getMahjongPollInterval({ game: { status: "settled", record_mode: "host_only" }, viewer: { kind: "readonly" } }), null);
    // B 模式有 pending_proposal 或 pending 认领 => 1500ms
    assert.equal(getMahjongPollInterval({
        game: { status: "active", record_mode: "multi_confirm" },
        pending_proposal: { id: 1 },
    }), 1500);
    assert.equal(getMahjongPollInterval({
        game: { status: "active", record_mode: "multi_confirm" },
        pending_proposal: null,
        pending_claims: [{ id: 1, seat_index: 2 }],
    }), 1500);
    assert.equal(getMahjongPollInterval({
        game: { status: "active", record_mode: "multi_confirm" },
        pending_proposal: null,
        seat_claims: [{ id: 1, status: "pending" }],
    }), 1500);
    // B 模式空闲 => 2000ms
    assert.equal(getMahjongPollInterval({
        game: { status: "waiting", record_mode: "multi_confirm" },
        pending_proposal: null,
    }), 2000);
    // A 模式公开只读看板 => 3000ms；房主本人页 => null
    assert.equal(getMahjongPollInterval({
        game: { status: "active", record_mode: "host_only" },
        viewer: { kind: "readonly" },
    }), 3000);
    assert.equal(getMahjongPollInterval({
        game: { status: "active", record_mode: "host_only" },
        viewer: { kind: "owner" },
    }), null);
});

test("命令并发契约对齐 PLAN §3.5：确认/驳回/代确认传 proposalId+proposalVersion 且不传 expectedRevision", () => {
    for (const cmd of ["confirm_proposal", "reject_proposal", "proxy_confirm_proposal"]) {
        assert.equal(PROPOSAL_VERSION_COMMANDS.has(cmd), true);
        const body = buildMahjongCommandBody({
            command: cmd,
            expectedRevision: 9,
            proposalId: 42,
            proposalVersion: 2,
            reason: "测试",
        });
        assert.equal("expectedRevision" in body, false, `${cmd} 不得传 expectedRevision`);
        assert.equal(body.proposalId, 42);
        assert.equal(body.proposalVersion, 2);
    }

    const hb = buildMahjongCommandBody({ command: "heartbeat", expectedRevision: 5 });
    assert.equal("expectedRevision" in hb, false);

    for (const cmd of ["submit_round", "edit_round", "void_round", "rebuy", "void_rebuy", "update_proposal", "cancel_proposal", "settle_game", "reopen_game", "add_offline_seat", "approve_seat_claim", "reject_seat_claim"]) {
        const body = buildMahjongCommandBody({ command: cmd, expectedRevision: 7 });
        assert.equal(body.expectedRevision, 7, `${cmd} 必须传 expectedRevision`);
    }
});

test("快照归一化器支持 Phase 2 后端精确契约（unchanged、根级 pending_claims/my_claim、claimable、token_invalidated、is_liuju、update_proposal）", () => {
    // 1. sinceRevision 轻量无变化响应
    const unchanged = normalizeMahjongSnapshot({ unchanged: true, revision: 12 });
    assert.deepEqual(unchanged, { unchanged: true, revision: 12 });

    // 2. 完整快照：根级 pending_claims / my_claim / claimable / token_invalidated / is_liuju / can_direct_void / parent_proposal_id
    const snap = normalizeMahjongSnapshot({
        game: { id: 9, name: "测试桌", record_mode: "multi_confirm", seat_count: 4, initial_buy_in: 100, status: "active", revision: 3 },
        viewer: { kind: "spectator", seat_index: null, can_manage: false, can_act: false, token_invalidated: true },
        players: [
            { seat_index: 0, name: "房主", is_owner: true, initial_buy_in: 100, rebuy_total: 0, total_buy_in: 100, current_chips: 100, net_profit: 0 },
            { seat_index: 1, name: "老王", is_offline_seat: true, initial_buy_in: 100, rebuy_total: 0, total_buy_in: 100, current_chips: 100, net_profit: 0 },
            { seat_index: 2, name: "游客甲", is_guest: true, claimable: true, initial_buy_in: 100, rebuy_total: 0, total_buy_in: 100, current_chips: 100, net_profit: 0 },
        ],
        rounds: [
            { id: 10, round_no: 1, status: "committed", is_liuju: true, can_direct_void: true, events: [{ type: "liuju" }], deltas: [0, 0, 0, 0] },
        ],
        pending_proposal: {
            id: 5,
            proposal_type: "new_round",
            version: 2,
            proposer_seat: 0,
            parent_proposal_id: 4,
            required_count: 4,
            payload: { events: [{ type: "zimo", winner_seat: 0, unit_score: 5 }], deltas: [15, -5, -5, -5] },
            votes: [
                { seat_index: 0, decision: "confirmed", is_proxy: false },
                { seat_index: 1, decision: "confirmed", is_proxy: true, is_offline_seat: true, proxy_reason: "线下席位" },
            ],
        },
        pending_claims: [{ id: 8, seat_index: 2, seat_name: "游客甲", note: "换手机", created_at: "2026-12-16 01:00:00" }],
        my_claim: { id: 8, seat_index: 2, seat_name: "游客甲", status: "pending", note: "换手机", reject_reason: null },
        audit_logs: [{ id: 1, revision: 3, action: "game_reopened", actor_seat: 0, actor_name: "房主", reason: "加打一圈" }],
    });

    assert.equal(snap.viewer.token_invalidated, true);
    assert.equal(snap.players[1].is_offline_seat, true);
    assert.equal(snap.players[1].is_guest, false);
    assert.equal(snap.players[2].claimable, true);
    assert.equal(snap.rounds[0].is_liuju, true);
    assert.equal(snap.rounds[0].can_direct_void, true);
    assert.equal(snap.pending_proposal.version, 2);
    assert.equal(snap.pending_proposal.parent_proposal_id, 4);
    assert.equal(snap.pending_proposal.required_count, 4);
    assert.equal(snap.pending_proposal.confirmed_count, 2);
    assert.equal(snap.pending_proposal.votes[1].is_proxy, true);
    assert.equal(snap.pending_proposal.votes[1].is_offline_seat, true);
    assert.equal(snap.pending_claims.length, 1);
    assert.equal(snap.pending_claims[0].seat_name, "游客甲");
    assert.equal(snap.my_claim.id, 8);
    assert.equal(snap.my_claim.status, "pending");
    assert.equal(AUDIT_ACTION_META.game_reopened.label, "重新打开牌局");
});

test("静态红线守护：四分类指南、滚动声明、禁用裸 100vh、无 PNG 导出与外部二维码", () => {
    // 1. 列表页与详情页必须含 overflowY: "auto" 且不含裸 100vh
    for (const rel of ["pages/MahjongHome.jsx", "pages/MahjongGame.jsx"]) {
        const src = fs.readFileSync(path.join(CLIENT_SRC, rel), "utf8");
        assert.match(src, /overflowY:\s*["']auto["']/, `${rel} 必须声明 overflowY: "auto"`);
        assert.doesNotMatch(src, /100vh/, `${rel} 不得使用裸 100vh`);
    }

    // 2. MahjongGuide 严格遵循四分类顺序
    const guideSrc = fs.readFileSync(path.join(CLIENT_SRC, "components/mahjong/MahjongGuide.jsx"), "utf8");
    const tabsMatch = guideSrc.match(/const\s+MODE_TABS\s*=\s*\[([\s\S]*?)\];/);
    assert.ok(tabsMatch, "MahjongGuide.jsx 必须定义 MODE_TABS");
    const tabs = [...tabsMatch[1].matchAll(/value:\s*["']([^"']+)["']\s*,\s*label:\s*["']([^"']+)["']/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(tabs, [
        ["rules", "游戏规则"],
        ["offline", "线下记分"],
        ["online", "线上对局"],
        ["faq", "常见问题"],
    ]);

    // 2b. MahjongGuide 引用的全部真实流程截图必须存在于 client/public/guide/mahjong/*.jpg
    const shotDir = path.resolve(CLIENT_SRC, "../public/guide/mahjong");
    const shotNames = [...guideSrc.matchAll(/image:\s*["']([^"']+)["']/g)].map((m) => m[1]);
    assert.ok(shotNames.length >= 6, `MahjongGuide 应至少包含 6 张真实截图，当前 ${shotNames.length}`);
    for (const name of shotNames) {
        const imgPath = path.join(shotDir, `${name}.jpg`);
        assert.equal(fs.existsSync(imgPath), true, `缺少指南截图文件: ${imgPath}`);
        assert.ok(fs.statSync(imgPath).size > 5000, `指南截图文件异常过小: ${imgPath}`);
    }

    // 3. 确认已彻底移除 PNG 导出文件，且不存在任何外部二维码接口与番数计算器字段
    assert.equal(fs.existsSync(path.join(CLIENT_SRC, "utils/mahjongExport.js")), false);
    const mahjongFiles = [
        ...fs.readdirSync(path.join(CLIENT_SRC, "components/mahjong")).map((f) => path.join(CLIENT_SRC, "components/mahjong", f)),
        path.join(CLIENT_SRC, "pages/MahjongHome.jsx"),
        path.join(CLIENT_SRC, "pages/MahjongGame.jsx"),
        path.join(CLIENT_SRC, "pages/MahjongPublic.jsx"),
    ];
    for (const file of mahjongFiles) {
        const src = fs.readFileSync(file, "utf8");
        assert.doesNotMatch(src, /api\.qrserver\.com|chart\.googleapis\.com/i, `${file} 不得调用外部二维码接口`);
        assert.doesNotMatch(src, /fanCalcMode|scoreCap|base_score|fan_calc_mode/, `${file} 不得包含已移除的番数/底分/封顶字段`);
        assert.doesNotMatch(src, /toDataURL\(\s*["']image\/png["']\s*\)|mahjongExport/, `${file} 不得包含 PNG 结算图导出代码`);
        assert.doesNotMatch(src, /100vh/, `${file} 不得使用裸 100vh`);
    }
});
