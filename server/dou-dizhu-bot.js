// 斗地主电脑玩家：纯函数，唯一输入是服务端为该座位裁剪后的视图（与真人客户端收到的同一份）。
// 视图里只有自己的手牌和桌上公开信息（出牌记录、各家剩余张数、亮出的底牌、癞子点数）。
const {
    BIG_JOKER,
    RANK_LABELS,
    RANK_TWO,
    SMALL_JOKER,
    beats,
    cardRank,
    createDeck,
    generatePlays,
    identify,
    isBombLike,
    rankCounts,
    sortCards,
} = require('./dou-dizhu-cards');

const RANK_BIG_JOKER = 17;

const LEVELS = ['easy', 'normal', 'hard'];
const LEVEL_LABELS = { easy: '简单', normal: '普通', hard: '困难' };

const BOT_EXPLANATION = [
    '电脑和你看到的是同一份牌桌信息：自己的手牌、每个人出过的牌、各家剩余张数、亮出的底牌和癞子点数。服务端从不把别人的手牌或未亮的底牌交给电脑。',
    '简单：按手里大牌多少叫分；加倍阶段保持保守，只在炸弹、大牌牌力与牌型整齐同时占优时才加倍；能压就用最小的牌压，不管是不是队友。',
    '普通：按“牌力强、牌型整齐、有炸弹”三项占两项决定是否加倍（计入有炸弹的王炸或四张 2 不重复折算大牌牌力，不洗牌需多炸且更整）。出牌时先把整手牌拆成最少的几手，同样手数时单牌越少越好（不一定拆出最长的顺子）。首出先调小单，小对更多时打小对，顺子、连对、三带后出，2、王和大对留着收回出牌权；对手只剩 1 张不出单、剩 2 张不出对。拆开连对等牌后大牌还在手里也会拆着压。队友出的牌不压；地主上家（门板）用 Q 以上顶住地主和队友的小单小对，自己首出时（小牌还有 3 手以上）出 9 到 J 的中等单张或对子逼地主拿大牌；地主下家用刚好大一点的小牌过；对手快出完时会顶大牌或用炸弹。',
    '配合与收尾（普通、困难）：当地主时同点数先出底牌那几张；剩一个炸弹加一两手牌时先出别的牌，炸弹留到最后出才翻倍，有人压就炸回来收尾；队友报单送最小单张、报双送最小对子；地主刚在 10 以下的小对子（或小单）上不出，农民首出优先打这种牌型。不越级出大王：外面还有小王、对方又不急时，单张 2 及以下不拿大王去压（压 A 以下有 2 就用 2），大王留着管小王；地主牌力不够（小牌比大牌多三手以上）时也不拿王去打农民的单张 2。',
    '算牌接管（普通、困难）：用“牌堆减去自己的手牌和桌上出过的牌”推算外面还剩什么。如果压上这手后外面没人要得起，剩下的牌也最多只有一手可能被压，就直接接管一路出完。',
    '困难：加倍在“三占二”基础上结合亮出的三张底牌做临界修正，底牌明显补强地主时压线牌谨慎不加倍。出牌在普通的基础上更细地记牌，判断哪手牌外面除了炸弹已经没人要得起，残局时先打这种牌收回出牌权。当地主时看两个农民里剩得最少的那家，快走完就提前拦。当农民时判断主跑与门板传牌配合：队友剩 6 张以内又比自己少 3 张以上，就盯着地主压，队友紧接在自己后面时首出送小单小对；地主下家在队友剩 3-5 张时留着最小的单张或对子准备送牌；门板扛牌后若顺跑位未接，除非自己有炸弹或牌型整齐能主动跑牌，否则不直接放小单给地主，而是逐级降低单张点位甚至拆中高对子传牌让队友接，顺跑位看懂传牌信号且手牌可攻时也会主动接过牌权；地主刚对队友的小对子不出、自己小对子又齐时，接过队友的对子自己带。门板会卡牌：从亮过的底牌和队友出过的牌推算地主手里一定有的牌，队友出 J 以上的单张或对子时顶一手不小于它的牌。',
    '托管时用最简单的打法：不叫分、不加倍；轮到自己首出就出最小的一张单牌，跟牌时有能压过的就出符合规则的最小一手（炸弹最后考虑），压不了就不出。每一步的理由都写在出牌记录里。',
];

function opponentsOf(view) {
    const mySeat = view.me.seat_index;
    const landlord = view.hand.landlord_seat;
    return [0, 1, 2].filter(seat => seat !== mySeat && (mySeat === landlord || seat === landlord));
}

function teammateOf(view) {
    const mySeat = view.me.seat_index;
    const landlord = view.hand.landlord_seat;
    if (mySeat === landlord) return null;
    return [0, 1, 2].find(seat => seat !== mySeat && seat !== landlord);
}

function cardCount(view, seat) {
    return view.seats.find(item => item.seat_index === seat)?.card_count ?? 17;
}

function wildRankOf(view) {
    return view.hand.wild_rank ?? null;
}

/* ---------------- 手牌拆分 ---------------- */

// 把手牌拆成若干手；wilds 按本身点数处理（困难档会先用癞子补软炸）。
function decompose(cards, { useWildBomb = false, wildRank = null, preferStraights = true } = {}) {
    const remaining = new Map();
    sortCards(cards).reverse().forEach(card => {
        const rank = cardRank(card);
        if (!remaining.has(rank)) remaining.set(rank, []);
        remaining.get(rank).push(card);
    });
    const take = (rank, count) => remaining.get(rank).splice(0, count);
    const count = rank => remaining.get(rank)?.length || 0;
    const combos = [];
    const push = (cardsList) => {
        const options = identify(cardsList, wildRank);
        if (!options.length) return;
        const combo = options.sort((a, b) => (b.bombTier || 0) - (a.bombTier || 0) || b.mainRank - a.mainRank)[0];
        combos.push({ cards: sortCards(cardsList), combo });
    };

    if (count(16) && count(17)) push([...take(16, 1), ...take(17, 1)]);
    for (let rank = 3; rank <= RANK_TWO; rank += 1) if (count(rank) === 4 && rank !== wildRank) push(take(rank, 4));
    if (wildRank !== null && count(wildRank) === 4) push(take(wildRank, 4));
    if (useWildBomb && wildRank !== null) {
        for (let rank = RANK_TWO; rank >= 3; rank -= 1) {
            if (rank !== wildRank && count(rank) === 3 && count(wildRank) >= 1) push([...take(rank, 3), ...take(wildRank, 1)]);
        }
    }
    const takeSequences = (repeat, minLength) => {
        let found = true;
        while (found) {
            found = false;
            let best = null;
            for (let start = 3; start <= 14; start += 1) {
                let end = start;
                while (end <= 14 && count(end) >= repeat) end += 1;
                const length = end - start;
                if (length >= minLength && (!best || length > best.length)) best = { start, length };
            }
            if (best) {
                const cardsList = [];
                for (let rank = best.start; rank < best.start + best.length; rank += 1) cardsList.push(...take(rank, repeat));
                push(cardsList);
                found = true;
            }
        }
    };
    takeSequences(3, 2);
    if (preferStraights) {
        const countsNow = {};
        for (let rank = 3; rank <= 17; rank += 1) countsNow[rank] = count(rank);
        planStraights(countsNow).forEach(({ start, length }) => {
            const cardsList = [];
            for (let rank = start; rank < start + length; rank += 1) cardsList.push(...take(rank, 1));
            push(cardsList);
        });
    }
    takeSequences(2, 3);
    const triples = [];
    for (let rank = 3; rank <= RANK_TWO; rank += 1) if (count(rank) === 3) triples.push(take(rank, 3));
    const pairs = [];
    for (let rank = 3; rank <= RANK_TWO; rank += 1) if (count(rank) === 2) pairs.push(take(rank, 2));
    const singles = [];
    for (let rank = 3; rank <= 17; rank += 1) while (count(rank) > 0) singles.push(take(rank, 1));

    // 飞机与三张带上最小的单张/对子（不带 2 和王）。
    const attach = (body, groups) => {
        const smallSingles = singles.filter(single => cardRank(single[0]) < RANK_TWO);
        const smallPairs = pairs.filter(pair => cardRank(pair[0]) < RANK_TWO);
        if (smallSingles.length >= groups) {
            const used = smallSingles.slice(0, groups);
            used.forEach(item => singles.splice(singles.indexOf(item), 1));
            return body.concat(used.flat());
        }
        if (smallPairs.length >= groups) {
            const used = smallPairs.slice(0, groups);
            used.forEach(item => pairs.splice(pairs.indexOf(item), 1));
            return body.concat(used.flat());
        }
        return body;
    };
    for (let index = 0; index < combos.length; index += 1) {
        if (combos[index].combo.type === 'plane') {
            const withWings = attach(combos[index].cards, combos[index].combo.length);
            const options = identify(withWings, wildRank);
            if (options.length) combos[index] = { cards: sortCards(withWings), combo: options.find(item => item.type !== 'plane') || options[0] };
        }
    }
    triples.forEach(triple => push(cardRank(triple[0]) >= RANK_TWO ? triple : attach(triple, 1)));
    pairs.forEach(pair => push(pair));
    singles.forEach(single => push(single));
    return combos;
}

// 不放顺子时剩下的牌能拆成几手、其中几张单牌（只数张数，不调用牌型识别，供顺子搜索快速打分）。
function scoreRest(counts) {
    const c = { ...counts };
    let groups = 0;
    for (let found = true; found;) {
        found = false;
        let best = null;
        for (let start = 3; start <= 14; start += 1) {
            let end = start;
            while (end <= 14 && c[end] >= 2) end += 1;
            if (end - start >= 3 && (!best || end - start > best.length)) best = { start, length: end - start };
        }
        if (best) {
            for (let rank = best.start; rank < best.start + best.length; rank += 1) c[rank] -= 2;
            groups += 1;
            found = true;
        }
    }
    let triples = 0;
    let pairs = 0;
    let smallPairs = 0;
    let singles = 0;
    let smallSingles = 0;
    for (let rank = 3; rank <= 17; rank += 1) {
        if (c[rank] >= 3) triples += 1;
        else if (c[rank] === 2) { pairs += 1; if (rank < RANK_TWO) smallPairs += 1; }
        else if (c[rank] === 1) { singles += 1; if (rank < RANK_TWO) smallSingles += 1; }
    }
    // 三张会带走最小的单张或对子
    const kickSingles = Math.min(triples, smallSingles);
    const kickPairs = Math.min(triples - kickSingles, smallPairs);
    groups += triples + pairs + singles - kickSingles - kickPairs;
    return { groups, singles: singles - kickSingles };
}

