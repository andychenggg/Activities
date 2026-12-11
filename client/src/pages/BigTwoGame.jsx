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
    Paper,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import ElectricBoltOutlinedIcon from "@mui/icons-material/ElectricBoltOutlined";
import LinkOutlinedIcon from "@mui/icons-material/LinkOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import ReplayIcon from "@mui/icons-material/Replay";
import { BigTwoIcon } from "../components/GameIcons";
import WarningAmberOutlinedIcon from "@mui/icons-material/WarningAmberOutlined";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/api";
import BigTwoRulesDialog from "../components/bigTwo/BigTwoRulesDialog";
import { computeBigTwoPenalty } from "../utils/bigTwoScoring";

const numberText = (value) => new Intl.NumberFormat("zh-CN").format(Number(value || 0));
const RANK_STYLES = [
    { color: "#197444", tint: "#e9f8ef", border: "#72c993" },
    { color: "#0f67c7", tint: "#eaf3ff", border: "#75b5f3" },
    { color: "#8a6500", tint: "#fff8dc", border: "#e6c85c" },
    { color: "#b33d2a", tint: "#fff0ec", border: "#ee9d8c" },
];

function RoundFlags({ result, scoreMode }) {
    if (scoreMode !== "rules") return null;
    return (
        <Stack direction="row" spacing={0.3} justifyContent="center" flexWrap="wrap" sx={{ mt: 0.3, minHeight: 16 }}>
            {Number(result.caught_twos) > 0 && <Box component="span" sx={{ px: 0.45, py: 0.1, borderRadius: "4px", fontSize: 9, lineHeight: 1.4, bgcolor: "#fff0ec", color: "#b33d2a", whiteSpace: "nowrap" }}>{`2×${result.caught_twos}`}</Box>}
            {result.threshold && <Box component="span" sx={{ px: 0.45, py: 0.1, borderRadius: "4px", fontSize: 9, lineHeight: 1.4, bgcolor: "#fff8dc", color: "#8a6500", whiteSpace: "nowrap" }}>{`${result.threshold}+`}</Box>}
        </Stack>
    );
}

function EmptyRoundResults(players) {
    return players.map(player => ({ playerId: player.id, remainingCards: "", caughtTwos: 0 }));
}

