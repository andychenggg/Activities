// 锄大D电脑玩家：纯函数，唯一输入是服务端为该座位裁剪后的视图（与真人客户端收到的同一份）。
// 视图里只有自己的手牌和桌上公开信息（出牌记录、各家剩余张数、当前要压的牌）。
const {
    RANK_ACE,
    RANK_TWO,
    SEQUENCES,
    beats,
    cardId,
    cardLabel,
    cardRank,
    cardSuit,
    compareCombos,
    createDeck,
    generatePlays,
    identify,
    resolvePlay,
    strongestBySize,
} = require('./big-two-cards');

const LEVELS = ['easy', 'normal', 'hard'];
const LEVEL_LABELS = { easy: '简单', normal: '普通', hard: '困难' };
const MAX_FOLLOW_CANDIDATES = 60;
const MAX_PIECE_VARIANTS = 48;
const MAX_DYNAMIC_TRADES = 2;
const MAX_DYNAMIC_DEPTH = 4;

const BOT_EXPLANATION = [
    '电脑和你看到的是同一份牌桌信息：自己的手牌、每个人出过的牌、各家剩余张数。服务端从不把别人的手牌交给电脑。',
    '简单：能压就用最小的牌压；自己首出时出最小的单张或对子。',
    '普通：先把手牌拆成五张牌型、三条、对子和单张，小牌先走、尽量不拆好牌，留 2 和大牌收尾；会记出过的 2，从最后一手倒着算：手里的“明大”（外面没人要得起的牌）够给每手小牌当回手时，先空打明大保住出牌权，最小的一手留到最后；有人只剩 2 张以内时用最大的牌顶。',
    '困难：在普通的基础上全记牌——只用已经出过的牌和各家剩余张数推算外面还剩什么，倒推收尾看得更准；有人剩 3 张以内、或有人刚空打一手没人要的牌又接着出（八成要走完）就用最大的牌顶住；并尽早把手里的 2 打出去，减少被抓 2。',
    '普通和困难都会算账：有人快出完、自己跑不了时，先估一下“这把现在结束”谁罚得多。自己剩 7 张以内、罚得比另外两家少，就放小单让报单的人走，让另外两家被抓；自己罚得多，就不再留大牌，能压就压、出快走完那家接不住的牌型，拖住他、自己多出牌。',
    '托管时只按最简单的规则代打：有能压过的就出最小的一手，压不过就不要。每一步的理由都写在出牌记录里，每把结束会亮出四家剩下的牌。',
];

/* ---------------- 手牌拆分 ---------------- */

function byRank(cards) {
    const groups = new Map();
    cards.slice().sort((a, b) => a - b).forEach(card => {
        const rank = cardRank(card);
        if (!groups.has(rank)) groups.set(rank, []);
        groups.get(rank).push(card);
    });
    return groups;
}

const keyOf = cards => cards.slice().sort((a, b) => a - b).join(',');

// 手里能组成的五张牌型（每种只取一个“用小牌”的代表，避免组合爆炸）
function fiveCandidates(cards) {
    if (cards.length < 5) return [];
    const groups = byRank(cards);
    const has = new Set(cards);
    const found = new Map();
    const add = (list) => {
        const combo = identify(list);
        if (combo && combo.size === 5) found.set(keyOf(list), { cards: combo.cards, combo });
    };
    SEQUENCES.forEach(sequence => {
        if (!sequence.ranks.every(rank => groups.has(rank))) return;
        add(sequence.ranks.map(rank => groups.get(rank)[0]));
        for (let suit = 0; suit < 4; suit += 1) {
            const list = sequence.ranks.map(rank => cardId(rank, suit));
            if (list.every(card => has.has(card))) add(list);
        }
    });
    for (let suit = 0; suit < 4; suit += 1) {
        const suited = cards.filter(card => cardSuit(card) === suit).sort((a, b) => a - b);
        if (suited.length >= 5) add(suited.slice(0, 5));
    }
    const ranks = [...groups.keys()];
    ranks.filter(rank => groups.get(rank).length >= 3).forEach(tripleRank => {
        const pairRanks = ranks.filter(rank => rank !== tripleRank && groups.get(rank).length >= 2)
            .sort((a, b) => (groups.get(a).length === 2 ? 0 : 1) - (groups.get(b).length === 2 ? 0 : 1) || a - b);
        if (pairRanks.length) add([...groups.get(tripleRank).slice(0, 3), ...groups.get(pairRanks[0]).slice(0, 2)]);
    });
    ranks.filter(rank => groups.get(rank).length === 4).forEach(quadRank => {
        const kickers = cards.filter(card => cardRank(card) !== quadRank)
            .sort((a, b) => (groups.get(cardRank(a)).length === 1 ? 0 : 1) - (groups.get(cardRank(b)).length === 1 ? 0 : 1) || a - b);
        if (kickers.length) add([...groups.get(quadRank), kickers[0]]);
    });
    return [...found.values()];
}

// 去掉五张牌型后，剩下的按点数分组：四张拆成两对
function restGroups(cards) {
    const result = [];
    byRank(cards).forEach(list => {
        if (list.length === 4) { result.push(list.slice(0, 2), list.slice(2)); return; }
        result.push(list);
    });
    return result.map(list => ({ cards: identify(list).cards, combo: identify(list) }));
}

// 拆法的代价：手数越少越好；10 以下的散单张难脱手，额外计一点。
function planCost(plan) {
    const lowSingles = plan.filter(item => item.combo.size === 1 && cardRank(item.cards[0]) <= 10).length;
    return plan.length + lowSingles * 0.3;
}

