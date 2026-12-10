import { Box, Typography } from "@mui/material";

// 线上牌桌与指南共用的牌面：card 形如 "As"（点数 + 花色 s/h/d/c），T 显示为 10
const SUITS = { s: { symbol: "♠", color: "#1f2937" }, h: { symbol: "♥", color: "#d02f2f" }, d: { symbol: "♦", color: "#d02f2f" }, c: { symbol: "♣", color: "#1f2937" } };
const rankText = (rank) => (rank === "T" ? "10" : rank);

export default function PlayingCard({ card, size = "md", faceDown = false, dim = false, highlight = false }) {
    const dims = { sm: { w: 30, h: 42, f: 13 }, md: { w: 40, h: 56, f: 17 }, lg: { w: 58, h: 80, f: 24 } }[size];
    const base = { width: dims.w, height: dims.h, borderRadius: "6px", flexShrink: 0, boxSizing: "border-box" };
    if (!card && !faceDown) {
        return <Box sx={{ ...base, border: "1.5px dashed rgba(255,255,255,0.35)" }} />;
    }
    if (faceDown) {
        return <Box aria-label="未亮出的牌" sx={{ ...base, border: "2px solid #fff", background: "repeating-linear-gradient(45deg, #2563eb 0 5px, #1d4ed8 5px 10px)", opacity: dim ? 0.45 : 1 }} />;
    }
    const suit = SUITS[card[1]];
    return (
        <Box aria-label={card} sx={{ ...base, bgcolor: "#fff", border: highlight ? "2px solid #f59e0b" : "1px solid #d5dde8", boxShadow: "0 2px 6px rgba(15,23,42,0.18)", color: suit.color, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: 1, opacity: dim ? 0.5 : 1 }}>
            <Typography component="span" sx={{ fontSize: dims.f, fontWeight: 900, lineHeight: 1, color: "inherit" }}>{rankText(card[0])}</Typography>
            <Typography component="span" sx={{ fontSize: dims.f * 0.9, lineHeight: 1, color: "inherit" }}>{suit.symbol}</Typography>
        </Box>
    );
}
