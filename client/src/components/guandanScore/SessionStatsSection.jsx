import { useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Collapse,
    Paper,
    Stack,
    Typography,
} from "@mui/material";
import EmojiEventsOutlinedIcon from "@mui/icons-material/EmojiEventsOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import {
    RANK_TITLES,
    levelLabel,
    seatDisplayName,
    teamName,
} from "../../utils/guandanScoreRules";

function formatDateTime(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

const AUDIT_ACTION_LABELS = {
    room_created: "创建记分桌",
    invite_reset: "重置邀请",
    seat_joined: "玩家入座",
    seat_swapped: "调整座位",
    seat_kicked: "移出座位",
    offline_seat_added: "添加线下席位",
    offline_seat_removed: "删除线下席位",
    claim_approved: "批准认领",
    claim_rejected: "拒绝认领",
    round_started: "开始新局",
    proposal_created: "发起提案",
    proposal_updated: "修改提案",
    proposal_confirmed: "确认提案",
    proposal_approved: "提案生效",
    proposal_rejected: "驳回提案",
    proposal_cancelled: "撤销提案",
    room_finished: "结束整场",
};

export function PlayerWinStatsCard({ playerStats = [] }) {
    if (playerStats.length === 0) {
        return (
            <Paper elevation={0} sx={{ p: 2.5, textAlign: "center", borderRadius: 2.5, border: "1px dashed #cbd5e1", bgcolor: "#fff" }}>
                <Typography sx={{ fontSize: 13, color: "#66758a" }}>暂无玩家胜局统计。</Typography>
            </Paper>
        );
    }

    const sorted = [...playerStats].sort((a, b) => b.wins - a.wins || b.roundsPlayed - a.roundsPlayed);

    return (
        <Paper elevation={0} sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 2.5, border: "1px solid #dfe7f0", bgcolor: "#ffffff" }}>
            <Stack direction="row" alignItems="center" spacing={0.75} sx={{ mb: 1.25 }}>
                <EmojiEventsOutlinedIcon sx={{ color: "#b45309", fontSize: 20 }} />
                <Typography sx={{ fontWeight: 900, fontSize: 15, color: "#102033" }}>
                    个人胜局排行（换搭档仍按人累计）
                </Typography>
            </Stack>
            <Stack spacing={0.85}>
                {sorted.map((p, idx) => (
                    <Box
                        key={p.playerKey || p.playerId || p.displayName}
                        sx={{
                            px: 1.25,
                            py: 1,
                            borderRadius: 2,
                            bgcolor: idx === 0 && p.wins > 0 ? "#fffbeb" : "#f8fafc",
                            border: "1px solid",
                            borderColor: idx === 0 && p.wins > 0 ? "#fde68a" : "#e2e8f0",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 1,
                        }}
                    >
                        <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                            <Box
                                sx={{
                                    width: 24,
                                    height: 24,
                                    borderRadius: "50%",
                                    bgcolor: idx === 0 && p.wins > 0 ? "#b45309" : "#cbd5e1",
                                    color: "#ffffff",
                                    fontSize: 12,
                                    fontWeight: 900,
                                    display: "grid",
                                    placeItems: "center",
                                    flexShrink: 0,
                                }}
                            >
                                {idx + 1}
                            </Box>
                            <Typography noWrap sx={{ fontWeight: 800, fontSize: 14, color: "#102033" }}>
                                {p.displayName}
                            </Typography>
                            {p.type === "offline" && (
                                <Chip size="small" label="线下" sx={{ height: 20, fontSize: 10.5, fontWeight: 700 }} />
                            )}
                        </Stack>
                        <Stack direction="row" alignItems="baseline" spacing={1} sx={{ flexShrink: 0 }}>
                            <Typography sx={{ fontWeight: 900, fontSize: 16, color: p.wins > 0 ? "#b45309" : "#475569" }}>
                                {p.wins} 胜
                            </Typography>
                            <Typography sx={{ fontSize: 12, color: "#64748b" }}>
                                / {p.roundsPlayed} 局
                            </Typography>
                        </Stack>
                    </Box>
                ))}
            </Stack>
        </Paper>
    );
}

