import { useLayoutEffect, useRef, useState } from "react";
import { Box } from "@mui/material";
import { BOTTOM_CARD_RATIO, CARD_RATIO, cardImageUrl, cardRank, cardSuit, cardWidthOf, rankLabel } from "../../../utils/douDizhuCards";

// size 可以是 xs/sm/md/lg，也可以直接给牌宽（px）；高度按牌面图片比例算。variant="minimal" 为底牌缩略版。
export default function PlayingCard({ card, size = "md", variant = "hand", selected = false, wild = false, dimmed = false, preview = false, marked = false, onClick, sx, ...rest }) {
    const rank = cardRank(card);
    const width = cardWidthOf(size);
    const ratio = variant === "minimal" ? BOTTOM_CARD_RATIO : CARD_RATIO;
    const height = Math.round(width * ratio);
    const radius = Math.max(3, Math.round(width * 0.075));
    return <Box
        {...rest}
        component={onClick ? "button" : "div"}
        type={onClick ? "button" : undefined}
        onClick={onClick}
        aria-label={`${rankLabel(rank)}${cardSuit(card) || ""}${wild ? "（癞子）" : ""}${marked ? "（底牌）" : ""}`}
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
            boxShadow: selected ? "0 8px 16px rgba(13,148,136,.5)" : "-1px 0 3px rgba(16,32,51,.28)",
            transform: selected ? `translateY(-${Math.round(height * 0.18)}px)` : "none",
            transition: "transform .12s ease, box-shadow .12s ease",
            opacity: dimmed ? 0.4 : 1,
            filter: dimmed ? "grayscale(.7) brightness(.75)" : "none",
            cursor: onClick ? "pointer" : "default",
            WebkitTapHighlightColor: "transparent",
            outline: selected ? "2px solid #0d9488" : wild ? "2px solid #e0a100" : "none",
            outlineOffset: -1,
            ...sx,
        }}
    >
        {/* 使用原生 <img> 配合 decoding="sync" 与预加载：离开牌桌切去其他页面再回来时浏览器会自动重解码重绘，不会因 canvas/离屏 Image 被系统回收而变白板 */}
        <Box
            component="img"
            src={cardImageUrl(card, variant)}
            alt=""
            draggable={false}
            decoding="sync"
            sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", borderRadius: "inherit", pointerEvents: "none", userSelect: "none", WebkitUserDrag: "none" }}
        />
        {(preview || wild) && <Box sx={{ position: "absolute", inset: 0, borderRadius: "inherit", bgcolor: preview ? "rgba(20,184,166,.32)" : "rgba(253,224,71,.16)", pointerEvents: "none" }} />}
        {/* 底牌标记：左下角一个小圆圈（手牌叠着也露在外面） */}
        {marked && <Box data-bottom-mark sx={{ position: "absolute", left: Math.max(2, Math.round(width * 0.045)), bottom: Math.max(2, Math.round(width * 0.045)), width: Math.max(6, Math.round(width * 0.085)), height: Math.max(6, Math.round(width * 0.085)), borderRadius: "50%", border: "1.5px solid #ea580c", boxSizing: "border-box", pointerEvents: "none" }} />}
        {wild && width >= 30 && <Box sx={{ position: "absolute", right: 2, bottom: 2, px: "3px", borderRadius: "3px", bgcolor: "#e0a100", color: "#fff", fontSize: Math.max(9, Math.round(width * 0.17)), fontWeight: 900, lineHeight: 1.35 }}>癞</Box>}
    </Box>;
}

// 一排或多排牌：固定牌宽不随张数缩小；开启 fit 或指定 maxPerRow 时超出可用宽度的牌自动折成多行叠放，保证所有牌大小一致。
export function CardRow({ cards, wildRank, size = "sm", variant = "hand", overlap = 0.45, fit = false, maxPerRow = 0, rowOverlap = 0.5, dimmed, sx }) {
    const ref = useRef(null);
    const [available, setAvailable] = useState(null);
    useLayoutEffect(() => {
        if (!fit || !ref.current) return undefined;
        setAvailable(ref.current.getBoundingClientRect().width);
        const observer = new ResizeObserver(entries => setAvailable(entries[0].contentRect.width));
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [fit]);
    const baseWidth = cardWidthOf(size);
    const ratio = variant === "minimal" ? BOTTOM_CARD_RATIO : CARD_RATIO;
    const cardHeight = Math.round(baseWidth * ratio);
    const step = Math.max(1, Math.round(baseWidth * (1 - overlap)));
    let perRow = cards.length || 1;
    if (fit && available && cards.length > 1) {
        const fitCount = available >= baseWidth ? Math.floor((available - baseWidth) / step) + 1 : 1;
        perRow = Math.max(1, fitCount);
    }
    if (maxPerRow > 0) perRow = Math.min(perRow, maxPerRow);
    const rows = [];
    for (let i = 0; i < cards.length; i += perRow) {
        rows.push(cards.slice(i, i + perRow));
    }
    const justify = sx?.justifyContent || "center";
    const alignItems = justify === "flex-start" ? "flex-start" : justify === "flex-end" ? "flex-end" : "center";
    const rowPull = Math.round(cardHeight * rowOverlap);
    return <Box ref={ref} sx={{ display: "flex", flexDirection: "column", alignItems, minWidth: 0, ...sx }}>
        {rows.map((row, rowIndex) => <Box key={rowIndex} sx={{ display: "flex", justifyContent: justify, mt: rowIndex === 0 ? 0 : `-${rowPull}px`, position: "relative", zIndex: rowIndex }}>
            {row.map((card, index) => <PlayingCard key={card} card={card} size={baseWidth} variant={variant} dimmed={dimmed?.has(card)} wild={wildRank !== null && wildRank !== undefined && cardRank(card) === wildRank} sx={{ ml: index === 0 ? 0 : `${step - baseWidth}px` }} />)}
        </Box>)}
    </Box>;
}

// 未亮的底牌：牌背
export function CardBack({ size = "sm", sx }) {
    const width = cardWidthOf(size);
    return <Box sx={{
        width, height: Math.round(width * BOTTOM_CARD_RATIO), borderRadius: `${Math.max(3, Math.round(width * 0.075))}px`, flex: "0 0 auto",
        bgcolor: "#0f766e", border: "2px solid rgba(255,255,255,.85)",
        backgroundImage: "repeating-linear-gradient(45deg, rgba(255,255,255,.14) 0 4px, transparent 4px 8px)",
        boxShadow: "0 1px 3px rgba(0,0,0,.3)", ...sx,
    }} />;
}