// 把手牌拆成若干手，返回 [{ cards, combo }]（最多两个五张牌型）
function planHand(cards) {
    if (!cards.length) return [];
    let best = restGroups(cards);
    let bestCost = planCost(best);
    const consider = (fives, rest) => {
        const plan = [...fives, ...restGroups(rest)];
        const cost = planCost(plan);
        if (cost < bestCost) { best = plan; bestCost = cost; }
    };
    fiveCandidates(cards).forEach(first => {
        const rest1 = cards.filter(card => !first.cards.includes(card));
        consider([first], rest1);
        fiveCandidates(rest1).forEach(second => {
            consider([first, second], rest1.filter(card => !second.cards.includes(card)));
        });
    });
    return best;
}

function handCost(cards) {
    return cards.length ? planCost(planHand(cards)) : 0;
}

/* ---------------- 记牌 ---------------- */

// 外面还没出现过的牌：只用自己的手牌和出牌记录推算
function unseenCards(view) {
    const seen = new Set(view.me.cards);
    (view.hand.history || []).forEach(entry => (entry.cards || []).forEach(card => seen.add(card)));
    return createDeck().filter(card => !seen.has(card));
}

function isBoss(play, unseen) {
    const strongest = strongestBySize(unseen)[play.combo.size];
    return !strongest || !beats(strongest, play.combo);
}

// 不同难度记得的出牌不一样：普通只记出过的 2（“明大”靠 2 判断），困难全记，还会用各家剩余张数排除牌型。
function outsideCards(view, level) {
    const seen = new Set(view.me.cards);
    (view.hand.history || []).forEach(entry => (entry.cards || []).forEach(card => {
        if (level === 'hard' || cardRank(card) === RANK_TWO) seen.add(card);
    }));
    return createDeck().filter(card => !seen.has(card));
}

function makeHardBossChecker(unseen, maxOpp) {
    const strongest = strongestBySize(unseen);
    return play => play.combo.size > maxOpp
        || !strongest[play.combo.size] || !beats(strongest[play.combo.size], play.combo);
}

// 返回判断“这一手外面没人要得起（明大）”的函数
function bossChecker(view, level) {
    const oppCounts = opponentCounts(view);
    if (level === 'hard') return makeHardBossChecker(unseenCards(view), Math.max(...oppCounts));
    const outside = outsideCards(view, level);
    const strongest = strongestBySize(outside);
    return play => !strongest[play.combo.size] || !beats(strongest[play.combo.size], play.combo);
}

/* ---------------- 倒推收尾 ---------------- */

const splitSingles = piece => piece.cards.map(card => ({ cards: [card], combo: identify([card]) }));
const variantSignature = pieces => pieces.map(piece => keyOf(piece.cards)).sort().join('|');

// 计算非明大过桥张数多重集的全部非空子集和（bit c = 1 表示某位对手剩 c 张时可能接完截胡）
function bridgeReachableMask(sizes) {
    let mask = 0;
    for (const size of sizes) {
        if (size > 0 && size <= 13) mask |= ((mask << size) | (1 << size)) & 0x3ffe;
    }
    return mask;
}

function isBridgeSafe(sizes, oppCounts) {
    if (!sizes.length || !oppCounts.length) return true;
    const mask = bridgeReachableMask(sizes);
    return !oppCounts.some(count => count >= 1 && count <= 13 && (mask & (1 << count)) !== 0);
}

// 识别手牌中应避免被五张牌型吞没的控牌（所有 2、静态单张明大及同点数牌、hard 下场外至多 2 张更大牌的高牌）
function detectControlCards(cards, boss, unseen = null) {
    const bossRanks = new Set();
    const control = new Set();
    const dynamicThreshold = unseen
        ? (unseen.length > MAX_DYNAMIC_TRADES ? unseen[unseen.length - 1 - MAX_DYNAMIC_TRADES] : -1)
        : Infinity;
    cards.forEach(card => {
        const rank = cardRank(card);
        if (rank === RANK_TWO || card > dynamicThreshold) {
            control.add(card);
        }
        if (boss({ cards: [card], combo: identify([card]) })) {
            control.add(card);
            bossRanks.add(rank);
        }
    });
    cards.forEach(card => {
        if (bossRanks.has(cardRank(card))) control.add(card);
    });
    return [...control];
}

