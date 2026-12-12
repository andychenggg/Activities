import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Alert, Box, Button, Chip, CircularProgress, Container, Dialog, DialogActions, DialogContent,
    DialogTitle, Collapse, FormControlLabel, IconButton, InputAdornment, MenuItem, Paper, Stack, Switch,
    TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from "@mui/material";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import TuneIcon from "@mui/icons-material/Tune";
import AddIcon from "@mui/icons-material/Add";
import { DouDizhuIcon } from "../components/GameIcons";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import SearchIcon from "@mui/icons-material/Search";
import TaskAltOutlinedIcon from "@mui/icons-material/TaskAltOutlined";
import LocalFireDepartmentOutlinedIcon from "@mui/icons-material/LocalFireDepartmentOutlined";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import landlordImage from "../../../asset/dou-dizhu-landlord.png";
import farmerImage from "../../../asset/dou-dizhu-farmer.png";
import SiteFooter from "../components/SiteFooter";
import DouDizhuGuide from "../components/douDizhu/DouDizhuGuide";
import { DOU_DIZHU_DEFAULTS, describeDouDizhuRules, previewRound } from "../utils/douDizhuScoring";
import { VARIANT_HINTS, VARIANT_LABELS } from "../utils/douDizhuCards";

const GUIDE_COLLAPSED_KEY = "scorehub.douDizhu.guideCollapsed";
const readGuidePref = () => {
    try {
        const value = window.localStorage.getItem(GUIDE_COLLAPSED_KEY);
        return value === null ? null : value === "0";
    } catch {
        return null;
    }
};
const SCORE_MODE_HINTS = {
    zero_sum: "最常见的打法：地主赢了两个农民各给一份，输了赔两份，三人总分始终为 0。",
    winner_only: "不想有人扣分时用：赢的人加分，输的人不扣分，只比谁赢得多。",
};
const MULTIPLIER_HINTS = {
    double: "每出现一次就 ×2，炸得越多分越大。",
    add_base: "每出现一次只多加一份底分，打得更温和。",
};
const sameAsDefault = (form) => ["defaultBaseScore", "scoreMode", "bombRule", "springRule", "extraMultiplierEnabled"]
    .every(key => String(form[key]) === String(DOU_DIZHU_DEFAULTS[key]))
    && form.initialScores.every(value => Number(value) === 0);
const EXAMPLE_PLAYERS = [{ id: 1 }, { id: 2 }, { id: 3 }];

