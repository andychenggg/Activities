// 线上斗地主前端牌面工具：与 server/dou-dizhu-cards.js 的编号一致（0-51 为 3..2 各四花色，52 小王，53 大王）。
// 只负责显示；牌型识别与合法性一律以服务端为准。
import { cachedCardSrc, preloadCardDataUrls } from "./cardImageCache";

export const RANK_LABELS = {
    3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "10",
    11: "J", 12: "Q", 13: "K", 14: "A", 15: "2", 16: "小王", 17: "大王",
};

const SUITS = ["♠", "♥", "♣", "♦"];

export const VARIANT_LABELS = { classic: "经典", laizi: "癞子", no_shuffle: "不洗牌" };
export const VARIANT_HINTS = {
    classic: "一副牌 54 张，经典牌型：顺子、连对、飞机、四带二、炸弹、王炸。",
    laizi: "叫完地主随机翻出一个点数当癞子，能当 3 到 2 的任意牌。软炸 ×2，硬炸、四癞子炸、王炸 ×4。",
    no_shuffle: "牌像线下不洗牌一样成团发下来，炸弹明显更多；发牌仍由服务端随机生成。",
};
export const BOT_LEVEL_LABELS = { easy: "简单", normal: "普通", hard: "困难" };

export const BOT_EXPLANATION = [
    { title: "电脑看不到你的牌", text: "电脑和你看到的是同一份牌桌信息：自己的手牌、每个人出过的牌、各家剩余张数、亮出的底牌和癞子点数。服务端从不把别人的手牌或未亮的底牌交给电脑，这一点有自动化测试锁定。" },
    { title: "简单", text: "按手里大牌多少叫分；能压就用最小的牌压，不管是不是队友。" },
    { title: "普通", text: "先把整手牌拆成最少的几手，同样手数时单牌越少越好（不一定拆出最长的顺子）。首出先调小单，小对更多时打小对，顺子、连对、三带后出，2、王和大对留着收回出牌权；对手只剩 1 张不出单、剩 2 张不出对。拆开连对后大牌还在手里也会拆着压。队友出的牌不压；地主上家（门板）用 Q 以上顶住小单小对，自己首出时（小牌还有 3 手以上）出 9 到 J 的中等单张或对子，逼地主拿大牌、地主不要就把牌权留在农民这边；地主下家用刚好大一点的小牌过；对手快出完时会顶大牌或用炸弹。" },
    { title: "配合与收尾", text: "普通和困难都会：当地主时同点数先出底牌那几张（底牌大家都看见过，少暴露手里的牌）；剩一个炸弹加一两手牌时先出别的牌，炸弹留到最后出（炸弹出了才翻倍），别人压过来就炸回去收尾；队友报单送最小单张、报双送最小对子；地主刚在 10 以下的小对子（或小单）上不出，农民首出就优先打这种牌型。不越级出大王：外面还有小王、对方又不急的时候，地主农民都不拿大王去打单张 2 及以下（压 A 以下手里有 2 就用 2），大王留着管小王；地主牌力不够（小牌比大牌多三手以上）时也不拿王去打农民的单张 2。" },
    { title: "算牌接管", text: "普通和困难电脑都会用“一副牌减去自己的手牌和桌上出过的牌”推算外面还剩什么。如果压上这手后外面没人要得起，剩下的牌最多只有一手可能被压，就直接接管、一路出完。" },
    { title: "困难", text: "在普通的基础上更细地记牌：判断哪手牌外面除了炸弹已经没人要得起，残局时先打这种牌收回出牌权。当地主时会看两个农民里剩得最少的那家，快走完就提前用大牌或炸弹拦。当农民时会判断谁是主跑：队友只剩 6 张以内、又比自己少 3 张以上，就让队友跑——地主出的牌能压就压（不惜拆牌、用 2 和王），队友紧接在自己后面时首出送小单小对；地主下家在队友剩 3-5 张时留着最小的单张或对子准备送牌；地主刚对队友的小对子不出、自己小对子又齐时，把队友的对子接过来自己带对子。门板会卡牌：从亮过的底牌和队友出过的牌推算地主手里一定有的牌（比如队友出了对 Q、自己有一张 Q，剩下那张 Q 就在地主手里），队友出 J 以上的单张或对子时，顶一手不小于这张的牌，让地主没法用它接。" },
    { title: "托管", text: "超时或手动托管时用最简单的打法：不叫分、不加倍；首出出最小的一张单牌，跟牌时有能压过的就出符合规则的最小一手（炸弹最后考虑），压不了就不出。每一步的理由都写在出牌记录里，每把结束后会亮出三家剩下的牌，方便核对。" },
];

