import { Box } from "@mui/material";
import { cardRank, cardSuit, isRedCard, rankLabel } from "../../../utils/douDizhuCards";

// ScoreHub 自有牌面：白底圆角、左上角点数 + 花色；王用竖排汉字；癞子描金边。
export default function PlayingCard({ card, size = "md", selected = false, wild = false, dimmed = false, preview = false, onClick, sx, ...rest }) {
    const rank = cardRank(card);
    const joker = rank >= 16;
    const color = isRedCard(card) ? "#d6342c" : "#16202b";
    const dims = {
        xs: { w: 24, h: 34, font: 11, suit: 9 },
        sm: { w: 32, h: 45, font: 13, suit: 11 },
        md: { w: 46, h: 66, font: 17, suit: 14 },
        lg: { w: 54, h: 76, font: 19, suit: 16 },
    }[size];
    return <Box
        {...rest}
        component={onClick ? "button" : "div"}
        type={onClick ? "button" : undefined}
        onClick={onClick}
        aria-label={`${rankLabel(rank)}${cardSuit(card) || ""}${wild ? "（癞子）" : ""}`}
        aria-pressed={onClick ? selected : undefined}
        sx={{
            position: "relative",
            flex: "0 0 auto",
            width: dims.w,
            height: dims.h,
            p: 0,
            m: 0,
            border: wild ? "2px solid #e0a100" : "1px solid #c9d3de",
            borderRadius: size === "xs" ? "4px" : "6px",
            bgcolor: preview ? "#bfe9e3" : wild ? "#fff8dc" : "#fff",
            color,
            boxShadow: selected ? "0 6px 14px rgba(13,148,136,.45)" : "0 1px 3px rgba(16,32,51,.25)",
            transform: selected ? "translateY(-14px)" : "none",
            transition: "transform .12s ease, box-shadow .12s ease",
            opacity: dimmed ? 0.55 : 1,
            cursor: onClick ? "pointer" : "default",
            textAlign: "left",
            fontFamily: "inherit",
            WebkitTapHighlightColor: "transparent",
            outline: selected ? "2px solid #0d9488" : "none",
            ...sx,
        }}
    >
        {joker ? <Box sx={{ position: "absolute", top: 3, left: 3, display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1.05, fontWeight: 900, fontSize: dims.font - 3 }}>
            <span>{rank === 17 ? "大" : "小"}</span><span>王</span>
        </Box> : <Box sx={{ position: "absolute", top: 2, left: 3, display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1 }}>
            <Box component="span" sx={{ fontSize: dims.font, fontWeight: 900, letterSpacing: rank === 10 ? "-1.5px" : 0 }}>{rankLabel(rank)}</Box>
            <Box component="span" sx={{ fontSize: dims.suit, mt: "1px" }}>{cardSuit(card)}</Box>
        </Box>}
        {wild && size !== "xs" && <Box sx={{ position: "absolute", right: 2, bottom: 2, px: "3px", borderRadius: "3px", bgcolor: "#e0a100", color: "#fff", fontSize: 9, fontWeight: 900, lineHeight: "13px" }}>癞</Box>}
    </Box>;
}

export function CardRow({ cards, wildRank, size = "sm", overlap = 0.45, sx }) {
    const step = { xs: 24, sm: 32, md: 46, lg: 54 }[size] * (1 - overlap);
    return <Box sx={{ display: "flex", justifyContent: "center", ...sx }}>
        {cards.map((card, index) => <PlayingCard key={card} card={card} size={size} wild={wildRank !== null && wildRank !== undefined && cardRank(card) === wildRank} sx={{ ml: index === 0 ? 0 : `${step - { xs: 24, sm: 32, md: 46, lg: 54 }[size]}px` }} />)}
    </Box>;
}
