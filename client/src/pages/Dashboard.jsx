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
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import GridViewOutlinedIcon from "@mui/icons-material/GridViewOutlined";
import CasinoOutlinedIcon from "@mui/icons-material/CasinoOutlined";
import AgricultureOutlinedIcon from "@mui/icons-material/AgricultureOutlined";
import ConstructionOutlinedIcon from "@mui/icons-material/ConstructionOutlined";
import QueryStatsOutlinedIcon from "@mui/icons-material/QueryStatsOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import StyleOutlinedIcon from "@mui/icons-material/StyleOutlined";
import AdjustOutlinedIcon from "@mui/icons-material/AdjustOutlined";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { useNavigate } from "react-router-dom";
import SiteFooter from "../components/SiteFooter";

// 功能中心按用途分组；新增游戏挂到对应分组，并在 modes 里标出支持的模式（线下记分 / 线上对战）。
const SECTIONS = [
    {
        id: "card-games",
        title: "牌桌游戏",
        caption: "和朋友一起打牌，手机负责记分与结算",
        features: [
            {
                id: "big-two",
                name: "锄大D",
                description: "2–4 人，每把记剩几张，自动算罚分、排名和个人战绩。",
                path: "/games/big-two",
                modes: ["线下记分"],
                accent: "#e04f36",
                tint: "#fff0ec",
                icon: StyleOutlinedIcon,
            },
            {
                id: "dou-dizhu",
                name: "斗地主",
                description: "3 人，每把记地主、谁赢、炸了几次，自动算积分并生成战绩图。",
                path: "/games/dou-dizhu",
                modes: ["线下记分"],
                accent: "#0d9488",
                tint: "#e7f8f5",
                icon: AgricultureOutlinedIcon,
            },
            {
                id: "texas-holdem",
                name: "德州扑克",
                description: "有牌没筹码？每人用手机当筹码，自动算底池、边池和输赢。",
                path: "/games/texas-holdem",
                modes: ["线下记分"],
                accent: "#2563eb",
                tint: "#eaf2ff",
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
        ],
    },
    {
        id: "ball-sports",
        title: "球类运动",
        caption: "球桌边的全屏记分板",
        features: [
            {
                id: "billiards",
                name: "桌球",
                description: "中式八球与通用追分，横屏全屏记分板，一局一结算。",
                path: "/games/billiards",
                modes: ["中式八球", "追分"],
                accent: "#087463",
                tint: "#e6f6f0",
                icon: AdjustOutlinedIcon,
            },
        ],
    },
    {
        id: "ledger",
        title: "账本工具",
        caption: "多人分账与个人记账",
        features: [
            {
                id: "accounting",
                name: "活动算账",
                description: "记录多人支出、按权重分摊，并生成清晰的平账方案。",
                path: "/accounting",
                accent: "#177dff",
                tint: "#eaf3ff",
                icon: ReceiptLongOutlinedIcon,
            },
            {
                id: "stock-position-cost",
                name: "股票仓位成本分析",
                description: "追踪固定仓位的买卖、正倒 T、分仓合仓与最终摊薄成本。",
                path: "/investments/stock-cost",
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
        ],
    },
];

const tagSx = {
    height: 22,
    fontSize: 11.5,
    fontWeight: 800,
    flexShrink: 0,
    maxWidth: "none",
    "& .MuiChip-label": { px: 0.9, overflow: "visible" },
    "& .MuiChip-icon": { color: "inherit", fontSize: 14, ml: 0.6, mr: -0.4 },
};

function FeatureTags({ feature, memberActive }) {
    if (feature.status === "development") {
        return <Chip size="small" icon={<ConstructionOutlinedIcon />} label="即将上线" sx={{ ...tagSx, bgcolor: "#eef1f5", color: "#66758a" }} />;
    }
    if (feature.membersOnly) {
        return (
            <Chip
                size="small"
                icon={<WorkspacePremiumOutlinedIcon />}
                label={memberActive ? "会员专属·可用" : "会员专属"}
                sx={{ ...tagSx, bgcolor: "#fff4cc", color: "#795600", border: "1px solid #e8c765" }}
            />
        );
    }
    return (feature.modes || []).map((mode) => (
        <Chip
            key={mode}
            size="small"
            label={mode}
            sx={{
                ...tagSx,
                bgcolor: mode === "线上对战" ? feature.accent : feature.tint,
                color: mode === "线上对战" ? "#ffffff" : feature.accent,
            }}
        />
    ));
}

function FeatureCard({ feature, memberActive, onOpen }) {
    const FeatureIcon = feature.icon;
    const inDevelopment = feature.status === "development";
    return (
        <Paper
            component="button"
            type="button"
            onClick={onOpen}
            elevation={0}
            sx={{
                width: "100%",
                p: { xs: 1.5, sm: 1.75 },
                borderRadius: "10px",
                border: "1px solid #dfe7f0",
                bgcolor: inDevelopment ? "#fafbfc" : "#ffffff",
                color: "inherit",
                textAlign: "left",
                cursor: "pointer",
                font: "inherit",
                display: "flex",
                alignItems: "center",
                gap: 1.5,
                transition: "border-color 160ms ease, box-shadow 160ms ease",
                "&:hover": {
                    borderColor: feature.accent,
                    boxShadow: "0 10px 26px rgba(15,61,138,0.10)",
                },
                "&:focus-visible": {
                    outline: `3px solid ${feature.tint}`,
                    outlineOffset: 2,
                },
            }}
        >
            <Box
                sx={{
                    flex: "0 0 auto",
                    width: 46,
                    height: 46,
                    display: "grid",
                    placeItems: "center",
                    borderRadius: "10px",
                    bgcolor: inDevelopment ? "#eef1f5" : feature.tint,
                    color: inDevelopment ? "#8a97a8" : feature.accent,
                }}
            >
                <FeatureIcon sx={{ fontSize: 25 }} />
            </Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Stack direction="row" alignItems="center" useFlexGap flexWrap="wrap" columnGap={0.75} rowGap={0.5}>
                    <Typography component="h3" sx={{ fontSize: 16.5, fontWeight: 900, color: inDevelopment ? "#66758a" : "#102033", mr: 0.25 }}>
                        {feature.name}
                    </Typography>
                    <FeatureTags feature={feature} memberActive={memberActive} />
                </Stack>
                <Typography
                    sx={{
                        mt: 0.5,
                        color: "#66758a",
                        fontSize: 13,
                        lineHeight: 1.55,
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                    }}
                >
                    {feature.description}
                </Typography>
            </Box>
            <ChevronRightIcon sx={{ flex: "0 0 auto", color: inDevelopment ? "#b4bfcc" : feature.accent }} />
        </Paper>
    );
}

export default function Dashboard({ userInfo, comingSoonFeature }) {
    const navigate = useNavigate();

    const memberActive = Boolean(userInfo?.membership?.is_member);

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
                py: { xs: 2.5, md: 4.5 },
            }}
        >
            <Container maxWidth="lg">
                <Box sx={{ mb: { xs: 2.5, md: 3.5 } }}>
                    <Typography sx={{ color: "#177dff", fontSize: 12.5, fontWeight: 800, mb: 0.5 }}>
                        SCOREHUB WORKSPACE
                    </Typography>
                    <Typography component="h1" sx={{ color: "#102033", fontWeight: 900, fontSize: { xs: 28, md: 34 } }}>
                        功能中心
                    </Typography>
                    <Typography sx={{ mt: 0.75, color: "#66758a", maxWidth: 640, fontSize: { xs: 14, md: 15 } }}>
                        {userInfo?.username ? `${userInfo.nickname || userInfo.username}，欢迎回来。` : "欢迎回来。"}
                        选择一个工具，开始新的牌局或活动记录。
                    </Typography>
                </Box>

                <Stack spacing={{ xs: 3, md: 4 }}>
                    {SECTIONS.map((section) => (
                        <Box component="section" key={section.id} aria-labelledby={`section-${section.id}`}>
                            <Stack direction="row" alignItems="baseline" spacing={1} sx={{ mb: 1.25 }}>
                                <Typography id={`section-${section.id}`} component="h2" sx={{ fontSize: 18, fontWeight: 900, color: "#102033" }}>
                                    {section.title}
                                </Typography>
                                <Typography sx={{ fontSize: 12.5, color: "#8a97a8", fontWeight: 700 }}>
                                    {section.caption}
                                </Typography>
                            </Stack>
                            <Box
                                sx={{
                                    display: "grid",
                                    gridTemplateColumns: {
                                        xs: "minmax(0, 1fr)",
                                        md: "repeat(2, minmax(0, 1fr))",
                                        lg: "repeat(3, minmax(0, 1fr))",
                                    },
                                    gap: { xs: 1.25, md: 1.75 },
                                }}
                            >
                                {section.features.map((feature) => (
                                    <FeatureCard
                                        key={feature.id}
                                        feature={feature}
                                        memberActive={memberActive}
                                        onOpen={() => navigate(feature.path)}
                                    />
                                ))}
                            </Box>
                        </Box>
                    ))}
                </Stack>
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
