import {
    Box,
    Chip,
    Container,
    Paper,
    Stack,
    Typography,
} from "@mui/material";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import PoolOutlinedIcon from "@mui/icons-material/PoolOutlined";
import { useNavigate } from "react-router-dom";
import eightBallMark from "../../../asset/billiards-eight-ball-mark.png";
import nineBallMark from "../../../asset/billiards-nine-ball-mark.png";
import SiteFooter from "../components/SiteFooter";

const BILLIARDS_MODULES = [
    {
        id: "chinese-eight-ball",
        eyebrow: "CHINESE EIGHT-BALL",
        name: "中式八球",
        description: "双人球局可记录普胜、炸清、接清，支持抢分结束与全屏记分。",
        path: "/games/billiards/chinese-eight-ball",
        accent: "#af4938",
        tint: "#fff0ea",
        statusLabel: "可用",
        mark: eightBallMark,
    },
    {
        id: "chase-score",
        eyebrow: "CHASE SCORE",
        name: "追分记分",
        description: "适用于 4、6、7、9 球等线下追分局，支持多人互补与临场翻倍。",
        path: "/games/billiards/chase-score",
        accent: "#3155a6",
        tint: "#edf1ff",
        statusLabel: "可用",
        mark: nineBallMark,
    },
];

export default function BilliardsHome() {
    const navigate = useNavigate();

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f5f8f6", py: { xs: 3, md: 5 } }}>
            <Container maxWidth="lg">
                <Paper
                    elevation={0}
                    sx={{
                        position: "relative",
                        overflow: "hidden",
                        mb: 3,
                        px: { xs: 2.5, md: 4 },
                        py: { xs: 3, md: 4 },
                        borderRadius: "12px",
                        color: "#f5fff9",
                        backgroundColor: "#075c4d",
                        backgroundImage: "radial-gradient(circle at 89% 22%, rgba(244, 213, 100, 0.26) 0, rgba(244, 213, 100, 0.26) 8px, transparent 8.5px), radial-gradient(circle at 77% 58%, rgba(255, 255, 255, 0.13) 0, rgba(255, 255, 255, 0.13) 14px, transparent 14.5px), linear-gradient(125deg, #064d41, #087463)",
                    }}
                >
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2.5} alignItems={{ xs: "flex-start", sm: "center" }} justifyContent="space-between">
                        <Box>
                            <Stack direction="row" spacing={1} alignItems="center">
                                <PoolOutlinedIcon fontSize="small" />
                                <Typography sx={{ fontSize: 13, fontWeight: 900, letterSpacing: 1 }}>SCOREHUB · BILLIARDS</Typography>
                            </Stack>
                            <Typography component="h1" variant="h4" sx={{ mt: 1.25, fontWeight: 900 }}>
                                桌球记分
                            </Typography>
                            <Typography sx={{ mt: 1, maxWidth: 570, color: "rgba(245,255,249,0.78)", lineHeight: 1.75 }}>
                                选择球种进入对应的记分空间。中式八球与追分记分均可直接创建球局、记录现场比分。
                            </Typography>
                        </Box>
                        <Chip
                            label="两种记分板可用"
                            sx={{ bgcolor: "rgba(255,255,255,0.14)", color: "#ffffff", fontWeight: 800, border: "1px solid rgba(255,255,255,0.26)" }}
                        />
                    </Stack>
                </Paper>

                <Box
                    sx={{
                        display: "grid",
                        gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "repeat(2, minmax(0, 1fr))" },
                        gap: 2.5,
                    }}
                >
                    {BILLIARDS_MODULES.map((module) => (
                        <Paper
                            key={module.id}
                            component="button"
                            type="button"
                            elevation={0}
                            onClick={() => navigate(module.path)}
                            sx={{
                                minHeight: 290,
                                p: 3,
                                borderRadius: "12px",
                                border: "1px solid #d8e6e0",
                                bgcolor: "#ffffff",
                                color: "inherit",
                                textAlign: "left",
                                cursor: "pointer",
                                font: "inherit",
                                display: "flex",
                                flexDirection: "column",
                                transition: "border-color 160ms ease, box-shadow 160ms ease, transform 160ms ease",
                                "&:hover": {
                                    borderColor: module.accent,
                                    boxShadow: "0 18px 38px rgba(6,77,65,0.13)",
                                    transform: "translateY(-2px)",
                                },
                                "&:focus-visible": {
                                    outline: `3px solid ${module.tint}`,
                                    outlineOffset: 2,
                                },
                            }}
                        >
                            <Stack direction="row" alignItems="flex-start" justifyContent="space-between" spacing={2}>
                                <Box
                                    sx={{
                                        width: 88,
                                        height: 88,
                                        display: "grid",
                                        placeItems: "center",
                                        borderRadius: "50%",
                                        bgcolor: module.tint,
                                        border: "4px solid #ffffff",
                                        boxShadow: "0 4px 12px rgba(16,32,51,0.1)",
                                    }}
                                >
                                    <Box
                                        component="img"
                                        src={module.mark}
                                        alt=""
                                        aria-hidden="true"
                                        sx={{ width: 82, height: 82, objectFit: "contain" }}
                                    />
                                </Box>
                                <Chip
                                    size="small"
                                    label={module.statusLabel || "可用"}
                                    sx={{ bgcolor: module.statusLabel ? "#eaf8f5" : "#f3f6f4", color: module.statusLabel ? "#16766c" : "#5c6d66", fontWeight: 800 }}
                                />
                            </Stack>
                            <Typography sx={{ mt: 3.5, color: module.accent, fontSize: 12, fontWeight: 900, letterSpacing: 0.7 }}>
                                {module.eyebrow}
                            </Typography>
                            <Typography component="h2" sx={{ mt: 0.65, color: "#102c25", fontSize: 24, fontWeight: 900 }}>
                                {module.name}
                            </Typography>
                            <Typography sx={{ mt: 1, color: "#667a72", lineHeight: 1.75 }}>
                                {module.description}
                            </Typography>
                            <Stack direction="row" alignItems="center" spacing={0.75} sx={{ mt: "auto", pt: 3, color: module.accent }}>
                                <Typography sx={{ fontWeight: 800, fontSize: 14 }}>进入记分</Typography>
                                <ArrowForwardIcon fontSize="small" />
                            </Stack>
                        </Paper>
                    ))}
                </Box>
                <SiteFooter sx={{ mt: 4 }} />
            </Container>
        </Box>
    );
}
