import { useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from "@mui/material";
import { COUNTER_RANKS, cardSuit, isRedCard, rankLabel, unseenByRank } from "../../../utils/bigTwoCards";

// 记牌器：每个点数外面还剩几张；点开看具体还剩哪几种花色。
// scale：牌桌放大系数（手机 1，大屏最多 1.8）
export default function CardCounter({ myCards, history, scale = 1 }) {
    const px = value => Math.round(value * scale * 10) / 10;
    const [open, setOpen] = useState(false);
    const unseen = unseenByRank(myCards, history);
    return <>
        {/* 每格固定宽度，整条 fit-content 居中，不随页面变宽拉长；窄屏放不下时整体缩到可用宽度 */}
        <Box component="button" type="button" onClick={() => setOpen(true)} aria-label="记牌器，点开看花色"
            sx={{ display: "flex", alignItems: "stretch", gap: "1px", width: "fit-content", maxWidth: "100%", px: 0.5, py: 0.25, border: 0, borderRadius: "7px", flex: "0 0 auto", bgcolor: "rgba(0,0,0,.3)", cursor: "pointer", font: "inherit" }}>
            <Box sx={{ display: "grid", placeItems: "center", width: "1.1em", color: "#fde68a", fontSize: px(9.5), fontWeight: 900, lineHeight: 1.1, textAlign: "center" }}>记牌</Box>
            {COUNTER_RANKS.map(rank => {
                const value = unseen[rank].length;
                return <Box key={rank} sx={{ flex: `0 1 ${px(18)}px`, width: px(18), minWidth: 0, textAlign: "center", borderRadius: "3px", bgcolor: value ? "rgba(255,255,255,.1)" : "transparent", opacity: value ? 1 : 0.4 }}>
                    <Typography component="div" sx={{ color: rank >= 14 ? "#fca5a5" : "rgba(255,255,255,.85)", fontSize: px(9.5), fontWeight: 800, lineHeight: 1.15, letterSpacing: rank === 10 ? "-0.5px" : 0 }}>{rankLabel(rank)}</Typography>
                    <Typography component="div" sx={{ color: value === 4 ? "#fdba74" : "#fff", fontSize: px(11.5), fontWeight: 900, lineHeight: 1.1 }}>{value}</Typography>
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
