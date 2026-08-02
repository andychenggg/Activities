import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Alert, Box, Button, Chip, CircularProgress, Container, Dialog, DialogActions, DialogContent,
    DialogTitle, IconButton, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup,
    Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import ReplayIcon from "@mui/icons-material/Replay";
import EmojiEventsOutlinedIcon from "@mui/icons-material/EmojiEventsOutlined";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/api";
import landlordImage from "../../../asset/dou-dizhu-landlord.png";
import bombImage from "../../../asset/dou-dizhu-bomb.png";
import springImage from "../../../asset/dou-dizhu-spring.png";

const scoreText = (value) => new Intl.NumberFormat("zh-CN").format(Number(value || 0));
const signedScoreText = (value) => `${Number(value) > 0 ? "+" : ""}${scoreText(value)}`;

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

function emptyRound(game, players) {
    return {
        baseScore: game.default_base_score,
        landlordPlayerId: players[0]?.id || "",
        winnerCamp: "landlord",
        springType: "none",
        bombs: players.map(player => ({ playerId: player.id, bombCount: 0 })),
    };
}

export default function DouDizhuGame() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [recordOpen, setRecordOpen] = useState(false);
    const [editingRound, setEditingRound] = useState(null);
    const [roundForm, setRoundForm] = useState(null);
    const [saving, setSaving] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [settleOpen, setSettleOpen] = useState(false);
    const [settling, setSettling] = useState(false);

    const loadGame = useCallback(async () => {
        try {
            setError("");
            const { data } = await api.getDouDizhuGame(gameId);
            setDetail(data);
        } catch (requestError) { setError(requestError?.response?.data?.error || "牌局加载失败，请稍后重试。"); }
        finally { setLoading(false); }
    }, [gameId]);
    useEffect(() => {
        const timer = window.setTimeout(loadGame, 0);
        return () => window.clearTimeout(timer);
    }, [loadGame]);

    const playerById = useMemo(() => new Map((detail?.players || []).map(player => [Number(player.id), player])), [detail]);
    const isSettled = detail?.game.status === "settled";
    const openRecord = (round = null) => {
        setEditingRound(round);
        setRoundForm(round ? {
            baseScore: round.base_score,
            landlordPlayerId: round.landlord_player_id,
            winnerCamp: round.winner_camp,
            springType: round.spring_type,
            bombs: detail.players.map(player => ({ playerId: player.id, bombCount: round.bombs.find(item => Number(item.player_id) === Number(player.id))?.bomb_count || 0 })),
        } : emptyRound(detail.game, detail.players));
        setRecordOpen(true);
    };
    const updateRound = (key, value) => setRoundForm(current => ({ ...current, [key]: value }));
    const setWinnerCamp = (winnerCamp) => setRoundForm(current => ({
        ...current,
        winnerCamp,
        springType: current.springType === "none" || (winnerCamp === "landlord" && current.springType === "spring") || (winnerCamp === "farmers" && current.springType === "reverse_spring") ? current.springType : "none",
    }));
    const updateBomb = (playerId, bombCount) => setRoundForm(current => ({
        ...current,
        bombs: current.bombs.map(item => Number(item.playerId) === Number(playerId) ? { ...item, bombCount } : item),
    }));
    const saveRound = async () => {
        if (saving || !roundForm) return;
        setSaving(true);
        try {
            const payload = { ...roundForm, baseScore: Number(roundForm.baseScore), landlordPlayerId: Number(roundForm.landlordPlayerId), bombs: roundForm.bombs.map(item => ({ playerId: Number(item.playerId), bombCount: Number(item.bombCount) })) };
            if (editingRound) await api.updateDouDizhuRound(gameId, editingRound.id, payload);
            else await api.addDouDizhuRound(gameId, payload);
            setRecordOpen(false);
            await loadGame();
        } catch (requestError) { setError(requestError?.response?.data?.error || "保存本把记录失败，请检查输入。"); }
        finally { setSaving(false); }
    };
    const deleteRound = async () => {
        if (!deleteTarget) return;
        try { await api.deleteDouDizhuRound(gameId, deleteTarget.id); setDeleteTarget(null); await loadGame(); }
        catch (requestError) { setError(requestError?.response?.data?.error || "删除记录失败，请稍后重试。"); }
    };
    const settleGame = async () => {
        setSettling(true);
        try { await api.settleDouDizhuGame(gameId); navigate(`/games/dou-dizhu/${gameId}/summary`); }
        catch (requestError) { setError(requestError?.response?.data?.error || "结算失败，请稍后重试。"); }
        finally { setSettling(false); }
    };
    const reopenGame = async () => {
        try { await api.reopenDouDizhuGame(gameId); await loadGame(); }
        catch (requestError) { setError(requestError?.response?.data?.error || "重新开启失败，请稍后重试。"); }
    };

    if (loading) return <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}><CircularProgress /></Box>;
    if (!detail) return <Box sx={{ flex: 1, p: 3 }}><Alert severity="error">{error || "牌局不存在"}</Alert></Box>;

    return <Box sx={{ flex: 1, overflowY: "auto", py: { xs: 2, md: 4 }, bgcolor: "#f6f8fb" }}><Container maxWidth="lg">
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1} sx={{ mb: 2.5 }}><Stack direction="row" spacing={0.75} sx={{ minWidth: 0 }}><Tooltip title="返回牌局列表"><IconButton onClick={() => navigate("/games/dou-dizhu")}><ArrowBackIcon /></IconButton></Tooltip><Box sx={{ minWidth: 0 }}><Stack direction="row" spacing={0.7} alignItems="center"><Typography component="h1" variant="h5" noWrap sx={{ fontWeight: 900 }}>{detail.game.name}</Typography><Chip label={isSettled ? "已结算" : "进行中"} size="small" color={isSettled ? "success" : "secondary"} /></Stack><Typography sx={{ mt: 0.4, color: "#66758a", fontSize: 13 }}>默认底分 {detail.game.default_base_score} · {detail.game.score_mode === "zero_sum" ? "三人互补记分" : "胜方只加分"}</Typography></Box></Stack>
            {isSettled ? <Stack direction={{ xs: "column", sm: "row" }} spacing={0.8}><Button variant="outlined" onClick={() => navigate(`/games/dou-dizhu/${gameId}/summary`)}>查看总结</Button><Button variant="outlined" startIcon={<ReplayIcon />} onClick={reopenGame}>重新开启</Button></Stack> : <Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={() => openRecord()} sx={{ flexShrink: 0, whiteSpace: "nowrap", px: { xs: 1.1, sm: 2 } }}>新增一把</Button>}
        </Stack>
        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}
        <Paper elevation={0} sx={{ position: "relative", overflow: "hidden", mb: 2.4, p: { xs: 1.25, sm: 2 }, border: "1px solid #d7e8e5", borderTop: "3px solid #0d9488", borderRadius: "8px" }}><Box component="img" src={springImage} alt="" aria-hidden="true" sx={{ position: "absolute", right: -26, bottom: -62, width: 210, opacity: 0.12, pointerEvents: "none" }} /><Stack direction="row" justifyContent="space-between" sx={{ position: "relative", pb: 1.3 }}><Typography sx={{ fontWeight: 900 }}>当前积分</Typography><Typography sx={{ color: "#66758a", fontSize: 13 }}>{detail.overall.round_count} 把 · 炸弹 {detail.overall.total_bombs} 次</Typography></Stack><Box sx={{ position: "relative", display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" }, gap: 1.1 }}>{detail.summary.map((item, index) => <Box key={item.player_id} sx={{ minWidth: 0, p: 1.3, borderRadius: "7px", bgcolor: ["#fff5df", "#eef7ff", "#effaf4"][index], borderTop: `3px solid ${["#d97706", "#177dff", "#0d9488"][index]}` }}><Stack direction="row" justifyContent="space-between"><Typography noWrap sx={{ fontWeight: 900 }}>#{item.rank} {item.name}</Typography><Typography sx={{ color: "#66758a", fontSize: 11 }}>初始 {scoreText(item.initial_score)}</Typography></Stack><Typography sx={{ mt: 0.4, fontSize: 28, lineHeight: 1.1, fontWeight: 900 }}>{scoreText(item.current_score)}</Typography><Typography sx={{ mt: 0.55, fontSize: 11, color: item.total_change >= 0 ? "#197444" : "#c13f31", fontWeight: 800 }}>本局 {signedScoreText(item.total_change)} · 地主胜 {item.landlord_wins} · 农民胜 {item.farmer_wins}</Typography></Box>)}</Box></Paper>
        <Paper elevation={0} sx={{ overflow: "hidden", border: "1px solid #dfe7f0", borderRadius: "8px" }}><Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 2, py: 1.5, borderBottom: "1px solid #dfe7f0" }}><Typography sx={{ fontWeight: 900 }}>逐把记录</Typography>{isSettled && <Stack direction="row" spacing={0.5} alignItems="center" sx={{ color: "#66758a" }}><LockOutlinedIcon fontSize="small" /><Typography sx={{ fontSize: 12 }}>重新开启后可编辑</Typography></Stack>}</Stack>
            {detail.rounds.length === 0 ? <Box sx={{ py: 6, px: 2, textAlign: "center", color: "#66758a" }}>还没有记录，新增一把开始记分。</Box> : <Stack divider={<Box sx={{ borderTop: "1px solid #edf1f5" }} />}>{detail.rounds.map(round => { const landlord = playerById.get(Number(round.landlord_player_id)); return <Box key={round.id} sx={{ px: { xs: 1.25, sm: 2 }, py: 1.4 }}><Stack direction="row" justifyContent="space-between" alignItems="flex-start"><Box><Stack direction="row" spacing={0.75} alignItems="center"><Typography sx={{ fontWeight: 900 }}>第 {round.round_number} 把</Typography><Chip size="small" label={`底分 ${round.base_score}`} /><Chip size="small" label={`单价 ${round.unit_score}`} color="secondary" /></Stack><Stack direction="row" spacing={0.75} flexWrap="wrap" sx={{ mt: 0.7 }}><Chip size="small" icon={<Box component="img" src={landlordImage} alt="" sx={{ width: 16, height: 16 }} />} label={`地主：${landlord?.name || "-"}`} /><Chip size="small" label={round.winner_camp === "landlord" ? "地主胜利" : "农民胜利"} color={round.winner_camp === "landlord" ? "secondary" : "success"} />{round.spring_type !== "none" && <Chip size="small" icon={<Box component="img" src={springImage} alt="" sx={{ width: 16, height: 16 }} />} label={round.spring_type === "spring" ? "春天" : "反春天"} />}</Stack></Box>{!isSettled && <Stack direction="row"><Tooltip title="编辑这把"><IconButton size="small" onClick={() => openRecord(round)}><EditOutlinedIcon /></IconButton></Tooltip><Tooltip title="删除这把"><IconButton size="small" color="error" onClick={() => setDeleteTarget(round)}><DeleteOutlineIcon /></IconButton></Tooltip></Stack>}</Stack><Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 0.75, mt: 1.15 }}>{round.results.map(result => <Box key={result.player_id} sx={{ textAlign: "center", p: 0.75, borderRadius: "6px", bgcolor: result.won ? "#effaf4" : "#f7f9fc" }}><Typography noWrap sx={{ fontSize: 12, fontWeight: 800 }}>{result.name}{result.role === "landlord" ? " · 地主" : " · 农民"}</Typography><Typography sx={{ mt: 0.25, fontWeight: 900, color: result.score_change >= 0 ? "#197444" : "#c13f31" }}>{signedScoreText(result.score_change)}</Typography>{result.bomb_count > 0 && <Stack direction="row" justifyContent="center" spacing={0.2} alignItems="center"><Box component="img" src={bombImage} alt="炸弹" sx={{ width: 15, height: 15, objectFit: "contain" }} /><Typography sx={{ fontSize: 10, color: "#66758a" }}>×{result.bomb_count}</Typography></Stack>}</Box>)}</Box></Box>; })}</Stack>}
        </Paper>
        <Box sx={{ mt: 2.5, display: "flex", justifyContent: "flex-end" }}><Button variant="contained" color="secondary" startIcon={<EmojiEventsOutlinedIcon />} onClick={() => isSettled ? navigate(`/games/dou-dizhu/${gameId}/summary`) : setSettleOpen(true)}>{isSettled ? "查看战况总结" : "结算牌局"}</Button></Box>
    </Container>
    <Dialog open={recordOpen} onClose={() => !saving && setRecordOpen(false)} fullWidth maxWidth="xs"><DialogTitle sx={{ fontWeight: 900 }}>{editingRound ? `编辑第 ${editingRound.round_number} 把` : "新增一把"}</DialogTitle><DialogContent dividers>{roundForm && <Stack spacing={1.65} sx={{ pt: 0.5 }}><Stack direction="row" spacing={1}><TextField fullWidth label="本把底分" type="number" size="small" value={roundForm.baseScore} onChange={event => updateRound("baseScore", event.target.value)} inputProps={{ min: 1 }} /><TextField fullWidth select label="本把地主" size="small" value={roundForm.landlordPlayerId} onChange={event => updateRound("landlordPlayerId", event.target.value)}>{detail.players.map(player => <MenuItem key={player.id} value={player.id}>{player.name}</MenuItem>)}</TextField></Stack><Box><Typography sx={{ mb: 0.75, fontWeight: 800, fontSize: 13 }}>胜方阵营</Typography><ToggleButtonGroup exclusive fullWidth size="small" value={roundForm.winnerCamp} onChange={(_, value) => value && setWinnerCamp(value)} sx={choiceGroupSx(roundForm.winnerCamp === "landlord" ? "#dd583f" : "#17835c")}><ToggleButton value="landlord">地主胜利</ToggleButton><ToggleButton value="farmers">农民胜利</ToggleButton></ToggleButtonGroup></Box><Box><Typography sx={{ mb: 0.75, fontWeight: 800, fontSize: 13 }}>春天状态</Typography><ToggleButtonGroup exclusive fullWidth size="small" value={roundForm.springType} onChange={(_, value) => value && updateRound("springType", value)} sx={choiceGroupSx(roundForm.springType === "spring" ? "#3c9c52" : roundForm.springType === "reverse_spring" ? "#c84d3f" : "#356da4")}><ToggleButton value="none">无</ToggleButton>{roundForm.winnerCamp === "landlord" ? <ToggleButton value="spring">春天</ToggleButton> : <ToggleButton value="reverse_spring">反春天</ToggleButton>}</ToggleButtonGroup></Box><Box sx={{ p: 1.2, borderRadius: "7px", bgcolor: "#f6fbfa" }}><Stack direction="row" spacing={0.7} alignItems="center" sx={{ mb: 0.8 }}><Box component="img" src={bombImage} alt="炸弹" sx={{ width: 28, height: 28 }} /><Typography sx={{ fontWeight: 900 }}>每位玩家炸弹 / 王炸次数</Typography></Stack><Stack spacing={0.8}>{roundForm.bombs.map(item => <Stack key={item.playerId} direction="row" alignItems="center" spacing={1}><Typography sx={{ flex: 1, fontWeight: 800 }}>{playerById.get(Number(item.playerId))?.name}</Typography><TextField size="small" type="number" label="次数" value={item.bombCount} onChange={event => updateBomb(item.playerId, event.target.value)} inputProps={{ min: 0, max: 9 }} sx={{ width: 104 }} /></Stack>)}</Stack></Box></Stack>}</DialogContent><DialogActions><Button onClick={() => setRecordOpen(false)} disabled={saving}>取消</Button><Button variant="contained" color="secondary" onClick={saveRound} disabled={saving}>{saving ? "正在保存" : "保存记录"}</Button></DialogActions></Dialog>
    <Dialog open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} fullWidth maxWidth="xs"><DialogTitle sx={{ fontWeight: 900 }}>删除这把记录？</DialogTitle><DialogContent><Typography color="text.secondary">删除后累计积分会立即重新计算，且无法恢复。</Typography></DialogContent><DialogActions><Button onClick={() => setDeleteTarget(null)}>取消</Button><Button color="error" variant="contained" onClick={deleteRound}>删除</Button></DialogActions></Dialog>
    <Dialog open={settleOpen} onClose={() => !settling && setSettleOpen(false)} fullWidth maxWidth="xs"><DialogTitle sx={{ fontWeight: 900 }}>确认结算牌局？</DialogTitle><DialogContent><Typography color="text.secondary">结算后逐把记录将锁定，但可以重新开启继续编辑。</Typography></DialogContent><DialogActions><Button onClick={() => setSettleOpen(false)} disabled={settling}>继续记分</Button><Button variant="contained" color="secondary" onClick={settleGame} disabled={settling}>{settling ? "正在结算" : "确认结算"}</Button></DialogActions></Dialog>
    </Box>;
}
