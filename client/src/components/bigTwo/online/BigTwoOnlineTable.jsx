import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import { fullViewportHeight } from "../../../utils/viewport";
import { readBigTwoSortMode, readCounterPref, writeBigTwoSortMode, writeCounterPref } from "../../../utils/tablePref";
import { describeBigTwoRules } from "../../../utils/bigTwoScoring";
import { BOT_LEVEL_LABELS, CARD_RATIO, areCardImagesReady, cardLabel, cardRank, preloadCardImages, seatRelation, sortCards, withBotFaces } from "../../../utils/bigTwoCards";
import PlayingCard, { CardRow } from "./PlayingCard";
import OnlineLobby from "./OnlineLobby";
import { BotExplainDialog, HistoryDrawer, RulesDialog, SettingsDialog } from "./OnlineDialogs";
import CardCounter from "./CardCounter";
import { resolvePlay, smartPick } from "../../../utils/bigTwoCombos";
import { ARRANGE_TYPES, applyArrange, arrangeCandidates, arrangedHints, arrangedOrder, pruneGroups } from "../../../utils/bigTwoArrange";

const textShadow = "0 2px 6px rgba(0,0,0,.45)";
// 牌桌放大系数：min(屏宽/390, 屏高/560)，限制在 1–1.8；手机为 1，横屏矮屏固定 1。头像、名字、气泡、记牌器都乘它
const UiScale = createContext(1);
const scaled = (value, ui) => Math.round(value * ui);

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

function useViewportSize() {
    const read = () => ({
        w: window.innerWidth,
        h: window.innerHeight,
        screenMax: Math.max(window.screen?.width || 0, window.screen?.height || 0),
    });
    const [size, setSize] = useState(read);
    useEffect(() => {
        const update = () => setSize(read());
        window.addEventListener("resize", update);
        window.addEventListener("orientationchange", update);
        return () => {
            window.removeEventListener("resize", update);
            window.removeEventListener("orientationchange", update);
        };
    }, []);
    return size;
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

// 头像外圈倒计时。外层结构始终不变，只切换圆环和秒数，避免每次轮转时头像重新挂载。
function Countdown({ deadline, now, total, size = 46, active = true, children }) {
    const show = Boolean(active && deadline);
    const remaining = show ? Math.max(0, deadline - now) : 0;
    const value = show && total ? Math.min(100, (remaining / (total * 1000)) * 100) : 0;
    const color = remaining < 5000 ? "#f97316" : "#fbbf24";
    return <Box sx={{ position: "relative", width: size, height: size, flex: "0 0 auto" }}>
        {show && <CircularProgress variant="determinate" value={value} size={size} thickness={3.5} sx={{ position: "absolute", inset: 0, color }} />}
        <Box sx={{ position: "absolute", inset: 3, display: "grid", placeItems: "center" }}>{children}</Box>
    </Box>;
}

function Avatar({ player, size = 38 }) {
    if (player?.avatar_url) {
        return <Box component="img" src={player.avatar_url} alt={player.name || "电脑"} draggable={false}
            sx={{ width: size, height: size, flex: "0 0 auto", display: "block", borderRadius: "50%", objectFit: "cover", bgcolor: "#ffe4dc", border: "2px solid rgba(255,255,255,.85)", boxSizing: "border-box" }} />;
    }
    return <Box sx={{ width: size, height: size, flex: "0 0 auto", borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: player?.is_bot ? "#ffe4dc" : "#fff7f3", color: "#b33d2a", fontWeight: 900, fontSize: Math.round(size * 0.42), border: "2px solid rgba(255,255,255,.75)" }}>
        {player?.is_bot ? <SmartToyOutlinedIcon sx={{ fontSize: Math.round(size * 0.55) }} /> : Array.from(player?.name || "?")[0]}
    </Box>;
}

// “不要”这类状态气泡：大字胶囊，一眼看到谁过了
function SeatBubble({ text, compact, slim = false }) {
    const ui = useContext(UiScale);
    if (!text) return null;
    return <Box sx={{ px: slim ? 1.4 : compact ? 2 : 2.6, py: slim ? 0.3 : compact ? 0.5 : 0.8, borderRadius: "999px", bgcolor: "rgba(40,12,6,.6)", color: "#f8fafc", fontSize: slim ? 14.5 : scaled(compact ? 20 : 24, ui), fontWeight: 900, lineHeight: 1.2, letterSpacing: slim ? 1 : 2, whiteSpace: "nowrap", border: "2px solid rgba(255,255,255,.35)", boxShadow: "0 3px 10px rgba(0,0,0,.25)" }}>{text}</Box>;
}

// 轮到谁就在谁出牌的位置放一个大闹钟，最后 5 秒变橙色并跳动；暂停时 now 固定，闹钟停住。
// thinking：别人正在想（真人或电脑）时外圈转圈并写“思考中”；电脑和托管座位没有倒计时，只转圈。
function TurnClock({ deadline, now, size = 52, thinking = false }) {
    if (!deadline && !thinking) return null;
    const remaining = deadline ? Math.max(0, deadline - now) : null;
    const urgent = remaining !== null && remaining < 5000;
    const ring = Math.round(size * 1.3);
    const face = { width: size, height: size, flex: "0 0 auto", borderRadius: "50%", display: "grid", placeItems: "center", border: "3px solid #fff", boxShadow: "0 4px 12px rgba(0,0,0,.35)", fontWeight: 900 };
    const clock = deadline ? <Box aria-label="剩余秒数" sx={{
        ...face, bgcolor: urgent ? "#f97316" : "#fde68a", color: urgent ? "#fff" : "#713f12",
        fontSize: Math.round(size * 0.46), fontVariantNumeric: "tabular-nums",
        animation: urgent ? "bigTwoClockPulse .8s ease-in-out infinite" : "none",
        "@keyframes bigTwoClockPulse": { "0%, 100%": { transform: "scale(1)" }, "50%": { transform: "scale(1.12)" } },
    }}>{Math.ceil(remaining / 1000)}</Box> : <Box aria-label="思考中" sx={{ ...face, bgcolor: "#fde68a", color: "#713f12", fontSize: Math.round(size * 0.5), lineHeight: 1, letterSpacing: "-1px" }}>···</Box>;
    if (!thinking) return clock;
    return <Stack alignItems="center" spacing={0.4}>
        <Box sx={{ position: "relative", width: ring, height: ring, display: "grid", placeItems: "center" }}>
            <Box sx={{ position: "absolute", inset: 0, borderRadius: "50%", border: "4px solid rgba(253,230,138,.22)" }} />
            <CircularProgress size={ring} thickness={4} sx={{ position: "absolute", inset: 0, color: urgent ? "#fb923c" : "#fde68a" }} />
            {clock}
        </Box>
        <Typography sx={{ color: "#fde68a", fontSize: Math.max(12, Math.round(size * 0.26)), fontWeight: 800, lineHeight: 1 }}>思考中</Typography>
    </Stack>;
}

const countSx = (count, fontSize) => ({
    px: 0.8, borderRadius: "999px", bgcolor: count <= 3 ? "#f97316" : "rgba(0,0,0,.45)", color: "#fff", fontSize, fontWeight: 900, lineHeight: `${Math.round(fontSize * 1.45)}px`, whiteSpace: "nowrap",
    animation: count === 1 ? "bigTwoPulse 1.2s ease-in-out infinite" : "none", "@keyframes bigTwoPulse": { "0%, 100%": { transform: "scale(1)" }, "50%": { transform: "scale(1.12)" } },
});
const TAG_COLORS = {
    bot: { bgcolor: "rgba(255,228,220,.92)", color: "#9a3412" },
    auto: { bgcolor: "#fde68a", color: "#713f12" },
    offline: { bgcolor: "rgba(0,0,0,.35)", color: "#e2e8f0" },
    score: { bgcolor: "rgba(255,255,255,.18)", color: "#fff" },
};
const tagSx = (ui, key) => ({ height: scaled(22, ui), fontSize: scaled(12, ui), fontWeight: 800, "& .MuiChip-label": { px: `${scaled(7, ui)}px` }, ...TAG_COLORS[key] });
function seatTags(player, score) {
    return [
        player?.is_bot && { key: "bot", label: `电脑·${BOT_LEVEL_LABELS[player.bot_level]}` },
        player?.auto_play && { key: "auto", label: "托管" },
        player && !player.is_bot && !player.online && { key: "offline", label: "离线" },
        score !== null && score !== undefined && { key: "score", label: `罚 ${score}` },
    ].filter(Boolean);
}

// 竖屏上家/下家用的小面板：头像在上，名字、张数、电脑/托管标记在下，贴在屏幕两侧
function MiniPanel({ player, seat, score, active, deadline, now, turnSeconds, width = 70, short = false }) {
    const ui = useContext(UiScale);
    const count = seat?.card_count ?? 0;
    const avatar = short ? 42 : scaled(48, ui);
    return <Stack alignItems="center" spacing={0.3} sx={{ minWidth: 0, width, flex: "0 0 auto" }}>
        <Countdown active={active} deadline={deadline} now={now} total={turnSeconds} size={avatar + 8}><Avatar player={player} size={avatar} /></Countdown>
        <Typography noWrap sx={{ maxWidth: "100%", color: "#fff", fontWeight: 900, fontSize: scaled(14, ui), lineHeight: 1.2 }}>{player?.name || "空位"}</Typography>
        <Box sx={countSx(count, scaled(13.5, ui))}>{count === 1 ? "剩 1 张" : `${count} 张`}</Box>
        {seatTags(player, score).map(tag => <Chip key={tag.key} size="small" label={tag.label} sx={{ ...tagSx(ui, tag.key), height: scaled(20, ui), fontSize: scaled(11, ui), "& .MuiChip-label": { px: `${scaled(5.5, ui)}px` }, maxWidth: "100%" }} />)}
    </Stack>;
}

// dense：横屏矮屏时标签并进张数那一行，面板只占两行高；slim：手机极矮横屏再缩小头像与标签省高度
function OpponentPanel({ player, seat, relation, showRelation = true, score, active, deadline, now, turnSeconds, align = "left", maxWidth = "100%", dense = false, slim = false }) {
    const ui = useContext(UiScale);
    const count = seat?.card_count ?? 0;
    const last = count === 1;
    const reverse = align === "right";
    const textAlign = align === "center" ? "left" : align;
    if (slim) {
        const chipSx = (key) => ({ height: 17, fontSize: 10.5, fontWeight: 800, "& .MuiChip-label": { px: 0.6 }, ...TAG_COLORS[key] });
        return <Stack direction={reverse ? "row-reverse" : "row"} spacing={0.55} alignItems="center" sx={{ minWidth: 0, maxWidth }}>
            <Countdown active={active} deadline={deadline} now={now} total={turnSeconds} size={36}><Avatar player={player} size={30} /></Countdown>
            <Box sx={{ minWidth: 0, textAlign }}>
                <Stack direction={reverse ? "row-reverse" : "row"} spacing={0.4} alignItems="center">
                    <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: 12.5, lineHeight: 1.2 }}>{player?.name || "空位"}</Typography>
                    <Box sx={countSx(count, 11.5)}>{last ? "剩1张" : `${count}张`}</Box>
                </Stack>
                <Stack direction={reverse ? "row-reverse" : "row"} spacing={0.35} alignItems="center" sx={{ mt: 0.25 }} flexWrap="nowrap">
                    {score !== null && score !== undefined && <Chip size="small" label={`罚${score}`} sx={chipSx("score")} />}
                    {player?.auto_play && <Chip size="small" label="托管" sx={chipSx("auto")} />}
                    {!player?.auto_play && player?.is_bot && <Chip size="small" label={BOT_LEVEL_LABELS[player.bot_level]} sx={chipSx("bot")} />}
                    {player && !player.is_bot && !player.online && <Chip size="small" label="离线" sx={chipSx("offline")} />}
                </Stack>
            </Box>
        </Stack>;
    }
    const avatar = dense ? 36 : scaled(56, ui);
    const chips = seatTags(player, score).map(tag => <Chip key={tag.key} size="small" label={tag.label} sx={tagSx(dense ? 0.9 : ui, tag.key)} />);
    return <Stack direction={reverse ? "row-reverse" : "row"} spacing={0.9} alignItems="center" sx={{ minWidth: 0, maxWidth }}>
        <Countdown active={active} deadline={deadline} now={now} total={turnSeconds} size={avatar + 8}><Avatar player={player} size={avatar} /></Countdown>
        <Box sx={{ minWidth: 0, textAlign }}>
            <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: dense ? 15 : scaled(16, ui), lineHeight: 1.25 }}>{player?.name || "空位"}</Typography>
            <Stack direction={reverse ? "row-reverse" : "row"} spacing={0.5} alignItems="center" sx={{ mt: 0.3 }}>
                <Box sx={countSx(count, dense ? 14 : scaled(16, ui))}>{last ? "只剩 1 张" : `${count} 张`}</Box>
                {showRelation && !dense && relation && <Typography noWrap sx={{ color: "rgba(255,255,255,.8)", fontSize: scaled(12.5, ui) }}>{relation}</Typography>}
                {dense && chips}
            </Stack>
            {!dense && chips.length > 0 && <Stack direction={reverse ? "row-reverse" : "row"} spacing={0.4} sx={{ mt: 0.4 }} useFlexGap flexWrap="wrap">{chips}</Stack>}
        </Box>
    </Stack>;
}

