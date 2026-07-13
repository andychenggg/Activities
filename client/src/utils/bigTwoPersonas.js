import magicianImage from "../../../asset/big-two-rank-1-magician.png";
import relaxedExpertImage from "../../../asset/big-two-rank-2-relaxed-expert.png";
import tacticalObserverImage from "../../../asset/big-two-rank-3-tactical-observer.png";
import comebackArtistImage from "../../../asset/big-two-rank-4-comeback-artist.png";

const PERSONAS = {
    1: {
        image: magicianImage,
        title: "牌桌魔术师",
        accent: "#e04f36",
        tint: "#fff0ec",
        heroBackground: "#354052",
        quotes: [
            "我才是那个万中无一的绝世高手。",
            "牌是随机的，第一名不是。",
            "低调一点，我只是把胜利拿得比较顺手。",
            "今晚的牌桌，暂时由我接管。",
        ],
    },
    2: {
        image: relaxedExpertImage,
        title: "轻松派高手",
        accent: "#177dff",
        tint: "#eaf3ff",
        heroBackground: "#29283a",
        quotes: [
            "随便发挥就拿了个第二，其他人也不怎么样。",
            "离第一只差一点，离后面倒是挺远。",
            "主打一个不争不抢，顺手拿个第二。",
            "今天先给冠军一点面子。",
        ],
    },
    3: {
        image: tacticalObserverImage,
        title: "战术观察员",
        accent: "#0d9488",
        tint: "#e7f8f5",
        heroBackground: "#312a3d",
        quotes: [
            "我不是第三，我是在研究前两名的弱点。",
            "先让他们高兴一局，下局再收网。",
            "成绩一般，牌桌情报已经拿全。",
            "稳住，真正的剧本从下一局开始。",
        ],
    },
    4: {
        image: comebackArtistImage,
        title: "逆风艺术家",
        accent: "#c77600",
        tint: "#fff8dc",
        heroBackground: "#263b46",
        quotes: [
            "输赢只是数字，气势必须第一。",
            "这局负责给大家提供情绪价值。",
            "牌运暂时离线，嘴硬保持在线。",
            "垫底不是终点，是反击的最佳起跑线。",
        ],
    },
};

function hashText(value) {
    return Array.from(value || "scorehub").reduce((hash, character) => (
        ((hash * 31) + character.codePointAt(0)) >>> 0
    ), 2166136261);
}

export function getBigTwoPersona(rank, seed) {
    const persona = PERSONAS[rank] || PERSONAS[4];
    return {
        ...persona,
        quote: persona.quotes[hashText(`${seed}:${rank}`) % persona.quotes.length],
    };
}