// 必胜链搜索专用拆法变体（保护 2 与控牌不被吞进葫芦/同花，三条只拆 1+1+1，严格去重并限制上限）
function winningPieceVariants(cards, boss, unseen = null) {
    if (!cards.length) return [[]];
    const controlCards = detectControlCards(cards, boss, unseen);
    const controlSet = new Set(controlCards);
    const twos = cards.filter(card => cardRank(card) === RANK_TWO);

    const seeds = [planHand(cards), restGroups(cards)];
    if (twos.length > 0 && twos.length < cards.length) {
        const twoSet = new Set(twos);
        seeds.push([...planHand(cards.filter(card => !twoSet.has(card))), ...restGroups(twos)]);
    }
    if (controlCards.length > twos.length && controlCards.length < cards.length) {
        seeds.push([...planHand(cards.filter(card => !controlSet.has(card))), ...restGroups(controlCards)]);
    }
    fiveCandidates(cards).forEach(five => {
        const remaining = cards.filter(card => !five.cards.includes(card));
        seeds.push([five, ...restGroups(remaining)]);
    });

    const seen = new Set();
    const variants = [];
    const pushVariant = (pieces) => {
        if (variants.length >= MAX_PIECE_VARIANTS) return;
        const sig = variantSignature(pieces);
        if (seen.has(sig)) return;
        seen.add(sig);
        variants.push(pieces);
    };

    for (const base of seeds) {
        if (variants.length >= MAX_PIECE_VARIANTS) break;
        pushVariant(base);

        const multi = base.filter(piece => piece.combo.size === 2 || piece.combo.size === 3);
        const controlMulti = multi.filter(piece => piece.cards.some(card => controlSet.has(card)));
        const otherMulti = multi.filter(piece => !controlMulti.includes(piece));

        let allControlSplit = base;
        if (controlMulti.length > 0 && controlMulti.length <= 4) {
            const totalMasks = 1 << controlMulti.length;
            for (let mask = 1; mask < totalMasks; mask += 1) {
                const toSplit = new Set(controlMulti.filter((_, idx) => (mask & (1 << idx)) !== 0));
                const expanded = base.flatMap(piece => (toSplit.has(piece) ? splitSingles(piece) : [piece]));
                pushVariant(expanded);
                if (mask === totalMasks - 1) allControlSplit = expanded;
            }
        } else if (controlMulti.length > 4) {
            controlMulti.forEach(piece => {
                pushVariant(base.flatMap(item => (item === piece ? splitSingles(item) : [item])));
            });
            allControlSplit = base.flatMap(piece => (controlMulti.includes(piece) ? splitSingles(piece) : [piece]));
            pushVariant(allControlSplit);
        }

        if (controlCards.length >= 2 && otherMulti.length > 0) {
            for (const piece of otherMulti) {
                if (variants.length >= MAX_PIECE_VARIANTS) break;
                pushVariant(allControlSplit.flatMap(item => (item === piece ? splitSingles(item) : [item])));
            }
        }
    }
    return variants;
}

// 从最后一手倒着算：每一手“要得起的”小牌都要有一手同张数的明大作回手，只有最后一手可以没有回手，
// 且所有非明大过桥牌的张数子集和不能撞上任何对手剩余张数（防截胡）。
// 能这样一路出完就返回出牌顺序的依据：spare 是用不着当回手的明大，covered 是有回手的小牌，last 是最后一手。
function controlLine(pieces, boss, oppCounts = [], priorBridgeSizes = []) {
    const bosses = pieces.filter(boss);
    const losers = pieces.filter(piece => !boss(piece));
    if (bosses.length < losers.length - 1) return null;
    const countBySize = list => list.reduce((map, piece) => ({ ...map, [piece.combo.size]: (map[piece.combo.size] || 0) + 1 }), {});
    const have = countBySize(bosses);
    const lastOptions = losers.length ? losers : [null];
    let best = null;
    lastOptions.forEach(last => {
        const covered = losers.filter(piece => piece !== last);
        const need = countBySize(covered);
        if (Object.keys(need).some(size => (have[size] || 0) < need[size])) return;
        const bridgeSizes = priorBridgeSizes.length
            ? [...priorBridgeSizes, ...covered.map(piece => piece.combo.size)]
            : covered.map(piece => piece.combo.size);
        if (!isBridgeSafe(bridgeSizes, oppCounts)) return;
        const spareCount = bosses.length - covered.length;
        if (!best || spareCount > best.spareCount
            || (spareCount === best.spareCount && last && best.last && compareCombos(last.combo, best.last.combo) < 0 && last.combo.size === best.last.combo.size)) {
            best = { last, covered, spareCount, need };
        }
    });
    if (!best) return null;
    // 每种张数里最弱的几手明大留作回手，其余的是可以先打的
    const reserve = { ...best.need };
    const spare = bosses.slice().sort((a, b) => compareCombos(a.combo, b.combo)).filter(piece => {
        const size = piece.combo.size;
        if (reserve[size]) { reserve[size] -= 1; return false; }
        return true;
    });
    return { ...best, bosses, spare };
}

function findControlLineFromVariants(variants, boss, oppCounts = []) {
    let best = null;
    variants.forEach(pieces => {
        const line = controlLine(pieces, boss, oppCounts);
        // 先求手数少（对 2 能一起打就不拆），手数一样再求可以先打的明大多
        if (line && (!best || pieces.length < best.pieces.length || (pieces.length === best.pieces.length && line.spareCount > best.spareCount))) {
            best = { ...line, pieces };
        }
    });
    return best;
}

function findControlLine(cards, boss, oppCounts = [], unseen = null) {
    return findControlLineFromVariants(winningPieceVariants(cards, boss, unseen), boss, oppCounts);
}

// unseen 严格升序时，O(1) 判断场外是否恰好只有唯一 1 张单牌严格大于 card
function uniqueHigherUnseen(unseen, card) {
    const len = unseen.length;
    if (len === 0 || unseen[len - 1] <= card) return null;
    if (len >= 2 && unseen[len - 2] > card) return null;
    return unseen[len - 1];
}

function canWinFromPieces(pieces, unseen, oppCounts, maxOpp, boss, priorBridgeSizes, tradesUsed, depth) {
    const currentBoss = boss || makeHardBossChecker(unseen, maxOpp);
    const settled = controlLine(pieces, currentBoss, oppCounts, priorBridgeSizes);
    if (settled) return { dynamic: false, line: settled, last: settled.last, spareCount: settled.spareCount };
    return dynamicControlLine(pieces, unseen, oppCounts, maxOpp, currentBoss, priorBridgeSizes, tradesUsed, depth);
}

