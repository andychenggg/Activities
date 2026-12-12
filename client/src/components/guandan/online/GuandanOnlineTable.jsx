import { useEffect, useMemo, useRef, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    Divider,
    IconButton,
    Menu,
    MenuItem,
    Paper,
    Stack,
    Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import HistoryIcon from "@mui/icons-material/History";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import {
    beats,
    cardLabel,
    interpretations,
    isWild,
    rankLabel,
    returnCandidates,
    smartPick,
    tributeCandidates,
} from "../../../utils/guandanCards";
import { fullViewportHeight } from "../../../utils/viewport";
import CardCounter from "./CardCounter";
import { BotGuideDialog, ChooseComboDialog, HistoryDialog } from "./GuandanDialogs";
import GuandanLobby from "./GuandanLobby";
import PlayingCard, { CardRow } from "./PlayingCard";

const FINISH_LABELS = { 1: "头游", 2: "二游", 3: "三游", 4: "末游" };
const teamOf = (seat) => seat % 2;

function seatLastMove(history, seatIndex) {
    for (let i = history.length - 1; i >= 0; i -= 1) {
        if (history[i].seat_index === seatIndex) return history[i];
    }
    return null;
}

function SeatBadge({ player, seatView, isTeammate, isActing, lastMove, level, compact = false }) {
    if (!player) return null;
    const finishText = seatView?.finish_rank ? FINISH_LABELS[seatView.finish_rank] : null;
    return (
        <Paper
            elevation={0}
            sx={{
                px: compact ? 1 : 1.25,
                py: compact ? 0.65 : 0.85,
                borderRadius: 2,
                bgcolor: isActing ? "rgba(245,158,11,.24)" : "rgba(0,0,0,.32)",
                border: isActing ? "1.5px solid #fbbf24" : "1px solid rgba(255,255,255,.16)",
                color: "#fff",
                minWidth: compact ? 92 : 124,
                maxWidth: compact ? 132 : 200,
            }}
        >
            <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="space-between">
                <Typography noWrap sx={{ fontWeight: 900, fontSize: compact ? 12 : 13 }}>
                    {player.name}
                </Typography>
                {isTeammate && (
                    <Chip
                        size="small"
                        label="队友"
                        sx={{ height: 18, fontSize: 10, fontWeight: 900, bgcolor: "#10b981", color: "#fff" }}
                    />
                )}
            </Stack>
            <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mt: 0.35 }} flexWrap="wrap">
                <Typography sx={{ fontSize: 11.5, fontWeight: 800, color: seatView?.card_count <= 3 ? "#fca5a5" : "#e2e8f0" }}>
                    {seatView ? `${seatView.card_count} 张` : ""}
                </Typography>
                {finishText && (
                    <Chip size="small" label={finishText} sx={{ height: 18, fontSize: 10, fontWeight: 900, bgcolor: "#f59e0b", color: "#1c1917" }} />
                )}
                {player.auto_play && (
                    <Chip size="small" label="托管" sx={{ height: 18, fontSize: 10, bgcolor: "rgba(255,255,255,.2)", color: "#fff" }} />
                )}
            </Stack>
            {lastMove && (
                <Box sx={{ mt: 0.45 }}>
                    {lastMove.action === "pass" ? (
                        <Typography sx={{ fontSize: 11, color: "#cbd5e1", fontWeight: 700 }}>不出</Typography>
                    ) : (
                        <Typography noWrap sx={{ fontSize: 11, color: "#fde68a", fontWeight: 700 }}>
                            {lastMove.combo?.label || `${lastMove.cards?.length || 0} 张`}
                        </Typography>
                    )}
                </Box>
            )}
            {lastMove?.cards?.length > 0 && !compact && (
                <CardRow cards={lastMove.cards} size="xs" overlap={0.56} level={level} sx={{ mt: 0.35, justifyContent: "flex-start" }} />
            )}
        </Paper>
    );
}

