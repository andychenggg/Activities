// 掼蛋电脑玩家：纯函数，唯一输入是服务端为该座位裁剪后的视图（与真人客户端收到的同一份）。
// 视图里只有自己的手牌和桌上公开信息（出牌记录、各家剩余张数、当前要压的牌、公开贡牌）。
const {
    DECK_SIZE,
    NATURAL_RANKS,
    PAIR_STRAIGHT_SEQUENCES,
    RANK_BIG_JOKER,
    RANK_SMALL_JOKER,
    STRAIGHT_SEQUENCES,
    TRIPLE_STRAIGHT_SEQUENCES,
    bombTier,
    cardLabel,
    cardRank,
    cardSuit,
    createDeck,
    generatePlays,
    identify,
    isWild,
    orderValue,
    resolvePlay,
    sortCards,
} = require('./guandan-cards');
const {
    partnerOf,
    returnCandidates,
    teamOf,
    tributeCandidates,
} = require('./guandan-rules');

const LEVELS = ['easy', 'normal', 'hard'];
const LEVEL_LABELS = { easy: '简单', normal: '普通', hard: '困难' };

/* ---------------- 通用辅助 ---------------- */

function removeCards(hand, played) {
    const drop = new Set(played);
    return hand.filter(id => !drop.has(id));
}

function countWilds(cards, level) {
    let n = 0;
    for (let i = 0; i < cards.length; i += 1) {
        if (isWild(cards[i], level)) n += 1;
    }
    return n;
}

function groupByRank(cards, level) {
    const wilds = [];
    const byRank = new Map();
    for (let i = 0; i < cards.length; i += 1) {
        const id = cards[i];
        if (isWild(id, level)) {
            wilds.push(id);
            continue;
        }
        const r = cardRank(id);
        if (!byRank.has(r)) byRank.set(r, []);
        byRank.get(r).push(id);
    }
    return { wilds, byRank };
}

// 检测同一组牌是否存在更强的炸弹/同花顺解释（严禁把含逢人配的同花顺降级成顺子或把 5 炸降级成三带二）
function isDowngradedCombo(item, level) {
    if (!item || bombTier(item.combo) > 0 || item.cards.length < 5) return false;
    const strongest = identify(item.cards, level);
    return Boolean(strongest && bombTier(strongest) > 0);
}

/* ---------------- 快速手牌结构评估（供 normal） ---------------- */

// 统计手牌中的天然同花顺数量（不含逢人配）
function countNaturalStraightFlushes(handCards, level) {
    const counts = new Int32Array(18);
    const suitCounts = [new Int32Array(18), new Int32Array(18), new Int32Array(18), new Int32Array(18)];
    for (let i = 0; i < handCards.length; i += 1) {
        const id = handCards[i];
        if (isWild(id, level)) continue;
        const r = cardRank(id);
        counts[r] += 1;
        const s = cardSuit(id);
        if (s !== null) suitCounts[s][r] += 1;
    }
    let total = 0;
    for (let s = 0; s < 4; s += 1) {
        const sm = suitCounts[s];
        for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0; i -= 1) {
            const seq = STRAIGHT_SEQUENCES[i];
            if (seq.ranks.every(r => counts[r] >= 1 && sm[r] >= 1)) {
                seq.ranks.forEach(r => { counts[r] -= 1; sm[r] -= 1; });
                total += 1;
            }
        }
    }
    return total;
}

// 统计手牌中的固有炸弹数（天王炸 + 自然 4+ 炸 + 天然同花顺 + 同点级牌含逢人配>=4张），避免误把拆普通三条当成拆真炸弹
function countCoreBombs(handCards, level) {
    const counts = new Int32Array(18);
    const suitCounts = [new Int32Array(18), new Int32Array(18), new Int32Array(18), new Int32Array(18)];
    let wilds = 0;
    for (let i = 0; i < handCards.length; i += 1) {
        const id = handCards[i];
        if (isWild(id, level)) { wilds += 1; continue; }
        const r = cardRank(id);
        counts[r] += 1;
        const s = cardSuit(id);
        if (s !== null) suitCounts[s][r] += 1;
    }
    let bombs = 0;
    if (counts[RANK_SMALL_JOKER] === 2 && counts[RANK_BIG_JOKER] === 2) {
        counts[RANK_SMALL_JOKER] = 0;
        counts[RANK_BIG_JOKER] = 0;
        bombs += 1;
    }
    // 级牌（非红桃级牌 + 红桃逢人配）合计 >= 4 张天然可成级牌炸弹
    if (counts[level] + wilds >= 4 && counts[level] >= 2) {
        const wildsUsed = Math.max(0, 4 - counts[level]);
        wilds -= wildsUsed;
        counts[level] = 0;
        for (let s = 0; s < 4; s += 1) suitCounts[s][level] = 0;
        bombs += 1;
    }
    for (let i = 0; i < NATURAL_RANKS.length; i += 1) {
        const r = NATURAL_RANKS[i];
        if (counts[r] >= 4) {
            counts[r] = 0;
            for (let s = 0; s < 4; s += 1) suitCounts[s][r] = 0;
            bombs += 1;
        }
    }
    for (let s = 0; s < 4; s += 1) {
        const sm = suitCounts[s];
        for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0; i -= 1) {
            const seq = STRAIGHT_SEQUENCES[i];
            if (seq.ranks.every(r => counts[r] >= 1 && sm[r] >= 1)) {
                seq.ranks.forEach(r => { counts[r] -= 1; sm[r] -= 1; });
                bombs += 1;
            }
        }
    }
    if (wilds > 0) {
        let remW = wilds;
        for (let s = 0; s < 4 && remW > 0; s += 1) {
            const sm = suitCounts[s];
            for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0 && remW > 0; i -= 1) {
                const seq = STRAIGHT_SEQUENCES[i];
                let hit = 0;
                for (let j = 0; j < 5; j += 1) {
                    if (counts[seq.ranks[j]] >= 1 && sm[seq.ranks[j]] >= 1) hit += 1;
                }
                if (hit === 4) {
                    seq.ranks.forEach(r => { if (counts[r] >= 1 && sm[r] >= 1) { counts[r] -= 1; sm[r] -= 1; } });
                    remW -= 1;
                    bombs += 1;
                }
            }
        }
    }
    return bombs;
}

