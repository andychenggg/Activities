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
import ConstructionOutlinedIcon from "@mui/icons-material/ConstructionOutlined";
import QueryStatsOutlinedIcon from "@mui/icons-material/QueryStatsOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import SiteFooter from "../components/SiteFooter";
import { BigTwoIcon, DouDizhuIcon, EightBallIcon, GuandanIcon, MahjongIcon, PokerChipIcon } from "../components/GameIcons";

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
                description: "2–4 人线下记剩几张；也能 4 人在线上和朋友或电脑真打，自动算罚分和排名。",
                path: "/games/big-two",
                modes: ["线下记分", "线上对战"],
                accent: "#e04f36",
                tint: "#fff0ec",
                icon: BigTwoIcon,
            },
            {
                id: "dou-dizhu",
                name: "斗地主",
                description: "3 人，线下记地主、谁赢、炸了几次；也能在线上和朋友或电脑真打一局。",
                path: "/games/dou-dizhu",
                modes: ["线下记分", "线上对战"],
                accent: "#0d9488",
                tint: "#e7f8f5",
                icon: DouDizhuIcon,
            },
            {
                id: "texas-holdem",
                name: "德州扑克",
                description: "有牌没筹码？手机当筹码自动算边池；没有牌也能线上对战、加电脑补位。",
                path: "/games/texas-holdem",
                modes: ["线下记分", "线上对战"],
                accent: "#2563eb",
                tint: "#eaf2ff",
                icon: PokerChipIcon,
            },
            {
                id: "guandan",
                name: "掼蛋",
                description: "线下实体牌手机记级与全桌确认；也能 4 人线上对战，逢人配、进贡还贡接风打过 A。",
                path: "/games/guandan",
                modes: ["线下记分", "线上对战"],
                accent: "#b45309",
                tint: "#fef3c7",
                icon: GuandanIcon,
            },
            {
                id: "mahjong",
                name: "麻将",
                description: "3–4 人通用麻将筹码记分台，支持房主单机记账看账或每人手机入座核对确认。",
                path: "/games/mahjong",
                modes: ["单机记分", "多人核对"],
                accent: "#7c3aed",
                tint: "#f2edff",
                icon: MahjongIcon,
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
                icon: EightBallIcon,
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

// “进行中”栏：各模块未结束牌局的展示信息与详情页路径。
const IN_PROGRESS_MODULES = {
    "big-two": { label: "锄大D", icon: BigTwoIcon, accent: "#e04f36", tint: "#fff0ec", path: (id) => `/games/big-two/${id}` },
    "dou-dizhu": { label: "斗地主", icon: DouDizhuIcon, accent: "#0d9488", tint: "#e7f8f5", path: (id) => `/games/dou-dizhu/${id}` },
    "texas-holdem": { label: "德州扑克", icon: PokerChipIcon, accent: "#2563eb", tint: "#eaf2ff", path: (id) => `/games/texas-holdem/${id}` },
    "guandan": { label: "掼蛋", icon: GuandanIcon, accent: "#b45309", tint: "#fef3c7", path: (id) => `/games/guandan/${id}` },
    "guandan-score": { label: "掼蛋记分", icon: GuandanIcon, accent: "#b45309", tint: "#fef3c7", path: (id) => `/games/guandan/score/${id}` },
    "mahjong": { label: "麻将", icon: MahjongIcon, accent: "#7c3aed", tint: "#f2edff", path: (id) => `/games/mahjong/${id}` },
    "chinese-eight-ball": { label: "中式八球", icon: EightBallIcon, accent: "#087463", tint: "#e6f6f0", path: (id) => `/games/billiards/chinese-eight-ball/${id}` },
    "chase-score": { label: "追分", icon: EightBallIcon, accent: "#3155a6", tint: "#eef2fb", path: (id) => `/games/billiards/chase-score/${id}` },
};

// SQLite CURRENT_TIMESTAMP 为 UTC 的 "YYYY-MM-DD HH:MM:SS"，iOS Safari 不能直接解析，先转成 ISO。
const parseDbTime = (value) => {
    if (!value) return null;
    const text = String(value);
    const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text.replace(" ", "T") : `${text.replace(" ", "T")}Z`;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : date;
};

const relativeTimeText = (value) => {
    const date = parseDbTime(value);
    if (!date) return "";
    const minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
    if (minutes < 1) return "刚刚";
    if (minutes < 60) return `${minutes} 分钟前`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.round(hours / 24);
    if (days < 30) return `${days} 天前`;
    return new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" }).format(date);
};

const progressText = (game) => {
    if (game.module === "guandan-score") {
        if (game.status === "lobby") return "等待入座";
        if (game.round_count > 0) return `第 ${game.round_count} 局进行中`;
        return "进行中";
    }
    if ((game.module === "texas-holdem" || game.module === "mahjong") && game.status === "waiting") return "等待开局";
    if (game.round_count > 0) return game.module === "texas-holdem" ? `已打 ${game.round_count} 手` : `已打 ${game.round_count} 把`;
    if (game.round_count === 0) return "还没开打";
    return "进行中";
};

function InProgressStrip({ games, onOpen }) {
    return (
        <Box component="section" aria-labelledby="section-in-progress" sx={{ mb: { xs: 3, md: 4 } }}>
            <Stack direction="row" alignItems="baseline" spacing={1} sx={{ mb: 1.25 }}>
                <Typography id="section-in-progress" component="h2" sx={{ fontSize: 18, fontWeight: 900, color: "#102033" }}>
                    进行中
                </Typography>
                <Typography sx={{ fontSize: 12.5, color: "#8a97a8", fontWeight: 700 }}>
                    {games.length} 局未结束，点一下接着打
                </Typography>
            </Stack>
            <Box
                sx={{
                    display: "flex",
                    gap: 1.25,
                    overflowX: "auto",
                    mx: { xs: -2, sm: 0 },
                    px: { xs: 2, sm: 0 },
                    pb: 0.75,
                    scrollSnapType: "x proximity",
                    scrollPaddingInline: { xs: "16px", sm: 0 },
                    scrollbarWidth: "thin",
                }}
            >
                {games.map((game) => {
                    const meta = IN_PROGRESS_MODULES[game.module];
                    if (!meta) return null;
                    const ModuleIcon = meta.icon;
                    return (
                        <Paper
                            key={`${game.module}-${game.id}`}
                            component="button"
                            type="button"
                            onClick={() => onOpen(meta.path(game.id))}
                            elevation={0}
                            sx={{
                                flex: "0 0 auto",
                                width: 212,
                                p: 1.5,
                                borderRadius: "10px",
                                border: "1px solid #dfe7f0",
                                borderTop: `3px solid ${meta.accent}`,
                                bgcolor: "#ffffff",
                                color: "inherit",
                                textAlign: "left",
                                cursor: "pointer",
                                font: "inherit",
                                scrollSnapAlign: "start",
                                "&:hover": { borderColor: meta.accent, boxShadow: "0 10px 26px rgba(15,61,138,0.10)" },
                                "&:focus-visible": { outline: `3px solid ${meta.tint}`, outlineOffset: 2 },
                            }}
                        >
                            <Stack direction="row" alignItems="center" spacing={0.75} sx={{ color: meta.accent }}>
                                <ModuleIcon sx={{ fontSize: 18 }} />
                                <Typography sx={{ fontSize: 12, fontWeight: 900 }}>{meta.label}</Typography>
                            </Stack>
                            <Typography noWrap sx={{ mt: 0.75, fontSize: 15.5, fontWeight: 900, color: "#102033" }}>
                                {game.name}
                            </Typography>
                            <Typography noWrap sx={{ mt: 0.25, fontSize: 12.5, color: "#66758a" }}>
                                {progressText(game)} · {relativeTimeText(game.updated_at)}
                            </Typography>
                        </Paper>
                    );
                })}
            </Box>
        </Box>
    );
}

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
    const [inProgressGames, setInProgressGames] = useState([]);

    useEffect(() => {
        let cancelled = false;
        api.getInProgressGames()
            .then((response) => {
                if (!cancelled && Array.isArray(response.data)) setInProgressGames(response.data);
            })
            .catch(() => {
                // “进行中”只是快捷入口，失败时静默隐藏，不影响功能中心其余部分。
            });
        return () => {
            cancelled = true;
        };
    }, []);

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

                {inProgressGames.length > 0 && <InProgressStrip games={inProgressGames} onOpen={navigate} />}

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