export const cardRank = (id) => (id === 52 ? 16 : id === 53 ? 17 : Math.floor(id / 4) + 3);
export const cardSuit = (id) => (id >= 52 ? null : SUITS[id % 4]);
export const isRedCard = (id) => id === 53 || (id < 52 && (id % 4 === 1 || id % 4 === 3));
export const sortCards = (cards) => cards.slice().sort((a, b) => cardRank(b) - cardRank(a) || b - a);
export const rankLabel = (rank) => RANK_LABELS[rank] || "?";

export const seatRelation = (mySeat, seat) => {
    if (mySeat === null || mySeat === undefined) return null;
    if (seat === (mySeat + 1) % 3) return "下家";
    if (seat === (mySeat + 2) % 3) return "上家";
    return "我";
};

export function describeAction(entry) {
    if (!entry) return "";
    if (entry.action === "bid") return entry.value ? `叫 ${entry.value} 分` : "不叫";
    if (entry.action === "double") return entry.value ? "加倍" : "不加倍";
    if (entry.action === "pass") return "不出";
    if (entry.action === "timeout") return "超时，进入托管";
    if (entry.action === "play") return entry.combo?.label || "出牌";
    if (entry.action === "surrender") {
        const held = (entry.held_bomb_units || []).reduce((total, value) => total + value, 0);
        return held ? `投降（农民手里没出的炸弹算 ${held} 次翻倍）` : "投降";
    }
    return entry.action;
}

export const SPRING_LABELS = { none: "", spring: "春天", reverse_spring: "反春天" };

/* ---------------- 牌面图片 ---------------- */

// 牌面图片放在 public/cards/dou-dizhu/<编号>.webp（牌堆/出牌）和 public/cards/dou-dizhu-minimal/<编号>.webp（底牌缩略版），
// 编号与 server/dou-dizhu-cards.js 一致（52 小王、53 大王）。
export const CARD_RATIO = 510 / 380;
export const BOTTOM_CARD_RATIO = 280 / 200;
const rawCardImageUrl = (card, variant = "hand") => `${import.meta.env.BASE_URL}cards/${variant === "minimal" ? "dou-dizhu-minimal" : "dou-dizhu"}/${card}.webp`;
export const cardImageUrl = (card, variant = "hand") => cachedCardSrc(rawCardImageUrl(card, variant));
const PRESET_WIDTHS = { xs: 26, sm: 36, md: 48, lg: 60 };
export const cardWidthOf = (size) => (typeof size === "number" ? size : PRESET_WIDTHS[size] || PRESET_WIDTHS.sm);

// 进牌桌时预取并解码 54 张牌面（含底牌缩略版），一直持有 Image 对象；如果上次加载失败（naturalWidth === 0），再次进入时会自动重试。
const preloadedByVariant = { hand: [], minimal: [] };
let preloadPromise = null;
let preloadReady = false;

function ensurePreloaded(variant = "hand") {
    const key = variant === "minimal" ? "minimal" : "hand";
    const list = preloadedByVariant[key];
    if (typeof window === "undefined") return list;
    for (let card = 0; card < 54; card += 1) {
        const existing = list[card];
        if (existing && (!existing.complete || existing.naturalWidth > 0)) continue;
        const image = new window.Image();
        image.decoding = "async";
        image.src = cardImageUrl(card, key);
        list[card] = image;
    }
    return list;
}

