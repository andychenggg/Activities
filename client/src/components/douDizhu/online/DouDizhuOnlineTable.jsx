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
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import GridViewIcon from "@mui/icons-material/GridView";
import FlagOutlinedIcon from "@mui/icons-material/FlagOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import landlordImage from "../../../../../asset/dou-dizhu-online-landlord.webp";
import farmerImage from "../../../../../asset/dou-dizhu-online-farmer.webp";
import { fullViewportHeight } from "../../../utils/viewport";
import {
    BOT_LEVEL_LABELS, CARD_RATIO, COUNTER_LABELS, COUNTER_RANKS, SPRING_LABELS, VARIANT_LABELS, areCardImagesReady, cardRank, outstandingCounts, preferCards, preloadCardImages, rankLabel, seatRelation, smartPick, sortCards,
} from "../../../utils/douDizhuCards";
import { resolvePlay } from "../../../utils/douDizhuCombos";
import PlayingCard, { CardBack, CardRow } from "./PlayingCard";
import OnlineLobby from "./OnlineLobby";
import { BotExplainDialog, ChoiceDialog, HistoryDrawer, SettingsDialog } from "./OnlineDialogs";

const COUNTER_STORAGE_KEY = "scorehub:dou-dizhu-counter";
// 牌桌界面放大系数（手机 1，大屏最多 1.8），由 DouDizhuOnlineTable 按视口提供；按钮等控件最多放大 1.5 倍
const UiScale = createContext(1);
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

// figure：定了地主后显示全身形象（无圆框），轮到他时形象外发光；其余情况是圆形头像。
function Avatar({ player, role, size = 38, figure = false, active = false }) {
    const image = role === "landlord" ? landlordImage : role === "farmer" ? farmerImage : null;
    if (image && figure) return <Box component="img" src={image} alt={role === "landlord" ? "地主" : "农民"} draggable={false} sx={{
        display: "block", height: size, width: "auto", maxWidth: Math.round(size * 0.85), objectFit: "contain", flex: "0 0 auto",
        filter: active ? "drop-shadow(0 0 5px #fde047) drop-shadow(0 0 3px #fde047)" : "drop-shadow(0 3px 5px rgba(0,0,0,.35))",
        transition: "filter .2s ease",
    }} />;
    if (image) return <Box component="img" src={image} alt={role === "landlord" ? "地主" : "农民"} sx={{ width: size, height: size, objectFit: "contain", borderRadius: "50%", bgcolor: "rgba(255,255,255,.92)" }} />;
    return <Box sx={{ width: size, height: size, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: player?.is_bot ? "#ccfbf1" : "#f8fafc", color: "#0f766e", fontWeight: 900, fontSize: Math.round(size * 0.42) }}>
        {player?.is_bot ? <SmartToyOutlinedIcon sx={{ fontSize: Math.round(size * 0.55) }} /> : Array.from(player?.name || "?")[0]}
    </Box>;
}

function SeatBubble({ text, tone = "neutral", compact, slim = false }) {
    const ui = useContext(UiScale);
    if (!text) return null;
    const colors = { neutral: ["rgba(255,255,255,.92)", "#0f3d3a"], warn: ["#fde68a", "#713f12"], muted: ["rgba(15,23,42,.55)", "#f1f5f9"] }[tone];
    return <Box sx={{ px: slim ? 1.4 : compact ? 2 : 2.6, py: slim ? 0.35 : compact ? 0.5 : 0.8, borderRadius: "999px", bgcolor: colors[0], color: colors[1], fontSize: slim ? 15 : Math.round((compact ? 20 : 24) * ui), fontWeight: 900, lineHeight: 1.2, letterSpacing: slim ? 1 : 2, whiteSpace: "nowrap", border: "2px solid rgba(255,255,255,.35)", boxShadow: "0 3px 10px rgba(0,0,0,.25)" }}>{text}</Box>;
}

// 轮到谁就在谁出牌的位置放一个大闹钟，最后 5 秒变橙色并跳动。
// thinking：别人正在想（真人或电脑）时外圈转圈；电脑和托管座位没有倒计时，只转圈并写“思考中”。
function TurnClock({ deadline, now, size = 52, thinking = false }) {
    if (!deadline && !thinking) return null;
    const remaining = deadline ? Math.max(0, deadline - now) : null;
    const urgent = remaining !== null && remaining < 5000;
    const ring = Math.round(size * 1.3);
    return <Stack alignItems="center" spacing={0.4}>
        <Box sx={{ position: "relative", width: ring, height: ring, display: "grid", placeItems: "center" }}>
            {thinking && <Box sx={{ position: "absolute", inset: 0, borderRadius: "50%", border: "4px solid rgba(253,230,138,.22)" }} />}
            {thinking && <CircularProgress size={ring} thickness={4} sx={{ position: "absolute", inset: 0, color: urgent ? "#fb923c" : "#fde68a" }} />}
            {deadline ? <Box aria-label="剩余秒数" sx={{
                width: size, height: size, flex: "0 0 auto", borderRadius: "50%", display: "grid", placeItems: "center",
                bgcolor: urgent ? "#f97316" : "#fde68a", color: urgent ? "#fff" : "#713f12", border: "3px solid #fff",
                fontSize: Math.round(size * 0.46), fontWeight: 900, fontVariantNumeric: "tabular-nums", boxShadow: "0 4px 12px rgba(0,0,0,.35)",
                animation: urgent ? "ddzClockPulse .8s ease-in-out infinite" : "none",
                "@keyframes ddzClockPulse": { "0%, 100%": { transform: "scale(1)" }, "50%": { transform: "scale(1.12)" } },
            }}>{Math.ceil(remaining / 1000)}</Box> : <Box aria-label="思考中" sx={{
                width: size, height: size, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: "#fde68a", color: "#713f12",
                border: "3px solid #fff", boxShadow: "0 4px 12px rgba(0,0,0,.35)", fontSize: Math.round(size * 0.5), fontWeight: 900, lineHeight: 1, letterSpacing: "-1px",
            }}>···</Box>}
        </Box>
        {thinking && <Typography sx={{ color: "#fde68a", fontSize: Math.max(12, Math.round(size * 0.26)), fontWeight: 800, lineHeight: 1 }}>思考中</Typography>}
    </Stack>;
}

// ui：按屏幕大小放大的系数（手机 1，大屏最多 1.8）；定了地主后头像换成全身形象
function OpponentPanel({ player, seat, role, score, relation, active, deadline, now, turnSeconds, align, maxWidth = "48%", ui = 1, compact, slim = false }) {
    const px = value => Math.round(value * ui);
    const low = (seat?.card_count ?? 99) <= 2;
    if (slim) {
        const chip = { height: 18, fontSize: 10.5, fontWeight: 800, "& .MuiChip-label": { px: 0.6 } };
        return <Stack direction={align === "right" ? "row-reverse" : "row"} spacing={0.5} alignItems="center" sx={{ minWidth: 0, maxWidth }}>
            {role ? <Avatar player={player} role={role} figure active={active} size={46} />
                : <Countdown active={active} deadline={deadline} now={now} total={turnSeconds} size={38}><Avatar player={player} role={role} size={32} /></Countdown>}
            <Box sx={{ minWidth: 0, textAlign: align === "right" ? "right" : "left" }}>
                <Stack direction={align === "right" ? "row-reverse" : "row"} spacing={0.4} alignItems="center">
                    <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: 13, lineHeight: 1.2 }}>{player?.name || "空位"}</Typography>
                    <Box sx={{ px: 0.6, borderRadius: "5px", bgcolor: low ? "#f97316" : "rgba(0,0,0,.35)", color: "#fff", fontSize: 12.5, fontWeight: 900, lineHeight: 1.35, whiteSpace: "nowrap" }}>{seat?.card_count ?? 0}张</Box>
                </Stack>
                <Stack direction={align === "right" ? "row-reverse" : "row"} spacing={0.35} alignItems="center" sx={{ mt: 0.3 }} flexWrap="nowrap">
                    {relation && <Typography sx={{ color: "rgba(255,255,255,.78)", fontSize: 10.5, whiteSpace: "nowrap" }}>{relation}</Typography>}
                    {score !== null && <Chip size="small" label={`${signed(score)}分`} sx={{ ...chip, bgcolor: "rgba(255,255,255,.18)", color: "#fff" }} />}
                    {player?.auto_play && <Chip size="small" label="托管" sx={{ ...chip, bgcolor: "#fde68a", color: "#713f12" }} />}
                    {!player?.auto_play && player?.is_bot && <Chip size="small" label={BOT_LEVEL_LABELS[player.bot_level]} sx={{ ...chip, bgcolor: "rgba(204,251,241,.9)", color: "#0f766e" }} />}
                    {player && !player.is_bot && !player.online && <Chip size="small" label="离线" sx={{ ...chip, bgcolor: "rgba(0,0,0,.35)", color: "#e2e8f0" }} />}
                </Stack>
            </Box>
        </Stack>;
    }
    const chip = { height: px(22), fontSize: px(12), fontWeight: 800, "& .MuiChip-label": { px: px(8) / 8 } };
    return <Stack direction={align === "right" ? "row-reverse" : "row"} spacing={0.9 * ui} alignItems="center" sx={{ minWidth: 0, maxWidth }}>
        {role ? <Avatar player={player} role={role} figure active={active} size={compact ? 56 : px(72)} />
            : <Countdown active={active} deadline={deadline} now={now} total={turnSeconds} size={px(52)}><Avatar player={player} role={role} size={px(46)} /></Countdown>}
        <Box sx={{ minWidth: 0, textAlign: align === "right" ? "right" : "left" }}>
            <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: px(16), lineHeight: 1.3 }}>{player?.name || "空位"}</Typography>
            <Stack direction={align === "right" ? "row-reverse" : "row"} spacing={0.6 * ui} alignItems="center" sx={{ mt: 0.3 * ui }}>
                <Box sx={{ px: 0.9 * ui, borderRadius: px(6) + "px", bgcolor: low ? "#f97316" : "rgba(0,0,0,.32)", color: "#fff", fontSize: px(16), fontWeight: 900, lineHeight: 1.45, whiteSpace: "nowrap" }}>{seat?.card_count ?? 0} 张</Box>
                <Typography sx={{ color: "rgba(255,255,255,.82)", fontSize: px(13), whiteSpace: "nowrap" }}>{relation}</Typography>
            </Stack>
            <Stack direction={align === "right" ? "row-reverse" : "row"} spacing={0.4 * ui} sx={{ mt: 0.4 * ui, justifyContent: align === "right" ? "flex-start" : "flex-start" }} useFlexGap flexWrap="wrap">
                {player?.is_bot && <Chip size="small" label={`电脑·${BOT_LEVEL_LABELS[player.bot_level]}`} sx={{ ...chip, bgcolor: "rgba(204,251,241,.9)", color: "#0f766e" }} />}
                {player?.auto_play && <Chip size="small" label="托管" sx={{ ...chip, bgcolor: "#fde68a", color: "#713f12" }} />}
                {player && !player.is_bot && !player.online && <Chip size="small" label="离线" sx={{ ...chip, bgcolor: "rgba(0,0,0,.35)", color: "#e2e8f0" }} />}
                {score !== null && <Chip size="small" label={`${signed(score)} 分`} sx={{ ...chip, bgcolor: "rgba(255,255,255,.18)", color: "#fff" }} />}
            </Stack>
        </Box>
    </Stack>;
}

