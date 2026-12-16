import { useEffect, useRef, useState } from "react";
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
    Stack,
    Tab,
    Tabs,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import FlagOutlinedIcon from "@mui/icons-material/FlagOutlined";
import HowToRegOutlinedIcon from "@mui/icons-material/HowToRegOutlined";
import QrCode2OutlinedIcon from "@mui/icons-material/QrCode2Outlined";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import MahjongAuditTab from "./MahjongAuditTab";
import { MahjongClaimBanner, MahjongClaimDialog } from "./MahjongClaimBanner";
import MahjongLedgerTab from "./MahjongLedgerTab";
import MahjongLobby from "./MahjongLobby";
import MahjongPendingCard from "./MahjongPendingCard";
import MahjongPlayerCard from "./MahjongPlayerCard";
import MahjongRebuyDialog from "./MahjongRebuyDialog";
import MahjongRecordDialog from "./MahjongRecordDialog";
import MahjongSettlementView from "./MahjongSettlementView";
import MahjongShareDialog from "./MahjongShareDialog";
import { formatScore } from "../../utils/mahjongScore";

const STATUS_META = {
    waiting: { label: "等待入座", color: "#b45309", bg: "#fef3c7" },
    active: { label: "进行中", color: "#166534", bg: "#dcfce7" },
    settled: { label: "已结算", color: "#475569", bg: "#f1f5f9" },
};

/**
 * 麻将通用零和记分台主工作区（登录端 MahjongGame 与公开端 MahjongPublic 共用）：
 * - 完整承载 A 模式（host_only）与 B 模式（multi_confirm）
 * - 三态视图：waiting（大厅入座） / active（记分主台） / settled（终局结算 + 房主可重开）
 * - 严格按 390×664 iPhone 竖屏优先设计，底部粘性操作栏，只读链接不渲染任何写操作按钮
 */