// 选顺子：在所有可能的顺子组合里，挑总手数最少、其次单牌最少的那种（不一定是最长的顺子）。
function planStraights(counts) {
    const memo = new Map();
    const search = (c, depth) => {
        const key = Object.values(c).join(',');
        if (memo.has(key)) return memo.get(key);
        const rest = scoreRest(c);
        let best = { groups: rest.groups, singles: rest.singles, straights: [] };
        if (depth < 4) {
            for (let start = 3; start <= 10; start += 1) {
                if (!c[start]) continue;
                let end = start;
                while (end <= 14 && c[end] >= 1) end += 1;
                for (let length = 5; length <= end - start; length += 1) {
                    const next = { ...c };
                    for (let rank = start; rank < start + length; rank += 1) next[rank] -= 1;
                    const sub = search(next, depth + 1);
                    const candidate = { groups: sub.groups + 1, singles: sub.singles, straights: [{ start, length }, ...sub.straights] };
                    if (candidate.groups < best.groups || (candidate.groups === best.groups && candidate.singles < best.singles)) best = candidate;
                }
            }
        }
        memo.set(key, best);
        return best;
    };
    return search(counts, 0).straights;
}

function bestDecomposition(cards, options = {}) {
    const withStraights = decompose(cards, { ...options, preferStraights: true });
    const withoutStraights = decompose(cards, { ...options, preferStraights: false });
    const singlesOf = groups => groups.filter(item => item.combo.type === 'single').length;
    if (withoutStraights.length !== withStraights.length) return withoutStraights.length < withStraights.length ? withoutStraights : withStraights;
    return singlesOf(withoutStraights) < singlesOf(withStraights) ? withoutStraights : withStraights;
}

function comboValue(combo) {
    return combo.mainRank + (isBombLike(combo) ? 100 : 0);
}

/* ---------------- 记牌（困难档） ---------------- */

function unseenCards(view) {
    const known = new Set(view.me.cards);
    (view.hand.history || []).forEach(item => (item.cards || []).forEach(card => known.add(card)));
    return createDeck().filter(card => !known.has(card));
}

// 外面还没出的牌里，除炸弹外已经没有能压过它的牌。
function isUnbeatable(combo, unseen, wildRank) {
    return generatePlays(unseen, wildRank, combo).every(play => isBombLike(play.combo) && !isBombLike(combo));
}

/* ---------------- 叫分与加倍 ---------------- */

function handStrength(cards, level) {
    const counts = rankCounts(cards);
    let score = 0;
    const reasons = [];
    if (counts[16] && counts[17]) { score += 8; reasons.push('王炸'); } else {
        if (counts[17]) { score += 4; reasons.push('大王'); }
        if (counts[16]) { score += 3; reasons.push('小王'); }
    }
    if (counts[RANK_TWO]) { score += counts[RANK_TWO] * 2; reasons.push(`${counts[RANK_TWO]} 张 2`); }
    const bombs = [];
    for (let rank = 3; rank <= 14; rank += 1) if (counts[rank] === 4) { score += 5; bombs.push(RANK_LABELS[rank]); }
    if (bombs.length) reasons.push(`炸弹 ${bombs.join('、')}`);
    if (level !== 'easy') {
        const turns = bestDecomposition(cards).length;
        const bonus = Math.max(0, 9 - turns) * 0.7;
        score += bonus;
        reasons.push(`能拆成 ${turns} 手`);
    }
    return { score: Math.round(score * 10) / 10, reasons };
}

function decideBid(view, level = 'normal') {
    const current = Math.max(0, ...(view.hand.bids || []).map(item => Number(item.value) || 0));
    const { score, reasons } = handStrength(view.me.cards, level);
    const wanted = score >= 9 ? 3 : score >= 7 ? 2 : score >= 5 ? 1 : 0;
    const summary = reasons.length ? `手里有${reasons.join('、')}` : '手里没有大牌';
    if (wanted > current) {
        return { action: 'bid', value: wanted, reason: `${summary}，牌力 ${score} 分，叫 ${wanted} 分` };
    }
    return {
        action: 'bid',
        value: 0,
        reason: current > 0 && wanted > 0 ? `${summary}，牌力 ${score} 分只够叫 ${wanted} 分，已有人叫 ${current} 分，不叫` : `${summary}，牌力 ${score} 分不够当地主，不叫`,
    };
}

function betterNeatness(a, b) {
    if (a.turns !== b.turns) return a.turns < b.turns;
    if (a.weakSingles !== b.weakSingles) return a.weakSingles < b.weakSingles;
    return a.looseSingles < b.looseSingles;
}

function extractLongestPlanes(counts) {
    const wings = [];
    for (let found = true; found;) {
        found = false;
        let best = null;
        for (let start = 3; start <= 14; start += 1) {
            let end = start;
            while (end <= 14 && counts[end] >= 3) end += 1;
            const length = end - start;
            if (length >= 2 && (!best || length > best.length)) best = { start, length };
        }
        if (best) {
            for (let rank = best.start; rank < best.start + best.length; rank += 1) counts[rank] -= 3;
            wings.push(best.length);
            found = true;
        }
    }
    return wings;
}

function scoreRestOption(counts, initialPlaneWings, triplesFirst) {
    const c = counts.slice();
    const planeWings = initialPlaneWings.concat(extractLongestPlanes(c));
    let triples = 0;
    if (triplesFirst) {
        for (let rank = 3; rank <= RANK_TWO; rank += 1) {
            if (c[rank] === 3) {
                c[rank] = 0;
                triples += 1;
            }
        }
    }
    let pairStraights = 0;
    for (let found = true; found;) {
        found = false;
        let best = null;
        for (let start = 3; start <= 14; start += 1) {
            let end = start;
            while (end <= 14 && c[end] >= 2) end += 1;
            const length = end - start;
            if (length >= 3 && (!best || length > best.length)) best = { start, length };
        }
        if (best) {
            for (let rank = best.start; rank < best.start + best.length; rank += 1) c[rank] -= 2;
            pairStraights += 1;
            found = true;
        }
    }
    const pairs = [];
    const singles = [];
    for (let rank = 3; rank <= 17; rank += 1) {
        if (c[rank] === 3 && rank <= RANK_TWO) triples += 1;
        else if (c[rank] === 2) pairs.push(rank);
        else if (c[rank] === 1) singles.push(rank);
    }
    const attachableSingles = singles.filter(rank => rank < RANK_TWO).length;
    const attachablePairs = pairs.filter(rank => rank < RANK_TWO).length;
    let usedSingles = 0;
    let usedPairs = 0;
    for (const wingLen of planeWings) {
        if (attachableSingles - usedSingles >= wingLen) usedSingles += wingLen;
        else if (attachablePairs - usedPairs >= wingLen) usedPairs += wingLen;
    }
    for (let index = 0; index < triples; index += 1) {
        if (attachableSingles - usedSingles >= 1) usedSingles += 1;
        else if (attachablePairs - usedPairs >= 1) usedPairs += 1;
    }
    const remSingles = singles.slice(usedSingles);
    const remPairs = pairs.slice(usedPairs);
    return {
        turns: planeWings.length + pairStraights + triples + remPairs.length + remSingles.length,
        weakSingles: remSingles.filter(rank => rank <= 10).length,
        looseSingles: remSingles.filter(rank => rank <= 13).length,
    };
}

function scoreRestForNeatness(counts, initialPlaneWings = []) {
    const keepTriples = scoreRestOption(counts, initialPlaneWings, true);
    const breakForChain = scoreRestOption(counts, initialPlaneWings, false);
    return betterNeatness(breakForChain, keepTriples) ? breakForChain : keepTriples;
}

function decomposeCountsMode(baseCounts, planesFirst) {
    const c = baseCounts.slice();
    let bombTurns = 0;
    if (c[16] >= 1 && c[17] >= 1) {
        c[16] -= 1;
        c[17] -= 1;
        bombTurns += 1;
    }
    for (let rank = 3; rank <= RANK_TWO; rank += 1) {
        if (c[rank] === 4) {
            c[rank] = 0;
            bombTurns += 1;
        }
    }
    const initialWings = planesFirst ? extractLongestPlanes(c) : [];
    const memo = new Map();
    const search = (cur, depth) => {
        const key = cur.slice(3, 18).join(',');
        if (memo.has(key)) return memo.get(key);
        let best = scoreRestForNeatness(cur, initialWings);
        if (depth < 4) {
            for (let start = 3; start <= 10; start += 1) {
                if (!cur[start]) continue;
                let end = start;
                while (end <= 14 && cur[end] >= 1) end += 1;
                for (let length = 5; length <= end - start; length += 1) {
                    const next = cur.slice();
                    for (let rank = start; rank < start + length; rank += 1) next[rank] -= 1;
                    const sub = search(next, depth + 1);
                    const candidate = {
                        turns: sub.turns + 1,
                        weakSingles: sub.weakSingles,
                        looseSingles: sub.looseSingles,
                    };
                    if (betterNeatness(candidate, best)) best = candidate;
                }
            }
        }
        memo.set(key, best);
        return best;
    };
    const result = search(c, 0);
    return {
        turns: bombTurns + result.turns,
        weakSingles: result.weakSingles,
        looseSingles: result.looseSingles,
    };
}

function decomposeCountsNeatness(counts) {
    const planesFirst = decomposeCountsMode(counts, true);
    let hasAdjacentTriples = false;
    for (let rank = 3; rank <= 13; rank += 1) {
        if (counts[rank] === 3 && counts[rank + 1] === 3) {
            hasAdjacentTriples = true;
            break;
        }
    }
    if (!hasAdjacentTriples) return planesFirst;
    const straightsFirst = decomposeCountsMode(counts, false);
    return betterNeatness(straightsFirst, planesFirst) ? straightsFirst : planesFirst;
}

