import { Box, ButtonBase, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import PlayingCard from "../PlayingCard";
import { actionBubble, numberText } from "./texasOnlineText";

// 头像外圈倒计时（SVG 圆环，不重挂头像，避免轮到谁时头像闪烁）
function TimerRing({ size, fraction, thinking }) {
    const stroke = 3.5;
    const r = (size - stroke) / 2;
    const length = 2 * Math.PI * r;
    const color = thinking ? "#a5b4fc" : fraction < 0.3 ? "#f97316" : "#34d399";
    return <Box component="svg" width={size} height={size} sx={{ position: "absolute", inset: 0, transform: "rotate(-90deg)", pointerEvents: "none" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(0,0,0,.35)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={length} strokeDashoffset={length * (1 - Math.max(0, Math.min(1, fraction)))}
            style={{ transition: "stroke-dashoffset .25s linear, stroke .3s" }} />
    </Box>;
}

function RoleBadge({ role }) {
    const dealer = role === "D";
    return <Box sx={{
        minWidth: dealer ? 17 : 22, height: 17, px: dealer ? 0 : 0.35, borderRadius: dealer ? "50%" : "9px",
        bgcolor: dealer ? "#fff" : "#1d4ed8", color: dealer ? "#111827" : "#fff",
        border: dealer ? "1.5px solid #d4a017" : "1px solid rgba(255,255,255,.7)",
        fontSize: 9.5, fontWeight: 900, lineHeight: 1, display: "grid", placeItems: "center", boxShadow: "0 1px 3px rgba(0,0,0,.4)",
    }}>{role}</Box>;
}

const pop = {
    animation: "texasPop .28s ease-out both",
    "@keyframes texasPop": { from: { opacity: 0, transform: "scale(.6)" }, to: { opacity: 1, transform: "scale(1)" } },
};

export default function TexasSeat({
    seat, player, isMe, isCurrent, fraction, secondsLeft, roles, lastAction, revealResult, handId,
    showHole = true, landscape = false, compact = false, cardsLeft = false, onClick, clickable, emptyLabel,
}) {
    const avatar = compact ? 34 : landscape ? 38 : 42;
    const empty = seat.status === "empty";
    const folded = Boolean(player?.folded);
    const winAmount = revealResult?.payouts?.[seat.id] || 0;
    const handName = revealResult?.hands?.[seat.id]?.name;
    const revealed = Array.isArray(player?.hole) && player.hole.length > 0;
    // 看结果时用座位的实时筹码（手末已落库；补码后立即显示新筹码）
    const stack = player && !revealResult ? player.stack : seat.current_stack;
    const bubble = lastAction ? actionBubble(lastAction) : null;
    const away = seat.status === "left";
    // 本手已结束（在看结果）且已输光离座：显示“输光”，不再停在“全下”
    const bustedAfterHand = Boolean(revealResult) && away && Number(seat.current_stack) === 0 && !seat.rebuy_requested_at;
    const statusText = bustedAfterHand ? "输光"
        : folded ? "弃牌"
        : player?.all_in ? "全下"
        : seat.status === "waiting" ? "下一手入座"
        : away ? (seat.rebuy_requested_at ? "申请补码" : Number(seat.current_stack) === 0 ? "输光" : "暂离")
        : seat.leave_requested ? (seat.is_bot ? "本手后离开" : "本手后暂离")
        : "";

    if (empty) {
        return <ButtonBase onClick={onClick} disabled={!clickable} aria-label={`${seat.seat_index + 1} 号空座位`} sx={{ flexDirection: "column", borderRadius: "12px", p: compact ? 0.2 : 0.4 }}>
            <Box sx={{ width: avatar, height: avatar, borderRadius: "50%", display: "grid", placeItems: "center", border: "1.5px dashed rgba(255,255,255,.55)", bgcolor: clickable ? "rgba(255,255,255,.12)" : "rgba(0,0,0,.12)", color: "rgba(255,255,255,.85)" }}>
                {clickable ? <AddIcon fontSize="small" /> : <Typography sx={{ fontSize: 12, fontWeight: 800 }}>{seat.seat_index + 1}</Typography>}
            </Box>
            <Typography sx={{ mt: compact ? 0.15 : 0.3, fontSize: compact ? 10 : 10.5, lineHeight: compact ? 1.2 : undefined, fontWeight: 800, color: "rgba(255,255,255,.75)", whiteSpace: "nowrap" }}>{clickable ? emptyLabel : "空位"}</Typography>
        </ButtonBase>;
    }

    const holeCards = player && !folded && showHole
        ? (revealed ? player.hole : [null, null])
        : [];
    const revealedHeight = Math.round((compact ? 24 : 32) * 1.469) + 2;
    return <ButtonBase
        onClick={onClick}
        disabled={!clickable}
        component="div"
        data-seat={seat.seat_index}
        sx={{ flexDirection: "column", alignItems: "center", borderRadius: "12px", p: compact ? 0.2 : 0.25, cursor: clickable ? "pointer" : "default", opacity: folded || away ? 0.55 : 1, transition: "opacity .3s", "&.Mui-disabled": { pointerEvents: "none" } }}
    >
        <Box sx={{ position: "relative", height: revealed && showHole ? revealedHeight : avatar, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {revealed && showHole && !folded
                ? <Box sx={{ display: "flex", gap: "2px", ...pop }}>
                    {player.hole.map(card => <PlayingCard key={card} card={card} size={compact ? "xs" : "sm"} highlight={winAmount > 0} />)}
                </Box>
                : <Box sx={{ position: "relative", width: avatar, height: avatar }}>
                    <Box sx={{
                        position: "absolute", inset: 3, borderRadius: "50%", display: "grid", placeItems: "center",
                        bgcolor: seat.is_bot ? "#e0e7ff" : isMe ? "#fde68a" : "#f8fafc",
                        color: seat.is_bot ? "#4338ca" : "#0f3d3a", fontWeight: 900, fontSize: compact ? 14.5 : 16,
                        boxShadow: winAmount > 0 ? "0 0 0 3px #fbbf24, 0 0 16px 4px rgba(251,191,36,.7)" : isCurrent ? "0 0 12px 2px rgba(52,211,153,.6)" : "0 2px 5px rgba(0,0,0,.35)",
                        transition: "box-shadow .3s",
                    }}>
                        {seat.is_bot ? <SmartToyOutlinedIcon sx={{ fontSize: compact ? 18 : 20 }} /> : Array.from(seat.name || "?")[0]}
                    </Box>
                    {isCurrent && fraction != null && <TimerRing size={avatar} fraction={fraction} thinking={seat.is_bot} />}
                    {isCurrent && !seat.is_bot && secondsLeft != null && <Box sx={{ position: "absolute", right: -7, bottom: -5, minWidth: 19, height: 19, px: 0.3, borderRadius: "10px", bgcolor: fraction < 0.3 ? "#f97316" : "#34d399", color: "#062b27", fontSize: 10.5, fontWeight: 900, display: "grid", placeItems: "center" }}>{secondsLeft}</Box>}
                    {holeCards.length > 0 && <Box key={`h${handId}`} sx={{ position: "absolute", ...(cardsLeft ? { right: avatar - 12 } : { left: avatar - 12 }), top: compact ? 1 : 4, display: "flex" }}>
                        {/* 右半桌的座位把牌放在头像左侧，避免伸出屏幕 */}
                        {holeCards.map((card, index) => <Box key={index} sx={{ ml: index ? "-14px" : 0, transform: `rotate(${(index ? 9 : -4) * (cardsLeft ? -1 : 1)}deg)` }}><PlayingCard faceDown size="xs" animate delay={index * 90} /></Box>)}
                    </Box>}
                </Box>}
            {roles.length > 0 && <Box sx={{ position: "absolute", left: -8, top: compact ? -3 : -6, display: "flex", gap: "2px" }}>{roles.map(role => <RoleBadge key={role} role={role} />)}</Box>}
        </Box>
        <Box sx={{ mt: compact ? 0.2 : 0.3, px: compact ? 0.6 : 0.7, py: compact ? 0.1 : 0.15, minWidth: compact ? 60 : 64, maxWidth: compact ? 84 : landscape ? 92 : 84, borderRadius: "8px", bgcolor: isMe ? "rgba(253,230,138,.22)" : "rgba(0,0,0,.42)", border: isCurrent ? "1px solid rgba(52,211,153,.8)" : "1px solid rgba(255,255,255,.12)", textAlign: "center" }}>
            <Typography noWrap sx={{ color: "#fff", fontSize: 11, fontWeight: 800, lineHeight: compact ? 1.2 : 1.3 }}>
                {isMe ? "我" : seat.name}
            </Typography>
            <Typography noWrap sx={{ color: "#fcd34d", fontSize: 11, fontWeight: 900, lineHeight: compact ? 1.2 : 1.25 }}>{numberText(stack)}</Typography>
        </Box>
        <Box sx={{ position: "relative", height: compact ? 16 : 18, mt: compact ? 0.15 : 0.25, display: "flex", alignItems: "center", justifyContent: "center", gap: "3px" }}>
            {winAmount > 0
                ? <Box key={`w${handId}`} sx={{ px: compact ? 0.55 : 0.7, borderRadius: "9px", bgcolor: "#fbbf24", color: "#422006", fontSize: compact ? 10 : 10.5, fontWeight: 900, lineHeight: compact ? "16px" : "18px", whiteSpace: "nowrap", ...pop }}>赢 +{numberText(winAmount)}</Box>
                : bubble ? <Box key={lastAction.seq} sx={{ px: compact ? 0.55 : 0.7, borderRadius: "9px", bgcolor: bubble.bg, color: bubble.fg, fontSize: compact ? 10 : 10.5, fontWeight: 900, lineHeight: compact ? "16px" : "18px", whiteSpace: "nowrap", ...pop }}>{bubble.text}</Box>
                : statusText ? <Box sx={{ px: compact ? 0.55 : 0.7, borderRadius: "9px", bgcolor: "rgba(0,0,0,.45)", color: "#e2e8f0", fontSize: compact ? 10 : 10.5, fontWeight: 800, lineHeight: compact ? "16px" : "18px", whiteSpace: "nowrap" }}>{statusText}</Box>
                : null}
            {handName && (compact
                ? <Box sx={{ px: 0.5, borderRadius: "8px", bgcolor: "rgba(255,255,255,.92)", color: "#0f3d3a", fontSize: 9.5, fontWeight: 900, lineHeight: "15px", whiteSpace: "nowrap" }}>{handName}</Box>
                : <Box sx={{ position: "absolute", top: "calc(100% + 2px)", left: "50%", transform: "translateX(-50%)", px: 0.6, borderRadius: "8px", bgcolor: "rgba(255,255,255,.92)", color: "#0f3d3a", fontSize: 10, fontWeight: 900, lineHeight: "16px", whiteSpace: "nowrap" }}>{handName}</Box>)}
        </Box>
    </ButtonBase>;
}
