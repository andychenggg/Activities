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
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import GridViewIcon from "@mui/icons-material/GridView";
import landlordImage from "../../../../../asset/dou-dizhu-landlord.png";
import farmerImage from "../../../../../asset/dou-dizhu-farmer.png";
import { fullViewportHeight } from "../../../utils/viewport";
import {
    BOT_LEVEL_LABELS, COUNTER_LABELS, COUNTER_RANKS, SPRING_LABELS, VARIANT_LABELS, cardRank, outstandingCounts, rankLabel, seatRelation, smartPick, sortCards,
} from "../../../utils/douDizhuCards";
import PlayingCard, { CardRow } from "./PlayingCard";
import OnlineLobby from "./OnlineLobby";
import { BotExplainDialog, ChoiceDialog, HistoryDrawer } from "./OnlineDialogs";

const COUNTER_STORAGE_KEY = "scorehub:dou-dizhu-counter";
const signed = (value) => `${Number(value) > 0 ? "+" : ""}${Number(value || 0)}`;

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
            if (passes >= 2) closed = true;
        }
    }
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

// 头像外圈倒计时。外层结构始终不变，只切换圆环和秒数，头像图片不会因为轮到谁而被重新挂载（否则每次出牌都会闪一下）。
function Countdown({ deadline, now, total, size = 44, active = true, children }) {
    const show = Boolean(active && deadline);
    const remaining = show ? Math.max(0, deadline - now) : 0;
    const value = show && total ? Math.min(100, (remaining / (total * 1000)) * 100) : 0;
    const color = remaining < 5000 ? "#f97316" : "#34d399";
    return <Box sx={{ position: "relative", width: size, height: size, flex: "0 0 auto" }}>
        {show && <CircularProgress variant="determinate" value={value} size={size} thickness={3.5} sx={{ position: "absolute", inset: 0, color }} />}
        <Box sx={{ position: "absolute", inset: 3, display: "grid", placeItems: "center" }}>{children}</Box>
        {show && <Box sx={{ position: "absolute", right: -6, bottom: -6, minWidth: 20, height: 20, px: 0.4, borderRadius: "10px", bgcolor: color, color: "#062b27", fontSize: 11, fontWeight: 900, display: "grid", placeItems: "center" }}>{Math.ceil(remaining / 1000)}</Box>}
    </Box>;
}

function Avatar({ player, role, size = 38 }) {
    const image = role === "landlord" ? landlordImage : role === "farmer" ? farmerImage : null;
    if (image) return <Box component="img" src={image} alt={role === "landlord" ? "地主" : "农民"} sx={{ width: size, height: size, objectFit: "contain", borderRadius: "50%", bgcolor: "rgba(255,255,255,.92)" }} />;
    return <Box sx={{ width: size, height: size, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: player?.is_bot ? "#ccfbf1" : "#f8fafc", color: "#0f766e", fontWeight: 900 }}>
        {player?.is_bot ? <SmartToyOutlinedIcon fontSize="small" /> : Array.from(player?.name || "?")[0]}
    </Box>;
}

function SeatBubble({ text, tone = "neutral" }) {
    if (!text) return null;
    const colors = { neutral: ["rgba(255,255,255,.92)", "#0f3d3a"], warn: ["#fde68a", "#713f12"], muted: ["rgba(0,0,0,.35)", "#e2e8f0"] }[tone];
    return <Box sx={{ px: 1, py: 0.25, borderRadius: "10px", bgcolor: colors[0], color: colors[1], fontSize: 12.5, fontWeight: 900, whiteSpace: "nowrap" }}>{text}</Box>;
}

