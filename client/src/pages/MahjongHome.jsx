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
    FormControlLabel,
    IconButton,
    Paper,
    Stack,
    Switch,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import PersonOutlineOutlinedIcon from "@mui/icons-material/PersonOutlineOutlined";
import SearchIcon from "@mui/icons-material/Search";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import { extractMahjongError, writeStoredLinks } from "../api/mahjongScoreApi";
import { MahjongIcon } from "../components/GameIcons";
import MahjongGuide from "../components/mahjong/MahjongGuide";
import SiteFooter from "../components/SiteFooter";
import { readGuidePref, writeGuidePref } from "../utils/guidePref";
import { formatScore, formatShortTime, parseStrictPositiveInt } from "../utils/mahjongScore";

const GUIDE_STORAGE_KEY = "scorehub:mahjong:guide-collapsed";
const DEFAULT_PLAYER_NAMES_4 = ["东家", "南家", "西家", "北家"];
const DEFAULT_PLAYER_NAMES_3 = ["东家", "南家", "西家"];
const BUY_IN_PRESETS = [100, 200, 500];

const STATUS_META = {
    waiting: { label: "等待开局", color: "warning" },
    active: { label: "进行中", color: "success" },
    settled: { label: "已结算", color: "default" },
};

const MODE_OPTIONS = [
    {
        value: "host_only",
        title: "单机记分",
        text: "房主一人记分，其余牌友扫码看实时只读看板",
        Icon: PersonOutlineOutlinedIcon,
    },
    {
        value: "multi_confirm",
        title: "多人核对",
        text: "每人手机入座，每把全桌确认入账（可加线下席位）",
        Icon: GroupsOutlinedIcon,
    },
];

function createDefaultForm() {
    return {
        recordMode: "host_only",
        seatCount: 4,
        name: "",
        initialBuyIn: "100",
        playerNames: [...DEFAULT_PLAYER_NAMES_4],
        allowGuests: true,
    };
}

/**
 * 麻将记分首页与新建牌局弹窗（对齐 PLAN §3 / §6.2 / §8.2）：
 * - 严格包含 overflowY: "auto" 以支持移动端平滑滚动
 * - 建桌支持 A 模式（host_only）与 B 模式（multi_confirm），3/4 人，统一初始带入额（正整数）
 * - 不含任何底分/番数计算器/封顶/汇率设置
 */
