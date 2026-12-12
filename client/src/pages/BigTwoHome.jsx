import { useCallback, useEffect, useMemo, useState } from "react";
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
    InputAdornment,
    MenuItem,
    Paper,
    Stack,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
    useMediaQuery,
    useTheme,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { BigTwoIcon } from "../components/GameIcons";
import EditNoteOutlinedIcon from "@mui/icons-material/EditNoteOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import LocalFireDepartmentOutlinedIcon from "@mui/icons-material/LocalFireDepartmentOutlined";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import SearchIcon from "@mui/icons-material/Search";
import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import TuneOutlinedIcon from "@mui/icons-material/TuneOutlined";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import SiteFooter from "../components/SiteFooter";
import BigTwoGuide from "../components/bigTwo/BigTwoGuide";
import { PenaltyExampleVisual } from "../components/bigTwo/BigTwoVisuals";
import { BIG_TWO_DEFAULT_RULES, describeBigTwoRules } from "../utils/bigTwoScoring";

const DEFAULT_RULES = BIG_TWO_DEFAULT_RULES;
const GUIDE_COLLAPSED_KEY = "scorehub.bigTwo.guideCollapsed";
const TWO_RULE_HINTS = {
    double: "剩 1 张 2 ×2，剩 2 张 ×4，压着大牌不出会罚得很重。",
    add_multiplier: "剩 1 张 2 ×2，剩 2 张 ×3，比翻倍温和。",
    add_cards: "不乘倍率，每张 2 当作多剩几张牌来算。",
};

const readGuidePref = () => {
    try {
        const value = window.localStorage.getItem(GUIDE_COLLAPSED_KEY);
        return value === null ? null : value === "0";
    } catch {
        return null;
    }
};

const sameRules = (scoreMode, rules) => scoreMode === "rules"
    && rules.twoRule === DEFAULT_RULES.twoRule
    && [8, 10, 13].every(threshold => Number(rules.thresholds[threshold]) === DEFAULT_RULES.thresholds[threshold]);

const dateText = (value) => new Intl.DateTimeFormat("zh-CN", {
    year: "numeric", month: "short", day: "numeric",
}).format(new Date(value));

