import { useEffect, useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    InputAdornment,
    LinearProgress,
    Menu,
    MenuItem,
    Paper,
    Slider,
    Stack,
    Switch,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import EventSeatOutlinedIcon from "@mui/icons-material/EventSeatOutlined";
import HelpOutlineOutlinedIcon from "@mui/icons-material/HelpOutlineOutlined";
import LinkOutlinedIcon from "@mui/icons-material/LinkOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import PauseCircleOutlineIcon from "@mui/icons-material/PauseCircleOutline";
import PlayArrowOutlinedIcon from "@mui/icons-material/PlayArrowOutlined";
import RestartAltOutlinedIcon from "@mui/icons-material/RestartAltOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import StopCircleOutlinedIcon from "@mui/icons-material/StopCircleOutlined";
import TexasModeBadge from "./texasHoldem/TexasModeBadge";
import TexasHoldemOnlineHelpDialog from "./texasHoldem/TexasHoldemOnlineHelpDialog";

const numberText = (value) => new Intl.NumberFormat("zh-CN").format(Number(value || 0));
const streetLabels = { preflop: "翻牌前", flop: "翻牌", turn: "转牌", river: "河牌", complete: "本手结束" };
const actionLabels = {
    small_blind: "小盲", big_blind: "大盲", fold: "弃牌", check: "过牌", call: "跟注",
    bet: "下注", raise: "加注到", all_in: "全下", uncalled_return: "退回未被跟注",
};
const levelLabels = { easy: "简单", normal: "普通", hard: "困难" };
const SUITS = { s: { symbol: "♠", color: "#1f2937" }, h: { symbol: "♥", color: "#d02f2f" }, d: { symbol: "♦", color: "#d02f2f" }, c: { symbol: "♣", color: "#1f2937" } };
const rankText = (rank) => (rank === "T" ? "10" : rank);

function PlayingCard({ card, size = "md", faceDown = false, dim = false, highlight = false }) {
    const dims = { sm: { w: 30, h: 42, f: 13 }, md: { w: 40, h: 56, f: 17 }, lg: { w: 58, h: 80, f: 24 } }[size];
    const base = { width: dims.w, height: dims.h, borderRadius: "6px", flexShrink: 0, boxSizing: "border-box" };
    if (!card && !faceDown) {
        return <Box sx={{ ...base, border: "1.5px dashed rgba(255,255,255,0.35)" }} />;
    }
    if (faceDown) {
        return <Box aria-label="未亮出的牌" sx={{ ...base, border: "2px solid #fff", background: "repeating-linear-gradient(45deg, #2563eb 0 5px, #1d4ed8 5px 10px)", opacity: dim ? 0.45 : 1 }} />;
    }
    const suit = SUITS[card[1]];
    return (
        <Box aria-label={card} sx={{ ...base, bgcolor: "#fff", border: highlight ? "2px solid #f59e0b" : "1px solid #d5dde8", boxShadow: "0 2px 6px rgba(15,23,42,0.18)", color: suit.color, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: 1, opacity: dim ? 0.5 : 1 }}>
            <Typography component="span" sx={{ fontSize: dims.f, fontWeight: 900, lineHeight: 1, color: "inherit" }}>{rankText(card[0])}</Typography>
            <Typography component="span" sx={{ fontSize: dims.f * 0.9, lineHeight: 1, color: "inherit" }}>{suit.symbol}</Typography>
        </Box>
    );
}

function useServerClock(serverNowMs) {
    const [now, setNow] = useState(() => Date.now());
    const offset = useMemo(() => (serverNowMs ? serverNowMs - Date.now() : 0), [serverNowMs]);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 250);
        return () => window.clearInterval(timer);
    }, []);
    return now + offset;
}

function clampTo(value, legal) {
    return Math.max(legal.min_to, Math.min(legal.max_to, Math.round(Number(value) || 0)));
}

