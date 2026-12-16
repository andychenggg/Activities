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
    Divider,
    Paper,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import TuneIcon from "@mui/icons-material/Tune";
import UndoIcon from "@mui/icons-material/Undo";
import {
    ACE_FAIL_RESET_THRESHOLD,
    FAIL_A_RULES,
    RANK_TITLES,
    applyOfflineHandResult,
    deriveQuickFinishOrder,
    describeHandStep,
    levelLabel,
    normalizeAceRule,
    previewMutationReplay,
    seatDisplayName,
    teamName,
    teamOf,
} from "../../utils/guandanScoreRules";

const TEAM_COLORS = {
    0: { accent: "#0f766e", bg: "#f0fdfa", border: "#99f6e4", activeBg: "#0f766e" },
    1: { accent: "#b45309", bg: "#fffbeb", border: "#fde68a", activeBg: "#b45309" },
};

// 录一把 / 修改已入账的把 / 修改待确认提案内容 统一抽屉弹窗
export default function RecordHandDrawer({
    open,
    mode = "record", // "record" | "edit_hand" | "revise_proposal"
    targetHand = null,
    initialRankings = null,
    initialReason = "",
    currentRound,
    failARule,
    submitting,
    serverError,
    onClose,
    onSubmit,
}) {
    const [picked, setPicked] = useState([]);
    const [expanded, setExpanded] = useState(false);
    const [reason, setReason] = useState("");

    useEffect(() => {
        if (!open) return;
        if (Array.isArray(initialRankings) && initialRankings.length === 4) {
            setPicked(initialRankings.slice());
            setExpanded(true);
        } else {
            setPicked([]);
            setExpanded(false);
        }
        setReason(initialReason || "");
    }, [open, initialRankings, initialReason]);

    const seats = useMemo(() => currentRound?.seats || [], [currentRound?.seats]);
    const rule = normalizeAceRule(failARule);
    const quick = useMemo(() => deriveQuickFinishOrder(picked, { expanded }), [picked, expanded]);

    // 实时预览：录一把走单把推演，改某把走全量从头重放（含过 A 后仍有有效把的冲突校验）
    const previewInfo = useMemo(() => {
        if (!quick.complete || !quick.order || !currentRound) return null;
        if (mode === "edit_hand" && targetHand) {
            const sim = previewMutationReplay(
                currentRound.hands || [],
                { type: "edit_hand", targetHandId: targetHand.id, rankings: quick.order },
                rule,
                seats,
            );
            const editedStep = sim.after.steps.find(s => String(s.id) === String(targetHand.id));
            return {
                isMutation: true,
                valid: sim.valid,
                conflict: sim.conflict,
                error: sim.error,
                beforeState: sim.before.finalState,
                afterState: sim.after.finalState,
                step: editedStep || null,
            };
        }
        // record 或 revise_proposal（若修改的是 edit_hand 提案也支持传 targetHand）
        if (mode === "revise_proposal" && targetHand) {
            const sim = previewMutationReplay(
                currentRound.hands || [],
                { type: "edit_hand", targetHandId: targetHand.id, rankings: quick.order },
                rule,
                seats,
            );
            const editedStep = sim.after.steps.find(s => String(s.id) === String(targetHand.id));
            return {
                isMutation: true,
                valid: sim.valid,
                conflict: sim.conflict,
                error: sim.error,
                beforeState: sim.before.finalState,
                afterState: sim.after.finalState,
                step: editedStep || null,
            };
        }
        const currentState = {
            teamLevels: [currentRound.team0Level ?? 2, currentRound.team1Level ?? 2],
            playingTeam: currentRound.currentPlayTeam ?? 0,
            aceFailCounts: [currentRound.team0FailACount ?? 0, currentRound.team1FailACount ?? 0],
        };
        const step = applyOfflineHandResult(currentState, quick.order, rule, seats);
        return {
            isMutation: false,
            valid: true,
            conflict: null,
            error: null,
            step,
            beforeState: currentState,
            afterState: {
                teamLevels: step.teamLevelsAfter,
                playingTeam: step.playingTeamAfter,
                currentLevel: step.nextLevel,
                aceFailCounts: step.aceFailCountsAfter,
                gameWinner: step.gameWinner,
                lastTributeHint: step.tributeHint,
            },
        };
    }, [quick, currentRound, mode, targetHand, rule, seats]);

    const handleSeatTap = (seatIndex) => {
        if (submitting) return;
        const existingIdx = picked.indexOf(seatIndex);
        if (existingIdx !== -1) {
            // 点击已选座位：撤回该位及之后的选择
            setPicked(picked.slice(0, existingIdx));
            return;
        }
        if (quick.complete && !expanded) return;
        if (picked.length >= 4) return;
        setPicked([...picked, seatIndex]);
    };

    const handleUndo = () => {
        if (picked.length === 0) return;
        setPicked(picked.slice(0, -1));
    };

    const handleClear = () => {
        setPicked([]);
        setExpanded(false);
    };

    const handleExpandToggle = () => {
        setExpanded(prev => {
            const next = !prev;
            if (!next && picked.length > 2 && teamOf(picked[0]) === teamOf(picked[1])) {
                setPicked(picked.slice(0, 2));
            }
            return next;
        });
    };

    const titleText = mode === "edit_hand"
        ? `修改第 ${targetHand?.handNumber || ""} 把名次`
        : mode === "revise_proposal"
            ? "修改待确认提案内容"
            : `录第 ${(currentRound?.hands?.filter(h => h.status === "active").length || 0) + 1} 把`;

    const submitLabel = mode === "edit_hand"
        ? "发起修改提案（需全桌确认）"
        : mode === "revise_proposal"
            ? "保存新版本（清空重确认）"
            : "提交本把（待全桌确认）";

    const canSubmit = Boolean(quick.complete && quick.order && previewInfo?.valid && !submitting);

    const rankBadgeOf = (seatIndex) => {
        const pickedPos = picked.indexOf(seatIndex);
        if (pickedPos !== -1) return { label: RANK_TITLES[pickedPos], auto: false, index: pickedPos };
        if (quick.order) {
            const orderPos = quick.order.indexOf(seatIndex);
            if (orderPos !== -1) return { label: `${RANK_TITLES[orderPos]}·补`, auto: true, index: orderPos };
        }
        return null;
    };

    return (
        <Dialog
            open={open}
            onClose={() => !submitting && onClose()}
            fullWidth
            maxWidth="sm"
            PaperProps={{ sx: { borderRadius: { xs: 2.5, sm: 3 }, m: { xs: 1.5, sm: 2 }, maxHeight: "92dvh" } }}
        >
            <DialogTitle sx={{ fontWeight: 900, pb: 1, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                <span>{titleText}</span>
                {currentRound && (
                    <Chip
                        size="small"
                        label={`当前打${teamName(currentRound.currentPlayTeam)} ${levelLabel(currentRound.currentPlayLevel)}`}
                        sx={{ fontWeight: 800, bgcolor: "#fef3c7", color: "#92400e" }}
                    />
                )}
            </DialogTitle>

            <DialogContent dividers sx={{ px: { xs: 1.75, sm: 2.5 }, py: 1.75 }}>
                <Stack spacing={1.75}>
                    {serverError && <Alert severity="error">{serverError}</Alert>}

                    {mode === "revise_proposal" && (
                        <Alert severity="warning" sx={{ py: 0.5 }}>
                            修改提案内容后版本号将 +1，并清空其他座位的已有确认，大家需要重新确认。
                        </Alert>
                    )}

                    {/* 选人进度提示条 */}
                    <Box
                        sx={{
                            p: 1.25,
                            borderRadius: 2,
                            bgcolor: quick.complete ? "#ecfdf5" : "#f8fafc",
                            border: "1px solid",
                            borderColor: quick.complete ? "#a7f3d0" : "#e2e8f0",
                        }}
                    >
                        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                            <Typography sx={{ fontSize: 13, fontWeight: 800, color: quick.complete ? "#065f46" : "#1e293b" }}>
                                {quick.nextPrompt}
                            </Typography>
                            {quick.complete && <CheckCircleOutlineIcon fontSize="small" sx={{ color: "#059669", flexShrink: 0 }} />}
                        </Stack>

                        {/* 已选名次槽位 */}
                        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
                            {RANK_TITLES.map((rankName, idx) => {
                                const seatIdx = quick.order ? quick.order[idx] : picked[idx];
                                const hasSeat = seatIdx !== undefined && seatIdx !== null;
                                const isAuto = hasSeat && !picked.includes(seatIdx);
                                return (
                                    <Chip
                                        key={rankName}
                                        size="small"
                                        label={hasSeat ? `${rankName}：${seatDisplayName(seatIdx, seats)}${isAuto ? "·补" : ""}` : `${rankName}：待选`}
                                        variant={hasSeat ? "filled" : "outlined"}
                                        color={hasSeat ? (idx === 0 ? "primary" : "default") : "default"}
                                        sx={{
                                            fontWeight: hasSeat ? 800 : 600,
                                            bgcolor: hasSeat && idx > 0 ? (isAuto ? "#f1f5f9" : "#e2e8f0") : undefined,
                                            color: hasSeat ? undefined : "#94a3b8",
                                        }}
                                    />
                                );
                            })}
                        </Stack>
                    </Box>

                    {/* 4 人触摸选人按钮区（按甲/乙两队分列） */}
                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1 }}>
                        {[0, 1, 2, 3].map(seatIdx => {
                            const team = teamOf(seatIdx);
                            const palette = TEAM_COLORS[team];
                            const badge = rankBadgeOf(seatIdx);
                            const isPicked = picked.includes(seatIdx);
                            const disabled = submitting || (!isPicked && quick.complete && !expanded);
                            return (
                                <Paper
                                    key={seatIdx}
                                    component="button"
                                    type="button"
                                    elevation={0}
                                    disabled={disabled}
                                    onClick={() => handleSeatTap(seatIdx)}
                                    sx={{
                                        p: 1.25,
                                        minHeight: 72,
                                        borderRadius: 2,
                                        textAlign: "left",
                                        cursor: disabled ? "default" : "pointer",
                                        font: "inherit",
                                        border: "2px solid",
                                        borderColor: isPicked ? palette.activeBg : palette.border,
                                        bgcolor: isPicked ? palette.activeBg : palette.bg,
                                        color: isPicked ? "#ffffff" : "#102033",
                                        opacity: disabled ? 0.65 : 1,
                                        display: "flex",
                                        flexDirection: "column",
                                        justifyContent: "space-between",
                                        transition: "transform 120ms ease, background-color 140ms ease",
                                        "&:active": disabled ? {} : { transform: "scale(0.98)" },
                                    }}
                                >
                                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={0.5} sx={{ width: "100%" }}>
                                        <Typography noWrap sx={{ fontSize: 11.5, fontWeight: 800, opacity: isPicked ? 0.92 : 0.85, color: isPicked ? "#fff" : palette.accent }}>
                                            {team === 0 ? "甲" : "乙"}·{seatIdx + 1}号位
                                        </Typography>
                                        {badge && (
                                            <Chip
                                                size="small"
                                                label={badge.label}
                                                sx={{
                                                    height: 20,
                                                    fontSize: 10.5,
                                                    fontWeight: 900,
                                                    flexShrink: 0,
                                                    bgcolor: isPicked ? "rgba(255,255,255,0.22)" : "#ffffff",
                                                    color: isPicked ? "#ffffff" : palette.accent,
                                                }}
                                            />
                                        )}
                                    </Stack>
                                    <Typography noWrap sx={{ fontSize: 15.5, fontWeight: 900, mt: 0.5 }}>
                                        {seatDisplayName(seatIdx, seats)}
                                    </Typography>
                                </Paper>
                            );
                        })}
                    </Box>

                    {/* 快捷工具栏：撤销、清空、展开四人逐个指定 */}
                    <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
                        <Stack direction="row" spacing={0.75}>
                            <Button size="small" variant="outlined" startIcon={<UndoIcon />} disabled={picked.length === 0 || submitting} onClick={handleUndo}>
                                撤销一步
                            </Button>
                            <Button size="small" variant="outlined" startIcon={<RestartAltIcon />} disabled={picked.length === 0 || submitting} onClick={handleClear}>
                                清空重选
                            </Button>
                        </Stack>
                        <Button
                            size="small"
                            variant={expanded ? "contained" : "text"}
                            color="inherit"
                            startIcon={<TuneIcon />}
                            onClick={handleExpandToggle}
                            sx={{ fontSize: 12, fontWeight: 800, color: expanded ? "#fff" : "#475569", bgcolor: expanded ? "#475569" : "transparent" }}
                        >
                            {expanded ? "切回双下快捷模式" : "展开逐个指定三游/末游"}
                        </Button>
                    </Stack>

                    {/* 修改/修订说明 */}
                    {(mode === "edit_hand" || mode === "revise_proposal") && (
                        <TextField
                            fullWidth
                            size="small"
                            label="修改说明（可选）"
                            placeholder="例如：二游和三游记反了"
                            value={reason}
                            onChange={e => setReason(e.target.value)}
                            inputProps={{ maxLength: 200 }}
                        />
                    )}

                    {/* 提交前实时预览区 */}
                    {previewInfo && (
                        <Paper
                            elevation={0}
                            sx={{
                                p: 1.5,
                                borderRadius: 2.5,
                                border: "1.5px solid",
                                borderColor: previewInfo.valid ? "#f59e0b" : "#ef4444",
                                bgcolor: previewInfo.valid ? "#fffbeb" : "#fef2f2",
                            }}
                        >
                            <Typography sx={{ fontSize: 13, fontWeight: 900, color: previewInfo.valid ? "#92400e" : "#991b1b", mb: 0.75 }}>
                                {previewInfo.isMutation ? "重放影响预览" : "提交前结果预览"}
                            </Typography>

                            {!previewInfo.valid ? (
                                <Alert severity="error" sx={{ py: 0.5 }}>
                                    {previewInfo.error || "修改后导致过 A 冲突，请先作废后面的把次"}
                                </Alert>
                            ) : (
                                <Stack spacing={0.85}>
                                    {previewInfo.step && (
                                        <Typography sx={{ fontSize: 14, fontWeight: 900, color: "#102033" }}>
                                            {describeHandStep(previewInfo.step, rule)}
                                        </Typography>
                                    )}

                                    {/* 级数变化 */}
                                    <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
                                        {[0, 1].map(t => {
                                            const beforeLvl = previewInfo.beforeState.teamLevels[t];
                                            const afterLvl = previewInfo.afterState.teamLevels[t];
                                            const changed = beforeLvl !== afterLvl;
                                            const failAfter = previewInfo.afterState.aceFailCounts[t];
                                            return (
                                                <Box key={t} sx={{ p: 1, borderRadius: 1.5, bgcolor: "#ffffff", border: "1px solid #f3e2c3" }}>
                                                    <Typography sx={{ fontSize: 11.5, fontWeight: 800, color: TEAM_COLORS[t].accent }}>
                                                        {teamName(t)}
                                                    </Typography>
                                                    <Typography sx={{ fontSize: 16, fontWeight: 900, color: "#102033" }}>
                                                        {levelLabel(beforeLvl)} → <Box component="span" sx={{ color: changed ? "#b45309" : "#102033" }}>{levelLabel(afterLvl)}</Box>
                                                    </Typography>
                                                    {previewInfo.afterState.gameWinner === t ? (
                                                        <Typography sx={{ fontSize: 11, color: "#059669", fontWeight: 800 }}>
                                                            已过 A 获胜
                                                        </Typography>
                                                    ) : rule === FAIL_A_RULES.RESET_TO_2 && afterLvl === 14 && (
                                                        <Typography sx={{ fontSize: 11, color: "#b45309", fontWeight: 700 }}>
                                                            打 A 失败 {failAfter}/{ACE_FAIL_RESET_THRESHOLD} 次
                                                        </Typography>
                                                    )}
                                                </Box>
                                            );
                                        })}
                                    </Box>

                                    {previewInfo.step?.aceResetToTwo && (
                                        <Alert severity="warning" sx={{ py: 0.25 }}>
                                            {teamName(previewInfo.step.aceFailedTeam)}已累计第 {ACE_FAIL_RESET_THRESHOLD} 次打 A 未过，级数将退回打 2 并清零失败次数！
                                        </Alert>
                                    )}

                                    <Divider />

                                    {previewInfo.afterState.gameWinner !== null ? (
                                        <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#b45309" }}>
                                            🎉 {teamName(previewInfo.afterState.gameWinner)}过 A 赢下本局！确认生效后本局结束。
                                        </Typography>
                                    ) : (
                                        <Stack spacing={0.4}>
                                            <Typography sx={{ fontSize: 13, fontWeight: 800, color: "#1e293b" }}>
                                                下一把：打 <b>{teamName(previewInfo.afterState.playingTeam)}的 {levelLabel(previewInfo.afterState.currentLevel)}</b>
                                            </Typography>
                                            {previewInfo.afterState.lastTributeHint?.text && (
                                                <Typography sx={{ fontSize: 12.5, color: "#475569", lineHeight: 1.5 }}>
                                                    {previewInfo.afterState.lastTributeHint.text}
                                                </Typography>
                                            )}
                                            {previewInfo.afterState.lastTributeHint?.antiTributeText && (
                                                <Typography sx={{ fontSize: 11.5, color: "#64748b", lineHeight: 1.5 }}>
                                                    {previewInfo.afterState.lastTributeHint.antiTributeText}
                                                </Typography>
                                            )}
                                        </Stack>
                                    )}
                                </Stack>
                            )}
                        </Paper>
                    )}
                </Stack>
            </DialogContent>

            <DialogActions sx={{ px: 2, py: 1.5 }}>
                <Button onClick={onClose} disabled={submitting}>取消</Button>
                <Button
                    variant="contained"
                    disabled={!canSubmit}
                    onClick={() => onSubmit({ rankings: quick.order, reason: reason.trim() })}
                    sx={{ bgcolor: "#b45309", "&:hover": { bgcolor: "#92400e" } }}
                >
                    {submitting ? "提交中..." : submitLabel}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