// 某个座位在本轮的最近动作：要压的那手（当前最大）正常显示并标牌型，已被压过的牌变淡
function SeatAction({ entry, leadSeat, cardWidth, compact, slim = false, maxPerRow = 7 }) {
    const ui = useContext(UiScale);
    if (!entry) return null;
    if (entry.action === "pass") return <SeatBubble compact={compact} slim={slim} text="不要" />;
    if (entry.action !== "play") return null;
    const isLead = entry.seat_index === leadSeat;
    const labelH = Math.ceil(scaled(12, ui) * 1.3);
    return <Stack alignItems="center" spacing={0.3} sx={{ width: "100%", minWidth: 0, overflow: "hidden", px: 0.25, boxSizing: "border-box" }}>
        <CardRow cards={entry.cards} size={cardWidth} overlap={0.74} fit maxPerRow={maxPerRow} dimmed={!isLead} sx={{ width: "100%" }} />
        {!compact && <Typography sx={{ minHeight: labelH, maxWidth: "100%", textAlign: "center", color: "rgba(255,255,255,.9)", fontSize: scaled(12, ui), fontWeight: 800, lineHeight: 1.3, textShadow }}>{isLead ? (entry.combo?.label || "") : ""}</Typography>}
    </Stack>;
}

// 一把结束：在各家出牌位置摊开剩下的牌（超出单行上限自动换行，四家牌面完全同尺寸）并按词组可折行展示罚分与剩牌，杜绝跨列或上下文字重叠
function FinishedSeat({ cards, lastPlay, result, won, cardWidth, compact, slim = false, maxPerRow = 7 }) {
    const ui = useContext(UiScale);
    const shown = cards.length ? sortCards(cards) : lastPlay?.cards || [];
    const headline = won ? "赢" : result ? `罚 ${result.penalty}` : null;
    const color = won || !result?.penalty ? "#fde047" : "#fca5a5";
    const primaryText = cards.length ? `剩 ${cards.length} 张` : "出完了";
    const extraText = cards.length
        ? (result?.caught_twos ? `· 抓2×${result.caught_twos}` : "")
        : (lastPlay?.combo?.label ? `· ${lastPlay.combo.label}` : "");
    return <Stack alignItems="center" spacing={slim ? 0.2 : 0.3} sx={{ width: "100%", minWidth: 0, overflow: "hidden", px: 0.25, boxSizing: "border-box" }}>
        {shown.length > 0 && <CardRow cards={shown} size={cardWidth} overlap={0.74} rowOverlap={0.54} fit maxPerRow={maxPerRow} sx={{ width: "100%" }} />}
        <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "baseline", columnGap: 0.45, rowGap: 0.1, maxWidth: "100%", textAlign: "center" }}>
            {headline && <Box component="span" sx={{ fontSize: slim ? 12.5 : scaled(compact ? 14.5 : 16, ui), fontWeight: 900, lineHeight: 1.15, color, textShadow, whiteSpace: "nowrap" }}>{headline}</Box>}
            <Box component="span" sx={{ color: cards.length ? "rgba(255,255,255,.9)" : "#fde68a", fontSize: slim ? 10.5 : scaled(compact ? 11.5 : 12, ui), fontWeight: 800, lineHeight: 1.2, whiteSpace: "nowrap", textShadow }}>{primaryText}</Box>
            {extraText && <Box component="span" sx={{ color: cards.length ? "rgba(255,255,255,.9)" : "#fde68a", fontSize: slim ? 10.5 : scaled(compact ? 11.5 : 12, ui), fontWeight: 800, lineHeight: 1.2, whiteSpace: "nowrap", textShadow }}>{extraText}</Box>}
        </Box>
    </Stack>;
}

