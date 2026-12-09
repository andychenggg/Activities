import { Box, Button, Collapse, Link, Paper, Stack, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import GitHubIcon from "@mui/icons-material/GitHub";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import { useNavigate } from "react-router-dom";
import { authorMailto, siteInfo } from "../../config/siteInfo";

const TEAL = "#0d9488";

// 指南插图全部是真实页面截图，由 client/scripts/capture-dou-dizhu-guide.cjs 生成：
// 示例数据经 server/dou-dizhu.js 计算，图上的按钮、数字与真实使用完全一致。
const shot = (name) => `/guide/dou-dizhu/${name}.jpg`;

const INTRO_LINES = [
    `我是 ${siteInfo.author.name}，做了这个斗地主记分工具`,
    "三个人用真的纸牌打，手机只负责记分",
    "每把点几下：谁当地主、谁赢了、炸了几次",
    "无需下载，手机浏览器打开即用",
    "散场一键生成战绩图，发到群里",
];

const STEPS = [
    { title: "建局，填上三个名字", text: "规则用默认就行，直接点「创建并开始记分」。", image: "step-create" },
    { title: "每打完一把，点「新增一把」", text: "选地主、谁赢、谁打了炸弹。下面会实时算出这把每人得失，确认后保存。", image: "step-record" },
    { title: "散场点「结算牌局」", text: "看排名和牌风，点「保存战绩图」发到群里。", image: "step-settle" },
];

// 规则概览：【分类】+「粗体名称（适用场景）：一句话」
const RULE_GROUPS = [
    {
        name: "底分",
        items: [["默认 3 分", "不叫分的朋友局", "每把的基础分。叫地主叫 1/2/3 分的，记录时把这把底分改成叫的分。"]],
    },
    {
        name: "炸弹 / 王炸",
        items: [
            ["每次翻倍", "默认 · 最常见", "1 个炸弹 ×2，2 个 ×4，谁打的都算。"],
            ["每次加一倍底分", "想打得温和", "1 个炸弹多加 1 份底分，2 个多加 2 份。"],
        ],
    },
    {
        name: "春天 / 反春天",
        items: [
            ["每次翻倍", "默认", "地主一口气打完、农民一张没出是春天；农民先走完、地主只出过一手是反春天。"],
            ["每次加一倍底分", "想打得温和", "同样只多加 1 份底分。"],
        ],
    },
    {
        name: "积分模式",
        items: [
            ["三人互补", "默认 · 常见打法", "地主赢了两个农民各给一份，输了赔两份，三人总分始终为 0。"],
            ["胜方只加分", "不想有人扣分", "赢的人加分，输的人不扣分，只比谁赢得多。"],
        ],
        note: "初始积分、底分、积分模式、炸弹和春天规则都在建局时的「高级设置」里，不改就是默认。",
    },
];

const DEFAULT_STEPS = [
    "定单价：本把底分（默认 3），每有一个炸弹或春天就 ×2，得到这把的「公共单价」。",
    "农民按单价输赢：地主赢，每个农民各输一份单价；农民赢，每个农民各赢一份。",
    "地主拿两份：地主一个人对两个农民，所以输赢都是两份单价。",
    "累计排名：每把得失加到当前积分上，散场时积分最高的排第一。",
];

const SPECIAL_CASES = [
    { title: "农民赢了，还有人打了炸弹", text: "单价 3 × 2 = 6：地主输两份 -12，两个农民各 +6。", image: "case-bomb" },
    { title: "地主打出春天，还炸了一次", text: "炸弹和春天都 ×2：单价 3 × 2 × 2 = 12，地主 +24。", image: "case-spring" },
    { title: "只有一个农民加倍", text: "开启额外翻倍后，小红加倍只影响她和地主：小红 +6，阿强 +3，地主 -9。", image: "case-extra" },
];

const FEATURES = [
    {
        title: "记错了随时改",
        text: "每一把都能编辑或删除，积分立刻重算；结算后还能「重新开启」接着打。",
        where: "对局页 → 每把右上角的铅笔 / 垃圾桶",
        image: "feature-edit",
    },
    {
        title: "规则不一样？用高级设置",
        text: "接着上次的分数打、改底分、换成胜方只加分、炸弹只加底分，建局时一次设好。",
        where: "创建新局 → 高级设置",
        image: "feature-advanced",
    },
    {
        title: "战况总结和战绩图",
        text: "结算后按积分排名，每人一个牌风标签，统计地主胜、炸弹、春天，一键保存成图片。",
        where: "对局页 → 结算牌局 → 保存战绩图",
        image: "feature-summary",
    },
    {
        title: "玩家单独加倍",
        text: "你们有「看牌后加倍」的玩法？打开后每把可给某个人记加倍次数，只按他和地主之间结算。",
        where: "高级设置 → 允许玩家额外翻倍（进对局后也能在「翻倍设置」里开关）",
        image: "feature-extra",
    },
];

const MORE_GAMES = [
    { label: "锄大D记分", path: "/games/big-two" },
    { label: "德州扑克现金桌", path: "/games/texas-holdem" },
    { label: "桌球记分", path: "/games/billiards" },
    { label: "活动算账", path: "/accounting" },
];

function SectionTitle({ children }) {
    const line = { flex: 1, height: "1px", background: `linear-gradient(90deg, transparent, ${TEAL}66)` };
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

/** 真实页面截图，统一圆角描边，手机上占满宽度 */
const Shot = ({ name, alt, maxWidth = 390 }) => (
    <Box
        component="img"
        src={shot(name)}
        alt={alt}
        loading="lazy"
        sx={{ display: "block", width: "100%", maxWidth, mx: "auto", height: "auto", borderRadius: "10px", border: "1px solid #e3ebf2", boxShadow: "0 6px 18px rgba(16,32,51,.06)", bgcolor: "#f6f8fb" }}
    />
);

export default function DouDizhuGuide({ open, onToggle, onCreate }) {
    const navigate = useNavigate();
    return (
        <Paper elevation={0} sx={{ mb: 2.5, borderRadius: "12px", border: "1px solid #dfe7f0", overflow: "hidden", bgcolor: "#fff" }}>
            <Stack direction="row" alignItems="center" spacing={1.25} sx={{ px: { xs: 2, md: 3 }, py: 1.75, borderBottom: open ? "1px solid #e1efec" : 0, bgcolor: "#f4fbf9" }}>
                <AutoStoriesOutlinedIcon sx={{ color: TEAL }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900, color: "#102033" }}>斗地主记分指南</Typography>
                    {!open && <Typography sx={{ fontSize: 12.5, color: "#8491a3" }} noWrap>适合什么场景、怎么记、算分规则、好用的功能</Typography>}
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
                        <Typography sx={{ pt: 0.5, fontSize: 12.5, color: "#a3afbf" }}>下面的图都是真实页面截图，照着点就行</Typography>
                    </Stack>
                    <Shot name="overview-game" alt="斗地主对局页：当前积分和逐把记录" />
                    <Box sx={{ mt: 1.75, display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1 }}>
                        <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#effaf4" }}>
                            <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#197444" }}>适合你，如果……</Typography>
                            <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>三个人线下聚会，桌上有一副纸牌，想有人帮忙记分，不用纸笔、不吵“刚才炸了几次”。</Typography>
                        </Box>
                        <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#f7f9fc" }}>
                            <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#66758a" }}>暂时不适合</Typography>
                            <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>手边没有纸牌、想直接在手机上发牌出牌（线上对局在规划中）；四人斗地主等其他玩法。</Typography>
                        </Box>
                    </Box>

                    <Box sx={{ mt: 4 }}>
                        <SectionTitle>三步上手</SectionTitle>
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" }, gap: 2.5 }}>
                            {STEPS.map((step, index) => (
                                <Box key={step.title}>
                                    <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
                                        <Box sx={{ width: 24, height: 24, flexShrink: 0, borderRadius: "50%", bgcolor: TEAL, color: "#fff", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 900 }}>{index + 1}</Box>
                                        <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{step.title}</Typography>
                                    </Stack>
                                    <Typography sx={{ mb: 1, fontSize: 13, color: "#66758a" }}>{step.text}</Typography>
                                    <Shot name={step.image} alt={step.title} />
                                </Box>
                            ))}
                        </Box>
                        {onCreate && <Box sx={{ mt: 2, textAlign: "center" }}><Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={onCreate}>现在就建一局</Button></Box>}
                    </Box>

                    <Box sx={{ mt: 4 }}>
                        <SectionTitle>规则概览</SectionTitle>
                        <Typography sx={{ mb: 1.5, fontSize: 13.5, color: "#33445a" }}>
                            各地打法不同，下面是能调的规则。没特别要求就用默认，建局时一个都不用改：
                        </Typography>
                        <Stack spacing={1.75}>
                            {RULE_GROUPS.map(group => (
                                <Box key={group.name}>
                                    <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: TEAL, mb: 0.5 }}>【{group.name}】</Typography>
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
                        <SectionTitle>默认规则详解</SectionTitle>
                        <Stack spacing={0.6}>
                            {DEFAULT_STEPS.map((text, index) => (
                                <Typography key={text} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>{index + 1}、{text}</Typography>
                            ))}
                        </Stack>
                        <Note>炸弹记在打出它的人名下，只是为了战绩统计；不管谁炸的，本把单价都一样翻倍。</Note>

                        <Typography sx={{ mt: 2.25, mb: 1, fontSize: 13.5, fontWeight: 900, color: TEAL }}>【特殊案例】</Typography>
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" }, gap: 2 }}>
                            {SPECIAL_CASES.map(item => (
                                <Box key={item.title}>
                                    <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033" }}>{item.title}</Typography>
                                    <Typography sx={{ mt: 0.25, mb: 0.75, fontSize: 12.5, color: "#66758a" }}>{item.text}</Typography>
                                    <Shot name={item.image} alt={item.title} />
                                </Box>
                            ))}
                        </Box>
                    </Box>

                    <Box sx={{ mt: 4 }}>
                        <SectionTitle>你可能不知道的功能</SectionTitle>
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 1.5 }}>
                            {FEATURES.map(feature => (
                                <Box key={feature.title} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #e1efec" }}>
                                    <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{feature.title}</Typography>
                                    <Typography sx={{ mt: 0.25, mb: 1, fontSize: 13, color: "#66758a" }}>{feature.text}</Typography>
                                    <Shot name={feature.image} alt={feature.title} />
                                    <Typography sx={{ mt: 0.75, fontSize: 11.5, color: TEAL, fontWeight: 800 }}>在哪：{feature.where}</Typography>
                                </Box>
                            ))}
                        </Box>
                    </Box>

                    {/* 结尾：号召 + 网址 + 关注作者 + 更多玩法 */}
                    <Stack alignItems="center" spacing={0.6} sx={{ mt: 4, pt: 3, borderTop: "1px dashed #cfe6e1", textAlign: "center" }}>
                        <Typography sx={{ fontSize: 15, fontWeight: 900, color: "#102033" }}>叫上牌友，下次斗地主就用它记分吧</Typography>
                        <Typography sx={{ fontSize: 13, color: "#66758a" }}>记住网址，手机浏览器打开就能用</Typography>
                        <Typography sx={{ fontSize: 14, fontWeight: 900, color: TEAL }}>{siteInfo.siteUrl}</Typography>
                        <Typography sx={{ pt: 1, fontSize: 13, color: "#66758a" }}>觉得好用？关注作者、提建议，就是对我最好的鼓励～</Typography>
                        <Stack direction="row" spacing={1}>
                            <Button size="small" variant="outlined" color="secondary" startIcon={<GitHubIcon />} component={Link} href={siteInfo.author.githubUrl} target="_blank" rel="noopener noreferrer">关注作者</Button>
                            <Button size="small" variant="outlined" color="secondary" startIcon={<MailOutlineIcon />} component={Link} href={authorMailto("斗地主记分建议")}>提建议</Button>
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