function bestNeatnessForCounts(naturalCounts, wildCount = 0, fallbackWildRank = null) {
    if (wildCount <= 0) return decomposeCountsNeatness(naturalCounts);
    if (wildCount >= 4) {
        const rest = decomposeCountsNeatness(naturalCounts);
        return { turns: 1 + rest.turns, weakSingles: rest.weakSingles, looseSingles: rest.looseSingles };
    }
    const literalCounts = naturalCounts.slice();
    if (fallbackWildRank !== null && fallbackWildRank >= 3 && fallbackWildRank <= RANK_TWO) {
        literalCounts[fallbackWildRank] = Math.min(4, literalCounts[fallbackWildRank] + wildCount);
    }
    let best = decomposeCountsNeatness(literalCounts);

    const candidateRanks = [];
    for (let rank = 3; rank <= RANK_TWO; rank += 1) {
        if (naturalCounts[rank] >= 4) continue;
        if (naturalCounts[rank] >= 1) {
            candidateRanks.push(rank);
            continue;
        }
        if (rank <= 14) {
            let nearby = 0;
            for (let r = Math.max(3, rank - 4); r <= Math.min(14, rank + 4); r += 1) {
                if (naturalCounts[r] > 0) nearby += 1;
            }
            if (nearby + wildCount >= 5) candidateRanks.push(rank);
        }
    }
    if (wildCount >= 2 && naturalCounts[14] < 4 && !candidateRanks.includes(14)) candidateRanks.push(14);
    if (!candidateRanks.length) candidateRanks.push(14);

    const working = naturalCounts.slice();
    const dfs = (startIndex, left) => {
        if (left === 0) {
            const cur = decomposeCountsNeatness(working);
            if (betterNeatness(cur, best)) best = cur;
            return;
        }
        for (let index = startIndex; index < candidateRanks.length; index += 1) {
            const rank = candidateRanks[index];
            if (working[rank] >= 4) continue;
            working[rank] += 1;
            dfs(index, left - 1);
            working[rank] -= 1;
        }
    };
    dfs(0, wildCount);
    return best;
}

function isNeatEnough(neat, variant, cardTotal) {
    const extra = cardTotal >= 19 ? 1 : 0;
    const { turns, weakSingles, looseSingles } = neat;
    if (variant === 'no_shuffle') {
        return (turns <= 4 + extra && weakSingles <= 1 && looseSingles <= 2)
            || (turns === 5 + extra && weakSingles <= 1 && looseSingles <= 1);
    }
    if (variant === 'laizi') {
        return (turns <= 4 + extra && weakSingles <= 1 && looseSingles <= 1)
            || (turns === 5 + extra && weakSingles === 0 && looseSingles === 0);
    }
    return turns <= 4 + extra
        || (turns === 5 + extra && weakSingles <= 2 && looseSingles <= 2)
        || (turns === 6 + extra && weakSingles <= 1 && looseSingles <= 2);
}

// 评估“牌力强”维度：只统计刨除已计入“有炸弹”那副炸弹后的剩余手牌，防止王炸或 2222 一牌两吃。
function scoreDoublePower(powerCards, effectiveWild = null) {
    let wildCount = 0;
    const counts = new Array(18).fill(0);
    powerCards.forEach(card => {
        const rank = cardRank(card);
        if (effectiveWild !== null && rank === effectiveWild) wildCount += 1;
        else counts[rank] += 1;
    });
    let score = 0;
    const parts = [];
    if (counts[16] && counts[17]) {
        score += 8;
        parts.push('王炸');
    } else {
        if (counts[17]) { score += 4; parts.push('大王'); }
        if (counts[16]) { score += 3; parts.push('小王'); }
    }
    if (counts[RANK_TWO]) {
        score += counts[RANK_TWO] * 2;
        parts.push(counts[RANK_TWO] >= 2 ? `${counts[RANK_TWO]}张2` : '单2');
    }
    if (wildCount > 0) {
        score += wildCount * 1.0;
        parts.push(`${wildCount}张癞子`);
    }
    if (counts[14] === 4) { score += 5; parts.push('四A'); }
    else if (counts[14] === 3) { score += 2.5; parts.push('AAA'); }
    else if (counts[14] === 2) { score += 1.5; parts.push('对A'); }
    else if (counts[14] === 1) { score += 0.5; }

    if (counts[13] === 4) { score += 4.5; parts.push('四K'); }
    else if (counts[13] === 3) { score += 1.5; parts.push('KKK'); }
    else if (counts[13] === 2) { score += 0.8; parts.push('对K'); }

    if (counts[12] === 4) { score += 4.5; parts.push('四Q'); }
    else if (counts[12] === 3) { score += 1.0; parts.push('QQQ'); }
    else if (counts[12] === 2) { score += 0.5; parts.push('对Q'); }

    for (let rank = 3; rank <= 11; rank += 1) {
        if (counts[rank] === 4) {
            score += 4.5;
            parts.push(`炸弹${RANK_LABELS[rank]}`);
        }
    }
    return { score: Math.round(score * 10) / 10, parts };
}

function assessBottomForDouble(bottomCards, effectiveWild = null) {
    if (!Array.isArray(bottomCards) || bottomCards.length === 0) {
        return { known: false, boostsLandlord: false, weakForLandlord: false, summary: '' };
    }
    let jokers = 0;
    let twos = 0;
    let aces = 0;
    let wilds = 0;
    const ranks = [];
    bottomCards.forEach(card => {
        const rank = cardRank(card);
        ranks.push(rank);
        if (effectiveWild !== null && rank === effectiveWild) wilds += 1;
        else if (rank >= 16) jokers += 1;
        else if (rank === RANK_TWO) twos += 1;
        else if (rank === 14) aces += 1;
    });
    const isTriple = ranks.length >= 3 && ranks.every(rank => rank === ranks[0]);
    const notes = [];
    if (jokers >= 2) notes.push('双王');
    else if (jokers === 1) notes.push(ranks.includes(17) ? '大王' : '小王');
    if (twos >= 2) notes.push(`${twos}张2`);
    else if (twos === 1) notes.push('2');
    if (wilds >= 2) notes.push(`${wilds}张癞子`);
    else if (wilds === 1) notes.push('癞子');
    if (isTriple && wilds === 0 && twos === 0) notes.push(`三张${RANK_LABELS[ranks[0]]}`);

    const boostsLandlord = (
        jokers >= 2
        || (jokers >= 1 && (twos >= 1 || wilds >= 1))
        || twos >= 2
        || (twos >= 1 && wilds >= 1)
        || wilds >= 2
        || isTriple
        || ((jokers >= 1 || twos >= 1 || wilds >= 1) && aces >= 2)
    );
    const weakForLandlord = jokers === 0 && twos === 0 && aces === 0 && wilds === 0 && !isTriple;
    return {
        known: true,
        boostsLandlord,
        weakForLandlord,
        summary: notes.join('、'),
    };
}

function finalizeDoublePlan({
    cards,
    variant,
    effectiveWild,
    level,
    isLandlord,
    bottom,
    hasBomb,
    bombSurplus,
    rawBombCount,
    consumedCards,
    neat,
}) {
    const powerCards = consumedCards.length ? without(cards, consumedCards) : cards;
    const { score: powerScore, parts: powerParts } = scoreDoublePower(powerCards, effectiveWild);
    const powerThreshold = variant === 'classic' ? 7.5 : 8.0;
    const strongPower = powerScore >= powerThreshold;
    const highNeatness = isNeatEnough(neat, variant, cards.length);
    const matchedCount = Number(hasBomb) + Number(strongPower) + Number(highNeatness);
    const { turns, weakSingles, looseSingles } = neat;

    const ampleMargin = (
        matchedCount >= 3
        || (strongPower && highNeatness && powerScore >= 11 && turns <= 4 && weakSingles === 0)
        || (hasBomb && highNeatness && (bombSurplus >= 1 || turns <= 3 || (turns <= 4 && powerScore >= 5)))
        || (hasBomb && strongPower && (bombSurplus >= 1 || (powerScore >= 11 && turns <= 7)))
    );
    const borderlineTwo = matchedCount === 2 && !ampleMargin;

    let shouldDouble = false;
    let blockedByBottom = false;
    let blockedByEasy = false;
    if (level === 'easy') {
        const easyPass = matchedCount >= 3 || (
            matchedCount === 2 && (
                ampleMargin
                || (hasBomb && strongPower && powerScore >= 9.5)
                || (strongPower && highNeatness && powerScore >= 10.5 && turns <= 5)
            )
        );
        shouldDouble = easyPass;
        if (matchedCount >= 2 && !easyPass) blockedByEasy = true;
    } else if (level === 'hard') {
        if (matchedCount >= 2) {
            if (!isLandlord && borderlineTwo && bottom.boostsLandlord) {
                shouldDouble = false;
                blockedByBottom = true;
            } else {
                shouldDouble = true;
            }
        }
    } else {
        shouldDouble = matchedCount >= 2;
    }

    const hitLabels = [];
    if (hasBomb) hitLabels.push('有炸弹');
    if (strongPower) hitLabels.push('牌力强');
    if (highNeatness) hitLabels.push(`牌型整齐（${turns} 手）`);

    let reason = '';
    if (shouldDouble) {
        if (matchedCount === 3) {
            reason = `有炸弹、牌力强且牌型整齐（${turns} 手），三项全占，加倍`;
        } else {
            const joined = highNeatness ? hitLabels.join('且') : `${hitLabels.join('且')}（共 ${turns} 手）`;
            reason = level === 'hard' && !isLandlord && bottom.weakForLandlord
                ? `${joined}，满足两项且明底牌偏弱，果断加倍`
                : `${joined}，满足两项，加倍`;
        }
    } else if (blockedByBottom) {
        const joined = highNeatness ? hitLabels.join('且') : `${hitLabels.join('且')}（共 ${turns} 手）`;
        reason = `虽满足${joined}，但明底牌（${bottom.summary || '大牌'}）明显补强地主，临界牌谨慎不加倍`;
    } else if (blockedByEasy) {
        const joined = highNeatness ? hitLabels.join('且') : `${hitLabels.join('且')}（共 ${turns} 手）`;
        reason = `简单电脑较保守：虽${joined}，未达稳妥门槛，不加倍`;
    } else if (matchedCount === 1) {
        if (hasBomb) {
            reason = `仅有炸弹，除炸弹外大牌牌力不足且牌型较散（${turns} 手），只占一项，不冒险加倍`;
        } else if (strongPower) {
            reason = `仅大牌牌力够但无炸弹且牌型较散（${turns} 手），只占一项，不冒险加倍`;
        } else {
            reason = `仅牌型整齐（${turns} 手），无炸弹且缺少大牌控制，只占一项，不冒险加倍`;
        }
    } else if (variant === 'no_shuffle' && rawBombCount === 1) {
        reason = `不洗牌仅普通单炸，大牌不足且牌型一般（${turns} 手），不冒险加倍`;
    } else {
        reason = `无炸弹、大牌不足且牌型较散（${turns} 手），不冒险加倍`;
    }

    return {
        shouldDouble,
        hasBomb,
        strongPower,
        highNeatness,
        matchedCount,
        powerScore,
        powerParts,
        turns,
        weakSingles,
        looseSingles,
        ampleMargin,
        borderlineTwo,
        blockedByBottom,
        bottom,
        reason,
    };
}