// 贪心拆解手牌，返回 { cost, turns, bombs }；27 张手牌耗时 < 0.05ms
function evaluateHand(cards, level) {
    if (cards.length === 0) return { cost: -100, turns: 0, bombs: 0 };

    const { wilds, byRank } = groupByRank(cards, level);
    const counts = new Map();
    const suitCounts = [new Map(), new Map(), new Map(), new Map()];
    for (const [r, list] of byRank.entries()) {
        counts.set(r, list.length);
        for (let i = 0; i < list.length; i += 1) {
            const s = cardSuit(list[i]);
            if (s !== null) suitCounts[s].set(r, (suitCounts[s].get(r) || 0) + 1);
        }
    }

    let turns = 0;
    let bombs = 0;
    let bombBonus = 0;

    // 1. 天王炸
    if ((counts.get(RANK_SMALL_JOKER) || 0) === 2 && (counts.get(RANK_BIG_JOKER) || 0) === 2) {
        counts.set(RANK_SMALL_JOKER, 0);
        counts.set(RANK_BIG_JOKER, 0);
        turns += 1;
        bombs += 1;
        bombBonus += 26;
    }

    // 2. 自然炸弹（>= 4 张同点）
    for (let i = 0; i < NATURAL_RANKS.length; i += 1) {
        const r = NATURAL_RANKS[i];
        const c = counts.get(r) || 0;
        if (c >= 4) {
            counts.set(r, 0);
            turns += 1;
            bombs += 1;
            bombBonus += 13 + (c - 4) * 4.5 + orderValue(r, level) * 0.25;
        }
    }

    // 3. 天然同花顺（不拆已锁定的炸弹）
    for (let s = 0; s < 4; s += 1) {
        const sm = suitCounts[s];
        for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0; i -= 1) {
            const seq = STRAIGHT_SEQUENCES[i];
            if (seq.ranks.every(r => (counts.get(r) || 0) >= 1 && (sm.get(r) || 0) >= 1)) {
                seq.ranks.forEach(r => {
                    counts.set(r, counts.get(r) - 1);
                    sm.set(r, sm.get(r) - 1);
                });
                turns += 1;
                bombs += 1;
                bombBonus += 19.5 + seq.top * 0.2;
            }
        }
    }

    // 4. 用逢人配优先补同花顺（4 张同花连续 + 1 逢人配）或把 3 张补成 4 炸
    let remWilds = wilds.length;
    if (remWilds > 0) {
        for (let s = 0; s < 4 && remWilds > 0; s += 1) {
            const sm = suitCounts[s];
            for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0 && remWilds > 0; i -= 1) {
                const seq = STRAIGHT_SEQUENCES[i];
                let hit = 0;
                for (let j = 0; j < 5; j += 1) {
                    const r = seq.ranks[j];
                    if ((counts.get(r) || 0) >= 1 && (sm.get(r) || 0) >= 1) hit += 1;
                }
                if (hit === 4) {
                    seq.ranks.forEach(r => {
                        if ((counts.get(r) || 0) >= 1 && (sm.get(r) || 0) >= 1) {
                            counts.set(r, counts.get(r) - 1);
                            sm.set(r, sm.get(r) - 1);
                        }
                    });
                    remWilds -= 1;
                    turns += 1;
                    bombs += 1;
                    bombBonus += 17 + seq.top * 0.2;
                }
            }
        }
    }
    if (remWilds > 0) {
        const triplesDesc = NATURAL_RANKS
            .filter(r => (counts.get(r) || 0) === 3)
            .sort((a, b) => orderValue(b, level) - orderValue(a, level));
        for (let i = 0; i < triplesDesc.length && remWilds > 0; i += 1) {
            const r = triplesDesc[i];
            counts.set(r, 0);
            remWilds -= 1;
            turns += 1;
            bombs += 1;
            bombBonus += 11 + orderValue(r, level) * 0.2;
        }
    }

    // 5. 钢板（连续两个三条）
    for (let i = 0; i < TRIPLE_STRAIGHT_SEQUENCES.length; i += 1) {
        const seq = TRIPLE_STRAIGHT_SEQUENCES[i];
        if (seq.ranks.every(r => (counts.get(r) || 0) === 3)) {
            seq.ranks.forEach(r => counts.set(r, 0));
            turns += 1;
        }
    }

    // 6. 三连对（连续三个对子，不拆三条）
    for (let i = 0; i < PAIR_STRAIGHT_SEQUENCES.length; i += 1) {
        const seq = PAIR_STRAIGHT_SEQUENCES[i];
        if (seq.ranks.every(r => (counts.get(r) || 0) === 2)) {
            seq.ranks.forEach(r => counts.set(r, 0));
            turns += 1;
        }
    }

    // 7. 顺子（优先消单张，最多允许借 1 个对子）
    for (let i = 0; i < STRAIGHT_SEQUENCES.length; i += 1) {
        const seq = STRAIGHT_SEQUENCES[i];
        if (seq.ranks.every(r => (counts.get(r) || 0) >= 1)) {
            const singleHits = seq.ranks.filter(r => counts.get(r) === 1).length;
            if (singleHits >= 3) {
                seq.ranks.forEach(r => counts.set(r, counts.get(r) - 1));
                turns += 1;
            }
        }
    }

    // 8. 统计剩余三条、对子、单张；三条可带对子组成三带二
    let tripleCount = 0;
    let pairCount = 0;
    let singlePenalty = 0;
    let pairPenalty = 0;
    let controlBonus = 0;

    for (const [r, c] of counts.entries()) {
        if (c <= 0) continue;
        const val = orderValue(r, level);
        if (c === 3) {
            tripleCount += 1;
            if (val >= 14) controlBonus += 1.2;
        } else if (c === 2) {
            pairCount += 1;
            if (val <= 9) pairPenalty += 1.2;
            else if (val >= 15) controlBonus += 2.2;
            else if (val === 14) controlBonus += 1.0;
        } else if (c === 1) {
            turns += 1;
            if (val <= 9) singlePenalty += 2.6;
            else if (val <= 12) singlePenalty += 1.1;
            else if (val === 14) controlBonus += 0.9;
            else if (val === 15) controlBonus += 2.0;
            else if (val === 16) controlBonus += 2.8;
            else if (val === 17) controlBonus += 3.8;
        }
    }

    const pairedTriples = Math.min(tripleCount, pairCount);
    turns += tripleCount + (pairCount - pairedTriples);

    const wildBonus = remWilds * 5.0;
    const cost = turns * 10 + singlePenalty + pairPenalty - bombBonus - controlBonus - wildBonus;
    return { cost, turns, bombs };
}

