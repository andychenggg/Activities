import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
    IconButton, ListItemIcon, Menu, MenuItem, Stack, Typography, useMediaQuery,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import HistoryIcon from "@mui/icons-material/History";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import StopCircleOutlinedIcon from "@mui/icons-material/StopCircleOutlined";
import BarChartIcon from "@mui/icons-material/BarChart";
import MenuBookOutlinedIcon from "@mui/icons-material/MenuBookOutlined";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import GridViewIcon from "@mui/icons-material/GridView";
import { fullViewportHeight } from "../../../utils/viewport";
import { describeBigTwoRules } from "../../../utils/bigTwoScoring";
import { BOT_LEVEL_LABELS, CARD_WIDTH, cardLabel, seatRelation, sortCards } from "../../../utils/bigTwoCards";
import PlayingCard, { CardRow } from "./PlayingCard";
import OnlineLobby from "./OnlineLobby";
import { BotExplainDialog, HistoryDrawer, RulesDialog } from "./OnlineDialogs";
import CardCounter from "./CardCounter";
import { smartPick } from "../../../utils/bigTwoCombos";

const SEATS = [0, 1, 2, 3];
const COUNTER_STORAGE_KEY = "scorehub:big-two-counter";

// 当前这一轮（从上次有人重新首出开始）每个座位最近的动作
function currentTrick(history) {
    let entries = [];
    let passes = 0;
    let closed = false;
    for (const entry of history || []) {
        if (entry.action === "play") {
            if (closed) entries = [];
            entries.push(entry);
            passes = 0;
            closed = false;
        } else if (entry.action === "pass") {
            entries.push(entry);
            passes += 1;
            if (passes >= 3) closed = true;
        }
    }
    if (closed) return new Map();
    const bySeat = new Map();
    entries.forEach(entry => bySeat.set(entry.seat_index, entry));
    return bySeat;
}

function useServerClock(serverNow) {
    const offset = useRef(0);
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => { if (serverNow) offset.current = serverNow - Date.now(); }, [serverNow]);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now() + offset.current), 250);
        return () => window.clearInterval(timer);
    }, []);
    return now;
}

function Countdown({ deadline, now, total, size = 44, children }) {
    if (!deadline) return children;
    const remaining = Math.max(0, deadline - now);
    const value = total ? Math.min(100, (remaining / (total * 1000)) * 100) : 0;
    const color = remaining < 8000 ? "#f97316" : "#fbbf24";
    return <Box sx={{ position: "relative", width: size, height: size, flex: "0 0 auto" }}>
        <CircularProgress variant="determinate" value={value} size={size} thickness={3.5} sx={{ position: "absolute", inset: 0, color }} />
        <Box sx={{ position: "absolute", inset: 3, display: "grid", placeItems: "center" }}>{children}</Box>
        <Box sx={{ position: "absolute", right: -6, bottom: -6, minWidth: 20, height: 20, px: 0.4, borderRadius: "10px", bgcolor: color, color: "#3b1208", fontSize: 11, fontWeight: 900, display: "grid", placeItems: "center" }}>{Math.ceil(remaining / 1000)}</Box>
    </Box>;
}

function Avatar({ player, size = 38 }) {
    return <Box sx={{ width: size, height: size, flex: "0 0 auto", borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: player?.is_bot ? "#ffe4dc" : "#fff7f3", color: "#b33d2a", fontWeight: 900, border: "2px solid rgba(255,255,255,.75)" }}>
        {player?.is_bot ? <SmartToyOutlinedIcon fontSize="small" /> : Array.from(player?.name || "?")[0]}
    </Box>;
}

function SeatBubble({ text, tone = "neutral" }) {
    if (!text) return null;
    const colors = { neutral: ["rgba(255,255,255,.92)", "#5b1d12"], muted: ["rgba(0,0,0,.35)", "#f1f5f9"] }[tone];
    return <Box sx={{ px: 1, py: 0.25, borderRadius: "10px", bgcolor: colors[0], color: colors[1], fontSize: 12.5, fontWeight: 900, whiteSpace: "nowrap" }}>{text}</Box>;
}

// 某个座位在本轮的最近动作：当前压着的那手牌在中间显示，这里只显示“不要”或已被压过的牌
function SeatAction({ entry, leadSeat }) {
    if (!entry) return null;
    if (entry.action === "pass") return <SeatBubble text="不要" tone="muted" />;
    if (entry.action === "play" && entry.seat_index !== leadSeat) return <CardRow cards={entry.cards} size="xs" overlap={0.5} sx={{ opacity: 0.6 }} />;
    return null;
}

