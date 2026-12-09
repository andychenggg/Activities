import {
    Box,
    Button,
    Chip,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Paper,
    Stack,
    Typography,
} from "@mui/material";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import GridViewOutlinedIcon from "@mui/icons-material/GridViewOutlined";
import CasinoOutlinedIcon from "@mui/icons-material/CasinoOutlined";
import ConstructionOutlinedIcon from "@mui/icons-material/ConstructionOutlined";
import QueryStatsOutlinedIcon from "@mui/icons-material/QueryStatsOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import StyleOutlinedIcon from "@mui/icons-material/StyleOutlined";
import PoolOutlinedIcon from "@mui/icons-material/PoolOutlined";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { useNavigate } from "react-router-dom";
import SiteFooter from "../components/SiteFooter";

const FEATURES = [
    {
        id: "accounting",
        name: "活动算账",
        description: "记录多人支出、按权重分摊，并生成清晰的平账方案。",
        path: "/accounting",
        status: "available",
        accent: "#177dff",
        tint: "#eaf3ff",
        icon: ReceiptLongOutlinedIcon,
    },
    {
        id: "big-two",
        name: "锄大D记分",
        description: "2–4 人线下用纸牌打，每把记剩几张，自动算罚分、排名和个人战绩。",
        path: "/games/big-two",
        status: "available",
        accent: "#e04f36",
        tint: "#fff0ec",
        icon: StyleOutlinedIcon,
    },
    {
        id: "dou-dizhu",
        name: "斗地主记分",
        description: "3 人线下用纸牌打，每把记地主、谁赢、炸了几次，自动算积分并生成战绩图。",
        path: "/games/dou-dizhu",
        status: "available",
        accent: "#0d9488",
        tint: "#e7f8f5",
        icon: CasinoOutlinedIcon,
    },
    {
        id: "mahjong",
        name: "麻将",
        description: "记录每局得分、番数变化和整场牌局结果。",
        path: "/games/mahjong",
        status: "development",
        accent: "#7c3aed",
        tint: "#f2edff",
        icon: GridViewOutlinedIcon,
    },
    {
        id: "texas-holdem",
        name: "德州扑克",
        description: "有牌没筹码？每人用手机当筹码，自动算底池、边池和输赢。",
        path: "/games/texas-holdem",
        status: "available",
        statusLabel: "简易模式·可用",
        accent: "#2563eb",
        tint: "#eaf2ff",
        icon: CasinoOutlinedIcon,
    },
    {
        id: "billiards",
        name: "桌球记分",
        description: "进入中式八球与通用追分的专属记分模块。",
        path: "/games/billiards",
        status: "available",
        statusLabel: "两种可用",
        accent: "#087463",
        tint: "#e6f6f0",
        icon: PoolOutlinedIcon,
    },
    {
        id: "stock-position-cost",
        name: "股票仓位成本分析",
        description: "追踪固定仓位的买卖、正倒 T、分仓合仓与最终摊薄成本。",
        path: "/investments/stock-cost",
        status: "available",
        membersOnly: true,
        accent: "#0a6d5e",
        tint: "#e3f3ef",
        icon: ShowChartOutlinedIcon,
    },
    {
        id: "personal-spending",
        name: "个人消费统计",
        description: "汇总个人参与活动的支出、趋势和分类数据。",
        path: "/insights/personal-spending",
        status: "development",
        accent: "#d97706",
        tint: "#fff5df",
        icon: QueryStatsOutlinedIcon,
    },
];