/* ---------------- 困难档分支定界多组合手牌规划评估 ---------------- */

// 在有界深度（<= 4）与节点上限（<= 32）内搜索钢板/三连对/顺子/逢人配同花顺的最优拆分，并结合记牌评估真实控牌力
function evaluateHandHard(handCards, level, unseen) {
    if (handCards.length === 0) return { cost: -120, turns: 0, bombs: 0, controls: 0 };

    const counts = new Int32Array(18);
    const suitCounts = [new Int32Array(18), new Int32Array(18), new Int32Array(18), new Int32Array(18)];
    let wilds = 0;
    for (let i = 0; i < handCards.length; i += 1) {
        const id = handCards[i];
        if (isWild(id, level)) { wilds += 1; continue; }
        const r = cardRank(id);
        counts[r] += 1;
        const s = cardSuit(id);
        if (s !== null) suitCounts[s][r] += 1;
    }

    let baseTurns = 0;
    let baseBombs = 0;
    let baseBombBonus = 0;
    let baseControls = 0;

    // 1. 天王炸
    if (counts[RANK_SMALL_JOKER] === 2 && counts[RANK_BIG_JOKER] === 2) {
        counts[RANK_SMALL_JOKER] = 0;
        counts[RANK_BIG_JOKER] = 0;
        baseTurns += 1;
        baseBombs += 1;
        baseControls += 2;
        baseBombBonus += 28;
    }

    // 2. 自然炸弹（>= 4 张同点）
    for (let i = 0; i < NATURAL_RANKS.length; i += 1) {
        const r = NATURAL_RANKS[i];
        const c = counts[r];
        if (c >= 4) {
            counts[r] = 0;
            for (let s = 0; s < 4; s += 1) suitCounts[s][r] = 0;
            baseTurns += 1;
            baseBombs += 1;
            baseControls += 1;
            const val = orderValue(r, level);
            let bonus = 14 + (c - 4) * 5.0 + val * 0.25;
            if (unseen && isUnbeatableBomb({ type: 'bomb', size: c, rank: val }, unseen)) bonus += 3.0;
            baseBombBonus += bonus;
        }
    }

    // 3. 天然同花顺
    for (let s = 0; s < 4; s += 1) {
        const sm = suitCounts[s];
        for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0; i -= 1) {
            const seq = STRAIGHT_SEQUENCES[i];
            if (counts[seq.ranks[0]] >= 1 && sm[seq.ranks[0]] >= 1
                && counts[seq.ranks[1]] >= 1 && sm[seq.ranks[1]] >= 1
                && counts[seq.ranks[2]] >= 1 && sm[seq.ranks[2]] >= 1
                && counts[seq.ranks[3]] >= 1 && sm[seq.ranks[3]] >= 1
                && counts[seq.ranks[4]] >= 1 && sm[seq.ranks[4]] >= 1) {
                for (let j = 0; j < 5; j += 1) {
                    counts[seq.ranks[j]] -= 1;
                    sm[seq.ranks[j]] -= 1;
                }
                baseTurns += 1;
                baseBombs += 1;
                baseControls += 1.2;
                let bonus = 21 + seq.top * 0.25;
                if (unseen && isUnbeatableBomb({ type: 'straight_flush', size: 5, rank: seq.top }, unseen)) bonus += 3.0;
                baseBombBonus += bonus;
            }
        }
    }

    let best = { cost: Infinity, turns: 99, bombs: baseBombs, controls: baseControls };

    function scoreTail(cnt, remW, curTurns, curBombs, curBombBonus, curControls) {
        let triples = 0;
        let pairs = 0;
        let naturalPairs = 0;
        let singles = 0;
        let pen = 0;
        let ctrlBonus = 0;
        let ctrls = curControls;
        for (let r = 2; r <= 17; r += 1) {
            const c = cnt[r];
            if (c <= 0) continue;
            const val = orderValue(r, level);
            if (c === 3) {
                triples += 1;
                if (unseen && val >= unseen.maxTriple) { ctrlBonus += 3.0; ctrls += 0.8; }
                else if (val >= 14) ctrlBonus += 1.3;
                else if (val <= 8) pen += 0.6;
            } else if (c === 2) {
                pairs += 1;
                if (r < RANK_SMALL_JOKER) naturalPairs += 1;
                if (unseen && val >= unseen.maxPair) { ctrlBonus += 3.5; ctrls += 0.9; }
                else if (val >= 16) { ctrlBonus += 3.0; ctrls += 0.8; }
                else if (val === 15) { ctrlBonus += 2.2; ctrls += 0.5; }
                else if (val === 14) ctrlBonus += 1.0;
                else if (val <= 9) pen += 1.5;
            } else if (c === 1) {
                singles += 1;
                if (unseen && val >= unseen.maxSingle) { ctrlBonus += 4.5; ctrls += 1.0; }
                else if (val === 17) { ctrlBonus += 3.8; ctrls += 0.9; }
                else if (val === 16) { ctrlBonus += 2.8; ctrls += 0.6; }
                else if (val === 15) { ctrlBonus += 2.0; ctrls += 0.4; }
                else if (val === 14) ctrlBonus += 0.9;
                else if (val <= 9) pen += 2.9;
                else pen += 1.2;
            }
        }

        let w = remW;
        let bonus = curBombBonus;
        let bmb = curBombs;
        let t = curTurns;
        // 若有非红桃级牌三条 + 逢人配，优先合出级牌 4/5 炸
        if (w > 0 && cnt[level] === 3 && triples > 0) {
            const extra = w >= 2 && triples === 1 ? 2 : 1;
            triples -= 1;
            w -= extra;
            t += 1;
            bmb += 1;
            ctrls += 1.2;
            bonus += 13.5 + (extra === 2 ? 7.0 : 0) + 15 * 0.25;
        }
        // 剩余逢人配把三条补成 4 炸，或 2 张逢人配把对子补成 4 炸
        while (w > 0 && triples > 0) {
            triples -= 1; w -= 1; t += 1; bmb += 1; ctrls += 1; bonus += 11.5;
        }
        if (w > 0 && bmb > 0 && triples === 0 && singles <= 2) {
            // 剩余逢人配给已有炸弹升档（如 4 炸升 5 炸）
            bonus += w * 6.0;
            w = 0;
        }
        if (w >= 2 && naturalPairs > 0) {
            pairs -= 1; naturalPairs -= 1; w -= 2; t += 1; bmb += 1; ctrls += 1; bonus += 11.0;
        }

        const paired = Math.min(triples, pairs);
        let tailTurns = triples + (pairs - paired) + singles;
        if (w > 0) {
            const freeTriples = triples - paired;
            if (freeTriples > 0 && singles > 0) {
                const use = Math.min(w, freeTriples, singles);
                tailTurns -= use;
                w -= use;
            }
            if (w > 0 && singles >= 2) {
                const use = Math.min(w, Math.floor(singles / 2));
                pen = Math.max(0, pen - use * 2.2);
            }
        }
        const totalTurns = t + tailTurns;
        const cost = totalTurns * 10.5 + pen - bonus - ctrlBonus - w * 5.2;
        if (cost < best.cost) {
            best = { cost, turns: totalTurns, bombs: bmb, controls: ctrls };
        }
    }

    // 检查逢人配同花顺候选（4 张同花 + 1 逢人配，或 3 张同花 + 2 逢人配）
    const sfCandidates = [];
    if (wilds > 0) {
        for (let s = 0; s < 4; s += 1) {
            const sm = suitCounts[s];
            for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0; i -= 1) {
                const seq = STRAIGHT_SEQUENCES[i];
                let hit = 0;
                for (let j = 0; j < 5; j += 1) {
                    if (counts[seq.ranks[j]] >= 1 && sm[seq.ranks[j]] >= 1) hit += 1;
                }
                if (hit === 4 || (hit === 3 && wilds >= 2)) {
                    sfCandidates.push({ s, seq, need: 5 - hit });
                }
            }
        }
        sfCandidates.sort((a, b) => a.need - b.need || b.seq.top - a.seq.top);
    }

    let nodes = 0;
    function dfs(cnt, remW, curTurns, curBombs, curBombBonus, curControls, depth) {
        scoreTail(cnt, remW, curTurns, curBombs, curBombBonus, curControls);
        if (depth >= 4 || nodes > 32) return;
        nodes += 1;

        // 钢板（含 1 逢人配补齐）
        for (let i = 0; i < TRIPLE_STRAIGHT_SEQUENCES.length; i += 1) {
            const seq = TRIPLE_STRAIGHT_SEQUENCES[i];
            const c0 = cnt[seq.ranks[0]];
            const c1 = cnt[seq.ranks[1]];
            const need = Math.max(0, 3 - c0) + Math.max(0, 3 - c1);
            if (need <= remW && c0 >= 2 && c1 >= 2) {
                const u0 = Math.min(3, c0);
                const u1 = Math.min(3, c1);
                cnt[seq.ranks[0]] -= u0;
                cnt[seq.ranks[1]] -= u1;
                dfs(cnt, remW - need, curTurns + 1, curBombs, curBombBonus + (need === 0 ? 1.5 : 0), curControls, depth + 1);
                cnt[seq.ranks[0]] += u0;
                cnt[seq.ranks[1]] += u1;
                break;
            }
        }

        // 三连对（含 1 逢人配补齐）
        for (let i = 0; i < PAIR_STRAIGHT_SEQUENCES.length; i += 1) {
            const seq = PAIR_STRAIGHT_SEQUENCES[i];
            const c0 = cnt[seq.ranks[0]];
            const c1 = cnt[seq.ranks[1]];
            const c2 = cnt[seq.ranks[2]];
            const need = Math.max(0, 2 - c0) + Math.max(0, 2 - c1) + Math.max(0, 2 - c2);
            if (need <= remW && (need === 0 ? (c0 >= 2 && c1 >= 2 && c2 >= 2) : (c0 >= 1 && c1 >= 1 && c2 >= 1 && need === 1))) {
                const u0 = Math.min(2, c0);
                const u1 = Math.min(2, c1);
                const u2 = Math.min(2, c2);
                cnt[seq.ranks[0]] -= u0;
                cnt[seq.ranks[1]] -= u1;
                cnt[seq.ranks[2]] -= u2;
                dfs(cnt, remW - need, curTurns + 1, curBombs, curBombBonus + (need === 0 ? 1.2 : 0), curControls, depth + 1);
                cnt[seq.ranks[0]] += u0;
                cnt[seq.ranks[1]] += u1;
                cnt[seq.ranks[2]] += u2;
                break;
            }
        }

        // 顺子（允许消 >= 2 单张，或 1 逢人配消 >= 3 单张）
        let tried = 0;
        for (let i = 0; i < STRAIGHT_SEQUENCES.length && tried < 2; i += 1) {
            const seq = STRAIGHT_SEQUENCES[i];
            let present = 0;
            let singles = 0;
            for (let j = 0; j < 5; j += 1) {
                const c = cnt[seq.ranks[j]];
                if (c >= 1) present += 1;
                if (c === 1) singles += 1;
            }
            if (present === 5 && singles >= 2) {
                for (let j = 0; j < 5; j += 1) cnt[seq.ranks[j]] -= 1;
                dfs(cnt, remW, curTurns + 1, curBombs, curBombBonus + 0.8, curControls, depth + 1);
                for (let j = 0; j < 5; j += 1) cnt[seq.ranks[j]] += 1;
                tried += 1;
            } else if (present === 4 && remW >= 1 && singles >= 3 && tried === 0) {
                const taken = [];
                for (let j = 0; j < 5; j += 1) {
                    if (cnt[seq.ranks[j]] >= 1) {
                        cnt[seq.ranks[j]] -= 1;
                        taken.push(seq.ranks[j]);
                    }
                }
                dfs(cnt, remW - 1, curTurns + 1, curBombs, curBombBonus, curControls, depth + 1);
                for (let j = 0; j < taken.length; j += 1) cnt[taken[j]] += 1;
                tried += 1;
            }
        }
    }

    // 分支 0：不先用逢人配组同花顺
    dfs(counts, wilds, baseTurns, baseBombs, baseBombBonus, baseControls, 0);
    // 分支 1：先用逢人配组最优同花顺
    if (sfCandidates.length > 0) {
        const sf = sfCandidates[0];
        const cnt2 = counts.slice();
        const sm = suitCounts[sf.s];
        for (let j = 0; j < 5; j += 1) {
            const r = sf.seq.ranks[j];
            if (cnt2[r] >= 1 && sm[r] >= 1) cnt2[r] -= 1;
        }
        nodes = 0;
        dfs(cnt2, wilds - sf.need, baseTurns + 1, baseBombs + 1, baseBombBonus + 18 + sf.seq.top * 0.25, baseControls + 1.1, 0);
    }

    return best;
}