// 一把结束时我的操作区：谁赢了 + 我本把罚分（大字）、一行计分说明、房主“下一把 / 结束牌局”或等待房主提示
function ResultBar({ snapshot, mySeat, onNextHand, onEnd, busy, compact, slim = false }) {
    const { table, summary, players, hand, game, viewer } = snapshot;
    const round = summary?.last_round;
    const winnerSeat = table.hand.winner_seat;
    const me = players.find(player => player.seat_index === mySeat);
    const nameOf = seat => players.find(player => player.seat_index === seat)?.name || `${seat + 1} 号`;
    const mine = round?.results?.find(item => item.seat_index === mySeat) || null;
    const canManage = Boolean(viewer?.can_manage);
    const ui = Math.min(1.5, useContext(UiScale));
    const big = slim ? 14.5 : scaled(compact ? 20 : 24, ui);
    const iWon = mySeat !== null && winnerSeat === mySeat;
    const myLine = me ? (iWon ? "你先出完，赢了！" : mine ? `你被罚 ${mine.penalty} 分` : null) : null;
    const explainParts = mine && !iWon
        ? [`第 ${round?.round_number ?? hand.number} 把`, `你剩 ${mine.remaining_cards} 张${mine.caught_twos ? `，抓 2 ×${mine.caught_twos}` : ""}`, `下一把由 ${nameOf(winnerSeat)} 先出`]
        : [`第 ${round?.round_number ?? hand.number} 把`, "其余三家按剩牌罚分", `下一把由 ${nameOf(winnerSeat)} 先出`];
    if (slim) {
        return <Stack data-guide="result" direction="row" alignItems="center" justifyContent="center" spacing={1} sx={{ width: "100%", minWidth: 0 }}>
            <EmojiEventsIcon sx={{ color: "#fde047", fontSize: 18, flex: "0 0 auto" }} />
            {!iWon && <Typography noWrap sx={{ color: "#fff", fontSize: 13.5, fontWeight: 900, textShadow }}>{nameOf(winnerSeat)} 先出完</Typography>}
            {myLine && <Typography noWrap sx={{ color: iWon || !mine?.penalty ? "#fde047" : "#fca5a5", fontSize: 13.5, fontWeight: 900, textShadow }}>{myLine}</Typography>}
            {game.status === "active" && (canManage ? <>
                <Button variant="contained" color="warning" disabled={busy || game.paused} onClick={onNextHand}
                    sx={{ minWidth: 72, height: 28, px: 1.4, fontSize: 13, fontWeight: 900, borderRadius: "999px", whiteSpace: "nowrap", boxShadow: "0 2px 6px rgba(0,0,0,.28)" }}>下一把</Button>
                <Button variant="outlined" disabled={busy} onClick={onEnd}
                    sx={{ minWidth: 72, height: 28, px: 1.2, fontSize: 12.5, fontWeight: 800, borderRadius: "999px", whiteSpace: "nowrap", color: "#fecaca", borderColor: "rgba(254,202,202,.6)", "&:hover": { borderColor: "#fecaca", bgcolor: "rgba(254,202,202,.1)" } }}>结束牌局</Button>
            </> : <Typography noWrap sx={{ color: "rgba(255,255,255,.85)", fontSize: 12, fontWeight: 700 }}>等待房主开始下一把</Typography>)}
        </Stack>;
    }
    return <Stack data-guide="result" direction={compact ? "row" : "column"} alignItems="center" justifyContent="center" spacing={compact ? 2 : 0.7} sx={{ width: "100%" }}>
        <Stack direction="row" alignItems="center" justifyContent="center" columnGap={1} useFlexGap flexWrap="wrap">
            <EmojiEventsIcon sx={{ color: "#fde047", fontSize: big + 8 }} />
            {!iWon && <Typography sx={{ color: "#fff", fontSize: big, fontWeight: 900, textShadow }}>{nameOf(winnerSeat)} 先出完</Typography>}
            {myLine && <Typography sx={{ color: iWon || !mine?.penalty ? "#fde047" : "#fca5a5", fontSize: big, fontWeight: 900, textShadow }}>{myLine}</Typography>}
        </Stack>
        {!compact && <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: 0.6, rowGap: 0.2, color: "rgba(255,255,255,.82)", fontSize: scaled(13, ui), textAlign: "center" }}>
            {explainParts.map((part, idx) => <Box key={idx} component="span" sx={{ whiteSpace: "nowrap" }}>{idx > 0 ? `· ${part}` : part}</Box>)}
        </Box>}
        {game.status === "active" && <Stack direction="row" alignItems="center" spacing={1.2}>
            {canManage ? <>
                <Button variant="contained" color="warning" disabled={busy || game.paused} onClick={onNextHand}
                    sx={{ minWidth: scaled(112, ui), height: scaled(compact ? 42 : 48, ui), fontSize: scaled(compact ? 17 : 19, ui), fontWeight: 900, letterSpacing: 1, borderRadius: "999px", boxShadow: "0 3px 8px rgba(0,0,0,.28)" }}>下一把</Button>
                <Button variant="outlined" disabled={busy} onClick={onEnd}
                    sx={{ minWidth: scaled(96, ui), height: scaled(compact ? 42 : 48, ui), fontSize: scaled(15, ui), fontWeight: 800, borderRadius: "999px", color: "#fecaca", borderColor: "rgba(254,202,202,.6)", "&:hover": { borderColor: "#fecaca", bgcolor: "rgba(254,202,202,.1)" } }}>结束牌局</Button>
            </> : <Typography sx={{ color: "rgba(255,255,255,.85)", fontSize: scaled(compact ? 13 : 14, ui), fontWeight: 700 }}>等待房主开始下一把</Typography>}
        </Stack>}
    </Stack>;
}

