import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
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
import { useNavigate, useParams } from "react-router-dom";
import ChaseScoreFormFields from "../components/ChaseScoreFormFields";
import { api } from "../api/api";
import { chaseScorePayload, formFromChaseScoreGame } from "../utils/chaseScoreForm";

const SCORE_OPTIONS = [
    { type: "big_gold", label: "大金", field: "big_gold_score", tone: "#688E58" },
    { type: "small_gold", label: "小金", field: "small_gold_score", tone: "#688E58" },
    { type: "normal_win", label: "普胜", field: "normal_win_score", tone: "#688E58" },
    { type: "foul", label: "犯规", field: "foul_score", tone: "#688E58" },
    { type: "golden_nine", label: "黄金九", field: "golden_nine_score", tone: "#688E58" },
];

const PLAYER_TONES_BY_COUNT = {
    2: ["#0758C9", "#C71F62"],
    3: ["#0758C9", "#F2B51C", "#D83286"],
};
const FULLSCREEN_COLORS = {
    black: "#000000",
    score: "#E69013",
    footer: "#1A264E",
    control: "#1A518E",
    scoreButton: "#688E58",
    white: "#FFFFFF",
};

const numberFormat = new Intl.NumberFormat("zh-CN");
const scoreOptionByType = new Map(SCORE_OPTIONS.map(option => [option.type, option]));
const scoreText = (value) => numberFormat.format(Number(value || 0));
const signedScoreText = (value) => `${Number(value) > 0 ? "+" : ""}${scoreText(value)}`;
const dateText = (value) => value ? new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value)) : "刚刚";
const displayScoreLabel = (value) => String(value || "").replace("黄金9", "黄金九");

function timerText(milliseconds) {
    const totalSeconds = Math.max(0, Math.floor(Number(milliseconds || 0) / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return [hours, minutes, seconds].map(value => String(value).padStart(2, "0")).join(":");
}

function getScoreValue(game, scoreType) {
    const option = scoreOptionByType.get(scoreType);
    return Number(game?.[option?.field] || 0);
}

function ScoreTypeCounts({ player, dense = false, dark = false, onLight = false }) {
    return (
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: dense ? 0.35 : 0.6, width: "100%" }}>
            {SCORE_OPTIONS.map(option => <Box key={option.type} sx={{ minWidth: 0, py: dense ? 0.25 : 0.45, textAlign: "center", borderRadius: "6px", color: dark ? "rgba(255,255,255,.92)" : onLight ? "rgba(33,25,5,.84)" : option.tone, bgcolor: dark ? "rgba(255,255,255,.12)" : onLight ? "rgba(33,25,5,.11)" : `${option.tone}12` }}><Typography noWrap sx={{ overflow: "hidden", textOverflow: "ellipsis", fontSize: dense ? 9 : 10, fontWeight: 800 }}>{option.label}</Typography><Typography sx={{ mt: 0.1, fontSize: dense ? 13 : 14, lineHeight: 1.05, fontWeight: 900 }}>{player[`${option.type}_count`] || 0}</Typography></Box>)}
        </Box>
    );
}