// 困难模式动态单张必胜链（含 Minimax 隐忍 pass 分支完备校验）：
// 1) 直接逼顶（场外无中间单牌）：出 bait 逼唯一更大牌 topBlocker，同时校验对手出 topBlocker 兑子与三家全 pass 隐忍双分支；
// 2) 受 {y1, cover} 连环保护的低单先手：当场外大于 y1 的单牌仅有唯一 topBlocker 且握有 cover > topBlocker > y1 时，
//    先走低单 lowBait，完备校验（a）全 pass、（b）直压 topBlocker、（c1）压中间牌后对 y1 全 pass、（c2）压中间牌后再用 topBlocker 压 y1 四条分支。
function dynamicControlLine(pieces, unseen, oppCounts, maxOpp, boss = null, priorBridgeSizes = [], tradesUsed = 0, depth = 0) {
    if (depth >= MAX_DYNAMIC_DEPTH || tradesUsed >= MAX_DYNAMIC_TRADES) return null;
    const currentBoss = boss || makeHardBossChecker(unseen, maxOpp);

    const singles = pieces.filter(piece => piece.combo.size === 1).sort((a, b) => b.cards[0] - a.cards[0]);
    const bossSingles = singles.filter(piece => currentBoss(piece));
    const nonBossSingles = singles.filter(piece => !currentBoss(piece));
    if (bossSingles.length < 1 || nonBossSingles.length < 2) return null;

    const y1 = nonBossSingles[0];
    const topBlocker = uniqueHigherUnseen(unseen, y1.cards[0]);
    if (topBlocker === null) return null;

    const cover = bossSingles[bossSingles.length - 1];
    const unseenLen = unseen.length;
    const secondUnseen = unseenLen >= 2 ? unseen[unseenLen - 2] : -1;
    const thirdUnseen = unseenLen >= 3 ? unseen[unseenLen - 3] : -1;

    // 模式 1：直接逼顶兑子（不存在介于 bait 与 y1 之间的场外单牌）
    if (secondUnseen <= nonBossSingles[1].cards[0]) {
        let bait = nonBossSingles[1];
        for (let idx = 2; idx < nonBossSingles.length; idx += 1) {
            if (secondUnseen <= nonBossSingles[idx].cards[0]) {
                bait = nonBossSingles[idx];
            } else {
                break;
            }
        }
        const piecesAfterTrade = pieces.filter(piece => piece !== bait && piece !== cover);
        const unseenAfterTrade = unseen.filter(card => card !== topBlocker);
        const tradeBridges = [...priorBridgeSizes, 1];
        const tradeWin = canWinFromPieces(
            piecesAfterTrade, unseenAfterTrade, oppCounts, maxOpp, null, tradeBridges, tradesUsed + 1, depth + 1,
        );
        if (tradeWin) {
            const piecesAfterDuck = pieces.filter(piece => piece !== bait);
            const duckWin = canWinFromPieces(
                piecesAfterDuck, unseen, oppCounts, maxOpp, currentBoss, priorBridgeSizes, tradesUsed, depth + 1,
            );
            if (duckWin) {
                return {
                    dynamic: true,
                    kind: 'direct_bait',
                    bait,
                    cover,
                    promoted: y1,
                    blocker: topBlocker,
                    lineAfter: tradeWin,
                    last: tradeWin.last,
                    spareCount: tradeWin.spareCount || 0,
                };
            }
        }
    }

    // 模式 2：受 {y1, cover} 连环保护的低单先手（仅针对场外存在至少 1 张中间牌的低单）
    const firstLowIdx = nonBossSingles.findIndex((piece, idx) => idx >= 1 && secondUnseen > piece.cards[0]);
    if (firstLowIdx === -1) return null;
    let lowBait = nonBossSingles[firstLowIdx];
    const hasUniqueMid = thirdUnseen <= lowBait.cards[0];
    if (hasUniqueMid) {
        for (let idx = firstLowIdx + 1; idx < nonBossSingles.length; idx += 1) {
            if (thirdUnseen <= nonBossSingles[idx].cards[0]) {
                lowBait = nonBossSingles[idx];
            } else {
                break;
            }
        }
    }

    const bridges1 = [...priorBridgeSizes, 1];
    const bridges2 = [...priorBridgeSizes, 1, 1];
    const useUniqueMid = hasUniqueMid && (tradesUsed + 2 <= MAX_DYNAMIC_TRADES);
    const midBlocker = useUniqueMid ? secondUnseen : null;

    // 分支 (c2)：对手出中间单牌压 lowBait → 我方跟 y1 → 对手出 topBlocker 反压 → 我方用 cover 收回
    const piecesC2 = pieces.filter(piece => piece !== lowBait && piece !== y1 && piece !== cover);
    const unseenC2 = useUniqueMid
        ? unseen.filter(card => card !== topBlocker && card !== midBlocker)
        : unseen.filter(card => card !== topBlocker);
    const tradesC2 = useUniqueMid ? tradesUsed + 2 : tradesUsed + 1;
    const winC2 = canWinFromPieces(piecesC2, unseenC2, oppCounts, maxOpp, null, bridges2, tradesC2, depth + 1);
    if (!winC2) return null;

    // 分支 (c1)：对手出中间单牌压 lowBait → 我方跟 y1 → 三家全 pass
    const piecesC1 = pieces.filter(piece => piece !== lowBait && piece !== y1);
    const unseenC1 = useUniqueMid ? unseen.filter(card => card !== midBlocker) : unseen;
    const bossC1 = useUniqueMid ? null : currentBoss;
    const tradesC1 = useUniqueMid ? tradesUsed + 1 : tradesUsed;
    const winC1 = canWinFromPieces(piecesC1, unseenC1, oppCounts, maxOpp, bossC1, bridges1, tradesC1, depth + 1);
    if (!winC1) return null;

    // 分支 (b)：对手直接出 topBlocker 压 lowBait → 我方用 cover 收回
    const piecesB = pieces.filter(piece => piece !== lowBait && piece !== cover);
    const unseenB = unseen.filter(card => card !== topBlocker);
    const winB = canWinFromPieces(piecesB, unseenB, oppCounts, maxOpp, null, bridges1, tradesUsed + 1, depth + 1);
    if (!winB) return null;

    // 分支 (a)：三家对手对 lowBait 全部隐忍 pass
    const piecesA = pieces.filter(piece => piece !== lowBait);
    const winA = canWinFromPieces(piecesA, unseen, oppCounts, maxOpp, currentBoss, priorBridgeSizes, tradesUsed, depth + 1);
    if (!winA) return null;

    return {
        dynamic: true,
        kind: 'protected_low',
        bait: lowBait,
        cover,
        promoted: y1,
        blocker: topBlocker,
        lineAfter: winC2,
        last: winC2.last,
        spareCount: winC2.spareCount || 0,
    };
}