export default function Dashboard({ userInfo, comingSoonFeature }) {
    const navigate = useNavigate();

    const closeComingSoon = () => {
        navigate("/", { replace: true });
    };

    return (
        <Box
            sx={{
                flex: 1,
                overflowY: "auto",
                bgcolor: "#f6f8fb",
                backgroundImage: "linear-gradient(180deg, rgba(232,243,255,0.84), rgba(246,248,251,0.35) 320px)",
                py: { xs: 3, md: 5 },
            }}
        >
            <Container maxWidth="lg">
                <Box sx={{ mb: { xs: 3, md: 4 } }}>
                    <Typography sx={{ color: "#177dff", fontSize: 13, fontWeight: 800, mb: 0.75 }}>
                        SCOREHUB WORKSPACE
                    </Typography>
                    <Typography component="h1" variant="h4" sx={{ color: "#102033", fontWeight: 900 }}>
                        功能中心
                    </Typography>
                    <Typography sx={{ mt: 1, color: "#66758a", maxWidth: 640 }}>
                        {userInfo?.username ? `${userInfo.nickname || userInfo.username}，欢迎回来。` : "欢迎回来。"}
                        选择一个工具，开始新的活动或牌局记录。
                    </Typography>
                </Box>

                <Box
                    sx={{
                        display: "grid",
                        gridTemplateColumns: {
                            xs: "minmax(0, 1fr)",
                            sm: "repeat(2, minmax(0, 1fr))",
                            lg: "repeat(3, minmax(0, 1fr))",
                        },
                        gap: 2.5,
                    }}
                >
                    {FEATURES.map((feature) => {
                        const FeatureIcon = feature.icon;
                        const available = feature.status === "available";
                        const memberActive = Boolean(userInfo?.membership?.is_member);
                        const statusLabel = feature.membersOnly
                            ? memberActive ? "会员专属·可用" : "会员专属"
                            : available ? (feature.statusLabel || "可用") : "开发中";

                        return (
                            <Paper
                                key={feature.id}
                                component="button"
                                type="button"
                                onClick={() => navigate(feature.path)}
                                elevation={0}
                                sx={{
                                    minHeight: 250,
                                    p: 3,
                                    borderRadius: "8px",
                                    border: "1px solid #dfe7f0",
                                    bgcolor: "#ffffff",
                                    color: "inherit",
                                    textAlign: "left",
                                    cursor: "pointer",
                                    font: "inherit",
                                    display: "flex",
                                    flexDirection: "column",
                                    transition: "border-color 160ms ease, box-shadow 160ms ease, transform 160ms ease",
                                    "&:hover": {
                                        borderColor: feature.accent,
                                        boxShadow: "0 18px 38px rgba(15,61,138,0.12)",
                                        transform: "translateY(-2px)",
                                    },
                                    "&:focus-visible": {
                                        outline: `3px solid ${feature.tint}`,
                                        outlineOffset: 2,
                                    },
                                }}
                            >
                                <Stack direction="row" alignItems="flex-start" justifyContent="space-between" spacing={2}>
                                    <Box
                                        sx={{
                                            width: 52,
                                            height: 52,
                                            display: "grid",
                                            placeItems: "center",
                                            borderRadius: "8px",
                                            bgcolor: feature.tint,
                                            color: feature.accent,
                                        }}
                                    >
                                        <FeatureIcon sx={{ fontSize: 28 }} />
                                    </Box>
                                    <Chip
                                        size="small"
                                        label={statusLabel}
                                        icon={feature.membersOnly ? <WorkspacePremiumOutlinedIcon /> : available ? undefined : <ConstructionOutlinedIcon />}
                                        sx={{
                                            height: 28,
                                            bgcolor: feature.membersOnly ? "#fff4cc" : available ? "#e9f8ef" : "#f3f5f8",
                                            color: feature.membersOnly ? "#795600" : available ? "#197444" : "#66758a",
                                            border: feature.membersOnly ? "1px solid #e8c765" : 0,
                                            fontWeight: 800,
                                            "& .MuiChip-icon": { color: "inherit" },
                                        }}
                                    />
                                </Stack>

                                <Typography component="h2" sx={{ mt: 3, fontSize: 22, fontWeight: 900, color: "#102033" }}>
                                    {feature.name}
                                </Typography>
                                <Typography sx={{ mt: 1, color: "#66758a", lineHeight: 1.7 }}>
                                    {feature.description}
                                </Typography>

                                <Stack direction="row" alignItems="center" spacing={0.75} sx={{ mt: "auto", pt: 3, color: feature.accent }}>
                                    <Typography sx={{ fontWeight: 800, fontSize: 14 }}>
                                        {available ? "进入工具" : "查看进度"}
                                    </Typography>
                                    <ArrowForwardIcon fontSize="small" />
                                </Stack>
                            </Paper>
                        );
                    })}
                </Box>
                <SiteFooter sx={{ mt: 4 }} />
            </Container>

            <Dialog
                open={Boolean(comingSoonFeature)}
                onClose={closeComingSoon}
                fullWidth
                maxWidth="xs"
                PaperProps={{ sx: { borderRadius: "8px", p: 1 } }}
            >
                <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1.25, fontWeight: 900 }}>
                    <ConstructionOutlinedIcon color="primary" />
                    {comingSoonFeature}
                </DialogTitle>
                <DialogContent>
                    <Typography color="text.secondary">
                        该功能仍在开发中。入口和路由已经准备好，后续会在这里接入正式的记分工作区。
                    </Typography>
                </DialogContent>
                <DialogActions>
                    <Button variant="contained" onClick={closeComingSoon}>
                        返回功能中心
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