function evaluateDoubleHand(cards, {
    variant = 'classic',
    wildRank = null,
    bottomCards = null,
    level = 'normal',
    isLandlord = false,
} = {}) {
    const safeVariant = variant === 'laizi' || variant === 'no_shuffle' ? variant : 'classic';
    const effectiveWild = safeVariant === 'laizi' && wildRank !== null && wildRank !== undefined ? wildRank : null;
    const bottom = assessBottomForDouble(bottomCards, effectiveWild);

    if (effectiveWild === null) {
        const byRank = new Map();
        cards.forEach(card => {
            const rank = cardRank(card);
            if (!byRank.has(rank)) byRank.set(rank, []);
            byRank.get(rank).push(card);
        });
        // 从低牌力炸弹到高牌力炸弹排序：优先拿普通四张满足“有炸弹”，仅靠 2222 或王炸触发时才会从牌力分中扣掉。
        const bombs = [];
        for (let rank = 3; rank <= RANK_TWO; rank += 1) {
            if ((byRank.get(rank)?.length || 0) === 4) {
                bombs.push({ kind: 'hard', rank, cards: byRank.get(rank).slice(0, 4) });
            }
        }
        if (byRank.has(16) && byRank.has(17)) {
            bombs.push({ kind: 'rocket', rank: 17, cards: [SMALL_JOKER, BIG_JOKER] });
        }
        const requiredBombs = safeVariant === 'no_shuffle' ? 2 : 1;
        const hasBomb = bombs.length >= requiredBombs;
        const consumedCards = hasBomb ? bombs.slice(0, requiredBombs).flatMap(item => item.cards) : [];
        const bombSurplus = hasBomb ? bombs.length - requiredBombs : 0;
        const neat = bestNeatnessForCounts(rankCounts(cards), 0);
        return finalizeDoublePlan({
            cards,
            variant: safeVariant,
            effectiveWild: null,
            level,
            isLandlord,
            bottom,
            hasBomb,
            bombSurplus,
            rawBombCount: bombs.length,
            consumedCards,
            neat,
        });
    }

    // 癞子模式：区分天然炸弹/四癞子与消耗癞子的软炸，保证同一张癞子不会既凑软炸又去补顺子或算牌力。
    const wildCards = [];
    const byRank = new Map();
    const naturalCounts = new Array(18).fill(0);
    cards.forEach(card => {
        const rank = cardRank(card);
        if (rank === effectiveWild) {
            wildCards.push(card);
            return;
        }
        naturalCounts[rank] += 1;
        if (!byRank.has(rank)) byRank.set(rank, []);
        byRank.get(rank).push(card);
    });

    const pureBombs = [];
    for (let rank = 3; rank <= RANK_TWO; rank += 1) {
        if (naturalCounts[rank] === 4) {
            pureBombs.push({ kind: 'hard', rank, cards: byRank.get(rank).slice(0, 4) });
        }
    }
    if (wildCards.length === 4) {
        pureBombs.push({ kind: 'laizi', rank: effectiveWild, cards: wildCards.slice(0, 4) });
    }
    if (naturalCounts[16] && naturalCounts[17]) {
        pureBombs.push({ kind: 'rocket', rank: 17, cards: [SMALL_JOKER, BIG_JOKER] });
    }

    if (pureBombs.length >= 1) {
        const primary = pureBombs[0];
        const freeWilds = primary.kind === 'laizi' ? 0 : wildCards.length;
        const neat = primary.kind === 'laizi'
            ? (() => {
                const rest = decomposeCountsNeatness(naturalCounts);
                return { turns: 1 + rest.turns, weakSingles: rest.weakSingles, looseSingles: rest.looseSingles };
            })()
            : bestNeatnessForCounts(naturalCounts, freeWilds, effectiveWild);
        const extraTriples = rangeCountTriples(naturalCounts, primary.rank);
        const softExtras = freeWilds >= 1 && extraTriples >= 1 ? 1 : (freeWilds >= 3 ? 1 : 0);
        return finalizeDoublePlan({
            cards,
            variant: safeVariant,
            effectiveWild,
            level,
            isLandlord,
            bottom,
            hasBomb: true,
            bombSurplus: (pureBombs.length - 1) + softExtras,
            rawBombCount: pureBombs.length + softExtras,
            consumedCards: primary.cards,
            neat,
        });
    }

    const freeNeat = bestNeatnessForCounts(naturalCounts, wildCards.length, effectiveWild);
    const plans = [
        finalizeDoublePlan({
            cards,
            variant: safeVariant,
            effectiveWild,
            level,
            isLandlord,
            bottom,
            hasBomb: false,
            bombSurplus: 0,
            rawBombCount: 0,
            consumedCards: [],
            neat: freeNeat,
        }),
    ];

    const w = wildCards.length;
    if (w >= 1) {
        for (let rank = 3; rank <= RANK_TWO; rank += 1) {
            if (rank === effectiveWild) continue;
            const nat = naturalCounts[rank];
            if (nat === 0) continue;
            const needWilds = 4 - Math.min(3, nat);
            if (needWilds > w) continue;
            // 避免极弱单癞子或低牌强凑软炸导致虚高：单癞子需 JJJ 以上三张；双癞子凑三张需 999 以上、凑对需 AA/22；三癞子凑单需 A/2。
            if (w === 1 && rank < 11) continue;
            if (w === 2 && ((needWilds === 1 && rank < 9) || (needWilds === 2 && rank < 14))) continue;
            if (w === 3 && needWilds === 3 && rank < 14) continue;

            const restCounts = naturalCounts.slice();
            const takeNat = Math.min(3, nat);
            restCounts[rank] -= takeNat;
            const restWilds = w - needWilds;
            const restNeat = bestNeatnessForCounts(restCounts, restWilds, effectiveWild);
            const neatWithBomb = {
                turns: 1 + restNeat.turns,
                weakSingles: restNeat.weakSingles,
                looseSingles: restNeat.looseSingles,
            };
            const stillNeatWithBomb = isNeatEnough(neatWithBomb, safeVariant, cards.length);
            if (w === 1 && rank < 14 && !stillNeatWithBomb && (neatWithBomb.turns > freeNeat.turns + 1 || neatWithBomb.weakSingles > 2)) {
                continue;
            }
            if (w === 2 && needWilds === 2 && !stillNeatWithBomb && (neatWithBomb.turns > freeNeat.turns + 1 || neatWithBomb.weakSingles > 2)) {
                continue;
            }
            const consumedCards = [
                ...byRank.get(rank).slice(0, takeNat),
                ...wildCards.slice(0, needWilds),
            ];
            const extraSoft = restWilds >= 1 && rangeCountTriples(restCounts, -1) >= 1 ? 1 : 0;
            plans.push(finalizeDoublePlan({
                cards,
                variant: safeVariant,
                effectiveWild,
                level,
                isLandlord,
                bottom,
                hasBomb: true,
                bombSurplus: extraSoft,
                rawBombCount: 1 + extraSoft,
                consumedCards,
                neat: neatWithBomb,
            }));
        }
    }

    plans.sort((a, b) => (
        Number(b.shouldDouble) - Number(a.shouldDouble)
        || b.matchedCount - a.matchedCount
        || Number(b.ampleMargin) - Number(a.ampleMargin)
        || a.turns - b.turns
        || b.powerScore - a.powerScore
    ));
    return plans[0];
}

function rangeCountTriples(counts, excludeRank) {
    let total = 0;
    for (let rank = 3; rank <= RANK_TWO; rank += 1) {
        if (rank !== excludeRank && counts[rank] === 3) total += 1;
    }
    return total;
}

function decideDouble(view, level = 'normal') {
    const landlordSeat = view.hand?.landlord_seat;
    const isLandlord = landlordSeat !== null && landlordSeat !== undefined && view.me?.seat_index === landlordSeat;
    const evaluation = evaluateDoubleHand(view.me.cards, {
        variant: view.hand?.variant || 'classic',
        wildRank: wildRankOf(view),
        bottomCards: view.hand?.bottom_cards || null,
        level,
        isLandlord,
    });
    return {
        action: 'double',
        value: evaluation.shouldDouble ? 1 : 0,
        reason: evaluation.reason,
    };
}

/* ---------------- 出牌 ---------------- */

function smallestFirst(plays) {
    return plays.slice().sort((a, b) => comboValue(a.combo) - comboValue(b.combo) || b.cards.length - a.cards.length);
}

function wholeHandPlay(view) {
    const options = identify(view.me.cards, wildRankOf(view));
    const lead = activeLead(view);
    const valid = options.filter(option => !lead || beats(option, lead.combo));
    if (!valid.length) return null;
    const combo = valid.sort((a, b) => (b.bombTier || 0) - (a.bombTier || 0) || b.mainRank - a.mainRank)[0];
    return { cards: sortCards(view.me.cards), combo };
}

function activeLead(view) {
    const lead = view.hand.lead;
    if (!lead || lead.seat_index === view.me.seat_index) return null;
    return lead;
}

function playAction(play, reason) {
    return { action: 'play', cards: play.cards, comboKey: play.combo.key, reason };
}

function passAction(reason) {
    return { action: 'pass', reason };
}

function decideEasy(view) {
    const wildRank = wildRankOf(view);
    const lead = activeLead(view);
    const whole = wholeHandPlay(view);
    if (whole) return playAction(whole, `一手就能出完：${whole.combo.label}`);
    if (!lead) {
        const plays = smallestFirst(generatePlays(view.me.cards, wildRank).filter(play => !isBombLike(play.combo)));
        const singles = plays.filter(play => play.combo.type === 'single');
        const choice = singles[0] || plays[0] || smallestFirst(generatePlays(view.me.cards, wildRank))[0];
        return playAction(choice, `简单电脑：先出最小的牌，${choice.combo.label}`);
    }
    const plays = smallestFirst(generatePlays(view.me.cards, wildRank, lead.combo));
    const normal = plays.filter(play => !isBombLike(play.combo));
    if (normal.length) return playAction(normal[0], `简单电脑：能压就压，用最小的${normal[0].combo.label}压上家`);
    const leaderCards = cardCount(view, lead.seat_index);
    if (plays.length && leaderCards <= 2) return playAction(plays[0], `对方只剩 ${leaderCards} 张，用${plays[0].combo.label}拦住`);
    return passAction('要不起，不出');
}

// 大牌（不容易被压的一手）：炸弹、王/2 单张、A 以上的对子和三张。拆牌评估时这些手不算“负担”。
function isControl(combo) {
    if (isBombLike(combo)) return true;
    if (combo.type === 'single') return combo.mainRank >= RANK_TWO;
    if (combo.type === 'pair' || combo.type === 'triple') return combo.mainRank >= 14;
    return false;
}

// 从历史记录条目安全解析牌型（兼容单测中未预填 combo 的出牌记录）。
function historyCombo(entry, wildRank = null) {
    if (!entry || entry.action !== 'play') return null;
    if (entry.combo) return entry.combo;
    if (!Array.isArray(entry.cards) || !entry.cards.length) return null;
    const options = identify(entry.cards, wildRank);
    if (!options.length) return null;
    return options.sort((a, b) => (b.bombTier || 0) - (a.bombTier || 0) || b.mainRank - a.mainRank)[0];
}

