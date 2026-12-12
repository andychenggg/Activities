// 斗地主电脑玩家：纯函数，唯一输入是服务端为该座位裁剪后的视图（与真人客户端收到的同一份）。
// 视图里只有自己的手牌和桌上公开信息（出牌记录、各家剩余张数、亮出的底牌、癞子点数）。
const {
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
    '简单：按手里大牌多少叫分；能压就用最小的牌压，不管是不是队友。',
    '普通：先把整手牌拆成最少的几手，同样手数时单牌越少越好（不一定拆出最长的顺子）。首出先调小单，小对更多时打小对，顺子、连对、三带后出，2、王和大对留着收回出牌权；对手只剩 1 张不出单、剩 2 张不出对。拆开连对等牌后大牌还在手里也会拆着压。队友出的牌不压；地主上家（门板）用 Q 以上顶住地主和队友的小单小对，自己首出时（小牌还有 3 手以上）出 9 到 J 的中等单张或对子逼地主拿大牌；地主下家用刚好大一点的小牌过；对手快出完时会顶大牌或用炸弹。',
    '配合与收尾（普通、困难）：当地主时同点数先出底牌那几张；剩一个炸弹加一两手牌时先出别的牌，炸弹留到最后出才翻倍，有人压就炸回来收尾；队友报单送最小单张、报双送最小对子；地主刚在 10 以下的小对子（或小单）上不出，农民首出优先打这种牌型。不越级出大王：外面还有小王、对方又不急时，单张 2 及以下不拿大王去压（压 A 以下有 2 就用 2），大王留着管小王；地主牌力不够（小牌比大牌多三手以上）时也不拿王去打农民的单张 2。',
    '算牌接管（普通、困难）：用“牌堆减去自己的手牌和桌上出过的牌”推算外面还剩什么。如果压上这手后外面没人要得起，剩下的牌也最多只有一手可能被压，就直接接管一路出完。',
    '困难：在普通的基础上更细地记牌，判断哪手牌外面除了炸弹已经没人要得起，残局时先打这种牌收回出牌权。当地主时看两个农民里剩得最少的那家，快走完就提前拦。当农民时判断主跑：队友剩 6 张以内又比自己少 3 张以上，就盯着地主压，队友紧接在自己后面时首出送小单小对；地主下家在队友剩 3-5 张时留着最小的单张或对子准备送牌；地主刚对队友的小对子不出、自己小对子又齐时，接过队友的对子自己带。门板会卡牌：从亮过的底牌和队友出过的牌推算地主手里一定有的牌，队友出 J 以上的单张或对子时顶一手不小于它的牌。',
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

function decideDouble(view, level = 'normal') {
    const { score } = handStrength(view.me.cards, level);
    const isLandlord = view.me.seat_index === view.hand.landlord_seat;
    const threshold = level === 'easy' ? 11 : isLandlord ? 10 : 8;
    if (score >= threshold) return { action: 'double', value: 1, reason: `牌力 ${score} 分，有把握，加倍` };
    return { action: 'double', value: 0, reason: `牌力 ${score} 分，不冒险，不加倍` };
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

// 某座位在别人领出的哪些牌型上选择过“不出”（只看公开的出牌记录）。用来推断地主不舒服的牌型。
function passedTypes(view, seat, maxRank = 10) {
    const types = new Set();
    let lead = null;
    let passes = 0;
    (view.hand.history || []).forEach(item => {
        if (item.action === 'play') {
            lead = item;
            passes = 0;
        } else if (item.action === 'pass' && lead) {
            if (item.seat_index === seat && lead.seat_index !== seat && lead.combo && lead.combo.mainRank <= maxRank) types.add(lead.combo.type);
            passes += 1;
            if (passes >= 2) { lead = null; passes = 0; }
        }
    });
    return types;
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
        if (isDoor && lead.combo.mainRank <= 10 && ['single', 'pair'].includes(lead.combo.type) && cardCount(view, teammate) > 2 && landlordCards > 2) {
            const top = topPlay(teamScored());
            if (top && top.play.combo.mainRank >= 12) {
                return playAction(top.play, `我是地主上家（门板），队友出小${lead.combo.type === 'single' ? '单' : '对'}，地主马上要跟，先顶上${top.play.combo.label}逼地主出大牌`);
            }
        }
        // 困难：地主刚刚对队友的小对子不出，我手里小对子又齐（拆好的牌里小对子不少于小单），就把队友的对子接过来，自己带对子的牌路
        const history = view.hand.history || [];
        const landlordJustPassed = history.length > 0 && history[history.length - 1].action === 'pass' && history[history.length - 1].seat_index === landlord;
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
    handStrength,
    landlordKnownRanks,
    unseenCards,
};