function ActionBar({ legal, view, disabled, onAct }) {
    const key = `${view.hand_id}:${view.actions.length}`;
    const [draft, setDraft] = useState({ key: "", value: 0 });
    const raiseTo = legal.can_raise ? (draft.key === key ? draft.value : legal.min_to) : 0;
    const setRaise = (value) => setDraft({ key, value: clampTo(value, legal) });
    const potAfterCall = view.pot_total + legal.call_amount;
    const presets = legal.can_raise ? [
        ["最小", legal.min_to],
        ["半池", legal.is_bet ? view.pot_total * 0.5 : legal.current_bet + potAfterCall * 0.5],
        ["一池", legal.is_bet ? view.pot_total : legal.current_bet + potAfterCall],
    ] : [];
    const isAllIn = legal.can_raise && raiseTo >= legal.max_to;
    return (
        <Box data-guide="online-actions">
            <Stack direction="row" spacing={1}>
                <Button fullWidth variant="outlined" color="error" disabled={disabled} onClick={() => onAct("fold")} sx={{ minHeight: 46, fontWeight: 900 }}>弃牌</Button>
                {legal.can_check
                    ? <Button fullWidth variant="contained" color="success" disabled={disabled} onClick={() => onAct("check")} sx={{ minHeight: 46, fontWeight: 900 }}>过牌</Button>
                    : <Button fullWidth variant="contained" color="success" disabled={disabled} onClick={() => onAct("call")} sx={{ minHeight: 46, fontWeight: 900 }}>{legal.call_amount >= legal.stack ? "全下跟注" : "跟注"} {numberText(legal.call_amount)}</Button>}
            </Stack>
            {legal.can_raise && <Box sx={{ mt: 1.25, p: 1.25, borderRadius: "8px", bgcolor: "#f8fafc", border: "1px solid #e3e9f1" }}>
                <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap" sx={{ mb: 0.5 }}>
                    {presets.map(([label, value]) => <Button key={label} size="small" variant="outlined" onClick={() => setRaise(value)} sx={{ minWidth: 0, px: 1.1 }}>{label}</Button>)}
                    <Button size="small" variant="outlined" color="warning" onClick={() => setRaise(legal.max_to)} sx={{ minWidth: 0, px: 1.1 }}>全下</Button>
                </Stack>
                <Slider value={raiseTo} min={legal.min_to} max={legal.max_to} step={Math.max(1, Math.round(view.big_blind / 2))} onChange={(_, value) => setRaise(value)} aria-label="加注到" />
                <Stack direction="row" spacing={1} alignItems="center">
                    <TextField size="small" type="number" label={legal.is_bet ? "下注" : "加注到"} value={raiseTo} onChange={event => setDraft({ key, value: event.target.value })} onBlur={() => setRaise(raiseTo)} inputProps={{ min: legal.min_to, max: legal.max_to, step: 1 }} sx={{ flex: 1 }} />
                    <Button variant="contained" disabled={disabled} onClick={() => (isAllIn ? onAct("all_in") : onAct(legal.is_bet ? "bet" : "raise", clampTo(raiseTo, legal)))} sx={{ minHeight: 40, fontWeight: 900, whiteSpace: "nowrap" }}>
                        {isAllIn ? `全下 ${numberText(legal.max_to)}` : `${legal.is_bet ? "下注" : "加注到"} ${numberText(clampTo(raiseTo, legal))}`}
                    </Button>
                </Stack>
            </Box>}
            {!legal.can_raise && legal.call_amount < legal.stack && <Typography sx={{ mt: 0.75, fontSize: 12, color: "#66758a" }}>对手不足额全下后，你只能跟注或弃牌。</Typography>}
        </Box>
    );
}