function playPassEvents(view) {
    return (view.hand.history || []).filter(item => item.action === 'play' || item.action === 'pass');
}

// 某座位在别人领出的哪些牌型上选择过“不出”（只看公开的出牌记录）。用来推断地主不舒服的牌型或队友已顶不住的牌型。
function passedTypes(view, seat, maxRank = 10) {
    const wildRank = wildRankOf(view);
    const types = new Set();
    let lead = null;
    let leadCombo = null;
    let passes = 0;
    (view.hand.history || []).forEach(item => {
        if (item.action === 'play') {
            lead = item;
            leadCombo = historyCombo(item, wildRank);
            passes = 0;
        } else if (item.action === 'pass' && lead) {
            if (item.seat_index === seat && lead.seat_index !== seat && leadCombo && leadCombo.mainRank <= maxRank) types.add(leadCombo.type);
            passes += 1;
            if (passes >= 2) { lead = null; leadCombo = null; passes = 0; }
        }
    });
    return types;
}

// 识别门板是否刚扛住上一轮牌而地主与顺跑位均未接牌（公开历史最后三步：门板出牌 → 另外两家各 pass）。
function doorPrevHoldInfo(view, wildRank) {
    const mySeat = view.me.seat_index;
    const events = playPassEvents(view);
    if (events.length < 3) return { held: false, prevCombo: null, prevSingleRank: null, continuedStepDown: false };
    const lastPlay = events[events.length - 3];
    const passA = events[events.length - 2];
    const passB = events[events.length - 1];
    if (
        lastPlay.action !== 'play' || lastPlay.seat_index !== mySeat
        || passA.action !== 'pass' || passB.action !== 'pass'
        || passA.seat_index === mySeat || passB.seat_index === mySeat
    ) {
        return { held: false, prevCombo: null, prevSingleRank: null, continuedStepDown: false };
    }
    const prevCombo = historyCombo(lastPlay, wildRank);
    const prevSingleRank = prevCombo?.type === 'single' ? prevCombo.mainRank : null;
    let continuedStepDown = false;
    if (prevSingleRank !== null && events.length >= 6) {
        const earlierPlay = events[events.length - 6];
        const ep1 = events[events.length - 5];
        const ep2 = events[events.length - 4];
        if (
            earlierPlay.action === 'play' && earlierPlay.seat_index === mySeat
            && ep1.action === 'pass' && ep2.action === 'pass'
            && ep1.seat_index !== mySeat && ep2.seat_index !== mySeat
        ) {
            const earlierCombo = historyCombo(earlierPlay, wildRank);
            if (earlierCombo?.type === 'single' && earlierCombo.mainRank > prevSingleRank) continuedStepDown = true;
        }
    }
    return { held: true, prevCombo, prevSingleRank, continuedStepDown };
}

// 顺跑位视角：识别门板当前这手单牌是否是扛牌无人接后的主动降点传牌（或扛牌后主动首出中位单传牌）。
function didDoorStepDownForRunner(view, lead, wildRank) {
    if (!lead || lead.combo.type !== 'single') return { steppedDown: false, fromRank: null, doorFreeLead: false };
    const doorSeat = lead.seat_index;
    const events = playPassEvents(view);
    let prevIdx = -1;
    if (
        events.length >= 5
        && events[events.length - 1].action === 'pass'
        && events[events.length - 2].action === 'play'
        && events[events.length - 2].seat_index === doorSeat
    ) {
        prevIdx = events.length - 5;
    } else if (
        events.length >= 4
        && events[events.length - 1].action === 'play'
        && events[events.length - 1].seat_index === doorSeat
    ) {
        prevIdx = events.length - 4;
    } else if (
        events.length >= 3
        && events[events.length - 1].action === 'pass'
        && events[events.length - 2].action === 'pass'
    ) {
        prevIdx = events.length - 3;
    }
    if (prevIdx < 0) return { steppedDown: false, fromRank: null, doorFreeLead: false };
    const prevPlay = events[prevIdx];
    const p1 = events[prevIdx + 1];
    const p2 = events[prevIdx + 2];
    if (
        prevPlay.action !== 'play' || prevPlay.seat_index !== doorSeat
        || p1.action !== 'pass' || p2.action !== 'pass'
        || p1.seat_index === doorSeat || p2.seat_index === doorSeat
    ) {
        return { steppedDown: false, fromRank: null, doorFreeLead: false };
    }
    const prevCombo = historyCombo(prevPlay, wildRank);
    if (prevCombo?.type === 'single' && prevCombo.mainRank >= 9 && prevCombo.mainRank <= RANK_BIG_JOKER && lead.combo.mainRank < prevCombo.mainRank) {
        return { steppedDown: true, fromRank: prevCombo.mainRank, doorFreeLead: true };
    }
    return { steppedDown: false, fromRank: null, doorFreeLead: true };
}

// 评估手牌进攻条件：是否持有炸弹/王炸，以及牌型整齐度（手数少、散小单极少、有大牌控制或大牌型组合支撑）。
function assessHandStructure(hand, decomposition, wildRank, unbeatableFn = () => false) {
    const hasBomb = decomposition.some(item => isBombLike(item.combo))
        || generatePlays(hand, wildRank).some(play => isBombLike(play.combo));
    const totalTurns = decomposition.length;
    const nonBombs = decomposition.filter(item => !isBombLike(item.combo));
    const strongGroups = nonBombs.filter(item => isControl(item.combo) || unbeatableFn(item));
    const strongCount = strongGroups.length;
    const singleControls = strongGroups.filter(item => item.combo.type === 'single').length;
    const weakGroups = nonBombs.filter(item => !isControl(item.combo) && !unbeatableFn(item));
    const weakSingles = weakGroups.filter(item => item.combo.type === 'single');
    const lowSingles = weakSingles.filter(item => item.combo.mainRank <= 7);
    const structuredCount = nonBombs.filter(item => !['single', 'pair'].includes(item.combo.type)).length;
    const isNeat = (
        totalTurns <= 2
        || (totalTurns <= 3 && weakSingles.length <= 1)
        || (weakGroups.length <= strongCount && singleControls >= 1 && lowSingles.length <= 1)
        || (totalTurns <= 4 && singleControls >= 1 && weakSingles.length <= 1)
        || (totalTurns <= 4 && structuredCount >= 2 && weakSingles.length <= 1)
        || (totalTurns <= 5 && singleControls >= 1 && structuredCount >= 2 && weakSingles.length <= 1)
    );
    return {
        hasBomb,
        isNeat,
        canSelfAttack: hasBomb || isNeat,
        totalTurns,
        strongCount,
        singleControls,
        weakGroups,
        weakSingles,
        lowSingles,
        structuredCount,
    };
}

// 农民推断地主手里一定有的牌，按点数计张数（只用公开信息）：
// 1) 亮出的底牌里地主还没出的那几张；
// 2) 困难：队友出过对子或三张的点数，外面剩下的同点数牌算在地主手里（队友一般不会拆三张出对子、拆炸弹出三张）。
// 癞子玩法里癞子能顶任何点数，推断不可靠，只用底牌。
function landlordKnownRanks(view, hard) {
    const known = new Map();
    const fromBottom = new Set();
    const landlord = view.hand.landlord_seat;
    if (landlord === null || landlord === undefined || view.me.seat_index === landlord) return known;
    const history = view.hand.history || [];
    const played = new Set();
    history.forEach(item => (item.cards || []).forEach(card => played.add(card)));
    (view.hand.bottom_cards || []).filter(card => !played.has(card)).forEach(card => {
        const rank = cardRank(card);
        known.set(rank, (known.get(rank) || 0) + 1);
        fromBottom.add(rank);
    });
    known.fromBottom = fromBottom;
    const teammate = teammateOf(view);
    if (!hard || wildRankOf(view) !== null || teammate === null) return known;
    const unseenCount = rankCounts(unseenCards(view));
    history.forEach(item => {
        if (item.action !== 'play' || item.seat_index !== teammate || !item.combo) return;
        if (!['pair', 'triple', 'triple_single', 'triple_pair'].includes(item.combo.type)) return;
        const rank = item.combo.mainRank;
        const rest = unseenCount[rank] || 0;
        if (rest > (known.get(rank) || 0)) known.set(rank, rest);
    });
    return known;
}

// 地主已知的牌里，能用来压某手单张或对子的最大点数（不算 2 和王：这些本来就是大牌，卡不住）。
function knownBlockRank(known, type) {
    const need = type === 'pair' ? 2 : 1;
    let top = null;
    known.forEach((count, rank) => {
        if (count >= need && rank < RANK_TWO && (top === null || rank > top)) top = rank;
    });
    return top;
}

function without(cards, used) {
    const taken = new Set(used);
    return cards.filter(card => !taken.has(card));
}

