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
import CancelOutlinedIcon from "@mui/icons-material/CancelOutlined";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import HowToRegOutlinedIcon from "@mui/icons-material/HowToRegOutlined";
import { formatShortTime } from "../../utils/mahjongScore";

const QUICK_REJECT_REASONS = ["未确认是本人", "选错座位了", "原设备仍在使用"];

/**
 * 房主端待审批座位认领横幅（对齐 PLAN §3.3 & AC-33）：
 * - 批准调用 approve_seat_claim { claimId }（覆盖 participant_token_hash，旧令牌立即失效）
 * - 拒绝调用 reject_seat_claim { claimId, reason }（须填非空原因）
 */
export function MahjongClaimBanner({ seatClaims = [], players = [], onApprove, onReject }) {
    const [busyId, setBusyId] = useState(null);
    const [actionError, setActionError] = useState("");
    const [approveTarget, setApproveTarget] = useState(null);
    const [rejectTarget, setRejectTarget] = useState(null);
    const [rejectReason, setRejectReason] = useState("");

    const pendingClaims = seatClaims.filter((item) => item.status === "pending");
    if (pendingClaims.length === 0) return null;

    const seatLabel = (claim) => {
        const player = players.find((p) => p.seat_index === claim.seat_index);
        return `${claim.seat_index + 1} 号位 · ${claim.seat_name || player?.name || "游客"}`;
    };

    const handleApprove = async () => {
        if (!approveTarget || busyId) return;
        setBusyId(approveTarget.id);
        setActionError("");
        try {
            await onApprove(approveTarget.id);
            setApproveTarget(null);
        } catch (err) {
            setActionError(err?.message || "批准认领失败，请稍后重试。");
        } finally {
            setBusyId(null);
        }
    };

    const handleReject = async () => {
        if (!rejectTarget || !rejectReason.trim() || busyId) return;
        setBusyId(rejectTarget.id);
        setActionError("");
        try {
            await onReject(rejectTarget.id, rejectReason.trim());
            setRejectTarget(null);
            setRejectReason("");
        } catch (err) {
            setActionError(err?.message || "拒绝认领失败，请稍后重试。");
        } finally {
            setBusyId(null);
        }
    };

    return (
        <>
            <Paper
                elevation={0}
                sx={{
                    p: 1.5,
                    borderRadius: 2.5,
                    bgcolor: "#fffbeb",
                    border: "1.5px solid #f59e0b",
                }}
            >
                <Stack spacing={1.1}>
                    <Stack direction="row" alignItems="center" spacing={0.75}>
                        <HowToRegOutlinedIcon sx={{ color: "#b45309", fontSize: 20 }} />
                        <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#92400e" }}>
                            待审批座位认领请求（{pendingClaims.length}）
                        </Typography>
                    </Stack>
                    {actionError && <Alert severity="error" onClose={() => setActionError("")}>{actionError}</Alert>}
                    {pendingClaims.map((claim) => (
                        <Box
                            key={claim.id}
                            sx={{ p: 1.25, borderRadius: 2, bgcolor: "#ffffff", border: "1px solid #fde68a" }}
                        >
                            <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#102033" }}>
                                申请认领：{seatLabel(claim)}
                            </Typography>
                            <Typography sx={{ fontSize: 12, color: "#64748b", mt: 0.25 }}>
                                {claim.note ? `备注：${claim.note}` : "游客凭证丢失，申请换发新令牌接管原座位"}
                                {claim.created_at ? ` · ${formatShortTime(claim.created_at)}` : ""}
                            </Typography>
                            <Stack direction="row" spacing={1} sx={{ mt: 1.1 }}>
                                <Button
                                    size="small"
                                    variant="contained"
                                    color="success"
                                    startIcon={<CheckCircleOutlineIcon />}
                                    disabled={busyId === claim.id}
                                    onClick={() => setApproveTarget(claim)}
                                    sx={{ flex: 1 }}
                                >
                                    批准认领
                                </Button>
                                <Button
                                    size="small"
                                    variant="outlined"
                                    color="error"
                                    startIcon={<CancelOutlinedIcon />}
                                    disabled={busyId === claim.id}
                                    onClick={() => {
                                        setRejectReason("");
                                        setRejectTarget(claim);
                                    }}
                                    sx={{ flex: 1 }}
                                >
                                    拒绝
                                </Button>
                            </Stack>
                        </Box>
                    ))}
                </Stack>
            </Paper>

            {/* 批准二次确认 */}
            <Dialog open={Boolean(approveTarget)} onClose={() => !busyId && setApproveTarget(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>确认批准认领座位？</DialogTitle>
                <DialogContent>
                    <Typography sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                        批准后，申请人将接管 <strong>{approveTarget ? seatLabel(approveTarget) : ""}</strong>，该座位旧设备的游客令牌将立即失效。请当面核实是本人操作后再批准。
                    </Typography>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setApproveTarget(null)} disabled={Boolean(busyId)}>取消</Button>
                    <Button variant="contained" color="success" onClick={handleApprove} disabled={Boolean(busyId)}>
                        {busyId ? "处理中..." : "确认批准"}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 拒绝需填原因 */}
            <Dialog open={Boolean(rejectTarget)} onClose={() => !busyId && setRejectTarget(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>拒绝座位认领</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.25} sx={{ pt: 0.5 }}>
                        <Typography sx={{ fontSize: 13, color: "#52657c" }}>
                            拒绝后原座位令牌不受影响。请填写拒绝原因（记入审计历史）：
                        </Typography>
                        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                            {QUICK_REJECT_REASONS.map((preset) => (
                                <Chip
                                    key={preset}
                                    size="small"
                                    label={preset}
                                    onClick={() => setRejectReason(preset)}
                                    sx={{ cursor: "pointer", bgcolor: "#f1f5f9", fontWeight: 700 }}
                                />
                            ))}
                        </Stack>
                        <TextField
                            autoFocus
                            size="small"
                            label="拒绝原因（必填）"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            inputProps={{ maxLength: 60 }}
                            fullWidth
                        />
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setRejectTarget(null)} disabled={Boolean(busyId)}>取消</Button>
                    <Button
                        variant="contained"
                        color="error"
                        disabled={!rejectReason.trim() || Boolean(busyId)}
                        onClick={handleReject}
                    >
                        {busyId ? "处理中..." : "确认拒绝"}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
}

/**
 * 游客端「认领我的座位」弹窗（对齐 PLAN §3.3）：
 * 仅展示可认领的游客座位（is_guest && !is_owner && !is_offline_seat）。
 */
export function MahjongClaimDialog({ open, onClose, guestPlayers = [], onSubmit }) {
    const [selectedSeatIndex, setSelectedSeatIndex] = useState(null);
    const [note, setNote] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");

    const activeSeatIndex = selectedSeatIndex !== null
        ? selectedSeatIndex
        : (guestPlayers[0]?.seat_index ?? null);

    const handleSubmit = async () => {
        if (activeSeatIndex === null || submitting) return;
        setSubmitting(true);
        setError("");
        try {
            await onSubmit({ seatIndex: activeSeatIndex, note: note.trim() });
            setNote("");
            onClose?.();
        } catch (err) {
            setError(err?.message || "发起认领申请失败，请稍后重试。");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Dialog open={open} onClose={() => !submitting && onClose?.()} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: 2.5 } }}>
            <DialogTitle sx={{ fontWeight: 900 }}>认领我的座位</DialogTitle>
            <DialogContent>
                <Stack spacing={1.5} sx={{ pt: 0.5 }}>
                    <Typography sx={{ fontSize: 13, color: "#52657c", lineHeight: 1.65 }}>
                        如果换了手机或清除了浏览器缓存导致游客身份丢失，选择你原来的游客座位向房主发起认领。房主批准后，本设备自动接管座位，旧设备令牌立即失效。
                    </Typography>
                    {error && <Alert severity="error">{error}</Alert>}

                    {guestPlayers.length === 0 ? (
                        <Alert severity="info">
                            当前没有可认领的游客座位。已登录账号的玩家请直接登录原账号，线下席位由房主代操作。
                        </Alert>
                    ) : (
                        <>
                            <Stack spacing={0.75}>
                                {guestPlayers.map((player) => {
                                    const selected = player.seat_index === activeSeatIndex;
                                    return (
                                        <Paper
                                            key={player.seat_index}
                                            component="button"
                                            type="button"
                                            elevation={0}
                                            onClick={() => setSelectedSeatIndex(player.seat_index)}
                                            sx={{
                                                p: 1.25,
                                                textAlign: "left",
                                                cursor: "pointer",
                                                borderRadius: 2,
                                                border: selected ? "2px solid #7c3aed" : "1px solid #dfe7f0",
                                                bgcolor: selected ? "#f5f3ff" : "#ffffff",
                                                display: "flex",
                                                alignItems: "center",
                                                justifyContent: "space-between",
                                                width: "100%",
                                                font: "inherit",
                                            }}
                                        >
                                            <Box>
                                                <Typography sx={{ fontWeight: 900, fontSize: 14.5, color: "#102033" }}>
                                                    {player.name}
                                                </Typography>
                                                <Typography sx={{ fontSize: 12, color: "#64748b" }}>
                                                    {player.seat_index + 1} 号位 · 游客座位
                                                </Typography>
                                            </Box>
                                            {selected && (
                                                <Chip size="small" label="已选" sx={{ bgcolor: "#7c3aed", color: "#fff", fontWeight: 800 }} />
                                            )}
                                        </Paper>
                                    );
                                })}
                            </Stack>

                            <TextField
                                size="small"
                                label="给房主的说明（可选）"
                                placeholder="例如：换手机了 / 刚才清了缓存"
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                                inputProps={{ maxLength: 40 }}
                                fullWidth
                            />
                        </>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 2.5, pb: 2 }}>
                <Button onClick={onClose} disabled={submitting}>取消</Button>
                <Button
                    variant="contained"
                    disabled={submitting || guestPlayers.length === 0 || activeSeatIndex === null}
                    onClick={handleSubmit}
                    sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                >
                    {submitting ? "提交中..." : "发起认领申请"}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