function OpponentPanel({ player, seat, relation, score, active, deadline, now, turnSeconds, compact, wide = false }) {
    const count = seat?.card_count ?? 0;
    const last = count === 1;
    const chips = <>
        {player?.is_bot && <Chip size="small" label={`电脑·${BOT_LEVEL_LABELS[player.bot_level]}`} sx={{ height: 18, fontSize: 10.5, bgcolor: "rgba(255,228,220,.92)", color: "#9a3412", fontWeight: 800 }} />}
        {player?.auto_play && <Chip size="small" label="托管" sx={{ height: 18, fontSize: 10.5, bgcolor: "#fde68a", color: "#713f12", fontWeight: 800 }} />}
        {player && !player.is_bot && !player.online && <Chip size="small" label="离线" sx={{ height: 18, fontSize: 10.5, bgcolor: "rgba(0,0,0,.35)", color: "#e2e8f0" }} />}
        {score !== null && <Chip size="small" label={`罚 ${score}`} sx={{ height: 18, fontSize: 10.5, bgcolor: "rgba(255,255,255,.18)", color: "#fff", fontWeight: 800 }} />}
    </>;
    // wide：横屏顶部那家，张数和标签排成一行，省出高度
    return <Stack alignItems="center" spacing={compact ? 0.2 : 0.3} sx={{ minWidth: 0, width: wide ? 260 : compact ? 92 : 98 }}>
        {active ? <Countdown deadline={deadline} now={now} total={turnSeconds} size={compact ? 40 : 46}><Avatar player={player} size={compact ? 32 : 38} /></Countdown> : <Avatar player={player} size={compact ? 34 : 40} />}
        <Typography noWrap sx={{ maxWidth: "100%", color: "#fff", fontWeight: 900, fontSize: 13 }}>{player?.name || "空位"}</Typography>
        <Stack direction="row" spacing={0.5} alignItems="center">
            <Box sx={{ px: 0.7, borderRadius: "5px", bgcolor: count <= 3 ? "#f97316" : "rgba(0,0,0,.3)", color: "#fff", fontSize: 12, fontWeight: 900, lineHeight: "20px", whiteSpace: "nowrap", animation: last ? "bigTwoPulse 1.2s ease-in-out infinite" : "none", "@keyframes bigTwoPulse": { "0%, 100%": { transform: "scale(1)" }, "50%": { transform: "scale(1.12)" } } }}>{last ? "只剩 1 张" : `${count} 张`}</Box>
            {!compact && <Typography sx={{ color: "rgba(255,255,255,.75)", fontSize: 11 }}>{relation}</Typography>}
            {wide && chips}
        </Stack>
        {!wide && <Stack direction="row" spacing={0.4} useFlexGap flexWrap="wrap" justifyContent="center">{chips}</Stack>}
    </Stack>;
}