function waitImage(image) {
    return new Promise((resolve) => {
        const finish = () => resolve();
        const decodeAndFinish = () => {
            if (image.decode) image.decode().then(finish, finish);
            else finish();
        };
        if (image.complete) {
            if (image.naturalWidth) decodeAndFinish();
            else finish();
            return;
        }
        image.addEventListener("load", decodeAndFinish, { once: true });
        image.addEventListener("error", finish, { once: true });
    });
}

export function areCardImagesReady() {
    return preloadReady;
}

export function preloadCardImages() {
    if (typeof window === "undefined") return Promise.resolve();
    const rawUrls = [];
    for (let card = 0; card < 54; card += 1) {
        rawUrls.push(rawCardImageUrl(card, "hand"));
        rawUrls.push(rawCardImageUrl(card, "minimal"));
    }
    const existing = [...preloadedByVariant.hand, ...preloadedByVariant.minimal];
    const needReload = existing.some(img => img && img.complete && img.naturalWidth === 0);
    if (preloadPromise && !needReload) return preloadPromise;
    preloadReady = false;
    preloadPromise = preloadCardDataUrls(rawUrls)
        .then(() => Promise.all([...ensurePreloaded("hand"), ...ensurePreloaded("minimal")].map(waitImage)))
        .then(() => { preloadReady = true; });
    return preloadPromise;
}

// 取某张牌预取好的 Image（没预取过就先全部预取）
export function cardImage(card, variant = "hand") {
    const list = ensurePreloaded(variant);
    return list[card] || null;
}

/* ---------------- 记牌器 ---------------- */

// 记牌器从大到小的点数：大王、小王、2、A … 3
export const COUNTER_RANKS = [17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3];
export const COUNTER_LABELS = { 17: "大", 16: "小" };

// 外面还剩几张：一副牌减去自己的手牌和桌上出过的牌（只用公开信息）。
export function outstandingCounts(myCards = [], history = []) {
    const counts = Object.fromEntries(COUNTER_RANKS.map(rank => [rank, rank >= 16 ? 1 : 4]));
    const subtract = card => { counts[cardRank(card)] -= 1; };
    myCards.forEach(subtract);
    history.forEach(entry => { if (entry.action === "play") (entry.cards || []).forEach(subtract); });
    return counts;
}

/* ---------------- 滑动提牌 ---------------- */

const SHAPE_ORDER = ["plane_pair", "plane_single", "plane", "pair_straight", "straight", "bomb", "triple_pair", "triple_single", "triple", "pair", "rocket"];

