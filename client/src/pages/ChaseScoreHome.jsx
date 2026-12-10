import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    InputAdornment,
    Paper,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import PoolOutlinedIcon from "@mui/icons-material/PoolOutlined";
import QueryStatsOutlinedIcon from "@mui/icons-material/QueryStatsOutlined";
import SearchIcon from "@mui/icons-material/Search";
import { useNavigate } from "react-router-dom";
import fourBallRack from "../../../asset/billiards-rack-four-ball.png";
import sixBallRack from "../../../asset/billiards-rack-six-ball.png";
import sevenBallRack from "../../../asset/billiards-rack-seven-ball.png";
import nineBallRack from "../../../asset/billiards-rack-nine-ball.png";
import ChaseScoreFormFields from "../components/ChaseScoreFormFields";
import { api } from "../api/api";
import { chaseScorePayload, createDefaultChaseScoreForm } from "../utils/chaseScoreForm";
import SiteFooter from "../components/SiteFooter";
import ChaseScoreGuide from "../components/billiards/ChaseScoreGuide";
import { readGuidePref, writeGuidePref } from "../utils/guidePref";

const GUIDE_COLLAPSED_KEY = "scorehub.chaseScore.guideCollapsed";

const numberFormat = new Intl.NumberFormat("zh-CN");
const dateText = (value) => value ? new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", day: "numeric" }).format(new Date(value)) : "刚刚";
const RACK_OPTIONS = [
    { label: "4 球", image: fourBallRack },
    { label: "6 球", image: sixBallRack },
    { label: "7 球", image: sevenBallRack },
    { label: "9 球", image: nineBallRack },
];

