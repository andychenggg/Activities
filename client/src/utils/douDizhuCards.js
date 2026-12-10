// 线上斗地主前端牌面工具：与 server/dou-dizhu-cards.js 的编号一致（0-51 为 3..2 各四花色，52 小王，53 大王）。
// 只负责显示；牌型识别与合法性一律以服务端为准。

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
    { title: "普通", text: "先把整手牌拆成最少的几手（炸弹、飞机、顺子、连对、三带、对子、单张），按“小牌先走、少拆好牌”出牌；队友出的牌不压，对手快出完时会顶大牌或用炸弹。" },
    { title: "困难", text: "在普通的基础上记牌：只用桌上已经出过的牌推算“还没出的牌”，判断哪手牌外面已经没人要得起，残局时先打这种牌收回出牌权。" },
    { title: "托管", text: "超时或手动托管时由普通电脑代打。每一步的理由都写在出牌记录里，每把结束后会亮出三家剩下的牌，方便核对。" },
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
    return entry.action;
}

export const SPRING_LABELS = { none: "", spring: "春天", reverse_spring: "反春天" };
