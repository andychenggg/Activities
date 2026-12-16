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
    Divider,
    Paper,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import CancelOutlinedIcon from "@mui/icons-material/CancelOutlined";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import GavelOutlinedIcon from "@mui/icons-material/GavelOutlined";
import HourglassEmptyIcon from "@mui/icons-material/HourglassEmpty";
import VerifiedOutlinedIcon from "@mui/icons-material/VerifiedOutlined";
import {
    ACE_FAIL_RESET_THRESHOLD,
    FAIL_A_RULES,
    RANK_TITLES,
    levelLabel,
    normalizeAceRule,
    previewMutationReplay,
    resolveTributeHint,
    seatDisplayName,
    teamName,
} from "../../utils/guandanScoreRules";

const PROPOSAL_TYPE_META = {
    record_hand: { label: "录一把", color: "primary" },
    edit_hand: { label: "修改已入账把次", color: "warning" },
    void_hand: { label: "作废已入账把次", color: "error" },
    finish_round: { label: "手动结束本局", color: "secondary" },
};

export default function PendingProposalCard({
    proposal,
    seats = [],
    currentRound,
    me,
    failARule,
    busy,
    onConfirm,
    onProxyConfirm,
    onReject,
    onCancel,
    onRevise,
}) {
    const [rejectOpen, setRejectOpen] = useState(false);
    const [rejectReason, setRejectReason] = useState("");
    const [rejectValidation, setRejectValidation] = useState("");

    if (!proposal) return null;

    const rule = normalizeAceRule(failARule);
    const typeMeta = PROPOSAL_TYPE_META[proposal.type] || { label: proposal.type, color: "default" };
    const confirmBySeat = new Map((proposal.confirmations || []).map(c => [c.seatIndex, c]));
    const mySeat = me?.seatIndex;
    const isSeated = mySeat !== null && mySeat !== undefined;
    const myConfirmed = isSeated && confirmBySeat.has(mySeat);
    const canCancel = Boolean(me?.canManage || (isSeated && proposal.proposedBySeat === mySeat));
    const canRevise = canCancel && (proposal.type === "record_hand" || proposal.type === "edit_hand");
    const targetHand = proposal.targetHandId && currentRound?.hands
        ? currentRound.hands.find(h => String(h.id) === String(proposal.targetHandId))
        : null;
    const roundSeats = currentRound?.seats?.length ? currentRound.seats : seats;
    const preview = proposal.preview;
    const pendingSeats = (proposal.requiredSeats || [0, 1, 2, 3]).filter(idx => !confirmBySeat.has(idx));
    const proposalTributeHint = (() => {
        if (!preview || preview.after?.roundStatus === "finished") return null;
        if (proposal.type === "record_hand" && Array.isArray(proposal.payload?.rankings)) {
            return resolveTributeHint({
                rankings: proposal.payload.rankings,
                seats: roundSeats,
                serverHint: preview.nextTributeHint,
            });
        }
        if ((proposal.type === "edit_hand" || proposal.type === "void_hand") && Array.isArray(currentRound?.hands)) {
            const sim = previewMutationReplay(
                currentRound.hands,
                {
                    type: proposal.type,
                    targetHandId: proposal.targetHandId,
                    rankings: proposal.payload?.rankings,
                },
                rule,
                roundSeats,
            );
            if (sim.valid && sim.after?.finalState?.lastTributeHint?.text) {
                return sim.after.finalState.lastTributeHint;
            }
        }
        return resolveTributeHint({ serverHint: preview.nextTributeHint });
    })();

    const handleSubmitReject = () => {
        const text = rejectReason.trim();
        if (!text) {
            setRejectValidation("驳回必须填写原因，便于大家核对");
            return;
        }
        setRejectOpen(false);
        setRejectReason("");
        setRejectValidation("");
        onReject({ proposalId: proposal.id, version: proposal.version, reason: text });
    };

    return (
        <Paper
            elevation={0}
            data-testid="pending-proposal-card"
            sx={{
                p: { xs: 1.5, sm: 2 },
                borderRadius: 3,
                border: "2px solid #f59e0b",
                bgcolor: "#fffdf5",
                boxShadow: "0 8px 22px rgba(245, 158, 11, 0.14)",
            }}
        >
            <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={0.75} sx={{ mb: 1.25 }}>
                <Stack direction="row" alignItems="center" spacing={0.75} flexWrap="wrap" useFlexGap>
                    <Chip size="small" label="待全桌确认" color="warning" sx={{ fontWeight: 900 }} />
                    <Chip size="small" label={typeMeta.label} color={typeMeta.color} variant="outlined" sx={{ fontWeight: 800 }} />
                    <Chip size="small" label={`v${proposal.version}`} sx={{ height: 22, fontSize: 11, fontWeight: 800, bgcolor: "#f1f5f9" }} />
                </Stack>
                <Typography sx={{ fontSize: 12, color: "#66758a", fontWeight: 700 }}>
                    发起人：{proposal.proposedByName || `${(proposal.proposedBySeat ?? 0) + 1} 号位`}
                </Typography>
            </Stack>

            {/* 提案内容详情 */}
            <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#ffffff", border: "1px solid #f3e2c3", mb: 1.25 }}>
                {proposal.type === "finish_round" ? (
                    <Typography sx={{ fontSize: 13.5, fontWeight: 800, color: "#102033" }}>
                        申请手动结束第 {currentRound?.roundNumber || ""} 局（本局不计过 A 胜方，结束后可换座开新局）。
                    </Typography>
                ) : (
                    <Stack spacing={0.85}>
                        {targetHand && (
                            <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#92400e" }}>
                                目标：第 {targetHand.handNumber} 把
                                {proposal.type === "edit_hand" && Array.isArray(targetHand.rankings) && (
                                    <>（原名次：{targetHand.rankings.map((s, i) => `${RANK_TITLES[i]} ${seatDisplayName(s, roundSeats)}`).join(" / ")}）</>
                                )}
                            </Typography>
                        )}
                        {Array.isArray(proposal.payload?.rankings) && (
                            <Stack direction="row" spacing={0.6} flexWrap="wrap" useFlexGap>
                                {proposal.payload.rankings.map((seatIdx, idx) => (
                                    <Chip
                                        key={`${seatIdx}-${idx}`}
                                        size="small"
                                        label={`${RANK_TITLES[idx]}：${seatDisplayName(seatIdx, roundSeats)}`}
                                        color={idx === 0 ? "primary" : "default"}
                                        variant={idx === 0 ? "filled" : "outlined"}
                                        sx={{ fontWeight: 800 }}
                                    />
                                ))}
                            </Stack>
                        )}
                    </Stack>
                )}

                {proposal.payload?.reason && (
                    <Typography sx={{ mt: 0.75, fontSize: 12.5, color: "#475569" }}>
                        说明：{proposal.payload.reason}
                    </Typography>
                )}

                {/* 改前 / 改后重放预览对比 */}
                {preview && (
                    <Box sx={{ mt: 1, pt: 1, borderTop: "1px dashed #edd9b4" }}>
                        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} justifyContent="space-between">
                            <Typography sx={{ fontSize: 12.5, color: "#475569" }}>
                                生效前：甲 {levelLabel(preview.before?.team0Level)} / 乙 {levelLabel(preview.before?.team1Level)}
                                {rule === FAIL_A_RULES.RESET_TO_2 && (preview.before?.team0Level === 14 || preview.before?.team1Level === 14) && (
                                    <>（败 A：{preview.before?.team0FailACount}/{preview.before?.team1FailACount}）</>
                                )}
                            </Typography>
                            <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#b45309" }}>
                                生效后：甲 {levelLabel(preview.after?.team0Level)} / 乙 {levelLabel(preview.after?.team1Level)}
                                {preview.after?.roundStatus === "finished" && preview.after?.winnerTeam !== null && (
                                    <> · {teamName(preview.after.winnerTeam)}过 A 获胜</>
                                )}
                                {preview.handDelta?.resetTo2 && <> · 满 {ACE_FAIL_RESET_THRESHOLD} 次未过退回打 2</>}
                            </Typography>
                        </Stack>
                        {proposalTributeHint?.text && preview.after?.roundStatus !== "finished" && (
                            <Stack spacing={0.25} sx={{ mt: 0.5 }}>
                                <Typography sx={{ fontSize: 12, color: "#475569", fontWeight: 700, lineHeight: 1.5 }}>
                                    {proposalTributeHint.text}
                                </Typography>
                                {proposalTributeHint.antiTributeText && (
                                    <Typography sx={{ fontSize: 11.5, color: "#64748b", lineHeight: 1.5 }}>
                                        {proposalTributeHint.antiTributeText}
                                    </Typography>
                                )}
                            </Stack>
                        )}
                    </Box>
                )}
            </Box>

            {/* 4 席确认状态矩阵 */}
            <Typography sx={{ fontSize: 12.5, fontWeight: 900, color: "#33445a", mb: 0.75 }}>
                全桌确认进度（{4 - pendingSeats.length}/4）
            </Typography>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.85, mb: 1.5 }}>
                {[0, 1, 2, 3].map(seatIdx => {
                    const seat = seats.find(s => s.seatIndex === seatIdx) || roundSeats.find(s => s.seatIndex === seatIdx);
                    const conf = confirmBySeat.get(seatIdx);
                    const confirmed = Boolean(conf);
                    const isOffline = Boolean(seat?.isOffline || seat?.type === "offline");
                    return (
                        <Box
                            key={seatIdx}
                            sx={{
                                p: 1,
                                borderRadius: 1.75,
                                border: "1px solid",
                                borderColor: confirmed ? "#a7f3d0" : "#fed7aa",
                                bgcolor: confirmed ? "#f0fdf4" : "#fff7ed",
                                minWidth: 0,
                            }}
                        >
                            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={0.5}>
                                <Typography noWrap sx={{ fontSize: 13, fontWeight: 800, color: "#102033" }}>
                                    {seatDisplayName(seatIdx, roundSeats)}
                                </Typography>
                                {confirmed ? (
                                    <CheckCircleIcon sx={{ fontSize: 16, color: "#16a34a", flexShrink: 0 }} />
                                ) : (
                                    <HourglassEmptyIcon sx={{ fontSize: 16, color: "#d97706", flexShrink: 0 }} />
                                )}
                            </Stack>
                            <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                                {confirmed ? (
                                    <Chip
                                        size="small"
                                        label={conf.isProxy ? "房主代确认" : "已确认"}
                                        color={conf.isProxy ? "warning" : "success"}
                                        variant={conf.isProxy ? "filled" : "outlined"}
                                        sx={{ height: 20, fontSize: 10.5, fontWeight: 800 }}
                                    />
                                ) : (
                                    <Chip
                                        size="small"
                                        label={isOffline ? "线下席位 · 待房主代确认" : "待确认"}
                                        variant="outlined"
                                        sx={{ height: 20, fontSize: 10.5, fontWeight: 700, borderColor: "#f59e0b", color: "#b45309" }}
                                    />
                                )}
                            </Stack>

                            {/* 房主可对任意其他未确认席位执行代确认 */}
                            {!confirmed && me?.canProxyConfirm && seatIdx !== mySeat && (
                                <Button
                                    size="small"
                                    variant="text"
                                    disabled={busy}
                                    onClick={() => onProxyConfirm({
                                        proposalId: proposal.id,
                                        version: proposal.version,
                                        proxySeatIndex: seatIdx,
                                    })}
                                    sx={{ mt: 0.5, p: 0, minWidth: 0, fontSize: 11.5, fontWeight: 800, color: "#b45309" }}
                                >
                                    房主代确认此席 →
                                </Button>
                            )}
                        </Box>
                    );
                })}
            </Box>

            <Divider sx={{ mb: 1.25 }} />

            {/* 操作按钮栏 */}
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {isSeated && !myConfirmed && (
                    <Button
                        variant="contained"
                        color="success"
                        startIcon={<VerifiedOutlinedIcon />}
                        disabled={busy}
                        onClick={() => onConfirm({ proposalId: proposal.id, version: proposal.version })}
                        sx={{ flex: 1, minWidth: 120 }}
                    >
                        {busy ? "提交中..." : "确认无误"}
                    </Button>
                )}

                {isSeated && myConfirmed && (
                    <Chip
                        icon={<CheckCircleIcon />}
                        label="你已确认，等待其他玩家"
                        color="success"
                        variant="outlined"
                        sx={{ fontWeight: 800, height: 36 }}
                    />
                )}

                {isSeated && (
                    <Button
                        variant="outlined"
                        color="error"
                        startIcon={<GavelOutlinedIcon />}
                        disabled={busy}
                        onClick={() => {
                            setRejectReason("");
                            setRejectValidation("");
                            setRejectOpen(true);
                        }}
                    >
                        驳回
                    </Button>
                )}

                {canRevise && (
                    <Button
                        variant="outlined"
                        startIcon={<EditOutlinedIcon />}
                        disabled={busy}
                        onClick={() => onRevise(proposal)}
                    >
                        修改内容
                    </Button>
                )}

                {canCancel && (
                    <Button
                        variant="text"
                        color="inherit"
                        startIcon={<CancelOutlinedIcon />}
                        disabled={busy}
                        onClick={() => onCancel({ proposalId: proposal.id, version: proposal.version })}
                        sx={{ color: "#64748b" }}
                    >
                        撤销提案
                    </Button>
                )}
            </Stack>

            {/* 驳回原因必填弹窗 */}
            <Dialog open={rejectOpen} onClose={() => setRejectOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>驳回待确认提案</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.25} sx={{ pt: 0.75 }}>
                        <Typography sx={{ fontSize: 13, color: "#475569" }}>
                            驳回后本提案作废，牌局级数保持不变。请写明原因，便于全桌查看与重新提交。
                        </Typography>
                        {rejectValidation && <Alert severity="error" sx={{ py: 0.25 }}>{rejectValidation}</Alert>}
                        <TextField
                            autoFocus
                            fullWidth
                            multiline
                            minRows={2}
                            size="small"
                            label="驳回原因（必填）"
                            placeholder="例如：二游和三游点反了"
                            value={rejectReason}
                            onChange={e => {
                                setRejectReason(e.target.value);
                                if (rejectValidation) setRejectValidation("");
                            }}
                            inputProps={{ maxLength: 200 }}
                        />
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setRejectOpen(false)}>取消</Button>
                    <Button
                        variant="contained"
                        color="error"
                        disabled={busy || !rejectReason.trim()}
                        onClick={handleSubmitReject}
                    >
                        确认驳回
                    </Button>
                </DialogActions>
            </Dialog>
        </Paper>
    );
}