// 手牌：点一张选/取消；按住横向划过一串牌，松手后自动提出其中的牌型（顺子、同花、葫芦、对子等）。
// 牌挨紧：相邻两张只错开约 1/5 牌宽，只露左上角点数和花色；张数变少时仍紧密居中。
// breaks：理牌后每组最后一张的下标，组与组之间多留一点空
function HandFan({ cards, breaks = new Set(), selected, onToggle, onSwipe, cardWidth, disabled, wideStep = false }) {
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
    const gap = breaks.size ? Math.round(cardWidth * 0.12) : 0;
    const maxStepRatio = wideStep ? 0.38 : 0.25;
    const step = cards.length > 1 ? Math.min(cardWidth * maxStepRatio, (width - cardWidth - 4 - gap * breaks.size) / (cards.length - 1)) : 0;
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
        data-guide="hand"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => finish(false)}
        onPointerCancel={() => finish(true)}
        sx={{ width: "100%", display: "flex", justifyContent: "center", pt: disabled ? "4px" : `${Math.round(cardWidth * CARD_RATIO * 0.18) + 2}px`, minHeight: disabled ? Math.round(cardWidth * CARD_RATIO) + 4 : Math.round(cardWidth * CARD_RATIO * 1.18) + 2, boxSizing: "border-box", touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
    >
        {cards.map((card, index) => <PlayingCard
            key={card}
            card={card}
            data-card={card}
            size={cardWidth}
            selected={selected.has(card)}
            preview={preview.has(card)}
            // 指针事件已经处理了点选；这里只响应键盘（detail === 0）
            onClick={disabled ? undefined : (event) => { if (event.detail === 0) onToggle(card); }}
            sx={{ ml: index === 0 ? 0 : `${step - cardWidth + (breaks.has(index - 1) ? gap : 0)}px`, zIndex: index, cursor: disabled ? "default" : "pointer" }}
        />)}
    </Box>;
}

// 理牌按钮：把顺子 / 同花 / 葫芦 / 四条 / 同花顺理到最左边；同一个按钮连按换下一种；“复原”恢复原来的排序
function ArrangeBar({ available, active, canReset, onArrange, onReset, columns = 6, size = "md", scale = 1 }) {
    // 做显眼：浅色胶囊 + 描边，在红色桌面上一眼能看到；当前理的牌型填成琥珀色
    const base = {
        md: { height: 38, fontSize: 16, px: 1.1 },
        lg: { height: 44, fontSize: 18, px: 1.8, minWidth: 84 },
        compact: { height: 36, fontSize: 16, px: 1.4, minWidth: 68 },
        slim: { height: 26, fontSize: 12, px: 0.9, minWidth: 50 },
    }[size];
    const dims = { ...base, height: scaled(base.height, scale), fontSize: scaled(base.fontSize, scale), ...(base.minWidth ? { minWidth: scaled(base.minWidth, scale) } : {}) };
    const pill = { minWidth: 0, ...dims, borderRadius: "999px", fontWeight: 900, letterSpacing: size === "slim" ? 0.5 : 1, whiteSpace: "nowrap", lineHeight: 1, boxShadow: "0 2px 6px rgba(0,0,0,.28)" };
    const disabled = { color: "rgba(255,255,255,.4)", bgcolor: "rgba(0,0,0,.22)", borderColor: "transparent", boxShadow: "none" };
    return <Box data-guide="arrange" sx={{ display: "grid", gridTemplateColumns: `repeat(${columns}, auto)`, gap: size === "slim" ? 0.5 : size === "md" ? 0.7 : 1, justifyContent: "center" }}>
        {ARRANGE_TYPES.map(item => {
            const on = active === item.key;
            return <Button key={item.key} disabled={!available[item.key]} onClick={() => onArrange(item.key)}
                sx={{ ...pill, border: "2px solid", borderColor: on ? "#fff" : "#fdba74", bgcolor: on ? "#f59e0b" : "#fff7ed", color: on ? "#fff" : "#9a3412", "&:hover": { bgcolor: on ? "#d97706" : "#ffedd5" }, "&.Mui-disabled": disabled }}>{item.label}</Button>;
        })}
        <Button disabled={!canReset} onClick={onReset}
            sx={{ ...pill, border: "2px solid rgba(255,255,255,.6)", bgcolor: "#475569", color: "#fff", "&:hover": { bgcolor: "#334155" }, "&.Mui-disabled": disabled }}>复原</Button>
    </Box>;
}

// 牌的尺寸：手牌按 13 张、每张露出约 1/5 牌宽算宽度，同时不超过屏高约 21%（横屏矮屏 28%）、上限 130px；
// 出过的牌按剩余高度算（竖屏桌面上下两排 + 我的一排，横屏一排 + 我的一排）。
function cardSizes(viewport, compact, landscape, ui = 1, shortLandscape = false) {
    if (shortLandscape) {
        // 手机矮横屏：把记牌器合并进 34px 顶栏、头像移到手牌左侧、理牌放手牌右侧后，手牌可以占屏高 34%，又大又宽好点击
        const availW = Math.max(260, viewport.w - 60 - 116 - 24);
        const handWidth = Math.max(54, Math.floor(Math.min(availW / (1 + 0.25 * 12), (viewport.h * 0.34) / CARD_RATIO, 118)));
        const colW = Math.max(96, Math.floor((viewport.w - 8 - 148 * 2 - 18) / 3));
        const playWidth = Math.max(30, Math.min(36, Math.floor((viewport.h * 0.15) / CARD_RATIO), Math.floor(colW / (1 + 0.26 * 6))));
        return { handWidth, playWidth };
    }
    const handWidth = Math.max(40, Math.floor(Math.min((viewport.w - 16) / (1 + 0.19 * 12), (viewport.h * (compact ? 0.28 : 0.21)) / CARD_RATIO, scaled(130, ui))));
    const handBlock = Math.round(handWidth * CARD_RATIO * 1.18) + 6;
    // 竖屏：标题 + 记牌器 + 对家面板；横屏：记牌器和对家同一排
    const fixed = landscape
        ? (compact ? 40 + 56 + 46 + 18 : 50 + scaled(86, ui) + scaled(30, ui) + 30) + handBlock
        : 50 + scaled(34, ui) + scaled(86, ui) + 30 + handBlock + scaled(40, Math.min(ui, 1.5)) + scaled(46, Math.min(ui, 1.5));
    const rows = landscape ? 2 : 3;
    const playHeight = Math.max(0, viewport.h - fixed) / rows;
    // 出过的牌与结算摊牌四家共用同一牌宽，同时按单列宽度限制保证一排能放下 7 张（5 张牌型单行、13 张最多 2 行）
    const maxPlayH = landscape ? playHeight : Math.max(54, playHeight - 14);
    const playRatio = compact ? 0.8 : landscape ? 0.62 : 0.58;
    const sideW = compact ? 170 : scaled(190, ui);
    const miniW = scaled(70, ui);
    const colW = landscape
        ? Math.max(96, Math.floor((viewport.w - 16 - sideW * 2 - 46) / 3.3))
        : Math.max(84, Math.floor((viewport.w - 16 - miniW * 2 - 26) / 2));
    const maxColPlayW = Math.floor(colW / (1 + 0.26 * 6));
    const playWidth = Math.max(34, Math.min(Math.round(handWidth * playRatio), Math.floor(maxPlayH / CARD_RATIO), maxColPlayW));
    return { handWidth, playWidth };
}

export default function BigTwoOnlineTable({ snapshot, onCommand, onBack, inviteUrl, onRotateInvite, onSit, onRefresh, summaryPath, onNavigate }) {
    const mediaCompact = useMediaQuery("(max-height: 520px)");
    const viewport = useViewportSize();
    const landscape = viewport.w > viewport.h;
    const shortLandscape = landscape && viewport.h <= 450;
    const compact = mediaCompact || shortLandscape;
    const insetSides = !(landscape && viewport.screenMax > 0 && viewport.screenMax - viewport.w > 24);
    const sidePad = (fallback) => ({
        pl: insetSides ? `max(${fallback}, env(safe-area-inset-left))` : fallback,
        pr: insetSides ? `max(${fallback}, env(safe-area-inset-right))` : fallback,
    });
    const now = useServerClock(snapshot.server_now_ms);
    const [cardsReady, setCardsReady] = useState(() => areCardImagesReady());
    useEffect(() => {
        let active = true;
        const fallback = window.setTimeout(() => { if (active) setCardsReady(true); }, 3000);
        preloadCardImages().then(() => { if (active) setCardsReady(true); });
        return () => { active = false; window.clearTimeout(fallback); };
    }, []);
    // 同步 html/body 背景为牌桌深红，避免 iOS 横屏安全区外露白边
    useEffect(() => {
        const html = document.documentElement;
        const body = document.body;
        const prevHtml = html.style.backgroundColor;
        const prevBody = body.style.backgroundColor;
        html.style.backgroundColor = "#561a10";
        body.style.backgroundColor = "#561a10";
        return () => {
            html.style.backgroundColor = prevHtml;
            body.style.backgroundColor = prevBody;
        };
    }, []);
    const [selected, setSelected] = useState(() => new Set());
    const [hintIndex, setHintIndex] = useState(0);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const [logOpen, setLogOpen] = useState(false);
    const [explainOpen, setExplainOpen] = useState(false);
    const [rulesOpen, setRulesOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [menuAnchor, setMenuAnchor] = useState(null);
    const [confirmEnd, setConfirmEnd] = useState(false);
    const [sortMode, setSortMode] = useState(() => readBigTwoSortMode("rank"));
    const [arrange, setArrange] = useState({ groups: [], last: null });
    // 乐观显示：点了出牌/不要，先把结果画到桌上，不等网络往返和下一次轮询；服务端拒绝时撤回
    const [pending, setPending] = useState(null);
    const [showCounter, setShowCounter] = useState(() => readCounterPref("bigTwo", true));
    const toggleCounter = () => setShowCounter(current => {
        const next = !current;
        writeCounterPref("bigTwo", next);
        return next;
    });

    const { game, viewer, table, hints, summary, hand } = snapshot;
    const players = useMemo(() => withBotFaces(snapshot.players), [snapshot.players]);
    // 暂停时倒计时停在暂停那一刻
    const clockNow = game.paused && game.paused_at_ms ? game.paused_at_ms : now;
    const mySeat = viewer.seat_index;
    // 托管开关先在本地切换（autoPending），不等网络往返；请求失败时自动回到服务端状态
    const [autoPending, setAutoPending] = useState(null);
    const seatedMe = players.find(player => player.seat_index === mySeat) || null;
    const me = seatedMe && autoPending !== null ? { ...seatedMe, auto_play: autoPending } : seatedMe;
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
    // 操作提示几秒后自动消失（点一下也会消失）
    useEffect(() => {
        if (!message) return undefined;
        const timer = window.setTimeout(() => setMessage(""), 3500);
        return () => window.clearTimeout(timer);
    }, [message]);
    // 出过牌或换了一把后，拆掉已经不完整的组
    useEffect(() => {
        setArrange(current => {
            const groups = pruneGroups(current.groups, myCards);
            return groups.length === current.groups.length ? current : { groups, last: null };
        });
    }, [myCards]);
    const { order: handOrder, breaks: handBreaks } = useMemo(() => arrangedOrder(arrange.groups, myCards), [arrange.groups, myCards]);
    // 哪些理牌按钮可用：连按当前按钮时，最后一组的牌也算可用
    const arrangeAvailable = useMemo(() => Object.fromEntries(ARRANGE_TYPES.map(({ key }) => {
        const repeat = arrange.last?.type === key && arrange.groups.at(-1)?.type === key;
        const kept = repeat ? arrange.groups.slice(0, -1) : arrange.groups;
        const used = new Set(kept.flatMap(group => group.cards));
        return [key, arrangeCandidates(key, myCards.filter(card => !used.has(card))).length > 0];
    })), [arrange, myCards]);

    const myTurn = mySeat !== null && status === "playing" && table?.hand.current_seat === mySeat;
    const lead = table?.hand.lead && table.hand.lead.seat_index !== mySeat ? table.hand.lead : null;
    const leadCombo = lead?.combo || null;
    const requiredCard = table?.hand.required_card ?? null;
    // 提牌时实时前端校验：凑牌过程中静默控制“出牌”按钮亮/灰，点击灰按钮原地提示原因、不发请求也不乐观上桌
    const playCheck = useMemo(() => {
        if (!myTurn || selected.size === 0) return null;
        return resolvePlay([...selected], leadCombo, requiredCard);
    }, [myTurn, selected, leadCombo, requiredCard]);
    const canPlaySelected = Boolean(playCheck && !playCheck.error);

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

    const act = async (name, payload, optimistic) => {
        if (busy) return null;
        setPending(optimistic);
        const data = await run(name, payload);
        setPending(null);
        return data;
    };

    const setAuto = async (on) => {
        if (busy) return;
        setAutoPending(on);
        await run("set_auto", { on });
        setAutoPending(null);
    };

    const canPause = game.status === "active" && game.online_status === "playing" && Boolean(me);
    const pause = canPause && !game.paused ? () => run("pause") : null;
    const canManageSettings = Boolean(snapshot.viewer.can_manage && game.status === "active");
    const menu = <TableMenu
        anchor={menuAnchor} onClose={() => setMenuAnchor(null)} snapshot={snapshot} inviteUrl={inviteUrl}
        onLog={() => setLogOpen(true)} onExplain={() => setExplainOpen(true)} onRules={() => setRulesOpen(true)} onSettings={canManageSettings ? () => setSettingsOpen(true) : null} onEnd={() => setConfirmEnd(true)}
        summaryPath={summaryPath} onNavigate={onNavigate}
        onAuto={me && game.status === "active" && game.online_status === "playing" && !game.paused ? () => setAuto(!me.auto_play) : null} autoOn={me?.auto_play}
        counterOn={showCounter} onToggleCounter={table ? toggleCounter : null} onPause={pause}
    />;
    const dialogs = <>
        <BotExplainDialog open={explainOpen} onClose={() => setExplainOpen(false)} />
        <RulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} penaltyText={penaltyText} />
        <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} turnSeconds={game.turn_seconds} busy={busy} onChangeTurnSeconds={seconds => run("update_settings", { turnSeconds: seconds })} />
        <EndDialog open={confirmEnd} onClose={() => setConfirmEnd(false)} onConfirm={() => { setConfirmEnd(false); run("end_game"); }} />
    </>;

    if (game.online_status === "lobby" && game.status === "active") {
        return <TableShell snapshot={snapshot} onBack={onBack} compact={compact} onMenu={event => setMenuAnchor(event.currentTarget)}>
            {message && <Alert severity="warning" onClose={() => setMessage("")} sx={{ m: 1 }}>{message}</Alert>}
            <OnlineLobby snapshot={snapshot} inviteUrl={inviteUrl} onCommand={run} onRotateInvite={() => run("rotate_invite").then(data => data && onRotateInvite?.(data))} onSit={onSit} onExplain={() => setExplainOpen(true)} onRules={() => setRulesOpen(true)} onSettings={canManageSettings ? () => setSettingsOpen(true) : null} busy={busy} />
            {menu}
            {dialogs}
        </TableShell>;
    }

    if (!cardsReady) {
        return <TableShell snapshot={snapshot} onBack={onBack} compact={compact} slim={shortLandscape} insetSides={insetSides} onMenu={event => setMenuAnchor(event.currentTarget)}>
            <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}>
                <Stack alignItems="center" spacing={1.2}>
                    <CircularProgress sx={{ color: "#fde68a" }} />
                    <Typography sx={{ color: "rgba(255,255,255,.88)", fontSize: 13.5, fontWeight: 800 }}>正在加载牌面…</Typography>
                </Stack>
            </Box>
        </TableShell>;
    }

    const mustLead = myTurn && !lead;
    const deadline = hand?.deadline_ms;
    const activeSeat = status === "playing" ? table.hand.current_seat : null;
    // 自动放牌：跟牌时最多选上家那手的张数（单张、对子、三条、五张），首出时最多 5 张；
    // 再提一张就把最早提起的那张放下（首把必须带的 ♦3 不会被放下）
    const pickLimit = myTurn && lead ? lead.combo.size : 5;
    const capSelection = (cards, fresh = []) => {
        const list = [...cards];
        while (list.length > pickLimit) {
            const drop = list.findIndex(card => card !== requiredCard && !fresh.includes(card));
            if (drop < 0) break;
            list.splice(drop, 1);
        }
        return new Set(list.slice(-pickLimit));
    };
    // 跟对子/三条时点一张牌：直接提起这张 + 同点数里除它以外最小的几张，凑够上家的张数（同点数不够时按普通点选）
    const toggle = card => {
        setMessage("");
        setSelected(current => {
            const next = new Set(current);
            if (next.has(card)) { next.delete(card); return next; }
            const size = myTurn && lead ? lead.combo.size : 0;
            if (size === 2 || size === 3) {
                const same = myCards.filter(other => other !== card && cardRank(other) === cardRank(card)).sort((a, b) => a - b);
                if (same.length >= size - 1) return new Set([card, ...same.slice(0, size - 1)]);
            }
            next.add(card);
            return capSelection(next, [card]);
        });
    };
    // 划牌：划过的牌全都已选中就取消；已经选了别的牌时把划过的牌加进去；什么都没选时自动提出牌型
    const swipe = (cards) => {
        if (cards.every(card => selected.has(card))) {
            setMessage("");
            setSelected(current => new Set([...current].filter(card => !cards.includes(card))));
            return;
        }
        if (selected.size) {
            setMessage("");
            setSelected(current => capSelection(new Set([...current, ...cards]), cards));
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
    // 理好的牌型排在最前：按理牌顺序先提出能出的组，再轮到服务端的提示
    const hintList = myTurn ? arrangedHints({ groups: arrange.groups, hand: myCards, hints: hints || [], lead: lead?.combo || null, requiredCard }) : [];
    const applyHint = () => {
        if (!hintList.length) { setMessage("没有能压过的牌，只能不要"); return; }
        const hint = hintList[hintIndex % hintList.length];
        setMessage("");
        setSelected(new Set(hint.cards));
        setHintIndex(index => index + 1);
    };
    const playSelected = async () => {
        const cards = [...selected];
        if (!cards.length) { setMessage("先点选要出的牌"); return; }
        const checked = resolvePlay(cards, leadCombo, requiredCard);
        if (checked.error) { setMessage(checked.error); return; }
        setMessage("");
        const data = await act("play", { cards }, { action: "play", cards, combo: checked.combo });
        if (data) setSelected(new Set());
    };

    const onArrange = (type) => {
        const next = applyArrange(arrange, type, myCards);
        if (!next) { setMessage(`手里没有可以理出的${ARRANGE_TYPES.find(item => item.key === type)?.label}`); return; }
        setMessage("");
        setArrange(next);
        setHintIndex(0);
    };
    const resetArrange = () => { setArrange({ groups: [], last: null }); setHintIndex(0); };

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

    // 放大系数：手机 1，1280×800 约 1.4，最多 1.8；横屏矮屏高度不够，固定 1；按钮最多放大 1.5 倍
    const ui = compact ? 1 : Math.min(1.8, Math.max(1, Math.min(viewport.w / 390, viewport.h / 560)));
    const buttonUi = Math.min(1.5, ui);
    const { handWidth, playWidth } = cardSizes(viewport, compact, landscape, ui, shortLandscape);
    const clockSize = shortLandscape ? 28 : compact ? 34 : scaled(52, ui);
    const miniWidth = scaled(70, ui);
    const myAvatar = shortLandscape ? 30 : compact ? 32 : scaled(50, ui);
    const sideWidth = shortLandscape ? 148 : compact ? 170 : scaled(190, ui);
    const tableMaxPerRow = landscape ? 9 : 7;
    const finished = status === "finished";
    const leadSeat = table?.hand.lead?.seat_index ?? null;
    const lastRound = summary?.last_round;
    const resultOf = seat => lastRound?.results?.find(item => item.seat_index === seat) || null;
    const lastPlayOf = seat => [...(table?.hand.history || [])].reverse().find(entry => entry.action === "play" && entry.seat_index === seat) || null;
    const showActions = mySeat !== null && game.status === "active" && status === "playing" && !pending && (me?.auto_play || myTurn);
    const pendingView = !pending ? null
        : pending.action === "play" ? <SeatAction entry={{ action: "play", seat_index: mySeat, cards: sortCards(pending.cards), combo: pending.combo || null }} leadSeat={mySeat} cardWidth={playWidth} compact={compact} slim={shortLandscape} maxPerRow={tableMaxPerRow} />
            : <SeatBubble compact={compact} slim={shortLandscape} text="不要" />;
    const shownHand = pending?.action === "play" ? handOrder.filter(card => !pending.cards.includes(card)) : handOrder;
    const panel = (seat, align, maxWidth) => <OpponentPanel player={playerAt(seat)} seat={table?.seats[seat]} score={scoreOf(seat)}
        relation={seatRelation(mySeat, seat) || `${seat + 1} 号`} active={activeSeat === seat} deadline={deadline} now={clockNow} turnSeconds={game.turn_seconds} align={align} maxWidth={maxWidth} showRelation={viewport.w >= 400} dense={compact} slim={shortLandscape} />;
    const mini = seat => <MiniPanel player={playerAt(seat)} seat={table?.seats[seat]} score={scoreOf(seat)} active={activeSeat === seat} deadline={deadline} now={clockNow} turnSeconds={game.turn_seconds} width={miniWidth} short={viewport.h < 760} />;
    const isAutomated = seat => Boolean(playerAt(seat)?.is_bot || playerAt(seat)?.auto_play);
    // 出牌位置：一把结束时摊牌；轮到的座位换成大闹钟（上一手留着会误以为还没出）；否则显示本轮最近的动作
    const played = seat => (finished
        ? <FinishedSeat cards={table.seats[seat].remaining_cards || []} lastPlay={lastPlayOf(seat)} result={resultOf(seat)} won={table.hand.winner_seat === seat} cardWidth={playWidth} compact={compact} slim={shortLandscape} maxPerRow={tableMaxPerRow} />
        : activeSeat === seat && deadline
        ? <TurnClock deadline={deadline} now={clockNow} size={clockSize} thinking={!game.paused} />
        : activeSeat === seat && isAutomated(seat) && !game.paused
        ? <TurnClock now={clockNow} size={clockSize} thinking />
        : <SeatAction entry={trick.get(seat)} leadSeat={leadSeat} cardWidth={playWidth} compact={compact} slim={shortLandscape} maxPerRow={tableMaxPerRow} />);
    const slot = (seat, extra) => <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", minWidth: 0, width: "100%", ...extra }}>{played(seat)}</Box>;
    const counterVisible = showCounter && table && ["playing", "finished"].includes(status);
    const myScore = mySeat !== null ? scoreOf(mySeat) : null;
    const showArrange = mySeat !== null && game.status === "active" && status === "playing" && myCards.length >= 4;
    const arrangeBar = <ArrangeBar available={arrangeAvailable} active={arrange.last?.type || null} canReset={arrange.groups.length > 0}
        onArrange={onArrange} onReset={resetArrange} columns={landscape ? 2 : 6} size={shortLandscape ? "slim" : landscape ? (compact ? "compact" : "lg") : "md"} scale={shortLandscape ? 1 : buttonUi} />;
    // 一把结束时手牌不可再点选，适度收窄高度给中间四家双排摊牌留足空间（避免 664px 矮竖屏上下贴靠）
    const activeHandWidth = finished ? Math.min(handWidth, Math.round(playWidth * 1.45)) : handWidth;
    // 横屏：手牌占固定宽度居中，理牌按钮紧挨在手牌右边
    const handSpan = Math.ceil(activeHandWidth * (1 + 0.25 * Math.max(0, handOrder.length - 1)) + Math.round(activeHandWidth * 0.12) * handBreaks.size + 6);
    // 我的区域固定高度：轮到我（大按钮/闹钟）、没轮到（我出的牌）、托管、提示文字有无都占同样的高度，
    // 否则中间牌桌会随着我的状态忽高忽低。高度取三种内容里最高的，再固定留一行提示。
    const promptH = Math.ceil(scaled(compact ? 12.5 : 14.5, buttonUi) * 1.3);
    const leftColH = Math.max(scaled(52, ui), myAvatar + 8) + Math.ceil(scaled(13, ui) * 1.5) + (!landscape && mySeat !== null ? 26 : 0);
    const stageH = Math.max(Math.round(playWidth * CARD_RATIO) + (compact ? 18 : 30), scaled(compact ? 48 : 54, buttonUi), landscape ? clockSize : 0) + promptH + 5;
    const myAreaH = shortLandscape ? 34 : Math.max(stageH, leftColH);
    const sortButton = mySeat !== null && myCards.length > 1 ? <Button size="small" onClick={() => setSortMode(mode => { const next = mode === "rank" ? "suit" : "rank"; writeBigTwoSortMode(next); return next; })}
        sx={{ minWidth: 0, px: 0.5, py: 0, minHeight: shortLandscape ? 18 : 22, color: "#fde68a", fontSize: shortLandscape ? 11 : scaled(12, ui), fontWeight: 800, whiteSpace: "nowrap" }}>{sortMode === "rank" ? "按花色" : "按点数"}</Button> : null;

    // 手机矮横屏：把记牌器合并进 34px 顶栏，省出一整行空间给牌桌和大牌堆
    const slimHeaderExtra = shortLandscape && counterVisible ? <Box sx={{ flex: 1, minWidth: 0, display: "flex", justifyContent: "center", overflow: "hidden" }}>
        <CardCounter myCards={table.me?.cards || []} history={table.hand.history} scale={0.86} />
    </Box> : null;

    return <UiScale.Provider value={ui}><TableShell snapshot={snapshot} onBack={onBack} compact={compact} slim={shortLandscape} insetSides={insetSides} headerExtra={slimHeaderExtra} onMenu={event => setMenuAnchor(event.currentTarget)} onPause={pause}>

        {/* 顶部：记牌器（整局公共信息）+ 对家。手机矮横屏时记牌器已合并进顶栏，对家与对家出牌放在牌桌上方独立一排 */}
        {!shortLandscape && (landscape ? <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)", alignItems: "center", columnGap: 1, ...sidePad("8px"), py: compact ? 0.3 : 0.6, bgcolor: "rgba(0,0,0,.14)" }}>
            <Box sx={{ minWidth: 0, display: "flex" }}>{counterVisible && <CardCounter myCards={table.me?.cards || []} history={table.hand.history} scale={ui} />}</Box>
            {panel(topSeat, "center")}
            <Box />
        </Box> : <>
            {counterVisible && <Box sx={{ display: "flex", justifyContent: "center", ...sidePad("8px"), py: 0.4, bgcolor: "rgba(0,0,0,.14)" }}>
                <CardCounter myCards={table.me?.cards || []} history={table.hand.history} scale={ui} />
            </Box>}
            <Box sx={{ display: "flex", justifyContent: "center", ...sidePad("8px"), pt: 0.6 }}>{panel(topSeat, "center")}</Box>
        </>)}

        {/* 中间：上家、下家在两侧；手机矮横屏把对家移到右上、对家出牌在中上，与左右两家出牌上下错开 */}
        <Box sx={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column", ...sidePad(shortLandscape ? "4px" : "8px"), pt: shortLandscape ? 0.2 : compact ? 0.3 : 0.6 }}>
            {shortLandscape ? <>
                <Box sx={{ display: "grid", gridTemplateColumns: `minmax(0, ${sideWidth}px) minmax(0, 1fr) minmax(0, ${sideWidth}px)`, alignItems: "center", columnGap: 0.6, flex: "0 0 auto", minHeight: Math.max(54, Math.round(playWidth * CARD_RATIO) + 4), py: 0.2 }}>
                    <Box />
                    {slot(topSeat)}
                    <Box sx={{ display: "flex", justifyContent: "flex-end", minWidth: 0 }}>{panel(topSeat, "right")}</Box>
                </Box>
                <Box sx={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: `minmax(0, ${sideWidth}px) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, ${sideWidth}px)`, columnGap: 0.6, alignItems: "center" }}>
                    {panel(leftSeat, "left")}
                    {slot(leftSeat)}
                    <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", minWidth: 0 }}>{!showActions && !finished ? (pendingView || slot(bottomSeat, { width: "100%" })) : null}</Box>
                    {slot(rightSeat)}
                    <Box sx={{ display: "flex", justifyContent: "flex-end", minWidth: 0 }}>{panel(rightSeat, "right")}</Box>
                </Box>
            </> : landscape ? <Box sx={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: `minmax(0, ${sideWidth}px) minmax(0, 1fr) minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, ${sideWidth}px)`, columnGap: 1.2, alignItems: "center" }}>
                {panel(leftSeat, "left")}
                {slot(leftSeat)}
                {slot(topSeat, { height: "100%", alignItems: compact ? "center" : "flex-start" })}
                {slot(rightSeat)}
                <Box sx={{ display: "flex", justifyContent: "flex-end", minWidth: 0 }}>{panel(rightSeat, "right")}</Box>
            </Box> : <Box sx={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: `${miniWidth}px minmax(0, 1fr) minmax(0, 1fr) ${miniWidth}px`, gridTemplateRows: "minmax(0, 1fr) minmax(0, 1fr)", columnGap: 0.75, rowGap: finished ? 0.8 : 1.5, alignItems: "center" }}>
                {slot(topSeat, { gridColumn: "2 / span 2", gridRow: 1 })}
                {/* 两侧面板跨上下两行竖直居中：一行的高度放不下头像 + 名字 + 张数 + 标签 */}
                <Box sx={{ gridColumn: 1, gridRow: "1 / span 2", alignSelf: "center" }}>{mini(leftSeat)}</Box>
                {slot(leftSeat, { gridColumn: 2, gridRow: 2 })}
                {slot(rightSeat, { gridColumn: 3, gridRow: 2 })}
                <Box sx={{ gridColumn: 4, gridRow: "1 / span 2", alignSelf: "center" }}>{mini(rightSeat)}</Box>
            </Box>}
        </Box>

        {/* 我的区域：手机矮横屏把操作按钮缩成单行 34px 紧贴手牌，头像移到手牌左侧、理牌紧排在手牌右侧 */}
        <Box data-area="mine" sx={{ position: "relative", ...sidePad(shortLandscape ? "4px" : "8px"), pb: shortLandscape ? 0.3 : compact ? 0.4 : 0.8, bgcolor: "rgba(0,0,0,.18)" }}>
                {/* 操作提示（如“没有能压过的牌”）放在按钮正上方，眼睛就在这里 */}
                {message && <Box role="alert" onClick={() => setMessage("")} sx={{
                    position: "absolute", left: "50%", top: 0, transform: "translate(-50%, calc(-100% - 6px))", zIndex: 35,
                    display: "flex", alignItems: "center", gap: 1, maxWidth: "min(calc(100% - 16px), 560px)", width: "max-content",
                    px: shortLandscape ? 1.4 : 2, py: shortLandscape ? 0.5 : 1, borderRadius: "14px", bgcolor: "rgba(30,10,5,.9)", border: "2px solid #fbbf24", boxShadow: "0 6px 18px rgba(0,0,0,.4)",
                    color: "#fff", fontSize: shortLandscape ? 13 : compact ? 15 : 16, fontWeight: 800, lineHeight: 1.35, cursor: "pointer",
                }}>
                    <Box component="span" sx={{ color: "#fbbf24", fontSize: shortLandscape ? 15 : 18 }}>⚠</Box>
                    <Box component="span" sx={{ minWidth: 0 }}>{message}</Box>
                </Box>}
            {shortLandscape ? <>
                <Stack direction="row" alignItems="center" justifyContent="center" spacing={1} sx={{ minWidth: 0, height: myAreaH, pt: 0.25 }}>
                    {showActions ? <>
                        {myTurn && <TurnClock deadline={deadline} now={clockNow} size={clockSize} />}
                        <ActionBar
                            myTurn={myTurn} mustLead={mustLead} busy={busy || Boolean(game.paused)} me={me} compact={compact} slim roomy={viewport.w >= 600} scale={1}
                            selectedCount={selected.size} canPlay={canPlaySelected} hasHints={hintList.length > 0}
                            onPass={() => { setMessage(""); setSelected(new Set()); act("pass", {}, { action: "pass" }); }} onHint={applyHint} onPlay={playSelected} onClear={() => { setMessage(""); setSelected(new Set()); }}
                            onAuto={setAuto}
                        />
                        {prompt && !pending && <Typography noWrap sx={{ color: "#fde68a", fontWeight: 800, fontSize: 11.5, maxWidth: 220 }}>{prompt}</Typography>}
                    </> : finished && table ? <ResultBar snapshot={snapshot} mySeat={mySeat} busy={busy} compact={compact} slim onNextHand={() => run("next_hand")} onEnd={() => setConfirmEnd(true)} />
                        : prompt && !pending ? <Typography noWrap sx={{ maxWidth: "100%", color: myTurn ? "#fde68a" : "rgba(255,255,255,.88)", fontWeight: 900, fontSize: 12.5, textAlign: "center" }}>{prompt}</Typography> : null}
                    {hand?.abandoned && <Typography sx={{ color: "#fecaca", fontSize: 11.5 }}>未打完的这一把已作废</Typography>}
                </Stack>
                <Box sx={{ display: "grid", gridTemplateColumns: "60px minmax(0, 1fr) 114px", alignItems: "end", columnGap: 0.6 }}>
                    <Stack alignItems="center" justifyContent="flex-end" spacing={0.2} sx={{ minWidth: 0, pb: 0.2 }}>
                        {mySeat !== null ? <>
                            <Countdown active={myTurn} deadline={deadline} now={clockNow} total={game.turn_seconds} size={myAvatar + 6}><Avatar player={me} size={myAvatar} /></Countdown>
                            <Typography noWrap sx={{ maxWidth: "100%", color: "rgba(255,255,255,.88)", fontSize: 11.5, fontWeight: 900 }}>{myScore !== null ? `罚 ${myScore}` : `${myCards.length} 张`}</Typography>
                            {sortButton}
                        </> : <>
                            <Countdown active={activeSeat === bottomSeat} deadline={deadline} now={clockNow} total={game.turn_seconds} size={myAvatar + 6}><Avatar player={playerAt(bottomSeat)} size={myAvatar} /></Countdown>
                            <Typography noWrap sx={{ maxWidth: "100%", color: "rgba(255,255,255,.88)", fontSize: 11, fontWeight: 900 }}>{nameOf(bottomSeat)}</Typography>
                        </>}
                    </Stack>
                    <Box sx={{ minWidth: 0 }}>
                        {mySeat !== null
                            ? (finished && !shownHand.length ? null : <HandFan cards={shownHand} breaks={pending ? new Set() : handBreaks} selected={selected} onToggle={toggle} onSwipe={swipe} cardWidth={activeHandWidth} disabled={game.status !== "active" || status !== "playing"} wideStep />)
                            : <Typography sx={{ py: 1.5, textAlign: "center", color: "rgba(255,255,255,.85)", fontSize: 13 }}>观战中：只能看到出过的牌和各家剩余张数。</Typography>}
                    </Box>
                    <Box sx={{ display: "flex", justifyContent: "flex-end", pb: 0.2, visibility: showArrange ? "visible" : "hidden" }} aria-hidden={!showArrange}>{arrangeBar}</Box>
                </Box>
            </> : <>
            <Box sx={{ display: "grid", gridTemplateColumns: landscape ? `${scaled(84, ui)}px minmax(0, 1fr) ${scaled(84, ui)}px` : `${scaled(66, ui)}px minmax(0, 1fr)`, alignItems: "end", columnGap: 0.5, pt: compact ? 0.4 : 0.8 }}>
                <Stack alignItems="center" justifyContent="flex-end" spacing={0.2} sx={{ alignSelf: "end", minWidth: 0, height: finished ? "auto" : myAreaH, minHeight: finished ? 0 : myAreaH }}>
                    {mySeat !== null ? <>
                        {/* 竖屏放不下“闹钟 + 三个大按钮”一排，闹钟换到头像这一列，固定外框高度避免轮转时头像上下跳动 */}
                        <Box sx={{ width: myAvatar + 8, height: myAvatar + 8, display: "grid", placeItems: "center", flex: "0 0 auto" }}>
                            {myTurn && !landscape && deadline ? <TurnClock deadline={deadline} now={clockNow} size={scaled(50, ui)} />
                                : <Countdown active={myTurn} deadline={deadline} now={clockNow} total={game.turn_seconds} size={myAvatar + 8}><Avatar player={me} size={myAvatar} /></Countdown>}
                        </Box>
                        <Typography noWrap sx={{ maxWidth: "100%", color: "rgba(255,255,255,.88)", fontSize: scaled(13, ui), fontWeight: 900 }}>{myScore !== null ? `罚 ${myScore}` : `${myCards.length} 张`}</Typography>
                        {!landscape && !finished && sortButton}
                    </> : <>
                        {/* 观战：底下这一座同样显示头像和张数 */}
                        <Countdown active={activeSeat === bottomSeat} deadline={deadline} now={clockNow} total={game.turn_seconds} size={myAvatar + 8}><Avatar player={playerAt(bottomSeat)} size={myAvatar} /></Countdown>
                        <Typography noWrap sx={{ maxWidth: "100%", color: "rgba(255,255,255,.88)", fontSize: scaled(13, ui), fontWeight: 900 }}>{nameOf(bottomSeat)}</Typography>
                        <Typography noWrap sx={{ color: "rgba(255,255,255,.88)", fontSize: scaled(13, ui), fontWeight: 900 }}>{table?.seats[bottomSeat]?.card_count ?? 0} 张</Typography>
                    </>}
                </Stack>
                <Stack alignItems="center" justifyContent="flex-end" spacing={0.6} sx={{ minWidth: 0, height: finished ? "auto" : myAreaH, py: finished ? 0.5 : 0 }}>
                    {showActions ? <Stack direction="row" alignItems="center" spacing={1.5}>
                        {myTurn && landscape && <TurnClock deadline={deadline} now={clockNow} size={clockSize} />}
                        <ActionBar
                            myTurn={myTurn} mustLead={mustLead} busy={busy || Boolean(game.paused)} me={me} compact={compact} roomy={viewport.w >= 600} scale={buttonUi}
                            selectedCount={selected.size} canPlay={canPlaySelected} hasHints={hintList.length > 0}
                            onPass={() => { setMessage(""); setSelected(new Set()); act("pass", {}, { action: "pass" }); }} onHint={applyHint} onPlay={playSelected} onClear={() => { setMessage(""); setSelected(new Set()); }}
                            onAuto={setAuto}
                        />
                    </Stack> : pendingView || (finished && table ? <ResultBar snapshot={snapshot} mySeat={mySeat} busy={busy} compact={compact} onNextHand={() => run("next_hand")} onEnd={() => setConfirmEnd(true)} />
                        : slot(bottomSeat, { width: "100%" }))}
                    {prompt && !pending && <Typography noWrap sx={{ maxWidth: "100%", color: myTurn ? "#fde68a" : "rgba(255,255,255,.88)", fontWeight: 900, fontSize: scaled(compact ? 12.5 : 14.5, buttonUi), textAlign: "center", lineHeight: 1.3, flexShrink: 0 }}>{prompt}</Typography>}
                    {hand?.abandoned && <Typography sx={{ color: "#fecaca", fontSize: 12 }}>未打完的这一把已作废</Typography>}
                </Stack>
                {landscape && <Box sx={{ display: "flex", justifyContent: "center", alignSelf: "end" }}>{sortButton}</Box>}
            </Box>
            {/* 理牌按钮在打牌中手牌少于 4 张时隐藏但保留位置；一把结束时收起，避免把中间摊牌区挤扁 */}
            {mySeat !== null && !landscape && !finished && <Box sx={{ pt: 0.6, visibility: showArrange ? "visible" : "hidden" }} aria-hidden={!showArrange}>{arrangeBar}</Box>}
            {mySeat !== null && landscape
                ? (finished && !shownHand.length ? null : <Box sx={{ display: "grid", gridTemplateColumns: `minmax(0, 1fr) ${handSpan}px minmax(0, 1fr)`, alignItems: "end", columnGap: 2 }}>
                    <Box />
                    <HandFan cards={shownHand} breaks={pending ? new Set() : handBreaks} selected={selected} onToggle={toggle} onSwipe={swipe} cardWidth={activeHandWidth} disabled={game.status !== "active" || status !== "playing"} />
                    <Box sx={{ display: "flex", justifyContent: "flex-start", pb: 0.5, visibility: showArrange ? "visible" : "hidden" }} aria-hidden={!showArrange}>{arrangeBar}</Box>
                </Box>)
                : mySeat !== null
                ? (finished && !shownHand.length ? null : <HandFan cards={shownHand} breaks={pending ? new Set() : handBreaks} selected={selected} onToggle={toggle} onSwipe={swipe} cardWidth={activeHandWidth} disabled={game.status !== "active" || status !== "playing"} />)
                : <Typography sx={{ py: 2, textAlign: "center", color: "rgba(255,255,255,.85)" }}>观战中：只能看到出过的牌和各家剩余张数，看不到任何人的手牌。</Typography>}
            </>}
        </Box>

        <HistoryDrawer open={logOpen} onClose={() => setLogOpen(false)} history={table?.hand.history} nameOf={nameOf} />
        {menu}
        {dialogs}
        {game.status === "active" && game.paused && <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, top: `calc(env(safe-area-inset-top) + ${shortLandscape ? 34 : compact ? 40 : 50}px)`, zIndex: 24, bgcolor: "rgba(40,12,6,.7)", display: "grid", placeItems: "center", p: 2 }}>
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
    </TableShell></UiScale.Provider>;
}

