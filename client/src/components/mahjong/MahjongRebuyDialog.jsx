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
    IconButton,
    Paper,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { formatScore, parseStrictPositiveInt } from "../../utils/mahjongScore";

/**
 * 麻将补码弹窗（对齐 PLAN §6.2 & §8.2）：
 * - A 模式：房主直接补码立即入账；B 模式：玩家可为自己补码，房主可为任意座位（含掉线/线下）代发起，需全桌确认
 * - 负余额玩家自动置顶推荐，默认金额 = 牌桌统一初始带入额 initial_buy_in，支持自定义正整数
 * - 生效后 total_buy_in 与 current_chips 同步增加，net_profit 不变
 */
export default function MahjongRebuyDialog({
    open,
    onClose,
    players = [],
    viewer,
    initialBuyIn = 100,
    recordMode = "host_only",
    defaultSeatIndex = null,
    mode = "create", // "create" | "update_proposal"
    initialAmount = null,
    initialNote = "",
    proposalVersion = null,
    onSubmit,
}) {
    const canChooseAnySeat = Boolean(viewer?.can_manage);
    const selectablePlayers = useMemo(() => {
        const list = canChooseAnySeat
            ? [...players]
            : players.filter((p) => p.seat_index === viewer?.seat_index);
        // 负余额玩家置顶推荐
        return list.sort((a, b) => Number(b.is_negative) - Number(a.is_negative) || a.seat_index - b.seat_index);
    }, [players, viewer, canChooseAnySeat]);

    const [seatIndex, setSeatIndex] = useState(0);
    const [amountRaw, setAmountRaw] = useState(String(initialBuyIn));
    const [note, setNote] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!open) return;
        const preferred = defaultSeatIndex !== null && selectablePlayers.some((p) => p.seat_index === defaultSeatIndex)
            ? defaultSeatIndex
            : (selectablePlayers[0]?.seat_index ?? 0);
        setSeatIndex(preferred);
        setAmountRaw(String(initialAmount || initialBuyIn || 100));
        setNote(initialNote || "");
        setError("");
    }, [open, defaultSeatIndex, selectablePlayers, initialBuyIn, initialAmount, initialNote]);

    const selectedPlayer = selectablePlayers.find((p) => p.seat_index === seatIndex);
    const parsedAmount = parseStrictPositiveInt(amountRaw);
    const canSubmit = Boolean(selectedPlayer && parsedAmount.ok && !submitting);

    const handleSubmit = async () => {
        if (!canSubmit) return;
        setSubmitting(true);
        setError("");
        try {
            await onSubmit({
                seatIndex: selectedPlayer.seat_index,
                amount: parsedAmount.value,
                note: note.trim(),
            });
            onClose?.();
        } catch (err) {
            setError(err?.response?.data?.error || err?.message || "补码提交失败，请稍后重试。");
        } finally {
            setSubmitting(false);
        }
    };

    const isMultiMode = recordMode === "multi_confirm";
    const isUpdateProposal = mode === "update_proposal";

    return (
        <Dialog open={open} onClose={() => !submitting && onClose?.()} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: 2.5 } }}>
            <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 900, py: 1.5 }}>
                <Typography component="span" sx={{ fontWeight: 900, fontSize: 17 }}>
                    {isUpdateProposal
                        ? `修改待确认补码（当前 v${proposalVersion || 1}）`
                        : isMultiMode
                            ? "发起补码提案"
                            : "一键补码"}
                </Typography>
                <IconButton size="small" onClick={onClose} disabled={submitting} aria-label="关闭">
                    <CloseIcon fontSize="small" />
                </IconButton>
            </DialogTitle>
            <DialogContent dividers>
                <Stack spacing={1.65}>
                    <Alert severity="info" sx={{ py: 0.5, fontSize: 12.5 }}>
                        {isUpdateProposal
                            ? `原地修改后提案版本号将升至 v${Number(proposalVersion || 1) + 1}，并清空除发起人与线下席位外的确认投票。`
                            : isMultiMode
                                ? "补码提交后需全桌确认入账。生效后该玩家的累计投入与当前筹码同步增加，净胜负不变。"
                                : "补码后该玩家的累计投入与当前筹码同步增加，净胜负保持不变，并记入审计历史。"}
                    </Alert>
                    {error && <Alert severity="error">{error}</Alert>}

                    <Box>
                        <Typography sx={{ fontSize: 13, fontWeight: 800, color: "#33445a", mb: 0.7 }}>
                            {canChooseAnySeat ? "选择补码玩家（负余额置顶）" : "补码玩家"}
                        </Typography>
                        <Box sx={{ display: "grid", gridTemplateColumns: selectablePlayers.length > 1 ? "repeat(2, minmax(0, 1fr))" : "1fr", gap: 0.8 }}>
                            {selectablePlayers.map((p) => {
                                const active = p.seat_index === seatIndex;
                                return (
                                    <Button
                                        key={p.seat_index}
                                        variant={active ? "contained" : "outlined"}
                                        onClick={() => setSeatIndex(p.seat_index)}
                                        sx={{
                                            flexDirection: "column",
                                            alignItems: "flex-start",
                                            px: 1.15,
                                            py: 0.85,
                                            ...(active
                                                ? { bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }
                                                : { borderColor: p.is_negative ? "#fca5a5" : "#cbd5e1", color: "#102033" }),
                                        }}
                                    >
                                        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ width: "100%" }} spacing={0.5}>
                                            <Typography noWrap sx={{ fontWeight: 900, fontSize: 13 }}>
                                                {p.name}
                                            </Typography>
                                            {p.is_negative && (
                                                <Chip
                                                    size="small"
                                                    label="负"
                                                    sx={{ height: 17, fontSize: 10, fontWeight: 900, bgcolor: active ? "rgba(255,255,255,0.22)" : "#fee2e2", color: active ? "#fff" : "#b42318", "& .MuiChip-label": { px: 0.5 } }}
                                                />
                                            )}
                                        </Stack>
                                        <Typography sx={{ fontSize: 11, opacity: 0.85 }}>
                                            筹码 {formatScore(p.current_chips)} 分
                                        </Typography>
                                    </Button>
                                );
                            })}
                        </Box>
                    </Box>

                    <TextField
                        label="补码分值（正整数）"
                        value={amountRaw}
                        onChange={(e) => setAmountRaw(e.target.value)}
                        inputProps={{ inputMode: "numeric" }}
                        error={Boolean(amountRaw.trim() && !parsedAmount.ok)}
                        helperText={amountRaw.trim() && !parsedAmount.ok
                            ? parsedAmount.error
                            : `默认等于本桌统一带入额 ${formatScore(initialBuyIn)} 分，可自行修改`}
                        fullWidth
                    />

                    {initialBuyIn > 0 && (
                        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                            {[1, 2].map((mult) => (
                                <Button
                                    key={mult}
                                    size="small"
                                    variant="outlined"
                                    onClick={() => setAmountRaw(String(initialBuyIn * mult))}
                                    sx={{ borderColor: "#ddd6fe", color: "#5b21b6", fontSize: 12 }}
                                >
                                    {mult === 1 ? `一手带入 (${formatScore(initialBuyIn)})` : `两手带入 (${formatScore(initialBuyIn * 2)})`}
                                </Button>
                            ))}
                        </Stack>
                    )}

                    <TextField
                        size="small"
                        label="备注（可选）"
                        placeholder="例如：补一手"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        inputProps={{ maxLength: 60 }}
                        fullWidth
                    />

                    {selectedPlayer && parsedAmount.ok && (
                        <Paper elevation={0} sx={{ p: 1.2, borderRadius: 2, bgcolor: "#faf5ff", border: "1px solid #ddd6fe" }}>
                            <Typography sx={{ fontSize: 12.5, fontWeight: 900, color: "#5b21b6" }}>
                                补码后预览（{selectedPlayer.name}）
                            </Typography>
                            <Typography sx={{ mt: 0.35, fontSize: 12.5, color: "#33445a" }}>
                                当前筹码：{formatScore(selectedPlayer.current_chips)} → <strong>{formatScore(selectedPlayer.current_chips + parsedAmount.value)} 分</strong>
                            </Typography>
                            <Typography sx={{ fontSize: 12.5, color: "#33445a" }}>
                                累计投入：{formatScore(selectedPlayer.total_buy_in)} → <strong>{formatScore(selectedPlayer.total_buy_in + parsedAmount.value)} 分</strong>（净胜负不变）
                            </Typography>
                        </Paper>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 2.5, py: 1.4 }}>
                <Button onClick={onClose} disabled={submitting}>取消</Button>
                <Button
                    variant="contained"
                    disabled={!canSubmit}
                    onClick={handleSubmit}
                    sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                >
                    {submitting
                        ? "提交中..."
                        : isUpdateProposal
                            ? `保存修改（升级至 v${Number(proposalVersion || 1) + 1}）`
                            : isMultiMode
                                ? "提交补码待确认"
                                : "确认补码"}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
