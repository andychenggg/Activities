// 掼蛋线下记分纯规则与全量重放引擎单测（覆盖验收标准 1-3、6-8、13）。
const test = require('node:test');
const assert = require('node:assert/strict');
const {
    ACE_LEVEL,
    ScoreRuleError,
    applyOfflineHandResult,
    buildTributeHint,
    initialRoundState,
    previewProposal,
    replayRound,
    validateRankings,
} = require('../guandan-score-rules');
const { handOutcome, planTribute } = require('../guandan-rules');

const NAMES = { 0: '甲一', 1: '乙一', 2: '甲二', 3: '乙二' };

test('名次校验：仅接受 0/1/2/3 完整四席排列，非法名次抛 400 INVALID_RANKINGS', () => {
    assert.deepEqual(validateRankings([0, 2, 1, 3]), [0, 2, 1, 3]);
    assert.deepEqual(validateRankings([3, 1, 2, 0]), [3, 1, 2, 0]);

    const invalidCases = [
        null,
        undefined,
        [],
        [0, 2],
        [0, 1, 2],
        [0, 1, 2, 3, 0],
        [0, 0, 1, 2],
        [0, 1, 2, 4],
        [-1, 0, 1, 2],
        [0, 1, 2, '3'],
        [0, 1, 2, 2.5],
    ];
    for (const bad of invalidCases) {
        assert.throws(
            () => validateRankings(bad),
            err => err instanceof ScoreRuleError && err.status === 400 && err.code === 'INVALID_RANKINGS',
        );
    }
});

test('验收 1 & 2：开局双 2 第一把打 2；双下升 3 到 5、升 2、升 1、下把打胜方级', () => {
    const start = initialRoundState();
    assert.deepEqual(start.teamLevels, [2, 2]);
    assert.equal(start.currentPlayTeam, 0);
    assert.equal(start.currentPlayLevel, 2);

    // [0,2,1,3] 双下：甲队从 2 升到 5，下把打甲队 5
    const h1 = applyOfflineHandResult(start, [0, 2, 1, 3], 'keep_a', NAMES);
    assert.equal(h1.handDelta.winnerTeam, 0);
    assert.equal(h1.handDelta.upgrade, 3);
    assert.equal(h1.handDelta.doubleDown, true);
    assert.deepEqual(h1.nextState.teamLevels, [5, 2]);
    assert.equal(h1.nextState.currentPlayTeam, 0);
    assert.equal(h1.nextState.currentPlayLevel, 5);

    // [0,1,2,3] 队友三游：升 2 到 7
    const h2 = applyOfflineHandResult(h1.nextState, [0, 1, 2, 3], 'keep_a', NAMES);
    assert.equal(h2.handDelta.upgrade, 2);
    assert.equal(h2.handDelta.doubleDown, false);
    assert.deepEqual(h2.nextState.teamLevels, [7, 2]);

    // [1,0,2,3] 乙队头游、队友末游：乙队升 1 到 3，下把打乙队 3
    const h3 = applyOfflineHandResult(h2.nextState, [1, 0, 2, 3], 'keep_a', NAMES);
    assert.equal(h3.handDelta.winnerTeam, 1);
    assert.equal(h3.handDelta.upgrade, 1);
    assert.deepEqual(h3.nextState.teamLevels, [7, 3]);
    assert.equal(h3.nextState.currentPlayTeam, 1);
    assert.equal(h3.nextState.currentPlayLevel, 3);

    // [0,1,3,2] 甲队头游、队友末游：甲队升 1 到 8，下把打甲队 8
    const h4 = applyOfflineHandResult(h3.nextState, [0, 1, 3, 2], 'keep_a', NAMES);
    assert.equal(h4.handDelta.winnerTeam, 0);
    assert.equal(h4.handDelta.upgrade, 1);
    assert.deepEqual(h4.nextState.teamLevels, [8, 3]);
    assert.equal(h4.nextState.currentPlayTeam, 0);
    assert.equal(h4.nextState.currentPlayLevel, 8);
});

