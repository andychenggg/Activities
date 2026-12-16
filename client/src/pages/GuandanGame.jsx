import { useCallback, useEffect, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Container,
    Paper,
    Stack,
    Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/api";
import { rankLabel } from "../utils/guandanCards";

const RANK_TITLES = ["头游", "二游", "三游", "末游"];
const STATUS_LABELS = { lobby: "等待开局", playing: "进行中", completed: "已结束" };

export default function GuandanGame() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const { data } = await api.getGuandanGame(gameId);
            setDetail(data);
        } catch (err) {
            setError(err?.response?.data?.error || "牌局加载失败");
        } finally {
            setLoading(false);
        }
    }, [gameId]);

    useEffect(() => {
        load();
    }, [load]);

    if (loading) {
        return <Box sx={{ flex: 1, display: "grid", placeItems: "center", bgcolor: "#f6f8fb", py: 8 }}><CircularProgress /></Box>;
    }
    if (!detail) {
        return (
            <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", bgcolor: "#f6f8fb", py: 4 }}>
                <Container maxWidth="md">
                    <Alert severity="error" sx={{ mb: 2 }}>{error || "牌局不存在"}</Alert>
                    <Button variant="outlined" onClick={() => navigate("/games/guandan")}>返回掼蛋列表</Button>
                </Container>
            </Box>
        );
    }

    const { game, players = [], records = [] } = detail;
    const nameOf = (seat) => players.find(p => p.seat_index === seat)?.name || `${seat + 1} 号位`;
    const team0Names = [0, 2].map(seat => players.find(p => p.seat_index === seat)?.name).filter(Boolean).join(" / ") || "待入座";
    const team1Names = [1, 3].map(seat => players.find(p => p.seat_index === seat)?.name).filter(Boolean).join(" / ") || "待入座";

    return (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 2, sm: 3 } }}>
            <Container maxWidth="md">
            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 2 }}>
                <Button startIcon={<ArrowBackIcon />} onClick={() => navigate("/games/guandan")}>
                    返回列表
                </Button>
                {game.status !== "completed" && (
                    <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={() => navigate(`/games/guandan/online/${gameId}`)}>
                        进入牌桌
                    </Button>
                )}
            </Stack>

            <Paper sx={{ p: 2.25, mb: 2.5, borderRadius: 3, border: "1px solid #dfe7f0" }}>
                <Stack direction="row" alignItems="center" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
                    <Typography variant="h6" sx={{ fontWeight: 900 }}>{game.name}</Typography>
                    <Chip size="small" label={STATUS_LABELS[game.status] || game.status} color={game.status === "playing" ? "success" : "default"} />
                    {game.winner_team !== null && game.winner_team !== undefined && (
                        <Chip size="small" label={`${game.winner_team === 0 ? "甲队" : "乙队"}过 A 获胜`} color="warning" sx={{ fontWeight: 800 }} />
                    )}
                </Stack>

                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5 }}>
                    <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2, bgcolor: "#f0fdfa", borderColor: "#99f6e4" }}>
                        <Typography sx={{ fontSize: 12.5, color: "#0f766e", fontWeight: 800 }}>甲队（1/3 号位）</Typography>
                        <Typography sx={{ fontSize: 22, fontWeight: 900, color: "#102033", my: 0.25 }}>
                            打 {rankLabel(game.team_levels[0])}
                        </Typography>
                        <Typography sx={{ fontSize: 13, color: "#475569" }}>{team0Names}</Typography>
                    </Paper>
                    <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2, bgcolor: "#fffbeb", borderColor: "#fde68a" }}>
                        <Typography sx={{ fontSize: 12.5, color: "#b45309", fontWeight: 800 }}>乙队（2/4 号位）</Typography>
                        <Typography sx={{ fontSize: 22, fontWeight: 900, color: "#102033", my: 0.25 }}>
                            打 {rankLabel(game.team_levels[1])}
                        </Typography>
                        <Typography sx={{ fontSize: 13, color: "#475569" }}>{team1Names}</Typography>
                    </Paper>
                </Box>
            </Paper>

            <Typography sx={{ fontWeight: 900, fontSize: 16, mb: 1.25 }}>逐把记录（共 {records.length} 把）</Typography>

            {records.length === 0 ? (
                <Paper sx={{ p: 3, textAlign: "center", borderRadius: 2.5, border: "1px dashed #cbd5e1" }}>
                    <Typography sx={{ color: "#66758a", fontSize: 13.5 }}>
                        {game.status === "completed" ? "本局没有已完成的对局记录。" : "还没有已完成的对局记录，进入牌桌开始打牌吧。"}
                    </Typography>
                </Paper>
            ) : (
                <Stack spacing={1.25}>
                    {records.map(record => {
                        const isGameWin = record.game_winner !== null && record.game_winner !== undefined;
                        const isFailedAce = !isGameWin && record.level === 14 && record.winner_team === record.playing_team;
                        const winnerLabel = record.winner_team === 0 ? "甲队" : "乙队";
                        const outcomeLabel = isGameWin
                            ? `过 A 成功 · ${winnerLabel}赢得整局胜利`
                            : isFailedAce
                                ? `${winnerLabel}胜 · 打 A 未过（继续打 A）`
                                : `${winnerLabel}胜 · 升 ${record.upgrade} 级`;
                        return (
                        <Paper key={record.hand_number} sx={{ p: 1.75, borderRadius: 2, border: "1px solid #dfe7f0" }}>
                            <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={0.75} sx={{ mb: 1 }}>
                                <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                                    <Chip size="small" label={`第 ${record.hand_number} 把`} sx={{ fontWeight: 800 }} />
                                    <Chip size="small" label={`本把打 ${rankLabel(record.level)}`} variant="outlined" />
                                    <Chip
                                        size="small"
                                        label={outcomeLabel}
                                        color={isGameWin ? "warning" : "success"}
                                        sx={{ fontWeight: isGameWin ? 800 : 700 }}
                                    />
                                    {record.anti_tribute && <Chip size="small" label="抗贡" color="warning" variant="outlined" />}
                                </Stack>
                                <Typography sx={{ fontSize: 12.5, color: "#475569", fontWeight: 700 }}>
                                    赛后：甲 {rankLabel(record.team_levels_after[0])} 级 / 乙 {rankLabel(record.team_levels_after[1])} 级
                                </Typography>
                            </Stack>
                            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                                {record.finish_order.map((seatIdx, idx) => (
                                    <Chip
                                        key={seatIdx}
                                        size="small"
                                        label={`${RANK_TITLES[idx]}：${nameOf(seatIdx)}`}
                                        variant={idx === 0 ? "filled" : "outlined"}
                                        color={idx === 0 ? "primary" : "default"}
                                    />
                                ))}
                            </Stack>
                        </Paper>
                        );
                    })}
                </Stack>
            )}
            </Container>
        </Box>
    );
}
