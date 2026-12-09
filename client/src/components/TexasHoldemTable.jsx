import { useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    Divider,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    InputAdornment,
    MenuItem,
    Paper,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import EventSeatOutlinedIcon from "@mui/icons-material/EventSeatOutlined";
import LinkOutlinedIcon from "@mui/icons-material/LinkOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import PlayArrowOutlinedIcon from "@mui/icons-material/PlayArrowOutlined";
import RestartAltOutlinedIcon from "@mui/icons-material/RestartAltOutlined";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import StopCircleOutlinedIcon from "@mui/icons-material/StopCircleOutlined";
import ThumbUpAltOutlinedIcon from "@mui/icons-material/ThumbUpAltOutlined";
import HelpOutlineOutlinedIcon from "@mui/icons-material/HelpOutlineOutlined";
import { getPositionLabels } from "../utils/texasHoldemPositions";
import TexasHoldemRulesDialog from "./texasHoldem/TexasHoldemRulesDialog";

const wideOnly = { display: { xs: "none", sm: "table-cell" } };
const numberText = (value) => new Intl.NumberFormat("zh-CN").format(Number(value || 0));
const streetLabels = { preflop: "翻牌前", flop: "翻牌", turn: "转牌", river: "河牌" };
const statusLabels = { empty: "空座", seated: "在桌", waiting: "下一手入座", spectator: "观战" };
// 当前手阶段：页面上只显示中文，不暴露内部状态名
const handStatusLabels = { preflop: "下注中", flop: "下注中", turn: "下注中", river: "下注中", street_review: "全员复核", take_entry: "分底池", take_review: "确认分池", bankroll_decision: "手末处理", completed: "已完成" };
const handStatusHints = {
    betting: "这条街下完注后，每人填自己这条街一共下了多少（含盲注），点「提交记录」；不跟了就点「标记弃牌」再提交。",
    street_review: "每人核对全桌金额，没问题点「确认本街」；全员确认后，创建者选「下一街」，摊牌就选「进入 Take」。",
    take: "摊牌后，赢家填自己拿走多少（平分就各填一半，输了填 0）→「提交 Take」，全员再点「确认 Take」。",
    bankroll_decision: "创建者核对每人手里的实际筹码并提交，大家「确认筹码」；有人输光可补码或借，然后创建者「继续牌局」。",
};
const handHintKey = (status) => ["preflop", "flop", "turn", "river"].includes(status) ? "betting" : ["take_entry", "take_review"].includes(status) ? "take" : status;

function streetEntryStatus(entry) {
    if (!entry.submitted) return entry.forced_amount ? `${numberText(entry.forced_amount)} 盲注 · 待提交` : "待提交";
    return `${numberText(entry.total_contribution)} 入池${entry.folded ? " · 本街弃牌" : ""} · ${entry.confirmed ? "已确认" : "待确认"}`;
}

function Section({ title, icon, children, action }) {
    return (
        <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden", bgcolor: "#fff" }}>
            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ px: { xs: 1.5, sm: 2.25 }, py: 1.35, bgcolor: "#f8fafc", borderBottom: "1px solid #edf1f5" }}>
                <Stack direction="row" alignItems="center" spacing={0.9}>
                    {icon}
                    <Typography sx={{ fontWeight: 900 }}>{title}</Typography>
                </Stack>
                {action}
            </Stack>
            <Box sx={{ p: { xs: 1.5, sm: 2.25 } }}>{children}</Box>
        </Paper>
    );
}

const roleStyles = {
    BTN: { bgcolor: "#fff8dc", color: "#8a6500" },
    SB: { bgcolor: "#eaf3ff", color: "#0f67c7" },
    BB: { bgcolor: "#e7f8f5", color: "#0d766d" },
    UTG: { bgcolor: "#f3eefc", color: "#6c3aa8" },
};