function OpponentPanel({ player, seat, role, score, relation, active, deadline, now, turnSeconds, align }) {
    return <Stack direction={align === "right" ? "row-reverse" : "row"} spacing={0.9} alignItems="center" sx={{ minWidth: 0, maxWidth: "48%" }}>
        <Countdown active={active} deadline={deadline} now={now} total={turnSeconds} size={46}><Avatar player={player} role={role} size={40} /></Countdown>
        <Box sx={{ minWidth: 0, textAlign: align === "right" ? "right" : "left" }}>
            <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: 14 }}>{player?.name || "空位"}</Typography>
            <Stack direction={align === "right" ? "row-reverse" : "row"} spacing={0.5} alignItems="center" sx={{ mt: 0.2 }}>
                <Box sx={{ px: 0.7, borderRadius: "5px", bgcolor: seat?.card_count <= 2 ? "#f97316" : "rgba(0,0,0,.3)", color: "#fff", fontSize: 12, fontWeight: 900, lineHeight: "20px" }}>{seat?.card_count ?? 0} 张</Box>
                <Typography sx={{ color: "rgba(255,255,255,.8)", fontSize: 11.5 }}>{relation}</Typography>
            </Stack>
            <Stack direction={align === "right" ? "row-reverse" : "row"} spacing={0.4} sx={{ mt: 0.3 }} useFlexGap flexWrap="wrap">
                {player?.is_bot && <Chip size="small" label={`电脑·${BOT_LEVEL_LABELS[player.bot_level]}`} sx={{ height: 18, fontSize: 10.5, bgcolor: "rgba(204,251,241,.9)", color: "#0f766e", fontWeight: 800 }} />}
                {player?.auto_play && <Chip size="small" label="托管" sx={{ height: 18, fontSize: 10.5, bgcolor: "#fde68a", color: "#713f12", fontWeight: 800 }} />}
                {player && !player.is_bot && !player.online && <Chip size="small" label="离线" sx={{ height: 18, fontSize: 10.5, bgcolor: "rgba(0,0,0,.35)", color: "#e2e8f0" }} />}
                {score !== null && <Chip size="small" label={`${signed(score)} 分`} sx={{ height: 18, fontSize: 10.5, bgcolor: "rgba(255,255,255,.18)", color: "#fff", fontWeight: 800 }} />}
            </Stack>
        </Box>
    </Stack>;
}

function SeatAction({ entry, seat, status, wildRank, compact }) {
    if (status === "bidding" && seat?.bid !== null && seat?.bid !== undefined) return <SeatBubble text={seat.bid ? `叫 ${seat.bid} 分` : "不叫"} tone={seat.bid ? "warn" : "muted"} />;
    if (status === "doubling" && seat?.can_double === false) return null;
    if (status === "doubling" && seat?.doubled !== null && seat?.doubled !== undefined) return <SeatBubble text={seat.doubled ? "加倍" : "不加倍"} tone={seat.doubled ? "warn" : "muted"} />;
    if (!entry) return null;
    if (entry.action === "pass") return <SeatBubble text="不出" tone="muted" />;
    if (entry.action === "play") return <Stack alignItems="center" spacing={0.3}>
        <CardRow cards={entry.cards} wildRank={wildRank} size={compact ? "xs" : "sm"} overlap={0.5} />
        <Typography sx={{ color: "rgba(255,255,255,.85)", fontSize: 11 }}>{entry.combo?.label}</Typography>
    </Stack>;
    return null;
}

