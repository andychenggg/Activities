import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
    FAIL_A_RULES,
    applyOfflineHandResult,
    buildTributeHint,
    createInitialRoundState,
    deriveQuickFinishOrder,
    handOutcome,
    levelLabel,
    normalizeAceRule,
    previewMutationReplay,
    replayHands,
    resolveTributeHint,
    validateFinishOrder,
} from "../guandanScoreRules.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const serverRules = require(path.resolve(__dirname, "../../../../server/guandan-rules.js"));
const serverCards = require(path.resolve(__dirname, "../../../../server/guandan-cards.js"));

const MOCK_SEATS = [
    { seatIndex: 0, displayName: "小明" },
    { seatIndex: 1, displayName: "小红" },
    { seatIndex: 2, displayName: "小刚" },
    { seatIndex: 3, displayName: "小美" },
];

// 生成 0,1,2,3 的全部 24 种排列用于与服务端精确对拍
function allPermutations(items) {
    if (items.length <= 1) return [items.slice()];
    const out = [];
    for (let i = 0; i < items.length; i += 1) {
        const rest = items.slice(0, i).concat(items.slice(i + 1));
        for (const perm of allPermutations(rest)) {
            out.push([items[i], ...perm]);
        }
    }
    return out;
}

test("handOutcome 与 server/guandan-rules.js 在全部 24 种名次排列上 100% 一致", () => {
    const perms = allPermutations([0, 1, 2, 3]);
    assert.equal(perms.length, 24);
    for (const order of perms) {
        const fe = handOutcome(order);
        const be = serverRules.handOutcome(order);
        assert.equal(fe.winnerTeam, be.winnerTeam);
        assert.equal(fe.upgrade, be.upgrade);
        assert.equal(fe.doubleDown, be.doubleDown);
    }
});

test("规则①（keep_a）applyOfflineHandResult 与 server/guandan-rules.js applyHandResult 全量对拍一致", () => {
    const perms = allPermutations([0, 1, 2, 3]);
    const levels = [2, 6, 12, 13, 14];
    for (const l0 of levels) {
        for (const l1 of levels) {
            for (const playingTeam of [0, 1]) {
                for (const order of perms) {
                    const fe = applyOfflineHandResult(
                        { teamLevels: [l0, l1], playingTeam, aceFailCounts: [0, 0] },
                        order,
                        FAIL_A_RULES.KEEP_A,
                    );
                    const be = serverRules.applyHandResult(
                        { teamLevels: [l0, l1], playingTeam },
                        order,
                    );
                    assert.deepEqual(fe.teamLevelsAfter, be.teamLevels);
                    assert.equal(fe.playingTeamAfter, be.playingTeam);
                    assert.equal(fe.winnerTeam, be.winnerTeam);
                    assert.equal(fe.upgrade, be.upgrade);
                    assert.equal(fe.gameWinner, be.gameWinner);
                }
            }
        }
    }
});