const dateText = (value) => new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", day: "numeric" }).format(new Date(value));
const defaultOnlineForm = () => ({
    variant: "classic",
    defaultBaseScore: 1,
    turnSeconds: 15,
    scoreMode: "zero_sum",
    bombRule: "double",
    springRule: "double",
    doublingEnabled: false,
    allowGuests: true,
});
const defaultForm = () => ({
    playerNames: ["玩家 1", "玩家 2", "玩家 3"],
    initialScores: [0, 0, 0],
    ...DOU_DIZHU_DEFAULTS,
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
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [createMode, setCreateMode] = useState("offline");
    const [onlineForm, setOnlineForm] = useState(defaultOnlineForm);
    const [guidePref, setGuidePref] = useState(readGuidePref);
    const [guideTab, setGuideTab] = useState("offline");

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
    const guideOpen = guidePref ?? (!loading && !error && games.length === 0 && !query);
    const toggleGuide = () => {
        const next = !guideOpen;
        setGuidePref(next);
        try {
            window.localStorage.setItem(GUIDE_COLLAPSED_KEY, next ? "0" : "1");
        } catch {
            // 隐私模式下忽略
        }
    };
    const openCreate = () => { setForm(defaultForm()); setOnlineForm(defaultOnlineForm()); setAdvancedOpen(false); setCreateOpen(true); };
    const updateOnline = (key, value) => setOnlineForm(current => ({ ...current, [key]: value }));
    const rulesAreDefault = sameAsDefault(form);
    const resetRules = () => setForm(current => ({ ...defaultForm(), playerNames: current.playerNames }));
    // 默认规则卡里的例子：地主赢、炸了 1 次
    const example = useMemo(() => {
        const base = Number(form.defaultBaseScore) > 0 ? Number(form.defaultBaseScore) : 3;
        const result = previewRound({ players: EXAMPLE_PLAYERS, landlordPlayerId: 1, winnerCamp: "landlord", springType: "none", baseScore: base, entries: [{ playerId: 1, bombCount: 1 }], rules: form });
        return result && { unit: result.unitScore, landlord: result.changes.get(1), farmer: result.changes.get(2) };
    }, [form]);
    const updatePlayer = (index, key, value) => setForm(current => ({
        ...current,
        [key]: current[key].map((item, position) => position === index ? value : item),
    }));
    const createGame = async () => {
        if (creating) return;
        setCreating(true);
        setError("");
        try {
            if (createMode === "online") {
                const { data } = await api.createDouDizhuOnlineGame({ ...onlineForm, defaultBaseScore: Number(onlineForm.defaultBaseScore) });
                navigate(`/games/dou-dizhu/online/${data.id}?invite=${encodeURIComponent(data.inviteToken)}`);
                return;
            }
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
                <Box><Typography sx={{ color: "#0d9488", fontSize: 13, fontWeight: 900, mb: 0.7 }}>DOU DIZHU</Typography><Typography component="h1" variant="h4" sx={{ fontWeight: 900 }}>斗地主</Typography><Typography sx={{ mt: 1, color: "#66758a" }}>线下用纸牌打，每把点几下记谁赢、炸了几次；没带牌就开一局线上对局，和朋友或电脑在手机上真打。积分和战绩图都自动算好。</Typography></Box>
                <Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={openCreate} sx={{ py: 1.1 }}>创建新局</Button>
            </Stack>
            {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}
            <DouDizhuGuide open={guideOpen} onToggle={toggleGuide} tab={guideTab} onTabChange={setGuideTab} onCreate={mode => { openCreate(); setCreateMode(mode === "online" ? "online" : "offline"); }} />
            <Paper elevation={0} sx={{ mb: 2.5, overflow: "hidden", border: "1px solid #d6e8e4", borderTop: "3px solid #0d9488", borderRadius: "8px" }}>
                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>{[["全部牌局", stats.total, <DouDizhuIcon />, "#0d9488"], ["进行中", stats.active, <LocalFireDepartmentOutlinedIcon />, "#e04f36"], ["已结算", stats.settled, <TaskAltOutlinedIcon />, "#197444"], ["累计把数", stats.rounds, <GroupsOutlinedIcon />, "#177dff"]].map(([label, value, icon, color], index) => <Box key={label} sx={{ py: 1.3, px: 0.6, textAlign: "center", borderRight: index < 3 ? "1px solid #edf1f5" : 0, color }}><Box sx={{ height: 21, "& svg": { fontSize: { xs: 18, sm: 21 } } }}>{icon}</Box><Typography sx={{ fontSize: { xs: 17, sm: 20 }, lineHeight: 1.2, fontWeight: 900, color: "#102033" }}>{value}</Typography><Typography noWrap sx={{ color: "#8491a3", fontSize: { xs: 9, sm: 11 } }}>{label}</Typography></Box>)}</Box>
                <Box sx={{ px: 1.5, py: 1.25, bgcolor: "#fbfdfd", borderTop: "1px solid #edf1f5" }}><TextField fullWidth size="small" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索牌局名称" slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }} /></Box>
            </Paper>
            {loading ? <Box sx={{ py: 10, display: "grid", placeItems: "center" }}><CircularProgress /></Box> : games.length === 0 ? <Paper elevation={0} sx={{ textAlign: "center", border: "1px dashed #b9d7d0", borderRadius: "8px", px: 3, py: 8 }}><DouDizhuIcon sx={{ fontSize: 42, color: "#0d9488" }} /><Typography sx={{ mt: 1.5, fontWeight: 900 }}>还没有斗地主牌局</Typography><Typography sx={{ mt: 0.6, color: "#66758a" }}>摆好纸牌，建一局填上三个名字就能开始。不确定怎么用？先看上面的指南。</Typography><Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={openCreate} sx={{ mt: 2 }}>创建新局</Button></Paper> : <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>{games.map(game => <Paper key={game.id} elevation={0} sx={{ position: "relative", p: 2.1, border: "1px solid #dfe7f0", borderLeft: `4px solid ${game.status === "settled" ? "#197444" : "#0d9488"}`, borderRadius: "8px", cursor: "pointer", "&:hover": { boxShadow: "0 10px 24px rgba(13,148,136,.12)", borderColor: "#0d9488" } }} onClick={() => navigate(game.play_mode === "online" ? `/games/dou-dizhu/online/${game.id}` : `/games/dou-dizhu/${game.id}`)}>
                <Stack direction="row" justifyContent="space-between" spacing={1}><Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ fontSize: 18, fontWeight: 900 }}>{game.name}</Typography><Typography sx={{ mt: 0.3, color: "#66758a", fontSize: 12 }}>{dateText(game.updated_at)} 更新</Typography></Box><Chip size="small" label={game.status === "settled" ? "已结算" : "进行中"} color={game.status === "settled" ? "success" : "secondary"} /></Stack>
                <Stack direction="row" spacing={0.8} flexWrap="wrap" sx={{ mt: 1.55 }}>{game.play_mode === "online" && <Chip size="small" color="info" label={`线上 · ${VARIANT_LABELS[game.online_variant] || "经典"}`} />}<Chip size="small" label={`${game.round_count} 把`} /><Chip size="small" label={game.score_mode === "zero_sum" ? "互补记分" : "胜方加分"} /><Chip size="small" label={`底分 ${game.default_base_score}`} />{Number(game.extra_multiplier_enabled) ? <Chip size="small" color="warning" label="可额外翻倍" /> : null}</Stack>
                <Typography noWrap sx={{ mt: 1.3, color: "#33445a", fontSize: 13 }}>{game.player_names}</Typography>
                {game.is_owner !== false && <Tooltip title="删除整局"><IconButton size="small" color="error" aria-label="删除整局" onClick={event => { event.stopPropagation(); setDeleteTarget(game); }} sx={{ position: "absolute", right: 10, bottom: 8 }}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>}
            </Paper>)}</Box>}
            <SiteFooter sx={{ mt: 4 }} />
        </Container>
        <Dialog open={createOpen} onClose={() => !creating && setCreateOpen(false)} fullWidth maxWidth="sm"><DialogTitle sx={{ fontWeight: 900 }}>创建斗地主牌局</DialogTitle><DialogContent dividers><Stack spacing={2.25} sx={{ pt: 0.5 }}>
            <Box data-guide="play-mode"><ToggleButtonGroup exclusive fullWidth size="small" value={createMode} onChange={(_, value) => value && setCreateMode(value)} sx={choiceGroupSx(createMode === "online" ? "#2563eb" : "#0d9488")}><ToggleButton value="offline">线下记分</ToggleButton><ToggleButton value="online">线上对局</ToggleButton></ToggleButtonGroup><Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 12 }}>{createMode === "online" ? "没带纸牌也能打：服务端洗牌发牌，邀请朋友或让电脑补位，每把结束自动记分。" : "大家用纸牌打，手机只负责记每把结果。"}</Typography></Box>
            {createMode === "online" ? <OnlineCreateFields form={onlineForm} onChange={updateOnline} advancedOpen={advancedOpen} onToggleAdvanced={() => setAdvancedOpen(open => !open)} /> : <>
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ p: 1.25, borderRadius: "8px", bgcolor: "#edfaf5" }}><Box component="img" src={landlordImage} alt="地主" sx={{ width: 58, height: 58, objectFit: "contain" }} /><Box><Typography sx={{ fontWeight: 900 }}>填好三个名字就能开始</Typography><Typography sx={{ color: "#66758a", fontSize: 12 }}>牌局名称自动生成；规则用默认即可，进去以后每把还能改底分。</Typography></Box><Box component="img" src={farmerImage} alt="农民" sx={{ ml: "auto", width: 58, height: 58, objectFit: "contain" }} /></Stack>
            <Box><Typography sx={{ mb: 1, fontWeight: 900 }}>三位玩家</Typography><Stack spacing={1}>{form.playerNames.map((name, index) => <TextField key={index} fullWidth label={`玩家 ${index + 1} 昵称`} size="small" value={name} onChange={event => updatePlayer(index, "playerNames", event.target.value)} inputProps={{ maxLength: 20 }} />)}</Stack></Box>
            <Box data-guide="default-rules" sx={{ px: 1.5, py: 1.25, borderRadius: "8px", border: "1px solid #cfe6e1", borderLeft: "4px solid #0d9488", bgcolor: "#f6fbfa" }}>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}><Typography sx={{ fontWeight: 900 }}>{rulesAreDefault ? "默认规则" : "本局规则"}</Typography><Chip size="small" label={rulesAreDefault ? "大多数牌局直接用" : "已修改"} color={rulesAreDefault ? "default" : "warning"} sx={{ height: 20, fontSize: 11 }} /></Stack>
                <Typography sx={{ fontSize: 13, color: "#33445a", lineHeight: 1.65 }}>{describeDouDizhuRules({ ...form, defaultBaseScore: form.defaultBaseScore || "?" })}</Typography>
                {example && <Typography sx={{ mt: 0.75, fontSize: 12.5, color: "#66758a" }}>例：地主赢、炸了 1 次 → 本把单价 {example.unit}，地主 {example.landlord > 0 ? "+" : ""}{example.landlord}，两个农民各 {example.farmer > 0 ? "+" : ""}{example.farmer}。</Typography>}
            </Box>
            <Box>
                <Button fullWidth color="inherit" startIcon={<TuneIcon />} endIcon={advancedOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />} onClick={() => setAdvancedOpen(open => !open)} sx={{ justifyContent: "space-between", px: 1.25, py: 0.9, borderRadius: "8px", bgcolor: "#f2f6fa", color: "#33445a", fontWeight: 800, "& .MuiButton-endIcon": { ml: "auto" } }}>高级设置（初始积分、底分、积分模式、倍率）</Button>
                <Collapse in={advancedOpen} unmountOnExit><Stack spacing={2} sx={{ pt: 2 }}>
                    <Box><Typography sx={{ fontWeight: 900 }}>初始积分</Typography><Typography sx={{ mb: 1, color: "#66758a", fontSize: 12 }}>接着上次的分数继续打时填，平时都是 0。</Typography><Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 1 }}>{form.initialScores.map((value, index) => <TextField key={index} label={form.playerNames[index] || `玩家 ${index + 1}`} type="number" size="small" value={value} onChange={event => updatePlayer(index, "initialScores", event.target.value)} />)}</Box></Box>
                    <Box><TextField fullWidth label="每把默认底分" type="number" size="small" value={form.defaultBaseScore} onChange={event => setForm(current => ({ ...current, defaultBaseScore: event.target.value }))} inputProps={{ min: 1 }} /><Typography sx={{ mt: 0.5, color: "#66758a", fontSize: 12 }}>叫地主时叫 1/2/3 分的，每把可以在记录时单独改。</Typography></Box>
                    <Box><Typography sx={{ mb: 1, fontWeight: 900 }}>积分模式</Typography><ToggleButtonGroup exclusive fullWidth size="small" value={form.scoreMode} onChange={(_, value) => value && setForm(current => ({ ...current, scoreMode: value, extraMultiplierEnabled: value === "zero_sum" ? current.extraMultiplierEnabled : false }))} sx={choiceGroupSx(form.scoreMode === "winner_only" ? "#0d9488" : "#7350c8")}><ToggleButton value="zero_sum">三人互补记分</ToggleButton><ToggleButton value="winner_only">胜方只加分</ToggleButton></ToggleButtonGroup><Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 12 }}>{SCORE_MODE_HINTS[form.scoreMode]}</Typography></Box>
                    <Box sx={{ px: 1.4, py: 1.1, borderRadius: "8px", border: "1px solid", borderColor: form.extraMultiplierEnabled ? "#f0c36b" : "#dfe7f0", bgcolor: form.extraMultiplierEnabled ? "#fff8e8" : "#f8fafc" }}><FormControlLabel control={<Switch color="warning" checked={form.extraMultiplierEnabled} disabled={form.scoreMode !== "zero_sum"} onChange={event => setForm(current => ({ ...current, extraMultiplierEnabled: event.target.checked }))} />} label={<Typography sx={{ fontWeight: 900 }}>允许玩家额外翻倍</Typography>} /><Typography sx={{ ml: 6, mt: -0.4, color: "#66758a", fontSize: 12 }}>{form.scoreMode === "zero_sum" ? "你们有“看牌后加倍”的玩法时打开：农民加倍只影响自己和地主，地主加倍两边都翻。默认关闭。" : "个人加倍需要输赢互补，避免只有奖励、没有输分风险的无成本加倍。"}</Typography></Box>
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.2 }}><Box><TextField fullWidth select size="small" label="炸弹 / 王炸" value={form.bombRule} onChange={event => setForm(current => ({ ...current, bombRule: event.target.value }))}><MenuItem value="double">每次翻倍</MenuItem><MenuItem value="add_base">每次加一倍底分</MenuItem></TextField><Typography sx={{ mt: 0.5, color: "#66758a", fontSize: 12 }}>{MULTIPLIER_HINTS[form.bombRule]}</Typography></Box><Box><TextField fullWidth select size="small" label="春天 / 反春天" value={form.springRule} onChange={event => setForm(current => ({ ...current, springRule: event.target.value }))}><MenuItem value="double">每次翻倍</MenuItem><MenuItem value="add_base">每次加一倍底分</MenuItem></TextField><Typography sx={{ mt: 0.5, color: "#66758a", fontSize: 12 }}>{MULTIPLIER_HINTS[form.springRule]}</Typography></Box></Box>
                    {!rulesAreDefault && <Button size="small" startIcon={<RestartAltIcon />} onClick={resetRules} sx={{ alignSelf: "flex-start" }}>恢复默认</Button>}
                </Stack></Collapse>
            </Box>
            </>}
        </Stack></DialogContent><DialogActions><Button onClick={() => setCreateOpen(false)} disabled={creating}>取消</Button><Button variant="contained" color="secondary" onClick={createGame} disabled={creating}>{creating ? "正在创建" : createMode === "online" ? "创建线上牌桌" : "创建并开始记分"}</Button></DialogActions></Dialog>
        <Dialog open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} fullWidth maxWidth="xs"><DialogTitle sx={{ fontWeight: 900 }}>删除斗地主牌局？</DialogTitle><DialogContent><Typography color="text.secondary">将删除全部逐把记录和战况总结，且无法恢复。</Typography></DialogContent><DialogActions><Button onClick={() => setDeleteTarget(null)}>取消</Button><Button color="error" variant="contained" onClick={deleteGame}>删除牌局</Button></DialogActions></Dialog>
    </Box>;
}

