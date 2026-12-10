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
import EmojiEventsOutlinedIcon from "@mui/icons-material/EmojiEventsOutlined";
import PoolOutlinedIcon from "@mui/icons-material/PoolOutlined";
import SearchIcon from "@mui/icons-material/Search";
import { useNavigate } from "react-router-dom";
import eightBallRack from "../../../asset/billiards-rack-eight-ball.png";
import ChineseEightBallFormFields from "../components/ChineseEightBallFormFields";
import { api } from "../api/api";
import { createDefaultChineseEightBallForm, validateChineseEightBallForm } from "../utils/chineseEightBallForm";
import SiteFooter from "../components/SiteFooter";
import EightBallGuide from "../components/billiards/EightBallGuide";
import { readGuidePref, writeGuidePref } from "../utils/guidePref";

const GUIDE_COLLAPSED_KEY = "scorehub.chineseEightBall.guideCollapsed";

const dateText = (value) => value ? new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", day: "numeric" }).format(new Date(value)) : "刚刚";
const raceLabel = (target) => `抢 ${target} 分（${Number(target) * 2 - 1}）`;

export default function ChineseEightBallHome() {
    const navigate = useNavigate();
    const [games, setGames] = useState([]);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState("");
    const [error, setError] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const [form, setForm] = useState(createDefaultChineseEightBallForm);
    const [createErrors, setCreateErrors] = useState({});
    const [createError, setCreateError] = useState("");
    const [creating, setCreating] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [guidePref, setGuidePref] = useState(() => readGuidePref(GUIDE_COLLAPSED_KEY));

    const loadGames = useCallback(async (search = "") => {
        try {
            setError("");
            const { data } = await api.getChineseEightBallGames(search.trim());
            setGames(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "中式八球牌局列表加载失败，请稍后重试。");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = window.setTimeout(() => loadGames(query), query ? 220 : 0);
        return () => window.clearTimeout(timer);
    }, [query, loadGames]);

    const stats = useMemo(() => ({
        total: games.length,
        active: games.filter(game => game.status === "active").length,
        completed: games.filter(game => game.status === "completed").length,
        events: games.reduce((total, game) => total + Number(game.event_count || 0), 0),
    }), [games]);

    const updateForm = (key, value) => {
        setForm(current => ({ ...current, [key]: value }));
        setCreateErrors(current => {
            const next = { ...current };
            delete next[key];
            if (key === "endMode") delete next.raceTarget;
            return next;
        });
        setCreateError("");
    };

    const createGame = async () => {
        if (creating) return;
        const validationErrors = validateChineseEightBallForm(form);
        if (Object.keys(validationErrors).length > 0) {
            setCreateErrors(validationErrors);
            setCreateError("请先修正标红的输入项。");
            return;
        }
        setCreating(true);
        setCreateErrors({});
        setCreateError("");
        try {
            const { data } = await api.createChineseEightBallGame({
                ...form,
                normalScore: Number(form.normalScore),
                breakAndRunScore: Number(form.breakAndRunScore),
                comeFromBehindScore: Number(form.comeFromBehindScore),
                raceTarget: form.endMode === "race_to_score" ? Number(form.raceTarget) : null,
            });
            navigate(`/games/billiards/chinese-eight-ball/${data.id}`);
        } catch (requestError) {
            setCreateError(requestError?.response?.data?.error || "创建球局失败，请检查设置。");
        } finally {
            setCreating(false);
        }
    };

    const deleteGame = async () => {
        if (!deleteTarget || deleting) return;
        setDeleting(true);
        try {
            await api.deleteChineseEightBallGame(deleteTarget.id);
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
    const openCreate = () => { setForm(createDefaultChineseEightBallForm()); setCreateErrors({}); setCreateError(""); setCreateOpen(true); };

    return (
        <Box sx={{ flex: 1, overflowY: "auto", py: { xs: 3, md: 5 }, bgcolor: "#f5f8f6", backgroundImage: "linear-gradient(180deg, #dff2e9 0, #f5f8f6 360px)" }}>
            <Container maxWidth="lg">
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "center" }} spacing={2} sx={{ mb: 3 }}>
                    <Box>
                        <Button size="small" startIcon={<ArrowBackIcon />} onClick={() => navigate("/games/billiards")} sx={{ minWidth: 0, px: 0, color: "#087463", fontWeight: 800 }}>
                            返回桌球记分
                        </Button>
                        <Stack direction="row" spacing={0.8} alignItems="center" sx={{ mt: 0.8, color: "#087463" }}><PoolOutlinedIcon fontSize="small" /><Typography sx={{ fontSize: 13, fontWeight: 900, letterSpacing: 0.8 }}>CHINESE EIGHT-BALL</Typography></Stack>
                        <Typography component="h1" variant="h4" sx={{ mt: 0.6, color: "#102c25", fontWeight: 900 }}>中式八球记分</Typography>
                        <Typography sx={{ mt: 1, color: "#667a72" }}>记录普胜、炸清和接清，随时切换到手机友好的全屏记分板。</Typography>
                    </Box>
                    <Stack direction="row" alignItems="center" spacing={1.6} justifyContent="space-between">
                        <Box sx={{ display: { xs: "none", sm: "grid" }, placeItems: "center", width: 112, height: 92, borderRadius: "14px", bgcolor: "rgba(255,255,255,.72)", border: "1px solid #cfe1da" }}>
                            <Box component="img" src={eightBallRack} alt="中式八球开球阵型" loading="lazy" decoding="async" sx={{ width: 104, height: 104, objectFit: "contain" }} />
                        </Box>
                        <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate} sx={{ bgcolor: "#087463", "&:hover": { bgcolor: "#075e51" } }}>
                            创建新局
                        </Button>
                    </Stack>
                </Stack>

                <EightBallGuide open={guideOpen} onToggle={toggleGuide} onCreate={openCreate} />

                {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}

                <Paper elevation={0} sx={{ mb: 2.5, overflow: "hidden", border: "1px solid #cfe1da", borderTop: "3px solid #087463", borderRadius: "10px" }}>
                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
                        {[
                            ["全部球局", stats.total, <PoolOutlinedIcon />, "#087463"],
                            ["进行中", stats.active, <EmojiEventsOutlinedIcon />, "#b46820"],
                            ["已完成", stats.completed, <EmojiEventsOutlinedIcon />, "#197444"],
                            ["得分记录", stats.events, <PoolOutlinedIcon />, "#477365"],
                        ].map(([label, value, icon, color], index) => (
                            <Box key={label} sx={{ py: 1.3, px: 0.6, textAlign: "center", borderRight: index < 3 ? "1px solid #e8f0ed" : 0, color }}>
                                <Box sx={{ height: 21, "& svg": { fontSize: { xs: 18, sm: 21 } } }}>{icon}</Box>
                                <Typography sx={{ fontSize: { xs: 17, sm: 20 }, lineHeight: 1.2, color: "#102c25", fontWeight: 900 }}>{value}</Typography>
                                <Typography noWrap sx={{ color: "#7a8e86", fontSize: { xs: 9, sm: 11 } }}>{label}</Typography>
                            </Box>
                        ))}
                    </Box>
                    <Box sx={{ px: 1.5, py: 1.25, bgcolor: "#fbfdfc", borderTop: "1px solid #e8f0ed" }}>
                        <TextField fullWidth size="small" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索球局或玩家" slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }} />
                    </Box>
                </Paper>

                {loading ? <Box sx={{ py: 10, display: "grid", placeItems: "center" }}><CircularProgress /></Box> : games.length === 0 ? (
                    <Paper elevation={0} sx={{ px: 3, py: 8, textAlign: "center", border: "1px dashed #adcbbf", borderRadius: "10px" }}>
                        <PoolOutlinedIcon sx={{ fontSize: 44, color: "#087463" }} />
                        <Typography sx={{ mt: 1.5, color: "#102c25", fontWeight: 900 }}>还没有中式八球球局</Typography>
                        <Typography sx={{ mt: 0.6, color: "#667a72" }}>点「创建新局」，填上双方名字就能开始；不会用就展开上面的指南。</Typography>
                    </Paper>
                ) : (
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>
                        {games.map((game) => (
                            <Paper key={game.id} elevation={0} sx={{ position: "relative", overflow: "hidden", border: "1px solid #d8e6e0", borderLeft: `4px solid ${game.status === "completed" ? "#197444" : "#087463"}`, borderRadius: "10px", bgcolor: "#fff", "&:hover": { borderColor: "#087463", boxShadow: "0 12px 26px rgba(6,77,65,.12)" } }}>
                                <Button color="inherit" onClick={() => navigate(`/games/billiards/chinese-eight-ball/${game.id}`)} sx={{ width: "100%", minWidth: 0, p: 2.25, pr: 6, justifyContent: "flex-start", textAlign: "left", borderRadius: 0 }}>
                                    <Box sx={{ width: "100%", minWidth: 0 }}>
                                        <Stack direction="row" justifyContent="space-between" spacing={1}><Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ color: "#102c25", fontSize: 18, fontWeight: 900 }}>{game.name}</Typography><Typography sx={{ mt: 0.3, color: "#758980", fontSize: 12 }}>{dateText(game.updated_at)} 更新</Typography></Box><Chip size="small" label={game.status === "completed" ? "已完成" : "进行中"} color={game.status === "completed" ? "success" : "primary"} /></Stack>
                                        <Box sx={{ mt: 1.5, display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 0.8 }}><Box><Typography noWrap sx={{ color: "#476258", fontSize: 12 }}>{game.player_one_name}</Typography><Typography sx={{ color: "#102c25", fontSize: 30, lineHeight: 1.1, fontWeight: 900 }}>{game.player_one_score}</Typography></Box><Typography sx={{ color: "#9baba4", fontWeight: 900 }}>:</Typography><Box sx={{ textAlign: "right" }}><Typography noWrap sx={{ color: "#476258", fontSize: 12 }}>{game.player_two_name}</Typography><Typography sx={{ color: "#102c25", fontSize: 30, lineHeight: 1.1, fontWeight: 900 }}>{game.player_two_score}</Typography></Box></Box>
                                        <Stack direction="row" spacing={0.7} sx={{ mt: 1.5 }}><Chip size="small" label={`${game.event_count} 次得分`} sx={{ bgcolor: "#f0f6f3" }} />{game.end_mode === "race_to_score" && <Chip size="small" label={raceLabel(game.race_target)} sx={{ bgcolor: "#fff4dd", color: "#875611" }} />}</Stack>
                                    </Box>
                                </Button>
                                <Tooltip title="删除球局"><IconButton aria-label={`删除球局 ${game.name}`} size="small" color="error" onClick={() => setDeleteTarget(game)} sx={{ position: "absolute", right: 10, bottom: 10 }}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
                            </Paper>
                        ))}
                    </Box>
                )}
                <SiteFooter sx={{ mt: 4 }} />
            </Container>

            <Dialog open={createOpen} onClose={() => !creating && setCreateOpen(false)} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "12px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>创建中式八球球局</DialogTitle>
                <DialogContent dividers>{createError && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setCreateError("")}>{createError}</Alert>}<ChineseEightBallFormFields form={form} onChange={updateForm} errors={createErrors} autoFocusName collapsible /></DialogContent>
                <DialogActions sx={{ p: 2 }}><Button onClick={() => setCreateOpen(false)} disabled={creating}>取消</Button><Button variant="contained" onClick={createGame} disabled={creating} sx={{ bgcolor: "#087463", "&:hover": { bgcolor: "#075e51" } }}>{creating ? "正在创建" : "创建并开始记分"}</Button></DialogActions>
            </Dialog>
            <Dialog open={Boolean(deleteTarget)} onClose={() => !deleting && setDeleteTarget(null)} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "12px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>删除球局？</DialogTitle>
                <DialogContent><Typography color="text.secondary">将永久删除“{deleteTarget?.name || "这局球"}”及所有得分记录，且无法恢复。</Typography></DialogContent>
                <DialogActions sx={{ p: 2 }}><Button onClick={() => setDeleteTarget(null)} disabled={deleting}>取消</Button><Button variant="contained" color="error" onClick={deleteGame} disabled={deleting}>{deleting ? "正在删除" : "确认删除"}</Button></DialogActions>
            </Dialog>
        </Box>
    );
}
