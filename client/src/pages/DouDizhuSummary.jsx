import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Box, Button, CircularProgress, Container, Paper, Stack, Typography } from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import EmojiEventsOutlinedIcon from "@mui/icons-material/EmojiEventsOutlined";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/api";
import { getBigTwoPersona } from "../utils/bigTwoPersonas";
import { createDouDizhuSummaryImage, downloadDouDizhuSummaryImage } from "../utils/douDizhuExport";
import springImage from "../../../asset/dou-dizhu-spring.png";

const scoreText = (value) => new Intl.NumberFormat("zh-CN").format(Number(value || 0));

export default function DouDizhuSummary() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const [detail, setDetail] = useState(null);
    const [error, setError] = useState("");
    const [downloading, setDownloading] = useState(false);
    const [downloadMessage, setDownloadMessage] = useState("");
    const loadGame = useCallback(async () => {
        try { const { data } = await api.getDouDizhuGame(gameId); setDetail(data); }
        catch (requestError) { setError(requestError?.response?.data?.error || "战况总结加载失败，请稍后重试。"); }
    }, [gameId]);
    useEffect(() => {
        const timer = window.setTimeout(loadGame, 0);
        return () => window.clearTimeout(timer);
    }, [loadGame]);
    const personas = useMemo(() => (detail?.summary || []).map(item => getBigTwoPersona(item.rank, `${detail.game.settled_at || detail.game.id}:${item.player_id}`)), [detail]);
    const downloadImage = async () => {
        if (!detail || downloading) return;
        setDownloading(true);
        setDownloadMessage("");
        try { const blob = await createDouDizhuSummaryImage({ detail, personas, springImage }); downloadDouDizhuSummaryImage(blob, detail.game.name); setDownloadMessage("战绩图已开始下载，可直接发送给同桌玩家。"); }
        catch { setError("战绩图生成失败，请稍后重试。"); }
        finally { setDownloading(false); }
    };
    if (error && !detail) return <Box sx={{ flex: 1, p: 3 }}><Alert severity="error">{error}</Alert></Box>;
    if (!detail) return <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}><CircularProgress /></Box>;
    return <Box sx={{ flex: 1, overflowY: "auto", py: { xs: 2, md: 4 }, bgcolor: "#f6f8fb" }}><Container maxWidth="md"><Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "center" }} spacing={1.5} sx={{ mb: 2.4 }}><Box><Button startIcon={<ArrowBackIcon />} onClick={() => navigate(`/games/dou-dizhu/${gameId}`)} sx={{ mb: 0.5 }}>返回牌局</Button><Typography component="h1" variant="h5" sx={{ fontWeight: 900 }}>战况总结</Typography><Typography sx={{ mt: 0.4, color: "#66758a" }}>{detail.game.name} · {detail.overall.round_count} 把</Typography></Box><Button variant="contained" color="secondary" startIcon={<DownloadOutlinedIcon />} onClick={downloadImage} disabled={downloading}>{downloading ? "正在生成" : "保存战绩图"}</Button></Stack>{error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}
        {downloadMessage && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setDownloadMessage("")}>{downloadMessage}</Alert>}
        <Paper elevation={0} sx={{ position: "relative", overflow: "hidden", p: { xs: 2, sm: 3 }, mb: 2, borderRadius: "10px", color: "#fff", bgcolor: "#173756", backgroundImage: "linear-gradient(125deg, #173756, #0d766f)" }}><Box component="img" src={springImage} alt="竹子蓬勃生长" sx={{ position: "absolute", right: -32, bottom: -72, width: 250, opacity: 0.3 }} /><Box sx={{ position: "relative" }}><Typography sx={{ color: "#a9f0df", fontSize: 12, fontWeight: 900 }}>DOU DIZHU SCOREBOARD</Typography><Typography sx={{ mt: 0.5, fontSize: { xs: 24, sm: 30 }, fontWeight: 900 }}>{detail.game.name}</Typography><Typography sx={{ mt: 1.25, color: "#d1e5e5" }}>{detail.game.score_mode === "zero_sum" ? "三人互补记分" : "胜方只加分"} · 炸弹 {detail.overall.total_bombs} 次 · 额外翻倍 {detail.overall.total_extra_doubles} 次 · 春天 {detail.overall.spring_count} 次 · 反春天 {detail.overall.reverse_spring_count} 次</Typography><Stack direction="row" spacing={2} sx={{ mt: 1.2 }}><Typography sx={{ color: "#ffe6a9", fontWeight: 900 }}>最高结算单价 {scoreText(detail.overall.highest_unit_score)}</Typography><Typography sx={{ color: "#d1e5e5" }}>默认底分 {detail.game.default_base_score}</Typography></Stack></Box></Paper>
        <Stack spacing={1.25}>{detail.summary.map((item, index) => { const persona = personas[index]; return <Paper key={item.player_id} elevation={0} sx={{ display: "grid", gridTemplateColumns: { xs: "86px minmax(0, 1fr)", sm: "128px minmax(0, 1fr) 142px 142px 150px" }, gap: { xs: 1, sm: 1.5 }, alignItems: "center", p: { xs: 1.2, sm: 1.6 }, borderRadius: "8px", border: "1px solid #dfe7f0" }}><Box component="img" src={persona.image} alt="" sx={{ width: { xs: 78, sm: 115 }, height: { xs: 92, sm: 126 }, objectFit: "contain", objectPosition: "center bottom" }} /><Box sx={{ minWidth: 0 }}><Stack direction="row" spacing={0.7} alignItems="center"><Typography sx={{ color: ["#d97706", "#177dff", "#0d9488"][index], fontSize: 13, fontWeight: 900 }}>#{item.rank}</Typography><Typography noWrap sx={{ fontSize: { xs: 18, sm: 20 }, fontWeight: 900 }}>{item.name}</Typography></Stack><Typography sx={{ mt: 0.3, color: "#66758a", fontSize: 12 }}>{persona.title}</Typography><Typography sx={{ mt: 0.75, color: "#66758a", fontSize: 11 }}>地主胜 {item.landlord_wins} · 农民胜 {item.farmer_wins} · 炸弹 {item.bomb_count} · 额外翻倍 {item.extra_double_count} · 春天 {item.spring_wins + item.reverse_spring_wins}</Typography></Box><Box sx={{ display: { xs: "none", sm: "block" }, textAlign: "center" }}><Typography sx={{ color: "#66758a", fontSize: 11 }}>初始积分</Typography><Typography sx={{ mt: 0.3, fontWeight: 900, fontSize: 21 }}>{scoreText(item.initial_score)}</Typography></Box><Box sx={{ display: { xs: "none", sm: "block" }, textAlign: "center" }}><Typography sx={{ color: "#66758a", fontSize: 11 }}>净变动</Typography><Typography sx={{ mt: 0.3, color: item.total_change >= 0 ? "#197444" : "#c13f31", fontWeight: 900, fontSize: 21 }}>{item.total_change > 0 ? "+" : ""}{scoreText(item.total_change)}</Typography></Box><Box sx={{ textAlign: { xs: "right", sm: "center" } }}><Typography sx={{ color: "#66758a", fontSize: 11 }}>当前积分</Typography><Typography sx={{ mt: 0.3, fontWeight: 900, fontSize: { xs: 23, sm: 26 } }}>{scoreText(item.current_score)}</Typography></Box></Paper>; })}</Stack>
        <Paper elevation={0} sx={{ mt: 2, p: 1.5, display: "flex", alignItems: "center", gap: 1, border: "1px solid #dfe7f0", borderRadius: "8px", color: "#66758a" }}><EmojiEventsOutlinedIcon color="secondary" /><Typography sx={{ fontSize: 13 }}>保存的战绩图包含完整积分榜与高光统计，可直接发送给同桌玩家。</Typography></Paper>
    </Container></Box>;
}
