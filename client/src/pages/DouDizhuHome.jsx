import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Alert, Box, Button, Chip, CircularProgress, Container, Dialog, DialogActions, DialogContent,
    DialogTitle, FormControlLabel, IconButton, InputAdornment, MenuItem, Paper, Stack, Switch,
    TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CasinoOutlinedIcon from "@mui/icons-material/CasinoOutlined";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import SearchIcon from "@mui/icons-material/Search";
import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import LocalFireDepartmentOutlinedIcon from "@mui/icons-material/LocalFireDepartmentOutlined";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import landlordImage from "../../../asset/dou-dizhu-landlord.png";
import farmerImage from "../../../asset/dou-dizhu-farmer.png";

const dateText = (value) => new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", day: "numeric" }).format(new Date(value));
const defaultForm = () => ({
    playerNames: ["玩家 1", "玩家 2", "玩家 3"],
    initialScores: [0, 0, 0],
    defaultBaseScore: 3,
    scoreMode: "winner_only",
    bombRule: "double",
    springRule: "double",
    extraMultiplierEnabled: false,
});

const choiceGroupSx = (activeColor) => ({
    p: "3px",
    gap: "3px",
    border: "1px solid #d5e1ee",
    borderRadius: "9px",
    bgcolor: "#f2f6fa",
    "& .MuiToggleButton-root": {
        minHeight: 38,
        border: "0 !important",
        borderRadius: "6px !important",
        color: "#52667c",
        fontWeight: 800,
        textTransform: "none",
        transition: "background-color .16s ease, color .16s ease, box-shadow .16s ease",
    },
    "& .MuiToggleButton-root.Mui-selected": {
        color: "#fff !important",
        bgcolor: `${activeColor} !important`,
        boxShadow: `0 2px 7px ${activeColor}66`,
    },
    "& .MuiToggleButton-root.Mui-selected:hover": { bgcolor: `${activeColor} !important` },
    "& .MuiToggleButton-root:focus-visible": { outline: `3px solid ${activeColor}55`, outlineOffset: 1 },
});