function ResultPanel({ snapshot, now, onReady, mySeat, compact }) {
    const { table, summary, players, hand, game } = snapshot;
    const round = summary?.last_round;
    const winnerCamp = table.hand.winner_camp;
    const me = players.find(player => player.seat_index === mySeat);
    const iWon = mySeat !== null && ((winnerCamp === "landlord") === (table.hand.landlord_seat === mySeat));
    const nextIn = hand.next_hand_at_ms ? Math.max(0, Math.ceil((hand.next_hand_at_ms - now) / 1000)) : null;
    const spring = SPRING_LABELS[table.hand.spring_type];
    return <Box sx={{ width: "100%", maxWidth: 440, mx: "auto", p: compact ? 1 : 1.5, borderRadius: "12px", bgcolor: "rgba(255,255,255,.96)", boxShadow: "0 12px 30px rgba(0,0,0,.3)" }}>
        <Stack direction="row" alignItems="center" spacing={1}>
            <Box component="img" src={winnerCamp === "landlord" ? landlordImage : farmerImage} alt="" sx={{ width: compact ? 34 : 44, height: compact ? 34 : 44 }} />
            <Box sx={{ flex: 1 }}>
                <Typography sx={{ fontWeight: 900, fontSize: compact ? 15 : 17 }}>{winnerCamp === "landlord" ? "地主赢了" : "农民赢了"}{spring ? ` · ${spring}` : ""}{mySeat !== null ? (iWon ? "，你赢了！" : "，你输了") : ""}</Typography>
                <Typography sx={{ fontSize: 12, color: "#66758a" }}>{round ? `底分 ${round.base_score}（叫 ${table.hand.bid_value} 分）· 炸弹 ${round.bomb_total} 次 · 单价 ${round.unit_score}` : ""}</Typography>
            </Box>
        </Stack>
        <Stack spacing={0.6} sx={{ mt: 1 }}>
            {[0, 1, 2].map(seatIndex => {
                const player = players.find(item => item.seat_index === seatIndex);
                const result = round?.results?.find(item => item.name === player?.name);
                const remaining = table.seats[seatIndex].remaining_cards || [];
                return <Box key={seatIndex} sx={{ display: "flex", alignItems: "center", gap: 1, minHeight: 28 }}>
                    <Box sx={{ width: 74, minWidth: 0 }}>
                        <Typography noWrap sx={{ fontWeight: 800, fontSize: 13 }}>{player?.name}</Typography>
                        {table.hand.landlord_seat === seatIndex && <Typography sx={{ fontSize: 10.5, fontWeight: 800, color: "#c2410c", lineHeight: 1.1 }}>地主</Typography>}
                    </Box>
                    <Typography sx={{ width: 52, fontWeight: 900, fontSize: 14, color: (result?.score_change || 0) >= 0 ? "#0f766e" : "#c2410c" }}>{result ? signed(result.score_change) : ""}</Typography>
                    <Box sx={{ flex: 1, minWidth: 0, overflow: "hidden" }}>{remaining.length ? <CardRow cards={remaining} wildRank={table.hand.wild_rank} size="xs" overlap={0.45} sx={{ justifyContent: "flex-start" }} /> : <Typography sx={{ fontSize: 12, color: "#8491a3" }}>出完了</Typography>}</Box>
                </Box>;
            })}
        </Stack>
        {game.status === "active" && <Stack direction="row" alignItems="center" spacing={1} sx={{ mt: 1.2 }}>
            <Typography sx={{ flex: 1, fontSize: 12.5, color: "#66758a" }}>{nextIn !== null ? `${nextIn} 秒后自动开始下一把` : ""}</Typography>
            {me && !me.auto_play && <Button variant="contained" color="secondary" size="small" disabled={me.ready} onClick={onReady}>{me.ready ? "等其他人" : "准备"}</Button>}
        </Stack>}
    </Box>;
}

// 手牌：点一张选/取消；按住横向滑过一串牌，松手后自动提出其中的顺子、连对、三带、对子等。
function HandFan({ cards, selected, onToggle, onSwipe, wildRank, compact, disabled }) {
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
    const roomy = cards.length <= 1 || (width - 58) / (cards.length - 1) >= 20;
    const size = compact ? "sm" : (width >= 560 || (tall && roomy) ? "lg" : "md");
    const cardWidth = { sm: 32, md: 46, lg: 54 }[size];
    const step = cards.length > 1 ? Math.min(cardWidth * 0.62, (width - cardWidth - 4) / (cards.length - 1)) : 0;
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
        const card = cardAt(event.clientX, event.clientY);
        // 手指轻微抖动不算滑动：横向移动超过 12px 才进入滑选，否则松手按单点处理
        if (!state.moved && Math.abs(event.clientX - state.startX) < 12) return;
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
            onClick={disabled ? undefined : (event) => { if (event.detail === 0) onToggle(card); }}
            wild={wildRank !== null && wildRank !== undefined && cardRank(card) === wildRank}
            sx={{ ml: index === 0 ? 0 : `${step - cardWidth}px`, zIndex: index, cursor: disabled ? "default" : "pointer" }}
        />)}
    </Box>;
}

// 记牌器：每个点数外面还剩几张（一副牌减去自己的手牌和出过的牌）。
function CardCounter({ table, myCards, compact }) {
    const counts = outstandingCounts(myCards, table?.hand.history || []);
    return <Box sx={{ display: "flex", alignItems: "stretch", gap: "2px", px: 0.75, py: compact ? 0.3 : 0.45, bgcolor: "rgba(0,0,0,.28)" }}>
        <Box sx={{ display: "grid", placeItems: "center", px: 0.4, color: "#fde68a", fontSize: 10.5, fontWeight: 900, lineHeight: 1.1, writingMode: "vertical-rl" }}>记牌</Box>
        {COUNTER_RANKS.map(rank => {
            const value = counts[rank];
            return <Box key={rank} sx={{ flex: 1, minWidth: 0, textAlign: "center", borderRadius: "4px", bgcolor: value ? "rgba(255,255,255,.1)" : "transparent", opacity: value ? 1 : 0.4 }}>
                <Typography sx={{ color: rank >= 16 ? "#fca5a5" : "rgba(255,255,255,.85)", fontSize: compact ? 10 : 11, fontWeight: 800, lineHeight: 1.25 }}>{COUNTER_LABELS[rank] || rankLabel(rank)}</Typography>
                <Typography sx={{ color: value === 4 ? "#fdba74" : "#fff", fontSize: compact ? 11.5 : 13, fontWeight: 900, lineHeight: 1.15 }}>{value}</Typography>
            </Box>;
        })}
    </Box>;
}

