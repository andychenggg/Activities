import { useEffect, useMemo, useRef, useState } from "react";
import {
    Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, ListItemIcon, Menu, MenuItem, Stack, Typography, useMediaQuery,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import BarChartIcon from "@mui/icons-material/BarChart";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import EventSeatOutlinedIcon from "@mui/icons-material/EventSeatOutlined";
import HelpOutlineOutlinedIcon from "@mui/icons-material/HelpOutlineOutlined";
import HistoryIcon from "@mui/icons-material/History";
import HistoryToggleOffIcon from "@mui/icons-material/HistoryToggleOff";
import LogoutIcon from "@mui/icons-material/Logout";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import PauseIcon from "@mui/icons-material/Pause";
import PersonRemoveOutlinedIcon from "@mui/icons-material/PersonRemoveOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import RestartAltOutlinedIcon from "@mui/icons-material/RestartAltOutlined";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import StopCircleOutlinedIcon from "@mui/icons-material/StopCircleOutlined";
import { fullViewportHeight } from "../../../utils/viewport";
import { currentHandName } from "../../../utils/texasHoldemHand";
import PlayingCard from "../PlayingCard";
import { arePokerCardsReady, preloadPokerCards } from "../../../utils/texasHoldemOnline";
import TexasHoldemOnlineHelpDialog from "../TexasHoldemOnlineHelpDialog";
import TexasSeat from "./TexasSeat";
import { ActionButtons, MyHoleCards } from "./TexasActionDock";
import { EndDialog, HistoryDrawer, LastHandDialog, SettingsDialog, StatsDialog } from "./TexasTableDialogs";
import { seatPositions } from "./seatLayout";
import { BOT_LEVEL_HINTS, BOT_LEVEL_LABELS, STREET_LABELS, isShortDeck, numberText, signedText, stakesText } from "./texasOnlineText";

function useServerClock(serverNowMs) {
    const [now, setNow] = useState(() => Date.now());
    const offset = useMemo(() => (serverNowMs ? serverNowMs - Date.now() : 0), [serverNowMs]);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 250);
        return () => window.clearInterval(timer);
    }, []);
    return now + offset;
}