function SeatTile({ seat, player, isMe, isCurrent, remainingMs, timeoutMs, roles, canSit, onSit, canManage, onAddBot, onRemoveBot, onKick, revealResult }) {
    const inHand = Boolean(player);
    const hole = player?.hole;
    const winner = revealResult?.payouts?.[seat.id] > 0;
    const handName = revealResult?.hands?.[seat.id]?.name;
    const border = isCurrent ? "#f59e0b" : isMe ? "#177dff" : "#dfe7f0";
    return (
        <Paper elevation={0} data-guide={isMe ? "my-seat" : undefined} sx={{ p: 1.1, minHeight: 118, border: `1.5px solid ${border}`, bgcolor: isMe ? "#f4f9ff" : seat.status === "empty" ? "#fbfcfe" : "#fff", borderRadius: "8px", position: "relative", overflow: "hidden" }}>
            {isCurrent && !seat.is_bot && remainingMs != null && <LinearProgress variant="determinate" value={Math.max(0, Math.min(100, (remainingMs / timeoutMs) * 100))} color="warning" sx={{ position: "absolute", top: 0, left: 0, right: 0, height: 3 }} />}
            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={0.5}>
                <Typography sx={{ fontSize: 11.5, color: "#8491a3", fontWeight: 800 }}>座位 {seat.seat_index + 1}</Typography>
                <Stack direction="row" spacing={0.3}>
                    {roles.map(role => <Chip key={role} size="small" label={role} sx={{ height: 18, fontSize: 10, fontWeight: 900, bgcolor: role === "BTN" ? "#fff8dc" : "#eaf3ff", color: role === "BTN" ? "#8a6500" : "#0f67c7" }} />)}
                </Stack>
            </Stack>
            <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mt: 0.5, minWidth: 0 }}>
                {seat.is_bot && <SmartToyOutlinedIcon sx={{ fontSize: 16, color: "#7c3aed" }} />}
                <Typography noWrap sx={{ fontWeight: 900, color: seat.status === "empty" ? "#9aa8b8" : "#102033", fontSize: 14.5 }}>{seat.name || "空座位"}</Typography>
            </Stack>
            {seat.status !== "empty" && <Typography sx={{ fontSize: 12, color: "#66758a" }}>{numberText(player && !revealResult ? player.stack : seat.current_stack)} 筹码{player?.bet ? ` · 本街 ${numberText(player.bet)}` : ""}</Typography>}
            {inHand && <Stack direction="row" spacing={0.4} sx={{ mt: 0.6 }}>
                {Array.isArray(hole)
                    ? hole.map(card => <PlayingCard key={card} card={card} size="sm" dim={player.folded} highlight={Boolean(winner && revealResult)} />)
                    : !player.folded && [0, 1].map(index => <PlayingCard key={index} faceDown size="sm" />)}
            </Stack>}
            <Stack direction="row" spacing={0.4} useFlexGap flexWrap="wrap" sx={{ mt: 0.6 }}>
                {isMe && <Chip size="small" label="我" sx={{ height: 19, fontSize: 10, bgcolor: "#eaf3ff", color: "#0f67c7" }} />}
                {seat.is_bot && <Chip size="small" label={`电脑·${levelLabels[seat.bot_level] || ""}`} sx={{ height: 19, fontSize: 10, bgcolor: "#f3eefc", color: "#6c3aa8" }} />}
                {player?.folded && <Chip size="small" label="弃牌" sx={{ height: 19, fontSize: 10, bgcolor: "#fff0ec", color: "#b33d2a" }} />}
                {player?.all_in && <Chip size="small" label="全下" sx={{ height: 19, fontSize: 10, bgcolor: "#fff4e5", color: "#b45309" }} />}
                {isCurrent && <Chip size="small" label={seat.is_bot ? "思考中" : `行动中 ${Math.ceil((remainingMs ?? 0) / 1000)}s`} sx={{ height: 19, fontSize: 10, bgcolor: "#fff4e5", color: "#b45309", fontWeight: 900 }} />}
                {winner && <Chip size="small" label={`赢 ${numberText(revealResult.payouts[seat.id])}`} sx={{ height: 19, fontSize: 10, bgcolor: "#e7f8f5", color: "#0d766d", fontWeight: 900 }} />}
                {handName && <Chip size="small" label={handName} sx={{ height: 19, fontSize: 10, bgcolor: "#f3f6fa" }} />}
                {seat.status === "waiting" && <Chip size="small" label="下一手入座" sx={{ height: 19, fontSize: 10, bgcolor: "#f3f6fa" }} />}
                {seat.status === "left" && <Chip size="small" label={seat.rebuy_requested_at ? "申请补码中" : Number(seat.current_stack) === 0 ? "输光" : "暂离"} sx={{ height: 19, fontSize: 10, bgcolor: seat.rebuy_requested_at ? "#fff4e5" : "#f3f6fa", color: seat.rebuy_requested_at ? "#b45309" : undefined }} />}
                {seat.leave_requested ? <Chip size="small" label={seat.is_bot ? "本手后离开" : "本手后暂离"} sx={{ height: 19, fontSize: 10, bgcolor: "#f3f6fa" }} /> : null}
                {canSit && seat.status === "empty" && <Button size="small" variant="outlined" startIcon={<EventSeatOutlinedIcon />} onClick={() => onSit(seat.seat_index)} sx={{ minHeight: 26, px: 0.8, py: 0, fontSize: 11.5 }}>坐下</Button>}
                {canManage && seat.status === "empty" && <Button size="small" variant="outlined" color="secondary" startIcon={<SmartToyOutlinedIcon />} onClick={event => onAddBot(event.currentTarget, seat.seat_index)} sx={{ minHeight: 26, px: 0.8, py: 0, fontSize: 11.5 }}>加电脑</Button>}
                {canManage && seat.is_bot && !seat.leave_requested && <Button size="small" color="error" onClick={() => onRemoveBot(seat.id)} sx={{ minHeight: 26, px: 0.6, py: 0, fontSize: 11.5 }}>移除</Button>}
                {canManage && !seat.is_bot && seat.status !== "empty" && !isMe && !inHand && <Button size="small" color="error" onClick={() => onKick(seat.id)} sx={{ minHeight: 26, px: 0.6, py: 0, fontSize: 11.5 }}>踢出</Button>}
            </Stack>
        </Paper>
    );
}

// 上一手回顾：新一手开始后仍可看清上一手的公共牌、亮出的底牌、谁赢了和每人输赢
function LastHandReview({ last, seatNames, actorSeatId }) {
    const result = last.result;
    if (!result) return null;
    const shown = last.players.filter(player => Array.isArray(player.hole) && !player.folded);
    const changes = last.players.map(player => ({ ...player, change: Number(player.stack) - Number(player.starting_stack) })).filter(player => player.change !== 0);
    return (
        <Paper elevation={0} data-guide="last-hand" sx={{ p: 1.25, mb: 1.5, border: "1px solid #dfe7f0", borderRadius: "8px", bgcolor: "#fff" }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1} sx={{ mb: 0.75 }}>
                <Typography sx={{ fontWeight: 900, fontSize: 14 }}>上一手回顾 · 第 {last.hand_number} 手</Typography>
                <Stack direction="row" spacing={0.3}>{[0, 1, 2, 3, 4].map(index => last.board?.[index] ? <PlayingCard key={index} card={last.board[index]} size="sm" /> : null)}</Stack>
            </Stack>
            {shown.length > 0 && <Stack spacing={0.5} sx={{ mb: 0.75 }}>
                {shown.map(player => {
                    const won = result.payouts?.[player.seat_id] > 0;
                    return (
                        <Stack key={player.seat_id} direction="row" spacing={0.75} alignItems="center">
                            <Stack direction="row" spacing={0.3}>{player.hole.map(card => <PlayingCard key={card} card={card} size="sm" highlight={won} />)}</Stack>
                            <Typography noWrap sx={{ fontSize: 12.5, fontWeight: won ? 900 : 600, color: won ? "#0d766d" : "#33445a" }}>{seatNames.get(player.seat_id)}{result.hands?.[player.seat_id]?.name ? ` · ${result.hands[player.seat_id].name}` : ""}{won ? " · 赢" : ""}</Typography>
                        </Stack>
                    );
                })}
            </Stack>}
            <Typography sx={{ fontSize: 12.5, color: "#66758a", lineHeight: 1.7 }}>
                {changes.map(player => `${player.seat_id === actorSeatId ? "你" : seatNames.get(player.seat_id)} ${player.change > 0 ? "+" : ""}${numberText(player.change)}（剩 ${numberText(player.stack)}）`).join("；") || "本手无人输赢。"}
                {result.uncontested ? "；其他人都弃牌，赢家不亮牌。" : ""}
            </Typography>
        </Paper>
    );
}

