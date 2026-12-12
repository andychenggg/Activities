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

/* ---------------- 快速手牌结构评估（供 normal / hard） ---------------- */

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
            bombBonus += 13 + (c - 4) * 4 + orderValue(r, level) * 0.25;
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
                bombBonus += 19 + seq.top * 0.2;
            }
        }
    }

    // 4. 用逢人配把 3 张补成 4 炸（估算潜力）
    let remWilds = wilds.length;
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

    // 三条与对子尽量配成三带二减少手数
    const pairedTriples = Math.min(tripleCount, pairCount);
    turns += tripleCount + (pairCount - pairedTriples);

    // 保留逢人配的灵活性价值
    const wildBonus = remWilds * 4.5;
    const cost = turns * 10 + singlePenalty + pairPenalty - bombBonus - controlBonus - wildBonus;
    return { cost, turns, bombs };
}

/* ---------------- 记牌（仅基于 view，供 hard 使用） ---------------- */

function computeUnseen(view) {
    const level = view.hand.level;
    const seen = new Set(view.me ? view.me.cards : []);
    const history = view.hand.history || [];
    for (let i = 0; i < history.length; i += 1) {
        const played = history[i].cards;
        if (played) {
            for (let j = 0; j < played.length; j += 1) seen.add(played[j]);
        }
    }

    const byRank = new Map();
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
    }

    let maxSingle = -1;
    let maxPair = -1;
    let maxTriple = -1;
    let maxNaturalBomb = 0;

    for (const [r, c] of byRank.entries()) {
        if (c <= 0) continue;
        const val = orderValue(r, level);
        if (val > maxSingle) maxSingle = val;
        if (r >= RANK_SMALL_JOKER) {
            if (c >= 2 && val > maxPair) maxPair = val;
        } else {
            if (c + wilds >= 2 && val > maxPair) maxPair = val;
            if (c + wilds >= 3 && val > maxTriple) maxTriple = val;
            if (c + wilds > maxNaturalBomb) maxNaturalBomb = c + wilds;
        }
    }
    if (wilds > 0 && 15 > maxSingle) maxSingle = 15;
    if (wilds >= 2 && 15 > maxPair) maxPair = 15;

    const hasJokerBomb = (byRank.get(RANK_SMALL_JOKER) || 0) === 2
        && (byRank.get(RANK_BIG_JOKER) || 0) === 2;

    return { byRank, wilds, maxSingle, maxPair, maxTriple, maxNaturalBomb, hasJokerBomb };
}

// 不考虑对方砸炸弹时，外面同牌型是否无人能压过
function isUnbeatableNonBomb(combo, unseen) {
    if (!combo) return false;
    switch (combo.type) {
        case 'single':
            return combo.rank >= unseen.maxSingle;
        case 'pair':
            return combo.rank >= unseen.maxPair;
        case 'triple':
        case 'full_house':
            return combo.rank >= unseen.maxTriple;
        case 'straight':
        case 'pair_straight':
        case 'triple_straight':
            return combo.rank >= 14;
        default:
            return false;
    }
}

function isUnbeatableBomb(combo, unseen) {
    if (combo.type === 'joker_bomb') return true;
    if (unseen.hasJokerBomb) return false;
    const tier = bombTier(combo);
    if (tier >= 4) {
        // 6+ 张炸：看外面能否凑出更大张数
        return unseen.maxNaturalBomb < combo.size;
    }
    return false;
}

/* ---------------- 进贡与还贡决策 ---------------- */

