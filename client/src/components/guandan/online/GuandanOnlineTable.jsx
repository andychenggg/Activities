import { useEffect, useMemo, useRef, useState } from "react";
import {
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
    useMediaQuery,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import HistoryIcon from "@mui/icons-material/History";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import WifiOffIcon from "@mui/icons-material/WifiOff";
import {
    beats,
    cardLabel,
    cardRank,
    interpretations,
    isWild,
    rankLabel,
    returnCandidates,
    smartPick,
    tributeCandidates,
} from "../../../utils/guandanCards";
import { fullViewportHeight } from "../../../utils/viewport";
import { readCounterPref, writeCounterPref } from "../../../utils/tablePref";
import CardCounter from "./CardCounter";
import { BotGuideDialog, ChooseComboDialog, HistoryDialog, SettingsDialog } from "./GuandanDialogs";
import GuandanLobby from "./GuandanLobby";
import PlayingCard, { CardRow } from "./PlayingCard";

const FINISH_LABELS = { 1: "头游", 2: "二游", 3: "三游", 4: "末游" };
const DEFAULT_NEXT_HAND_DELAY_SEC = 8;
const teamOf = (seat) => seat % 2;

function seatLastMove(history, seatIndex) {
    for (let i = history.length - 1; i >= 0; i -= 1) {
        if (history[i].seat_index === seatIndex) return history[i];
    }
    return null;
}

function SeatBadge({
    player,
    seatView,
    isTeammate,
    teamTag = null,
    isActing,
    lastMove,
    level,
    compact = false,
    inline = false,
    dense = false,
}) {
    if (!player) return null;
    const finishText = seatView?.finish_rank ? FINISH_LABELS[seatView.finish_rank] : null;
    const tagBg = teamTag === "甲队" ? "#0f766e" : "#b45309";
    if (inline) {
        return (
            <Paper
                elevation={0}
                data-seat-index={player.seat_index}
                sx={{
                    px: 1,
                    py: 0.35,
                    borderRadius: 99,
                    bgcolor: isActing ? "rgba(245,158,11,.24)" : "rgba(0,0,0,.34)",
                    border: isActing ? "1.5px solid #fbbf24" : "1px solid rgba(255,255,255,.16)",
                    color: "#fff",
                    maxWidth: "min(92%, 440px)",
                }}
            >
                <Stack direction="row" spacing={0.6} alignItems="center" sx={{ minWidth: 0 }}>
                    <Typography noWrap sx={{ fontWeight: 900, fontSize: 11.5, maxWidth: 116 }}>
                        {player.name}
                    </Typography>
                    {isTeammate && (
                        <Chip
                            size="small"
                            label="队友"
                            sx={{ height: 17, fontSize: 10, fontWeight: 900, bgcolor: "#10b981", color: "#fff", flexShrink: 0 }}
                        />
                    )}
                    {!isTeammate && teamTag && (
                        <Chip
                            size="small"
                            label={teamTag}
                            sx={{ height: 17, fontSize: 10, fontWeight: 900, bgcolor: tagBg, color: "#fff", flexShrink: 0 }}
                        />
                    )}
                    {seatView && (
                        <Typography sx={{ fontSize: 11, fontWeight: 800, color: seatView.card_count <= 3 ? "#fca5a5" : "#e2e8f0", whiteSpace: "nowrap", flexShrink: 0 }}>
                            {seatView.card_count} 张
                        </Typography>
                    )}
                    {finishText && (
                        <Chip size="small" label={finishText} sx={{ height: 17, fontSize: 10, fontWeight: 900, bgcolor: "#f59e0b", color: "#1c1917", flexShrink: 0 }} />
                    )}
                    {player.auto_play && (
                        <Chip size="small" label="托管" sx={{ height: 17, fontSize: 10, bgcolor: "rgba(255,255,255,.2)", color: "#fff", flexShrink: 0 }} />
                    )}
                    {lastMove && (
                        <Typography
                            noWrap
                            sx={{
                                fontSize: 10.5,
                                color: lastMove.action === "pass" ? "#cbd5e1" : "#fde68a",
                                fontWeight: 700,
                                maxWidth: 108,
                            }}
                        >
                            {lastMove.action === "pass" ? "不出" : (lastMove.combo?.label || `${lastMove.cards?.length || 0} 张`)}
                        </Typography>
                    )}
                </Stack>
            </Paper>
        );
    }
    return (
        <Paper
            elevation={0}
            data-seat-index={player.seat_index}
            sx={{
                px: dense ? 0.85 : (compact ? 1 : 1.25),
                py: dense ? 0.45 : (compact ? 0.65 : 0.85),
                borderRadius: 2,
                bgcolor: isActing ? "rgba(245,158,11,.24)" : "rgba(0,0,0,.32)",
                border: isActing ? "1.5px solid #fbbf24" : "1px solid rgba(255,255,255,.16)",
                color: "#fff",
                minWidth: dense ? 84 : (compact ? 92 : 124),
                maxWidth: dense ? 124 : (compact ? 132 : 200),
            }}
        >
            <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="space-between">
                <Typography noWrap sx={{ fontWeight: 900, fontSize: compact || dense ? 12 : 13 }}>
                    {player.name}
                </Typography>
                {isTeammate && (
                    <Chip
                        size="small"
                        label="队友"
                        sx={{ height: 18, fontSize: 10, fontWeight: 900, bgcolor: "#10b981", color: "#fff" }}
                    />
                )}
                {!isTeammate && teamTag && (
                    <Chip
                        size="small"
                        label={teamTag}
                        sx={{ height: 18, fontSize: 10, fontWeight: 900, bgcolor: tagBg, color: "#fff" }}
                    />
                )}
            </Stack>
            <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mt: dense ? 0.2 : 0.35 }} flexWrap="wrap" useFlexGap>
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
                <Box sx={{ mt: dense ? 0.2 : 0.45 }}>
                    {lastMove.action === "pass" ? (
                        <Typography sx={{ fontSize: 11, color: "#cbd5e1", fontWeight: 700 }}>不出</Typography>
                    ) : (
                        <Typography noWrap sx={{ fontSize: 11, color: "#fde68a", fontWeight: 700 }}>
                            {lastMove.combo?.label || `${lastMove.cards?.length || 0} 张`}
                        </Typography>
                    )}
                </Box>
            )}
            {lastMove?.cards?.length > 0 && !compact && !dense && (
                <CardRow cards={lastMove.cards} size="xs" overlap={0.56} level={level} sx={{ mt: 0.35, justifyContent: "flex-start" }} />
            )}
        </Paper>
    );
}

