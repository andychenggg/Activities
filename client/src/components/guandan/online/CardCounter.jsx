import { useMemo, useState } from "react";
import { Box, Collapse, Stack, Typography } from "@mui/material";
import { DECK_SIZE, SUITS, cardRank, cardSuit, orderValue, rankLabel } from "../../../utils/guandanCards";

// 两副牌口径记牌器：按当前级牌大小顺序展示外面（非自己手牌、未打出）各点数还剩几张；点击展开各花色剩余张数。
export default function CardCounter({ myCards = [], history = [], level = 2 }) {
    const [expanded, setExpanded] = useState(false);

    const rows = useMemo(() => {
        const seen = new Set(myCards);
        history.forEach(item => (item.cards || []).forEach(card => seen.add(card)));

        const rankStats = new Map();
        const ensure = (rank) => {
            if (!rankStats.has(rank)) rankStats.set(rank, { rank, total: 0, suits: [0, 0, 0, 0] });
            return rankStats.get(rank);
        };
        [17, 16, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2].forEach(ensure);

        for (let id = 0; id < DECK_SIZE; id += 1) {
            if (seen.has(id)) continue;
            const rank = cardRank(id);
            const stat = ensure(rank);
            stat.total += 1;
            const suit = cardSuit(id);
            if (suit !== null) stat.suits[suit] += 1;
        }

        return [...rankStats.values()].sort((a, b) => orderValue(b.rank, level) - orderValue(a.rank, level));
    }, [myCards, history, level]);

    return (
        <Box
            onClick={() => setExpanded(prev => !prev)}
            role="button"
            tabIndex={0}
            onKeyDown={e => { if (e.key === "Enter" || e.key === " ") setExpanded(prev => !prev); }}
            aria-label="记牌器"
            sx={{
                mx: 1,
                px: 1,
                py: 0.5,
                borderRadius: 1.5,
                bgcolor: "rgba(0,0,0,.32)",
                border: "1px solid rgba(255,255,255,.14)",
                cursor: "pointer",
                userSelect: "none",
            }}
        >
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(15, minmax(0, 1fr))", gap: 0.25, textAlign: "center" }}>
                {rows.map(item => {
                    const isLevel = item.rank === level;
                    const isJoker = item.rank >= 16;
                    const label = item.rank === 17 ? "大" : item.rank === 16 ? "小" : rankLabel(item.rank);
                    return (
                        <Box key={item.rank} sx={{ py: 0.15, borderRadius: 0.75, bgcolor: isLevel ? "rgba(245,158,11,.28)" : "transparent" }}>
                            <Typography sx={{ fontSize: 10, fontWeight: 800, color: isJoker ? "#fca5a5" : isLevel ? "#fde68a" : "rgba(255,255,255,.78)", lineHeight: 1.1 }}>
                                {label}
                            </Typography>
                            <Typography sx={{ fontSize: 11, fontWeight: 900, color: item.total === 0 ? "rgba(255,255,255,.28)" : "#fff", lineHeight: 1.2 }}>
                                {item.total}
                            </Typography>
                        </Box>
                    );
                })}
            </Box>
            <Collapse in={expanded}>
                <Stack direction="row" flexWrap="wrap" gap={0.75} sx={{ mt: 0.75, pt: 0.75, borderTop: "1px dashed rgba(255,255,255,.16)" }}>
                    {rows.filter(item => item.rank < 16 && item.total > 0).map(item => (
                        <Box key={item.rank} sx={{ px: 0.65, py: 0.2, borderRadius: 1, bgcolor: "rgba(255,255,255,.08)" }}>
                            <Typography sx={{ fontSize: 11, color: "#fff", fontWeight: 700 }}>
                                {rankLabel(item.rank)}: {SUITS.map((s, idx) => `${s}${item.suits[idx]}`).join(" ")}
                            </Typography>
                        </Box>
                    ))}
                </Stack>
            </Collapse>
        </Box>
    );
}
