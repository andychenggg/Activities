import { useCallback, useEffect, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Collapse,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    Paper,
    Stack,
    Switch,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import EditNoteOutlinedIcon from "@mui/icons-material/EditNoteOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../api/api";
import { extractGuandanScoreError } from "../api/guandanScoreAdapter";
import GuandanGuide from "../components/guandan/GuandanGuide";
import CreateScoreRoomDialog from "../components/guandanScore/CreateScoreRoomDialog";
import { rankLabel } from "../utils/guandanCards";
import { aceRuleMeta, levelLabel } from "../utils/guandanScoreRules";
import { GUIDE_PREF_KEYS, readGuidePref, writeGuidePref } from "../utils/guidePref";

const STATUS_META = {
    lobby: { label: "等待开局", color: "warning" },
    playing: { label: "进行中", color: "success" },
    completed: { label: "已结束", color: "default" },
};

const SCORE_STATUS_META = {
    lobby: { label: "等待入座", color: "warning" },
    playing: { label: "记分中", color: "success" },
    finished: { label: "已结束", color: "default" },
};

export default function GuandanHome() {
    const navigate = useNavigate();
    const location = useLocation();
    const [modeFilter, setModeFilter] = useState("all");

    // 线上对局状态（保持既有行为不变）
    const [games, setGames] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [turnSeconds, setTurnSeconds] = useState(30);
    const [loginOnly, setLoginOnly] = useState(false);
    const [creating, setCreating] = useState(false);
    const [createError, setCreateError] = useState("");
    // 线下记分状态
    const [scoreRooms, setScoreRooms] = useState([]);
    const [scoreLoading, setScoreLoading] = useState(true);
    const [scoreError, setScoreError] = useState("");
    const [scoreCreateOpen, setScoreCreateOpen] = useState(false);
    const [scoreCreating, setScoreCreating] = useState(false);
    const [scoreCreateError, setScoreCreateError] = useState("");

    const [guidePref, setGuidePref] = useState(() => readGuidePref(GUIDE_PREF_KEYS.guandan));
    const [guideTab, setGuideTab] = useState("rules");
    const guideOpen = guidePref ?? (!loading && !scoreLoading && !error && !scoreError && games.length === 0 && scoreRooms.length === 0);

    const toggleGuide = () => {
        const next = !guideOpen;
        setGuidePref(next);
        writeGuidePref(GUIDE_PREF_KEYS.guandan, next);
    };

    const loadGames = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const { data } = await api.getGuandanGames();
            setGames(Array.isArray(data) ? data : []);
        } catch (err) {
            setError(err?.response?.data?.error || "加载掼蛋牌局失败");
        } finally {
            setLoading(false);
        }
    }, []);

    const loadScoreRooms = useCallback(async () => {
        setScoreLoading(true);
        setScoreError("");
        try {
            const { data } = await api.getGuandanScoreRooms();
            setScoreRooms(Array.isArray(data) ? data : []);
        } catch (err) {
            // 若后端尚未部署线下记分路由（404），保持静默不干扰线上对局列表
            if (err?.response?.status !== 404) {
                setScoreError(extractGuandanScoreError(err, "加载线下记分桌失败"));
            }
            setScoreRooms([]);
        } finally {
            setScoreLoading(false);
        }
    }, []);

    useEffect(() => {
        loadGames();
        loadScoreRooms();
    }, [loadGames, loadScoreRooms]);

    const handleCreate = async () => {
        if (creating) return;
        setCreating(true);
        setCreateError("");
        try {
            const { data } = await api.createGuandanOnlineGame({
                turnSeconds,
                allowGuests: !loginOnly,
            });
            try {
                window.localStorage.setItem(`scorehub:guandan-invite:${data.id}`, data.inviteToken);
            } catch { /* 隐私模式忽略 */ }
            setCreateOpen(false);
            navigate(`/games/guandan/online/${data.id}?invite=${encodeURIComponent(data.inviteToken)}`);
        } catch (err) {
            setCreateError(err?.response?.data?.error || "创建牌局失败");
        } finally {
            setCreating(false);
        }
    };

    const handleCreateScoreRoom = async ({ name, failARule }) => {
        if (scoreCreating) return;
        setScoreCreating(true);
        setScoreCreateError("");
        try {
            const { data } = await api.createGuandanScoreRoom({ name, failARule });
            const newId = data?.room?.id ?? data?.id;
            setScoreCreateOpen(false);
            const suffix = location.search || "";
            navigate(`/games/guandan/score/${newId}${suffix}`);
        } catch (err) {
            setScoreCreateError(extractGuandanScoreError(err, "创建线下记分桌失败"));
        } finally {
            setScoreCreating(false);
        }
    };

    const showOffline = modeFilter === "all" || modeFilter === "offline";
    const showOnline = modeFilter === "all" || modeFilter === "online";
    const bothEmpty = !loading && !scoreLoading && games.length === 0 && scoreRooms.length === 0;
    const scoreSuffix = location.search || "";

    return (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 2, sm: 3 } }}>
            <Container maxWidth="md">
                <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "center" }} justifyContent="space-between" spacing={1.5} sx={{ mb: 2.5 }}>
                    <Box>
                        <Typography variant="h5" sx={{ fontWeight: 900, color: "#102033" }}>掼蛋</Typography>
                        <Typography sx={{ fontSize: 13.5, color: "#66758a", mt: 0.25 }}>
                            线下实体牌手机记级、全桌确认；也能 4 人线上直接打，从打 2 升级打过 A。
                        </Typography>
                    </Box>
                    <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                        <Button
                            variant="contained"
                            size="large"
                            startIcon={<EditNoteOutlinedIcon />}
                            onClick={() => { setScoreCreateError(""); setScoreCreateOpen(true); }}
                            sx={{ flex: { xs: 1, sm: "none" }, bgcolor: "#b45309", "&:hover": { bgcolor: "#92400e" }, whiteSpace: "nowrap" }}
                        >
                            新建线下记分
                        </Button>
                        <Button
                            variant="outlined"
                            size="large"
                            startIcon={<AddIcon />}
                            onClick={() => { setCreateError(""); setCreateOpen(true); }}
                            sx={{ flex: { xs: 1, sm: "none" }, whiteSpace: "nowrap" }}
                        >
                            新建线上牌局
                        </Button>
                    </Stack>
                </Stack>

                {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
                {scoreError && <Alert severity="error" sx={{ mb: 1.5 }}>{scoreError}</Alert>}

                <GuandanGuide
                    open={guideOpen}
                    onToggle={toggleGuide}
                    tab={guideTab}
                    onTabChange={setGuideTab}
                    onCreate={() => { setCreateError(""); setCreateOpen(true); }}
                    onCreateOffline={() => { setScoreCreateError(""); setScoreCreateOpen(true); }}
                />

                {/* 模式筛选条 */}
                {!bothEmpty && (
                    <Box sx={{ mb: 2, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
                        <ToggleButtonGroup
                            exclusive
                            size="small"
                            value={modeFilter}
                            onChange={(_, val) => { if (val) setModeFilter(val); }}
                            aria-label="按模式筛选牌局"
                            sx={{ bgcolor: "#ffffff", "& .MuiToggleButton-root": { fontWeight: 800, px: 1.5 } }}
                        >
                            <ToggleButton value="all">全部（{scoreRooms.length + games.length}）</ToggleButton>
                            <ToggleButton value="offline">线下记分（{scoreRooms.length}）</ToggleButton>
                            <ToggleButton value="online">线上对局（{games.length}）</ToggleButton>
                        </ToggleButtonGroup>
                    </Box>
                )}

                {loading && scoreLoading ? (
                    <Box sx={{ display: "grid", placeItems: "center", py: 6 }}>
                        <CircularProgress />
                    </Box>
                ) : bothEmpty ? (
                    <Paper sx={{ p: 4, textAlign: "center", borderRadius: 3, border: "1px dashed #cbd5e1" }}>
                        <Typography sx={{ fontWeight: 800, color: "#33445a", mb: 0.75 }}>还没有掼蛋牌局</Typography>
                        <Typography sx={{ fontSize: 13, color: "#66758a", mb: 2 }}>
                            线下围坐打牌就建一桌「线下记分」，朋友不在身边就开一局「线上牌局」。
                        </Typography>
                        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} justifyContent="center">
                            <Button
                                variant="contained"
                                startIcon={<EditNoteOutlinedIcon />}
                                onClick={() => { setScoreCreateError(""); setScoreCreateOpen(true); }}
                                sx={{ bgcolor: "#b45309", "&:hover": { bgcolor: "#92400e" } }}
                            >
                                新建线下记分
                            </Button>
                            <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setCreateOpen(true)}>
                                新建线上牌局
                            </Button>
                        </Stack>
                    </Paper>
                ) : (
                    <Stack spacing={2.5}>
                        {/* 线下记分桌列表 */}
                        {showOffline && (
                            <Box>
                                <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.25 }}>
                                    <Typography sx={{ fontWeight: 900, fontSize: 15.5, color: "#102033" }}>
                                        线下记分桌（{scoreRooms.length}）
                                    </Typography>
                                </Stack>
                                {scoreRooms.length === 0 ? (
                                    <Paper elevation={0} sx={{ p: 2.5, textAlign: "center", borderRadius: 2.5, border: "1px dashed #e5cfa6", bgcolor: "#fffdf8" }}>
                                        <Typography sx={{ fontSize: 13, color: "#66758a", mb: 1.25 }}>
                                            还没有线下记分桌，点击下方新建一桌，扫码或发链接即可和牌友一起记级。
                                        </Typography>
                                        <Button
                                            size="small"
                                            variant="contained"
                                            startIcon={<EditNoteOutlinedIcon />}
                                            onClick={() => { setScoreCreateError(""); setScoreCreateOpen(true); }}
                                            sx={{ bgcolor: "#b45309", "&:hover": { bgcolor: "#92400e" } }}
                                        >
                                            新建线下记分
                                        </Button>
                                    </Paper>
                                ) : (
                                    <Stack spacing={1.25}>
                                        {scoreRooms.map(room => {
                                            const meta = SCORE_STATUS_META[room.status] || { label: room.status, color: "default" };
                                            const ruleMeta = aceRuleMeta(room.failARule);
                                            const cur = room.currentRound;
                                            return (
                                                <Paper
                                                    key={`score-${room.id}`}
                                                    elevation={0}
                                                    sx={{
                                                        p: 2,
                                                        borderRadius: 2.5,
                                                        border: "1px solid #f0dec0",
                                                        borderLeft: "4px solid #b45309",
                                                        bgcolor: "#ffffff",
                                                        display: "flex",
                                                        flexDirection: { xs: "column", sm: "row" },
                                                        alignItems: { xs: "stretch", sm: "center" },
                                                        justifyContent: "space-between",
                                                        gap: 1.5,
                                                    }}
                                                >
                                                    <Box sx={{ minWidth: 0, cursor: "pointer" }} onClick={() => navigate(`/games/guandan/score/${room.id}${scoreSuffix}`)}>
                                                        <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                                                            <Chip size="small" label="线下记分" sx={{ height: 22, fontSize: 11, fontWeight: 900, bgcolor: "#fef3c7", color: "#92400e" }} />
                                                            <Typography sx={{ fontWeight: 900, fontSize: 16, color: "#102033" }}>{room.name}</Typography>
                                                            <Chip size="small" label={meta.label} color={meta.color} sx={{ fontWeight: 700 }} />
                                                            <Chip size="small" label={ruleMeta.shortLabel} variant="outlined" sx={{ fontSize: 11 }} />
                                                            {room.isOwner === false && <Chip size="small" label="参与" variant="outlined" />}
                                                        </Stack>
                                                        <Typography sx={{ fontSize: 13, color: "#475569", mt: 0.75 }}>
                                                            {room.status === "lobby"
                                                                ? `大厅等待中 · 已入座 ${room.seatCount || 0}/4 人`
                                                                : cur
                                                                    ? `第 ${cur.roundNumber} 局（共 ${room.roundCount || cur.roundNumber} 局） · 甲队 ${levelLabel(cur.team0Level)} 级 / 乙队 ${levelLabel(cur.team1Level)} 级${cur.winnerTeam !== null && cur.winnerTeam !== undefined ? ` · ${cur.winnerTeam === 0 ? "甲队" : "乙队"}过 A` : ""}`
                                                                    : `共打 ${room.roundCount || 0} 局`}
                                                        </Typography>
                                                    </Box>
                                                    <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ flexShrink: 0 }}>
                                                        <Button
                                                            variant={room.status === "finished" ? "outlined" : "contained"}
                                                            onClick={() => navigate(`/games/guandan/score/${room.id}${scoreSuffix}`)}
                                                            sx={room.status === "finished" ? {} : { bgcolor: "#b45309", "&:hover": { bgcolor: "#92400e" } }}
                                                        >
                                                            {room.status === "finished" ? "查看战绩" : "进入记分桌"}
                                                        </Button>
                                                    </Stack>
                                                </Paper>
                                            );
                                        })}
                                    </Stack>
                                )}
                            </Box>
                        )}

                        {/* 线上对局列表（完整保留既有行为与样式） */}
                        {showOnline && (
                            <Box>
                                <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.25 }}>
                                    <Typography sx={{ fontWeight: 900, fontSize: 15.5, color: "#102033" }}>
                                        线上对局（{games.length}）
                                    </Typography>
                                </Stack>
                                {games.length === 0 ? (
                                    <Paper elevation={0} sx={{ p: 2.5, textAlign: "center", borderRadius: 2.5, border: "1px dashed #cbd5e1" }}>
                                        <Typography sx={{ fontSize: 13, color: "#66758a", mb: 1.25 }}>
                                            还没有线上对局，点下方按钮可以邀请朋友坐下或加电脑补位开打。
                                        </Typography>
                                        <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={() => setCreateOpen(true)}>
                                            新建线上牌局
                                        </Button>
                                    </Paper>
                                ) : (
                                    <Stack spacing={1.25}>
                                        {games.map(game => {
                                            const meta = STATUS_META[game.status] || { label: game.status, color: "default" };
                                            const levels = game.team_levels || [2, 2];
                                            return (
                                                <Paper
                                                    key={game.id}
                                                    sx={{
                                                        p: 2,
                                                        borderRadius: 2.5,
                                                        border: "1px solid #dfe7f0",
                                                        display: "flex",
                                                        flexDirection: { xs: "column", sm: "row" },
                                                        alignItems: { xs: "stretch", sm: "center" },
                                                        justifyContent: "space-between",
                                                        gap: 1.5,
                                                    }}
                                                >
                                                    <Box sx={{ minWidth: 0, cursor: "pointer" }} onClick={() => navigate(`/games/guandan/${game.id}`)}>
                                                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                                                            <Chip size="small" label="线上对局" color="primary" variant="outlined" sx={{ height: 22, fontSize: 11, fontWeight: 800 }} />
                                                            <Typography sx={{ fontWeight: 900, fontSize: 16, color: "#102033" }}>{game.name}</Typography>
                                                            <Chip size="small" label={meta.label} color={meta.color} sx={{ fontWeight: 700 }} />
                                                            {!game.is_owner && <Chip size="small" label="参与" variant="outlined" />}
                                                        </Stack>
                                                        <Typography sx={{ fontSize: 13, color: "#475569", mt: 0.75 }}>
                                                            甲队 {rankLabel(levels[0])} 级 · 乙队 {rankLabel(levels[1])} 级 · 已打 {game.hand_count || 0} 把
                                                            {game.winner_team !== null && game.winner_team !== undefined ? ` · ${game.winner_team === 0 ? "甲队" : "乙队"}获胜` : ""}
                                                        </Typography>
                                                    </Box>
                                                    <Stack direction="row" spacing={1} justifyContent="flex-end">
                                                        <Button variant="outlined" onClick={() => navigate(`/games/guandan/${game.id}`)}>
                                                            详情
                                                        </Button>
                                                        {game.status !== "completed" && (
                                                            <Button variant="contained" onClick={() => navigate(`/games/guandan/online/${game.id}`)}>
                                                                进入牌桌
                                                            </Button>
                                                        )}
                                                    </Stack>
                                                </Paper>
                                            );
                                        })}
                                    </Stack>
                                )}
                            </Box>
                        )}
                    </Stack>
                )}

                {/* 线下记分新建弹窗 */}
                <CreateScoreRoomDialog
                    open={scoreCreateOpen}
                    onClose={() => setScoreCreateOpen(false)}
                    onSubmit={handleCreateScoreRoom}
                    creating={scoreCreating}
                    error={scoreCreateError}
                />

                {/* 线上牌局新建弹窗（完整保留既有行为与控件文案） */}
                <Dialog open={createOpen} onClose={() => !creating && setCreateOpen(false)} fullWidth maxWidth="xs">
                    <DialogTitle sx={{ fontWeight: 900 }}>新建线上牌局</DialogTitle>
                    <DialogContent>
                        <Stack spacing={1.5} sx={{ pt: 0.5 }}>
                            <Typography sx={{ fontSize: 13, color: "#66758a" }}>
                                创建后自动入座 1 号位（甲队），在大厅可以邀请朋友或加电脑补位。
                            </Typography>
                            {createError && <Alert severity="error">{createError}</Alert>}
                            <Button
                                size="small"
                                variant="text"
                                endIcon={advancedOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                                onClick={() => setAdvancedOpen(v => !v)}
                                sx={{ alignSelf: "flex-start", px: 0 }}
                            >
                                高级设置
                            </Button>
                            <Collapse in={advancedOpen}>
                                <Stack spacing={1.5} sx={{ p: 1.5, borderRadius: 2, bgcolor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                                    <Box>
                                        <Typography sx={{ fontSize: 13, fontWeight: 700, mb: 0.75 }}>出牌时限</Typography>
                                        <ToggleButtonGroup
                                            exclusive
                                            size="small"
                                            value={turnSeconds}
                                            onChange={(_, val) => { if (val) setTurnSeconds(val); }}
                                            fullWidth
                                        >
                                            <ToggleButton value={15}>15 秒</ToggleButton>
                                            <ToggleButton value={30}>30 秒</ToggleButton>
                                            <ToggleButton value={60}>60 秒</ToggleButton>
                                        </ToggleButtonGroup>
                                    </Box>
                                    <FormControlLabel
                                        control={<Switch checked={loginOnly} onChange={e => setLoginOnly(e.target.checked)} />}
                                        label={<Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>仅登录用户可坐下</Typography>}
                                    />
                                </Stack>
                            </Collapse>
                        </Stack>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setCreateOpen(false)} disabled={creating}>取消</Button>
                        <Button variant="contained" disabled={creating} onClick={handleCreate}>
                            {creating ? "创建中..." : "创建并进入牌桌"}
                        </Button>
                    </DialogActions>
                </Dialog>
            </Container>
        </Box>
    );
}