/* ---------------- 记牌（仅基于 view，供 hard 使用） ---------------- */

function computeUnseen(view) {
    const level = view.hand.level;
    const mySeat = view.me ? view.me.seat_index : null;
    const myTeam = mySeat !== null && mySeat !== undefined ? teamOf(mySeat) : null;
    const seen = new Set(view.me ? view.me.cards : []);
    const history = view.hand.history || [];
    for (let i = 0; i < history.length; i += 1) {
        const played = history[i].cards;
        if (played) {
            for (let j = 0; j < played.length; j += 1) seen.add(played[j]);
        }
    }

    const byRank = new Map();
    const bySuitRank = [new Map(), new Map(), new Map(), new Map()];
    let wilds = 0;
    const all = createDeck();
    for (let i = 0; i < DECK_SIZE; i += 1) {
        const id = all[i];
        if (seen.has(id)) continue;
        if (isWild(id, level)) {
            wilds += 1;
            continue;
        }
        const r = cardRank(id);
        byRank.set(r, (byRank.get(r) || 0) + 1);
        const s = cardSuit(id);
        if (s !== null) {
            bySuitRank[s].set(r, (bySuitRank[s].get(r) || 0) + 1);
        }
    }

    const seats = view.seats || [];
    const oppSeats = myTeam !== null
        ? seats.filter(s => teamOf(s.seat_index) !== myTeam && s.card_count > 0)
        : seats.filter(s => s.card_count > 0);
    const maxOppCards = oppSeats.length ? Math.max(...oppSeats.map(s => s.card_count)) : 0;

    let maxSingle = -1;
    let maxPair = -1;
    let maxTriple = -1;
    let maxNaturalBomb = 0;

    for (const [r, c] of byRank.entries()) {
        if (c <= 0) continue;
        const val = orderValue(r, level);
        if (val > maxSingle) maxSingle = val;
        if (r >= RANK_SMALL_JOKER) {
            if (c >= 2 && maxOppCards >= 2 && val > maxPair) maxPair = val;
        } else {
            if (c + wilds >= 2 && maxOppCards >= 2 && val > maxPair) maxPair = val;
            if (c + wilds >= 3 && maxOppCards >= 3 && val > maxTriple) maxTriple = val;
            const possibleBomb = Math.min(c + wilds, maxOppCards);
            if (possibleBomb > maxNaturalBomb) maxNaturalBomb = possibleBomb;
        }
    }
    if (wilds > 0 && 15 > maxSingle) maxSingle = 15;
    if (wilds >= 2 && maxOppCards >= 2 && 15 > maxPair) maxPair = 15;

    const hasJokerBomb = maxOppCards >= 4
        && (byRank.get(RANK_SMALL_JOKER) || 0) === 2
        && (byRank.get(RANK_BIG_JOKER) || 0) === 2;

    let maxStraightFlushTop = -1;
    if (maxOppCards >= 5) {
        for (let s = 0; s < 4; s += 1) {
            const sm = bySuitRank[s];
            for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0; i -= 1) {
                const seq = STRAIGHT_SEQUENCES[i];
                if (seq.top <= maxStraightFlushTop) break;
                let missing = 0;
                for (let j = 0; j < 5; j += 1) {
                    if (!(sm.get(seq.ranks[j]) > 0)) missing += 1;
                }
                if (missing <= wilds) {
                    maxStraightFlushTop = seq.top;
                    break;
                }
            }
        }
    }

    let maxStraightTop = -1;
    if (maxOppCards >= 5) {
        for (let i = STRAIGHT_SEQUENCES.length - 1; i >= 0; i -= 1) {
            const seq = STRAIGHT_SEQUENCES[i];
            let missing = 0;
            for (let j = 0; j < 5; j += 1) {
                if (!(byRank.get(seq.ranks[j]) > 0)) missing += 1;
            }
            if (missing <= wilds) { maxStraightTop = seq.top; break; }
        }
    }

    let maxPairStraightTop = -1;
    if (maxOppCards >= 6) {
        for (let i = PAIR_STRAIGHT_SEQUENCES.length - 1; i >= 0; i -= 1) {
            const seq = PAIR_STRAIGHT_SEQUENCES[i];
            let missing = 0;
            for (let j = 0; j < 3; j += 1) {
                const cnt = byRank.get(seq.ranks[j]) || 0;
                if (cnt < 2) missing += (2 - cnt);
            }
            if (missing <= wilds) { maxPairStraightTop = seq.top; break; }
        }
    }

    let maxTripleStraightTop = -1;
    if (maxOppCards >= 6) {
        for (let i = TRIPLE_STRAIGHT_SEQUENCES.length - 1; i >= 0; i -= 1) {
            const seq = TRIPLE_STRAIGHT_SEQUENCES[i];
            let missing = 0;
            for (let j = 0; j < 2; j += 1) {
                const cnt = byRank.get(seq.ranks[j]) || 0;
                if (cnt < 3) missing += (3 - cnt);
            }
            if (missing <= wilds) { maxTripleStraightTop = seq.top; break; }
        }
    }

    return {
        level,
        byRank,
        bySuitRank,
        wilds,
        maxOppCards,
        maxSingle,
        maxPair,
        maxTriple,
        maxNaturalBomb,
        hasJokerBomb,
        maxStraightFlushTop,
        maxStraightTop,
        maxPairStraightTop,
        maxTripleStraightTop,
    };
}

