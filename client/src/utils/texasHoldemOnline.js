// 线上德扑页面共用：轮询间隔与 409 自动重试判断
import { cachedCardSrc, preloadCardDataUrls } from "./cardImageCache";

// 轮到自己时加快轮询；线上桌其余时间 1.5 秒（电脑行动、超时与下一手都靠轮询推进）
export function pollIntervalFor(snapshot) {
    const hand = snapshot?.online?.hand;
    if (hand && snapshot.actor_seat_id && hand.current_seat_id === snapshot.actor_seat_id) return 1000;
    return 1500;
}

// 409（revision 已变化）后是否可以用新 revision 自动重试：
// 行动命令只在“还是同一手、没有新动作、仍轮到自己”时重试，其余命令重试一次
export function canRetryAfterConflict(commandName, before, fresh) {
    if (!fresh?.online) return false;
    if (commandName !== "act") return true;
    const a = before?.online?.hand;
    const b = fresh.online.hand;
    return Boolean(a && b && a.hand_id === b.hand_id && a.actions.length === b.actions.length && b.current_seat_id === fresh.actor_seat_id);
}

// 预加载全部 52 张德扑牌面并解码在内存中，配合原生 <img> decoding="sync"：翻牌/发底牌时零临时加载，切后台回来也不会变白板
const preloadedPoker = [];
let pokerPreloadPromise = null;
let pokerPreloadReady = false;

const rawPokerCardImageUrlById = (id) => `${import.meta.env.BASE_URL}cards/poker/${id}.webp`;
export const pokerCardImageUrlById = (id) => cachedCardSrc(rawPokerCardImageUrlById(id));

function ensurePokerPreloaded() {
    if (typeof window === "undefined") return preloadedPoker;
    for (let id = 0; id < 52; id += 1) {
        const existing = preloadedPoker[id];
        if (existing && (!existing.complete || existing.naturalWidth > 0)) continue;
        const image = new window.Image();
        image.decoding = "async";
        image.src = pokerCardImageUrlById(id);
        preloadedPoker[id] = image;
    }
    return preloadedPoker;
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

export function arePokerCardsReady() {
    return pokerPreloadReady;
}

export function preloadPokerCards() {
    if (typeof window === "undefined") return Promise.resolve();
    const rawUrls = [];
    for (let id = 0; id < 52; id += 1) rawUrls.push(rawPokerCardImageUrlById(id));
    const needReload = preloadedPoker.some(img => img && img.complete && img.naturalWidth === 0);
    if (pokerPreloadPromise && !needReload) return pokerPreloadPromise;
    pokerPreloadReady = false;
    pokerPreloadPromise = preloadCardDataUrls(rawUrls)
        .then(() => Promise.all(ensurePokerPreloaded().map(waitImage)))
        .then(() => { pokerPreloadReady = true; });
    return pokerPreloadPromise;
}
