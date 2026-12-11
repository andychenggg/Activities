import { useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from "@mui/material";
import { COUNTER_RANKS, cardSuit, isRedCard, rankLabel, unseenByRank } from "../../../utils/bigTwoCards";

// 记牌器：每个点数外面还剩几张；点开看具体还剩哪几种花色。
export default function CardCounter({ myCards, history, compact }) {
    const [open, setOpen] = useState(false);
    const unseen = unseenByRank(myCards, history);
    return <>
        <Box component="button" type="button" onClick={() => setOpen(true)} aria-label="记牌器，点开看花色"
            sx={{ display: "flex", alignItems: "stretch", gap: "2px", width: "100%", px: 0.75, py: compact ? 0.2 : 0.45, border: 0, flex: "0 0 auto", bgcolor: "rgba(0,0,0,.28)", cursor: "pointer", font: "inherit" }}>
            <Box sx={{ display: "flex", flexDirection: compact ? "row" : "column", alignItems: "center", justifyContent: "center", px: 0.4, color: "#fde68a", fontSize: 10.5, fontWeight: 900, lineHeight: 1.1, whiteSpace: "nowrap" }}><span>记</span><span>牌</span></Box>
            {COUNTER_RANKS.map(rank => {
                const value = unseen[rank].length;
                // 横屏只有一行高：点数和张数并排
                return <Box key={rank} sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: compact ? "row" : "column", alignItems: "center", justifyContent: "center", gap: compact ? "3px" : 0, borderRadius: "4px", bgcolor: value ? "rgba(255,255,255,.1)" : "transparent", opacity: value ? 1 : 0.4 }}>
                    <Typography component="span" sx={{ color: rank >= 14 ? "#fca5a5" : "rgba(255,255,255,.85)", fontSize: compact ? 10 : 11, fontWeight: 800, lineHeight: 1.25 }}>{rankLabel(rank)}</Typography>
                    <Typography component="span" sx={{ color: value === 4 ? "#fdba74" : "#fff", fontSize: compact ? 11.5 : 13, fontWeight: 900, lineHeight: 1.15 }}>{value}</Typography>
                </Box>;
            })}
        </Box>
        <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
            <DialogTitle sx={{ fontWeight: 900, pb: 0.5 }}>记牌器</DialogTitle>
            <DialogContent>
                <Typography sx={{ fontSize: 12.5, color: "#66758a", mb: 1.2 }}>外面还剩的牌 = 一副牌 − 你的手牌 − 已经出过的牌。亮着的是还没出现的花色，灰掉的已经出过或在你手里。</Typography>
                <Box sx={{ display: "grid", gridTemplateColumns: "34px repeat(4, 1fr) 40px", rowGap: 0.4, columnGap: 0.5, alignItems: "center" }}>
                    {COUNTER_RANKS.slice().reverse().map(rank => {
                        const left = new Set(unseen[rank]);
                        return <Box key={rank} sx={{ display: "contents" }}>
                            <Typography sx={{ fontWeight: 900, fontSize: 14, color: rank >= 14 ? "#c2410c" : "#102033" }}>{rankLabel(rank)}</Typography>
                            {[3, 2, 1, 0].map(suit => {
                                const card = (rank - 3) * 4 + suit;
                                const out = !left.has(card);
                                return <Box key={suit} sx={{ textAlign: "center", borderRadius: "5px", py: 0.2, fontSize: 15, fontWeight: 900, bgcolor: out ? "transparent" : "#fff7ed", border: out ? "1px dashed #d8dee8" : "1px solid #fed7aa", color: out ? "#c7cfdb" : isRedCard(card) ? "#d6342c" : "#16202b" }}>{cardSuit(card)}</Box>;
                            })}
                            <Typography sx={{ textAlign: "right", fontWeight: 900, fontSize: 13, color: left.size ? "#102033" : "#c7cfdb" }}>{left.size} 张</Typography>
                        </Box>;
                    })}
                </Box>
            </DialogContent>
            <DialogActions><Button onClick={() => setOpen(false)}>知道了</Button></DialogActions>
        </Dialog>
    </>;
}