test("升级幅度与 A 封顶、下一把打胜方级", () => {
    const init = createInitialRoundState();
    assert.deepEqual(init.teamLevels, [2, 2]);
    assert.equal(init.currentLevel, 2);

    // [0, 2, 1, 3] 双下：0/2 队升 3 → 5，下把打甲队 5
    const h1 = applyOfflineHandResult(init, [0, 2, 1, 3], FAIL_A_RULES.KEEP_A);
    assert.equal(h1.winnerTeam, 0);
    assert.equal(h1.upgrade, 3);
    assert.equal(h1.doubleDown, true);
    assert.deepEqual(h1.teamLevelsAfter, [5, 2]);
    assert.equal(h1.playingTeamAfter, 0);
    assert.equal(h1.nextLevel, 5);

    // [0, 1, 2, 3] 队友三游：升 2 → 7
    const h2 = applyOfflineHandResult(
        { teamLevels: h1.teamLevelsAfter, playingTeam: h1.playingTeamAfter, aceFailCounts: h1.aceFailCountsAfter },
        [0, 1, 2, 3],
        FAIL_A_RULES.KEEP_A,
    );
    assert.equal(h2.upgrade, 2);
    assert.deepEqual(h2.teamLevelsAfter, [7, 2]);

    // [1, 0, 2, 3] 乙队头游+队友末游：乙队升 1 → 3，下把打乙队 3
    const h3 = applyOfflineHandResult(
        { teamLevels: h2.teamLevelsAfter, playingTeam: h2.playingTeamAfter, aceFailCounts: h2.aceFailCountsAfter },
        [1, 0, 2, 3],
        FAIL_A_RULES.KEEP_A,
    );
    assert.equal(h3.winnerTeam, 1);
    assert.equal(h3.upgrade, 1);
    assert.deepEqual(h3.teamLevelsAfter, [7, 3]);
    assert.equal(h3.playingTeamAfter, 1);
    assert.equal(h3.nextLevel, 3);

    // K(13) 双下 +3，以 A(14) 封顶且该把尚未过 A
    const cap = applyOfflineHandResult(
        { teamLevels: [13, 10], playingTeam: 0, aceFailCounts: [0, 0] },
        [0, 2, 1, 3],
        FAIL_A_RULES.KEEP_A,
    );
    assert.deepEqual(cap.teamLevelsAfter, [14, 10]);
    assert.equal(cap.gameWinner, null);
    assert.equal(levelLabel(cap.nextLevel), "A");

    // 乙队在甲队已到 A 但本把打乙队 10 级时被甲队双下：甲队本把打的不是自己的 A，不能直接过 A，下把才开始打甲队 A
    const notPlayingOwnAce = applyOfflineHandResult(
        { teamLevels: [14, 10], playingTeam: 1, aceFailCounts: [0, 0] },
        [0, 2, 1, 3],
        FAIL_A_RULES.KEEP_A,
    );
    assert.equal(notPlayingOwnAce.wasPlayingAce, false);
    assert.equal(notPlayingOwnAce.passedAce, false);
    assert.equal(notPlayingOwnAce.gameWinner, null);
    assert.deepEqual(notPlayingOwnAce.teamLevelsAfter, [14, 10]);
    assert.equal(notPlayingOwnAce.playingTeamAfter, 0);
    assert.equal(notPlayingOwnAce.nextLevel, 14);
});

test("名次合法性校验与快捷选人推导（同队直达完成 vs 不同队需选三游）", () => {
    assert.equal(validateFinishOrder([0, 2, 1, 3]).valid, true);
    assert.equal(validateFinishOrder([0, 0, 1, 2]).valid, false);
    assert.equal(validateFinishOrder([0, 1, 2]).valid, false);
    assert.equal(validateFinishOrder([0, 1, 2, 4]).valid, false);

    // 只点头游和二游，同队（0 和 2）自动完成
    const sameTeam = deriveQuickFinishOrder([0, 2]);
    assert.equal(sameTeam.complete, true);
    assert.equal(sameTeam.sameTeamTopTwo, true);
    assert.equal(sameTeam.canExpandRest, true);
    assert.deepEqual(sameTeam.order, [0, 2, 1, 3]);
    assert.deepEqual(sameTeam.autoFilled, [1, 3]);

    // 展开模式下即使同队也允许继续指定三游
    const sameTeamExpanded = deriveQuickFinishOrder([0, 2], { expanded: true });
    assert.equal(sameTeamExpanded.complete, false);
    assert.equal(sameTeamExpanded.nextRankIndex, 2);

    const sameTeamExpandedDone = deriveQuickFinishOrder([0, 2, 3], { expanded: true });
    assert.equal(sameTeamExpandedDone.complete, true);
    assert.deepEqual(sameTeamExpandedDone.order, [0, 2, 3, 1]);

    // 头游与二游不同队（0 和 1）：必须继续点三游
    const diffTeam = deriveQuickFinishOrder([0, 1]);
    assert.equal(diffTeam.complete, false);
    assert.equal(diffTeam.sameTeamTopTwo, false);
    assert.equal(diffTeam.nextRankIndex, 2);

    // 点完三游后末游自动补齐
    const diffTeamDone = deriveQuickFinishOrder([0, 1, 3]);
    assert.equal(diffTeamDone.complete, true);
    assert.deepEqual(diffTeamDone.order, [0, 1, 3, 2]);
    assert.deepEqual(diffTeamDone.autoFilled, [2]);
});