function describeAction(action, seatName) {
    const label = actionLabels[action.type] || action.type;
    const amount = ["bet", "raise", "all_in"].includes(action.type) ? action.to : action.amount;
    const auto = action.auto === "timeout" ? "（超时自动）" : action.auto === "away" ? "（暂离自动）" : "";
    return `${seatName} ${label}${amount ? ` ${numberText(amount)}` : ""}${auto}`;
}

export default function TexasHoldemOnlineTable({ snapshot, actorSeatId, canManage, mode = "player", inviteUrl, onCommand, onRotateInvite, onBack, onOpenGuide }) {
    const [notice, setNotice] = useState(null);
    const [busy, setBusy] = useState(false);
    const [help, setHelp] = useState({ open: false, tab: "play" });
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [endDialogOpen, setEndDialogOpen] = useState(false);
    const [botMenu, setBotMenu] = useState(null);
    const online = snapshot?.online;
    const now = useServerClock(online?.server_now_ms);
    const game = snapshot?.game;
    if (!snapshot || !game || !online) return null;

    const readOnly = mode === "viewer" || mode === "readonly";
    const hand = online.hand;
    const last = online.last_hand;
    const view = hand || last;
    const showingResult = !hand && last && game.status === "active";
    const actor = snapshot.seats.find(seat => seat.id === actorSeatId);
    const actorStatus = actor?.status || snapshot.actor_status;
    const players = new Map((view?.players || []).map(player => [player.seat_id, player]));
    const seatNames = new Map(snapshot.seats.map(seat => [seat.id, seat.name || `座位 ${seat.seat_index + 1}`]));
    const myPlayer = hand ? players.get(actorSeatId) : null;
    const legal = hand?.legal_actions;
    const myTurn = Boolean(legal) && !readOnly && !actor?.leave_requested;
    const timeoutMs = Number(online.action_timeout_seconds) * 1000;
    const paused = Boolean(online.paused);
    // 暂停时倒计时停在暂停那一刻
    const clockNow = paused && online.paused_at_ms ? online.paused_at_ms : now;
    const remaining = hand?.action_deadline_ms ? Math.max(0, hand.action_deadline_ms - clockNow) : null;
    const currentSeat = hand ? snapshot.seats.find(seat => seat.id === hand.current_seat_id) : null;
    const nextHandIn = online.next_hand_at_ms ? Math.max(0, Math.ceil((online.next_hand_at_ms - clockNow) / 1000)) : null;
    const rolesBySeat = (seat) => {
        if (!view) return [];
        const roles = [];
        if (seat.seat_index === view.button_seat_index) roles.push("BTN");
        if (seat.id === view.small_blind_seat_id) roles.push("SB");
        if (seat.id === view.big_blind_seat_id) roles.push("BB");
        return roles;
    };
    const canSit = !readOnly && game.status !== "settled" && actorStatus === "spectator" && !actorSeatId && (game.guest_can_sit || canManage || snapshot.actor_user_linked);
    const inCurrentHand = Boolean(myPlayer);
    const rebuyRequests = online.rebuy_requests || [];
    const myRebuyRequest = rebuyRequests.find(request => request.seat_id === actorSeatId);
    const canRequestRebuy = !readOnly && game.status === "active" && actor && !actor.is_bot && actor.status !== "empty" && Number(actor.current_stack) === 0 && !inCurrentHand && !myRebuyRequest;
    const votableRequests = readOnly ? [] : rebuyRequests.filter(request => request.viewer_can_vote);
    const canRejoin = !readOnly && actor?.status === "left" && Number(actor.current_stack) > 0 && game.status !== "settled";
    const canSitOut = !readOnly && game.status === "active" && actor && ["seated", "waiting"].includes(actor.status) && !actor.leave_requested;
    const canStand = !readOnly && game.status !== "settled" && actor && !inCurrentHand;
    const canCancelSitOut = !readOnly && game.status === "active" && actor?.status === "seated" && Boolean(actor.leave_requested);
    const canPause = canManage && !readOnly && game.status === "active";

    const send = async (command, payload = {}, successText = "") => {
        if (busy) return false;
        setBusy(true);
        setNotice(null);
        try {
            await onCommand(command, payload);
            if (successText) setNotice({ severity: "success", text: successText });
            return true;
        } catch (error) {
            setNotice({ severity: "error", text: error?.response?.data?.error || "操作失败，请稍后重试。" });
            return false;
        } finally {
            setBusy(false);
        }
    };
    const act = (action, amount) => send("act", amount == null ? { action } : { action, amount });
    const copyInvite = async () => {
        try {
            await navigator.clipboard.writeText(inviteUrl);
            setNotice({ severity: "success", text: "邀请链接已复制。" });
        } catch {
            setNotice({ severity: "info", text: inviteUrl });
        }
    };

    let statusLine = "";
    if (game.status === "waiting") statusLine = canManage ? "邀请朋友入座，或在空座位「加电脑」；至少两名玩家（含一名真人）后点「开始第一手」。" : "等待创建者开始第一手。";
    else if (game.status === "settled") statusLine = "牌局已结束。";
    else if (paused) statusLine = canManage ? "已暂停：倒计时冻结，电脑也不行动。点「继续」恢复。" : "创建者已暂停牌局，倒计时冻结。";
    else if (hand) {
        const name = currentSeat ? seatNames.get(currentSeat.id) : "";
        statusLine = myTurn ? `轮到你行动 · 剩 ${Math.ceil((remaining ?? 0) / 1000)} 秒` : currentSeat ? (currentSeat.is_bot ? `${name} 思考中…` : `等待 ${name} 行动 · 剩 ${Math.ceil((remaining ?? 0) / 1000)} 秒`) : "发牌中…";
    } else if (online.waiting_reason === "need_players") statusLine = "等待玩家：至少需要两名可上桌的玩家。";
    else if (online.waiting_reason === "need_human") statusLine = "等待真人玩家：每桌至少需要一名真人在座。";
    else if (nextHandIn != null) statusLine = nextHandIn > 0 ? `下一手 ${nextHandIn} 秒后开始` : "正在发下一手…";

    const result = view?.result;
    const recentActions = (view?.actions || []).filter(action => action.type !== "uncalled_return" || action.amount > 0).slice(-14).reverse();

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 2, md: 4 } }}>
            <Box sx={{ width: "min(1180px, calc(100% - 24px))", mx: "auto" }}>
                <Stack data-guide="online-header" direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={1.5} sx={{ mb: 2 }}>
                    <Stack direction="row" alignItems="flex-start" spacing={0.5}>
                        {onBack && <Tooltip title="返回牌局列表"><IconButton onClick={onBack} sx={{ mt: 0.2, color: "#33445a" }}><ArrowBackOutlinedIcon /></IconButton></Tooltip>}
                        <Box sx={{ minWidth: 0 }}>
                            <TexasModeBadge playMode="online" withHint size="small" />
                            <Typography component="h1" variant="h5" sx={{ mt: 0.5, fontWeight: 900, color: "#102033" }}>{game.name}</Typography>
                            <Typography sx={{ mt: 0.4, color: "#66758a", fontSize: 13 }}>盲注 {numberText(game.small_blind)}/{numberText(game.big_blind)} · 初始 {numberText(game.initial_stack)} · 限时 {online.action_timeout_seconds} 秒</Typography>
                        </Box>
                    </Stack>
                    <Stack spacing={1} alignItems={{ xs: "stretch", md: "flex-end" }}>
                        {inviteUrl && !readOnly && <TextField size="small" value={inviteUrl} InputProps={{ readOnly: true, startAdornment: <InputAdornment position="start"><LinkOutlinedIcon fontSize="small" /></InputAdornment>, endAdornment: <InputAdornment position="end"><Tooltip title="复制邀请链接"><IconButton size="small" onClick={copyInvite}><ContentCopyOutlinedIcon fontSize="small" /></IconButton></Tooltip></InputAdornment> }} sx={{ minWidth: { md: 340 } }} />}
                        <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap" justifyContent={{ md: "flex-end" }}>
                            <Button size="small" variant="outlined" color="inherit" startIcon={<HelpOutlineOutlinedIcon />} onClick={() => setHelp({ open: true, tab: "play" })}>怎么玩</Button>
                            <Button size="small" variant="outlined" color="secondary" startIcon={<SmartToyOutlinedIcon />} onClick={() => setHelp({ open: true, tab: "bots" })} data-guide="bot-help">电脑怎么出牌？</Button>
                            {canPause && (paused
                                ? <Button size="small" variant="contained" color="warning" startIcon={<PlayArrowOutlinedIcon />} disabled={busy} onClick={() => send("resume_game")} data-guide="pause">继续</Button>
                                : <Button size="small" variant="outlined" color="warning" startIcon={<PauseCircleOutlineIcon />} disabled={busy} onClick={() => send("pause_game", {}, "已暂停，倒计时冻结。")} data-guide="pause">暂停</Button>)}
                            {canManage && !readOnly && game.status !== "settled" && <Button size="small" variant="outlined" color="inherit" startIcon={<SettingsOutlinedIcon />} onClick={() => setSettingsOpen(true)}>牌桌设置</Button>}
                            {canManage && onRotateInvite && !readOnly && game.status !== "settled" && <Button size="small" variant="outlined" startIcon={<RestartAltOutlinedIcon />} onClick={onRotateInvite}>轮换链接</Button>}
                            {canManage && !readOnly && game.status === "active" && <Button size="small" variant="outlined" color="error" startIcon={<StopCircleOutlinedIcon />} onClick={() => setEndDialogOpen(true)}>结束牌局</Button>}
                        </Stack>
                    </Stack>
                </Stack>

                {notice && <Alert severity={notice.severity} sx={{ mb: 1.5 }} onClose={() => setNotice(null)}>{notice.text}</Alert>}
                {actorStatus === "spectator" && !readOnly && <Alert severity="info" icon={<LockOutlinedIcon />} sx={{ mb: 1.5 }}>{canSit ? "你正在观战，点任意空座位的「坐下」即可加入，下一手开始发牌。" : "本桌仅允许登录用户坐下，你可以继续观战。"}</Alert>}
                {mode === "readonly" && <Alert severity="success" icon={<LockOutlinedIcon />} sx={{ mb: 1.5 }}>牌局已结束，当前链接仅用于查看整局统计。</Alert>}

                <Paper elevation={0} data-guide="online-board" sx={{ p: { xs: 1.5, sm: 2.25 }, mb: 1.5, borderRadius: "14px", background: "radial-gradient(ellipse at 50% 30%, #17806f 0%, #0f5f57 55%, #0b4741 100%)", color: "#fff", boxShadow: "inset 0 0 0 3px rgba(255,255,255,0.08)" }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                        <Typography sx={{ fontWeight: 900, fontSize: 14 }}>{view ? `第 ${view.hand_number} 手 · ${streetLabels[hand ? hand.street : "complete"]}` : game.status === "waiting" ? "等待开始" : "牌桌"}</Typography>
                        <Chip size="small" label={game.status === "waiting" ? "等待开始" : game.status === "settled" ? "已结束" : paused ? "已暂停" : "进行中"} sx={{ bgcolor: paused ? "#f59e0b" : "rgba(255,255,255,0.16)", color: "#fff", fontWeight: 800 }} />
                    </Stack>
                    <Stack direction="row" spacing={{ xs: 0.6, sm: 1 }} justifyContent="center" sx={{ my: 1.75 }}>
                        {[0, 1, 2, 3, 4].map(index => <PlayingCard key={index} card={view?.board?.[index]} size="md" />)}
                    </Stack>
                    <Stack direction="row" justifyContent="center" alignItems="baseline" spacing={1}>
                        <Typography sx={{ fontSize: 12.5, opacity: 0.8 }}>底池</Typography>
                        <Typography sx={{ fontSize: 24, fontWeight: 900 }}>{numberText(view?.pot_total || 0)}</Typography>
                    </Stack>
                    {statusLine && <Typography data-guide="online-status" sx={{ mt: 1, textAlign: "center", fontSize: 13.5, fontWeight: 800, color: myTurn ? "#fde68a" : "rgba(255,255,255,0.92)" }}>{statusLine}</Typography>}
                    {showingResult && result && <Box sx={{ mt: 1.25, p: 1.1, borderRadius: "8px", bgcolor: "rgba(0,0,0,0.18)" }}>
                        {result.pots.filter(pot => pot.winners.length && !(pot.eligible_seat_ids.length === 1 && !result.uncontested)).map(pot => (
                            <Typography key={pot.pot_index} sx={{ fontSize: 13, textAlign: "center" }}>
                                {result.pots.length > 1 ? (pot.pot_index === 0 ? "主池" : `边池 ${pot.pot_index}`) : "底池"} {numberText(pot.amount)}：{pot.winners.map(winner => `${seatNames.get(winner.seat_id)} +${numberText(winner.amount)}`).join("、")}{pot.hand_name ? `（${pot.hand_name}）` : result.uncontested ? "（其他人都弃牌）" : ""}
                            </Typography>
                        ))}
                        {(() => {
                            const mine = view.players.find(player => player.seat_id === actorSeatId);
                            if (!mine) return null;
                            const change = Number(mine.stack) - Number(mine.starting_stack);
                            return <Typography sx={{ mt: 0.4, fontSize: 12.5, textAlign: "center", color: change > 0 ? "#a7f3d0" : change < 0 ? "#fecaca" : "rgba(255,255,255,0.8)" }}>你本手 {change > 0 ? "+" : ""}{numberText(change)}，剩 {numberText(mine.stack)} 筹码</Typography>;
                        })()}
                    </Box>}
                    {game.status === "waiting" && canManage && !readOnly && <Box sx={{ mt: 1.5, textAlign: "center" }}><Button variant="contained" color="warning" startIcon={<PlayArrowOutlinedIcon />} disabled={busy} onClick={() => send("start_game")}>开始第一手</Button></Box>}
                </Paper>

                {myPlayer && <Paper elevation={0} data-guide="my-hand" sx={{ p: 1.5, mb: 1.5, border: `1.5px solid ${myTurn ? "#f59e0b" : "#dfe7f0"}`, borderRadius: "10px", bgcolor: "#fff", position: { xs: myTurn && !paused ? "sticky" : "static", md: "static" }, bottom: 8, zIndex: 3, "@media (max-height: 520px)": { position: "static" }, boxShadow: myTurn ? "0 10px 30px rgba(245,158,11,0.18)" : "none" }}>
                    <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: myTurn ? 1.25 : 0 }}>
                        <Stack direction="row" spacing={0.6}>{(myPlayer.hole || []).map(card => <PlayingCard key={card} card={card} size="lg" dim={myPlayer.folded} />)}</Stack>
                        <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontWeight: 900, color: "#102033" }}>我的手牌</Typography>
                            <Typography sx={{ fontSize: 12.5, color: "#66758a" }}>筹码 {numberText(myPlayer.stack)} · 本街已下 {numberText(myPlayer.bet)}</Typography>
                            {myPlayer.folded && <Typography sx={{ fontSize: 12.5, color: "#b33d2a" }}>本手已弃牌，等下一手。</Typography>}
                            {myTurn && <LinearProgress variant="determinate" value={Math.max(0, Math.min(100, (remaining / timeoutMs) * 100))} color="warning" sx={{ mt: 0.75, height: 6, borderRadius: 3 }} />}
                        </Box>
                    </Stack>
                    {myTurn && <ActionBar legal={legal} view={hand} disabled={busy || paused} onAct={act} />}
                </Paper>}

                {canCancelSitOut && <Alert severity="info" sx={{ mb: 1.5 }} action={<Button color="inherit" size="small" disabled={busy} onClick={() => send("cancel_leave", {}, "已取消暂离。")}>取消暂离</Button>}>{inCurrentHand ? "已暂离：本手轮到你时自动过牌/弃牌，结束后离座。" : "本手结束后暂离。"}</Alert>}
                {votableRequests.map(request => (
                    <Alert key={request.seat_id} severity="warning" sx={{ mb: 1.5 }} action={<Stack direction="row" spacing={0.5}><Button color="inherit" size="small" disabled={busy} onClick={() => send("respond_rebuy", { seatId: request.seat_id, approve: false }, "已拒绝补码。")}>拒绝</Button><Button color="warning" variant="contained" size="small" disabled={busy} onClick={() => send("respond_rebuy", { seatId: request.seat_id, approve: true }, "已同意补码。")}>同意</Button></Stack>}>
                        {seatNames.get(request.seat_id)} 输光了，申请补码 {numberText(request.amount)}（{request.approved_seat_ids.length}/{request.voter_seat_ids.length} 人已同意）
                    </Alert>
                ))}
                {myRebuyRequest && <Alert severity="info" sx={{ mb: 1.5 }} action={<Button color="inherit" size="small" disabled={busy} onClick={() => send("cancel_rebuy", {}, "已撤回补码申请。")}>撤回</Button>}>
                    已申请补码 {numberText(myRebuyRequest.amount)}，等其他玩家同意（{myRebuyRequest.approved_seat_ids.length}/{myRebuyRequest.voter_seat_ids.length}）。全部同意后下一手自动入座。
                </Alert>}
                {canRequestRebuy && <Alert severity="error" sx={{ mb: 1.5 }} action={<Button color="inherit" size="small" disabled={busy} onClick={() => send("request_rebuy", {}, "已提交补码申请。")}>申请补码</Button>}>
                    筹码输光了。补码 {numberText(game.initial_stack)} 需要桌上其他玩家全部同意，会计入你的买入；也可以「站起观战」。
                </Alert>}
                {(canRejoin || canSitOut || canStand) && <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mb: 1.5 }}>
                    {canRejoin && <Button variant="contained" onClick={() => send("rejoin", {}, "已回到座位，下一手开始发牌。")}>回到座位</Button>}
                    {canSitOut && <Button variant="outlined" color="inherit" onClick={() => send("leave", {}, inCurrentHand ? "本手结束后暂离，轮到你时自动过牌/弃牌。" : "已暂离，座位和筹码保留。")}>暂离</Button>}
                    {canStand && <Button variant="outlined" color="inherit" onClick={() => send("stand_up")}>站起观战</Button>}
                </Stack>}

                {hand && last && <LastHandReview last={last} seatNames={seatNames} actorSeatId={actorSeatId} />}

                <Box data-guide="online-seats" sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))", md: "repeat(5, minmax(0, 1fr))" }, gap: 1, mb: 1.5 }}>
                    {snapshot.seats.map(seat => (
                        <SeatTile
                            key={seat.id}
                            seat={seat}
                            player={players.get(seat.id)}
                            isMe={seat.id === actorSeatId}
                            isCurrent={Boolean(hand) && hand.current_seat_id === seat.id}
                            remainingMs={hand && hand.current_seat_id === seat.id ? remaining : null}
                            timeoutMs={timeoutMs}
                            roles={rolesBySeat(seat)}
                            canSit={canSit}
                            onSit={seatIndex => send("sit_down", { seatIndex })}
                            canManage={canManage && !readOnly && game.status !== "settled"}
                            onAddBot={(anchor, seatIndex) => setBotMenu({ anchor, seatIndex })}
                            onRemoveBot={seatId => send("remove_bot", { seatId }, inCurrentHandSeat(hand, seatId) ? "这手打完后电脑离开。" : "电脑已离开。")}
                            onKick={seatId => send("kick_player", { seatId })}
                            revealResult={showingResult || game.status === "settled" ? result : null}
                        />
                    ))}
                </Box>
                {snapshot.spectators?.length > 0 && <Typography sx={{ mb: 1.5, color: "#66758a", fontSize: 13 }}>观战中：{snapshot.spectators.map(spectator => spectator.name).join("、")}</Typography>}

                {recentActions.length > 0 && <Paper elevation={0} sx={{ p: 1.5, mb: 1.5, border: "1px solid #dfe7f0", borderRadius: "8px", bgcolor: "#fff" }}>
                    <Typography sx={{ fontWeight: 900, mb: 0.75 }}>{hand ? "本手行动" : "上一手行动"}</Typography>
                    <Stack spacing={0.3}>
                        {recentActions.map(action => <Typography key={action.seq} sx={{ fontSize: 12.5, color: action.auto ? "#b45309" : "#33445a" }}><Box component="span" sx={{ color: "#8491a3", mr: 0.75 }}>{streetLabels[action.street]}</Box>{describeAction(action, seatNames.get(action.seat_id))}</Typography>)}
                    </Stack>
                </Paper>}

                <Paper elevation={0} data-guide="online-stats" sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", bgcolor: "#fff", overflow: "hidden" }}>
                    <Typography sx={{ fontWeight: 900, px: 1.5, pt: 1.25 }}>本桌战绩</Typography>
                    <Box sx={{ overflowX: "auto" }}>
                        <Table size="small" sx={{ "& th, & td": { whiteSpace: "nowrap", px: { xs: 1, sm: 2 } } }}>
                            <TableHead><TableRow><TableCell>玩家</TableCell><TableCell align="right">买入</TableCell><TableCell align="right">当前</TableCell><TableCell align="right">净结果</TableCell><TableCell align="right">手数</TableCell></TableRow></TableHead>
                            <TableBody>
                                {snapshot.stats.map(item => (
                                    <TableRow key={item.player_id}>
                                        <TableCell sx={{ whiteSpace: "nowrap" }}>{item.is_bot && <SmartToyOutlinedIcon sx={{ fontSize: 14, mr: 0.4, verticalAlign: "-2px", color: "#7c3aed" }} />}{item.name}</TableCell>
                                        <TableCell align="right">{numberText(item.total_buy_in)}</TableCell>
                                        <TableCell align="right">{numberText(item.final_stack)}</TableCell>
                                        <TableCell align="right" sx={{ fontWeight: 900, color: item.net_result > 0 ? "#0d766d" : item.net_result < 0 ? "#b33d2a" : "#33445a" }}>{item.net_result > 0 ? "+" : ""}{numberText(item.net_result)}</TableCell>
                                        <TableCell align="right">{item.hands_played}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </Box>
                </Paper>
            </Box>

            <Menu anchorEl={botMenu?.anchor} open={Boolean(botMenu)} onClose={() => setBotMenu(null)}>
                {[["easy", "简单：只看自己牌力"], ["normal", "普通：再算底池赔率和位置"], ["hard", "困难：再看对手习惯、模拟胜率"]].map(([level, label]) => (
                    <MenuItem key={level} onClick={() => { const seatIndex = botMenu.seatIndex; setBotMenu(null); send("add_bot", { level, seatIndex }); }}>{label}</MenuItem>
                ))}
            </Menu>
            <TexasHoldemOnlineHelpDialog open={help.open} tab={help.tab} onTabChange={tab => setHelp(current => ({ ...current, tab }))} onClose={() => setHelp(current => ({ ...current, open: false }))} onOpenGuide={onOpenGuide} />
            <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "8px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>牌桌设置</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.5} sx={{ pt: 0.5 }}>
                        <FormControlLabel control={<Switch checked={Boolean(game.guest_can_sit)} onChange={event => send("update_online_settings", { guestCanSit: event.target.checked })} />} label="允许未登录游客凭链接坐下" />
                        <Typography sx={{ fontSize: 12.5, color: "#66758a", mt: -1 }}>关闭后游客只能观战；登录用户打开邀请链接仍可坐下。</Typography>
                        <TextField select size="small" label="行动限时" value={online.action_timeout_seconds} onChange={event => send("update_online_settings", { actionTimeoutSeconds: Number(event.target.value) })}>
                            {[15, 30, 60].map(seconds => <MenuItem key={seconds} value={seconds}>{seconds} 秒</MenuItem>)}
                        </TextField>
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ p: 2 }}><Button variant="contained" onClick={() => setSettingsOpen(false)}>完成</Button></DialogActions>
            </Dialog>
            <Dialog open={endDialogOpen} onClose={() => setEndDialogOpen(false)} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "8px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>结束牌局</DialogTitle>
                <DialogContent><Typography>确定结束吗？正在进行的这一手会作废并退回下注，之后邀请链接只能查看战绩。</Typography></DialogContent>
                <DialogActions sx={{ p: 2 }}><Button onClick={() => setEndDialogOpen(false)}>取消</Button><Button variant="contained" color="error" onClick={async () => { if (await send("end_game")) setEndDialogOpen(false); }}>结束牌局</Button></DialogActions>
            </Dialog>
        </Box>
    );
}

function inCurrentHandSeat(hand, seatId) {
    return Boolean(hand?.players?.some(player => player.seat_id === seatId));
}
