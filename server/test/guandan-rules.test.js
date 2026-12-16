// 掼蛋规则纯函数验收测试（第 2 轮，Claude 编写；实现见 server/guandan-rules.js）。
// 接口约定（座位 0-3，0/2 为 0 队，1/3 为 1 队；名次数组 order 按出完先后列座位）：
//   teamOf(seat) / partnerOf(seat)
//   isHandOver(finishOrder)：某队两人都已出完
//   completeFinishOrder(finishOrder, cardCounts)：补全为 4 人名次；剩余者按剩牌少者在前，相同则从最后出完者的下家起按座位顺序
//   handOutcome(order4) → { winnerTeam, upgrade: 3|2|1, doubleDown }
//   applyHandResult({ teamLevels: [l0, l1], playingTeam }, order4)
//       → { teamLevels, playingTeam: 下一把打谁的级, winnerTeam, upgrade, gameWinner: 0|1|null }
//     级数 2..14，升级到 A(14) 封顶；本把打的是 A（playingTeam 的级数是 14）且该队拿头游、队友不是末游 → gameWinner
//   tributeCandidates(hand, level)：除红桃级牌外单张最大的那些牌（同大小的都可以选）
//   returnCandidates(hand)：自然点数 2-10 的牌（不含王）；没有这样的牌时可以还任意非王牌
//   planTribute(prevOrder4, hands, level) → { anti, payers, receivers }
//       单贡（队友三游升 2 级：输方末游→头游；头游与末游同队升 1 级：对方三游→头游）payers [输方最末一人] receivers [头游]；
//       双下（升 3 级）payers [三游, 末游] receivers [头游, 二游]；
//       anti：仅检查 payers 手里合计是否有两张大王
//   assignTribute(prevOrder4, payments: [{ from, card }], level) → { transfers: [{ from, to, card }], leaderSeat }
//       双下时大的给头游、小的给二游；一样大时从头游下家起按座位顺序先遇到的 payer 给头游；
//       leaderSeat = 给头游进贡的人
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../guandan-rules');
const { cardId } = require('../guandan-cards');

const SUIT = { d: 0, c: 1, h: 2, s: 3 };
const RANK = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
function c(text) {
    const second = text.endsWith('*');
    const body = second ? text.slice(0, -1) : text;
    const deck = second ? 1 : 0;
    if (body === 'SJ') return deck * 54 + 52;
    if (body === 'BJ') return deck * 54 + 53;
    return cardId(RANK[body.slice(1)], SUIT[body[0]], deck);
}
const hand = (text) => text.split(/\s+/).filter(Boolean).map(c);
const sorted = (list) => list.slice().sort((a, b) => a - b);

test('队伍与一把是否结束', () => {
    assert.equal(rules.teamOf(0), 0);
    assert.equal(rules.teamOf(3), 1);
    assert.equal(rules.partnerOf(0), 2);
    assert.equal(rules.partnerOf(1), 3);
    assert.equal(rules.isHandOver([0]), false);
    assert.equal(rules.isHandOver([0, 1]), false);
    assert.equal(rules.isHandOver([0, 2]), true);
    assert.equal(rules.isHandOver([1, 0, 3]), true);
});

test('补全名次：剩牌少者在前，一样多时从最后出完者下家起', () => {
    assert.deepEqual(rules.completeFinishOrder([0, 2], [0, 5, 0, 3]), [0, 2, 3, 1]);
    assert.deepEqual(rules.completeFinishOrder([0, 2], [0, 4, 0, 4]), [0, 2, 3, 1], '最后出完的是 2，下家 3 在前');
    assert.deepEqual(rules.completeFinishOrder([2, 0], [0, 4, 0, 4]), [2, 0, 1, 3], '最后出完的是 0，下家 1 在前');
    assert.deepEqual(rules.completeFinishOrder([0, 1, 2], [0, 0, 0, 9]), [0, 1, 2, 3]);
});

test('升级幅度：双下 3 级，队友三游 2 级，队友末游 1 级', () => {
    assert.deepEqual(rules.handOutcome([0, 2, 1, 3]), { winnerTeam: 0, upgrade: 3, doubleDown: true });
    assert.deepEqual(rules.handOutcome([1, 0, 3, 2]), { winnerTeam: 1, upgrade: 2, doubleDown: false });
    assert.deepEqual(rules.handOutcome([3, 0, 2, 1]), { winnerTeam: 1, upgrade: 1, doubleDown: false });
});