test("规则①（keep_a）：打 A 过 A、头游队友末游不过 A、连续失败 10 次仍是 A", () => {
    // 队友二游过 A
    const pass2 = applyOfflineHandResult(
        { teamLevels: [14, 8], playingTeam: 0, aceFailCounts: [0, 0] },
        [0, 2, 1, 3],
        FAIL_A_RULES.KEEP_A,
    );
    assert.equal(pass2.passedAce, true);
    assert.equal(pass2.gameWinner, 0);

    // 队友三游过 A
    const pass3 = applyOfflineHandResult(
        { teamLevels: [14, 8], playingTeam: 0, aceFailCounts: [0, 0] },
        [2, 1, 0, 3],
        FAIL_A_RULES.KEEP_A,
    );
    assert.equal(pass3.passedAce, true);
    assert.equal(pass3.gameWinner, 0);

    // 头游但队友末游 → 不过 A，仍是 A，失败 10 次也不退回
    let state = { teamLevels: [14, 2], playingTeam: 0, aceFailCounts: [0, 0] };
    for (let i = 0; i < 10; i += 1) {
        const res = applyOfflineHandResult(state, [0, 1, 3, 2], FAIL_A_RULES.KEEP_A);
        assert.equal(res.passedAce, false);
        assert.equal(res.aceFailed, true);
        assert.equal(res.aceFailReason, "partner_last");
        assert.equal(res.aceResetToTwo, false);
        assert.equal(res.gameWinner, null);
        assert.equal(res.teamLevelsAfter[0], 14);
        assert.equal(res.aceFailCountsAfter[0], i + 1);
        assert.equal(res.playingTeamAfter, 0);
        state = {
            teamLevels: res.teamLevelsAfter,
            playingTeam: res.playingTeamAfter,
            aceFailCounts: res.aceFailCountsAfter,
        };
    }
    assert.equal(state.teamLevels[0], 14);
    assert.equal(state.aceFailCounts[0], 10);
});

test("规则②（reset_to_2）：混合两种失败第 1/2 次仍 A，第 3 次退回 2 且清零，下把打胜方级", () => {
    const state = { teamLevels: [14, 5], playingTeam: 0, aceFailCounts: [0, 0] };

    // 第 1 次打 A 失败：甲队头游但队友末游
    const f1 = applyOfflineHandResult(state, [0, 1, 3, 2], FAIL_A_RULES.RESET_TO_2);
    assert.equal(f1.aceFailed, true);
    assert.equal(f1.aceFailReason, "partner_last");
    assert.equal(f1.aceFailCountReached, 1);
    assert.equal(f1.aceResetToTwo, false);
    assert.deepEqual(f1.teamLevelsAfter, [14, 5]);
    assert.deepEqual(f1.aceFailCountsAfter, [1, 0]);
    assert.equal(f1.playingTeamAfter, 0);

    // 第 2 次打 A 失败：乙队头游+队友三游（乙队 5→7，甲队记第 2 次失败仍为 A，下把打乙队 7）
    const f2 = applyOfflineHandResult(
        { teamLevels: f1.teamLevelsAfter, playingTeam: f1.playingTeamAfter, aceFailCounts: f1.aceFailCountsAfter },
        [1, 0, 3, 2],
        FAIL_A_RULES.RESET_TO_2,
    );
    assert.equal(f2.aceFailed, true);
    assert.equal(f2.aceFailReason, "opponent_won");
    assert.equal(f2.aceFailCountReached, 2);
    assert.equal(f2.aceResetToTwo, false);
    assert.deepEqual(f2.teamLevelsAfter, [14, 7]);
    assert.deepEqual(f2.aceFailCountsAfter, [2, 0]);
    assert.equal(f2.playingTeamAfter, 1);
    assert.equal(f2.nextLevel, 7);

    // 中间插一把打乙队 7，甲队双下抢回发球权（不计打 A 失败也不直接过 A，甲队失败数仍为 2）
    const reclaim = applyOfflineHandResult(
        { teamLevels: f2.teamLevelsAfter, playingTeam: f2.playingTeamAfter, aceFailCounts: f2.aceFailCountsAfter },
        [0, 2, 1, 3],
        FAIL_A_RULES.RESET_TO_2,
    );
    assert.equal(reclaim.wasPlayingAce, false);
    assert.equal(reclaim.passedAce, false);
    assert.deepEqual(reclaim.teamLevelsAfter, [14, 7]);
    assert.deepEqual(reclaim.aceFailCountsAfter, [2, 0]);
    assert.equal(reclaim.playingTeamAfter, 0);

    // 第 3 次打 A 失败（头游队友末游）→ 退回 2 且清零，下把照常打本把胜方（甲队）的级 = 2
    const f3a = applyOfflineHandResult(
        { teamLevels: reclaim.teamLevelsAfter, playingTeam: reclaim.playingTeamAfter, aceFailCounts: reclaim.aceFailCountsAfter },
        [0, 1, 3, 2],
        FAIL_A_RULES.RESET_TO_2,
    );
    assert.equal(f3a.aceFailed, true);
    assert.equal(f3a.aceFailCountReached, 3);
    assert.equal(f3a.aceResetToTwo, true);
    assert.deepEqual(f3a.teamLevelsAfter, [2, 7]);
    assert.deepEqual(f3a.aceFailCountsAfter, [0, 0]);
    assert.equal(f3a.playingTeamAfter, 0);
    assert.equal(f3a.nextLevel, 2);

    // 若第 3 次打 A 失败是因为乙队拿头游（双下 7→10），甲队退回 2 且清零，下把照常打本把胜方（乙队）的级 = 10
    const f3b = applyOfflineHandResult(
        { teamLevels: reclaim.teamLevelsAfter, playingTeam: reclaim.playingTeamAfter, aceFailCounts: reclaim.aceFailCountsAfter },
        [1, 3, 0, 2],
        FAIL_A_RULES.RESET_TO_2,
    );
    assert.equal(f3b.aceResetToTwo, true);
    assert.deepEqual(f3b.teamLevelsAfter, [2, 10]);
    assert.deepEqual(f3b.aceFailCountsAfter, [0, 0]);
    assert.equal(f3b.playingTeamAfter, 1);
    assert.equal(f3b.nextLevel, 10);
});