function hasStrongerNormalBomb(size, rank, unseen) {
    if (unseen.maxOppCards < size) return false;
    for (const [r, c] of unseen.byRank.entries()) {
        if (r >= RANK_SMALL_JOKER || c <= 0) continue;
        const maxLen = Math.min(c + unseen.wilds, unseen.maxOppCards);
        if (maxLen > size) return true;
        if (maxLen === size && orderValue(r, unseen.level) > rank) return true;
    }
    return false;
}

// 外面是否绝对不可能有更大炸弹压过（覆盖天王炸、6..10 炸、同花顺、5 炸、4 炸）
function isUnbeatableBomb(combo, unseen) {
    if (!combo || !unseen) return false;
    const tier = bombTier(combo);
    if (tier === 0) return false;
    if (combo.type === 'joker_bomb') return true;
    if (unseen.hasJokerBomb) return false;
    if (tier >= 4) {
        return !hasStrongerNormalBomb(combo.size, combo.rank, unseen);
    }
    if (combo.type === 'straight_flush') {
        if (unseen.maxNaturalBomb >= 6) return false;
        return unseen.maxStraightFlushTop <= combo.rank;
    }
    if (unseen.maxStraightFlushTop >= 0) return false;
    return !hasStrongerNormalBomb(combo.size, combo.rank, unseen);
}