test('级数推进：打胜方的级，A 封顶', () => {
    let result = rules.applyHandResult({ teamLevels: [2, 2], playingTeam: 0 }, [1, 0, 3, 2]);
    assert.deepEqual(result.teamLevels, [2, 4]);
    assert.equal(result.playingTeam, 1);
    assert.equal(result.winnerTeam, 1);
    assert.equal(result.upgrade, 2);
    assert.equal(result.gameWinner, null);

    result = rules.applyHandResult({ teamLevels: [12, 9], playingTeam: 0 }, [0, 2, 1, 3]);
    assert.deepEqual(result.teamLevels, [14, 9], 'Q 升 3 级封顶到 A');
    assert.equal(result.gameWinner, null, '刚升到 A 还要打过 A');
    assert.equal(result.playingTeam, 0);
});

test('过 A：本队打 A 时拿头游且队友不是末游才赢', () => {
    let result = rules.applyHandResult({ teamLevels: [14, 8], playingTeam: 0 }, [0, 1, 2, 3]);
    assert.equal(result.gameWinner, 0, '头游 + 队友三游');
    result = rules.applyHandResult({ teamLevels: [14, 8], playingTeam: 0 }, [2, 0, 1, 3]);
    assert.equal(result.gameWinner, 0, '双下');
    result = rules.applyHandResult({ teamLevels: [14, 8], playingTeam: 0 }, [0, 1, 3, 2]);
    assert.equal(result.gameWinner, null, '队友末游不算过 A');
    assert.deepEqual(result.teamLevels, [14, 8]);
    assert.equal(result.playingTeam, 0);
    result = rules.applyHandResult({ teamLevels: [14, 8], playingTeam: 1 }, [0, 2, 1, 3]);
    assert.equal(result.gameWinner, null, '打的是对方的级，不能直接过 A');
    assert.deepEqual(result.teamLevels, [14, 8]);
    assert.equal(result.playingTeam, 0, '下一把打自己的 A');
    result = rules.applyHandResult({ teamLevels: [14, 8], playingTeam: 0 }, [1, 3, 0, 2]);
    assert.equal(result.gameWinner, null);
    assert.deepEqual(result.teamLevels, [14, 11]);
    assert.equal(result.playingTeam, 1);
});

test('进贡候选：除红桃级牌外最大的牌，王最大', () => {
    assert.deepEqual(sorted(rules.tributeCandidates(hand('sA dA h5 s3 d4'), 5)), sorted(hand('sA dA')), '红桃级牌不进贡');
    assert.deepEqual(sorted(rules.tributeCandidates(hand('sA s5 h5 d4'), 5)), sorted(hand('s5')), '非红桃级牌比 A 大');
    assert.deepEqual(rules.tributeCandidates(hand('BJ SJ sA'), 5), hand('BJ'));
    assert.deepEqual(sorted(rules.tributeCandidates(hand('SJ SJ* sA'), 5)), sorted(hand('SJ SJ*')));
});

test('还贡候选：自然点数 2-10，不能还王', () => {
    assert.deepEqual(sorted(rules.returnCandidates(hand('BJ d6 sQ c10 s2'))), sorted(hand('d6 c10 s2')));
    assert.deepEqual(sorted(rules.returnCandidates(hand('BJ sQ sK'))), sorted(hand('sQ sK')), '没有 10 以下时可还任意非王牌');
});