export default function DouDizhuOnlineTable({ snapshot, onCommand, onBack, inviteUrl, onRotateInvite, onSit, onRefresh, summaryPath, onNavigate }) {
    const compact = useMediaQuery("(max-height: 520px)");
    const now = useServerClock(snapshot.server_now_ms);
    const [selected, setSelected] = useState(() => new Set());
    const [hintIndex, setHintIndex] = useState(0);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [choices, setChoices] = useState(null);
    const [logOpen, setLogOpen] = useState(false);
    const [explainOpen, setExplainOpen] = useState(false);
    const [menuAnchor, setMenuAnchor] = useState(null);
    const [confirmEnd, setConfirmEnd] = useState(false);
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
    const myCards = useMemo(() => sortCards(table?.me?.cards || []), [table]);
    const status = table?.hand.status;
    const wildRank = table?.hand.wild_rank ?? null;
    const bottomSeat = mySeat ?? 0;
    const rightSeat = (bottomSeat + 1) % 3;
    const leftSeat = (bottomSeat + 2) % 3;
    const playerAt = seat => players.find(player => player.seat_index === seat);
    const nameOf = seat => playerAt(seat)?.name || `${seat + 1} 号`;
    const scoreOf = seat => summary?.players?.find(item => item.seat_index === seat)?.current_score ?? null;
    const trick = useMemo(() => currentTrick(table?.hand.history), [table]);
    const handKey = `${hand?.id}-${myCards.join(",")}`;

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
            const data = error?.response?.data;
            if (data?.choices && name === "play") {
                setChoices({ cards: payload.cards, list: data.choices });
            } else {
                setMessage(data?.error || "操作失败，请重试");
                if (error?.response?.status === 409) onRefresh?.();
            }
            return null;
        } finally {
            setBusy(false);
        }
    };

    if (game.online_status === "lobby" && game.status === "active") {
        return <TableShell snapshot={snapshot} onBack={onBack} compact={compact} onMenu={event => setMenuAnchor(event.currentTarget)}>
            {message && <Alert severity="warning" onClose={() => setMessage("")} sx={{ m: 1 }}>{message}</Alert>}
            <OnlineLobby snapshot={snapshot} inviteUrl={inviteUrl} onCommand={run} onRotateInvite={() => run("rotate_invite").then(data => data && onRotateInvite?.(data))} onSit={onSit} onExplain={() => setExplainOpen(true)} busy={busy} />
            <BotExplainDialog open={explainOpen} onClose={() => setExplainOpen(false)} />
            <TableMenu anchor={menuAnchor} onClose={() => setMenuAnchor(null)} snapshot={snapshot} inviteUrl={inviteUrl} onLog={() => setLogOpen(true)} onExplain={() => setExplainOpen(true)} onEnd={() => setConfirmEnd(true)} summaryPath={null} onNavigate={onNavigate} onAuto={null} />
            <EndDialog open={confirmEnd} onClose={() => setConfirmEnd(false)} onConfirm={() => { setConfirmEnd(false); run("end_game"); }} />
        </TableShell>;
    }

    const myTurn = mySeat !== null && table && (
        (status === "doubling" && table.seats[mySeat].doubled === null)
        || ((status === "bidding" || status === "playing") && table.hand.current_seat === mySeat)
    );
    const lead = table?.hand.lead && table.hand.lead.seat_index !== mySeat ? table.hand.lead : null;
    const mustLead = status === "playing" && myTurn && !lead;
    const deadline = hand?.deadline_ms;
    const activeSeat = status === "playing" || status === "bidding" ? table.hand.current_seat : null;
    const toggle = card => setSelected(current => {
        const next = new Set(current);
        if (next.has(card)) next.delete(card); else next.add(card);
        return next;
    });
    // 滑选：全部已选中就取消；已经选了别的牌时把滑过的牌加进去（不动已选的牌）；什么都没选时才智能提牌
    const swipe = (cards) => {
        const allSelected = cards.every(card => selected.has(card));
        if (allSelected) {
            setSelected(current => new Set([...current].filter(card => !cards.includes(card))));
            return;
        }
        if (selected.size) {
            setSelected(current => new Set([...current, ...cards]));
            return;
        }
        setSelected(new Set(smartPick(cards, { lead: myTurn && lead ? lead.combo : null, hints })));
    };
    const canPause = game.status === "active" && game.online_status === "playing" && me && !me.is_bot;
    const applyHint = () => {
        if (!hints?.length) { setMessage("没有能大过上家的牌，只能不出"); return; }
        const hint = hints[hintIndex % hints.length];
        setSelected(new Set(hint.cards));
        setHintIndex(index => index + 1);
    };
    const playSelected = async (comboKey = null) => {
        const cards = [...selected];
        if (!cards.length) { setMessage("先点选要出的牌"); return; }
        const data = await run("play", { cards, ...(comboKey ? { comboKey } : {}) });
        if (data) setSelected(new Set());
    };

    const prompt = (() => {
        if (!table) return "";
        if (game.status !== "active") return "牌局已结束";
        if (status === "finished") return "";
        if (status === "bidding") return myTurn ? "轮到你叫分" : `${nameOf(table.hand.current_seat)} 正在叫分`;
        if (status === "doubling") {
            if (myTurn) return "你没轮到叫分，可以选择加倍";
            const waiting = table.seats.filter(seat => seat.can_double !== false && seat.doubled === null).map(seat => nameOf(seat.seat_index));
            return `只有没轮到叫分的农民能加倍，等 ${waiting.join("、") || "其他人"} 选择`;
        }
        if (status === "playing") {
            if (myTurn) return mustLead ? "轮到你出牌（首出）" : `轮到你，要大过 ${nameOf(lead.seat_index)} 的${lead.combo.label}`;
            return `等 ${nameOf(table.hand.current_seat)} 出牌`;
        }
        return "";
    })();

    return <TableShell snapshot={snapshot} onBack={onBack} compact={compact} onMenu={event => setMenuAnchor(event.currentTarget)}
        onPause={canPause && !game.paused ? () => run("pause") : null}>
        {message && <Alert severity="warning" onClose={() => setMessage("")} sx={{ position: "absolute", top: compact ? 44 : 56, left: 8, right: 8, zIndex: 30 }}>{message}</Alert>}
        {showCounter && table && ["playing", "finished"].includes(status) && <CardCounter table={table} myCards={myCards} compact={compact} />}

        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ px: 1.2, pt: compact ? 0.6 : 1.2 }}>
            <OpponentPanel player={playerAt(leftSeat)} seat={table?.seats[leftSeat]} role={table?.seats[leftSeat].role} score={scoreOf(leftSeat)} relation={seatRelation(mySeat, leftSeat) || "1 号位视角"} active={activeSeat === leftSeat || (status === "doubling" && table?.seats[leftSeat].doubled === null && table?.seats[leftSeat].can_double !== false)} deadline={deadline} now={clockNow} turnSeconds={game.turn_seconds} align="left" />
            <OpponentPanel player={playerAt(rightSeat)} seat={table?.seats[rightSeat]} role={table?.seats[rightSeat].role} score={scoreOf(rightSeat)} relation={seatRelation(mySeat, rightSeat) || ""} active={activeSeat === rightSeat || (status === "doubling" && table?.seats[rightSeat].doubled === null && table?.seats[rightSeat].can_double !== false)} deadline={deadline} now={clockNow} turnSeconds={game.turn_seconds} align="right" />
        </Stack>

        <Box sx={{ flex: 1, minHeight: 0, position: "relative", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", px: 1 }}>
            {status === "finished" ? <ResultPanel snapshot={snapshot} now={clockNow} mySeat={mySeat} compact={compact} onReady={() => run("ready")} /> : <>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ width: "100%", position: "absolute", top: compact ? 2 : 8, px: 1 }}>
                    <Box sx={{ minHeight: 40 }}><SeatAction entry={trick.get(leftSeat)} seat={table?.seats[leftSeat]} status={status} wildRank={wildRank} compact={compact} /></Box>
                    <Box sx={{ minHeight: 40 }}><SeatAction entry={trick.get(rightSeat)} seat={table?.seats[rightSeat]} status={status} wildRank={wildRank} compact={compact} /></Box>
                </Stack>
                <Stack alignItems="center" spacing={0.6}>
                    {table?.hand.bottom_cards ? <Stack direction="row" spacing={0.6} alignItems="center">
                        <Typography sx={{ color: "rgba(255,255,255,.7)", fontSize: 11 }}>底牌</Typography>
                        <CardRow cards={table.hand.bottom_cards} wildRank={wildRank} size="xs" overlap={0.05} />
                    </Stack> : <Stack direction="row" spacing={0.4}>{[0, 1, 2].map(index => <Box key={index} sx={{ width: 24, height: 34, borderRadius: "4px", bgcolor: "#0f766e", border: "1px solid rgba(255,255,255,.5)", backgroundImage: "repeating-linear-gradient(45deg, rgba(255,255,255,.12) 0 4px, transparent 4px 8px)" }} />)}</Stack>}
                    <Stack direction="row" spacing={0.6} useFlexGap flexWrap="wrap" justifyContent="center">
                        {wildRank !== null && <Chip size="small" label={`癞子 ${rankLabel(wildRank)}`} sx={{ bgcolor: "#fde68a", color: "#713f12", fontWeight: 900 }} />}
                        {table?.hand.bid_value > 0 && <Chip size="small" label={`叫 ${table.hand.bid_value} 分`} sx={{ bgcolor: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 800 }} />}
                        {status === "playing" && <Chip size="small" label={`倍数 ×${table.hand.multiplier}`} sx={{ bgcolor: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 800 }} />}
                    </Stack>
                    <Box sx={{ minHeight: compact ? 40 : 58, display: "grid", placeItems: "center" }}><SeatAction entry={trick.get(bottomSeat)} seat={table?.seats[bottomSeat]} status={status} wildRank={wildRank} compact={compact} /></Box>
                    <Typography sx={{ color: myTurn ? "#fde68a" : "rgba(255,255,255,.85)", fontWeight: 900, fontSize: compact ? 13 : 15, textAlign: "center" }}>{prompt}</Typography>
                    {hand?.abandoned && <Typography sx={{ color: "#fecaca", fontSize: 12 }}>未打完的这一把已作废</Typography>}
                </Stack>
            </>}
        </Box>

        <Box sx={{ px: 1, pb: compact ? 0.5 : 1, bgcolor: "rgba(0,0,0,.18)" }}>
            {mySeat !== null ? <>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ pt: 0.8 }}>
                    <Countdown active={myTurn && status !== "finished"} deadline={deadline} now={clockNow} total={game.turn_seconds} size={36}><Avatar player={me} role={table?.seats[mySeat].role} size={30} /></Countdown>
                    <Box sx={{ minWidth: 0, flex: "0 1 auto", display: { xs: myTurn && status !== "finished" ? "none" : "block", sm: "block" } }}>
                        <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: 13.5 }}>{me?.name}（我）</Typography>
                        <Typography sx={{ color: "rgba(255,255,255,.75)", fontSize: 11.5 }}>{scoreOf(mySeat) !== null ? `${signed(scoreOf(mySeat))} 分 · ` : ""}{myCards.length} 张</Typography>
                    </Box>
                    <Box sx={{ flex: 1 }} />
                    {game.status === "active" && status !== "finished" && <ActionBar
                        status={status} myTurn={myTurn} mustLead={mustLead} busy={busy} me={me} table={table} mySeat={mySeat}
                        selectedCount={selected.size} hasHints={(hints || []).length > 0} compact={compact}
                        onBid={value => run("bid", { value })} onDouble={value => run("double", { value })}
                        onPass={() => run("pass")} onHint={applyHint} onPlay={() => playSelected()} onClear={() => setSelected(new Set())}
                        onAuto={on => run("set_auto", { on })}
                    />}
                </Stack>
                <HandFan cards={myCards} selected={selected} onToggle={toggle} onSwipe={swipe} wildRank={wildRank} compact={compact} disabled={game.status !== "active"} />
            </> : <Typography sx={{ py: 2, textAlign: "center", color: "rgba(255,255,255,.85)" }}>观战中：只能看到出过的牌和各家剩余张数，看不到任何人的手牌。</Typography>}
        </Box>

        <HistoryDrawer open={logOpen} onClose={() => setLogOpen(false)} history={table?.hand.history} nameOf={nameOf} wildRank={wildRank} />
        <BotExplainDialog open={explainOpen} onClose={() => setExplainOpen(false)} />
        <ChoiceDialog choices={choices?.list} onClose={() => setChoices(null)} onPick={key => { setChoices(null); playSelected(key); }} />
        <TableMenu anchor={menuAnchor} onClose={() => setMenuAnchor(null)} snapshot={snapshot} inviteUrl={inviteUrl} onLog={() => setLogOpen(true)} onExplain={() => setExplainOpen(true)} onEnd={() => setConfirmEnd(true)} summaryPath={summaryPath} onNavigate={onNavigate} onAuto={me && game.status === "active" ? () => run("set_auto", { on: !me.auto_play }) : null} autoOn={me?.auto_play}
            counterOn={showCounter} onToggleCounter={table ? toggleCounter : null} onPause={canPause && !game.paused ? () => run("pause") : null} />
        <EndDialog open={confirmEnd} onClose={() => setConfirmEnd(false)} onConfirm={() => { setConfirmEnd(false); run("end_game"); }} />
        {game.status === "active" && game.paused && <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, top: compact ? 40 : 50, zIndex: 24, bgcolor: "rgba(4,30,28,.7)", display: "grid", placeItems: "center", p: 2 }}>
            <Box sx={{ p: 2.5, borderRadius: "12px", bgcolor: "#fff", textAlign: "center", maxWidth: 340 }}>
                <PauseIcon sx={{ fontSize: 36, color: "#0d9488" }} />
                <Typography sx={{ fontWeight: 900, fontSize: 18 }}>牌局已暂停</Typography>
                <Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 13 }}>{game.paused_by ? `${game.paused_by} 暂停了牌局。` : ""}暂停期间不计时，电脑也不会出牌。</Typography>
                {canPause ? <Button variant="contained" color="secondary" startIcon={<PlayArrowIcon />} onClick={() => run("resume")} disabled={busy} sx={{ mt: 2, fontWeight: 900 }}>继续</Button>
                    : <Typography sx={{ mt: 1.5, color: "#66758a", fontSize: 12.5 }}>等在座的玩家点“继续”。</Typography>}
            </Box>
        </Box>}
        {game.status !== "active" && <Box sx={{ position: "absolute", inset: 0, zIndex: 25, bgcolor: "rgba(4,30,28,.72)", display: "grid", placeItems: "center", p: 2 }}>
            <Box sx={{ p: 2.5, borderRadius: "12px", bgcolor: "#fff", textAlign: "center", maxWidth: 360 }}>
                <Typography sx={{ fontWeight: 900, fontSize: 18 }}>牌局已结束</Typography>
                <Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 13 }}>共打了 {summary?.round_count || 0} 把，积分已经记进斗地主牌局里。</Typography>
                <Stack direction="row" spacing={1} justifyContent="center" sx={{ mt: 2 }}>
                    {onBack && <Button onClick={onBack}>返回</Button>}
                    {summaryPath && <Button variant="contained" color="secondary" onClick={() => onNavigate(summaryPath)}>查看战绩</Button>}
                </Stack>
            </Box>
        </Box>}
    </TableShell>;
}