export default function MahjongHome() {
    const navigate = useNavigate();
    const [games, setGames] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [query, setQuery] = useState("");
    const [modeFilter, setModeFilter] = useState("all");

    const [guideOpen, setGuideOpen] = useState(() => readGuidePref(GUIDE_STORAGE_KEY));
    const [guideTab, setGuideTab] = useState("rules");

    const [createOpen, setCreateOpen] = useState(false);
    const [form, setForm] = useState(createDefaultForm);
    const [creating, setCreating] = useState(false);
    const [createError, setCreateError] = useState("");

    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState("");

    const loadGames = useCallback(async () => {
        setError("");
        try {
            const list = await api.mahjong.listGames(query.trim());
            setGames(list);
        } catch (err) {
            setError(extractMahjongError(err, "麻将牌局列表加载失败，请稍后重试。"));
        } finally {
            setLoading(false);
        }
    }, [query]);

    useEffect(() => {
        const timer = window.setTimeout(loadGames, 200);
        return () => window.clearTimeout(timer);
    }, [loadGames]);

    const stats = useMemo(() => ({
        total: games.length,
        active: games.filter((g) => g.status !== "settled").length,
        hostOnly: games.filter((g) => g.record_mode === "host_only").length,
        multiConfirm: games.filter((g) => g.record_mode === "multi_confirm").length,
    }), [games]);

    const visibleGames = useMemo(() => {
        if (modeFilter === "all") return games;
        return games.filter((g) => g.record_mode === modeFilter);
    }, [games, modeFilter]);

    const guideExpanded = guideOpen ?? (!loading && games.length === 0 && !query.trim());
    const toggleGuide = () => {
        const next = !guideExpanded;
        writeGuidePref(GUIDE_STORAGE_KEY, next);
        setGuideOpen(next);
    };

    const openCreate = () => {
        setForm(createDefaultForm());
        setCreateError("");
        setCreateOpen(true);
    };

    const handleSeatCountChange = (nextCount) => {
        if (nextCount !== 3 && nextCount !== 4) return;
        setForm((prev) => {
            const defaults = nextCount === 3 ? DEFAULT_PLAYER_NAMES_3 : DEFAULT_PLAYER_NAMES_4;
            const nextNames = Array.from({ length: nextCount }, (_, idx) => prev.playerNames[idx] || defaults[idx]);
            return { ...prev, seatCount: nextCount, playerNames: nextNames };
        });
    };

    // 建桌校验（严格拦截非法带入额、空昵称或重名）
    const buyInValidation = parseStrictPositiveInt(form.initialBuyIn);
    const hostOnlyNameError = useMemo(() => {
        if (form.recordMode !== "host_only") return "";
        const trimmed = form.playerNames.slice(0, form.seatCount).map((n) => n.trim());
        if (trimmed.some((n) => !n)) return "请填写全部玩家昵称";
        if (new Set(trimmed).size !== trimmed.length) return "同桌玩家昵称不能重复";
        return "";
    }, [form.recordMode, form.playerNames, form.seatCount]);

    const canCreate = buyInValidation.ok && !hostOnlyNameError && !creating;

    const handleCreate = async () => {
        if (!canCreate) return;
        setCreating(true);
        setCreateError("");
        try {
            const result = await api.mahjong.createGame({
                name: form.name.trim(),
                recordMode: form.recordMode,
                seatCount: form.seatCount,
                initialBuyIn: buyInValidation.value,
                playerNames: form.recordMode === "host_only" ? form.playerNames.slice(0, form.seatCount) : undefined,
                allowGuests: form.allowGuests,
            });
            writeStoredLinks(result.id, {
                readonlyToken: result.readonlyToken || "",
                inviteToken: result.inviteToken || "",
            });
            setCreateOpen(false);
            navigate(`/games/mahjong/${result.id}`);
        } catch (err) {
            setCreateError(extractMahjongError(err, "创建牌局失败，请检查输入后重试。"));
        } finally {
            setCreating(false);
        }
    };

    const handleDelete = async () => {
        if (!deleteTarget || deleting) return;
        setDeleting(true);
        setDeleteError("");
        try {
            await api.mahjong.deleteGame(deleteTarget.id);
            setGames((prev) => prev.filter((g) => g.id !== deleteTarget.id));
            setDeleteTarget(null);
        } catch (err) {
            setDeleteError(extractMahjongError(err, "删除牌局失败，请稍后重试。"));
        } finally {
            setDeleting(false);
        }
    };

    return (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 2.5, md: 4.5 } }}>
            <Container maxWidth="lg">
                {/* 标题与主入口 */}
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "flex-end" }} spacing={2} sx={{ mb: 2.5 }}>
                    <Box>
                        <Typography sx={{ color: "#7c3aed", fontSize: 12.5, fontWeight: 900, letterSpacing: "0.06em" }}>
                            MAHJONG SCORE
                        </Typography>
                        <Typography component="h1" variant="h4" sx={{ mt: 0.4, fontWeight: 900, color: "#102033", fontSize: { xs: 26, md: 32 } }}>
                            麻将记分
                        </Typography>
                        <Typography sx={{ mt: 0.75, color: "#66758a", fontSize: 14 }}>
                            3–4 人通用零和筹码记分台：只直接填整数分，支持单机记账扫码看账，或每人手机入座全桌核对确认。
                        </Typography>
                    </Box>
                    <Button
                        variant="contained"
                        size="large"
                        startIcon={<AddIcon />}
                        onClick={openCreate}
                        sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" }, flexShrink: 0 }}
                    >
                        新建麻将牌局
                    </Button>
                </Stack>

                {/* 四分类可折叠指南 */}
                <MahjongGuide
                    open={guideExpanded}
                    onToggle={toggleGuide}
                    onCreate={openCreate}
                    tab={guideTab}
                    onTabChange={setGuideTab}
                />

                {/* 统计与筛选条 */}
                <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: 2, mb: 2.25, p: 1.75, bgcolor: "#ffffff" }}>
                    <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} alignItems={{ xs: "stretch", md: "center" }}>
                        <Stack direction="row" spacing={3} alignItems="center">
                            <Stack direction="row" spacing={1} alignItems="center">
                                <MahjongIcon sx={{ color: "#7c3aed", fontSize: 26 }} />
                                <Box>
                                    <Typography sx={{ color: "#8491a3", fontSize: 11.5 }}>牌局总数</Typography>
                                    <Typography sx={{ fontWeight: 900, fontSize: 20, lineHeight: 1.15 }}>{stats.total}</Typography>
                                </Box>
                            </Stack>
                            <Stack direction="row" spacing={1} alignItems="center">
                                <GroupsOutlinedIcon sx={{ color: "#0d9488", fontSize: 26 }} />
                                <Box>
                                    <Typography sx={{ color: "#8491a3", fontSize: 11.5 }}>进行中</Typography>
                                    <Typography sx={{ fontWeight: 900, fontSize: 20, lineHeight: 1.15 }}>{stats.active}</Typography>
                                </Box>
                            </Stack>
                        </Stack>

                        <ToggleButtonGroup
                            exclusive
                            size="small"
                            value={modeFilter}
                            onChange={(_, val) => val && setModeFilter(val)}
                            aria-label="按记分模式筛选"
                            sx={{ "& .MuiToggleButton-root": { px: 1.25, fontWeight: 800, whiteSpace: "nowrap" } }}
                        >
                            <ToggleButton value="all">全部 {stats.total}</ToggleButton>
                            <ToggleButton value="host_only">单机 {stats.hostOnly}</ToggleButton>
                            <ToggleButton value="multi_confirm">多人核对 {stats.multiConfirm}</ToggleButton>
                        </ToggleButtonGroup>

                        <TextField
                            size="small"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="搜索牌局名称"
                            sx={{ ml: { md: "auto" }, minWidth: { md: 240 } }}
                            InputProps={{ startAdornment: <SearchIcon fontSize="small" sx={{ mr: 0.75, color: "#8491a3" }} /> }}
                        />
                    </Stack>
                </Paper>

                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

                {loading ? (
                    <Box sx={{ minHeight: 220, display: "grid", placeItems: "center" }}>
                        <CircularProgress />
                    </Box>
                ) : games.length === 0 ? (
                    <Paper elevation={0} sx={{ p: { xs: 4, sm: 6 }, textAlign: "center", border: "1px dashed #c8d4e2", borderRadius: 2.5, bgcolor: "#ffffff" }}>
                        <MahjongIcon sx={{ fontSize: 44, color: "#7c3aed" }} />
                        <Typography sx={{ mt: 1.25, fontWeight: 900, fontSize: 17 }}>还没有麻将记分牌局</Typography>
                        <Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 13.5 }}>
                            新建一桌，设定统一初始带入分，支持一人记账大家扫码看，或每人手机入座全桌核对。
                        </Typography>
                        <Button
                            variant="contained"
                            startIcon={<AddIcon />}
                            onClick={openCreate}
                            sx={{ mt: 2, bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                        >
                            新建麻将牌局
                        </Button>
                    </Paper>
                ) : visibleGames.length === 0 ? (
                    <Paper elevation={0} sx={{ p: 4, textAlign: "center", border: "1px dashed #c8d4e2", borderRadius: 2.5, color: "#66758a", bgcolor: "#ffffff" }}>
                        当前筛选下没有牌局。
                    </Paper>
                ) : (
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 1.75 }}>
                        {visibleGames.map((game) => {
                            const statusMeta = STATUS_META[game.status] || { label: game.status, color: "default" };
                            const isMulti = game.record_mode === "multi_confirm";
                            const accent = isMulti ? "#7c3aed" : "#0d9488";
                            return (
                                <Paper
                                    key={game.id}
                                    elevation={0}
                                    sx={{
                                        border: "1px solid #dfe7f0",
                                        borderLeft: `5px solid ${accent}`,
                                        borderRadius: 2,
                                        bgcolor: "#ffffff",
                                        overflow: "hidden",
                                        "&:hover": { borderColor: accent, boxShadow: "0 10px 24px rgba(16,32,51,0.08)" },
                                    }}
                                >
                                    <Stack direction="row" alignItems="stretch">
                                        <Button
                                            variant="text"
                                            color="inherit"
                                            onClick={() => navigate(`/games/mahjong/${game.id}`)}
                                            sx={{ flex: 1, minWidth: 0, p: 2, textAlign: "left", justifyContent: "flex-start", borderRadius: 0, font: "inherit" }}
                                        >
                                            <Box sx={{ width: "100%" }}>
                                                <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                                                    <Typography noWrap sx={{ fontWeight: 900, fontSize: 16.5, color: "#102033" }}>
                                                        {game.name}
                                                    </Typography>
                                                    <Chip size="small" label={statusMeta.label} color={statusMeta.color} sx={{ flexShrink: 0, fontWeight: 800 }} />
                                                </Stack>

                                                <Stack direction="row" spacing={0.65} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.75 }}>
                                                    <Chip
                                                        size="small"
                                                        label={isMulti ? "多人核对" : "单机记分"}
                                                        sx={{ height: 21, fontSize: 11, fontWeight: 800, bgcolor: isMulti ? "#f5f3ff" : "#e7f8f5", color: accent }}
                                                    />
                                                    {game.is_owner === false && (
                                                        <Chip size="small" label="我参与的" variant="outlined" sx={{ height: 21, fontSize: 11, fontWeight: 800 }} />
                                                    )}
                                                    {game.has_pending_proposal && (
                                                        <Chip size="small" label="待确认提案" sx={{ height: 21, fontSize: 11, fontWeight: 900, bgcolor: "#fef3c7", color: "#b45309" }} />
                                                    )}
                                                </Stack>

                                                <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mt: 1.15 }}>
                                                    <Chip size="small" label={`${game.seated_count ?? game.seat_count}/${game.seat_count} 人`} sx={{ bgcolor: "#f3f6fa", fontSize: 11.5 }} />
                                                    <Chip size="small" label={`带入 ${formatScore(game.initial_buy_in)} 分`} sx={{ bgcolor: "#f3f6fa", fontSize: 11.5 }} />
                                                    <Chip size="small" label={`${game.round_count || 0} 把`} sx={{ bgcolor: "#f3f6fa", fontSize: 11.5 }} />
                                                    {game.updated_at && (
                                                        <Typography sx={{ fontSize: 11.5, color: "#8491a3", alignSelf: "center" }}>
                                                            {formatShortTime(game.updated_at)} 更新
                                                        </Typography>
                                                    )}
                                                </Stack>
                                            </Box>
                                        </Button>

                                        {game.is_owner !== false && (
                                            <Tooltip title="删除牌局">
                                                <IconButton
                                                    aria-label="删除牌局"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setDeleteError("");
                                                        setDeleteTarget(game);
                                                    }}
                                                    sx={{ alignSelf: "flex-start", m: 0.75, color: "#b42318" }}
                                                >
                                                    <DeleteOutlineOutlinedIcon fontSize="small" />
                                                </IconButton>
                                            </Tooltip>
                                        )}
                                    </Stack>
                                </Paper>
                            );
                        })}
                    </Box>
                )}

                <SiteFooter sx={{ mt: 4 }} />
            </Container>

            {/* 新建麻将牌局弹窗 */}
            <Dialog open={createOpen} onClose={() => !creating && setCreateOpen(false)} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: 2.5 } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>新建麻将记分牌局</DialogTitle>
                <DialogContent dividers>
                    <Stack spacing={1.75} sx={{ pt: 0.5 }}>
                        {createError && <Alert severity="error">{createError}</Alert>}

                        {/* 模式二选一：单机记分 / 多人核对 */}
                        <Box>
                            <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#33445a", mb: 0.75 }}>
                                记分核对模式
                            </Typography>
                            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1 }}>
                                {MODE_OPTIONS.map((opt) => {
                                    const ModeIcon = opt.Icon;
                                    const active = form.recordMode === opt.value;
                                    return (
                                        <Button
                                            key={opt.value}
                                            variant={active ? "contained" : "outlined"}
                                            color="inherit"
                                            aria-pressed={active}
                                            onClick={() => setForm((prev) => ({ ...prev, recordMode: opt.value }))}
                                            sx={{
                                                p: 1.25,
                                                justifyContent: "flex-start",
                                                alignItems: "flex-start",
                                                textAlign: "left",
                                                borderColor: active ? "#7c3aed" : "#dfe7f0",
                                                ...(active
                                                    ? { bgcolor: "#7c3aed", color: "#fff", "&:hover": { bgcolor: "#6d28d9" } }
                                                    : { color: "#102033", bgcolor: "#fff" }),
                                            }}
                                        >
                                            <Box>
                                                <Stack direction="row" spacing={0.6} alignItems="center">
                                                    <ModeIcon fontSize="small" />
                                                    <Typography sx={{ fontWeight: 900, fontSize: 14 }}>{opt.title}</Typography>
                                                </Stack>
                                                <Typography sx={{ mt: 0.4, fontSize: 11.5, opacity: 0.88, lineHeight: 1.45 }}>
                                                    {opt.text}
                                                </Typography>
                                            </Box>
                                        </Button>
                                    );
                                })}
                            </Box>
                        </Box>

                        <TextField
                            size="small"
                            label="牌局名称（可选）"
                            placeholder="留空自动生成，如：麻将记分 · 12-16 20:00"
                            value={form.name}
                            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                            inputProps={{ maxLength: 50 }}
                            fullWidth
                        />

                        {/* 人数选择：4 人 / 3 人 */}
                        <Box>
                            <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#33445a", mb: 0.65 }}>
                                牌桌人数
                            </Typography>
                            <ToggleButtonGroup
                                exclusive
                                fullWidth
                                size="small"
                                value={form.seatCount}
                                onChange={(_, val) => val && handleSeatCountChange(val)}
                                sx={{ "& .MuiToggleButton-root": { fontWeight: 900, "&.Mui-selected": { bgcolor: "#ede9fe", color: "#5b21b6" } } }}
                            >
                                <ToggleButton value={4}>4 人桌（默认）</ToggleButton>
                                <ToggleButton value={3}>3 人桌</ToggleButton>
                            </ToggleButtonGroup>
                        </Box>

                        {/* 统一初始带入额（正整数，全员一致） */}
                        <Box>
                            <TextField
                                size="small"
                                required
                                label="统一初始带入额（正整数）"
                                value={form.initialBuyIn}
                                onChange={(e) => setForm((prev) => ({ ...prev, initialBuyIn: e.target.value }))}
                                inputProps={{ inputMode: "numeric" }}
                                error={!buyInValidation.ok}
                                helperText={buyInValidation.ok
                                    ? "全桌每人初始筹码完全相同（只算分不算钱，不支持单人改初始值）"
                                    : buyInValidation.error}
                                fullWidth
                            />
                            <Stack direction="row" spacing={0.75} sx={{ mt: 0.85 }} flexWrap="wrap" useFlexGap>
                                {BUY_IN_PRESETS.map((preset) => (
                                    <Button
                                        key={preset}
                                        size="small"
                                        variant={String(form.initialBuyIn) === String(preset) ? "contained" : "outlined"}
                                        onClick={() => setForm((prev) => ({ ...prev, initialBuyIn: String(preset) }))}
                                        sx={String(form.initialBuyIn) === String(preset)
                                            ? { bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" }, minHeight: 28, fontSize: 12 }
                                            : { borderColor: "#ddd6fe", color: "#5b21b6", minHeight: 28, fontSize: 12 }}
                                    >
                                        {preset} 分
                                    </Button>
                                ))}
                            </Stack>
                        </Box>

                        {/* A 模式：直接填写 N 位玩家昵称 */}
                        {form.recordMode === "host_only" && (
                            <Box>
                                <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#33445a", mb: 0.75 }}>
                                    玩家昵称（不可重名）
                                </Typography>
                                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1 }}>
                                    {Array.from({ length: form.seatCount }, (_, idx) => (
                                        <TextField
                                            key={idx}
                                            size="small"
                                            label={`${idx + 1} 号位`}
                                            value={form.playerNames[idx] ?? ""}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setForm((prev) => {
                                                    const next = [...prev.playerNames];
                                                    next[idx] = val;
                                                    return { ...prev, playerNames: next };
                                                });
                                            }}
                                            inputProps={{ maxLength: 20 }}
                                        />
                                    ))}
                                </Box>
                                {hostOnlyNameError && (
                                    <Typography sx={{ mt: 0.5, fontSize: 12, color: "#b42318", fontWeight: 700 }}>
                                        {hostOnlyNameError}
                                    </Typography>
                                )}
                            </Box>
                        )}

                        {/* B 模式：游客入座开关 */}
                        {form.recordMode === "multi_confirm" && (
                            <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#faf8ff", border: "1px solid #ede9fe" }}>
                                <FormControlLabel
                                    control={(
                                        <Switch
                                            checked={form.allowGuests}
                                            onChange={(e) => setForm((prev) => ({ ...prev, allowGuests: e.target.checked }))}
                                        />
                                    )}
                                    label={<Typography sx={{ fontSize: 13.5, fontWeight: 800 }}>允许未登录游客扫码入座</Typography>}
                                />
                                <Typography sx={{ fontSize: 12, color: "#64748b", mt: 0.25, lineHeight: 1.6 }}>
                                    创建后你自动坐 1 号位进入大厅。朋友扫邀请码就能坐下，没带手机的牌友可在大厅添加为「线下席位」。
                                </Typography>
                            </Box>
                        )}
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, py: 1.5 }}>
                    <Button onClick={() => setCreateOpen(false)} disabled={creating}>取消</Button>
                    <Button
                        variant="contained"
                        disabled={!canCreate}
                        onClick={handleCreate}
                        sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                    >
                        {creating ? "创建中..." : "创建并进入牌桌"}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 删除牌局二次确认 */}
            <Dialog open={Boolean(deleteTarget)} onClose={() => !deleting && setDeleteTarget(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>删除麻将牌局</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.25} sx={{ pt: 0.5 }}>
                        {deleteError && <Alert severity="error">{deleteError}</Alert>}
                        <Typography sx={{ fontSize: 13.5, color: "#33445a" }}>
                            确定删除「<strong>{deleteTarget?.name}</strong>」吗？这将永久清除该桌的全部流水、补码与审计记录，且无法恢复。
                        </Typography>
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setDeleteTarget(null)} disabled={deleting}>取消</Button>
                    <Button variant="contained" color="error" onClick={handleDelete} disabled={deleting}>
                        {deleting ? "删除中..." : "确认删除"}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
