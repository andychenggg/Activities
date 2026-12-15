import { Box, Button, Chip, Paper, Stack, Typography } from "@mui/material";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import { formatScore, formatSignedScore } from "../../utils/mahjongScore";

/**
 * 麻将牌桌玩家筹码卡片（390×664 手机竖屏双列友好）：
 * - 明确分开展示「当前筹码（余额）」与「净胜负（净输赢）」，并标出初始带入与累计补码
 * - 余额为负（is_negative）时醒目标红并提示一键补码，不阻断继续记分
 * - B 模式显示在线小绿点与「线下席位」「房主」「我」身份标签
 */
export default function MahjongPlayerCard({
    player,
    showOnlineDot = false,
    canQuickRebuy = false,
    hasPendingProposal = false,
    onQuickRebuy,
}) {
    const isNegative = Boolean(player.is_negative || player.current_chips < 0);
    const netColor = player.net_profit > 0 ? "#197444" : player.net_profit < 0 ? "#c13f31" : "#52657c";

    return (
        <Paper
            elevation={0}
            sx={{
                p: 1.35,
                borderRadius: 2.5,
                border: isNegative
                    ? "1.5px solid #ef4444"
                    : player.is_me
                        ? "1.5px solid #7c3aed"
                        : "1px solid #dfe7f0",
                bgcolor: isNegative ? "#fef2f2" : player.is_me ? "#faf5ff" : "#ffffff",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                minWidth: 0,
            }}
        >
            <Box>
                <Stack direction="row" alignItems="center" spacing={0.5} sx={{ minWidth: 0 }}>
                    {showOnlineDot && !player.is_offline_seat && player.online !== null && (
                        <Box
                            component="span"
                            title={player.online ? "30 秒内在线" : "暂未活跃"}
                            sx={{
                                width: 7,
                                height: 7,
                                borderRadius: "50%",
                                flexShrink: 0,
                                bgcolor: player.online ? "#16a34a" : "#cbd5e1",
                            }}
                        />
                    )}
                    <Typography sx={{ fontSize: 11.5, fontWeight: 800, color: "#64748b", flexShrink: 0 }}>
                        {player.seat_index + 1}号
                    </Typography>
                    <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 900, color: "#102033", minWidth: 0 }}>
                        {player.name}
                    </Typography>
                </Stack>

                <Stack direction="row" spacing={0.35} sx={{ mt: 0.55 }} flexWrap="wrap" useFlexGap>
                    {player.is_owner && (
                        <Chip size="small" label="房主" sx={{ height: 18, fontSize: 10, fontWeight: 800, bgcolor: "#ede9fe", color: "#5b21b6", "& .MuiChip-label": { px: 0.65 } }} />
                    )}
                    {player.is_me && (
                        <Chip size="small" label="我" sx={{ height: 18, fontSize: 10, fontWeight: 800, bgcolor: "#dbeafe", color: "#1d4ed8", "& .MuiChip-label": { px: 0.65 } }} />
                    )}
                    {player.is_offline_seat && (
                        <Chip size="small" label="线下席位" sx={{ height: 18, fontSize: 10, fontWeight: 800, bgcolor: "#e2e8f0", color: "#475569", "& .MuiChip-label": { px: 0.65 } }} />
                    )}
                    {isNegative && (
                        <Chip
                            size="small"
                            icon={<WarningAmberRoundedIcon sx={{ fontSize: "12px !important", color: "#b42318 !important" }} />}
                            label="负余额"
                            sx={{ height: 18, fontSize: 10, fontWeight: 900, bgcolor: "#fee2e2", color: "#b42318", "& .MuiChip-label": { px: 0.55 } }}
                        />
                    )}
                </Stack>
            </Box>

            <Box sx={{ mt: 1.1, pt: 0.95, borderTop: `1px dashed ${isNegative ? "#fecaca" : "#e2e8f0"}` }}>
                <Stack direction="row" alignItems="baseline" justifyContent="space-between" spacing={0.5}>
                    <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: isNegative ? "#b42318" : "#64748b" }}>
                        当前筹码
                    </Typography>
                    <Typography
                        sx={{
                            fontSize: 18,
                            fontWeight: 900,
                            fontVariantNumeric: "tabular-nums",
                            color: isNegative ? "#c13f31" : "#102033",
                            lineHeight: 1.2,
                        }}
                    >
                        {formatScore(player.current_chips)}
                        <Box component="span" sx={{ fontSize: 11, fontWeight: 700, ml: 0.25 }}>分</Box>
                    </Typography>
                </Stack>

                <Stack direction="row" alignItems="baseline" justifyContent="space-between" spacing={0.5} sx={{ mt: 0.45 }}>
                    <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: "#64748b" }}>
                        净胜负
                    </Typography>
                    <Typography
                        sx={{
                            fontSize: 13.5,
                            fontWeight: 900,
                            fontVariantNumeric: "tabular-nums",
                            color: netColor,
                            lineHeight: 1.2,
                        }}
                    >
                        {formatSignedScore(player.net_profit)} 分
                    </Typography>
                </Stack>

                <Typography sx={{ mt: 0.55, fontSize: 11, color: "#64748b", fontVariantNumeric: "tabular-nums" }}>
                    带入 {formatScore(player.initial_buy_in)}
                    {player.rebuy_total > 0 ? ` · 补码 +${formatScore(player.rebuy_total)}` : ""}
                    {player.rebuy_total > 0 ? `（共 ${formatScore(player.total_buy_in)}）` : ""}
                </Typography>
            </Box>

            {isNegative && canQuickRebuy && (
                <Button
                    size="small"
                    variant="outlined"
                    color="error"
                    startIcon={<AddCircleOutlineIcon sx={{ fontSize: 14 }} />}
                    disabled={hasPendingProposal}
                    onClick={() => onQuickRebuy?.(player.seat_index)}
                    sx={{
                        mt: 0.9,
                        py: 0.3,
                        fontSize: 11.5,
                        borderColor: "#fca5a5",
                        bgcolor: "#ffffff",
                        "&:hover": { bgcolor: "#fee2e2", borderColor: "#ef4444" },
                    }}
                    fullWidth
                >
                    {hasPendingProposal ? "待确认中" : "一键补码"}
                </Button>
            )}
        </Paper>
    );
}
