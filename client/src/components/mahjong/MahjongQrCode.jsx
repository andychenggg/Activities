import { useEffect, useState } from "react";
import { Alert, Box, CircularProgress } from "@mui/material";
import QRCode from "qrcode";

/**
 * 纯前端本地二维码组件（基于 qrcode 库本地渲染，严禁调用任何外部在线二维码接口）。
 */
export default function MahjongQrCode({ value, size = 188 }) {
    const [dataUrl, setDataUrl] = useState("");
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;
        if (!value) {
            setDataUrl("");
            setError("");
            return undefined;
        }
        QRCode.toDataURL(value, {
            width: size * 2,
            margin: 2,
            errorCorrectionLevel: "M",
            color: {
                dark: "#102033",
                light: "#ffffff",
            },
        })
            .then((url) => {
                if (!active) return;
                setDataUrl(url);
                setError("");
            })
            .catch(() => {
                if (!active) return;
                setError("本地二维码生成失败，请直接复制链接。");
            });

        return () => {
            active = false;
        };
    }, [value, size]);

    if (error) {
        return <Alert severity="warning" sx={{ fontSize: 12.5 }}>{error}</Alert>;
    }

    if (!dataUrl) {
        return (
            <Box
                sx={{
                    width: size,
                    height: size,
                    display: "grid",
                    placeItems: "center",
                    borderRadius: 2,
                    border: "1px solid #e2e8f0",
                    bgcolor: "#fff",
                    mx: "auto",
                }}
            >
                <CircularProgress size={26} />
            </Box>
        );
    }

    return (
        <Box
            sx={{
                display: "inline-flex",
                p: 1.25,
                borderRadius: 2.5,
                bgcolor: "#ffffff",
                border: "1px solid #ddd6fe",
                boxShadow: "0 6px 18px rgba(124, 58, 237, 0.08)",
            }}
        >
            <Box
                component="img"
                src={dataUrl}
                alt="麻将牌桌邀请二维码"
                sx={{ width: size, height: size, display: "block", borderRadius: 1 }}
            />
        </Box>
    );
}