function ResultPanel({ snapshot, now, onReady, mySeat, compact }) {
    const { table, summary, players, hand, game } = snapshot;
    const round = summary?.last_round;
    const winnerSeat = table.hand.winner_seat;
    const me = players.find(player => player.seat_index === mySeat);
    const nextIn = hand.next_hand_at_ms ? Math.max(0, Math.ceil((hand.next_hand_at_ms - now) / 1000)) : null;
    const nameOf = seat => players.find(player => player.seat_index === seat)?.name || `${seat + 1} 号`;
    const totalOf = seat => summary?.players?.find(item => item.seat_index === seat)?.total_penalty ?? 0;
    return <Box sx={{ width: "100%", maxWidth: compact ? 680 : 460, mx: "auto", p: compact ? 1 : 1.5, borderRadius: "12px", bgcolor: "#fff", boxShadow: "0 12px 30px rgba(0,0,0,.3)", maxHeight: "100%", overflowY: "auto" }}>
        <Stack direction="row" alignItems="center" spacing={1}>
            <EmojiEventsIcon sx={{ color: "#e0a100", fontSize: compact ? 28 : 34 }} />
            <Box sx={{ flex: 1 }}>
                <Typography sx={{ fontWeight: 900, fontSize: compact ? 15 : 17 }}>{winnerSeat === mySeat ? "你先出完，赢了这把！" : `${nameOf(winnerSeat)} 先出完`}</Typography>
                <Typography sx={{ fontSize: 12, color: "#66758a" }}>第 {round?.round_number ?? hand.number} 把 · 其余三家按剩牌罚分，下一把由 {nameOf(winnerSeat)} 先出</Typography>
            </Box>
        </Stack>
        <Box sx={{ mt: 1, display: "grid", gridTemplateColumns: compact ? "72px 58px 1fr 72px 58px 1fr" : "72px 58px 1fr", columnGap: 1, rowGap: 0.6, alignItems: "center" }}>
            {SEATS.map(seatIndex => {
                const result = round?.results?.find(item => item.seat_index === seatIndex);
                const remaining = table.seats[seatIndex].remaining_cards || [];
                return <Box key={seatIndex} sx={{ display: "contents" }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography noWrap sx={{ fontWeight: 800, fontSize: 13 }}>{nameOf(seatIndex)}{seatIndex === mySeat ? "（我）" : ""}</Typography>
                        <Typography sx={{ fontSize: 10.5, color: "#8491a3" }}>累计罚 {totalOf(seatIndex)}</Typography>
                    </Box>
                    <Box>
                        <Typography sx={{ fontWeight: 900, fontSize: 14, color: result?.penalty ? "#c2410c" : "#15803d" }}>{result ? (result.penalty ? `罚 ${result.penalty}` : "赢") : ""}</Typography>
                        {result?.penalty > 0 && <Typography sx={{ fontSize: 10.5, color: "#8491a3", whiteSpace: "nowrap" }}>{result.remaining_cards} 张{result.caught_twos ? ` · 2×${result.caught_twos}` : ""}</Typography>}
                    </Box>
                    <Box sx={{ minWidth: 0, overflow: "hidden" }}>{remaining.length ? <CardRow cards={remaining} size="xs" overlap={0.5} sx={{ justifyContent: "flex-start" }} /> : <Typography sx={{ fontSize: 12, color: "#8491a3" }}>出完了</Typography>}</Box>
                </Box>;
            })}
        </Box>
        {game.status === "active" && <Stack direction="row" alignItems="center" spacing={1} sx={{ mt: 1.2 }}>
            <Typography sx={{ flex: 1, fontSize: 12.5, color: "#66758a" }}>{nextIn !== null ? `${nextIn} 秒后自动开始下一把` : ""}</Typography>
            {me && !me.auto_play && <Button variant="contained" color="secondary" size="small" disabled={me.ready} onClick={onReady}>{me.ready ? "等其他人" : "准备"}</Button>}
        </Stack>}
    </Box>;
}

// 手牌：点一张选/取消；按住横向划过一串牌，松手后自动提出其中的牌型（顺子、同花、葫芦、对子等）。
function HandFan({ cards, selected, onToggle, onSwipe, compact, disabled }) {
    const ref = useRef(null);
    const drag = useRef(null);
    const [preview, setPreview] = useState(() => new Set());
    const [width, setWidth] = useState(360);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return undefined;
        const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    const tall = typeof window !== "undefined" && window.innerHeight >= 700;
    const size = compact ? "sm" : (width >= 560 || tall ? "lg" : "md");
    const cardWidth = CARD_WIDTH[size];
    const step = cards.length > 1 ? Math.min(cardWidth * 0.72, (width - cardWidth - 4) / (cards.length - 1)) : 0;
    const cardAt = (x, y) => {
        const element = document.elementFromPoint(x, y)?.closest?.("[data-card]");
        if (!element || !ref.current?.contains(element)) return null;
        return Number(element.getAttribute("data-card"));
    };
    const rangeOf = (from, to) => {
        const a = cards.indexOf(from);
        const b = cards.indexOf(to);
        if (a < 0 || b < 0) return [from];
        return cards.slice(Math.min(a, b), Math.max(a, b) + 1);
    };
    const onPointerDown = (event) => {
        if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
        const card = cardAt(event.clientX, event.clientY);
        if (card === null) return;
        drag.current = { start: card, last: card, moved: false, startX: event.clientX };
        ref.current?.setPointerCapture?.(event.pointerId);
        setPreview(new Set([card]));
    };
    const onPointerMove = (event) => {
        const state = drag.current;
        if (!state) return;
        // 手指轻微抖动不算划牌：横向移动超过 12px 才进入划选，否则松手按点一张处理
        if (!state.moved && Math.abs(event.clientX - state.startX) < 12) return;
        const card = cardAt(event.clientX, event.clientY);
        if (card === null || card === state.last) return;
        state.last = card;
        state.moved = state.moved || card !== state.start;
        setPreview(new Set(rangeOf(state.start, card)));
    };
    const finish = (cancelled) => {
        const state = drag.current;
        drag.current = null;
        setPreview(new Set());
        if (!state || cancelled) return;
        if (!state.moved) onToggle(state.start);
        else onSwipe(rangeOf(state.start, state.last));
    };
    return <Box
        ref={ref}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => finish(false)}
        onPointerCancel={() => finish(true)}
        sx={{ width: "100%", display: "flex", justifyContent: "center", pt: "16px", touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
    >
        {cards.map((card, index) => <PlayingCard
            key={card}
            card={card}
            data-card={card}
            size={size}
            selected={selected.has(card)}
            preview={preview.has(card)}
            // 指针事件已经处理了点选；这里只响应键盘（detail === 0）
            onClick={disabled ? undefined : (event) => { if (event.detail === 0) onToggle(card); }}
            sx={{ ml: index === 0 ? 0 : `${step - cardWidth}px`, zIndex: index }}
        />)}
    </Box>;
}

export default function BigTwoOnlineTable({ snapshot, onCommand, onBack, inviteUrl, onRotateInvite, onSit, onRefresh, summaryPath, onNavigate }) {
    const compact = useMediaQuery("(max-height: 520px)");
    const now = useServerClock(snapshot.server_now_ms);
    const [selected, setSelected] = useState(() => new Set());
    const [hintIndex, setHintIndex] = useState(0);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [logOpen, setLogOpen] = useState(false);
    const [explainOpen, setExplainOpen] = useState(false);
    const [rulesOpen, setRulesOpen] = useState(false);
    const [menuAnchor, setMenuAnchor] = useState(null);
    const [confirmEnd, setConfirmEnd] = useState(false);
    const [sortMode, setSortMode] = useState("rank");
    const [showCounter, setShowCounter] = useState(() => {
        try { return window.localStorage.getItem(COUNTER_STORAGE_KEY) !== "off"; } catch { return true; }
    });
    const toggleCounter = () => setShowCounter(current => {
        try { window.localStorage.setItem(COUNTER_STORAGE_KEY, current ? "off" : "on"); } catch { /* 隐私模式下不保存 */ }
        return !current;
    });

    const { game, players, viewer, table, hints, summary, hand } = snapshot;
    // 暂停时倒计时停在暂停那一刻
    const clockNow = game.paused && game.paused_at_ms ? game.paused_at_ms : now;
    const mySeat = viewer.seat_index;
    const me = players.find(player => player.seat_index === mySeat) || null;
    const myCards = useMemo(() => sortCards(table?.me?.cards || [], sortMode), [table, sortMode]);
    const status = table?.hand.status;
    const bottomSeat = mySeat ?? 0;
    const rightSeat = (bottomSeat + 1) % 4;
    const topSeat = (bottomSeat + 2) % 4;
    const leftSeat = (bottomSeat + 3) % 4;
    const playerAt = seat => players.find(player => player.seat_index === seat);
    const nameOf = seat => playerAt(seat)?.name || `${seat + 1} 号`;
    const scoreOf = seat => summary?.players?.find(item => item.seat_index === seat)?.total_penalty ?? null;
    const trick = useMemo(() => currentTrick(table?.hand.history), [table]);
    const handKey = `${hand?.id}-${(table?.me?.cards || []).join(",")}`;
    const penaltyText = describeBigTwoRules(game.score_mode, game.rules);

    useEffect(() => {
        setSelected(current => {
            const next = new Set([...current].filter(card => myCards.includes(card)));
            return next.size === current.size ? current : next;
        });
    }, [myCards]);
    useEffect(() => { setHintIndex(0); }, [handKey, table?.hand.lead?.seat_index, table?.hand.history?.length]);

    const run = async (name, payload = {}) => {
        if (busy) return null;
        setBusy(true);
        try {
            const data = await onCommand(name, payload);
            setMessage("");
            return data;
        } catch (error) {
            setMessage(error?.response?.data?.error || "操作失败，请重试");
            if (error?.response?.status === 409) onRefresh?.();
            return null;
        } finally {
            setBusy(false);
        }
    };

    const canPause = game.status === "active" && game.online_status === "playing" && Boolean(me);
    const pause = canPause && !game.paused ? () => run("pause") : null;
    const menu = <TableMenu
        anchor={menuAnchor} onClose={() => setMenuAnchor(null)} snapshot={snapshot} inviteUrl={inviteUrl}
        onLog={() => setLogOpen(true)} onExplain={() => setExplainOpen(true)} onRules={() => setRulesOpen(true)} onEnd={() => setConfirmEnd(true)}
        summaryPath={summaryPath} onNavigate={onNavigate}
        onAuto={me && game.status === "active" && game.online_status === "playing" && !game.paused ? () => run("set_auto", { on: !me.auto_play }) : null} autoOn={me?.auto_play}
        counterOn={showCounter} onToggleCounter={table ? toggleCounter : null} onPause={pause}
    />;
    const dialogs = <>
        <BotExplainDialog open={explainOpen} onClose={() => setExplainOpen(false)} />
        <RulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} penaltyText={penaltyText} />
        <EndDialog open={confirmEnd} onClose={() => setConfirmEnd(false)} onConfirm={() => { setConfirmEnd(false); run("end_game"); }} />
    </>;

    if (game.online_status === "lobby" && game.status === "active") {
        return <TableShell snapshot={snapshot} onBack={onBack} compact={compact} onMenu={event => setMenuAnchor(event.currentTarget)}>
            {message && <Alert severity="warning" onClose={() => setMessage("")} sx={{ m: 1 }}>{message}</Alert>}
            <OnlineLobby snapshot={snapshot} inviteUrl={inviteUrl} onCommand={run} onRotateInvite={() => run("rotate_invite").then(data => data && onRotateInvite?.(data))} onSit={onSit} onExplain={() => setExplainOpen(true)} onRules={() => setRulesOpen(true)} busy={busy} />
            {menu}
            {dialogs}
        </TableShell>;
    }

    const myTurn = mySeat !== null && status === "playing" && table.hand.current_seat === mySeat;
    const lead = table?.hand.lead && table.hand.lead.seat_index !== mySeat ? table.hand.lead : null;
    const mustLead = myTurn && !lead;
    const deadline = hand?.deadline_ms;
    const activeSeat = status === "playing" ? table.hand.current_seat : null;
    const requiredCard = table?.hand.required_card ?? null;
    const toggle = card => setSelected(current => {
        const next = new Set(current);
        if (next.has(card)) next.delete(card); else next.add(card);
        return next;
    });
    // 划牌：划过的牌全都已选中就取消；已经选了别的牌时把划过的牌加进去；什么都没选时自动提出牌型
    const swipe = (cards) => {
        if (cards.every(card => selected.has(card))) {
            setSelected(current => new Set([...current].filter(card => !cards.includes(card))));
            return;
        }
        if (selected.size) {
            setSelected(current => new Set([...current, ...cards]));
            return;
        }
        const followLead = myTurn && lead ? lead.combo : null;
        const picked = smartPick(cards, { lead: followLead, requiredCard: myTurn ? requiredCard : null });
        if (!picked.length) {
            setMessage(followLead ? `划过的牌里没有能压过${followLead.label}的` : "划过的牌凑不出对子、三条或五张牌型，可以点单张选");
            return;
        }
        setMessage("");
        setSelected(new Set(picked));
    };
    const applyHint = () => {
        if (!hints?.length) { setMessage("没有能压过的牌，只能不要"); return; }
        const hint = hints[hintIndex % hints.length];
        setSelected(new Set(hint.cards));
        setHintIndex(index => index + 1);
    };
    const playSelected = async () => {
        const cards = [...selected];
        if (!cards.length) { setMessage("先点选要出的牌"); return; }
        const data = await run("play", { cards });
        if (data) setSelected(new Set());
    };

    const prompt = (() => {
        if (!table) return "";
        if (game.status !== "active") return "牌局已结束";
        if (status !== "playing") return "";
        if (myTurn) {
            if (requiredCard !== null) return `轮到你首出，第一手要带 ${cardLabel(requiredCard)}`;
            return mustLead ? "轮到你首出，出什么都行" : `轮到你，要压过 ${nameOf(lead.seat_index)} 的${lead.combo.label}`;
        }
        if (!table.hand.lead) return `等 ${nameOf(table.hand.current_seat)} 首出`;
        return `等 ${nameOf(table.hand.current_seat)} 出牌`;
    })();

    const opponent = (seat, wide = false) => <OpponentPanel wide={wide}
        player={playerAt(seat)} seat={table?.seats[seat]} relation={seatRelation(mySeat, seat) || `${seat + 1} 号`} score={scoreOf(seat)}
        active={activeSeat === seat} deadline={deadline} now={clockNow} turnSeconds={game.turn_seconds} compact={compact}
    />;
    const leadSeat = table?.hand.lead?.seat_index ?? null;
    const actionSlot = (seat) => <Box sx={{ minHeight: compact ? 20 : 36, display: "grid", placeItems: "center" }}><SeatAction entry={trick.get(seat)} leadSeat={leadSeat} /></Box>;

    return <TableShell snapshot={snapshot} onBack={onBack} compact={compact} onMenu={event => setMenuAnchor(event.currentTarget)} onPause={pause}>
        {showCounter && table && ["playing", "finished"].includes(status) && <CardCounter myCards={table.me?.cards || []} history={table.hand.history} compact={compact} />}
        {message && <Alert severity="warning" onClose={() => setMessage("")} sx={{ position: "absolute", top: compact ? 44 : 56, left: 8, right: 8, zIndex: 30 }}>{message}</Alert>}
        {status === "finished" && <Box sx={{ position: "absolute", left: 0, right: 0, top: `calc(env(safe-area-inset-top) + ${compact ? 40 : 50}px)`, bottom: "env(safe-area-inset-bottom)", zIndex: 20, display: "flex", alignItems: "center", justifyContent: "center", p: 1, bgcolor: "rgba(0,0,0,.35)" }}>
            <ResultPanel snapshot={snapshot} now={clockNow} mySeat={mySeat} compact={compact} onReady={() => run("ready")} />
        </Box>}

        <Box sx={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: compact ? "auto 1fr auto" : "1fr", gridTemplateRows: compact ? "1fr" : "auto 1fr", px: 1, pt: compact ? 0.4 : 1 }}>
            {!compact && <Stack alignItems="center" spacing={0.3}>{opponent(topSeat)}{actionSlot(topSeat)}</Stack>}
            {compact && <Stack justifyContent="center" alignItems="center" spacing={0.3}>{opponent(leftSeat)}{actionSlot(leftSeat)}</Stack>}
            <Box sx={{ minHeight: 0, display: "grid", gridTemplateColumns: compact ? "1fr" : "auto 1fr auto", alignItems: "center", columnGap: 0.5 }}>
                {!compact && <Stack alignItems="center" spacing={0.3}>{opponent(leftSeat)}{actionSlot(leftSeat)}</Stack>}
                <Stack alignItems="center" justifyContent="center" spacing={compact ? 0.25 : 0.7} sx={{ minWidth: 0, minHeight: 0, height: "100%", position: "relative" }}>
                    {compact && <Stack alignItems="center" spacing={0}>{opponent(topSeat, true)}{actionSlot(topSeat)}</Stack>}
                    {status === "finished" ? null : <>
                        {table?.hand.lead ? <Stack alignItems="center" spacing={0.4}>
                            <CardRow cards={table.hand.lead.cards} size={compact ? "sm" : "md"} overlap={0.35} />
                            <Typography sx={{ color: "rgba(255,255,255,.9)", fontSize: 12.5, fontWeight: 800, textAlign: "center" }}>{nameOf(table.hand.lead.seat_index)} · {table.hand.lead.combo.label}</Typography>
                        </Stack> : <Box sx={{ minHeight: compact ? 30 : 60, display: "grid", placeItems: "center" }}>
                            {status === "playing" && <Typography sx={{ color: "rgba(255,255,255,.6)", fontSize: 12.5 }}>新的一轮</Typography>}
                        </Box>}
                        <Typography sx={{ color: myTurn ? "#fde68a" : "rgba(255,255,255,.88)", fontWeight: 900, fontSize: compact ? 13 : 15, textAlign: "center", px: 1 }}>{prompt}</Typography>
                        {hand?.abandoned && <Typography sx={{ color: "#fecaca", fontSize: 12 }}>未打完的这一把已作废</Typography>}
                    </>}
                </Stack>
                {!compact && <Stack alignItems="center" spacing={0.3}>{opponent(rightSeat)}{actionSlot(rightSeat)}</Stack>}
            </Box>
            {compact && <Stack justifyContent="center" alignItems="center" spacing={0.3}>{opponent(rightSeat)}{actionSlot(rightSeat)}</Stack>}
        </Box>

        <Box sx={{ px: 1, pb: compact ? 0.5 : 1, bgcolor: "rgba(0,0,0,.18)" }}>
            {mySeat !== null ? <>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ pt: 0.8 }}>
                    {myTurn ? <Countdown deadline={deadline} now={clockNow} total={game.turn_seconds} size={36}><Avatar player={me} size={30} /></Countdown> : <Avatar player={me} size={32} />}
                    <Box sx={{ minWidth: 0, flex: "0 1 auto", display: { xs: myTurn ? "none" : "block", sm: "block" } }}>
                        <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: 13.5 }}>{me?.name}（我）</Typography>
                        <Typography sx={{ color: "rgba(255,255,255,.75)", fontSize: 11.5 }}>{scoreOf(mySeat) !== null ? `罚 ${scoreOf(mySeat)} · ` : ""}{myCards.length} 张</Typography>
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 0, display: "flex", justifyContent: "center" }}>{!myTurn && <SeatAction entry={trick.get(mySeat)} leadSeat={leadSeat} />}</Box>
                    {game.status === "active" && status === "playing" && <ActionBar
                        myTurn={myTurn} mustLead={mustLead} busy={busy || Boolean(game.paused)} me={me} compact={compact}
                        selectedCount={selected.size} hasHints={(hints || []).length > 0}
                        onPass={() => run("pass")} onHint={applyHint} onPlay={playSelected} onClear={() => setSelected(new Set())}
                        onAuto={on => run("set_auto", { on })}
                    />}
                </Stack>
                <HandFan cards={myCards} selected={selected} onToggle={toggle} onSwipe={swipe} compact={compact} disabled={game.status !== "active" || status !== "playing"} />
                {myCards.length > 1 && <Stack direction="row" justifyContent="center" sx={{ mt: 0.3 }}>
                    <Button size="small" onClick={() => setSortMode(mode => (mode === "rank" ? "suit" : "rank"))} sx={{ color: "rgba(255,255,255,.75)", fontSize: 11.5, py: 0, minHeight: 24 }}>{sortMode === "rank" ? "按花色排列" : "按点数排列"}</Button>
                </Stack>}
            </> : <Typography sx={{ py: 2, textAlign: "center", color: "rgba(255,255,255,.85)" }}>观战中：只能看到出过的牌和各家剩余张数，看不到任何人的手牌。</Typography>}
        </Box>

        <HistoryDrawer open={logOpen} onClose={() => setLogOpen(false)} history={table?.hand.history} nameOf={nameOf} />
        {menu}
        {dialogs}
        {game.status === "active" && game.paused && <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, top: `calc(env(safe-area-inset-top) + ${compact ? 40 : 50}px)`, zIndex: 24, bgcolor: "rgba(40,12,6,.7)", display: "grid", placeItems: "center", p: 2 }}>
            <Box sx={{ p: 2.5, borderRadius: "12px", bgcolor: "#fff", textAlign: "center", maxWidth: 340 }}>
                <PauseIcon sx={{ fontSize: 36, color: "#b33d2a" }} />
                <Typography sx={{ fontWeight: 900, fontSize: 18 }}>牌局已暂停</Typography>
                <Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 13 }}>{game.paused_by ? `${game.paused_by} 暂停了牌局。` : ""}暂停期间不计时，电脑也不会出牌。</Typography>
                {canPause ? <Button variant="contained" color="secondary" startIcon={<PlayArrowIcon />} onClick={() => run("resume")} disabled={busy} sx={{ mt: 2, fontWeight: 900 }}>继续</Button>
                    : <Typography sx={{ mt: 1.5, color: "#66758a", fontSize: 12.5 }}>等桌上的玩家点“继续”。</Typography>}
            </Box>
        </Box>}
        {game.status !== "active" && <Box sx={{ position: "absolute", inset: 0, zIndex: 25, bgcolor: "rgba(40,12,6,.72)", display: "grid", placeItems: "center", p: 2 }}>
            <Box sx={{ p: 2.5, borderRadius: "12px", bgcolor: "#fff", textAlign: "center", maxWidth: 360 }}>
                <Typography sx={{ fontWeight: 900, fontSize: 18 }}>牌局已结束</Typography>
                <Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 13 }}>共打了 {summary?.round_count || 0} 把，罚分已经记进锄大D牌局里。</Typography>
                <Stack direction="row" spacing={1} justifyContent="center" sx={{ mt: 2 }}>
                    {onBack && <Button onClick={onBack}>返回</Button>}
                    {summaryPath && <Button variant="contained" color="secondary" onClick={() => onNavigate(summaryPath)}>查看战绩</Button>}
                </Stack>
            </Box>
        </Box>}
    </TableShell>;
}