function decidePlay(view, level = 'normal') {
    if (level === 'easy') return decideEasy(view);
    const wildRank = wildRankOf(view);
    const hard = level === 'hard';
    const lead = activeLead(view);
    const hand = view.me.cards;
    const mySeat = view.me.seat_index;
    const landlord = view.hand.landlord_seat;
    const isLandlord = mySeat === landlord;
    const opponents = opponentsOf(view);
    const teammate = teammateOf(view);
    const minOpponentCards = Math.min(...opponents.map(seat => cardCount(view, seat)));
    const splitOptions = { useWildBomb: hard, wildRank };
    const decomposition = bestDecomposition(hand, splitOptions);
    // 只用公开信息推算“外面还没出的牌”：牌堆减去自己的手牌和桌上出过的牌。
    const unseen = unseenCards(view);
    const unbeatable = (play) => hard && isUnbeatable(play.combo, unseen, wildRank);
    // 连炸弹在内外面都没人压得过
    const safe = combo => generatePlays(unseen, wildRank, combo).length === 0;
    const unsafeGroups = cards => bestDecomposition(cards, splitOptions).filter(item => !safe(item.combo));
    // 手牌负担：拆成的手数减去其中大牌的手数
    const burden = (cards) => {
        if (!cards.length) return -1;
        const groups = bestDecomposition(cards, splitOptions);
        return groups.length - groups.filter(item => isControl(item.combo)).length;
    };

    // 有对手出这手牌就能一把走完（张数正好相同、外面又有人要得起）
    const letsFinish = item => !safe(item.combo) && opponents.some(seat => cardCount(view, seat) === item.cards.length);
    // 赢炸弹：剩一个炸弹加一两手牌时，先出别的牌，炸弹最后出（炸弹出了才翻倍）；别人压过来就炸回去收尾。
    const bombFinish = (() => {
        if (lead) return null;
        const bombGroups = decomposition.filter(item => isBombLike(item.combo));
        const others = decomposition.filter(item => !isBombLike(item.combo));
        if (bombGroups.length !== 1 || !others.length || others.length > 2) return null;
        const pick = smallestFirst(others.filter(item => !letsFinish(item)))[0];
        if (!pick) return null;
        return playAction(pick, others.length === 1
            ? `只剩${bombGroups[0].combo.label}和${pick.combo.label}：先出${pick.combo.label}，炸弹留到最后出才翻倍，有人压就炸回来`
            : `剩${bombGroups[0].combo.label}加两手牌：先出${pick.combo.label}，等别人出牌再用炸弹抢回出牌权，最后一手直接走完`);
    })();
    if (bombFinish) return bombFinish;

    const whole = wholeHandPlay(view);
    if (whole) return playAction(whole, `一手就能出完：${whole.combo.label}`);

    if (!lead) {
        const nonBombs = decomposition.filter(item => !isBombLike(item.combo));
        const bombs = decomposition.filter(item => isBombLike(item.combo));
        const risky = decomposition.filter(item => !safe(item.combo));
        if (decomposition.length >= 2 && risky.length <= 1) {
            const sure = decomposition.filter(item => safe(item.combo))
                .sort((a, b) => Number(isBombLike(a.combo)) - Number(isBombLike(b.combo)) || b.cards.length - a.cards.length);
            const pick = sure[0];
            return playAction(pick, `算牌：剩下 ${decomposition.length} 手里外面最多只要得起 1 手，先出没人要得起的${pick.combo.label}，一路出完`);
        }
        if (decomposition.length === 2 && bombs.length >= 1) {
            return playAction(bombs[0], `只剩两手，先用${bombs[0].combo.label}拿回出牌权，再出最后一手`);
        }
        if (hard) {
            const bosses = nonBombs.filter(unbeatable);
            if (bosses.length && nonBombs.length - bosses.length <= 1) {
                const boss = smallestFirst(bosses)[0];
                return playAction(boss, `记牌：外面除了炸弹已经没有比${boss.combo.label}大的牌，先出它保持出牌权`);
            }
        }
        if (teammate !== null && cardCount(view, teammate) === 1) {
            const singles = smallestFirst(generatePlays(hand, wildRank).filter(play => play.combo.type === 'single'));
            if (singles.length) return playAction(singles[0], `队友只剩 1 张，出最小的${singles[0].combo.label}让队友走`);
        }
        if (teammate !== null && cardCount(view, teammate) === 2) {
            // 队友报双：送最小的对子（不拆 2 和王）
            const pairs = smallestFirst(generatePlays(hand, wildRank).filter(play => play.combo.type === 'pair' && play.combo.mainRank < RANK_TWO));
            if (pairs.length) return playAction(pairs[0], `队友只剩 2 张，出最小的${pairs[0].combo.label}送队友走`);
        }
        // 困难：队友是主跑（≤ 6 张且比我少 3 张以上）又紧接在我后面出，首出送最小的单张或对子让他接
        const mate = teammate === null ? 0 : cardCount(view, teammate);
        if (hard && teammate === (mySeat + 1) % 3 && mate <= 6 && mate <= hand.length - 3 && minOpponentCards > 2) {
            const feed = nonBombs.filter(item => !isControl(item.combo) && ['single', 'pair'].includes(item.combo.type))
                .sort((x, y) => x.combo.mainRank - y.combo.mainRank || x.cards.length - y.cards.length)[0];
            if (feed) return playAction(feed, `队友只剩 ${mate} 张是主跑，紧接着我出，送最小的${feed.combo.label}让他接`);
        }
        let candidates = nonBombs.length ? nonBombs : decomposition;
        let endgameNote = '';
        if (minOpponentCards <= 2) {
            // 对手剩 1 张不出单张、剩 2 张不出对子（除非外面没人要得起），留着大牌回头压
            const avoid = item => item.cards.length === minOpponentCards && !safe(item.combo);
            const allowed = candidates.filter(item => !avoid(item));
            if (allowed.length) {
                candidates = allowed;
                endgameNote = `对手只剩 ${minOpponentCards} 张，不出${minOpponentCards === 1 ? '单张' : '对子'}，`;
            } else {
                const biggest = candidates.slice().sort((a, b) => b.combo.mainRank - a.combo.mainRank)[0];
                return playAction(biggest, `对手只剩 ${minOpponentCards} 张，手里只有这种牌，先出最大的${biggest.combo.label}顶住`);
            }
        }
        // 首出先解决没有掌控力的小牌：小单多就调单，小对更多就打对；顺子、连对、三带这类不容易被压的牌后出，大牌留着收回出牌权
        let weak = candidates.filter(item => !isControl(item.combo));
        // 困难农民癞子玩法：纯癞子单张/对子留到后面配牌，只要还有非癞子的弱牌就不先把癞子当普通小单小对打掉
        if (hard && !isLandlord && wildRank !== null && weak.some(item => item.combo.mainRank !== wildRank)) {
            weak = weak.filter(item => item.combo.mainRank !== wildRank);
        }
        // 困难：我是地主下家、队友（紧跟在我后面）剩 3-5 张时，留住最小的单张和对子，等队友报单报双时送他走
        let keepNote = '';
        const teammateLeft = teammate === null ? 0 : cardCount(view, teammate);
        if (hard && teammate !== null && mySeat === (landlord + 1) % 3 && teammateLeft >= 3 && teammateLeft <= 5) {
            const reserve = ['single', 'pair'].map(type => weak.filter(item => item.combo.type === type).sort((x, y) => x.combo.mainRank - y.combo.mainRank))
                .filter(list => list.length >= 2).map(list => list[0]);
            if (reserve.length) {
                weak = weak.filter(item => !reserve.includes(item));
                keepNote = `队友剩 ${teammateLeft} 张，留着${reserve.map(item => item.combo.label).join('、')}送队友，`;
            }
        }
        const lowest = list => list.slice().sort((a, b) => a.combo.mainRank - b.combo.mainRank)[0];
        const smallSingles = weak.filter(item => item.combo.type === 'single');
        const smallPairs = weak.filter(item => item.combo.type === 'pair');
        if (smallSingles.length || smallPairs.length) {
            // 农民：地主在对子上过过牌、单张上没过过，就优先打对子（反过来也一样）
            const dodged = isLandlord ? new Set() : passedTypes(view, landlord);
            const landlordAvoids = type => dodged.has(type) && !dodged.has(type === 'pair' ? 'single' : 'pair');
            let usePairs = !smallSingles.length || (smallPairs.length > smallSingles.length);
            let dodgeNote = '';
            if (smallPairs.length && smallSingles.length && landlordAvoids('pair') && !usePairs) { usePairs = true; dodgeNote = '地主刚才对子没要，'; }
            if (smallPairs.length && smallSingles.length && landlordAvoids('single') && usePairs) { usePairs = false; dodgeNote = '地主刚才单张没要，'; }
            // 门板（地主上家）首出：下家就是地主，出小单小对地主随手就过。手里小牌还有 3 手以上时，出同类里 9 到 J 的中等牌，
            // 逼地主拿大牌，地主不要就把牌权留在农民这边。基准：普通、困难农民胜率持平到 +0.5 个百分点，平均得分都上升。
            const isDoorSeat = !isLandlord && mySeat === (landlord + 2) % 3;
            const isRunnerSeat = !isLandlord && mySeat === (landlord + 1) % 3;
            if (hard && isDoorSeat) {
                const landlordCards = cardCount(view, landlord);
                const teammateCards = teammate === null ? 0 : cardCount(view, teammate);
                const handInfo = assessHandStructure(hand, decomposition, wildRank, unbeatable);
                const holdInfo = doorPrevHoldInfo(view, wildRank);
                const notWild = rank => wildRank === null || rank !== wildRank;

                // 例外放行：门板有炸弹兜底（手数不至于极散）或手牌整齐度高时，允许按自己节奏走小单跑牌（不被门板常规 9-J 中等牌规则拦住）。
                const selfRunSmallSingle = handInfo.isNeat || (handInfo.hasBomb && handInfo.totalTurns <= 5);
                if (holdInfo.held && selfRunSmallSingle && !usePairs && smallSingles.length && lowest(smallSingles).combo.mainRank <= 7) {
                    const choice = lowest(smallSingles);
                    const selfReason = handInfo.hasBomb
                        ? `${dodgeNote}门板手里有炸弹兜底抢回牌权，先走小${choice.combo.label}按自己节奏进攻`
                        : `${dodgeNote}门板牌型整齐（共 ${handInfo.totalTurns} 手），直接出小${choice.combo.label}主动跑牌`;
                    return playAction(choice, selfReason);
                }

                // 门板无炸弹且牌型不够整齐：扛牌后顺跑位未接且原本要出单牌时，严禁直接放小单给地主，应逐步降低点位甚至拆中高对传牌让队友接。
                if (!handInfo.canSelfAttack && !usePairs && landlordCards > 1 && teammateCards > 1) {
                    if (holdInfo.held && holdInfo.prevSingleRank !== null && holdInfo.prevSingleRank >= 8 && holdInfo.prevSingleRank <= RANK_BIG_JOKER && handInfo.weakSingles.length >= 1) {
                        const prevRank = holdInfo.prevSingleRank;
                        const ceiling = prevRank >= RANK_TWO ? 12 : Math.min(prevRank - 1, 13);
                        let stepSingles = smallSingles
                            .filter(item => item.combo.mainRank >= 8 && item.combo.mainRank <= ceiling && notWild(item.combo.mainRank))
                            .sort((a, b) => b.combo.mainRank - a.combo.mainRank);
                        if (!stepSingles.length && prevRank >= RANK_TWO && notWild(13)) {
                            stepSingles = smallSingles.filter(item => item.combo.mainRank === 13);
                        }
                        if (stepSingles.length) {
                            const pick = stepSingles[0];
                            const stepWord = holdInfo.continuedStepDown ? '继续' : '逐步';
                            return playAction(pick, `门板刚用单张 ${RANK_LABELS[prevRank]} 扛牌后顺跑位未接，手牌不整且无炸弹，${stepWord}降点出${pick.combo.label}尝试让队友接牌`);
                        }
                        if (handInfo.lowSingles.length >= 1 && lowest(smallSingles).combo.mainRank <= 6 && landlordCards > 2 && teammateCards > 2) {
                            let splittablePairs = decomposition
                                .filter(item => item.combo.type === 'pair' && item.combo.mainRank >= 9 && item.combo.mainRank <= ceiling && notWild(item.combo.mainRank))
                                .sort((a, b) => b.combo.mainRank - a.combo.mainRank);
                            if (!splittablePairs.length && prevRank >= RANK_TWO && notWild(13)) {
                                splittablePairs = decomposition.filter(item => item.combo.type === 'pair' && item.combo.mainRank === 13);
                            }
                            if (!splittablePairs.length && prevRank >= RANK_TWO && notWild(14)) {
                                splittablePairs = decomposition.filter(item => item.combo.type === 'pair' && item.combo.mainRank === 14);
                            }
                            if (splittablePairs.length) {
                                const pairToSplit = splittablePairs[0];
                                const splitCard = pairToSplit.cards[0];
                                const splitCombo = identify([splitCard], wildRank)[0];
                                if (splitCombo) {
                                    return playAction(
                                        { cards: [splitCard], combo: splitCombo },
                                        `门板刚用单张 ${RANK_LABELS[prevRank]} 扛牌后顺跑位未接，手里无合适中高单且无炸弹，主动拆${pairToSplit.combo.label}降点出${splitCombo.label}让队友接牌`,
                                    );
                                }
                            }
                        }
                        if (ceiling >= 7 && notWild(7) && smallSingles.some(item => item.combo.mainRank <= 6)) {
                            const single7 = smallSingles.find(item => item.combo.mainRank === 7);
                            if (single7) {
                                return playAction(single7, `门板扛牌后顺跑位未接，继续降点到${single7.combo.label}顶住小牌，尝试让队友接牌`);
                            }
                        }
                    }
                }
            }
            // 困难顺跑位对称意识：若自己牌型不整且无炸弹，门板此前已在单张上顶不住（pass 过 <= J 单张）且地主剩牌不多时，不盲目放小单直通地主
            if (hard && isRunnerSeat && teammate !== null) {
                const landlordCards = cardCount(view, landlord);
                const teammateCards = cardCount(view, teammate);
                const handInfo = assessHandStructure(hand, decomposition, wildRank, unbeatable);
                if (
                    !handInfo.canSelfAttack
                    && !usePairs && smallSingles.length && lowest(smallSingles).combo.mainRank <= 7
                    && landlordCards >= 2 && landlordCards <= 5 && teammateCards > 2
                    && passedTypes(view, teammate, 11).has('single')
                ) {
                    if (smallPairs.length && landlordCards !== 2) {
                        const pairChoice = lowest(smallPairs);
                        return playAction(pairChoice, `门板此前单张已顶不住、地主只剩 ${landlordCards} 张，顺跑位不盲目放小单，改出${pairChoice.combo.label}控场配合`);
                    }
                    const midSingle = lowest(smallSingles.filter(item => item.combo.mainRank >= 9 && (wildRank === null || item.combo.mainRank !== wildRank)));
                    if (midSingle) {
                        return playAction(midSingle, `门板此前单张已顶不住、地主只剩 ${landlordCards} 张，顺跑位不放小单送地主，出${midSingle.combo.label}稳住牌路`);
                    }
                }
            }
            if (isDoorSeat && minOpponentCards > 2 && smallSingles.length + smallPairs.length >= 3) {
                const mid = lowest((usePairs ? smallPairs : smallSingles).filter(item => item.combo.mainRank >= 9 && item.combo.mainRank <= 11));
                if (mid) return playAction(mid, `${dodgeNote}${keepNote}我是地主上家（门板），下家就是地主，不出小牌让他随手过，出中等的${mid.combo.label}逼地主拿大牌，地主不要牌权就留在农民这边`);
            }
            const choice = lowest(usePairs ? smallPairs : smallSingles);
            return playAction(choice, `${dodgeNote}${keepNote}${endgameNote}手里还有 ${smallSingles.length} 个小单、${smallPairs.length} 个小对，先${usePairs ? '打小对' : '调小单'}${choice.combo.label}，顺子和大牌留着`);
        }
        if (weak.length) {
            const choice = lowest(weak);
            return playAction(choice, `${keepNote}${endgameNote}小单小对已经走完，出${choice.combo.label}，大牌留着收回出牌权`);
        }
        const choice = lowest(candidates);
        return playAction(choice, `${endgameNote}剩下都是大牌，先出${choice.combo.label}`);
    }

    const plays = generatePlays(hand, wildRank, lead.combo);
    // 必胜就接管：这手出去外面没人要得起，剩下的牌最多只有 1 手可能被压（最后再出）。
    const winning = smallestFirst(plays).find(play => {
        if (!safe(play.combo)) return false;
        const rest = without(hand, play.cards);
        return !rest.length || unsafeGroups(rest).length <= 1;
    });
    const leaderIsTeammate = teammate !== null && lead.seat_index === teammate;
    // 在 Q 到 A 之间挑一张顶牌（不动 2 和王，拆牌最多多一手）
    const topPlay = (list) => {
        const options = list.filter(item => item.delta <= 1 && item.play.combo.mainRank <= 14);
        if (!options.length) return null;
        const high = options.filter(item => item.play.combo.mainRank >= 12)
            .sort((a, b) => a.delta - b.delta || a.play.combo.mainRank - b.play.combo.mainRank)[0];
        return high || options.slice().sort((a, b) => b.play.combo.mainRank - a.play.combo.mainRank)[0];
    };
    if (winning) {
        return playAction(winning, `算牌：${winning.combo.label}外面没人要得起，压上之后剩下的牌能一路出完，${leaderIsTeammate ? '队友的牌也接过来' : '直接接管'}`);
    }
    if (leaderIsTeammate) {
        const isDoor = mySeat === (landlord + 2) % 3;
        const landlordCards = cardCount(view, landlord);
        const teamScored = () => plays.filter(play => !isBombLike(play.combo))
            .map(play => ({ play, delta: burden(without(hand, play.cards)) - burden(hand) }));
        // 困难卡牌：队友出 J 以上的单张或对子，门板从底牌和队友出过的牌推算出地主手里有更大的（2 以下），就顶一手不小于它的牌把它卡住。
        // 10 以下的小牌已经有上面的 Q 以上顶牌；基准里对小牌也按推算抬高顶牌会变差，所以只管 J 以上。
        if (hard && isDoor && ['single', 'pair'].includes(lead.combo.type) && lead.combo.mainRank > 10 && cardCount(view, teammate) > 2 && landlordCards > 2) {
            const known = landlordKnownRanks(view, hard);
            const block = knownBlockRank(known, lead.combo.type);
            if (block !== null && block > lead.combo.mainRank) {
                const stop = teamScored().filter(item => item.delta <= 1 && item.play.combo.mainRank >= block && item.play.combo.mainRank <= 14)
                    .sort((a, b) => a.play.combo.mainRank - b.play.combo.mainRank || a.delta - b.delta)[0];
                if (stop) {
                    const label = `${RANK_LABELS[block]}${lead.combo.type === 'pair' ? '对' : ''}`;
                    const source = known.fromBottom.has(block) ? '底牌里亮过' : '队友出过这个点数，剩下的在地主手里';
                    return playAction(stop.play, `我是地主上家（门板），地主手里有${label}（${source}），顶上${stop.play.combo.label}把它卡住`);
                }
            }
        }
        const restTurns = play => {
            const rest = without(hand, play.cards);
            return rest.length ? bestDecomposition(rest, splitOptions).length : 0;
        };
        if (isDoor && lead.combo.mainRank <= 10 && ['single', 'pair'].includes(lead.combo.type) && cardCount(view, teammate) > 2 && landlordCards > 2) {
            const top = topPlay(teamScored());
            if (top && top.play.combo.mainRank >= 12) {
                return playAction(top.play, `我是地主上家（门板），队友出小${lead.combo.type === 'single' ? '单' : '对'}，地主马上要跟，先顶上${top.play.combo.label}逼地主出大牌`);
            }
            if (hard && hand.length <= 6 && hand.length <= cardCount(view, teammate) - 3) {
                const takeFeed = teamScored()
                    .filter(item => item.delta <= 0 && item.play.combo.mainRank <= 14 && restTurns(item.play) <= 1)
                    .sort((a, b) => restTurns(a.play) - restTurns(b.play) || a.play.combo.mainRank - b.play.combo.mainRank)[0];
                if (takeFeed) {
                    return playAction(takeFeed.play, `我是主跑（只剩 ${hand.length} 张），接过队友送来的${lead.combo.label}，用${takeFeed.play.combo.label}继续冲刺`);
                }
            }
        }
        // 困难顺跑位接应门板：门板扛牌后主动降点出单张传牌且地主未压时，顺跑位若看懂降点信号且自身手牌可攻/顺手，主动接过进攻权
        const history = view.hand.history || [];
        const landlordJustPassed = history.length > 0 && history[history.length - 1].action === 'pass' && history[history.length - 1].seat_index === landlord;
        if (hard && !isDoor && lead.combo.type === 'single') {
            const doorCards = cardCount(view, teammate);
            const stepSignal = didDoorStepDownForRunner(view, lead, wildRank);
            const isStepDown = stepSignal.steppedDown && lead.combo.mainRank >= 7 && lead.combo.mainRank <= 13;
            if (doorCards >= 5 && isStepDown) {
                const myInfo = assessHandStructure(hand, decomposition, wildRank, unbeatable);
                const runnerStrong = (
                    myInfo.canSelfAttack
                    || (myInfo.totalTurns <= 5 && myInfo.lowSingles.length <= 2 && (myInfo.strongCount >= 1 || myInfo.structuredCount >= 1))
                    || (myInfo.totalTurns <= 8 && myInfo.lowSingles.length <= 1 && myInfo.strongCount >= 1 && myInfo.structuredCount >= 1 && myInfo.weakSingles.length <= Math.floor(myInfo.totalTurns / 2))
                );
                const shouldTake = (
                    runnerStrong
                    || (myInfo.totalTurns <= 6 && myInfo.lowSingles.length <= 2 && (myInfo.strongCount >= 1 || myInfo.structuredCount >= 1))
                    || (lead.combo.mainRank <= 10 && myInfo.totalTurns <= 7 && myInfo.lowSingles.length <= 3 && (myInfo.strongCount >= 1 || myInfo.structuredCount >= 1 || myInfo.weakGroups.length <= 5))
                );
                if (shouldTake) {
                    const maxDelta = (myInfo.hasBomb || myInfo.totalTurns <= 4) ? 1 : 0;
                    const allowAce = runnerStrong;
                    const candidatesTake = teamScored()
                        .filter(item => {
                            if (item.play.combo.type !== 'single') return false;
                            const rank = item.play.combo.mainRank;
                            if (rank > 14) return false;
                            if (wildRank !== null && cardRank(item.play.cards[0]) === wildRank) return false;
                            if (item.delta > maxDelta) return false;
                            if (item.delta > 0 && rank > 13) return false;
                            if (rank === 14 && !allowAce) return false;
                            return true;
                        })
                        .sort((a, b) => a.delta - b.delta || restTurns(a.play) - restTurns(b.play) || a.play.combo.mainRank - b.play.combo.mainRank);
                    if (candidatesTake.length) {
                        const take = candidatesTake[0];
                        return playAction(
                            take.play,
                            `门板从单张 ${RANK_LABELS[stepSignal.fromRank]} 降点出${lead.combo.label}传牌，顺跑位领会意图，用${take.play.combo.label}主动接过牌权进攻`,
                        );
                    }
                }
            }
        }
        // 困难：地主刚刚对队友的小对子不出，我手里小对子又齐（拆好的牌里小对子不少于小单），就把队友的对子接过来，自己带对子的牌路
        if (hard && lead.combo.type === 'pair' && lead.combo.mainRank <= 10 && landlordJustPassed && cardCount(view, teammate) > 8) {
            const weakGroups = decomposition.filter(item => !isControl(item.combo));
            const myPairs = weakGroups.filter(item => item.combo.type === 'pair');
            const mySingles = weakGroups.filter(item => item.combo.type === 'single');
            const take = myPairs.filter(item => beats(item.combo, lead.combo)).sort((x, y) => x.combo.mainRank - y.combo.mainRank)[0];
            if (take && myPairs.length >= 3 && myPairs.length >= mySingles.length && decomposition.length <= cardCount(view, teammate)) {
                return playAction(take, `地主刚才这手小对子没要，我手里对子齐（${myPairs.length} 个小对），接过队友的对子，自己带对子的牌路`);
            }
        }
        return passAction(`${lead.combo.label}是队友出的，让队友继续`);
    }
    const leaderCards = cardCount(view, lead.seat_index);
    const normalPlays = plays.filter(play => !isBombLike(play.combo));
    const bombPlays = smallestFirst(plays.filter(play => isBombLike(play.combo)));
    const turnsAfter = (play) => {
        const rest = without(hand, play.cards);
        return rest.length ? bestDecomposition(rest, splitOptions).length : 0;
    };
    const burdenBefore = burden(hand);
    const scored = normalPlays.map(play => ({ play, delta: burden(without(hand, play.cards)) - burdenBefore, fits: turnsAfter(play) <= decomposition.length - 1 }))
        .sort((a, b) => a.delta - b.delta || a.play.combo.mainRank - b.play.combo.mainRank);
    // 危险张数（困难）：地主看两个农民里剩得最少的（不出的话牌权可能转给快走完的农民），农民看出牌的地主
    const dangerCards = hard && isLandlord ? Math.min(leaderCards, minOpponentCards) : leaderCards;
    const urgent = dangerCards <= (hard ? 6 : 4);
    const smallLead = ['single', 'pair'].includes(lead.combo.type) && lead.combo.mainRank <= 11;

    // 门板（地主上家）顶牌：地主出的小单小对传到我这里，用 Q 以上的牌顶住，不让地主轻松溜小牌。
    const doorSeat = (landlord + 2) % 3;
    if (!isLandlord && mySeat === doorSeat && lead.seat_index === landlord && smallLead) {
        const top = topPlay(scored);
        if (top) return playAction(top.play, `我是地主上家（门板），地主出小${lead.combo.type === 'single' ? '单' : '对'}，顶上${top.play.combo.label}，不让地主轻松走小牌`);
    }

    // 不越级（地主）：手里小牌比大牌多三手以上、农民还有 10 张以上时，不拿王去压单张 2（抢到出牌权也走不完，王留到关键时候）。
    // 基准里农民这样做会变差（农民要靠王抢牌权压地主），所以只给地主用。
    const controlGroups = decomposition.filter(item => isControl(item.combo)).length;
    const weakHand = decomposition.length - controlGroups >= controlGroups + 3;

    // 困难农民判断主跑：队友剩得少（≤ 6 张，且比我少 3 张以上）就是主跑，我专门盯地主——地主出的牌能压就压（不惜拆牌、用 2 和王，炸弹除外），
    // 抢到出牌权后再按报单报双送牌。
    const teammateRuns = hard && teammate !== null && lead.seat_index === landlord
        && cardCount(view, teammate) <= 6 && cardCount(view, teammate) <= hand.length - 3;
    if (teammateRuns && scored.length) {
        const block = scored.slice().sort((x, y) => x.play.combo.mainRank - y.play.combo.mainRank || x.delta - y.delta)[0];
        return playAction(block.play, `队友只剩 ${cardCount(view, teammate)} 张是主跑，我专门盯地主：用${block.play.combo.label}压住，不让地主顺牌`);
    }

    if (scored.length) {
        const best = scored[0];
        const bigCard = best.play.combo.mainRank >= RANK_TWO && lead.combo.mainRank < 10 && leaderCards > 10;
        const holdJoker = isLandlord && weakHand && !urgent && lead.combo.type === 'single' && lead.combo.mainRank === RANK_TWO && best.play.combo.mainRank > RANK_TWO && leaderCards > 10;
        // 不越级出大王（地主农民都用）：外面还有小王时，大王留着管小王；对方不急的时候，单张 2 及以下不拿大王去压——
        // 压 A 以下手里有 2 就用 2，否则不出。基准里农民胜率 +1.5~2.4 个百分点，地主 +0.6~0.8 个百分点。
        if (lead.combo.type === 'single' && lead.combo.mainRank <= RANK_TWO && best.play.combo.mainRank === RANK_BIG_JOKER && unseen.includes(SMALL_JOKER) && !urgent) {
            const two = lead.combo.mainRank < RANK_TWO
                && scored.find(item => item.play.combo.type === 'single' && item.play.combo.mainRank === RANK_TWO && item.delta <= 1);
            if (two) return playAction(two.play, `外面还有小王，大王留着管小王，不越级，用${two.play.combo.label}压${lead.combo.label}`);
            return passAction(`外面还有小王，大王留着管小王，不越级拿大王去打${lead.combo.label}`);
        }
        if (holdJoker) return passAction(`手里 ${decomposition.length - controlGroups} 手小牌、${controlGroups} 手大牌，牌力不够，对方还有 ${leaderCards} 张，不拿${best.play.combo.label}去打 2，留着关键时候用`);
        if (hard && turnsAfter(best.play) <= 1 && unbeatable(best.play)) {
            return playAction(best.play, `记牌：外面除了炸弹没人要得起${best.play.combo.label}，压完只剩最后一手`);
        }
        if (best.delta <= 0 && !bigCard) {
            return playAction(best.play, best.fits
                ? `用${best.play.combo.label}压上家，正好是拆好的一手，不拆别的牌`
                : `拆开牌用${best.play.combo.label}压上家，拆完大牌还在，手牌负担不变`);
        }
        const landlordPush = isLandlord && smallLead && best.delta <= 1 && !bigCard;
        if (urgent || landlordPush) {
            return playAction(best.play, urgent
                ? `对方只剩 ${dangerCards} 张，拆牌也要用${best.play.combo.label}压住`
                : `农民出小牌想溜，地主拆一点也要用${best.play.combo.label}压住`);
        }
        if (bigCard) return passAction(`对方还有 ${leaderCards} 张，留着大牌，先不出`);
    }
    if (bombPlays.length) {
        const bomb = bombPlays[0];
        const afterBomb = turnsAfter(bomb);
        if (urgent || afterBomb <= (hard ? 2 : 1)) {
            return playAction(bomb, urgent
                ? `对方只剩 ${dangerCards} 张，用${bomb.combo.label}抢回出牌权`
                : `炸完只剩 ${afterBomb} 手，用${bomb.combo.label}抢回出牌权`);
        }
        return passAction(`要压只能用炸弹，对方还有 ${leaderCards} 张，留着炸弹不出`);
    }
    if (scored.length) return passAction(`要压得拆掉好几手牌，对方还有 ${leaderCards} 张，先不出`);
    return passAction('要不起，不出');
}