// 出过的牌：固定牌宽，超出列宽自动折成多行叠放；compact（横屏矮屏）不显示牌型文字省高度。
function SeatAction({ entry, seat, status, wildRank, compact, slim = false, cardWidth = 48, maxPerRow = 9 }) {
    if (status === "bidding" && seat?.bid !== null && seat?.bid !== undefined) return <SeatBubble compact={compact} slim={slim} text={seat.bid ? `叫 ${seat.bid} 分` : "不叫"} tone={seat.bid ? "warn" : "muted"} />;
    if (status === "doubling" && seat?.can_double === false) return null;
    if (status === "doubling" && seat?.doubled !== null && seat?.doubled !== undefined) return <SeatBubble compact={compact} slim={slim} text={seat.doubled ? "加倍" : "不加倍"} tone={seat.doubled ? "warn" : "muted"} />;
    if (!entry) return null;
    if (entry.action === "pass") return <SeatBubble compact={compact} slim={slim} text="不出" tone="muted" />;
    if (entry.action === "play") return <Stack alignItems="center" spacing={0.3} sx={{ width: "100%", minWidth: 0, overflow: "hidden", px: 0.25, boxSizing: "border-box" }}>
        <CardRow cards={entry.cards} wildRank={wildRank} size={cardWidth} overlap={0.74} fit maxPerRow={maxPerRow} sx={{ width: "100%" }} />
        {!compact && <Typography sx={{ maxWidth: "100%", textAlign: "center", color: "rgba(255,255,255,.85)", fontSize: 12, fontWeight: 700 }}>{entry.combo?.label}</Typography>}
    </Stack>;
    return null;
}