function ActionBar({ myTurn, mustLead, busy, me, compact, selectedCount, hasHints, onPass, onHint, onPlay, onClear, onAuto }) {
    const buttonSx = { minWidth: 0, px: compact ? 1 : 1.4, py: compact ? 0.4 : 0.7, fontWeight: 900, borderRadius: "8px", whiteSpace: "nowrap" };
    if (me?.auto_play) {
        return <Stack direction="row" spacing={0.8} alignItems="center">
            <Chip label="托管中" sx={{ bgcolor: "#fde68a", color: "#713f12", fontWeight: 900 }} />
            <Button variant="contained" color="warning" size="small" onClick={() => onAuto(false)} disabled={busy} sx={buttonSx}>取消托管</Button>
        </Stack>;
    }
    if (!myTurn) return null;
    return <Stack direction="row" spacing={0.6}>
        <Button variant="contained" size="small" onClick={onPass} disabled={busy || mustLead} sx={{ ...buttonSx, bgcolor: "#475569" }}>不要</Button>
        <Button variant="contained" size="small" onClick={onHint} disabled={busy} sx={{ ...buttonSx, bgcolor: hasHints ? "#0ea5e9" : "#64748b" }}>提示</Button>
        {selectedCount > 0 && !compact && <Button variant="text" size="small" onClick={onClear} disabled={busy} sx={{ ...buttonSx, color: "#e2e8f0" }}>重选</Button>}
        <Button variant="contained" color="warning" size="small" onClick={onPlay} disabled={busy || selectedCount === 0} sx={buttonSx}>出牌</Button>
    </Stack>;
}

