import { Box } from "@mui/material";
import { cardLabel, cardRank, cardSuit, isRedCard, rankLabel } from "../../../utils/bigTwoCards";

const DIMS = {
    xs: { w: 24, h: 34, font: 11, suit: 9 },
    sm: { w: 32, h: 45, font: 13, suit: 11 },
    md: { w: 44, h: 63, font: 16, suit: 14 },
    lg: { w: 52, h: 74, font: 19, suit: 16 },
};

// ScoreHub 自有牌面：白底圆角、左上角点数 + 花色，右下角大花色。
// preview：划牌时正在划过的牌，浅色高亮
export default function PlayingCard({ card, size = "md", selected = false, preview = false, dimmed = false, onClick, sx, ...rest }) {
    const rank = cardRank(card);
    const color = isRedCard(card) ? "#d6342c" : "#16202b";
    const dims = DIMS[size];
    return <Box
        component={onClick ? "button" : "div"}
        type={onClick ? "button" : undefined}
        onClick={onClick}
        aria-label={cardLabel(card)}
        aria-pressed={onClick ? selected : undefined}
        {...rest}
        sx={{
            position: "relative",
            flex: "0 0 auto",
            width: dims.w,
            height: dims.h,
            p: 0,
            m: 0,
            border: "1px solid #c9d3de",
            borderRadius: size === "xs" ? "4px" : "6px",
            bgcolor: preview ? "#fde68a" : "#fff",
            color,
            boxShadow: selected ? "0 6px 14px rgba(224,79,54,.45)" : "0 1px 3px rgba(16,32,51,.25)",
            transform: selected ? "translateY(-14px)" : "none",
            transition: "transform .12s ease, box-shadow .12s ease",
            opacity: dimmed ? 0.55 : 1,
            cursor: onClick ? "pointer" : "default",
            textAlign: "left",
            fontFamily: "inherit",
            WebkitTapHighlightColor: "transparent",
            outline: selected ? "2px solid #e04f36" : "none",
            ...sx,
        }}
    >
        <Box sx={{ position: "absolute", top: 2, left: 3, display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1 }}>
            <Box component="span" sx={{ fontSize: dims.font, fontWeight: 900, letterSpacing: rank === 10 ? "-1.5px" : 0 }}>{rankLabel(rank)}</Box>
            <Box component="span" sx={{ fontSize: dims.suit, mt: "1px" }}>{cardSuit(card)}</Box>
        </Box>
        {size !== "xs" && <Box component="span" sx={{ position: "absolute", right: 3, bottom: 1, fontSize: dims.suit + 6, lineHeight: 1, opacity: 0.9 }}>{cardSuit(card)}</Box>}
    </Box>;
}

export function CardRow({ cards, size = "sm", overlap = 0.45, sx }) {
    const width = DIMS[size].w;
    const step = width * (1 - overlap);
    return <Box sx={{ display: "flex", justifyContent: "center", ...sx }}>
        {cards.map((card, index) => <PlayingCard key={card} card={card} size={size} sx={{ ml: index === 0 ? 0 : `${step - width}px` }} />)}
    </Box>;
}
