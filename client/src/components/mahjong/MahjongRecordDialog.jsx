import { useEffect, useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Checkbox,
    Chip,
    Collapse,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    Paper,
    Stack,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from "@mui/material";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import AutoFixHighOutlinedIcon from "@mui/icons-material/AutoFixHighOutlined";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import CloseIcon from "@mui/icons-material/Close";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import LockOpenOutlinedIcon from "@mui/icons-material/LockOpenOutlined";
import {
    EVENT_TYPE_META,
    MAX_EVENTS_PER_ROUND,
    aggregateRoundEvents,
    calculateSingleEvent,
    computeFreeTransferState,
    describeMahjongEvent,
    formatScore,
    formatSignedScore,
    parseStrictPositiveInt,
} from "../../utils/mahjongScore";

const QUICK_TABS = [
    { value: "zimo", label: "自摸" },
    { value: "dianpao", label: "点炮" },
    { value: "ming_gang", label: "明杠" },
    { value: "bu_gang", label: "补杠" },
    { value: "an_gang", label: "暗杠" },
    { value: "liuju", label: "流局" },
    { value: "free_transfer", label: "自由录入" },
];

function createEmptyDraft(seatCount, type = "zimo") {
    const allOthers = Array.from({ length: seatCount }, (_, i) => i).filter((i) => i !== 0);
    return {
        type,
        winnerSeat: 0,
        loserSeat: 0,
        payerSeat: seatCount > 1 ? 1 : 0,
        payerSeats: allOthers,
        singleScore: "",
        dianpaoWinners: {}, // { [seatIndex]: string }
        freeInputs: Array(seatCount).fill(""),
        freeLockedSeats: [],
        eventNote: "",
    };
}

function draftFromEvent(event, seatCount) {
    const base = createEmptyDraft(seatCount, event?.type || "zimo");
    if (!event) return base;
    const note = String(event.note || "");

    if (event.type === "zimo" || event.type === "bu_gang" || event.type === "an_gang") {
        const w = Number(event.winner_seat ?? 0);
        const defaultPayers = Array.from({ length: seatCount }, (_, i) => i).filter((i) => i !== w);
        const payers = Array.isArray(event.payer_seats) && event.payer_seats.length > 0
            ? event.payer_seats.map(Number)
            : defaultPayers;
        return {
            ...base,
            type: event.type,
            winnerSeat: w,
            payerSeats: payers,
            singleScore: event.unit_score ? String(event.unit_score) : "",
            eventNote: note,
        };
    }

    if (event.type === "dianpao") {
        const winnersMap = {};
        (event.winners || []).forEach((w) => {
            winnersMap[String(w.seat_index)] = String(w.amount ?? "");
        });
        return {
            ...base,
            type: "dianpao",
            loserSeat: Number(event.loser_seat ?? 0),
            dianpaoWinners: winnersMap,
            eventNote: note,
        };
    }

    if (event.type === "ming_gang") {
        return {
            ...base,
            type: "ming_gang",
            winnerSeat: Number(event.winner_seat ?? 0),
            payerSeat: Number(event.payer_seat ?? 1),
            singleScore: event.amount ? String(event.amount) : "",
            eventNote: note,
        };
    }

    if (event.type === "liuju") {
        return { ...base, type: "liuju", eventNote: note };
    }

    if (event.type === "free_transfer") {
        const deltas = Array.isArray(event.deltas) ? event.deltas : Array(seatCount).fill(0);
        const freeInputs = deltas.map((d, idx) => (idx < seatCount - 1 ? String(d) : ""));
        const freeLockedSeats = Array.from({ length: Math.max(0, seatCount - 1) }, (_, i) => i);
        return {
            ...base,
            type: "free_transfer",
            freeInputs,
            freeLockedSeats,
            eventNote: note,
        };
    }

    return base;
}

function buildEventInputFromDraft(draft, seatCount, freeCalc) {
    const note = draft.eventNote.trim();
    if (draft.type === "zimo") {
        return {
            type: "zimo",
            winner_seat: draft.winnerSeat,
            unit_score: draft.singleScore,
            payer_seats: draft.payerSeats,
            note,
        };
    }
    if (draft.type === "dianpao") {
        const winners = Object.entries(draft.dianpaoWinners).map(([seatIdx, amount]) => ({
            seat_index: Number(seatIdx),
            amount,
        }));
        return {
            type: "dianpao",
            loser_seat: draft.loserSeat,
            winners,
            note,
        };
    }
    if (draft.type === "ming_gang") {
        return {
            type: "ming_gang",
            winner_seat: draft.winnerSeat,
            payer_seat: draft.payerSeat,
            amount: draft.singleScore,
            note,
        };
    }
    if (draft.type === "bu_gang" || draft.type === "an_gang") {
        return {
            type: draft.type,
            winner_seat: draft.winnerSeat,
            unit_score: draft.singleScore,
            payer_seats: draft.payerSeats,
            note,
        };
    }
    if (draft.type === "liuju") {
        return { type: "liuju", note };
    }
    return {
        type: "free_transfer",
        deltas: freeCalc.valid ? freeCalc.deltas : Array(seatCount).fill(""),
        note,
    };
}

/**
 * 麻将「记一把」与「修改已入账牌局」统一录入弹窗（对齐 PLAN §3 / §5.1 / §8.2）：
 * - 直接填整数分（无底分/无番数计算器/无封顶）
 * - 支持全部 7 类零和事件（自摸 / 点炮与一炮多响 / 明杠 / 补杠 / 暗杠 / 流局 / 自由录入自动补齐）
 * - 单把支持 1～20 笔零和事件组合（适配血战多胡、中途杠等）
 * - 自摸 / 补杠 / 暗杠支持折叠勾选付家（默认其余全选）
 * - B 模式纯流局提示「免全桌确认直接入账，提交人或房主可撤销」
 */
export default function MahjongRecordDialog({
    open,
    onClose,
    players = [],
    seatCount = 4,
    recordMode = "host_only",
    mode = "submit_round", // "submit_round" | "edit_round" | "update_proposal_round" | "update_proposal_edit_round"
    initialEvents = null,
    initialNote = "",
    initialReason = "",
    editRoundNumber = null,
    parentProposalId = null,
    proposalVersion = null,
    onSubmit,
}) {
    const [queuedEvents, setQueuedEvents] = useState([]);
    const [draft, setDraft] = useState(() => createEmptyDraft(seatCount));
    const [showPayers, setShowPayers] = useState(false);
    const [roundNote, setRoundNote] = useState("");
    const [editReason, setEditReason] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState("");

    useEffect(() => {
        if (!open) return;
        setSubmitError("");
        setShowPayers(false);
        setRoundNote(initialNote || "");
        setEditReason(initialReason || "");

        if (Array.isArray(initialEvents) && initialEvents.length > 1) {
            setQueuedEvents(initialEvents);
            setDraft(createEmptyDraft(seatCount));
        } else if (Array.isArray(initialEvents) && initialEvents.length === 1) {
            setQueuedEvents([]);
            setDraft(draftFromEvent(initialEvents[0], seatCount));
        } else {
            setQueuedEvents([]);
            setDraft(createEmptyDraft(seatCount));
        }
    }, [open, seatCount, initialEvents, initialNote, initialReason]);

    const seatName = (idx) => players.find((p) => p.seat_index === idx)?.name || `${idx + 1}号位`;

    const freeCalc = useMemo(() => (
        draft.type === "free_transfer"
            ? computeFreeTransferState({
                seatCount,
                rawInputs: draft.freeInputs,
                lockedSeats: draft.freeLockedSeats,
            })
            : { valid: false, autoSeatIndex: null, displayValues: [], deltas: [], sum: 0, allZero: false, fieldErrors: {}, error: "" }
    ), [draft.type, draft.freeInputs, draft.freeLockedSeats, seatCount]);

    const draftCalc = useMemo(() => {
        if (draft.type === "free_transfer") {
            if (!freeCalc.valid) {
                return { valid: false, deltas: freeCalc.deltas, event: null, error: freeCalc.error };
            }
            return calculateSingleEvent(buildEventInputFromDraft(draft, seatCount, freeCalc), seatCount);
        }
        return calculateSingleEvent(buildEventInputFromDraft(draft, seatCount, freeCalc), seatCount);
    }, [draft, seatCount, freeCalc]);

    // 用户是否正在填写草稿（当已有 queuedEvents 时，空草稿不阻止提交）
    const draftHasInput = useMemo(() => {
        if (draft.type === "liuju") return queuedEvents.length === 0;
        if (draft.type === "dianpao") return Object.keys(draft.dianpaoWinners).length > 0;
        if (draft.type === "free_transfer") return draft.freeInputs.some((v) => String(v).trim() !== "");
        return String(draft.singleScore).trim() !== "";
    }, [draft, queuedEvents.length]);

    // 最终提交的事件列表：已加入队列的事件 + （若队列为空或草稿已填则包含当前草稿）
    const effectiveEvents = useMemo(() => {
        if (queuedEvents.length === 0) {
            return draftCalc.valid ? [draftCalc.event] : [];
        }
        if (draftHasInput && draftCalc.valid) {
            return [...queuedEvents, draftCalc.event];
        }
        return queuedEvents;
    }, [queuedEvents, draftHasInput, draftCalc]);

    const roundAggregate = useMemo(() => {
        if (queuedEvents.length > 0 && draftHasInput && !draftCalc.valid) {
            return {
                valid: false,
                deltas: Array(seatCount).fill(0),
                normalizedEvents: [],
                isPureLiuju: false,
                error: `当前草稿事件未填写完整：${draftCalc.error}`,
            };
        }
        return aggregateRoundEvents(effectiveEvents, seatCount);
    }, [effectiveEvents, seatCount, queuedEvents.length, draftHasInput, draftCalc]);

    const dianpaoLiveTotal = useMemo(() => {
        if (draft.type !== "dianpao") return 0;
        return Object.values(draft.dianpaoWinners).reduce((acc, raw) => {
            const p = parseStrictPositiveInt(raw);
            return acc + (p.ok ? p.value : 0);
        }, 0);
    }, [draft.type, draft.dianpaoWinners]);

    const handleSwitchType = (nextType) => {
        if (!nextType) return;
        setShowPayers(false);
        setDraft(createEmptyDraft(seatCount, nextType));
    };

    const handleWinnerChange = (winnerIdx) => {
        const allOthers = Array.from({ length: seatCount }, (_, i) => i).filter((i) => i !== winnerIdx);
        setDraft((prev) => ({
            ...prev,
            winnerSeat: winnerIdx,
            payerSeats: allOthers,
            payerSeat: prev.payerSeat === winnerIdx ? (allOthers[0] ?? 0) : prev.payerSeat,
        }));
    };

    const handleTogglePayerSeat = (seatIdx) => {
        setDraft((prev) => {
            const exists = prev.payerSeats.includes(seatIdx);
            const next = exists
                ? prev.payerSeats.filter((i) => i !== seatIdx)
                : [...prev.payerSeats, seatIdx].sort((a, b) => a - b);
            return { ...prev, payerSeats: next };
        });
    };

    const handleLoserChange = (loserIdx) => {
        setDraft((prev) => {
            const nextWinners = { ...prev.dianpaoWinners };
            delete nextWinners[String(loserIdx)];
            return { ...prev, loserSeat: loserIdx, dianpaoWinners: nextWinners };
        });
    };

    const handleToggleDianpaoWinner = (seatIdx) => {
        const key = String(seatIdx);
        if (seatIdx === draft.loserSeat) return;
        setDraft((prev) => {
            const next = { ...prev.dianpaoWinners };
            if (Object.prototype.hasOwnProperty.call(next, key)) delete next[key];
            else next[key] = "";
            return { ...prev, dianpaoWinners: next };
        });
    };

    const handleFreeInputChange = (seatIdx, val) => {
        setDraft((prev) => {
            const nextInputs = [...prev.freeInputs];
            nextInputs[seatIdx] = val;
            const locked = new Set(prev.freeLockedSeats);
            if (val.trim() === "") locked.delete(seatIdx);
            else locked.add(seatIdx);
            return { ...prev, freeInputs: nextInputs, freeLockedSeats: Array.from(locked) };
        });
    };

    const handleUnlockFreeSeat = (seatIdx) => {
        setDraft((prev) => {
            const nextInputs = [...prev.freeInputs];
            nextInputs[seatIdx] = "";
            const nextLocked = Array.from({ length: seatCount }, (_, i) => i)
                .filter((i) => i !== seatIdx && String(prev.freeInputs[i] ?? "").trim() !== "");
            return { ...prev, freeInputs: nextInputs, freeLockedSeats: nextLocked };
        });
    };

    const handleAddToQueue = () => {
        if (!draftCalc.valid || queuedEvents.length >= MAX_EVENTS_PER_ROUND) return;
        setQueuedEvents((prev) => [...prev, draftCalc.event]);
        setDraft(createEmptyDraft(seatCount, draft.type === "liuju" ? "free_transfer" : draft.type));
        setShowPayers(false);
    };

    const handleRemoveQueued = (idx) => {
        setQueuedEvents((prev) => prev.filter((_, i) => i !== idx));
    };

    const isEditMode = mode === "edit_round" || mode === "update_proposal_edit_round";
    const isUpdateProposal = mode === "update_proposal_round" || mode === "update_proposal_edit_round";
    const isUpdateNewRoundPureLiuju = mode === "update_proposal_round" && roundAggregate.valid && roundAggregate.isPureLiuju;
    const reasonRequiredMissing = isEditMode && !editReason.trim();
    const canSubmit = roundAggregate.valid && !isUpdateNewRoundPureLiuju && !reasonRequiredMissing && !submitting;

    const handleSubmit = async () => {
        if (!canSubmit) return;
        setSubmitting(true);
        setSubmitError("");
        try {
            await onSubmit({
                events: roundAggregate.normalizedEvents,
                expectedDeltas: roundAggregate.deltas,
                note: roundNote.trim(),
                ...(isEditMode ? { reason: editReason.trim() } : {}),
                ...(parentProposalId ? { parentProposalId } : {}),
            });
            onClose?.();
        } catch (err) {
            setSubmitError(err?.response?.data?.error || err?.message || "提交失败，请稍后重试。");
        } finally {
            setSubmitting(false);
        }
    };

    const isMultiMode = recordMode === "multi_confirm";
    const isDirectLiuju = isMultiMode && mode === "submit_round" && roundAggregate.valid && roundAggregate.isPureLiuju;

    const submitLabel = submitting
        ? "提交中..."
        : isUpdateProposal
            ? `保存修改（升级至 v${Number(proposalVersion || 1) + 1}）`
            : isEditMode
                ? (isMultiMode ? "发起修改提案（需全桌确认）" : "保存修改并重算筹码")
                : parentProposalId
                    ? "修改并重新提交确认"
                    : isDirectLiuju
                        ? "直接记录流局（免确认）"
                        : isMultiMode
                            ? "提交并等待全桌确认"
                            : "确认入账";

    return (
        <Dialog
            open={open}
            onClose={() => !submitting && onClose?.()}
            fullWidth
            maxWidth="sm"
            PaperProps={{ sx: { borderRadius: 2.5, m: { xs: 1.25, sm: 3 }, maxHeight: "calc(100dvh - 24px)" } }}
        >
            <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 900, py: 1.4, px: 2 }}>
                <Typography component="span" sx={{ fontWeight: 900, fontSize: 17 }}>
                    {isUpdateProposal
                        ? `修改待确认提案（当前 v${proposalVersion || 1}）`
                        : isEditMode
                            ? `修改第 ${editRoundNumber || ""} 把`
                            : parentProposalId
                                ? "修改并重提本把"
                                : "记一把"}
                </Typography>
                <IconButton size="small" onClick={onClose} disabled={submitting} aria-label="关闭">
                    <CloseIcon fontSize="small" />
                </IconButton>
            </DialogTitle>

            <DialogContent dividers sx={{ px: { xs: 1.5, sm: 2.25 }, py: 1.75 }}>
                <Stack spacing={1.75}>
                    {isUpdateProposal && (
                        <Alert severity="info" sx={{ py: 0.5, fontSize: 12.5 }}>
                            原地修改后提案版本号将升至 v{Number(proposalVersion || 1) + 1}，并清空除发起人与线下席位外的确认投票；旧版本确认将自动失效。
                        </Alert>
                    )}
                    {isUpdateNewRoundPureLiuju && (
                        <Alert severity="warning" sx={{ py: 0.5, fontSize: 12.5 }}>
                            纯流局无需走提案流程，请先撤回当前提案后直接记录流局。
                        </Alert>
                    )}
                    {mode === "edit_round" && (
                        <Alert severity="info" sx={{ py: 0.5, fontSize: 12.5 }}>
                            {isMultiMode
                                ? "修改已入账牌局会发起待确认提案；全桌确认前，原把分值与所有玩家筹码均保持不变。"
                                : "修改后系统将按不可变账本全量重算全桌筹码，并保留完整的改前/改后审计记录。"}
                        </Alert>
                    )}

                    {submitError && <Alert severity="error">{submitError}</Alert>}

                    {/* 已添加到本把的多笔事件列表（适配血战多胡 / 中途杠） */}
                    {queuedEvents.length > 0 && (
                        <Paper elevation={0} sx={{ p: 1.25, borderRadius: 2, bgcolor: "#faf5ff", border: "1px solid #ddd6fe" }}>
                            <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 0.75 }}>
                                <Typography sx={{ fontSize: 12.5, fontWeight: 900, color: "#5b21b6" }}>
                                    本把已加入事件（{queuedEvents.length}/{MAX_EVENTS_PER_ROUND}）
                                </Typography>
                                <Typography sx={{ fontSize: 11.5, color: "#64748b" }}>
                                    可继续在下方追加或直接提交
                                </Typography>
                            </Stack>
                            <Stack spacing={0.65}>
                                {queuedEvents.map((ev, idx) => (
                                    <Stack
                                        key={`${ev.type}-${idx}`}
                                        direction="row"
                                        alignItems="center"
                                        justifyContent="space-between"
                                        spacing={0.75}
                                        sx={{ px: 1, py: 0.6, borderRadius: 1.5, bgcolor: "#ffffff", border: "1px solid #e9d5ff" }}
                                    >
                                        <Stack direction="row" alignItems="center" spacing={0.6} sx={{ minWidth: 0 }}>
                                            <Chip
                                                size="small"
                                                label={EVENT_TYPE_META[ev.type]?.shortLabel || ev.type}
                                                sx={{ height: 20, fontSize: 10.5, fontWeight: 800, bgcolor: "#ede9fe", color: "#5b21b6", flexShrink: 0 }}
                                            />
                                            <Typography noWrap sx={{ fontSize: 12.5, color: "#102033", fontWeight: 700 }}>
                                                {describeMahjongEvent(ev, players)}
                                            </Typography>
                                        </Stack>
                                        <IconButton
                                            size="small"
                                            color="error"
                                            onClick={() => handleRemoveQueued(idx)}
                                            aria-label="删除此笔事件"
                                        >
                                            <DeleteOutlineOutlinedIcon sx={{ fontSize: 17 }} />
                                        </IconButton>
                                    </Stack>
                                ))}
                            </Stack>
                        </Paper>
                    )}

                    {/* 7 类事件快捷切换 */}
                    <Box>
                        <Typography sx={{ fontSize: 12.5, fontWeight: 800, color: "#475569", mb: 0.75 }}>
                            {queuedEvents.length > 0 ? "继续添加一笔事件（可选）" : "选择记分类型（直接填整数分）"}
                        </Typography>
                        <ToggleButtonGroup
                            exclusive
                            size="small"
                            value={draft.type}
                            onChange={(_, val) => handleSwitchType(val)}
                            sx={{
                                display: "grid",
                                gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                                gap: 0.65,
                                "& .MuiToggleButton-root": {
                                    border: "1px solid #cbd5e1 !important",
                                    borderRadius: "8px !important",
                                    fontWeight: 800,
                                    fontSize: 12.5,
                                    px: 0.5,
                                    py: 0.7,
                                    color: "#33445a",
                                    "&.Mui-selected": {
                                        bgcolor: "#7c3aed",
                                        color: "#fff",
                                        borderColor: "#7c3aed !important",
                                        "&:hover": { bgcolor: "#6d28d9" },
                                    },
                                },
                            }}
                        >
                            {QUICK_TABS.map((tab) => (
                                <ToggleButton key={tab.value} value={tab.value}>
                                    {tab.label}
                                </ToggleButton>
                            ))}
                        </ToggleButtonGroup>
                    </Box>

                    {/* === 自摸 / 补杠 / 暗杠 === */}
                    {(draft.type === "zimo" || draft.type === "bu_gang" || draft.type === "an_gang") && (
                        <Stack spacing={1.4}>
                            <Box>
                                <Typography sx={{ fontSize: 13, fontWeight: 800, color: "#33445a", mb: 0.65 }}>
                                    {draft.type === "zimo" ? "自摸赢家" : "杠牌赢家"}
                                </Typography>
                                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.8 }}>
                                    {players.map((p) => {
                                        const active = p.seat_index === draft.winnerSeat;
                                        return (
                                            <Button
                                                key={p.seat_index}
                                                variant={active ? "contained" : "outlined"}
                                                onClick={() => handleWinnerChange(p.seat_index)}
                                                sx={{
                                                    justifyContent: "flex-start",
                                                    px: 1.15,
                                                    py: 0.8,
                                                    ...(active
                                                        ? { bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }
                                                        : { borderColor: "#cbd5e1", color: "#102033" }),
                                                }}
                                            >
                                                <Typography noWrap sx={{ fontWeight: 800, fontSize: 13 }}>
                                                    {p.seat_index + 1}号 · {p.name}
                                                </Typography>
                                            </Button>
                                        );
                                    })}
                                </Box>
                            </Box>

                            <TextField
                                label="每家付分（正整数）"
                                placeholder="例如：8"
                                value={draft.singleScore}
                                onChange={(e) => setDraft((prev) => ({ ...prev, singleScore: e.target.value }))}
                                inputProps={{ inputMode: "numeric" }}
                                error={Boolean(draft.singleScore.trim() && !parseStrictPositiveInt(draft.singleScore).ok)}
                                helperText={
                                    draft.singleScore.trim() && !parseStrictPositiveInt(draft.singleScore).ok
                                        ? parseStrictPositiveInt(draft.singleScore).error
                                        : `当前共 ${draft.payerSeats.length} 家付分，赢家将得 +S × ${draft.payerSeats.length} 分`
                                }
                                fullWidth
                            />

                            {/* 折叠勾选付家（支持血战排除已胡家 / 补杠点碰独付） */}
                            <Box>
                                <Button
                                    size="small"
                                    variant="text"
                                    endIcon={showPayers ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                                    onClick={() => setShowPayers((v) => !v)}
                                    sx={{ px: 0, color: "#64748b", fontSize: 12.5 }}
                                >
                                    付家范围（已选 {draft.payerSeats.length}/{seatCount - 1} 家，血战或独付可调）
                                </Button>
                                <Collapse in={showPayers}>
                                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ pt: 0.5 }}>
                                        {players
                                            .filter((p) => p.seat_index !== draft.winnerSeat)
                                            .map((p) => (
                                                <FormControlLabel
                                                    key={p.seat_index}
                                                    control={(
                                                        <Checkbox
                                                            size="small"
                                                            checked={draft.payerSeats.includes(p.seat_index)}
                                                            onChange={() => handleTogglePayerSeat(p.seat_index)}
                                                        />
                                                    )}
                                                    label={<Typography sx={{ fontSize: 13, fontWeight: 700 }}>{p.name}</Typography>}
                                                />
                                            ))}
                                    </Stack>
                                </Collapse>
                            </Box>
                        </Stack>
                    )}

                    {/* === 点炮 / 一炮多响 === */}
                    {draft.type === "dianpao" && (
                        <Stack spacing={1.4}>
                            <Box>
                                <Typography sx={{ fontSize: 13, fontWeight: 800, color: "#33445a", mb: 0.65 }}>
                                    1. 放炮者
                                </Typography>
                                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.8 }}>
                                    {players.map((p) => {
                                        const active = p.seat_index === draft.loserSeat;
                                        return (
                                            <Button
                                                key={p.seat_index}
                                                variant={active ? "contained" : "outlined"}
                                                color={active ? "error" : "inherit"}
                                                onClick={() => handleLoserChange(p.seat_index)}
                                                sx={{ justifyContent: "space-between", px: 1.15, py: 0.8, borderColor: active ? undefined : "#cbd5e1" }}
                                            >
                                                <Typography noWrap sx={{ fontWeight: 800, fontSize: 13 }}>
                                                    {p.seat_index + 1}号 · {p.name}
                                                </Typography>
                                                {active && dianpaoLiveTotal > 0 && (
                                                    <Typography sx={{ fontWeight: 900, fontSize: 12, ml: 0.5, flexShrink: 0 }}>
                                                        -{formatScore(dianpaoLiveTotal)}
                                                    </Typography>
                                                )}
                                            </Button>
                                        );
                                    })}
                                </Box>
                            </Box>

                            <Box>
                                <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 0.65 }}>
                                    <Typography sx={{ fontSize: 13, fontWeight: 800, color: "#33445a" }}>
                                        2. 勾选 1 名或多名赢家（支持一炮多响）
                                    </Typography>
                                    {dianpaoLiveTotal > 0 && (
                                        <Chip
                                            size="small"
                                            label={`放炮合计 -${formatScore(dianpaoLiveTotal)} 分`}
                                            sx={{ bgcolor: "#fee2e2", color: "#b42318", fontWeight: 900 }}
                                        />
                                    )}
                                </Stack>
                                <Stack spacing={0.85}>
                                    {players
                                        .filter((p) => p.seat_index !== draft.loserSeat)
                                        .map((p) => {
                                            const key = String(p.seat_index);
                                            const checked = Object.prototype.hasOwnProperty.call(draft.dianpaoWinners, key);
                                            const val = draft.dianpaoWinners[key] ?? "";
                                            const invalid = checked && val.trim() !== "" && !parseStrictPositiveInt(val).ok;
                                            return (
                                                <Paper
                                                    key={p.seat_index}
                                                    elevation={0}
                                                    sx={{
                                                        p: 0.9,
                                                        borderRadius: 2,
                                                        border: checked ? "1.5px solid #7c3aed" : "1px solid #dfe7f0",
                                                        bgcolor: checked ? "#faf5ff" : "#ffffff",
                                                    }}
                                                >
                                                    <Stack direction="row" alignItems="center" spacing={1}>
                                                        <Button
                                                            size="small"
                                                            variant={checked ? "contained" : "outlined"}
                                                            onClick={() => handleToggleDianpaoWinner(p.seat_index)}
                                                            sx={{
                                                                minWidth: 102,
                                                                justifyContent: "flex-start",
                                                                ...(checked
                                                                    ? { bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }
                                                                    : { borderColor: "#cbd5e1", color: "#33445a" }),
                                                            }}
                                                        >
                                                            <Typography noWrap sx={{ fontWeight: 800, fontSize: 13 }}>
                                                                {checked ? "✓ " : ""}{p.name}
                                                            </Typography>
                                                        </Button>
                                                        {checked ? (
                                                            <TextField
                                                                size="small"
                                                                placeholder="赢分（正整数）"
                                                                value={val}
                                                                onChange={(e) => setDraft((prev) => ({
                                                                    ...prev,
                                                                    dianpaoWinners: { ...prev.dianpaoWinners, [key]: e.target.value },
                                                                }))}
                                                                inputProps={{ inputMode: "numeric" }}
                                                                error={invalid}
                                                                helperText={invalid ? parseStrictPositiveInt(val).error : ""}
                                                                sx={{ flex: 1 }}
                                                            />
                                                        ) : (
                                                            <Typography sx={{ fontSize: 12, color: "#94a3b8" }}>点左侧选中赢家</Typography>
                                                        )}
                                                    </Stack>
                                                </Paper>
                                            );
                                        })}
                                </Stack>
                            </Box>
                        </Stack>
                    )}

                    {/* === 明杠 === */}
                    {draft.type === "ming_gang" && (
                        <Stack spacing={1.4}>
                            <Box>
                                <Typography sx={{ fontSize: 13, fontWeight: 800, color: "#33445a", mb: 0.65 }}>杠牌赢家</Typography>
                                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.8 }}>
                                    {players.map((p) => {
                                        const active = p.seat_index === draft.winnerSeat;
                                        return (
                                            <Button
                                                key={p.seat_index}
                                                variant={active ? "contained" : "outlined"}
                                                onClick={() => handleWinnerChange(p.seat_index)}
                                                sx={{
                                                    justifyContent: "flex-start",
                                                    px: 1.15,
                                                    py: 0.8,
                                                    ...(active
                                                        ? { bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }
                                                        : { borderColor: "#cbd5e1", color: "#102033" }),
                                                }}
                                            >
                                                <Typography noWrap sx={{ fontWeight: 800, fontSize: 13 }}>
                                                    {p.seat_index + 1}号 · {p.name}
                                                </Typography>
                                            </Button>
                                        );
                                    })}
                                </Box>
                            </Box>

                            <Box>
                                <Typography sx={{ fontSize: 13, fontWeight: 800, color: "#33445a", mb: 0.65 }}>点杠者（单付）</Typography>
                                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.8 }}>
                                    {players
                                        .filter((p) => p.seat_index !== draft.winnerSeat)
                                        .map((p) => {
                                            const active = p.seat_index === draft.payerSeat;
                                            return (
                                                <Button
                                                    key={p.seat_index}
                                                    variant={active ? "contained" : "outlined"}
                                                    color={active ? "error" : "inherit"}
                                                    onClick={() => setDraft((prev) => ({ ...prev, payerSeat: p.seat_index }))}
                                                    sx={{ justifyContent: "flex-start", px: 1.15, py: 0.8, borderColor: active ? undefined : "#cbd5e1" }}
                                                >
                                                    <Typography noWrap sx={{ fontWeight: 800, fontSize: 13 }}>
                                                        {p.seat_index + 1}号 · {p.name}
                                                    </Typography>
                                                </Button>
                                            );
                                        })}
                                </Box>
                            </Box>

                            <TextField
                                label="明杠分值（正整数）"
                                placeholder="例如：6"
                                value={draft.singleScore}
                                onChange={(e) => setDraft((prev) => ({ ...prev, singleScore: e.target.value }))}
                                inputProps={{ inputMode: "numeric" }}
                                error={Boolean(draft.singleScore.trim() && !parseStrictPositiveInt(draft.singleScore).ok)}
                                helperText={
                                    draft.singleScore.trim() && !parseStrictPositiveInt(draft.singleScore).ok
                                        ? parseStrictPositiveInt(draft.singleScore).error
                                        : `${seatName(draft.winnerSeat)} +S 分，${seatName(draft.payerSeat)} -S 分`
                                }
                                fullWidth
                            />
                        </Stack>
                    )}

                    {/* === 流局 === */}
                    {draft.type === "liuju" && (
                        <Alert severity="info" icon={<CheckCircleOutlineIcon />} sx={{ borderRadius: 2 }}>
                            <Typography sx={{ fontWeight: 900, fontSize: 13.5 }}>
                                {isMultiMode && queuedEvents.length === 0
                                    ? "流局（全 0 分）免全桌确认，直接入账"
                                    : "流局（0 分，全桌筹码不变）"}
                            </Typography>
                            <Typography sx={{ mt: 0.4, fontSize: 12.5, lineHeight: 1.6 }}>
                                {isMultiMode && queuedEvents.length === 0
                                    ? "仅含流局的一把会跳过提案直接记入流水；如误录，提交人或房主可直接撤销并留审计。若同时有查大叫/杠分，可点击下方「加入本把事件」再追加事件（将正常走全桌确认）。"
                                    : "记录一把荒庄流局（仅计入把数）。"}
                            </Typography>
                        </Alert>
                    )}

                    {/* === 自由录入（填 N-1 家自动补齐最后一家） === */}
                    {draft.type === "free_transfer" && (
                        <Stack spacing={1.1}>
                            <Typography sx={{ fontSize: 12.5, color: "#52657c" }}>
                                填任意 {seatCount - 1} 家的正负整数（如 <code>+20</code> 或 <code>-10</code>），最后一家自动补齐使总和为 0。
                            </Typography>
                            {players.map((p) => {
                                const idx = p.seat_index;
                                const isAuto = freeCalc.autoSeatIndex === idx;
                                const val = freeCalc.displayValues[idx] ?? draft.freeInputs[idx] ?? "";
                                const fieldErr = freeCalc.fieldErrors[idx] || "";
                                const isLocked = draft.freeLockedSeats.includes(idx);
                                return (
                                    <Paper
                                        key={idx}
                                        elevation={0}
                                        sx={{
                                            p: 0.9,
                                            borderRadius: 2,
                                            border: fieldErr ? "1.5px solid #ef4444" : isAuto ? "1.5px solid #16a34a" : "1px solid #dfe7f0",
                                            bgcolor: isAuto ? "#f0fdf4" : "#ffffff",
                                        }}
                                    >
                                        <Stack direction="row" alignItems="center" spacing={1}>
                                            <Box sx={{ minWidth: 88, maxWidth: 110 }}>
                                                <Typography noWrap sx={{ fontWeight: 900, fontSize: 13, color: "#102033" }}>
                                                    {p.name}
                                                </Typography>
                                                {isAuto ? (
                                                    <Chip
                                                        size="small"
                                                        icon={<AutoFixHighOutlinedIcon sx={{ fontSize: "12px !important" }} />}
                                                        label="自动补齐"
                                                        sx={{ height: 18, fontSize: 10, fontWeight: 800, bgcolor: "#dcfce7", color: "#166534", "& .MuiChip-label": { px: 0.5 } }}
                                                    />
                                                ) : (
                                                    <Typography sx={{ fontSize: 11, color: "#64748b" }}>{idx + 1}号位</Typography>
                                                )}
                                            </Box>
                                            <TextField
                                                size="small"
                                                placeholder={isAuto ? "自动计算" : "正负整数"}
                                                value={val}
                                                onChange={(e) => handleFreeInputChange(idx, e.target.value)}
                                                error={Boolean(fieldErr)}
                                                helperText={fieldErr}
                                                sx={{ flex: 1 }}
                                            />
                                            {isLocked && (
                                                <Tooltip title="取消锁定，让此位自动补齐">
                                                    <IconButton size="small" onClick={() => handleUnlockFreeSeat(idx)} aria-label={`让${p.name}自动补齐`}>
                                                        <LockOpenOutlinedIcon fontSize="small" />
                                                    </IconButton>
                                                </Tooltip>
                                            )}
                                        </Stack>
                                    </Paper>
                                );
                            })}
                            {freeCalc.valid ? (
                                <Alert severity="success" sx={{ py: 0.4, fontSize: 12.5 }}>
                                    零和校验通过（ΣΔ = 0）
                                </Alert>
                            ) : (
                                <Alert severity={freeCalc.sum !== 0 || Object.keys(freeCalc.fieldErrors).length > 0 || freeCalc.allZero ? "error" : "info"} sx={{ py: 0.4, fontSize: 12.5 }}>
                                    {freeCalc.error}
                                </Alert>
                            )}
                        </Stack>
                    )}

                    {/* 单笔备注 + 多事件追加按钮 */}
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ xs: "stretch", sm: "center" }}>
                        <TextField
                            size="small"
                            label="本笔事件说明（可选）"
                            placeholder="例如：清一色 / 抢杠"
                            value={draft.eventNote}
                            onChange={(e) => setDraft((prev) => ({ ...prev, eventNote: e.target.value }))}
                            inputProps={{ maxLength: 40 }}
                            sx={{ flex: 1 }}
                        />
                        <Button
                            size="small"
                            variant="outlined"
                            startIcon={<AddCircleOutlineIcon />}
                            disabled={!draftCalc.valid || queuedEvents.length >= MAX_EVENTS_PER_ROUND}
                            onClick={handleAddToQueue}
                            sx={{ flexShrink: 0, borderColor: "#c4b5fd", color: "#5b21b6", py: 0.9 }}
                        >
                            + 再加一笔事件
                        </Button>
                    </Stack>

                    {/* 整把备注 & 修改原因 */}
                    <TextField
                        size="small"
                        label="整把备注（可选）"
                        placeholder="例如：东一局 / 血战到底"
                        value={roundNote}
                        onChange={(e) => setRoundNote(e.target.value)}
                        inputProps={{ maxLength: 60 }}
                        fullWidth
                    />

                    {isEditMode && (
                        <TextField
                            size="small"
                            required
                            label="修改原因（必填，记入审计历史）"
                            placeholder="例如：少算 10 分 / 点炮对象选错了"
                            value={editReason}
                            onChange={(e) => setEditReason(e.target.value)}
                            inputProps={{ maxLength: 100 }}
                            error={editReason.length > 0 && !editReason.trim()}
                            helperText={!editReason.trim() ? "修改已入账牌局必须填写原因（1～100 字）" : ""}
                            fullWidth
                        />
                    )}

                    {/* 整把合计变动预览 */}
                    <Paper elevation={0} sx={{ p: 1.35, borderRadius: 2, bgcolor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 0.8 }}>
                            <Typography sx={{ fontSize: 12.5, fontWeight: 900, color: "#33445a" }}>
                                本把合计变动（{effectiveEvents.length} 笔事件）
                            </Typography>
                            {roundAggregate.valid ? (
                                <Chip size="small" label="ΣΔ = 0 ✓" sx={{ height: 20, fontSize: 11, fontWeight: 900, bgcolor: "#dcfce7", color: "#166534" }} />
                            ) : (
                                <Chip size="small" label="待完善" sx={{ height: 20, fontSize: 11, fontWeight: 800, bgcolor: "#fee2e2", color: "#b42318" }} />
                            )}
                        </Stack>

                        {!roundAggregate.valid ? (
                            <Typography sx={{ fontSize: 12.5, color: "#b42318", fontWeight: 700 }}>
                                {roundAggregate.error}
                            </Typography>
                        ) : (
                            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.75 }}>
                                {players.map((p) => {
                                    const delta = roundAggregate.deltas[p.seat_index] ?? 0;
                                    const nextChips = p.current_chips + delta;
                                    return (
                                        <Box
                                            key={p.seat_index}
                                            sx={{ px: 1, py: 0.75, borderRadius: 1.5, bgcolor: "#ffffff", border: "1px solid #e2e8f0" }}
                                        >
                                            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={0.5}>
                                                <Typography noWrap sx={{ fontSize: 12.5, fontWeight: 800, color: "#102033" }}>
                                                    {p.name}
                                                </Typography>
                                                <Typography
                                                    sx={{
                                                        fontSize: 13.5,
                                                        fontWeight: 900,
                                                        fontVariantNumeric: "tabular-nums",
                                                        color: delta > 0 ? "#197444" : delta < 0 ? "#c13f31" : "#64748b",
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    {formatSignedScore(delta)}
                                                </Typography>
                                            </Stack>
                                            {!isEditMode && (
                                                <Typography sx={{ mt: 0.2, fontSize: 11, color: nextChips < 0 ? "#c13f31" : "#64748b", fontVariantNumeric: "tabular-nums" }}>
                                                    筹码 {formatScore(p.current_chips)} → <strong>{formatScore(nextChips)}</strong>
                                                </Typography>
                                            )}
                                        </Box>
                                    );
                                })}
                            </Box>
                        )}
                    </Paper>
                </Stack>
            </DialogContent>

            <DialogActions sx={{ px: 2, py: 1.4 }}>
                <Button onClick={onClose} disabled={submitting}>取消</Button>
                <Button
                    variant="contained"
                    disabled={!canSubmit}
                    onClick={handleSubmit}
                    sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                >
                    {submitLabel}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
