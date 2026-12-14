import { useLayoutEffect, useRef, useState } from "react";
import { Box } from "@mui/material";
import { CARD_RATIO, cardImageUrl, cardLabel, cardWidthOf } from "../../../utils/guandanCards";

// 真实扑克牌面（public/cards/poker）：支持选中上浮、划牌预览、逢人配徽章、进贡/还贡高亮、变暗蒙层。
export default function PlayingCard({
    card,
    size = "md",
    selected = false,
    preview = false,
    dimmed = false,
    wild = false,
    highlight = false,
    onClick,
    sx,
    ...rest
}) {
    const width = cardWidthOf(size);
    const height = Math.round(width * CARD_RATIO);
    const radius = Math.max(3, Math.round(width * 0.07));
    return (
        <Box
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
                boxShadow: selected
                    ? "0 8px 16px rgba(245,158,11,.55)"
                    : highlight
                        ? "0 0 0 2px #f59e0b, 0 4px 10px rgba(245,158,11,.45)"
                        : "-1px 0 3px rgba(16,32,51,.3)",
                transform: selected ? `translateY(-${Math.round(height * 0.18)}px)` : "none",
                transition: "transform .12s ease, box-shadow .12s ease",
                cursor: onClick ? "pointer" : "default",
                WebkitTapHighlightColor: "transparent",
                outline: selected ? "2px solid #f59e0b" : "none",
                outlineOffset: -1,
                ...sx,
            }}
        >
            <Box
                component="img"
                src={cardImageUrl(card)}
                alt=""
                draggable={false}
                sx={{
                    position: "absolute",
                    inset: 0,
                    width: "100%",
                    height: "100%",
                    display: "block",
                    borderRadius: "inherit",
                    pointerEvents: "none",
                    userSelect: "none",
                    WebkitUserDrag: "none",
                }}
            />
            {wild && (
                <Box
                    sx={{
                        position: "absolute",
                        right: 2,
                        bottom: 2,
                        px: 0.4,
                        py: 0.1,
                        borderRadius: "4px",
                        bgcolor: "rgba(220,38,38,.92)",
                        color: "#fff",
                        fontSize: Math.max(9, Math.round(width * 0.2)),
                        fontWeight: 900,
                        lineHeight: 1.1,
                        pointerEvents: "none",
                    }}
                >
                    配
                </Box>
            )}
            {preview && <Box sx={{ position: "absolute", inset: 0, borderRadius: "inherit", bgcolor: "rgba(250,204,21,.35)", pointerEvents: "none" }} />}
            {dimmed && <Box sx={{ position: "absolute", inset: 0, borderRadius: "inherit", bgcolor: "rgba(15,35,28,.38)", pointerEvents: "none" }} />}
        </Box>
    );
}

// 一排或多排牌：固定牌宽不随张数缩小；fit 或指定 maxPerRow 时超出可用宽度的牌自动折成多行叠放，保证所有牌大小一致。
export function CardRow({ cards, size = "sm", overlap = 0.48, fit = false, maxPerRow = 0, rowOverlap = 0.5, dimmed = false, level = null, sx }) {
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
    const cardHeight = Math.round(baseWidth * CARD_RATIO);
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
    return (
        <Box ref={ref} sx={{ display: "flex", flexDirection: "column", alignItems, minWidth: 0, ...sx }}>
            {rows.map((row, rowIndex) => (
                <Box key={rowIndex} sx={{ display: "flex", justifyContent: justify, mt: rowIndex === 0 ? 0 : `-${rowPull}px`, position: "relative", zIndex: rowIndex }}>
                    {row.map((card, index) => (
                        <PlayingCard
                            key={card}
                            card={card}
                            size={baseWidth}
                            dimmed={dimmed}
                            wild={level !== null && card % 54 < 52 && Math.floor((card % 54) / 4) + 2 === level && (card % 54) % 4 === 2}
                            sx={{ ml: index === 0 ? 0 : `${step - baseWidth}px` }}
                        />
                    ))}
                </Box>
            ))}
        </Box>
    );
}
