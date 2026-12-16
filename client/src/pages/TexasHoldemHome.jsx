import { useCallback, useEffect, useMemo, useState } from "react";
import {
    ToggleButton,
    ToggleButtonGroup,
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Collapse,
    Container,
    Dialog,
    FormControlLabel,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    MenuItem,
    Paper,
    Stack,
    Switch,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import SearchIcon from "@mui/icons-material/Search";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import TuneOutlinedIcon from "@mui/icons-material/TuneOutlined";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import StyleOutlinedIcon from "@mui/icons-material/StyleOutlined";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api/api";
import { PokerChipIcon } from "../components/GameIcons";
import SiteFooter from "../components/SiteFooter";
import TexasHoldemGuide from "../components/texasHoldem/TexasHoldemGuide";
import TexasModeBadge, { TexasModeIcon } from "../components/texasHoldem/TexasModeBadge";
import { texasMode } from "../components/texasHoldem/texasModes";
import { GUIDE_PREF_KEYS, TEXAS_HOLDEM_LEGACY_GUIDE_KEY, readGuidePref, writeGuidePref } from "../utils/guidePref";

// 短牌（gameVariant = short_deck，只限线上）：smallBlind 字段当“前注”、bigBlind 当“按钮盲”，按钮盲默认是前注的 2 倍
const DEFAULT_FORM = { name: "德州扑克现金桌", seatCount: 6, initialStack: 1000, smallBlind: 10, bigBlind: 20, playMode: "offline", gameVariant: "holdem", actionTimeoutSeconds: 30, guestCanSit: true };
const SHORT_DECK_MAX_SEATS = 6;
const GAME_VARIANTS = [
    { value: "holdem", title: "标准", text: "52 张牌，小盲/大盲" },
    { value: "short_deck", title: "短牌", text: "去掉 2-5 共 36 张，前注 + 按钮盲，同花大于葫芦" },
];
const DEFAULT_NAMES = { offline: "德州扑克现金桌", online: "德州扑克线上桌" };
const PLAY_MODES = [
    { value: "offline", title: "线下记分", text: "大家有实体扑克牌，手机只当筹码", Icon: StyleOutlinedIcon },
    { value: "online", title: "线上对局", text: "不用纸牌，系统发牌、手机直接打，可加电脑", Icon: SmartToyOutlinedIcon },
];
// 高级设置里的三档预设：盲注都是 10/20，只改每人起始筹码（即“起手多少个大盲”）
const STACK_PRESETS = [
    { label: "快速局", initialStack: 500, smallBlind: 10, bigBlind: 20, scene: "25 个大盲，节奏快，一小时左右分出胜负" },
    { label: "标准局", initialStack: 1000, smallBlind: 10, bigBlind: 20, scene: "50 个大盲，朋友局最常见（默认）" },
    { label: "深筹局", initialStack: 2000, smallBlind: 10, bigBlind: 20, scene: "100 个大盲，多街博弈，适合熟手、时间充裕" },
];
const bigBlindDepth = (stack, bigBlind) => {
    const depth = Number(stack) / Number(bigBlind);
    return Number.isFinite(depth) && depth > 0 ? Math.floor(depth) : null;
};

const dateText = (value) => value ? new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", day: "numeric" }).format(new Date(value)) : "暂无记录";

export default function TexasHoldemHome() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    // 线上牌桌「怎么玩」里的“看图文指南”带 ?guide=online，直接展开线上指南
    const guideParam = searchParams.get("guide");
    const [games, setGames] = useState([]);
    const [modeFilter, setModeFilter] = useState("all");
    const [guideTab, setGuideTab] = useState(["rules", "offline", "online", "faq"].includes(guideParam) ? guideParam : "rules");
    const [query, setQuery] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [open, setOpen] = useState(false);
    const [creating, setCreating] = useState(false);
    const [createError, setCreateError] = useState("");
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState("");
    const [form, setForm] = useState(DEFAULT_FORM);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [guideOpen, setGuideOpen] = useState(() => (
        guideParam
            ? true
            : readGuidePref(GUIDE_PREF_KEYS.texasHoldem, { legacyOpenKey: TEXAS_HOLDEM_LEGACY_GUIDE_KEY })
    ));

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
        offline: games.filter(game => game.play_mode !== "online").length,
        online: games.filter(game => game.play_mode === "online").length,
    }), [games]);
    const visibleGames = modeFilter === "all" ? games : games.filter(game => (game.play_mode === "online" ? "online" : "offline") === modeFilter);

    // 没存过偏好时：没有牌局默认展开指南，有牌局默认收起
    const guideExpanded = guideOpen ?? (!loading && games.length === 0 && !query.trim());
    const toggleGuide = () => {
        const next = !guideExpanded;
        writeGuidePref(GUIDE_PREF_KEYS.texasHoldem, next, { legacyOpenKey: TEXAS_HOLDEM_LEGACY_GUIDE_KEY });
        setGuideOpen(next);
    };
    // 指南里的“建一局线上对局”直接选好线上模式；按钮的点击事件不是字符串，按默认线下处理
    const openCreate = (playMode) => {
        setCreateError("");
        setForm(playMode === "online" ? { ...DEFAULT_FORM, playMode: "online", name: DEFAULT_NAMES.online } : DEFAULT_FORM);
        setAdvancedOpen(false);
        setOpen(true);
    };
    const isOnline = form.playMode === "online";
    const isShortDeck = isOnline && form.gameVariant === "short_deck";
    const stakesLabel = isShortDeck ? `前注 ${form.smallBlind || 0}、按钮盲 ${form.bigBlind || 0}` : `盲注 ${form.smallBlind || 0}/${form.bigBlind || 0}`;
    const chooseVariant = (gameVariant) => setForm(current => ({
        ...current,
        gameVariant,
        // 短牌最多 6 人
        seatCount: gameVariant === "short_deck" ? Math.min(Number(current.seatCount), SHORT_DECK_MAX_SEATS) : current.seatCount,
    }));
    // 改前注时，按钮盲若还是原来的 2 倍就跟着变
    const changeAnte = (value) => setForm(current => ({
        ...current,
        smallBlind: value,
        bigBlind: Number(current.bigBlind) === Number(current.smallBlind) * 2 && Number(value) > 0 ? Number(value) * 2 : current.bigBlind,
    }));
    const isDefaultStack = Number(form.initialStack) === DEFAULT_FORM.initialStack && Number(form.smallBlind) === DEFAULT_FORM.smallBlind && Number(form.bigBlind) === DEFAULT_FORM.bigBlind;
    const isDefaultRules = isDefaultStack && (!isOnline || (Number(form.actionTimeoutSeconds) === DEFAULT_FORM.actionTimeoutSeconds && form.guestCanSit === DEFAULT_FORM.guestCanSit));
    const chooseMode = (playMode) => setForm(current => ({
        ...current,
        playMode,
        // 线下记分不分玩法
        gameVariant: playMode === "online" ? current.gameVariant : "holdem",
        // 名称还是另一模式的默认名时跟着切换
        name: Object.values(DEFAULT_NAMES).includes(current.name) ? DEFAULT_NAMES[playMode] : current.name,
    }));
    const depth = bigBlindDepth(form.initialStack, form.bigBlind);

    const createGame = async () => {
        if (creating) return;
        setCreating(true);
        setCreateError("");
        try {
            const { data } = await api.createTexasHoldemGame({
                name: form.name,
                seatCount: Number(form.seatCount),
                initialStack: Number(form.initialStack),
                ...(isShortDeck
                    ? { gameVariant: "short_deck", ante: Number(form.smallBlind), buttonBlind: Number(form.bigBlind) }
                    : { smallBlind: Number(form.smallBlind), bigBlind: Number(form.bigBlind) }),
                ...(isOnline ? { playMode: "online", actionTimeoutSeconds: Number(form.actionTimeoutSeconds), guestCanSit: Boolean(form.guestCanSit) } : {}),
            });
            navigate(`/games/texas-holdem/${isOnline ? "online/" : ""}${data.id}?invite=${encodeURIComponent(data.inviteToken)}`);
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
                    <Box><Typography sx={{ color: "#2563eb", fontSize: 13, fontWeight: 900 }}>TEXAS HOLD'EM</Typography><Typography component="h1" variant="h4" sx={{ mt: 0.5, fontWeight: 900, color: "#102033" }}>德州扑克现金桌</Typography><Typography sx={{ mt: 1, color: "#66758a" }}>有扑克牌、没有筹码？每人用手机当筹码，自动算底池、边池和输赢；没有牌也能线上对战、加电脑补位。</Typography></Box>
                    <Button variant="contained" startIcon={<AddIcon />} onClick={() => openCreate()}>创建新牌局</Button>
                </Stack>
                <TexasHoldemGuide open={guideExpanded} onToggle={toggleGuide} onCreate={openCreate} tab={guideTab} onTabChange={setGuideTab} />
                <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", mb: 2.5, overflow: "hidden" }}>
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 1.5, sm: 4 }} alignItems={{ xs: "stretch", sm: "center" }} sx={{ p: 2, bgcolor: "#fff" }}>
                        <Stack direction="row" spacing={4} alignItems="center"><Stack direction="row" spacing={1} alignItems="center"><PokerChipIcon sx={{ color: "#2563eb" }} /><Box><Typography sx={{ color: "#8491a3", fontSize: 12 }}>牌局总数</Typography><Typography sx={{ fontWeight: 900, fontSize: 21 }}>{stats.total}</Typography></Box></Stack>
                        <Stack direction="row" spacing={1} alignItems="center"><GroupsOutlinedIcon sx={{ color: "#0d9488" }} /><Box><Typography sx={{ color: "#8491a3", fontSize: 12 }}>进行中</Typography><Typography sx={{ fontWeight: 900, fontSize: 21 }}>{stats.active}</Typography></Box></Stack></Stack>
                        <ToggleButtonGroup exclusive size="small" value={modeFilter} onChange={(_, value) => value && setModeFilter(value)} aria-label="按玩法筛选" sx={{ "& .MuiToggleButton-root": { px: 1.25, fontWeight: 800, whiteSpace: "nowrap" } }}>
                            <ToggleButton value="all">全部 {stats.total}</ToggleButton>
                            <ToggleButton value="offline" sx={{ "&.Mui-selected": { color: texasMode("offline").color, bgcolor: texasMode("offline").bg } }}>线下记分 {stats.offline}</ToggleButton>
                            <ToggleButton value="online" sx={{ "&.Mui-selected": { color: texasMode("online").color, bgcolor: texasMode("online").bg } }}>线上对局 {stats.online}</ToggleButton>
                        </ToggleButtonGroup>
                        <TextField size="small" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索牌局名称" sx={{ ml: { sm: "auto" }, minWidth: { sm: 280 } }} InputProps={{ startAdornment: <SearchIcon fontSize="small" sx={{ mr: 1, color: "#8491a3" }} /> }} />
                    </Stack>
                </Paper>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {loading ? <Box sx={{ minHeight: 260, display: "grid", placeItems: "center" }}><CircularProgress /></Box> : games.length === 0 ? <Paper elevation={0} sx={{ p: 8, textAlign: "center", border: "1px dashed #c8d4e2", borderRadius: "8px" }}><PokerChipIcon sx={{ fontSize: 42, color: "#2563eb" }} /><Typography sx={{ mt: 1.5, fontWeight: 900 }}>还没有现金桌牌局</Typography><Typography sx={{ mt: 0.75, color: "#66758a" }}>创建一局，把邀请链接发到群里，朋友用手机打开就能入座。</Typography><Button variant="contained" startIcon={<AddIcon />} onClick={() => openCreate()} sx={{ mt: 2 }}>创建新牌局</Button></Paper> : visibleGames.length === 0 ? <Paper elevation={0} sx={{ p: 5, textAlign: "center", border: "1px dashed #c8d4e2", borderRadius: "8px", color: "#66758a" }}>没有{texasMode(modeFilter).label}的牌局。</Paper> : <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>{visibleGames.map(game => {
                    const mode = texasMode(game.play_mode);
                    return <Paper key={game.id} elevation={0} sx={{ border: "1px solid #dfe7f0", borderLeft: `5px solid ${mode.color}`, borderRadius: "8px", bgcolor: "#fff", overflow: "hidden", "&:hover": { borderColor: mode.color, boxShadow: "0 12px 28px rgba(16,32,51,0.10)" } }}><Stack direction="row" alignItems="stretch"><Button variant="text" color="inherit" onClick={() => navigate(`/games/texas-holdem/${game.play_mode === "online" ? "online/" : ""}${game.id}`)} sx={{ flex: 1, minWidth: 0, p: 2.25, textAlign: "left", justifyContent: "flex-start", borderRadius: 0, font: "inherit" }}><Box sx={{ width: "100%" }}><Stack direction="row" spacing={1.25} alignItems="flex-start"><TexasModeIcon playMode={game.play_mode} /><Box sx={{ flex: 1, minWidth: 0 }}><Stack direction="row" justifyContent="space-between" spacing={1}><Typography noWrap sx={{ fontWeight: 900, fontSize: 18 }}>{game.name}</Typography><Chip size="small" label={game.status === "waiting" ? "等待开始" : game.status === "settled" ? "已结束" : "进行中"} color={game.status === "settled" ? "success" : "primary"} variant={game.status === "settled" ? "outlined" : "filled"} sx={{ flexShrink: 0 }} /></Stack><Stack direction="row" alignItems="center" spacing={0.75} sx={{ mt: 0.5, minWidth: 0 }}><TexasModeBadge playMode={game.play_mode} size="small" /><Typography noWrap sx={{ color: "#8491a3", fontSize: 12 }}>{dateText(game.updated_at)} 更新</Typography></Stack></Box></Stack><Stack direction="row" spacing={0.75} sx={{ mt: 1.5, pl: { xs: 0, sm: 6.25 } }}><Chip size="small" label={`${game.seated_count}/${game.seat_count} 人`} sx={{ bgcolor: "#f3f6fa" }} />{game.game_variant === "short_deck" && <Chip size="small" label="短牌" sx={{ bgcolor: "#fef3c7", color: "#92400e", fontWeight: 800 }} />}<Chip size="small" label={game.game_variant === "short_deck" ? `前注 ${game.small_blind}/按钮盲 ${game.big_blind}` : `盲注 ${game.small_blind}/${game.big_blind}`} sx={{ bgcolor: "#f3f6fa" }} /><Chip size="small" label={`${game.round_count || 0} 手`} sx={{ bgcolor: "#f3f6fa" }} /></Stack></Box></Button>{game.status === "settled" && <Tooltip title="删除牌局"><IconButton aria-label="删除牌局" onClick={event => { event.stopPropagation(); setDeleteError(""); setDeleteTarget(game); }} sx={{ alignSelf: "flex-start", m: 1, color: "#b42318" }}><DeleteOutlineOutlinedIcon /></IconButton></Tooltip>}</Stack></Paper>;
                })}</Box>}
                <SiteFooter sx={{ mt: 4 }} />
            </Container>
            <Dialog open={open} onClose={() => !creating && setOpen(false)} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "8px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>创建德州扑克牌桌</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.5} sx={{ pt: 1 }}>
                        {createError && <Alert severity="error">{createError}</Alert>}
                        <Box data-guide="play-mode" sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1 }}>
                            {PLAY_MODES.map(mode => {
                                const { value, title, text } = mode;
                                const ModeIcon = mode.Icon;
                                const active = form.playMode === value;
                                const tone = texasMode(value);
                                return (
                                    <Button key={value} variant={active ? "contained" : "outlined"} color="inherit" onClick={() => chooseMode(value)} aria-pressed={active} sx={{ p: 1.25, justifyContent: "flex-start", alignItems: "flex-start", textAlign: "left", borderColor: "#dfe7f0", ...(active ? { bgcolor: tone.color, color: "#fff", "&:hover": { bgcolor: tone.color } } : { color: tone.color }) }}>
                                        <Box>
                                            <Stack direction="row" spacing={0.6} alignItems="center"><ModeIcon fontSize="small" /><Typography sx={{ fontWeight: 900, fontSize: 14 }}>{title}</Typography></Stack>
                                            <Typography sx={{ mt: 0.4, fontSize: 12, opacity: 0.85, lineHeight: 1.5 }}>{text}</Typography>
                                        </Box>
                                    </Button>
                                );
                            })}
                        </Box>
                        {isOnline && <Box data-guide="game-variant">
                            <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#33445a", mb: 0.6 }}>玩法</Typography>
                            <ToggleButtonGroup exclusive fullWidth size="small" value={form.gameVariant} onChange={(_, value) => value && chooseVariant(value)} aria-label="玩法">
                                {GAME_VARIANTS.map(variant => <ToggleButton key={variant.value} value={variant.value} sx={{ flexDirection: "column", alignItems: "flex-start", textAlign: "left", textTransform: "none", py: 0.8, "&.Mui-selected": { bgcolor: "#eef6ff", color: "#1d4ed8" } }}>
                                    <Typography sx={{ fontWeight: 900, fontSize: 14 }}>{variant.title}</Typography>
                                    <Typography sx={{ fontSize: 11.5, opacity: 0.8, lineHeight: 1.4 }}>{variant.text}</Typography>
                                </ToggleButton>)}
                            </ToggleButtonGroup>
                        </Box>}
                        <TextField label="牌局名称" value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} inputProps={{ maxLength: 50 }} autoFocus />
                        <TextField select label="座位数量" value={form.seatCount} onChange={event => setForm(current => ({ ...current, seatCount: event.target.value }))} helperText={isShortDeck ? "短牌最多 6 人；座位可以空着，人到了再坐" : "最多几个人一起玩；座位可以空着，人到了再坐"}>{Array.from({ length: (isShortDeck ? SHORT_DECK_MAX_SEATS : 10) - 1 }, (_, index) => index + 2).map(value => <MenuItem key={value} value={value}>{value} 人</MenuItem>)}</TextField>
                        <Box sx={{ p: 1.5, borderRadius: "8px", bgcolor: isDefaultRules ? "#eef6ff" : "#fffaf0", border: `1px solid ${isDefaultRules ? "#d5e7ff" : "#f5d8a5"}` }}>
                            <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#102033" }}>{isDefaultRules ? "默认规则" : "已改用自定义规则"}：每人 {Number(form.initialStack || 0).toLocaleString("zh-CN")} 筹码，{stakesLabel}</Typography>
                            <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>
                                {isShortDeck
                                    ? `短牌：只用 6 到 A 共 36 张。每手人人交前注，庄位再交按钮盲，翻牌前从庄位左边开始、庄位最后说话。同花大于葫芦，三条大于顺子，A-6-7-8-9 是最小的顺子。相当于每人${depth ? ` ${depth} 个` : "若干"}按钮盲。`
                                    : isDefaultRules
                                    ? "相当于每人 50 个大盲，是朋友局最常见的深度：一晚上打两三个小时，不会几手就有人输光。按钮位和大小盲每手自动轮转，不收前注。"
                                    : `相当于每人${depth ? ` ${depth} 个` : "若干"}大盲。按钮位和大小盲每手自动轮转，不收前注。`}
                            </Typography>
                            {isOnline && <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>每步限时 {form.actionTimeoutSeconds} 秒，到时能过牌就自动过牌、否则弃牌；{form.guestCanSit ? "朋友不用登录，打开邀请链接就能坐下" : "仅登录用户可以坐下，游客只能观战"}。进牌桌后可以在空座位「加电脑」补位。</Typography>}
                            <Typography sx={{ mt: 0.5, fontSize: 12.5, color: "#66758a" }}>{isOnline ? "需要：每人一部手机，只用虚拟筹码。" : "需要：一副扑克牌 + 每人一部手机。"}你会自动坐 1 号位并当第一手按钮。</Typography>
                        </Box>
                        <Box>
                            <Button size="small" startIcon={<TuneOutlinedIcon />} endIcon={advancedOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />} onClick={() => setAdvancedOpen(value => !value)}>高级设置</Button>
                            <Collapse in={advancedOpen}>
                                <Stack spacing={1.25} sx={{ mt: 1 }}>
                                    <Box>
                                        <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#33445a", mb: 0.75 }}>常用预设</Typography>
                                        <Stack spacing={0.75}>
                                            {STACK_PRESETS.map(preset => {
                                                const active = Number(form.initialStack) === preset.initialStack && Number(form.smallBlind) === preset.smallBlind && Number(form.bigBlind) === preset.bigBlind;
                                                return (
                                                    <Button key={preset.label} variant={active ? "contained" : "outlined"} color={active ? "primary" : "inherit"} onClick={() => setForm(current => ({ ...current, initialStack: preset.initialStack, smallBlind: preset.smallBlind, bigBlind: preset.bigBlind }))} sx={{ justifyContent: "flex-start", textAlign: "left", borderColor: "#dfe7f0" }}>
                                                        <Box>
                                                            <Typography sx={{ fontWeight: 900, fontSize: 13.5 }}>{preset.label} · 每人 {preset.initialStack.toLocaleString("zh-CN")}，{isShortDeck ? `前注 ${preset.smallBlind}、按钮盲 ${preset.bigBlind}` : `盲注 ${preset.smallBlind}/${preset.bigBlind}`}</Typography>
                                                            <Typography sx={{ fontSize: 12, opacity: 0.8 }}>{isShortDeck ? preset.scene.replace("大盲", "按钮盲") : preset.scene}</Typography>
                                                        </Box>
                                                    </Button>
                                                );
                                            })}
                                        </Stack>
                                    </Box>
                                    <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#33445a" }}>自定义</Typography>
                                    <TextField label="每人初始筹码" type="number" value={form.initialStack} onChange={event => setForm(current => ({ ...current, initialStack: event.target.value }))} inputProps={{ min: 1, step: 1 }} helperText="每人开局拿多少；输光后可以全员补码或向别人借" />
                                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1.25 }}>
                                        {isShortDeck ? <>
                                            <TextField label="前注" type="number" value={form.smallBlind} onChange={event => changeAnte(event.target.value)} inputProps={{ min: 1, step: 1 }} />
                                            <TextField label="按钮盲" type="number" value={form.bigBlind} onChange={event => setForm(current => ({ ...current, bigBlind: event.target.value }))} inputProps={{ min: 1, step: 1 }} />
                                        </> : <>
                                            <TextField label="小盲" type="number" value={form.smallBlind} onChange={event => setForm(current => ({ ...current, smallBlind: event.target.value }))} inputProps={{ min: 1, step: 1 }} />
                                            <TextField label="大盲" type="number" value={form.bigBlind} onChange={event => setForm(current => ({ ...current, bigBlind: event.target.value }))} inputProps={{ min: 1, step: 1 }} />
                                        </>}
                                    </Box>
                                    <Typography sx={{ color: "#66758a", fontSize: 12 }}>{isShortDeck
                                        ? "前注每人每手都交，按钮盲只由庄位交，也是最小下注和加注的单位；按钮盲必须大于前注，默认是前注的 2 倍。全程固定不涨。"
                                        : "盲注全程固定（不涨盲），暂不支持前注 ante。一般大盲是小盲的 2 倍，初始筹码是大盲的 50-100 倍。"}</Typography>
                                    {isOnline && <>
                                        <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#33445a" }}>线上对局</Typography>
                                        <TextField select label="每步行动限时" value={form.actionTimeoutSeconds} onChange={event => setForm(current => ({ ...current, actionTimeoutSeconds: event.target.value }))} helperText="到时能过牌就过牌，否则弃牌；连续两手超时自动暂离">
                                            {[15, 30, 60].map(seconds => <MenuItem key={seconds} value={seconds}>{seconds} 秒{seconds === 30 ? "（默认）" : ""}</MenuItem>)}
                                        </TextField>
                                        <FormControlLabel control={<Switch checked={form.guestCanSit} onChange={event => setForm(current => ({ ...current, guestCanSit: event.target.checked }))} />} label="允许未登录游客凭链接坐下" />
                                        <Typography sx={{ color: "#66758a", fontSize: 12, mt: -0.75 }}>关闭后游客只能观战。开局后也可以在牌桌「牌桌设置」里修改。</Typography>
                                    </>}
                                    {!isDefaultRules && <Button size="small" color="inherit" onClick={() => setForm(current => ({ ...current, initialStack: DEFAULT_FORM.initialStack, smallBlind: DEFAULT_FORM.smallBlind, bigBlind: DEFAULT_FORM.bigBlind, actionTimeoutSeconds: DEFAULT_FORM.actionTimeoutSeconds, guestCanSit: DEFAULT_FORM.guestCanSit }))} sx={{ alignSelf: "flex-start" }}>恢复默认</Button>}
                                </Stack>
                            </Collapse>
                        </Box>
                    </Stack>
                </DialogContent>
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
