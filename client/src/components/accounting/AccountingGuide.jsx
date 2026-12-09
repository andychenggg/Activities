import { Box, Button, Collapse, Paper, Stack, Typography } from "@mui/material";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import DirectionsCarOutlinedIcon from "@mui/icons-material/DirectionsCarOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HomeWorkOutlinedIcon from "@mui/icons-material/HomeWorkOutlined";
import RestaurantOutlinedIcon from "@mui/icons-material/RestaurantOutlined";
import ScienceOutlinedIcon from "@mui/icons-material/ScienceOutlined";
import SportsBasketballOutlinedIcon from "@mui/icons-material/SportsBasketballOutlined";

// 插图是真实页面截图（示例账本数据），由 client/scripts/capture-accounting-guide.cjs 生成；
// UI 改动后重新运行脚本，保证指南与页面一致。
const shot = (name) => `/guide/accounting/${name}.jpg`;

const SCENARIOS = [
    { icon: <DirectionsCarOutlinedIcon />, label: "自驾旅行", color: "#177dff" },
    { icon: <RestaurantOutlinedIcon />, label: "聚餐 AA", color: "#ff6b4a" },
    { icon: <HomeWorkOutlinedIcon />, label: "合租水电", color: "#0d9488" },
    { icon: <SportsBasketballOutlinedIcon />, label: "球局场地", color: "#f59e0b" },
];

const STEPS = [
    { title: "在「人员」里加人", text: "输入名字，点「添加」。", image: "step-people", alt: "人员区：输入名字后点添加" },
    { title: "在「支出记录」里记账", text: "选谁付的、填金额和备注，点「提交」。", image: "step-expense", alt: "支出记录：选付款人、填金额和备注" },
    { title: "看结算", text: "点「查看最佳平账方案」，照着转账。", image: "step-settle", alt: "结算卡片上的查看最佳平账方案按钮" },
];

const FEATURES = [
    {
        title: "有人只来半程？按份数分摊",
        text: "默认每人 1 份＝AA。打开开关后，只来一天的人填 0.5，少摊一半。",
        where: "人员 → 按份数分摊（高级）",
        image: "feature-weight",
    },
    {
        title: "一次记多笔",
        text: "填完金额按回车，自动加一行；全部填好再一起提交。",
        where: "支出记录 → 金额框按回车",
        image: "feature-batch",
    },
    {
        title: "固定搭子存成模板",
        text: "常一起玩的人保存一次，下次在新活动里一键导入。",
        where: "人员 → 人员模板",
        image: "feature-template",
    },
    {
        title: "发给大家核对",
        text: "把结算图片发到群里，或生成免登录链接，没注册也能看明细。",
        where: "页面最下方 → 导出与共享",
        image: "feature-share",
    },
];

function SectionTitle({ children }) {
    return (
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1.5 }}>
            <Box sx={{ width: 4, height: 18, borderRadius: 99, bgcolor: "#177dff" }} />
            <Typography component="h3" sx={{ fontSize: 16.5, fontWeight: 900, color: "#102033" }}>
                {children}
            </Typography>
        </Stack>
    );
}

function GuideShot({ name, alt, maxWidth = 360 }) {
    return (
        <Box
            component="img"
            src={shot(name)}
            alt={alt}
            loading="lazy"
            sx={{
                display: "block",
                width: "100%",
                maxWidth,
                height: "auto",
                borderRadius: 2,
                border: "1px solid #dfe7f0",
                boxShadow: "0 8px 20px rgba(15,61,138,0.08)",
                bgcolor: "#f4f8fc",
            }}
        />
    );
}