test('验收 6：规则①（keep_a）过 A 判定，头游队友末游不过 A 仍打 A，失败 10 次仍是 A', () => {
    // 准备：甲队从 2 连续双下 4 把升至 A（2→5→8→11→14）
    const toAce = [
        { id: 1, handNumber: 1, rankings: [0, 2, 1, 3], status: 'active' },
        { id: 2, handNumber: 2, rankings: [0, 2, 1, 3], status: 'active' },
        { id: 3, handNumber: 3, rankings: [0, 2, 1, 3], status: 'active' },
        { id: 4, handNumber: 4, rankings: [0, 2, 1, 3], status: 'active' },
    ];
    const atAce = replayRound(toAce, { failARule: 'keep_a', seatNameMap: NAMES });
    assert.equal(atAce.team0Level, ACE_LEVEL);
    assert.equal(atAce.currentPlayTeam, 0);
    assert.equal(atAce.status, 'playing');

    // 打 A 头游但队友末游 → 不过 A，仍是 A，继续打 A
    const failOnce = replayRound([
        ...toAce,
        { id: 5, handNumber: 5, rankings: [0, 1, 3, 2], status: 'active' },
    ], { failARule: 'keep_a', seatNameMap: NAMES });
    assert.equal(failOnce.status, 'playing');
    assert.equal(failOnce.team0Level, ACE_LEVEL);
    assert.equal(failOnce.currentPlayTeam, 0);
    assert.equal(failOnce.team0FailACount, 1);
    assert.equal(failOnce.hands[4].passedA, false);
    assert.equal(failOnce.hands[4].resetTo2, false);

    // 规则①下连续打 A 失败 10 次，依然停在 A 不退回 2
    const tenFails = [...toAce];
    for (let i = 0; i < 10; i += 1) {
        tenFails.push({ id: 10 + i, handNumber: 5 + i, rankings: [0, 1, 3, 2], status: 'active' });
    }
    const afterTen = replayRound(tenFails, { failARule: 'keep_a', seatNameMap: NAMES });
    assert.equal(afterTen.status, 'playing');
    assert.equal(afterTen.team0Level, ACE_LEVEL);
    assert.equal(afterTen.team0FailACount, 10);
    assert.equal(afterTen.hands.every(h => !h.resetTo2), true);

    // 打 A 头游且队友非末游（三游）→ 过 A 获胜
    const winRound = replayRound([
        ...tenFails,
        { id: 99, handNumber: 15, rankings: [0, 1, 2, 3], status: 'active' },
    ], { failARule: 'keep_a', seatNameMap: NAMES });
    assert.equal(winRound.status, 'finished');
    assert.equal(winRound.winnerTeam, 0);
    assert.equal(winRound.finishReason, 'passed_a');
    assert.equal(winRound.hands[winRound.hands.length - 1].passedA, true);
});

test('验收 7：规则②（reset_to_2）混合两种失败累计 3 次退回 2，打对方级数不计失败，下把打本把胜方级', () => {
    // 升到甲队 A (14)、乙队 2
    const base = [
        { id: 1, handNumber: 1, rankings: [0, 2, 1, 3], status: 'active' }, // 5, 2
        { id: 2, handNumber: 2, rankings: [0, 2, 1, 3], status: 'active' }, // 8, 2
        { id: 3, handNumber: 3, rankings: [0, 2, 1, 3], status: 'active' }, // 11, 2
        { id: 4, handNumber: 4, rankings: [0, 2, 1, 3], status: 'active' }, // 14(A), 2，下把打甲 A
    ];

    // 场景 A：第 1 次失败（本队头游队友末游）、第 2 次失败（对方头游）、打对方级数（不增加甲失败）、抢回打甲 A 后第 3 次失败（对方头游）→ 退回 2，下把打乙队级
    const handsA = [
        ...base,
        { id: 5, handNumber: 5, rankings: [0, 1, 3, 2], status: 'active' }, // 甲打 A 失败 #1 → 留 A，下把打甲 A
        { id: 6, handNumber: 6, rankings: [1, 0, 2, 3], status: 'active' }, // 甲打 A 失败 #2（乙头游升 1 到 3）→ 留 A，下把打乙 3
        { id: 7, handNumber: 7, rankings: [1, 0, 2, 3], status: 'active' }, // 打的是乙 3（非甲 A），乙升 1 到 4，甲失败数保持 2
        { id: 8, handNumber: 8, rankings: [0, 1, 3, 2], status: 'active' }, // 打的是乙 4，甲抢回胜方（A 封顶），下把重新打甲 A，甲失败数仍为 2
        { id: 9, handNumber: 9, rankings: [1, 0, 3, 2], status: 'active' }, // 甲打 A 失败 #3（乙升 2 到 6）→ 甲退回 2、失败清零，下把打乙 6
    ];
    const replayA = replayRound(handsA, { failARule: 'reset_to_2', seatNameMap: NAMES });
    assert.equal(replayA.hands[4].teamLevelsAfter[0], ACE_LEVEL);
    assert.equal(replayA.hands[4].failACountsAfter[0], 1);
    assert.equal(replayA.hands[5].teamLevelsAfter[0], ACE_LEVEL);
    assert.equal(replayA.hands[5].failACountsAfter[0], 2);
    assert.equal(replayA.hands[6].failedATeam, null);
    assert.equal(replayA.hands[6].failACountsAfter[0], 2);
    assert.equal(replayA.hands[7].failedATeam, null);
    assert.equal(replayA.hands[7].failACountsAfter[0], 2);
    // 第 9 把触发退回 2
    assert.equal(replayA.hands[8].failedATeam, 0);
    assert.equal(replayA.hands[8].failACountAfter, 3);
    assert.equal(replayA.hands[8].resetTo2, true);
    assert.deepEqual(replayA.hands[8].teamLevelsAfter, [2, 6]);
    assert.deepEqual(replayA.hands[8].failACountsAfter, [0, 0]);
    assert.equal(replayA.currentPlayTeam, 1);
    assert.equal(replayA.currentPlayLevel, 6);

    // 场景 B：第 3 次失败由“本队头游队友末游”触发 → 退回 2，本把胜方仍为甲队，下把打甲队退回后的 2
    const handsB = [
        ...base,
        { id: 5, handNumber: 5, rankings: [0, 1, 3, 2], status: 'active' }, // #1
        { id: 6, handNumber: 6, rankings: [0, 1, 3, 2], status: 'active' }, // #2
        { id: 7, handNumber: 7, rankings: [0, 1, 3, 2], status: 'active' }, // #3 → 退回 2，胜方仍是甲队，下把打甲 2
    ];
    const replayB = replayRound(handsB, { failARule: 'reset_to_2', seatNameMap: NAMES });
    assert.equal(replayB.team0Level, 2);
    assert.equal(replayB.team0FailACount, 0);
    assert.equal(replayB.currentPlayTeam, 0);
    assert.equal(replayB.currentPlayLevel, 2);
    assert.equal(replayB.hands[6].resetTo2, true);
});

