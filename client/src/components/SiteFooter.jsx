import { Box, Link, Stack, Typography } from "@mui/material";
import GitHubIcon from "@mui/icons-material/GitHub";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import { authorMailto, siteInfo } from "../config/siteInfo";

// 浏览类页面底部的低调署名；记分、牌局、全屏页面不要使用。
export default function SiteFooter({ compact = false, sx }) {
    const { author, productName, businessNote } = siteInfo;
    const linkSx = {
        display: "inline-flex",
        alignItems: "center",
        gap: 0.5,
        color: "#66758a",
        fontWeight: 700,
        textDecoration: "none",
        "&:hover": { color: "#177dff" },
    };

    return (
        <Box component="footer" sx={{ py: compact ? 2 : 3, textAlign: "center", color: "#8491a3", ...sx }}>
            <Stack direction="row" justifyContent="center" alignItems="center" flexWrap="wrap" columnGap={2} rowGap={0.75}>
                <Typography sx={{ fontSize: 12.5 }}>
                    {productName} · 由 {author.name} 独立开发
                </Typography>
                <Link href={author.githubUrl} target="_blank" rel="noopener noreferrer" sx={{ ...linkSx, fontSize: 12.5 }}>
                    <GitHubIcon sx={{ fontSize: 16 }} />
                    关注作者
                </Link>
                <Link href={authorMailto()} sx={{ ...linkSx, fontSize: 12.5 }}>
                    <MailOutlineIcon sx={{ fontSize: 16 }} />
                    联系作者
                </Link>
            </Stack>
            {!compact && businessNote && (
                <Typography sx={{ mt: 0.5, fontSize: 11.5, color: "#a3afbf" }}>{businessNote}</Typography>
            )}
        </Box>
    );
}