// 不考虑对方砸炸弹时，外面同牌型是否无人能压过
function isUnbeatableNonBomb(combo, unseen) {
    if (!combo || !unseen) return false;
    switch (combo.type) {
        case 'single':
            return combo.rank >= unseen.maxSingle;
        case 'pair':
            return unseen.maxOppCards < 2 || combo.rank >= unseen.maxPair;
        case 'triple':
            return unseen.maxOppCards < 3 || combo.rank >= unseen.maxTriple;
        case 'full_house':
            return unseen.maxOppCards < 5 || combo.rank >= unseen.maxTriple;
        case 'straight':
            return unseen.maxOppCards < 5 || combo.rank >= unseen.maxStraightTop;
        case 'pair_straight':
            return unseen.maxOppCards < 6 || combo.rank >= unseen.maxPairStraightTop;
        case 'triple_straight':
            return unseen.maxOppCards < 6 || combo.rank >= unseen.maxTripleStraightTop;
        default:
            return false;
    }
}

function isUnbeatablePlay(combo, unseen) {
    if (!combo || !unseen) return false;
    return bombTier(combo) > 0
        ? isUnbeatableBomb(combo, unseen)
        : isUnbeatableNonBomb(combo, unseen);
}

/* ---------------- 进贡与还贡决策 ---------------- */

function decideTribute(view, difficulty) {
    const hand = view.me.cards;
    const level = view.hand.level;
    const candidates = tributeCandidates(hand, level);
    let chosen = candidates[0];
    if (difficulty !== 'easy' && candidates.length > 1) {
        const unseen = difficulty === 'hard' ? computeUnseen(view) : null;
        let bestCost = Infinity;
        for (let i = 0; i < candidates.length; i += 1) {
            const card = candidates[i];
            const cost = unseen
                ? evaluateHandHard(removeCards(hand, [card]), level, unseen).cost
                : evaluateHand(removeCards(hand, [card]), level).cost;
            if (cost < bestCost) { bestCost = cost; chosen = card; }
        }
    }
    return {
        action: 'tribute',
        card: chosen,
        reason: `按规则进贡最大牌 ${cardLabel(chosen)}`,
    };
}

function decideReturn(view, difficulty) {
    const hand = view.me.cards;
    const level = view.hand.level;
    const candidates = returnCandidates(hand, level);

    if (difficulty === 'easy') {
        const sorted = sortCards(candidates, level);
        const card = sorted[sorted.length - 1];
        return { action: 'return', card, reason: `还贡最小牌 ${cardLabel(card)}` };
    }

    const unseen = difficulty === 'hard' ? computeUnseen(view) : null;
    const baseEval = unseen ? evaluateHandHard(hand, level, unseen) : evaluateHand(hand, level);
    const baseCoreBombs = countCoreBombs(hand, level);
    const baseNaturalSF = countNaturalStraightFlushes(hand, level);
    const rankCounts = new Map();
    for (let i = 0; i < hand.length; i += 1) {
        const r = cardRank(hand[i]);
        rankCounts.set(r, (rankCounts.get(r) || 0) + 1);
    }

    let bestCard = candidates[0];
    let bestScore = Infinity;
    for (let i = 0; i < candidates.length; i += 1) {
        const card = candidates[i];
        const r = cardRank(card);
        const val = orderValue(r, level);
        const cnt = rankCounts.get(r) || 1;
        const rem = removeCards(hand, [card]);
        const remEval = unseen
            ? evaluateHandHard(rem, level, unseen)
            : evaluateHand(rem, level);
        let score = (remEval.cost - baseEval.cost) * 4 + val * 0.85;
        if (countNaturalStraightFlushes(rem, level) < baseNaturalSF) score += 400;
        if (countCoreBombs(rem, level) < baseCoreBombs || remEval.bombs < baseEval.bombs) score += 260;
        if (isWild(card, level)) score += 1000;
        else if (r === level) score += 500;
        if (cnt === 2) score += 12;
        else if (cnt === 3) score += 24;
        else if (cnt >= 4) score += 120;
        if (score < bestScore) { bestScore = score; bestCard = card; }
    }
    return {
        action: 'return',
        card: bestCard,
        reason: `尽量不拆牌型，还贡 ${cardLabel(bestCard)}`,
    };
}

/* ---------------- 出牌与跟牌决策 ---------------- */

function makePlay(play, reason) {
    return {
        action: 'play',
        cards: play.cards.slice(),
        chosenKey: play.combo.key,
        reason,
    };
}

function decideEasy(hand, level, leadCombo) {
    const plays = generatePlays(hand, level, leadCombo).filter(item => !isDowngradedCombo(item, level));
    if (!plays.length) return { action: 'pass', reason: '没有能压过的牌，选择不出' };
    const nonBombs = plays.filter(item => bombTier(item.combo) === 0);
    const chosen = nonBombs.length ? nonBombs[0] : plays[0];
    if (!leadCombo) {
        return makePlay(chosen, `首出最小一手 ${chosen.combo.label}`);
    }
    return makePlay(chosen, `用最小能压过的 ${chosen.combo.label} 跟牌`);
}

