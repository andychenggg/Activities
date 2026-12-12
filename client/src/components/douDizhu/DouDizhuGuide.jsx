import { Box, Button, Collapse, Link, Paper, Stack, Tab, Tabs, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import GitHubIcon from "@mui/icons-material/GitHub";
import { useNavigate } from "react-router-dom";
import { siteInfo } from "../../config/siteInfo";
import ContactEmail from "../ContactEmail";

const TEAL = "#0d9488";

// 指南插图全部是真实页面截图。线下记分由 client/scripts/capture-dou-dizhu-guide.cjs 生成：
// 示例数据经 server/dou-dizhu.js 计算，图上的按钮、数字与真实使用完全一致。
// 线上对局（online-*.jpg）由 client/scripts/capture-dou-dizhu-online-guide.cjs 生成：
// 脚本用临时库启动真实后端，真实点击建局、补电脑、叫分、出牌、托管打完一把后截图，电脑按真实策略出牌。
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

// 两种玩法分开讲：选上面的标签切换
const MODE_TABS = [
    { value: "offline", label: "线下记分", sub: "有纸牌" },
    { value: "online", label: "线上对局", sub: "没带纸牌" },
];

const ONLINE_INTRO = [
    "朋友不在一起，或者手边没有纸牌？",
    "系统洗牌发牌，每人手机上只看得到自己的牌",
    "叫分、出牌、比大小、记分全自动",
    "人不够就让电脑补位，三档难度",
];

const ONLINE_STEPS = [
    { title: "建局时选「线上对局」", text: "玩法默认经典（也有癞子、不洗牌），规则和线下一样，其余不用改，点「创建线上牌桌」。", image: "online-create" },
    { title: "把链接发给朋友，人不够让电脑补", text: "大厅里点「复制」把邀请链接发到群里，朋友打开挑空座位坐下，不用注册；不想等就在空座位点「加电脑」。", image: "online-lobby" },
    { title: "坐满 3 人，点「开始游戏」", text: "电脑的难度在座位右边改，开局前随时能换。", image: "online-start" },
    { title: "叫分：叫得最高的当地主", text: "轮流叫 1-3 分，叫 3 分直接当地主；三家都不叫就重新发牌。叫的分就是这把的底分倍数。", image: "online-bid" },
    { title: "轮到你：点牌，再点「出牌」", text: "三张底牌归地主，手里带小圆圈的就是底牌。点一张提起一张，也可以按住横向划过一串自动挑出牌型；不会挑就点「提示」，压不过点「不出」。", image: "online-turn" },
    { title: "一把打完，桌上直接摊牌", text: "每家亮出剩下的牌和本把得失，按钮区写着谁赢、你得失几分；8 秒后或全员「准备」后自动开下一把。", image: "online-result" },
];

const ONLINE_RULES = [
    ["玩法", "经典、癞子、不洗牌三选一", "癞子玩法叫完地主随机翻一个点数当癞子；不洗牌的牌成团发下来，炸弹更多。"],
    ["记分", "和线下记分同一套规则", "叫的分 × 默认底分是这把底分，炸弹、王炸、春天各翻一倍，每把自动记进逐把记录。"],
    ["每步限时", "默认 15 秒，可选 30/60 秒", "超时自动托管：不叫分、不加倍，有能压过的就出最小的一手，压不过就不出。"],
    ["地主投降", "地主出过两手后", "这把直接判农民赢；已出的炸弹加上两个农民手里没出的炸弹都算倍数，地主手里的不算。"],
];

const ONLINE_FEATURES = [
    { title: "记牌器：外面还剩几张", text: "顶部一排是每个点数外面还剩几张（一副牌减去你的手牌和出过的牌）；底牌出掉后顶部那张会变暗。不想看可在菜单里隐藏。", where: "牌桌顶部；右上角菜单 → 隐藏记牌器", image: "online-table" },
    { title: "牌太差：地主可以投降", text: "地主出过两手后，头像上方出现「投降」，不必轮到自己也能点；确认后这把判农民赢，比硬打到底输得少。", where: "地主头像上方；右上角菜单 → 投降", image: "online-surrender" },
    { title: "临时走开：托管", text: "托管时按最简单的规则代打；按钮区变成「取消托管」，点一下立刻收回。", where: "右上角菜单 → 托管（电脑代打）", image: "online-auto" },
    { title: "电脑会偷看牌吗？不会", text: "电脑拿到的和你一样：自己的手牌、出过的牌、各家剩几张。三档难度各自怎么想，菜单里写得清清楚楚。", where: "右上角菜单 → 电脑怎么出牌？", image: "online-bot-help" },
];

const ONLINE_NOTES = [
    ["要暂停：点标题栏的暂停键", "暂停期间不计时、电脑不出牌，桌上任何真人点「继续」恢复。"],
    ["看每一步：菜单里「出牌记录」", "每个人出了什么、电脑为什么这么出，都写在里面。"],
    ["散场：菜单里「结束牌局」", "打完的每一把都保留，结束后可以「查看战绩」、保存战绩图。"],
    ["只想让登录用户上桌", "建局时在高级设置里打开「仅登录用户可坐下」，游客就只能观战。"],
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

function OfflineGuide({ onCreate }) {
    return (
        <>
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
                            <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>手边没有纸牌：看上面的「线上对局」，在手机上发牌出牌，人不够由电脑补位；四人斗地主等其他玩法暂不支持。</Typography>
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
                        {onCreate && <Box sx={{ mt: 2, textAlign: "center" }}><Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={() => onCreate("offline")}>现在就建一局</Button></Box>}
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

        </>
    );
}

function OnlineGuide({ onCreate }) {
    return (
        <>
            <Stack spacing={0.5} alignItems="center" sx={{ mb: 2, textAlign: "center" }}>
                {ONLINE_INTRO.map(line => <Typography key={line} sx={{ fontSize: 14, color: "#33445a" }}>{line}</Typography>)}
                <Typography sx={{ pt: 0.5, fontSize: 12.5, color: "#a3afbf" }}>下面的图都是真实页面截图，电脑也是真实出牌</Typography>
            </Stack>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1 }}>
                <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#effaf4" }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#197444" }}>适合你，如果……</Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>想打斗地主但不在一起、或者没带纸牌；凑不齐 3 个人也行，空位让电脑补。每人用自己的手机。</Typography>
                </Box>
                <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#f7f9fc" }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#66758a" }}>暂时不适合</Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>四人斗地主（线上固定 3 人）；全是电脑的单机练习（至少要一名真人）。有纸牌面对面打，请看「线下记分」。</Typography>
                </Box>
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>六步上手</SectionTitle>
                <Stack spacing={3}>
                    {ONLINE_STEPS.map((step, index) => (
                        <Box key={step.title}>
                            <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
                                <Box sx={{ width: 24, height: 24, flexShrink: 0, borderRadius: "50%", bgcolor: TEAL, color: "#fff", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 900 }}>{index + 1}</Box>
                                <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{step.title}</Typography>
                            </Stack>
                            <Typography sx={{ mb: 1, fontSize: 13, color: "#66758a" }}>{step.text}</Typography>
                            <Shot name={step.image} alt={step.title} />
                        </Box>
                    ))}
                </Stack>
                {onCreate && <Box sx={{ mt: 2.5, textAlign: "center" }}><Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={() => onCreate("online")}>建一局线上对局</Button></Box>}
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>规则简介</SectionTitle>
                <Stack spacing={0.4}>
                    {ONLINE_RULES.map(([name, scene, text]) => (
                        <Typography key={name} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}（{scene}）</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
                <Note>积分怎么算和「线下记分」标签里的规则完全一样，建局时的高级设置也能改。</Note>
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>打到一半会遇到的事</SectionTitle>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 1.5 }}>
                    {ONLINE_FEATURES.map(feature => (
                        <Box key={feature.title} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #e1efec" }}>
                            <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{feature.title}</Typography>
                            <Typography sx={{ mt: 0.25, mb: 1, fontSize: 13, color: "#66758a" }}>{feature.text}</Typography>
                            <Shot name={feature.image} alt={feature.title} />
                            <Typography sx={{ mt: 0.75, fontSize: 11.5, color: TEAL, fontWeight: 800 }}>在哪：{feature.where}</Typography>
                        </Box>
                    ))}
                </Box>
                <Stack spacing={1} sx={{ mt: 1.5 }}>
                    {ONLINE_NOTES.map(([title, text]) => (
                        <Typography key={title} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{title}</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
            </Box>
        </>
    );
}

export default function DouDizhuGuide({ open, onToggle, tab = "offline", onTabChange, onCreate }) {
    const navigate = useNavigate();
    return (
        <Paper elevation={0} sx={{ mb: 2.5, borderRadius: "12px", border: "1px solid #dfe7f0", overflow: "hidden", bgcolor: "#fff" }}>
            <Stack direction="row" alignItems="center" spacing={1.25} sx={{ px: { xs: 2, md: 3 }, py: 1.75, borderBottom: open ? "1px solid #e1efec" : 0, bgcolor: "#f4fbf9" }}>
                <AutoStoriesOutlinedIcon sx={{ color: TEAL }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900, color: "#102033" }}>斗地主记分指南</Typography>
                    {!open && <Typography sx={{ fontSize: 12.5, color: "#8491a3" }} noWrap>线下记分（有纸牌）和线上对局（没带纸牌）分别怎么玩</Typography>}
                </Box>
                <Button size="small" color="secondary" onClick={onToggle} endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />} sx={{ flexShrink: 0 }}>
                    {open ? "收起" : "展开指南"}
                </Button>
            </Stack>
            <Collapse in={open} unmountOnExit>
                <Tabs value={tab} onChange={(_, value) => onTabChange?.(value)} variant="fullWidth"
                    sx={{ borderBottom: "1px solid #e1efec", "& .MuiTabs-indicator": { bgcolor: TEAL, height: 3 } }}>
                    {MODE_TABS.map(item => (
                        <Tab key={item.value} value={item.value}
                            label={<Box sx={{ lineHeight: 1.25 }}><Box component="span" sx={{ display: "block", fontWeight: 900, fontSize: 14 }}>{item.label}</Box><Box component="span" sx={{ display: "block", fontSize: 11.5, opacity: 0.8 }}>{item.sub}</Box></Box>}
                            sx={{ minHeight: 54, textTransform: "none", color: "#66758a", "&.Mui-selected": { color: TEAL, bgcolor: "#f1faf8" } }} />
                    ))}
                </Tabs>
                <Box sx={{ px: { xs: 2, md: 3 }, py: { xs: 2.5, md: 3 }, maxWidth: 860, mx: "auto" }}>
                    {tab === "online" ? <OnlineGuide onCreate={onCreate} /> : <OfflineGuide onCreate={onCreate} />}

                    {/* 结尾：号召 + 网址 + 关注作者 + 更多玩法 */}
                    <Stack alignItems="center" spacing={0.6} sx={{ mt: 4, pt: 3, borderTop: "1px dashed #cfe6e1", textAlign: "center" }}>
                        <Typography sx={{ fontSize: 15, fontWeight: 900, color: "#102033" }}>{tab === "online" ? "叫上朋友，没带牌也能开一桌" : "叫上牌友，下次斗地主就用它记分吧"}</Typography>
                        <Typography sx={{ fontSize: 13, color: "#66758a" }}>记住网址，手机浏览器打开就能用</Typography>
                        <Typography sx={{ fontSize: 14, fontWeight: 900, color: TEAL }}>{siteInfo.siteUrl}</Typography>
                        <Typography sx={{ pt: 1, fontSize: 13, color: "#66758a" }}>觉得好用？关注作者、提建议，就是对我最好的鼓励～</Typography>
                        <Stack direction="row" spacing={1}>
                            <Button size="small" variant="outlined" color="secondary" startIcon={<GitHubIcon />} component={Link} href={siteInfo.author.githubUrl} target="_blank" rel="noopener noreferrer">关注作者</Button>
                        </Stack>
                        <ContactEmail subject="斗地主记分建议" label="提建议" fontSize={13} />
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
