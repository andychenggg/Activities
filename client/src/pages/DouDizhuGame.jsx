import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Alert, Box, Button, Chip, CircularProgress, Container, Dialog, DialogActions, DialogContent,
    DialogTitle, FormControlLabel, IconButton, MenuItem, Paper, Stack, Switch, TextField,
    ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import ReplayIcon from "@mui/icons-material/Replay";
import EmojiEventsOutlinedIcon from "@mui/icons-material/EmojiEventsOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import BoltOutlinedIcon from "@mui/icons-material/BoltOutlined";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/api";
import landlordImage from "../../../asset/dou-dizhu-landlord.png";
import bombImage from "../../../asset/dou-dizhu-bomb.png";
import springImage from "../../../asset/dou-dizhu-spring.png";
import DouDizhuRulesDialog from "../components/douDizhu/DouDizhuRulesDialog";
import { previewRound } from "../utils/douDizhuScoring";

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
        bombs: players.map(player => ({ playerId: player.id, bombCount: 0, extraDoubleCount: 0 })),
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
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [settingsEnabled, setSettingsEnabled] = useState(false);
    const [savingSettings, setSavingSettings] = useState(false);
    const [rulesOpen, setRulesOpen] = useState(false);

    const loadGame = useCallback(async () => {
        try {
            setError("");
            const { data } = await api.getDouDizhuGame(gameId);
            if (data.game.play_mode === "online") {
                navigate(`/games/dou-dizhu/online/${gameId}`, { replace: true });
                return;
            }
            setDetail(data);
        } catch (requestError) { setError(requestError?.response?.data?.error || "牌局加载失败，请稍后重试。"); }
        finally { setLoading(false); }
    }, [gameId, navigate]);
    useEffect(() => {
        const timer = window.setTimeout(loadGame, 0);
        return () => window.clearTimeout(timer);
    }, [loadGame]);

    const playerById = useMemo(() => new Map((detail?.players || []).map(player => [Number(player.id), player])), [detail]);
    const isSettled = detail?.game.status === "settled";
    const showExtraInputs = Boolean(Number(detail?.game.extra_multiplier_enabled))
        || Boolean(roundForm?.bombs.some(item => Number(item.extraDoubleCount) > 0));
    // 新增/编辑一把时的实时得失预览，算法与后端一致
    const preview = useMemo(() => {
        if (!detail || !roundForm) return null;
        return previewRound({
            players: detail.players,
            landlordPlayerId: roundForm.landlordPlayerId,
            winnerCamp: roundForm.winnerCamp,
            springType: roundForm.springType,
            baseScore: roundForm.baseScore,
            entries: roundForm.bombs,
            rules: { scoreMode: detail.game.score_mode, bombRule: detail.game.bomb_rule, springRule: detail.game.spring_rule },
        });
    }, [detail, roundForm]);
    const openRecord = (round = null) => {
        setEditingRound(round);
        setRoundForm(round ? {
            baseScore: round.base_score,
            landlordPlayerId: round.landlord_player_id,
            winnerCamp: round.winner_camp,
            springType: round.spring_type,
            bombs: detail.players.map(player => { const item = round.bombs.find(value => Number(value.player_id) === Number(player.id)); return { playerId: player.id, bombCount: item?.bomb_count || 0, extraDoubleCount: item?.extra_double_count || 0 }; }),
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
    const updateExtraDouble = (playerId, extraDoubleCount) => setRoundForm(current => ({
        ...current,
        bombs: current.bombs.map(item => Number(item.playerId) === Number(playerId) ? { ...item, extraDoubleCount } : item),
    }));
    const saveRound = async () => {
        if (saving || !roundForm) return;
        setSaving(true);
        try {
            const payload = { ...roundForm, baseScore: Number(roundForm.baseScore), landlordPlayerId: Number(roundForm.landlordPlayerId), bombs: roundForm.bombs.map(item => ({ playerId: Number(item.playerId), bombCount: Number(item.bombCount), extraDoubleCount: Number(item.extraDoubleCount || 0) })) };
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
    const openSettings = () => {
        setSettingsEnabled(Boolean(Number(detail.game.extra_multiplier_enabled)));
        setSettingsOpen(true);
    };
    const saveSettings = async () => {
        if (savingSettings) return;
        setSavingSettings(true);
        try {
            await api.updateDouDizhuGame(gameId, { extraMultiplierEnabled: settingsEnabled });
            setSettingsOpen(false);
            await loadGame();
        } catch (requestError) { setError(requestError?.response?.data?.error || "额外翻倍设置保存失败。"); }
        finally { setSavingSettings(false); }
    };

    if (loading) return <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}><CircularProgress /></Box>;
    if (!detail) return <Box sx={{ flex: 1, p: 3 }}><Alert severity="error">{error || "牌局不存在"}</Alert></Box>;

    return <Box sx={{ flex: 1, overflowY: "auto", py: { xs: 2, md: 4 }, bgcolor: "#f6f8fb" }}><Container maxWidth="lg">
        <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "flex-start" }} spacing={1.25} sx={{ mb: 2.5 }}><Stack direction="row" spacing={0.75} sx={{ minWidth: 0 }}><Tooltip title="返回牌局列表"><IconButton onClick={() => navigate("/games/dou-dizhu")}><ArrowBackIcon /></IconButton></Tooltip><Box sx={{ minWidth: 0 }}><Stack direction="row" spacing={0.7} alignItems="center"><Typography component="h1" variant="h5" noWrap sx={{ fontWeight: 900 }}>{detail.game.name}</Typography><Chip label={isSettled ? "已结算" : "进行中"} size="small" color={isSettled ? "success" : "secondary"} /></Stack><Typography sx={{ mt: 0.4, color: "#66758a", fontSize: 13 }}>默认底分 {detail.game.default_base_score} · {detail.game.score_mode === "zero_sum" ? "三人互补记分" : "胜方只加分"} · {Number(detail.game.extra_multiplier_enabled) ? "允许额外翻倍" : "额外翻倍关闭"}</Typography></Box></Stack>
            {isSettled ? <Stack direction="row" flexWrap="wrap" useFlexGap spacing={0.8} sx={{ pl: { xs: 5.5, sm: 0 }, "& .MuiButton-root": { whiteSpace: "nowrap" } }}><Button variant="outlined" startIcon={<HelpOutlineIcon />} onClick={() => setRulesOpen(true)}>怎么记分</Button><Button variant="outlined" onClick={() => navigate(`/games/dou-dizhu/${gameId}/summary`)}>查看总结</Button><Button variant="outlined" startIcon={<ReplayIcon />} onClick={reopenGame}>重新开启</Button></Stack> : <Stack direction="row" flexWrap="wrap" useFlexGap spacing={0.8} sx={{ pl: { xs: 5.5, sm: 0 }, "& .MuiButton-root": { whiteSpace: "nowrap" } }}><Button variant="outlined" startIcon={<HelpOutlineIcon />} onClick={() => setRulesOpen(true)}>怎么记分</Button><Button variant="outlined" startIcon={<SettingsOutlinedIcon />} onClick={openSettings}>翻倍设置</Button><Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={() => openRecord()} sx={{ flexShrink: 0, whiteSpace: "nowrap", px: { xs: 1.1, sm: 2 } }}>新增一把</Button></Stack>}
        </Stack>
        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}
        <Paper data-guide="scoreboard" elevation={0} sx={{ position: "relative", overflow: "hidden", mb: 2.4, p: { xs: 1.25, sm: 2 }, border: "1px solid #d7e8e5", borderTop: "3px solid #0d9488", borderRadius: "8px" }}><Box component="img" src={springImage} alt="" aria-hidden="true" sx={{ position: "absolute", right: -26, bottom: -62, width: 210, opacity: 0.12, pointerEvents: "none" }} /><Stack direction="row" justifyContent="space-between" sx={{ position: "relative", pb: 1.3 }}><Typography sx={{ fontWeight: 900 }}>当前积分</Typography><Typography sx={{ color: "#66758a", fontSize: 13 }}>{detail.overall.round_count} 把 · 炸弹 {detail.overall.total_bombs} 次 · 额外翻倍 {detail.overall.total_extra_doubles} 次</Typography></Stack><Box sx={{ position: "relative", display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" }, gap: 1.1 }}>{detail.summary.map((item, index) => <Box key={item.player_id} sx={{ minWidth: 0, p: 1.3, borderRadius: "7px", bgcolor: ["#fff5df", "#eef7ff", "#effaf4"][index], borderTop: `3px solid ${["#d97706", "#177dff", "#0d9488"][index]}` }}><Stack direction="row" justifyContent="space-between"><Typography noWrap sx={{ fontWeight: 900 }}>#{item.rank} {item.name}</Typography><Typography sx={{ color: "#66758a", fontSize: 11 }}>初始 {scoreText(item.initial_score)}</Typography></Stack><Typography sx={{ mt: 0.4, fontSize: 28, lineHeight: 1.1, fontWeight: 900 }}>{scoreText(item.current_score)}</Typography><Typography sx={{ mt: 0.55, fontSize: 11, color: item.total_change >= 0 ? "#197444" : "#c13f31", fontWeight: 800 }}>本局 {signedScoreText(item.total_change)} · 地主胜 {item.landlord_wins} · 农民胜 {item.farmer_wins}{item.extra_double_count ? ` · 加倍 ${item.extra_double_count}` : ""}</Typography></Box>)}</Box></Paper>
        <Paper elevation={0} sx={{ overflow: "hidden", border: "1px solid #dfe7f0", borderRadius: "8px" }}><Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 2, py: 1.5, borderBottom: "1px solid #dfe7f0" }}><Typography sx={{ fontWeight: 900 }}>逐把记录</Typography>{isSettled && <Stack direction="row" spacing={0.5} alignItems="center" sx={{ color: "#66758a" }}><LockOutlinedIcon fontSize="small" /><Typography sx={{ fontSize: 12 }}>重新开启后可编辑</Typography></Stack>}</Stack>
            {detail.rounds.length === 0 ? <Box sx={{ py: 6, px: 2, textAlign: "center", color: "#66758a" }}><Typography sx={{ fontWeight: 800, color: "#33445a" }}>还没有记录</Typography><Typography sx={{ mt: 0.5, fontSize: 13 }}>每打完一把，点右上角“新增一把”，选地主、谁赢、炸了几次就行。</Typography></Box> : <Stack divider={<Box sx={{ borderTop: "1px solid #edf1f5" }} />}>{detail.rounds.map(round => { const landlord = playerById.get(Number(round.landlord_player_id)); return <Box key={round.id} data-guide={`round-${round.round_number}`} sx={{ px: { xs: 1.25, sm: 2 }, py: 1.4 }}><Stack direction="row" justifyContent="space-between" alignItems="flex-start"><Box><Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap"><Typography sx={{ fontWeight: 900 }}>第 {round.round_number} 把</Typography><Chip size="small" label={`底分 ${round.base_score}`} /><Chip size="small" label={`公共单价 ${round.unit_score}`} color="secondary" />{round.highest_settlement_unit_score !== round.unit_score ? <Chip size="small" label={`最高结算 ${round.highest_settlement_unit_score}`} color="warning" /> : null}</Stack><Stack direction="row" spacing={0.75} flexWrap="wrap" sx={{ mt: 0.7 }}><Chip size="small" icon={<Box component="img" src={landlordImage} alt="" sx={{ width: 16, height: 16 }} />} label={`地主：${landlord?.name || "-"}`} /><Chip size="small" label={round.winner_camp === "landlord" ? "地主胜利" : "农民胜利"} color={round.winner_camp === "landlord" ? "secondary" : "success"} />{round.landlord_extra_double_count > 0 ? <Chip size="small" icon={<BoltOutlinedIcon />} label={`地主全局翻倍 ${round.landlord_extra_double_count} 次`} color="warning" /> : null}{round.spring_type !== "none" && <Chip size="small" icon={<Box component="img" src={springImage} alt="" sx={{ width: 16, height: 16 }} />} label={round.spring_type === "spring" ? "春天" : "反春天"} />}</Stack></Box>{!isSettled && <Stack direction="row"><Tooltip title="编辑这把"><IconButton size="small" onClick={() => openRecord(round)}><EditOutlinedIcon /></IconButton></Tooltip><Tooltip title="删除这把"><IconButton size="small" color="error" onClick={() => setDeleteTarget(round)}><DeleteOutlineIcon /></IconButton></Tooltip></Stack>}</Stack><Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 0.75, mt: 1.15 }}>{round.results.map(result => <Box key={result.player_id} sx={{ textAlign: "center", p: 0.75, borderRadius: "6px", bgcolor: result.won ? "#effaf4" : "#f7f9fc" }}><Typography noWrap sx={{ fontSize: 12, fontWeight: 800 }}>{result.name}{result.role === "landlord" ? " · 地主" : " · 农民"}</Typography><Typography sx={{ mt: 0.25, fontWeight: 900, color: result.score_change >= 0 ? "#197444" : "#c13f31" }}>{signedScoreText(result.score_change)}</Typography><Stack direction="row" justifyContent="center" spacing={0.7} alignItems="center" flexWrap="wrap">{result.bomb_count > 0 ? <Stack direction="row" spacing={0.2} alignItems="center"><Box component="img" src={bombImage} alt="炸弹" sx={{ width: 15, height: 15, objectFit: "contain" }} /><Typography sx={{ fontSize: 10, color: "#66758a" }}>×{result.bomb_count}</Typography></Stack> : null}{result.extra_double_count > 0 ? <Typography sx={{ fontSize: 10, color: "#a46500", fontWeight: 800 }}>额外×2^{result.extra_double_count}</Typography> : null}{result.role === "farmer" && result.settlement_unit_score !== round.unit_score ? <Typography sx={{ fontSize: 10, color: "#66758a" }}>结算 {result.settlement_unit_score}</Typography> : null}</Stack></Box>)}</Box></Box>; })}</Stack>}
        </Paper>
        <Box sx={{ mt: 2.5, display: "flex", justifyContent: "flex-end" }}><Button variant="contained" color="secondary" startIcon={<EmojiEventsOutlinedIcon />} onClick={() => isSettled ? navigate(`/games/dou-dizhu/${gameId}/summary`) : setSettleOpen(true)}>{isSettled ? "查看战况总结" : "结算牌局"}</Button></Box>
    </Container>
    <Dialog open={recordOpen} onClose={() => !saving && setRecordOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontWeight: 900 }}>{editingRound ? `编辑第 ${editingRound.round_number} 把` : "新增一把"}</DialogTitle>
        <DialogContent dividers>{roundForm && <Stack spacing={1.65} sx={{ pt: 0.5 }}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1}><TextField fullWidth label="本把底分" type="number" size="small" value={roundForm.baseScore} onChange={event => updateRound("baseScore", event.target.value)} inputProps={{ min: 1 }} helperText="叫了几分就填几分" /><TextField fullWidth select label="本把地主" size="small" value={roundForm.landlordPlayerId} onChange={event => updateRound("landlordPlayerId", event.target.value)}>{detail.players.map(player => <MenuItem key={player.id} value={player.id}>{player.name}</MenuItem>)}</TextField></Stack>
            <Box><Typography sx={{ mb: 0.75, fontWeight: 800, fontSize: 13 }}>胜方阵营</Typography><ToggleButtonGroup exclusive fullWidth size="small" value={roundForm.winnerCamp} onChange={(_, value) => value && setWinnerCamp(value)} sx={choiceGroupSx(roundForm.winnerCamp === "landlord" ? "#dd583f" : "#17835c")}><ToggleButton value="landlord">地主胜利</ToggleButton><ToggleButton value="farmers">农民胜利</ToggleButton></ToggleButtonGroup></Box>
            <Box><Typography sx={{ mb: 0.75, fontWeight: 800, fontSize: 13 }}>春天状态</Typography><ToggleButtonGroup exclusive fullWidth size="small" value={roundForm.springType} onChange={(_, value) => value && updateRound("springType", value)} sx={choiceGroupSx(roundForm.springType === "spring" ? "#3c9c52" : roundForm.springType === "reverse_spring" ? "#c84d3f" : "#356da4")}><ToggleButton value="none">无</ToggleButton>{roundForm.winnerCamp === "landlord" ? <ToggleButton value="spring">春天</ToggleButton> : <ToggleButton value="reverse_spring">反春天</ToggleButton>}</ToggleButtonGroup></Box>
            <Box sx={{ p: 1.4, borderRadius: "9px", bgcolor: "#f6fbfa", border: "1px solid #d7e8e5" }}><Stack direction="row" spacing={0.7} alignItems="center" sx={{ mb: 1 }}><Box component="img" src={bombImage} alt="炸弹" sx={{ width: 28, height: 28 }} /><Box><Typography sx={{ fontWeight: 900 }}>每位玩家本把倍率</Typography><Typography sx={{ color: "#66758a", fontSize: 11 }}>谁打的炸弹记在谁名下（王炸算 1 次），所有炸弹都让本把单价加倍；额外翻倍每次 ×2，按玩家角色分别结算。</Typography></Box></Stack><Stack spacing={0.9}>{roundForm.bombs.map(item => { const isLandlord = Number(item.playerId) === Number(roundForm.landlordPlayerId); const isHistoricalExtra = !Number(detail.game.extra_multiplier_enabled) && Number(item.extraDoubleCount) > 0; return <Box key={item.playerId} sx={{ display: "grid", gridTemplateColumns: { xs: showExtraInputs ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr) 112px", sm: showExtraInputs ? "minmax(0, 1fr) repeat(2, 142px)" : "minmax(0, 1fr) 142px" }, gap: 1, alignItems: "center", p: 0.9, borderRadius: "7px", bgcolor: isLandlord ? "#fff7e7" : "#fff" }}><Box sx={{ minWidth: 0, gridColumn: { xs: showExtraInputs ? "1 / -1" : "auto", sm: "auto" } }}><Typography noWrap sx={{ fontWeight: 900 }}>{playerById.get(Number(item.playerId))?.name}</Typography><Typography sx={{ color: isLandlord ? "#a46500" : "#66758a", fontSize: 10, fontWeight: 700 }}>{isLandlord ? "地主 · 作用全局" : "农民 · 仅影响本人"}{isHistoricalExtra ? " · 历史只读" : ""}</Typography></Box><TextField fullWidth size="small" type="number" label="炸弹次数" value={item.bombCount} onChange={event => updateBomb(item.playerId, event.target.value)} inputProps={{ min: 0, max: 9 }} />{showExtraInputs ? <TextField fullWidth size="small" type="number" label="额外翻倍" value={item.extraDoubleCount} disabled={!Number(detail.game.extra_multiplier_enabled)} onChange={event => updateExtraDouble(item.playerId, event.target.value)} inputProps={{ min: 0, max: 9 }} /> : null}</Box>; })}</Stack></Box>
            {preview ? <Box data-guide="round-preview" sx={{ p: 1.2, borderRadius: "9px", border: "1px dashed #9fd3c9", bgcolor: "#fbfefd" }}><Typography sx={{ mb: 0.75, fontSize: 12, fontWeight: 900, color: "#0d6e66" }}>保存后本把得失 · 公共单价 {scoreText(preview.unitScore)}</Typography><Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 0.75 }}>{detail.players.map(player => { const change = preview.changes.get(Number(player.id)) || 0; return <Box key={player.id} sx={{ textAlign: "center", minWidth: 0 }}><Typography noWrap sx={{ fontSize: 12, color: "#66758a" }}>{player.name}{Number(player.id) === Number(roundForm.landlordPlayerId) ? " · 地主" : ""}</Typography><Typography sx={{ fontWeight: 900, color: change > 0 ? "#197444" : change < 0 ? "#c13f31" : "#66758a" }}>{signedScoreText(change)}</Typography></Box>; })}</Box></Box> : null}
        </Stack>}</DialogContent>
        <DialogActions><Button onClick={() => setRecordOpen(false)} disabled={saving}>取消</Button><Button variant="contained" color="secondary" onClick={saveRound} disabled={saving}>{saving ? "正在保存" : "保存记录"}</Button></DialogActions>
    </Dialog>
    <DouDizhuRulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} game={detail.game} />
    <Dialog open={settingsOpen} onClose={() => !savingSettings && setSettingsOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 900 }}>额外翻倍设置</DialogTitle>
        <DialogContent dividers><Box sx={{ px: 0.5, py: 0.75 }}><FormControlLabel control={<Switch color="warning" checked={settingsEnabled} disabled={detail.game.score_mode !== "zero_sum"} onChange={event => setSettingsEnabled(event.target.checked)} />} label={<Typography sx={{ fontWeight: 900 }}>允许玩家额外翻倍</Typography>} /><Alert severity={detail.game.score_mode === "zero_sum" ? "info" : "warning"} sx={{ mt: 1 }}>{detail.game.score_mode === "zero_sum" ? "关闭后历史牌仍按原次数结算；新牌恢复默认 0，重新开启即可继续录入。" : "胜方只加分没有对应的输分风险，因此不允许个人额外翻倍。"}</Alert></Box></DialogContent>
        <DialogActions><Button onClick={() => setSettingsOpen(false)} disabled={savingSettings}>取消</Button><Button variant="contained" color="warning" onClick={saveSettings} disabled={savingSettings || detail.game.score_mode !== "zero_sum"}>{savingSettings ? "正在保存" : "保存设置"}</Button></DialogActions>
    </Dialog>
    <Dialog open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} fullWidth maxWidth="xs"><DialogTitle sx={{ fontWeight: 900 }}>删除这把记录？</DialogTitle><DialogContent><Typography color="text.secondary">删除后累计积分会立即重新计算，且无法恢复。</Typography></DialogContent><DialogActions><Button onClick={() => setDeleteTarget(null)}>取消</Button><Button color="error" variant="contained" onClick={deleteRound}>删除</Button></DialogActions></Dialog>
    <Dialog open={settleOpen} onClose={() => !settling && setSettleOpen(false)} fullWidth maxWidth="xs"><DialogTitle sx={{ fontWeight: 900 }}>确认结算牌局？</DialogTitle><DialogContent><Typography color="text.secondary">结算后逐把记录将锁定，但可以重新开启继续编辑。</Typography></DialogContent><DialogActions><Button onClick={() => setSettleOpen(false)} disabled={settling}>继续记分</Button><Button variant="contained" color="secondary" onClick={settleGame} disabled={settling}>{settling ? "正在结算" : "确认结算"}</Button></DialogActions></Dialog>
    </Box>;
}