function decideSmart(view, difficulty) {
    const isHard = difficulty === 'hard';
    const seat = view.me.seat_index;
    const hand = view.me.cards;
    const level = view.hand.level;
    const leadObj = view.hand.lead;
    const isFollowing = Boolean(leadObj && leadObj.seat_index !== seat);
    const leadCombo = isFollowing ? leadObj.combo : null;

    const myTeam = teamOf(seat);
    const partnerSeat = partnerOf(seat);
    const partnerInfo = view.seats.find(s => s.seat_index === partnerSeat);
    const partnerCards = partnerInfo ? partnerInfo.card_count : 0;
    const opponents = view.seats.filter(s => teamOf(s.seat_index) !== myTeam && s.card_count > 0);
    const minOppCards = opponents.length ? Math.min(...opponents.map(s => s.card_count)) : 99;
    const leadSeatCards = isFollowing
        ? (view.seats.find(s => s.seat_index === leadObj.seat_index)?.card_count ?? 99)
        : 99;

    const nextSeatInfo = view.seats.find(s => s.seat_index === ((seat + 1) % 4));
    const nextOppCards = nextSeatInfo && teamOf(nextSeatInfo.seat_index) !== myTeam && nextSeatInfo.card_count > 0
        ? nextSeatInfo.card_count
        : 99;

    const unseen = isHard ? computeUnseen(view) : null;
    const evalFn = isHard
        ? (cardsArg) => evaluateHandHard(cardsArg, level, unseen)
        : (cardsArg) => evaluateHand(cardsArg, level);
    const baseEval = evalFn(hand);
    const baseCoreBombs = countCoreBombs(hand, level);

    const plays = generatePlays(hand, level, leadCombo).filter(item => !isDowngradedCombo(item, level));

    // 1. 跟牌：队友当前领出
    if (isFollowing && leadObj.seat_index === partnerSeat) {
        const singleDanger = nextOppCards === 1
            && leadCombo.type === 'single'
            && (isHard ? leadCombo.rank < unseen.maxSingle && leadCombo.rank <= 13 : leadCombo.rank <= 11);
        const pairDanger = nextOppCards === 2
            && leadCombo.type === 'pair'
            && (partnerCards === 0 || partnerCards >= 2)
            && (isHard ? leadCombo.rank < unseen.maxPair && leadCombo.rank <= 12 : leadCombo.rank <= 11);

        if ((singleDanger || pairDanger) && plays.length > 0) {
            const sameTypePlays = plays.filter(item => {
                if (item.combo.type !== leadCombo.type) return false;
                if (countWilds(item.cards, level) > 0) return false;
                return countCoreBombs(removeCards(hand, item.cards), level) >= baseCoreBombs;
            });

            if (sameTypePlays.length > 0) {
                const strongBlockers = sameTypePlays.filter(item => (
                    (unseen && isUnbeatableNonBomb(item.combo, unseen)) || item.combo.rank >= 13
                ));
                if (strongBlockers.length > 0) {
                    const pick = strongBlockers[strongBlockers.length - 1];
                    return makePlay(pick, `下家对手只剩 ${nextOppCards} 张，用 ${pick.combo.label} 压过队友阻击`);
                }
            }
        }
        return { action: 'pass', reason: '队友当前最大，让牌保住队友牌权' };
    }

    if (!plays.length) {
        return { action: 'pass', reason: '手里压不过当前牌，选择不出' };
    }

    // 2. 首出
    if (!isFollowing) {
        let candidates = plays;
        if (minOppCards === 1) {
            const multi = plays.filter(item => item.cards.length >= 2 && bombTier(item.combo) === 0);
            if (multi.length) candidates = multi;
        }

        const nonBombs = candidates.filter(item => bombTier(item.combo) === 0);
        const finishingBombs = plays.filter(item => {
            if (bombTier(item.combo) === 0) return false;
            const rem = removeCards(hand, item.cards);
            return rem.length > 0 && Boolean(identify(rem, level));
        });
        const pool = nonBombs.length ? [...nonBombs, ...finishingBombs] : plays;

        let bestPlay = pool[0];
        let bestScore = Infinity;
        let bestReason = '';

        for (let i = 0; i < pool.length; i += 1) {
            const item = pool[i];
            const rem = removeCards(hand, item.cards);
            const remEval = evalFn(rem);
            const wildUsed = countWilds(item.cards, level);
            const tier = bombTier(item.combo);
            const isBomb = tier > 0;
            const brokeBomb = !isBomb && countCoreBombs(rem, level) < baseCoreBombs;
            const loneWildSingle = item.combo.type === 'single' && wildUsed > 0;
            const unbeatable = unseen ? isUnbeatablePlay(item.combo, unseen) : false;
            const remFinishable = rem.length > 0 && Boolean(identify(rem, level));

            let score;
            // 两手必走收尾特判：剩余 rem 本身就是合法一手时，首要目标是让先打出的 item 最大概率保住牌权
            if (remFinishable && (isBomb || (isHard && unbeatable && !loneWildSingle))) {
                if (isBomb) {
                    score = (isHard && unbeatable ? -90 : -75) + tier * 0.5 - item.cards.length * 0.4;
                } else {
                    score = -60 - item.cards.length * 0.4;
                }
            } else {
                score = (remEval.cost - baseEval.cost);
                score -= item.cards.length * 1.6;
                if (minOppCards === 1 && item.combo.type === 'single') {
                    score -= item.combo.rank * 0.9;
                } else {
                    score += item.combo.rank * 0.45;
                }

                if (wildUsed > 0 && !isBomb) score += wildUsed * (isHard ? 4.5 : 5.0);
                if (loneWildSingle && hand.length >= 3 && !remFinishable) score += 18;
                if (brokeBomb && !remFinishable) score += 26;

                if (isBomb) {
                    score += 24 + tier * 3;
                }

                if (minOppCards === 2 && item.combo.type === 'pair' && item.combo.rank < 13) {
                    score += 14;
                }

                // 队友助攻（严格限定 partnerCards === 1 / 2，绝不把 partnerCards === 0 当成助攻）
                if (partnerCards === 1 && minOppCards > 1 && item.combo.type === 'single' && !loneWildSingle && !brokeBomb && item.combo.rank <= 11) {
                    score -= 16;
                } else if (partnerCards === 2 && minOppCards > 2 && item.combo.type === 'pair' && !brokeBomb && wildUsed === 0 && item.combo.rank <= 11) {
                    score -= 12;
                }

                if (isHard && !isBomb && !loneWildSingle && !brokeBomb) {
                    if (remFinishable) {
                        score -= 14;
                    } else if (unbeatable && item.cards.length >= 3) {
                        score -= 11;
                    } else if (unbeatable && item.cards.length <= 2 && remEval.turns >= 2 && minOppCards > 2) {
                        score += 4;
                    }
                    // 手握炸弹且手数不多时，积极打长牌加速跑完
                    if (baseEval.bombs >= 1 && baseEval.turns <= baseEval.bombs + 3 && item.cards.length >= 3) {
                        score -= 4;
                    }
                } else if (remFinishable && !isBomb) {
                    score -= 12;
                }
            }

            if (score < bestScore) {
                bestScore = score;
                bestPlay = item;
                if (isBomb && remFinishable) {
                    bestReason = `先打 ${item.combo.label} 控牌准备收尾`;
                } else if (minOppCards === 1 && item.cards.length >= 2) {
                    bestReason = `对手报单，首出 ${item.combo.label} 防守`;
                } else if (unbeatable && remFinishable) {
                    bestReason = `记牌确认外面无人能压，先打 ${item.combo.label} 控牌收尾`;
                } else if (partnerCards === 1 && item.combo.type === 'single' && item.combo.rank <= 11) {
                    bestReason = `队友只剩 1 张，出 ${item.combo.label} 助攻`;
                } else if (partnerCards === 2 && item.combo.type === 'pair' && item.combo.rank <= 11) {
                    bestReason = `队友只剩 2 张，出 ${item.combo.label} 助攻`;
                } else {
                    bestReason = `顺手消牌，首出 ${item.combo.label}`;
                }
            }
        }
        return makePlay(bestPlay, bestReason);
    }

    // 3. 跟对手牌
    const urgent = minOppCards <= 5 || leadSeatCards <= 6;
    const critical = minOppCards <= 3 || leadSeatCards <= 3;
    const oppLeadingLong = leadCombo.size >= 5;

    let bestPlay = null;
    let bestScore = Infinity;
    let bestReason = '';

    for (let i = 0; i < plays.length; i += 1) {
        const item = plays[i];
        const tier = bombTier(item.combo);
        const isBomb = tier > 0;
        const rem = removeCards(hand, item.cards);
        const remEval = evalFn(rem);
        const wildUsed = countWilds(item.cards, level);
        const brokeBomb = !isBomb && countCoreBombs(rem, level) < baseCoreBombs;
        const loneWildSingle = item.combo.type === 'single' && wildUsed > 0;
        const remFinishable = rem.length > 0 && Boolean(identify(rem, level));
        const unbeatable = unseen ? isUnbeatablePlay(item.combo, unseen) : false;

        let score = (remEval.cost - baseEval.cost);
        score += item.combo.rank * 0.55;
        if (wildUsed > 0 && !isBomb) score += wildUsed * (isHard ? 6.0 : 6.5);
        if (loneWildSingle && hand.length >= 3 && !remFinishable) score += 18;
        if (brokeBomb && !remFinishable) score += 28;

        if (isBomb) {
            if (remFinishable) {
                score -= (isHard && unbeatable) ? 58 : 42;
                score += tier * 1.2;
            } else if (isHard && remEval.turns <= remEval.bombs + 2 && remEval.turns <= 4) {
                // 困难档：炸完剩极少手数且手握后续炸弹/控牌时主动抢权冲刺
                score -= 10 - tier * 2.0;
            } else if (isHard && baseEval.bombs >= 2 && (leadSeatCards <= 9 || oppLeadingLong)) {
                // 困难档：多炸在手时积极打断对手长牌与中后期冲刺，避免憋炸带走
                score += 2 + tier * 2.5;
            } else if (critical) {
                score += tier * (isHard ? 2.0 : 2.5) - (isHard ? 6 : 0);
            } else if (urgent) {
                score += (isHard ? 4 : 10) + tier * (isHard ? 3.0 : 3.5);
            } else {
                score += (isHard ? 24 : 36) + tier * (isHard ? 4.5 : 5.0);
            }
        } else if (isHard && unbeatable && !brokeBomb && !loneWildSingle && wildUsed === 0 && (urgent || oppLeadingLong)) {
            score -= 6;
        }

        if (remFinishable) score -= (isHard ? 20 : 18);

        if (score < bestScore) {
            bestScore = score;
            bestPlay = item;
            if (isBomb) {
                bestReason = remFinishable
                    ? `炸掉夺权并准备收尾：${item.combo.label}`
                    : `果断用 ${item.combo.label} 拦截夺权`;
            } else if (unbeatable && (urgent || oppLeadingLong)) {
                bestReason = `记牌用大牌 ${item.combo.label} 强行夺回牌权`;
            } else {
                bestReason = `跟出 ${item.combo.label} 压过对手`;
            }
        }
    }

    const passThreshold = critical
        ? (isHard ? 44 : 40)
        : (urgent ? (isHard ? 24 : 22) : (isHard ? 13 : 12));
    if (!bestPlay || bestScore > passThreshold) {
        return { action: 'pass', reason: '保留关键牌型与炸弹，暂不硬压' };
    }
    return makePlay(bestPlay, bestReason);
}

