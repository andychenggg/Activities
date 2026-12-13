import { useLayoutEffect, useRef, useState } from "react";
import { Box } from "@mui/material";
import { CARD_RATIO, cardImageUrl, cardLabel, cardWidthOf } from "../../../utils/bigTwoCards";

// 真实牌面图片（public/cards/dou-dizhu）。size 可以是 xs/sm/md/lg，也可以直接给牌宽（px）。
// 选中：上移 + 描边；preview（划牌时正在划过的牌）：盖一层半透明色，不改牌面本身。
export default function PlayingCard({ card, size = "md", selected = false, preview = false, dimmed = false, onClick, sx, ...rest }) {
    const width = cardWidthOf(size);
    const height = Math.round(width * CARD_RATIO);
    const radius = Math.max(3, Math.round(width * 0.07));
    return <Box
        {...rest}
        component={onClick ? "button" : "div"}
        type={onClick ? "button" : undefined}
        onClick={onClick}
        aria-label={cardLabel(card)}
        aria-pressed={onClick ? selected : undefined}
        sx={{
            position: "relative",
            flex: "0 0 auto",
            width,
            height,
            p: 0,
            m: 0,
            border: 0,
            borderRadius: `${radius}px`,
            bgcolor: "#fff",
            boxShadow: selected ? "0 8px 16px rgba(224,79,54,.5)" : "-1px 0 3px rgba(16,32,51,.3)",
            transform: selected ? `translateY(-${Math.round(height * 0.18)}px)` : "none",
            transition: "transform .12s ease, box-shadow .12s ease",
            cursor: onClick ? "pointer" : "default",
            WebkitTapHighlightColor: "transparent",
            outline: selected ? "2px solid #e04f36" : "none",
            outlineOffset: -1,
            ...sx,
        }}
    >
        {/* 原生 <img> + decoding="sync" 配合开局前全量预加载：出牌零临时加载，切后台回来也不会被回收成白板 */}
        <Box component="img" src={cardImageUrl(card)} alt="" draggable={false} decoding="sync" sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", borderRadius: "inherit", pointerEvents: "none", userSelect: "none", WebkitUserDrag: "none" }} />
        {preview && <Box sx={{ position: "absolute", inset: 0, borderRadius: "inherit", bgcolor: "rgba(250,204,21,.35)", pointerEvents: "none" }} />}
        {/* 变淡用一层不透明底上的暗色蒙层，不用 opacity：叠在一起的半透明牌会透出下面的牌，看起来像残影 */}
        {dimmed && <Box sx={{ position: "absolute", inset: 0, borderRadius: "inherit", bgcolor: "rgba(60,20,12,.32)", pointerEvents: "none" }} />}
    </Box>;
}

// 一排牌：fit 时按可用宽度自动收紧重叠，放不下再整体缩小，保证每张至少露出左上角点数（约 1/5 牌宽）。
export function CardRow({ cards, size = "sm", overlap = 0.45, fit = false, dimmed = false, sx }) {
    const ref = useRef(null);
    const [available, setAvailable] = useState(null);
    // 挂载时先同步量一次宽度再绘制：否则第一帧按默认牌宽排开、下一帧才收紧，换人出牌时会跳一下
    useLayoutEffect(() => {
        if (!fit || !ref.current) return undefined;
        setAvailable(ref.current.getBoundingClientRect().width);
        const observer = new ResizeObserver(entries => setAvailable(entries[0].contentRect.width));
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [fit]);
    const baseWidth = cardWidthOf(size);
    const fitting = fit && available && cards.length > 1;
    const width = fitting ? Math.max(20, Math.min(baseWidth, Math.floor(available / (1 + 0.24 * (cards.length - 1))))) : baseWidth;
    let step = width * (1 - overlap);
    if (fitting) step = Math.max(width * 0.24, Math.min(step, (available - width) / (cards.length - 1)));
    return <Box ref={ref} sx={{ display: "flex", justifyContent: "center", minWidth: 0, ...sx }}>
        {cards.map((card, index) => <PlayingCard key={card} card={card} size={width} dimmed={dimmed} sx={{ ml: index === 0 ? 0 : `${step - width}px` }} />)}
    </Box>;
}