function findDynamicControlLineFromVariants(variants, unseen, oppCounts, boss = null) {
    const maxOpp = Math.max(...oppCounts);
    const currentBoss = boss || makeHardBossChecker(unseen, maxOpp);
    let best = null;
    variants.forEach(pieces => {
        const line = dynamicControlLine(pieces, unseen, oppCounts, maxOpp, currentBoss);
        if (line && (!best || pieces.length < best.pieces.length)) {
            best = { ...line, pieces };
        }
    });
    return best;
}

function findDynamicControlLine(cards, unseen, oppCounts, boss = null) {
    const currentBoss = boss || makeHardBossChecker(unseen, Math.max(...oppCounts));
    return findDynamicControlLineFromVariants(winningPieceVariants(cards, currentBoss, unseen), unseen, oppCounts, currentBoss);
}

function controlMove(view, level, plays, lead) {
    if (view.hand.required_card !== null && view.hand.required_card !== undefined) return null;
    const hand = view.me.cards;
    const oppCounts = opponentCounts(view);
    const hard = level === 'hard';
    const unseen = hard ? unseenCards(view) : null;
    const boss = hard ? makeHardBossChecker(unseen, Math.max(...oppCounts)) : bossChecker(view, level);
    const tag = hard ? '记牌倒推' : '倒推';

    if (!lead) {
        const variants = winningPieceVariants(hand, boss, unseen);
        const line = findControlLineFromVariants(variants, boss, oppCounts);
        if (line && line.pieces.length >= 2) {
            const lastText = line.last ? `，最后留${line.last.combo.label}走` : '';
            if (line.spare.length) {
                const choice = line.spare.slice().sort((a, b) => b.combo.size - a.combo.size || compareCombos(b.combo, a.combo))[0];
                return playAction(choice, `${tag}：${choice.combo.label}外面没人要得起，先空打它保住出牌权${lastText}`);
            }
            if (line.covered.length) {
                const choice = line.covered.slice().sort((a, b) => compareCombos(b.combo, a.combo))[0];
                const cover = line.bosses.filter(item => item.combo.size === choice.combo.size)
                    .sort((a, b) => compareCombos(a.combo, b.combo))[0];
                return playAction(choice, `${tag}：先走${choice.combo.label}，被压了还有${cover.combo.label}收回${lastText}`);
            }
        }
        if (hard) {
            const dyn = findDynamicControlLineFromVariants(variants, unseen, oppCounts, boss);
            if (dyn && dyn.pieces.length >= 2) {
                const lastText = dyn.last ? `，最后留${dyn.last.combo.label}走` : '';
                const reason = dyn.kind === 'protected_low'
                    ? `${tag}：先走${dyn.bait.combo.label}，有${dyn.promoted.combo.label}和${dyn.cover.combo.label}连环护航${lastText}`
                    : `${tag}：先出${dyn.bait.combo.label}逼出${cardLabel(dyn.blocker)}，有${dyn.cover.combo.label}收回，${dyn.promoted.combo.label}就能做大${lastText}`;
                return playAction(dyn.bait, reason);
            }
        }
        return null;
    }

    const candidatePlays = plays || generatePlays(hand, lead.combo, view.hand.required_card);
    const ordered = candidatePlays.slice(0, MAX_FOLLOW_CANDIDATES).sort((a, b) => compareCombos(a.combo, b.combo));
    for (const play of ordered) {
        if (!boss(play)) continue;
        const rest = hand.filter(card => !play.cards.includes(card));
        const line = findControlLine(rest, boss, oppCounts, unseen);
        if (line) return playAction(play, `${tag}：用外面没人要得起的${play.combo.label}压住，之后能一路出完`);
    }
    if (hard) {
        for (const play of ordered) {
            if (!boss(play)) continue;
            const rest = hand.filter(card => !play.cards.includes(card));
            const dyn = findDynamicControlLine(rest, unseen, oppCounts, boss);
            if (dyn) return playAction(play, `${tag}：用外面没人要得起的${play.combo.label}压住，之后逼顶兑子能一路出完`);
        }
        if (lead.combo.size === 1) {
            const maxOpp = Math.max(...oppCounts);
            for (const play of ordered) {
                if (boss(play)) continue;
                const card = play.cards[0];
                const blocker = uniqueHigherUnseen(unseen, card);
                if (blocker === null) continue;
                const rest = hand.filter(item => item !== card);
                const coverCards = rest.filter(item => item > blocker).sort((a, b) => a - b);
                if (!coverCards.length) continue;
                const topCard = coverCards[0];
                const restAfter = rest.filter(item => item !== topCard);
                const unseenAfter = unseen.filter(item => item !== blocker);
                const afterBoss = makeHardBossChecker(unseenAfter, maxOpp);
                const afterVariants = winningPieceVariants(restAfter, afterBoss, unseenAfter);
                const canWinIfTraded = afterVariants.some(piecesAfter => Boolean(
                    canWinFromPieces(piecesAfter, unseenAfter, oppCounts, maxOpp, afterBoss, [1], 1, 1),
                ));
                if (!canWinIfTraded) continue;

                // Minimax 隐忍校验：三家对手对跟牌逼顶全部 pass 后，我方下轮持 rest 在原 unseen 下首出亦须必胜
                const canWinIfDucked = Boolean(
                    findControlLine(rest, boss, oppCounts, unseen)
                    || findDynamicControlLine(rest, unseen, oppCounts, boss),
                );
                if (canWinIfDucked) {
                    return playAction(play, `${tag}：先用${play.combo.label}顶上去逼${cardLabel(blocker)}，还有${cardLabel(topCard)}兜底收尾`);
                }
            }
        }
    }
    return null;
}