// 筹码：一摞彩色圆片 + 数额
function ChipStack({ amount, small }) {
    const size = small ? 15 : 18;
    return <Stack direction="row" alignItems="center" spacing={0.4} sx={{ px: 0.5, py: 0.15, borderRadius: "10px", bgcolor: "rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>
        <Box sx={{ position: "relative", width: size, height: size + 4 }}>
            {[0, 1, 2].map(index => <Box key={index} sx={{ position: "absolute", left: 0, bottom: index * 2, width: size, height: size, borderRadius: "50%", bgcolor: ["#dc2626", "#2563eb", "#f59e0b"][index], border: "2px dashed rgba(255,255,255,.85)", boxSizing: "border-box" }} />)}
        </Box>
        <Typography component="span" sx={{ color: "#fff", fontSize: small ? 12 : 13.5, fontWeight: 900 }}>{numberText(amount)}</Typography>
    </Stack>;
}

// 筹码在两点之间移动（下注入池、赢家收池），只用 CSS keyframes
function FlyingChips({ from, to, amount, delay = 0, scale = 1 }) {
    return <Box sx={{
        position: "absolute", zIndex: 3, transform: `translate(-50%, -50%) scale(${scale})`, pointerEvents: "none",
        "--fx": `${from.x}%`, "--fy": `${from.y}%`, "--tx": `${to.x}%`, "--ty": `${to.y}%`,
        left: `${to.x}%`, top: `${to.y}%`,
        animation: `texasChipFly .55s ease-in ${delay}ms both`,
        "@keyframes texasChipFly": {
            "0%": { left: "var(--fx)", top: "var(--fy)", opacity: 1 },
            "80%": { opacity: 1 },
            "100%": { left: "var(--tx)", top: "var(--ty)", opacity: 0 },
        },
    }}><ChipStack amount={amount} small /></Box>;
}


export default function TexasOnlineTable({ snapshot, actorSeatId, canManage, mode = "player", inviteUrl, error, onCommand, onRotateInvite, onBack, onOpenGuide }) {
    const landscape = useMediaQuery("(orientation: landscape) and (max-height: 540px)");
    // 宽屏（平板横放、电脑）底部操作区改成一行，牌桌留出更多高度
    const dockRow = useMediaQuery("(min-width: 720px)") || landscape;
    const [notice, setNotice] = useState(null);
    const [busy, setBusy] = useState(false);
    const [help, setHelp] = useState({ open: false, tab: "play" });
    const [dialog, setDialog] = useState("");
    const [menuAnchor, setMenuAnchor] = useState(null);
    const [seatMenu, setSeatMenu] = useState(null);
    const [cardsReady, setCardsReady] = useState(() => arePokerCardsReady());
    useEffect(() => {
        let active = true;
        const fallback = window.setTimeout(() => { if (active) setCardsReady(true); }, 3000);
        preloadPokerCards().then(() => { if (active) setCardsReady(true); });
        return () => { active = false; window.clearTimeout(fallback); };
    }, []);
    // 外层整屏高度与牌桌区域尺寸：矮屏/紧凑判定只读外层稳定容器高度，避免与底部操作区高度形成测量反馈循环
    const rootRef = useRef(null);
    const tableRef = useRef(null);
    const [rootHeight, setRootHeight] = useState(() => (typeof window === "undefined" ? 0 : window.innerHeight));
    const [area, setArea] = useState(null);
    const hasSnapshot = Boolean(snapshot?.online);
    useEffect(() => {
        const rootElement = rootRef.current;
        const tableElement = tableRef.current;
        if ((!rootElement && !tableElement) || typeof ResizeObserver === "undefined") return undefined;
        const observer = new ResizeObserver((entries) => {
            for (const entry of entries) {
                const { width, height } = entry.contentRect;
                if (entry.target === rootElement && height > 0) {
                    const nextHeight = Math.round(height);
                    setRootHeight(prev => (prev === nextHeight ? prev : nextHeight));
                } else if (entry.target === tableElement && width > 0 && height > 0) {
                    const nextWidth = Math.round(width);
                    const nextHeight = Math.round(height);
                    setArea(prev => (prev && prev.width === nextWidth && prev.height === nextHeight ? prev : { width: nextWidth, height: nextHeight }));
                }
            }
        });
        if (rootElement) observer.observe(rootElement);
        if (tableElement) observer.observe(tableElement);
        return () => observer.disconnect();
    }, [hasSnapshot]);
    const online = snapshot?.online;
    const now = useServerClock(online?.server_now_ms);
    const game = snapshot?.game;

    const hand = online?.hand || null;
    const last = online?.last_hand || null;
    // 下注入池动画：街道变化或一手结束时，上一状态里每个座位的下注飞向底池
    const streetKey = hand ? `${hand.hand_id}:${hand.street}` : last ? `${last.hand_id}:done` : "none";
    const currentBets = (hand?.players || []).filter(player => player.bet > 0).map(player => ({ seat_index: player.seat_index, amount: player.bet }));
    const [tracked, setTracked] = useState({ key: streetKey, bets: currentBets, ghosts: null });
    if (tracked.key !== streetKey) {
        const sameHand = tracked.key.split(":")[0] === streetKey.split(":")[0];
        setTracked({ key: streetKey, bets: currentBets, ghosts: sameHand && tracked.bets.length ? { id: tracked.key, items: tracked.bets } : null });
    } else if (JSON.stringify(tracked.bets) !== JSON.stringify(currentBets)) {
        setTracked(current => ({ ...current, bets: currentBets }));
    }

    if (!snapshot || !game || !online) return null;

    const readOnly = mode === "viewer" || mode === "readonly";
    const settled = game.status === "settled";
    const showingResult = !hand && Boolean(last?.result) && game.status === "active";
    const tableView = hand || (showingResult || settled ? last : null);
    const actor = snapshot.seats.find(seat => seat.id === actorSeatId);
    const actorStatus = actor?.status || snapshot.actor_status;
    const players = new Map((tableView?.players || []).map(player => [player.seat_id, player]));
    const seatNames = new Map(snapshot.seats.map(seat => [seat.id, seat.name || `座位 ${seat.seat_index + 1}`]));
    const myPlayer = actor ? players.get(actor.id) : null;
    const legal = hand?.legal_actions;
    const paused = Boolean(online.paused);
    const myTurn = Boolean(legal) && !readOnly && !actor?.leave_requested && !settled;
    const timeoutMs = Number(online.action_timeout_seconds) * 1000;
    // 暂停时倒计时停在暂停那一刻
    const clockNow = paused && online.paused_at_ms ? online.paused_at_ms : now;
    const remaining = hand?.action_deadline_ms ? Math.max(0, hand.action_deadline_ms - clockNow) : null;
    const currentSeat = hand ? snapshot.seats.find(seat => seat.id === hand.current_seat_id) : null;
    const result = showingResult || settled ? last?.result : null;

    const canSit = !readOnly && !settled && actorStatus === "spectator" && !actorSeatId && (game.guest_can_sit || canManage || snapshot.actor_user_linked);
    const inCurrentHand = Boolean(hand && actor && hand.players.some(player => player.seat_id === actor.id));
    const rebuyRequests = online.rebuy_requests || [];
    const myRebuyRequest = rebuyRequests.find(request => request.seat_id === actorSeatId);
    const canRequestRebuy = !readOnly && game.status === "active" && actor && !actor.is_bot && actor.status !== "empty" && Number(actor.current_stack) === 0 && !inCurrentHand && !myRebuyRequest;
    const votableRequests = readOnly ? [] : rebuyRequests.filter(request => request.viewer_can_vote);
    const canRejoin = !readOnly && actor?.status === "left" && Number(actor.current_stack) > 0 && !settled;
    const canSitOut = !readOnly && game.status === "active" && actor && ["seated", "waiting"].includes(actor.status) && !actor.leave_requested;
    const canStand = !readOnly && !settled && actor && !inCurrentHand;
    const canCancelSitOut = !readOnly && game.status === "active" && actor?.status === "seated" && Boolean(actor.leave_requested);
    const canPause = canManage && !readOnly && game.status === "active";
    const manageSeats = canManage && !readOnly && !settled;
    const canEndGame = canManage && !readOnly && game.status === "active";

    const send = async (command, payload = {}, successText = "") => {
        if (busy) return false;
        setBusy(true);
        setNotice(null);
        try {
            await onCommand(command, payload);
            if (successText) setNotice({ severity: "success", text: successText });
            return true;
        } catch (requestError) {
            setNotice({ severity: "error", text: requestError?.response?.data?.error || "操作失败，请稍后重试。" });
            return false;
        } finally {
            setBusy(false);
        }
    };
    const act = (action, amount) => send("act", amount == null ? { action } : { action, amount });
    const copyInvite = async () => {
        try {
            await navigator.clipboard.writeText(inviteUrl);
            setNotice({ severity: "success", text: "邀请链接已复制，发给朋友打开就能入座。" });
        } catch {
            window.prompt("复制邀请链接", inviteUrl);
        }
    };

    const rotateInvite = async () => {
        try {
            await onRotateInvite();
            setNotice({ severity: "success", text: "已换新邀请链接，旧链接失效。" });
        } catch (requestError) {
            setNotice({ severity: "error", text: requestError?.response?.data?.error || "换链接失败，请稍后重试。" });
        }
    };

    // 牌桌舞台：电脑宽屏下限制宽高比，不让牌桌拉得过宽；手机横屏保持铺满
    const stage = area
        ? { width: landscape ? area.width : Math.min(area.width, Math.round(area.height * 1.9)), height: area.height }
        : null;
    const aspect = stage ? stage.width / stage.height : null;
    const wide = aspect != null ? aspect > 1.25 : landscape;
    // 用外层整页容器高度扣除常规顶栏与底部操作区后的剩余高度判定紧凑档，彻底断开 tableRef ↔ dockHeight 反馈抖动
    const nonShortChromeHeight = landscape ? (40 + 78) : (50 + (dockRow ? 128 : 178));
    const nonShortTableHeight = rootHeight > 0 ? rootHeight - nonShortChromeHeight : null;
    const shortLandscape = landscape && (nonShortTableHeight != null ? nonShortTableHeight < 360 : true);
    const shortPortrait = !landscape && Boolean(nonShortTableHeight != null && nonShortTableHeight < 480);
    const crowded = snapshot.seats.length >= 7;
    // 桌心面板宽度限制，避免压住左右两侧座位
    const panelWidth = shortLandscape ? 290 : landscape ? 340 : (crowded ? 210 : 236);
    // 以 iPhone 竖屏（约 390×540 牌桌区）为 1 倍，大屏最多放大到 2.1 倍；手机矮横屏/矮竖屏/多人桌按实际高度缩放，避免座位与桌心重叠
    const scale = stage
        ? (shortLandscape
            ? Math.max(0.6, Math.min(0.86, stage.height / 340))
            : !landscape
                ? Math.max(0.65, Math.min(2.1, Math.min(stage.width / 390, stage.height / 520) * (crowded ? 0.82 : 1)))
                : Math.max(1, Math.min(2.1, stage.width / 390, stage.height / 540)))
        : 1;
    // 公共牌在宽屏上再放大一些，作为全桌视觉中心；极矮横屏/多人竖屏适度缩小避免碰到座位
    const boardScale = shortLandscape
        ? Math.max(0.68, Math.min(0.9, (stage?.height || 210) / 295))
        : !landscape && (shortPortrait || crowded)
            ? Math.max(0.75, Math.min(0.92, (stage?.height || 400) / 480))
            : (wide && !landscape && scale > 1.15 ? scale * 1.25 : scale);
    const CENTER = { x: 50, y: shortLandscape ? 50 : wide ? 49 : 48 };
    // 公共牌区域像素半宽/半高（下注筹码避让）与桌心面板实际安全区（覆盖等待开局、对局中、结算三态，供座位包围盒避让）
    const boardCard = shortLandscape ? 24 : (!landscape && (shortPortrait || snapshot.seats.length >= 6)) ? 32 : landscape ? 32 : 42;
    const boardCardsWidth = boardCard * 5 + 16;
    const boardCardsHeight = boardCard * 1.469;
    const boardBox = { halfWidth: (boardCardsWidth * boardScale) / 2, halfHeight: ((boardCardsHeight + 30) * boardScale) / 2 };
    const centerUnscaled = game.status === "waiting"
        ? (shortLandscape
            ? { width: Math.min(panelWidth, 272), height: canManage && !readOnly ? 54 : 44 }
            : { width: panelWidth, height: canManage && !readOnly ? 136 : 96 })
        : result
            ? (shortLandscape
                ? { width: panelWidth, height: boardCardsHeight + 42 }
                : { width: Math.max(boardCardsWidth, panelWidth), height: boardCardsHeight + (landscape ? 76 : 116) })
            : {
                width: Math.max(boardCardsWidth, shortLandscape ? 200 : 216),
                height: boardCardsHeight + (shortLandscape ? 40 : 58),
            };
    const centerBox = { halfWidth: (centerUnscaled.width * boardScale) / 2, halfHeight: (centerUnscaled.height * boardScale) / 2 };
    const anchorIndex = actor && actor.status !== "empty" ? actor.seat_index : 0;
    const positions = seatPositions(snapshot.seats.length, anchorIndex, {
        landscape: wide,
        compact: shortLandscape,
        scale,
        centerY: CENTER.y,
        ...(aspect ? { aspect, size: stage, board: boardBox, centerBox } : {}),
    });
    const roleOf = (seat) => {
        if (!tableView) return [];
        const roles = [];
        if (seat.seat_index === tableView.button_seat_index) roles.push("D");
        if (seat.id === tableView.small_blind_seat_id) roles.push("SB");
        if (seat.id === tableView.big_blind_seat_id) roles.push("BB");
        return roles;
    };
    const lastActionOf = (seat) => {
        if (!hand) return null;
        // 短牌前注人人都交，不占座位气泡（底池里已含）
        const actions = hand.actions.filter(action => action.seat_id === seat.id && action.street === hand.street && !["uncalled_return", "ante"].includes(action.type));
        return actions[actions.length - 1] || null;
    };
    // 输光的电脑留在座位上（不上桌），由创建者选择补码或移走
    const isBustedBot = (seat) => seat.is_bot && seat.status === "left" && Number(seat.current_stack) === 0 && !seat.leave_requested;
    const rebuyBot = (seat) => send("rebuy_bot", { seatId: seat.id }, `${seat.name} 已补码 ${numberText(game.initial_stack)}，下一手上桌。`);
    // 有输光的电脑时服务端不发下一手，必须由创建者先选补码或移走
    const bustedBots = !settled ? snapshot.seats.filter(isBustedBot) : [];
    const pendingBotDecision = manageSeats && bustedBots.length > 0;
    const seatOptions = (seat) => {
        if (seat.status === "empty") {
            const options = [];
            if (canSit) options.push({ key: "sit", label: "坐这里", icon: <EventSeatOutlinedIcon fontSize="small" />, run: () => send("sit_down", { seatIndex: seat.seat_index }, "已坐下，下一手开始发牌。") });
            if (manageSeats) ["easy", "normal", "hard"].forEach(level => options.push({ key: level, label: `加电脑 · ${BOT_LEVEL_LABELS[level]}`, hint: BOT_LEVEL_HINTS[level], icon: <SmartToyOutlinedIcon fontSize="small" />, run: () => send("add_bot", { level, seatIndex: seat.seat_index }) }));
            return options;
        }
        if (!manageSeats) return [];
        if (isBustedBot(seat)) return [
            { key: "rebuy", label: `补码 ${numberText(game.initial_stack)}，接着打`, icon: <SavingsOutlinedIcon fontSize="small" />, run: () => rebuyBot(seat) },
            { key: "remove", label: "移走电脑", icon: <PersonRemoveOutlinedIcon fontSize="small" />, run: () => send("remove_bot", { seatId: seat.id }, "电脑已离开。") },
        ];
        if (seat.is_bot && !seat.leave_requested) {
            const inHand = Boolean(hand?.players?.some(player => player.seat_id === seat.id));
            return [{ key: "remove", label: inHand ? "这手打完后移除电脑" : "移除电脑", icon: <PersonRemoveOutlinedIcon fontSize="small" />, run: () => send("remove_bot", { seatId: seat.id }, inHand ? "这手打完后电脑离开。" : "电脑已离开。") }];
        }
        if (!seat.is_bot && seat.id !== actorSeatId && !hand?.players?.some(player => player.seat_id === seat.id)) {
            return [{ key: "kick", label: `请 ${seat.name} 离座`, icon: <PersonRemoveOutlinedIcon fontSize="small" />, run: () => send("kick_player", { seatId: seat.id }) }];
        }
        return [];
    };
    const openSeat = (event, seat) => {
        const options = seatOptions(seat);
        if (options.length === 1 && options[0].key === "sit") { options[0].run(); return; }
        if (options.length) setSeatMenu({ anchor: event.currentTarget, seat, options });
    };
    const emptyLabel = canSit && manageSeats ? "坐下/电脑" : canSit ? "坐下" : "加电脑";

    let statusLine = "";
    if (game.status === "waiting") statusLine = "";
    else if (settled) statusLine = "牌局已结束";
    else if (paused) statusLine = "已暂停";
    else if (hand) {
        const name = currentSeat ? seatNames.get(currentSeat.id) : "";
        statusLine = myTurn ? "轮到你了" : currentSeat ? (currentSeat.is_bot ? `${name} 思考中…` : `等 ${name} 行动`) : "发牌中…";
    } else if (online.waiting_reason === "bot_decision") statusLine = manageSeats ? "先决定输光的电脑补码还是移走" : "等创建者处理输光的电脑";
    else if (online.waiting_reason === "need_players") statusLine = "至少需要两名可上桌的玩家";
    else if (online.waiting_reason === "need_human") statusLine = "每桌至少需要一名真人在座";
    else if (!showingResult) statusLine = canEndGame ? "点击「下一手」继续" : "等待房主开始下一手";
    // 输光后补码：本手已结束就把底部换成补码面板（否则结果一直显示、按钮出不来）
    const showRebuyPanel = !hand && Boolean(canRequestRebuy || myRebuyRequest);
    const otherHumans = snapshot.seats.filter(seat => seat.id !== actorSeatId && !seat.is_bot && seat.participant_id && ["seated", "waiting"].includes(seat.status)).length;
    // 发不了下一手时，结果框说明原因，不再写“正在发下一手…”
    const blockedText = hand || !online.waiting_reason ? ""
        : showRebuyPanel ? "你的筹码输光了，补码后接着打"
        : online.waiting_reason === "bot_decision" ? (manageSeats ? "先决定输光的电脑补码还是移走，才发下一手" : `等创建者决定 ${bustedBots.map(seat => seatNames.get(seat.id)).join("、")} 补码还是移走`)
        : online.waiting_reason === "need_human" ? "每桌至少需要一名真人在座，有人坐下才发下一手"
        : "至少需要两名有筹码的玩家，才发下一手";
    // 结果框底部：等待原因或房主“下一手 / 结束本场”操作。横屏时结果框会碰到自己的座位，挪到底部操作区
    // 房主（无论是否在座）一手结束后手动选择“下一手”或“结束本场”；有开局障碍或暂停时不显示“下一手”
    const canDealNow = canEndGame && showingResult && !blockedText && !paused;
    const resultButtonSx = { flexShrink: 0, minWidth: 0, height: 26, px: 1.2, py: 0, fontSize: 12.5, fontWeight: 900, lineHeight: 1, whiteSpace: "nowrap" };
    const resultFooter = <Stack direction={landscape ? "row" : "column"} spacing={landscape ? 1.25 : 0.6} alignItems="center" justifyContent="center" sx={{ mt: 0.2 }}>
        {blockedText ? <Typography sx={{ color: "#fde68a", fontSize: 11.5, fontWeight: 800 }}>{blockedText}</Typography>
            : paused ? <Typography sx={{ color: "rgba(255,255,255,.75)", fontSize: 11.5 }}>已暂停，继续后再发下一手</Typography>
            : !canEndGame && <Typography sx={{ color: "rgba(255,255,255,.75)", fontSize: 11.5 }}>等待房主开始下一手</Typography>}
        {canEndGame && <Stack direction="row" spacing={0.75}>
            {canDealNow && <Button size="small" variant="contained" color="warning" startIcon={<PlayArrowIcon sx={{ fontSize: "17px !important" }} />} onClick={() => send("deal_next_hand")} disabled={busy} data-guide="result-next-hand" sx={{ ...resultButtonSx, "& .MuiButton-startIcon": { mr: 0.3 } }}>下一手</Button>}
            <Button size="small" variant="outlined" startIcon={<StopCircleOutlinedIcon sx={{ fontSize: "15px !important" }} />} onClick={() => setDialog("end")} disabled={busy} data-guide="result-end-game" sx={{ ...resultButtonSx, "& .MuiButton-startIcon": { mr: 0.4 }, color: "#fecaca", borderColor: "rgba(254,202,202,.55)", "&:hover": { borderColor: "#fecaca", bgcolor: "rgba(254,202,202,.08)" } }}>结束本场</Button>
        </Stack>}
    </Stack>;

    const shortDeck = isShortDeck(game);
    const subtitle = [shortDeck ? "短牌" : null, stakesText(game), tableView ? `第 ${tableView.hand_number} 手` : null, hand ? STREET_LABELS[hand.street] : null].filter(Boolean).join(" · ");
    const myCards = myPlayer?.hole || null;
    const myHandName = myCards && !myPlayer.folded ? currentHandName([...myCards, ...(tableView?.board || [])], game.game_variant) : "";
    const myChange = myPlayer && result ? Number(myPlayer.stack) - Number(myPlayer.starting_stack) : null;
    const boardSize = shortLandscape ? "xs" : (!landscape && (shortPortrait || snapshot.seats.length >= 6)) ? "sm" : landscape ? "sm" : "md";
    const dockCardSize = shortLandscape ? "sm" : landscape ? "md" : dockRow ? "xl" : (shortPortrait ? "md" : "lg");
    const headerHeight = shortLandscape ? 34 : landscape ? 40 : 50;
    // 底部操作区固定高度：轮不轮到自己都一样高，牌桌不会被上下推拉
    const dockHeight = shortLandscape ? 62 : landscape ? 78 : dockRow ? 128 : (shortPortrait ? 148 : 178);
    // 紧凑横屏与矮屏下隐藏桌面底部水印，避免与自己座位或桌心面板重叠
    const showWatermark = !landscape && !shortPortrait && Boolean(stage && stage.height >= 480);
    const winners = result ? Object.entries(result.payouts || {}).filter(([, amount]) => amount > 0) : [];
    const winningCards = new Set(winners.flatMap(([seatId]) => result.hands?.[seatId]?.cards || []));
    // 结果框按赢家合并：同一人赢主池和边池只写一行；只有自己有资格的边池（退回）不算
    const resultPots = result ? result.pots.filter(pot => pot.winners.length && !(pot.eligible_seat_ids.length === 1 && !result.uncontested)) : [];
    const resultWinners = [];
    resultPots.forEach(pot => pot.winners.forEach(winner => {
        const found = resultWinners.find(item => item.seatId === winner.seat_id);
        if (found) found.amount += winner.amount;
        else resultWinners.push({ seatId: winner.seat_id, amount: winner.amount });
    }));
    const resultPotTotal = resultPots.reduce((sum, pot) => sum + pot.amount, 0);

    const menuItems = [
        { key: "history", label: "行动记录", icon: <HistoryIcon fontSize="small" />, run: () => setDialog("history") },
        { key: "stats", label: "本桌战绩", icon: <BarChartIcon fontSize="small" />, run: () => setDialog("stats") },
        last?.result && { key: "last", label: "上一手回顾", icon: <HistoryToggleOffIcon fontSize="small" />, run: () => setDialog("last") },
        { key: "help", label: "怎么玩", icon: <HelpOutlineOutlinedIcon fontSize="small" />, run: () => setHelp({ open: true, tab: "play" }) },
        { key: "bots", label: "电脑怎么出牌？", icon: <SmartToyOutlinedIcon fontSize="small" />, run: () => setHelp({ open: true, tab: "bots" }), guide: "bot-help" },
        inviteUrl && !readOnly && !settled && { key: "copy", label: "复制邀请链接", icon: <ContentCopyIcon fontSize="small" />, run: copyInvite },
        canManage && onRotateInvite && !readOnly && !settled && { key: "rotate", label: "换一个邀请链接", icon: <RestartAltOutlinedIcon fontSize="small" />, run: rotateInvite },
        canManage && !readOnly && !settled && { key: "settings", label: "牌桌设置", icon: <SettingsOutlinedIcon fontSize="small" />, run: () => setDialog("settings") },
        canCancelSitOut && { key: "cancel_leave", label: "取消暂离", icon: <EventSeatOutlinedIcon fontSize="small" />, run: () => send("cancel_leave", {}, "已取消暂离。") },
        canSitOut && { key: "leave", label: "暂离", icon: <PauseIcon fontSize="small" />, run: () => send("leave", {}, inCurrentHand ? "本手结束后暂离，轮到你时自动过牌/弃牌。" : "已暂离，座位和筹码保留。") },
        canStand && { key: "stand", label: "站起观战", icon: <LogoutIcon fontSize="small" />, run: () => send("stand_up") },
        canEndGame && { key: "end", label: "结束牌局", icon: <StopCircleOutlinedIcon fontSize="small" sx={{ color: "#c2410c" }} />, run: () => setDialog("end"), danger: true },
    ].filter(Boolean);

    return <Box ref={rootRef} data-guide="online-table" sx={{
        ...fullViewportHeight(),
        position: "relative", display: "flex", flexDirection: "column", overflow: "hidden",
        background: "radial-gradient(ellipse at 50% 40%, #12423d 0%, #0a2b28 60%, #061a18 100%)",
        paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)",
        userSelect: "none", WebkitTapHighlightColor: "transparent",
    }}>
        {/* 顶栏 */}
        <Stack data-guide="online-header" direction="row" alignItems="center" spacing={0.5} sx={{ px: 0.5, minHeight: headerHeight, bgcolor: "rgba(0,0,0,.28)", flex: "0 0 auto" }}>
            {onBack && <IconButton size={shortLandscape ? "small" : "medium"} aria-label="返回" onClick={onBack} sx={{ color: "#fff" }}><ArrowBackIcon fontSize={shortLandscape ? "small" : "medium"} /></IconButton>}
            <Box sx={{ flex: 1, minWidth: 0, pl: onBack ? 0 : 1 }}>
                <Typography noWrap sx={{ color: "#fff", fontWeight: 900, fontSize: shortLandscape ? 13 : landscape ? 14 : 15.5 }}>{game.name}</Typography>
                {!landscape && <Typography noWrap sx={{ color: "rgba(255,255,255,.7)", fontSize: 11.5 }}>{subtitle}</Typography>}
            </Box>
            {landscape && <Typography noWrap sx={{ color: "rgba(255,255,255,.75)", fontSize: shortLandscape ? 11.5 : 12, mr: 0.5, maxWidth: "48%" }}>{subtitle}</Typography>}
            {canPause && <IconButton size={shortLandscape ? "small" : "medium"} data-guide="pause" aria-label={paused ? "继续" : "暂停"} onClick={() => send(paused ? "resume_game" : "pause_game")} disabled={busy} sx={{ color: "#fff" }}>{paused ? <PlayArrowIcon fontSize={shortLandscape ? "small" : "medium"} /> : <PauseIcon fontSize={shortLandscape ? "small" : "medium"} />}</IconButton>}
            <IconButton size={shortLandscape ? "small" : "medium"} aria-label="牌桌菜单" onClick={event => setMenuAnchor(event.currentTarget)} sx={{ color: "#fff" }}><MoreVertIcon fontSize={shortLandscape ? "small" : "medium"} /></IconButton>
        </Stack>

        {/* 牌桌 */}
        <Box ref={tableRef} data-guide="online-seats" sx={{ flex: 1, minHeight: 0, position: "relative" }}>
            <Box sx={{ position: "absolute", top: 0, bottom: 0, left: "50%", transform: "translateX(-50%)", width: stage ? stage.width : "100%" }}>
            <Box sx={{
                position: "absolute",
                ...(wide ? { top: "13%", bottom: "13%", left: "9%", right: "9%" } : { top: "9%", bottom: "9%", left: "12%", right: "12%" }),
                borderRadius: "999px",
                border: `${Math.round((landscape ? 8 : 10) * scale)}px solid #4a2f1b`,
                boxShadow: "inset 0 0 0 2px rgba(255,255,255,.08), inset 0 0 40px rgba(0,0,0,.45), 0 10px 30px rgba(0,0,0,.55), 0 0 0 2px #2b1a0e",
                background: "radial-gradient(ellipse at 50% 42%, #1c9a80 0%, #12715f 55%, #0c5446 100%)",
            }}>
                {showWatermark && <Typography data-guide="table-watermark" sx={{ position: "absolute", left: "50%", transform: "translateX(-50%)", bottom: wide ? "14%" : "20%", whiteSpace: "nowrap", textAlign: "center", color: "rgba(255,255,255,.12)", fontWeight: 900, letterSpacing: 4 * scale, fontSize: (landscape ? 12 : 13) * scale, pointerEvents: "none" }}>{shortDeck ? "SCOREHUB SHORT DECK" : "SCOREHUB HOLD'EM"}</Typography>}
            </Box>

            {/* 桌心：底池、公共牌、状态、结果 */}
            <Box data-guide="online-board" sx={{ position: "absolute", left: "50%", top: `${CENTER.y}%`, transform: `translate(-50%, -50%) scale(${boardScale})`, zIndex: 2, display: "flex", flexDirection: "column", alignItems: "center", gap: shortLandscape ? 0.25 : shortPortrait ? 0.4 : landscape ? 0.4 : 0.8, width: "max-content", maxWidth: `calc(${wide ? 54 : 68}% / ${boardScale})` }}>
                {game.status === "waiting" ? (shortLandscape ? <Box sx={{ textAlign: "center", px: 1.1, py: 0.5, borderRadius: "11px", bgcolor: "rgba(0,0,0,.36)", maxWidth: 272, boxSizing: "border-box" }}>
                    <Stack direction="row" spacing={0.8} alignItems="center" justifyContent="center">
                        <Typography sx={{ color: "#fff", fontWeight: 900, fontSize: 13.5, lineHeight: 1.2, whiteSpace: "nowrap" }}>等待开局</Typography>
                        {canManage && !readOnly && <>
                            {inviteUrl && <Button size="small" variant="outlined" startIcon={<ContentCopyIcon sx={{ fontSize: "14px !important" }} />} onClick={copyInvite} sx={{ ...resultButtonSx, height: 24, px: 1, fontSize: 12, color: "#fff", borderColor: "rgba(255,255,255,.5)", "& .MuiButton-startIcon": { mr: 0.35 } }}>邀请</Button>}
                            <Button size="small" variant="contained" color="warning" startIcon={<PlayArrowIcon sx={{ fontSize: "16px !important" }} />} disabled={busy} onClick={() => send("start_game")} sx={{ ...resultButtonSx, height: 24, px: 1.1, fontSize: 12, "& .MuiButton-startIcon": { mr: 0.3 } }}>开始第一手</Button>
                        </>}
                    </Stack>
                    <Typography noWrap sx={{ mt: 0.3, color: "rgba(255,255,255,.82)", fontSize: 11, lineHeight: 1.25 }}>
                        {canManage ? "点空座「+」加电脑或邀请朋友，至少两人即可开局" : "等创建者开始第一手"}
                    </Typography>
                </Box> : <Box sx={{ textAlign: "center", px: 1.2, py: 1.1, borderRadius: "14px", bgcolor: "rgba(0,0,0,.32)", maxWidth: panelWidth, boxSizing: "border-box" }}>
                    <Typography sx={{ color: "#fff", fontWeight: 900, fontSize: 16 }}>等待开局</Typography>
                    <Typography sx={{ mt: 0.4, color: "rgba(255,255,255,.82)", fontSize: 12.5, lineHeight: 1.6 }}>
                        {canManage ? "点空座位「+」加电脑，或复制链接邀请朋友；至少两人（含一名真人）就能开始。" : "等创建者开始第一手。"}
                    </Typography>
                    {canManage && !readOnly && <Stack direction="row" spacing={0.8} justifyContent="center" sx={{ mt: 1.1 }}>
                        {inviteUrl && <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} onClick={copyInvite} sx={{ color: "#fff", borderColor: "rgba(255,255,255,.5)", fontWeight: 800 }}>邀请</Button>}
                        <Button size="small" variant="contained" color="warning" startIcon={<PlayArrowIcon />} disabled={busy} onClick={() => send("start_game")} sx={{ fontWeight: 900 }}>开始第一手</Button>
                    </Stack>}
                </Box>) : <>
                    {tableView && !result && <Box sx={{ px: shortLandscape ? 0.9 : 1.2, py: shortLandscape ? 0.1 : 0.2, borderRadius: "12px", bgcolor: "rgba(0,0,0,.35)", color: "#fff", fontSize: shortLandscape ? 11.5 : 12.5, lineHeight: shortLandscape ? 1.25 : undefined, fontWeight: 800 }}>
                        底池 <Box component="span" sx={{ color: "#fcd34d", fontSize: shortLandscape ? 13.5 : 15, fontWeight: 900 }}>{numberText(tableView.pot_total)}</Box>
                    </Box>}
                    <Stack direction="row" spacing={0.5}>
                        {[0, 1, 2, 3, 4].map(index => {
                            const card = tableView?.board?.[index];
                            return <PlayingCard key={card || `empty${index}`} card={card} size={boardSize} animate={Boolean(card)} delay={card ? Math.max(0, index - 2) * 110 : 0} highlight={Boolean(card) && winningCards.has(card)} />;
                        })}
                    </Stack>
                    {result ? <Box data-guide="online-result" sx={{ textAlign: "center", px: shortLandscape ? 1 : 1.1, py: shortLandscape ? 0.3 : shortPortrait ? 0.35 : 0.6, borderRadius: "10px", bgcolor: "rgba(0,0,0,.45)", maxWidth: panelWidth, boxSizing: "border-box" }}>
                        {shortLandscape ? <>
                            <Typography noWrap sx={{ color: "#fff", fontSize: 11.5, fontWeight: 800, lineHeight: 1.3 }}>
                                底池 {numberText(resultPotTotal)} · {resultWinners.map(w => `${seatNames.get(w.seatId)} 赢 ${numberText(w.amount)}${result.hands?.[w.seatId]?.name ? `(${result.hands[w.seatId].name})` : ""}`).join(" / ")}
                            </Typography>
                            {myChange !== null && <Typography noWrap sx={{ fontSize: 11.5, fontWeight: 900, lineHeight: 1.25, color: myChange > 0 ? "#86efac" : myChange < 0 ? "#fca5a5" : "rgba(255,255,255,.85)" }}>你本手 {signedText(myChange)}，剩 {numberText(myPlayer.stack)}</Typography>}
                        </> : <>
                            <Typography sx={{ color: "rgba(255,255,255,.75)", fontSize: 11.5 }}>底池 {numberText(resultPotTotal)}{resultPots.length > 1 ? `（含主池和 ${resultPots.length - 1} 个边池）` : ""}</Typography>
                            {resultWinners.map(winner => <Typography key={winner.seatId} sx={{ color: "#fff", fontSize: 12.5, fontWeight: 800, lineHeight: 1.4 }}>
                                {seatNames.get(winner.seatId)} 赢 {numberText(winner.amount)}{result.hands?.[winner.seatId]?.name ? `（${result.hands[winner.seatId].name}）` : ""}
                            </Typography>)}
                            {result.uncontested && !shortPortrait && <Typography sx={{ color: "rgba(255,255,255,.75)", fontSize: 11.5 }}>其他人都弃牌，赢家不用亮牌</Typography>}
                            {myChange !== null && <Typography sx={{ mt: 0.2, fontSize: 12.5, fontWeight: 900, color: myChange > 0 ? "#86efac" : myChange < 0 ? "#fca5a5" : "rgba(255,255,255,.85)" }}>你本手 {signedText(myChange)}，剩 {numberText(myPlayer.stack)}</Typography>}
                            {showingResult && !landscape && resultFooter}
                        </>}
                    </Box> : statusLine && <Typography data-guide="online-status" sx={{ px: 1, borderRadius: "10px", color: myTurn ? "#fde68a" : "rgba(255,255,255,.9)", fontWeight: 900, fontSize: shortLandscape ? 11.5 : landscape ? 12.5 : 13.5, lineHeight: shortLandscape ? 1.25 : undefined, textAlign: "center", textShadow: "0 1px 2px rgba(0,0,0,.5)" }}>
                        {statusLine}{hand && remaining != null && !paused && !currentSeat?.is_bot ? ` · ${Math.ceil(remaining / 1000)}s` : ""}
                    </Typography>}
                </>}
            </Box>

            {/* 本街下注 */}
            {hand && hand.players.filter(player => player.bet > 0).map(player => {
                const pos = positions.get(player.seat_index);
                if (!pos || pos.betHidden) return null;
                return <Box key={`${hand.hand_id}-${hand.street}-${player.seat_index}`} sx={{
                    position: "absolute", left: `${pos.betX}%`, top: `${pos.betY}%`, transform: `translate(-50%, -50%) scale(${scale})`, zIndex: 2,
                    "--fx": `${pos.x}%`, "--fy": `${pos.y}%`,
                    animation: "texasChipIn .35s ease-out both",
                    "@keyframes texasChipIn": { from: { left: "var(--fx)", top: "var(--fy)", opacity: 0 }, to: { opacity: 1 } },
                }}><ChipStack amount={player.bet} small={landscape || snapshot.seats.length > 6} /></Box>;
            })}
            {tracked.ghosts && tracked.ghosts.items.map(item => {
                const pos = positions.get(item.seat_index);
                return pos ? <FlyingChips key={`${tracked.ghosts.id}-${item.seat_index}`} from={pos.betHidden ? { x: pos.x, y: pos.y } : { x: pos.betX, y: pos.betY }} to={CENTER} amount={item.amount} scale={scale} /> : null;
            })}
            {showingResult && winners.map(([seatId, amount], index) => {
                const seat = snapshot.seats.find(item => String(item.id) === String(seatId));
                const pos = seat && positions.get(seat.seat_index);
                return pos ? <FlyingChips key={`${last.hand_id}-win-${seatId}`} from={CENTER} to={{ x: pos.x, y: pos.y }} amount={amount} delay={300 + index * 150} scale={scale} /> : null;
            })}

            {/* 座位 */}
            {snapshot.seats.map(seat => {
                const pos = positions.get(seat.seat_index);
                const isMe = seat.id === actorSeatId;
                const isCurrent = Boolean(hand) && hand.current_seat_id === seat.id && !paused;
                const options = seatOptions(seat);
                return <Box key={seat.id} sx={{ position: "absolute", left: `${pos.x}%`, top: `${pos.y}%`, transform: `translate(-50%, -50%) scale(${scale})`, zIndex: 4 }} data-guide={isMe ? "my-seat" : undefined}>
                    <TexasSeat
                        seat={seat}
                        player={players.get(seat.id)}
                        isMe={isMe}
                        isCurrent={isCurrent}
                        fraction={isCurrent && remaining != null ? remaining / timeoutMs : isCurrent ? 1 : null}
                        secondsLeft={isCurrent && remaining != null ? Math.ceil(remaining / 1000) : null}
                        roles={roleOf(seat)}
                        lastAction={lastActionOf(seat)}
                        revealResult={result}
                        handId={tableView?.hand_id}
                        showHole={!isMe}
                        landscape={landscape}
                        compact={shortLandscape}
                        cardsLeft={pos.x > 60}
                        clickable={options.length > 0}
                        emptyLabel={emptyLabel}
                        onClick={event => openSeat(event, seat)}
                    />
                </Box>;
            })}
            </Box>

            {/* 浮动提示 */}
            <Stack spacing={0.8} sx={{ position: "absolute", top: 6, left: 8, right: 8, zIndex: 20, alignItems: "center", pointerEvents: "none", "& > *": { pointerEvents: "auto", width: "100%", maxWidth: 460 } }}>
                {(notice || error) && <Alert severity={notice?.severity || "error"} onClose={() => setNotice(null)} sx={{ py: 0 }}>{notice?.text || error}</Alert>}
                {votableRequests.map(request => <Alert key={request.seat_id} severity="warning" sx={{ py: 0 }} action={<Stack direction="row" spacing={0.5}>
                    <Button color="inherit" size="small" disabled={busy} onClick={() => send("respond_rebuy", { seatId: request.seat_id, approve: false }, "已拒绝补码。")}>拒绝</Button>
                    <Button color="warning" variant="contained" size="small" disabled={busy} onClick={() => send("respond_rebuy", { seatId: request.seat_id, approve: true }, "已同意补码。")}>同意</Button>
                </Stack>}>
                    {seatNames.get(request.seat_id)} 输光了，申请补码 {numberText(request.amount)}（{request.approved_seat_ids.length}/{request.voter_seat_ids.length}）
                </Alert>)}
            </Stack>
        </Box>

        {/* 底部：我的手牌与操作（固定高度） */}
        <Box data-guide="my-hand" sx={{
            flex: "0 0 auto", height: dockHeight, boxSizing: "border-box", position: "relative", px: 1.2, py: landscape ? 0.6 : 1,
            display: "flex", flexDirection: "column", justifyContent: "center",
            bgcolor: "rgba(0,0,0,.35)", borderTop: "2px solid", borderTopColor: myTurn ? "#fbbf24" : "rgba(255,255,255,.08)",
            boxShadow: myTurn ? "0 -6px 24px rgba(251,191,36,.25)" : "none", transition: "box-shadow .3s, border-color .3s",
        }}>
            {myPlayer && !showRebuyPanel ? <Stack direction={dockRow ? "row" : "column"} spacing={dockRow ? 2 : 1} alignItems={dockRow ? "center" : "stretch"} sx={{ width: "100%", maxWidth: dockRow ? 920 : 520, mx: "auto" }}>
                <Stack direction="row" spacing={1.2} alignItems="center" sx={{ flex: dockRow ? "0 1 auto" : undefined, minWidth: dockRow ? 260 : 0 }}>
                    <MyHoleCards cards={myCards} folded={myPlayer.folded} handId={tableView?.hand_id} size={dockCardSize} />
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography noWrap sx={{ color: "#fde68a", fontWeight: 900, fontSize: shortLandscape ? 13 : landscape ? 14 : 16, lineHeight: shortLandscape ? 1.2 : undefined, minHeight: shortLandscape ? 16 : landscape ? 20 : 24 }}>{myHandName}</Typography>
                        <Typography noWrap sx={{ color: "rgba(255,255,255,.85)", fontSize: shortLandscape ? 11.5 : 12.5, lineHeight: shortLandscape ? 1.25 : undefined }}>筹码 <Box component="span" sx={{ color: "#fcd34d", fontWeight: 900 }}>{numberText(myPlayer.stack)}</Box>{myPlayer.bet ? ` · 本街 ${numberText(myPlayer.bet)}` : ""}</Typography>
                        <Typography noWrap sx={{ color: "rgba(255,255,255,.6)", fontSize: shortLandscape ? 11 : 11.5, lineHeight: shortLandscape ? 1.2 : undefined }}>
                            {result ? "本手结束" : myPlayer.folded ? "已弃牌，等下一手" : myPlayer.all_in ? "已全下，等待比牌" : myTurn ? `轮到你 · 剩 ${Math.ceil((remaining ?? 0) / 1000)} 秒` : actor?.leave_requested ? "本手后暂离，轮到你时自动过牌/弃牌" : "等其他人行动"}
                        </Typography>
                    </Box>
                    {canCancelSitOut && <Button size="small" variant="outlined" onClick={() => send("cancel_leave", {}, "已取消暂离。")} disabled={busy} sx={{ color: "#fde68a", borderColor: "rgba(253,230,138,.6)", whiteSpace: "nowrap" }}>取消暂离</Button>}
                </Stack>
                {/* 按钮区始终占位：不轮到自己时显示等待提示，高度不变 */}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    {myTurn
                        ? <ActionButtons legal={legal} hand={hand} disabled={busy || paused} onAct={act} landscape={landscape} />
                        : <Box sx={{ height: shortLandscape ? 42 : 46, borderRadius: "12px", border: "1px dashed rgba(255,255,255,.16)", display: "grid", placeItems: "center", color: "rgba(255,255,255,.55)", fontSize: shortLandscape ? 12.5 : 13, fontWeight: 800 }}>
                            {result ? (landscape && showingResult ? resultFooter : "本手结束") : myPlayer.folded ? "已弃牌" : myPlayer.all_in ? "已全下" : statusLine || "等其他人行动"}
                        </Box>}
                </Box>
            </Stack> : <Stack direction="row" spacing={1} alignItems="center" justifyContent="center" useFlexGap flexWrap="wrap">
                <Typography sx={{ color: "rgba(255,255,255,.82)", fontSize: 13, textAlign: "center" }}>
                    {settled ? "牌局已结束" : !actor ? (canSit ? "观战中：点空座位「+」坐下，下一手发牌；观战时看不到任何人的底牌" : "观战中（本桌仅允许登录用户坐下），看不到任何人的底牌")
                        : myRebuyRequest ? `已申请补码 ${numberText(myRebuyRequest.amount)}，等其他玩家同意（${myRebuyRequest.approved_seat_ids.length}/${myRebuyRequest.voter_seat_ids.length}）`
                        : canRequestRebuy ? (otherHumans ? `筹码输光了。补码 ${numberText(game.initial_stack)} 需要桌上其他 ${otherHumans} 位真人全部同意` : `筹码输光了。点「申请补码」再拿 ${numberText(game.initial_stack)} 筹码接着打`)
                        : actor.status === "left" ? "暂离中，座位和筹码保留"
                        : game.status === "waiting" ? "已入座，等待开局"
                        : "已入座，下一手开始发牌"}
                </Typography>
                {canRejoin && <Button variant="contained" color="warning" onClick={() => send("rejoin", {}, "已回到座位，下一手开始发牌。")} disabled={busy} sx={{ fontWeight: 900 }}>回到座位</Button>}
                {canRequestRebuy && <Button variant="contained" color="warning" onClick={() => send("request_rebuy", {}, "已提交补码申请。")} disabled={busy} sx={{ fontWeight: 900 }}>申请补码</Button>}
                {myRebuyRequest && <Button variant="outlined" onClick={() => send("cancel_rebuy", {}, "已撤回补码申请。")} disabled={busy} sx={{ color: "#fff", borderColor: "rgba(255,255,255,.5)" }}>撤回</Button>}
                {canCancelSitOut && <Button variant="outlined" onClick={() => send("cancel_leave", {}, "已取消暂离。")} disabled={busy} sx={{ color: "#fde68a", borderColor: "rgba(253,230,138,.6)" }}>取消暂离</Button>}
                {showingResult && landscape && resultFooter}
            </Stack>}
        </Box>

        {/* 菜单 */}
        <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
            {menuItems.map(item => <MenuItem key={item.key} data-guide={item.guide} onClick={() => {
                setMenuAnchor(null);
                item.run();
            }} sx={item.danger ? { color: "#c2410c" } : undefined}>
                <ListItemIcon>{item.icon}</ListItemIcon>{item.label}
            </MenuItem>)}
        </Menu>
        <Menu anchorEl={seatMenu?.anchor} open={Boolean(seatMenu)} onClose={() => setSeatMenu(null)}>
            {(seatMenu?.options || []).map(option => <MenuItem key={option.key} onClick={() => { setSeatMenu(null); option.run(); }}>
                <ListItemIcon>{option.icon}</ListItemIcon>
                <Box><Typography sx={{ fontSize: 14.5, fontWeight: 700 }}>{option.label}</Typography>{option.hint && <Typography sx={{ fontSize: 12, color: "#66758a" }}>{option.hint}</Typography>}</Box>
            </MenuItem>)}
        </Menu>

        {/* 覆盖层：暂停、结束 */}
        {paused && game.status === "active" && <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, top: headerHeight, zIndex: 24, bgcolor: "rgba(4,26,24,.7)", display: "grid", placeItems: "center", p: 2 }}>
            <Box sx={{ p: 2.5, borderRadius: "14px", bgcolor: "#fff", textAlign: "center", maxWidth: 340 }}>
                <PauseIcon sx={{ fontSize: 36, color: "#0d9488" }} />
                <Typography sx={{ fontWeight: 900, fontSize: 18 }}>牌局已暂停</Typography>
                <Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 13 }}>暂停期间倒计时冻结，电脑也不会行动。</Typography>
                {canPause ? <Button variant="contained" color="secondary" startIcon={<PlayArrowIcon />} onClick={() => send("resume_game")} disabled={busy} sx={{ mt: 2, fontWeight: 900 }}>继续</Button>
                    : <Typography sx={{ mt: 1.5, color: "#66758a", fontSize: 12.5 }}>等创建者点“继续”。</Typography>}
            </Box>
        </Box>}
        {settled && <Box sx={{ position: "absolute", left: 0, right: 0, bottom: 0, top: headerHeight, zIndex: 25, bgcolor: "rgba(4,26,24,.72)", display: "grid", placeItems: "center", p: 2 }}>
            <Box sx={{ p: 2.5, borderRadius: "14px", bgcolor: "#fff", textAlign: "center", maxWidth: 360 }}>
                <Typography sx={{ fontWeight: 900, fontSize: 18 }}>牌局已结束</Typography>
                <Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 13 }}>共打了 {last?.hand_number || 0} 手，每个人的输赢都在战绩里。</Typography>
                <Stack direction="row" spacing={1} justifyContent="center" sx={{ mt: 2 }}>
                    {onBack && <Button onClick={onBack}>返回</Button>}
                    <Button variant="contained" color="secondary" startIcon={<BarChartIcon />} onClick={() => setDialog("stats")}>查看战绩</Button>
                </Stack>
            </Box>
        </Box>}

        <HistoryDrawer open={dialog === "history"} onClose={() => setDialog("")} hand={hand} last={last} seatNames={seatNames} />
        <StatsDialog open={dialog === "stats"} onClose={() => setDialog("")} stats={snapshot.stats} />
        <LastHandDialog open={dialog === "last"} onClose={() => setDialog("")} last={last} seatNames={seatNames} actorSeatId={actorSeatId} />
        {canManage && <SettingsDialog open={dialog === "settings"} onClose={() => setDialog("")} game={game} online={online} onSend={(command, payload) => send(command, payload)} />}
        <EndDialog open={dialog === "end"} busy={busy} onClose={() => setDialog("")} onConfirm={async () => { if (await send("end_game")) setDialog(""); }} />
        {/* 电脑输光：创建者必须先选补码或移走，才发下一手（不能点外面关掉） */}
        <Dialog open={pendingBotDecision} fullWidth maxWidth="xs" disableEscapeKeyDown PaperProps={{ sx: { borderRadius: "14px" } }}>
            <DialogTitle sx={{ fontWeight: 900, display: "flex", alignItems: "center", gap: 1 }}><SmartToyOutlinedIcon color="primary" />{bustedBots.length > 1 ? `${bustedBots.length} 台电脑输光了` : "电脑输光了"}</DialogTitle>
            <DialogContent sx={{ pb: 1 }}>
                <Typography sx={{ color: "#33445a", fontSize: 14, lineHeight: 1.7 }}>补码就再给它 {numberText(game.initial_stack)} 筹码（计入它的买入）接着打；移走则空出座位。决定后才会发下一手。</Typography>
                <Stack spacing={1} sx={{ mt: 1.5 }}>
                    {bustedBots.map(seat => <Stack key={seat.id} direction="row" alignItems="center" spacing={1} sx={{ p: 1, borderRadius: "10px", bgcolor: "#f3f6fa" }}>
                        <Typography sx={{ flex: 1, minWidth: 0, fontWeight: 900, fontSize: 15 }} noWrap>{seatNames.get(seat.id)}</Typography>
                        <Button variant="outlined" color="inherit" disabled={busy} onClick={() => send("remove_bot", { seatId: seat.id }, `${seat.name} 已离开。`)}>移走</Button>
                        <Button variant="contained" disabled={busy} onClick={() => rebuyBot(seat)} sx={{ fontWeight: 900, whiteSpace: "nowrap" }}>补码 {numberText(game.initial_stack)}</Button>
                    </Stack>)}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, justifyContent: "space-between" }}>
                {last?.result ? <Button size="small" onClick={() => setDialog("last")}>先看上一手</Button> : <span />}
                {canEndGame && <Button size="small" color="error" onClick={() => setDialog("end")} disabled={busy}>不打了，结束本场</Button>}
            </DialogActions>
        </Dialog>
        <TexasHoldemOnlineHelpDialog open={help.open} tab={help.tab} variant={game.game_variant} onTabChange={tab => setHelp(current => ({ ...current, tab }))} onClose={() => setHelp(current => ({ ...current, open: false }))} onOpenGuide={onOpenGuide} />
        {!cardsReady && Boolean(online?.hand) && <Box sx={{ position: "absolute", inset: 0, zIndex: 40, bgcolor: "rgba(6,35,28,.88)", display: "grid", placeItems: "center" }}>
            <Stack alignItems="center" spacing={1.2}>
                <CircularProgress sx={{ color: "#fde68a" }} />
                <Typography sx={{ color: "rgba(255,255,255,.9)", fontSize: 13.5, fontWeight: 800 }}>正在加载牌面…</Typography>
            </Stack>
        </Box>}
    </Box>;
}