export function RoundsHistoryList({ rounds = [], onFetchRoundDetail }) {
    const [expandedId, setExpandedId] = useState(null);
    const [detailsById, setDetailsById] = useState({});
    const [loadingId, setLoadingId] = useState(null);
    const [errorById, setErrorById] = useState({});

    if (rounds.length === 0) {
        return (
            <Paper elevation={0} sx={{ p: 2.5, textAlign: "center", borderRadius: 2.5, border: "1px dashed #cbd5e1", bgcolor: "#fff" }}>
                <Typography sx={{ fontSize: 13, color: "#66758a" }}>还没有已开打的局记录。</Typography>
            </Paper>
        );
    }

    const handleToggle = async (round) => {
        if (expandedId === round.id) {
            setExpandedId(null);
            return;
        }
        setExpandedId(round.id);
        if (detailsById[round.id] || !onFetchRoundDetail) return;
        setLoadingId(round.id);
        setErrorById(prev => ({ ...prev, [round.id]: "" }));
        try {
            const detail = await onFetchRoundDetail(round.id);
            setDetailsById(prev => ({ ...prev, [round.id]: detail }));
        } catch (err) {
            setErrorById(prev => ({ ...prev, [round.id]: err?.message || "加载该局逐把记录失败" }));
        } finally {
            setLoadingId(null);
        }
    };

    const ordered = [...rounds].reverse();

    return (
        <Stack spacing={1.25}>
            {ordered.map(rd => {
                const t0Names = (rd.seats || []).filter(s => s.team === 0).map(s => s.displayName).join(" / ");
                const t1Names = (rd.seats || []).filter(s => s.team === 1).map(s => s.displayName).join(" / ");
                const isExpanded = expandedId === rd.id;
                const detail = detailsById[rd.id];
                const isFinished = rd.status === "finished";

                return (
                    <Paper key={rd.id} elevation={0} sx={{ p: 1.5, borderRadius: 2.5, border: "1px solid #dfe7f0", bgcolor: "#ffffff" }}>
                        <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={0.75} sx={{ mb: 0.75 }}>
                            <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                                <Chip size="small" label={`第 ${rd.roundNumber} 局`} sx={{ fontWeight: 900 }} />
                                {!isFinished ? (
                                    <Chip size="small" label="进行中" color="success" sx={{ fontWeight: 800 }} />
                                ) : rd.winnerTeam !== null && rd.winnerTeam !== undefined ? (
                                    <Chip size="small" label={`${teamName(rd.winnerTeam)}过 A 胜`} color="warning" sx={{ fontWeight: 900 }} />
                                ) : (
                                    <Chip size="small" label="手动结束" variant="outlined" sx={{ fontWeight: 700 }} />
                                )}
                                <Typography sx={{ fontSize: 12, color: "#64748b", fontWeight: 700 }}>
                                    共 {rd.handCount ?? 0} 把
                                </Typography>
                            </Stack>
                            <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#102033" }}>
                                甲 {levelLabel(rd.team0Level)} · 乙 {levelLabel(rd.team1Level)}
                            </Typography>
                        </Stack>

                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 0.75, mb: 0.75 }}>
                            <Box sx={{ px: 1, py: 0.65, borderRadius: 1.5, bgcolor: "#f0fdfa", border: "1px solid #ccfbf1" }}>
                                <Typography sx={{ fontSize: 11.5, color: "#0f766e", fontWeight: 800 }}>甲队：{t0Names || "—"}</Typography>
                            </Box>
                            <Box sx={{ px: 1, py: 0.65, borderRadius: 1.5, bgcolor: "#fffbeb", border: "1px solid #fef3c7" }}>
                                <Typography sx={{ fontSize: 11.5, color: "#b45309", fontWeight: 800 }}>乙队：{t1Names || "—"}</Typography>
                            </Box>
                        </Box>

                        {onFetchRoundDetail && (
                            <Button
                                size="small"
                                variant="text"
                                endIcon={isExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                                onClick={() => handleToggle(rd)}
                                sx={{ px: 0.5, fontSize: 12, color: "#475569" }}
                            >
                                {isExpanded ? "收起逐把明细" : "查看该局逐把明细"}
                            </Button>
                        )}

                        <Collapse in={isExpanded} unmountOnExit>
                            <Box sx={{ mt: 1, pt: 1, borderTop: "1px dashed #e2e8f0" }}>
                                {loadingId === rd.id ? (
                                    <Box sx={{ py: 2, textAlign: "center" }}><CircularProgress size={20} /></Box>
                                ) : errorById[rd.id] ? (
                                    <Alert severity="error" sx={{ py: 0.25 }}>{errorById[rd.id]}</Alert>
                                ) : !detail?.hands?.length ? (
                                    <Typography sx={{ fontSize: 12, color: "#64748b" }}>该局暂无逐把记录。</Typography>
                                ) : (
                                    <Stack spacing={0.75}>
                                        {detail.hands.map(h => (
                                            <Box
                                                key={h.id}
                                                sx={{
                                                    p: 1,
                                                    borderRadius: 1.5,
                                                    bgcolor: h.status === "voided" ? "#f1f5f9" : "#f8fafc",
                                                    border: "1px solid #e2e8f0",
                                                    opacity: h.status === "voided" ? 0.7 : 1,
                                                }}
                                            >
                                                <Stack direction="row" justifyContent="space-between" flexWrap="wrap" gap={0.5}>
                                                    <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#102033" }}>
                                                        第 {h.handNumber} 把 {h.status === "voided" ? "（已作废）" : `· ${teamName(h.winnerTeam)}升 ${h.upgrade} 级${h.passedA ? "（过 A）" : ""}`}
                                                    </Typography>
                                                    {h.status !== "voided" && Array.isArray(h.teamLevelsAfter) && (
                                                        <Typography sx={{ fontSize: 11.5, color: "#475569", fontWeight: 700 }}>
                                                            甲 {levelLabel(h.teamLevelsAfter[0])} / 乙 {levelLabel(h.teamLevelsAfter[1])}
                                                        </Typography>
                                                    )}
                                                </Stack>
                                                {Array.isArray(h.rankings) && (
                                                    <Typography sx={{ mt: 0.35, fontSize: 11.5, color: "#64748b" }}>
                                                        {h.rankings.map((s, i) => `${RANK_TITLES[i]} ${seatDisplayName(s, detail.seats)}`).join(" → ")}
                                                    </Typography>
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
    );
}

export function AuditLogList({ auditLogs = [], seats = [] }) {
    if (auditLogs.length === 0) {
        return (
            <Paper elevation={0} sx={{ p: 3, textAlign: "center", borderRadius: 2.5, border: "1px dashed #cbd5e1", bgcolor: "#fff" }}>
                <Typography sx={{ fontSize: 13, color: "#66758a" }}>暂无审计日志。</Typography>
            </Paper>
        );
    }

    return (
        <Stack spacing={1}>
            {auditLogs.map(log => {
                const actionLabel = AUDIT_ACTION_LABELS[log.action] || log.action;
                const isReject = log.action === "proposal_rejected";
                const hasProxy = Array.isArray(log.details?.confirmations)
                    && log.details.confirmations.some(c => c.isProxy);

                return (
                    <Paper
                        key={log.id}
                        elevation={0}
                        sx={{
                            p: 1.35,
                            borderRadius: 2,
                            border: "1px solid",
                            borderColor: isReject ? "#fecaca" : hasProxy ? "#fde68a" : "#e2e8f0",
                            bgcolor: isReject ? "#fef2f2" : "#ffffff",
                        }}
                    >
                        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 0.4 }}>
                            <Stack direction="row" spacing={0.6} alignItems="center" flexWrap="wrap" useFlexGap>
                                <Chip
                                    size="small"
                                    label={actionLabel}
                                    color={isReject ? "error" : log.action === "proposal_approved" ? "success" : "default"}
                                    variant="outlined"
                                    sx={{ height: 20, fontSize: 10.5, fontWeight: 800 }}
                                />
                                {hasProxy && (
                                    <Chip size="small" label="含房主代确认" color="warning" sx={{ height: 20, fontSize: 10.5, fontWeight: 800 }} />
                                )}
                            </Stack>
                            <Typography sx={{ fontSize: 11, color: "#94a3b8", flexShrink: 0 }}>
                                {formatDateTime(log.createdAt)}
                            </Typography>
                        </Stack>

                        <Typography sx={{ fontSize: 13, fontWeight: 700, color: "#102033", lineHeight: 1.5 }}>
                            {log.summary}
                        </Typography>

                        {log.details?.rejectReason && (
                            <Typography sx={{ mt: 0.4, fontSize: 12.5, color: "#b91c1c", fontWeight: 700 }}>
                                驳回原因：{log.details.rejectReason}
                            </Typography>
                        )}

                        {log.details?.before && log.details?.after && (() => {
                            const pType = log.details.proposalType;
                            const beforeLabel = pType === "record_hand" ? "入账前" : pType === "void_hand" ? "作废前" : "改前";
                            const afterLabel = pType === "record_hand" ? "入账后" : pType === "void_hand" ? "作废后" : "改后";
                            const fmtRanks = (arr) => arr.map((s, idx) => `${RANK_TITLES[idx]} ${seatDisplayName(s, seats)}`).join(" / ");
                            return (
                                <Box sx={{ mt: 0.6, p: 0.85, borderRadius: 1.5, bgcolor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                                    {log.details.handNumber && (
                                        <Typography sx={{ fontSize: 11, fontWeight: 800, color: "#64748b", mb: 0.25 }}>
                                            第 {log.details.handNumber} 把
                                        </Typography>
                                    )}
                                    <Typography sx={{ fontSize: 11.5, color: "#475569" }}>
                                        {beforeLabel}：甲 {levelLabel(log.details.before.team0Level)} / 乙 {levelLabel(log.details.before.team1Level)}
                                        {Array.isArray(log.details.before.rankings) && `（${fmtRanks(log.details.before.rankings)}）`}
                                    </Typography>
                                    <Typography sx={{ fontSize: 11.5, color: "#0f172a", fontWeight: 700 }}>
                                        {afterLabel}：甲 {levelLabel(log.details.after.team0Level)} / 乙 {levelLabel(log.details.after.team1Level)}
                                        {log.details.after.isVoided
                                            ? "（已作废）"
                                            : Array.isArray(log.details.after.rankings)
                                                ? `（${fmtRanks(log.details.after.rankings)}）`
                                                : ""}
                                    </Typography>
                                </Box>
                            );
                        })()}

                        {Array.isArray(log.details?.confirmations) && log.details.confirmations.length > 0 && (
                            <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.65 }}>
                                {log.details.confirmations.map((c, idx) => (
                                    <Chip
                                        key={`${log.id}-cf-${idx}`}
                                        size="small"
                                        label={c.isProxy ? `${c.displayName} · 房主代确认` : `${c.displayName} · 本人确认`}
                                        color={c.isProxy ? "warning" : "default"}
                                        variant={c.isProxy ? "filled" : "outlined"}
                                        sx={{ height: 20, fontSize: 10.5, fontWeight: c.isProxy ? 800 : 600 }}
                                    />
                                ))}
                            </Stack>
                        )}
                    </Paper>
                );
            })}
        </Stack>
    );
}
