import { useMemo } from "react";
import { Box, Typography } from "@mui/material";
import { encodeQrMatrix } from "../../utils/qrCode";

// 纯前端 SVG 本地二维码组件（零外部接口调用），含标准 4 模块静区。
export default function LocalQrCode({ value, size = 180, label = "邀请二维码" }) {
    const qr = useMemo(() => {
        if (!value) return null;
        try {
            return encodeQrMatrix(value);
        } catch {
            return null;
        }
    }, [value]);

    if (!qr) {
        return (
            <Box
                sx={{
                    width: size,
                    height: size,
                    display: "grid",
                    placeItems: "center",
                    borderRadius: 2,
                    border: "1px dashed #cbd5e1",
                    bgcolor: "#f8fafc",
                    p: 1.5,
                    textAlign: "center",
                }}
            >
                <Typography sx={{ fontSize: 12, color: "#66758a" }}>暂无法生成二维码，请直接复制链接</Typography>
            </Box>
        );
    }

    const quiet = 4;
    const total = qr.size + quiet * 2;
    const rects = [];
    for (let r = 0; r < qr.size; r += 1) {
        for (let c = 0; c < qr.size; c += 1) {
            if (qr.modules[r][c]) {
                rects.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
            }
        }
    }

    return (
        <Box
            sx={{
                display: "inline-flex",
                p: 1,
                borderRadius: 2,
                bgcolor: "#ffffff",
                border: "1px solid #e2e8f0",
                boxShadow: "0 4px 12px rgba(16, 32, 51, 0.06)",
            }}
        >
            <svg
                width={size}
                height={size}
                viewBox={`0 0 ${total} ${total}`}
                role="img"
                aria-label={label}
                shapeRendering="crispEdges"
                style={{ display: "block" }}
            >
                <rect width={total} height={total} fill="#ffffff" />
                <path d={rects.join("")} fill="#102033" />
            </svg>
        </Box>
    );
}