// 从滑过的牌里找出所有能凑成的常见牌型（按本身点数，不考虑癞子替代；出牌时由服务端最终判断）。
export function extractShapes(cardIds) {
    const byRank = new Map();
    cardIds.forEach(card => {
        const rank = cardRank(card);
        if (!byRank.has(rank)) byRank.set(rank, []);
        byRank.get(rank).push(card);
    });
    const count = rank => byRank.get(rank)?.length || 0;
    const shapes = [];
    const runs = (repeat, minLength) => {
        const found = [];
        for (let start = 3; start <= 14; start += 1) {
            let end = start;
            while (end <= 14 && count(end) >= repeat) end += 1;
            for (let length = end - start; length >= minLength; length -= 1) found.push({ start, length });
        }
        return found;
    };
    const take = (ranks, repeat) => ranks.flatMap(rank => byRank.get(rank).slice(0, repeat));
    const rangeOf = ({ start, length }) => Array.from({ length }, (_, index) => start + index);
    const leftovers = (usedRanks, repeat) => [...byRank.keys()]
        .filter(rank => !usedRanks.includes(rank) && count(rank) >= repeat && (repeat === 1 || rank < 16))
        .sort((a, b) => a - b);

    if (count(16) && count(17)) shapes.push({ type: "rocket", mainRank: 17, length: 1, cards: [...byRank.get(16), ...byRank.get(17)] });
    runs(3, 2).forEach(run => {
        const ranks = rangeOf(run);
        const body = take(ranks, 3);
        shapes.push({ type: "plane", mainRank: run.start, length: run.length, cards: body });
        const pairs = leftovers(ranks, 2);
        if (pairs.length >= run.length) shapes.push({ type: "plane_pair", mainRank: run.start, length: run.length, cards: body.concat(take(pairs.slice(0, run.length), 2)) });
        const singles = leftovers(ranks, 1);
        if (singles.length >= run.length) shapes.push({ type: "plane_single", mainRank: run.start, length: run.length, cards: body.concat(take(singles.slice(0, run.length), 1)) });
    });
    runs(2, 3).forEach(run => shapes.push({ type: "pair_straight", mainRank: run.start, length: run.length, cards: take(rangeOf(run), 2) }));
    runs(1, 5).forEach(run => shapes.push({ type: "straight", mainRank: run.start, length: run.length, cards: take(rangeOf(run), 1) }));
    for (let rank = 3; rank <= 15; rank += 1) {
        if (count(rank) === 4) shapes.push({ type: "bomb", mainRank: rank, length: 1, cards: take([rank], 4) });
        if (count(rank) >= 3) {
            const body = take([rank], 3);
            shapes.push({ type: "triple", mainRank: rank, length: 1, cards: body });
            const pair = leftovers([rank], 2)[0];
            if (pair) shapes.push({ type: "triple_pair", mainRank: rank, length: 1, cards: body.concat(take([pair], 2)) });
            const single = leftovers([rank], 1)[0];
            if (single) shapes.push({ type: "triple_single", mainRank: rank, length: 1, cards: body.concat(take([single], 1)) });
        }
        if (count(rank) >= 2) shapes.push({ type: "pair", mainRank: rank, length: 1, cards: take([rank], 2) });
    }
    // 带牌里用到 2 或王算浪费：同样张数时排在后面，并且比少一张的牌型更靠后
    const wasteful = shape => ["plane_pair", "plane_single", "triple_pair", "triple_single"].includes(shape.type)
        && shape.cards.some(card => cardRank(card) >= 15 && cardRank(card) !== shape.mainRank);
    const score = shape => shape.cards.length - (wasteful(shape) ? 1.5 : 0);
    return shapes.sort((a, b) => score(b) - score(a) || SHAPE_ORDER.indexOf(a.type) - SHAPE_ORDER.indexOf(b.type) || a.mainRank - b.mainRank);
}

// 滑动选牌后智能提牌：跟牌时挑能压过上家的同牌型，首出时挑用牌最多的常见牌型；都没有就选中滑过的全部牌。
// 同点数优先用底牌：选出的牌里，能换成同点数底牌的就换（地主先出大家都看见过的底牌，少暴露手里的牌）。keep 里的牌不换。
export function preferCards(picked, pool, preferred, keep = []) {
    const prefer = new Set(preferred);
    if (!prefer.size) return picked;
    const chosen = new Set(picked);
    return picked.map(card => {
        if (prefer.has(card) || keep.includes(card)) return card;
        const swap = pool.find(other => !chosen.has(other) && prefer.has(other) && cardRank(other) === cardRank(card));
        if (swap === undefined) return card;
        chosen.delete(card);
        chosen.add(swap);
        return swap;
    });
}

export function smartPick(cardIds, { lead = null, hints = [] } = {}) {
    if (cardIds.length < 2) return cardIds;
    const shapes = extractShapes(cardIds);
    if (lead) {
        const matching = shapes
            .filter(shape => shape.type === lead.type && shape.length === lead.length && shape.cards.length === lead.size && shape.mainRank > lead.mainRank)
            .sort((a, b) => a.mainRank - b.mainRank);
        if (matching.length) return matching[0].cards;
        const inside = (hints || []).filter(hint => hint.cards.every(card => cardIds.includes(card)))
            .sort((a, b) => b.cards.length - a.cards.length);
        if (inside.length) return inside[0].cards;
        return cardIds;
    }
    const best = shapes[0];
    return best && best.cards.length >= 2 ? best.cards : cardIds;
}
