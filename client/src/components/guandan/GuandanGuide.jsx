import { Box, Button, Collapse, Paper, Stack, Typography } from "@mui/material";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

const ACCENT = "#b45309";
const shot = (name) => `${import.meta.env.BASE_URL}guide/guandan/${name}.jpg`;

const STEPS = [
    {
        title: "从功能中心进入「掼蛋」",
        text: "在功能中心的「牌桌游戏」分组里点「掼蛋」，随时新建或继续牌局。",
        image: "dashboard",
    },
    {
        title: "点「新建线上牌局」建桌",
        text: "直接点「创建并进入牌桌」即可开房；需要改出牌时限（15/30/60 秒）或「仅登录用户可坐下」时展开「高级设置」。",
        image: "create",
    },
    {
        title: "大厅补电脑或发链接，满 4 人点「开局」",
        text: "1/3 号位为甲队、2/4 号位为乙队。点「复制邀请链接」发给朋友，空位可点「加电脑」（简单/普通/困难），坐满后点「开局」。",
        image: "lobby",
    },
    {
        title: "牌桌全貌：级数、队友与两副牌记牌器",
        text: "顶部实时显示我方/对方级数和本把打几，对家标「队友」；顶部两副牌记牌器可随时点开看花色或隐藏。",
        image: "table",
    },
    {
        title: "点牌、划牌，用「提示」和「出牌」",
        text: "点单张选牌，或按住横向划过一串自动提牌；拿不准就点「提示」，不想跟点「不出」。",
        image: "turn",
    },
    {
        title: "红桃级牌（逢人配）可「选择牌型」",
        text: "红桃级牌带红色「配」角标，可替代除王外的任意牌；一手牌有多种解释时会弹出「选择牌型」，选定后打出。",
        image: "wild-choice",
    },
    {
        title: "进贡与还贡：高亮候选牌",
        text: "从第二把起，上把输方需进贡除红桃级牌外最大的一张（两张大王可抗贡），高亮牌中选一张点「进贡」。",
        image: "tribute",
    },
    {
        title: "收到贡牌后还一张 2-10",
        text: "收贡方从高亮的 2-10 自然牌中选一张点「还贡」，之后由进贡最大牌的一方先出。",
        image: "return",
    },
    {
        title: "每把结束按名次亮牌升级",
        text: "一队两人都出完即结束，按头游到末游亮出剩牌并计算升 1/2/3 级；点「准备」或等待 8 秒自动开下一把。",
        image: "result",
    },
    {
        title: "详情页随时回看逐把记录",
        text: "在牌局详情页可查看两队当前级数、每把名次、升级幅度与抗贡情况，点「进入牌桌」随时回到牌桌。",
        image: "detail",
    },
];

const RULES = [
    ["级牌与逢人配", "2 < … < A < 级牌 < 小王 < 大王；两张红桃级牌为逢人配，单出/成对按普通级牌，组合时可替非王任意牌。"],
    ["炸弹顺序", "4 炸 < 5 炸 < 同花顺 < 6 炸 < 7 炸 < 8 炸 < 9 炸 < 10 炸 < 天王炸（两小王 + 两大王）。"],
    ["升级与过 A", "双下升 3 级、队友三游升 2 级、队友末游升 1 级，A 封顶；打 A 时拿头游且队友非末游即赢下整局。"],
    ["接风与托管", "出完最后一手后其余在手者皆不要，由队友接风首出；超时由普通电脑代打并进入托管，可点「取消托管」收回。"],
];

export default function GuandanGuide({ open, onToggle }) {
    return (
        <Paper sx={{ mb: 2.5, borderRadius: 3, border: "1px solid #f3d6a4", overflow: "hidden", bgcolor: "#fffdf8" }}>
            <Stack
                direction="row"
                alignItems="center"
                justifyContent="space-between"
                sx={{ px: 2, py: 1.25, bgcolor: "#fef3c7", cursor: "pointer" }}
                onClick={onToggle}
            >
                <Stack direction="row" spacing={1} alignItems="center">
                    <AutoStoriesOutlinedIcon sx={{ color: ACCENT }} />
                    <Typography sx={{ fontWeight: 900, fontSize: 15, color: "#78350f" }}>
                        掼蛋新手指南与规则说明
                    </Typography>
                </Stack>
                <Button
                    size="small"
                    endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                    sx={{ color: "#78350f", fontWeight: 800 }}
                >
                    {open ? "收起" : "展开"}
                </Button>
            </Stack>

            <Collapse in={open}>
                <Box sx={{ p: { xs: 1.75, sm: 2.5 } }}>
                    <Stack spacing={1} sx={{ mb: 2.5, p: 1.5, borderRadius: 2, bgcolor: "#fff7ed", border: "1px solid #fed7aa" }}>
                        <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#9a3412" }}>核心规则速览</Typography>
                        {RULES.map(([title, desc]) => (
                            <Typography key={title} sx={{ fontSize: 13, color: "#431407" }}>
                                <Box component="span" sx={{ fontWeight: 900 }}>{title}：</Box>{desc}
                            </Typography>
                        ))}
                    </Stack>

                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2 }}>
                        {STEPS.map((step, index) => (
                            <Paper key={step.image} variant="outlined" sx={{ p: 1.5, borderRadius: 2, bgcolor: "#fff", borderColor: "#e5e7eb" }}>
                                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.75 }}>
                                    <Box
                                        sx={{
                                            width: 22,
                                            height: 22,
                                            borderRadius: "50%",
                                            bgcolor: ACCENT,
                                            color: "#fff",
                                            display: "grid",
                                            placeItems: "center",
                                            fontSize: 12,
                                            fontWeight: 900,
                                            flexShrink: 0,
                                        }}
                                    >
                                        {index + 1}
                                    </Box>
                                    <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#102033" }}>{step.title}</Typography>
                                </Stack>
                                <Typography sx={{ fontSize: 12.5, color: "#475569", mb: 1.25 }}>{step.text}</Typography>
                                <Box
                                    component="img"
                                    src={shot(step.image)}
                                    alt={step.title}
                                    loading="lazy"
                                    sx={{
                                        width: "100%",
                                        borderRadius: 1.5,
                                        border: "1px solid #e2e8f0",
                                        display: "block",
                                    }}
                                />
                            </Paper>
                        ))}
                    </Box>
                </Box>
            </Collapse>
        </Paper>
    );
}