// 一把结束：在各家出牌位置按统一牌宽摊开剩下的牌（超出单行上限自动换行），得分与牌型按词组可折行，杜绝跨列文字重叠
function FinishedSeat({ cards, lastPlay, change, wildRank, cardWidth, compact, maxPerRow = 10 }) {
    const ui = useContext(UiScale);
    const shown = cards.length ? sortCards(cards) : lastPlay?.cards || [];
    const primaryText = cards.length ? `剩 ${cards.length} 张` : "出完了";
    const comboText = !cards.length && lastPlay?.combo?.label ? `· ${lastPlay.combo.label}` : "";
    return <Stack alignItems="center" spacing={0.35} sx={{ width: "100%", minWidth: 0, overflow: "hidden", px: 0.25, boxSizing: "border-box" }}>
        {shown.length > 0 && <CardRow cards={shown} wildRank={wildRank} size={cardWidth} overlap={0.74} fit maxPerRow={maxPerRow} sx={{ width: "100%" }} />}
        <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "baseline", columnGap: 0.6, rowGap: 0.1, maxWidth: "100%", textAlign: "center", color: cards.length ? "rgba(255,255,255,.85)" : "#fde68a", fontSize: Math.round((compact ? 12 : 13) * ui), fontWeight: 800 }}>
            {change !== null && change !== undefined && <Box component="span" sx={{ fontSize: Math.round((compact ? 18 : 22) * ui), fontWeight: 900, lineHeight: 1.15, color: change >= 0 ? "#fde047" : "#fca5a5", textShadow: "0 2px 6px rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>{signed(change)}</Box>}
            <Box component="span" sx={{ whiteSpace: "nowrap" }}>{primaryText}</Box>
            {comboText && <Box component="span" sx={{ whiteSpace: "nowrap" }}>{comboText}</Box>}
        </Box>
    </Stack>;
}

function ResultBar({ snapshot, mySeat, onNextHand, onEnd, busy, compact, dense = false, slim = false }) {
    const { table, summary, players, game, viewer } = snapshot;
    const round = summary?.last_round;
    const winnerCamp = table.hand.winner_camp;
    const me = players.find(player => player.seat_index === mySeat);
    const iWon = mySeat !== null && ((winnerCamp === "landlord") === (table.hand.landlord_seat === mySeat));
    const myChange = me ? round?.results?.find(item => item.name === me.name)?.score_change : null;
    const canManage = Boolean(viewer?.can_manage);
    const spring = SPRING_LABELS[table.hand.spring_type];
    // 地主投降：结果后面写明，农民手里算进倍数的炸弹也写出来
    const surrender = table.hand.surrender;
    const heldBombs = surrender ? surrender.held_bomb_units.reduce((total, value) => total + value, 0) : 0;
    const outcome = `${winnerCamp === "landlord" ? "地主赢了" : "农民赢了"}${surrender ? " · 地主投降" : ""}${spring ? ` · ${spring}` : ""}`;
    const ui = Math.min(1.5, useContext(UiScale));
    const big = Math.round((compact ? 20 : 24) * ui);
    // slim：手机矮横屏单行展示输赢 + 房主操作（下一把 / 结束牌局）或等待房主提示
    if (dense && slim) {
        return <Stack direction="row" alignItems="center" justifyContent="center" spacing={1} sx={{ width: "100%", minWidth: 0 }}>
            <Typography noWrap sx={{ color: "#fff", fontSize: 14, fontWeight: 900, textShadow: "0 2px 6px rgba(0,0,0,.4)" }}>{outcome}</Typography>
            {myChange !== null && myChange !== undefined && <Typography noWrap sx={{ color: iWon ? "#fde047" : "#fca5a5", fontSize: 14, fontWeight: 900, textShadow: "0 2px 6px rgba(0,0,0,.4)" }}>{iWon ? "你赢了" : "你输了"} {signed(myChange)}</Typography>}
            {game.status === "active" && (canManage ? <>
                <Button variant="contained" color="warning" disabled={busy || game.paused} onClick={onNextHand}
                    sx={{ minWidth: 74, height: 30, px: 1.4, fontSize: 13.5, fontWeight: 900, borderRadius: "999px", whiteSpace: "nowrap", boxShadow: "0 2px 6px rgba(0,0,0,.28)" }}>下一把</Button>
                <Button variant="outlined" disabled={busy} onClick={onEnd}
                    sx={{ minWidth: 74, height: 30, px: 1.2, fontSize: 13, fontWeight: 800, borderRadius: "999px", whiteSpace: "nowrap", color: "#fecaca", borderColor: "rgba(254,202,202,.6)", "&:hover": { borderColor: "#fecaca", bgcolor: "rgba(254,202,202,.1)" } }}>结束牌局</Button>
            </> : <Typography noWrap sx={{ color: "rgba(255,255,255,.85)", fontSize: 12, fontWeight: 700 }}>等待房主开始下一把</Typography>)}
        </Stack>;
    }
    // dense：放在我的操作区（和一排按钮一样高）：一行输赢 + 一行房主“下一把 / 结束牌局”或等待提示
    if (dense) {
        const line = Math.round(18 * ui);
        return <Stack alignItems="center" justifyContent="center" spacing={0.5} sx={{ width: "100%" }}>
            <Stack direction="row" alignItems="center" justifyContent="center" columnGap={1} sx={{ maxWidth: "100%", whiteSpace: "nowrap", overflow: "hidden" }}>
                <Typography sx={{ color: "#fff", fontSize: line, fontWeight: 900, lineHeight: 1.3, textShadow: "0 2px 6px rgba(0,0,0,.4)" }}>{outcome}</Typography>
                {myChange !== null && myChange !== undefined && <Typography sx={{ color: iWon ? "#fde047" : "#fca5a5", fontSize: line, fontWeight: 900, lineHeight: 1.3, textShadow: "0 2px 6px rgba(0,0,0,.4)" }}>{iWon ? "你赢了" : "你输了"} {signed(myChange)}</Typography>}
            </Stack>
            {game.status === "active" && <Stack direction="row" alignItems="center" spacing={1.2} sx={{ height: 46 }}>
                {canManage ? <>
                    <Button variant="contained" color="warning" disabled={busy || game.paused} onClick={onNextHand}
                        sx={{ minWidth: 108, height: 42, fontSize: 18, fontWeight: 900, letterSpacing: 1, borderRadius: "999px", boxShadow: "0 3px 8px rgba(0,0,0,.28)" }}>下一把</Button>
                    <Button variant="outlined" disabled={busy} onClick={onEnd}
                        sx={{ minWidth: 96, height: 42, fontSize: 15, fontWeight: 800, borderRadius: "999px", color: "#fecaca", borderColor: "rgba(254,202,202,.6)", "&:hover": { borderColor: "#fecaca", bgcolor: "rgba(254,202,202,.1)" } }}>结束牌局</Button>
                </> : <Typography sx={{ color: "rgba(255,255,255,.85)", fontSize: 14, fontWeight: 700 }}>等待房主开始下一把</Typography>}
            </Stack>}
        </Stack>;
    }
    return <Stack direction={compact ? "row" : "column"} alignItems="center" justifyContent="center" spacing={compact ? 2 : 0.7} sx={{ width: "100%" }}>
        <Stack direction="row" alignItems="center" justifyContent="center" columnGap={1} useFlexGap flexWrap="wrap">
            <Box component="img" src={winnerCamp === "landlord" ? landlordImage : farmerImage} alt="" sx={{ width: big + 12, height: big + 12 }} />
            <Typography sx={{ color: "#fff", fontSize: big, fontWeight: 900, textShadow: "0 2px 6px rgba(0,0,0,.4)" }}>{outcome}</Typography>
            {myChange !== null && myChange !== undefined && <Typography sx={{ color: iWon ? "#fde047" : "#fca5a5", fontSize: big, fontWeight: 900, textShadow: "0 2px 6px rgba(0,0,0,.4)" }}>{iWon ? "你赢了" : "你输了"} {signed(myChange)}</Typography>}
        </Stack>
        {round && !compact && <Typography sx={{ color: "rgba(255,255,255,.8)", fontSize: 13 }}>底分 {round.base_score}（叫 {table.hand.bid_value} 分）· 炸弹 {round.bomb_total} 次{heldBombs ? `（含农民手里没出的 ${heldBombs} 次）` : ""} · 单价 {round.unit_score}</Typography>}
        {game.status === "active" && <Stack direction="row" alignItems="center" spacing={1.2}>
            {canManage ? <>
                <Button variant="contained" color="warning" disabled={busy || game.paused} onClick={onNextHand}
                    sx={{ minWidth: 112, height: compact ? 44 : 48, fontSize: compact ? 18 : 20, fontWeight: 900, letterSpacing: 1, borderRadius: "999px", boxShadow: "0 3px 8px rgba(0,0,0,.28)" }}>下一把</Button>
                <Button variant="outlined" disabled={busy} onClick={onEnd}
                    sx={{ minWidth: 96, height: compact ? 44 : 48, fontSize: 15, fontWeight: 800, borderRadius: "999px", color: "#fecaca", borderColor: "rgba(254,202,202,.6)", "&:hover": { borderColor: "#fecaca", bgcolor: "rgba(254,202,202,.1)" } }}>结束牌局</Button>
            </> : <Typography sx={{ color: "rgba(255,255,255,.85)", fontSize: compact ? 13 : 14, fontWeight: 700 }}>等待房主开始下一把</Typography>}
        </Stack>}
    </Stack>;
}

// 手牌：点一张选/取消；按住横向滑过一串牌，松手后自动提出其中的顺子、连对、三带、对子等。
function HandFan({ cards, selected, onToggle, onSwipe, wildRank, cardWidth, disabled, marked, maxStepRatio = 0.25 }) {
    const ref = useRef(null);
    const drag = useRef(null);
    const [preview, setPreview] = useState(() => new Set());
    const [width, setWidth] = useState(360);
    // 当上地主时三张底牌插进手牌的动画：原来的牌都还在、多出来的正好是底牌，就让它们从上方落下插进去（出牌失败退回的牌不算）
    const cardsKey = cards.join(",");
    const [prevKey, setPrevKey] = useState(cardsKey);
    const [arriving, setArriving] = useState(() => new Set());
    if (prevKey !== cardsKey) {
        const before = prevKey ? prevKey.split(",").map(Number) : [];
        const added = cards.filter(card => !before.includes(card));
        setPrevKey(cardsKey);
        if (before.length && added.length && added.every(card => marked?.has(card)) && before.every(card => cards.includes(card))) setArriving(new Set(added));
    }
    useEffect(() => {
        if (!arriving.size) return undefined;
        const timer = setTimeout(() => setArriving(new Set()), 1600);
        return () => clearTimeout(timer);
    }, [arriving]);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return undefined;
        const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    // 牌挨紧：每张完整露出左上角大号点数和花色；手机端适当放宽步进上限，牌少时自动撑满可用宽度，方便手指点选
    const step = cards.length > 1 ? Math.min(cardWidth * maxStepRatio, (width - cardWidth - 2) / (cards.length - 1)) : 0;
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
        data-guide="hand"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => finish(false)}
        onPointerCancel={() => finish(true)}
        sx={{ width: "100%", display: "flex", justifyContent: "center", pt: `${Math.round(cardWidth * CARD_RATIO * 0.18) + 2}px`, touchAction: "none", userSelect: "none", WebkitUserSelect: "none" }}
    >
        {cards.map((card, index) => <PlayingCard
            key={card}
            card={card}
            data-card={card}
            size={cardWidth}
            selected={selected.has(card)}
            preview={preview.has(card)}
            marked={marked?.has(card)}
            onClick={disabled ? undefined : (event) => { if (event.detail === 0) onToggle(card); }}
            wild={wildRank !== null && wildRank !== undefined && cardRank(card) === wildRank}
            sx={{
                ml: index === 0 ? 0 : `${step - cardWidth}px`, zIndex: index, cursor: disabled ? "default" : "pointer", transition: "margin-left .35s ease",
                ...(arriving.has(card) ? { animation: `ddzBottomIn 1s cubic-bezier(.2,.8,.3,1) ${[...arriving].sort((a, b) => cards.indexOf(a) - cards.indexOf(b)).indexOf(card) * 140}ms both` } : {}),
                "@keyframes ddzBottomIn": {
                    "0%": { opacity: 0, transform: `translateY(-${Math.round(cardWidth * CARD_RATIO * 1.1)}px) scale(.8)` },
                    "55%": { opacity: 1, transform: `translateY(-${Math.round(cardWidth * CARD_RATIO * 0.22)}px) scale(1.04)` },
                    "100%": { opacity: 1, transform: "none" },
                },
            }}
        />)}
    </Box>;
}

// 记牌器：每个点数外面还剩几张（一副牌减去自己的手牌和出过的牌）。
function CardCounter({ table, myCards, compact, slim = false }) {
    const ui = useContext(UiScale);
    const cell = slim ? 18 : Math.round(22 * ui);
    const counts = outstandingCounts(myCards, table?.hand.history || []);
    // 固定格宽，不随页面变宽；窄屏放不下时整体缩到可用宽度
    return <Box data-guide="counter" sx={{ display: "flex", alignItems: "stretch", gap: slim ? "1px" : "2px", width: "fit-content", maxWidth: "100%", px: slim ? 0.45 : 0.6, py: slim ? 0.15 : 0.3, borderRadius: "6px", bgcolor: "rgba(0,0,0,.3)", minWidth: 0 }}>
        <Box sx={{ display: "grid", placeItems: "center", width: "1.1em", color: "#fde68a", fontSize: slim ? 9 : Math.round(10.5 * ui), fontWeight: 900, lineHeight: 1.05, textAlign: "center" }}>记牌</Box>
        {COUNTER_RANKS.map(rank => {
            const value = counts[rank];
            return <Box key={rank} sx={{ flex: `0 1 ${cell}px`, width: cell, minWidth: 0, textAlign: "center", borderRadius: "3px", bgcolor: value ? "rgba(255,255,255,.1)" : "transparent", opacity: value ? 1 : 0.4 }}>
                <Typography sx={{ color: rank >= 16 ? "#fca5a5" : "rgba(255,255,255,.85)", fontSize: slim ? 9 : Math.round((compact ? 10 : 11) * ui), fontWeight: 800, lineHeight: 1.15 }}>{COUNTER_LABELS[rank] || rankLabel(rank)}</Typography>
                <Typography sx={{ color: value === 4 ? "#fdba74" : "#fff", fontSize: slim ? 10.5 : Math.round((compact ? 11.5 : 13) * ui), fontWeight: 900, lineHeight: 1.1 }}>{value}</Typography>
            </Box>;
        })}
    </Box>;
}

export default function DouDizhuOnlineTable({ snapshot, onCommand, onBack, inviteUrl, onRotateInvite, onSit, onRefresh, summaryPath, onNavigate }) {
    const mediaCompact = useMediaQuery("(max-height: 520px)");
    const viewport = useViewportSize();
    const landscape = viewport.w > viewport.h;
    const shortLandscape = landscape && viewport.h <= 450;
    const compact = mediaCompact || shortLandscape;
    // 浏览器横屏（如 iOS Chrome 带左右工具栏/白边）如果已经自己把页面缩在安全区里，就不重复叠加 env(safe-area-inset-left/right)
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
    // 同步 html/body 背景为牌桌深绿，避免 iOS 横屏安全区外露白边
    useEffect(() => {
        const html = document.documentElement;
        const body = document.body;
        const prevHtml = html.style.backgroundColor;
        const prevBody = body.style.backgroundColor;
        html.style.backgroundColor = "#0a3b36";
        body.style.backgroundColor = "#0a3b36";
        return () => {
            html.style.backgroundColor = prevHtml;
            body.style.backgroundColor = prevBody;
        };
    }, []);
    const [selected, setSelected] = useState(() => new Set());
    const [hintIndex, setHintIndex] = useState(0);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    useEffect(() => {
        if (!message) return undefined;
        const timer = setTimeout(() => setMessage(""), 3000);
        return () => clearTimeout(timer);
    }, [message]);
    // 提示气泡的箭头对准“提示”按钮（没有这个按钮时居中）
    const actionAreaRef = useRef(null);
    const [bubbleX, setBubbleX] = useState(null);
    useLayoutEffect(() => {
        if (!message) return;
        const area = actionAreaRef.current;
        const button = area?.querySelector("[data-hint-button]");
        if (!area || !button) { setBubbleX(null); return; }
        const a = area.getBoundingClientRect();
        const b = button.getBoundingClientRect();
        setBubbleX(Math.round(b.left + b.width / 2 - a.left));
    }, [message]);
    const [choices, setChoices] = useState(null);
    const [logOpen, setLogOpen] = useState(false);
    const [explainOpen, setExplainOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [menuAnchor, setMenuAnchor] = useState(null);
    const [confirmEnd, setConfirmEnd] = useState(false);
    const [confirmSurrender, setConfirmSurrender] = useState(false);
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
    // 底牌：地主手里的底牌加小圆圈标记、选牌时同点数优先提底牌；顶部已经出掉的底牌标暗
    const myBottom = useMemo(() => new Set(mySeat !== null && mySeat !== undefined && table?.hand.landlord_seat === mySeat
        ? (table?.hand.bottom_cards || []).filter(card => myCards.includes(card)) : []), [table, mySeat, myCards]);
    const handKey = `${hand?.id}-${myCards.join(",")}`;

    useEffect(() => {
        setSelected(current => {
            const next = new Set([...current].filter(card => myCards.includes(card)));
            return next.size === current.size ? current : next;
        });
    }, [myCards]);
    useEffect(() => { setHintIndex(0); }, [handKey, table?.hand.lead?.seat_index, table?.hand.history?.length]);

    const myPlayingTurn = mySeat !== null && status === "playing" && table?.hand.current_seat === mySeat;
    const lead = table?.hand.lead && table.hand.lead.seat_index !== mySeat ? table.hand.lead : null;
    const leadCombo = lead?.combo || null;
    // 提牌时实时前端校验：凑牌过程中静默控制“出牌”按钮亮/灰，点击灰按钮原地提示原因、不发请求也不乐观上桌
    const playCheck = useMemo(() => {
        if (!myPlayingTurn || selected.size === 0) return null;
        return resolvePlay([...selected], wildRank, leadCombo);
    }, [myPlayingTurn, selected, wildRank, leadCombo]);
    const canPlaySelected = Boolean(playCheck && !playCheck.error);

    // 乐观显示：点了出牌/不出/叫分/加倍，先把结果画到桌上，不等网络往返；服务端拒绝时撤回
    const [pending, setPending] = useState(null);
    // 出过的牌（含刚点出牌、还在等服务端确认的那手），顶部底牌据此立即标暗
    const playedCards = useMemo(() => new Set([
        ...(table?.hand.history || []).flatMap(item => item.cards || []),
        ...(pending?.action === "play" ? pending.cards : []),
    ]), [table, pending]);
    const act = async (name, payload, optimistic) => {
        if (busy) return null;
        setPending(optimistic);
        const data = await run(name, payload);
        setPending(null);
        return data;
    };

    // 托管/取消托管：点了立刻切换显示，不等网络往返，也不被其他正在发送的命令挡住（服务端对托管不比对 revision）
    const [autoPending, setAutoPending] = useState(null);
    const autoOn = autoPending ?? Boolean(me?.auto_play);
    const toggleAuto = async (on) => {
        setAutoPending(on);
        try {
            await onCommand("set_auto", { on });
            setMessage("");
        } catch (error) {
            setMessage(error?.response?.data?.error || "操作失败，请重试");
        } finally {
            setAutoPending(null);
        }
    };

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
        return <TableShell snapshot={snapshot} onBack={onBack} compact={compact} slim={shortLandscape} insetSides={insetSides} onMenu={event => setMenuAnchor(event.currentTarget)}>
            {message && <Alert severity="warning" onClose={() => setMessage("")} sx={{ m: 1 }}>{message}</Alert>}
            <OnlineLobby snapshot={snapshot} inviteUrl={inviteUrl} onCommand={run} onRotateInvite={() => run("rotate_invite").then(data => data && onRotateInvite?.(data))} onSit={onSit} onExplain={() => setExplainOpen(true)} onSettings={viewer.can_manage ? () => setSettingsOpen(true) : null} busy={busy} />
            <BotExplainDialog open={explainOpen} onClose={() => setExplainOpen(false)} />
            <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} turnSeconds={game.turn_seconds} busy={busy} onChangeTurnSeconds={seconds => run("update_settings", { turnSeconds: seconds })} />
            <TableMenu anchor={menuAnchor} onClose={() => setMenuAnchor(null)} snapshot={snapshot} inviteUrl={inviteUrl} onLog={() => setLogOpen(true)} onExplain={() => setExplainOpen(true)} onSettings={viewer.can_manage ? () => setSettingsOpen(true) : null} onEnd={() => setConfirmEnd(true)} summaryPath={null} onNavigate={onNavigate} onAuto={null} />
            <EndDialog open={confirmEnd} onClose={() => setConfirmEnd(false)} onConfirm={() => { setConfirmEnd(false); run("end_game"); }} />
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

    const myTurn = mySeat !== null && table && (
        (status === "doubling" && table.seats[mySeat].doubled === null)
        || ((status === "bidding" || status === "playing") && table.hand.current_seat === mySeat)
    );
    const mustLead = status === "playing" && myTurn && !lead;
    const deadline = hand?.deadline_ms;
    const activeSeat = status === "playing" || status === "bidding" ? table.hand.current_seat : null;
    // 点牌：已提起的点一下放下。跟牌时按上家牌型自动提放——
    // 单张/对子/三张：点哪张就提起这张加上同点数里除它以外最小的几张，凑够上家张数，之前提起的别的牌放下；
    // 已经提了同点数的牌（或另一张王）再点就是在凑炸弹/王炸，直接加进去；
    // 其它牌型：提起的张数超过上家那手时，放下最早提起的、和这张点数不同的牌。
    const toggle = card => {
        setMessage("");
        setSelected(current => {
            if (current.has(card)) {
                const next = new Set(current);
                next.delete(card);
                return next;
            }
            if (status !== "playing" || !lead) return new Set([...current, card]);
            const rank = cardRank(card);
            const sameGroup = other => cardRank(other) === rank || (rank >= 16 && cardRank(other) >= 16);
            if ([...current].some(sameGroup)) return new Set([...current, card]);
            const size = lead.cards.length;
            if (["single", "pair", "triple"].includes(lead.combo?.type)) {
                const others = myCards.filter(other => other !== card && cardRank(other) === rank).sort((a, b) => Number(myBottom.has(b)) - Number(myBottom.has(a)) || a - b);
                return new Set([card, ...others.slice(0, size - 1)]);
            }
            const next = [...current, card];
            while (next.length > size) {
                const index = next.findIndex(other => !sameGroup(other));
                if (index < 0) break;
                next.splice(index, 1);
            }
            return new Set(next);
        });
    };
    // 滑选：全部已选中就取消；已经选了别的牌时把滑过的牌加进去（不动已选的牌）；什么都没选时才智能提牌
    const swipe = (cards) => {
        setMessage("");
        const allSelected = cards.every(card => selected.has(card));
        if (allSelected) {
            setSelected(current => new Set([...current].filter(card => !cards.includes(card))));
            return;
        }
        if (selected.size) {
            setSelected(current => new Set([...current, ...cards]));
            return;
        }
        setSelected(new Set(preferCards(smartPick(cards, { lead: myTurn && lead ? lead.combo : null, hints }), cards, myBottom)));
    };
    const canPause = game.status === "active" && game.online_status === "playing" && me && !me.is_bot;
    // 地主投降：出过第二手之后随时可以（不必轮到自己），电脑不投降
    const canSurrender = Boolean(canPause && !game.paused && status === "playing" && mySeat !== null && table?.hand.landlord_seat === mySeat && table?.seats[mySeat]?.play_count >= 2);
    const applyHint = () => {
        if (!hints?.length) { setMessage("没有能大过上家的牌，只能不出"); return; }
        const hint = hints[hintIndex % hints.length];
        setMessage("");
        setSelected(new Set(preferCards(hint.cards, myCards, myBottom)));
        setHintIndex(index => index + 1);
    };
    const playSelected = async (comboKey = null, cardsOverride = null) => {
        const cards = cardsOverride || [...selected];
        if (!cards.length) { setMessage("先点选要出的牌"); return; }
        const checked = resolvePlay(cards, wildRank, leadCombo, comboKey);
        if (checked.error) { setMessage(checked.error); return; }
        if (checked.choices) {
            setMessage("");
            setChoices({ cards, list: checked.choices });
            return;
        }
        setMessage("");
        const data = await act("play", { cards, ...(comboKey ? { comboKey } : {}) }, { action: "play", cards, combo: checked.combo });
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

    // 头像、名字、张数等按屏幕放大：手机 1 倍，1280×800 约 1.4 倍，大屏最多 1.8 倍；横屏矮屏不放大
    const ui = compact ? 1 : Math.min(1.8, Math.max(1, Math.min(viewport.w / 390, viewport.h / 560)));
    const sideCol = shortLandscape ? 54 : Math.round((landscape ? 64 : 52) * ui);
    // 牌的尺寸：手机矮横屏把顶部合并成一行、头像移到牌堆左侧后，手牌可以占屏高 35%（大幅放大方便点击）；竖屏/大屏保持原比例
    const handWidth = shortLandscape
        ? Math.max(52, Math.floor(Math.min((viewport.w - sideCol * 2 - 20) / (1 + 0.22 * 19), (viewport.h * 0.35) / CARD_RATIO, 130)))
        : Math.max(40, Math.floor(Math.min((viewport.w - (landscape ? 20 : 10)) / (1 + 0.24 * 19), (viewport.h * (compact ? 0.28 : 0.21)) / CARD_RATIO, 170)));
    const sidePanelW = shortLandscape ? 148 : Math.round(190 * ui);
    const playColW = landscape
        ? Math.max(96, Math.floor((viewport.w - (shortLandscape ? 8 : 20) - sidePanelW * 2 - (shortLandscape ? 20 : 48)) / 3))
        : Math.max(120, Math.floor((viewport.w - 20 - 12) / 2));
    // 出过的牌固定尺寸且单列至少能一排放下 6 张（单张/对子/三带/顺子/三连对单行同大，长顺子/飞机自动换 2 行）
    const maxColPlayW = Math.floor(playColW / (1 + 0.26 * 5)) - 1;
    const playWidth = shortLandscape
        ? Math.max(34, Math.min(48, Math.round((viewport.h * 0.20) / CARD_RATIO), maxColPlayW))
        : Math.max(36, Math.min(Math.round(handWidth * (compact ? 0.6 : landscape ? 0.8 : 0.72)), maxColPlayW));
    // 结算摊牌三家统一牌宽（单列最多约 9~10 张一行，20 张最多 2 行，杜绝 2 张巨牌与 14 张小牌同屏悬殊）
    const finishedCardWidth = shortLandscape
        ? Math.min(playWidth, 36)
        : Math.max(34, Math.min(playWidth, Math.floor(playColW / (1 + 0.26 * 8)) - 1, Math.round(46 * ui)));
    const topCardWidth = shortLandscape ? 18 : compact ? 30 : Math.round(38 * ui);
    const finished = status === "finished";
    const lastRound = summary?.last_round;
    const changeOf = seat => lastRound?.results?.find(item => item.name === playerAt(seat)?.name)?.score_change ?? null;
    const lastPlayOf = seat => [...(table?.hand.history || [])].reverse().find(entry => entry.action === "play" && entry.seat_index === seat) || null;
    const showActions = mySeat !== null && game.status === "active" && !finished && !pending && (autoOn || myTurn);
    const handCards = pending?.action === "play" ? myCards.filter(card => !pending.cards.includes(card)) : myCards;
    const pendingView = !pending ? null
        : pending.action === "play" ? <SeatAction entry={{ action: "play", cards: sortCards(pending.cards), combo: pending.combo || null }} status={status} wildRank={wildRank} compact slim={shortLandscape} cardWidth={playWidth} />
            : <SeatBubble compact={compact} slim={shortLandscape} tone={pending.value ? "warn" : "muted"} text={{
                pass: "不出", bid: pending.value ? `叫 ${pending.value} 分` : "不叫", double: pending.value ? "加倍" : "不加倍",
            }[pending.action]} />;
    const seatActive = seat => activeSeat === seat || (status === "doubling" && table?.seats[seat].doubled === null && table?.seats[seat].can_double !== false);
    const panel = (seat, align, maxWidth) => <OpponentPanel player={playerAt(seat)} seat={table?.seats[seat]} role={table?.seats[seat].role} score={scoreOf(seat)}
        relation={seatRelation(mySeat, seat) || (seat === leftSeat ? "1 号位视角" : "")} active={seatActive(seat)} deadline={deadline} now={clockNow} turnSeconds={game.turn_seconds} align={align} maxWidth={maxWidth} ui={ui} compact={compact} slim={shortLandscape} />;
    const clockSize = shortLandscape ? 34 : compact ? 46 : Math.round(56 * ui);
    const myColumn = sideCol;
    // 轮到的座位：出牌位置换成大闹钟（上一手留在那里会误以为还没出）
    const played = seat => (finished
        ? <FinishedSeat cards={table.seats[seat].remaining_cards || []} lastPlay={lastPlayOf(seat)} change={changeOf(seat)} wildRank={wildRank} cardWidth={finishedCardWidth} compact={compact} maxPerRow={10} />
        : seatActive(seat) && (deadline || !game.paused)
        ? <TurnClock deadline={deadline} now={clockNow} size={clockSize} thinking={seat !== mySeat && !game.paused} />
        : <SeatAction entry={trick.get(seat)} seat={table?.seats[seat]} status={status} wildRank={wildRank} compact={compact || seat === bottomSeat} slim={shortLandscape} cardWidth={playWidth} maxPerRow={9} />);
    const counterVisible = showCounter && table && ["playing", "finished"].includes(status);
    // 我（观战时是 1 号位）出的牌放在牌桌中间靠下，和两家对手的出牌在同一张桌面上；
    // 轮到我时闹钟跟按钮在一起，这里空着；一把结束时我的剩牌就在手里，只有我出完了才在这里留最后一手。
    // 和对手一样：轮到我时这里是闹钟，一把结束时这里是输赢和“准备”（我的剩牌就在手里）。
    const resultBar = table && finished ? <ResultBar snapshot={snapshot} mySeat={mySeat} busy={busy} compact={compact} dense slim={shortLandscape} onNextHand={() => run("next_hand")} onEnd={() => setConfirmEnd(true)} /> : null;
    // 一把结束：我出完了就留着最后一手，否则空出来让对手摊开的牌有地方放
    const bottomPlayed = !table ? null : pending ? pendingView
        : finished ? (mySeat !== null && (table.seats[bottomSeat].remaining_cards || []).length ? null : played(bottomSeat)) : played(bottomSeat);
    const buttonUi = Math.min(1.5, ui);
    const bottomSlotHeight = finished ? "auto" : Math.max(Math.round(playWidth * CARD_RATIO), Math.round(clockSize * 1.3)) + (shortLandscape ? 2 : 6);
    // 我的操作区固定高度（一排按钮 + 一行提示；手机矮横屏合并为单行 36px 省高度），切换状态时牌桌不跳
    const buttonHeight = shortLandscape ? 34 : Math.round(buttonUi * (compact ? 48 : 54));
    const promptHeight = Math.ceil((compact ? 12.5 : 14.5) * buttonUi * 1.3);
    const myAreaHeight = shortLandscape ? 36 : Math.max(buttonHeight + 5 + promptHeight, Math.round(18 * buttonUi * 1.3) + 4 + 46);

    // 手机矮横屏时把底牌 + 叫分/癞子 + 记牌器合并进单行顶栏，省出 50px 垂直空间给中间牌桌和大牌堆
    const slimHeaderExtra = shortLandscape && table ? <Stack direction="row" spacing={0.8} alignItems="center" justifyContent="center" sx={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
        <Stack direction="row" spacing={0.4} alignItems="center" data-guide="bottom" sx={{ flex: "0 0 auto" }}>
            <Typography sx={{ color: "rgba(255,255,255,.72)", fontSize: 10, fontWeight: 800, whiteSpace: "nowrap" }}>底</Typography>
            {table.hand.bottom_cards
                ? <CardRow cards={table.hand.bottom_cards} wildRank={wildRank} size={topCardWidth} variant="minimal" overlap={-0.08} dimmed={playedCards} />
                : <Stack direction="row" spacing={0.3}>{[0, 1, 2].map(index => <CardBack key={index} size={topCardWidth} />)}</Stack>}
            {wildRank !== null && <Chip size="small" label={`癞${rankLabel(wildRank)}`} sx={{ height: 18, fontSize: 10.5, bgcolor: "#fde68a", color: "#713f12", fontWeight: 900, "& .MuiChip-label": { px: 0.6 } }} />}
            {table.hand.bid_value > 0 && <Chip size="small" label={`${table.hand.bid_value}分`} sx={{ height: 18, fontSize: 10.5, bgcolor: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 800, "& .MuiChip-label": { px: 0.6 } }} />}
        </Stack>
        {counterVisible && <CardCounter table={table} myCards={myCards} compact={compact} slim />}
    </Stack> : null;

    return <UiScale.Provider value={ui}><TableShell snapshot={snapshot} onBack={onBack} compact={compact} slim={shortLandscape} insetSides={insetSides} headerExtra={slimHeaderExtra} onMenu={event => setMenuAnchor(event.currentTarget)}
        onPause={canPause && !game.paused ? () => run("pause") : null}>

        {/* 顶部：底牌（置顶）+ 癞子/叫分 + 记牌器（手机矮横屏已合并进顶栏） */}
        {table && !shortLandscape && <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", columnGap: 1.5, rowGap: 0.5, ...sidePad("8px"), py: compact ? 0.4 : 0.7, bgcolor: "rgba(0,0,0,.14)" }}>
            <Stack direction="row" spacing={0.8} alignItems="center" data-guide="bottom">
                <Typography sx={{ width: "1.1em", color: "rgba(255,255,255,.75)", fontSize: 11.5, fontWeight: 800, lineHeight: 1.15, textAlign: "center" }}>底牌</Typography>
                {table.hand.bottom_cards
                    ? <CardRow cards={table.hand.bottom_cards} wildRank={wildRank} size={topCardWidth} variant="minimal" overlap={-0.08} dimmed={playedCards} />
                    : <Stack direction="row" spacing={0.5}>{[0, 1, 2].map(index => <CardBack key={index} size={topCardWidth} />)}</Stack>}
                <Stack spacing={0.4} alignItems="flex-start">
                    {wildRank !== null && <Chip size="small" label={`癞子 ${rankLabel(wildRank)}`} sx={{ height: 22, bgcolor: "#fde68a", color: "#713f12", fontWeight: 900 }} />}
                    {table.hand.bid_value > 0 && <Chip size="small" label={`叫 ${table.hand.bid_value} 分`} sx={{ height: 22, bgcolor: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 800 }} />}
                </Stack>
            </Stack>
            {counterVisible && <CardCounter table={table} myCards={myCards} compact={compact} />}
        </Box>}

        {/* 中间：两家对手和他们出的牌，出牌往桌子中间靠 */}
        <Box sx={{ flex: 1, minHeight: 0, position: "relative", display: "flex", flexDirection: "column", ...sidePad(shortLandscape ? "4px" : "10px"), pt: shortLandscape ? 0.25 : compact ? 0.4 : 1 }}>
            {landscape ? <Box sx={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: `minmax(0, ${shortLandscape ? 148 : Math.round(190 * ui)}px) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, ${shortLandscape ? 148 : Math.round(190 * ui)}px)`, columnGap: shortLandscape ? 0.6 : 1.5, alignItems: "center" }}>
                {panel(leftSeat, "left", "100%")}
                <Box sx={{ display: "flex", justifyContent: "center", minWidth: 0 }}>{played(leftSeat)}</Box>
                <Box sx={{ alignSelf: "end", height: bottomSlotHeight, pb: shortLandscape ? 0.25 : 0.5, display: "flex", alignItems: "flex-end", justifyContent: "center", minWidth: 0 }}>{bottomPlayed}</Box>
                <Box sx={{ display: "flex", justifyContent: "center", minWidth: 0 }}>{played(rightSeat)}</Box>
                <Box sx={{ display: "flex", justifyContent: "flex-end", minWidth: 0 }}>{panel(rightSeat, "right", "100%")}</Box>
            </Box> : <>
                <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
                    {panel(leftSeat, "left")}
                    {panel(rightSeat, "right")}
                </Stack>
                <Box sx={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", columnGap: 1.5, alignItems: "center" }}>
                    <Box sx={{ display: "flex", justifyContent: "center", minWidth: 0 }}>{played(leftSeat)}</Box>
                    <Box sx={{ display: "flex", justifyContent: "center", minWidth: 0 }}>{played(rightSeat)}</Box>
                </Box>
                <Box sx={{ height: bottomSlotHeight, pb: 0.5, display: "flex", alignItems: "flex-end", justifyContent: "center", minWidth: 0, px: "12%" }}>{bottomPlayed}</Box>
            </>}
        </Box>

        {/* 我的区域：手机矮横屏把操作栏压成单行，头像移到手牌左侧、投降移到手牌右侧，最大化手牌尺寸且不遮挡对手 */}
        {shortLandscape ? <Box sx={{ ...sidePad("4px"), pb: 0.35, pt: 0.3, bgcolor: "rgba(0,0,0,.18)" }}>
            <Stack direction="row" alignItems="center" justifyContent="center" spacing={1} ref={actionAreaRef} data-guide="actions" sx={{ minWidth: 0, height: myAreaHeight, position: "relative" }}>
                {message && <Box role="alert" onClick={() => setMessage("")} sx={{ position: "absolute", bottom: "100%", left: bubbleX ?? "50%", transform: "translateX(-50%)", mb: 0.6, zIndex: 30, maxWidth: "min(92%, 420px)", width: "max-content", px: 1.4, py: 0.5, borderRadius: 2, bgcolor: "rgba(17,24,39,.92)", color: "#fde68a", border: "1px solid rgba(253,230,138,.55)", boxShadow: "0 6px 18px rgba(0,0,0,.35)", fontSize: 13, fontWeight: 900, lineHeight: 1.3, textAlign: "center", cursor: "pointer",
                    "&::after": { content: '""', position: "absolute", top: "100%", left: "50%", transform: "translateX(-50%)", border: "6px solid transparent", borderTopColor: "rgba(17,24,39,.92)" } }}>{message}</Box>}
                {finished && !pending ? resultBar : showActions ? <>
                    <ActionBar
                        status={status} myTurn={myTurn} mustLead={mustLead} busy={busy} table={table} mySeat={mySeat}
                        selectedCount={selected.size} canPlay={canPlaySelected} hasHints={(hints || []).length > 0} compact={compact} slim roomy={viewport.w >= 600}
                        onBid={value => act("bid", { value }, { action: "bid", value })} onDouble={value => act("double", { value }, { action: "double", value })}
                        onPass={() => { setMessage(""); setSelected(new Set()); act("pass", {}, { action: "pass" }); }} onHint={applyHint} onPlay={() => playSelected()} onClear={() => { setMessage(""); setSelected(new Set()); }}
                        auto={autoOn} onAuto={toggleAuto}
                    />
                    {autoOn && prompt && <Typography noWrap sx={{ color: "rgba(255,255,255,.8)", fontWeight: 800, fontSize: 12 }}>{prompt}</Typography>}
                </> : <Typography noWrap sx={{ maxWidth: "100%", color: myTurn ? "#fde68a" : "rgba(255,255,255,.85)", fontWeight: 900, fontSize: 12.5, textAlign: "center" }}>{pending ? "" : prompt}</Typography>}
                {hand?.abandoned && <Typography sx={{ color: "#fecaca", fontSize: 11.5 }}>未打完的这一把已作废</Typography>}
            </Stack>
            <Box sx={{ display: "grid", gridTemplateColumns: `${sideCol}px minmax(0, 1fr) ${sideCol}px`, alignItems: "end", columnGap: 0.5 }}>
                <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", pb: 0.2 }}>
                    {mySeat !== null && <>
                        {table?.seats[mySeat].role
                            ? <Avatar player={me} role={table.seats[mySeat].role} figure active={myTurn} size={48} />
                            : <Countdown active={myTurn} deadline={deadline} now={clockNow} total={game.turn_seconds} size={40}><Avatar player={me} role={null} size={34} /></Countdown>}
                        <Typography noWrap sx={{ mt: 0.2, maxWidth: sideCol, color: "rgba(255,255,255,.88)", fontSize: 11.5, fontWeight: 800 }}>{scoreOf(mySeat) !== null ? `${signed(scoreOf(mySeat))}分` : `${myCards.length}张`}</Typography>
                    </>}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    {mySeat !== null
                        ? <HandFan cards={handCards} selected={selected} onToggle={toggle} onSwipe={swipe} wildRank={wildRank} cardWidth={handWidth} disabled={game.status !== "active"} marked={myBottom} maxStepRatio={0.30} />
                        : <Typography sx={{ py: 1.5, textAlign: "center", color: "rgba(255,255,255,.85)", fontSize: 13 }}>观战中：只能看到出过的牌和各家剩余张数。</Typography>}
                </Box>
                <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", pb: 0.4 }}>
                    {canSurrender && <Button data-guide="surrender" size="small" variant="contained" onClick={() => setConfirmSurrender(true)}
                        sx={{ minWidth: 0, px: 0.9, py: 0.45, fontSize: 11.5, fontWeight: 900, whiteSpace: "nowrap", lineHeight: 1.2,
                            borderRadius: "10px", bgcolor: "rgba(15,23,42,.72)", color: "#fff", border: "1px solid rgba(255,255,255,.38)", boxShadow: "0 2px 6px rgba(0,0,0,.28)",
                            display: "flex", flexDirection: "column", gap: 0.2, "&:hover": { bgcolor: "rgba(15,23,42,.88)" } }}>
                        <FlagOutlinedIcon sx={{ fontSize: 15 }} />
                        <span>投降</span>
                    </Button>}
                </Box>
            </Box>
        </Box> : <Box sx={{ ...sidePad("8px"), pb: compact ? 0.4 : 0.8, bgcolor: "rgba(0,0,0,.18)" }}>
            <Box sx={{ display: "grid", gridTemplateColumns: landscape ? `${myColumn}px minmax(0, 1fr) ${myColumn}px` : `${myColumn}px minmax(0, 1fr)`, alignItems: "end", columnGap: 0.5, pt: compact ? 0.4 : 0.8 }}>
                <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", alignSelf: "end", position: "relative" }}>
                    {/* 投降按钮放在地主（我）头像正上方的桌面角落：浮在桌面上，不占按钮栏高度，出现时牌桌不跳动 */}
                    {canSurrender && <Button data-guide="surrender" size="small" variant="contained" startIcon={<FlagOutlinedIcon />} onClick={() => setConfirmSurrender(true)}
                        sx={{ position: "absolute", bottom: "100%", left: 0, mb: 0.8, zIndex: 5, minWidth: 0, px: 1.3, height: Math.round(32 * buttonUi), fontSize: Math.round(14 * buttonUi), fontWeight: 900, whiteSpace: "nowrap",
                            borderRadius: "999px", bgcolor: "rgba(15,23,42,.72)", color: "#fff", border: "1px solid rgba(255,255,255,.4)", boxShadow: "0 3px 8px rgba(0,0,0,.28)", "&:hover": { bgcolor: "rgba(15,23,42,.88)" } }}>投降</Button>}
                    {mySeat !== null && <>
                        {table?.seats[mySeat].role
                            ? <Avatar player={me} role={table.seats[mySeat].role} figure active={myTurn} size={Math.round((compact ? 54 : 64) * ui)} />
                            : <Countdown active={myTurn} deadline={deadline} now={clockNow} total={game.turn_seconds} size={Math.round(44 * ui)}><Avatar player={me} role={null} size={Math.round(38 * ui)} /></Countdown>}
                        <Typography noWrap sx={{ mt: 0.3, maxWidth: myColumn, color: "rgba(255,255,255,.85)", fontSize: Math.round(12 * ui), fontWeight: 800 }}>{scoreOf(mySeat) !== null ? `${signed(scoreOf(mySeat))}分` : `${myCards.length}张`}</Typography>
                    </>}
                </Box>
                <Stack alignItems="center" justifyContent="flex-end" spacing={0.6} ref={actionAreaRef} data-guide="actions" sx={{ minWidth: 0, height: myAreaHeight, position: "relative" }}>
                    {/* 出牌提示（压不过、先选牌、牌型不对等）浮在按钮正上方，几秒后自动消失，不挤动牌桌 */}
                    {message && <Box role="alert" onClick={() => setMessage("")} sx={{ position: "absolute", bottom: "100%", left: bubbleX ?? "50%", transform: "translateX(-50%)", mb: 1, zIndex: 30, maxWidth: "min(92%, 420px)", width: "max-content", px: 1.6, py: 0.8, borderRadius: 2, bgcolor: "rgba(17,24,39,.92)", color: "#fde68a", border: "1px solid rgba(253,230,138,.55)", boxShadow: "0 6px 18px rgba(0,0,0,.35)", fontSize: Math.round((compact ? 13.5 : 15) * buttonUi), fontWeight: 900, lineHeight: 1.35, textAlign: "center", cursor: "pointer",
                        "&::after": { content: '""', position: "absolute", top: "100%", left: "50%", transform: "translateX(-50%)", border: "7px solid transparent", borderTopColor: "rgba(17,24,39,.92)" } }}>{message}</Box>}
                    {showActions ? <ActionBar
                        status={status} myTurn={myTurn} mustLead={mustLead} busy={busy} table={table} mySeat={mySeat}
                        selectedCount={selected.size} canPlay={canPlaySelected} hasHints={(hints || []).length > 0} compact={compact} roomy={viewport.w >= 600}
                        onBid={value => act("bid", { value }, { action: "bid", value })} onDouble={value => act("double", { value }, { action: "double", value })}
                        onPass={() => { setMessage(""); setSelected(new Set()); act("pass", {}, { action: "pass" }); }} onHint={applyHint} onPlay={() => playSelected()} onClear={() => { setMessage(""); setSelected(new Set()); }}
                        auto={autoOn} onAuto={toggleAuto}
                    /> : null}
                    {finished && !pending ? resultBar : <Typography noWrap sx={{ height: promptHeight, maxWidth: "100%", color: myTurn ? "#fde68a" : "rgba(255,255,255,.85)", fontWeight: 900, fontSize: Math.round((compact ? 12.5 : 14.5) * buttonUi), textAlign: "center", lineHeight: 1.3 }}>{pending ? "" : prompt}</Typography>}
                    {hand?.abandoned && <Typography sx={{ color: "#fecaca", fontSize: 12 }}>未打完的这一把已作废</Typography>}
                </Stack>
                {landscape && <Box />}
            </Box>
            {mySeat !== null
                ? <Box sx={{ mx: landscape ? 0 : -0.5 }}><HandFan cards={handCards} selected={selected} onToggle={toggle} onSwipe={swipe} wildRank={wildRank} cardWidth={handWidth} disabled={game.status !== "active"} marked={myBottom} maxStepRatio={landscape ? 0.25 : 0.34} /></Box>
                : <Typography sx={{ py: 2, textAlign: "center", color: "rgba(255,255,255,.85)" }}>观战中：只能看到出过的牌和各家剩余张数，看不到任何人的手牌。</Typography>}
        </Box>}

        <HistoryDrawer open={logOpen} onClose={() => setLogOpen(false)} history={table?.hand.history} nameOf={nameOf} wildRank={wildRank} />
        <BotExplainDialog open={explainOpen} onClose={() => setExplainOpen(false)} />
        <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} turnSeconds={game.turn_seconds} busy={busy} onChangeTurnSeconds={seconds => run("update_settings", { turnSeconds: seconds })} />
        <ChoiceDialog choices={choices?.list} onClose={() => setChoices(null)} onPick={key => { const pickedCards = choices?.cards; setChoices(null); playSelected(key, pickedCards); }} />
        <TableMenu anchor={menuAnchor} onClose={() => setMenuAnchor(null)} snapshot={snapshot} inviteUrl={inviteUrl} onLog={() => setLogOpen(true)} onExplain={() => setExplainOpen(true)} onSettings={viewer.can_manage && game.status === "active" ? () => setSettingsOpen(true) : null} onEnd={() => setConfirmEnd(true)} summaryPath={summaryPath} onNavigate={onNavigate} onAuto={me && game.status === "active" ? () => toggleAuto(!autoOn) : null} autoOn={autoOn}
            counterOn={showCounter} onToggleCounter={table ? toggleCounter : null} onPause={canPause && !game.paused ? () => run("pause") : null}
            onSurrender={canSurrender ? () => setConfirmSurrender(true) : null} />
        <EndDialog open={confirmEnd} onClose={() => setConfirmEnd(false)} onConfirm={() => { setConfirmEnd(false); run("end_game"); }} />
        <SurrenderDialog open={confirmSurrender && canSurrender} onClose={() => setConfirmSurrender(false)}
            onConfirm={() => { setConfirmSurrender(false); setSelected(new Set()); run("surrender"); }} />
        {game.status === "active" && game.paused && <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, top: shortLandscape ? 36 : compact ? 40 : 50, zIndex: 24, bgcolor: "rgba(4,30,28,.7)", display: "grid", placeItems: "center", p: 2 }}>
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
    </TableShell></UiScale.Provider>;
}

function ActionBar({ status, myTurn, mustLead, busy, auto, table, mySeat, selectedCount, canPlay, hasHints, compact, slim = false, roomy, onBid, onDouble, onPass, onHint, onPlay, onClear, onAuto }) {
    // 按钮做大：竖屏 54px 高，横屏矮屏 48px，手机矮横屏 34px，大屏再按系数放大（最多 1.5 倍）
    const ui = Math.min(1.5, useContext(UiScale));
    const px = value => Math.round(value * ui);
    const buttonSx = slim ? {
        minWidth: 68, height: 34, px: 1.6, fontSize: 15, fontWeight: 900, letterSpacing: 0.5,
        borderRadius: "999px", whiteSpace: "nowrap", boxShadow: "0 2px 6px rgba(0,0,0,.28)",
        "&.Mui-disabled": { color: "rgba(255,255,255,.55)", bgcolor: "rgba(71,85,105,.6)" },
    } : {
        minWidth: px(roomy ? 108 : 74), height: px(compact ? 48 : 54), px: roomy ? 2.4 * ui : 1.2, fontSize: px(compact ? 20 : 21), fontWeight: 900, letterSpacing: 1,
        borderRadius: "999px", whiteSpace: "nowrap", boxShadow: "0 3px 8px rgba(0,0,0,.28)",
        "&.Mui-disabled": { color: "rgba(255,255,255,.55)", bgcolor: "rgba(71,85,105,.6)" },
    };
    const greyOf = base => ({ ...base, bgcolor: "#475569", color: "#fff", "&:hover": { bgcolor: "#334155" } });
    const grey = greyOf(buttonSx);
    const gap = slim ? 1 : roomy ? 1.6 * ui : 0.8;
    // 只有两三个按钮时（出牌、加倍）每个再宽一点
    const wide = { ...buttonSx, minWidth: slim ? 78 : px(roomy ? 120 : 96) };
    const playBlocked = selectedCount > 0 && !canPlay;
    const mutedPlay = {
        ...wide,
        color: "rgba(255,255,255,.58)",
        bgcolor: "rgba(71,85,105,.62)",
        boxShadow: "none",
        "&:hover": { bgcolor: "rgba(71,85,105,.74)", boxShadow: "none" },
    };
    if (auto) {
        return <Stack direction="row" spacing={gap} alignItems="center">
            <Chip label="托管中" sx={{ height: slim ? 26 : 32, fontSize: slim ? 12.5 : 14, bgcolor: "#fde68a", color: "#713f12", fontWeight: 900 }} />
            <Button variant="contained" color="warning" onClick={() => onAuto(false)} sx={buttonSx}>取消托管</Button>
        </Stack>;
    }
    if (!myTurn) return null;
    if (status === "bidding") {
        const current = table.hand.bid_value;
        return <Stack direction="row" spacing={gap}>
            <Button variant="contained" onClick={() => onBid(0)} disabled={busy} sx={grey}>不叫</Button>
            {[1, 2, 3].map(value => <Button key={value} variant="contained" color="warning" onClick={() => onBid(value)} disabled={busy || value <= current} sx={buttonSx}>{value} 分</Button>)}
        </Stack>;
    }
    if (status === "doubling") {
        if (table.seats[mySeat].doubled !== null) return null;
        return <Stack direction="row" spacing={gap}>
            <Button variant="contained" onClick={() => onDouble(0)} disabled={busy} sx={greyOf(wide)}>不加倍</Button>
            <Button variant="contained" color="warning" onClick={() => onDouble(1)} disabled={busy} sx={wide}>加倍 ×2</Button>
        </Stack>;
    }
    if (status === "playing") {
        return <Stack direction="row" spacing={gap}>
            <Button variant="contained" onClick={onPass} disabled={busy || mustLead} sx={greyOf(wide)}>不出</Button>
            {roomy && selectedCount > 0 && <Button variant="contained" onClick={onClear} disabled={busy} sx={grey}>重选</Button>}
            <Button data-hint-button variant="contained" onClick={onHint} disabled={busy} sx={{ ...wide, bgcolor: hasHints ? "#0ea5e9" : "#64748b", "&:hover": { bgcolor: "#0284c7" } }}>提示</Button>
            <Button
                variant="contained"
                color={playBlocked ? "inherit" : "warning"}
                onClick={onPlay}
                disabled={busy || selectedCount === 0}
                data-play-valid={selectedCount > 0 ? String(Boolean(canPlay)) : undefined}
                sx={playBlocked ? mutedPlay : wide}
            >出牌</Button>
        </Stack>;
    }
    return null;
}

function TableShell({ snapshot, onBack, onMenu, onPause, compact, slim = false, insetSides = true, headerExtra = null, children }) {
    const { game, hand, table } = snapshot;
    const subtitle = [VARIANT_LABELS[game.variant], hand ? `第 ${hand.number} 把` : null, table?.hand.status === "playing" ? `倍数 ×${table.hand.multiplier}` : null].filter(Boolean).join(" · ");
    const shortSubtitle = [hand ? `第${hand.number}把` : null, table?.hand.status === "playing" ? `×${table.hand.multiplier}` : null].filter(Boolean).join(" ");
    return <Box sx={{
        ...fullViewportHeight(),
        position: "relative",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: "radial-gradient(ellipse at 50% 38%, #1f8a7d 0%, #11564f 58%, #0a3b36 100%)",
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: slim ? "min(env(safe-area-inset-bottom), 4px)" : "env(safe-area-inset-bottom)",
    }}>
        <Stack direction="row" alignItems="center" spacing={slim ? 0.4 : 0.5} sx={{
            pl: insetSides ? "max(4px, env(safe-area-inset-left))" : "4px",
            pr: insetSides ? "max(4px, env(safe-area-inset-right))" : "4px",
            minHeight: slim ? 36 : compact ? 40 : 50,
            py: slim ? 0.2 : 0,
            bgcolor: "rgba(0,0,0,.22)",
        }}>
            {onBack && <IconButton size={slim ? "small" : "medium"} aria-label="返回" onClick={onBack} sx={{ color: "#fff" }}><ArrowBackIcon fontSize={slim ? "small" : "medium"} /></IconButton>}
            {headerExtra ? <>
                {shortSubtitle && <Typography noWrap sx={{ color: "rgba(255,255,255,.85)", fontWeight: 800, fontSize: 11.5, flex: "0 0 auto" }}>{shortSubtitle}</Typography>}
                {headerExtra}
            </> : <>
                <Box sx={{ flex: 1, minWidth: 0, pl: onBack ? 0 : 1 }}>
                    <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: compact ? 14 : 15.5 }}>{game.name}</Typography>
                    {!compact && <Typography noWrap sx={{ color: "rgba(255,255,255,.7)", fontSize: 11.5 }}>{subtitle}</Typography>}
                </Box>
                {compact && <Typography noWrap sx={{ color: "rgba(255,255,255,.75)", fontSize: 12, mr: 0.5 }}>{subtitle}</Typography>}
            </>}
            {onPause && <IconButton size={slim ? "small" : "medium"} aria-label="暂停" onClick={onPause} sx={{ color: "#fff" }}><PauseIcon fontSize={slim ? "small" : "medium"} /></IconButton>}
            <IconButton size={slim ? "small" : "medium"} aria-label="牌桌菜单" onClick={onMenu} sx={{ color: "#fff" }}><MoreVertIcon fontSize={slim ? "small" : "medium"} /></IconButton>
        </Stack>
        {children}
    </Box>;
}