export default function AccountingGuide({ open, onToggle, onCreateSample, sampleLoading }) {
    return (
        <Paper
            elevation={0}
            sx={{
                mb: 3,
                borderRadius: "12px",
                border: "1px solid #dfe7f0",
                overflow: "hidden",
                bgcolor: "#ffffff",
            }}
        >
            <Stack
                direction="row"
                alignItems="center"
                spacing={1.25}
                sx={{ px: { xs: 2, md: 3 }, py: 1.75, borderBottom: open ? "1px solid #edf2f7" : 0, bgcolor: "#fbfdff" }}
            >
                <AutoStoriesOutlinedIcon sx={{ color: "#177dff" }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900, color: "#102033" }}>一图看懂活动算账</Typography>
                    {!open && (
                        <Typography sx={{ fontSize: 12.5, color: "#8491a3" }} noWrap>
                            适合什么场景、怎么用、有哪些好用的功能
                        </Typography>
                    )}
                </Box>
                <Button
                    size="small"
                    onClick={onToggle}
                    endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                    sx={{ flexShrink: 0 }}
                >
                    {open ? "收起" : "展开指南"}
                </Button>
            </Stack>

            <Collapse in={open} unmountOnExit>
                <Box sx={{ px: { xs: 2, md: 3 }, py: { xs: 2.5, md: 3 } }}>
                    {/* 1. 适合什么场景 + 最终得到什么 */}
                    <SectionTitle>多人一起花钱，最后算清谁该转给谁</SectionTitle>
                    <Stack direction="row" flexWrap="wrap" gap={1} sx={{ mb: 2 }}>
                        {SCENARIOS.map((s) => (
                            <Stack
                                key={s.label}
                                direction="row"
                                alignItems="center"
                                spacing={0.75}
                                sx={{ px: 1.25, py: 0.75, borderRadius: 99, bgcolor: `${s.color}14`, color: s.color }}
                            >
                                {s.icon}
                                <Typography sx={{ fontSize: 13, fontWeight: 900 }}>{s.label}</Typography>
                            </Stack>
                        ))}
                    </Stack>
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 1.5, sm: 3 }} alignItems={{ xs: "stretch", sm: "center" }}>
                        <Box sx={{ flex: "0 0 auto", width: { xs: "100%", sm: 300 } }}>
                            <GuideShot name="overview-transfer" alt="最佳平账方案：阿杰转给小红 200 元，阿强转给小明 120 元" maxWidth={300} />
                        </Box>
                        <Box>
                            <Typography sx={{ fontWeight: 900, color: "#102033" }}>记完账，直接得到这张转账清单</Typography>
                            <Typography sx={{ mt: 0.5, fontSize: 13.5, color: "#66758a" }}>
                                例子：4 人自驾游，花了 ¥1400，各自垫付不同。系统算出只需转 2 次就两清。
                            </Typography>
                            <Typography sx={{ mt: 1, fontSize: 12, color: "#a3afbf" }}>
                                不适合：只有你一个人花钱的日常记账。
                            </Typography>
                        </Box>
                    </Stack>

                    {/* 2. 三步上手 */}
                    <Box sx={{ mt: 3.5 }}>
                        <SectionTitle>三步上手</SectionTitle>
                        <Box
                            sx={{
                                display: "grid",
                                gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" },
                                gap: { xs: 2.5, md: 2 },
                            }}
                        >
                            {STEPS.map((step, index) => (
                                <Box key={step.title}>
                                    <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.25 }}>
                                        <Box
                                            sx={{
                                                width: 24,
                                                height: 24,
                                                borderRadius: "50%",
                                                bgcolor: "#177dff",
                                                color: "#fff",
                                                display: "grid",
                                                placeItems: "center",
                                                fontSize: 13,
                                                fontWeight: 900,
                                                flexShrink: 0,
                                            }}
                                        >
                                            {index + 1}
                                        </Box>
                                        <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{step.title}</Typography>
                                    </Stack>
                                    <Typography sx={{ mb: 1, ml: 4, fontSize: 13, color: "#66758a" }}>{step.text}</Typography>
                                    <GuideShot name={step.image} alt={step.alt} />
                                </Box>
                            ))}
                        </Box>
                        {onCreateSample && (
                            <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "center" }} spacing={1.25} sx={{ mt: 2.5 }}>
                                <Button
                                    variant="outlined"
                                    startIcon={<ScienceOutlinedIcon />}
                                    onClick={onCreateSample}
                                    disabled={sampleLoading}
                                >
                                    {sampleLoading ? "正在生成示例" : "生成这个示例账本试试"}
                                </Button>
                                <Typography sx={{ fontSize: 12.5, color: "#8491a3" }}>
                                    截图里就是示例数据，生成后可随便改、随时删除。
                                </Typography>
                            </Stack>
                        )}
                    </Box>

                    {/* 3. 你可能不知道的功能 */}
                    <Box sx={{ mt: 3.5 }}>
                        <SectionTitle>你可能不知道的功能</SectionTitle>
                        <Box
                            sx={{
                                display: "grid",
                                gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))", lg: "repeat(4, minmax(0, 1fr))" },
                                gap: 1.5,
                            }}
                        >
                            {FEATURES.map((feature) => (
                                <Box key={feature.title} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #e8eef5" }}>
                                    <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{feature.title}</Typography>
                                    <Typography sx={{ mt: 0.25, mb: 1, fontSize: 13, color: "#66758a" }}>{feature.text}</Typography>
                                    <GuideShot name={feature.image} alt={feature.title} />
                                    <Typography sx={{ mt: 0.75, fontSize: 11.5, color: "#177dff", fontWeight: 800 }}>
                                        在哪：{feature.where}
                                    </Typography>
                                </Box>
                            ))}
                        </Box>
                    </Box>
                </Box>
            </Collapse>
        </Paper>
    );
}
