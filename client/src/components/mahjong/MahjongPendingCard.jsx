import { useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Paper,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import CancelOutlinedIcon from "@mui/icons-material/CancelOutlined";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CloseIcon from "@mui/icons-material/Close";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import GavelOutlinedIcon from "@mui/icons-material/GavelOutlined";
import HourglassTopOutlinedIcon from "@mui/icons-material/HourglassTopOutlined";
import UndoOutlinedIcon from "@mui/icons-material/UndoOutlined";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import {
    PROPOSAL_TYPE_LABELS,
    describeMahjongEvent,
    formatDeltasInline,
    formatScore,
    formatShortTime,
    formatSignedScore,
} from "../../utils/mahjongScore";

const QUICK_PROXY_REASONS = ["手机没电", "断网掉线", "口头已同意"];

/**
 * 判断最近的驳回提示是否仍未过时（之后尚未产生更新的入账审计日志）。
 */
function isRejectionStillRelevant(lastRejected, auditLogs = []) {
    if (!lastRejected) return false;
    const rejectLog = auditLogs.find((a) => a.action === "proposal_rejected" && Number(a.target_id) === Number(lastRejected.id));
    if (!rejectLog) return true;
    return !auditLogs.some(
        (a) => Number(a.id) > Number(rejectLog.id) && ["round_committed", "round_edited", "round_voided", "rebuy_committed", "rebuy_voided"].includes(a.action)
    );
}

/**
 * B 模式（multi_confirm）统一待确认提案卡片 + 最近驳回提示横幅（对齐 server/mahjong-routes.js）：
 * - 覆盖全部 5 类提案：new_round / edit_round / void_round / rebuy / void_rebuy
 * - 确认 / 驳回 / 房主代确认均严格传 proposalId + proposalVersion（不传 expectedRevision）
 * - 原地修改提案（update_proposal）：发起人或房主可原地改提案内容令 version+1 并清空他人确认，旧版本确认自动 409 刷新
 * - 撤回提案（cancel_proposal）与驳回后带 parentProposalId 修改重提
 */
export default function MahjongPendingCard({
    proposal,
    lastRejectedProposal,
    auditLogs = [],
    players = [],
    viewer,
    seatCount = 4,
    onCommand,
    onEditPendingProposal,
    onResubmitRejected,
}) {
    const [busyKey, setBusyKey] = useState("");
    const [localError, setLocalError] = useState("");
    const [dismissedRejectedId, setDismissedRejectedId] = useState(null);

    // 驳回弹窗
    const [rejectOpen, setRejectOpen] = useState(false);
    const [rejectReason, setRejectReason] = useState("");

    // 房主代确认弹窗
    const [proxyTarget, setProxyTarget] = useState(null);
    const [proxyReason, setProxyReason] = useState("");

    // 撤回二次确认
    const [cancelOpen, setCancelOpen] = useState(false);

    // void_round / void_rebuy 原地修改原因弹窗
    const [editReasonOpen, setEditReasonOpen] = useState(false);
    const [editedReason, setEditedReason] = useState("");

    const playerName = (seatIdx) => players.find((p) => p.seat_index === seatIdx)?.name || `${Number(seatIdx) + 1}号位`;

    // 无 pending 提案时，若存在近期未过时的被驳回提案则展示驳回横幅 + 发起人/房主一键修改重提
    if (!proposal) {
        if (!lastRejectedProposal || dismissedRejectedId === lastRejectedProposal.id) return null;
        if (!isRejectionStillRelevant(lastRejectedProposal, auditLogs)) return null;

        const canResubmit = viewer?.can_act
            && (viewer.seat_index === lastRejectedProposal.proposer_seat || viewer.can_manage)
            && lastRejectedProposal.proposal_type === "new_round";

        return (
            <Paper
                elevation={0}
                sx={{
                    p: 1.5,
                    borderRadius: 2.5,
                    bgcolor: "#fef2f2",
                    border: "1px solid #fecaca",
                }}
            >
                <Stack spacing={0.8}>
                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                        <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#991b1b" }}>
                            上一笔{PROPOSAL_TYPE_LABELS[lastRejectedProposal.proposal_type] || "提案"}已被驳回
                        </Typography>
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                            <Typography sx={{ fontSize: 11.5, color: "#b91c1c" }}>
                                {formatShortTime(lastRejectedProposal.resolved_at || lastRejectedProposal.created_at)}
                            </Typography>
                            <IconButton size="small" onClick={() => setDismissedRejectedId(lastRejectedProposal.id)} aria-label="关闭驳回提示">
                                <CloseIcon sx={{ fontSize: 16, color: "#b91c1c" }} />
                            </IconButton>
                        </Stack>
                    </Stack>
                    <Typography sx={{ fontSize: 13, color: "#7f1d1d", lineHeight: 1.6 }}>
                        由 <strong>{lastRejectedProposal.rejected_by_name || playerName(lastRejectedProposal.rejected_by_seat)}</strong> 驳回，原因：
                        <strong>「{lastRejectedProposal.reject_reason || "未填"}」</strong>
                    </Typography>
                    {canResubmit && onResubmitRejected && (
                        <Button
                            size="small"
                            variant="contained"
                            color="error"
                            startIcon={<EditOutlinedIcon />}
                            onClick={() => onResubmitRejected(lastRejectedProposal)}
                            sx={{ alignSelf: "flex-start" }}
                        >
                            修改并重新提交
                        </Button>
                    )}
                </Stack>
            </Paper>
        );
    }

    const mySeat = viewer?.seat_index;
    const isSeated = mySeat !== null && mySeat !== undefined && viewer?.can_act;
    const isOwner = Boolean(viewer?.can_manage);
    const isProposer = isSeated && mySeat === proposal.proposer_seat;
    const canModifyOrCancel = isSeated && (isProposer || isOwner);

    const votesBySeat = new Map((proposal.votes || []).map((v) => [v.seat_index, v]));
    const myVote = isSeated ? votesBySeat.get(mySeat) : null;
    const alreadyConfirmedByMe = myVote?.decision === "confirmed";

    const runAction = async (key, fn) => {
        if (busyKey) return;
        setBusyKey(key);
        setLocalError("");
        try {
            await fn();
        } catch (err) {
            setLocalError(err?.response?.data?.error || err?.message || "操作失败，请稍后重试。");
        } finally {
            setBusyKey("");
        }
    };

    const handleConfirmSelf = () => {
        if (!isSeated || alreadyConfirmedByMe) return;
        runAction("confirm-self", () => onCommand("confirm_proposal", {
            proposalId: proposal.id,
            proposalVersion: proposal.version,
        }));
    };

    const handleRejectSubmit = async () => {
        const trimmed = rejectReason.trim();
        if (!trimmed) return;
        await runAction("reject", async () => {
            await onCommand("reject_proposal", {
                proposalId: proposal.id,
                proposalVersion: proposal.version,
                reason: trimmed,
            });
            setRejectOpen(false);
            setRejectReason("");
        });
    };

    const handleProxySubmit = async () => {
        if (!proxyTarget || !proxyReason.trim()) return;
        const targetIdx = proxyTarget.seat_index;
        const reason = proxyReason.trim();
        await runAction(`proxy-${targetIdx}`, async () => {
            await onCommand("proxy_confirm_proposal", {
                proposalId: proposal.id,
                proposalVersion: proposal.version,
                targetSeatIndex: targetIdx,
                reason,
            });
            setProxyTarget(null);
            setProxyReason("");
        });
    };

    const handleCancelSubmit = async () => {
        await runAction("cancel", async () => {
            await onCommand("cancel_proposal", { proposalId: proposal.id });
            setCancelOpen(false);
        });
    };

    const handleEditClick = () => {
        if (proposal.proposal_type === "void_round" || proposal.proposal_type === "void_rebuy") {
            setEditedReason(proposal.reason || "");
            setEditReasonOpen(true);
            return;
        }
        onEditPendingProposal?.(proposal);
    };

    const handleUpdateVoidReason = async () => {
        if (!editedReason.trim()) return;
        await runAction("update-void-reason", async () => {
            await onCommand("update_proposal", {
                proposalId: proposal.id,
                reason: editedReason.trim(),
            });
            setEditReasonOpen(false);
        });
    };

    const typeLabel = PROPOSAL_TYPE_LABELS[proposal.proposal_type] || proposal.proposal_type;
    const payload = proposal.payload || {};
    const events = Array.isArray(payload.events) ? payload.events : [];
    const deltas = Array.isArray(payload.deltas) ? payload.deltas : null;

    return (
        <>
            <Paper
                elevation={0}
                sx={{
                    p: 1.65,
                    borderRadius: 2.5,
                    border: "2px solid #7c3aed",
                    bgcolor: "#ffffff",
                    boxShadow: "0 10px 26px rgba(124, 58, 237, 0.12)",
                }}
            >
                <Stack spacing={1.25}>
                    {/* 顶部标签与进度 */}
                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={0.75} flexWrap="wrap" useFlexGap>
                        <Stack direction="row" alignItems="center" spacing={0.65} flexWrap="wrap" useFlexGap>
                            <Chip size="small" label={`待确认 · ${typeLabel}`} sx={{ bgcolor: "#7c3aed", color: "#fff", fontWeight: 900 }} />
                            <Chip size="small" label={`v${proposal.version}`} sx={{ bgcolor: "#ede9fe", color: "#5b21b6", fontWeight: 900 }} />
                            {proposal.parent_proposal_id && (
                                <Chip size="small" label="重提" sx={{ height: 21, fontSize: 10.5, fontWeight: 800, bgcolor: "#e0f2fe", color: "#0369a1" }} />
                            )}
                        </Stack>
                        <Chip
                            size="small"
                            icon={<HourglassTopOutlinedIcon sx={{ fontSize: "14px !important" }} />}
                            label={`已确认 ${proposal.confirmed_count}/${proposal.required_count || seatCount}`}
                            sx={{ bgcolor: "#fffbeb", color: "#b45309", fontWeight: 900 }}
                        />
                    </Stack>

                    <Typography sx={{ fontSize: 12.5, color: "#52657c" }}>
                        由 <strong>{proposal.proposer_name || playerName(proposal.proposer_seat)}</strong> 发起
                        {proposal.created_at ? ` · ${formatShortTime(proposal.created_at)}` : ""}
                        {proposal.reason ? ` · 原因：${proposal.reason}` : ""}
                    </Typography>

                    {localError && <Alert severity="error" onClose={() => setLocalError("")}>{localError}</Alert>}

                    {/* 提案内容明细（按 5 种类型精确呈现） */}
                    {proposal.proposal_type === "new_round" && (
                        <Stack spacing={0.85}>
                            {events.length > 0 && (
                                <Box sx={{ p: 1.1, borderRadius: 2, bgcolor: "#faf5ff", border: "1px solid #e9d5ff" }}>
                                    <Stack spacing={0.45}>
                                        {events.map((ev, idx) => (
                                            <Typography key={idx} sx={{ fontSize: 13, fontWeight: 800, color: "#102033" }}>
                                                {events.length > 1 ? `${idx + 1}. ` : ""}{describeMahjongEvent(ev, players)}
                                            </Typography>
                                        ))}
                                    </Stack>
                                    {payload.note && (
                                        <Typography sx={{ mt: 0.4, fontSize: 12, color: "#64748b" }}>
                                            备注：{payload.note}
                                        </Typography>
                                    )}
                                </Box>
                            )}
                            {deltas && (
                                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.7 }}>
                                    {players.map((p) => {
                                        const d = deltas[p.seat_index] ?? 0;
                                        return (
                                            <Box
                                                key={p.seat_index}
                                                sx={{ px: 1, py: 0.65, borderRadius: 1.5, bgcolor: "#f8fafc", border: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" }}
                                            >
                                                <Typography noWrap sx={{ fontSize: 12.5, fontWeight: 800 }}>{p.name}</Typography>
                                                <Typography sx={{ fontSize: 14, fontWeight: 900, fontVariantNumeric: "tabular-nums", color: d > 0 ? "#197444" : d < 0 ? "#c13f31" : "#64748b", flexShrink: 0 }}>
                                                    {formatSignedScore(d)} 分
                                                </Typography>
                                            </Box>
                                        );
                                    })}
                                </Box>
                            )}
                        </Stack>
                    )}

                    {proposal.proposal_type === "edit_round" && (
                        <Stack spacing={0.85}>
                            <Box sx={{ p: 1.1, borderRadius: 2, bgcolor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                                <Typography sx={{ fontSize: 11.5, fontWeight: 800, color: "#64748b" }}>
                                    改前（第 {proposal.before?.round_number || ""} 把）
                                </Typography>
                                <Typography sx={{ mt: 0.3, fontSize: 13, fontWeight: 700, color: "#33445a" }}>
                                    {proposal.before?.deltas ? formatDeltasInline(proposal.before.deltas, players) : "原把记录"}
                                </Typography>
                            </Box>
                            <Box sx={{ p: 1.1, borderRadius: 2, bgcolor: "#fffbeb", border: "1px solid #fde68a" }}>
                                <Typography sx={{ fontSize: 11.5, fontWeight: 800, color: "#b45309" }}>
                                    改后新分值
                                </Typography>
                                {events.map((ev, idx) => (
                                    <Typography key={idx} sx={{ mt: 0.25, fontSize: 12.5, color: "#475569" }}>
                                        {describeMahjongEvent(ev, players)}
                                    </Typography>
                                ))}
                                {deltas && (
                                    <Typography sx={{ mt: 0.35, fontSize: 13, fontWeight: 900, color: "#102033" }}>
                                        {formatDeltasInline(deltas, players)}
                                    </Typography>
                                )}
                            </Box>
                        </Stack>
                    )}

                    {proposal.proposal_type === "void_round" && (
                        <Box sx={{ p: 1.15, borderRadius: 2, bgcolor: "#fef2f2", border: "1px solid #fecaca" }}>
                            <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#b42318" }}>
                                拟撤销第 {proposal.before?.round_number || ""} 把（生效后筹码回退）
                            </Typography>
                            <Typography sx={{ mt: 0.35, fontSize: 13, fontWeight: 800, color: "#102033" }}>
                                {proposal.before?.deltas ? formatDeltasInline(proposal.before.deltas, players) : "目标把记录"}
                            </Typography>
                        </Box>
                    )}

                    {proposal.proposal_type === "rebuy" && (
                        <Box sx={{ p: 1.15, borderRadius: 2, bgcolor: "#e7f8f5", border: "1px solid #99f6e4" }}>
                            <Typography sx={{ fontSize: 14, fontWeight: 900, color: "#0f766e" }}>
                                {payload.seat_name || playerName(proposal.target_seat_index ?? payload.seat_index)} 补码 +{formatScore(payload.amount || 0)} 分
                            </Typography>
                            <Typography sx={{ mt: 0.3, fontSize: 12, color: "#115e59" }}>
                                生效后累计投入与当前筹码同步增加，净胜负不变。{payload.note ? `备注：${payload.note}` : ""}
                            </Typography>
                        </Box>
                    )}

                    {proposal.proposal_type === "void_rebuy" && (
                        <Box sx={{ p: 1.15, borderRadius: 2, bgcolor: "#fef2f2", border: "1px solid #fecaca" }}>
                            <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#b42318" }}>
                                拟撤销 {playerName(proposal.before?.seat_index ?? proposal.target_seat_index)} 的 +{formatScore(proposal.before?.amount || 0)} 分补码
                            </Typography>
                            <Typography sx={{ mt: 0.3, fontSize: 12, color: "#7f1d1d" }}>
                                生效后该笔累计投入与当前筹码等额回退。
                            </Typography>
                        </Box>
                    )}

                    {/* 全桌确认进度清单 */}
                    <Box>
                        <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#64748b", mb: 0.6 }}>
                            全桌各座位确认状态
                        </Typography>
                        <Stack spacing={0.6}>
                            {players.map((p) => {
                                const vote = votesBySeat.get(p.seat_index);
                                const confirmed = vote?.decision === "confirmed";
                                const isProxy = Boolean(vote?.is_proxy);
                                const canProxy = isOwner && !confirmed && p.seat_index !== mySeat;
                                return (
                                    <Stack
                                        key={p.seat_index}
                                        direction="row"
                                        alignItems="center"
                                        justifyContent="space-between"
                                        spacing={0.75}
                                        sx={{
                                            px: 1,
                                            py: 0.65,
                                            borderRadius: 1.75,
                                            bgcolor: confirmed ? "#f0fdf4" : "#f8fafc",
                                            border: `1px solid ${confirmed ? "#bbf7d0" : "#e2e8f0"}`,
                                        }}
                                    >
                                        <Stack direction="row" alignItems="center" spacing={0.55} sx={{ minWidth: 0 }} flexWrap="wrap" useFlexGap>
                                            {!p.is_offline_seat && p.online !== null && (
                                                <Box
                                                    component="span"
                                                    sx={{ width: 7, height: 7, borderRadius: "50%", flexShrink: 0, bgcolor: p.online ? "#16a34a" : "#cbd5e1" }}
                                                />
                                            )}
                                            <Typography noWrap sx={{ fontSize: 13, fontWeight: 800, color: "#102033" }}>
                                                {p.name}
                                            </Typography>
                                            {p.is_offline_seat && (
                                                <Chip size="small" label="线下席位" sx={{ height: 18, fontSize: 10, fontWeight: 700, bgcolor: "#e2e8f0", color: "#475569" }} />
                                            )}
                                            {confirmed && isProxy && (
                                                <Chip
                                                    size="small"
                                                    icon={<GavelOutlinedIcon sx={{ fontSize: "12px !important", color: "#92400e !important" }} />}
                                                    label={`房主代确认${vote.proxy_reason ? `·${vote.proxy_reason}` : ""}`}
                                                    sx={{ height: 19, fontSize: 10.5, fontWeight: 900, bgcolor: "#fef3c7", color: "#92400e" }}
                                                />
                                            )}
                                        </Stack>

                                        {confirmed ? (
                                            <Chip
                                                size="small"
                                                icon={<CheckCircleIcon sx={{ fontSize: "14px !important", color: "#16a34a !important" }} />}
                                                label="已确认"
                                                sx={{ height: 22, fontSize: 11, fontWeight: 800, bgcolor: "#dcfce7", color: "#166534", flexShrink: 0 }}
                                            />
                                        ) : canProxy ? (
                                            <Button
                                                size="small"
                                                variant="outlined"
                                                color="warning"
                                                disabled={Boolean(busyKey)}
                                                onClick={() => {
                                                    setProxyTarget(p);
                                                    setProxyReason(p.is_offline_seat ? "线下席位" : "");
                                                }}
                                                sx={{ minHeight: 26, py: 0, px: 1, fontSize: 11.5, flexShrink: 0 }}
                                            >
                                                房主代确认
                                            </Button>
                                        ) : (
                                            <Chip
                                                size="small"
                                                label="待确认"
                                                sx={{ height: 22, fontSize: 11, fontWeight: 800, bgcolor: "#fef3c7", color: "#b45309", flexShrink: 0 }}
                                            />
                                        )}
                                    </Stack>
                                );
                            })}
                        </Stack>
                    </Box>

                    {/* 底部操作按钮 */}
                    {isSeated && (
                        <Stack spacing={0.85}>
                            <Stack direction="row" spacing={1}>
                                <Button
                                    variant="contained"
                                    color="success"
                                    startIcon={<CheckCircleIcon />}
                                    disabled={alreadyConfirmedByMe || Boolean(busyKey)}
                                    onClick={handleConfirmSelf}
                                    sx={{ flex: 1.3 }}
                                >
                                    {busyKey === "confirm-self" ? "确认中..." : alreadyConfirmedByMe ? "我已确认 ✓" : "确认入账"}
                                </Button>
                                {!isProposer && (
                                    <Button
                                        variant="outlined"
                                        color="error"
                                        startIcon={<CancelOutlinedIcon />}
                                        disabled={Boolean(busyKey)}
                                        onClick={() => {
                                            setRejectReason("");
                                            setRejectOpen(true);
                                        }}
                                        sx={{ flex: 1 }}
                                    >
                                        驳回
                                    </Button>
                                )}
                            </Stack>

                            {canModifyOrCancel && (
                                <Stack direction="row" spacing={1}>
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        startIcon={<EditOutlinedIcon />}
                                        disabled={Boolean(busyKey)}
                                        onClick={handleEditClick}
                                        sx={{ flex: 1, borderColor: "#c4b5fd", color: "#5b21b6" }}
                                    >
                                        修改提案
                                    </Button>
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        color="inherit"
                                        startIcon={<UndoOutlinedIcon />}
                                        disabled={Boolean(busyKey)}
                                        onClick={() => setCancelOpen(true)}
                                        sx={{ flex: 1, borderColor: "#cbd5e1", color: "#475569" }}
                                    >
                                        撤回提案
                                    </Button>
                                </Stack>
                            )}
                        </Stack>
                    )}

                    <Typography sx={{ fontSize: 11.5, color: "#64748b" }}>
                        有待确认提案时，无法发起新提案或结束结算；原地修改提案后版本号 +1 并需他人重新确认。
                    </Typography>
                </Stack>
            </Paper>

            {/* 驳回原因弹窗（必填非空原因） */}
            <Dialog open={rejectOpen} onClose={() => !busyKey && setRejectOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>驳回此提案</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.25} sx={{ pt: 0.5 }}>
                        <Typography sx={{ fontSize: 13, color: "#52657c" }}>
                            驳回后原账本与筹码保持不变，发起人可根据你的原因修改并重新提交。
                        </Typography>
                        <TextField
                            autoFocus
                            multiline
                            minRows={2}
                            label="驳回原因（必填）"
                            placeholder="例如：算错了，是 20 分不是 10 分"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            inputProps={{ maxLength: 100 }}
                            error={rejectReason.length > 0 && !rejectReason.trim()}
                            helperText={!rejectReason.trim() ? "驳回原因不能为空（1～100 字）" : ""}
                            fullWidth
                        />
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setRejectOpen(false)} disabled={Boolean(busyKey)}>取消</Button>
                    <Button
                        variant="contained"
                        color="error"
                        disabled={!rejectReason.trim() || Boolean(busyKey)}
                        onClick={handleRejectSubmit}
                    >
                        {busyKey === "reject" ? "提交中..." : "确认驳回"}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 房主代确认弹窗（必填原因，在线二次警示） */}
            <Dialog open={Boolean(proxyTarget)} onClose={() => !busyKey && setProxyTarget(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>
                    房主代确认（{proxyTarget?.name}）
                </DialogTitle>
                <DialogContent>
                    <Stack spacing={1.35} sx={{ pt: 0.5 }}>
                        {proxyTarget?.online && !proxyTarget?.is_offline_seat && (
                            <Alert severity="warning" icon={<WarningAmberRoundedIcon />} sx={{ fontSize: 12.5 }}>
                                <strong>{proxyTarget.name}</strong> 近 30 秒内曾活跃在线。代确认会全程写入审计并向全桌展示，请确认对方知情同意后再代确认。
                            </Alert>
                        )}
                        <Typography sx={{ fontSize: 13, color: "#52657c" }}>
                            请填写代确认原因（1～60 字，全桌在流水和审计记录中均可见）：
                        </Typography>
                        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                            {QUICK_PROXY_REASONS.map((preset) => (
                                <Chip
                                    key={preset}
                                    size="small"
                                    label={preset}
                                    onClick={() => setProxyReason(preset)}
                                    sx={{ cursor: "pointer", bgcolor: "#fef3c7", color: "#92400e", fontWeight: 800 }}
                                />
                            ))}
                        </Stack>
                        <TextField
                            autoFocus
                            size="small"
                            label="代确认原因（必填）"
                            placeholder="例如：手机没电掉线 / 口头已同意"
                            value={proxyReason}
                            onChange={(e) => setProxyReason(e.target.value)}
                            inputProps={{ maxLength: 60 }}
                            error={proxyReason.length > 0 && !proxyReason.trim()}
                            fullWidth
                        />
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setProxyTarget(null)} disabled={Boolean(busyKey)}>取消</Button>
                    <Button
                        variant="contained"
                        color="warning"
                        disabled={!proxyReason.trim() || Boolean(busyKey)}
                        onClick={handleProxySubmit}
                    >
                        {busyKey.startsWith("proxy-") ? "提交中..." : "确认代签"}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 撤回提案确认 */}
            <Dialog open={cancelOpen} onClose={() => !busyKey && setCancelOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>撤回待确认提案</DialogTitle>
                <DialogContent>
                    <Typography sx={{ fontSize: 13.5, color: "#33445a" }}>
                        确定撤回当前待确认提案吗？撤回后该笔不会入账并记入审计日志，全桌可立即继续记分。
                    </Typography>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setCancelOpen(false)} disabled={Boolean(busyKey)}>取消</Button>
                    <Button variant="contained" color="warning" onClick={handleCancelSubmit} disabled={Boolean(busyKey)}>
                        {busyKey === "cancel" ? "撤回中..." : "确认撤回"}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 原地修改撤销提案的原因弹窗 */}
            <Dialog open={editReasonOpen} onClose={() => !busyKey && setEditReasonOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>修改提案原因（版本号 +1）</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.25} sx={{ pt: 0.5 }}>
                        <Typography sx={{ fontSize: 13, color: "#52657c" }}>
                            修改后提案版本号将升至 v{proposal.version + 1}，除发起人与线下席位外需重新确认。
                        </Typography>
                        <TextField
                            autoFocus
                            size="small"
                            required
                            label="撤销原因（必填）"
                            value={editedReason}
                            onChange={(e) => setEditedReason(e.target.value)}
                            inputProps={{ maxLength: 100 }}
                            fullWidth
                        />
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setEditReasonOpen(false)} disabled={Boolean(busyKey)}>取消</Button>
                    <Button
                        variant="contained"
                        disabled={!editedReason.trim() || Boolean(busyKey)}
                        onClick={handleUpdateVoidReason}
                        sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                    >
                        {busyKey === "update-void-reason" ? "提交中..." : "保存并重提"}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
}