function TableMenu({ anchor, onClose, snapshot, inviteUrl, onLog, onExplain, onSettings, onEnd, summaryPath, onNavigate, onAuto, autoOn, counterOn, onToggleCounter, onPause, onSurrender }) {
    const close = (action) => () => { onClose(); action?.(); };
    const copy = async () => {
        try { await navigator.clipboard.writeText(inviteUrl); } catch { window.prompt("复制邀请链接", inviteUrl); }
    };
    return <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={onClose}>
        {snapshot.table && <MenuItem onClick={close(onLog)}><ListItemIcon><HistoryIcon fontSize="small" /></ListItemIcon>出牌记录（含电脑理由）</MenuItem>}
        <MenuItem onClick={close(onExplain)}><ListItemIcon><SmartToyOutlinedIcon fontSize="small" /></ListItemIcon>电脑怎么出牌？</MenuItem>
        {onPause && <MenuItem onClick={close(onPause)}><ListItemIcon><PauseIcon fontSize="small" /></ListItemIcon>暂停牌局</MenuItem>}
        {onToggleCounter && <MenuItem onClick={close(onToggleCounter)}><ListItemIcon><GridViewIcon fontSize="small" /></ListItemIcon>{counterOn ? "隐藏记牌器" : "显示记牌器"}</MenuItem>}
        {onSurrender && <MenuItem onClick={close(onSurrender)}><ListItemIcon><FlagOutlinedIcon fontSize="small" /></ListItemIcon>投降（这一把判农民赢）</MenuItem>}
        {onAuto && <MenuItem onClick={close(onAuto)}><ListItemIcon><SmartToyOutlinedIcon fontSize="small" /></ListItemIcon>{autoOn ? "取消托管" : "托管（电脑代打）"}</MenuItem>}
        {inviteUrl && snapshot.game.status === "active" && <MenuItem onClick={close(copy)}><ListItemIcon><ContentCopyIcon fontSize="small" /></ListItemIcon>复制邀请链接</MenuItem>}
        {onSettings && <MenuItem onClick={close(onSettings)}><ListItemIcon><SettingsOutlinedIcon fontSize="small" /></ListItemIcon>牌桌设置（{snapshot.game.turn_seconds} 秒）</MenuItem>}
        {summaryPath && <MenuItem onClick={close(() => onNavigate(summaryPath))}><ListItemIcon><BarChartIcon fontSize="small" /></ListItemIcon>查看战绩</MenuItem>}
        {snapshot.viewer.can_manage && snapshot.game.status === "active" && <MenuItem onClick={close(onEnd)} sx={{ color: "#c2410c" }}><ListItemIcon><StopCircleOutlinedIcon fontSize="small" sx={{ color: "#c2410c" }} /></ListItemIcon>结束牌局</MenuItem>}
    </Menu>;
}

function SurrenderDialog({ open, onClose, onConfirm }) {
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 900 }}>投降，这一把判农民赢？</DialogTitle>
        <DialogContent><Typography color="text.secondary">
            倍数算上已经出过的炸弹，再加上两个农民手里还没出的炸弹；你手里没出的炸弹不算。投降后不能撤回。
        </Typography></DialogContent>
        <DialogActions><Button onClick={onClose}>继续打</Button><Button color="error" variant="contained" onClick={onConfirm}>投降</Button></DialogActions>
    </Dialog>;
}

function EndDialog({ open, onClose, onConfirm }) {
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 900 }}>结束这局线上斗地主？</DialogTitle>
        <DialogContent><Typography color="text.secondary">已经打完的每一把都会保留在战绩里；正在打的这一把作废。结束后不能再继续。</Typography></DialogContent>
        <DialogActions><Button onClick={onClose}>取消</Button><Button color="error" variant="contained" onClick={onConfirm}>结束牌局</Button></DialogActions>
    </Dialog>;
}