export default function GuandanOnlineTable({
    snapshot,
    connectionWarning = "",
    lobbyNotice = "",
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
    // 乐观显示：前端校验通过后点“出牌”或“不出”立刻更新牌桌，不等网络往返；服务端拒绝时自动撤回
    const [pending, setPending] = useState(null);
    const [actionError, setActionError] = useState("");
    const [showCounter, setShowCounter] = useState(() => readCounterPref("guandan", true));
    const [counterExpanded, setCounterExpanded] = useState(false);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [guideOpen, setGuideOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [menuAnchor, setMenuAnchor] = useState(null);
    const [comboChoices, setComboChoices] = useState(null);
    const [hintIndex, setHintIndex] = useState(0);
    const [clockOffset, setClockOffset] = useState(0);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [swipePreview, setSwipePreview] = useState([]);
    const swipeRef = useRef({ active: false, startCard: null, moved: false, cards: [] });
    const pointerUpHandlerRef = useRef(null);
    const ignorePointerClickRef = useRef(false);
    const ignorePointerClickTimerRef = useRef(null);
    const shortLandscape = useMediaQuery("(min-width: 620px) and (max-height: 460px)");
    const isNarrowPortrait = useMediaQuery("(max-width: 599.95px)");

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
            const localNow = Date.now();
            setNowMs(localNow);
            setClockOffset(Number(snapshot.server_now_ms) - localNow);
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

    // 牌桌上的操作提示几秒后自动消失（点一下也会消失）
    useEffect(() => {
        if (!actionError || game.status === "lobby") return undefined;
        const timer = window.setTimeout(() => setActionError(""), 3500);
        return () => window.clearTimeout(timer);
    }, [actionError, game.status]);

    // 旋转或视口尺寸大幅变化时关闭菜单、弹窗和记牌器浮层，避免旧锚点错位与 WebKit 弹窗视口异常
    useEffect(() => {
        let lastWidth = window.innerWidth;
        let lastHeight = window.innerHeight;
        const closePopups = () => {
            setMenuAnchor(null);
            setSettingsOpen(false);
            setHistoryOpen(false);
            setGuideOpen(false);
            setComboChoices(null);
            setCounterExpanded(false);
        };
        const onResize = () => {
            const w = window.innerWidth;
            const h = window.innerHeight;
            if (w !== lastWidth || Math.abs(h - lastHeight) > 80) {
                lastWidth = w;
                lastHeight = h;
                closePopups();
            }
        };
        const mql = window.matchMedia?.("(orientation: landscape)");
        let ro = null;
        if (typeof ResizeObserver !== "undefined") {
            ro = new ResizeObserver(onResize);
            ro.observe(document.documentElement);
        }
        window.addEventListener("orientationchange", closePopups);
        window.addEventListener("resize", onResize);
        window.visualViewport?.addEventListener("resize", onResize);
        mql?.addEventListener?.("change", closePopups);
        return () => {
            ro?.disconnect();
            window.removeEventListener("orientationchange", closePopups);
            window.removeEventListener("resize", onResize);
            window.visualViewport?.removeEventListener("resize", onResize);
            mql?.removeEventListener?.("change", closePopups);
        };
    }, []);

    // 全局 pointerup / pointercancel 兜底：防止划牌移出手牌区或 WebKit 未支持 pointerCapture 时预览卡住
    useEffect(() => {
        const onWinUp = () => {
            if (swipeRef.current.active && pointerUpHandlerRef.current) {
                pointerUpHandlerRef.current();
            }
        };
        window.addEventListener("pointerup", onWinUp);
        window.addEventListener("pointercancel", onWinUp);
        return () => {
            window.removeEventListener("pointerup", onWinUp);
            window.removeEventListener("pointercancel", onWinUp);
            if (ignorePointerClickTimerRef.current) {
                window.clearTimeout(ignorePointerClickTimerRef.current);
                ignorePointerClickTimerRef.current = null;
            }
        };
    }, []);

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

    const act = async (commandName, payload, optimistic) => {
        if (busy) return null;
        setPending(optimistic);
        try {
            return await run(commandName, payload);
        } finally {
            setPending(null);
        }
    };

    const actingSeats = hand?.acting_seats || [];
    const myTurn = isSeated && game.status === "playing" && !game.paused && actingSeats.includes(viewerSeat);
    const phase = hand?.phase || "playing";
    const leadCombo = hand?.lead && hand.lead.seat_index !== viewerSeat ? hand.lead.combo : null;

    // 提牌时实时前端校验：凑牌过程中静默控制“出牌”按钮亮/灰，点击灰按钮原地提示原因、不发请求也不乐观上桌
    const playCheck = useMemo(() => {
        if (!myTurn || phase !== "playing" || selected.length === 0) return null;
        const allInterp = interpretations(selected, level);
        if (!allInterp.length) return { error: "这几张牌不是合法牌型" };
        const validInterp = leadCombo ? allInterp.filter(item => beats(item, leadCombo)) : allInterp;
        if (!validInterp.length) {
            return { error: `${allInterp[allInterp.length - 1].label}压不过${leadCombo.label}` };
        }
        if (validInterp.length > 1) return { choices: validInterp };
        return { combo: validInterp[0] };
    }, [myTurn, phase, selected, level, leadCombo]);
    const canPlaySelected = Boolean(playCheck && !playCheck.error);

    const tributeAllowed = useMemo(() => {
        if (!myTurn || phase !== "tribute") return new Set();
        return new Set(tributeCandidates(myCards, level));
    }, [myTurn, phase, myCards, level]);

    const returnAllowed = useMemo(() => {
        if (!myTurn || phase !== "return") return new Set();
        return new Set(returnCandidates(myCards, level));
    }, [myTurn, phase, myCards, level]);

    if (game.status === "lobby") {
        return (
            <>
                <GuandanLobby
                    snapshot={snapshot}
                    busy={busy}
                    error={actionError}
                    connectionWarning={connectionWarning}
                    notice={lobbyNotice}
                    inviteUrl={inviteUrl}
                    onCommand={run}
                    onSit={onSit}
                    onBack={onBack}
                    onRotateInvite={onRotateInvite}
                    onOpenSettings={snapshot.viewer.can_manage ? () => setSettingsOpen(true) : null}
                />
                {settingsOpen && (
                    <SettingsDialog
                        open
                        onClose={() => setSettingsOpen(false)}
                        turnSeconds={game.turn_seconds}
                        busy={busy}
                        onChangeTurnSeconds={seconds => run("update_settings", { turnSeconds: seconds })}
                    />
                )}
            </>
        );
    }

    const baseSeat = isSeated ? viewerSeat : 0;
    const topSeat = (baseSeat + 2) % 4;
    const leftSeat = (baseSeat + 3) % 4;
    const rightSeat = (baseSeat + 1) % 4;

    const playerOf = (seat) => snapshot.players.find(p => p.seat_index === seat);
    const seatViewOf = (seat) => table?.seats?.find(s => s.seat_index === seat);

    const effectiveNow = nowMs + clockOffset;
    const maxTurnSec = Number(game.turn_seconds) > 0 ? Number(game.turn_seconds) : null;
    const rawDeadlineLeftSec = snapshot.hand?.deadline_ms && !game.paused
        ? Math.max(0, Math.ceil((snapshot.hand.deadline_ms - effectiveNow) / 1000))
        : null;
    const deadlineLeftSec = rawDeadlineLeftSec !== null && maxTurnSec !== null
        ? Math.min(maxTurnSec, rawDeadlineLeftSec)
        : rawDeadlineLeftSec;
    const maxNextHandSec = Number(snapshot.hand?.result_delay_ms) > 0
        ? Math.ceil(Number(snapshot.hand.result_delay_ms) / 1000)
        : DEFAULT_NEXT_HAND_DELAY_SEC;
    const rawNextHandSec = snapshot.hand?.next_hand_at_ms && !game.paused
        ? Math.max(0, Math.ceil((snapshot.hand.next_hand_at_ms - effectiveNow) / 1000))
        : null;
    const nextHandSec = rawNextHandSec !== null
        ? Math.min(maxNextHandSec, rawNextHandSec)
        : null;

    const myTeam = isSeated ? teamOf(viewerSeat) : 0;
    const oppTeam = 1 - myTeam;
    const headerLevelShort = isSeated
        ? `我方 ${rankLabel(game.team_levels[myTeam])} · 对方 ${rankLabel(game.team_levels[oppTeam])} · 打 ${rankLabel(level)}`
        : `甲 ${rankLabel(game.team_levels[0])} · 乙 ${rankLabel(game.team_levels[1])} · 打 ${rankLabel(level)}`;
    const headerLevelFull = isSeated
        ? `我方 ${rankLabel(game.team_levels[myTeam])} 级 · 对方 ${rankLabel(game.team_levels[oppTeam])} 级 · 本把打 ${rankLabel(level)}`
        : `甲队 ${rankLabel(game.team_levels[0])} 级 · 乙队 ${rankLabel(game.team_levels[1])} 级 · 本把打 ${rankLabel(level)}`;

    const getTributeBlockReason = (cardId) => {
        if (isWild(cardId, level)) return "红桃级牌（逢人配）不能进贡，请选金色标记的最大牌";
        return "进贡必须选除红桃级牌外最大的一张牌（金色标记）";
    };

    const getReturnBlockReason = (cardId) => {
        const lvlText = rankLabel(level);
        if (isWild(cardId, level)) return `当前打 ${lvlText} 级，红桃级牌（逢人配）不能还贡，请选金色标记的 2–10 非级牌`;
        const rank = cardRank(cardId);
        if (rank >= 16) return `当前打 ${lvlText} 级，大小王不能还贡，请选金色标记的 2–10 非级牌`;
        if (rank === level && rank <= 10) return `当前打 ${lvlText} 级，本把级牌不能还贡，请选金色标记的 2–10 非级牌`;
        return `当前打 ${lvlText} 级，不能还 J/Q/K/A、大小王、级牌及红桃逢人配，请选金色标记的 2–10 非级牌`;
    };

    // 点选/划牌处理
    const toggleCard = (cardId) => {
        if (game.paused) return;
        if (myTurn && phase === "tribute") {
            if (!tributeAllowed.has(cardId)) {
                setActionError(getTributeBlockReason(cardId));
                return;
            }
            setActionError("");
            setSelected(prev => (prev.length === 1 && prev[0] === cardId ? [] : [cardId]));
            return;
        }
        if (myTurn && phase === "return") {
            if (!returnAllowed.has(cardId)) {
                setActionError(getReturnBlockReason(cardId));
                return;
            }
            setActionError("");
            setSelected(prev => (prev.length === 1 && prev[0] === cardId ? [] : [cardId]));
            return;
        }
        setActionError("");
        if (phase === "tribute" || phase === "return") {
            setSelected(prev => (prev.length === 1 && prev[0] === cardId ? [] : [cardId]));
            return;
        }
        setSelected(prev => (prev.includes(cardId) ? prev.filter(id => id !== cardId) : [...prev, cardId]));
    };

    const clearIgnorePointerClick = () => {
        ignorePointerClickRef.current = false;
        if (ignorePointerClickTimerRef.current) {
            window.clearTimeout(ignorePointerClickTimerRef.current);
            ignorePointerClickTimerRef.current = null;
        }
    };

    const scheduleClearIgnorePointerClick = () => {
        if (ignorePointerClickTimerRef.current) {
            window.clearTimeout(ignorePointerClickTimerRef.current);
        }
        ignorePointerClickTimerRef.current = window.setTimeout(() => {
            ignorePointerClickRef.current = false;
            ignorePointerClickTimerRef.current = null;
        }, 400);
    };

    const handleCardPointerDown = (cardId) => (event) => {
        if (!isSeated || game.status !== "playing" || game.paused) return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (ignorePointerClickTimerRef.current) {
            window.clearTimeout(ignorePointerClickTimerRef.current);
            ignorePointerClickTimerRef.current = null;
        }
        ignorePointerClickRef.current = true;
        try {
            event.currentTarget.setPointerCapture?.(event.pointerId);
        } catch {
            // WebKit 合成触控或非活跃 pointerId 可能抛 NotFoundError，忽略并由容器与全局事件接管
        }
        swipeRef.current = { active: true, startCard: cardId, moved: false, cards: [cardId] };
        setSwipePreview([cardId]);
    };

    const handleHandPointerMove = (event) => {
        if (!swipeRef.current.active || game.paused) return;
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
        scheduleClearIgnorePointerClick();
        if (game.paused) return;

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
            setSelected(prev => {
                const sameSelection = prev.length === picked.length && picked.every(id => prev.includes(id));
                return sameSelection ? [] : picked;
            });
            setActionError("");
        } else {
            setActionError(leadCombo ? "划过的牌里没有能压过当前牌型的组合" : "划过的牌凑不出两张以上的合法牌型");
        }
    };
    pointerUpHandlerRef.current = handleHandPointerUp;

    const handleCardClick = (cardId) => (event) => {
        if (ignorePointerClickRef.current) {
            // 屏蔽紧随 pointerdown/pointerup（单点或划牌）派发的浏览器合成 click，防止双触发或误反选；
            // 若前一次划牌未在按钮上产生 click、紧接着通过 DOM el.click() 触发（!isTrusted && detail === 0），则放行。
            const isProgrammaticClick = !event.nativeEvent?.isTrusted && event.detail === 0;
            clearIgnorePointerClick();
            if (!isProgrammaticClick) return;
        }
        if (!isSeated || game.status !== "playing" || game.paused) return;
        toggleCard(cardId);
    };

    const handleCardKeyDown = (cardId) => (event) => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            clearIgnorePointerClick();
            if (!isSeated || game.status !== "playing" || game.paused) return;
            toggleCard(cardId);
        }
    };

    const handleFeltBlankClick = (event) => {
        if (event.target.closest("button, a, [role='button'], [data-seat-index]")) return;
        if (counterExpanded) setCounterExpanded(false);
        if (!game.paused && selected.length > 0) {
            setSelected([]);
            setActionError("");
        }
    };

    const handlePlayClick = async () => {
        if (!selected.length) return;
        const allInterp = interpretations(selected, level);
        if (!allInterp.length) {
            setActionError("这几张牌不是合法牌型");
            return;
        }
        const validInterp = leadCombo ? allInterp.filter(item => beats(item, leadCombo)) : allInterp;
        if (validInterp.length === 0) {
            setActionError(`${allInterp[allInterp.length - 1].label}压不过${leadCombo.label}`);
            return;
        }
        if (validInterp.length > 1) {
            setActionError("");
            setComboChoices({ cards: selected.slice(), options: validInterp });
            return;
        }
        const cards = selected.slice();
        const combo = validInterp[0];
        setActionError("");
        const res = await act("play", { cards, chosenKey: combo.key }, { action: "play", cards: combo.cards, combo });
        if (res) setSelected([]);
    };

    const handleChooseCombo = async (chosenKey) => {
        const current = comboChoices;
        setComboChoices(null);
        if (!current) return;
        const combo = current.options.find(item => item.key === chosenKey);
        if (!combo) return;
        const res = await act("play", { cards: current.cards, chosenKey }, { action: "play", cards: combo.cards, combo });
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
        if (!tributeAllowed.has(selected[0])) {
            setActionError(getTributeBlockReason(selected[0]));
            return;
        }
        const res = await run("tribute", { card: selected[0] });
        if (res) setSelected([]);
    };

    const handleReturn = async () => {
        if (selected.length !== 1) return;
        if (!returnAllowed.has(selected[0])) {
            setActionError(getReturnBlockReason(selected[0]));
            return;
        }
        const res = await run("return", { card: selected[0] });
        if (res) setSelected([]);
    };

    // 手牌分两行展示（竖屏/常规屏超过 14 张时上下两排，避免挤成一条；手机矮横屏宽度充裕且含还贡 28 张保持单排省高度），所有行共用同一牌宽保证上下两排牌大小一致
    const shownCards = pending?.action === "play" ? myCards.filter(card => !pending.cards.includes(card)) : myCards;
    const singleRowLimit = shortLandscape ? 30 : 14;
    const handRows = shownCards.length > singleRowLimit
        ? [shownCards.slice(0, Math.ceil(shownCards.length / 2)), shownCards.slice(Math.ceil(shownCards.length / 2))]
        : [shownCards];
    const displayLead = pending?.action === "play"
        ? { seat_index: viewerSeat, cards: pending.cards, combo: pending.combo }
        : hand?.lead;
    const playBlocked = selected.length > 0 && !canPlaySelected;
    const maxHandRowLen = Math.max(0, ...handRows.map(row => row.length));
    // 矮横屏牌宽受可用高度约束固定 38px，避免 18 张以下反向放大撑高底栏挤压牌桌
    const handCardWidth = shortLandscape
        ? 38
        : (maxHandRowLen > 10 ? 44 : 50);
    const handOverlapPx = maxHandRowLen > 1
        ? (shortLandscape
            ? (maxHandRowLen > 20 ? Math.round(handCardWidth * 0.52) : Math.round(handCardWidth * 0.48))
            : Math.max(16, Math.min(26, Math.round(handCardWidth * 0.56))))
        : 0;

    const lastRecord = snapshot.records?.[snapshot.records.length - 1] || null;
    const history = hand?.history || [];
    const nameOf = (seat) => playerOf(seat)?.name || `${seat + 1} 号位`;
    const isAbandoned = Boolean(snapshot.hand?.abandoned || hand?.phase === "abandoned" || hand?.abandoned);
    const showResultOverlay = phase === "finished" || phase === "abandoned" || game.status === "completed";
    const currentHandRecord = !isAbandoned && lastRecord && (!snapshot.hand?.number || lastRecord.hand_number === snapshot.hand.number)
        ? lastRecord
        : null;
    const isTributeOrReturnTurn = myTurn && (phase === "tribute" || phase === "return");
    const lastPlayEntry = (() => {
        for (let i = history.length - 1; i >= 0; i -= 1) {
            if (history[i].action === "play") return history[i];
        }
        return null;
    })();
    const windPickup = hand?.wind_pickup || null;
    const derivedJiefeng = Boolean(
        !displayLead
        && phase === "playing"
        && hand?.current_seat !== null
        && hand?.current_seat !== undefined
        && lastPlayEntry
        && (lastPlayEntry.seat_index + 2) % 4 === hand.current_seat
        && (hand.finish_order || []).includes(lastPlayEntry.seat_index)
    );
    const isJiefeng = Boolean(
        !displayLead
        && phase === "playing"
        && ((windPickup && windPickup.to_seat === hand?.current_seat) || derivedJiefeng)
    );
    const jiefengFromSeat = windPickup?.from_seat ?? (derivedJiefeng ? lastPlayEntry?.seat_index : null);
    const jiefengToSeat = windPickup?.to_seat ?? hand?.current_seat;
    const waitingTurnLabel = (() => {
        if (pending?.action === "play") return "出牌中…";
        if (pending?.action === "pass") return "不出中…";
        if (game.paused) return "牌局已暂停";
        if (game.status !== "playing") return "";
        if (phase === "tribute") return "等待进贡…";
        if (phase === "return") return "等待还贡…";
        if (phase === "playing" && hand?.current_seat !== null && hand?.current_seat !== undefined) {
            return `等待 ${nameOf(hand.current_seat)} 出牌…`;
        }
        return "";
    })();
    const recordSummaryText = (() => {
        if (isAbandoned) {
            const doneCount = snapshot.records?.length || 0;
            return doneCount > 0
                ? `本把中途结束，未计入本把升级（前 ${doneCount} 把战绩已保留）`
                : "本把中途结束，未计入升级";
        }
        if (!currentHandRecord) return "";
        const winnerName = currentHandRecord.winner_team === 0 ? "甲队" : "乙队";
        const levelsText = `甲队 ${rankLabel(currentHandRecord.team_levels_after[0])} 级 / 乙队 ${rankLabel(currentHandRecord.team_levels_after[1])} 级`;
        const antiText = currentHandRecord.anti_tribute ? "（本把抗贡）" : "";
        if (currentHandRecord.game_winner !== null && currentHandRecord.game_winner !== undefined) {
            return `过 A 成功 · ${winnerName}赢得整局胜利（终局级数：${levelsText}）${antiText}`;
        }
        if (currentHandRecord.level === 14 && currentHandRecord.winner_team === currentHandRecord.playing_team) {
            return `${winnerName}胜，打 A 未过（队友末游），继续打 A → 最新级数：${levelsText}${antiText}`;
        }
        return `${winnerName}胜，升 ${currentHandRecord.upgrade} 级 → 最新级数：${levelsText}${antiText}`;
    })();
    const teamTagOf = (seat) => (!isSeated ? (seat % 2 === 0 ? "甲队" : "乙队") : null);
    const turnBtnSize = shortLandscape ? "small" : "medium";
    const clearSelection = () => {
        setSelected([]);
        setActionError("");
    };
    const turnActionButtons = (
        <>
            {isSeated && game.status === "playing" && phase === "tribute" && myTurn && (
                <Button size={turnBtnSize} variant="contained" color="warning" disabled={busy || selected.length !== 1 || !tributeAllowed.has(selected[0])} onClick={handleTribute}>
                    进贡
                </Button>
            )}
            {isSeated && game.status === "playing" && phase === "return" && myTurn && (
                <Button size={turnBtnSize} variant="contained" color="warning" disabled={busy || selected.length !== 1 || !returnAllowed.has(selected[0])} onClick={handleReturn}>
                    还贡
                </Button>
            )}
            {isSeated && game.status === "playing" && phase === "playing" && myTurn && !pending && (
                <>
                    <Button
                        size={turnBtnSize}
                        variant="outlined"
                        disabled={busy || !leadCombo}
                        onClick={() => { setActionError(""); setSelected([]); act("pass", {}, { action: "pass" }); }}
                        sx={{ color: "#fff", borderColor: "rgba(255,255,255,.4)", minWidth: shortLandscape ? 48 : 56, px: shortLandscape ? 1 : 1.5 }}
                    >
                        不出
                    </Button>
                    <Button
                        size={turnBtnSize}
                        variant="outlined"
                        disabled={busy || selected.length === 0}
                        onClick={clearSelection}
                        sx={{ color: "#e2e8f0", borderColor: "rgba(255,255,255,.35)", minWidth: shortLandscape ? 48 : 56, px: shortLandscape ? 1 : 1.5 }}
                    >
                        重选
                    </Button>
                    <Button
                        size={turnBtnSize}
                        variant="outlined"
                        disabled={busy}
                        onClick={handleHint}
                        sx={{ color: "#fde68a", borderColor: "rgba(253,230,138,.5)", minWidth: shortLandscape ? 48 : 56, px: shortLandscape ? 1 : 1.5 }}
                    >
                        提示
                    </Button>
                    <Button
                        size={turnBtnSize}
                        variant="contained"
                        color={playBlocked ? "inherit" : "warning"}
                        disabled={busy || selected.length === 0}
                        data-play-valid={selected.length > 0 ? String(canPlaySelected) : undefined}
                        onClick={handlePlayClick}
                        sx={{
                            minWidth: shortLandscape ? 52 : 60,
                            px: shortLandscape ? 1.25 : 1.75,
                            ...(playBlocked ? {
                                color: "rgba(255,255,255,.52)",
                                bgcolor: "rgba(255,255,255,.14)",
                                boxShadow: "none",
                                "&:hover": { bgcolor: "rgba(255,255,255,.2)", boxShadow: "none" },
                            } : {}),
                        }}
                    >
                        出牌
                    </Button>
                </>
            )}
            {isSeated && game.status === "playing" && !myTurn && !game.paused && phase === "playing" && selected.length > 0 && !isNarrowPortrait && (
                <Button
                    size={turnBtnSize}
                    variant="outlined"
                    disabled={busy}
                    onClick={clearSelection}
                    sx={{ color: "#e2e8f0", borderColor: "rgba(255,255,255,.35)", minWidth: 48, px: 1 }}
                >
                    重选
                </Button>
            )}
        </>
    );
    const hasPrimaryTurnButtons = isSeated && game.status === "playing" && myTurn && (
        phase === "tribute" || phase === "return" || (phase === "playing" && !pending)
    );
    const utilityButtons = (
        <>
            {isSeated && game.status === "playing" && !showResultOverlay && (
                <Button
                    size="small"
                    variant={mePlayer?.auto_play ? "contained" : "text"}
                    color={mePlayer?.auto_play ? "secondary" : "inherit"}
                    disabled={busy || game.paused}
                    onClick={() => run("set_auto", { on: !mePlayer?.auto_play })}
                    sx={{ color: "#fff", fontSize: 12, whiteSpace: "nowrap", px: { xs: 0.75, sm: 1 } }}
                >
                    {mePlayer?.auto_play ? "取消托管" : "托管"}
                </Button>
            )}
            <Button size="small" variant="text" startIcon={<HistoryIcon fontSize="small" />} onClick={() => setHistoryOpen(true)} sx={{ color: "#e2e8f0", fontSize: 12, whiteSpace: "nowrap", px: { xs: 0.75, sm: 1 } }}>
                出牌记录
            </Button>
            <Button size="small" variant="text" startIcon={<HelpOutlineIcon fontSize="small" />} onClick={() => setGuideOpen(true)} sx={{ color: "#e2e8f0", fontSize: 12, whiteSpace: "nowrap", px: { xs: 0.75, sm: 1 } }}>
                电脑怎么出牌？
            </Button>
        </>
    );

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
                sx={{
                    px: 1,
                    py: shortLandscape ? 0.35 : 0.75,
                    bgcolor: "rgba(0,0,0,.32)",
                    borderBottom: "1px solid rgba(255,255,255,.12)",
                    flexShrink: 0,
                }}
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
                    aria-label={showCounter ? "收起记牌器" : "展开记牌器"}
                    onClick={() => {
                        setShowCounter(v => {
                            const next = !v;
                            if (v) setCounterExpanded(false);
                            writeCounterPref("guandan", next);
                            return next;
                        });
                    }}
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

            {/* 顶栏以下主体包装层：承载离线轻提示、记牌器、牌桌、底栏及覆盖全桌的结算浮层 */}
            <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", position: "relative" }}>
                {/* 断网 / 连接中断浮层轻提示（不挤占牌桌高度） */}
                {connectionWarning && (
                    <Stack
                        direction="row"
                        spacing={0.6}
                        alignItems="center"
                        role="status"
                        data-testid="connection-banner"
                        sx={{
                            position: "absolute",
                            top: 6,
                            left: "50%",
                            transform: "translateX(-50%)",
                            zIndex: 45,
                            px: 1.4,
                            py: 0.4,
                            borderRadius: 99,
                            bgcolor: "rgba(127,29,29,.94)",
                            border: "1px solid rgba(252,165,165,.7)",
                            boxShadow: "0 6px 16px rgba(0,0,0,.4)",
                            color: "#fef2f2",
                            maxWidth: "calc(100% - 24px)",
                            pointerEvents: "none",
                        }}
                    >
                        <WifiOffIcon sx={{ fontSize: 15, flexShrink: 0 }} />
                        <Typography noWrap sx={{ fontSize: 12, fontWeight: 800 }}>
                            {connectionWarning}
                        </Typography>
                    </Stack>
                )}

                {/* 矮横屏操作提示浮在顶部记牌器上方，完全避让桌心文案与对家徽章 */}
                {actionError && shortLandscape && (
                    <Box
                        role="alert"
                        onClick={() => setActionError("")}
                        sx={{
                            position: "absolute",
                            left: "50%",
                            top: connectionWarning ? 36 : 4,
                            transform: "translateX(-50%)",
                            zIndex: 42,
                            maxWidth: "min(calc(100% - 16px), 520px)",
                            width: "max-content",
                            px: 1.4,
                            py: 0.35,
                            borderRadius: 2,
                            bgcolor: "rgba(15,23,42,.95)",
                            color: "#fde68a",
                            border: "1px solid rgba(253,230,138,.6)",
                            boxShadow: "0 6px 18px rgba(0,0,0,.4)",
                            fontSize: 12.5,
                            fontWeight: 900,
                            lineHeight: 1.3,
                            textAlign: "center",
                            cursor: "pointer",
                        }}
                    >
                        {actionError}
                    </Box>
                )}

                {/* 记牌器 */}
                {showCounter && hand && (
                    <Box data-guide="counter" sx={{ pt: shortLandscape ? 0.25 : 0.5, flexShrink: 0, position: "relative", zIndex: 15 }}>
                        <CardCounter
                            myCards={myCards}
                            history={history}
                            level={level}
                            compact={shortLandscape}
                            expanded={counterExpanded && !showResultOverlay}
                            onToggleExpanded={() => setCounterExpanded(v => !v)}
                        />
                    </Box>
                )}

                {/* 牌桌主体区（点空白桌布取消选牌 / 收起记牌器浮层） */}
                <Box
                    data-testid="table-felt"
                    onClick={handleFeltBlankClick}
                    sx={{
                        flex: 1,
                        minHeight: 0,
                        overflow: "hidden",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        px: 1,
                        py: shortLandscape ? 0.35 : 1,
                        position: "relative",
                    }}
                >
                    {/* 上方对家（队友 / 观战 3 号位） */}
                    <Box sx={{ display: "flex", justifyContent: "center", flexShrink: 0 }}>
                        <SeatBadge
                            player={playerOf(topSeat)}
                            seatView={seatViewOf(topSeat)}
                            isTeammate={isSeated}
                            teamTag={teamTagOf(topSeat)}
                            isActing={actingSeats.includes(topSeat)}
                            lastMove={seatLastMove(history, topSeat)}
                            level={level}
                            compact
                            inline={shortLandscape}
                        />
                    </Box>

                    {/* 中间行：上家 + 桌面出牌区 + 下家 */}
                    <Stack
                        direction="row"
                        alignItems="center"
                        justifyContent="space-between"
                        spacing={shortLandscape ? 0.75 : 1}
                        sx={{ flex: 1, minHeight: 0, my: shortLandscape ? 0.2 : 0.5 }}
                    >
                        <SeatBadge
                            player={playerOf(leftSeat)}
                            seatView={seatViewOf(leftSeat)}
                            isTeammate={false}
                            teamTag={teamTagOf(leftSeat)}
                            isActing={actingSeats.includes(leftSeat)}
                            lastMove={seatLastMove(history, leftSeat)}
                            level={level}
                            compact
                            dense={shortLandscape}
                        />

                        {/* 桌面中央状态与当前牌 */}
                        <Stack
                            data-testid="table-center"
                            alignItems="center"
                            justifyContent="center"
                            spacing={shortLandscape ? 0.35 : 0.75}
                            sx={{ flex: 1, minWidth: 0, textAlign: "center" }}
                        >
                            {!game.paused && phase === "tribute" && (
                                <Paper sx={{ px: 1.5, py: shortLandscape ? 0.55 : 1, bgcolor: "rgba(0,0,0,.55)", color: "#fde68a", borderRadius: 2 }}>
                                    <Typography sx={{ fontWeight: 900, fontSize: shortLandscape ? 12 : 13 }}>
                                        进贡阶段：{actingSeats.map(nameOf).join("、")} 请进贡最大牌
                                    </Typography>
                                </Paper>
                            )}

                            {!game.paused && phase === "return" && (
                                <Paper sx={{ px: shortLandscape ? 1.25 : 1.5, py: shortLandscape ? 0.45 : 1, bgcolor: "rgba(0,0,0,.55)", color: "#fde68a", borderRadius: 2 }}>
                                    <Typography sx={{ fontWeight: 900, fontSize: shortLandscape ? 12 : 13 }}>
                                        还贡阶段：{actingSeats.map(nameOf).join("、")} 请还一张 2-10 非级牌
                                    </Typography>
                                    {hand?.tribute?.transfers && (
                                        <Typography sx={{ fontSize: shortLandscape ? 11 : 11.5, color: "#fff", mt: 0.25 }}>
                                            贡牌：{hand.tribute.transfers.map(t => `${nameOf(t.from)}→${nameOf(t.to)} ${cardLabel(t.card)}`).join("；")}
                                        </Typography>
                                    )}
                                </Paper>
                            )}

                            {!game.paused && phase === "playing" && (
                                <>
                                    {hand?.tribute?.anti && history.length === 0 && (
                                        <Box
                                            data-testid="anti-tribute-banner"
                                            sx={{
                                                px: 1.1,
                                                py: 0.35,
                                                borderRadius: 2,
                                                bgcolor: "#f59e0b",
                                                color: "#1c1917",
                                                fontWeight: 900,
                                                fontSize: shortLandscape ? 11.5 : 12,
                                                lineHeight: 1.35,
                                                maxWidth: "100%",
                                                boxSizing: "border-box",
                                                textAlign: "center",
                                                whiteSpace: "normal",
                                                wordBreak: "normal",
                                                overflowWrap: "break-word",
                                            }}
                                        >
                                            本把抗贡<wbr /><Box component="span" sx={{ display: "inline-block", maxWidth: "100%" }}>（免进贡，头游首出）</Box>
                                        </Box>
                                    )}
                                    {displayLead ? (
                                        <Stack alignItems="center" spacing={shortLandscape ? 0.25 : 0.5} sx={{ width: "100%", minWidth: 0, overflow: "hidden", px: 0.25, boxSizing: "border-box" }}>
                                            <Typography
                                                noWrap={shortLandscape}
                                                sx={{
                                                    fontSize: shortLandscape ? 11.5 : 12,
                                                    lineHeight: 1.25,
                                                    color: "#e2e8f0",
                                                    fontWeight: 800,
                                                    maxWidth: "100%",
                                                    textAlign: "center",
                                                }}
                                            >
                                                {nameOf(displayLead.seat_index)}：{displayLead.combo?.label}
                                            </Typography>
                                            <CardRow
                                                cards={displayLead.cards}
                                                size={shortLandscape ? 32 : "sm"}
                                                overlap={0.58}
                                                fit
                                                maxPerRow={shortLandscape ? 10 : 8}
                                                level={level}
                                                sx={{ width: "100%" }}
                                            />
                                        </Stack>
                                    ) : isJiefeng ? (
                                        <Stack alignItems="center" spacing={shortLandscape ? 0.2 : 0.4} data-testid="jiefeng-banner">
                                            <Box
                                                sx={{
                                                    px: 1.1,
                                                    py: 0.25,
                                                    borderRadius: 99,
                                                    bgcolor: "#10b981",
                                                    color: "#fff",
                                                    fontWeight: 900,
                                                    fontSize: shortLandscape ? 11 : 12,
                                                    lineHeight: 1.3,
                                                    boxShadow: "0 2px 8px rgba(16,185,129,.4)",
                                                }}
                                            >
                                                队友接风
                                            </Box>
                                            <Typography sx={{ fontSize: shortLandscape ? 12 : 13, color: "#fde68a", fontWeight: 900 }}>
                                                {jiefengFromSeat !== null && jiefengFromSeat !== undefined
                                                    ? `${nameOf(jiefengFromSeat)}出完 · 轮到 ${nameOf(jiefengToSeat)} 接风首出`
                                                    : `接风 · 轮到 ${nameOf(jiefengToSeat)} 接风首出`}
                                            </Typography>
                                        </Stack>
                                    ) : (
                                        <Typography sx={{ fontSize: shortLandscape ? 12.5 : 13, color: "rgba(255,255,255,.78)", fontWeight: 800 }}>
                                            轮到 {nameOf(hand?.current_seat)} 首出
                                        </Typography>
                                    )}
                                    {pending?.action === "pass" && (
                                        <Chip size="small" label="不出" sx={{ bgcolor: "rgba(15,23,42,.72)", color: "#e2e8f0", fontWeight: 900, border: "1px solid rgba(255,255,255,.3)" }} />
                                    )}
                                </>
                            )}
                        </Stack>

                        <SeatBadge
                            player={playerOf(rightSeat)}
                            seatView={seatViewOf(rightSeat)}
                            isTeammate={false}
                            teamTag={teamTagOf(rightSeat)}
                            isActing={actingSeats.includes(rightSeat)}
                            lastMove={seatLastMove(history, rightSeat)}
                            level={level}
                            compact
                            dense={shortLandscape}
                        />
                    </Stack>

                    {/* 观战视角补充显示下方 1 号位（baseSeat）玩家卡片 */}
                    {!isSeated && (
                        <Box sx={{ display: "flex", justifyContent: "center", flexShrink: 0 }}>
                            <SeatBadge
                                player={playerOf(baseSeat)}
                                seatView={seatViewOf(baseSeat)}
                                isTeammate={false}
                                teamTag={teamTagOf(baseSeat)}
                                isActing={actingSeats.includes(baseSeat)}
                                lastMove={seatLastMove(history, baseSeat)}
                                level={level}
                                compact
                                inline={shortLandscape}
                            />
                        </Box>
                    )}
                </Box>

                {/* 底部操作区与手牌 */}
                <Box
                    data-testid="bottom-dock"
                    sx={{
                        position: "relative",
                        bgcolor: "rgba(0,0,0,.38)",
                        borderTop: "1px solid rgba(255,255,255,.14)",
                        px: 1,
                        pt: shortLandscape ? 0.4 : 0.75,
                        pb: shortLandscape ? 0.5 : 1.1,
                        flexShrink: 0,
                    }}
                >
                    {/* 操作提示（牌型不对、压不过、进贡/还贡不可选原因等）竖屏/桌面浮在按钮正上方，不挤动牌桌 */}
                    {actionError && !shortLandscape && (
                        <Box
                            role="alert"
                            onClick={() => setActionError("")}
                            sx={{
                                position: "absolute",
                                left: "50%",
                                top: 0,
                                transform: "translate(-50%, calc(-100% - 8px))",
                                zIndex: 35,
                                maxWidth: "min(calc(100% - 16px), 460px)",
                                width: "max-content",
                                px: 1.6,
                                py: 0.7,
                                borderRadius: 2,
                                bgcolor: "rgba(15,23,42,.92)",
                                color: "#fde68a",
                                border: "1px solid rgba(253,230,138,.55)",
                                boxShadow: "0 6px 18px rgba(0,0,0,.35)",
                                fontSize: 14,
                                fontWeight: 900,
                                lineHeight: 1.35,
                                textAlign: "center",
                                cursor: "pointer",
                            }}
                        >
                            {actionError}
                        </Box>
                    )}

                    {isSeated ? (
                        <>
                            {/* 操作按钮栏：手机竖屏固定两行高度（0px 跳动），宽屏/横屏固定单行高度 */}
                            {isNarrowPortrait ? (
                                <Box
                                    data-guide="actions"
                                    sx={{
                                        height: 70,
                                        mb: 0.5,
                                        display: "flex",
                                        flexDirection: "column",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        "& .MuiButton-root.Mui-disabled": {
                                            color: "rgba(255,255,255,.42)",
                                            borderColor: "rgba(255,255,255,.2)",
                                            bgcolor: "rgba(255,255,255,.08)",
                                        },
                                    }}
                                >
                                    <Stack direction="row" spacing={0.75} alignItems="center" justifyContent="center" sx={{ height: 36, width: "100%" }}>
                                        {hasPrimaryTurnButtons ? turnActionButtons : (
                                            <>
                                                {waitingTurnLabel && (
                                                    <Typography noWrap sx={{ fontSize: 12.5, color: "rgba(226,232,240,.8)", fontWeight: 700 }}>
                                                        {waitingTurnLabel}
                                                    </Typography>
                                                )}
                                                {!game.paused && game.status === "playing" && phase === "playing" && selected.length > 0 && (
                                                    <Button
                                                        size="small"
                                                        variant="outlined"
                                                        disabled={busy}
                                                        onClick={clearSelection}
                                                        sx={{ color: "#e2e8f0", borderColor: "rgba(255,255,255,.35)", minWidth: 48, py: 0.25, px: 1 }}
                                                    >
                                                        重选
                                                    </Button>
                                                )}
                                            </>
                                        )}
                                    </Stack>
                                    <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="center" sx={{ height: 30, width: "100%" }}>
                                        {utilityButtons}
                                    </Stack>
                                </Box>
                            ) : (
                                <Stack
                                    data-guide="actions"
                                    direction="row"
                                    spacing={0.75}
                                    alignItems="center"
                                    justifyContent="center"
                                    flexWrap="nowrap"
                                    sx={{
                                        height: shortLandscape ? 32 : 38,
                                        mb: shortLandscape ? 0.35 : 0.75,
                                        "& .MuiButton-root.Mui-disabled": {
                                            color: "rgba(255,255,255,.42)",
                                            borderColor: "rgba(255,255,255,.2)",
                                            bgcolor: "rgba(255,255,255,.08)",
                                        },
                                    }}
                                >
                                    {turnActionButtons}
                                    {utilityButtons}
                                </Stack>
                            )}

                            {/* 本人手牌（点选 + 横向划牌 + 键盘语义化） */}
                            <Stack
                                data-guide="hand"
                                spacing={0.5}
                                onPointerMove={handleHandPointerMove}
                                onPointerUp={handleHandPointerUp}
                                onPointerCancel={handleHandPointerUp}
                                sx={{ touchAction: "none", py: shortLandscape ? 0.25 : 0.5 }}
                            >
                                {shownCards.length === 0 ? (
                                    <Typography sx={{ textAlign: "center", fontSize: 13, color: "#fde68a", py: 1, fontWeight: 800 }}>
                                        你已出完手牌！{seatViewOf(viewerSeat)?.finish_rank ? `（${FINISH_LABELS[seatViewOf(viewerSeat).finish_rank]}）` : ""}
                                    </Typography>
                                ) : (
                                    handRows.map((row, rowIdx) => (
                                        <Box key={rowIdx} sx={{ display: "flex", justifyContent: "center", overflowX: "visible", pt: shortLandscape ? 0.65 : 1.1 }}>
                                            {row.map((card, idx) => {
                                                const isCandidate = tributeAllowed.has(card) || returnAllowed.has(card);
                                                return (
                                                    <PlayingCard
                                                        key={card}
                                                        data-card-id={card}
                                                        card={card}
                                                        size={handCardWidth}
                                                        interactive
                                                        disabled={game.paused || game.status !== "playing"}
                                                        selected={selected.includes(card)}
                                                        preview={swipePreview.includes(card)}
                                                        wild={isWild(card, level)}
                                                        highlight={isCandidate}
                                                        dimmed={isTributeOrReturnTurn && !isCandidate}
                                                        onPointerDown={handleCardPointerDown(card)}
                                                        onClick={handleCardClick(card)}
                                                        onKeyDown={handleCardKeyDown(card)}
                                                        sx={{ ml: idx === 0 ? 0 : `-${handOverlapPx}px` }}
                                                    />
                                                );
                                            })}
                                        </Box>
                                    ))
                                )}
                            </Stack>
                        </>
                    ) : shortLandscape ? (
                        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" sx={{ minHeight: 30 }}>
                            <Typography noWrap sx={{ fontSize: 11.5, color: "#cbd5e1", minWidth: 0 }}>
                                正在观战（只能看到公开牌面与各家剩余张数）
                            </Typography>
                            <Stack direction="row" spacing={0.5} alignItems="center" sx={{ flexShrink: 0 }}>
                                {utilityButtons}
                            </Stack>
                        </Stack>
                    ) : (
                        <>
                            <Stack
                                data-guide="actions"
                                direction="row"
                                spacing={0.75}
                                alignItems="center"
                                justifyContent="center"
                                sx={{ minHeight: 32, mb: 0.35 }}
                            >
                                {utilityButtons}
                            </Stack>
                            <Typography sx={{ textAlign: "center", fontSize: 12.5, color: "#cbd5e1", py: 0.5 }}>
                                正在观战（只能看到公开牌面与各家剩余张数）
                            </Typography>
                        </>
                    )}
                </Box>

                {/* 暂停防误触遮罩：覆盖牌桌与底栏，顶栏「继续」与弹窗内「继续打牌」均可恢复 */}
                {game.paused && !showResultOverlay && (
                    <Box
                        data-testid="paused-overlay"
                        sx={{
                            position: "absolute",
                            inset: 0,
                            zIndex: 28,
                            bgcolor: "rgba(9,24,18,.64)",
                            backdropFilter: "blur(1.5px)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            p: 2,
                        }}
                    >
                        <Paper
                            sx={{
                                px: shortLandscape ? 2.5 : 3,
                                py: shortLandscape ? 1.5 : 2.25,
                                borderRadius: 2.5,
                                bgcolor: "rgba(15,23,42,.95)",
                                border: "1px solid rgba(255,255,255,.2)",
                                color: "#fff",
                                textAlign: "center",
                                maxWidth: 340,
                                width: "100%",
                            }}
                        >
                            <Typography sx={{ fontWeight: 900, fontSize: shortLandscape ? 15 : 17, color: "#fde68a" }}>
                                牌局已暂停（{game.paused_by || "玩家"}）
                            </Typography>
                            <Typography sx={{ fontSize: 12.5, color: "#cbd5e1", mt: 0.5 }}>
                                暂停期间倒计时已冻结，手牌与托管已锁定
                            </Typography>
                            {isSeated && (
                                <Button
                                    variant="contained"
                                    color="success"
                                    size={shortLandscape ? "small" : "medium"}
                                    startIcon={<PlayArrowIcon />}
                                    disabled={busy}
                                    onClick={() => run("resume")}
                                    sx={{ mt: shortLandscape ? 1.25 : 1.75, fontWeight: 800 }}
                                >
                                    继续打牌
                                </Button>
                            )}
                        </Paper>
                    </Box>
                )}

                {/* 每把结束 / 整局结束结果浮层：覆罩牌桌+底栏区域，标题与操作栏固定、残牌列表内部滚动 */}
                {showResultOverlay && (
                    <Paper
                        data-testid="result-overlay"
                        sx={{
                            position: "absolute",
                            inset: shortLandscape ? 6 : 8,
                            zIndex: 30,
                            p: shortLandscape ? 1.25 : 2,
                            borderRadius: 2.5,
                            bgcolor: "rgba(15,23,42,.95)",
                            color: "#fff",
                            overflow: "hidden",
                            display: "flex",
                            flexDirection: "column",
                        }}
                    >
                        <Stack spacing={shortLandscape ? 0.35 : 0.75} sx={{ flexShrink: 0, mb: shortLandscape ? 0.75 : 1.1 }}>
                            <Typography sx={{ fontWeight: 900, fontSize: shortLandscape ? 16 : 18, color: "#fde68a", lineHeight: 1.25 }}>
                                {game.status === "completed"
                                    ? (game.winner_team !== null ? `整局结束 · ${game.winner_team === 0 ? "甲队" : "乙队"}过 A 获胜！` : "牌局已结束")
                                    : `第 ${snapshot.hand?.number || 1} 把结束`}
                            </Typography>
                            {recordSummaryText && (
                                <Typography sx={{ fontSize: shortLandscape ? 12 : 13, color: "#e2e8f0", lineHeight: 1.35 }}>
                                    {recordSummaryText}
                                </Typography>
                            )}
                        </Stack>

                        <Box
                            data-testid="result-seat-list"
                            sx={{
                                flex: 1,
                                minHeight: 0,
                                overflowY: "auto",
                                display: "grid",
                                gridTemplateColumns: shortLandscape ? "1fr 1fr" : "1fr",
                                alignContent: "start",
                                gap: shortLandscape ? 0.65 : 0.7,
                                pr: 0.25,
                            }}
                        >
                            {[0, 1, 2, 3]
                                .sort((a, b) => (seatViewOf(a)?.finish_rank ?? 9) - (seatViewOf(b)?.finish_rank ?? 9))
                                .map(seatIdx => {
                                    const sv = seatViewOf(seatIdx);
                                    const p = playerOf(seatIdx);
                                    const cardCount = Number(sv?.card_count ?? 0);
                                    const isSeatFinished = typeof sv?.finished === "boolean"
                                        ? sv.finished
                                        : (sv ? cardCount === 0 || (hand?.finish_order || []).includes(seatIdx) : false);
                                    const rankChipLabel = sv?.finish_rank
                                        ? FINISH_LABELS[sv.finish_rank]
                                        : (isAbandoned && !isSeatFinished && sv ? "未完" : "-");
                                    return (
                                        <Stack key={seatIdx} spacing={0.35} sx={{ px: 1, py: shortLandscape ? 0.5 : 0.65, borderRadius: 1.5, bgcolor: "rgba(255,255,255,.08)" }}>
                                            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={0.75}>
                                                <Typography noWrap sx={{ fontWeight: 800, fontSize: shortLandscape ? 12.5 : 13 }}>
                                                    {p?.name || `${seatIdx + 1} 号位`}（{seatIdx % 2 === 0 ? "甲队" : "乙队"}）
                                                </Typography>
                                                <Chip
                                                    size="small"
                                                    label={rankChipLabel}
                                                    sx={{ height: 20, flexShrink: 0, bgcolor: sv?.finish_rank === 1 ? "#f59e0b" : "rgba(255,255,255,.2)", color: sv?.finish_rank === 1 ? "#1c1917" : "#fff", fontWeight: 900 }}
                                                />
                                            </Stack>
                                            {!sv ? (
                                                <Typography sx={{ fontSize: 11, color: "#94a3b8" }}>未开局</Typography>
                                            ) : sv.remaining_cards?.length > 0 ? (
                                                <CardRow cards={sv.remaining_cards} size="xs" overlap={0.54} rowOverlap={0} fit maxPerRow={14} level={level} sx={{ width: "100%", justifyContent: "flex-start", rowGap: "3px" }} />
                                            ) : isSeatFinished ? (
                                                <Typography sx={{ fontSize: 11, color: "#94a3b8" }}>已出完</Typography>
                                            ) : (
                                                <Typography sx={{ fontSize: 11.5, color: "#cbd5e1" }}>
                                                    {isAbandoned ? `中途结束 · 剩 ${cardCount} 张` : `剩 ${cardCount} 张`}
                                                </Typography>
                                            )}
                                        </Stack>
                                    );
                                })}
                        </Box>

                        <Stack
                            data-testid="result-actions"
                            direction="row"
                            spacing={1}
                            justifyContent="flex-end"
                            alignItems="center"
                            sx={{
                                flexShrink: 0,
                                mt: shortLandscape ? 0.75 : 1.1,
                                pt: shortLandscape ? 0.5 : 0.75,
                                borderTop: "1px solid rgba(255,255,255,.12)",
                            }}
                        >
                            {game.status === "playing" && nextHandSec !== null && (
                                <Typography sx={{ fontSize: shortLandscape ? 12 : 12.5, color: "#cbd5e1", mr: "auto" }}>
                                    {nextHandSec} 秒后自动开下一把
                                </Typography>
                            )}
                            {game.status === "playing" && isSeated && mePlayer?.auto_play && (
                                <Button
                                    size={shortLandscape ? "small" : "medium"}
                                    variant="contained"
                                    color="secondary"
                                    disabled={busy}
                                    onClick={() => run("set_auto", { on: false })}
                                >
                                    取消托管
                                </Button>
                            )}
                            {game.status === "playing" && isSeated && !mePlayer?.ready && (
                                <Button size={shortLandscape ? "small" : "medium"} variant="contained" color="success" disabled={busy} onClick={() => run("ready")}>
                                    准备
                                </Button>
                            )}
                            {game.status === "playing" && isSeated && mePlayer?.ready && (
                                <Chip size={shortLandscape ? "small" : "medium"} label="已准备，等待其他玩家" color="success" />
                            )}
                            {game.status === "completed" && detailPath && onNavigate && (
                                <Button size={shortLandscape ? "small" : "medium"} variant="outlined" onClick={() => onNavigate(detailPath)} sx={{ color: "#fff", borderColor: "rgba(255,255,255,.4)" }}>
                                    查看战绩
                                </Button>
                            )}
                            {game.status === "completed" && onBack && (
                                <Button size={shortLandscape ? "small" : "medium"} variant="contained" onClick={onBack}>返回列表</Button>
                            )}
                        </Stack>
                    </Paper>
                )}
            </Box>

            {/* 更多菜单（关闭时立即卸载，避免 WebKit 旋转时残存固定层与退场动画阻塞） */}
            {Boolean(menuAnchor) && (
                <Menu anchorEl={menuAnchor} open disableScrollLock onClose={() => setMenuAnchor(null)}>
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
                    {snapshot.viewer.can_manage && game.status !== "completed" && (
                        <MenuItem onClick={() => { setMenuAnchor(null); setSettingsOpen(true); }}>
                            牌桌设置（{game.turn_seconds} 秒）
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
            )}

            {historyOpen && <HistoryDialog open onClose={() => setHistoryOpen(false)} history={history} players={snapshot.players} level={level} />}
            {guideOpen && <BotGuideDialog open onClose={() => setGuideOpen(false)} />}
            {settingsOpen && <SettingsDialog open onClose={() => setSettingsOpen(false)} turnSeconds={game.turn_seconds} busy={busy} onChangeTurnSeconds={seconds => run("update_settings", { turnSeconds: seconds })} />}
            {Boolean(comboChoices) && <ChooseComboDialog open options={comboChoices?.options || []} onChoose={handleChooseCombo} onClose={() => setComboChoices(null)} />}
        </Box>
    );
}
