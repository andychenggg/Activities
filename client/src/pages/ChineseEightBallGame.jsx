import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Container,
    IconButton,
    Paper,
    Snackbar,
    Stack,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import FullscreenIcon from "@mui/icons-material/Fullscreen";
import ReplayIcon from "@mui/icons-material/Replay";
import { useNavigate, useParams } from "react-router-dom";
import ChineseEightBallFormFields from "../components/ChineseEightBallFormFields";
import { api } from "../api/api";
import { formFromChineseEightBallGame, validateChineseEightBallForm } from "../utils/chineseEightBallForm";

const SCORE_OPTIONS = [
    { type: "break_and_run", label: "炸清", field: "break_and_run_score", tone: "#688E58" },
    { type: "come_from_behind", label: "接清", field: "come_from_behind_score", tone: "#688E58" },
    { type: "normal", label: "普胜", field: "normal_score", tone: "#688E58" },
];

const BOARD_COLORS = {
    blue: "#024BAC",
    red: "#7C0A43",
    black: "#020301",
    score: "#EB9217",
    navy: "#172448",
    control: "#3B587F",
    green: "#688E58",
    white: "#FFFFFF",
};

const scoreLabelByType = { ...Object.fromEntries(SCORE_OPTIONS.map(item => [item.type, item.label])), manual_deduction: "手动减分" };
const numberFormat = new Intl.NumberFormat("zh-CN");

const scoreText = (value) => numberFormat.format(Number(value || 0));
const dateText = (value) => value ? new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value)) : "刚刚";
const raceLabel = (target) => `抢 ${scoreText(target)} 分（${scoreText(Number(target) * 2 - 1)}）`;
const isManualDeduction = (event) => event.score_type === "manual_deduction";
const manualEventTargetScore = (event) => {
    if (!isManualDeduction(event)) return null;
    try {
        const value = JSON.parse(event.adjustment_data || "{}").target_score;
        return Number.isSafeInteger(value) && value >= 0 ? value : null;
    } catch {
        return null;
    }
};

function scoreValue(game, type) {
    return Number(game[SCORE_OPTIONS.find(option => option.type === type)?.field] || 0);
}

function formatElapsedTime(value) {
    const totalSeconds = Math.max(0, Math.floor(Number(value || 0) / 1000));
    const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
    const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
    const seconds = String(totalSeconds % 60).padStart(2, "0");
    return `${hours}:${minutes}:${seconds}`;
}

function timerElapsedMs(timer, now) {
    const storedElapsed = Math.max(0, Number(timer?.elapsed_ms || 0));
    if (!timer?.running || !timer?.started_at_ms) return storedElapsed;
    return storedElapsed + Math.max(0, now - Number(timer.started_at_ms));
}