/* ---------------- 顶牌 ---------------- */

// 领出的人是不是刚“空打”赢了上一轮（打出一手没人要，又接着出）：手里牌少时八成要走完
function justTookControl(view, leadSeat) {
    const plays = (view.hand.history || []).filter(entry => entry.action === 'play');
    if (plays.length < 2) return false;
    return plays.at(-1).seat_index === leadSeat && plays.at(-2).seat_index === leadSeat;
}

// 有人快走完时顶牌：普通在对手剩 2 张以内时顶，困难剩 3 张以内、或领出的人刚空打收回出牌权且剩 5 张以内就顶
function blockMove(view, level, plays, lead) {
    if (lead.combo.size === 5) return null;
    const opponents = view.seats.filter(seat => seat.seat_index !== view.me.seat_index);
    const threat = opponents.slice().sort((a, b) => a.card_count - b.card_count)[0];
    const leader = opponents.find(seat => seat.seat_index === lead.seat_index);
    const signal = level === 'hard' && leader && leader.card_count <= 5 && justTookControl(view, lead.seat_index);
    const limit = level === 'hard' ? 3 : 2;
    if (threat.card_count > limit && !signal) return null;
    const target = signal ? leader : threat;
    const top = plays.reduce((best, play) => (compareCombos(play.combo, best.combo) > 0 ? play : best));
    const who = relationOf(view, target.seat_index);
    const why = signal ? `${who}刚空打一手没人要的牌又接着出，只剩 ${target.card_count} 张` : `${who}只剩 ${target.card_count} 张`;
    return playAction(top, `${why}，用最大的${top.combo.label}顶住，不让他顺下去`);
}

/* ---------------- 决策 ---------------- */

const hasTwo = play => play.cards.some(card => cardRank(card) === RANK_TWO);
const isBig = play => hasTwo(play) || (play.combo.size <= 2 && cardRank(play.cards[0]) === RANK_ACE);
const lowestRank = play => Math.min(...play.cards.map(cardRank));

function playAction(play, reason) {
    return { action: 'play', cards: play.cards.slice(), reason };
}

function passAction(reason) {
    return { action: 'pass', reason };
}

function opponentCounts(view) {
    const mySeat = view.me.seat_index;
    return view.seats.filter(seat => seat.seat_index !== mySeat).map(seat => seat.card_count);
}

function easyLead(hand, required) {
    const plays = generatePlays(hand, null, required);
    const lowest = Math.min(...(required !== null && required !== undefined ? [required] : hand));
    const pair = plays.find(play => play.combo.type === 'pair' && play.cards.includes(lowest));
    if (pair) return playAction(pair, `简单：首出最小的对子${pair.combo.label.replace('对 ', '')}`);
    return playAction({ cards: [lowest] }, `简单：首出最小的单张${cardLabel(lowest)}`);
}

function decideLead(view, level) {
    const hand = view.me.cards;
    const required = view.hand.required_card;
    if (level === 'easy') return easyLead(hand, required);
    const hard = level === 'hard';
    const plan = planHand(hand);
    const minOpp = Math.min(...opponentCounts(view));

    if (required !== null && required !== undefined) {
        const withDiamond = plan.find(item => item.cards.includes(required));
        return playAction(withDiamond, `第一手要带${cardLabel(required)}，出拆好的${withDiamond.combo.label}`);
    }
    if (plan.length === 1) return playAction(plan[0], `最后一手${plan[0].combo.label}，出完`);

    if (hard) {
        const unseen = unseenCards(view);
        const bosses = plan.filter(item => isBoss(item, unseen));
        const others = plan.filter(item => !isBoss(item, unseen));
        if (bosses.length && others.length <= 1) {
            const boss = bosses.sort((a, b) => b.cards.length - a.cards.length)[0];
            return playAction(boss, `记牌：外面已经没人要得起${boss.combo.label}，先打它保住出牌权`);
        }
        if (bosses.length && minOpp <= 3) {
            const boss = bosses.sort((a, b) => b.cards.length - a.cards.length)[0];
            return playAction(boss, `对手只剩 ${minOpp} 张，先打外面要不起的${boss.combo.label}`);
        }
    }

    let options = plan.slice();
    if (minOpp === 1) {
        const multi = options.filter(item => item.combo.size > 1);
        if (multi.length) options = multi;
        else {
            const top = plan.slice().sort((a, b) => compareCombos(b.combo, a.combo))[0];
            return playAction(top, `有人只剩 1 张，只能出单张就出最大的${cardLabel(top.cards[0])}`);
        }
    }
    const withoutTwo = options.filter(item => !hasTwo(item));
    if (withoutTwo.length) options = withoutTwo;
    options.sort((a, b) => (a.combo.size === 5 ? 0 : 1) - (b.combo.size === 5 ? 0 : 1) || lowestRank(a) - lowestRank(b) || b.cards.length - a.cards.length);
    const choice = options[0];
    if (choice.combo.size === 5) return playAction(choice, `先出五张的${choice.combo.label}，一次走 5 张，最能减少剩牌`);
    if (minOpp === 1) return playAction(choice, `有人只剩 1 张，不出单张，改出${choice.combo.label}`);
    return playAction(choice, `小牌先走：出拆好的${choice.combo.label}，留着大牌收尾`);
}

