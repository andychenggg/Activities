import { Box, Button, Collapse, Link, Paper, Stack, Typography } from "@mui/material";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import GitHubIcon from "@mui/icons-material/GitHub";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import { useNavigate } from "react-router-dom";
import { authorMailto, siteInfo } from "../../config/siteInfo";
import {
    EditRoundVisual,
    HighlightsVisual,
    ManualModeVisual,
    OverviewVisual,
    PenaltyExampleVisual,
    ShareLinkVisual,
    StepCreateVisual,
    StepRecordVisual,
    StepSettleVisual,
} from "./BigTwoVisuals";

const RED = "#e04f36";

// 开头作者自述：一行一句，短句居中，参考公众号游戏规则文章的写法。
const INTRO_LINES = [
    `我是 ${siteInfo.author.name}，做了这个锄大D记分工具`,
    "大家用真的纸牌打，手机只负责记分",
    "2–4 人都能用，规则可以改成你们的打法",
    "无需下载，手机浏览器打开即用",
    "打完一键给每位牌友发战绩",
];

const STEPS = [
    { title: "建局，填上牌友名字", visual: <StepCreateVisual /> },
    { title: "每打完一把，记每人剩几张", visual: <StepRecordVisual /> },
    { title: "散场点结算，看排名", visual: <StepSettleVisual /> },
];

// 规则概览：【分类】+「粗体名称（适用场景）：一句话」
const RULE_GROUPS = [
    {
        name: "剩牌档位",
        items: [
            ["8 张以上 ×2", "默认", "手里牌多，说明这把被压得厉害。"],
            ["10 张以上 ×3", "默认", "比 8 张档更重。"],
            ["13 张 ×4", "默认", "一张都没出过，罚最重。"],
        ],
        note: "只取最高的一档，不叠加；不想要某档就把倍率改成 1。",
    },
    {
        name: "手里剩 2",
        items: [
            ["每张 2 翻一倍", "默认 · 朋友局最常见", "剩 1 张 ×2，剩 2 张 ×4，压着大牌不出代价很大。"],
            ["每张 2 多加一倍", "想温和一点", "剩 1 张 ×2，剩 2 张 ×3。"],
            ["每张 2 当多剩几张", "不喜欢乘倍率", "比如每张 2 算多剩 1 张，再按档位算。"],
        ],
    },
    {
        name: "不要倍率",
        items: [["手动张数", "新手 / 只想数张数", "剩几张记几分，没有任何加倍。"]],
    },
];

const DEFAULT_STEPS = [
    "数剩牌：这把结束时手里还剩几张，就是基础分。出完牌的人填 0，记为赢一把。",
    "看档位：剩 8 张以上 ×2、10 张以上 ×3、13 张 ×4，只取最高一档。",
    "看手里的 2：剩下的牌里每有一张 2，再翻一倍。",
    "相乘得罚分：每把罚分累加，散场时总罚分最少的人排第一。",
];

const SPECIAL_CASES = [
    { title: "剩 11 张，按 10 张档算", text: "档位只取最高一档：11 张够 10 张档，不再叠加 8 张档。", cards: 11, twos: 0 },
    { title: "一张没出还压着 2", text: "13 张档 ×4，再乘 2 的翻倍，是最重的一种情况。", cards: 13, twos: 1 },
    { title: "剩得少但压着 2", text: "剩牌没过 8 张就不乘档位，只算 2 的翻倍。", cards: 3, twos: 2 },
];

const FEATURES = [
    {
        title: "记错了随时改",
        text: "每一把都能编辑或删除；结算后还能重新开启接着打。",
        where: "对局页 → 每行右侧的铅笔 / 结算后「重新开启」",
        visual: <EditRoundVisual />,
    },
    {
        title: "结算自动评出亮点",
        text: "MVP、单把最重、收 2 最多、被抓 2 最多，一眼看出今晚谁最猛。",
        where: "对局页 → 结算牌局",
        visual: <HighlightsVisual />,
    },
    {
        title: "给每人发专属战绩",
        text: "一键复制链接发到群里，没注册也能看，还附带牌风标签。",
        where: "结算弹窗 → 玩家行右侧的链接图标",
        visual: <ShareLinkVisual />,
    },
    {
        title: "只想数张数？用手动模式",
        text: "不要倍率、剩几张就记几分，适合规则简单的朋友局。",
        where: "创建新局 → 高级设置 → 记分方式",
        visual: <ManualModeVisual />,
    },
];

