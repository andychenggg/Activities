// 线上锄大D前端牌面工具：与 server/big-two-cards.js 的编号一致。
// 牌号 0-51：id = (点数 - 3) * 4 + 花色；点数 14 为 A、15 为 2；花色 0..3 为 ♦ ♣ ♥ ♠（从小到大）。
// 只负责显示；牌型识别与合法性一律以服务端为准。
import { cachedCardSrc, preloadCardDataUrls } from "./cardImageCache";

export const RANK_LABELS = {
    3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "10",
    11: "J", 12: "Q", 13: "K", 14: "A", 15: "2",
};
const SUITS = ["♦", "♣", "♥", "♠"];

/* ---------------- 牌面图片 ---------------- */

// 牌面图片放在 public/cards/big-two/<编号>.webp（380×510，针对锄大D削减了左侧白边），素材花色顺序是 ♠♥♣♦，
// 锄大D是 ♦♣♥♠：素材编号 = (点数 - 3) * 4 + (3 - 锄大D花色) = id + 3 - 2 * (id % 4)。
export const CARD_RATIO = 510 / 380;
export const cardImageId = (id) => id + 3 - 2 * (id % 4);
const rawCardImageUrl = (id) => `${import.meta.env.BASE_URL}cards/big-two/${cardImageId(id)}.webp`;
export const cardImageUrl = (id) => cachedCardSrc(rawCardImageUrl(id));
const PRESET_WIDTHS = { xs: 30, sm: 38, md: 48, lg: 60 };
// size 可以是预设名，也可以直接是牌宽（px）
export const cardWidthOf = (size) => (typeof size === "number" ? size : PRESET_WIDTHS[size] || PRESET_WIDTHS.sm);

// 进牌桌时预载并解码 52 张牌面，图片对象一直留着：牌面用 <canvas> 直接从内存同步画出来，不会临时加载或闪白
const preloadedImages = [];
let preloadPromise = null;
let preloadReady = false;

function ensurePreloaded() {
    if (preloadedImages.length || typeof window === "undefined") return preloadedImages;
    for (let card = 0; card < 52; card += 1) {
        const image = new window.Image();
        image.decoding = "async";
        image.src = cardImageUrl(card);
        preloadedImages.push(image);
    }
    return preloadedImages;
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
    if (preloadPromise) return preloadPromise;
    const rawUrls = [];
    for (let card = 0; card < 52; card += 1) rawUrls.push(rawCardImageUrl(card));
    preloadPromise = preloadCardDataUrls(rawUrls)
        .then(() => Promise.all(ensurePreloaded().map(waitImage)))
        .then(() => { preloadReady = true; });
    return preloadPromise;
}

export function cardImage(card) {
    const list = ensurePreloaded();
    return list[card] || null;
}

export const BOT_LEVEL_LABELS = { easy: "简单", normal: "普通", hard: "困难" };

export const BOT_EXPLANATION = [
    { title: "电脑看不到你的牌", text: "电脑和你看到的是同一份牌桌信息：自己的手牌、每个人出过的牌、各家剩余张数。服务端从不把别人的手牌交给电脑，这一点有自动化测试锁定。" },
    { title: "简单", text: "能压就用最小的牌压；自己首出时出最小的单张或对子。" },
    { title: "普通", text: "先把手牌拆成五张牌型、三条、对子和单张，小牌先走、尽量不拆好牌，留 2 和大牌收尾；有人快出完时顶大牌。" },
    { title: "困难", text: "在普通的基础上记牌：只用已经出过的牌推算外面还剩什么，优先打外面没人要得起的牌收回出牌权，并尽早把手里的 2 打出去，减少被抓 2。" },
    { title: "残局会算账", text: "普通和困难都会算账：有人快出完、自己跑不了时，先估一下“这把现在结束”谁罚得多。自己剩 7 张以内、罚得比另外两家少，就放小单让报单的人走，让另外两家被抓；自己罚得多，就不再留大牌，能压就压、出快走完那家接不住的牌型，拖住他、自己多出牌。" },
    { title: "托管", text: "超时或手动托管时由普通电脑代打。每一步的理由都写在出牌记录里，每把结束后会亮出四家剩下的牌，方便核对。" },
];

export const RULE_SUMMARY = [
    "4 人每人 13 张。点数 3 最小，然后 4 … K、A、2 最大；花色 ♠ > ♥ > ♣ > ♦。",
    "第一把由拿 ♦3 的人先出，第一手必须带 ♦3；之后每把由上一把先出完的人先出。",
    "可以出单张、对子、三条或五张牌型；跟牌要同样张数且更大。五张：顺子 < 同花 < 葫芦 < 金刚（四条带一） < 同花顺。",
    "顺子可以是 A2345、23456（这两种最大），JQKA2 这类绕圈不算；同花先比点数，点数全同再比花色。",
    "不要之后这一轮还能再出；其余三家都不要时，最后出牌的人重新首出。先出完的人赢，其余三家按剩牌记罚分。",
];

export const cardRank = (id) => Math.floor(id / 4) + 3;
export const cardSuitIndex = (id) => id % 4;
export const cardSuit = (id) => SUITS[id % 4];
export const isRedCard = (id) => id % 4 === 0 || id % 4 === 2;
export const rankLabel = (rank) => RANK_LABELS[rank] || "?";
export const cardLabel = (id) => `${cardSuit(id)}${rankLabel(cardRank(id))}`;
// 默认按点数从大到小；“按花色”时先按花色（♠ 在前）再按点数
export const sortCards = (cards, mode = "rank") => cards.slice().sort((a, b) => (
    mode === "suit" ? (cardSuitIndex(b) - cardSuitIndex(a)) || (b - a) : b - a
));

// 以“我”为基准的相对位置：下家在右、对家在上、上家在左
export const seatRelation = (mySeat, seat) => {
    if (mySeat === null || mySeat === undefined) return null;
    const offset = (seat - mySeat + 4) % 4;
    return ["我", "下家", "对家", "上家"][offset];
};

export function describeAction(entry) {
    if (!entry) return "";
    if (entry.action === "pass") return "不要";
    if (entry.action === "timeout") return "超时，进入托管";
    if (entry.action === "play") return entry.combo?.label || "出牌";
    return entry.action;
}

// 记牌器：3 到 2 的点数顺序
export const COUNTER_RANKS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

// 外面还没出现的牌 = 一副牌 − 自己的手牌 − 已经出过的牌，按点数分组（每组从 ♠ 到 ♦）。
// 只用到自己能看到的信息，观战时手牌为空，算的是还没出过的牌。
export function unseenByRank(myCards = [], history = []) {
    const seen = new Set(myCards);
    history.forEach(entry => { if (entry.action === "play") (entry.cards || []).forEach(card => seen.add(card)); });
    return Object.fromEntries(COUNTER_RANKS.map(rank => [
        rank,
        [3, 2, 1, 0].map(suit => (rank - 3) * 4 + suit).filter(card => !seen.has(card)),
    ]));
}

// 电脑头像：三张立绘头像（国风男、旗袍女、熊猫），按电脑座位号从小到大依次分配，同一桌不重复
export const BOT_FACES = ["guofeng-man", "qipao-woman", "panda"];
export function withBotFaces(players = []) {
    const botSeats = players.filter(player => player.is_bot).map(player => player.seat_index).sort((a, b) => a - b);
    return players.map(player => (player.is_bot
        ? { ...player, avatar_url: `${import.meta.env.BASE_URL}avatars/bots/${BOT_FACES[botSeats.indexOf(player.seat_index) % BOT_FACES.length]}.webp` }
        : player));
}