/* ---------------- 唯一决策入口 ---------------- */

function decide(view, difficulty = 'normal') {
    const levelName = LEVELS.includes(difficulty) ? difficulty : 'normal';
    const phase = view.hand.phase;

    if (phase === 'tribute') return decideTribute(view, levelName);
    if (phase === 'return') return decideReturn(view, levelName);

    const seat = view.me.seat_index;
    const hand = view.me.cards;
    const level = view.hand.level;
    const leadObj = view.hand.lead;
    const leadCombo = leadObj && leadObj.seat_index !== seat ? leadObj.combo : null;

    // 任意难度：能一手出完立刻出完
    const finishAll = resolvePlay(hand, level, leadCombo);
    if (!finishAll.error) {
        return {
            action: 'play',
            cards: finishAll.combo.cards.slice(),
            chosenKey: finishAll.combo.key,
            reason: `直接一手出完：${finishAll.combo.label}`,
        };
    }

    if (levelName === 'easy') return decideEasy(hand, level, leadCombo);
    return decideSmart(view, levelName);
}

module.exports = {
    LEVELS,
    LEVEL_LABELS,
    computeUnseen,
    countCoreBombs,
    decide,
    evaluateHand,
    evaluateHandHard,
    isUnbeatableBomb,
    isUnbeatableNonBomb,
};