function ActionBar({ myTurn, mustLead, busy, me, compact, slim = false, roomy, selectedCount, canPlay, hasHints, onPass, onHint, onPlay, onClear, onAuto, scale = 1 }) {
    // 大按钮：竖屏 54px 高、横屏矮屏 48px、手机极矮横屏 30px，圆角胶囊；窄屏 390px 三个按钮也要一排放下，“重选”只在宽屏显示
    const buttonSx = slim ? {
        minWidth: 66, height: 30, px: 1.5, fontSize: 14.5, fontWeight: 900, letterSpacing: 0.5,
        borderRadius: "999px", whiteSpace: "nowrap", boxShadow: "0 2px 6px rgba(0,0,0,.28)",
        "&.Mui-disabled": { color: "rgba(255,255,255,.55)", bgcolor: "rgba(71,85,105,.6)" },
    } : {
        minWidth: scaled(roomy ? 112 : 84, scale), height: scaled(compact ? 48 : 54, scale), px: roomy ? 2.4 : 1.2, fontSize: scaled(compact ? 20 : 21, scale), fontWeight: 900, letterSpacing: 1,
        borderRadius: "999px", whiteSpace: "nowrap", boxShadow: "0 3px 8px rgba(0,0,0,.28)",
        "&.Mui-disabled": { color: "rgba(255,255,255,.55)", bgcolor: "rgba(71,85,105,.6)" },
    };
    const grey = { ...buttonSx, bgcolor: "#475569", color: "#fff", "&:hover": { bgcolor: "#334155" } };
    const playBlocked = selectedCount > 0 && !canPlay;
    const mutedPlay = {
        ...buttonSx,
        color: "rgba(255,255,255,.58)",
        bgcolor: "rgba(71,85,105,.62)",
        boxShadow: "none",
        "&:hover": { bgcolor: "rgba(71,85,105,.74)", boxShadow: "none" },
    };
    const gap = slim ? 0.9 : roomy ? 1.6 : 0.8;
    if (me?.auto_play) {
        return <Stack data-guide="actions" direction="row" spacing={gap} alignItems="center">
            <Chip label="托管中" sx={{ height: slim ? 24 : scaled(32, scale), fontSize: slim ? 12 : scaled(14, scale), bgcolor: "#fde68a", color: "#713f12", fontWeight: 900 }} />
            <Button variant="contained" color="warning" onClick={() => onAuto(false)} disabled={busy} sx={buttonSx}>取消托管</Button>
        </Stack>;
    }
    if (!myTurn) return null;
    return <Stack data-guide="actions" direction="row" spacing={gap}>
        <Button variant="contained" onClick={onPass} disabled={busy || mustLead} sx={grey}>不要</Button>
        {roomy && selectedCount > 0 && <Button variant="contained" onClick={onClear} disabled={busy} sx={grey}>重选</Button>}
        <Button variant="contained" onClick={onHint} disabled={busy} sx={{ ...buttonSx, bgcolor: hasHints ? "#0ea5e9" : "#64748b", color: "#fff", "&:hover": { bgcolor: "#0284c7" } }}>提示</Button>
        <Button
            variant="contained"
            color={playBlocked ? "inherit" : "warning"}
            onClick={onPlay}
            disabled={busy || selectedCount === 0}
            data-play-valid={selectedCount > 0 ? String(Boolean(canPlay)) : undefined}
            sx={playBlocked ? mutedPlay : buttonSx}
        >出牌</Button>
    </Stack>;
}