export default function ChaseScoreHome() {
    const navigate = useNavigate();
    const [games, setGames] = useState([]);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState("");
    const [error, setError] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const [form, setForm] = useState(createDefaultChaseScoreForm);
    const [creating, setCreating] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [guidePref, setGuidePref] = useState(() => readGuidePref(GUIDE_COLLAPSED_KEY));

    const loadGames = useCallback(async (search = "") => {
        try {
            setError("");
            const { data } = await api.getChaseScoreGames(search.trim());
            setGames(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "追分球局列表加载失败，请稍后重试。");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = window.setTimeout(() => loadGames(query), query ? 220 : 0);
        return () => window.clearTimeout(timer);
    }, [query, loadGames]);

    const stats = useMemo(() => ({
        games: games.length,
        players: games.reduce((total, game) => total + Number(game.player_count || 0), 0),
        events: games.reduce((total, game) => total + Number(game.event_count || 0), 0),
    }), [games]);

    const updateForm = (key, value) => setForm(current => ({ ...current, [key]: value }));

    const createGame = async () => {
        if (creating) return;
        setCreating(true);
        setError("");
        try {
            const { data } = await api.createChaseScoreGame(chaseScorePayload(form));
            navigate(`/games/billiards/chase-score/${data.id}`);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "创建追分球局失败，请检查设置。");
        } finally {
            setCreating(false);
        }
    };

    const deleteGame = async () => {
        if (!deleteTarget || deleting) return;
        setDeleting(true);
        try {
            await api.deleteChaseScoreGame(deleteTarget.id);
            setDeleteTarget(null);
            await loadGames(query);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "删除球局失败，请稍后重试。");
        } finally {
            setDeleting(false);
        }
    };

    const guideOpen = guidePref ?? (!loading && !error && games.length === 0 && !query);
    const toggleGuide = () => {
        const next = !guideOpen;
        setGuidePref(next);
        writeGuidePref(GUIDE_COLLAPSED_KEY, next);
    };
    const openCreate = () => { setForm(createDefaultChaseScoreForm()); setCreateOpen(true); };

    return (
        <Box sx={{ flex: 1, overflowY: "auto", py: { xs: 3, md: 5 }, bgcolor: "#f6f7fc", backgroundImage: "linear-gradient(180deg, #e9edff 0, #f6f7fc 370px)" }}>
            <Container maxWidth="lg">
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "flex-end" }} spacing={2} sx={{ mb: 3 }}>
                    <Box>
                        <Button size="small" startIcon={<ArrowBackIcon />} onClick={() => navigate("/games/billiards")} sx={{ minWidth: 0, px: 0, color: "#3155a6", fontWeight: 800 }}>
                            返回桌球记分
                        </Button>
                        <Stack direction="row" spacing={0.8} alignItems="center" sx={{ mt: 0.8, color: "#3155a6" }}><QueryStatsOutlinedIcon fontSize="small" /><Typography sx={{ fontSize: 13, fontWeight: 900, letterSpacing: 0.8 }}>CHASE SCORE</Typography></Stack>
                        <Typography component="h1" variant="h4" sx={{ mt: 0.6, color: "#1f2b43", fontWeight: 900 }}>追分记分</Typography>
                        <Typography sx={{ mt: 1, color: "#65738b" }}>适用于 4、6、7、9 球等线下追分局，支持个人增减、互补结算与临场翻倍。</Typography>
                    </Box>
                    <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate} sx={{ bgcolor: "#3155a6", "&:hover": { bgcolor: "#26478f" } }}>
                        创建追分球局
                    </Button>
                </Stack>

                <ChaseScoreGuide open={guideOpen} onToggle={toggleGuide} onCreate={openCreate} />

                {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}

                <Paper elevation={0} sx={{ mb: 2.5, overflow: "hidden", border: "1px solid #d8e0f0", borderTop: "3px solid #3155a6", borderRadius: "12px" }}>
                    <Box sx={{ px: { xs: 1.5, sm: 2 }, pt: 1.5, pb: 1.25, bgcolor: "#fbfcff", borderBottom: "1px solid #e6ebf5" }}>
                        <Stack direction="row" alignItems="baseline" justifyContent="space-between" spacing={1}>
                            <Typography sx={{ color: "#1f2b43", fontSize: 13, fontWeight: 900 }}>常见开球阵型</Typography>
                            <Typography sx={{ color: "#7b879b", fontSize: 11 }}>4 / 6 / 7 / 9 球</Typography>
                        </Stack>
                        <Box sx={{ mt: 1.05, display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: { xs: 0.7, sm: 1.2 } }}>
                            {RACK_OPTIONS.map((rack) => (
                                <Box key={rack.label} sx={{ minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: { xs: 0.35, sm: 0.8 }, px: { xs: 0.45, sm: 0.9 }, py: 0.45, borderRadius: "9px", bgcolor: "#f2f5fc" }}>
                                    <Box component="img" src={rack.image} alt={`${rack.label}开球阵型`} loading="lazy" decoding="async" sx={{ width: { xs: 31, sm: 42 }, height: { xs: 31, sm: 42 }, objectFit: "contain", flexShrink: 0 }} />
                                    <Typography noWrap sx={{ color: "#53627a", fontSize: { xs: 10, sm: 12 }, fontWeight: 800 }}>{rack.label}</Typography>
                                </Box>
                            ))}
                        </Box>
                    </Box>
                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                        {[
                            ["球局", stats.games, <PoolOutlinedIcon />, "#3155a6"],
                            ["参与人次", stats.players, <QueryStatsOutlinedIcon />, "#7b5aa6"],
                            ["记分记录", stats.events, <QueryStatsOutlinedIcon />, "#16766c"],
                        ].map(([label, value, icon, color], index) => <Box key={label} sx={{ py: 1.35, px: 0.6, textAlign: "center", borderRight: index < 2 ? "1px solid #e6ebf5" : 0, color }}><Box sx={{ height: 21, "& svg": { fontSize: { xs: 18, sm: 21 } } }}>{icon}</Box><Typography sx={{ fontSize: { xs: 18, sm: 21 }, lineHeight: 1.2, color: "#1f2b43", fontWeight: 900 }}>{value}</Typography><Typography noWrap sx={{ color: "#7b879b", fontSize: { xs: 10, sm: 11 } }}>{label}</Typography></Box>)}
                    </Box>
                    <Box sx={{ px: 1.5, py: 1.25, bgcolor: "#fcfcff", borderTop: "1px solid #e6ebf5" }}><TextField fullWidth size="small" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索球局或玩家" slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }} /></Box>
                </Paper>

                {loading ? <Box sx={{ py: 10, display: "grid", placeItems: "center" }}><CircularProgress /></Box> : games.length === 0 ? (
                    <Paper elevation={0} sx={{ px: 3, py: 8, textAlign: "center", border: "1px dashed #abb8d4", borderRadius: "12px" }}><QueryStatsOutlinedIcon sx={{ fontSize: 44, color: "#3155a6" }} /><Typography sx={{ mt: 1.5, color: "#1f2b43", fontWeight: 900 }}>还没有追分球局</Typography><Typography sx={{ mt: 0.6, color: "#65738b" }}>点「创建追分球局」，选人数、填名字就能开始；不会用就展开上面的指南。</Typography></Paper>
                ) : (
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>
                        {games.map((game) => <Paper key={game.id} elevation={0} sx={{ position: "relative", overflow: "hidden", border: "1px solid #d8e0f0", borderLeft: "4px solid #3155a6", borderRadius: "12px", bgcolor: "#fff", "&:hover": { borderColor: "#3155a6", boxShadow: "0 12px 26px rgba(49,85,166,.13)" } }}>
                            <Button color="inherit" onClick={() => navigate(`/games/billiards/chase-score/${game.id}`)} sx={{ width: "100%", minWidth: 0, p: 2.25, pr: 6, justifyContent: "flex-start", textAlign: "left", borderRadius: 0 }}>
                                <Box sx={{ width: "100%", minWidth: 0 }}>
                                    <Stack direction="row" justifyContent="space-between" spacing={1}><Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ color: "#1f2b43", fontSize: 18, fontWeight: 900 }}>{game.name}</Typography><Typography sx={{ mt: 0.3, color: "#78859a", fontSize: 12 }}>{dateText(game.updated_at)} 更新</Typography></Box><Chip size="small" label={game.score_mode === "zero_sum" ? "增减互补" : "个人增减"} sx={{ color: game.score_mode === "zero_sum" ? "#6e4b9f" : "#1a756c", bgcolor: game.score_mode === "zero_sum" ? "#f3edff" : "#eaf8f5", fontWeight: 800 }} /></Stack>
                                    <Box sx={{ mt: 1.5, display: "grid", gridTemplateColumns: `repeat(${game.players.length}, minmax(0, 1fr))`, gap: 0.8 }}>{game.players.map(player => <Box key={player.id} sx={{ minWidth: 0, textAlign: player.player_index === game.players.length - 1 ? "right" : "left" }}><Typography noWrap sx={{ color: "#56657a", fontSize: 12 }}>{player.name}</Typography><Typography sx={{ color: "#1f2b43", fontSize: { xs: 24, sm: 30 }, lineHeight: 1.1, fontVariantNumeric: "tabular-nums", fontWeight: 900 }}>{numberFormat.format(Number(player.score))}</Typography></Box>)}</Box>
                                    <Stack direction="row" spacing={0.7} sx={{ mt: 1.5 }}><Chip size="small" label={`${game.player_count} 人`} sx={{ bgcolor: "#f3f5fb" }} /><Chip size="small" label={`${game.event_count} 次记录`} sx={{ bgcolor: "#f3f5fb" }} />{Number(game.multiplier_enabled) ? <Chip size="small" label="可翻倍" sx={{ bgcolor: "#fff6df", color: "#8a6313" }} /> : null}</Stack>
                                </Box>
                            </Button>
                            <Tooltip title="删除球局"><IconButton aria-label={`删除球局 ${game.name}`} size="small" color="error" onClick={() => setDeleteTarget(game)} sx={{ position: "absolute", right: 10, bottom: 10 }}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
                        </Paper>)}
                    </Box>
                )}
                <SiteFooter sx={{ mt: 4 }} />
            </Container>

            <Dialog open={createOpen} onClose={() => !creating && setCreateOpen(false)} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "12px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>创建追分球局</DialogTitle>
                <DialogContent dividers><ChaseScoreFormFields form={form} onChange={updateForm} autoFocusName collapsible /></DialogContent>
                <DialogActions sx={{ p: 2 }}><Button onClick={() => setCreateOpen(false)} disabled={creating}>取消</Button><Button variant="contained" onClick={createGame} disabled={creating} sx={{ bgcolor: "#3155a6", "&:hover": { bgcolor: "#26478f" } }}>{creating ? "正在创建" : "创建并开始记分"}</Button></DialogActions>
            </Dialog>
            <Dialog open={Boolean(deleteTarget)} onClose={() => !deleting && setDeleteTarget(null)} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "12px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>删除追分球局？</DialogTitle>
                <DialogContent><Typography color="text.secondary">将永久删除“{deleteTarget?.name || "这局球"}”及所有记分账本，且无法恢复。</Typography></DialogContent>
                <DialogActions sx={{ p: 2 }}><Button onClick={() => setDeleteTarget(null)} disabled={deleting}>取消</Button><Button variant="contained" color="error" onClick={deleteGame} disabled={deleting}>{deleting ? "正在删除" : "确认删除"}</Button></DialogActions>
            </Dialog>
        </Box>
    );
}
