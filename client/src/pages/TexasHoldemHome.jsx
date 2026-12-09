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
    MenuItem,
    Paper,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CasinoOutlinedIcon from "@mui/icons-material/CasinoOutlined";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import SearchIcon from "@mui/icons-material/Search";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import SiteFooter from "../components/SiteFooter";

const dateText = (value) => value ? new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", day: "numeric" }).format(new Date(value)) : "暂无记录";

export default function TexasHoldemHome() {
    const navigate = useNavigate();
    const [games, setGames] = useState([]);
    const [query, setQuery] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [open, setOpen] = useState(false);
    const [creating, setCreating] = useState(false);
    const [createError, setCreateError] = useState("");
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState("");
    const [form, setForm] = useState({ name: "德州扑克现金桌", seatCount: 6, initialStack: 1000, smallBlind: 10, bigBlind: 20 });

    const loadGames = useCallback(async () => {
        setError("");
        try {
            const { data } = await api.getTexasHoldemGames(query.trim());
            setGames(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "牌局列表加载失败，请稍后重试。");
        } finally {
            setLoading(false);
        }
    }, [query]);

    useEffect(() => {
        const timer = window.setTimeout(loadGames, 220);
        return () => window.clearTimeout(timer);
    }, [loadGames]);

    const stats = useMemo(() => ({
        total: games.length,
        active: games.filter(game => game.status === "active").length,
        seated: games.reduce((sum, game) => sum + Number(game.seated_count || 0), 0),
    }), [games]);

    const createGame = async () => {
        if (creating) return;
        setCreating(true);
        setCreateError("");
        try {
            const { data } = await api.createTexasHoldemGame({
                name: form.name,
                seatCount: Number(form.seatCount),
                initialStack: Number(form.initialStack),
                smallBlind: Number(form.smallBlind),
                bigBlind: Number(form.bigBlind),
            });
            navigate(`/games/texas-holdem/${data.id}?invite=${encodeURIComponent(data.inviteToken)}`);
        } catch (requestError) {
            setCreateError(requestError?.response?.data?.error || "创建牌局失败，请检查输入。");
        } finally {
            setCreating(false);
        }
    };

    const deleteGame = async () => {
        if (!deleteTarget || deleting) return;
        setDeleting(true);
        setDeleteError("");
        try {
            await api.deleteTexasHoldemGame(deleteTarget.id);
            setGames(current => current.filter(game => game.id !== deleteTarget.id));
            setDeleteTarget(null);
        } catch (requestError) {
            setDeleteError(requestError?.response?.data?.error || "删除牌局失败，请稍后重试。");
        } finally {
            setDeleting(false);
        }
    };

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 3, md: 5 } }}>
            <Container maxWidth="lg">
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "flex-end" }} spacing={2} sx={{ mb: 3 }}>
                    <Box><Typography sx={{ color: "#2563eb", fontSize: 13, fontWeight: 900 }}>TEXAS HOLD'EM</Typography><Typography component="h1" variant="h4" sx={{ mt: 0.5, fontWeight: 900, color: "#102033" }}>德州扑克现金桌</Typography><Typography sx={{ mt: 1, color: "#66758a" }}>用虚拟筹码记录线下牌局，自动计算主池、边池和最终结算。</Typography></Box>
                    <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setCreateError(""); setOpen(true); }}>创建新牌局</Button>
                </Stack>
                <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", mb: 2.5, overflow: "hidden" }}>
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 1.5, sm: 4 }} alignItems={{ xs: "stretch", sm: "center" }} sx={{ p: 2, bgcolor: "#fff" }}>
                        <Stack direction="row" spacing={1} alignItems="center"><CasinoOutlinedIcon sx={{ color: "#2563eb" }} /><Box><Typography sx={{ color: "#8491a3", fontSize: 12 }}>牌局总数</Typography><Typography sx={{ fontWeight: 900, fontSize: 21 }}>{stats.total}</Typography></Box></Stack>
                        <Stack direction="row" spacing={1} alignItems="center"><GroupsOutlinedIcon sx={{ color: "#0d9488" }} /><Box><Typography sx={{ color: "#8491a3", fontSize: 12 }}>进行中</Typography><Typography sx={{ fontWeight: 900, fontSize: 21 }}>{stats.active}</Typography></Box></Stack>
                        <TextField size="small" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索牌局名称" sx={{ ml: { sm: "auto" }, minWidth: { sm: 280 } }} InputProps={{ startAdornment: <SearchIcon fontSize="small" sx={{ mr: 1, color: "#8491a3" }} /> }} />
                    </Stack>
                </Paper>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {loading ? <Box sx={{ minHeight: 260, display: "grid", placeItems: "center" }}><CircularProgress /></Box> : games.length === 0 ? <Paper elevation={0} sx={{ p: 8, textAlign: "center", border: "1px dashed #c8d4e2", borderRadius: "8px" }}><CasinoOutlinedIcon sx={{ fontSize: 42, color: "#2563eb" }} /><Typography sx={{ mt: 1.5, fontWeight: 900 }}>还没有现金桌牌局</Typography><Typography sx={{ mt: 0.75, color: "#66758a" }}>创建一局，生成链接邀请线下玩家入座。</Typography></Paper> : <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>{games.map(game => <Paper key={game.id} elevation={0} sx={{ border: "1px solid #dfe7f0", borderLeft: `4px solid ${game.status === "settled" ? "#197444" : "#2563eb"}`, borderRadius: "8px", bgcolor: "#fff", overflow: "hidden", "&:hover": { borderColor: "#2563eb", boxShadow: "0 12px 28px rgba(37,99,235,0.12)" } }}><Stack direction="row" alignItems="stretch"><Button variant="text" color="inherit" onClick={() => navigate(`/games/texas-holdem/${game.id}`)} sx={{ flex: 1, minWidth: 0, p: 2.25, textAlign: "left", justifyContent: "flex-start", borderRadius: 0, font: "inherit" }}><Box sx={{ width: "100%" }}><Stack direction="row" justifyContent="space-between" spacing={1}><Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ fontWeight: 900, fontSize: 18 }}>{game.name}</Typography><Typography sx={{ mt: 0.35, color: "#66758a", fontSize: 12 }}>{dateText(game.updated_at)} 更新</Typography></Box><Chip size="small" label={game.status === "waiting" ? "等待开始" : game.status === "settled" ? "已结束" : "进行中"} color={game.status === "settled" ? "success" : "primary"} /></Stack><Stack direction="row" spacing={0.75} sx={{ mt: 1.5 }}><Chip size="small" label={`${game.seated_count}/${game.seat_count} 人`} sx={{ bgcolor: "#f3f6fa" }} /><Chip size="small" label={`盲注 ${game.small_blind}/${game.big_blind}`} sx={{ bgcolor: "#f3f6fa" }} /><Chip size="small" label={`${game.round_count || 0} 手`} sx={{ bgcolor: "#f3f6fa" }} /></Stack></Box></Button>{game.status === "settled" && <Tooltip title="删除牌局"><IconButton aria-label="删除牌局" onClick={event => { event.stopPropagation(); setDeleteError(""); setDeleteTarget(game); }} sx={{ alignSelf: "flex-start", m: 1, color: "#b42318" }}><DeleteOutlineOutlinedIcon /></IconButton></Tooltip>}</Stack></Paper>)}</Box>}
                <SiteFooter sx={{ mt: 4 }} />
            </Container>
            <Dialog open={open} onClose={() => !creating && setOpen(false)} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "8px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>创建德州扑克现金桌</DialogTitle>
                <DialogContent><Stack spacing={1.5} sx={{ pt: 1 }}>{createError && <Alert severity="error">{createError}</Alert>}<TextField label="牌局名称" value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} inputProps={{ maxLength: 50 }} autoFocus /><Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1.25 }}><TextField select label="座位数量" value={form.seatCount} onChange={event => setForm(current => ({ ...current, seatCount: event.target.value }))}>{Array.from({ length: 9 }, (_, index) => index + 2).map(value => <MenuItem key={value} value={value}>{value} 人</MenuItem>)}</TextField><TextField label="初始筹码" type="number" value={form.initialStack} onChange={event => setForm(current => ({ ...current, initialStack: event.target.value }))} inputProps={{ min: 1, step: 1 }} /></Box><Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1.25 }}><TextField label="小盲" type="number" value={form.smallBlind} onChange={event => setForm(current => ({ ...current, smallBlind: event.target.value }))} inputProps={{ min: 1, step: 1 }} /><TextField label="大盲" type="number" value={form.bigBlind} onChange={event => setForm(current => ({ ...current, bigBlind: event.target.value }))} inputProps={{ min: 1, step: 1 }} /></Box><Typography sx={{ color: "#66758a", fontSize: 12 }}>首版固定小盲/大盲，不支持 ante。创建者自动进入第一个座位并担任第一手按钮。</Typography></Stack></DialogContent>
                <DialogActions sx={{ p: 2 }}><Button onClick={() => setOpen(false)} disabled={creating}>取消</Button><Button variant="contained" onClick={createGame} disabled={creating}>{creating ? "创建中" : "创建并进入牌桌"}</Button></DialogActions>
            </Dialog>
            <Dialog open={Boolean(deleteTarget)} onClose={() => !deleting && setDeleteTarget(null)} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "8px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>删除牌局</DialogTitle>
                <DialogContent><Stack spacing={1.5} sx={{ pt: 1 }}>{deleteError && <Alert severity="error">{deleteError}</Alert>}<Typography>确定删除“{deleteTarget?.name || "这局牌"}”吗？这会永久删除牌局记录、手牌和统计，且无法恢复。</Typography></Stack></DialogContent>
                <DialogActions sx={{ p: 2 }}><Button onClick={() => setDeleteTarget(null)} disabled={deleting}>取消</Button><Button variant="contained" color="error" onClick={deleteGame} disabled={deleting}>{deleting ? "删除中" : "确认删除"}</Button></DialogActions>
            </Dialog>
        </Box>
    );
}
