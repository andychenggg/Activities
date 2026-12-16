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
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import GavelOutlinedIcon from "@mui/icons-material/GavelOutlined";
import {
    describeMahjongEvent,
    formatShortTime,
    formatSignedScore,
    isPureLiujuRound,
} from "../../utils/mahjongScore";

/**
 * 逐把流水标签页（对齐 PLAN §3.4 / §8.2）：
 * - 倒序展示每一把的事件明细、各家分值变动、版本标记（v2+）、已撤销标记、房主代确认留痕与免确认流局标识
 * - 支持发起修改（edit_round）与撤销（void_round，必填原因）
 * - B 模式下纯流局（全 0）允许提交人或房主直接撤销，无需全桌确认
 */
export default function MahjongLedgerTab({
    rounds = [],
    players = [],
    viewer,
    recordMode = "host_only",
    gameStatus = "active",
    hasPendingProposal = false,
    onEditRound,
    onVoidRound,
}) {
    const [filter, setFilter] = useState("all"); // "all" | "committed" | "voided"
    const [voidTarget, setVoidTarget] = useState(null);
    const [voidReason, setVoidReason] = useState("");
    const [voiding, setVoiding] = useState(false);
    const [voidError, setVoidError] = useState("");

    const isActive = gameStatus === "active";
    const isMultiMode = recordMode === "multi_confirm";
    const canAct = isActive && Boolean(viewer?.can_act);
    const seatName = (idx) => players.find((p) => p.seat_index === idx)?.name || `${Number(idx) + 1}号位`;

    const reversedRounds = [...rounds].sort((a, b) => b.round_number - a.round_number);
    const visibleRounds = reversedRounds.filter((r) => {
        if (filter === "committed") return r.status === "committed";
        if (filter === "voided") return r.status === "voided";
        return true;
    });

    const handleConfirmVoid = async () => {
        if (!voidTarget || !voidReason.trim() || voiding) return;
        setVoiding(true);
        setVoidError("");
        try {
            await onVoidRound({ roundId: voidTarget.id, reason: voidReason.trim() });
            setVoidTarget(null);
            setVoidReason("");
        } catch (err) {
            setVoidError(err?.response?.data?.error || err?.message || "撤销失败，请稍后重试。");
        } finally {
            setVoiding(false);
        }
    };

    const voidTargetIsDirectLiuju = Boolean(isMultiMode && voidTarget && isPureLiujuRound(voidTarget));

    return (
        <Stack spacing={1.5}>
            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} flexWrap="wrap" useFlexGap>
                <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#33445a" }}>
                    共 {rounds.length} 把（有效 {rounds.filter((r) => r.status === "committed").length} 把）
                </Typography>
                <ToggleButtonGroup
                    exclusive
                    size="small"
                    value={filter}
                    onChange={(_, val) => val && setFilter(val)}
                    sx={{ "& .MuiToggleButton-root": { py: 0.35, px: 1.1, fontSize: 12, fontWeight: 800 } }}
                >
                    <ToggleButton value="all">全部</ToggleButton>
                    <ToggleButton value="committed">有效</ToggleButton>
                    <ToggleButton value="voided">已撤销</ToggleButton>
                </ToggleButtonGroup>
            </Stack>

            {visibleRounds.length === 0 ? (
                <Paper elevation={0} sx={{ p: 4, textAlign: "center", borderRadius: 2.5, border: "1px dashed #cbd5e1", bgcolor: "#ffffff" }}>
                    <Typography sx={{ fontSize: 14, fontWeight: 800, color: "#64748b" }}>
                        {rounds.length === 0 ? "还没有记分流水" : "当前筛选下暂无记录"}
                    </Typography>
                    {rounds.length === 0 && canAct && (
                        <Typography sx={{ mt: 0.5, fontSize: 12.5, color: "#94a3b8" }}>
                            点击底部「记一把」开始记录第一把牌。
                        </Typography>
                    )}
                </Paper>
            ) : (
                <Stack spacing={1.15}>
                    {visibleRounds.map((round) => {
                        const isVoided = round.status === "voided";
                        const pureLiuju = Boolean(round.is_liuju ?? isPureLiujuRound(round));
                        const canDirectVoidLiuju = isMultiMode
                            && pureLiuju
                            && Boolean(round.can_direct_void ?? (viewer?.can_manage || viewer?.seat_index === round.created_by_seat));
                        const canEditThis = canAct && !isVoided && !pureLiuju;
                        const canVoidThis = canAct && !isVoided && (!isMultiMode || !pureLiuju || canDirectVoidLiuju);

                        return (
                            <Paper
                                key={round.id}
                                elevation={0}
                                sx={{
                                    p: 1.4,
                                    borderRadius: 2.5,
                                    border: "1px solid #dfe7f0",
                                    bgcolor: isVoided ? "#f8fafc" : "#ffffff",
                                    opacity: isVoided ? 0.78 : 1,
                                }}
                            >
                                <Stack spacing={0.9}>
                                    {/* 顶行：把号 + 状态标签 + 时间 */}
                                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={0.75} flexWrap="wrap" useFlexGap>
                                        <Stack direction="row" alignItems="center" spacing={0.55} flexWrap="wrap" useFlexGap>
                                            <Chip
                                                size="small"
                                                label={`第 ${round.round_number} 把`}
                                                sx={{ height: 22, fontSize: 11.5, fontWeight: 900, bgcolor: isVoided ? "#e2e8f0" : "#ede9fe", color: isVoided ? "#64748b" : "#5b21b6" }}
                                            />
                                            {round.version > 1 && (
                                                <Chip size="small" label={`已修改 v${round.version}`} sx={{ height: 20, fontSize: 10.5, fontWeight: 800, bgcolor: "#fffbeb", color: "#b45309" }} />
                                            )}
                                            {isVoided && (
                                                <Chip size="small" label="已撤销" sx={{ height: 20, fontSize: 10.5, fontWeight: 900, bgcolor: "#fee2e2", color: "#b42318" }} />
                                            )}
                                            {pureLiuju && !isVoided && (
                                                <Chip size="small" label={isMultiMode ? "流局·免确认" : "流局"} sx={{ height: 20, fontSize: 10.5, fontWeight: 800, bgcolor: "#e0f2fe", color: "#0369a1" }} />
                                            )}
                                            {round.has_proxy_confirm && (
                                                <Chip
                                                    size="small"
                                                    icon={<GavelOutlinedIcon sx={{ fontSize: "12px !important", color: "#92400e !important" }} />}
                                                    label="含房主代确认"
                                                    sx={{ height: 20, fontSize: 10.5, fontWeight: 800, bgcolor: "#fef3c7", color: "#92400e" }}
                                                />
                                            )}
                                        </Stack>
                                        <Typography sx={{ fontSize: 11.5, color: "#64748b" }}>
                                            {round.created_by_name || seatName(round.created_by_seat)} · {formatShortTime(round.created_at)}
                                        </Typography>
                                    </Stack>

                                    {/* 事件明细 */}
                                    <Stack spacing={0.35}>
                                        {(round.events || []).map((ev, idx) => (
                                            <Typography
                                                key={idx}
                                                sx={{
                                                    fontSize: 13,
                                                    fontWeight: 700,
                                                    color: isVoided ? "#64748b" : "#102033",
                                                    textDecoration: isVoided ? "line-through" : "none",
                                                }}
                                            >
                                                {round.events.length > 1 ? `${idx + 1}. ` : ""}{describeMahjongEvent(ev, players)}
                                            </Typography>
                                        ))}
                                        {round.note && (
                                            <Typography sx={{ fontSize: 12, color: "#64748b" }}>
                                                整把备注：{round.note}
                                            </Typography>
                                        )}
                                    </Stack>

                                    {/* 各家分值变动 */}
                                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.6 }}>
                                        {players.map((p) => {
                                            const delta = round.deltas?.[p.seat_index] ?? 0;
                                            return (
                                                <Box
                                                    key={p.seat_index}
                                                    sx={{
                                                        px: 0.9,
                                                        py: 0.45,
                                                        borderRadius: 1.5,
                                                        bgcolor: "#f8fafc",
                                                        display: "flex",
                                                        alignItems: "center",
                                                        justifyContent: "space-between",
                                                        gap: 0.5,
                                                    }}
                                                >
                                                    <Typography noWrap sx={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>
                                                        {p.name}
                                                    </Typography>
                                                    <Typography
                                                        sx={{
                                                            fontSize: 13,
                                                            fontWeight: 900,
                                                            fontVariantNumeric: "tabular-nums",
                                                            textDecoration: isVoided ? "line-through" : "none",
                                                            color: isVoided ? "#94a3b8" : delta > 0 ? "#197444" : delta < 0 ? "#c13f31" : "#64748b",
                                                            flexShrink: 0,
                                                        }}
                                                    >
                                                        {formatSignedScore(delta)}
                                                    </Typography>
                                                </Box>
                                            );
                                        })}
                                    </Box>

                                    {/* 代确认详情留痕 */}
                                    {round.has_proxy_confirm && Array.isArray(round.proxy_confirmations) && round.proxy_confirmations.length > 0 && (
                                        <Box sx={{ px: 1, py: 0.6, borderRadius: 1.5, bgcolor: "#fffbeb", border: "1px solid #fde68a" }}>
                                            <Typography sx={{ fontSize: 11.5, color: "#92400e", lineHeight: 1.5 }}>
                                                <strong>房主代确认留痕：</strong>
                                                {round.proxy_confirmations
                                                    .map((item) => `${seatName(item.seat_index)}（${item.proxy_reason || "代确认"}）`)
                                                    .join("、")}
                                            </Typography>
                                        </Box>
                                    )}

                                    {/* 已撤销原因 */}
                                    {isVoided && round.void_reason && (
                                        <Typography sx={{ fontSize: 12, color: "#b42318" }}>
                                            撤销原因：{round.void_reason}
                                        </Typography>
                                    )}

                                    {/* 修改 / 撤销操作 */}
                                    {(canEditThis || canVoidThis) && (
                                        <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ pt: 0.35 }}>
                                            {canEditThis && (
                                                <Button
                                                    size="small"
                                                    variant="outlined"
                                                    startIcon={<EditOutlinedIcon sx={{ fontSize: 15 }} />}
                                                    disabled={hasPendingProposal}
                                                    onClick={() => onEditRound?.(round)}
                                                    sx={{ minHeight: 28, fontSize: 12, borderColor: "#cbd5e1", color: "#33445a" }}
                                                >
                                                    {isMultiMode ? "申请修改" : "修改"}
                                                </Button>
                                            )}
                                            {canVoidThis && (
                                                <Button
                                                    size="small"
                                                    variant="outlined"
                                                    color="error"
                                                    startIcon={<DeleteOutlineOutlinedIcon sx={{ fontSize: 15 }} />}
                                                    disabled={hasPendingProposal && !canDirectVoidLiuju}
                                                    onClick={() => {
                                                        setVoidReason(pureLiuju ? "误录流局" : "");
                                                        setVoidError("");
                                                        setVoidTarget(round);
                                                    }}
                                                    sx={{ minHeight: 28, fontSize: 12 }}
                                                >
                                                    {canDirectVoidLiuju ? "撤销流局" : isMultiMode ? "申请撤销" : "撤销"}
                                                </Button>
                                            )}
                                        </Stack>
                                    )}
                                </Stack>
                            </Paper>
                        );
                    })}
                </Stack>
            )}

            {/* 撤销把原因弹窗 */}
            <Dialog open={Boolean(voidTarget)} onClose={() => !voiding && setVoidTarget(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>
                    {voidTargetIsDirectLiuju ? `直接撤销第 ${voidTarget?.round_number} 把流局` : `撤销第 ${voidTarget?.round_number} 把`}
                </DialogTitle>
                <DialogContent>
                    <Stack spacing={1.25} sx={{ pt: 0.5 }}>
                        <Typography sx={{ fontSize: 13, color: "#52657c", lineHeight: 1.6 }}>
                            {voidTargetIsDirectLiuju
                                ? "流局撤销无需全桌确认，确认后立即置为已撤销并写入审计记录。"
                                : isMultiMode
                                    ? "撤销已入账的把需要全桌确认；全员确认前原把分值与筹码不变。"
                                    : "撤销后该把标记为已撤销，全桌筹码自动回退并写入审计历史。"}
                        </Typography>
                        {voidError && <Alert severity="error">{voidError}</Alert>}
                        <TextField
                            autoFocus
                            size="small"
                            required
                            label="撤销原因（必填）"
                            placeholder="例如：录重了 / 该把作废"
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
                        onClick={handleConfirmVoid}
                    >
                        {voiding ? "提交中..." : voidTargetIsDirectLiuju ? "确认直接撤销" : isMultiMode ? "发起撤销提案" : "确认撤销"}
                    </Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
}