function SeatGrid({ seats, rolesBySeat, currentHand, actorSeatId, canSit, onSit, canKick, onKick }) {
    const playersBySeat = new Map((currentHand?.players || []).map(player => [player.seat_id, player]));
    return (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(5, minmax(0, 1fr))" }, gap: 1.25 }}>
            {seats.map(seat => {
                const player = playersBySeat.get(seat.id);
                const active = player && !player.folded;
                return (
                    <Paper key={seat.id} elevation={0} sx={{ minHeight: 112, p: 1.25, border: `1px solid ${seat.id === actorSeatId ? "#177dff" : "#dfe7f0"}`, borderTop: `3px solid ${active ? "#0d9488" : seat.status === "empty" ? "#c8d4e2" : "#b8c4d2"}`, bgcolor: seat.id === actorSeatId ? "#f4f9ff" : "#fff" }}>
                        <Stack direction="row" justifyContent="space-between" spacing={0.5}>
                            <Typography sx={{ fontSize: 12, color: "#8491a3", fontWeight: 800 }}>座位 {seat.seat_index + 1}</Typography>
                            <Stack direction="row" spacing={0.35} useFlexGap flexWrap="wrap" justifyContent="flex-end">
                                {(rolesBySeat[seat.seat_index] || []).map(role => <Chip key={role} size="small" label={role} sx={{ height: 20, fontSize: 10, fontWeight: 900, ...roleStyles[role] }} />)}
                            </Stack>
                        </Stack>
                        <Typography noWrap sx={{ mt: 1, fontWeight: 900, color: seat.status === "empty" ? "#9aa8b8" : "#102033" }}>{seat.name || "等待加入"}</Typography>
                        <Typography sx={{ mt: 0.35, color: "#66758a", fontSize: 12 }}>{seat.status === "empty" ? "空座位" : `${numberText(seat.current_stack)} 筹码`}</Typography>
                        <Stack direction="row" spacing={0.4} sx={{ mt: 0.75 }}>
                            {seat.id === actorSeatId && <Chip size="small" label="我" sx={{ height: 19, fontSize: 10, bgcolor: "#eaf3ff", color: "#0f67c7" }} />}
                            {player?.folded && <Chip size="small" label="本手弃牌" sx={{ height: 19, fontSize: 10, bgcolor: "#fff0ec", color: "#b33d2a" }} />}
                            {seat.status !== "empty" && <Chip size="small" label={statusLabels[seat.status] || seat.status} sx={{ height: 19, fontSize: 10, bgcolor: "#f3f6fa" }} />}
                            {canSit && seat.status === "empty" && <Button size="small" variant="outlined" startIcon={<EventSeatOutlinedIcon />} onClick={() => onSit(seat.seat_index)} sx={{ minHeight: 24, px: 0.8, py: 0, fontSize: 11 }}>坐下</Button>}
                            {canKick && seat.status !== "empty" && seat.id !== actorSeatId && <Button size="small" color="error" onClick={() => onKick(seat.id)} sx={{ minHeight: 24, px: 0.8, py: 0, fontSize: 11 }}>踢出</Button>}
                        </Stack>
                    </Paper>
                );
            })}
        </Box>
    );
}

function PotSummary({ pots, seats }) {
    if (!pots?.length) return <Typography color="text.secondary">当前还没有入池筹码。</Typography>;
    const seatLabel = (seatId) => {
        const seat = seats.find(item => item.id === seatId);
        return seat ? `座位 ${seat.seat_index + 1}` : `座位 ${seatId}`;
    };
    return (
        <Stack spacing={1}>
            {pots.map(pot => (
                <Stack key={pot.pot_index} direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={0.5} sx={{ px: 1.25, py: 1, borderRadius: "6px", bgcolor: "#f8fafc" }}>
                    <Typography sx={{ fontWeight: 800 }}>{pot.pot_index === 0 ? "主池" : `边池 ${pot.pot_index}`} · {numberText(pot.amount)}</Typography>
                    <Typography sx={{ color: "#66758a", fontSize: 13 }}>资格：{pot.eligible_player_ids.map(seatLabel).join("、") || "无"}</Typography>
                </Stack>
            ))}
        </Stack>
    );
}

