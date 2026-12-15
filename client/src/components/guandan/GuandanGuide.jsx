import { useState } from "react";
import { Box, Button, Collapse, Link, Paper, Stack, Tab, Tabs, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import GitHubIcon from "@mui/icons-material/GitHub";
import { useNavigate } from "react-router-dom";
import { siteInfo } from "../../config/siteInfo";
import ContactEmail from "../ContactEmail";

const ACCENT = "#b45309";
const shot = (name) => `${import.meta.env.BASE_URL}guide/guandan/${name}.jpg`;

const MODE_TABS = [
    { value: "rules", label: "游戏规则", sub: "牌型与升级" },
    { value: "offline", label: "线下记分", sub: "暂未提供" },
    { value: "online", label: "线上对局", sub: "手机直接打" },
    { value: "faq", label: "常见问题", sub: "FAQ" },
];

/* ---------------- 一、游戏规则（与如何开局操作分离） ---------------- */

const BASIC_PLAY = [
    ["4 人两队，两副牌", "两副扑克共 108 张，每人发 27 张。1 号与 3 号位为甲队（对家是队友），2 号与 4 号位为乙队；从打 2 开始逐把升级，哪一队先打过 A 即赢下整局。"],
    ["级牌与逢人配", "点数从小到大为 2 < 3 < 4 < 5 < 6 < 7 < 8 < 9 < 10 < J < Q < K < A < 当前级牌 < 小王 < 大王；两张红桃级牌为「逢人配」，单出或成对按普通级牌，组合出牌时可替代除大小王外的任意牌。"],
    ["常见普通牌型", "单张、对子、三张、三带二（葫芦，只能带一对、不能三带一）、顺子（固定 5 张连续单牌，A 可作 1 组 A2345 或作顶组 10JQKA）、三连对（木板，连续 3 对）、二连三（钢板，连续 2 组三张）；跟牌须出同牌型同张数且更大的一手。"],
    ["炸弹大小顺序", "4 炸 < 5 炸 < 同花顺（5 张同花连续单牌）< 6 炸 < 7 炸 < 8 炸 < 9 炸 < 10 炸 < 天王炸（两小王 + 两大王）。任何炸弹都能压普通牌型，张数越多炸弹越大，同花顺夹在 5 炸与 6 炸之间。"],
];

const UPGRADE_AND_TRIBUTE = [
    ["名次与升级", "按出完牌先后分为头游、二游、三游、末游，任一队两人都出完本把即结束，头游所在队升级：对手全没出完（双下，己方包揽头游 + 二游）升 3 级；队友三游升 2 级；队友末游升 1 级，最高升到 A 封顶。"],
    ["过 A 获胜", "本把打 A 时，本队有人拿头游且队友不是末游（即头游 + 二游或头游 + 三游），即成功「过 A」赢下整局；若队友落到末游则不过 A，下一把继续打 A。"],
    ["进贡、还贡与抗贡", "从第二把起，上一把输的一方要向赢家交出除红桃级牌外最大的一张牌：双下（升 3 级）时，输方的三游、末游两人都要进贡，最大牌给头游、次大牌给二游（一样大则头游下家给头游）；队友三游（升 2 级）时，由末游向头游单贡；头游和末游同队（升 1 级）时，由对方三游（输方最后出完的人）向头游单贡。收贡方各自从 2–10 的普通牌（不含当前级牌）中挑一张还给对应的进贡人（双下不限还贡顺序），还完后由进贡最大牌的一方（单贡即该进贡人）先出。抗贡只看本次进贡方：单贡看那一个要进贡的人手里有没有两张大王，双下看两个进贡人合计有没有两张大王（一人两张或两人各一张）；满足即自动抗贡，免进贡且由上把头游先出。"],
    ["接风与限时托管", "某玩家出完最后一手牌后，若其余还在桌上的玩家全部选「不出」，下一轮首出权直接交给他的队友接风。线上默认每步 30 秒（可选 15/60 秒，房主在大厅或局中可点「牌桌设置」随时调整并立即生效），超时由普通电脑代打并进入托管，随时可点「取消托管」收回。"],
];

/* ---------------- 三、如何开启：线上对局 ---------------- */

const ONLINE_INTRO = [
    "两副牌懒得洗、凑不齐 4 个人，或者朋友不在身边？",
    "系统洗牌发牌、自动理好级牌与逢人配，手机上直接开打",
    "进贡、还贡、抗贡、接风和升级全自动结算",
    "空位支持简单 / 普通 / 困难三档电脑补位",
];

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
        text: "从第二把起，上把输方按规则进贡除红桃级牌外最大的一张（本次进贡方凑齐两张大王即抗贡），高亮牌中选一张点「进贡」。",
        image: "tribute",
    },
    {
        title: "收到贡牌后还一张 2-10",
        text: "收贡方从高亮的 2-10 普通牌（不含当前级牌）中选一张点「还贡」，之后由进贡最大牌的一方先出。",
        image: "return",
    },
    {
        title: "每把结束按名次亮牌升级",
        text: "一队两人都出完即结束，按头游到末游亮出剩牌并计算升 1/2/3 级；点「准备」或等待 8 秒自动开下一把。",
        image: "result",
    },
    {
        title: "详情页随时回看逐把记录",
        text: "在牌局详情页可查看两队当前级数、每把名次、升级幅度与抗贡情况，进行中点「进入牌桌」随时回到牌桌。",
        image: "detail",
    },
];