export default function MahjongTable({
    snapshot,
    readonlyToken = "",
    inviteToken = "",
    notice = "",
    onClearNotice,
    tokenRevokedNotice = "",
    onClearTokenRevoked,
    onBack,
    onCommand,
    onJoinSeat,
    onRequestClaim,
    onRotateLink,
}) {
    const scrollContainerRef = useRef(null);
    const [activeTab, setActiveTab] = useState("ledger"); // "ledger" | "audit" | "preview"
    const [settledTab, setSettledTab] = useState("settlement"); // "settlement" | "ledger" | "audit"

    // 弹窗状态
    const [recordDialog, setRecordDialog] = useState({ open: false, mode: "submit_round", round: null, rejected: null, pendingProposal: null });
    const [rebuyDialog, setRebuyDialog] = useState({ open: false, seatIndex: null, mode: "create", pendingProposal: null });
    const [shareDialog, setShareDialog] = useState({ open: false, initialTab: null });
    const [claimDialogOpen, setClaimDialogOpen] = useState(false);
    const [settleOpen, setSettleOpen] = useState(false);
    const [settling, setSettling] = useState(false);
    const [settleError, setSettleError] = useState("");
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [editName, setEditName] = useState("");
    const [savingSettings, setSavingSettings] = useState(false);
    const [settingsError, setSettingsError] = useState("");
    const [actionError, setActionError] = useState("");

    const {
        game,
        viewer,
        logged_in: loggedIn,
        players = [],
        conservation,
        pending_proposal: pendingProposal,
        last_rejected_proposal: lastRejectedProposal,
        pending_claims: pendingClaims = [],
        my_claim: myClaim = null,
        rounds = [],
        rebuys = [],
        audit_logs: auditLogs = [],
    } = snapshot;

    const isMultiMode = game.record_mode === "multi_confirm";
    const isReadonly = viewer.kind === "readonly";
    const isOwner = Boolean(viewer.can_manage);
    const canAct = Boolean(viewer.can_act) && !isReadonly;
    const hasPending = Boolean(pendingProposal);
    const statusMeta = STATUS_META[game.status] || STATUS_META.active;

    // B 模式游客丢令牌认领资格：非只读、未登录、未入座、且存在后端标记 claimable 的游客座位
    const claimableGuestPlayers = players.filter((p) => p.claimable);
    const showGuestClaimCard = isMultiMode
        && !isReadonly
        && game.status === "active"
        && viewer.seat_index === null
        && !loggedIn
        && claimableGuestPlayers.length > 0
        && Boolean(onRequestClaim);

    const handleRecordSubmit = async (payload) => {
        if (recordDialog.mode === "update_proposal_round" && recordDialog.pendingProposal) {
            await onCommand("update_proposal", {
                proposalId: recordDialog.pendingProposal.id,
                events: payload.events,
                expectedDeltas: payload.expectedDeltas,
                note: payload.note,
            });
        } else if (recordDialog.mode === "update_proposal_edit_round" && recordDialog.pendingProposal) {
            await onCommand("update_proposal", {
                proposalId: recordDialog.pendingProposal.id,
                events: payload.events,
                expectedDeltas: payload.expectedDeltas,
                note: payload.note,
                reason: payload.reason,
            });
        } else if (recordDialog.mode === "edit_round" && recordDialog.round) {
            await onCommand("edit_round", {
                roundId: recordDialog.round.id,
                events: payload.events,
                note: payload.note,
                reason: payload.reason,
            });
        } else {
            await onCommand("submit_round", {
                events: payload.events,
                expectedDeltas: payload.expectedDeltas,
                note: payload.note,
                ...(payload.parentProposalId ? { parentProposalId: payload.parentProposalId } : {}),
            });
        }
    };

    const handleRebuySubmit = async ({ seatIndex, amount, note }) => {
        if (rebuyDialog.mode === "update_proposal" && rebuyDialog.pendingProposal) {
            await onCommand("update_proposal", {
                proposalId: rebuyDialog.pendingProposal.id,
                seatIndex,
                amount,
                note,
            });
            return;
        }
        await onCommand("rebuy", { seatIndex, amount, note });
    };

    const handleEditPendingProposal = (prop) => {
        if (!prop) return;
        if (prop.proposal_type === "new_round") {
            setRecordDialog({ open: true, mode: "update_proposal_round", round: null, rejected: null, pendingProposal: prop });
        } else if (prop.proposal_type === "edit_round") {
            setRecordDialog({ open: true, mode: "update_proposal_edit_round", round: null, rejected: null, pendingProposal: prop });
        } else if (prop.proposal_type === "rebuy") {
            setRebuyDialog({
                open: true,
                seatIndex: prop.target_seat_index ?? prop.payload?.seat_index ?? null,
                mode: "update_proposal",
                pendingProposal: prop,
            });
        }
    };

    const handleVoidRound = async ({ roundId, reason }) => {
        await onCommand("void_round", { roundId, reason });
    };

    const handleVoidRebuy = async ({ rebuyId, reason }) => {
        await onCommand("void_rebuy", { rebuyId, reason });
    };

    const handleApproveClaim = async (claimId) => {
        await onCommand("approve_seat_claim", { claimId });
    };

    const handleRejectClaim = async (claimId, reason) => {
        await onCommand("reject_seat_claim", { claimId, reason });
    };

    const handleSettle = async () => {
        if (settling) return;
        setSettling(true);
        setSettleError("");
        try {
            await onCommand("settle_game", {});
            setSettleOpen(false);
            setSettledTab("settlement");
        } catch (err) {
            setSettleError(err?.response?.data?.error || err?.message || "结束结算失败，请稍后重试。");
        } finally {
            setSettling(false);
        }
    };

    const handleReopenGame = async (reason) => {
        await onCommand("reopen_game", reason ? { reason } : {});
    };

    const handleSaveSettings = async () => {
        const trimmed = editName.trim();
        if (!trimmed || savingSettings) return;
        setSavingSettings(true);
        setSettingsError("");
        try {
            await onCommand("update_settings", { name: trimmed });
            setSettingsOpen(false);
        } catch (err) {
            setSettingsError(err?.response?.data?.error || err?.message || "保存牌局名称失败。");
        } finally {
            setSavingSettings(false);
        }
    };

    const openShare = (tab = null) => setShareDialog({ open: true, initialTab: tab });
    const showBottomDock = game.status === "active" && canAct;

    // 切换状态（大厅 -> 进行中 -> 结算）或出现新的待确认提案时自动滚回顶部，避免停留在旧滚动位置
    const pendingProposalId = pendingProposal?.id ?? null;
    useEffect(() => {
        if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTop = 0;
        }
    }, [game.status, pendingProposalId]);

    return (
        <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", bgcolor: "#f6f8fb" }}>
            {/* 主滚动区 */}
            <Box
                ref={scrollContainerRef}
                data-mahjong-scroll="1"
                sx={{ flex: 1, minHeight: 0, overflowY: "auto", pb: showBottomDock ? 2 : 4 }}
            >
                <Container maxWidth="md" sx={{ px: { xs: 1.5, sm: 2.5 }, pt: { xs: 1.5, sm: 2.5 } }}>
                    {/* 顶部栏 */}
                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 1.5 }}>
                        <Stack direction="row" alignItems="center" spacing={0.75} sx={{ minWidth: 0 }}>
                            {onBack && (
                                <Tooltip title="返回麻将列表">
                                    <IconButton size="small" onClick={onBack} aria-label="返回麻将列表" sx={{ color: "#33445a" }}>
                                        <ArrowBackIcon />
                                    </IconButton>
                                </Tooltip>
                            )}
                            <Box sx={{ minWidth: 0 }}>
                                <Stack direction="row" alignItems="center" spacing={0.6} flexWrap="wrap" useFlexGap>
                                    <Typography noWrap component="h1" sx={{ fontSize: { xs: 18, sm: 21 }, fontWeight: 900, color: "#102033", maxWidth: { xs: 185, sm: 360 } }}>
                                        {game.name}
                                    </Typography>
                                    <Chip
                                        size="small"
                                        label={statusMeta.label}
                                        sx={{ height: 21, fontSize: 11, fontWeight: 900, bgcolor: statusMeta.bg, color: statusMeta.color }}
                                    />
                                </Stack>
                                <Stack direction="row" alignItems="center" spacing={0.75} sx={{ mt: 0.25 }} flexWrap="wrap" useFlexGap>
                                    <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#6d28d9" }}>
                                        {isMultiMode ? "多人核对" : "单机记分"}
                                    </Typography>
                                    <Typography sx={{ fontSize: 12, color: "#64748b" }}>
                                        · {game.seat_count} 人 · 带入 {formatScore(game.initial_buy_in)} 分
                                    </Typography>
                                </Stack>
                            </Box>
                        </Stack>

                        <Stack direction="row" alignItems="center" spacing={0.5} sx={{ flexShrink: 0 }}>
                            {!isReadonly && (
                                <Tooltip title="分享链接与二维码">
                                    <IconButton size="small" onClick={() => openShare()} aria-label="分享链接与二维码" sx={{ color: "#6d28d9", bgcolor: "#f5f3ff" }}>
                                        <QrCode2OutlinedIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            )}
                            {isOwner && game.status !== "settled" && (
                                <Tooltip title="修改牌局名称">
                                    <IconButton
                                        size="small"
                                        aria-label="牌局设置"
                                        onClick={() => {
                                            setEditName(game.name);
                                            setSettingsError("");
                                            setSettingsOpen(true);
                                        }}
                                        sx={{ color: "#475569", bgcolor: "#ffffff", border: "1px solid #e2e8f0" }}
                                    >
                                        <SettingsOutlinedIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </Stack>
                    </Stack>

                    {/* 只读看账看板提示 */}
                    {isReadonly && (
                        <Alert severity="info" icon={<VisibilityOutlinedIcon />} sx={{ mb: 1.5, borderRadius: 2, py: 0.4, fontSize: 12.5 }}>
                            当前为<strong>只读看账看板</strong>，实时同步全桌筹码、逐把流水与平账方案，不能修改数据。
                        </Alert>
                    )}

                    {/* 冲突/操作提示 */}
                    {notice && (
                        <Alert severity="warning" sx={{ mb: 1.5, borderRadius: 2 }} onClose={onClearNotice}>
                            {notice}
                        </Alert>
                    )}
                    {actionError && (
                        <Alert severity="error" sx={{ mb: 1.5, borderRadius: 2 }} onClose={() => setActionError("")}>
                            {actionError}
                        </Alert>
                    )}

                    {/* 旧设备令牌失效提示 */}
                    {tokenRevokedNotice && (
                        <Alert
                            severity="warning"
                            sx={{ mb: 1.5, borderRadius: 2 }}
                            onClose={onClearTokenRevoked}
                            action={showGuestClaimCard ? (
                                <Button size="small" color="inherit" onClick={() => setClaimDialogOpen(true)}>
                                    重新认领
                                </Button>
                            ) : null}
                        >
                            {tokenRevokedNotice}
                        </Alert>
                    )}

                    {/* === 状态 1：B 模式大厅（waiting） === */}
                    {game.status === "waiting" && (
                        <MahjongLobby
                            snapshot={snapshot}
                            inviteToken={inviteToken}
                            onOpenShareDialog={openShare}
                            onJoinSeat={onJoinSeat}
                            onCommand={onCommand}
                            onOpenClaimDialog={onRequestClaim ? () => setClaimDialogOpen(true) : null}
                            onApproveClaim={handleApproveClaim}
                            onRejectClaim={handleRejectClaim}
                        />
                    )}

                    {/* === 状态 2：进行中记分主台（active） === */}
                    {game.status === "active" && (
                        <Stack spacing={1.75}>
                            {/* 游客丢失令牌认领卡片 / 等待审批提示 */}
                            {myClaim?.status === "pending" && viewer.seat_index === null && (
                                <Alert severity="info" sx={{ borderRadius: 2 }}>
                                    你已提交「认领 {myClaim.seat_index + 1} 号位（{myClaim.seat_name || ""}）」申请，等待房主批准（批准后自动入座）…
                                </Alert>
                            )}
                            {myClaim?.status === "rejected" && viewer.seat_index === null && (
                                <Alert severity="warning" sx={{ borderRadius: 2 }}>
                                    你的认领申请已被房主拒绝{myClaim.reject_reason ? `（原因：${myClaim.reject_reason}）` : ""}，核实后可重新申请。
                                </Alert>
                            )}
                            {showGuestClaimCard && myClaim?.status !== "pending" && (
                                <Paper elevation={0} sx={{ p: 1.4, borderRadius: 2.5, border: "1.5px solid #c4b5fd", bgcolor: "#faf5ff" }}>
                                    <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "center" }} justifyContent="space-between" spacing={1}>
                                        <Box>
                                            <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#5b21b6" }}>
                                                当前为观战视角 · 换手机或清缓存丢了座位？
                                            </Typography>
                                            <Typography sx={{ fontSize: 12, color: "#52657c", mt: 0.25 }}>
                                                点右侧按钮选择你原来的游客座位向房主发起认领，批准后自动恢复操作权限。
                                            </Typography>
                                        </Box>
                                        <Button
                                            size="small"
                                            variant="contained"
                                            startIcon={<HowToRegOutlinedIcon />}
                                            onClick={() => setClaimDialogOpen(true)}
                                            sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" }, flexShrink: 0 }}
                                        >
                                            认领我的座位
                                        </Button>
                                    </Stack>
                                </Paper>
                            )}

                            {/* 房主端待审批认领横幅 */}
                            {isOwner && isMultiMode && (
                                <MahjongClaimBanner
                                    seatClaims={pendingClaims}
                                    players={players}
                                    onApprove={handleApproveClaim}
                                    onReject={handleRejectClaim}
                                />
                            )}

                            {/* B 模式待确认提案卡片（含原地修改与驳回横幅） */}
                            {isMultiMode && (
                                <MahjongPendingCard
                                    proposal={pendingProposal}
                                    lastRejectedProposal={lastRejectedProposal}
                                    auditLogs={auditLogs}
                                    players={players}
                                    viewer={viewer}
                                    seatCount={game.seat_count}
                                    onCommand={onCommand}
                                    onEditPendingProposal={handleEditPendingProposal}
                                    onResubmitRejected={(rejected) => {
                                        setRecordDialog({
                                            open: true,
                                            mode: "submit_round",
                                            round: null,
                                            rejected,
                                            pendingProposal: null,
                                        });
                                    }}
                                />
                            )}

                            {/* 零和守恒条 */}
                            <Paper
                                elevation={0}
                                sx={{
                                    px: 1.35,
                                    py: 0.85,
                                    borderRadius: 2,
                                    bgcolor: conservation.balanced ? "#f0fdf4" : "#fef2f2",
                                    border: `1px solid ${conservation.balanced ? "#bbf7d0" : "#fecaca"}`,
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 1,
                                    flexWrap: "wrap",
                                }}
                            >
                                <Stack direction="row" alignItems="center" spacing={0.6}>
                                    <CheckCircleOutlineIcon sx={{ fontSize: 16, color: conservation.balanced ? "#16a34a" : "#dc2626" }} />
                                    <Typography sx={{ fontSize: 12, fontWeight: 800, color: conservation.balanced ? "#166534" : "#991b1b" }}>
                                        总筹码 {formatScore(conservation.total_chips)} = 总投入 {formatScore(conservation.total_buy_in)} · 净胜负和 {formatScore(conservation.net_sum)}
                                    </Typography>
                                </Stack>
                                <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: "#64748b" }}>
                                    已记 {rounds.filter((r) => r.status === "committed").length} 把
                                </Typography>
                            </Paper>

                            {/* 3 / 4 位玩家筹码卡网格 */}
                            <Box
                                sx={{
                                    display: "grid",
                                    gridTemplateColumns: {
                                        xs: "repeat(2, minmax(0, 1fr))",
                                        sm: players.length === 3 ? "repeat(3, minmax(0, 1fr))" : "repeat(2, minmax(0, 1fr))",
                                    },
                                    gap: 1.1,
                                }}
                            >
                                {players.map((player) => {
                                    const canRebuyThisSeat = canAct && (isOwner || player.seat_index === viewer.seat_index);
                                    return (
                                        <MahjongPlayerCard
                                            key={player.seat_index}
                                            player={player}
                                            showOnlineDot={isMultiMode}
                                            canQuickRebuy={canRebuyThisSeat}
                                            hasPendingProposal={hasPending}
                                            onQuickRebuy={(seatIdx) => setRebuyDialog({ open: true, seatIndex: seatIdx, mode: "create", pendingProposal: null })}
                                        />
                                    );
                                })}
                            </Box>

                            {/* 内容 Tabs：逐把流水 / 补码与审计 / 实时平账预演 */}
                            <Paper elevation={0} sx={{ borderRadius: 2.5, border: "1px solid #dfe7f0", bgcolor: "#ffffff", overflow: "hidden" }}>
                                <Tabs
                                    value={activeTab}
                                    onChange={(_, val) => setActiveTab(val)}
                                    variant="fullWidth"
                                    sx={{
                                        borderBottom: "1px solid #e2e8f0",
                                        "& .MuiTabs-indicator": { bgcolor: "#7c3aed" },
                                        "& .MuiTab-root": { fontWeight: 800, fontSize: 13, minHeight: 44, px: 1 },
                                        "& .Mui-selected": { color: "#7c3aed !important" },
                                    }}
                                >
                                    <Tab value="ledger" label={`逐把流水 (${rounds.length})`} />
                                    <Tab value="audit" label={`补码与审计 (${auditLogs.length})`} />
                                    <Tab value="preview" label="平账预演" />
                                </Tabs>
                                <Box sx={{ p: { xs: 1.35, sm: 2 } }}>
                                    {activeTab === "ledger" && (
                                        <MahjongLedgerTab
                                            rounds={rounds}
                                            players={players}
                                            viewer={viewer}
                                            recordMode={game.record_mode}
                                            gameStatus={game.status}
                                            hasPendingProposal={hasPending}
                                            onEditRound={(round) => setRecordDialog({ open: true, mode: "edit_round", round, rejected: null, pendingProposal: null })}
                                            onVoidRound={handleVoidRound}
                                        />
                                    )}
                                    {activeTab === "audit" && (
                                        <MahjongAuditTab
                                            rebuys={rebuys}
                                            auditLogs={auditLogs}
                                            players={players}
                                            viewer={viewer}
                                            recordMode={game.record_mode}
                                            gameStatus={game.status}
                                            hasPendingProposal={hasPending}
                                            onVoidRebuy={handleVoidRebuy}
                                        />
                                    )}
                                    {activeTab === "preview" && (
                                        <MahjongSettlementView snapshot={snapshot} isPreview />
                                    )}
                                </Box>
                            </Paper>
                        </Stack>
                    )}

                    {/* === 状态 3：终局结算页（settled） === */}
                    {game.status === "settled" && (
                        <Stack spacing={1.75}>
                            <Paper elevation={0} sx={{ borderRadius: 2.5, border: "1px solid #dfe7f0", bgcolor: "#ffffff", overflow: "hidden" }}>
                                <Tabs
                                    value={settledTab}
                                    onChange={(_, val) => setSettledTab(val)}
                                    variant="fullWidth"
                                    sx={{
                                        borderBottom: "1px solid #e2e8f0",
                                        "& .MuiTabs-indicator": { bgcolor: "#7c3aed" },
                                        "& .MuiTab-root": { fontWeight: 800, fontSize: 13, minHeight: 44 },
                                        "& .Mui-selected": { color: "#7c3aed !important" },
                                    }}
                                >
                                    <Tab value="settlement" label="终局平账" />
                                    <Tab value="ledger" label={`逐把流水 (${rounds.length})`} />
                                    <Tab value="audit" label={`审计历史 (${auditLogs.length})`} />
                                </Tabs>
                                <Box sx={{ p: { xs: 1.35, sm: 2 } }}>
                                    {settledTab === "settlement" && (
                                        <MahjongSettlementView
                                            snapshot={snapshot}
                                            isPreview={false}
                                            onReopenGame={isOwner && !isReadonly ? handleReopenGame : null}
                                        />
                                    )}
                                    {settledTab === "ledger" && (
                                        <MahjongLedgerTab
                                            rounds={rounds}
                                            players={players}
                                            viewer={viewer}
                                            recordMode={game.record_mode}
                                            gameStatus={game.status}
                                            hasPendingProposal={false}
                                        />
                                    )}
                                    {settledTab === "audit" && (
                                        <MahjongAuditTab
                                            rebuys={rebuys}
                                            auditLogs={auditLogs}
                                            players={players}
                                            viewer={viewer}
                                            recordMode={game.record_mode}
                                            gameStatus={game.status}
                                            hasPendingProposal={false}
                                        />
                                    )}
                                </Box>
                            </Paper>
                        </Stack>
                    )}
                </Container>
            </Box>

            {/* 底部粘性主操作栏（仅 active 且有操作权限时显示，只读看板不渲染） */}
            {showBottomDock && (
                <Paper
                    elevation={0}
                    sx={{
                        flexShrink: 0,
                        borderTop: "1px solid #dfe7f0",
                        bgcolor: "rgba(255,255,255,0.97)",
                        backdropFilter: "blur(12px)",
                        px: 1.5,
                        py: 1.15,
                        pb: "calc(10px + env(safe-area-inset-bottom, 0px))",
                    }}
                >
                    <Container maxWidth="md" disableGutters>
                        <Stack direction="row" spacing={1} alignItems="center">
                            <Button
                                variant="contained"
                                startIcon={<AddCircleOutlineIcon />}
                                disabled={hasPending}
                                onClick={() => setRecordDialog({ open: true, mode: "submit_round", round: null, rejected: null, pendingProposal: null })}
                                sx={{
                                    flex: 1.5,
                                    py: 1.05,
                                    fontSize: 14.5,
                                    bgcolor: "#7c3aed",
                                    "&:hover": { bgcolor: "#6d28d9" },
                                }}
                            >
                                记一把
                            </Button>
                            <Button
                                variant="outlined"
                                startIcon={<SavingsOutlinedIcon />}
                                disabled={hasPending}
                                onClick={() => setRebuyDialog({ open: true, seatIndex: null, mode: "create", pendingProposal: null })}
                                sx={{
                                    flex: 1,
                                    py: 1.05,
                                    fontSize: 13.5,
                                    borderColor: "#c4b5fd",
                                    color: "#5b21b6",
                                }}
                            >
                                补码
                            </Button>
                            {isOwner && (
                                <Button
                                    variant="outlined"
                                    color="inherit"
                                    startIcon={<FlagOutlinedIcon />}
                                    disabled={hasPending}
                                    onClick={() => {
                                        setSettleError("");
                                        setSettleOpen(true);
                                    }}
                                    sx={{
                                        py: 1.05,
                                        px: 1.35,
                                        fontSize: 13,
                                        borderColor: "#cbd5e1",
                                        color: "#33445a",
                                        flexShrink: 0,
                                    }}
                                >
                                    结算
                                </Button>
                            )}
                        </Stack>
                        {hasPending && (
                            <Typography sx={{ mt: 0.55, fontSize: 11.5, color: "#b45309", textAlign: "center", fontWeight: 700 }}>
                                当前有一笔待确认提案，请先在上方确认、驳回或撤回后再继续记分或结算
                            </Typography>
                        )}
                    </Container>
                </Paper>
            )}

            {/* 记一把 / 修改把 / 修改提案 / 修改重提弹窗 */}
            <MahjongRecordDialog
                open={recordDialog.open}
                onClose={() => setRecordDialog({ open: false, mode: "submit_round", round: null, rejected: null, pendingProposal: null })}
                players={players}
                seatCount={game.seat_count}
                recordMode={game.record_mode}
                mode={recordDialog.mode}
                initialEvents={
                    recordDialog.pendingProposal
                        ? recordDialog.pendingProposal.payload?.events
                        : recordDialog.mode === "edit_round"
                            ? recordDialog.round?.events
                            : recordDialog.rejected?.payload?.events
                }
                initialNote={
                    recordDialog.pendingProposal
                        ? recordDialog.pendingProposal.payload?.note
                        : recordDialog.mode === "edit_round"
                            ? recordDialog.round?.note
                            : recordDialog.rejected?.payload?.note
                }
                initialReason={recordDialog.pendingProposal?.reason || ""}
                editRoundNumber={recordDialog.round?.round_number}
                parentProposalId={recordDialog.rejected?.id || null}
                proposalVersion={recordDialog.pendingProposal?.version || null}
                onSubmit={handleRecordSubmit}
            />

            {/* 补码 / 修改待确认补码弹窗 */}
            <MahjongRebuyDialog
                open={rebuyDialog.open}
                onClose={() => setRebuyDialog({ open: false, seatIndex: null, mode: "create", pendingProposal: null })}
                players={players}
                viewer={viewer}
                initialBuyIn={game.initial_buy_in}
                recordMode={game.record_mode}
                defaultSeatIndex={rebuyDialog.seatIndex}
                mode={rebuyDialog.mode}
                initialAmount={rebuyDialog.pendingProposal?.payload?.amount ?? null}
                initialNote={rebuyDialog.pendingProposal?.payload?.note ?? ""}
                proposalVersion={rebuyDialog.pendingProposal?.version ?? null}
                onSubmit={handleRebuySubmit}
            />

            {/* 双链接分享与本地二维码弹窗 */}
            <MahjongShareDialog
                open={shareDialog.open}
                onClose={() => setShareDialog({ open: false, initialTab: null })}
                recordMode={game.record_mode}
                status={game.status}
                readonlyToken={readonlyToken}
                inviteToken={inviteToken}
                canManage={isOwner && !isReadonly}
                onRotateLink={onRotateLink}
                initialTab={shareDialog.initialTab}
            />

            {/* 游客认领座位弹窗 */}
            {onRequestClaim && (
                <MahjongClaimDialog
                    open={claimDialogOpen}
                    onClose={() => setClaimDialogOpen(false)}
                    guestPlayers={claimableGuestPlayers}
                    onSubmit={onRequestClaim}
                />
            )}

            {/* 结束并结算二次确认 */}
            <Dialog open={settleOpen} onClose={() => !settling && setSettleOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>结束牌局并生成结算单？</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.25} sx={{ pt: 0.5 }}>
                        <Typography sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.65 }}>
                            结算后将生成纯分数最少转账方案并锁定当前流水。如果之后发现漏记或还想再打几把，房主仍可在结算页点击「重新打开牌局」。
                        </Typography>
                        {settleError && <Alert severity="error">{settleError}</Alert>}
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setSettleOpen(false)} disabled={settling}>取消</Button>
                    <Button
                        variant="contained"
                        disabled={settling || hasPending}
                        onClick={handleSettle}
                        sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                    >
                        {settling ? "结算中..." : "确认结束并结算"}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 牌局名称修改弹窗（仅名称，无底分/番数/封顶） */}
            <Dialog open={settingsOpen} onClose={() => !savingSettings && setSettingsOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900, display: "flex", alignItems: "center", gap: 0.75 }}>
                    <EditOutlinedIcon fontSize="small" />
                    牌局设置
                </DialogTitle>
                <DialogContent>
                    <Stack spacing={1.5} sx={{ pt: 0.75 }}>
                        {settingsError && <Alert severity="error">{settingsError}</Alert>}
                        <TextField
                            autoFocus
                            label="牌局名称"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            inputProps={{ maxLength: 50 }}
                            fullWidth
                        />
                        <Typography sx={{ fontSize: 12, color: "#64748b" }}>
                            人数（{game.seat_count} 人）与统一初始带入额（{formatScore(game.initial_buy_in)} 分）建桌后不可更改，保证全桌账目守恒。
                        </Typography>
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setSettingsOpen(false)} disabled={savingSettings}>取消</Button>
                    <Button
                        variant="contained"
                        disabled={!editName.trim() || savingSettings}
                        onClick={handleSaveSettings}
                        sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                    >
                        {savingSettings ? "保存中..." : "保存"}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
