// 斗地主电脑玩家：纯函数，唯一输入是服务端为该座位裁剪后的视图（与真人客户端收到的同一份）。
// 视图里只有自己的手牌和桌上公开信息（出牌记录、各家剩余张数、亮出的底牌、癞子点数）。
const {
    RANK_LABELS,
    RANK_TWO,
    beats,
    cardRank,
    createDeck,
    generatePlays,
    identify,
    isBombLike,
    rankCounts,
    sortCards,
} = require('./dou-dizhu-cards');

const LEVELS = ['easy', 'normal', 'hard'];
const LEVEL_LABELS = { easy: '简单', normal: '普通', hard: '困难' };

const BOT_EXPLANATION = [
    '电脑和你看到的是同一份牌桌信息：自己的手牌、每个人出过的牌、各家剩余张数、亮出的底牌和癞子点数。服务端从不把别人的手牌或未亮的底牌交给电脑。',
    '简单：按手里大牌多少叫分；能压就用最小的牌压，不管是不是队友。',
    '普通：先把整手牌拆成最少的几手（炸弹、飞机、顺子、连对、三带、对子、单张），按“小牌先走、少拆好牌”的原则出牌；拆开连对等牌后大牌还在手里也会拆着压。队友出的牌不压；地主下家的农民会用 Q 以上的牌顶住地主的小单小对；对手快出完时会顶大牌或用炸弹。',
    '算牌接管（普通、困难）：用“牌堆减去自己的手牌和桌上出过的牌”推算外面还剩什么。如果压上这手后外面没人要得起，剩下的牌也最多只有一手可能被压，就直接接管一路出完。',
    '困难：在普通的基础上更细地记牌，判断哪手牌外面除了炸弹已经没人要得起，残局时先打这种牌收回出牌权。',
    '托管时由普通电脑代打。每一步的理由都写在出牌记录里。',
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
    if (preferStraights) takeSequences(1, 5);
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

function bestDecomposition(cards, options = {}) {
    const withStraights = decompose(cards, { ...options, preferStraights: true });
    const withoutStraights = decompose(cards, { ...options, preferStraights: false });
    return withoutStraights.length < withStraights.length ? withoutStraights : withStraights;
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
        let candidates = nonBombs.length ? nonBombs : decomposition;
        if (minOpponentCards <= 2) {
            const safeLeads = candidates.filter(item => item.cards.length > minOpponentCards
                || (item.combo.type !== 'single' && item.combo.type !== 'pair'));
            if (safeLeads.length) {
                candidates = safeLeads;
            } else {
                const biggest = candidates.slice().sort((a, b) => b.combo.mainRank - a.combo.mainRank)[0];
                return playAction(biggest, `对手只剩 ${minOpponentCards} 张，先出最大的${biggest.combo.label}顶住`);
            }
        }
        const sorted = candidates.slice().sort((a, b) => {
            const lowA = a.combo.mainRank <= 10 ? a.cards.length : 0;
            const lowB = b.combo.mainRank <= 10 ? b.cards.length : 0;
            return (comboValue(a.combo) - lowA * 0.6) - (comboValue(b.combo) - lowB * 0.6);
        });
        const choice = sorted[0];
        const restCount = decomposition.length - 1;
        return playAction(choice, `手牌拆成 ${decomposition.length} 手，先走小牌${choice.combo.label}，还剩 ${restCount} 手`);
    }

    const plays = generatePlays(hand, wildRank, lead.combo);
    // 必胜就接管：这手出去外面没人要得起，剩下的牌最多只有 1 手可能被压（最后再出）。
    const winning = smallestFirst(plays).find(play => {
        if (!safe(play.combo)) return false;
        const rest = without(hand, play.cards);
        return !rest.length || unsafeGroups(rest).length <= 1;
    });
    const leaderIsTeammate = teammate !== null && lead.seat_index === teammate;
    if (winning) {
        return playAction(winning, `算牌：${winning.combo.label}外面没人要得起，压上之后剩下的牌能一路出完，${leaderIsTeammate ? '队友的牌也接过来' : '直接接管'}`);
    }
    if (leaderIsTeammate) {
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
    const urgent = leaderCards <= (hard ? 6 : 4);
    const smallLead = ['single', 'pair'].includes(lead.combo.type) && lead.combo.mainRank <= 11;

    // 顶牌：地主下家的农民在地主出小单、小对时用 Q 以上的牌顶住，不让地主轻松溜小牌。
    const doorSeat = (landlord + 1) % 3;
    if (!isLandlord && mySeat === doorSeat && lead.seat_index === landlord && smallLead) {
        const options = scored.filter(item => item.delta <= 1 && item.play.combo.mainRank <= 14);
        if (options.length) {
            const high = options.filter(item => item.play.combo.mainRank >= 12)
                .sort((a, b) => a.delta - b.delta || a.play.combo.mainRank - b.play.combo.mainRank)[0];
            const pick = high || options.slice().sort((a, b) => b.play.combo.mainRank - a.play.combo.mainRank)[0];
            return playAction(pick.play, `我是地主下家，地主出小${lead.combo.type === 'single' ? '单' : '对'}，顶上${pick.play.combo.label}，不让地主轻松走小牌`);
        }
    }

    if (scored.length) {
        const best = scored[0];
        const bigCard = best.play.combo.mainRank >= RANK_TWO && lead.combo.mainRank < 10 && leaderCards > 10;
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
                ? `对方只剩 ${leaderCards} 张，拆牌也要用${best.play.combo.label}压住`
                : `农民出小牌想溜，地主拆一点也要用${best.play.combo.label}压住`);
        }
        if (bigCard) return passAction(`对方还有 ${leaderCards} 张，留着大牌，先不出`);
    }
    if (bombPlays.length) {
        const bomb = bombPlays[0];
        const afterBomb = turnsAfter(bomb);
        if (urgent || afterBomb <= (hard ? 2 : 1)) {
            return playAction(bomb, urgent
                ? `对方只剩 ${leaderCards} 张，用${bomb.combo.label}抢回出牌权`
                : `炸完只剩 ${afterBomb} 手，用${bomb.combo.label}抢回出牌权`);
        }
        return passAction(`要压只能用炸弹，对方还有 ${leaderCards} 张，留着炸弹不出`);
    }
    if (scored.length) return passAction(`要压得拆掉好几手牌，对方还有 ${leaderCards} 张，先不出`);
    return passAction('要不起，不出');
}

function decide(view, level = 'normal') {
    const safeLevel = LEVELS.includes(level) ? level : 'normal';
    if (view.hand.status === 'bidding') return decideBid(view, safeLevel);
    if (view.hand.status === 'doubling') return decideDouble(view, safeLevel);
    return decidePlay(view, safeLevel);
}

module.exports = {
    BOT_EXPLANATION,
    LEVELS,
    LEVEL_LABELS,
    bestDecomposition,
    decide,
    decideBid,
    decideDouble,
    decidePlay,
    handStrength,
    unseenCards,
};