export default function BigTwoHome() {
    const navigate = useNavigate();
    const theme = useTheme();
    const mobileDialog = useMediaQuery(theme.breakpoints.down("sm"));
    const [games, setGames] = useState([]);
    const [loading, setLoading] = useState(true);
    const [listError, setListError] = useState("");
    const [createError, setCreateError] = useState("");
    const [query, setQuery] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const [creating, setCreating] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [guidePref, setGuidePref] = useState(readGuidePref);
    const [createMode, setCreateMode] = useState("offline");
    const [guideTab, setGuideTab] = useState("offline");
    const [onlineForm, setOnlineForm] = useState({ turnSeconds: 30, allowGuests: true });
    const [form, setForm] = useState({
        name: "锄大D牌局",
        playerCount: 4,
        playerNames: ["玩家 1", "玩家 2", "玩家 3", "玩家 4"],
        scoreMode: "rules",
        rules: DEFAULT_RULES,
    });

    const loadGames = useCallback(async (search = "") => {
        setListError("");
        try {
            const { data } = await api.getBigTwoGames(search.trim());
            setGames(data);
        } catch (requestError) {
            const status = requestError?.response?.status;
            setListError(status === 404
                ? "当前开发后端尚未加载锄大D接口，请重启开发环境。"
                : "牌局列表加载失败，请稍后重试。");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { loadGames(""); }, [loadGames]);

    useEffect(() => {
        const timer = window.setTimeout(() => loadGames(query), 220);
        return () => window.clearTimeout(timer);
    }, [query, loadGames]);

    const openCreate = () => {
        setForm({
            name: "锄大D牌局",
            playerCount: 4,
            playerNames: ["玩家 1", "玩家 2", "玩家 3", "玩家 4"],
            scoreMode: "rules",
            rules: { ...DEFAULT_RULES, thresholds: { ...DEFAULT_RULES.thresholds } },
        });
        setOnlineForm({ turnSeconds: 30, allowGuests: true });
        setCreateError("");
        setAdvancedOpen(false);
        setCreateOpen(true);
    };

    const updatePlayerCount = (playerCount) => {
        const names = Array.from({ length: playerCount }, (_, index) => form.playerNames[index] || `玩家 ${index + 1}`);
        setForm(current => ({ ...current, playerCount, playerNames: names }));
    };

    const updateRule = (key, value) => setForm(current => ({
        ...current,
        rules: { ...current.rules, [key]: value },
    }));

    const createGame = async () => {
        if (creating) return;
        setCreating(true);
        setCreateError("");
        try {
            if (createMode === "online") {
                const { data } = await api.createBigTwoOnlineGame({ ...onlineForm, scoreMode: form.scoreMode, rules: form.rules });
                navigate(`/games/big-two/online/${data.id}?invite=${encodeURIComponent(data.inviteToken)}`);
                return;
            }
            const { data } = await api.createBigTwoGame(form);
            navigate(`/games/big-two/${data.id}`);
        } catch (requestError) {
            const status = requestError?.response?.status;
            setCreateError(requestError?.response?.data?.error || (status === 404
                ? "当前开发后端尚未加载锄大D接口，请重启开发环境。"
                : "创建牌局失败，请检查输入后重试。"));
        } finally {
            setCreating(false);
        }
    };

    const gameStats = useMemo(() => ({
        total: games.length,
        active: games.filter(game => game.status === "active").length,
        settled: games.filter(game => game.status === "settled").length,
        rounds: games.reduce((total, game) => total + Number(game.round_count || 0), 0),
    }), [games]);

    const guideOpen = guidePref ?? (!loading && !listError && games.length === 0 && !query);
    const toggleGuide = () => {
        const next = !guideOpen;
        setGuidePref(next);
        try {
            window.localStorage.setItem(GUIDE_COLLAPSED_KEY, next ? "0" : "1");
        } catch {
            // 隐私模式下忽略
        }
    };
    const rulesAreDefault = sameRules(form.scoreMode, form.rules);
    const resetRules = () => setForm(current => ({
        ...current,
        scoreMode: "rules",
        rules: { ...DEFAULT_RULES, thresholds: { ...DEFAULT_RULES.thresholds } },
    }));

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 3, md: 5 } }}>
            <Container maxWidth="lg">
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "flex-end" }} spacing={2} sx={{ mb: 3 }}>
                    <Box>
                        <Typography sx={{ color: "#e04f36", fontSize: 13, fontWeight: 800, mb: 0.75 }}>BIG TWO</Typography>
                        <Typography component="h1" variant="h4" sx={{ fontWeight: 900, color: "#102033" }}>锄大D</Typography>
                        <Typography sx={{ mt: 1, color: "#66758a" }}>线下用纸牌打，每把记一下剩几张；没带牌就开一局线上对局，4 个人（可让电脑补位）在手机上真打。罚分、排名和战绩自动算好。</Typography>
                    </Box>
                    <Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={openCreate} sx={{ py: 1.15 }}>
                        创建新局
                    </Button>
                </Stack>

                <BigTwoGuide open={guideOpen} onToggle={toggleGuide} tab={guideTab} onTabChange={setGuideTab} onCreate={mode => { openCreate(); setCreateMode(mode); }} />
                <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderTop: "3px solid #e04f36", borderRadius: "8px", mb: 2.5, overflow: "hidden" }}>
                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", bgcolor: "#fff" }}>
                        {[
                            ["全部牌局", gameStats.total, <BigTwoIcon key="all" />, "#b33d2a"],
                            ["进行中", gameStats.active, <LocalFireDepartmentOutlinedIcon key="active" />, "#e04f36"],
                            ["已结算", gameStats.settled, <TaskAltOutlinedIcon key="settled" />, "#197444"],
                            ["累计把数", gameStats.rounds, <GroupsOutlinedIcon key="rounds" />, "#177dff"],
                        ].map(([label, value, icon, color], index) => <Box key={label} sx={{ minWidth: 0, px: { xs: 0.65, sm: 2 }, py: 1.35, textAlign: "center", borderRight: index < 3 ? "1px solid #edf1f5" : 0 }}>
                            <Box sx={{ color, height: 21, "& svg": { fontSize: { xs: 18, sm: 21 } } }}>{icon}</Box>
                            <Typography sx={{ mt: 0.15, fontWeight: 900, fontSize: { xs: 17, sm: 20 }, lineHeight: 1.1 }}>{value}</Typography>
                            <Typography noWrap sx={{ mt: 0.25, color: "#8491a3", fontSize: { xs: 9, sm: 11 } }}>{label}</Typography>
                        </Box>)}
                    </Box>
                    <Box sx={{ px: { xs: 1.25, sm: 2 }, py: 1.35, bgcolor: "#f8fafc", borderTop: "1px solid #edf1f5" }}>
                        <TextField
                            fullWidth
                            size="small"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder="搜索牌局名称"
                            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
                        />
                    </Box>
                </Paper>

                {loading ? (
                    <Box sx={{ py: 10, display: "grid", placeItems: "center" }}><CircularProgress /></Box>
                ) : listError ? (
                    <Paper elevation={0} sx={{ border: "1px solid #f0b7b2", borderRadius: "8px", px: 3, py: 6, textAlign: "center", bgcolor: "#fff7f6" }}>
                        <Alert severity="error" sx={{ maxWidth: 560, mx: "auto", mb: 2, textAlign: "left" }}>{listError}</Alert>
                        <Button variant="outlined" color="secondary" onClick={() => loadGames(query)}>重新加载</Button>
                    </Paper>
                ) : games.length === 0 ? (
                    <Paper elevation={0} sx={{ border: "1px dashed #c8d4e2", borderRadius: "8px", px: 3, py: 8, textAlign: "center" }}>
                        <BigTwoIcon sx={{ fontSize: 40, color: "#e04f36" }} />
                        <Typography sx={{ mt: 1.5, fontWeight: 900 }}>还没有牌局记录</Typography>
                        <Typography sx={{ mt: 0.75, color: "text.secondary" }}>点「创建新局」，填上牌友名字就能开始；规则用默认即可。</Typography>
                        <Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={openCreate} sx={{ mt: 2 }}>创建新局</Button>
                    </Paper>
                ) : (
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>
                        {games.map(game => (
                            <Paper
                                key={game.id}
                                component="button"
                                type="button"
                                onClick={() => navigate(game.play_mode === "online" && game.status === "active" ? `/games/big-two/online/${game.id}` : `/games/big-two/${game.id}`)}
                                elevation={0}
                                sx={{ p: 2.1, borderRadius: "8px", border: "1px solid #dfe7f0", borderLeft: `4px solid ${game.status === "settled" ? "#2e8b47" : "#e04f36"}`, textAlign: "left", cursor: "pointer", font: "inherit", color: "inherit", bgcolor: "#fff", "&:hover": { borderColor: "#e04f36", boxShadow: "0 10px 24px rgba(224,79,54,0.12)" } }}
                            >
                                <Stack direction="row" justifyContent="space-between" spacing={1} alignItems="flex-start">
                                    <Stack direction="row" spacing={1.1} sx={{ minWidth: 0 }}><Box sx={{ width: 38, height: 38, flex: "0 0 auto", display: "grid", placeItems: "center", borderRadius: "7px", bgcolor: game.status === "settled" ? "#e9f8ef" : "#fff0ec", color: game.status === "settled" ? "#197444" : "#b33d2a" }}><BigTwoIcon fontSize="small" /></Box><Box sx={{ minWidth: 0 }}><Typography sx={{ fontWeight: 900, fontSize: 18 }} noWrap>{game.name}</Typography><Typography sx={{ mt: 0.25, color: "#66758a", fontSize: 12 }}>{dateText(game.updated_at)} 更新</Typography></Box></Stack>
                                    <Chip size="small" label={game.status === "settled" ? "已结算" : "进行中"} color={game.status === "settled" ? "success" : "secondary"} />
                                </Stack>
                                <Stack direction="row" spacing={1} sx={{ mt: 1.7, color: "#66758a" }}>
                                    {game.play_mode === "online" && <Chip size="small" color="info" label="线上" sx={{ height: 24 }} />}
                                    <Chip size="small" icon={<GroupsOutlinedIcon />} label={`${game.player_count} 人`} sx={{ height: 24, bgcolor: "#f3f6fa" }} />
                                    <Chip size="small" label={`${game.round_count} 把`} sx={{ height: 24, bgcolor: "#f3f6fa" }} />
                                    <Chip size="small" label={game.score_mode === "rules" ? "规则记分" : "手动张数"} sx={{ height: 24, bgcolor: "#f3f6fa" }} />
                                </Stack>
                                <Stack direction="row" spacing={-0.5} sx={{ mt: 1.45 }}>
                                    {(game.player_names || "").split(" / ").map((name, index) => <Box key={`${name}-${index}`} title={name} sx={{ width: 27, height: 27, display: "grid", placeItems: "center", borderRadius: "50%", bgcolor: ["#177dff", "#e04f36", "#0d9488", "#c77600"][index % 4], color: "#fff", border: "2px solid #fff", fontSize: 11, fontWeight: 900 }}>{Array.from(name)[0]}</Box>)}
                                    <Typography sx={{ ml: 1.25, alignSelf: "center", color: "#33445a", fontSize: 13 }} noWrap>{game.player_names}</Typography>
                                </Stack>
                            </Paper>
                        ))}
                    </Box>
                )}
                <SiteFooter sx={{ mt: 4 }} />
            </Container>

            <Dialog open={createOpen} onClose={() => !creating && setCreateOpen(false)} fullWidth fullScreen={mobileDialog} maxWidth="sm" PaperProps={{ sx: { borderRadius: { xs: 0, sm: "8px" }, overflow: "hidden" } }}>
                <DialogTitle sx={{ p: 0 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: { xs: 2, sm: 3 }, py: 2.25, bgcolor: "#fff0ec", borderBottom: "1px solid #f7d6ce" }}>
                        <Box sx={{ width: 44, height: 44, borderRadius: "8px", display: "grid", placeItems: "center", bgcolor: "#e04f36", color: "#fff", flex: "0 0 auto" }}><BigTwoIcon sx={{ "--icon-card-fill": "#e04f36" }} /></Box>
                        <Box><Typography sx={{ fontWeight: 900, fontSize: 20, color: "#102033" }}>创建锄大D牌局</Typography><Typography sx={{ mt: 0.2, color: "#855348", fontSize: 12 }}>设置玩家与本局计分规则</Typography></Box>
                    </Box>
                </DialogTitle>
                <DialogContent sx={{ px: { xs: 2, sm: 3 }, py: 2.5, bgcolor: "#f8fafc" }}>
                    <Stack spacing={2.5}>
                        {createError && <Alert severity="error">{createError}</Alert>}
                        <Box data-guide="play-mode">
                            <ToggleButtonGroup exclusive fullWidth size="small" value={createMode} onChange={(_, value) => value && setCreateMode(value)} sx={{ bgcolor: "#fff" }}>
                                <ToggleButton value="offline" sx={{ fontWeight: 900 }}>线下记分</ToggleButton>
                                <ToggleButton value="online" sx={{ fontWeight: 900 }}>线上对局</ToggleButton>
                            </ToggleButtonGroup>
                            <Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 12 }}>{createMode === "online" ? "没带纸牌也能打：服务端洗牌发牌，邀请朋友或让电脑补位，固定 4 人，每把打完自动记罚分。" : "大家用纸牌打，手机只负责记每把剩几张。"}</Typography>
                        </Box>
                        {createMode === "online" ? <OnlineCreateFields form={onlineForm} onChange={(key, value) => setOnlineForm(current => ({ ...current, [key]: value }))} /> : <>
                        <Box>
                            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.25 }}><EditNoteOutlinedIcon sx={{ color: "#e04f36" }} /><Typography sx={{ fontWeight: 900 }}>牌局信息</Typography></Stack>
                            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 1fr) 140px" }, gap: 1.25 }}>
                                <TextField label="牌局名称" size="small" value={form.name} onChange={(event) => setForm(current => ({ ...current, name: event.target.value }))} inputProps={{ maxLength: 50 }} autoFocus />
                                <TextField select label="玩家人数" size="small" value={form.playerCount} onChange={(event) => updatePlayerCount(Number(event.target.value))}>{[2, 3, 4].map(value => <MenuItem key={value} value={value}>{value} 人</MenuItem>)}</TextField>
                            </Box>
                        </Box>
                        <Box>
                            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.25 }}><PersonOutlineIcon sx={{ color: "#177dff" }} /><Typography sx={{ fontWeight: 900 }}>玩家名称</Typography></Stack>
                            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1.1 }}>
                                {form.playerNames.map((name, index) => <TextField key={index} label={`玩家 ${index + 1}`} size="small" value={name} onChange={(event) => setForm(current => ({ ...current, playerNames: current.playerNames.map((item, position) => position === index ? event.target.value : item) }))} inputProps={{ maxLength: 20 }} />)}
                            </Box>
                        </Box>
                        </>}
                        <Box>
                            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.25 }}><TuneOutlinedIcon sx={{ color: "#0d9488" }} /><Typography sx={{ fontWeight: 900 }}>记分规则</Typography><Chip size="small" label={rulesAreDefault ? "默认" : "已自定义"} color={rulesAreDefault ? "default" : "warning"} sx={{ height: 22 }} /></Stack>
                            <Box sx={{ px: 1.5, py: 1.25, borderRadius: "8px", border: "1px solid #f1d6ce", bgcolor: "#fff" }}>
                                <Typography sx={{ fontSize: 13.5, fontWeight: 800, color: "#33445a" }}>{describeBigTwoRules(form.scoreMode, form.rules)}</Typography>
                                {rulesAreDefault && <Typography sx={{ mt: 0.5, fontSize: 12, color: "#8491a3" }}>这是最常见的朋友局打法：剩牌越多、手里压着 2 越多，罚得越重。不确定就用默认。</Typography>}
                                <Box sx={{ mt: 1 }}><PenaltyExampleVisual cards={9} twos={form.scoreMode === "rules" ? 1 : 0} scoreMode={form.scoreMode} rules={form.rules} /></Box>
                            </Box>
                            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 1 }}>
                                <Button size="small" color="secondary" onClick={() => setAdvancedOpen(value => !value)} endIcon={advancedOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}>高级设置：改成你们的打法</Button>
                                {!rulesAreDefault && <Button size="small" onClick={resetRules}>恢复默认</Button>}
                            </Stack>
                            <Collapse in={advancedOpen}>
                                <Box sx={{ display: "grid", gap: 1.25, pt: 1.25 }}>
                                    <ToggleButtonGroup exclusive fullWidth size="small" value={form.scoreMode} onChange={(_, value) => value && setForm(current => ({ ...current, scoreMode: value }))}>
                                        <ToggleButton value="rules"><TuneOutlinedIcon fontSize="small" sx={{ mr: 0.75 }} />使用规则</ToggleButton>
                                        <ToggleButton value="manual"><EditNoteOutlinedIcon fontSize="small" sx={{ mr: 0.75 }} />手动张数</ToggleButton>
                                    </ToggleButtonGroup>
                                    <Typography sx={{ fontSize: 12, color: "#8491a3", mt: -0.5 }}>{form.scoreMode === "rules" ? "按剩牌档位和手里的 2 加倍，打得更刺激。" : "剩几张记几分、没有任何倍率，适合刚学或只想简单数张数。"}</Typography>
                                    {form.scoreMode === "rules" && <>
                                        <TextField select size="small" label="手里剩 2 怎么罚" value={form.rules.twoRule} onChange={(event) => updateRule("twoRule", event.target.value)} helperText={TWO_RULE_HINTS[form.rules.twoRule]}>
                                            <MenuItem value="double">每张 2 翻一倍（默认）</MenuItem>
                                            <MenuItem value="add_multiplier">每张 2 多加一倍</MenuItem>
                                            <MenuItem value="add_cards">每张 2 当作多剩几张</MenuItem>
                                        </TextField>
                                        {form.rules.twoRule === "add_cards" && <TextField size="small" label="每张 2 算多剩几张" type="number" value={form.rules.twoCardBonus} onChange={(event) => updateRule("twoCardBonus", event.target.value)} inputProps={{ min: 1, max: 999 }} />}
                                        <Typography sx={{ fontSize: 12.5, fontWeight: 800, color: "#33445a" }}>剩牌多时的倍率</Typography>
                                        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 1 }}>
                                            {[8, 10, 13].map(threshold => <TextField key={threshold} size="small" label={threshold === 13 ? "13 张（没出牌）" : `${threshold} 张以上`} type="number" value={form.rules.thresholds[threshold]} onChange={(event) => setForm(current => ({ ...current, rules: { ...current.rules, thresholds: { ...current.rules.thresholds, [threshold]: event.target.value } } }))} inputProps={{ min: 1, max: 99 }} helperText="倍" />)}
                                        </Box>
                                        <Box sx={{ px: 1.5, py: 1.15, borderLeft: "3px solid #e04f36", bgcolor: "#fff", color: "#66758a", fontSize: 12 }}>剩牌档位只取最高的一档（剩 11 张按 10 张档算）；不想要某档倍率就填 1。</Box>
                                    </>}
                                </Box>
                            </Collapse>
                        </Box>
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.75, borderTop: "1px solid #dfe7f0", bgcolor: "#fff" }}>
                    <Button onClick={() => setCreateOpen(false)} disabled={creating}>取消</Button>
                    <Button variant="contained" color="secondary" onClick={createGame} disabled={creating}>{creating ? "正在创建" : createMode === "online" ? "创建线上牌桌" : "创建并开始记分"}</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}