test('验收 8：改/作废中间把全量重放；过 A 后仍有记录一律拒绝 400 HANDS_AFTER_GAME_WIN', () => {
    const hands = [
        { id: 1, handNumber: 1, rankings: [0, 2, 1, 3], status: 'active' }, // 5, 2
        { id: 2, handNumber: 2, rankings: [0, 2, 1, 3], status: 'active' }, // 8, 2
        { id: 3, handNumber: 3, rankings: [0, 2, 1, 3], status: 'active' }, // 11, 2
        { id: 4, handNumber: 4, rankings: [0, 2, 1, 3], status: 'active' }, // 14(A), 2
        { id: 5, handNumber: 5, rankings: [0, 1, 3, 2], status: 'active' }, // 打 A 不过（队友末游）
        { id: 6, handNumber: 6, rankings: [1, 0, 2, 3], status: 'active' }, // 乙队升 1 到 3
    ];

    // 把第 5 把改成 [0,2,1,3]（过 A），但后面还有第 6 把 → 拒绝 400 HANDS_AFTER_GAME_WIN
    assert.throws(
        () => previewProposal(hands, { type: 'edit_hand', targetHandId: 5, rankings: [0, 2, 1, 3] }, { failARule: 'keep_a', seatNameMap: NAMES }),
        err => err instanceof ScoreRuleError && err.status === 400 && err.code === 'HANDS_AFTER_GAME_WIN',
    );

    // 先把第 6 把作废后，再把第 5 把改成过 A → 允许且正确结束
    const handsWith6Voided = hands.map(h => (h.id === 6 ? { ...h, status: 'voided' } : h));
    const okPreview = previewProposal(handsWith6Voided, { type: 'edit_hand', targetHandId: 5, rankings: [0, 2, 1, 3] }, { failARule: 'keep_a', seatNameMap: NAMES });
    assert.equal(okPreview.preview.after.roundStatus, 'finished');
    assert.equal(okPreview.preview.after.winnerTeam, 0);

    // 修改第 1 把为乙队双下，后续全量重放全部重新计算
    const edited1 = previewProposal(hands, { type: 'edit_hand', targetHandId: 1, rankings: [1, 3, 0, 2] }, { failARule: 'keep_a', seatNameMap: NAMES });
    assert.equal(edited1.preview.affectedHandCount, 6);
    assert.equal(edited1.preview.after.team0Level, 12); // 第 2/3/4 把甲双下 2->5->8->11，第 5 把甲升 1->12，第 6 把乙升 1->6
    assert.equal(edited1.preview.after.team1Level, 6);
});

