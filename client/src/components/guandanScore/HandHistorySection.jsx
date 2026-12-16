import { useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    Collapse,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Paper,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HistoryIcon from "@mui/icons-material/History";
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

function formatShortTime(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

export default function HandHistorySection({
    currentRound,
    failARule,
    auditLogs = [],
    canMutate = false,
    hasPendingProposal = false,
    busy = false,
    onEditHand,
    onVoidHand,
}) {
    const [expandedAuditId, setExpandedAuditId] = useState(null);
    const [voidTarget, setVoidTarget] = useState(null);
    const [voidReason, setVoidReason] = useState("");

    const rule = normalizeAceRule(failARule);
    const hands = useMemo(() => currentRound?.hands || [], [currentRound?.hands]);
    const seats = useMemo(() => currentRound?.seats || [], [currentRound?.seats]);

    // 针对拟作废的把次，使用纯前端引擎从头重放预览并拦截 HANDS_AFTER_GAME_WIN 冲突
    const voidPreview = useMemo(() => {
        if (!voidTarget || !currentRound) return null;
        return previewMutationReplay(
            hands,
            { type: "void_hand", targetHandId: voidTarget.id },
            rule,
            seats,
        );
    }, [voidTarget, currentRound, hands, rule, seats]);

    if (!currentRound) {
        return (
            <Paper elevation={0} sx={{ p: 3, textAlign: "center", borderRadius: 2.5, border: "1px dashed #cbd5e1", bgcolor: "#fff" }}>
                <Typography sx={{ color: "#66758a", fontSize: 13.5 }}>本局尚未开始，入座满 4 人后由房主点击开局。</Typography>
            </Paper>
        );
    }

    if (hands.length === 0) {
        return (
            <Paper elevation={0} sx={{ p: 3, textAlign: "center", borderRadius: 2.5, border: "1px dashed #cbd5e1", bgcolor: "#fff" }}>
                <Typography sx={{ fontWeight: 800, color: "#33445a", mb: 0.5 }}>第 {currentRound.roundNumber} 局还没有已入账把次</Typography>
                <Typography sx={{ color: "#66758a", fontSize: 13 }}>打完第一把后，任意在座玩家点击上方「录一把」提交名次，全桌确认后入账。</Typography>
            </Paper>
        );
    }

    const orderedHands = [...hands].reverse();

    return (
        <>
            <Stack spacing={1.25}>
                {orderedHands.map(hand => {
                    const isVoided = hand.status === "voided";
                    const relatedLogs = auditLogs.filter(log => String(log.targetHandId) === String(hand.id));
                    const isExpanded = expandedAuditId === hand.id;
                    const levelsAfter = hand.teamLevelsAfter || [];
                    const failAfter = hand.failACountsAfter || [];
                    const handTributeHint = !isVoided && !hand.passedA
                        ? resolveTributeHint({
                            rankings: hand.rankings,
                            seats,
                            serverHint: hand.nextTributeHint,
                        })
                        : null;

                    return (
                        <Paper
                            key={hand.id}
                            elevation={0}
                            sx={{
                                p: 1.5,
                                borderRadius: 2.5,
                                border: "1px solid",
                                borderColor: isVoided ? "#e2e8f0" : hand.passedA ? "#f59e0b" : "#dfe7f0",
                                bgcolor: isVoided ? "#f8fafc" : "#ffffff",
                                opacity: isVoided ? 0.78 : 1,
                            }}
                        >
                            {/* 顶部标签行 */}
                            <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={0.75} sx={{ mb: 0.85 }}>
                                <Stack direction="row" spacing={0.6} alignItems="center" flexWrap="wrap" useFlexGap>
                                    <Chip
                                        size="small"
                                        label={`第 ${hand.handNumber} 把`}
                                        sx={{ fontWeight: 900, textDecoration: isVoided ? "line-through" : "none" }}
                                    />
                                    {isVoided ? (
                                        <Chip size="small" label="已作废" color="default" variant="outlined" sx={{ fontWeight: 800 }} />
                                    ) : (
                                        <>
                                            <Chip size="small" label={`打${teamName(hand.playingTeam)} ${levelLabel(hand.playingLevel)}`} variant="outlined" />
                                            <Chip
                                                size="small"
                                                label={`${teamName(hand.winnerTeam)}胜 · ${hand.doubleDown ? "双下 +3" : `升 ${hand.upgrade} 级`}`}
                                                color="success"
                                                sx={{ fontWeight: 800 }}
                                            />
                                            {hand.passedA && <Chip size="small" label="过 A 获胜" color="warning" sx={{ fontWeight: 900 }} />}
                                            {hand.resetTo2 && <Chip size="small" label="满 3 次退回打 2" color="error" sx={{ fontWeight: 800 }} />}
                                            {!hand.resetTo2 && hand.failedATeam !== null && hand.failedATeam !== undefined && (() => {
                                                const failCount = hand.failACountAfter ?? failAfter[hand.failedATeam];
                                                const label = rule === FAIL_A_RULES.RESET_TO_2
                                                    ? `${teamName(hand.failedATeam)}打 A 失败 ${failCount ?? "?"}/${ACE_FAIL_RESET_THRESHOLD}`
                                                    : failCount
                                                        ? `${teamName(hand.failedATeam)}打 A 未过（第 ${failCount} 次）`
                                                        : `${teamName(hand.failedATeam)}打 A 未过`;
                                                return (
                                                    <Chip
                                                        size="small"
                                                        label={label}
                                                        color="warning"
                                                        variant="outlined"
                                                        sx={{ fontWeight: 800 }}
                                                    />
                                                );
                                            })()}
                                        </>
                                    )}
                                </Stack>

                                {!isVoided && levelsAfter.length === 2 && (
                                    <Typography sx={{ fontSize: 12.5, fontWeight: 800, color: "#475569" }}>
                                        打完：甲 {levelLabel(levelsAfter[0])} / 乙 {levelLabel(levelsAfter[1])}
                                    </Typography>
                                )}
                            </Stack>

                            {/* 名次顺序 */}
                            {Array.isArray(hand.rankings) && hand.rankings.length === 4 && (
                                <Stack direction="row" spacing={0.6} flexWrap="wrap" useFlexGap sx={{ mb: 0.75 }}>
                                    {hand.rankings.map((seatIdx, idx) => (
                                        <Chip
                                            key={`${hand.id}-${seatIdx}`}
                                            size="small"
                                            label={`${RANK_TITLES[idx]}：${seatDisplayName(seatIdx, seats)}`}
                                            variant={idx === 0 && !isVoided ? "filled" : "outlined"}
                                            color={idx === 0 && !isVoided ? "primary" : "default"}
                                            sx={{ fontSize: 12, textDecoration: isVoided ? "line-through" : "none" }}
                                        />
                                    ))}
                                </Stack>
                            )}

                            {/* 进贡、抗贡与先出文字提示 */}
                            {handTributeHint?.text && (
                                <Stack spacing={0.2} sx={{ mb: 0.75 }}>
                                    <Typography sx={{ fontSize: 12, color: "#475569", fontWeight: 700, lineHeight: 1.5 }}>
                                        {handTributeHint.text}
                                    </Typography>
                                    {handTributeHint.antiTributeText && (
                                        <Typography sx={{ fontSize: 11.5, color: "#64748b", lineHeight: 1.5 }}>
                                            {handTributeHint.antiTributeText}
                                        </Typography>
                                    )}
                                </Stack>
                            )}

                            {/* 底部操作与审计展开 */}
                            <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={0.5}>
                                <Button
                                    size="small"
                                    variant="text"
                                    startIcon={<HistoryIcon sx={{ fontSize: 16 }} />}
                                    endIcon={isExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                                    onClick={() => setExpandedAuditId(isExpanded ? null : hand.id)}
                                    sx={{ px: 0.5, fontSize: 12, color: "#64748b" }}
                                >
                                    审计详情（{relatedLogs.length}）
                                </Button>

                                {canMutate && !isVoided && (
                                    <Stack direction="row" spacing={0.5}>
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            startIcon={<EditOutlinedIcon sx={{ fontSize: 15 }} />}
                                            disabled={busy || hasPendingProposal}
                                            onClick={() => onEditHand(hand)}
                                            sx={{ py: 0.25, fontSize: 12 }}
                                        >
                                            修改
                                        </Button>
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            color="error"
                                            startIcon={<DeleteOutlineIcon sx={{ fontSize: 15 }} />}
                                            disabled={busy || hasPendingProposal}
                                            onClick={() => {
                                                setVoidReason("");
                                                setVoidTarget(hand);
                                            }}
                                            sx={{ py: 0.25, fontSize: 12 }}
                                        >
                                            作废
                                        </Button>
                                    </Stack>
                                )}
                            </Stack>

                            {/* 展开的每把审计详情 */}
                            <Collapse in={isExpanded} unmountOnExit>
                                <Box sx={{ mt: 1, p: 1.25, borderRadius: 1.75, bgcolor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                                    {relatedLogs.length === 0 ? (
                                        <Typography sx={{ fontSize: 12, color: "#64748b" }}>
                                            入账时间：{formatShortTime(hand.createdAt) || "已记录"}（详细操作见顶部「审计日志」标签）
                                        </Typography>
                                    ) : (
                                        <Stack spacing={1}>
                                            {relatedLogs.map(log => (
                                                <Box key={log.id} sx={{ fontSize: 12, color: "#334155" }}>
                                                    <Stack direction="row" justifyContent="space-between" spacing={1}>
                                                        <Typography sx={{ fontSize: 12.5, fontWeight: 800, color: "#102033" }}>
                                                            {log.summary}
                                                        </Typography>
                                                        <Typography sx={{ fontSize: 11, color: "#94a3b8", flexShrink: 0 }}>
                                                            {formatShortTime(log.createdAt)}
                                                        </Typography>
                                                    </Stack>
                                                    {log.details?.proposedByName && (
                                                        <Typography sx={{ fontSize: 11.5, color: "#64748b" }}>
                                                            发起人：{log.details.proposedByName}
                                                        </Typography>
                                                    )}
                                                    {Array.isArray(log.details?.confirmations) && log.details.confirmations.length > 0 && (
                                                        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                                                            {log.details.confirmations.map((c, idx) => (
                                                                <Chip
                                                                    key={`${log.id}-c-${idx}`}
                                                                    size="small"
                                                                    label={c.isProxy ? `${c.displayName}（房主代确认）` : `${c.displayName}（本人）`}
                                                                    color={c.isProxy ? "warning" : "default"}
                                                                    variant={c.isProxy ? "filled" : "outlined"}
                                                                    sx={{ height: 20, fontSize: 10.5, fontWeight: c.isProxy ? 800 : 600 }}
                                                                />
                                                            ))}
                                                        </Stack>
                                                    )}
                                                    {log.details?.before && log.details?.after && (
                                                        <Box sx={{ mt: 0.6, p: 0.75, borderRadius: 1.25, bgcolor: "#ffffff", border: "1px solid #e2e8f0" }}>
                                                            {log.details.handNumber && (
                                                                <Typography sx={{ fontSize: 11, fontWeight: 800, color: "#64748b", mb: 0.25 }}>
                                                                    涉及把次：第 {log.details.handNumber} 把
                                                                </Typography>
                                                            )}
                                                            <Typography sx={{ fontSize: 11.5, color: "#475569" }}>
                                                                改前：甲 {levelLabel(log.details.before.team0Level)} / 乙 {levelLabel(log.details.before.team1Level)}
                                                                {Array.isArray(log.details.before.rankings) && `（${log.details.before.rankings.map((s, idx) => `${RANK_TITLES[idx]} ${seatDisplayName(s, seats)}`).join(" / ")}）`}
                                                            </Typography>
                                                            <Typography sx={{ fontSize: 11.5, color: "#0f172a", fontWeight: 700 }}>
                                                                改后：甲 {levelLabel(log.details.after.team0Level)} / 乙 {levelLabel(log.details.after.team1Level)}
                                                                {log.details.after.isVoided
                                                                    ? "（已作废）"
                                                                    : Array.isArray(log.details.after.rankings)
                                                                        ? `（${log.details.after.rankings.map((s, idx) => `${RANK_TITLES[idx]} ${seatDisplayName(s, seats)}`).join(" / ")}）`
                                                                        : ""}
                                                            </Typography>
                                                        </Box>
                                                    )}
                                                </Box>
                                            ))}
                                        </Stack>
                                    )}
                                </Box>
                            </Collapse>
                        </Paper>
                    );
                })}
            </Stack>

            {/* 作废把次弹窗（含全量重放预览与过 A 冲突拦截） */}
            <Dialog open={Boolean(voidTarget)} onClose={() => !busy && setVoidTarget(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>
                    申请作废第 {voidTarget?.handNumber} 把？
                </DialogTitle>
                <DialogContent dividers>
                    <Stack spacing={1.5}>
                        <Typography sx={{ fontSize: 13, color: "#475569", lineHeight: 1.65 }}>
                            作废需经全桌确认。生效后系统将跳过本把、从第 1 把按顺序全量重算后续每把的级数、打 A 失败次数与胜负，并记录审计快照。
                        </Typography>

                        {voidPreview && !voidPreview.valid && (
                            <Alert severity="error">
                                {voidPreview.error || "作废后导致前面某把过 A 结束本局，请先作废后面的把次。"}
                            </Alert>
                        )}

                        {voidPreview && voidPreview.valid && (
                            <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#fffbeb", border: "1px solid #fde68a" }}>
                                <Typography sx={{ fontSize: 12.5, fontWeight: 900, color: "#92400e", mb: 0.5 }}>
                                    作废后重放预览
                                </Typography>
                                <Typography sx={{ fontSize: 13, color: "#102033", fontWeight: 800 }}>
                                    甲 {levelLabel(voidPreview.before.finalState.teamLevels[0])} / 乙 {levelLabel(voidPreview.before.finalState.teamLevels[1])}
                                    {" → "}
                                    甲 {levelLabel(voidPreview.after.finalState.teamLevels[0])} / 乙 {levelLabel(voidPreview.after.finalState.teamLevels[1])}
                                </Typography>
                                {voidPreview.after.finalState.gameWinner !== null && (
                                    <Typography sx={{ mt: 0.4, fontSize: 12.5, color: "#b45309", fontWeight: 800 }}>
                                        重放后将由 {teamName(voidPreview.after.finalState.gameWinner)} 过 A 获胜。
                                    </Typography>
                                )}
                            </Box>
                        )}

                        <TextField
                            fullWidth
                            size="small"
                            label="作废原因（可选）"
                            placeholder="例如：录重了一把"
                            value={voidReason}
                            onChange={e => setVoidReason(e.target.value)}
                            inputProps={{ maxLength: 200 }}
                        />
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setVoidTarget(null)} disabled={busy}>取消</Button>
                    <Button
                        variant="contained"
                        color="error"
                        disabled={busy || !voidPreview?.valid}
                        onClick={() => {
                            const target = voidTarget;
                            const text = voidReason.trim();
                            setVoidTarget(null);
                            onVoidHand({ targetHandId: target.id, reason: text });
                        }}
                    >
                        发起作废提案
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
}