test('进贡计划：单贡、双下、头游末游同队由对方三游进贡、抗贡', () => {
    const empty = [[], [], [], []];
    assert.deepEqual(rules.planTribute([0, 1, 2, 3], empty, 2), { anti: false, payers: [3], receivers: [0] });
    assert.deepEqual(rules.planTribute([1, 0, 2, 3], empty, 2), { anti: false, payers: [2], receivers: [1] }, '头游 1 与末游 3 同队（升 1 级）由对方三游 2 向头游 1 进贡');
    assert.deepEqual(rules.planTribute([0, 1, 3, 2], empty, 3), { anti: false, payers: [3], receivers: [0] }, '头游 0 与末游 2 同队（升 1 级）由对方三游 3 向头游 0 进贡');
    assert.deepEqual(rules.planTribute([1, 0, 3, 2], empty, 2), { anti: false, payers: [2], receivers: [1] }, '队友三游升 2 级时输方末游 2 向头游 1 进贡');
    assert.deepEqual(rules.planTribute([0, 2, 1, 3], empty, 2), { anti: false, payers: [1, 3], receivers: [0, 2] });
    const single = [hand('s3'), hand('s4'), hand('s5'), hand('BJ BJ* s6')];
    assert.equal(rules.planTribute([0, 1, 2, 3], single, 2).anti, true, '末游两张大王抗贡');
    const split = [hand('s3'), hand('BJ s4'), hand('s5'), hand('BJ* s6')];
    assert.equal(rules.planTribute([0, 2, 1, 3], split, 2).anti, true, '双下时两人合计两张大王抗贡');
    assert.equal(rules.planTribute([0, 1, 2, 3], split, 2).anti, false, '单贡只看进贡方一人');

    // 头游与末游同队（升 1 级，[1, 0, 2, 3]，进贡方为对方三游 2）抗贡边界
    const thirdHasTwoBJ = [hand('s3'), hand('s4'), hand('BJ BJ* s5'), hand('s6')];
    assert.deepEqual(rules.planTribute([1, 0, 2, 3], thirdHasTwoBJ, 2), { anti: true, payers: [2], receivers: [1] }, '头游末游同队时对方三游两张大王抗贡');
    const lastTeammateHasTwoBJ = [hand('s3'), hand('s4'), hand('s5'), hand('BJ BJ* s6')];
    assert.deepEqual(rules.planTribute([1, 0, 2, 3], lastTeammateHasTwoBJ, 2), { anti: false, payers: [2], receivers: [1] }, '末游队友持双大王不抗贡');
    const secondOpponentHasTwoBJ = [hand('BJ BJ* s3'), hand('s4'), hand('s5'), hand('s6')];
    assert.deepEqual(rules.planTribute([1, 0, 2, 3], secondOpponentHasTwoBJ, 2), { anti: false, payers: [2], receivers: [1] }, '对方二游持双大王不抗贡');
    const opponentsSplitBJ = [hand('BJ s3'), hand('s4'), hand('BJ* s5'), hand('s6')];
    assert.deepEqual(rules.planTribute([1, 0, 2, 3], opponentsSplitBJ, 2), { anti: false, payers: [2], receivers: [1] }, '单贡时对方二游与三游各持一大王不抗贡');
});

test('进贡分配：大的给头游，一样大按座位顺序，进贡大的人先出', () => {
    let result = rules.assignTribute([0, 1, 2, 3], [{ from: 3, card: c('sA') }], 2);
    assert.deepEqual(result, { transfers: [{ from: 3, to: 0, card: c('sA') }], leaderSeat: 3 });

    result = rules.assignTribute([0, 2, 1, 3], [{ from: 3, card: c('sK') }, { from: 1, card: c('BJ') }], 5);
    assert.deepEqual(result.transfers.slice().sort((a, b) => a.to - b.to), [
        { from: 1, to: 0, card: c('BJ') },
        { from: 3, to: 2, card: c('sK') },
    ]);
    assert.equal(result.leaderSeat, 1);

    result = rules.assignTribute([2, 0, 3, 1], [{ from: 1, card: c('sA') }, { from: 3, card: c('dA') }], 5);
    assert.deepEqual(result.transfers.slice().sort((a, b) => a.to - b.to), [
        { from: 1, to: 0, card: c('sA') },
        { from: 3, to: 2, card: c('dA') },
    ], '一样大：头游 2 的下家 3 先遇到，3 给头游');
    assert.equal(result.leaderSeat, 3);

    result = rules.assignTribute([0, 2, 1, 3], [{ from: 1, card: c('s5') }, { from: 3, card: c('sA') }], 5);
    assert.equal(result.transfers.find(item => item.to === 0).from, 1, '打 5 时级牌 5 比 A 大');
});
