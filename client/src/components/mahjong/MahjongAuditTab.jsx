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
    Paper,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import GavelOutlinedIcon from "@mui/icons-material/GavelOutlined";
import {
    AUDIT_ACTION_META,
    formatDateTime,
    formatDeltasInline,
    formatScore,
    formatShortTime,
} from "../../utils/mahjongScore";

const TONE_COLORS = {
    primary: { bg: "#ede9fe", color: "#5b21b6" },
    success: { bg: "#dcfce7", color: "#166534" },
    warning: { bg: "#fef3c7", color: "#92400e" },
    error: { bg: "#fee2e2", color: "#b42318" },
    info: { bg: "#e0f2fe", color: "#0369a1" },
    default: { bg: "#f1f5f9", color: "#475569" },
};

function summarizeAuditPayload(data, players) {
    if (!data || typeof data !== "object") return "";
    if (Array.isArray(data.deltas)) {
        const prefix = data.round_number ? `第 ${data.round_number} 把：` : "";
        return `${prefix}${formatDeltasInline(data.deltas, players)}`;
    }
    if (data.amount !== undefined && data.seat_index !== undefined) {
        const name = players.find((p) => p.seat_index === data.seat_index)?.name || `${data.seat_index + 1}号位`;
        return `${name} 补码 +${formatScore(data.amount)} 分`;
    }
    if (data.status) {
        return `状态：${data.status}`;
    }
    if (data.name) {
        return `名称：${data.name}`;
    }
    return "";
}

/**
 * 补码记录与不可变审计历史标签页（对齐 PLAN §3.1~3.4 / §4.1 / §8.2）：
 * - 上半区：补码记录与撤销补码入口（void_rebuy）
 * - 下半区：完整不可变审计时间线（涵盖 game_reopened、offline_seat_added、seat_claim_*、proposal_proxy_confirmed、round_edited/voided 改前改后对比）
 */