// 托管：最简单的打法。不叫分、不加倍；首出出最小的一张单牌；跟牌时有能压的就出符合规则的最小一手（炸弹排在普通牌后面），压不了就不出。
function decideAutoPlay(view) {
    return preferBottom(view, autoPlayDecision(view));
}

function autoPlayDecision(view) {
    if (view.hand.status === 'bidding') return { action: 'bid', value: 0, reason: '托管：不叫' };
    if (view.hand.status === 'doubling') return { action: 'double', value: 0, reason: '托管：不加倍' };
    const wildRank = wildRankOf(view);
    const lead = activeLead(view);
    if (!lead) {
        const singles = smallestFirst(generatePlays(view.me.cards, wildRank).filter(play => play.combo.type === 'single'));
        const choice = singles[0] || smallestFirst(generatePlays(view.me.cards, wildRank))[0];
        return playAction(choice, `托管：出最小的${choice.combo.label}`);
    }
    const plays = generatePlays(view.me.cards, wildRank, lead.combo)
        .sort((a, b) => Number(isBombLike(a.combo)) - Number(isBombLike(b.combo)) || (a.combo.bombTier || 0) - (b.combo.bombTier || 0) || a.combo.mainRank - b.combo.mainRank || a.cards.length - b.cards.length);
    if (plays.length) return playAction(plays[0], `托管：出能压过的最小一手${plays[0].combo.label}`);
    return passAction('托管：要不起，不出');
}