const ONLINE_NOTES = [
    ["调整思考时长：右上角菜单「牌桌设置」", "房主在大厅或局中随时可把每步思考时长改为 15/30/60 秒，当前回合倒计时立即同步。"],
    ["临时走开：点顶栏「暂停」或底栏「托管」", "暂停期间倒计时冻结、电脑不出牌；托管由电脑代打，点「取消托管」立即收回。"],
    ["查看电脑思路：点「电脑怎么出牌？」", "电脑只拿到本座位视角，绝不偷看底牌；「出牌记录」里能看到每一步决策理由。"],
    ["提前散场：右上角菜单「结束牌局」", "创建者可随时结束整局，已打完的每一把名次与升级都会保留在详情页。"],
];

/* ---------------- 四、常见问题 FAQ（大白话答疑） ---------------- */

const FAQ_ITEMS = [
    {
        q: "线上电脑会偷看我的手牌吗？",
        a: "绝对不会！服务端给每个座位严格裁剪视角，电脑拿到的牌桌信息和你一模一样：只有它自己的手牌、桌上已经打出的牌、公开的贡牌（还贡牌只有收还双方看得见）和各家剩余张数。你可以随时点底部「电脑怎么出牌？」看三档难度的思路，也能在「出牌记录」里查电脑每一步为什么这么出。",
    },
    {
        q: "红桃级牌「逢人配」到底怎么用？能拿去当大小王吗？",
        a: "不能当大小王，除此之外从 2 到 A 的任意点数、任意花色都能替！牌面左下角标着红色「配」字的就是本把逢人配（比如打 5 时的两张红桃 5）。举个例子，你手里有红桃 5 加 ♦3、♦4、♦6、♦7，把它们一起选上，红桃 5 就能自动替成 ♦5 凑成同花顺；如果同一手牌既能当普通顺子又能当同花顺，点「出牌」时会弹窗让你自己挑按哪种打。注意单出一张或一对逢人配时，它就只按普通级牌算。",
    },
    {
        q: "同花顺和普通炸弹谁更大？",
        a: "同花顺正好夹在 5 张炸弹和 6 张炸弹中间！简单记就是：4 张炸 < 5 张炸 < 5 张同花顺 < 6 张炸 < 7 张炸……一直到最大的四王「天王炸」。比如别人出了四个 A 的 4 炸、或者五个 K 的 5 炸，你手里的 5-6-7-8-9 同花顺可以直接压过去；但要是别人出了六个 3 的 6 炸，同花顺就压不过了。",
    },
    {
        q: "什么时候要进贡？怎么才算「抗贡」不用交牌？",
        a: "从第二把开始，上一把输掉的一方要拿手里除红桃逢人配外最大的一张牌孝敬赢家，具体看上一把名次：双下（输方包揽三游、末游，赢家升 3 级）时，输方两人都要交一张最大牌，更大的给头游、次大的给二游；头游队友拿三游（升 2 级）时，由第四名的末游给头游单贡；要是头游和末游正好同队（升 1 级），末游也是赢家这边的人，不用他交，而是由输方最后出完的对方三游给头游单贡。至于「抗贡」，只看本次要进贡的人：单贡时只看进贡那一个人自己是不是抓齐了两张大王（不进贡的队友手里有大王不算，两人各拿一张也不算）；双下时两人都要进贡，只要他俩合计有两张大王（一人两张或两人各一张）就算抗贡。平时还完贡由进贡最大牌的一方先出，触发抗贡后系统自动免贡，改由上一把的头游先出牌。",
    },
    {
        q: "收到贡牌以后，还贡能随便挑一张牌给对方吗？",
        a: "不能塞大牌，只能从手里的 2 到 10 里挑一张普通牌还回去（10 也能还，但 J、Q、K、A、本把级牌和大小王都不能还，包括红桃逢人配）。双下时头游和二游谁收了谁的贡，就各自把牌还给谁，不要求先后顺序。轮到你还贡时不用自己背规则，系统已经把所有能还的牌加了金色高亮框，你在高亮的牌里挑一张自己不要的闲牌、点「还贡」就行。",
    },
    {
        q: "打到 A 级是不是只要拿第一名（头游）就算赢下整局？",
        a: "还差一步，得看你队友争不争气！打 A 的时候，除了你们队要有人拿头游，另一个队友还不能垫底拿末游——也就是你们队拿了「头游 + 二游」或者「头游 + 三游」，才算真正「过 A」赢下整局。要是你拿了头游、队友却落到最后一名，这把就不算过 A，下一把还得继续打 A。",
    },
    {
        q: "什么是「接风」？怎么突然轮到我对家首出了？",
        a: "这是掼蛋里照顾队友的规矩：当某个人打出自己最后一手牌走完时，如果桌上剩下还没走完的人全都点「不出」，那接下来的首出权不会按顺时针轮给下家，而是直接飞到他队友手里，让队友随便出什么牌，这就叫「接风」。",
    },
    {
        q: "朋友没注册账号能一起打吗？中途有事离开怎么办？",
        a: "能！只要建局时没打开「仅登录用户可坐下」，把大厅里的邀请链接发到群里，朋友点开填个昵称就能直接坐下开打。中途临时接电话可以点顶部「暂停」把倒计时冻住，大家等你回来再点「继续」；或者点底部「托管」让电脑先替你顶一会儿，回来点「取消托管」立刻接着自己打。",
    },
];

