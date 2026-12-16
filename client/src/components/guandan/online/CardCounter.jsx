import { useMemo, useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { DECK_SIZE, SUITS, cardRank, cardSuit, orderValue, rankLabel } from "../../../utils/guandanCards";

// 两副牌口径记牌器：按当前级牌大小顺序展示外面（非自己手牌、未打出）各点数还剩几张；点击以浮层展开各花色剩余张数，不推动牌桌布局。
export default function CardCounter({
    myCards = [],
    history = [],
    level = 2,
    compact = false,
    expanded: controlledExpanded,
    onToggleExpanded,
}) {
    const [innerExpanded, setInnerExpanded] = useState(false);
    const isControlled = typeof controlledExpanded === "boolean";
    const expanded = isControlled ? controlledExpanded : innerExpanded;
    const toggle = () => {
        if (onToggleExpanded) onToggleExpanded();
        else setInnerExpanded(prev => !prev);
    };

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

    const detailItems = rows.filter(item => item.rank < 16 && item.total > 0);

    return (
        <Box sx={{ position: "relative", mx: 1 }}>
            <Box
                onClick={toggle}
                role="button"
                tabIndex={0}
                onKeyDown={e => {
                    if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggle();
                    }
                }}
                aria-label="剩余牌统计面板"
                aria-expanded={expanded}
                sx={{
                    px: 1,
                    py: compact ? 0.25 : 0.5,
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
                            <Box key={item.rank} sx={{ py: compact ? 0.1 : 0.15, borderRadius: 0.75, bgcolor: isLevel ? "rgba(245,158,11,.28)" : "transparent" }}>
                                <Typography sx={{ fontSize: compact ? 9.5 : 10, fontWeight: 800, color: isJoker ? "#fca5a5" : isLevel ? "#fde68a" : "rgba(255,255,255,.78)", lineHeight: 1.08 }}>
                                    {label}
                                </Typography>
                                <Typography sx={{ fontSize: compact ? 10.5 : 11, fontWeight: 900, color: item.total === 0 ? "rgba(255,255,255,.28)" : "#fff", lineHeight: 1.15 }}>
                                    {item.total}
                                </Typography>
                            </Box>
                        );
                    })}
                </Box>
            </Box>
            {expanded && (
                <Box
                    data-counter-overlay="true"
                    onClick={toggle}
                    sx={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        top: "calc(100% + 4px)",
                        zIndex: 25,
                        px: 1,
                        py: 0.75,
                        borderRadius: 1.5,
                        bgcolor: "rgba(10,32,24,.96)",
                        border: "1px solid rgba(255,255,255,.22)",
                        boxShadow: "0 10px 24px rgba(0,0,0,.5)",
                        maxHeight: compact ? "48dvh" : "52dvh",
                        overflowY: "auto",
                        cursor: "pointer",
                        userSelect: "none",
                    }}
                >
                    <Stack direction="row" flexWrap="wrap" gap={0.6}>
                        {detailItems.map(item => (
                            <Box key={item.rank} sx={{ px: 0.6, py: 0.2, borderRadius: 1, bgcolor: "rgba(255,255,255,.1)" }}>
                                <Typography sx={{ fontSize: 11, color: "#fff", fontWeight: 700 }}>
                                    {rankLabel(item.rank)}: {SUITS.map((s, idx) => `${s}${item.suits[idx]}`).join(" ")}
                                </Typography>
                            </Box>
                        ))}
                    </Stack>
                    <Typography sx={{ mt: 0.5, fontSize: 10.5, color: "#cbd5e1", textAlign: "right" }}>
                        点击面板或桌布空白处收起
                    </Typography>
                </Box>
            )}
        </Box>
    );
}
