import { Box } from "@mui/material";
import { pokerCardImageUrlById } from "../../utils/texasHoldemOnline";

// 线上牌桌与指南共用的牌面：card 形如 "As"（点数 + 花色 s/h/d/c），T 为 10。
// 牌面图来自 client/public/cards/poker，编号 = (点数-3)*4 + 花色，点数 3..13、A=14、2=15，花色 ♠0 ♥1 ♣2 ♦3。
const RANK_VALUES = { 2: 15, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, T: 10, J: 11, Q: 12, K: 13, A: 14 };
const SUIT_INDEX = { s: 0, h: 1, c: 2, d: 3 };
const SUIT_NAMES = { s: "黑桃", h: "红桃", c: "梅花", d: "方块" };
const RATIO = 1.469;
const CARD_WIDTHS = { xs: 24, sm: 32, md: 42, lg: 58, xl: 70 };

function cardImageId(card) {
    const rank = RANK_VALUES[card?.[0]];
    const suit = SUIT_INDEX[card?.[1]];
    if (rank == null || suit == null) return null;
    return (rank - 3) * 4 + suit;
}

const cardLabel = (card) => `${SUIT_NAMES[card[1]] || ""}${card[0] === "T" ? "10" : card[0]}`;

// 发牌动画：从上方轻轻落下并翻正
const dealIn = {
    animation: "texasDealIn .32s ease-out both",
    "@keyframes texasDealIn": {
        from: { opacity: 0, transform: "translateY(-18px) scale(.82) rotate(-6deg)" },
        to: { opacity: 1, transform: "none" },
    },
};

export default function PlayingCard({ card, size = "md", faceDown = false, dim = false, highlight = false, animate = false, delay = 0, sx }) {
    const width = CARD_WIDTHS[size] || CARD_WIDTHS.md;
    const height = Math.round(width * RATIO);
    const radius = width < 30 ? "3px" : width < 50 ? "5px" : "7px";
    const id = cardImageId(card);
    const base = {
        width, height, borderRadius: radius, flexShrink: 0, boxSizing: "border-box", position: "relative",
        ...(animate ? { ...dealIn, animationDelay: `${delay}ms` } : {}),
        ...sx,
    };
    if (!card && !faceDown) {
        return <Box sx={{ ...base, border: "1.5px dashed rgba(255,255,255,0.32)", bgcolor: "rgba(0,0,0,.08)" }} />;
    }
    if (faceDown || id === null) {
        return <Box aria-label="未亮出的牌" sx={{
            ...base,
            border: `${width < 30 ? 1.5 : 2}px solid #fff`,
            background: "repeating-linear-gradient(45deg, #1e3a8a 0 4px, #2747a8 4px 8px)",
            boxShadow: "0 2px 6px rgba(0,0,0,.3)",
            opacity: dim ? 0.45 : 1,
        }} />;
    }
    return <Box
        component="img"
        src={pokerCardImageUrlById(id)}
        alt={cardLabel(card)}
        aria-label={cardLabel(card)}
        draggable={false}
        decoding="sync"
        sx={{
            ...base,
            display: "block",
            objectFit: "contain",
            bgcolor: "#fff",
            boxShadow: highlight ? "0 0 0 2px #fbbf24, 0 4px 12px rgba(251,191,36,.55)" : "0 2px 6px rgba(15,23,42,0.28)",
            transform: highlight && !animate ? "translateY(-3px)" : undefined,
            transition: "transform .2s ease, box-shadow .2s ease, opacity .2s ease",
            opacity: dim ? 0.45 : 1,
            userSelect: "none",
        }}
    />;
}