test("从头重放、改/作废中间把与过 A 冲突拦截（HANDS_AFTER_GAME_WIN）", () => {
    const hands = [
        { id: 1, handNumber: 1, status: "active", rankings: [0, 2, 1, 3] },
        { id: 2, handNumber: 2, status: "active", rankings: [0, 2, 1, 3] },
        { id: 3, handNumber: 3, status: "active", rankings: [0, 2, 1, 3] },
        { id: 4, handNumber: 4, status: "active", rankings: [0, 2, 1, 3] },
        { id: 5, handNumber: 5, status: "active", rankings: [0, 1, 3, 2] },
        { id: 6, handNumber: 6, status: "active", rankings: [1, 3, 0, 2] },
    ];

    const base = replayHands(hands, FAIL_A_RULES.RESET_TO_2, MOCK_SEATS);
    assert.equal(base.valid, true);
    assert.deepEqual(base.finalState.teamLevels, [14, 5]);
    assert.deepEqual(base.finalState.aceFailCounts, [2, 0]);
    assert.equal(base.finalState.playingTeam, 1);
    assert.equal(base.finalState.gameWinner, null);

    // 改第 2 把为乙队赢 [1,3,0,2]：手算 h1 甲2→5; h2 乙2→5; h3 甲5→8; h4 甲8→11; h5 甲11→12; h6 乙5→8
    const editMid = previewMutationReplay(
        hands,
        { type: "edit_hand", targetHandId: 2, rankings: [1, 3, 0, 2] },
        FAIL_A_RULES.RESET_TO_2,
        MOCK_SEATS,
    );
    assert.equal(editMid.valid, true);
    assert.deepEqual(editMid.after.finalState.teamLevels, [12, 8]);
    assert.deepEqual(editMid.after.finalState.aceFailCounts, [0, 0]);

    // 作废第 5 把：h4 后甲在 A，h6 变成甲打 A 被乙双下 → 乙 2→5，甲失败 1 次
    const voidH5 = previewMutationReplay(
        hands,
        { type: "void_hand", targetHandId: 5 },
        FAIL_A_RULES.RESET_TO_2,
        MOCK_SEATS,
    );
    assert.equal(voidH5.valid, true);
    assert.deepEqual(voidH5.after.finalState.teamLevels, [14, 5]);
    assert.deepEqual(voidH5.after.finalState.aceFailCounts, [1, 0]);

    // 改第 5 把为 [0,2,1,3]（甲队在第 5 把过 A 获胜），但第 6 把仍然存在 → 必须拦截 HANDS_AFTER_GAME_WIN
    const conflictEdit = previewMutationReplay(
        hands,
        { type: "edit_hand", targetHandId: 5, rankings: [0, 2, 1, 3] },
        FAIL_A_RULES.RESET_TO_2,
        MOCK_SEATS,
    );
    assert.equal(conflictEdit.valid, false);
    assert.equal(conflictEdit.conflict?.code, "HANDS_AFTER_GAME_WIN");
    assert.equal(conflictEdit.conflict?.winHandNumber, 5);
    assert.equal(conflictEdit.conflict?.extraHandNumber, 6);
    assert.match(conflictEdit.conflict?.message || "", /第 5 把已过 A 结束本局/);
});