export default function BigTwoGame() {
    const navigate = useNavigate();
    const { gameId } = useParams();
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [recordOpen, setRecordOpen] = useState(false);
    const [editingRound, setEditingRound] = useState(null);
    const [recordResults, setRecordResults] = useState([]);
    const [saving, setSaving] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [settleOpen, setSettleOpen] = useState(false);
    const [settling, setSettling] = useState(false);
    const [shareMessage, setShareMessage] = useState(null);
    const [rulesOpen, setRulesOpen] = useState(false);

    const loadGame = useCallback(async () => {
        setError("");
        try {
            const { data } = await api.getBigTwoGame(gameId);
            setDetail(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "牌局加载失败，请稍后重试。");
        } finally {
            setLoading(false);
        }
    }, [gameId]);

    useEffect(() => { loadGame(); }, [loadGame]);

    const isRules = detail?.game.score_mode === "rules";
    const isSettled = detail?.game.status === "settled";
    // 线上对局的记录由系统自动生成：只读，不能手动改、结算或重开
    const isOnline = detail?.game.play_mode === "online";
    const locked = isSettled || isOnline;
    const playerById = useMemo(() => new Map((detail?.players || []).map(player => [player.id, player])), [detail]);
    const settlementHighlights = useMemo(() => {
        const summary = detail?.summary || [];
        if (summary.length === 0) return [];
        const highest = summary.reduce((best, item) => (
            Number(item.highest_penalty?.penalty || 0) > Number(best.highest_penalty?.penalty || 0) ? item : best
        ), summary[0]);
        const captured = summary.reduce((best, item) => Number(item.twos_captured) > Number(best.twos_captured) ? item : best, summary[0]);
        const caught = summary.reduce((best, item) => Number(item.caught_twos) > Number(best.caught_twos) ? item : best, summary[0]);
        return [
            { label: "本局 MVP", name: summary[0].name, value: `${numberText(summary[0].total_penalty)} 罚分`, color: "#197444", tint: "#e9f8ef", icon: <WorkspacePremiumOutlinedIcon /> },
            { label: "单把最重", name: highest.name, value: `${numberText(highest.highest_penalty?.penalty || 0)} 分`, color: "#b33d2a", tint: "#fff0ec", icon: <ElectricBoltOutlinedIcon /> },
            { label: "收 2 最多", name: captured.name, value: `${captured.twos_captured} 张`, color: "#0f67c7", tint: "#eaf3ff", icon: <BigTwoIcon /> },
            { label: "被抓 2 最多", name: caught.name, value: `${caught.caught_twos} 张`, color: "#8a6500", tint: "#fff8dc", icon: <WarningAmberOutlinedIcon /> },
        ];
    }, [detail]);

    const openRecord = (round = null) => {
        setEditingRound(round);
        setRecordResults(round
            ? round.results.map(result => ({ playerId: result.player_id, remainingCards: result.remaining_cards, caughtTwos: result.caught_twos }))
            : EmptyRoundResults(detail.players));
        setRecordOpen(true);
    };

    const updateResult = (playerId, field, value) => {
        setRecordResults(current => current.map(result => result.playerId === playerId ? { ...result, [field]: value } : result));
    };

    const saveRound = async () => {
        if (saving) return;
        setSaving(true);
        setError("");
        const results = recordResults.map(result => ({
            playerId: result.playerId,
            remainingCards: Number(result.remainingCards),
            caughtTwos: isRules ? Number(result.caughtTwos) : 0,
        }));
        try {
            if (editingRound) await api.updateBigTwoRound(gameId, editingRound.id, results);
            else await api.addBigTwoRound(gameId, results);
            setRecordOpen(false);
            await loadGame();
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "记录保存失败，请检查输入后重试。");
        } finally {
            setSaving(false);
        }
    };

    const deleteRound = async () => {
        if (!deleteTarget) return;
        try {
            await api.deleteBigTwoRound(gameId, deleteTarget.id);
            setDeleteTarget(null);
            await loadGame();
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "删除记录失败，请稍后重试。");
        }
    };

    const settleGame = async () => {
        setSettling(true);
        try {
            await api.settleBigTwoGame(gameId);
            setSettleOpen(false);
            await loadGame();
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "结算失败，请稍后重试。");
        } finally {
            setSettling(false);
        }
    };

    const reopenGame = async () => {
        try {
            await api.reopenBigTwoGame(gameId);
            await loadGame();
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "重新开启失败，请稍后重试。");
        }
    };

    const sharePlayer = async (player) => {
        try {
            const { data } = await api.createBigTwoSummaryShare(gameId, player.player_id);
            const link = `${window.location.origin}/games/big-two/summary/${data.token}`;
            await navigator.clipboard?.writeText(link);
            setShareMessage({ severity: "success", text: `${player.name} 的战绩链接已生成并复制，30 天内有效。` });
        } catch {
            setShareMessage({ severity: "error", text: "战绩链接生成失败，请稍后重试。" });
        }
    };

    const openSettlement = () => {
        setShareMessage(null);
        setSettleOpen(true);
    };

    if (loading) return <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}><CircularProgress /></Box>;
    if (!detail) return <Box sx={{ flex: 1, p: 3 }}><Alert severity="error">{error || "牌局不存在"}</Alert></Box>;

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 2, md: 4 } }}>
            <Container maxWidth="lg">
                <Stack direction="row" alignItems="flex-start" justifyContent="space-between" spacing={2} sx={{ mb: 2.5 }}>
                    <Stack direction="row" spacing={1} alignItems="flex-start" sx={{ minWidth: 0 }}>
                        <Tooltip title="返回牌局列表"><IconButton onClick={() => navigate("/games/big-two")}><ArrowBackIcon /></IconButton></Tooltip>
                        <Box sx={{ minWidth: 0 }}>
                            <Stack direction="row" spacing={1} alignItems="center"><Typography component="h1" variant="h5" sx={{ fontWeight: 900 }} noWrap>{detail.game.name}</Typography><Chip size="small" label={isSettled ? "已结算" : "进行中"} color={isSettled ? "success" : "secondary"} /></Stack>
                            <Stack direction="row" alignItems="center" spacing={0.5} sx={{ mt: 0.45, minWidth: 0 }}><Typography noWrap sx={{ color: "#66758a", fontSize: 13, minWidth: 0 }}>{detail.players.map(player => player.name).join(" / ")} · {detail.game.score_mode === "rules" ? "规则记分" : "手动张数"}</Typography><Button size="small" color="secondary" startIcon={<HelpOutlineIcon />} onClick={() => setRulesOpen(true)} sx={{ flexShrink: 0, minWidth: 0, px: 0.75, py: 0, fontSize: 12 }}>怎么记分</Button></Stack>
                        </Box>
                    </Stack>
                    {isOnline ? (!isSettled && <Button variant="contained" color="secondary" onClick={() => navigate(`/games/big-two/online/${gameId}`)} sx={{ flexShrink: 0, whiteSpace: "nowrap" }}>回到牌桌</Button>) : isSettled ? <Button variant="outlined" startIcon={<ReplayIcon />} onClick={reopenGame} sx={{ flexShrink: 0, whiteSpace: "nowrap" }}>重新开启</Button> : <Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={() => openRecord()} sx={{ flexShrink: 0, whiteSpace: "nowrap" }}>新增一把</Button>}
                </Stack>

                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

                <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", p: { xs: 1.25, sm: 2 }, mb: 2.5 }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 0.75, pb: 1.5 }}><Typography sx={{ fontWeight: 900 }}>累计罚分</Typography><Typography sx={{ color: "#66758a", fontSize: 13 }}>{detail.rounds.length} 把</Typography></Stack>
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: `repeat(${detail.players.length}, minmax(0, 1fr))` }, gap: 1 }}>
                        {detail.summary.map(item => {
                            const style = RANK_STYLES[item.rank - 1] || RANK_STYLES[3];
                            return <Box key={item.player_id} sx={{ px: 1.25, py: 1.05, bgcolor: style.tint, borderRadius: "6px", borderTop: `3px solid ${style.border}`, minWidth: 0 }}>
                                <Typography noWrap sx={{ fontSize: 11, color: style.color, fontWeight: 900 }}>#{item.rank} {item.name}</Typography>
                                <Typography sx={{ mt: 0.2, fontSize: 24, lineHeight: 1.15, fontWeight: 900, color: "#102033" }}>{numberText(item.total_penalty)}</Typography>
                                <Typography noWrap sx={{ mt: 0.45, fontSize: 9.5, color: "#66758a" }}>胜 {item.wins} 把 · 均罚 {numberText(item.average_penalty)}</Typography>
                            </Box>;
                        })}
                    </Box>
                </Paper>

                <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 2, py: 1.5, borderBottom: "1px solid #dfe7f0" }}>
                        <Typography sx={{ fontWeight: 900 }}>逐把记录</Typography>
                        {locked && <Stack direction="row" spacing={0.65} alignItems="center" sx={{ color: "#66758a" }}><LockOutlinedIcon fontSize="small" /><Typography sx={{ fontSize: 12 }}>{isOnline ? "线上对局自动记录" : "重新开启后可编辑"}</Typography></Stack>}
                    </Stack>
                    {detail.rounds.length === 0 ? <Box sx={{ px: 3, py: 6, textAlign: "center", color: "#66758a" }}>{isOnline ? "还没有打完的一把。每把打完会自动记在这里。" : "还没有记录。打完第一把后点右上角「新增一把」，填每人剩几张就行。"}</Box> : <Box sx={{ width: "100%" }}>
                        <Box sx={{ width: "100%", minWidth: 0 }}>
                            <Box sx={{ display: "grid", gridTemplateColumns: { xs: `34px repeat(${detail.players.length}, minmax(0, 1fr)) 48px`, sm: `62px repeat(${detail.players.length}, minmax(90px, 1fr)) 84px` }, gap: 0, bgcolor: "#f7f9fc", borderBottom: "1px solid #dfe7f0" }}>
                                <Box sx={{ px: { xs: 0.5, sm: 1.25 }, py: 1.1, fontSize: { xs: 10, sm: 12 }, fontWeight: 800, color: "#66758a" }}>把</Box>
                                {detail.players.map(player => <Box key={player.id} sx={{ minWidth: 0, px: 0.3, py: 1.1, textAlign: "center", fontSize: { xs: 10, sm: 12 }, fontWeight: 800, color: "#66758a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{player.name}</Box>)}
                                <Box />
                            </Box>
                            {detail.rounds.map(round => <Box key={round.id} sx={{ display: "grid", gridTemplateColumns: { xs: `34px repeat(${detail.players.length}, minmax(0, 1fr)) 48px`, sm: `62px repeat(${detail.players.length}, minmax(90px, 1fr)) 84px` }, alignItems: "center", borderBottom: "1px solid #edf1f5", "&:last-child": { borderBottom: 0 } }}>
                                <Typography sx={{ px: { xs: 0.5, sm: 1.25 }, py: 1, fontWeight: 900, fontSize: { xs: 11, sm: 13 } }}>#{round.round_number}</Typography>
                                {detail.players.map(player => {
                                    const result = round.results.find(item => item.player_id === player.id);
                                    return <Box key={player.id} sx={{ minWidth: 0, px: { xs: 0.2, sm: 1 }, py: 0.8, textAlign: "center" }}><Typography sx={{ fontWeight: 900, fontSize: { xs: 15, sm: 16 }, whiteSpace: "nowrap" }}>{result.remaining_cards}<Box component="span" sx={{ ml: 0.15, fontSize: { xs: 9, sm: 11 }, color: "#66758a", fontWeight: 700 }}>张</Box></Typography><RoundFlags result={result} scoreMode={detail.game.score_mode} /><Typography sx={{ mt: 0.25, color: "#66758a", fontSize: { xs: 9, sm: 11 }, whiteSpace: "nowrap" }}>罚{numberText(result.penalty)}</Typography></Box>;
                                })}
                                <Stack direction={{ xs: "column", sm: "row" }} spacing={0} alignItems="center" justifyContent="center"><Tooltip title="编辑这把"><span><IconButton size="small" disabled={locked} onClick={() => openRecord(round)} sx={{ p: { xs: 0.35, sm: 0.6 } }}><EditOutlinedIcon sx={{ fontSize: { xs: 16, sm: 20 } }} /></IconButton></span></Tooltip><Tooltip title="删除这把"><span><IconButton size="small" color="error" disabled={locked} onClick={() => setDeleteTarget(round)} sx={{ p: { xs: 0.35, sm: 0.6 } }}><DeleteOutlineIcon sx={{ fontSize: { xs: 16, sm: 20 } }} /></IconButton></span></Tooltip></Stack>
                            </Box>
                            )}
                        </Box>
                    </Box>}
                </Paper>

                <Box sx={{ mt: 2.5, display: "flex", justifyContent: "flex-end" }}><Button variant="contained" color="secondary" onClick={openSettlement}>{isSettled || isOnline ? "查看结算" : "结算牌局"}</Button></Box>
            </Container>

            <BigTwoRulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} scoreMode={detail.game.score_mode} rules={detail.game.rules} />
            <Dialog open={recordOpen} onClose={() => !saving && setRecordOpen(false)} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "8px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>{editingRound ? `编辑第 ${editingRound.round_number} 把` : "新增一把"}</DialogTitle>
                <DialogContent dividers>
                    <Typography sx={{ mb: 1.25, fontSize: 12.5, color: "#66758a" }}>
                        填每人这把结束时手里剩几张，出完牌的人填 0。{isRules && "「被抓2」填剩下的牌里有几张 2。"}
                    </Typography>
                    <Stack spacing={1.25} sx={{ pt: 0.5 }}>
                        {recordResults.map(result => {
                            const player = playerById.get(result.playerId);
                            const preview = result.remainingCards === "" ? null : computeBigTwoPenalty(result, detail.game.score_mode, detail.game.rules);
                            return <Stack key={result.playerId} direction="row" spacing={1} alignItems="center"><Box sx={{ width: 56, flexShrink: 0, minWidth: 0 }}><Typography sx={{ fontWeight: 800 }} noWrap>{player?.name}</Typography><Typography sx={{ fontSize: 11, fontWeight: 800, color: preview?.penalty === 0 ? "#197444" : "#b33d2a", minHeight: 16 }} noWrap>{preview ? (preview.penalty === 0 ? "赢了这把" : `罚 ${numberText(preview.penalty)} 分`) : ""}</Typography></Box><TextField label="剩余张数" type="number" size="small" value={result.remainingCards} onChange={(event) => updateResult(result.playerId, "remainingCards", event.target.value)} inputProps={{ min: 0, max: 999 }} sx={{ flex: 1 }} />{isRules && <TextField label="被抓2" type="number" size="small" value={result.caughtTwos} onChange={(event) => updateResult(result.playerId, "caughtTwos", event.target.value)} inputProps={{ min: 0, max: 4 }} sx={{ width: 94 }} />}</Stack>;
                        })}
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ p: 2 }}><Button onClick={() => setRecordOpen(false)} disabled={saving}>取消</Button><Button variant="contained" color="secondary" onClick={saveRound} disabled={saving}>{saving ? "正在保存" : "保存记录"}</Button></DialogActions>
            </Dialog>

            <Dialog open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} fullWidth maxWidth="xs"><DialogTitle sx={{ fontWeight: 900 }}>删除这把记录？</DialogTitle><DialogContent><Typography color="text.secondary">删除后累计罚分会立即重新计算，且无法恢复。</Typography></DialogContent><DialogActions><Button onClick={() => setDeleteTarget(null)}>取消</Button><Button color="error" variant="contained" onClick={deleteRound}>删除</Button></DialogActions></Dialog>

            <Dialog open={settleOpen} onClose={() => !settling && setSettleOpen(false)} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "8px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>{locked ? "牌局结算" : "确认结算牌局"}</DialogTitle>
                <DialogContent dividers>
                    {shareMessage && <Alert severity={shareMessage.severity} sx={{ mb: 1.5 }} onClose={() => setShareMessage(null)}>{shareMessage.text}</Alert>}
                    <Typography sx={{ color: "#66758a", mb: 1.25, fontSize: 13 }}>罚分越低排名越靠前。点击链接图标可生成并复制玩家专属战绩。</Typography>

                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.8, mb: 1.5 }}>
                        {settlementHighlights.map(({ label, name, value, color, tint, icon }) => <Box key={label} sx={{ minWidth: 0, px: 1.1, py: 0.9, bgcolor: tint, borderRadius: "6px", display: "grid", gridTemplateColumns: "28px minmax(0, 1fr)", alignItems: "center", gap: 0.65 }}>
                            <Box sx={{ color, height: 21, "& svg": { fontSize: 21 } }}>{icon}</Box>
                            <Box sx={{ minWidth: 0 }}><Typography sx={{ color, fontSize: 10, fontWeight: 900 }}>{label}</Typography><Stack direction="row" spacing={0.5} alignItems="baseline"><Typography noWrap sx={{ fontWeight: 900, fontSize: 13 }}>{name}</Typography><Typography noWrap sx={{ color: "#66758a", fontSize: 10 }}>{value}</Typography></Stack></Box>
                        </Box>)}
                    </Box>

                    <Box sx={{ border: "1px solid #dfe7f0", borderRadius: "6px", overflow: "hidden" }}>
                        <Box sx={{ display: "grid", gridTemplateColumns: "minmax(90px, 1.4fr) repeat(5, minmax(34px, .62fr)) 34px", alignItems: "center", bgcolor: "#f7f9fc", color: "#66758a", borderBottom: "1px solid #dfe7f0" }}>
                            {['玩家', '总罚', '均罚', '胜', '收2', '被2', ''].map(label => <Typography key={label || 'link'} sx={{ px: 0.35, py: 0.75, textAlign: label === '玩家' ? "left" : "center", fontSize: 9, fontWeight: 900 }}>{label}</Typography>)}
                        </Box>
                        {detail.summary.map(item => <Box key={item.player_id} sx={{ display: "grid", gridTemplateColumns: "minmax(90px, 1.4fr) repeat(5, minmax(34px, .62fr)) 34px", alignItems: "center", borderBottom: "1px solid #edf1f5", "&:last-child": { borderBottom: 0 } }}>
                            <Box sx={{ minWidth: 0, px: 0.7, py: 0.8 }}><Typography noWrap sx={{ fontWeight: 900, fontSize: 12 }}><Box component="span" sx={{ color: "#e04f36", mr: 0.4 }}>#{item.rank}</Box>{item.name}</Typography><Typography noWrap sx={{ mt: 0.15, color: "#8491a3", fontSize: 8.5 }}>大牌 {item.over_limit_count} 次 · 峰值 {numberText(item.highest_penalty?.penalty || 0)}</Typography></Box>
                            {[item.total_penalty, item.average_penalty, item.wins, item.twos_captured, item.caught_twos].map((value, index) => <Typography key={index} sx={{ px: 0.2, textAlign: "center", fontWeight: index === 0 ? 900 : 700, fontSize: index === 0 ? 12 : 10, color: index === 0 ? "#102033" : "#66758a" }}>{numberText(value)}</Typography>)}
                            <Tooltip title={`生成并复制 ${item.name} 的战绩链接`}><IconButton size="small" disabled={detail.is_owner === false} onClick={() => sharePlayer(item)} aria-label={`生成并复制 ${item.name} 的战绩链接`} sx={{ p: 0.5 }}><LinkOutlinedIcon sx={{ fontSize: 18 }} /></IconButton></Tooltip>
                        </Box>)}
                    </Box>
                </DialogContent>
                <DialogActions sx={{ p: 2 }}><Button onClick={() => setSettleOpen(false)}>{locked ? "返回牌局" : "继续记分"}</Button>{!locked && <Button variant="contained" color="secondary" onClick={settleGame} disabled={settling}>{settling ? "正在结算" : "确认结算"}</Button>}</DialogActions>
            </Dialog>
        </Box>
    );
}