function ScoreCountRow({ side }) {
    return (
        <Box sx={{ width: "100%", px: "clamp(5px, 1.2vw, 16px)", pt: "clamp(4px, 1vh, 12px)", pb: "clamp(4px, 1vh, 10px)", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "clamp(2px, .55vw, 9px)" }}>
            {SCORE_OPTIONS.map((option) => (
                <Box key={option.type} sx={{ minWidth: 0, textAlign: "center", color: BOARD_COLORS.white }}>
                    <Typography sx={{ fontSize: "clamp(18px, 3.4vh, 38px)", lineHeight: 1, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{side[`${option.type}_count`] || 0}</Typography>
                    <Typography noWrap sx={{ mt: "clamp(2px, .7vh, 8px)", overflow: "hidden", textOverflow: "ellipsis", fontSize: "clamp(8px, 1.7vh, 17px)", lineHeight: 1, fontWeight: 700 }}>{option.label}</Typography>
                </Box>
            ))}
        </Box>
    );
}

function FullscreenScoreHalf({ side, sideIndex }) {
    const sideColor = sideIndex === 0 ? BOARD_COLORS.blue : BOARD_COLORS.red;
    return (
        <Box
            data-testid={`chinese-eight-ball-score-half-${sideIndex}`}
            sx={{
                minWidth: 0,
                minHeight: 0,
                display: "grid",
                gridTemplateRows: "clamp(58px, 14vh, 106px) minmax(0, 1fr)",
                border: `2px solid ${sideColor}`,
                color: BOARD_COLORS.white,
                bgcolor: BOARD_COLORS.black,
                textAlign: "center",
            }}
        >
            <Box sx={{ minWidth: 0, display: "grid", placeItems: "center", px: "clamp(5px, 1.2vw, 16px)", bgcolor: sideColor, borderBottom: "2px solid rgba(255,255,255,.42)" }}>
                <Typography noWrap sx={{ maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", fontSize: "clamp(27px, 5.8vw, 70px)", lineHeight: 1, letterSpacing: "0.01em", fontWeight: 500 }}>
                    {side.name}
                </Typography>
            </Box>
            <Box sx={{ minHeight: 0, display: "grid", gridTemplateRows: "minmax(0, 1fr) auto", bgcolor: BOARD_COLORS.black }}>
                <Typography sx={{ minHeight: 0, display: "grid", placeItems: "center", color: BOARD_COLORS.score, fontSize: "clamp(78px, 24vh, 184px)", lineHeight: 0.82, letterSpacing: "-0.04em", fontFamily: '"Helvetica Neue", "Arial Narrow", sans-serif', fontVariantNumeric: "tabular-nums", fontWeight: 300 }}>
                    {scoreText(side.score)}
                </Typography>
                <ScoreCountRow side={side} />
            </Box>
        </Box>
    );
}

function TimeBoard({ game, race, timer, now }) {
    const elapsed = timerElapsedMs(timer, now);
    const status = game.status === "completed"
        ? "比赛已结束"
        : timer?.running
            ? "计时中"
            : elapsed > 0
                ? "已暂停"
                : "未开启计时";
    return (
        <Box data-testid="chinese-eight-ball-time-board" sx={{ minWidth: 0, overflow: "hidden", display: "flex", flexDirection: "column", alignItems: "center", px: "clamp(3px, .55vw, 8px)", pt: "clamp(8px, 1.8vh, 20px)", textAlign: "center", color: BOARD_COLORS.white, bgcolor: BOARD_COLORS.navy, borderTop: "2px solid #4B4F58", borderBottom: "2px solid #4B4F58" }}>
            <Typography data-testid="chinese-eight-ball-timer" sx={{ width: "100%", overflow: "hidden", textAlign: "center", whiteSpace: "nowrap", fontSize: "clamp(20px, 3vw, 38px)", lineHeight: 1, fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>
                {formatElapsedTime(elapsed)}
            </Typography>
            <Stack direction="row" sx={{ width: "100%", mt: 0.35 }}>
                {["时", "分", "秒"].map(label => <Typography key={label} sx={{ flex: 1, textAlign: "center", fontSize: "clamp(9px, 1.25vw, 14px)" }}>{label}</Typography>)}
            </Stack>
            <Typography sx={{ alignSelf: "center", mt: 0.7, px: 1.1, py: 0.35, bgcolor: BOARD_COLORS.score, color: BOARD_COLORS.white, fontSize: "clamp(9px, 1.2vw, 13px)", lineHeight: 1, fontWeight: 800 }}>{status}</Typography>
            {race.enabled ? <Typography data-testid="chinese-eight-ball-max-games" sx={{ width: "100%", mt: "clamp(14px, 3.8vh, 34px)", textAlign: "center", color: BOARD_COLORS.white, fontSize: "clamp(34px, 5vw, 62px)", lineHeight: 1, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>（{scoreText(Number(race.target) * 2 - 1)}）</Typography> : null}
        </Box>
    );
}

function ScoreMenu({ option, sides, game, onScore, onClose, saving }) {
    const [sideIndex, setSideIndex] = useState(0);
    return (
        <Box sx={{ position: "absolute", zIndex: 6, inset: 0, display: "grid", placeItems: "center", p: 2, bgcolor: "rgba(2,3,1,.78)" }}>
            <Paper role="dialog" aria-modal="true" aria-label={`${option.label}记分`} elevation={0} sx={{ width: "min(420px, 100%)", p: { xs: 1.6, sm: 2.2 }, border: `2px solid ${BOARD_COLORS.control}`, borderRadius: 0, color: BOARD_COLORS.white, bgcolor: BOARD_COLORS.navy }}>
                <Typography sx={{ fontSize: "clamp(18px, 3vw, 24px)", fontWeight: 900 }}>{option.label}记分</Typography>
                <Typography sx={{ mt: 0.35, color: "#D9E4F6", fontSize: 13 }}>本次得分 +{scoreValue(game, option.type)}，请选择得分对象。</Typography>
                <Box sx={{ mt: 1.8, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1 }}>
                    {sides.map((side, index) => (
                        <Button key={side.side_index} onClick={() => setSideIndex(side.side_index)} aria-pressed={sideIndex === side.side_index} sx={{ minWidth: 0, minHeight: 48, border: sideIndex === side.side_index ? `3px solid ${BOARD_COLORS.white}` : "3px solid transparent", borderRadius: 0, color: BOARD_COLORS.white, bgcolor: index === 0 ? BOARD_COLORS.blue : BOARD_COLORS.red, fontWeight: 900, "&:hover": { bgcolor: index === 0 ? BOARD_COLORS.blue : BOARD_COLORS.red } }}>
                            {side.name}
                        </Button>
                    ))}
                </Box>
                <Stack direction="row" justifyContent="flex-end" spacing={1} sx={{ mt: 2 }}>
                    <Button onClick={onClose} disabled={saving} sx={{ borderRadius: 0, color: BOARD_COLORS.white }}>取消</Button>
                    <Button variant="contained" onClick={() => onScore(sideIndex)} disabled={saving} sx={{ borderRadius: 0, bgcolor: BOARD_COLORS.green, boxShadow: "none", "&:hover": { bgcolor: BOARD_COLORS.green, boxShadow: "none" } }}>{saving ? "正在记分" : "确定"}</Button>
                </Stack>
            </Paper>
        </Box>
    );
}

function ManualScoreMenu({ sides, sideIndex, targetScore, error, onSideChange, onTargetChange, onConfirm, onClose, saving }) {
    const selectedSide = sides[sideIndex];
    return (
        <Box sx={{ position: "absolute", zIndex: 6, inset: 0, display: "grid", placeItems: "center", p: 2, bgcolor: "rgba(2,3,1,.78)" }}>
            <Paper role="dialog" aria-modal="true" aria-label="手动修改分数" elevation={0} sx={{ width: "min(440px, 100%)", p: { xs: 1.6, sm: 2.2 }, border: `2px solid ${BOARD_COLORS.control}`, borderRadius: 0, color: BOARD_COLORS.white, bgcolor: BOARD_COLORS.navy }}>
                <Typography sx={{ fontSize: "clamp(18px, 3vw, 24px)", fontWeight: 900 }}>手动修改分数</Typography>
                <Typography sx={{ mt: 0.35, color: "#D9E4F6", fontSize: 13 }}>输入修改后的总分，而非单次得分。</Typography>
                <Typography sx={{ mt: 1.6, mb: 0.65, color: BOARD_COLORS.white, fontSize: 12, fontWeight: 900 }}>修改对象</Typography>
                <ToggleButtonGroup exclusive fullWidth size="small" value={sideIndex} onChange={(_, value) => value !== null && onSideChange(value)} sx={{ "& .MuiToggleButton-root": { borderRadius: 0, borderColor: BOARD_COLORS.control, color: BOARD_COLORS.white, fontWeight: 800, textTransform: "none" }, "& .Mui-selected": { color: `${BOARD_COLORS.white} !important`, bgcolor: `${BOARD_COLORS.control} !important` } }}>
                    {sides.map(side => <ToggleButton key={side.side_index} value={side.side_index}>{side.name}</ToggleButton>)}
                </ToggleButtonGroup>
                <TextField
                    autoFocus
                    fullWidth
                    sx={{ mt: 1.5, "& .MuiInputLabel-root": { color: "#D9E4F6" }, "& .MuiInputLabel-root.Mui-focused": { color: BOARD_COLORS.white }, "& .MuiOutlinedInput-root": { borderRadius: 0, color: BOARD_COLORS.white, "& fieldset": { borderColor: BOARD_COLORS.control }, "&:hover fieldset": { borderColor: BOARD_COLORS.white }, "&.Mui-focused fieldset": { borderColor: BOARD_COLORS.white } }, "& .MuiFormHelperText-root": { mx: 0, color: error ? "#FFB4AB" : "#D9E4F6" } }}
                    label={`${selectedSide?.name || "得分方"}修改后总分`}
                    type="number"
                    value={targetScore}
                    onChange={(event) => onTargetChange(event.target.value)}
                    inputProps={{ min: 0, step: 1 }}
                    error={Boolean(error)}
                    helperText={error || `当前总分：${scoreText(selectedSide?.score)}。增加计普胜，减少依次扣普胜、接清、炸清。`}
                />
                <Stack direction="row" justifyContent="flex-end" spacing={1} sx={{ mt: 1.8 }}>
                    <Button onClick={onClose} disabled={saving} sx={{ borderRadius: 0, color: BOARD_COLORS.white }}>取消</Button>
                    <Button variant="contained" onClick={onConfirm} disabled={saving} sx={{ borderRadius: 0, bgcolor: BOARD_COLORS.green, boxShadow: "none", "&:hover": { bgcolor: BOARD_COLORS.green, boxShadow: "none" } }}>{saving ? "正在保存" : "确定"}</Button>
                </Stack>
            </Paper>
        </Box>
    );
}

function FinishGameMenu({ onConfirm, onClose, saving }) {
    return (
        <Box sx={{ position: "absolute", zIndex: 6, inset: 0, display: "grid", placeItems: "center", p: 2, bgcolor: "rgba(2,3,1,.78)" }}>
            <Paper role="dialog" aria-modal="true" aria-label="结束比赛" elevation={0} sx={{ width: "min(390px, 100%)", p: { xs: 1.6, sm: 2.2 }, border: `2px solid ${BOARD_COLORS.control}`, borderRadius: 0, color: BOARD_COLORS.white, bgcolor: BOARD_COLORS.navy }}>
                <Typography sx={{ fontSize: "clamp(18px, 3vw, 24px)", fontWeight: 900 }}>结束比赛</Typography>
                <Typography sx={{ mt: 0.7, color: "#D9E4F6", fontSize: 14 }}>确认手动结束当前比赛？计时将停止，并自动退出全屏。</Typography>
                <Stack direction="row" justifyContent="flex-end" spacing={1} sx={{ mt: 2 }}>
                    <Button onClick={onClose} disabled={saving} sx={{ borderRadius: 0, color: BOARD_COLORS.white }}>取消</Button>
                    <Button variant="contained" onClick={onConfirm} disabled={saving} sx={{ borderRadius: 0, bgcolor: BOARD_COLORS.red, boxShadow: "none", "&:hover": { bgcolor: BOARD_COLORS.red, boxShadow: "none" } }}>{saving ? "正在结束" : "确定结束"}</Button>
                </Stack>
            </Paper>
        </Box>
    );
}

const controlButtonSx = {
    minWidth: 0,
    minHeight: "clamp(36px, 6.2vh, 52px)",
    px: "clamp(4px, 1vw, 14px)",
    border: "1px solid #6680A8",
    borderRadius: "2px",
    color: BOARD_COLORS.white,
    bgcolor: BOARD_COLORS.control,
    boxShadow: "none",
    fontSize: "clamp(10px, 1.65vw, 17px)",
    lineHeight: 1.1,
    fontWeight: 700,
    whiteSpace: "nowrap",
    "&:hover": { bgcolor: BOARD_COLORS.control, boxShadow: "none" },
    "&.Mui-disabled": { color: "rgba(255,255,255,.42)", bgcolor: "#2C3C58", borderColor: "#45536B" },
};

function FullscreenScoreboard({ boardRef, detail, now, onExit, onUndo, onManual, onSettings, scoreType, onScoreTypeChange, manualOpen, manualSideIndex, manualTargetScore: targetScore, manualError, finishOpen, onScore, onScoreClose, onManualSideChange, onManualTargetChange, onManualConfirm, onManualClose, onTimerStart, onTimerStop, onFinishOpen, onFinishConfirm, onFinishClose, saving, error, onErrorClose }) {
    const { game, sides, race, timer } = detail;
    const completed = game.status === "completed";
    const timerRunning = Boolean(timer?.running);
    const selectedOption = SCORE_OPTIONS.find(option => option.type === scoreType) || null;
    return (
        <Box ref={boardRef} data-testid="chinese-eight-ball-fullscreen-board" sx={{ position: "fixed", zIndex: 1400, inset: 0, width: "100vw", height: "100dvh", minHeight: 0, overflow: "hidden", p: "max(3px, env(safe-area-inset-top)) max(3px, env(safe-area-inset-right)) max(3px, env(safe-area-inset-bottom)) max(3px, env(safe-area-inset-left))", boxSizing: "border-box", color: BOARD_COLORS.white, bgcolor: BOARD_COLORS.black, fontFamily: '"Helvetica Neue", "PingFang SC", sans-serif', "&:fullscreen": { width: "100%", height: "100%", maxWidth: "none", maxHeight: "none" } }}>
            <Box sx={{ width: "100%", height: "100%", minWidth: 0, minHeight: 0, display: "grid", gridTemplateRows: "minmax(0, 1fr) auto auto", border: `2px solid ${BOARD_COLORS.black}`, bgcolor: BOARD_COLORS.navy }}>
                <Box sx={{ minWidth: 0, minHeight: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr) clamp(118px, 17vw, 220px) minmax(0, 1fr)", gap: 0, bgcolor: BOARD_COLORS.black }}>
                    <FullscreenScoreHalf side={sides[0]} sideIndex={0} />
                    <TimeBoard game={game} race={race} timer={timer} now={now} />
                    <FullscreenScoreHalf side={sides[1]} sideIndex={1} />
                </Box>
                <Stack direction="row" justifyContent="center" spacing={{ xs: 0.7, sm: 1 }} sx={{ px: 1, py: { xs: 0.55, sm: 0.8 }, bgcolor: BOARD_COLORS.navy, borderTop: "2px solid #33466E" }}>
                    {SCORE_OPTIONS.map(option => (
                        <Button key={option.type} onClick={() => onScoreTypeChange(option.type)} disabled={completed || saving} sx={{ minWidth: { xs: 84, sm: 112 }, minHeight: { xs: 34, sm: 42 }, border: "1px solid #87A17B", borderRadius: "2px", color: BOARD_COLORS.white, bgcolor: BOARD_COLORS.green, boxShadow: "none", fontSize: { xs: 12, sm: 15 }, fontWeight: 800, "&:hover": { bgcolor: BOARD_COLORS.green, boxShadow: "none" }, "&.Mui-disabled": { color: "rgba(255,255,255,.42)", bgcolor: "#455A43" } }}>
                            {option.label}
                        </Button>
                    ))}
                </Stack>
                <Box sx={{ minHeight: "clamp(44px, 8vh, 64px)", px: "clamp(5px, 1vw, 12px)", pb: "clamp(4px, .7vh, 7px)", display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: "clamp(3px, .6vw, 8px)", bgcolor: BOARD_COLORS.navy, borderTop: "2px solid #33466E" }}>
                    <Button onClick={onTimerStart} disabled={completed || timerRunning || saving} sx={controlButtonSx}>启动计时</Button>
                    <Button onClick={onTimerStop} disabled={completed || !timerRunning || saving} sx={controlButtonSx}>停止计时</Button>
                    <Button onClick={onFinishOpen} disabled={completed || saving} sx={{ ...controlButtonSx, bgcolor: BOARD_COLORS.red, "&:hover": { bgcolor: BOARD_COLORS.red, boxShadow: "none" } }}>结束比赛</Button>
                    <Button onClick={onUndo} disabled={completed || saving} sx={controlButtonSx}>回退</Button>
                    <Button onClick={onManual} disabled={completed || saving} sx={controlButtonSx}>手动修改</Button>
                    <Button onClick={onSettings} disabled={saving} sx={controlButtonSx}>球局设置</Button>
                    <Button onClick={onExit} sx={controlButtonSx}>退出全屏</Button>
                </Box>
            </Box>
            <Box sx={{ display: "none", position: "absolute", zIndex: 9, inset: 0, placeItems: "center", p: 3, textAlign: "center", bgcolor: BOARD_COLORS.navy, "@media (orientation: portrait)": { display: "grid" } }}>
                <Box>
                    <Typography sx={{ color: BOARD_COLORS.white, fontSize: "clamp(28px, 8vw, 48px)", fontWeight: 900 }}>请旋转至横屏</Typography>
                    <Typography sx={{ mt: 1, color: "#D9E4F6", fontSize: 15 }}>横屏才能完整显示中式八球记分台。</Typography>
                    <Button onClick={onExit} sx={{ ...controlButtonSx, mt: 3, minWidth: 128 }}>退出全屏</Button>
                </Box>
            </Box>
            <Snackbar
                open={Boolean(error)}
                autoHideDuration={2200}
                onClose={onErrorClose}
                anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
                sx={{ zIndex: 1450, bottom: "calc(clamp(44px, 8vh, 64px) + clamp(42px, 7vh, 60px) + 14px) !important", pointerEvents: "none" }}
            >
                <Alert severity="error" onClose={onErrorClose} sx={{ width: "min(520px, calc(100vw - 32px))", borderRadius: 0, pointerEvents: "auto" }}>{error}</Alert>
            </Snackbar>
            {selectedOption ? <ScoreMenu key={selectedOption.type} option={selectedOption} sides={sides} game={game} onScore={onScore} onClose={onScoreClose} saving={saving} /> : null}
            {manualOpen ? <ManualScoreMenu sides={sides} sideIndex={manualSideIndex} targetScore={targetScore} error={manualError} onSideChange={onManualSideChange} onTargetChange={onManualTargetChange} onConfirm={onManualConfirm} onClose={onManualClose} saving={saving} /> : null}
            {finishOpen ? <FinishGameMenu onConfirm={onFinishConfirm} onClose={onFinishClose} saving={saving} /> : null}
        </Box>
    );
}

export default function ChineseEightBallGame() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const boardRef = useRef(null);
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [settingsForm, setSettingsForm] = useState(null);
    const [settingsErrors, setSettingsErrors] = useState({});
    const [settingsError, setSettingsError] = useState("");
    const [savingSettings, setSavingSettings] = useState(false);
    const [fullscreenOpen, setFullscreenOpen] = useState(false);
    const [selectedScoreType, setSelectedScoreType] = useState(null);
    const [manualOpen, setManualOpen] = useState(false);
    const [manualSideIndex, setManualSideIndex] = useState(0);
    const [manualTargetScore, setManualTargetScore] = useState("0");
    const [manualError, setManualError] = useState("");
    const [scoring, setScoring] = useState(false);
    const [controlBusy, setControlBusy] = useState(false);
    const [finishOpen, setFinishOpen] = useState(false);
    const [timerNow, setTimerNow] = useState(() => Date.now());
    const timerRunning = Boolean(detail?.timer?.running);

    const loadGame = useCallback(async () => {
        try {
            setError("");
            const { data } = await api.getChineseEightBallGame(gameId);
            setDetail(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "球局加载失败，请稍后重试。");
        } finally {
            setLoading(false);
        }
    }, [gameId]);

    useEffect(() => {
        const timer = window.setTimeout(loadGame, 0);
        return () => window.clearTimeout(timer);
    }, [loadGame]);

    useEffect(() => {
        const handleFullscreenChange = () => {
            if (!document.fullscreenElement) setFullscreenOpen(false);
        };
        document.addEventListener("fullscreenchange", handleFullscreenChange);
        return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
    }, []);

    useEffect(() => {
        if (!fullscreenOpen) return undefined;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => { document.body.style.overflow = previousOverflow; };
    }, [fullscreenOpen]);

    useEffect(() => {
        if (!fullscreenOpen || !timerRunning) return undefined;
        const timer = window.setInterval(() => setTimerNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [fullscreenOpen, timerRunning]);

    const active = detail?.game.status === "active";
    const currentWinner = useMemo(() => {
        if (!detail || detail.race.winner_side_index === null) return null;
        return detail.sides[detail.race.winner_side_index];
    }, [detail]);

    const closeFullscreen = async () => {
        if (document.fullscreenElement) {
            try { await document.exitFullscreen(); } catch { /* fixed overlay will still close below */ }
        }
        setFullscreenOpen(false);
        setSelectedScoreType(null);
        setManualOpen(false);
        setFinishOpen(false);
    };

    const openFullscreen = async () => {
        setTimerNow(Date.now());
        flushSync(() => setFullscreenOpen(true));
        try {
            await boardRef.current?.requestFullscreen?.();
        } catch {
            // iPhone Safari does not support arbitrary-element fullscreen; retain the fixed full-viewport fallback.
        }
    };

    const openSettings = () => {
        if (!detail) return;
        setSettingsForm(formFromChineseEightBallGame(detail.game));
        setSettingsErrors({});
        setSettingsError("");
        setSettingsOpen(true);
    };

    const openSettingsFromFullscreen = async () => {
        await closeFullscreen();
        openSettings();
    };

    const updateSettings = (key, value) => {
        setSettingsForm(current => ({ ...current, [key]: value }));
        setSettingsErrors(current => {
            const next = { ...current };
            delete next[key];
            if (key === "endMode") delete next.raceTarget;
            return next;
        });
        setSettingsError("");
    };

    const saveSettings = async () => {
        if (!settingsForm || savingSettings) return;
        const validationErrors = validateChineseEightBallForm(settingsForm);
        if (Object.keys(validationErrors).length > 0) {
            setSettingsErrors(validationErrors);
            setSettingsError("请先修正标红的输入项。");
            return;
        }
        setSavingSettings(true);
        setSettingsErrors({});
        setSettingsError("");
        try {
            const { data } = await api.updateChineseEightBallGame(gameId, {
                ...settingsForm,
                normalScore: Number(settingsForm.normalScore),
                breakAndRunScore: Number(settingsForm.breakAndRunScore),
                comeFromBehindScore: Number(settingsForm.comeFromBehindScore),
                raceTarget: settingsForm.endMode === "race_to_score" ? Number(settingsForm.raceTarget) : null,
            });
            setDetail(data);
            setSettingsOpen(false);
        } catch (requestError) {
            setSettingsError(requestError?.response?.data?.error || "保存球局设置失败，请检查输入。");
        } finally {
            setSavingSettings(false);
        }
    };

    const recordScore = async (sideIndex, scoreType) => {
        if (!active || scoring) return;
        setScoring(true);
        try {
            const { data } = await api.addChineseEightBallScoreEvent(gameId, { sideIndex, scoreType });
            setDetail(data);
            setSelectedScoreType(null);
            setManualOpen(false);
            if (data.game.status === "completed") await closeFullscreen();
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "记分失败，请稍后重试。");
        } finally {
            setScoring(false);
        }
    };

    const undoScore = async () => {
        if (!active || scoring) return;
        setScoring(true);
        try {
            const { data } = await api.undoChineseEightBallScoreEvent(gameId);
            setDetail(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "回退失败，请稍后重试。");
        } finally {
            setScoring(false);
        }
    };

    const startTimer = async () => {
        if (!active || timerRunning || controlBusy || scoring) return;
        setControlBusy(true);
        setError("");
        try {
            const { data } = await api.startChineseEightBallTimer(gameId);
            setDetail(data);
            setTimerNow(Date.now());
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "启动计时失败，请稍后重试。");
        } finally {
            setControlBusy(false);
        }
    };

    const stopTimer = async () => {
        if (!active || !timerRunning || controlBusy || scoring) return;
        setControlBusy(true);
        setError("");
        try {
            const { data } = await api.stopChineseEightBallTimer(gameId);
            setDetail(data);
            setTimerNow(Date.now());
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "停止计时失败，请稍后重试。");
        } finally {
            setControlBusy(false);
        }
    };

    const finishGame = async () => {
        if (!active || controlBusy || scoring) return;
        setControlBusy(true);
        setError("");
        try {
            const { data } = await api.finishChineseEightBallGame(gameId);
            setDetail(data);
            setFinishOpen(false);
            await closeFullscreen();
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "结束比赛失败，请稍后重试。");
        } finally {
            setControlBusy(false);
        }
    };

    const reopenGame = async () => {
        try {
            const { data } = await api.reopenChineseEightBallGame(gameId);
            setDetail(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "重新开启失败，请稍后重试。");
        }
    };

    const openManual = () => {
        if (!detail) return;
        setManualSideIndex(0);
        setManualTargetScore(String(detail.sides[0].score));
        setManualError("");
        setSelectedScoreType(null);
        setManualOpen(true);
    };

    const changeManualSide = (sideIndex) => {
        setManualSideIndex(sideIndex);
        setManualTargetScore(String(detail?.sides[sideIndex]?.score ?? 0));
        setManualError("");
    };

    const changeManualTarget = (value) => {
        setManualTargetScore(value);
        setManualError("");
    };

    const saveManualScore = async () => {
        if (!active || scoring) return;
        const targetScore = Number(manualTargetScore);
        if (!Number.isSafeInteger(targetScore) || targetScore < 0) {
            setManualError("请输入非负整数总分");
            return;
        }
        setScoring(true);
        setManualError("");
        try {
            const { data } = await api.setChineseEightBallManualScore(gameId, { sideIndex: manualSideIndex, targetScore });
            setDetail(data);
            setManualOpen(false);
        } catch (requestError) {
            setManualError(requestError?.response?.data?.error || "手动修改分数失败，请稍后重试。");
        } finally {
            setScoring(false);
        }
    };

    if (loading) return <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}><CircularProgress /></Box>;
    if (!detail) return <Box sx={{ flex: 1, p: 3 }}><Alert severity="error">{error || "球局不存在"}</Alert></Box>;

    const { game, sides, events, race } = detail;
    return (
        <Box sx={{ flex: 1, overflowY: "auto", py: { xs: 2, md: 4 }, bgcolor: "#f5f8f6" }}>
            <Container maxWidth="md">
                <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1} sx={{ mb: 2.4 }}>
                    <Stack direction="row" spacing={0.75} sx={{ minWidth: 0 }}>
                        <Tooltip title="返回中式八球列表"><IconButton onClick={() => navigate("/games/billiards/chinese-eight-ball")}><ArrowBackIcon /></IconButton></Tooltip>
                        <Box sx={{ minWidth: 0 }}>
                            <Stack direction="row" spacing={0.7} alignItems="center"><Typography component="h1" variant="h5" noWrap sx={{ color: "#102c25", fontWeight: 900 }}>{game.name}</Typography><Chip size="small" label={active ? "进行中" : "已完成"} color={active ? "primary" : "success"} /></Stack>
                            <Typography sx={{ mt: 0.45, color: "#6d8178", fontSize: 13 }}>{sides[0].name} vs {sides[1].name}{race.enabled ? ` · ${raceLabel(race.target)}` : " · 无结束判定"}</Typography>
                        </Box>
                    </Stack>
                    <Stack direction="row" spacing={0.4}><Tooltip title="编辑球局设置"><IconButton aria-label="编辑球局设置" onClick={openSettings}><EditOutlinedIcon /></IconButton></Tooltip>{!active && <Tooltip title="重新开启"><IconButton aria-label="重新开启球局" color="primary" onClick={reopenGame}><ReplayIcon /></IconButton></Tooltip>}</Stack>
                </Stack>

                {error && !fullscreenOpen && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}
                {!active && <Alert severity="success" sx={{ mb: 2 }}>{currentWinner ? `${currentWinner.name} 已达到${race.target}分，本局完成。` : "本局已完成。"} 重新开启后可继续记分或回退。</Alert>}

                <Paper elevation={0} sx={{ overflow: "hidden", border: "1px solid #cfe1da", borderRadius: "14px", bgcolor: "#fff" }}>
                    <Box sx={{ p: { xs: 1.5, sm: 2.5 }, color: "#fff", bgcolor: BOARD_COLORS.navy }}>
                        <Stack direction="row" justifyContent="space-between" alignItems="center"><Box><Typography sx={{ fontSize: 12, fontWeight: 900, letterSpacing: 0.8 }}>CURRENT SCORE</Typography><Typography sx={{ mt: 0.4, fontWeight: 900 }}>当前比分</Typography></Box><Button variant="contained" startIcon={<FullscreenIcon />} onClick={openFullscreen} sx={{ bgcolor: "rgba(255,255,255,.16)", color: "#fff", boxShadow: "none", "&:hover": { bgcolor: "rgba(255,255,255,.24)", boxShadow: "none" } }}>进入全屏</Button></Stack>
                        <Box sx={{ mt: 2, display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 1 }}>
                            <Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ color: "rgba(255,255,255,.78)", fontWeight: 800 }}>{sides[0].name}</Typography><Typography sx={{ mt: 0.3, fontSize: { xs: 56, sm: 76 }, letterSpacing: "-0.06em", lineHeight: 0.9, fontVariantNumeric: "tabular-nums", fontWeight: 900 }}>{scoreText(sides[0].score)}</Typography></Box>
                            <Typography sx={{ color: "rgba(255,255,255,.45)", fontSize: 28, fontWeight: 900 }}>:</Typography>
                            <Box sx={{ minWidth: 0, textAlign: "right" }}><Typography noWrap sx={{ color: "rgba(255,255,255,.78)", fontWeight: 800 }}>{sides[1].name}</Typography><Typography sx={{ mt: 0.3, fontSize: { xs: 56, sm: 76 }, letterSpacing: "-0.06em", lineHeight: 0.9, fontVariantNumeric: "tabular-nums", fontWeight: 900 }}>{scoreText(sides[1].score)}</Typography></Box>
                        </Box>
                    </Box>
                    <Box sx={{ p: { xs: 1.5, sm: 2.5 } }}>
                        <Typography sx={{ color: "#204238", fontSize: 13, fontWeight: 900 }}>三种得分设置</Typography>
                        <Stack direction="row" spacing={0.8} flexWrap="wrap" sx={{ mt: 1 }}>{SCORE_OPTIONS.map(option => <Chip key={option.type} label={`${option.label} +${scoreValue(game, option.type)} 分`} sx={{ color: option.tone, bgcolor: `${option.tone}12`, fontWeight: 800 }} />)}</Stack>
                        <Typography sx={{ mt: 1.35, color: "#70847b", fontSize: 12 }}>全屏后，先选择绿色得分类型按钮，再在弹窗中选择得分方并确认。</Typography>
                    </Box>
                </Paper>

                <Paper elevation={0} sx={{ mt: 2.2, overflow: "hidden", border: "1px solid #d8e6e0", borderRadius: "12px", bgcolor: "#fff" }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 2, py: 1.4, borderBottom: "1px solid #e6eeea" }}><Typography sx={{ color: "#102c25", fontWeight: 900 }}>得分统计</Typography><Typography sx={{ color: "#758980", fontSize: 12 }}>共 {detail.event_count} 次得分</Typography></Stack>
                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>{sides.map((side, index) => <Box key={side.side_index} sx={{ p: { xs: 1.4, sm: 2 }, borderLeft: index ? "1px solid #e6eeea" : 0 }}><Typography noWrap sx={{ color: "#102c25", fontWeight: 900 }}>{side.name}</Typography><Stack spacing={0.55} sx={{ mt: 1 }}>{SCORE_OPTIONS.map(option => <Stack key={option.type} direction="row" justifyContent="space-between"><Typography sx={{ color: "#71867c", fontSize: 13 }}>{option.label}</Typography><Typography sx={{ color: option.tone, fontWeight: 900 }}>{side[`${option.type}_count`]} 次</Typography></Stack>)}</Stack></Box>)}</Box>
                </Paper>

                <Paper elevation={0} sx={{ mt: 2.2, overflow: "hidden", border: "1px solid #d8e6e0", borderRadius: "12px", bgcolor: "#fff" }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 2, py: 1.4, borderBottom: "1px solid #e6eeea" }}><Typography sx={{ color: "#102c25", fontWeight: 900 }}>最近得分</Typography><Typography sx={{ color: "#758980", fontSize: 12 }}>回退会撤销最后一条</Typography></Stack>
                    {events.length === 0 ? <Box sx={{ p: 4, textAlign: "center", color: "#71867c" }}>还没有得分记录，进入全屏开始记分。</Box> : <Stack divider={<Box sx={{ borderTop: "1px solid #edf2ef" }} />}>{[...events].reverse().slice(0, 10).map(event => <Stack key={event.id} direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 2, py: 1.1 }}><Box><Typography sx={{ color: "#204238", fontWeight: 900 }}>{sides[event.side_index]?.name} · {isManualDeduction(event) ? `手动调整至 ${scoreText(manualEventTargetScore(event))} 分` : scoreLabelByType[event.score_type]}</Typography><Typography sx={{ mt: 0.25, color: "#809189", fontSize: 11 }}>{dateText(event.created_at)}</Typography></Box><Typography sx={{ color: isManualDeduction(event) ? "#7b5c27" : "#087463", fontSize: 14, fontWeight: 900 }}>{isManualDeduction(event) ? "已调整" : `+${scoreText(event.score_delta)}`}</Typography></Stack>)}</Stack>}
                </Paper>
            </Container>

            <Box component="div" sx={{ display: fullscreenOpen ? "block" : "none" }}>
                {fullscreenOpen && <FullscreenScoreboard boardRef={boardRef} detail={detail} now={timerNow} onExit={closeFullscreen} onUndo={undoScore} onManual={openManual} onSettings={openSettingsFromFullscreen} scoreType={selectedScoreType} onScoreTypeChange={(scoreType) => { setManualOpen(false); setFinishOpen(false); setSelectedScoreType(scoreType); }} manualOpen={manualOpen} manualSideIndex={manualSideIndex} manualTargetScore={manualTargetScore} manualError={manualError} finishOpen={finishOpen} onScore={(sideIndex) => recordScore(sideIndex, selectedScoreType)} onScoreClose={() => setSelectedScoreType(null)} onManualSideChange={changeManualSide} onManualTargetChange={changeManualTarget} onManualConfirm={saveManualScore} onManualClose={() => { setManualOpen(false); setManualError(""); }} onTimerStart={startTimer} onTimerStop={stopTimer} onFinishOpen={() => { setSelectedScoreType(null); setManualOpen(false); setFinishOpen(true); }} onFinishConfirm={finishGame} onFinishClose={() => setFinishOpen(false)} saving={scoring || controlBusy} error={error} onErrorClose={() => setError("")} />}
            </Box>

            <Box role="dialog" aria-label="编辑球局设置" sx={{ display: settingsOpen ? "block" : "none" }}>
                {settingsOpen && <Box sx={{ position: "fixed", zIndex: 1300, inset: 0, display: "grid", placeItems: "center", p: 2, bgcolor: "rgba(16,44,37,.45)" }}><Paper sx={{ width: "min(600px, 100%)", maxHeight: "calc(100vh - 32px)", overflowY: "auto", borderRadius: "14px" }}><Box sx={{ p: 2.5, borderBottom: "1px solid #e2ebe6" }}><Typography sx={{ color: "#102c25", fontSize: 20, fontWeight: 900 }}>编辑球局设置</Typography><Typography sx={{ mt: 0.35, color: "#71867c", fontSize: 13 }}>修改分值只影响以后的得分记录。</Typography></Box><Box sx={{ p: 2.5 }}>{settingsError && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setSettingsError("")}>{settingsError}</Alert>}{settingsForm && <ChineseEightBallFormFields form={settingsForm} onChange={updateSettings} errors={settingsErrors} />}</Box><Stack direction="row" justifyContent="flex-end" spacing={1} sx={{ p: 2, borderTop: "1px solid #e2ebe6" }}><Button onClick={() => setSettingsOpen(false)} disabled={savingSettings}>取消</Button><Button variant="contained" onClick={saveSettings} disabled={savingSettings} sx={{ bgcolor: "#087463", "&:hover": { bgcolor: "#075e51" } }}>{savingSettings ? "正在保存" : "保存设置"}</Button></Stack></Paper></Box>}
            </Box>
        </Box>
    );
}