function FullscreenPlayerPanel({ player, index, playerCount }) {
    const tones = PLAYER_TONES_BY_COUNT[playerCount] || PLAYER_TONES_BY_COUNT[3];
    const tone = tones[index % tones.length];
    return (
        <Box sx={{ minWidth: 0, minHeight: 0, display: "grid", gridTemplateRows: "clamp(58px, 14vh, 106px) minmax(0, 1fr)", bgcolor: FULLSCREEN_COLORS.black, border: `2px solid ${tone}` }}>
            <Box sx={{ minWidth: 0, display: "grid", placeItems: "center", px: 1, bgcolor: tone, borderBottom: "2px solid rgba(255,255,255,.42)" }}>
                <Typography noWrap sx={{ maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", color: "#fff", fontSize: "clamp(27px, 5.8vw, 70px)", fontWeight: 500, lineHeight: 1 }}>{player.name}</Typography>
            </Box>
            <Box sx={{ minHeight: 0, px: "clamp(5px, 1.2vw, 16px)", pt: "clamp(4px, 1vh, 12px)", pb: "clamp(4px, 1vh, 10px)", display: "grid", gridTemplateRows: "minmax(0, 1fr) auto", bgcolor: FULLSCREEN_COLORS.black }}>
                <Box sx={{ minHeight: 0, display: "grid", placeItems: "center" }}>
                    <Typography sx={{ maxWidth: "100%", color: FULLSCREEN_COLORS.score, fontFamily: "'Helvetica Neue', 'Arial Narrow', sans-serif", fontSize: "clamp(78px, 24vh, 184px)", fontWeight: 300, lineHeight: 0.82, letterSpacing: "-0.055em", fontVariantNumeric: "tabular-nums" }}>{scoreText(player.score)}</Typography>
                </Box>
                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "clamp(2px, .55vw, 9px)" }}>
                    {SCORE_OPTIONS.map(option => (
                        <Box key={option.type} sx={{ minWidth: 0, textAlign: "center", color: FULLSCREEN_COLORS.white }}>
                            <Typography sx={{ fontSize: "clamp(18px, 3.4vh, 38px)", fontWeight: 500, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{player[`${option.type}_count`] || 0}</Typography>
                            <Typography noWrap sx={{ mt: "clamp(2px, .7vh, 8px)", overflow: "hidden", textOverflow: "ellipsis", fontSize: "clamp(8px, 1.7vh, 17px)", fontWeight: 700, lineHeight: 1 }}>{option.label}</Typography>
                        </Box>
                    ))}
                </Box>
            </Box>
        </Box>
    );
}

function ScoreActionDialog({ action, detail, onChange, onClose, onConfirm, saving, container }) {
    if (!action) return null;
    const { game, players } = detail;
    const actor = players.find(player => Number(player.id) === Number(action.actorId));
    const isZeroSum = game.score_mode === "zero_sum";
    const others = actor ? players.filter(player => Number(player.id) !== Number(action.actorId)) : [];
    const baseScore = getScoreValue(game, action.scoreType);
    const multiplier = Number(action.multiplier || 1);
    const unit = baseScore * multiplier;
    const opponentCount = action.opponentIds.length;
    const isFoul = action.scoreType === "foul";
    const actorDelta = isZeroSum ? unit * opponentCount * (isFoul ? -1 : 1) : unit * (isFoul ? -1 : 1);
    const validMultiplier = Number.isSafeInteger(multiplier) && multiplier > 0;
    const canConfirm = !saving && Boolean(actor) && validMultiplier && (!isZeroSum || action.opponentIds.length > 0);
    const selectActor = (playerId) => {
        const selectedOthers = players.filter(player => Number(player.id) !== Number(playerId));
        onChange({
            ...action,
            actorId: playerId,
            opponentIds: isZeroSum && selectedOthers.length === 1 ? [selectedOthers[0].id] : [],
        });
    };
    const toggleOpponent = (playerId) => {
        const selected = action.opponentIds.includes(playerId);
        onChange({ ...action, opponentIds: selected ? action.opponentIds.filter(id => id !== playerId) : [...action.opponentIds, playerId] });
    };

    return (
        <Dialog open fullWidth maxWidth="xs" onClose={() => !saving && onClose()} container={container} sx={{ zIndex: 1500 }} PaperProps={{ sx: { borderRadius: "2px", border: `2px solid ${FULLSCREEN_COLORS.control}`, bgcolor: "#F7F8FB" } }}>
            <DialogTitle sx={{ py: 1.5, bgcolor: FULLSCREEN_COLORS.footer, color: "#fff", fontWeight: 900 }}>{scoreOptionByType.get(action.scoreType)?.label}记分</DialogTitle>
            <DialogContent dividers sx={{ borderColor: "#B9C3D5" }}>
                <Box sx={{ p: 1.2, bgcolor: FULLSCREEN_COLORS.black, color: "#fff", borderLeft: `6px solid ${FULLSCREEN_COLORS.scoreButton}` }}>
                    <Typography sx={{ fontSize: 12, fontWeight: 800 }}>当前结果</Typography>
                    <Typography sx={{ mt: 0.2, color: FULLSCREEN_COLORS.score, fontSize: 22, fontWeight: 900 }}>{scoreOptionByType.get(action.scoreType)?.label} · 底分 {scoreText(baseScore)}</Typography>
                </Box>
                <Typography sx={{ mt: 2, mb: 0.7, color: "#1A264E", fontSize: 12, fontWeight: 900 }}>记分对象</Typography>
                <ToggleButtonGroup exclusive fullWidth size="small" value={action.actorId || null} onChange={(_, value) => value !== null && selectActor(value)} sx={{ display: "grid", gridTemplateColumns: `repeat(${players.length}, minmax(0, 1fr))`, gap: 0.7, "& .MuiToggleButton-root": { minWidth: 0, minHeight: 42, border: "1px solid #6880A9 !important", borderRadius: "1px !important", color: "#1A264E", fontSize: 14, fontWeight: 900, textTransform: "none", "&.Mui-selected": { bgcolor: FULLSCREEN_COLORS.control, color: "#fff", "&:hover": { bgcolor: FULLSCREEN_COLORS.control } } } }}>
                    {players.map(player => <ToggleButton key={player.id} value={player.id}>{player.name}</ToggleButton>)}
                </ToggleButtonGroup>
                {isZeroSum && <Box sx={{ mt: 2 }}>
                    <Typography sx={{ mb: 0.7, color: "#1A264E", fontSize: 12, fontWeight: 900 }}>对手</Typography>
                    {!actor ? <Typography sx={{ color: "#6C7480", fontSize: 13 }}>请先选择记分对象。</Typography> : others.length === 1 ? <Box sx={{ px: 1.4, py: 1, border: "1px solid #6880A9", color: "#1A264E", fontWeight: 900 }}>自动选择：{others[0].name}</Box> : <Stack direction="row" spacing={0.8}>{others.map(player => <Button key={player.id} variant="outlined" onClick={() => toggleOpponent(player.id)} sx={{ flex: 1, minHeight: 42, borderRadius: "1px", borderColor: "#6880A9", color: action.opponentIds.includes(player.id) ? "#fff" : "#1A264E", bgcolor: action.opponentIds.includes(player.id) ? FULLSCREEN_COLORS.control : "transparent", "&:hover": { borderColor: FULLSCREEN_COLORS.control, bgcolor: action.opponentIds.includes(player.id) ? FULLSCREEN_COLORS.control : "#E7EBF2" } }}>{player.name}</Button>)}</Stack>}
                    {others.length === 2 && <Typography sx={{ mt: 0.65, color: "#6C7480", fontSize: 12 }}>可选一位或两位对手，每位对手分别结算。</Typography>}
                </Box>}
                {Number(game.multiplier_enabled) ? <TextField sx={{ mt: 2, "& .MuiOutlinedInput-root": { borderRadius: "1px" } }} fullWidth label="本轮自定义倍数" type="number" value={action.multiplier} onChange={(event) => onChange({ ...action, multiplier: event.target.value })} inputProps={{ min: 1, step: 1 }} helperText="仅支持正整数。" /> : null}
                <Box sx={{ mt: 2, p: 1.4, bgcolor: "#E9EDF4", border: "1px solid #AAB6C8" }}>
                    <Typography sx={{ color: "#1A264E", fontSize: 12, fontWeight: 900 }}>本次预览</Typography>
                    <Typography sx={{ mt: 0.35, color: "#4B5870", fontSize: 13 }}>{scoreText(baseScore)} 分 × {validMultiplier ? scoreText(multiplier) : "—"} 倍</Typography>
                    <Typography sx={{ mt: 0.4, color: actorDelta >= 0 ? "#456D38" : "#B4214F", fontSize: 18, fontWeight: 900 }}>{actor ? `${actor.name} ${signedScoreText(actorDelta)}` : "请选择记分对象"}</Typography>
                    {isZeroSum && action.opponentIds.length > 0 && <Typography sx={{ mt: 0.25, color: "#68758b", fontSize: 12 }}>每名已选对手 {signedScoreText(-unit * (isFoul ? -1 : 1))}；本次仅计为 1 条{scoreOptionByType.get(action.scoreType)?.label}记录。</Typography>}
                </Box>
            </DialogContent>
            <DialogActions sx={{ p: 1.5 }}><Button onClick={onClose} disabled={saving} sx={{ borderRadius: "1px", color: "#1A264E" }}>取消</Button><Button variant="contained" disabled={!canConfirm} onClick={onConfirm} sx={{ borderRadius: "1px", bgcolor: FULLSCREEN_COLORS.control, "&:hover": { bgcolor: "#123F72" } }}>{saving ? "正在保存" : "确定"}</Button></DialogActions>
        </Dialog>
    );
}

function ManualScoreDialog({ action, detail, onChange, onClose, onConfirm, saving, container }) {
    if (!action) return null;
    const player = detail.players.find(item => Number(item.id) === Number(action.playerId));
    if (!player) return null;
    const currentScore = Number(player.score);
    const hasTarget = action.targetScore !== "" && action.targetScore !== null && typeof action.targetScore !== "undefined";
    const targetScore = hasTarget ? Number(action.targetScore) : Number.NaN;
    const validTarget = Number.isSafeInteger(targetScore);
    const scoreDelta = validTarget ? targetScore - currentScore : null;
    const canConfirm = !saving && validTarget && scoreDelta !== 0;

    return (
        <Dialog open fullWidth maxWidth="xs" onClose={() => !saving && onClose()} container={container} sx={{ zIndex: 1500 }} PaperProps={{ sx: { borderRadius: "2px", border: `2px solid ${FULLSCREEN_COLORS.control}`, bgcolor: "#F7F8FB" } }}>
            <DialogTitle sx={{ bgcolor: FULLSCREEN_COLORS.footer, color: "#fff", fontWeight: 900 }}>手动修改分数</DialogTitle>
            <DialogContent dividers>
                <Typography sx={{ color: "#68758b", fontSize: 13 }}>直接把一位玩家的总分改为指定值。此操作不会改变大金、小金、普胜、犯规、黄金九统计，但会生成一条可回退的账本记录。</Typography>
                <Typography sx={{ mt: 2, mb: 0.7, color: "#1f2b43", fontSize: 12, fontWeight: 900 }}>玩家</Typography>
                <ToggleButtonGroup exclusive fullWidth size="small" value={player.id} onChange={(_, value) => {
                    if (value === null) return;
                    const selected = detail.players.find(item => Number(item.id) === Number(value));
                    if (selected) onChange({ ...action, playerId: selected.id, targetScore: String(selected.score) });
                }} sx={{ display: "grid", gridTemplateColumns: `repeat(${detail.players.length}, minmax(0, 1fr))`, "& .MuiToggleButton-root": { minWidth: 0, px: 0.25, fontSize: 12, fontWeight: 800, textTransform: "none" } }}>
                    {detail.players.map(item => <ToggleButton key={item.id} value={item.id}>{item.name}</ToggleButton>)}
                </ToggleButtonGroup>
                <TextField sx={{ mt: 2 }} fullWidth autoFocus label="修改后总分" type="number" value={action.targetScore} onChange={(event) => onChange({ ...action, targetScore: event.target.value })} inputProps={{ step: 1 }} helperText="支持正数、负数和 0；必须是整数。" />
                <Box sx={{ mt: 2, p: 1.4, bgcolor: "#E9EDF4", border: "1px solid #AAB6C8" }}>
                    <Typography sx={{ color: "#1f2b43", fontSize: 12, fontWeight: 900 }}>本次预览</Typography>
                    <Typography sx={{ mt: 0.35, color: "#51627c", fontSize: 13 }}>{player.name}：{scoreText(currentScore)} → {validTarget ? scoreText(targetScore) : "—"}</Typography>
                    {canConfirm ? <Typography sx={{ mt: 0.4, color: scoreDelta > 0 ? "#16766c" : "#b14848", fontSize: 18, fontWeight: 900 }}>实际调整 {signedScoreText(scoreDelta)}</Typography> : <Typography sx={{ mt: 0.4, color: "#b14848", fontSize: 13, fontWeight: 800 }}>请输入与当前分数不同的整数。</Typography>}
                </Box>
            </DialogContent>
            <DialogActions sx={{ p: 2 }}><Button onClick={onClose} disabled={saving}>取消</Button><Button variant="contained" disabled={!canConfirm} onClick={onConfirm} sx={{ borderRadius: "1px", bgcolor: FULLSCREEN_COLORS.control, "&:hover": { bgcolor: "#123F72" } }}>{saving ? "正在保存" : "确认改分"}</Button></DialogActions>
        </Dialog>
    );
}

function FullscreenControlButton({ children, onClick, disabled, danger = false }) {
    return (
        <Button
            type="button"
            onClick={onClick}
            disabled={disabled}
            sx={{
                minWidth: 0,
                minHeight: "clamp(36px, 6.2vh, 52px)",
                px: "clamp(4px, 1vw, 14px)",
                border: "1px solid rgba(255,255,255,.42)",
                borderRadius: "1px",
                bgcolor: danger ? "#B4214F" : FULLSCREEN_COLORS.control,
                color: "#fff",
                fontSize: "clamp(10px, 1.65vw, 17px)",
                fontWeight: 800,
                lineHeight: 1.1,
                whiteSpace: "nowrap",
                boxShadow: "none",
                "&:hover": { bgcolor: danger ? "#B4214F" : "#245F9D", boxShadow: "none" },
                "&.Mui-disabled": { bgcolor: "#4D566A", color: "rgba(255,255,255,.48)", borderColor: "rgba(255,255,255,.18)" },
            }}
        >
            {children}
        </Button>
    );
}

function FinishGameOverlay({ gameName, onConfirm, onClose, saving }) {
    return (
        <Box sx={{ position: "absolute", zIndex: 40, inset: 0, display: "grid", placeItems: "center", p: 2, bgcolor: "rgba(2,3,1,.78)" }}>
            <Paper role="dialog" aria-modal="true" aria-label="结束比赛" elevation={0} sx={{ width: "min(420px, 100%)", p: { xs: 1.6, sm: 2.2 }, border: `2px solid ${FULLSCREEN_COLORS.control}`, borderRadius: 0, color: FULLSCREEN_COLORS.white, bgcolor: FULLSCREEN_COLORS.footer }}>
                <Typography sx={{ fontSize: "clamp(18px, 3vw, 24px)", fontWeight: 900 }}>结束比赛</Typography>
                <Typography sx={{ mt: 0.7, color: "#D9E4F6", fontSize: 14 }}>确定结束“{gameName}”吗？计时将停止，并自动退出全屏。</Typography>
                <Typography sx={{ mt: 0.55, color: "rgba(217,228,246,.76)", fontSize: 12 }}>结束后仍可从详情页重新开启并继续记分。</Typography>
                <Stack direction="row" justifyContent="flex-end" spacing={1} sx={{ mt: 2 }}>
                    <Button onClick={onClose} disabled={saving} sx={{ borderRadius: 0, color: FULLSCREEN_COLORS.white }}>取消</Button>
                    <Button variant="contained" onClick={onConfirm} disabled={saving} sx={{ borderRadius: 0, bgcolor: "#B4214F", boxShadow: "none", "&:hover": { bgcolor: "#B4214F", boxShadow: "none" } }}>{saving ? "正在结束" : "确定结束"}</Button>
                </Stack>
            </Paper>
        </Box>
    );
}

function FullscreenScoreboard({ boardRef, detail, elapsedMs, onExit, onUndo, onEdit, onManual, onSelectScoreType, onStartTimer, onStopTimer, onFinish, finishOpen, onFinishConfirm, onFinishClose, saving, error, onErrorClose }) {
    const { game, players } = detail;
    const isCompleted = game.status === "completed";
    const timerRunning = Boolean(detail.timer?.running);
    const timerStatus = timerRunning ? "计时中" : Number(detail.timer?.elapsed_ms || 0) > 0 ? "已暂停" : "未开启计时";
    return (
        <Box ref={boardRef} data-testid="chase-score-fullscreen-board" sx={{ position: "fixed", zIndex: 1400, inset: 0, width: "100vw", height: "100dvh", minHeight: 0, overflow: "hidden", bgcolor: FULLSCREEN_COLORS.footer, color: "#fff", display: "grid", gridTemplateRows: "minmax(0, 1fr) auto auto", p: "max(3px, env(safe-area-inset-top)) max(3px, env(safe-area-inset-right)) max(3px, env(safe-area-inset-bottom)) max(3px, env(safe-area-inset-left))", "&:fullscreen": { width: "100%", height: "100%", maxWidth: "none", maxHeight: "none" } }}>
            <Box sx={{ display: "grid", minHeight: 0, gridTemplateColumns: `repeat(${players.length}, minmax(0, 1fr))`, gap: "2px", bgcolor: FULLSCREEN_COLORS.black }}>
                {players.map((player, index) => <FullscreenPlayerPanel key={player.id} player={player} index={index} playerCount={players.length} />)}
            </Box>
            <Box sx={{ minHeight: "clamp(47px, 9vh, 72px)", px: "clamp(5px, 1vw, 12px)", py: "clamp(4px, .8vh, 8px)", display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "stretch", gap: "clamp(8px, 1.3vw, 18px)", bgcolor: FULLSCREEN_COLORS.footer }}>
                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "clamp(3px, .7vw, 10px)" }}>
                    {SCORE_OPTIONS.map(option => (
                        <Button key={option.type} type="button" onClick={() => onSelectScoreType(option.type)} disabled={saving || isCompleted} sx={{ minWidth: 0, minHeight: 0, px: 0.4, border: "2px solid #98B48C", borderRadius: "1px", bgcolor: FULLSCREEN_COLORS.scoreButton, color: "#fff", fontSize: "clamp(12px, 2.1vw, 22px)", fontWeight: 900, lineHeight: 1, boxShadow: "none", "&:hover": { bgcolor: "#769D64", boxShadow: "none" }, "&.Mui-disabled": { bgcolor: "#4D6248", color: "rgba(255,255,255,.45)", borderColor: "#68765F" } }}>{option.label}</Button>
                    ))}
                </Box>
                <Box sx={{ minWidth: "clamp(128px, 19vw, 225px)", display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: 0.8, px: "clamp(7px, 1vw, 13px)", border: "1px solid rgba(255,255,255,.42)", bgcolor: FULLSCREEN_COLORS.black }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ color: "#fff", fontSize: "clamp(20px, 3.6vw, 39px)", fontWeight: 500, lineHeight: 1, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.04em" }}>{timerText(elapsedMs)}</Typography>
                    </Box>
                    <Box sx={{ px: 0.75, py: 0.55, bgcolor: FULLSCREEN_COLORS.score, color: "#fff", fontSize: "clamp(8px, 1.1vw, 12px)", fontWeight: 900, whiteSpace: "nowrap" }}>{isCompleted ? "已结束" : timerStatus}</Box>
                </Box>
            </Box>
            <Box sx={{ minHeight: "clamp(44px, 8vh, 64px)", px: "clamp(5px, 1vw, 12px)", pb: "clamp(4px, .7vh, 7px)", display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: "clamp(3px, .6vw, 8px)", bgcolor: FULLSCREEN_COLORS.footer }}>
                <FullscreenControlButton onClick={onStartTimer} disabled={saving || timerRunning || isCompleted}>启动计时</FullscreenControlButton>
                <FullscreenControlButton onClick={onStopTimer} disabled={saving || !timerRunning || isCompleted}>停止计时</FullscreenControlButton>
                <FullscreenControlButton onClick={onFinish} disabled={saving || isCompleted} danger>结束比赛</FullscreenControlButton>
                <FullscreenControlButton onClick={onUndo} disabled={saving || isCompleted}>回退</FullscreenControlButton>
                <FullscreenControlButton onClick={onManual} disabled={saving || isCompleted}>手动修改</FullscreenControlButton>
                <FullscreenControlButton onClick={onEdit} disabled={saving}>球局设置</FullscreenControlButton>
                <FullscreenControlButton onClick={onExit}>退出全屏</FullscreenControlButton>
            </Box>
            <Box sx={{ display: "none", position: "absolute", zIndex: 20, inset: 0, px: "max(24px, env(safe-area-inset-left))", py: "max(24px, env(safe-area-inset-top))", bgcolor: FULLSCREEN_COLORS.footer, color: "#fff", placeItems: "center", textAlign: "center", "@media (orientation: portrait)": { display: "grid" } }}>
                <Box>
                    <Typography sx={{ fontFamily: "'STKaiti', 'KaiTi', serif", fontSize: "clamp(35px, 10vw, 60px)", fontWeight: 700 }}>请旋转至横屏</Typography>
                    <Typography sx={{ mt: 1, color: "rgba(255,255,255,.72)", fontSize: 14 }}>横屏才能完整显示比分、统计与操作按钮。</Typography>
                    <Button onClick={onExit} sx={{ mt: 3, minWidth: 150, minHeight: 46, border: "1px solid #fff", borderRadius: "1px", bgcolor: FULLSCREEN_COLORS.control, color: "#fff", fontWeight: 900 }}>退出全屏</Button>
                </Box>
            </Box>
            {finishOpen && <FinishGameOverlay gameName={game.name} onConfirm={onFinishConfirm} onClose={onFinishClose} saving={saving} />}
            <Snackbar
                open={Boolean(error)}
                autoHideDuration={2200}
                onClose={onErrorClose}
                anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
                sx={{ zIndex: 1450, bottom: "calc(clamp(44px, 8vh, 64px) + clamp(47px, 9vh, 72px) + 14px) !important", pointerEvents: "none" }}
            >
                <Alert severity="error" onClose={onErrorClose} sx={{ width: "min(480px, calc(100vw - 32px))", pointerEvents: "auto" }}>{error}</Alert>
            </Snackbar>
        </Box>
    );
}

export default function ChaseScoreGame() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const boardRef = useRef(null);
    const [fullscreenContainer, setFullscreenContainer] = useState(null);
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [fullscreenOpen, setFullscreenOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [settingsForm, setSettingsForm] = useState(null);
    const [settingsError, setSettingsError] = useState("");
    const [savingSettings, setSavingSettings] = useState(false);
    const [action, setAction] = useState(null);
    const [manualAction, setManualAction] = useState(null);
    const [scoring, setScoring] = useState(false);
    const [finishDialogOpen, setFinishDialogOpen] = useState(false);
    const [clockNow, setClockNow] = useState(() => Date.now());

    const setBoardElement = useCallback((element) => {
        boardRef.current = element;
        setFullscreenContainer(element);
    }, []);

    const loadGame = useCallback(async () => {
        try {
            setError("");
            const { data } = await api.getChaseScoreGame(gameId);
            setDetail(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "追分球局加载失败，请稍后重试。");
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
            if (!document.fullscreenElement) {
                setFullscreenOpen(false);
                setAction(null);
                setManualAction(null);
                setFinishDialogOpen(false);
            }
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
        if (!detail?.timer?.running) return undefined;
        const timer = window.setInterval(() => setClockNow(Date.now()), 500);
        return () => window.clearInterval(timer);
    }, [detail?.timer?.running, detail?.timer?.started_at_ms]);

    const closeFullscreen = async () => {
        const nativeFullscreen = Boolean(document.fullscreenElement);

        // 先关闭 React 全屏层，避免 iOS Safari/Simulator 的原生退出 Promise
        // 不返回时把结束比赛和重新开启的页面状态一起锁住。
        setFullscreenOpen(false);
        setAction(null);
        setManualAction(null);
        setFinishDialogOpen(false);

        if (nativeFullscreen) {
            try {
                await Promise.race([
                    document.exitFullscreen(),
                    new Promise((resolve) => window.setTimeout(resolve, 500)),
                ]);
            } catch { /* fallback overlay 已经关闭，原生退出失败不应阻塞页面 */ }
        }
    };

    const openFullscreen = async () => {
        flushSync(() => setFullscreenOpen(true));
        try {
            await boardRef.current?.requestFullscreen?.();
        } catch {
            // iPhone Safari does not support arbitrary-element fullscreen; retain the fixed full-viewport fallback.
        }
    };

    const openSettings = () => {
        if (!detail) return;
        setSettingsForm(formFromChaseScoreGame(detail.game, detail.players));
        setSettingsError("");
        setSettingsOpen(true);
    };

    const openSettingsFromFullscreen = async () => {
        await closeFullscreen();
        openSettings();
    };

    const updateSettings = (key, value) => {
        setSettingsForm(current => ({ ...current, [key]: value }));
        setSettingsError("");
    };

    const saveSettings = async () => {
        if (!settingsForm || savingSettings) return;
        setSavingSettings(true);
        setSettingsError("");
        try {
            const { data } = await api.updateChaseScoreGame(gameId, chaseScorePayload(settingsForm));
            setDetail(data);
            setSettingsOpen(false);
        } catch (requestError) {
            setSettingsError(requestError?.response?.data?.error || "保存球局设置失败，请检查输入。");
        } finally {
            setSavingSettings(false);
        }
    };

    const openScoreAction = (scoreType) => {
        if (!detail || scoring || detail.game.status === "completed") return;
        setManualAction(null);
        setAction({
            actorId: null,
            scoreType,
            opponentIds: [],
            multiplier: 1,
        });
    };

    const openManualScore = () => {
        if (!detail || scoring || detail.game.status === "completed") return;
        const player = detail.players[0];
        if (!player) return;
        setAction(null);
        setManualAction({ playerId: player.id, targetScore: String(player.score) });
    };

    const submitScore = async () => {
        if (!action || !action.actorId || scoring || !detail || detail.game.status === "completed") return;
        setScoring(true);
        try {
            const payload = {
                actorPlayerId: action.actorId,
                scoreType: action.scoreType,
                ...(detail.game.score_mode === "zero_sum" ? { opponentPlayerIds: action.opponentIds } : {}),
                ...(Number(detail.game.multiplier_enabled) ? { multiplier: Number(action.multiplier) } : {}),
            };
            const { data } = await api.addChaseScoreEvent(gameId, payload);
            setDetail(data);
            setAction(null);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "记分失败，请稍后重试。");
        } finally {
            setScoring(false);
        }
    };

    const undoScore = async () => {
        if (scoring || detail?.game?.status === "completed") return;
        setScoring(true);
        try {
            const { data } = await api.undoChaseScoreEvent(gameId);
            setDetail(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "回退失败，请稍后重试。");
        } finally {
            setScoring(false);
        }
    };

    const submitManualScore = async () => {
        if (!manualAction || scoring || detail?.game?.status === "completed") return;
        setScoring(true);
        try {
            const { data } = await api.setChaseScoreManualScore(gameId, {
                playerId: manualAction.playerId,
                targetScore: Number(manualAction.targetScore),
            });
            setDetail(data);
            setManualAction(null);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "手动修改分数失败，请检查输入。");
        } finally {
            setScoring(false);
        }
    };

    const startTimer = async () => {
        if (scoring || detail?.timer?.running || detail?.game?.status === "completed") return;
        setScoring(true);
        setError("");
        try {
            const { data } = await api.startChaseScoreTimer(gameId);
            setDetail(data);
            setClockNow(Date.now());
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "启动计时失败，请稍后重试。");
        } finally {
            setScoring(false);
        }
    };

    const stopTimer = async () => {
        if (scoring || !detail?.timer?.running || detail?.game?.status === "completed") return;
        setScoring(true);
        setError("");
        try {
            const { data } = await api.stopChaseScoreTimer(gameId);
            setDetail(data);
            setClockNow(Date.now());
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "停止计时失败，请稍后重试。");
        } finally {
            setScoring(false);
        }
    };

    const finishGame = async () => {
        if (scoring || detail?.game?.status === "completed") return;
        setScoring(true);
        setError("");
        try {
            const { data } = await api.finishChaseScoreGame(gameId);
            setDetail(data);
            setFinishDialogOpen(false);
            await closeFullscreen();
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "结束比赛失败，请稍后重试。");
        } finally {
            setScoring(false);
        }
    };

    const reopenGame = async () => {
        if (scoring || detail?.game?.status !== "completed") return;
        setScoring(true);
        setError("");
        try {
            const { data } = await api.reopenChaseScoreGame(gameId);
            setDetail(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "重新开启比赛失败，请稍后重试。");
        } finally {
            setScoring(false);
        }
    };

    if (loading) return <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}><CircularProgress /></Box>;
    if (!detail) return <Box sx={{ flex: 1, p: 3 }}><Alert severity="error">{error || "球局不存在"}</Alert></Box>;

    const { game, players, events } = detail;
    const timer = detail.timer || { elapsed_ms: 0, started_at_ms: null, running: false };
    const elapsedMs = Number(timer.elapsed_ms || 0) + (timer.running && timer.started_at_ms ? Math.max(0, clockNow - Number(timer.started_at_ms)) : 0);
    const isCompleted = game.status === "completed";
    return (
        <Box sx={{ flex: 1, overflowY: "auto", py: { xs: 2, md: 4 }, bgcolor: "#f6f7fc" }}>
            <Container maxWidth="lg">
                <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1} sx={{ mb: 2.4 }}>
                    <Stack direction="row" spacing={0.75} sx={{ minWidth: 0 }}>
                        <Tooltip title="返回追分列表"><IconButton onClick={() => navigate("/games/billiards/chase-score")}><ArrowBackIcon /></IconButton></Tooltip>
                        <Box sx={{ minWidth: 0 }}><Typography component="h1" variant="h5" noWrap sx={{ color: "#1f2b43", fontWeight: 900 }}>{game.name}</Typography><Typography sx={{ mt: 0.45, color: "#6f7d92", fontSize: 13 }}>{game.player_count} 人 · {game.score_mode === "zero_sum" ? "增减互补" : "个人增减"}{Number(game.multiplier_enabled) ? " · 可自定义翻倍" : ""}</Typography></Box>
                    </Stack>
                    <Stack direction="row" spacing={1} alignItems="center">
                        {isCompleted && <Button variant="outlined" onClick={reopenGame} disabled={scoring} sx={{ borderColor: "#1A518E", color: "#1A518E", fontWeight: 900 }}>{scoring ? "正在开启" : "重新开启"}</Button>}
                        <Tooltip title="编辑球局设置"><IconButton aria-label="编辑球局设置" onClick={openSettings}><EditOutlinedIcon /></IconButton></Tooltip>
                    </Stack>
                </Stack>

                {error && !fullscreenOpen && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}

                <Paper elevation={0} sx={{ overflow: "hidden", border: "1px solid #d8e0f0", borderRadius: "14px", bgcolor: "#fff" }}>
                    <Box sx={{ p: { xs: 1.5, sm: 2.5 }, color: "#fff", bgcolor: FULLSCREEN_COLORS.footer }}>
                        <Stack direction="row" justifyContent="space-between" alignItems="center"><Box><Typography sx={{ fontSize: 12, fontWeight: 900, letterSpacing: 0.8 }}>CHASE SCOREBOARD</Typography><Typography sx={{ mt: 0.4, fontWeight: 900 }}>当前积分</Typography></Box><Button variant="contained" startIcon={<FullscreenIcon />} onClick={openFullscreen} sx={{ bgcolor: "rgba(255,255,255,.16)", color: "#fff", boxShadow: "none", "&:hover": { bgcolor: "rgba(255,255,255,.25)", boxShadow: "none" } }}>进入全屏</Button></Stack>
                        <Box sx={{ mt: 2, display: "grid", gridTemplateColumns: `repeat(${players.length}, minmax(0, 1fr))`, gap: { xs: 0.9, sm: 2 } }}>{players.map(player => <Box key={player.id} sx={{ minWidth: 0, textAlign: "center" }}><Typography noWrap sx={{ color: "rgba(255,255,255,.76)", fontWeight: 800 }}>{player.name}</Typography><Typography sx={{ mt: 0.3, fontSize: { xs: 40, sm: 63 }, letterSpacing: "-0.06em", lineHeight: 0.92, fontVariantNumeric: "tabular-nums", fontWeight: 900 }}>{scoreText(player.score)}</Typography><Typography sx={{ mt: 0.55, color: "rgba(255,255,255,.62)", fontSize: 11 }}>初始 {scoreText(player.initial_score)}</Typography></Box>)}</Box>
                    </Box>
                    <Box sx={{ p: { xs: 1.5, sm: 2.5 } }}><Typography sx={{ color: "#27344c", fontSize: 13, fontWeight: 900 }}>本局底分</Typography><Stack direction="row" spacing={0.7} flexWrap="wrap" sx={{ mt: 1 }}>{SCORE_OPTIONS.map(option => <Chip key={option.type} label={`${option.label} ${scoreText(getScoreValue(game, option.type))} 分`} sx={{ color: option.tone, bgcolor: `${option.tone}12`, fontWeight: 800 }} />)}</Stack><Typography sx={{ mt: 1.2, color: "#748197", fontSize: 12 }}>{isCompleted ? `比赛已结束 · 用时 ${timerText(elapsedMs)}，重新开启后可继续记分。` : "进入全屏后先选择结果，再选择记分对象、对手和本轮倍率。"}</Typography></Box>
                </Paper>

                <Paper elevation={0} sx={{ mt: 2.2, overflow: "hidden", border: "1px solid #dce3ef", borderRadius: "12px", bgcolor: "#fff" }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 2, py: 1.4, borderBottom: "1px solid #e8ecf4" }}><Typography sx={{ color: "#1f2b43", fontWeight: 900 }}>类型统计</Typography><Typography sx={{ color: "#758197", fontSize: 12 }}>共 {detail.event_count} 条记录</Typography></Stack>
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: `repeat(${players.length}, minmax(0, 1fr))` } }}>{players.map((player, index) => <Box key={player.id} sx={{ p: { xs: 1.4, sm: 1.7 }, borderLeft: { xs: 0, sm: index ? "1px solid #e8ecf4" : 0 }, borderTop: { xs: index ? "1px solid #e8ecf4" : 0, sm: 0 } }}><Typography noWrap sx={{ color: "#1f2b43", fontWeight: 900 }}>{player.name}</Typography><Box sx={{ mt: 1 }}><ScoreTypeCounts player={player} /></Box></Box>)}</Box>
                </Paper>

                <Paper elevation={0} sx={{ mt: 2.2, overflow: "hidden", border: "1px solid #dce3ef", borderRadius: "12px", bgcolor: "#fff" }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 2, py: 1.4, borderBottom: "1px solid #e8ecf4" }}><Typography sx={{ color: "#1f2b43", fontWeight: 900 }}>最近记分</Typography><Typography sx={{ color: "#758197", fontSize: 12 }}>回退会撤销最后一条</Typography></Stack>
                    {events.length === 0 ? <Box sx={{ p: 4, textAlign: "center", color: "#748197" }}>还没有记分记录，进入全屏开始记分。</Box> : <Stack divider={<Box sx={{ borderTop: "1px solid #edf0f5" }} />}>{[...events].reverse().slice(0, 12).map(event => <Box key={event.id} sx={{ px: 2, py: 1.3 }}><Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}><Box><Stack direction="row" alignItems="center" spacing={0.65}><Typography sx={{ color: "#27344c", fontWeight: 900 }}>{event.actor_name} · {displayScoreLabel(event.score_label)}</Typography>{Boolean(event.is_manual) && <Chip size="small" label="不计类型统计" sx={{ height: 20, bgcolor: "#edf3ff", color: "#3155a6", fontWeight: 800 }} />}{!event.is_manual && Number(event.multiplier) > 1 && <Chip size="small" label={`×${event.multiplier}`} sx={{ height: 20, bgcolor: "#fff5db", color: "#856012", fontWeight: 800 }} />}</Stack><Typography sx={{ mt: 0.28, color: "#7a879a", fontSize: 11 }}>{event.is_manual ? "手动改分 · 不计类型统计" : (event.score_mode === "zero_sum" ? "增减互补" : "个人增减")} · {dateText(event.created_at)}</Typography></Box><Typography sx={{ color: "#68758b", fontSize: 12, textAlign: "right" }}>{event.is_manual ? "直接调整" : `底分 ${scoreText(event.base_score)}`}</Typography></Stack><Stack direction="row" spacing={0.6} flexWrap="wrap" sx={{ mt: 0.85 }}>{event.results.map(result => <Chip key={result.player_id} size="small" label={`${result.player_name} ${signedScoreText(result.score_delta)}`} sx={{ bgcolor: Number(result.score_delta) > 0 ? "#eaf8f5" : "#fff0f0", color: Number(result.score_delta) > 0 ? "#16766c" : "#b14848", fontWeight: 800 }} />)}</Stack></Box>)}</Stack>}
                </Paper>
            </Container>

            {fullscreenOpen && <FullscreenScoreboard boardRef={setBoardElement} detail={detail} elapsedMs={elapsedMs} onExit={closeFullscreen} onUndo={undoScore} onEdit={openSettingsFromFullscreen} onManual={openManualScore} onSelectScoreType={openScoreAction} onStartTimer={startTimer} onStopTimer={stopTimer} onFinish={() => setFinishDialogOpen(true)} finishOpen={finishDialogOpen} onFinishConfirm={finishGame} onFinishClose={() => setFinishDialogOpen(false)} saving={scoring} error={error} onErrorClose={() => setError("")} />}
            <ScoreActionDialog action={action} detail={detail} onChange={setAction} onClose={() => setAction(null)} onConfirm={submitScore} saving={scoring} container={fullscreenContainer} />
            <ManualScoreDialog action={manualAction} detail={detail} onChange={setManualAction} onClose={() => setManualAction(null)} onConfirm={submitManualScore} saving={scoring} container={fullscreenContainer} />
            <Dialog open={settingsOpen} onClose={() => !savingSettings && setSettingsOpen(false)} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "12px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>编辑追分球局</DialogTitle>
                <DialogContent dividers>{settingsError && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setSettingsError("")}>{settingsError}</Alert>}{settingsForm && <ChaseScoreFormFields form={settingsForm} onChange={updateSettings} playerCountLocked />}</DialogContent>
                <DialogActions sx={{ p: 2 }}><Button onClick={() => setSettingsOpen(false)} disabled={savingSettings}>取消</Button><Button variant="contained" onClick={saveSettings} disabled={savingSettings} sx={{ bgcolor: "#3155a6", "&:hover": { bgcolor: "#26478f" } }}>{savingSettings ? "正在保存" : "保存设置"}</Button></DialogActions>
            </Dialog>
        </Box>
    );
}
