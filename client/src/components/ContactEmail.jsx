import { useState } from "react";
import { Box, Button, Link, Snackbar } from "@mui/material";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import { authorMailto, siteInfo } from "../config/siteInfo";

// 复制到剪贴板：优先 Clipboard API；不可用时（旧浏览器、部分内置浏览器）退回 execCommand。
async function copyText(text) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // 继续尝试退回方案
    }
    try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        Object.assign(textarea.style, { position: "fixed", top: "0", left: "0", opacity: "0" });
        document.body.appendChild(textarea);
        textarea.select();
        textarea.setSelectionRange(0, text.length);
        const ok = document.execCommand("copy");
        document.body.removeChild(textarea);
        return ok;
    } catch {
        return false;
    }
}

// 直接展示作者邮箱 + “复制”按钮。
// 不只用 mailto：微信内置浏览器会拦截 mailto，未配置“邮件”App 的手机点了也没反应；
// 邮箱文字仍保留 mailto 链接，能打开邮件 App 的环境照常使用。
export default function ContactEmail({ subject, label, color = "#66758a", fontSize = 12.5, sx }) {
    const email = siteInfo.author.email;
    const [message, setMessage] = useState("");

    const handleCopy = async () => {
        const ok = await copyText(email);
        setMessage(ok ? "邮箱已复制，粘贴到常用邮箱即可发送" : "复制失败，请长按邮箱地址手动复制");
    };

    return (
        <Box component="span" sx={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", justifyContent: "center", columnGap: 0.75, rowGap: 0.25, color, fontSize, ...sx }}>
            <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, fontWeight: 700 }}>
                <MailOutlineIcon sx={{ fontSize: fontSize + 3.5 }} />
                {label && <span>{label}：</span>}
                <Link
                    href={authorMailto(subject)}
                    underline="hover"
                    sx={{ color: "inherit", fontWeight: 800, userSelect: "all", WebkitUserSelect: "all", wordBreak: "break-all" }}
                >
                    {email}
                </Link>
            </Box>
            <Button
                size="small"
                onClick={handleCopy}
                startIcon={<ContentCopyIcon sx={{ fontSize: "14px !important" }} />}
                sx={{ minWidth: 0, px: 0.9, py: 0.1, fontSize: fontSize - 0.5, fontWeight: 800, borderRadius: 99, bgcolor: "rgba(23,125,255,.08)", color: "#177dff", "&:hover": { bgcolor: "rgba(23,125,255,.14)" } }}
            >
                复制
            </Button>
            <Snackbar
                open={Boolean(message)}
                autoHideDuration={2500}
                onClose={() => setMessage("")}
                message={message}
                anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
            />
        </Box>
    );
}
