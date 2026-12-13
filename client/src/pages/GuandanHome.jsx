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
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import GuandanGuide from "../components/guandan/GuandanGuide";
import { rankLabel } from "../utils/guandanCards";

const STATUS_META = {
    lobby: { label: "等待开局", color: "warning" },
    playing: { label: "进行中", color: "success" },
    completed: { label: "已结束", color: "default" },
};

export default function GuandanHome() {
    const navigate = useNavigate();
    const [games, setGames] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [turnSeconds, setTurnSeconds] = useState(30);
    const [loginOnly, setLoginOnly] = useState(false);
    const [creating, setCreating] = useState(false);
    const [createError, setCreateError] = useState("");
    const [guideOpen, setGuideOpen] = useState(() => {
        try { return window.localStorage.getItem("scorehub.guandan.guideCollapsed") !== "1"; } catch { return true; }
    });
    const [guideTab, setGuideTab] = useState("rules");

    const toggleGuide = () => {
        setGuideOpen(prev => {
            const next = !prev;
            try { window.localStorage.setItem("scorehub.guandan.guideCollapsed", next ? "0" : "1"); } catch { /* 忽略 */ }
            return next;
        });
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

    useEffect(() => {
        loadGames();
    }, [loadGames]);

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

    return (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 2, sm: 3 } }}>
            <Container maxWidth="md">
                <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "center" }} justifyContent="space-between" spacing={1.5} sx={{ mb: 2.5 }}>
                    <Box>
                        <Typography variant="h5" sx={{ fontWeight: 900, color: "#102033" }}>掼蛋</Typography>
                        <Typography sx={{ fontSize: 13.5, color: "#66758a", mt: 0.25 }}>
                            4 人两队线上对局，两副牌 108 张，打 2 起、进贡还贡接风、打过 A 获胜。
                        </Typography>
                    </Box>
                    <Button variant="contained" size="large" startIcon={<AddIcon />} onClick={() => { setCreateError(""); setCreateOpen(true); }}>
                        新建线上牌局
                    </Button>
                </Stack>

                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

                <GuandanGuide
                    open={guideOpen}
                    onToggle={toggleGuide}
                    tab={guideTab}
                    onTabChange={setGuideTab}
                    onCreate={() => { setCreateError(""); setCreateOpen(true); }}
                />

            {loading ? (
                <Box sx={{ display: "grid", placeItems: "center", py: 6 }}>
                    <CircularProgress />
                </Box>
            ) : games.length === 0 ? (
                <Paper sx={{ p: 4, textAlign: "center", borderRadius: 3, border: "1px dashed #cbd5e1" }}>
                    <Typography sx={{ fontWeight: 800, color: "#33445a", mb: 0.75 }}>还没有掼蛋牌局</Typography>
                    <Typography sx={{ fontSize: 13, color: "#66758a", mb: 2 }}>
                        点击上方“新建线上牌局”，可以邀请朋友坐下，也可以加电脑随时开打。
                    </Typography>
                    <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreateOpen(true)}>
                        新建线上牌局
                    </Button>
                </Paper>
            ) : (
                <Stack spacing={1.5}>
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
                                    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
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