test("下把进贡、抗贡与先出提示：双下、队友三游单下、头游末游同队（对方三游单贡）及服务端全排列对拍", () => {
    // 1. 双下（1+2 vs 3+4，升 3 级）：三游小红、末游小美 → 头游小明（最大牌）、二游小刚（次大牌）
    const doubleHint = buildTributeHint([0, 2, 1, 3], MOCK_SEATS);
    assert.equal(doubleHint.type, "double");
    assert.equal(doubleHint.upgrade, 3);
    assert.equal(doubleHint.payerRule, "double_down");
    assert.deepEqual(doubleHint.payerSeats, [1, 3]);
    assert.deepEqual(doubleHint.receiverSeats, [0, 2]);
    assert.equal(doubleHint.firstLeadSeat, null);
    assert.equal(doubleHint.antiLeadSeat, 0);
    assert.match(doubleHint.text, /下把双贡：三游 小红、末游 小美 → 头游 小明（最大牌）、二游 小刚（次大牌）/);
    assert.match(doubleHint.text, /还贡后由进贡最大牌的一方先出/);
    assert.match(doubleHint.antiTributeText, /三游 小红 与末游 小美 合计持两张大王即抗贡免进贡/);
    assert.match(doubleHint.antiTributeText, /改由上把头游 小明 先出/);

    // 2. 队友三游（1+3 vs 2+4，升 2 级）：末游小美向头游小明单贡
    const single2 = buildTributeHint([0, 1, 2, 3], MOCK_SEATS);
    assert.equal(single2.type, "single");
    assert.equal(single2.upgrade, 2);
    assert.equal(single2.payerRule, "fourth_to_first");
    assert.deepEqual(single2.payerSeats, [3]);
    assert.deepEqual(single2.receiverSeats, [0]);
    assert.equal(single2.firstLeadSeat, 3);
    assert.equal(single2.antiLeadSeat, 0);
    assert.match(single2.text, /下把单贡：末游 小美 → 头游 小明；还贡后由末游 小美 先出/);
    assert.match(single2.antiTributeText, /仅末游 小美 本人持两张大王时抗贡免进贡，改由上把头游 小明 先出/);

    // 3. 头游和末游同队（1+4 vs 2+3，升 1 级）：由对方三游（输方最末）向头游单贡，仅对方三游本人两张大王抗贡
    const single1Team0 = buildTributeHint([0, 1, 3, 2], MOCK_SEATS);
    assert.equal(single1Team0.type, "single");
    assert.equal(single1Team0.upgrade, 1);
    assert.equal(single1Team0.payerRule, "opponent_third_to_first");
    assert.deepEqual(single1Team0.payerSeats, [3]);
    assert.deepEqual(single1Team0.receiverSeats, [0]);
    assert.equal(single1Team0.firstLeadSeat, 3);
    assert.equal(single1Team0.antiLeadSeat, 0);
    assert.match(single1Team0.text, /下把单贡：对方三游 小美（输方最末） → 头游 小明；还贡后由对方三游 小美 先出/);
    assert.match(single1Team0.antiTributeText, /仅对方三游 小美 本人持两张大王时抗贡免进贡，改由上把头游 小明 先出/);

    // 乙队头游+末游同队（升 1 级）：[1, 0, 2, 3] → 对方三游为 2 号位（小刚），向头游 1 号位（小红）单贡
    const single1Team1 = buildTributeHint([1, 0, 2, 3], MOCK_SEATS);
    assert.equal(single1Team1.type, "single");
    assert.equal(single1Team1.upgrade, 1);
    assert.equal(single1Team1.payerRule, "opponent_third_to_first");
    assert.deepEqual(single1Team1.payerSeats, [2]);
    assert.deepEqual(single1Team1.receiverSeats, [1]);
    assert.equal(single1Team1.firstLeadSeat, 2);
    assert.equal(single1Team1.antiLeadSeat, 1);
    assert.match(single1Team1.text, /对方三游 小刚（输方最末） → 头游 小红/);
    assert.match(single1Team1.text, /还贡后由对方三游 小刚 先出/);
    assert.match(single1Team1.antiTributeText, /仅对方三游 小刚 本人持两张大王时抗贡免进贡/);
    assert.match(single1Team1.antiTributeText, /改由上把头游 小红 先出/);

    // 验证头游+末游同队抗贡判定与服务端 planTribute 100% 一致：
    const bigJoker0 = serverCards.cardId(serverCards.RANK_BIG_JOKER, 0, 0);
    const bigJoker1 = serverCards.cardId(serverCards.RANK_BIG_JOKER, 0, 1);
    const onlyOpponentThird = serverRules.planTribute([0, 1, 3, 2], [[], [], [], [bigJoker0, bigJoker1]], 2);
    assert.equal(onlyOpponentThird.anti, true);
    assert.deepEqual(onlyOpponentThird.payers, [3]);
    const splitLosers = serverRules.planTribute([0, 1, 3, 2], [[], [bigJoker0], [], [bigJoker1]], 2);
    assert.equal(splitLosers.anti, false);
    const winnerPartnerLast = serverRules.planTribute([0, 1, 3, 2], [[], [], [bigJoker0, bigJoker1], []], 2);
    assert.equal(winnerPartnerLast.anti, false);

    // 全部 24 种名次排列与服务端 planTribute 精确对拍（含顺序）
    for (const order of allPermutations([0, 1, 2, 3])) {
        const fe = buildTributeHint(order, MOCK_SEATS);
        const be = serverRules.planTribute(order, [[], [], [], []], 2);
        assert.deepEqual(fe.payerSeats, be.payers);
        assert.deepEqual(fe.receiverSeats, be.receivers);
    }

    // resolveTributeHint 优先按合法名次计算完整提示，无名次时回退服务端提示
    const resolvedFromRankings = resolveTributeHint({
        rankings: [0, 1, 3, 2],
        seats: MOCK_SEATS,
        serverHint: { type: "single", text: "旧简略文案" },
    });
    assert.equal(resolvedFromRankings.payerRule, "opponent_third_to_first");
    assert.match(resolvedFromRankings.text, /对方三游 小美/);
    assert.match(resolvedFromRankings.antiTributeText, /仅对方三游 小美 本人持两张大王/);

    const resolvedFallback = resolveTributeHint({
        rankings: null,
        seats: MOCK_SEATS,
        serverHint: { type: "single", text: "服务端兜底文案" },
    });
    assert.equal(resolvedFallback.text, "服务端兜底文案");

    const ended = buildTributeHint([0, 2, 1, 3], MOCK_SEATS, { gameWinner: 0 });
    assert.equal(ended.type, "none");
    assert.equal(ended.ended, true);
    assert.match(ended.text, /过 A 结束/);
});

test("打 A 规则枚举归一化严格对齐后端 keep_a / reset_to_2", () => {
    assert.equal(normalizeAceRule("keep_a"), FAIL_A_RULES.KEEP_A);
    assert.equal(normalizeAceRule("keep_ace"), FAIL_A_RULES.KEEP_A);
    assert.equal(normalizeAceRule("reset_to_2"), FAIL_A_RULES.RESET_TO_2);
    assert.equal(normalizeAceRule("reset_after_3"), FAIL_A_RULES.RESET_TO_2);
});