function TableShell({ snapshot, onBack, onMenu, onPause, compact, children }) {
    const { game, hand } = snapshot;
    const subtitle = ["锄大D · 4 人", hand ? `第 ${hand.number} 把` : null, `每步 ${game.turn_seconds} 秒`].filter(Boolean).join(" · ");
    return <Box sx={{
        ...fullViewportHeight(),
        position: "relative",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: "radial-gradient(ellipse at 50% 40%, #b8432c 0%, #7f2a1b 58%, #561a10 100%)",
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
    }}>
        <Stack direction="row" alignItems="center" spacing={0.5} sx={{ px: 0.5, minHeight: compact ? 40 : 50, bgcolor: "rgba(0,0,0,.22)" }}>
            {onBack && <IconButton aria-label="返回" onClick={onBack} sx={{ color: "#fff" }}><ArrowBackIcon /></IconButton>}
            <Box sx={{ flex: 1, minWidth: 0, pl: onBack ? 0 : 1 }}>
                <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: compact ? 14 : 15.5 }}>{game.name}</Typography>
                {!compact && <Typography noWrap sx={{ color: "rgba(255,255,255,.7)", fontSize: 11.5 }}>{subtitle}</Typography>}
            </Box>
            {compact && <Typography noWrap sx={{ color: "rgba(255,255,255,.75)", fontSize: 12, mr: 0.5 }}>{subtitle}</Typography>}
            {onPause && <IconButton aria-label="暂停" onClick={onPause} sx={{ color: "#fff" }}><PauseIcon /></IconButton>}
            <IconButton aria-label="牌桌菜单" onClick={onMenu} sx={{ color: "#fff" }}><MoreVertIcon /></IconButton>
        </Stack>
        {children}
    </Box>;
}