function ActionBar({ status, myTurn, mustLead, busy, me, table, mySeat, selectedCount, hasHints, compact, onBid, onDouble, onPass, onHint, onPlay, onClear, onAuto }) {
    const buttonSx = { minWidth: 0, px: compact ? 1 : 1.4, py: compact ? 0.4 : 0.7, fontWeight: 900, borderRadius: "8px", whiteSpace: "nowrap" };
    if (me?.auto_play) {
        return <Stack direction="row" spacing={0.8} alignItems="center">
            <Chip label="托管中" sx={{ bgcolor: "#fde68a", color: "#713f12", fontWeight: 900 }} />
            <Button variant="contained" color="warning" size="small" onClick={() => onAuto(false)} disabled={busy} sx={buttonSx}>取消托管</Button>
        </Stack>;
    }
    if (!myTurn) return null;
    if (status === "bidding") {
        const current = table.hand.bid_value;
        return <Stack direction="row" spacing={0.6}>
            <Button variant="contained" size="small" onClick={() => onBid(0)} disabled={busy} sx={{ ...buttonSx, bgcolor: "#475569" }}>不叫</Button>
            {[1, 2, 3].map(value => <Button key={value} variant="contained" color="warning" size="small" onClick={() => onBid(value)} disabled={busy || value <= current} sx={buttonSx}>{value} 分</Button>)}
        </Stack>;
    }
    if (status === "doubling") {
        if (table.seats[mySeat].doubled !== null) return null;
        return <Stack direction="row" spacing={0.6}>
            <Button variant="contained" size="small" onClick={() => onDouble(0)} disabled={busy} sx={{ ...buttonSx, bgcolor: "#475569" }}>不加倍</Button>
            <Button variant="contained" color="warning" size="small" onClick={() => onDouble(1)} disabled={busy} sx={buttonSx}>加倍 ×2</Button>
        </Stack>;
    }
    if (status === "playing") {
        return <Stack direction="row" spacing={0.6}>
            <Button variant="contained" size="small" onClick={onPass} disabled={busy || mustLead} sx={{ ...buttonSx, bgcolor: "#475569" }}>不出</Button>
            <Button variant="contained" size="small" onClick={onHint} disabled={busy} sx={{ ...buttonSx, bgcolor: hasHints ? "#0ea5e9" : "#64748b" }}>提示</Button>
            {selectedCount > 0 && !compact && <Button variant="text" size="small" onClick={onClear} disabled={busy} sx={{ ...buttonSx, color: "#e2e8f0" }}>重选</Button>}
            <Button variant="contained" color="warning" size="small" onClick={onPlay} disabled={busy || selectedCount === 0} sx={buttonSx}>出牌</Button>
        </Stack>;
    }
    return null;
}

