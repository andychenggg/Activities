import { useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Paper,
    Snackbar,
    Stack,
    Tab,
    Tabs,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import FlagOutlinedIcon from "@mui/icons-material/FlagOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import QrCode2Icon from "@mui/icons-material/QrCode2";
import RefreshIcon from "@mui/icons-material/Refresh";
import ReplayIcon from "@mui/icons-material/Replay";
import StopCircleOutlinedIcon from "@mui/icons-material/StopCircleOutlined";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import { buildGuandanScoreInviteUrl } from "../../api/guandanScoreAdapter";
import {
    ACE_FAIL_RESET_THRESHOLD,
    FAIL_A_RULES,
    aceRuleMeta,
    levelLabel,
    normalizeAceRule,
    resolveTributeHint,
    teamName,
} from "../../utils/guandanScoreRules";
import HandHistorySection from "./HandHistorySection";
import LocalQrCode from "../LocalQrCode";
import PendingProposalCard from "./PendingProposalCard";
import RecordHandDrawer from "./RecordHandDrawer";
import ScoreLobbyPanel from "./ScoreLobbyPanel";
import { AuditLogList, PlayerWinStatsCard, RoundsHistoryList } from "./SessionStatsSection";

const STATUS_DISPLAY = {
    lobby: { label: "等待入座", color: "warning" },
    playing: { label: "记分中", color: "success" },
    round_ended: { label: "本局已结束", color: "info" },
    finished: { label: "整场已结束 · 只读", color: "default" },
};

function AceFailDots({ count }) {
    return (
        <Stack direction="row" spacing={0.5} alignItems="center">
            {[0, 1, 2].map(idx => (
                <Box
                    key={idx}
                    sx={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        bgcolor: idx < count ? "#dc2626" : "#e2e8f0",
                        border: "1px solid",
                        borderColor: idx < count ? "#b91c1c" : "#cbd5e1",
                    }}
                />
            ))}
        </Stack>
    );
}