function TableMenu({ anchor, onClose, snapshot, inviteUrl, onLog, onExplain, onRules, onEnd, summaryPath, onNavigate, onAuto, autoOn, counterOn, onToggleCounter, onPause }) {
    const close = (action) => () => { onClose(); action?.(); };
    const copy = async () => {
        try { await navigator.clipboard.writeText(inviteUrl); } catch { window.prompt("复制邀请链接", inviteUrl); }
    };
    return <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={onClose}>
        {onPause && <MenuItem onClick={close(onPause)}><ListItemIcon><PauseIcon fontSize="small" /></ListItemIcon>暂停牌局</MenuItem>}
        {onToggleCounter && <MenuItem onClick={close(onToggleCounter)}><ListItemIcon><GridViewIcon fontSize="small" /></ListItemIcon>{counterOn ? "隐藏记牌器" : "显示记牌器"}</MenuItem>}
        {snapshot.table && <MenuItem onClick={close(onLog)}><ListItemIcon><HistoryIcon fontSize="small" /></ListItemIcon>出牌记录（含电脑理由）</MenuItem>}
        <MenuItem onClick={close(onRules)}><ListItemIcon><MenuBookOutlinedIcon fontSize="small" /></ListItemIcon>规则</MenuItem>
        <MenuItem onClick={close(onExplain)}><ListItemIcon><SmartToyOutlinedIcon fontSize="small" /></ListItemIcon>电脑怎么出牌？</MenuItem>
        {onAuto && <MenuItem onClick={close(onAuto)}><ListItemIcon><SmartToyOutlinedIcon fontSize="small" /></ListItemIcon>{autoOn ? "取消托管" : "托管（电脑代打）"}</MenuItem>}
        {inviteUrl && snapshot.game.status === "active" && <MenuItem onClick={close(copy)}><ListItemIcon><ContentCopyIcon fontSize="small" /></ListItemIcon>复制邀请链接</MenuItem>}
        {summaryPath && <MenuItem onClick={close(() => onNavigate(summaryPath))}><ListItemIcon><BarChartIcon fontSize="small" /></ListItemIcon>逐把记录与排名</MenuItem>}
        {snapshot.viewer.can_manage && snapshot.game.status === "active" && <MenuItem onClick={close(onEnd)} sx={{ color: "#c2410c" }}><ListItemIcon><StopCircleOutlinedIcon fontSize="small" sx={{ color: "#c2410c" }} /></ListItemIcon>结束牌局</MenuItem>}
    </Menu>;
}

function EndDialog({ open, onClose, onConfirm }) {
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 900 }}>结束这局线上锄大D？</DialogTitle>
        <DialogContent><Typography color="text.secondary">已经打完的每一把都会保留在逐把记录里；正在打的这一把作废。结束后不能再继续。</Typography></DialogContent>
        <DialogActions><Button onClick={onClose}>取消</Button><Button color="error" variant="contained" onClick={onConfirm}>结束牌局</Button></DialogActions>
    </Dialog>;
}