test('验收 13：下一把进贡方向提示与线上 planTribute 完全一致（双下、队友三游、头游末游同队对方三游进贡、结束无进贡）', () => {
    // 尚未录第一把：空提示
    assert.deepEqual(buildTributeHint(null, NAMES), { type: 'none', payers: [], receivers: [], text: '' });

    // 双下 [0,2,1,3]（甲队双下）与 [1,3,0,2]（乙队双下）
    const dbl0 = buildTributeHint([0, 2, 1, 3], NAMES);
    assert.equal(dbl0.type, 'double');
    assert.deepEqual(dbl0.payers.map(p => p.seatIndex), [1, 3]);
    assert.deepEqual(dbl0.receivers.map(r => r.seatIndex), [0, 2]);
    assert.match(dbl0.text, /下把双贡：乙一、乙二 → 甲一（大牌）、甲二（小牌）/);

    const dbl1 = buildTributeHint([1, 3, 0, 2], NAMES);
    assert.equal(dbl1.type, 'double');
    assert.deepEqual(dbl1.payers.map(p => p.seatIndex), [0, 2]);
    assert.deepEqual(dbl1.receivers.map(r => r.seatIndex), [1, 3]);
    assert.match(dbl1.text, /下把双贡：甲一、甲二 → 乙一（大牌）、乙二（小牌）/);

    // 队友三游（升 2 级）：输方末游 → 头游
    const singleUpgrade2A = buildTributeHint([0, 1, 2, 3], NAMES);
    assert.equal(singleUpgrade2A.type, 'single');
    assert.deepEqual(singleUpgrade2A.payers.map(p => p.seatIndex), [3]);
    assert.deepEqual(singleUpgrade2A.receivers.map(r => r.seatIndex), [0]);
    assert.match(singleUpgrade2A.text, /下把单贡：乙二 → 甲一/);

    const singleUpgrade2B = buildTributeHint([1, 0, 3, 2], NAMES);
    assert.equal(singleUpgrade2B.type, 'single');
    assert.deepEqual(singleUpgrade2B.payers.map(p => p.seatIndex), [2]);
    assert.deepEqual(singleUpgrade2B.receivers.map(r => r.seatIndex), [1]);
    assert.match(singleUpgrade2B.text, /下把单贡：甲二 → 乙一/);

    // 头游与末游同队（升 1 级）：由对方三游（输方最后出完者）向头游进贡
    const sameTeamFirstLastCases = [
        { order: [0, 1, 3, 2], payer: 3, receiver: 0, text: '下把单贡：乙二 → 甲一' },
        { order: [1, 0, 2, 3], payer: 2, receiver: 1, text: '下把单贡：甲二 → 乙一' },
        { order: [2, 3, 1, 0], payer: 1, receiver: 2, text: '下把单贡：乙一 → 甲二' },
        { order: [3, 2, 0, 1], payer: 0, receiver: 3, text: '下把单贡：甲一 → 乙二' },
    ];
    for (const c of sameTeamFirstLastCases) {
        const hint = buildTributeHint(c.order, NAMES);
        assert.equal(hint.type, 'single', `order ${c.order} 应为单贡`);
        assert.deepEqual(hint.payers.map(p => p.seatIndex), [c.payer], `order ${c.order} 进贡方应为对方三游 ${c.payer}`);
        assert.deepEqual(hint.receivers.map(r => r.seatIndex), [c.receiver], `order ${c.order} 收贡方应为头游 ${c.receiver}`);
        assert.equal(hint.text, c.text);
    }

    // 穷举全部 24 种四席名次排列，确保线下 buildTributeHint 与线上 guandan-rules.planTribute 100% 一致
    const perms = [];
    const permute = (arr, cur = []) => {
        if (arr.length === 0) { perms.push(cur); return; }
        for (let i = 0; i < arr.length; i += 1) {
            permute([...arr.slice(0, i), ...arr.slice(i + 1)], [...cur, arr[i]]);
        }
    };
    permute([0, 1, 2, 3]);
    assert.equal(perms.length, 24);
    for (const order4 of perms) {
        const expectedOutcome = handOutcome(order4);
        const expectedPlan = planTribute(order4, null, 2);
        const hint = buildTributeHint(order4, NAMES);
        assert.equal(hint.type, expectedOutcome.doubleDown ? 'double' : 'single');
        assert.deepEqual(hint.payers.map(p => p.seatIndex), expectedPlan.payers, `order ${order4} payers mismatch`);
        assert.deepEqual(hint.receivers.map(r => r.seatIndex), expectedPlan.receivers, `order ${order4} receivers mismatch`);
    }

    // 过 A 结束 & 手动结束：无需进贡
    const endedPassedA = buildTributeHint([0, 2, 1, 3], NAMES, { roundEnded: true, finishReason: 'passed_a' });
    assert.equal(endedPassedA.type, 'none');
    assert.deepEqual(endedPassedA.payers, []);
    assert.deepEqual(endedPassedA.receivers, []);
    assert.match(endedPassedA.text, /过 A/);

    const endedManual = buildTributeHint([0, 1, 3, 2], NAMES, { roundEnded: true, finishReason: 'manual' });
    assert.equal(endedManual.type, 'none');
    assert.deepEqual(endedManual.payers, []);
    assert.deepEqual(endedManual.receivers, []);
    assert.match(endedManual.text, /手动结束/);
});