function decideTribute(view, difficulty) {
    const hand = view.me.cards;
    const level = view.hand.level;
    const candidates = tributeCandidates(hand, level);
    let chosen = candidates[0];
    if (difficulty !== 'easy' && candidates.length > 1) {
        // 优先选出后剩余手牌结构更优的那张（例如不拆同花顺）
        let bestCost = Infinity;
        for (let i = 0; i < candidates.length; i += 1) {
            const card = candidates[i];
            const cost = evaluateHand(removeCards(hand, [card]), level).cost;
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
    const candidates = returnCandidates(hand);

    if (difficulty === 'easy') {
        const sorted = sortCards(candidates, level);
        const card = sorted[sorted.length - 1];
        return { action: 'return', card, reason: `还贡最小牌 ${cardLabel(card)}` };
    }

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
        let score = val;
        if (isWild(card, level)) score += 1000;
        else if (r === level) score += 500;
        if (cnt === 2) score += 30;
        else if (cnt === 3) score += 80;
        else if (cnt >= 4) score += 300;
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
    const plays = generatePlays(hand, level, leadCombo);
    if (!plays.length) return { action: 'pass', reason: '没有能压过的牌，选择不出' };
    const nonBombs = plays.filter(item => bombTier(item.combo) === 0);
    const chosen = nonBombs.length ? nonBombs[0] : plays[0];
    if (!leadCombo) {
        return makePlay(chosen, `首出最小一手 ${chosen.combo.label}`);
    }
    return makePlay(chosen, `用最小能压过的 ${chosen.combo.label} 跟牌`);
}

function decideSmart(view, difficulty) {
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

    const unseen = difficulty === 'hard' ? computeUnseen(view) : null;
    const baseEval = evaluateHand(hand, level);

    // 1. 跟牌：队友出牌一律不压（能一手出完的情况已在入口处理）
    if (isFollowing && leadObj.seat_index === partnerSeat) {
        return { action: 'pass', reason: '队友当前最大，让牌保住队友牌权' };
    }

    const plays = generatePlays(hand, level, leadCombo);
    if (!plays.length) {
        return { action: 'pass', reason: '手里压不过当前牌，选择不出' };
    }

    // 2. 首出
    if (!isFollowing) {
        let candidates = plays;
        // 对手只剩 1 张（报单）时，有其他可出牌型就不出单张
        if (minOppCards === 1) {
            const multi = plays.filter(item => item.cards.length >= 2);
            if (multi.length) candidates = multi;
        }
        const nonBombs = candidates.filter(item => bombTier(item.combo) === 0);
        const pool = nonBombs.length ? nonBombs : candidates;

        let bestPlay = pool[0];
        let bestScore = Infinity;
        let bestReason = '';

        for (let i = 0; i < pool.length; i += 1) {
            const item = pool[i];
            const rem = removeCards(hand, item.cards);
            const remEval = evaluateHand(rem, level);
            const wildUsed = countWilds(item.cards, level);
            const isBomb = bombTier(item.combo) > 0;
            const unbeatable = unseen ? isUnbeatableNonBomb(item.combo, unseen) : false;

            // 如果打完这手剩下可以一手出完，大幅优先
            const remFinishable = rem.length > 0 && Boolean(identify(rem, level));

            let score = (remEval.cost - baseEval.cost);
            // 鼓励小牌先走、多张组合优先消牌
            score -= item.cards.length * 1.6;
            score += item.combo.rank * 0.45;
            if (wildUsed > 0 && !isBomb) score += wildUsed * 4.5;
            if (isBomb) score += 18;

            // 对手报双时尽量避开小对子
            if (minOppCards === 2 && item.combo.type === 'pair' && item.combo.rank < 13) {
                score += 12;
            }
            // 队友只剩 1 张且对手不报单时，鼓励送小单助攻
            if (partnerCards === 1 && minOppCards > 1 && item.combo.type === 'single' && item.combo.rank <= 10) {
                score -= 9;
            }

            // 困难档记牌：明大牌型在收尾或冲刺阶段优先抢控
            if (unbeatable) {
                if (remFinishable || remEval.turns <= 2 || partnerCards <= 2) {
                    score -= 18;
                } else {
                    // 平时略倾向把高单张明大留作回手，长牌型明大可以直接打
                    score += item.cards.length >= 3 ? -6 : 3;
                }
            } else if (remFinishable) {
                score -= 10;
            }

            if (score < bestScore) {
                bestScore = score;
                bestPlay = item;
                if (minOppCards === 1 && item.cards.length >= 2) {
                    bestReason = `对手报单，首出 ${item.combo.label} 防守`;
                } else if (unbeatable && (remFinishable || remEval.turns <= 2)) {
                    bestReason = `记牌确认外面无人能压，先打 ${item.combo.label} 控牌`;
                } else if (partnerCards === 1 && item.combo.type === 'single') {
                    bestReason = `队友只剩 1 张，出 ${item.combo.label} 助攻`;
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

    let bestPlay = null;
    let bestScore = Infinity;
    let bestReason = '';

    for (let i = 0; i < plays.length; i += 1) {
        const item = plays[i];
        const tier = bombTier(item.combo);
        const isBomb = tier > 0;
        const rem = removeCards(hand, item.cards);
        const remEval = evaluateHand(rem, level);
        const wildUsed = countWilds(item.cards, level);
        const remFinishable = rem.length > 0 && Boolean(identify(rem, level));
        const unbeatable = unseen
            ? (isBomb ? isUnbeatableBomb(item.combo, unseen) : isUnbeatableNonBomb(item.combo, unseen))
            : false;

        let score = (remEval.cost - baseEval.cost);
        score += item.combo.rank * 0.55;
        if (wildUsed > 0 && !isBomb) score += wildUsed * 6;

        if (isBomb) {
            // 炸弹默认保留，除非对手快走完、或自己炸完能一手/两手收尾
            if (remFinishable) {
                score -= 22;
            } else if (critical) {
                score += tier * 2.5;
            } else if (urgent) {
                score += 10 + tier * 3.5;
            } else {
                score += 34 + tier * 5;
            }
        }

        if (unbeatable && (urgent || remFinishable || remEval.turns <= 2)) {
            score -= 10;
        }
        if (remFinishable) score -= 14;

        if (score < bestScore) {
            bestScore = score;
            bestPlay = item;
            if (isBomb) {
                bestReason = remFinishable
                    ? `炸掉夺权并准备收尾：${item.combo.label}`
                    : `对手牌少，果断用 ${item.combo.label} 拦截`;
            } else if (unbeatable && urgent) {
                bestReason = `记牌用大牌 ${item.combo.label} 强行夺回牌权`;
            } else {
                bestReason = `跟出 ${item.combo.label} 压过对手`;
            }
        }
    }

    // 决定是否选择 pass（保留炸弹或避免严重拆牌）
    const passThreshold = critical ? 40 : (urgent ? 22 : 12);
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
    decide,
    evaluateHand,
};