function TableShell({ snapshot, onBack, onMenu, onPause, compact, children }) {
    const { game, hand, table } = snapshot;
    const subtitle = [VARIANT_LABELS[game.variant], hand ? `第 ${hand.number} 把` : null, table?.hand.status === "playing" ? `倍数 ×${table.hand.multiplier}` : null].filter(Boolean).join(" · ");
    return <Box sx={{
        ...fullViewportHeight(),
        position: "relative",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: "radial-gradient(ellipse at 50% 38%, #1f8a7d 0%, #11564f 58%, #0a3b36 100%)",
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

function TableMenu({ anchor, onClose, snapshot, inviteUrl, onLog, onExplain, onEnd, summaryPath, onNavigate, onAuto, autoOn, counterOn, onToggleCounter, onPause }) {
    const close = (action) => () => { onClose(); action?.(); };
    const copy = async () => {
        try { await navigator.clipboard.writeText(inviteUrl); } catch { window.prompt("复制邀请链接", inviteUrl); }
    };
    return <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={onClose}>
        {snapshot.table && <MenuItem onClick={close(onLog)}><ListItemIcon><HistoryIcon fontSize="small" /></ListItemIcon>出牌记录（含电脑理由）</MenuItem>}
        <MenuItem onClick={close(onExplain)}><ListItemIcon><SmartToyOutlinedIcon fontSize="small" /></ListItemIcon>电脑怎么出牌？</MenuItem>
        {onPause && <MenuItem onClick={close(onPause)}><ListItemIcon><PauseIcon fontSize="small" /></ListItemIcon>暂停牌局</MenuItem>}
        {onToggleCounter && <MenuItem onClick={close(onToggleCounter)}><ListItemIcon><GridViewIcon fontSize="small" /></ListItemIcon>{counterOn ? "隐藏记牌器" : "显示记牌器"}</MenuItem>}
        {onAuto && <MenuItem onClick={close(onAuto)}><ListItemIcon><SmartToyOutlinedIcon fontSize="small" /></ListItemIcon>{autoOn ? "取消托管" : "托管（电脑代打）"}</MenuItem>}
        {inviteUrl && snapshot.game.status === "active" && <MenuItem onClick={close(copy)}><ListItemIcon><ContentCopyIcon fontSize="small" /></ListItemIcon>复制邀请链接</MenuItem>}
        {summaryPath && <MenuItem onClick={close(() => onNavigate(summaryPath))}><ListItemIcon><BarChartIcon fontSize="small" /></ListItemIcon>查看战绩</MenuItem>}
        {snapshot.viewer.can_manage && snapshot.game.status === "active" && <MenuItem onClick={close(onEnd)} sx={{ color: "#c2410c" }}><ListItemIcon><StopCircleOutlinedIcon fontSize="small" sx={{ color: "#c2410c" }} /></ListItemIcon>结束牌局</MenuItem>}
    </Menu>;
}

function EndDialog({ open, onClose, onConfirm }) {
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 900 }}>结束这局线上斗地主？</DialogTitle>
        <DialogContent><Typography color="text.secondary">已经打完的每一把都会保留在战绩里；正在打的这一把作废。结束后不能再继续。</Typography></DialogContent>
        <DialogActions><Button onClick={onClose}>取消</Button><Button color="error" variant="contained" onClick={onConfirm}>结束牌局</Button></DialogActions>
    </Dialog>;
}