const MORE_GAMES = [
    { label: "斗地主记分", path: "/games/dou-dizhu" },
    { label: "德州扑克现金桌", path: "/games/texas-holdem" },
    { label: "桌球记分", path: "/games/billiards" },
    { label: "活动算账", path: "/accounting" },
];

/** 居中分隔标题：——— 标题 ——— */
export function GuideSectionTitle({ children }) {
    const line = { flex: 1, height: "1px", background: `linear-gradient(90deg, transparent, ${RED}66)` };
    return (
        <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 1.75 }}>
            <Box sx={line} />
            <Typography component="h3" sx={{ fontSize: 16.5, fontWeight: 900, color: "#102033", whiteSpace: "nowrap" }}>{children}</Typography>
            <Box sx={{ ...line, transform: "scaleX(-1)" }} />
        </Stack>
    );
}

const Note = ({ children }) => (
    <Typography sx={{ mt: 1, fontSize: 12.5, color: "#66758a" }}>
        <Box component="span" sx={{ fontWeight: 900, color: "#8a6500" }}>注意：</Box>{children}
    </Typography>
);

export default function BigTwoGuide({ open, onToggle }) {
    const navigate = useNavigate();
    return (
        <Paper elevation={0} sx={{ mb: 2.5, borderRadius: "12px", border: "1px solid #dfe7f0", overflow: "hidden", bgcolor: "#fff" }}>
            <Stack direction="row" alignItems="center" spacing={1.25} sx={{ px: { xs: 2, md: 3 }, py: 1.75, borderBottom: open ? "1px solid #f3e6e2" : 0, bgcolor: "#fffaf8" }}>
                <AutoStoriesOutlinedIcon sx={{ color: RED }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900, color: "#102033" }}>锄大D记分指南</Typography>
                    {!open && <Typography sx={{ fontSize: 12.5, color: "#8491a3" }} noWrap>适合什么场景、怎么记、罚分规则、好用的功能</Typography>}
                </Box>
                <Button size="small" color="secondary" onClick={onToggle} endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />} sx={{ flexShrink: 0 }}>
                    {open ? "收起" : "展开指南"}
                </Button>
            </Stack>
            <Collapse in={open} unmountOnExit>
                <Box sx={{ px: { xs: 2, md: 3 }, py: { xs: 2.5, md: 3 }, maxWidth: 860, mx: "auto" }}>
                    {/* 开头：作者自述 + 一图看懂 */}
                    <Stack spacing={0.5} alignItems="center" sx={{ mb: 2, textAlign: "center" }}>
                        {INTRO_LINES.map(line => <Typography key={line} sx={{ fontSize: 14, color: "#33445a" }}>{line}</Typography>)}
                        <Typography sx={{ pt: 0.5, fontSize: 12.5, color: "#a3afbf" }}>欢迎体验，文末有更多玩法</Typography>
                    </Stack>
                    <OverviewVisual />
                    <Typography sx={{ mt: 1, fontSize: 12, color: "#a3afbf" }}>
                        暂不适合：手边没有纸牌、想直接在手机上打（线上对局在规划中）。
                    </Typography>

                    <Box sx={{ mt: 4 }}>
                        <GuideSectionTitle>三步上手</GuideSectionTitle>
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" }, gap: 1.5 }}>
                            {STEPS.map((step, index) => (
                                <Box key={step.title}>
                                    <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.75 }}>
                                        <Box sx={{ width: 24, height: 24, borderRadius: "50%", bgcolor: RED, color: "#fff", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 900 }}>{index + 1}</Box>
                                        <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{step.title}</Typography>
                                    </Stack>
                                    {step.visual}
                                </Box>
                            ))}
                        </Box>
                    </Box>

                    <Box sx={{ mt: 4 }}>
                        <GuideSectionTitle>规则概览</GuideSectionTitle>
                        <Typography sx={{ mb: 1.5, fontSize: 13.5, color: "#33445a" }}>
                            为了让“压着牌不出”付出代价，罚分会按剩牌多少和手里的 2 加倍。各地打法不同，建局时都能改：
                        </Typography>
                        <Stack spacing={1.75}>
                            {RULE_GROUPS.map(group => (
                                <Box key={group.name}>
                                    <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: RED, mb: 0.5 }}>【{group.name}】</Typography>
                                    <Stack spacing={0.4}>
                                        {group.items.map(([name, scene, text]) => (
                                            <Typography key={name} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                                                ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}（{scene}）</Box>：{text}
                                            </Typography>
                                        ))}
                                    </Stack>
                                    {group.note && <Note>{group.note}</Note>}
                                </Box>
                            ))}
                        </Stack>
                    </Box>

                    <Box sx={{ mt: 4 }}>
                        <GuideSectionTitle>默认规则详解</GuideSectionTitle>
                        <Stack spacing={0.6}>
                            {DEFAULT_STEPS.map((text, index) => (
                                <Typography key={text} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>{index + 1}、{text}</Typography>
                            ))}
                        </Stack>
                        <Box sx={{ mt: 1.25 }}><PenaltyExampleVisual cards={9} twos={1} /></Box>
                        <Note>「被抓2」填的是剩下的牌里有几张 2，不是被别人吃掉的 2。</Note>

                        <Typography sx={{ mt: 2.25, mb: 1, fontSize: 13.5, fontWeight: 900, color: RED }}>【特殊案例】</Typography>
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" }, gap: 1.5 }}>
                            {SPECIAL_CASES.map(item => (
                                <Box key={item.title}>
                                    <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033" }}>{item.title}</Typography>
                                    <Typography sx={{ mt: 0.25, mb: 0.75, fontSize: 12.5, color: "#66758a" }}>{item.text}</Typography>
                                    <PenaltyExampleVisual cards={item.cards} twos={item.twos} />
                                </Box>
                            ))}
                        </Box>
                    </Box>

                    <Box sx={{ mt: 4 }}>
                        <GuideSectionTitle>你可能不知道的功能</GuideSectionTitle>
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 1.5 }}>
                            {FEATURES.map(feature => (
                                <Box key={feature.title} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #f0e4e0" }}>
                                    <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{feature.title}</Typography>
                                    <Typography sx={{ mt: 0.25, mb: 1, fontSize: 13, color: "#66758a" }}>{feature.text}</Typography>
                                    {feature.visual}
                                    <Typography sx={{ mt: 0.75, fontSize: 11.5, color: RED, fontWeight: 800 }}>在哪：{feature.where}</Typography>
                                </Box>
                            ))}
                        </Box>
                    </Box>

                    {/* 结尾：号召 + 网址 + 关注作者 + 更多玩法 */}
                    <Stack alignItems="center" spacing={0.6} sx={{ mt: 4, pt: 3, borderTop: "1px dashed #f0d6ce", textAlign: "center" }}>
                        <Typography sx={{ fontSize: 15, fontWeight: 900, color: "#102033" }}>叫上牌友，下次打牌就用它记分吧</Typography>
                        <Typography sx={{ fontSize: 13, color: "#66758a" }}>记住网址，手机浏览器打开就能用</Typography>
                        <Typography sx={{ fontSize: 14, fontWeight: 900, color: RED }}>{siteInfo.siteUrl}</Typography>
                        <Typography sx={{ pt: 1, fontSize: 13, color: "#66758a" }}>觉得好用？关注作者、提建议，就是对我最好的鼓励～</Typography>
                        <Stack direction="row" spacing={1}>
                            <Button size="small" variant="outlined" color="secondary" startIcon={<GitHubIcon />} component={Link} href={siteInfo.author.githubUrl} target="_blank" rel="noopener noreferrer">关注作者</Button>
                            <Button size="small" variant="outlined" color="secondary" startIcon={<MailOutlineIcon />} component={Link} href={authorMailto("锄大D记分建议")}>提建议</Button>
                        </Stack>
                        <Typography sx={{ pt: 1.5, fontSize: 12.5, fontWeight: 900, color: "#8491a3" }}>更多聚会玩法</Typography>
                        <Stack direction="row" flexWrap="wrap" justifyContent="center" gap={0.75}>
                            {MORE_GAMES.map(game => (
                                <Button key={game.path} size="small" onClick={() => navigate(game.path)} sx={{ borderRadius: 99, bgcolor: "#f6f8fb", color: "#33445a", px: 1.5 }}>{game.label}</Button>
                            ))}
                        </Stack>
                    </Stack>
                </Box>
            </Collapse>
        </Paper>
    );
}