// 线上对局专属设置：每步时限与游客；罚分规则与线下共用下方的“记分规则”。
function OnlineCreateFields({ form, onChange }) {
    return <Box sx={{ px: 1.5, py: 1.25, borderRadius: "8px", border: "1px solid #cfe0f5", borderLeft: "4px solid #2563eb", bgcolor: "#f5f9ff" }}>
        <Typography sx={{ fontWeight: 900 }}>线上对局</Typography>
        <Typography sx={{ mt: 0.4, fontSize: 13, color: "#33445a", lineHeight: 1.65 }}>4 人每人 13 张，第一把拿 ♦3 的人先出；先出完的人赢，其余三家按下面的记分规则罚分。创建后把邀请链接发给朋友，没人来就让电脑补位（简单 / 普通 / 困难），电脑只看自己的牌和桌上出过的牌。</Typography>
        <Typography sx={{ mt: 1.2, mb: 0.6, fontSize: 13, fontWeight: 900 }}>每步时限（超时自动托管）</Typography>
        <ToggleButtonGroup exclusive fullWidth size="small" value={form.turnSeconds} onChange={(_, value) => value && onChange("turnSeconds", value)} sx={{ bgcolor: "#fff" }}>
            {[15, 30, 60].map(value => <ToggleButton key={value} value={value}>{value} 秒</ToggleButton>)}
        </ToggleButtonGroup>
        <FormControlLabel sx={{ mt: 1 }} control={<Switch checked={!form.allowGuests} onChange={event => onChange("allowGuests", !event.target.checked)} />} label={<Box><Typography sx={{ fontWeight: 900, fontSize: 14 }}>仅登录用户可坐下</Typography><Typography sx={{ color: "#66758a", fontSize: 12 }}>默认未登录的游客也能凭链接坐下；打开后游客只能观战。</Typography></Box>} />
    </Box>;
}