function decideFollow(view, level, plays) {
    const hand = view.me.cards;
    const lead = view.hand.lead;
    const leaderCards = view.seats.find(seat => seat.seat_index === lead.seat_index)?.card_count ?? 13;
    const minOpp = Math.min(...opponentCounts(view));
    if (level === 'easy') return playAction(plays[0], `简单：能压就用最小的牌压，出${plays[0].combo.label}`);

    const hard = level === 'hard';
    const baseCost = handCost(hand);
    const scored = plays.slice(0, MAX_FOLLOW_CANDIDATES).map(play => {
        const rest = hand.filter(card => !play.cards.includes(card));
        return { play, extra: handCost(rest) - (baseCost - 1), restTurns: planHand(rest).length };
    }).sort((a, b) => a.extra - b.extra || compareCombos(a.play.combo, b.play.combo));
    const best = scored[0];

    if (hard) {
        const unseen = unseenCards(view);
        const finisher = scored.find(item => item.restTurns <= 1 && isBoss(item.play, unseen));
        if (finisher) return playAction(finisher.play, `记牌：外面没人要得起${finisher.play.combo.label}，压完只剩最后一手`);
        const myTwos = hand.filter(card => cardRank(card) === RANK_TWO).length;
        const twoPlay = scored.find(item => hasTwo(item.play) && item.extra <= 1);
        if (myTwos && minOpp <= 6 && twoPlay) {
            return playAction(twoPlay.play, `手里的 2 留到最后容易被抓，趁现在用${twoPlay.play.combo.label}打出去`);
        }
    }

    const block = blockMove(view, level, plays, lead);
    if (block) return block;
    if (minOpp <= 2) return playAction(best.play, `有人只剩 ${minOpp} 张，拆牌也要用${best.play.combo.label}压住`);
    if (best.extra <= 0 && !isBig(best.play)) return playAction(best.play, `用${best.play.combo.label}压上去，正好是拆好的一手`);
    if (best.extra <= 1 && !isBig(best.play)) return playAction(best.play, `用${best.play.combo.label}压上去，只多拆一手，值得`);
    const bigOption = scored.find(item => item.extra <= 1) || best;
    if (planHand(hand).length <= 3 || leaderCards <= 4) {
        return playAction(bigOption.play, leaderCards <= 4
            ? `${leaderCards} 张的对手可能快走了，用${bigOption.play.combo.label}收回出牌权`
            : `手里只剩几手，用${bigOption.play.combo.label}抢出牌权`);
    }
    if (isBig(best.play)) return passAction(`对方还有 ${leaderCards} 张，留着大牌，先不要`);
    return passAction('要压得拆掉好几手牌，先不要');
}

/* ---------------- 残局算账：放走还是顶住 ---------------- */

// 按默认规则估“现在结束”的罚分：剩 8/10/13 张 ×2/×3/×4，每张 2 再翻倍。对手手里有没有 2 看不到，只按张数估。
function estimatePenalty(cards, twos = 0) {
    const multiplier = cards >= 13 ? 4 : cards >= 10 ? 3 : cards >= 8 ? 2 : 1;
    return cards * multiplier * 2 ** twos;
}

const RELATION = ['自己', '下家', '对家', '上家'];
const relationOf = (view, seatIndex) => RELATION[(seatIndex - view.me.seat_index + 4) % 4];

// 有对手快出完而自己还要好几手才能走完，就是“跑不了”。
// 这时比较：现在结束，自己的罚分是否比另外两家的平均少——少就放他走（mode = release），多就顶住（mode = block）。
function endgamePlan(view) {
    const hand = view.me.cards;
    const opponents = view.seats.filter(seat => seat.seat_index !== view.me.seat_index);
    const finisher = opponents.slice().sort((a, b) => a.card_count - b.card_count)[0];
    if (finisher.card_count > 3) return null;
    const myTurns = planHand(hand).length;
    const stuck = (finisher.card_count <= 2 && myTurns >= 3) || (finisher.card_count <= 3 && myTurns >= 5);
    if (!stuck) return null;
    const others = opponents.filter(seat => seat.seat_index !== finisher.seat_index);
    const myTwos = hand.filter(card => cardRank(card) === RANK_TWO).length;
    const mine = estimatePenalty(hand.length, myTwos);
    const othersAverage = others.reduce((sum, seat) => sum + estimatePenalty(seat.card_count), 0) / others.length;
    const release = finisher.card_count === 1 && hand.length <= 7 && mine < othersAverage;
    return { mode: release ? 'release' : 'block', finisher, who: relationOf(view, finisher.seat_index), mine, othersAverage };
}