export default function GuandanScoreBoard({
    snapshot,
    busy,
    refreshing,
    actionError,
    onClearActionError,
    onRefresh,
    onBack,
    localPendingClaim,
    tokenRevokedNotice = false,
    claimFeedback,
    onClearClaimFeedback,
    onResetInvite,
    onJoinSeat,
    onSwapSeats,
    onKickSeat,
    onAddOfflineSeat,
    onRemoveOfflineSeat,
    onCreateClaim,
    onApproveClaim,
    onRejectClaim,
    onStartRound,
    onCreateProposal,
    onUpdateProposal,
    onConfirmProposal,
    onProxyConfirmProposal,
    onRejectProposal,
    onCancelProposal,
    onFinishRoom,
    onFetchRoundDetail,
}) {
    const [activeTab, setActiveTab] = useState(0);
    const [finishedTab, setFinishedTab] = useState(0);
    const [recordDrawer, setRecordDrawer] = useState({ open: false, mode: "record", targetHand: null, initialRankings: null, initialReason: "", proposal: null });
    const [drawerError, setDrawerError] = useState("");
    const [endRoundOpen, setEndRoundOpen] = useState(false);
    const [endRoundReason, setEndRoundReason] = useState("");
    const [finishRoomOpen, setFinishRoomOpen] = useState(false);
    const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
    const [claimDialogOpen, setClaimDialogOpen] = useState(false);
    const [claimSeatIndex, setClaimSeatIndex] = useState(null);
    const [claimNote, setClaimNote] = useState("");
    const [showNextRoundPanel, setShowNextRoundPanel] = useState(false);
    const [toast, setToast] = useState("");

    const {
        room,
        me,
        seats = [],
        claimRequests = [],
        currentRound,
        pendingProposal,
        rounds = [],
        playerStats = [],
        auditLogs = [],
    } = snapshot;

    const rule = normalizeAceRule(room.failARule);
    const ruleMeta = aceRuleMeta(rule);
    const inviteUrl = buildGuandanScoreInviteUrl(room.inviteCode);
    const isFinished = room.status === "finished";
    const isLobby = room.status === "lobby";
    const isRoundEnded = !isFinished && !isLobby && currentRound?.status === "finished";
    const displayStatus = isFinished ? "finished" : isLobby ? "lobby" : isRoundEnded ? "round_ended" : "playing";
    const statusMeta = STATUS_DISPLAY[displayStatus];
    const isSeated = me?.seatIndex !== null && me?.seatIndex !== undefined;
    const guestSeats = seats.filter(s => s.type === "guest");
    const pendingClaims = claimRequests.filter(c => c.status === "pending");
    const activeHands = currentRound ? (currentRound.hands || []).filter(h => h.status === "active") : [];
    const activeHandsCount = activeHands.length;
    const lastActiveHand = activeHands.length > 0 ? activeHands[activeHands.length - 1] : null;
    const activeTributeHint = currentRound && !isRoundEnded
        ? resolveTributeHint({
            rankings: lastActiveHand?.rankings || null,
            seats: currentRound.seats?.length ? currentRound.seats : seats,
            serverHint: currentRound.nextTributeHint,
            gameWinner: isRoundEnded ? currentRound.winnerTeam : null,
        })
        : null;

    const handleCopyInvite = async () => {
        if (!inviteUrl) return;
        try {
            await navigator.clipboard.writeText(inviteUrl);
            setToast("已复制邀请链接，发给牌友就能一起记分");
        } catch {
            setToast("请长按上方邀请链接手动复制");
        }
    };

    const openRecordDrawer = () => {
        setDrawerError("");
        setRecordDrawer({ open: true, mode: "record", targetHand: null, initialRankings: null, initialReason: "", proposal: null });
    };

    const openEditHandDrawer = (hand) => {
        setDrawerError("");
        setRecordDrawer({
            open: true,
            mode: "edit_hand",
            targetHand: hand,
            initialRankings: hand.rankings || null,
            initialReason: "",
            proposal: null,
        });
    };

    const openReviseProposalDrawer = (proposal) => {
        setDrawerError("");
        const targetHand = proposal.targetHandId && currentRound?.hands
            ? currentRound.hands.find(h => String(h.id) === String(proposal.targetHandId))
            : null;
        setRecordDrawer({
            open: true,
            mode: "revise_proposal",
            targetHand,
            initialRankings: proposal.payload?.rankings || null,
            initialReason: proposal.payload?.reason || "",
            proposal,
        });
    };

    const handleDrawerSubmit = async ({ rankings, reason }) => {
        setDrawerError("");
        try {
            if (recordDrawer.mode === "record") {
                await onCreateProposal({ type: "record_hand", rankings });
            } else if (recordDrawer.mode === "edit_hand" && recordDrawer.targetHand) {
                await onCreateProposal({
                    type: "edit_hand",
                    targetHandId: recordDrawer.targetHand.id,
                    rankings,
                    reason,
                });
            } else if (recordDrawer.mode === "revise_proposal" && recordDrawer.proposal) {
                await onUpdateProposal({
                    proposalId: recordDrawer.proposal.id,
                    version: recordDrawer.proposal.version,
                    rankings,
                    reason,
                });
            }
            setRecordDrawer(prev => ({ ...prev, open: false }));
            setToast(recordDrawer.mode === "revise_proposal" ? "提案已更新为新版本，等待全桌重新确认" : "已提交提案，等待全桌确认");
        } catch (err) {
            setDrawerError(err?.message || "提交失败，请检查名次");
        }
    };

    const openClaimDialog = () => {
        const firstGuest = guestSeats[0]?.seatIndex ?? null;
        setClaimSeatIndex(firstGuest);
        setClaimNote("");
        setClaimDialogOpen(true);
    };

    const submitClaim = async () => {
        if (claimSeatIndex === null) return;
        const targetSeat = claimSeatIndex;
        const noteText = claimNote.trim();
        setClaimDialogOpen(false);
        await onCreateClaim({ seatIndex: targetSeat, note: noteText });
    };

    const roundSeats = currentRound?.seats?.length ? currentRound.seats : seats;
    const team0Names = roundSeats.filter(s => s.team === 0).map(s => s.displayName).filter(Boolean).join(" / ") || "待入座";
    const team1Names = roundSeats.filter(s => s.team === 1).map(s => s.displayName).filter(Boolean).join(" / ") || "待入座";

    return (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 1.5, sm: 2.5 } }}>
            <Container maxWidth="md" sx={{ px: { xs: 1.5, sm: 2.5 } }}>
                {/* 顶部导航与房间概览栏 */}
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 1.5 }}>
                    <Stack direction="row" alignItems="center" spacing={0.5} sx={{ minWidth: 0, flex: 1 }}>
                        {onBack && (
                            <IconButton size="small" aria-label="返回掼蛋首页" onClick={onBack} sx={{ color: "#33445a" }}>
                                <ArrowBackIcon />
                            </IconButton>
                        )}
                        <Box sx={{ minWidth: 0 }}>
                            <Typography noWrap sx={{ fontWeight: 900, fontSize: { xs: 17, sm: 20 }, color: "#102033", lineHeight: 1.25 }}>
                                {room.name}
                            </Typography>
                            <Stack direction="row" spacing={0.6} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.35 }}>
                                <Chip size="small" label={statusMeta.label} color={statusMeta.color} sx={{ height: 20, fontSize: 11, fontWeight: 800 }} />
                                <Chip size="small" label={ruleMeta.shortLabel} variant="outlined" sx={{ height: 20, fontSize: 11, fontWeight: 700, borderColor: "#f59e0b", color: "#92400e" }} />
                                {isSeated && (
                                    <Chip size="small" label={`我在 ${me.seatIndex + 1} 号位`} color="primary" variant="outlined" sx={{ height: 20, fontSize: 11, fontWeight: 700 }} />
                                )}
                            </Stack>
                        </Box>
                    </Stack>

                    <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
                        {!isFinished && !isLobby && room.inviteCode && (
                            <Tooltip title="查看邀请链接与二维码">
                                <IconButton size="small" aria-label="邀请二维码" onClick={() => setInviteDialogOpen(true)} sx={{ bgcolor: "#ffffff", border: "1px solid #dfe7f0" }}>
                                    <QrCode2Icon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        )}
                        {!isFinished && (
                            <Tooltip title="刷新最新状态">
                                <IconButton size="small" aria-label="刷新" disabled={refreshing} onClick={() => onRefresh({ force: true })} sx={{ bgcolor: "#ffffff", border: "1px solid #dfe7f0" }}>
                                    <RefreshIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        )}
                    </Stack>
                </Stack>

                {/* 全局提示区：错误、旧令牌失效、认领反馈、房主待审批认领 */}
                <Stack spacing={1.25} sx={{ mb: 1.75 }}>
                    {actionError && (
                        <Alert severity="error" onClose={onClearActionError}>
                            {actionError}
                        </Alert>
                    )}

                    {(me?.guestTokenInvalid || tokenRevokedNotice) && !isFinished && (
                        <Alert
                            severity="warning"
                            action={
                                guestSeats.length > 0 ? (
                                    <Button color="inherit" size="small" variant="outlined" onClick={openClaimDialog} sx={{ fontWeight: 800, whiteSpace: "nowrap" }}>
                                        认领座位
                                    </Button>
                                ) : null
                            }
                        >
                            你之前的游客座位令牌已失效（可能已被其他设备认领或已被房主移出）。当前为只读观战状态。
                        </Alert>
                    )}

                    {claimFeedback && (
                        <Alert severity={claimFeedback.severity || "info"} onClose={onClearClaimFeedback}>
                            {claimFeedback.text}
                        </Alert>
                    )}

                    {localPendingClaim && !isFinished && (
                        <Alert severity="info">
                            已提交认领 {localPendingClaim.seatIndex + 1} 号位申请，正在等待房主批准（批准后本设备将自动接管该座位）...
                        </Alert>
                    )}

                    {/* 房主端：游客认领座位待审批提示卡片 */}
                    {me?.canManage && !isFinished && pendingClaims.length > 0 && (
                        <Paper elevation={0} sx={{ p: 1.5, borderRadius: 2.5, border: "1.5px solid #f59e0b", bgcolor: "#fffbeb" }}>
                            <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#92400e", mb: 1 }}>
                                待审批：有游客申请认领座位（{pendingClaims.length}）
                            </Typography>
                            <Stack spacing={1}>
                                {pendingClaims.map(claim => (
                                    <Box
                                        key={claim.id}
                                        sx={{
                                            p: 1.1,
                                            borderRadius: 1.75,
                                            bgcolor: "#ffffff",
                                            border: "1px solid #fde68a",
                                            display: "flex",
                                            flexDirection: { xs: "column", sm: "row" },
                                            alignItems: { xs: "stretch", sm: "center" },
                                            justifyContent: "space-between",
                                            gap: 1,
                                        }}
                                    >
                                        <Box sx={{ minWidth: 0 }}>
                                            <Typography sx={{ fontSize: 13.5, fontWeight: 800, color: "#102033" }}>
                                                申请认领 {claim.seatIndex + 1} 号位（{claim.targetDisplayName}）
                                            </Typography>
                                            {claim.note && (
                                                <Typography sx={{ fontSize: 12, color: "#64748b" }}>
                                                    备注：{claim.note}
                                                </Typography>
                                            )}
                                            <Typography sx={{ fontSize: 11.5, color: "#b45309" }}>
                                                批准后新设备生效，该座位旧设备令牌将立即失效。
                                            </Typography>
                                        </Box>
                                        <Stack direction="row" spacing={0.75} sx={{ flexShrink: 0 }}>
                                            <Button
                                                size="small"
                                                variant="contained"
                                                color="success"
                                                disabled={busy}
                                                onClick={() => onApproveClaim(claim.id)}
                                            >
                                                批准
                                            </Button>
                                            <Button
                                                size="small"
                                                variant="outlined"
                                                color="error"
                                                disabled={busy}
                                                onClick={() => onRejectClaim(claim.id)}
                                            >
                                                拒绝
                                            </Button>
                                        </Stack>
                                    </Box>
                                ))}
                            </Stack>
                        </Paper>
                    )}
                </Stack>

                {/* ==================== 状态 1：整场已结束（公开只读战绩页） ==================== */}
                {isFinished ? (
                    <Stack spacing={2}>
                        <Paper
                            elevation={0}
                            sx={{
                                p: 2,
                                borderRadius: 3,
                                border: "1px solid #cbd5e1",
                                bgcolor: "#ffffff",
                                backgroundImage: "linear-gradient(135deg, #fffbeb 0%, #ffffff 60%)",
                            }}
                        >
                            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.75 }}>
                                <LockOutlinedIcon sx={{ color: "#b45309", fontSize: 20 }} />
                                <Typography sx={{ fontWeight: 900, fontSize: 16, color: "#102033" }}>
                                    整场已结束 · 只读战绩页
                                </Typography>
                            </Stack>
                            <Typography sx={{ fontSize: 13, color: "#475569", lineHeight: 1.65 }}>
                                本场共打 {rounds.length} 局（规则：{ruleMeta.title}）。本链接已锁定为公开只读战绩，所有成员与朋友随时可打开回看胜局排行、每局逐把流水和审计记录。
                            </Typography>
                        </Paper>

                        <PlayerWinStatsCard playerStats={playerStats} />

                        <Paper elevation={0} sx={{ borderRadius: 2.5, border: "1px solid #dfe7f0", overflow: "hidden", bgcolor: "#ffffff" }}>
                            <Tabs value={finishedTab} onChange={(_, v) => setFinishedTab(v)} variant="fullWidth" sx={{ borderBottom: "1px solid #e2e8f0" }}>
                                <Tab label={`每局战绩（${rounds.length}）`} sx={{ fontWeight: 800, textTransform: "none" }} />
                                <Tab label={`完整审计（${auditLogs.length}）`} sx={{ fontWeight: 800, textTransform: "none" }} />
                            </Tabs>
                            <Box sx={{ p: { xs: 1.5, sm: 2 } }}>
                                {finishedTab === 0 ? (
                                    <RoundsHistoryList rounds={rounds} onFetchRoundDetail={onFetchRoundDetail} />
                                ) : (
                                    <AuditLogList auditLogs={auditLogs} seats={seats} />
                                )}
                            </Box>
                        </Paper>
                    </Stack>
                ) : isLobby ? (
                    /* ==================== 状态 2：大厅入座与开局 ==================== */
                    <ScoreLobbyPanel
                        snapshot={snapshot}
                        inviteUrl={inviteUrl}
                        busy={busy}
                        onCopyInvite={handleCopyInvite}
                        onResetInvite={onResetInvite}
                        onJoinSeat={onJoinSeat}
                        onSwapSeats={onSwapSeats}
                        onKickSeat={onKickSeat}
                        onAddOfflineSeat={onAddOfflineSeat}
                        onRemoveOfflineSeat={onRemoveOfflineSeat}
                        onStartRound={onStartRound}
                        onOpenClaimDialog={openClaimDialog}
                    />
                ) : (
                    /* ==================== 状态 3：牌局进行中 / 单局已结束 ==================== */
                    <Stack spacing={1.75}>
                        {/* 顶部战况卡（一屏看清） */}
                        {currentRound && (
                            <Paper elevation={0} sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 3, border: "1px solid #dfe7f0", bgcolor: "#ffffff" }}>
                                <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={0.75} sx={{ mb: 1.25 }}>
                                    <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#475569" }}>
                                        第 {currentRound.roundNumber} 局 · 第 {activeHandsCount + (isRoundEnded ? 0 : 1)} 把
                                        {activeHandsCount > 0 && `（已入账 ${activeHandsCount} 把）`}
                                    </Typography>
                                    {isRoundEnded ? (
                                        <Chip
                                            size="small"
                                            icon={<EmojiEventsIcon />}
                                            label={currentRound.winnerTeam !== null ? `${teamName(currentRound.winnerTeam)}过 A 赢得本局` : "本局已手动结束"}
                                            color="warning"
                                            sx={{ fontWeight: 900 }}
                                        />
                                    ) : (
                                        <Chip
                                            size="small"
                                            label={
                                                activeHandsCount === 0
                                                    ? "本把打 2（首把开打）"
                                                    : `本把打 ${teamName(currentRound.currentPlayTeam)}的 ${levelLabel(currentRound.currentPlayLevel)}`
                                            }
                                            sx={{
                                                fontWeight: 900,
                                                fontSize: 12.5,
                                                bgcolor: currentRound.currentPlayLevel === 14 ? "#dc2626" : "#b45309",
                                                color: "#ffffff",
                                            }}
                                        />
                                    )}
                                </Stack>

                                {/* 两队级数大卡 */}
                                <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1.25 }}>
                                    {[
                                        { team: 0, label: "甲队", sub: "1/3位", level: currentRound.team0Level, failCount: currentRound.team0FailACount, names: team0Names, accent: "#0f766e", bg: "#f0fdfa", border: "#99f6e4" },
                                        { team: 1, label: "乙队", sub: "2/4位", level: currentRound.team1Level, failCount: currentRound.team1FailACount, names: team1Names, accent: "#b45309", bg: "#fffbeb", border: "#fde68a" },
                                    ].map(card => {
                                        const isPlaying = !isRoundEnded && activeHandsCount > 0 && currentRound.currentPlayTeam === card.team;
                                        const isWinner = isRoundEnded && currentRound.winnerTeam === card.team;
                                        return (
                                            <Box
                                                key={card.team}
                                                sx={{
                                                    p: { xs: 1.25, sm: 1.5 },
                                                    borderRadius: 2.25,
                                                    bgcolor: card.bg,
                                                    border: isPlaying || isWinner ? `2px solid ${card.accent}` : `1px solid ${card.border}`,
                                                    position: "relative",
                                                    minWidth: 0,
                                                }}
                                            >
                                                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={0.5}>
                                                    <Typography noWrap sx={{ fontSize: 12, fontWeight: 900, color: card.accent }}>
                                                        {card.label} · {card.sub}
                                                    </Typography>
                                                    {isPlaying && (
                                                        <Chip size="small" label="打此级" sx={{ height: 18, fontSize: 10, fontWeight: 900, bgcolor: card.accent, color: "#fff", flexShrink: 0 }} />
                                                    )}
                                                    {isWinner && (
                                                        <Chip size="small" label="胜方" color="warning" sx={{ height: 18, fontSize: 10, fontWeight: 900, flexShrink: 0 }} />
                                                    )}
                                                </Stack>

                                                <Stack direction="row" alignItems="baseline" spacing={0.75} sx={{ my: 0.5 }}>
                                                    <Typography sx={{ fontSize: { xs: 30, sm: 34 }, fontWeight: 900, lineHeight: 1, color: "#102033" }}>
                                                        {levelLabel(card.level)}
                                                    </Typography>
                                                    <Typography sx={{ fontSize: 12, color: "#64748b", fontWeight: 700 }}>级</Typography>
                                                </Stack>

                                                <Typography noWrap sx={{ fontSize: 12.5, color: "#334155", fontWeight: 700 }}>
                                                    {card.names}
                                                </Typography>

                                                {/* 打 A 失败次数提示（规则②高亮进度，规则①仅作信息展示） */}
                                                {card.level === 14 && rule === FAIL_A_RULES.RESET_TO_2 && (
                                                    <Stack direction="row" alignItems="center" spacing={0.75} sx={{ mt: 0.75 }} flexWrap="wrap" useFlexGap>
                                                        <Typography sx={{ fontSize: 11.5, fontWeight: 900, color: card.failCount >= 2 ? "#dc2626" : "#b45309" }}>
                                                            打 A 失败 {card.failCount}/{ACE_FAIL_RESET_THRESHOLD} 次
                                                        </Typography>
                                                        <AceFailDots count={card.failCount} />
                                                    </Stack>
                                                )}
                                                {card.level === 14 && rule === FAIL_A_RULES.KEEP_A && card.failCount > 0 && (
                                                    <Typography sx={{ mt: 0.6, fontSize: 11, color: "#64748b", fontWeight: 700 }}>
                                                        已打 A 未过 {card.failCount} 次（不退回）
                                                    </Typography>
                                                )}
                                            </Box>
                                        );
                                    })}
                                </Box>

                                {/* 上一把的下把进贡、抗贡与先出文字提示条 */}
                                {!isRoundEnded && activeTributeHint?.type && activeTributeHint.type !== "none" && activeTributeHint.text && (
                                    <Box
                                        sx={{
                                            mt: 1.25,
                                            px: 1.25,
                                            py: 0.9,
                                            borderRadius: 1.75,
                                            bgcolor: "#fff7ed",
                                            border: "1px solid #fed7aa",
                                        }}
                                    >
                                        <Typography sx={{ fontSize: 12.5, fontWeight: 800, color: "#9a3412", lineHeight: 1.5 }}>
                                            {activeTributeHint.text}
                                        </Typography>
                                        {activeTributeHint.antiTributeText && (
                                            <Typography sx={{ mt: 0.35, fontSize: 11.5, color: "#b45309", lineHeight: 1.5 }}>
                                                {activeTributeHint.antiTributeText}
                                            </Typography>
                                        )}
                                    </Box>
                                )}
                            </Paper>
                        )}

                        {/* 置顶待确认提案区（全桌同时最多 1 个） */}
                        {pendingProposal && (
                            <PendingProposalCard
                                proposal={pendingProposal}
                                seats={seats}
                                currentRound={currentRound}
                                me={me}
                                failARule={room.failARule}
                                busy={busy}
                                onConfirm={onConfirmProposal}
                                onProxyConfirm={onProxyConfirmProposal}
                                onReject={onRejectProposal}
                                onCancel={onCancelProposal}
                                onRevise={openReviseProposalDrawer}
                            />
                        )}

                        {/* 局中主操作按钮区 */}
                        {!isRoundEnded && (
                            <Stack spacing={1}>
                                {isSeated ? (
                                    <>
                                        <Stack direction="row" spacing={1}>
                                            <Button
                                                fullWidth
                                                size="large"
                                                variant="contained"
                                                startIcon={<AddCircleOutlineIcon />}
                                                disabled={busy || Boolean(pendingProposal)}
                                                onClick={openRecordDrawer}
                                                sx={{
                                                    py: 1.25,
                                                    fontSize: 15.5,
                                                    bgcolor: "#b45309",
                                                    "&:hover": { bgcolor: "#92400e" },
                                                }}
                                            >
                                                录一把
                                            </Button>
                                            <Button
                                                variant="outlined"
                                                color="inherit"
                                                startIcon={<FlagOutlinedIcon />}
                                                disabled={busy || Boolean(pendingProposal)}
                                                onClick={() => {
                                                    setEndRoundReason("");
                                                    setEndRoundOpen(true);
                                                }}
                                                sx={{ flexShrink: 0, whiteSpace: "nowrap", borderColor: "#cbd5e1", color: "#475569" }}
                                            >
                                                结束本局
                                            </Button>
                                        </Stack>
                                        {pendingProposal && (
                                            <Typography sx={{ fontSize: 12, color: "#b45309", textAlign: "center", fontWeight: 700 }}>
                                                当前有待确认提案，请先完成确认、驳回或撤销后再录下一把或结束本局。
                                            </Typography>
                                        )}
                                    </>
                                ) : (
                                    !me?.loggedIn && guestSeats.length > 0 && (
                                        <Paper elevation={0} sx={{ p: 1.5, borderRadius: 2.5, border: "1px dashed #cbd5e1", bgcolor: "#ffffff", display: "flex", flexDirection: { xs: "column", sm: "row" }, alignItems: { xs: "stretch", sm: "center" }, justifyContent: "space-between", gap: 1 }}>
                                            <Typography sx={{ fontSize: 13, color: "#475569" }}>
                                                当前为观战视角。若你是本桌游客但清了缓存，可申请认领原座位。
                                            </Typography>
                                            <Button size="small" variant="contained" startIcon={<VerifiedUserOutlinedIcon />} onClick={openClaimDialog} sx={{ flexShrink: 0 }}>
                                                认领我的座位
                                            </Button>
                                        </Paper>
                                    )
                                )}
                            </Stack>
                        )}

                        {/* 单局结束后：房主操作区（再来一局可换座 / 结束整场） */}
                        {isRoundEnded && me?.canManage && (
                            <Paper elevation={0} sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 3, border: "1.5px solid #f59e0b", bgcolor: "#fffdf5" }}>
                                <Typography sx={{ fontWeight: 900, fontSize: 15, color: "#102033", mb: 0.5 }}>
                                    第 {currentRound.roundNumber} 局已结束，接下来？
                                </Typography>
                                <Typography sx={{ fontSize: 12.5, color: "#64748b", mb: 1.5 }}>
                                    可以直接开始下一局（新局两队从 2 重打），也可以先换座换搭档；打完散场就点「结束整场」生成只读战绩。
                                </Typography>

                                {pendingProposal && (
                                    <Alert severity="warning" sx={{ mb: 1.25 }}>
                                        当前存在待确认提案，处理完成后才能开新局、换座或结束整场。
                                    </Alert>
                                )}

                                <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                                    <Button
                                        fullWidth
                                        variant="contained"
                                        startIcon={<ReplayIcon />}
                                        disabled={busy || Boolean(pendingProposal)}
                                        onClick={() => setShowNextRoundPanel(v => !v)}
                                        sx={{ bgcolor: "#b45309", "&:hover": { bgcolor: "#92400e" } }}
                                    >
                                        {showNextRoundPanel ? "收起换座与新局面板" : "再来一局（可换座换搭档）"}
                                    </Button>
                                    <Button
                                        fullWidth
                                        variant="outlined"
                                        color="error"
                                        startIcon={<StopCircleOutlinedIcon />}
                                        disabled={busy || Boolean(pendingProposal)}
                                        onClick={() => setFinishRoomOpen(true)}
                                    >
                                        结束整场
                                    </Button>
                                </Stack>

                                {showNextRoundPanel && !pendingProposal && (
                                    <Box sx={{ mt: 2 }}>
                                        <ScoreLobbyPanel
                                            compact
                                            snapshot={snapshot}
                                            inviteUrl={inviteUrl}
                                            busy={busy}
                                            onCopyInvite={handleCopyInvite}
                                            onResetInvite={onResetInvite}
                                            onJoinSeat={onJoinSeat}
                                            onSwapSeats={onSwapSeats}
                                            onKickSeat={onKickSeat}
                                            onAddOfflineSeat={onAddOfflineSeat}
                                            onRemoveOfflineSeat={onRemoveOfflineSeat}
                                            onStartRound={async () => {
                                                await onStartRound();
                                                setShowNextRoundPanel(false);
                                            }}
                                            onOpenClaimDialog={openClaimDialog}
                                        />
                                    </Box>
                                )}
                            </Paper>
                        )}

                        {/* 局中房主也可提前结束整场入口（放到底部次要操作或 Tab 外侧） */}
                        {!isRoundEnded && me?.canManage && (
                            <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                                <Button
                                    size="small"
                                    variant="text"
                                    color="error"
                                    startIcon={<StopCircleOutlinedIcon fontSize="small" />}
                                    disabled={busy || Boolean(pendingProposal)}
                                    onClick={() => setFinishRoomOpen(true)}
                                    sx={{ fontSize: 12 }}
                                >
                                    提前结束整场
                                </Button>
                            </Box>
                        )}

                        {/* 底部三标签页：本局记录 / 战绩与胜局 / 审计日志 */}
                        <Paper elevation={0} sx={{ borderRadius: 2.5, border: "1px solid #dfe7f0", overflow: "hidden", bgcolor: "#ffffff" }}>
                            <Tabs
                                value={activeTab}
                                onChange={(_, v) => setActiveTab(v)}
                                variant="fullWidth"
                                sx={{
                                    borderBottom: "1px solid #e2e8f0",
                                    "& .MuiTabs-indicator": { bgcolor: "#b45309" },
                                    "& .MuiTab-root.Mui-selected": { color: "#b45309" },
                                }}
                            >
                                <Tab label={`本局记录（${activeHandsCount}）`} sx={{ fontWeight: 800, fontSize: { xs: 12.5, sm: 13.5 }, textTransform: "none", minWidth: 0, px: 1 }} />
                                <Tab label={`战绩与胜局（${rounds.length}）`} sx={{ fontWeight: 800, fontSize: { xs: 12.5, sm: 13.5 }, textTransform: "none", minWidth: 0, px: 1 }} />
                                <Tab label={`审计日志（${auditLogs.length}）`} sx={{ fontWeight: 800, fontSize: { xs: 12.5, sm: 13.5 }, textTransform: "none", minWidth: 0, px: 1 }} />
                            </Tabs>

                            <Box sx={{ p: { xs: 1.5, sm: 2 } }}>
                                {activeTab === 0 && (
                                    <HandHistorySection
                                        currentRound={currentRound}
                                        failARule={room.failARule}
                                        auditLogs={auditLogs}
                                        canMutate={isSeated}
                                        hasPendingProposal={Boolean(pendingProposal)}
                                        busy={busy}
                                        onEditHand={openEditHandDrawer}
                                        onVoidHand={({ targetHandId, reason }) => onCreateProposal({
                                            type: "void_hand",
                                            targetHandId,
                                            reason,
                                        })}
                                    />
                                )}
                                {activeTab === 1 && (
                                    <Stack spacing={1.75}>
                                        <PlayerWinStatsCard playerStats={playerStats} />
                                        <RoundsHistoryList rounds={rounds} onFetchRoundDetail={onFetchRoundDetail} />
                                    </Stack>
                                )}
                                {activeTab === 2 && (
                                    <AuditLogList auditLogs={auditLogs} seats={roundSeats} />
                                )}
                            </Box>
                        </Paper>
                    </Stack>
                )}

                {/* 录一把 / 改某把 / 修改提案 统一弹窗 */}
                <RecordHandDrawer
                    open={recordDrawer.open}
                    mode={recordDrawer.mode}
                    targetHand={recordDrawer.targetHand}
                    initialRankings={recordDrawer.initialRankings}
                    initialReason={recordDrawer.initialReason}
                    currentRound={currentRound}
                    failARule={room.failARule}
                    submitting={busy}
                    serverError={drawerError}
                    onClose={() => setRecordDrawer(prev => ({ ...prev, open: false }))}
                    onSubmit={handleDrawerSubmit}
                />

                {/* 手动结束本局提案确认弹窗 */}
                <Dialog open={endRoundOpen} onClose={() => !busy && setEndRoundOpen(false)} fullWidth maxWidth="xs">
                    <DialogTitle sx={{ fontWeight: 900 }}>发起「手动结束本局」提案？</DialogTitle>
                    <DialogContent dividers>
                        <Stack spacing={1.25}>
                            <Typography sx={{ fontSize: 13, color: "#475569", lineHeight: 1.65 }}>
                                需经全桌确认后生效。手动结束本局不计过 A 胜方（不加胜局数），结束后可换座换搭档开新局。
                            </Typography>
                            <TextField
                                fullWidth
                                size="small"
                                label="原因（可选）"
                                placeholder="例如：中途换搭档重开"
                                value={endRoundReason}
                                onChange={e => setEndRoundReason(e.target.value)}
                                inputProps={{ maxLength: 200 }}
                            />
                        </Stack>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setEndRoundOpen(false)} disabled={busy}>取消</Button>
                        <Button
                            variant="contained"
                            color="warning"
                            disabled={busy}
                            onClick={async () => {
                                setEndRoundOpen(false);
                                await onCreateProposal({ type: "finish_round", reason: endRoundReason.trim() });
                                setToast("已发起手动结束本局提案，等待全桌确认");
                            }}
                        >
                            发起提案
                        </Button>
                    </DialogActions>
                </Dialog>

                {/* 房主结束整场确认弹窗 */}
                <Dialog open={finishRoomOpen} onClose={() => !busy && setFinishRoomOpen(false)} fullWidth maxWidth="xs">
                    <DialogTitle sx={{ fontWeight: 900 }}>确认结束整场记分？</DialogTitle>
                    <DialogContent>
                        <Typography sx={{ fontSize: 13.5, color: "#475569", lineHeight: 1.7 }}>
                            结束整场后不可再录入、修改或开新局；未结束的当前局将自动手动收尾，本桌邀请链接会立即切换为公开只读战绩页，方便大家留存复盘。
                        </Typography>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setFinishRoomOpen(false)} disabled={busy}>取消</Button>
                        <Button
                            variant="contained"
                            color="error"
                            disabled={busy}
                            onClick={async () => {
                                setFinishRoomOpen(false);
                                await onFinishRoom();
                            }}
                        >
                            确认结束整场
                        </Button>
                    </DialogActions>
                </Dialog>

                {/* 局中查看邀请二维码弹窗 */}
                <Dialog open={inviteDialogOpen} onClose={() => setInviteDialogOpen(false)} fullWidth maxWidth="xs">
                    <DialogTitle sx={{ fontWeight: 900 }}>邀请链接与二维码</DialogTitle>
                    <DialogContent>
                        <Stack spacing={1.5} alignItems="center" sx={{ pt: 0.5 }}>
                            <LocalQrCode value={inviteUrl} size={188} label="掼蛋记分桌邀请二维码" />
                            <Box sx={{ width: "100%", p: 1, borderRadius: 1.5, bgcolor: "#f8fafc", border: "1px solid #e2e8f0", fontSize: 12, fontFamily: "monospace", wordBreak: "break-all" }}>
                                {inviteUrl}
                            </Box>
                        </Stack>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setInviteDialogOpen(false)}>关闭</Button>
                        <Button variant="contained" startIcon={<ContentCopyIcon />} onClick={handleCopyInvite}>
                            复制链接
                        </Button>
                    </DialogActions>
                </Dialog>

                {/* 游客认领座位弹窗 */}
                <Dialog open={claimDialogOpen} onClose={() => !busy && setClaimDialogOpen(false)} fullWidth maxWidth="xs">
                    <DialogTitle sx={{ fontWeight: 900 }}>认领我的游客座位</DialogTitle>
                    <DialogContent dividers>
                        <Stack spacing={1.5}>
                            <Typography sx={{ fontSize: 13, color: "#475569", lineHeight: 1.65 }}>
                                选择你原来的游客座位并发起申请，房主批准后本设备将获得新令牌接管该座位，旧设备将自动失效。
                            </Typography>
                            <Stack spacing={0.85}>
                                {guestSeats.map(s => {
                                    const selected = claimSeatIndex === s.seatIndex;
                                    return (
                                        <Paper
                                            key={s.seatIndex}
                                            component="button"
                                            type="button"
                                            elevation={0}
                                            onClick={() => setClaimSeatIndex(s.seatIndex)}
                                            sx={{
                                                p: 1.25,
                                                borderRadius: 2,
                                                border: "1.5px solid",
                                                borderColor: selected ? "#177dff" : "#dfe7f0",
                                                bgcolor: selected ? "#eff6ff" : "#ffffff",
                                                textAlign: "left",
                                                cursor: "pointer",
                                                font: "inherit",
                                                display: "flex",
                                                alignItems: "center",
                                                justifyContent: "space-between",
                                            }}
                                        >
                                            <Typography sx={{ fontWeight: 800, fontSize: 14, color: "#102033" }}>
                                                {s.seatIndex + 1} 号位（{teamName(s.team)}）· {s.displayName}
                                            </Typography>
                                            {selected && <Chip size="small" label="已选" color="primary" />}
                                        </Paper>
                                    );
                                })}
                            </Stack>
                            <TextField
                                fullWidth
                                size="small"
                                label="给房主的说明（可选）"
                                placeholder="例如：刚清了浏览器缓存 / 换了手机"
                                value={claimNote}
                                onChange={e => setClaimNote(e.target.value)}
                                inputProps={{ maxLength: 100 }}
                            />
                        </Stack>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setClaimDialogOpen(false)} disabled={busy}>取消</Button>
                        <Button variant="contained" disabled={busy || claimSeatIndex === null} onClick={submitClaim}>
                            发送认领申请
                        </Button>
                    </DialogActions>
                </Dialog>

                <Snackbar
                    open={Boolean(toast)}
                    autoHideDuration={2600}
                    onClose={() => setToast("")}
                    message={toast}
                    anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
                />
            </Container>
        </Box>
    );
}