// 地主出牌时同点数优先用亮过的底牌（大家本来就知道在地主手里），少暴露手里其它的牌。
function preferBottom(view, decision) {
    if (decision.action !== 'play' || view.me.seat_index !== view.hand.landlord_seat) return decision;
    const bottom = new Set(view.hand.bottom_cards || []);
    const chosen = new Set(decision.cards);
    const cards = decision.cards.map(card => {
        if (bottom.has(card)) return card;
        const swap = view.me.cards.find(other => !chosen.has(other) && bottom.has(other) && cardRank(other) === cardRank(card));
        if (swap === undefined) return card;
        chosen.delete(card);
        chosen.add(swap);
        return swap;
    });
    return { ...decision, cards };
}

function decide(view, level = 'normal') {
    const safeLevel = LEVELS.includes(level) ? level : 'normal';
    if (view.hand.status === 'bidding') return decideBid(view, safeLevel);
    if (view.hand.status === 'doubling') return decideDouble(view, safeLevel);
    return preferBottom(view, decidePlay(view, safeLevel));
}

module.exports = {
    BOT_EXPLANATION,
    LEVELS,
    LEVEL_LABELS,
    bestDecomposition,
    decide,
    decideAutoPlay,
    decideBid,
    decideDouble,
    decidePlay,
    evaluateDoubleHand,
    handStrength,
    landlordKnownRanks,
    unseenCards,
};