function decideEndgame(view, level, plays, lead, plan) {
    const hand = view.me.cards;
    const { finisher, who, mine, othersAverage } = plan;
    const left = finisher.card_count;
    if (plan.mode === 'release') {
        const account = `我剩 ${hand.length} 张约罚 ${mine}，另外两家平均约罚 ${Math.round(othersAverage)}`;
        if (!lead) {
            const lowest = Math.min(...hand);
            return playAction({ cards: [lowest] }, `${who}报单，${account}，放小单${cardLabel(lowest)}让他走`);
        }
        if (lead.combo.size === 1) return passAction(`${who}报单，${account}，不顶，放他走`);
        // 多张牌报单的人接不住：照常压，拿到出牌权后再放小单
        return null;
    }

    const reasonTail = `${who}只剩 ${left} 张，我跑不了，`;
    if (!lead) {
        const pieces = planHand(hand);
        const boss = bossChecker(view, level);
        // 只剩 1 张：不出单张；只剩 2 张：不出非明大对子。都只能出单张时从最大的出。
        let options = pieces.filter(item => (left === 1 ? item.combo.size > 1 : item.combo.size !== 2 || boss(item)));
        if (!options.length) {
            const singles = pieces.filter(item => item.combo.size === 1);
            const pool = singles.length ? singles : pieces;
            const top = pool.slice().sort((a, b) => compareCombos(b.combo, a.combo))[0];
            return playAction(top, `${reasonTail}从最大的${top.combo.label}出，顶住他`);
        }
        options.sort((a, b) => (boss(b) ? 1 : 0) - (boss(a) ? 1 : 0)
            || b.cards.length - a.cards.length
            || (a.combo.size === 1 ? compareCombos(b.combo, a.combo) : lowestRank(a) - lowestRank(b)));
        const choice = options[0];
        return playAction(choice, `${reasonTail}出他接不住的${choice.combo.label}，拖住他、自己多走牌`);
    }
    if (!plays.length) return passAction('要不起，不要');
    if (lead.combo.size === 1 && left === 1) {
        const top = plays.at(-1);
        return playAction(top, `${reasonTail}用最大的单张${cardLabel(top.cards[0])}顶住`);
    }
    const block = blockMove(view, level, plays, lead);
    if (block) return block;
    const baseCost = handCost(hand);
    const scored = plays.slice(0, MAX_FOLLOW_CANDIDATES).map(play => ({
        play, extra: handCost(hand.filter(card => !play.cards.includes(card))) - (baseCost - 1),
    })).sort((a, b) => a.extra - b.extra || compareCombos(a.play.combo, b.play.combo));
    const dumpTwo = scored.find(item => hasTwo(item.play) && item.extra <= 1);
    if (dumpTwo) return playAction(dumpTwo.play, `${reasonTail}不留 2 了，用${dumpTwo.play.combo.label}压住，顺便少被抓 2`);
    return playAction(scored[0].play, `${reasonTail}大牌不留了，用${scored[0].play.combo.label}压住`);
}

function decide(view, level = 'normal') {
    const safeLevel = LEVELS.includes(level) ? level : 'normal';
    const hand = view.me.cards;
    const mySeat = view.me.seat_index;
    const lead = view.hand.lead && view.hand.lead.seat_index !== mySeat ? view.hand.lead : null;
    if ([1, 2, 3, 5].includes(hand.length)) {
        const resolved = resolvePlay(hand, lead ? lead.combo : null, view.hand.required_card);
        if (!resolved.error) return playAction({ cards: resolved.combo.cards, combo: resolved.combo }, `一手${resolved.combo.label}出完`);
    }
    const plays = lead ? generatePlays(hand, lead.combo, view.hand.required_card) : [];
    if (safeLevel !== 'easy' && (view.hand.required_card === null || view.hand.required_card === undefined)) {
        const line = controlMove(view, safeLevel, plays, lead);
        if (line) return line;
        const plan = endgamePlan(view);
        const move = plan && decideEndgame(view, safeLevel, plays, lead, plan);
        if (move) return move;
    }
    if (!lead) return decideLead(view, safeLevel);
    if (!plays.length) return passAction('要不起，不要');
    return decideFollow(view, safeLevel, plays);
}

// 托管（真人超时或手动开启）：最简单的打法。首出时出最小的单张（首把带 ♦3）；
// 跟牌时有能压过的就出其中最小的一手，压不过就不要。不做任何拆牌、留牌的盘算。
function autoPlay(view) {
    const hand = view.me.cards;
    const mySeat = view.me.seat_index;
    const lead = view.hand.lead && view.hand.lead.seat_index !== mySeat ? view.hand.lead : null;
    const required = view.hand.required_card;
    if (!lead) {
        const card = required !== null && required !== undefined ? required : Math.min(...hand);
        return { action: 'play', cards: [card], reason: `托管：首出最小的单张${cardLabel(card)}` };
    }
    const plays = generatePlays(hand, lead.combo, required);
    if (!plays.length) return passAction('托管：要不起，不要');
    const smallest = plays.reduce((best, play) => (compareCombos(play.combo, best.combo) < 0 ? play : best));
    return playAction(smallest, `托管：出能压过的最小一手${smallest.combo.label}`);
}

module.exports = {
    BOT_EXPLANATION,
    autoPlay,
    LEVELS,
    LEVEL_LABELS,
    decide,
    controlMove,
    endgamePlan,
    estimatePenalty,
    fiveCandidates,
    handCost,
    planHand,
    unseenCards,
};
