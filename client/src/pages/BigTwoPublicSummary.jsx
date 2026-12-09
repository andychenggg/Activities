import { useEffect, useState } from "react";
import { Alert, Box, CircularProgress, Paper, Stack, Typography } from "@mui/material";
import CasinoOutlinedIcon from "@mui/icons-material/CasinoOutlined";
import EmojiEventsOutlinedIcon from "@mui/icons-material/EmojiEventsOutlined";
import { api } from "../api/api";
import { getBigTwoPersona } from "../utils/bigTwoPersonas";
import { fullViewportHeight } from "../utils/viewport";

const numberText = (value) => new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 }).format(Number(value || 0));

export default function BigTwoPublicSummary({ token }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;
        api.getPublicBigTwoSummary(token)
            .then(({ data: response }) => { if (active) setData(response); })
            .catch((requestError) => { if (active) setError(requestError?.response?.data?.error || "战绩加载失败，请稍后重试。"); });
        return () => { active = false; };
    }, [token]);

    if (error) return <Box sx={{ ...fullViewportHeight("minHeight"), p: 2, display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}><Alert severity="error">{error}</Alert></Box>;
    if (!data) return <Box sx={{ ...fullViewportHeight("minHeight"), display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}><CircularProgress color="secondary" /></Box>;

    const { game, player } = data;
    const highest = player.highest_penalty;
    const persona = getBigTwoPersona(player.rank, `${game.settled_at || token}:${player.player_id}`);
    const metrics = [
        ["胜局", `${player.wins} 把`],
        ["收走 2", `${player.twos_captured} 张`],
        ["被抓 2", `${player.caught_twos} 张`],
        ["平均罚分", numberText(player.average_penalty)],
    ];

    return <Box sx={{ ...fullViewportHeight("minHeight"), bgcolor: "#f6f8fb", py: { xs: 1.5, sm: 3 }, px: 1.25, display: "flex", justifyContent: "center" }}>
        <Paper elevation={0} sx={{ width: "100%", maxWidth: 390, alignSelf: "flex-start", overflow: "hidden", border: "1px solid #dfe7f0", borderRadius: "8px", bgcolor: "#fff" }}>
            <Box sx={{ px: 2.25, py: 1.6, bgcolor: persona.tint, borderBottom: `3px solid ${persona.accent}` }}>
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                    <Stack direction="row" alignItems="center" spacing={0.7} sx={{ color: persona.accent }}><CasinoOutlinedIcon fontSize="small" /><Typography sx={{ fontWeight: 900, fontSize: 12 }}>锄大D战绩</Typography></Stack>
                    <Typography sx={{ color: "#66758a", fontSize: 11 }}>{game.round_count} 把 · {game.status === "settled" ? "已结算" : "进行中"}</Typography>
                </Stack>
                <Typography sx={{ mt: 0.65, fontWeight: 900, fontSize: 18 }} noWrap>{game.name}</Typography>
            </Box>

            <Box sx={{ position: "relative", minHeight: 244, px: 2.25, py: 2.1, overflow: "hidden", bgcolor: persona.heroBackground, color: "#fff" }}>
                <Box
                    component="img"
                    src={persona.image}
                    alt=""
                    aria-hidden="true"
                    sx={{
                        position: "absolute",
                        right: { xs: -18, sm: -10 },
                        top: { xs: 7, sm: 5 },
                        width: { xs: 188, sm: 198 },
                        height: { xs: 230, sm: 240 },
                        objectFit: "contain",
                        objectPosition: "center bottom",
                        filter: "drop-shadow(0 10px 14px rgba(4, 12, 24, 0.3))",
                        pointerEvents: "none",
                    }}
                />
                <Box sx={{ position: "relative", zIndex: 1, width: "61%" }}>
                    <Typography sx={{ color: persona.accent, fontSize: 12, fontWeight: 900 }}>{persona.title}</Typography>
                    <Typography sx={{ mt: 0.35, fontSize: 27, fontWeight: 900 }}>{player.name}</Typography>
                    <Stack direction="row" alignItems="center" spacing={0.5} sx={{ mt: 0.5, color: "#ff8065" }}><EmojiEventsOutlinedIcon fontSize="small" /><Typography sx={{ fontWeight: 900 }}>本局第 {player.rank} 名</Typography></Stack>
                    <Typography sx={{ mt: 1.2, fontSize: 38, lineHeight: 1, fontWeight: 900 }}>{numberText(player.total_penalty)}<Box component="span" sx={{ ml: 0.5, fontSize: 13, color: "#aebbd0" }}>罚分</Box></Typography>
                </Box>
                <Box sx={{ position: "relative", zIndex: 2, mt: 1.55, px: 1.15, py: 0.9, bgcolor: "rgba(12,23,38,0.66)", borderLeft: `3px solid ${persona.accent}` }}>
                    <Typography sx={{ fontSize: 13, lineHeight: 1.55, fontWeight: 700 }}>“{persona.quote}”</Typography>
                </Box>
            </Box>

            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", px: 1, py: 1.45, borderBottom: "1px solid #edf1f5" }}>
                {metrics.map(([label, value], index) => <Box key={label} sx={{ minWidth: 0, textAlign: "center", borderRight: index < metrics.length - 1 ? "1px solid #edf1f5" : 0 }}><Typography sx={{ color: "#66758a", fontSize: 10 }}>{label}</Typography><Typography noWrap sx={{ mt: 0.35, fontWeight: 900, fontSize: 13 }}>{value}</Typography></Box>)}
            </Box>

            <Box sx={{ mx: 1.75, mt: 1.4, px: 1.35, py: 1.15, borderRadius: "6px", bgcolor: "#f7f9fc", display: "grid", gridTemplateColumns: "1fr auto", gap: 1, alignItems: "center" }}>
                <Box><Typography sx={{ color: "#66758a", fontSize: 11 }}>本局最重一击</Typography><Typography sx={{ mt: 0.25, fontWeight: 900 }}>{highest ? `${numberText(highest.penalty)} 分` : "暂无记录"}</Typography></Box>
                {highest && <Typography sx={{ color: "#66758a", fontSize: 11, textAlign: "right" }}>{highest.caught_twos} 张 2 · 余 {highest.remaining_cards} 张{highest.threshold ? ` · ${highest.threshold}+` : ""}</Typography>}
            </Box>
            <Typography sx={{ px: 2, py: 1.25, color: "#8491a3", fontSize: 10, textAlign: "center" }}>战绩链接有效至 {new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "numeric", day: "numeric" }).format(new Date(data.expires_at))}</Typography>
        </Paper>
    </Box>;
}
