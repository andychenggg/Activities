import { useMemo, useState } from "react";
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
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import EastRoundedIcon from "@mui/icons-material/EastRounded";
import ReplayOutlinedIcon from "@mui/icons-material/ReplayOutlined";
import {
    buildMahjongTransferPlan,
    buildSettlementCopyText,
    computeTableConservation,
    formatDateTime,
    formatScore,
    formatSignedScore,
} from "../../utils/mahjongScore";

/**
 * 终局结算页与实时平账预演（对齐 PLAN §1 / §3.2 / §8.2 / AC-22 / AC-32）：
 * - 纯筹码/纯分数展示，绝不出现任何货币/金额/汇率换算，不做 PNG 结算图导出
 * - 直接复用 client/src/utils/accountingSettlement.js 的 buildTransferPlan 计算最少笔数平账方案
 * - 结算后房主支持点击「重新打开牌局」（reopen_game，带二次确认与可选原因，审计记录 game_reopened）
 */
export default function MahjongSettlementView({
    snapshot,
    isPreview = false,
    onReopenGame,
}) {
    const [copied, setCopied] = useState(false);
    const [copyError, setCopyError] = useState("");
    const [reopenOpen, setReopenOpen] = useState(false);
    const [reopenReason, setReopenReason] = useState("");
    const [reopening, setReopening] = useState(false);
    const [reopenError, setReopenError] = useState("");

    const { game, viewer, players = [], rounds = [] } = snapshot;
    const isSettled = game.status === "settled";
    const committedRounds = rounds.filter((r) => r.status === "committed").length;
    const conservation = snapshot.conservation || computeTableConservation(players);

    const sortedPlayers = useMemo(
        () => [...players].sort((a, b) => b.net_profit - a.net_profit || a.seat_index - b.seat_index),
        [players]
    );

    // 直接使用 buildTransferPlan（与服务端 settlement.transfers 严格一致）
    const transfers = useMemo(() => buildMahjongTransferPlan(players), [players]);

    const handleCopyText = async () => {
        setCopyError("");
        try {
            await navigator.clipboard.writeText(buildSettlementCopyText(snapshot));
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2200);
        } catch {
            setCopyError("复制失败，请手动截屏或稍后重试。");
        }
    };

    const handleConfirmReopen = async () => {
        if (!onReopenGame || reopening) return;
        setReopening(true);
        setReopenError("");
        try {
            await onReopenGame(reopenReason.trim());
            setReopenOpen(false);
            setReopenReason("");
        } catch (err) {
            setReopenError(err?.response?.data?.error || err?.message || "重新打开牌局失败，请稍后重试。");
        } finally {
            setReopening(false);
        }
    };

    return (
        <Stack spacing={2}>
            {/* 终局摘要头（仅终局展示深紫渐变卡片，预演态展示简洁说明） */}
            {!isPreview && (
                <Paper
                    elevation={0}
                    sx={{
                        p: 2,
                        borderRadius: 2.5,
                        color: "#ffffff",
                        background: "linear-gradient(135deg, #2e1065 0%, #5b21b6 55%, #7c3aed 100%)",
                    }}
                >
                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                        <Typography sx={{ fontSize: 11.5, fontWeight: 900, letterSpacing: "0.06em", color: "#e9d5ff" }}>
                            MAHJONG SETTLEMENT · 纯分数平账
                        </Typography>
                        <Chip
                            size="small"
                            label="已结算"
                            sx={{ height: 22, fontWeight: 900, bgcolor: "rgba(255,255,255,0.2)", color: "#fff" }}
                        />
                    </Stack>
                    <Typography sx={{ mt: 0.6, fontSize: 21, fontWeight: 900, lineHeight: 1.3 }}>
                        {game.name}
                    </Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 12.5, color: "#ede9fe" }}>
                        结算时间：{formatDateTime(game.settled_at || game.updated_at)} · 共 {committedRounds} 把有效 · {players.length} 人 · 统一带入 {formatScore(game.initial_buy_in)} 分
                    </Typography>
                    <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
                        <Button
                            size="small"
                            variant="contained"
                            startIcon={<ContentCopyOutlinedIcon />}
                            onClick={handleCopyText}
                            sx={{ bgcolor: "#ffffff", color: "#5b21b6", "&:hover": { bgcolor: "#f5f3ff" } }}
                        >
                            {copied ? "文字结算单已复制 ✓" : "复制文字结算单"}
                        </Button>
                        {isSettled && viewer?.can_manage && onReopenGame && (
                            <Button
                                size="small"
                                variant="outlined"
                                startIcon={<ReplayOutlinedIcon />}
                                onClick={() => {
                                    setReopenReason("");
                                    setReopenError("");
                                    setReopenOpen(true);
                                }}
                                sx={{ borderColor: "rgba(255,255,255,0.55)", color: "#ffffff", "&:hover": { borderColor: "#fff", bgcolor: "rgba(255,255,255,0.12)" } }}
                            >
                                重新打开牌局
                            </Button>
                        )}
                    </Stack>
                </Paper>
            )}

            {copyError && <Alert severity="warning" onClose={() => setCopyError("")}>{copyError}</Alert>}

            {/* 守恒校验条 */}
            <Paper
                elevation={0}
                sx={{
                    px: 1.4,
                    py: 1,
                    borderRadius: 2,
                    bgcolor: conservation.balanced ? "#f0fdf4" : "#fef2f2",
                    border: `1px solid ${conservation.balanced ? "#bbf7d0" : "#fecaca"}`,
                }}
            >
                <Stack direction="row" alignItems="center" spacing={0.75}>
                    <CheckCircleOutlineIcon sx={{ fontSize: 18, color: conservation.balanced ? "#16a34a" : "#dc2626" }} />
                    <Typography sx={{ fontSize: 12.5, fontWeight: 800, color: conservation.balanced ? "#166534" : "#991b1b" }}>
                        {conservation.balanced ? "零和守恒校验通过" : "守恒待核对"}：总筹码 {formatScore(conservation.total_chips)} = 总投入 {formatScore(conservation.total_buy_in)} · 净胜负和 {formatScore(conservation.net_sum)}
                    </Typography>
                </Stack>
            </Paper>

            {/* 最少笔数纯分数平账方案 */}
            <Paper elevation={0} sx={{ p: 1.65, borderRadius: 2.5, border: "1px solid #dfe7f0", bgcolor: "#ffffff" }}>
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 1.1 }}>
                    <Box>
                        <Typography sx={{ fontSize: 15.5, fontWeight: 900, color: "#102033" }}>
                            最少笔数平账方案（纯分数）
                        </Typography>
                        <Typography sx={{ fontSize: 12, color: "#64748b", mt: 0.2 }}>
                            {isPreview ? "按当前已入账结果实时预演，最多只需 " + Math.max(players.length - 1, 0) + " 笔划转" : "按每人净胜负生成的最少分数划转方案，不含任何金额换算"}
                        </Typography>
                    </Box>
                    {isPreview && (
                        <Button size="small" startIcon={<ContentCopyOutlinedIcon />} onClick={handleCopyText} sx={{ flexShrink: 0, color: "#6d28d9" }}>
                            {copied ? "已复制" : "复制"}
                        </Button>
                    )}
                </Stack>

                {transfers.length === 0 ? (
                    <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: "#f0fdf4", border: "1px solid #bbf7d0", textAlign: "center" }}>
                        <Typography sx={{ fontSize: 13.5, fontWeight: 800, color: "#166534" }}>
                            ✓ 全员净胜负均为 0 分，无需互相划转
                        </Typography>
                    </Box>
                ) : (
                    <Stack spacing={0.85}>
                        {transfers.map((t, idx) => (
                            <Box
                                key={`${t.from}-${t.to}-${idx}`}
                                sx={{
                                    px: 1.35,
                                    py: 1.05,
                                    borderRadius: 2,
                                    bgcolor: idx % 2 === 0 ? "#faf5ff" : "#f8fafc",
                                    border: "1px solid #e9d5ff",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 1,
                                }}
                            >
                                <Stack direction="row" alignItems="center" spacing={0.75} sx={{ minWidth: 0 }}>
                                    <Chip size="small" label={`${idx + 1}`} sx={{ height: 20, minWidth: 20, fontSize: 11, fontWeight: 900, bgcolor: "#ede9fe", color: "#5b21b6", "& .MuiChip-label": { px: 0.6 } }} />
                                    <Typography noWrap sx={{ fontSize: 14, fontWeight: 900, color: "#c13f31" }}>
                                        {t.from}
                                    </Typography>
                                    <EastRoundedIcon sx={{ fontSize: 17, color: "#7c3aed", flexShrink: 0 }} />
                                    <Typography noWrap sx={{ fontSize: 14, fontWeight: 900, color: "#197444" }}>
                                        {t.to}
                                    </Typography>
                                </Stack>
                                <Typography sx={{ fontSize: 16, fontWeight: 900, fontVariantNumeric: "tabular-nums", color: "#5b21b6", flexShrink: 0 }}>
                                    {formatScore(t.amount)} 分
                                </Typography>
                            </Box>
                        ))}
                    </Stack>
                )}
            </Paper>

            {/* 每人战绩明细 */}
            <Paper elevation={0} sx={{ p: 1.65, borderRadius: 2.5, border: "1px solid #dfe7f0", bgcolor: "#ffffff" }}>
                <Typography sx={{ fontSize: 15, fontWeight: 900, color: "#102033", mb: 1.1 }}>
                    每人筹码与净胜负
                </Typography>
                <Stack spacing={0.9}>
                    {sortedPlayers.map((p, idx) => {
                        const netColor = p.net_profit > 0 ? "#197444" : p.net_profit < 0 ? "#c13f31" : "#52657c";
                        const isNeg = p.current_chips < 0;
                        return (
                            <Box
                                key={p.seat_index}
                                sx={{
                                    p: 1.2,
                                    borderRadius: 2,
                                    border: "1px solid #edf2f7",
                                    bgcolor: isNeg ? "#fef2f2" : "#fafbfc",
                                }}
                            >
                                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                                    <Stack direction="row" alignItems="center" spacing={0.75} sx={{ minWidth: 0 }}>
                                        <Chip
                                            size="small"
                                            label={`#${idx + 1}`}
                                            sx={{
                                                height: 22,
                                                fontSize: 11.5,
                                                fontWeight: 900,
                                                bgcolor: idx === 0 ? "#ede9fe" : "#f1f5f9",
                                                color: idx === 0 ? "#5b21b6" : "#475569",
                                            }}
                                        />
                                        <Typography noWrap sx={{ fontSize: 15, fontWeight: 900, color: "#102033" }}>
                                            {p.name}
                                        </Typography>
                                        {p.is_offline_seat && (
                                            <Chip size="small" label="线下" sx={{ height: 18, fontSize: 10, bgcolor: "#e2e8f0", color: "#475569" }} />
                                        )}
                                    </Stack>
                                    <Box sx={{ textAlign: "right", flexShrink: 0 }}>
                                        <Typography sx={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>净胜负</Typography>
                                        <Typography sx={{ fontSize: 17, fontWeight: 900, fontVariantNumeric: "tabular-nums", color: netColor, lineHeight: 1.2 }}>
                                            {formatSignedScore(p.net_profit)} 分
                                        </Typography>
                                    </Box>
                                </Stack>

                                <Box
                                    sx={{
                                        mt: 0.9,
                                        pt: 0.8,
                                        borderTop: "1px dashed #e2e8f0",
                                        display: "grid",
                                        gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                                        gap: 0.5,
                                        textAlign: "center",
                                    }}
                                >
                                    <Box>
                                        <Typography sx={{ fontSize: 10.5, color: "#64748b" }}>初始带入</Typography>
                                        <Typography sx={{ fontSize: 12.5, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{formatScore(p.initial_buy_in)}</Typography>
                                    </Box>
                                    <Box>
                                        <Typography sx={{ fontSize: 10.5, color: "#64748b" }}>累计补码</Typography>
                                        <Typography sx={{ fontSize: 12.5, fontWeight: 800, fontVariantNumeric: "tabular-nums", color: p.rebuy_total > 0 ? "#b45309" : "#64748b" }}>
                                            {formatScore(p.rebuy_total)}
                                        </Typography>
                                    </Box>
                                    <Box>
                                        <Typography sx={{ fontSize: 10.5, color: "#64748b" }}>总投入</Typography>
                                        <Typography sx={{ fontSize: 12.5, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{formatScore(p.total_buy_in)}</Typography>
                                    </Box>
                                    <Box>
                                        <Typography sx={{ fontSize: 10.5, color: isNeg ? "#b42318" : "#64748b" }}>最终筹码</Typography>
                                        <Typography sx={{ fontSize: 12.5, fontWeight: 900, fontVariantNumeric: "tabular-nums", color: isNeg ? "#c13f31" : "#102033" }}>
                                            {formatScore(p.current_chips)}
                                        </Typography>
                                    </Box>
                                </Box>
                            </Box>
                        );
                    })}
                </Stack>
            </Paper>

            {/* 房主重新打开牌局二次确认弹窗（PLAN §3.2 & AC-32） */}
            <Dialog open={reopenOpen} onClose={() => !reopening && setReopenOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>重新打开已结算牌局？</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.25} sx={{ pt: 0.5 }}>
                        <Typography sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.65 }}>
                            重新打开后，牌局将恢复为「进行中」，可以继续录把、补码或修改记录，之后再次结算时平账方案会按最新账本重新计算。本次操作会记入审计历史（<code>game_reopened</code>）。
                        </Typography>
                        {reopenError && <Alert severity="error">{reopenError}</Alert>}
                        <TextField
                            size="small"
                            label="重开原因（可选）"
                            placeholder="例如：漏记最后一把 / 再加打一圈"
                            value={reopenReason}
                            onChange={(e) => setReopenReason(e.target.value)}
                            inputProps={{ maxLength: 100 }}
                            fullWidth
                        />
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setReopenOpen(false)} disabled={reopening}>取消</Button>
                    <Button
                        variant="contained"
                        color="warning"
                        disabled={reopening}
                        onClick={handleConfirmReopen}
                    >
                        {reopening ? "重开中..." : "确认重新打开"}
                    </Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
}