export default function DouDizhuHome() {
    const navigate = useNavigate();
    const [games, setGames] = useState([]);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState("");
    const [error, setError] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const [form, setForm] = useState(defaultForm);
    const [creating, setCreating] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);

    const loadGames = useCallback(async (search = "") => {
        try {
            setError("");
            const { data } = await api.getDouDizhuGames(search.trim());
            setGames(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "斗地主牌局列表加载失败，请稍后重试。");
        } finally { setLoading(false); }
    }, []);
    useEffect(() => {
        const timer = window.setTimeout(() => loadGames(""), 0);
        return () => window.clearTimeout(timer);
    }, [loadGames]);
    useEffect(() => {
        const timer = window.setTimeout(() => loadGames(query), 220);
        return () => window.clearTimeout(timer);
    }, [query, loadGames]);

    const stats = useMemo(() => ({
        total: games.length,
        active: games.filter(game => game.status === "active").length,
        settled: games.filter(game => game.status === "settled").length,
        rounds: games.reduce((total, game) => total + Number(game.round_count || 0), 0),
    }), [games]);
    const updatePlayer = (index, key, value) => setForm(current => ({
        ...current,
        [key]: current[key].map((item, position) => position === index ? value : item),
    }));
    const createGame = async () => {
        if (creating) return;
        setCreating(true);
        setError("");
        try {
            const { data } = await api.createDouDizhuGame(form);
            navigate(`/games/dou-dizhu/${data.id}`);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "创建牌局失败，请检查输入。");
        } finally { setCreating(false); }
    };
    const deleteGame = async () => {
        if (!deleteTarget) return;
        try {
            await api.deleteDouDizhuGame(deleteTarget.id);
            setDeleteTarget(null);
            await loadGames(query);
        } catch (requestError) { setError(requestError?.response?.data?.error || "删除牌局失败，请稍后重试。"); }
    };

    return <Box sx={{ flex: 1, overflowY: "auto", py: { xs: 3, md: 5 }, bgcolor: "#f6f8fb", backgroundImage: "linear-gradient(180deg, #e5f8f0 0, #f6f8fb 340px)" }}>
        <Container maxWidth="lg">
            <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "flex-end" }} spacing={2} sx={{ mb: 3 }}>
                <Box><Typography sx={{ color: "#0d9488", fontSize: 13, fontWeight: 900, mb: 0.7 }}>DOU DIZHU</Typography><Typography component="h1" variant="h4" sx={{ fontWeight: 900 }}>斗地主记分</Typography><Typography sx={{ mt: 1, color: "#66758a" }}>线下三人牌局，一人录入，自动算分与结算。</Typography></Box>
                <Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={() => { setForm(defaultForm()); setCreateOpen(true); }} sx={{ py: 1.1 }}>创建新局</Button>
            </Stack>
            {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}
            <Paper elevation={0} sx={{ mb: 2.5, overflow: "hidden", border: "1px solid #d6e8e4", borderTop: "3px solid #0d9488", borderRadius: "8px" }}>
                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>{[["全部牌局", stats.total, <CasinoOutlinedIcon />, "#0d9488"], ["进行中", stats.active, <LocalFireDepartmentOutlinedIcon />, "#e04f36"], ["已结算", stats.settled, <TaskAltOutlinedIcon />, "#197444"], ["累计把数", stats.rounds, <GroupsOutlinedIcon />, "#177dff"]].map(([label, value, icon, color], index) => <Box key={label} sx={{ py: 1.3, px: 0.6, textAlign: "center", borderRight: index < 3 ? "1px solid #edf1f5" : 0, color }}><Box sx={{ height: 21, "& svg": { fontSize: { xs: 18, sm: 21 } } }}>{icon}</Box><Typography sx={{ fontSize: { xs: 17, sm: 20 }, lineHeight: 1.2, fontWeight: 900, color: "#102033" }}>{value}</Typography><Typography noWrap sx={{ color: "#8491a3", fontSize: { xs: 9, sm: 11 } }}>{label}</Typography></Box>)}</Box>
                <Box sx={{ px: 1.5, py: 1.25, bgcolor: "#fbfdfd", borderTop: "1px solid #edf1f5" }}><TextField fullWidth size="small" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索牌局名称" slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }} /></Box>
            </Paper>
            {loading ? <Box sx={{ py: 10, display: "grid", placeItems: "center" }}><CircularProgress /></Box> : games.length === 0 ? <Paper elevation={0} sx={{ textAlign: "center", border: "1px dashed #b9d7d0", borderRadius: "8px", px: 3, py: 8 }}><CasinoOutlinedIcon sx={{ fontSize: 42, color: "#0d9488" }} /><Typography sx={{ mt: 1.5, fontWeight: 900 }}>还没有斗地主牌局</Typography><Typography sx={{ mt: 0.6, color: "#66758a" }}>创建一局，开始记录地主、农民和倍率。</Typography></Paper> : <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>{games.map(game => <Paper key={game.id} elevation={0} sx={{ position: "relative", p: 2.1, border: "1px solid #dfe7f0", borderLeft: `4px solid ${game.status === "settled" ? "#197444" : "#0d9488"}`, borderRadius: "8px", cursor: "pointer", "&:hover": { boxShadow: "0 10px 24px rgba(13,148,136,.12)", borderColor: "#0d9488" } }} onClick={() => navigate(`/games/dou-dizhu/${game.id}`)}>
                <Stack direction="row" justifyContent="space-between" spacing={1}><Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ fontSize: 18, fontWeight: 900 }}>{game.name}</Typography><Typography sx={{ mt: 0.3, color: "#66758a", fontSize: 12 }}>{dateText(game.updated_at)} 更新</Typography></Box><Chip size="small" label={game.status === "settled" ? "已结算" : "进行中"} color={game.status === "settled" ? "success" : "secondary"} /></Stack>
                <Stack direction="row" spacing={0.8} flexWrap="wrap" sx={{ mt: 1.55 }}><Chip size="small" label={`${game.round_count} 把`} /><Chip size="small" label={game.score_mode === "zero_sum" ? "互补记分" : "胜方加分"} /><Chip size="small" label={`底分 ${game.default_base_score}`} />{Number(game.extra_multiplier_enabled) ? <Chip size="small" color="warning" label="可额外翻倍" /> : null}</Stack>
                <Typography noWrap sx={{ mt: 1.3, color: "#33445a", fontSize: 13 }}>{game.player_names}</Typography>
                <Tooltip title="删除整局"><IconButton size="small" color="error" aria-label="删除整局" onClick={event => { event.stopPropagation(); setDeleteTarget(game); }} sx={{ position: "absolute", right: 10, bottom: 8 }}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
            </Paper>)}</Box>}
        </Container>
        <Dialog open={createOpen} onClose={() => !creating && setCreateOpen(false)} fullWidth maxWidth="sm"><DialogTitle sx={{ fontWeight: 900 }}>创建斗地主牌局</DialogTitle><DialogContent dividers><Stack spacing={2.25} sx={{ pt: 0.5 }}>
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ p: 1.25, borderRadius: "8px", bgcolor: "#edfaf5" }}><Box component="img" src={landlordImage} alt="地主" sx={{ width: 58, height: 58, objectFit: "contain" }} /><Box><Typography sx={{ fontWeight: 900 }}>自动命名并开始记分</Typography><Typography sx={{ color: "#66758a", fontSize: 12 }}>地主分别与两名农民结算，默认使用相同单价。</Typography></Box><Box component="img" src={farmerImage} alt="农民" sx={{ ml: "auto", width: 58, height: 58, objectFit: "contain" }} /></Stack>
            <Box><Typography sx={{ mb: 1, fontWeight: 900 }}>三位玩家与初始积分</Typography><Stack spacing={1}>{form.playerNames.map((name, index) => <Stack key={index} direction="row" spacing={1}><TextField fullWidth label={`玩家 ${index + 1} 昵称`} size="small" value={name} onChange={event => updatePlayer(index, "playerNames", event.target.value)} inputProps={{ maxLength: 20 }} /><TextField label="初始积分" type="number" size="small" value={form.initialScores[index]} onChange={event => updatePlayer(index, "initialScores", event.target.value)} sx={{ width: 128 }} /></Stack>)}</Stack></Box>
            <TextField label="每把默认底分" type="number" size="small" value={form.defaultBaseScore} onChange={event => setForm(current => ({ ...current, defaultBaseScore: event.target.value }))} inputProps={{ min: 1 }} />
            <Box><Typography sx={{ mb: 1, fontWeight: 900 }}>积分模式</Typography><ToggleButtonGroup exclusive fullWidth size="small" value={form.scoreMode} onChange={(_, value) => value && setForm(current => ({ ...current, scoreMode: value, extraMultiplierEnabled: value === "zero_sum" ? current.extraMultiplierEnabled : false }))} sx={choiceGroupSx(form.scoreMode === "winner_only" ? "#0d9488" : "#7350c8")}><ToggleButton value="winner_only">胜方只加分</ToggleButton><ToggleButton value="zero_sum">三人互补记分</ToggleButton></ToggleButtonGroup></Box>
            <Box sx={{ px: 1.4, py: 1.1, borderRadius: "8px", border: "1px solid", borderColor: form.extraMultiplierEnabled ? "#f0c36b" : "#dfe7f0", bgcolor: form.extraMultiplierEnabled ? "#fff8e8" : "#f8fafc" }}><FormControlLabel control={<Switch color="warning" checked={form.extraMultiplierEnabled} disabled={form.scoreMode !== "zero_sum"} onChange={event => setForm(current => ({ ...current, extraMultiplierEnabled: event.target.checked }))} />} label={<Typography sx={{ fontWeight: 900 }}>允许玩家额外翻倍</Typography>} /><Typography sx={{ ml: 6, mt: -0.4, color: "#66758a", fontSize: 12 }}>{form.scoreMode === "zero_sum" ? "默认关闭；开启后每把可分别填写地主和农民的翻倍次数。" : "个人加倍需要输赢互补，避免只有奖励、没有输分风险的无成本加倍。"}</Typography></Box>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.2 }}><TextField select size="small" label="炸弹 / 王炸" value={form.bombRule} onChange={event => setForm(current => ({ ...current, bombRule: event.target.value }))}><MenuItem value="add_base">每次加一倍底分</MenuItem><MenuItem value="double">每次翻倍</MenuItem></TextField><TextField select size="small" label="春天 / 反春天" value={form.springRule} onChange={event => setForm(current => ({ ...current, springRule: event.target.value }))}><MenuItem value="add_base">每次加一倍底分</MenuItem><MenuItem value="double">每次翻倍</MenuItem></TextField></Box>
        </Stack></DialogContent><DialogActions><Button onClick={() => setCreateOpen(false)} disabled={creating}>取消</Button><Button variant="contained" color="secondary" onClick={createGame} disabled={creating}>{creating ? "正在创建" : "创建并开始记分"}</Button></DialogActions></Dialog>
        <Dialog open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} fullWidth maxWidth="xs"><DialogTitle sx={{ fontWeight: 900 }}>删除斗地主牌局？</DialogTitle><DialogContent><Typography color="text.secondary">将删除全部逐把记录和战况总结，且无法恢复。</Typography></DialogContent><DialogActions><Button onClick={() => setDeleteTarget(null)}>取消</Button><Button color="error" variant="contained" onClick={deleteGame}>删除牌局</Button></DialogActions></Dialog>
    </Box>;
}
