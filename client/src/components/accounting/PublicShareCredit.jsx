import { Box, Button, Link, Stack, Typography } from "@mui/material";
import GitHubIcon from "@mui/icons-material/GitHub";
import { siteInfo } from "../../config/siteInfo";

// 公开分享页底部（深色背景）：告诉看账的人这是什么工具、谁做的。
export default function PublicShareCredit() {
    const { author, productName } = siteInfo;
    return (
        <Box
            sx={{
                mb: 4,
                p: { xs: 2, sm: 2.5 },
                borderRadius: 3,
                border: "1px solid rgba(255,255,255,0.1)",
                bgcolor: "rgba(255,255,255,0.04)",
                color: "#fff",
            }}
        >
            <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "flex-start", sm: "center" }} spacing={1.5}>
                <Box sx={{ flex: 1 }}>
                    <Typography sx={{ fontWeight: 900 }}>这份账单由 {productName} 活动算账生成</Typography>
                    <Typography sx={{ mt: 0.25, fontSize: 13, color: "rgba(255,255,255,0.7)" }}>
                        出去玩、聚餐 AA，记下谁付了多少，自动算出谁该转给谁。
                    </Typography>
                </Box>
                <Stack direction="row" spacing={1}>
                    <Button
                        href="/"
                        variant="contained"
                        size="small"
                        sx={{ whiteSpace: "nowrap" }}
                    >
                        我也要用
                    </Button>
                    <Button
                        href={author.githubUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        variant="outlined"
                        size="small"
                        startIcon={<GitHubIcon />}
                        sx={{ whiteSpace: "nowrap", color: "#fff", borderColor: "rgba(255,255,255,0.35)" }}
                    >
                        关注作者
                    </Button>
                </Stack>
            </Stack>
            <Typography sx={{ mt: 1.5, fontSize: 12, color: "rgba(255,255,255,0.5)" }}>
                由 {author.name} 独立开发 ·{" "}
                <Link href={author.githubUrl} target="_blank" rel="noopener noreferrer" sx={{ color: "inherit" }}>
                    github.com/{author.name}
                </Link>
            </Typography>
        </Box>
    );
}