export default function MahjongAuditTab({
    rebuys = [],
    auditLogs = [],
    players = [],
    viewer,
    recordMode = "host_only",
    gameStatus = "active",
    hasPendingProposal = false,
    onVoidRebuy,
}) {
    const [voidTarget, setVoidTarget] = useState(null);
    const [voidReason, setVoidReason] = useState("");
    const [voiding, setVoiding] = useState(false);
    const [voidError, setVoidError] = useState("");

    const isActive = gameStatus === "active";
    const isMultiMode = recordMode === "multi_confirm";
    const canAct = isActive && Boolean(viewer?.can_act);
    const seatName = (idx) => players.find((p) => p.seat_index === idx)?.name || `${Number(idx) + 1}号位`;

    const reversedRebuys = [...rebuys].reverse();
    const sortedAudits = [...auditLogs].sort((a, b) => Number(b.id || 0) - Number(a.id || 0));

    const handleConfirmVoidRebuy = async () => {
        if (!voidTarget || !voidReason.trim() || voiding) return;
        setVoiding(true);
        setVoidError("");
        try {
            await onVoidRebuy({ rebuyId: voidTarget.id, reason: voidReason.trim() });
            setVoidTarget(null);
            setVoidReason("");
        } catch (err) {
            setVoidError(err?.response?.data?.error || err?.message || "撤销补码失败，请稍后重试。");
        } finally {
            setVoiding(false);
        }
    };

    return (
        <Stack spacing={2.25}>
            {/* 一、补码记录 */}
            <Box>
                <Typography sx={{ fontSize: 14, fontWeight: 900, color: "#102033", mb: 1 }}>
                    补码记录（{rebuys.filter((b) => b.status === "committed").length} 笔有效）
                </Typography>
                {reversedRebuys.length === 0 ? (
                    <Paper elevation={0} sx={{ p: 2.5, textAlign: "center", borderRadius: 2, border: "1px dashed #cbd5e1", bgcolor: "#ffffff" }}>
                        <Typography sx={{ fontSize: 13, color: "#94a3b8" }}>暂无补码记录</Typography>
                    </Paper>
                ) : (
                    <Stack spacing={0.9}>
                        {reversedRebuys.map((item) => {
                            const isVoided = item.status === "voided";
                            return (
                                <Paper
                                    key={item.id}
                                    elevation={0}
                                    sx={{
                                        p: 1.25,
                                        borderRadius: 2,
                                        border: "1px solid #dfe7f0",
                                        bgcolor: isVoided ? "#f8fafc" : "#ffffff",
                                        opacity: isVoided ? 0.78 : 1,
                                    }}
                                >
                                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                                        <Box sx={{ minWidth: 0 }}>
                                            <Stack direction="row" alignItems="center" spacing={0.6} flexWrap="wrap" useFlexGap>
                                                <Typography
                                                    sx={{
                                                        fontSize: 14,
                                                        fontWeight: 900,
                                                        color: isVoided ? "#64748b" : "#0f766e",
                                                        textDecoration: isVoided ? "line-through" : "none",
                                                    }}
                                                >
                                                    {item.seat_name || seatName(item.seat_index)} 补码 +{formatScore(item.amount)} 分
                                                </Typography>
                                                {isVoided && (
                                                    <Chip size="small" label="已撤销" sx={{ height: 19, fontSize: 10.5, fontWeight: 800, bgcolor: "#fee2e2", color: "#b42318" }} />
                                                )}
                                                {item.has_proxy_confirm && (
                                                    <Chip
                                                        size="small"
                                                        icon={<GavelOutlinedIcon sx={{ fontSize: "12px !important", color: "#92400e !important" }} />}
                                                        label="含房主代确认"
                                                        sx={{ height: 19, fontSize: 10.5, fontWeight: 800, bgcolor: "#fef3c7", color: "#92400e" }}
                                                    />
                                                )}
                                            </Stack>
                                            <Typography sx={{ mt: 0.3, fontSize: 12, color: "#64748b" }}>
                                                {formatShortTime(item.created_at)}
                                                {item.note ? ` · ${item.note}` : ""}
                                                {isVoided && item.void_reason ? ` · 撤销原因：${item.void_reason}` : ""}
                                            </Typography>
                                        </Box>

                                        {canAct && !isVoided && (
                                            <Button
                                                size="small"
                                                variant="outlined"
                                                color="error"
                                                startIcon={<DeleteOutlineOutlinedIcon sx={{ fontSize: 15 }} />}
                                                disabled={hasPendingProposal}
                                                onClick={() => {
                                                    setVoidReason("");
                                                    setVoidError("");
                                                    setVoidTarget(item);
                                                }}
                                                sx={{ flexShrink: 0, minHeight: 28, fontSize: 11.5 }}
                                            >
                                                {isMultiMode ? "申请撤销" : "撤销"}
                                            </Button>
                                        )}
                                    </Stack>
                                </Paper>
                            );
                        })}
                    </Stack>
                )}
            </Box>

            {/* 二、不可变审计时间线 */}
            <Box>
                <Typography sx={{ fontSize: 14, fontWeight: 900, color: "#102033", mb: 1 }}>
                    完整审计历史（{sortedAudits.length} 条）
                </Typography>
                {sortedAudits.length === 0 ? (
                    <Paper elevation={0} sx={{ p: 2.5, textAlign: "center", borderRadius: 2, border: "1px dashed #cbd5e1", bgcolor: "#ffffff" }}>
                        <Typography sx={{ fontSize: 13, color: "#94a3b8" }}>暂无审计日志</Typography>
                    </Paper>
                ) : (
                    <Stack spacing={0.85}>
                        {sortedAudits.map((log) => {
                            const meta = AUDIT_ACTION_META[log.action] || { label: log.action, tone: "default" };
                            const toneStyle = TONE_COLORS[meta.tone] || TONE_COLORS.default;
                            const beforeSummary = summarizeAuditPayload(log.before, players);
                            const afterSummary = summarizeAuditPayload(log.after, players);
                            const proxyList = Array.isArray(log.meta?.proxy_confirmations) ? log.meta.proxy_confirmations : [];
                            const targetSeatName = log.meta?.target_seat_index !== undefined
                                ? seatName(log.meta.target_seat_index)
                                : "";

                            return (
                                <Paper
                                    key={log.id}
                                    elevation={0}
                                    sx={{ p: 1.25, borderRadius: 2, border: "1px solid #dfe7f0", bgcolor: "#ffffff" }}
                                >
                                    <Stack spacing={0.55}>
                                        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={0.75} flexWrap="wrap" useFlexGap>
                                            <Stack direction="row" alignItems="center" spacing={0.6} flexWrap="wrap" useFlexGap>
                                                <Chip
                                                    size="small"
                                                    label={meta.label}
                                                    sx={{ height: 21, fontSize: 11, fontWeight: 900, bgcolor: toneStyle.bg, color: toneStyle.color }}
                                                />
                                                <Typography sx={{ fontSize: 12.5, fontWeight: 800, color: "#102033" }}>
                                                    {log.actor_name || (log.actor_seat !== null ? seatName(log.actor_seat) : "系统")}
                                                </Typography>
                                                {log.meta?.auto_committed && (
                                                    <Chip size="small" label="流局免确认" sx={{ height: 19, fontSize: 10, fontWeight: 800, bgcolor: "#e0f2fe", color: "#0369a1" }} />
                                                )}
                                                {log.action === "proposal_proxy_confirmed" && targetSeatName && (
                                                    <Chip size="small" label={`代 ${targetSeatName}`} sx={{ height: 19, fontSize: 10.5, fontWeight: 800, bgcolor: "#fef3c7", color: "#92400e" }} />
                                                )}
                                                {log.action === "proposal_proxy_confirmed" && log.meta?.target_was_offline !== undefined && (
                                                    <Typography sx={{ fontSize: 11, color: "#64748b" }}>
                                                        （当时{log.meta.target_was_offline ? "已离线" : "在线"}）
                                                    </Typography>
                                                )}
                                            </Stack>
                                            <Typography sx={{ fontSize: 11, color: "#64748b" }}>
                                                r{log.revision} · {formatDateTime(log.created_at)}
                                            </Typography>
                                        </Stack>

                                        {log.reason && (
                                            <Typography sx={{ fontSize: 12.5, color: "#33445a" }}>
                                                原因：{log.reason}
                                            </Typography>
                                        )}

                                        {(beforeSummary || afterSummary) && (
                                            <Box sx={{ p: 0.9, borderRadius: 1.5, bgcolor: "#f8fafc", border: "1px solid #edf2f7" }}>
                                                {beforeSummary && (
                                                    <Typography sx={{ fontSize: 12, color: "#64748b" }}>
                                                        改前：{beforeSummary}
                                                    </Typography>
                                                )}
                                                {afterSummary && (
                                                    <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#102033", mt: beforeSummary ? 0.25 : 0 }}>
                                                        {beforeSummary ? "改后：" : "明细："}{afterSummary}
                                                    </Typography>
                                                )}
                                            </Box>
                                        )}

                                        {proxyList.length > 0 && (
                                            <Typography sx={{ fontSize: 11.5, color: "#92400e" }}>
                                                包含房主代确认：{proxyList.map((p) => `${seatName(p.seat_index)}（${p.proxy_reason || "代确认"}）`).join("、")}
                                            </Typography>
                                        )}
                                    </Stack>
                                </Paper>
                            );
                        })}
                    </Stack>
                )}
            </Box>

            {/* 撤销补码弹窗 */}
            <Dialog open={Boolean(voidTarget)} onClose={() => !voiding && setVoidTarget(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>撤销补码记录</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.25} sx={{ pt: 0.5 }}>
                        <Typography sx={{ fontSize: 13, color: "#52657c" }}>
                            确定撤销 <strong>{voidTarget ? `${voidTarget.seat_name || seatName(voidTarget.seat_index)} 的 +${formatScore(voidTarget.amount)} 分补码` : ""}</strong> 吗？
                            {isMultiMode ? " 提交后需全桌确认生效。" : " 生效后累计投入与筹码将等额回退。"}
                        </Typography>
                        {voidError && <Alert severity="error">{voidError}</Alert>}
                        <TextField
                            autoFocus
                            size="small"
                            required
                            label="撤销原因（必填）"
                            placeholder="例如：重复补码 / 金额填错了"
                            value={voidReason}
                            onChange={(e) => setVoidReason(e.target.value)}
                            inputProps={{ maxLength: 100 }}
                            fullWidth
                        />
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setVoidTarget(null)} disabled={voiding}>取消</Button>
                    <Button
                        variant="contained"
                        color="error"
                        disabled={!voidReason.trim() || voiding}
                        onClick={handleConfirmVoidRebuy}
                    >
                        {voiding ? "提交中..." : isMultiMode ? "发起撤销补码提案" : "确认撤销"}
                    </Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
}