export default function GuandanOnlineTable({
    snapshot,
    onCommand,
    onRefresh,
    onBack,
    onSit,
    inviteUrl = "",
    onRotateInvite,
    detailPath = null,
    onNavigate,
}) {
    const [selected, setSelected] = useState([]);
    const [busy, setBusy] = useState(false);
    const [actionError, setActionError] = useState("");
    const [showCounter, setShowCounter] = useState(true);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [guideOpen, setGuideOpen] = useState(false);
    const [menuAnchor, setMenuAnchor] = useState(null);
    const [comboChoices, setComboChoices] = useState(null);
    const [hintIndex, setHintIndex] = useState(0);
    const [clockOffset, setClockOffset] = useState(0);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [swipePreview, setSwipePreview] = useState([]);
    const swipeRef = useRef({ active: false, startCard: null, moved: false, cards: [] });

    const game = snapshot.game;
    const table = snapshot.table;
    const hand = table?.hand || null;
    const level = hand?.level || game.team_levels[game.playing_team] || 2;
    const viewerSeat = snapshot.viewer.seat_index;
    const isSeated = viewerSeat !== null && viewerSeat !== undefined;
    const mePlayer = isSeated ? snapshot.players.find(p => p.seat_index === viewerSeat) : null;
    const myCards = useMemo(() => table?.me?.cards || [], [table]);

    // 校准服务端时间与本地时钟偏移
    useEffect(() => {
        if (snapshot.server_now_ms) {
            setClockOffset(Number(snapshot.server_now_ms) - Date.now());
        }
    }, [snapshot.server_now_ms]);

    useEffect(() => {
        const id = window.setInterval(() => setNowMs(Date.now()), 500);
        return () => window.clearInterval(id);
    }, []);

    // 手牌变化时清理不存在的选中牌 & 重置提示索引
    const handSignature = `${snapshot.hand?.number || 0}:${hand?.phase || ""}:${myCards.join(",")}`;
    useEffect(() => {
        setSelected(prev => prev.filter(id => myCards.includes(id)));
        setHintIndex(0);
    }, [handSignature, myCards]);

    const run = async (commandName, payload = {}) => {
        if (busy) return null;
        setBusy(true);
        setActionError("");
        try {
            const res = await onCommand(commandName, payload);
            return res;
        } catch (err) {
            const msg = err?.response?.data?.error || "操作失败，请重试";
            setActionError(msg);
            if (err?.response?.status === 409 && onRefresh) onRefresh();
            return null;
        } finally {
            setBusy(false);
        }
    };

    const actingSeats = hand?.acting_seats || [];
    const myTurn = isSeated && game.status === "playing" && !game.paused && actingSeats.includes(viewerSeat);
    const phase = hand?.phase || "playing";
    const leadCombo = hand?.lead && hand.lead.seat_index !== viewerSeat ? hand.lead.combo : null;

    const tributeAllowed = useMemo(() => {
        if (!myTurn || phase !== "tribute") return new Set();
        return new Set(tributeCandidates(myCards, level));
    }, [myTurn, phase, myCards, level]);

    const returnAllowed = useMemo(() => {
        if (!myTurn || phase !== "return") return new Set();
        return new Set(returnCandidates(myCards));
    }, [myTurn, phase, myCards]);

    if (game.status === "lobby") {
        return (
            <GuandanLobby
                snapshot={snapshot}
                busy={busy}
                error={actionError}
                inviteUrl={inviteUrl}
                onCommand={run}
                onSit={onSit}
                onBack={onBack}
                onRotateInvite={onRotateInvite}
            />
        );
    }

    const baseSeat = isSeated ? viewerSeat : 0;
    const topSeat = (baseSeat + 2) % 4;
    const leftSeat = (baseSeat + 3) % 4;
    const rightSeat = (baseSeat + 1) % 4;

    const playerOf = (seat) => snapshot.players.find(p => p.seat_index === seat);
    const seatViewOf = (seat) => table?.seats?.find(s => s.seat_index === seat);

    const effectiveNow = nowMs + clockOffset;
    const deadlineLeftSec = snapshot.hand?.deadline_ms && !game.paused
        ? Math.max(0, Math.ceil((snapshot.hand.deadline_ms - effectiveNow) / 1000))
        : null;
    const nextHandSec = snapshot.hand?.next_hand_at_ms && !game.paused
        ? Math.max(0, Math.ceil((snapshot.hand.next_hand_at_ms - effectiveNow) / 1000))
        : null;

    const myTeam = isSeated ? teamOf(viewerSeat) : 0;
    const oppTeam = 1 - myTeam;
    const headerLevelShort = isSeated
        ? `我方 ${rankLabel(game.team_levels[myTeam])} · 对方 ${rankLabel(game.team_levels[oppTeam])} · 打 ${rankLabel(level)}`
        : `甲 ${rankLabel(game.team_levels[0])} · 乙 ${rankLabel(game.team_levels[1])} · 打 ${rankLabel(level)}`;
    const headerLevelFull = isSeated
        ? `我方 ${rankLabel(game.team_levels[myTeam])} 级 · 对方 ${rankLabel(game.team_levels[oppTeam])} 级 · 本把打 ${rankLabel(level)}`
        : `甲队 ${rankLabel(game.team_levels[0])} 级 · 乙队 ${rankLabel(game.team_levels[1])} 级 · 本把打 ${rankLabel(level)}`;

    // 点选/划牌处理
    const toggleCard = (cardId) => {
        if (phase === "tribute" || phase === "return") {
            setSelected(prev => (prev.length === 1 && prev[0] === cardId ? [] : [cardId]));
            return;
        }
        setSelected(prev => (prev.includes(cardId) ? prev.filter(id => id !== cardId) : [...prev, cardId]));
    };

    const handleCardPointerDown = (cardId) => (event) => {
        if (!isSeated || game.status !== "playing") return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        swipeRef.current = { active: true, startCard: cardId, moved: false, cards: [cardId] };
        setSwipePreview([cardId]);
    };

    const handleHandPointerMove = (event) => {
        if (!swipeRef.current.active) return;
        const el = document.elementFromPoint(event.clientX, event.clientY);
        const cardEl = el?.closest?.("[data-card-id]");
        if (!cardEl) return;
        const id = Number(cardEl.getAttribute("data-card-id"));
        if (!Number.isInteger(id)) return;
        if (id !== swipeRef.current.startCard) swipeRef.current.moved = true;
        if (!swipeRef.current.cards.includes(id)) {
            swipeRef.current.cards = [...swipeRef.current.cards, id];
            setSwipePreview(swipeRef.current.cards);
        }
    };

    const handleHandPointerUp = () => {
        if (!swipeRef.current.active) return;
        const { moved, startCard, cards } = swipeRef.current;
        swipeRef.current = { active: false, startCard: null, moved: false, cards: [] };
        setSwipePreview([]);

        if (!moved || cards.length <= 1) {
            toggleCard(startCard);
            return;
        }
        if (phase !== "playing") {
            toggleCard(cards[cards.length - 1]);
            return;
        }
        const picked = smartPick(cards, { level, lead: leadCombo });
        if (picked.length > 0) {
            setSelected(picked);
            setActionError("");
        } else {
            setActionError(leadCombo ? "划过的牌里没有能压过当前牌型的组合" : "划过的牌凑不出两张以上的合法牌型");
        }
    };

    const handlePlayClick = async () => {
        if (!selected.length) return;
        const allInterp = interpretations(selected, level);
        const validInterp = leadCombo ? allInterp.filter(item => beats(item, leadCombo)) : allInterp;
        if (validInterp.length === 0) {
            setActionError(allInterp.length ? "选中的牌压不过桌面当前牌型" : "选中的牌不是合法牌型");
            return;
        }
        if (validInterp.length > 1) {
            setComboChoices(validInterp);
            return;
        }
        const res = await run("play", { cards: selected, chosenKey: validInterp[0].key });
        if (res) setSelected([]);
    };

    const handleChooseCombo = async (chosenKey) => {
        setComboChoices(null);
        const res = await run("play", { cards: selected, chosenKey });
        if (res) setSelected([]);
    };

    const handleHint = () => {
        const hints = snapshot.hints || [];
        if (!hints.length) {
            setActionError("当前没有能压过的牌，可点击“不出”");
            return;
        }
        const pick = hints[hintIndex % hints.length];
        setSelected(pick.cards.slice());
        setHintIndex(prev => prev + 1);
        setActionError("");
    };

    const handleTribute = async () => {
        if (selected.length !== 1) return;
        const res = await run("tribute", { card: selected[0] });
        if (res) setSelected([]);
    };

    const handleReturn = async () => {
        if (selected.length !== 1) return;
        const res = await run("return", { card: selected[0] });
        if (res) setSelected([]);
    };

    // 手牌分两行展示（超过 14 张时上下两排，避免手机竖屏挤成一条）
    const handRows = myCards.length > 14
        ? [myCards.slice(0, Math.ceil(myCards.length / 2)), myCards.slice(Math.ceil(myCards.length / 2))]
        : [myCards];

    const lastRecord = snapshot.records?.[snapshot.records.length - 1] || null;
    const history = hand?.history || [];
    const nameOf = (seat) => playerOf(seat)?.name || `${seat + 1} 号位`;

    return (
        <Box
            sx={{
                ...fullViewportHeight(),
                display: "flex",
                flexDirection: "column",
                bgcolor: "#0f3d2e",
                backgroundImage: "radial-gradient(circle at 50% 35%, #165943 0%, #0d3326 75%)",
                color: "#fff",
                overflow: "hidden",
                userSelect: "none",
            }}
        >
            {/* 顶部信息栏 */}
            <Stack
                data-guide="topbar"
                direction="row"
                alignItems="center"
                spacing={0.5}
                sx={{ px: 1, py: 0.75, bgcolor: "rgba(0,0,0,.32)", borderBottom: "1px solid rgba(255,255,255,.12)", flexShrink: 0 }}
            >
                {onBack && (
                    <IconButton size="small" onClick={onBack} aria-label="返回" sx={{ color: "#fff", flexShrink: 0 }}>
                        <ArrowBackIcon fontSize="small" />
                    </IconButton>
                )}
                <Typography sx={{ fontWeight: 900, fontSize: { xs: 12.5, sm: 14 }, flexGrow: 1, whiteSpace: "nowrap", minWidth: 0 }}>
                    <Box component="span" sx={{ display: { xs: "inline", sm: "none" } }}>{headerLevelShort}</Box>
                    <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>{headerLevelFull}</Box>
                </Typography>
                {deadlineLeftSec !== null && (
                    <Chip
                        size="small"
                        label={`${deadlineLeftSec}s`}
                        sx={{
                            height: 22,
                            flexShrink: 0,
                            fontWeight: 900,
                            bgcolor: deadlineLeftSec <= 5 ? "#dc2626" : "rgba(255,255,255,.18)",
                            color: "#fff",
                        }}
                    />
                )}
                <Button
                    size="small"
                    variant="text"
                    aria-label="记牌器"
                    onClick={() => setShowCounter(v => !v)}
                    sx={{ color: "#fff", minWidth: 32, px: { xs: 0.5, sm: 1 }, fontSize: 12, whiteSpace: "nowrap", flexShrink: 0 }}
                >
                    {showCounter ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                    <Box component="span" sx={{ ml: 0.4, display: { xs: "none", sm: "inline" } }}>记牌器</Box>
                </Button>
                {isSeated && game.status === "playing" && (
                    <Button
                        size="small"
                        variant="outlined"
                        aria-label={game.paused ? "继续" : "暂停"}
                        disabled={busy}
                        onClick={() => run(game.paused ? "resume" : "pause")}
                        sx={{ color: "#fff", borderColor: "rgba(255,255,255,.35)", minWidth: 32, px: { xs: 0.5, sm: 1 }, fontSize: 12, whiteSpace: "nowrap", flexShrink: 0 }}
                    >
                        {game.paused ? <PlayArrowIcon fontSize="small" /> : <PauseIcon fontSize="small" />}
                        <Box component="span" sx={{ ml: 0.35, display: { xs: "none", sm: "inline" } }}>{game.paused ? "继续" : "暂停"}</Box>
                    </Button>
                )}
                <IconButton size="small" aria-label="更多菜单" onClick={e => setMenuAnchor(e.currentTarget)} sx={{ color: "#fff", flexShrink: 0 }}>
                    <MoreVertIcon fontSize="small" />
                </IconButton>
            </Stack>

            {/* 记牌器 */}
            {showCounter && hand && (
                <Box data-guide="counter" sx={{ pt: 0.5, flexShrink: 0 }}>
                    <CardCounter myCards={myCards} history={history} level={level} />
                </Box>
            )}

            {actionError && (
                <Alert severity="warning" onClose={() => setActionError("")} sx={{ mx: 1, mt: 0.5, py: 0, flexShrink: 0 }}>
                    {actionError}
                </Alert>
            )}

            {/* 牌桌主体区 */}
            <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", p: 1, position: "relative" }}>
                {/* 上方对家（队友） */}
                <Box sx={{ display: "flex", justifyContent: "center" }}>
                    <SeatBadge
                        player={playerOf(topSeat)}
                        seatView={seatViewOf(topSeat)}
                        isTeammate={isSeated}
                        isActing={actingSeats.includes(topSeat)}
                        lastMove={seatLastMove(history, topSeat)}
                        level={level}
                        compact
                    />
                </Box>

                {/* 中间行：上家 + 桌面出牌区 + 下家 */}
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ flex: 1, minHeight: 0, my: 0.5 }}>
                    <SeatBadge
                        player={playerOf(leftSeat)}
                        seatView={seatViewOf(leftSeat)}
                        isTeammate={false}
                        isActing={actingSeats.includes(leftSeat)}
                        lastMove={seatLastMove(history, leftSeat)}
                        level={level}
                        compact
                    />

                    {/* 桌面中央状态与当前牌 */}
                    <Stack alignItems="center" justifyContent="center" spacing={0.75} sx={{ flex: 1, minWidth: 0, textAlign: "center" }}>
                        {game.paused && (
                            <Paper sx={{ px: 2, py: 1, bgcolor: "rgba(0,0,0,.72)", color: "#fff", borderRadius: 2 }}>
                                <Typography sx={{ fontWeight: 900, fontSize: 14 }}>牌局已暂停（{game.paused_by || "玩家"}）</Typography>
                            </Paper>
                        )}

                        {!game.paused && phase === "tribute" && (
                            <Paper sx={{ px: 1.5, py: 1, bgcolor: "rgba(0,0,0,.55)", color: "#fde68a", borderRadius: 2 }}>
                                <Typography sx={{ fontWeight: 900, fontSize: 13 }}>
                                    进贡阶段：{actingSeats.map(nameOf).join("、")} 请进贡最大牌
                                </Typography>
                            </Paper>
                        )}

                        {!game.paused && phase === "return" && (
                            <Paper sx={{ px: 1.5, py: 1, bgcolor: "rgba(0,0,0,.55)", color: "#fde68a", borderRadius: 2 }}>
                                <Typography sx={{ fontWeight: 900, fontSize: 13 }}>
                                    还贡阶段：{actingSeats.map(nameOf).join("、")} 请还一张 2-10 的牌
                                </Typography>
                                {hand?.tribute?.transfers && (
                                    <Typography sx={{ fontSize: 11.5, color: "#fff", mt: 0.25 }}>
                                        贡牌：{hand.tribute.transfers.map(t => `${nameOf(t.from)}→${nameOf(t.to)} ${cardLabel(t.card)}`).join("；")}
                                    </Typography>
                                )}
                            </Paper>
                        )}

                        {!game.paused && phase === "playing" && (
                            <>
                                {hand?.tribute?.anti && history.length === 0 && (
                                    <Chip size="small" label="本把抗贡（免进贡，头游首出）" sx={{ bgcolor: "#f59e0b", color: "#1c1917", fontWeight: 900 }} />
                                )}
                                {hand?.lead ? (
                                    <Stack alignItems="center" spacing={0.5} sx={{ width: "100%" }}>
                                        <Typography sx={{ fontSize: 12, color: "#e2e8f0", fontWeight: 800 }}>
                                            {nameOf(hand.lead.seat_index)}：{hand.lead.combo?.label}
                                        </Typography>
                                        <CardRow cards={hand.lead.cards} size="sm" overlap={0.45} fit level={level} sx={{ width: "100%" }} />
                                    </Stack>
                                ) : (
                                    <Typography sx={{ fontSize: 13, color: "rgba(255,255,255,.78)", fontWeight: 800 }}>
                                        轮到 {nameOf(hand?.current_seat)} 首出
                                    </Typography>
                                )}
                            </>
                        )}
                    </Stack>

                    <SeatBadge
                        player={playerOf(rightSeat)}
                        seatView={seatViewOf(rightSeat)}
                        isTeammate={false}
                        isActing={actingSeats.includes(rightSeat)}
                        lastMove={seatLastMove(history, rightSeat)}
                        level={level}
                        compact
                    />
                </Stack>

                {/* 每把结束 / 整局结束结果浮层 */}
                {(phase === "finished" || game.status === "completed") && (
                    <Paper
                        sx={{
                            position: "absolute",
                            inset: 8,
                            zIndex: 20,
                            p: 2,
                            borderRadius: 2.5,
                            bgcolor: "rgba(15,23,42,.94)",
                            color: "#fff",
                            overflowY: "auto",
                            display: "flex",
                            flexDirection: "column",
                            justifyContent: "space-between",
                        }}
                    >
                        <Stack spacing={1.25}>
                            <Typography sx={{ fontWeight: 900, fontSize: 18, color: "#fde68a" }}>
                                {game.status === "completed"
                                    ? (game.winner_team !== null ? `整局结束 · ${game.winner_team === 0 ? "甲队" : "乙队"}过 A 获胜！` : "牌局已结束")
                                    : `第 ${snapshot.hand?.number || 1} 把结束`}
                            </Typography>
                            {lastRecord && (
                                <Typography sx={{ fontSize: 13, color: "#e2e8f0" }}>
                                    {lastRecord.winner_team === 0 ? "甲队" : "乙队"}胜，升 {lastRecord.upgrade} 级 → 最新级数：甲队 {rankLabel(lastRecord.team_levels_after[0])} 级 / 乙队 {rankLabel(lastRecord.team_levels_after[1])} 级
                                    {lastRecord.anti_tribute ? "（本把抗贡）" : ""}
                                </Typography>
                            )}
                            <Stack spacing={0.65}>
                                {[0, 1, 2, 3]
                                    .sort((a, b) => (seatViewOf(a)?.finish_rank ?? 9) - (seatViewOf(b)?.finish_rank ?? 9))
                                    .map(seatIdx => {
                                        const sv = seatViewOf(seatIdx);
                                        const p = playerOf(seatIdx);
                                        return (
                                            <Stack key={seatIdx} spacing={0.35} sx={{ px: 1, py: 0.65, borderRadius: 1.5, bgcolor: "rgba(255,255,255,.08)" }}>
                                                <Stack direction="row" justifyContent="space-between" alignItems="center">
                                                    <Typography sx={{ fontWeight: 800, fontSize: 13 }}>
                                                        {p?.name || `${seatIdx + 1} 号位`}（{seatIdx % 2 === 0 ? "甲队" : "乙队"}）
                                                    </Typography>
                                                    <Chip
                                                        size="small"
                                                        label={sv?.finish_rank ? FINISH_LABELS[sv.finish_rank] : "-"}
                                                        sx={{ height: 20, bgcolor: sv?.finish_rank === 1 ? "#f59e0b" : "rgba(255,255,255,.2)", color: sv?.finish_rank === 1 ? "#1c1917" : "#fff", fontWeight: 900 }}
                                                    />
                                                </Stack>
                                                {sv?.remaining_cards?.length > 0 ? (
                                                    <CardRow cards={sv.remaining_cards} size="xs" overlap={0.54} fit level={level} sx={{ justifyContent: "flex-start" }} />
                                                ) : (
                                                    <Typography sx={{ fontSize: 11, color: "#94a3b8" }}>已出完</Typography>
                                                )}
                                            </Stack>
                                        );
                                    })}
                            </Stack>
                        </Stack>

                        <Stack direction="row" spacing={1} justifyContent="flex-end" alignItems="center" sx={{ mt: 1 }}>
                            {game.status === "playing" && nextHandSec !== null && (
                                <Typography sx={{ fontSize: 12.5, color: "#cbd5e1", mr: "auto" }}>
                                    {nextHandSec} 秒后自动开下一把
                                </Typography>
                            )}
                            {game.status === "playing" && isSeated && !mePlayer?.ready && (
                                <Button variant="contained" color="success" disabled={busy} onClick={() => run("ready")}>
                                    准备
                                </Button>
                            )}
                            {game.status === "playing" && isSeated && mePlayer?.ready && (
                                <Chip label="已准备，等待其他玩家" color="success" />
                            )}
                            {game.status === "completed" && detailPath && onNavigate && (
                                <Button variant="outlined" onClick={() => onNavigate(detailPath)} sx={{ color: "#fff", borderColor: "rgba(255,255,255,.4)" }}>
                                    查看战绩
                                </Button>
                            )}
                            {game.status === "completed" && onBack && (
                                <Button variant="contained" onClick={onBack}>返回列表</Button>
                            )}
                        </Stack>
                    </Paper>
                )}
            </Box>

            {/* 底部操作区与手牌 */}
            <Box sx={{ bgcolor: "rgba(0,0,0,.38)", borderTop: "1px solid rgba(255,255,255,.14)", px: 1, pt: 0.75, pb: 1.25, flexShrink: 0 }}>
                {/* 操作按钮栏 */}
                <Stack
                    data-guide="actions"
                    direction="row"
                    spacing={0.75}
                    alignItems="center"
                    justifyContent="center"
                    flexWrap="wrap"
                    useFlexGap
                    sx={{
                        mb: 0.75,
                        "& .MuiButton-root.Mui-disabled": {
                            color: "rgba(255,255,255,.42)",
                            borderColor: "rgba(255,255,255,.2)",
                            bgcolor: "rgba(255,255,255,.08)",
                        },
                    }}
                >
                    {isSeated && game.status === "playing" && phase === "tribute" && myTurn && (
                        <Button variant="contained" color="warning" disabled={busy || selected.length !== 1 || !tributeAllowed.has(selected[0])} onClick={handleTribute}>
                            进贡
                        </Button>
                    )}
                    {isSeated && game.status === "playing" && phase === "return" && myTurn && (
                        <Button variant="contained" color="warning" disabled={busy || selected.length !== 1 || !returnAllowed.has(selected[0])} onClick={handleReturn}>
                            还贡
                        </Button>
                    )}
                    {isSeated && game.status === "playing" && phase === "playing" && myTurn && (
                        <>
                            <Button variant="outlined" disabled={busy || !leadCombo} onClick={() => run("pass")} sx={{ color: "#fff", borderColor: "rgba(255,255,255,.4)" }}>
                                不出
                            </Button>
                            <Button variant="outlined" disabled={busy} onClick={handleHint} sx={{ color: "#fde68a", borderColor: "rgba(253,230,138,.5)" }}>
                                提示
                            </Button>
                            <Button variant="contained" color="warning" disabled={busy || selected.length === 0} onClick={handlePlayClick}>
                                出牌
                            </Button>
                        </>
                    )}
                    {isSeated && game.status === "playing" && (
                        <Button
                            size="small"
                            variant={mePlayer?.auto_play ? "contained" : "text"}
                            color={mePlayer?.auto_play ? "secondary" : "inherit"}
                            disabled={busy}
                            onClick={() => run("set_auto", { on: !mePlayer?.auto_play })}
                            sx={{ color: "#fff", fontSize: 12 }}
                        >
                            {mePlayer?.auto_play ? "取消托管" : "托管"}
                        </Button>
                    )}
                    <Button size="small" variant="text" startIcon={<HistoryIcon fontSize="small" />} onClick={() => setHistoryOpen(true)} sx={{ color: "#e2e8f0", fontSize: 12 }}>
                        出牌记录
                    </Button>
                    <Button size="small" variant="text" startIcon={<HelpOutlineIcon fontSize="small" />} onClick={() => setGuideOpen(true)} sx={{ color: "#e2e8f0", fontSize: 12 }}>
                        电脑怎么出牌？
                    </Button>
                </Stack>

                {/* 本人手牌（点选 + 横向划牌） */}
                {isSeated ? (
                    <Stack
                        data-guide="hand"
                        spacing={0.5}
                        onPointerMove={handleHandPointerMove}
                        onPointerUp={handleHandPointerUp}
                        onPointerCancel={handleHandPointerUp}
                        sx={{ touchAction: "none", py: 0.5 }}
                    >
                        {myCards.length === 0 ? (
                            <Typography sx={{ textAlign: "center", fontSize: 13, color: "#fde68a", py: 1, fontWeight: 800 }}>
                                你已出完手牌！{seatViewOf(viewerSeat)?.finish_rank ? `（${FINISH_LABELS[seatViewOf(viewerSeat).finish_rank]}）` : ""}
                            </Typography>
                        ) : (
                            handRows.map((row, rowIdx) => {
                                const cardWidth = row.length > 10 ? 44 : 50;
                                const overlapPx = row.length > 1 ? Math.max(16, Math.min(26, Math.round(cardWidth * 0.56))) : 0;
                                return (
                                    <Box key={rowIdx} sx={{ display: "flex", justifyContent: "center", overflowX: "visible", pt: 1.1 }}>
                                        {row.map((card, idx) => (
                                            <PlayingCard
                                                key={card}
                                                data-card-id={card}
                                                card={card}
                                                size={cardWidth}
                                                selected={selected.includes(card)}
                                                preview={swipePreview.includes(card)}
                                                wild={isWild(card, level)}
                                                highlight={tributeAllowed.has(card) || returnAllowed.has(card)}
                                                onPointerDown={handleCardPointerDown(card)}
                                                sx={{ ml: idx === 0 ? 0 : `-${overlapPx}px` }}
                                            />
                                        ))}
                                    </Box>
                                );
                            })
                        )}
                    </Stack>
                ) : (
                    <Typography sx={{ textAlign: "center", fontSize: 12.5, color: "#cbd5e1", py: 1 }}>
                        正在观战（只能看到公开牌面与各家剩余张数）
                    </Typography>
                )}
            </Box>

            {/* 更多菜单 */}
            <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
                <MenuItem onClick={() => { setMenuAnchor(null); setHistoryOpen(true); }}>出牌记录</MenuItem>
                <MenuItem onClick={() => { setMenuAnchor(null); setGuideOpen(true); }}>电脑怎么出牌？</MenuItem>
                {inviteUrl && (
                    <MenuItem onClick={() => { setMenuAnchor(null); navigator.clipboard?.writeText(inviteUrl); }}>复制邀请链接</MenuItem>
                )}
                {snapshot.viewer.can_manage && (
                    <MenuItem onClick={async () => { setMenuAnchor(null); const res = await run("rotate_invite"); if (res && onRotateInvite) onRotateInvite(res); }}>
                        生成新链接
                    </MenuItem>
                )}
                {detailPath && onNavigate && (
                    <MenuItem onClick={() => { setMenuAnchor(null); onNavigate(detailPath); }}>牌局详情</MenuItem>
                )}
                {snapshot.viewer.can_manage && game.status !== "completed" && <Divider />}
                {snapshot.viewer.can_manage && game.status !== "completed" && (
                    <MenuItem onClick={() => { setMenuAnchor(null); run("end_game"); }} sx={{ color: "error.main", fontWeight: 700 }}>
                        结束牌局
                    </MenuItem>
                )}
            </Menu>

            <HistoryDialog open={historyOpen} onClose={() => setHistoryOpen(false)} history={history} players={snapshot.players} level={level} />
            <BotGuideDialog open={guideOpen} onClose={() => setGuideOpen(false)} />
            <ChooseComboDialog open={Boolean(comboChoices)} options={comboChoices || []} onChoose={handleChooseCombo} onClose={() => setComboChoices(null)} />
        </Box>
    );
}