function OnlineCreateFields({ form, onChange, advancedOpen, onToggleAdvanced }) {
    return <>
        <Box>
            <Typography sx={{ mb: 1, fontWeight: 900 }}>玩法</Typography>
            <ToggleButtonGroup exclusive fullWidth size="small" value={form.variant} onChange={(_, value) => value && onChange("variant", value)} sx={choiceGroupSx("#7350c8")}>
                {Object.entries(VARIANT_LABELS).map(([value, label]) => <ToggleButton key={value} value={value}>{label}</ToggleButton>)}
            </ToggleButtonGroup>
            <Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 12 }}>{VARIANT_HINTS[form.variant]}</Typography>
        </Box>
        <Box data-guide="online-default-rules" sx={{ px: 1.5, py: 1.25, borderRadius: "8px", border: "1px solid #cfe0f5", borderLeft: "4px solid #2563eb", bgcolor: "#f5f9ff" }}>
            <Typography sx={{ fontWeight: 900 }}>默认规则</Typography>
            <Typography sx={{ mt: 0.4, fontSize: 13, color: "#33445a", lineHeight: 1.65 }}>叫分 1-3（三人都不叫就重发），叫几分底分就是几倍；炸弹、王炸、春天、反春天各 ×2；地主赢两个农民各给一份，输了赔两份。每人每步 {form.turnSeconds} 秒，超时自动托管。</Typography>
            <Typography sx={{ mt: 0.6, fontSize: 12.5, color: "#66758a" }}>创建后把邀请链接发给朋友，没人来就让电脑补位（简单 / 普通 / 困难）。电脑只看自己的牌和桌上出过的牌。</Typography>
        </Box>
        <Box>
            <Button fullWidth color="inherit" startIcon={<TuneIcon />} endIcon={advancedOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />} onClick={onToggleAdvanced} sx={{ justifyContent: "space-between", px: 1.25, py: 0.9, borderRadius: "8px", bgcolor: "#f2f6fa", color: "#33445a", fontWeight: 800, "& .MuiButton-endIcon": { ml: "auto" } }}>高级设置（时限、底分、加倍、游客）</Button>
            <Collapse in={advancedOpen} unmountOnExit><Stack spacing={2} sx={{ pt: 2 }}>
                <Box><Typography sx={{ mb: 1, fontWeight: 900 }}>每步时限</Typography><ToggleButtonGroup exclusive fullWidth size="small" value={form.turnSeconds} onChange={(_, value) => value && onChange("turnSeconds", value)} sx={choiceGroupSx("#0d9488")}>{[15, 30, 60].map(value => <ToggleButton key={value} value={value}>{value} 秒</ToggleButton>)}</ToggleButtonGroup></Box>
                <TextField fullWidth label="每分底分" type="number" size="small" value={form.defaultBaseScore} onChange={event => onChange("defaultBaseScore", event.target.value)} inputProps={{ min: 1, max: 100 }} helperText="叫 3 分、底分 1 时，本把底分为 3。" />
                <Box><Typography sx={{ mb: 1, fontWeight: 900 }}>积分模式</Typography><ToggleButtonGroup exclusive fullWidth size="small" value={form.scoreMode} onChange={(_, value) => { if (!value) return; onChange("scoreMode", value); if (value !== "zero_sum") onChange("doublingEnabled", false); }} sx={choiceGroupSx(form.scoreMode === "winner_only" ? "#0d9488" : "#7350c8")}><ToggleButton value="zero_sum">三人互补记分</ToggleButton><ToggleButton value="winner_only">胜方只加分</ToggleButton></ToggleButtonGroup><Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 12 }}>{SCORE_MODE_HINTS[form.scoreMode]}</Typography></Box>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.2 }}>
                    <TextField fullWidth select size="small" label="炸弹 / 王炸" value={form.bombRule} onChange={event => onChange("bombRule", event.target.value)}><MenuItem value="double">每次翻倍</MenuItem><MenuItem value="add_base">每次加一倍底分</MenuItem></TextField>
                    <TextField fullWidth select size="small" label="春天 / 反春天" value={form.springRule} onChange={event => onChange("springRule", event.target.value)}><MenuItem value="double">每次翻倍</MenuItem><MenuItem value="add_base">每次加一倍底分</MenuItem></TextField>
                </Box>
                <FormControlLabel control={<Switch color="warning" checked={form.doublingEnabled} disabled={form.scoreMode !== "zero_sum"} onChange={event => onChange("doublingEnabled", event.target.checked)} />} label={<Box><Typography sx={{ fontWeight: 900 }}>没轮到叫分的农民可以加倍</Typography><Typography sx={{ color: "#66758a", fontSize: 12 }}>有人直接叫 3 分时，后面没轮到叫分的农民可以看牌后加倍一次（×2），只影响自己和地主；地主和叫过分的人不能加倍。仅三人互补记分可用。</Typography></Box>} />
                <FormControlLabel control={<Switch checked={!form.allowGuests} onChange={event => onChange("allowGuests", !event.target.checked)} />} label={<Box><Typography sx={{ fontWeight: 900 }}>仅登录用户可坐下</Typography><Typography sx={{ color: "#66758a", fontSize: 12 }}>默认未登录的游客也能凭链接坐下；打开后游客只能观战。</Typography></Box>} />
            </Stack></Collapse>
        </Box>
    </>;
}