export default function TexasHoldemTable({ snapshot, actorSeatId, actorStatus, canManage, mode = "player", inviteUrl, onCommand, onRotateInvite, onBack }) {
    const [streetDraft, setStreetDraft] = useState({ key: "", contribution: 0, folded: false });
    const [takeAmount, setTakeAmount] = useState(0);
    const [stackAdjustmentDraft, setStackAdjustmentDraft] = useState({ key: "", values: {} });
    const [loanBorrower, setLoanBorrower] = useState("");
    const [loanLender, setLoanLender] = useState("");
    const [loanAmount, setLoanAmount] = useState("");
    const [notice, setNotice] = useState(null);
    const [endDialogOpen, setEndDialogOpen] = useState(false);
    const [kickTargetSeatId, setKickTargetSeatId] = useState(null);
    const [rulesOpen, setRulesOpen] = useState(false);
    const game = snapshot?.game;
    const hand = snapshot?.current_hand;
    const actor = snapshot?.seats?.find(seat => seat.id === actorSeatId);
    const effectiveActorStatus = actor?.status || actorStatus;
    const currentEntry = hand?.current_entries?.find(entry => entry.seat_id === actorSeatId);
    const currentPlayer = hand?.players?.find(player => player.seat_id === actorSeatId);
    const currentStatus = hand?.status;
    const readOnly = mode === "viewer" || mode === "readonly";
    const submittedCount = hand?.current_entries?.filter(entry => entry.submitted).length || 0;
    const confirmedCount = hand?.current_entries?.filter(entry => entry.confirmed).length || 0;
    const allCurrentEntriesConfirmed = hand?.current_entries?.length > 0 && hand.current_entries.every(entry => entry.submitted && entry.confirmed);
    const currentEntryKey = `${currentEntry?.seat_id ?? ""}:${hand?.current_street ?? ""}:${currentEntry?.updated_at ?? ""}`;
    const totalContribution = streetDraft.key === currentEntryKey
        ? streetDraft.contribution
        : Number(currentEntry?.forced_amount || 0) + Number(currentEntry?.contribution || 0);
    const maxStreetContribution = Number(actor?.current_stack || 0) + Number(currentEntry?.contribution || 0) + Number(currentEntry?.forced_amount || 0);
    const folded = streetDraft.key === currentEntryKey ? streetDraft.folded : Boolean(currentEntry?.folded);
    const persistedStackAdjustments = hand?.stack_adjustments || [];
    const stackAdjustmentRows = persistedStackAdjustments.length > 0
        ? persistedStackAdjustments
        : currentStatus === "bankroll_decision"
            ? (snapshot?.seats || []).filter(seat => seat.status === "seated").map(seat => ({ seat_id: seat.id, seat_index: seat.seat_index, name: seat.name, proposed_stack: Number(seat.current_stack), current_stack: Number(seat.current_stack), submitted: false, confirmed: false, applied: false }))
            : [];
    const stackAdjustmentKey = stackAdjustmentRows.map(item => `${item.seat_id}:${item.proposed_stack}:${item.confirmed}:${item.applied}`).join("|");
    const stackAdjustmentValues = stackAdjustmentDraft.key === stackAdjustmentKey
        ? stackAdjustmentDraft.values
        : Object.fromEntries(stackAdjustmentRows.map(item => [item.seat_id, item.proposed_stack]));

    if (!snapshot || !game) return null;

    const send = async (command, payload = {}, successText = "") => {
        setNotice(null);
        try {
            await onCommand(command, payload);
            if (successText) setNotice({ severity: "success", text: successText });
            return true;
        } catch (error) {
            setNotice({ severity: "error", text: error?.response?.data?.error || "操作失败，请刷新后重试。" });
            return false;
        }
    };

    const copyInvite = async () => {
        if (!inviteUrl) return;
        try {
            await navigator.clipboard.writeText(inviteUrl);
            setNotice({ severity: "success", text: "邀请链接已复制。" });
        } catch {
            setNotice({ severity: "info", text: inviteUrl });
        }
    };

    const canSubmitStreet = !readOnly && actor && currentPlayer && currentEntry && !currentEntry.confirmed && ["preflop", "flop", "turn", "river", "street_review"].includes(currentStatus);
    const canConfirmStreet = !readOnly && currentStatus === "street_review" && currentEntry?.submitted && !currentEntry.confirmed;
    const canChooseStreet = canManage && !readOnly && currentStatus === "street_review" && allCurrentEntriesConfirmed;
    const canSubmitTake = !readOnly && ["take_entry", "take_review"].includes(currentStatus) && currentPlayer && !currentPlayer.folded;
    const canConfirmTake = !readOnly && currentStatus === "take_review" && !currentPlayer?.folded && !hand.take_results?.find(item => item.seat_id === actorSeatId)?.confirmed;
    const canReturnToStreetDecision = canManage && !readOnly && ["take_entry", "take_review"].includes(currentStatus) && hand.current_entries?.some(entry => entry.decision === "take");
    const zeroSeats = snapshot.seats.filter(seat => seat.status === "seated" && Number(seat.current_stack) === 0);
    const pendingLoan = hand?.loans?.find(loan => loan.status === "pending");
    const loanLenderCandidates = snapshot.seats.filter(seat => seat.status === "seated" && String(seat.id) !== String(loanBorrower));
    const actorLoanConfirmation = pendingLoan?.confirmations?.find(confirmation => confirmation.seat_id === actorSeatId);
    const actorStackAdjustment = stackAdjustmentRows.find(adjustment => adjustment.seat_id === actorSeatId);
    const stackAdjustmentComplete = Boolean(hand?.stack_adjustment_complete);
    const canSubmitStackAdjustment = canManage && !readOnly && currentStatus === "bankroll_decision" && !pendingLoan;
    const canConfirmStackAdjustment = !readOnly && currentStatus === "bankroll_decision" && actorStackAdjustment?.submitted && !actorStackAdjustment.confirmed && !stackAdjustmentComplete;
    const rolesBySeat = getPositionLabels({ seatCount: game.seat_count, buttonSeat: hand?.button_seat ?? game.button_seat, positions: hand?.positions });
    const canSit = !readOnly && game.status !== "settled" && effectiveActorStatus === "spectator" && !actorSeatId;
    const canKick = canManage && !readOnly && game.status !== "settled";
    const kickTarget = snapshot.seats.find(seat => seat.id === kickTargetSeatId);
    const sittingOutStreet = currentPlayer?.folded && !currentEntry && ["preflop", "flop", "turn", "river", "street_review"].includes(currentStatus);
    const handHint = sittingOutStreet ? "你这手已经弃牌，等其他人打完；轮到分底池和手末处理时再看手机。" : handStatusHints[handHintKey(currentStatus)];

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 2.5, md: 4 } }}>
            <Box sx={{ width: "min(1180px, calc(100% - 32px))", mx: "auto" }}>
                    <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={2} sx={{ mb: 2.5 }}>
                    <Stack direction="row" alignItems="flex-start" spacing={0.75}>
                        {onBack && <Tooltip title="返回牌局列表"><IconButton onClick={onBack} sx={{ mt: 0.35, color: "#33445a" }}><ArrowBackOutlinedIcon /></IconButton></Tooltip>}
                        <Box>
                            <Typography sx={{ color: "#2563eb", fontSize: 13, fontWeight: 900, letterSpacing: 0.2 }}>TEXAS HOLD'EM CASH TABLE</Typography>
                            <Typography component="h1" variant="h4" sx={{ mt: 0.5, fontWeight: 900, color: "#102033" }}>{game.name}</Typography>
                            <Typography sx={{ mt: 0.7, color: "#66758a" }}>{game.seat_count} 人 · 初始 {numberText(game.initial_stack)} · 盲注 {numberText(game.small_blind)} / {numberText(game.big_blind)}</Typography>
                        </Box>
                    </Stack>
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ xs: "stretch", sm: "center" }}>
                        {inviteUrl && <TextField size="small" value={inviteUrl} InputProps={{ readOnly: true, startAdornment: <InputAdornment position="start"><LinkOutlinedIcon fontSize="small" /></InputAdornment>, endAdornment: <InputAdornment position="end"><Tooltip title="复制邀请链接"><IconButton size="small" onClick={copyInvite}><ContentCopyOutlinedIcon fontSize="small" /></IconButton></Tooltip></InputAdornment> }} sx={{ minWidth: { sm: 330 } }} />}
                        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
                            <Button variant="outlined" color="inherit" startIcon={<HelpOutlineOutlinedIcon />} onClick={() => setRulesOpen(true)}>怎么玩</Button>
                            {canManage && !readOnly && game.status === "active" && <Button variant="outlined" color="error" startIcon={<StopCircleOutlinedIcon />} onClick={() => setEndDialogOpen(true)}>结束牌局</Button>}
                            {!readOnly && game.status !== "settled" && ["seated", "waiting"].includes(effectiveActorStatus) && <Button variant="outlined" color="inherit" onClick={() => send("stand_up")}>站起</Button>}
                            {canManage && onRotateInvite && <Button variant="outlined" startIcon={<RestartAltOutlinedIcon />} onClick={onRotateInvite}>轮换链接</Button>}
                        </Stack>
                    </Stack>
                </Stack>

                {notice && <Alert severity={notice.severity} sx={{ mb: 2 }} onClose={() => setNotice(null)}>{notice.text}</Alert>}
                {effectiveActorStatus === "spectator" && <Alert severity="info" icon={<LockOutlinedIcon />} sx={{ mb: 2 }}>你正在观战，点击任意空座位的“坐下”即可进入牌局。</Alert>}
                {mode === "viewer" && <Alert severity="info" icon={<LockOutlinedIcon />} sx={{ mb: 2 }}>当前链接未绑定观战身份，你正在以只读观众身份查看牌局。</Alert>}
                {mode === "readonly" && <Alert severity="success" icon={<LockOutlinedIcon />} sx={{ mb: 2 }}>牌局已结束，当前链接仅用于查看整局统计。</Alert>}

                <Section title="牌桌" icon={<SavingsOutlinedIcon sx={{ color: "#2563eb" }} />} action={<Chip size="small" label={game.status === "waiting" ? "等待开始" : game.status === "settled" ? "已结束" : "进行中"} color={game.status === "settled" ? "success" : "primary"} />}>
                    <SeatGrid seats={snapshot.seats} rolesBySeat={rolesBySeat} currentHand={hand} actorSeatId={actorSeatId} canSit={canSit} onSit={seatIndex => send("sit_down", { seatIndex })} canKick={canKick} onKick={seatId => setKickTargetSeatId(seatId)} />
                    {snapshot.spectators?.length > 0 && <Typography sx={{ mt: 1.5, color: "#66758a", fontSize: 13 }}>观战中：{snapshot.spectators.map(spectator => spectator.name).join("、")}</Typography>}
                    {game.status === "waiting" && canManage && <><Typography sx={{ mt: 2, color: "#66758a", fontSize: 13 }}>复制上面的邀请链接发到群里，朋友打开后输入昵称、点空座位「坐下」；至少两人入座后开始。</Typography><Button variant="contained" startIcon={<PlayArrowOutlinedIcon />} onClick={() => send("start_game")} sx={{ mt: 1.25 }}>开始第一手</Button></>}
                    {game.status === "waiting" && !canManage && <Typography sx={{ mt: 2, color: "#66758a" }}>等待创建者开始第一手。至少需要两名玩家入座。</Typography>}
                </Section>

                {game.status === "active" && !hand && <Section title="上一手已完成" icon={<SavingsOutlinedIcon sx={{ color: "#0d9488" }} />}>
                    <Typography sx={{ color: "#66758a" }}>上一手 Take 已完成，下一手将使用轮转后的按钮位和大小盲。</Typography>
                    {canManage ? <Button variant="contained" startIcon={<PlayArrowOutlinedIcon />} onClick={() => send("start_next_hand", {}, "下一手已开始，自动盲注已录入。")} sx={{ mt: 1.5 }}>继续牌局</Button> : <Typography sx={{ mt: 1.5, color: "#66758a" }}>等待创建者继续牌局。</Typography>}
                </Section>}

                {hand && <>
                    <Section title={`第 ${hand.hand_number} 手 · ${streetLabels[hand.current_street]}`} icon={<SavingsOutlinedIcon sx={{ color: "#0d9488" }} />} action={<Stack direction="row" spacing={0.6} useFlexGap flexWrap="wrap" justifyContent="flex-end"><Chip size="small" label={handStatusLabels[hand.status] || hand.status} sx={{ bgcolor: "#e7f8f5", color: "#0d766d" }} /><Chip size="small" label={`按钮 ${hand.button_seat + 1}`} sx={{ bgcolor: "#fff8dc", color: "#8a6500" }} /></Stack>}>
                        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25} sx={{ mb: 2 }}>
                            <Paper elevation={0} sx={{ flex: 1, p: 1.5, bgcolor: "#eef6ff", border: "1px solid #d5e7ff" }}><Typography sx={{ color: "#66758a", fontSize: 12 }}>当前底池</Typography><Typography sx={{ mt: 0.3, color: "#0f67c7", fontSize: 26, fontWeight: 900 }}>{numberText(hand.pot_total)}</Typography></Paper>
                        </Stack>
                        <PotSummary pots={hand.pots} seats={snapshot.seats} />
                        {!readOnly && handHint && <Typography data-guide="hand-hint" sx={{ mt: 1.5, px: 1.25, py: 1, borderRadius: "6px", bgcolor: "#fffaf0", color: "#6b4a10", fontSize: 13, lineHeight: 1.65 }}><Box component="b" sx={{ fontWeight: 900 }}>现在：</Box>{handHint}</Typography>}
                        {!readOnly && actor?.status === "waiting" && <Alert severity="info" sx={{ mt: 2 }}>你已占座，将从下一手开始参与。</Alert>}
                        {canSubmitStreet && <Box sx={{ mt: 2, p: 1.5, border: "1px solid #dfe7f0", borderRadius: "7px", bgcolor: "#fff" }}>
                            <Typography sx={{ fontWeight: 900, mb: 1 }}>提交本街记录</Typography>
                            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25} alignItems={{ sm: "flex-start" }}>
                                <TextField label="本街总入池" helperText="这条街你一共下了多少（含盲注）" type="number" size="small" value={totalContribution} onChange={event => setStreetDraft({ key: currentEntryKey, contribution: event.target.value, folded })} inputProps={{ min: 0, step: 1 }} InputProps={{ endAdornment: <InputAdornment position="end">/ {numberText(maxStreetContribution)}</InputAdornment> }} sx={{ minWidth: 190 }} />
                                <Button variant={folded ? "contained" : "outlined"} color="error" onClick={() => setStreetDraft({ key: currentEntryKey, contribution: totalContribution, folded: !folded })} sx={{ mt: { sm: 0.8 } }}>{folded ? "本街弃牌" : "标记弃牌"}</Button>
                                <Button variant="contained" onClick={() => send("submit_street", { totalContribution: Number(totalContribution), folded }, "本街记录已提交，其他玩家可以看到你的入池记录。")} sx={{ mt: { sm: 0.8 } }}>{currentEntry?.submitted ? "修改记录" : "提交记录"}</Button>
                            </Stack>
                        </Box>}
                        {(submittedCount > 0 || confirmedCount > 0 || currentStatus === "street_review") && <Box sx={{ mt: 2, p: 1.5, border: "1px solid #dfe7f0", borderRadius: "7px", bgcolor: "#fff" }}>
                            <Typography sx={{ fontWeight: 900, mb: 1 }}>{currentStatus === "street_review" ? "全员复核本街" : "本街记录"}</Typography>
                            <Stack spacing={0.6} sx={{ mb: 1.25 }}>
                                {hand.current_entries.map(entry => <Stack key={entry.seat_id} direction="row" justifyContent="space-between" spacing={1} sx={{ color: entry.folded ? "#9aa8b8" : "#33445a", fontSize: 13 }}><span>{entry.name || `座位 ${entry.seat_index + 1}`}</span><span>{streetEntryStatus(entry)}</span></Stack>)}
                            </Stack>
                            <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                                {canConfirmStreet && <Button variant="outlined" startIcon={<ThumbUpAltOutlinedIcon />} onClick={() => send("confirm_street")}>确认本街</Button>}
                                {canChooseStreet && <><Button variant="contained" onClick={() => send("street_decision", { choice: "next" })} disabled={hand.current_street === "river"}>下一街</Button><Button variant="contained" color="secondary" onClick={() => send("street_decision", { choice: "take" })}>进入 Take</Button></>}
                                {!canConfirmStreet && !canChooseStreet && <Typography sx={{ alignSelf: "center", color: "#66758a", fontSize: 13 }}>{canManage ? "等待所有玩家确认本街记录。" : "等待创建者选择下一街或进入 Take。"}</Typography>}
                            </Stack>
                        </Box>}
                        {["take_entry", "take_review"].includes(currentStatus) && <Box sx={{ mt: 2, p: 1.5, border: "1px solid #f5d8a5", borderRadius: "7px", bgcolor: "#fffaf0" }}>
                            <Typography sx={{ fontWeight: 900, mb: 1 }}>Take 分底池 · 每人填写最终拿走总额</Typography>
                            <Typography sx={{ color: "#855c19", fontSize: 12, mb: 1.25 }}>赢家填拿走多少，平分各填一半，输了填 0；所有人合计必须等于底池 {numberText(hand.pot_total)}，弃牌玩家不能拿。</Typography>
                            {canReturnToStreetDecision && <Button variant="outlined" startIcon={<ArrowBackOutlinedIcon />} onClick={() => send("back_to_street_decision", {}, "已返回街道选择，请重新选择下一街或进入 Take。")} sx={{ mb: 1.25 }}>返回街道选择</Button>}
                            {canSubmitTake && <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25}>
                                <TextField label="我拿走" type="number" size="small" value={takeAmount} onChange={event => setTakeAmount(event.target.value)} inputProps={{ min: 0, step: 1 }} />
                                <Button variant="contained" color="secondary" onClick={() => send("submit_take", { amount: Number(takeAmount) })} sx={{ mt: { sm: 0.8 } }}>提交 Take</Button>
                                {canConfirmTake && <Button variant="outlined" onClick={() => send("confirm_take")} sx={{ mt: { sm: 0.8 } }}>确认 Take</Button>}
                            </Stack>}
                            <Stack spacing={0.6} sx={{ mt: 1.5 }}>
                                {hand.take_results.map(result => <Stack key={result.seat_id} direction="row" justifyContent="space-between" sx={{ fontSize: 13, color: "#33445a" }}><span>{snapshot.seats.find(seat => seat.id === result.seat_id)?.name || `座位 ${result.seat_id}`}</span><span>{numberText(result.amount)} · {result.confirmed ? "已确认" : result.submitted ? "已提交" : "待填写"}</span></Stack>)}
                            </Stack>
                        </Box>}
                        {currentStatus === "bankroll_decision" && <Box sx={{ mt: 2, p: 1.5, border: "1px solid #d5e7ff", borderRadius: "7px", bgcolor: "#f7fbff" }}>
                            <Typography sx={{ fontWeight: 900 }}>手末筹码调整与确认</Typography>
                            <Typography sx={{ mt: 0.5, color: "#52677f", fontSize: 13 }}>创建者核对每个当前在桌玩家的实际筹码；这是现场兜底修正，所有玩家确认后才能补码、借贷或继续下一手。</Typography>
                            <Stack spacing={0.75} sx={{ mt: 1.25 }}>
                                {stackAdjustmentRows.map(adjustment => <Stack key={adjustment.seat_id} direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={0.75} sx={{ color: "#33445a", fontSize: 13 }}>
                                    <Typography sx={{ fontSize: 13 }}>{adjustment.name || `座位 ${adjustment.seat_index + 1}`}</Typography>
                                    {canSubmitStackAdjustment ? <TextField size="small" type="number" label="调整后筹码" value={stackAdjustmentValues[adjustment.seat_id] ?? ""} onChange={event => setStackAdjustmentDraft({ key: stackAdjustmentKey, values: { ...stackAdjustmentValues, [adjustment.seat_id]: event.target.value } })} inputProps={{ min: 0, step: 1 }} sx={{ width: { xs: "100%", sm: 180 } }} /> : <Typography sx={{ fontWeight: 800 }}>{numberText(stackAdjustmentValues[adjustment.seat_id])} · {adjustment.confirmed ? "已确认" : adjustment.submitted ? "待确认" : "待提交"}</Typography>}
                                </Stack>)}
                            </Stack>
                            <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 1.5 }}>
                                {canSubmitStackAdjustment && <Button variant="outlined" onClick={() => send("submit_stack_adjustment", { adjustments: stackAdjustmentRows.map(adjustment => ({ seatId: adjustment.seat_id, stack: Number(stackAdjustmentValues[adjustment.seat_id]) })) }, "手末筹码调整已提交，请所有玩家确认。")}>提交筹码调整</Button>}
                                {canConfirmStackAdjustment && <Button variant="contained" startIcon={<ThumbUpAltOutlinedIcon />} onClick={() => send("confirm_stack_adjustment", {}, "手末筹码调整已确认。")}>确认筹码</Button>}
                                {stackAdjustmentComplete && <Typography sx={{ alignSelf: "center", color: "#197444", fontSize: 13 }}>筹码调整已完成全员确认。</Typography>}
                            </Stack>
                        </Box>}
                        {currentStatus === "bankroll_decision" && <Box sx={{ mt: 2, p: 1.5, border: "1px solid #f0b7b2", borderRadius: "7px", bgcolor: "#fff7f6" }}>
                            <Typography sx={{ fontWeight: 900 }}>{zeroSeats.length > 0 ? "筹码归零 · 选择下一步" : "本手已结束 · 手末处理"}</Typography>
                            <Typography sx={{ mt: 0.5, color: "#855348", fontSize: 13 }}>{zeroSeats.length > 0 ? `当前归零：${zeroSeats.map(seat => seat.name).join("、")}。全员补码会让仍在桌上的每位玩家增加一份初始筹码。` : "本手 Take 已完成；手末筹码确认后，如需借贷，由创建者初始化，其他在桌玩家确认后才能继续下一手。"}</Typography>
                            {!readOnly && actor?.status === "seated" && zeroSeats.length > 0 && stackAdjustmentComplete && <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 1.25 }}><Button variant="outlined" color="error" startIcon={<StopCircleOutlinedIcon />} onClick={() => send("bankroll_vote", { choice: "end" })}>投票结束牌局</Button><Button variant="contained" onClick={() => send("bankroll_vote", { choice: "topup" })}>投票全员补码</Button></Stack>}
                            {!stackAdjustmentComplete && <Typography sx={{ mt: 1.25, color: "#855348", fontSize: 13 }}>等待手末筹码调整完成全员确认。</Typography>}
                            {pendingLoan && <Box sx={{ mt: 1.5, pt: 1.5, borderTop: "1px solid #f3d8d5" }}>
                                <Typography sx={{ fontWeight: 800, fontSize: 13 }}>待确认借贷</Typography>
                                {(() => {
                                    const borrower = snapshot.seats.find(seat => seat.id === pendingLoan.borrower_seat_id);
                                    const lender = snapshot.seats.find(seat => seat.id === pendingLoan.lender_seat_id);
                                    const confirmedCount = pendingLoan.confirmations?.filter(confirmation => confirmation.confirmed).length || 0;
                                    const confirmationCount = pendingLoan.confirmations?.length || 0;
                                    return <>
                                        <Typography sx={{ mt: 0.75, color: "#855348", fontSize: 13 }}>{borrower?.name} 向 {lender?.name} 借 {numberText(pendingLoan.amount)}；其他在桌玩家已确认 {confirmedCount} / {confirmationCount}。</Typography>
                                        <Stack spacing={0.5} sx={{ mt: 0.75 }}>
                                            {(pendingLoan.confirmations || []).map(confirmation => <Typography key={confirmation.seat_id} sx={{ color: "#855348", fontSize: 12 }}>{snapshot.seats.find(seat => seat.id === confirmation.seat_id)?.name || `座位 ${confirmation.seat_id}`}：{confirmation.confirmed ? "已确认" : "待确认"}</Typography>)}
                                        </Stack>
                                        {actorLoanConfirmation && !actorLoanConfirmation.confirmed && <Button size="small" variant="outlined" onClick={() => send("confirm_loan")} sx={{ mt: 1 }}>确认借贷</Button>}
                                    </>;
                                })()}
                            </Box>}
                            {!readOnly && canManage && stackAdjustmentComplete && !pendingLoan && zeroSeats.length > 0 && <Box sx={{ mt: 1.5, pt: 1.5, borderTop: "1px solid #f3d8d5" }}>
                                <Typography sx={{ fontWeight: 800, fontSize: 13, mb: 1 }}>创建者初始化借贷</Typography>
                                <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                                    <TextField select size="small" label="借款人" value={loanBorrower} onChange={event => setLoanBorrower(event.target.value)} sx={{ minWidth: 130 }}>
                                        {zeroSeats.map(seat => <MenuItem key={seat.id} value={seat.id}>{seat.name}</MenuItem>)}
                                    </TextField>
                                    <TextField select size="small" label="出借人" value={loanLender} onChange={event => setLoanLender(event.target.value)} sx={{ minWidth: 130 }}>
                                        {loanLenderCandidates.map(seat => <MenuItem key={seat.id} value={seat.id}>{seat.name}</MenuItem>)}
                                    </TextField>
                                    <TextField label="借贷筹码" size="small" type="number" value={loanAmount} onChange={event => setLoanAmount(event.target.value)} inputProps={{ min: 1, step: 1 }} />
                                    <Button variant="outlined" onClick={() => send("propose_loan", { borrowerSeatId: Number(loanBorrower), lenderSeatId: Number(loanLender), amount: Number(loanAmount) })}>发起借贷</Button>
                                </Stack>
                            </Box>}
                            {!readOnly && canManage && stackAdjustmentComplete && !pendingLoan && zeroSeats.length === 0 && <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mt: 1.5 }}><Button variant="contained" startIcon={<PlayArrowOutlinedIcon />} onClick={() => send("start_next_hand", {}, "下一手已开始，自动盲注已录入。")}>继续牌局</Button></Stack>}
                        </Box>}
                    </Section>
                </>}

                <Section title="牌局统计" icon={<SavingsOutlinedIcon sx={{ color: "#d97706" }} />}>
                    {/* 手机上优先看净结果：入池/拿取在窄屏隐藏，仍放不下时横向滚动 */}
                    <Box sx={{ overflowX: "auto" }}>
                        <Table size="small" sx={{ "& th, & td": { whiteSpace: "nowrap", px: { xs: 1, sm: 2 } } }}>
                            <TableHead><TableRow><TableCell>当前总分</TableCell><TableCell align="right">净结果</TableCell><TableCell align="right">买入</TableCell><TableCell align="right" sx={wideOnly}>入池</TableCell><TableCell align="right" sx={wideOnly}>拿取</TableCell><TableCell align="right">手数/胜</TableCell></TableRow></TableHead>
                            <TableBody>{snapshot.stats.map(item => <TableRow key={item.player_id}><TableCell><Stack spacing={0.2}><Typography sx={{ color: "#0f67c7", fontSize: 22, fontWeight: 900, lineHeight: 1.1 }}>{numberText(item.final_stack)}</Typography><Typography sx={{ color: "#33445a", fontWeight: 800, fontSize: 13 }}>{item.name || `座位 ${item.player_id}`}</Typography></Stack></TableCell><TableCell align="right" sx={{ color: Number(item.net_result) >= 0 ? "#197444" : "#b33d2a", fontWeight: 900 }}>{Number(item.net_result) >= 0 ? "+" : ""}{numberText(item.net_result)}</TableCell><TableCell align="right">{numberText(item.total_buy_in)}</TableCell><TableCell align="right" sx={wideOnly}>{numberText(item.total_contributed)}</TableCell><TableCell align="right" sx={wideOnly}>{numberText(item.total_taken)}</TableCell><TableCell align="right">{item.hands_played} / {item.wins}</TableCell></TableRow>)}</TableBody>
                        </Table>
                    </Box>
                    {game.status === "settled" && <Typography sx={{ mt: 1.25, color: "#66758a", fontSize: 12 }}>牌局已结束；净结果包含已确认的借贷。</Typography>}
                </Section>
            </Box>
            <TexasHoldemRulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} />
            <Dialog open={endDialogOpen} onClose={() => setEndDialogOpen(false)} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "10px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>结束牌局</DialogTitle>
                <DialogContent>
                    <Typography sx={{ color: "#33445a", lineHeight: 1.7 }}>将保留最近一次已完成 Take 的结果，并结束整场牌局。</Typography>
                    <Alert severity="warning" sx={{ mt: 1.5 }}>当前尚未完成的手牌记录会被丢弃；如果下一手只录入了自动盲注，盲注会一并撤回。</Alert>
                </DialogContent>
                <DialogActions sx={{ p: 2 }}>
                    <Button onClick={() => setEndDialogOpen(false)}>取消</Button>
                    <Button variant="contained" color="error" startIcon={<StopCircleOutlinedIcon />} onClick={async () => { const success = await send("end_game", {}, "牌局已结束。"); if (success) setEndDialogOpen(false); }}>确认结束</Button>
                </DialogActions>
            </Dialog>
            <Dialog open={Boolean(kickTargetSeatId)} onClose={() => setKickTargetSeatId(null)} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "8px" } }}>
                <DialogTitle sx={{ fontWeight: 900 }}>踢出玩家</DialogTitle>
                <DialogContent>
                    <Typography sx={{ color: "#33445a", lineHeight: 1.7 }}>确定将{kickTarget?.name || "该玩家"}移出座位并返回观战状态吗？</Typography>
                    <Alert severity="warning" sx={{ mt: 1.5 }}>当前手进行中时不能踢出正在参与本手的玩家。</Alert>
                </DialogContent>
                <DialogActions sx={{ p: 2 }}>
                    <Button onClick={() => setKickTargetSeatId(null)}>取消</Button>
                    <Button variant="contained" color="error" disabled={!kickTargetSeatId} onClick={async () => { const success = await send("kick_player", { seatId: kickTargetSeatId }); if (success) setKickTargetSeatId(null); }}>确认踢出</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
