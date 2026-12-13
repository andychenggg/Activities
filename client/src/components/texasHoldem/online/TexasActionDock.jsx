import { useState } from "react";
import { Box, Button, IconButton, Slider, Stack, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import PlayingCard from "../PlayingCard";
import { numberText } from "./texasOnlineText";

const clampTo = (value, legal) => Math.max(legal.min_to, Math.min(legal.max_to, Math.round(Number(value) || 0)));

// 加注面板：浮在底部操作区上方，打开/关闭不改变牌桌高度
function RaisePanel({ legal, hand, disabled, onAct, onClose, landscape }) {
    const [value, setValue] = useState(legal.min_to);
    const raiseTo = clampTo(value, legal);
    const potAfterCall = hand.pot_total + legal.call_amount;
    const presets = [
        ["最小", legal.min_to],
        ["半池", legal.is_bet ? hand.pot_total * 0.5 : legal.current_bet + potAfterCall * 0.5],
        ["一池", legal.is_bet ? hand.pot_total : legal.current_bet + potAfterCall],
        ["全下", legal.max_to],
    ].map(([label, amount]) => [label, clampTo(amount, legal)]);
    const isAllIn = raiseTo >= legal.max_to;
    const verb = legal.is_bet ? "下注" : "加注到";
    return <Box sx={{
        position: "absolute", left: 8, right: 8, bottom: "calc(100% + 6px)", zIndex: 6, mx: "auto", maxWidth: 460,
        p: landscape ? 1 : 1.4, borderRadius: "14px", bgcolor: "rgba(6,32,30,.96)", border: "1px solid rgba(255,255,255,.18)", boxShadow: "0 -8px 28px rgba(0,0,0,.45)",
        animation: "texasSlideUp .18s ease-out both", "@keyframes texasSlideUp": { from: { opacity: 0, transform: "translateY(14px)" }, to: { opacity: 1, transform: "none" } },
    }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between">
            <Typography sx={{ color: "#fff", fontWeight: 900, fontSize: 14 }}>{verb} <Box component="span" sx={{ color: "#fcd34d", fontSize: 20 }}>{numberText(raiseTo)}</Box></Typography>
            <IconButton size="small" aria-label="收起加注" onClick={onClose} sx={{ color: "rgba(255,255,255,.8)" }}><CloseIcon fontSize="small" /></IconButton>
        </Stack>
        <Stack direction="row" spacing={0.7} sx={{ mt: 0.5 }}>
            {presets.map(([label, amount]) => <Button key={label} size="small" variant={raiseTo === amount ? "contained" : "outlined"} color={label === "全下" ? "error" : "warning"} onClick={() => setValue(amount)}
                sx={{ flex: 1, minWidth: 0, px: 0.5, fontWeight: 900, ...(raiseTo === amount ? {} : { color: "#fde68a", borderColor: "rgba(253,230,138,.5)" }) }}>{label}</Button>)}
        </Stack>
        <Slider value={raiseTo} min={legal.min_to} max={legal.max_to} step={Math.max(1, Math.round((hand.big_blind || 2) / 2))} onChange={(_, next) => setValue(next)} aria-label={verb}
            sx={{ mt: 0.5, color: "#fbbf24", "& .MuiSlider-thumb": { width: 22, height: 22 } }} />
        <Button fullWidth variant="contained" color={isAllIn ? "error" : "warning"} disabled={disabled}
            onClick={() => (isAllIn ? onAct("all_in") : onAct(legal.is_bet ? "bet" : "raise", raiseTo))}
            sx={{ minHeight: 44, fontWeight: 900, fontSize: 15.5 }}>
            {isAllIn ? `全下 ${numberText(legal.max_to)}` : `${verb} ${numberText(raiseTo)}`}
        </Button>
    </Box>;
}

const bigButton = { flex: 1, minWidth: 0, minHeight: 46, fontWeight: 900, fontSize: 15.5, borderRadius: "12px", whiteSpace: "nowrap" };

export function ActionButtons({ legal, hand, disabled, onAct, landscape }) {
    const [raiseKey, setRaiseKey] = useState("");
    const key = `${hand.hand_id}:${hand.actions.length}`;
    const raiseOpen = raiseKey === key;
    const callAll = legal.call_amount >= legal.stack;
    return <Box sx={{ position: "relative" }} data-guide="online-actions">
        {raiseOpen && legal.can_raise && <RaisePanel key={key} legal={legal} hand={hand} disabled={disabled} landscape={landscape} onClose={() => setRaiseKey("")} onAct={(action, amount) => { setRaiseKey(""); onAct(action, amount); }} />}
        <Stack direction="row" spacing={0.8}>
            <Button variant="contained" disabled={disabled} onClick={() => onAct("fold")} sx={{ ...bigButton, bgcolor: "#475569", "&:hover": { bgcolor: "#334155" } }}>弃牌</Button>
            {legal.can_check
                ? <Button variant="contained" color="success" disabled={disabled} onClick={() => onAct("check")} sx={bigButton}>过牌</Button>
                : <Button variant="contained" color="success" disabled={disabled} onClick={() => onAct("call")} sx={bigButton}>{callAll ? "全下跟注" : `跟注 ${numberText(legal.call_amount)}`}</Button>}
            {legal.can_raise && <Button variant="contained" color="warning" disabled={disabled} onClick={() => setRaiseKey(raiseOpen ? "" : key)} sx={bigButton}>{legal.is_bet ? "下注" : "加注"}</Button>}
        </Stack>
        {/* 提示浮在按钮上方，不增加操作区高度 */}
        {!legal.can_raise && !callAll && <Typography sx={{ position: "absolute", left: 0, right: 0, bottom: "calc(100% + 4px)", fontSize: 11.5, color: "rgba(255,255,255,.75)", textAlign: "center", pointerEvents: "none" }}>对手不足额全下后，你只能跟注或弃牌。</Typography>}
    </Box>;
}

// 我的底牌：大号牌面 + 当前牌型
export function MyHoleCards({ cards, folded, handId, size = "lg" }) {
    return <Stack key={handId} direction="row" spacing={0.5} sx={{ flex: "0 0 auto" }} data-guide="my-cards">
        {(cards || [null, null]).map((card, index) => <PlayingCard key={card || index} card={card} faceDown={!card} size={size} dim={folded} animate delay={index * 120} />)}
    </Stack>;
}