const MORE_GAMES = [
    { label: "斗地主记分", path: "/games/dou-dizhu" },
    { label: "锄大D记分", path: "/games/big-two" },
    { label: "德州扑克现金桌", path: "/games/texas-holdem" },
    { label: "桌球记分", path: "/games/billiards" },
    { label: "活动算账", path: "/accounting" },
];

function SectionTitle({ children }) {
    const line = { flex: 1, height: "1px", background: `linear-gradient(90deg, transparent, ${ACCENT}66)` };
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

function RulesGuide({ onSwitchTab }) {
    return (
        <>
            <Box>
                <SectionTitle>基本玩法与牌型大小</SectionTitle>
                <Stack spacing={0.75}>
                    {BASIC_PLAY.map(([name, text]) => (
                        <Typography key={name} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>升级、进贡与接风规则</SectionTitle>
                <Stack spacing={0.75}>
                    {UPGRADE_AND_TRIBUTE.map(([name, text]) => (
                        <Typography key={name} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
                {onSwitchTab && (
                    <Stack direction="row" spacing={1} justifyContent="center" sx={{ mt: 2.5 }} flexWrap="wrap" useFlexGap>
                        <Button size="small" variant="contained" sx={{ bgcolor: ACCENT, "&:hover": { bgcolor: "#92400e" } }} onClick={() => onSwitchTab("online")}>
                            查看如何开启线上对局
                        </Button>
                        <Button size="small" variant="outlined" sx={{ color: ACCENT, borderColor: ACCENT }} onClick={() => onSwitchTab("faq")}>
                            查看常见问题
                        </Button>
                    </Stack>
                )}
            </Box>
        </>
    );
}

function OfflineGuide({ onSwitchTab }) {
    return (
        <Box
            sx={{
                py: 5,
                px: 3,
                textAlign: "center",
                borderRadius: 2.5,
                border: "1px dashed #e5cfa6",
                bgcolor: "#fffdf8",
            }}
        >
            <Typography sx={{ fontWeight: 900, fontSize: 15, color: "#33445a" }}>
                暂无线下记分
            </Typography>
            <Typography sx={{ mt: 0.75, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>
                掼蛋目前仅提供线上对局，支持邀请朋友或加电脑补位在手机上直接打，每把名次与升级会自动记录。
            </Typography>
            {onSwitchTab && (
                <Button
                    size="small"
                    variant="contained"
                    onClick={() => onSwitchTab("online")}
                    sx={{ mt: 2, bgcolor: ACCENT, "&:hover": { bgcolor: "#92400e" } }}
                >
                    查看线上对局指南
                </Button>
            )}
        </Box>
    );
}

function OnlineGuide({ onCreate, onSwitchTab }) {
    return (
        <>
            <Stack spacing={0.5} alignItems="center" sx={{ mb: 2, textAlign: "center" }}>
                {ONLINE_INTRO.map(line => <Typography key={line} sx={{ fontSize: 14, color: "#33445a" }}>{line}</Typography>)}
                <Typography sx={{ pt: 0.5, fontSize: 12.5, color: "#a3afbf" }}>下面的图都是真实页面截图，电脑也是真实出牌</Typography>
            </Stack>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1 }}>
                <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#effaf4" }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#197444" }}>适合你，如果……</Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>想和朋友打掼蛋但不在一起、或者没带两副扑克牌；凑不齐 4 个人也行，空位可让三档电脑补位。</Typography>
                </Box>
                <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#f7f9fc" }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#66758a" }}>暂时不适合</Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>线下实体纸牌手动记分（暂未提供）；全是电脑的单机观战（每桌至少需要一名真人入座）。</Typography>
                </Box>
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>十步玩转线上掼蛋</SectionTitle>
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
                {onCreate && (
                    <Box sx={{ mt: 2.5, textAlign: "center" }}>
                        <Button variant="contained" startIcon={<AddIcon />} onClick={onCreate} sx={{ bgcolor: ACCENT, "&:hover": { bgcolor: "#92400e" } }}>
                            新建线上牌局
                        </Button>
                    </Box>
                )}
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>牌桌实用小贴士</SectionTitle>
                <Stack spacing={1}>
                    {ONLINE_NOTES.map(([title, text]) => (
                        <Typography key={title} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{title}</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
                <Note>
                    逢人配、炸弹顺序与升级进贡详见
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("rules")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, color: ACCENT, verticalAlign: "baseline" }}>「游戏规则」</Button> : "「游戏规则」"}
                    ，高频疑问见
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("faq")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, color: ACCENT, verticalAlign: "baseline" }}>「常见问题」</Button> : "「常见问题」"}。
                </Note>
            </Box>
        </>
    );
}

function FaqGuide() {
    return (
        <Box>
            <SectionTitle>常见问题 FAQ</SectionTitle>
            <Stack spacing={1.25}>
                {FAQ_ITEMS.map(item => (
                    <Box key={item.q} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #f3e2c3", bgcolor: "#fffdf8" }}>
                        <Stack direction="row" spacing={1} alignItems="flex-start">
                            <Box sx={{ px: 0.7, py: 0.1, mt: 0.15, borderRadius: 1, bgcolor: ACCENT, color: "#fff", fontSize: 11.5, fontWeight: 900, flexShrink: 0 }}>Q</Box>
                            <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#102033", lineHeight: 1.5 }}>{item.q}</Typography>
                        </Stack>
                        <Typography sx={{ mt: 0.75, pl: 3.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>{item.a}</Typography>
                    </Box>
                ))}
            </Stack>
        </Box>
    );
}

export default function GuandanGuide({ open, onToggle, tab, onTabChange, onCreate }) {
    const navigate = useNavigate();
    const [innerTab, setInnerTab] = useState("rules");
    const rawTab = tab ?? innerTab;
    const activeTab = MODE_TABS.some(item => item.value === rawTab) ? rawTab : "rules";
    const handleTabChange = (next) => {
        if (onTabChange) onTabChange(next);
        else setInnerTab(next);
    };

    return (
        <Paper elevation={0} sx={{ mb: 2.5, borderRadius: "12px", border: "1px solid #f3d6a4", overflow: "hidden", bgcolor: "#fff" }}>
            <Stack
                direction="row"
                alignItems="center"
                spacing={1.25}
                sx={{ px: { xs: 2, md: 3 }, py: 1.75, borderBottom: open ? "1px solid #f5e1bc" : 0, bgcolor: "#fef9ee", cursor: "pointer" }}
                onClick={onToggle}
            >
                <AutoStoriesOutlinedIcon sx={{ color: ACCENT }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900, color: "#78350f" }}>掼蛋指南</Typography>
                    {!open && <Typography sx={{ fontSize: 12.5, color: "#92400e" }} noWrap>游戏规则、线下记分、如何开启线上对局及常见问题</Typography>}
                </Box>
                <Button
                    size="small"
                    endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                    onClick={(event) => { event.stopPropagation(); onToggle?.(); }}
                    sx={{ color: "#78350f", fontWeight: 800, flexShrink: 0 }}
                >
                    {open ? "收起" : "展开指南"}
                </Button>
            </Stack>

            <Collapse in={open} unmountOnExit>
                <Tabs
                    value={activeTab}
                    onChange={(_, value) => handleTabChange(value)}
                    variant="fullWidth"
                    sx={{ borderBottom: "1px solid #f5e1bc", "& .MuiTabs-indicator": { bgcolor: ACCENT, height: 3 } }}
                >
                    {MODE_TABS.map(item => (
                        <Tab
                            key={item.value}
                            value={item.value}
                            label={<Box sx={{ lineHeight: 1.2 }}><Box component="span" sx={{ display: "block", fontWeight: 900, fontSize: { xs: 12.5, sm: 14 } }}>{item.label}</Box><Box component="span" sx={{ display: "block", fontSize: { xs: 10.5, sm: 11.5 }, opacity: 0.8 }}>{item.sub}</Box></Box>}
                            sx={{ minWidth: 0, px: { xs: 0.5, sm: 1.5 }, minHeight: 54, textTransform: "none", color: "#66758a", "&.Mui-selected": { color: ACCENT, bgcolor: "#fffbeb" } }}
                        />
                    ))}
                </Tabs>
                <Box sx={{ px: { xs: 2, md: 3 }, py: { xs: 2.5, md: 3 }, maxWidth: 860, mx: "auto" }}>
                    {activeTab === "rules" && <RulesGuide onSwitchTab={handleTabChange} />}
                    {activeTab === "offline" && <OfflineGuide onSwitchTab={handleTabChange} />}
                    {activeTab === "online" && <OnlineGuide onCreate={onCreate} onSwitchTab={handleTabChange} />}
                    {activeTab === "faq" && <FaqGuide />}

                    {/* 结尾：号召 + 网址 + 关注作者 + 更多玩法 */}
                    <Stack alignItems="center" spacing={0.6} sx={{ mt: 4, pt: 3, borderTop: "1px dashed #edd9b4", textAlign: "center" }}>
                        <Typography sx={{ fontSize: 15, fontWeight: 900, color: "#102033" }}>叫上搭子，随时随地开一桌掼蛋</Typography>
                        <Typography sx={{ fontSize: 13, color: "#66758a" }}>记住网址，手机浏览器打开就能用</Typography>
                        <Typography sx={{ fontSize: 14, fontWeight: 900, color: ACCENT }}>{siteInfo.siteUrl}</Typography>
                        <Typography sx={{ pt: 1, fontSize: 13, color: "#66758a" }}>觉得好用？关注作者、提建议，就是对我最好的鼓励～</Typography>
                        <Stack direction="row" spacing={1}>
                            <Button size="small" variant="outlined" sx={{ color: ACCENT, borderColor: ACCENT }} startIcon={<GitHubIcon />} component={Link} href={siteInfo.author.githubUrl} target="_blank" rel="noopener noreferrer">关注作者</Button>
                        </Stack>
                        <ContactEmail subject="掼蛋线上对局建议" label="提建议" fontSize={13} />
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