function TableShell({ snapshot, onBack, onMenu, onPause, compact, slim = false, insetSides = true, headerExtra = null, children }) {
    const ui = useContext(UiScale);
    const { game, hand } = snapshot;
    const subtitle = ["锄大D · 4 人", hand ? `第 ${hand.number} 把` : null, `每步 ${game.turn_seconds} 秒`].filter(Boolean).join(" · ");
    const shortSubtitle = hand ? `第${hand.number}把` : "锄大D";
    return <Box sx={{
        ...fullViewportHeight(),
        position: "relative",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: "radial-gradient(ellipse at 50% 40%, #b8432c 0%, #7f2a1b 58%, #561a10 100%)",
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: slim ? "min(env(safe-area-inset-bottom), 4px)" : "env(safe-area-inset-bottom)",
    }}>
        <Stack direction="row" alignItems="center" spacing={slim ? 0.4 : 0.5} sx={{
            pl: insetSides ? "max(4px, env(safe-area-inset-left))" : "4px",
            pr: insetSides ? "max(4px, env(safe-area-inset-right))" : "4px",
            minHeight: slim ? 34 : compact ? 40 : 50,
            py: slim ? 0.15 : 0,
            bgcolor: "rgba(0,0,0,.22)",
        }}>
            {onBack && <IconButton size={slim ? "small" : "medium"} aria-label="返回" onClick={onBack} sx={{ color: "#fff" }}><ArrowBackIcon fontSize={slim ? "small" : "medium"} /></IconButton>}
            {headerExtra ? <>
                <Typography noWrap sx={{ color: "rgba(255,255,255,.88)", fontWeight: 800, fontSize: 11.5, flex: "0 0 auto" }}>{shortSubtitle}</Typography>
                {headerExtra}
            </> : <>
                <Box sx={{ flex: 1, minWidth: 0, pl: onBack ? 0 : 1 }}>
                    <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: compact ? 14 : scaled(15.5, Math.min(ui, 1.4)) }}>{game.name}</Typography>
                    {!compact && <Typography noWrap sx={{ color: "rgba(255,255,255,.7)", fontSize: scaled(11.5, Math.min(ui, 1.4)) }}>{subtitle}</Typography>}
                </Box>
                {compact && <Typography noWrap sx={{ color: "rgba(255,255,255,.75)", fontSize: 12, mr: 0.5 }}>{subtitle}</Typography>}
            </>}
            {onPause && <IconButton size={slim ? "small" : "medium"} aria-label="暂停" onClick={onPause} sx={{ color: "#fff" }}><PauseIcon fontSize={slim ? "small" : "medium"} /></IconButton>}
            <IconButton size={slim ? "small" : "medium"} aria-label="牌桌菜单" onClick={onMenu} sx={{ color: "#fff" }}><MoreVertIcon fontSize={slim ? "small" : "medium"} /></IconButton>
        </Stack>
        {children}
    </Box>;
}

function TableMenu({ anchor, onClose, snapshot, inviteUrl, onLog, onExplain, onRules, onSettings, onEnd, summaryPath, onNavigate, onAuto, autoOn, counterOn, onToggleCounter, onPause }) {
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
        {onSettings && <MenuItem onClick={close(onSettings)}><ListItemIcon><SettingsOutlinedIcon fontSize="small" /></ListItemIcon>牌桌设置（{snapshot.game.turn_seconds} 秒）</MenuItem>}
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
