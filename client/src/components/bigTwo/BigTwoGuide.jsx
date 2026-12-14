import { Box, Button, Collapse, Link, Paper, Stack, Tab, Tabs, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import GitHubIcon from "@mui/icons-material/GitHub";
import { useNavigate } from "react-router-dom";
import { siteInfo } from "../../config/siteInfo";
import ContactEmail from "../ContactEmail";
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

const MODE_TABS = [
    { value: "rules", label: "游戏规则", sub: "玩法与罚分" },
    { value: "offline", label: "线下记分", sub: "有纸牌" },
    { value: "online", label: "线上对局", sub: "没带纸牌" },
    { value: "faq", label: "常见问题", sub: "FAQ" },
];

// 线上对局插图全部是真实页面截图，由 client/scripts/capture-big-two-guide.cjs 生成：
// 脚本用临时库启动真实后端，真实点击建局、补电脑、出牌、托管打完一把后截图，电脑按真实策略出牌。
const onlineShot = (name) => `${import.meta.env.BASE_URL}guide/big-two/${name}.jpg`;

/* ---------------- 一、游戏规则（与如何开局操作分离） ---------------- */

const BASIC_PLAY = [
    ["开局与首出", "一副 52 张牌（不含大小王），4 人每人 13 张（线下记分支持 2–4 人）。第一把拿 ♦3 的人先出且第一手必须带 ♦3，之后每把由上一把先出完的人先出。"],
    ["点数与花色大小", "点数 2 最大、3 最小（2 > A > K > Q > J > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3）；同点数比花色：♠ > ♥ > ♣ > ♦。"],
    ["常见牌型", "可出单张、对子、三条、五张牌型。跟牌必须出同样张数且更大的一手；五张牌型从小到大：顺子 < 同花 < 葫芦 < 四带一 < 同花顺。"],
    ["顺子与同花细节", "A2345、23456 均算顺子（且比 10JQKA 大），JQKA2 这类绕圈的不算顺子；同花先比最大点数，再比花色。"],
];

// 罚分规则概览：【分类】+「粗体名称（适用场景）：一句话」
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

const ONLINE_EXTRA_RULES = [
    ["每步限时", "默认 30 秒，可选 15/60 秒（房主局中可改）", "房主可随时在右上角菜单「牌桌设置」调整思考时长并立即生效；超时自动托管：首出出最小单张，跟牌有能压过的出最小一手，压不过就不要。"],
    ["报单提醒", "有人只剩 1 张时", "头像旁会高亮提醒，但系统不强制顶大，出牌策略由你决定。"],
];

/* ---------------- 二、如何开启：线下记分 ---------------- */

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

/* ---------------- 三、如何开启：线上对局 ---------------- */

const ONLINE_INTRO = [
    "朋友不在一起，或者手边没有纸牌？",
    "系统洗牌发牌，每人手机上只看得到自己的 13 张",
    "点牌、出牌、比大小、记罚分全自动",
    "人不够就让电脑补位，三档难度",
];

const ONLINE_STEPS = [
    { title: "建局时选「线上对局」", text: "每步限时默认 30 秒，罚分规则和线下一样，其余不用改，点「创建线上牌桌」。", image: "online-create" },
    { title: "把链接发给朋友，人不够让电脑补", text: "大厅里点「复制」把邀请链接发到群里，朋友打开挑空座位坐下，不用注册；不想等就点「空位全部让电脑补上」。", image: "online-lobby" },
    { title: "坐满 4 人，点「开始游戏」", text: "电脑的难度在座位右边改；第一把拿 ♦3 的人先出，而且第一手要带 ♦3。", image: "online-start" },
    { title: "轮到你：点牌，再点「出牌」", text: "点一张提起一张，也可以按住横向划过一串自动挑出牌型；不会挑就点「提示」，压不过点「不要」。", image: "online-turn" },
    { title: "理牌：一键理出顺子、同花、葫芦", text: "手牌下面的按钮把对应牌型理到最左边，连按换下一种，「复原」恢复；理好后「提示」先提出这一组。", image: "online-arrange" },
    { title: "一把打完，桌上直接摊牌", text: "每家按统一大小亮出剩下的牌（牌多自动换行）和本把罚分，下面写着谁先出完、你罚几分，由房主点「下一把」继续或点「结束牌局」散场。", image: "online-result" },
];

const ONLINE_FEATURES = [
    { title: "记牌器：外面还剩几张", text: "顶部一排是每个点数外面还剩几张（一副牌减去你的手牌和出过的牌），点开能看花色；不想看可在菜单里隐藏。", where: "牌桌顶部；右上角菜单 → 隐藏记牌器", image: "online-table" },
    { title: "临时走开：托管", text: "托管时按最简单的规则代打；按钮区变成「取消托管」，点一下立刻收回。", where: "右上角菜单 → 托管（电脑代打）", image: "online-auto" },
    { title: "查看电脑出牌思路", text: "三档难度（简单/普通/困难）各自怎么保牌权、顶报单、算罚分，菜单里写得清清楚楚；每步理由也在出牌记录里。", where: "右上角菜单 → 电脑怎么出牌？ / 出牌记录", image: "online-bot-help" },
];

const ONLINE_NOTES = [
    ["要改思考时长：菜单里「牌桌设置」", "房主在大厅或局中随时可把每步思考时长在 15/30/60 秒间切换，当前回合倒计时同步生效。"],
    ["要暂停：点标题栏的暂停键", "暂停期间不计时、电脑不出牌，桌上任何真人点「继续」恢复。"],
    ["散场：菜单里「结束牌局」", "逐把罚分和排名在「逐把记录与排名」里，结束后可以「查看战绩」。"],
    ["只想让登录用户上桌", "建局时打开「仅登录用户可坐下」，游客就只能观战。"],
];

/* ---------------- 四、常见问题 FAQ ---------------- */

const FAQ_ITEMS = [
    {
        q: "线上电脑会偷看我的手牌吗？",
        a: "不会。电脑和你拿到的牌桌信息完全一致：只有它自己的手牌、桌上出过的牌和各家剩余张数，服务端按座位严格裁剪。菜单里可以随时查看「电脑怎么出牌？」和「出牌记录（含电脑理由）」。",
    },
    {
        q: "线下记分里「被抓 2」填的是什么？",
        a: "填的是这一把结束时「自己手里还剩下的牌里有几张 2」，不是出牌过程中被别人压住或吃掉的 2。",
    },
    {
        q: "剩 11 张牌，会同时乘 8 张档和 10 张档吗？",
        a: "不会。剩牌档位只取最高的一档（11 张只按 10 张档 ×3），不会把 8 张档 ×2 叠乘在一起；但如果手里同时剩 2，剩 2 的倍率会和档位倍率相乘。",
    },
    {
        q: "A2345、23456 算顺子吗？JQKA2 呢？",
        a: "A2345 和 23456 都算顺子，而且在锄大D里比 10JQKA 更大；但 JQKA2 这种绕圈的牌型不算顺子。",
    },
    {
        q: "为什么线上对局必须 4 个人？人不够怎么办？",
        a: "线上锄大D固定 4 人局、每人 13 张，确保 52 张牌刚好发完。人不够时创建者可以在大厅点空座「加电脑」或「空位全部让电脑补上」，支持简单/普通/困难三档难度。",
    },
    {
        q: "朋友没注册账号能一起打线上或看战绩吗？",
        a: "可以。线上对局收到邀请链接起个昵称就能直接坐下（除非创建者开启了「仅登录用户可坐下」）；线下或线上结算后的公开战绩链接也无需登录即可查看。",
    },
    {
        q: "记错了、超时了或临时有事要离开怎么办？",
        a: "线下每把都能点铅笔编辑或删除，结算后也能「重新开启」。线上房主随时可在右上角菜单「牌桌设置」里改每步思考时长（15/30/60 秒），改完当前这一步倒计时马上跟着变；超时会自动托管，点「取消托管」立刻收回；需要全桌等一下时，任何在座真人可点标题栏暂停键冻结倒计时。",
    },
    {
        q: "手牌下面一排「顺子 / 同花 / 葫芦」按钮怎么用？",
        a: "这是理牌快捷按钮：点一下把对应牌型从手牌里理到最左边，连按同一个按钮切换下一组，点「复原」恢复默认排序。理好后点「提示」会优先把你理出来的那组提起来。",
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

const Shot = ({ name, alt }) => (
    <Box component="img" src={onlineShot(name)} alt={alt} loading="lazy"
        sx={{ display: "block", width: "100%", maxWidth: 390, mx: "auto", height: "auto", borderRadius: "10px", border: "1px solid #f0e4e0", boxShadow: "0 6px 18px rgba(16,32,51,.06)", bgcolor: "#f6f8fb" }} />
);

function RulesGuide({ onSwitchTab }) {
    return (
        <>
            <Box>
                <GuideSectionTitle>基本玩法与牌型大小</GuideSectionTitle>
                <Stack spacing={0.75}>
                    {BASIC_PLAY.map(([name, text]) => (
                        <Typography key={name} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
            </Box>

            <Box sx={{ mt: 4 }}>
                <GuideSectionTitle>罚分规则概览</GuideSectionTitle>
                <Typography sx={{ mb: 1.5, fontSize: 13.5, color: "#33445a" }}>
                    线下记分与线上对局共用同一套罚分规则。为了让“压着牌不出”付出代价，罚分会按剩牌多少和手里的 2 加倍，建局时都能按你们的习惯改：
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
                <GuideSectionTitle>默认罚分详解</GuideSectionTitle>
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
                <GuideSectionTitle>线上对局补充规则</GuideSectionTitle>
                <Stack spacing={0.5}>
                    {ONLINE_EXTRA_RULES.map(([name, scene, text]) => (
                        <Typography key={name} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}（{scene}）</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
                {onSwitchTab && (
                    <Stack direction="row" spacing={1} justifyContent="center" sx={{ mt: 2.5 }} flexWrap="wrap" useFlexGap>
                        <Button size="small" variant="outlined" sx={{ color: RED, borderColor: RED }} onClick={() => onSwitchTab("offline")}>查看如何开启线下记分</Button>
                        <Button size="small" variant="contained" sx={{ bgcolor: RED, "&:hover": { bgcolor: RED } }} onClick={() => onSwitchTab("online")}>查看如何开启线上对局</Button>
                    </Stack>
                )}
            </Box>
        </>
    );
}

function OfflineGuide({ onCreate, onSwitchTab }) {
    return (
        <>
            <Stack spacing={0.5} alignItems="center" sx={{ mb: 2, textAlign: "center" }}>
                {INTRO_LINES.map(line => <Typography key={line} sx={{ fontSize: 14, color: "#33445a" }}>{line}</Typography>)}
                <Typography sx={{ pt: 0.5, fontSize: 12.5, color: "#a3afbf" }}>欢迎体验，文末有更多玩法</Typography>
            </Stack>
            <OverviewVisual />
            <Typography sx={{ mt: 1, fontSize: 12, color: "#a3afbf" }}>
                手边没有纸牌、想直接在手机上打？请切到上面的「线上对局」。
            </Typography>

            <Box sx={{ mt: 4 }}>
                <GuideSectionTitle>三步开启线下记分</GuideSectionTitle>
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
                {onCreate && <Box sx={{ mt: 2.5, textAlign: "center" }}><Button variant="contained" sx={{ bgcolor: RED, "&:hover": { bgcolor: RED } }} startIcon={<AddIcon />} onClick={() => onCreate("offline")}>现在就建一局线下记分</Button></Box>}
            </Box>

            <Box sx={{ mt: 4 }}>
                <GuideSectionTitle>线下记分实用功能</GuideSectionTitle>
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
                <Note>
                    详细剩牌档位与手里剩 2 的罚分算法请查看
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("rules")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, color: RED, verticalAlign: "baseline" }}>「游戏规则」</Button> : "「游戏规则」"}。
                </Note>
            </Box>
        </>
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
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>想打锄大D但不在一起、或者没带纸牌；凑不齐 4 个人也行，空位让电脑补。每人用自己的手机。</Typography>
                </Box>
                <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#f7f9fc" }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#66758a" }}>暂时不适合</Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>2–3 人的线上局（线上固定 4 人）；全是电脑的单机练习（至少要一名真人）。有纸牌面对面打，请看「线下记分」。</Typography>
                </Box>
            </Box>

            <Box sx={{ mt: 4 }}>
                <GuideSectionTitle>六步开启线上对局</GuideSectionTitle>
                <Stack spacing={3}>
                    {ONLINE_STEPS.map((step, index) => (
                        <Box key={step.title}>
                            <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
                                <Box sx={{ width: 24, height: 24, flexShrink: 0, borderRadius: "50%", bgcolor: RED, color: "#fff", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 900 }}>{index + 1}</Box>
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
                <GuideSectionTitle>牌桌实用功能与操作</GuideSectionTitle>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 1.5 }}>
                    {ONLINE_FEATURES.map(feature => (
                        <Box key={feature.title} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #f0e4e0" }}>
                            <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{feature.title}</Typography>
                            <Typography sx={{ mt: 0.25, mb: 1, fontSize: 13, color: "#66758a" }}>{feature.text}</Typography>
                            <Shot name={feature.image} alt={feature.title} />
                            <Typography sx={{ mt: 0.75, fontSize: 11.5, color: RED, fontWeight: 800 }}>在哪：{feature.where}</Typography>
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
                <Note>
                    牌型大小与罚分规则详见
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("rules")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, color: RED, verticalAlign: "baseline" }}>「游戏规则」</Button> : "「游戏规则」"}
                    ，高频疑问见
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("faq")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, color: RED, verticalAlign: "baseline" }}>「常见问题」</Button> : "「常见问题」"}。
                </Note>
            </Box>
        </>
    );
}

function FaqGuide() {
    return (
        <Box>
            <GuideSectionTitle>常见问题 FAQ</GuideSectionTitle>
            <Stack spacing={1.25}>
                {FAQ_ITEMS.map(item => (
                    <Box key={item.q} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #f0e4e0", bgcolor: "#fffcfb" }}>
                        <Stack direction="row" spacing={1} alignItems="flex-start">
                            <Box sx={{ px: 0.7, py: 0.1, mt: 0.15, borderRadius: 1, bgcolor: RED, color: "#fff", fontSize: 11.5, fontWeight: 900, flexShrink: 0 }}>Q</Box>
                            <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#102033", lineHeight: 1.5 }}>{item.q}</Typography>
                        </Stack>
                        <Typography sx={{ mt: 0.75, pl: 3.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>{item.a}</Typography>
                    </Box>
                ))}
            </Stack>
        </Box>
    );
}

export default function BigTwoGuide({ open, onToggle, tab = "rules", onTabChange, onCreate }) {
    const navigate = useNavigate();
    const activeTab = MODE_TABS.some(item => item.value === tab) ? tab : "rules";
    return (
        <Paper elevation={0} sx={{ mb: 2.5, borderRadius: "12px", border: "1px solid #dfe7f0", overflow: "hidden", bgcolor: "#fff" }}>
            <Stack direction="row" alignItems="center" spacing={1.25} sx={{ px: { xs: 2, md: 3 }, py: 1.75, borderBottom: open ? "1px solid #f3e6e2" : 0, bgcolor: "#fffaf8" }}>
                <AutoStoriesOutlinedIcon sx={{ color: RED }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900, color: "#102033" }}>锄大D指南</Typography>
                    {!open && <Typography sx={{ fontSize: 12.5, color: "#8491a3" }} noWrap>游戏规则、如何开启线下记分 / 线上对局及常见问题</Typography>}
                </Box>
                <Button size="small" color="secondary" onClick={onToggle} endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />} sx={{ flexShrink: 0 }}>
                    {open ? "收起" : "展开指南"}
                </Button>
            </Stack>
            <Collapse in={open} unmountOnExit>
                <Tabs value={activeTab} onChange={(_, value) => onTabChange?.(value)} variant="fullWidth"
                    sx={{ borderBottom: "1px solid #f3e6e2", "& .MuiTabs-indicator": { bgcolor: RED, height: 3 } }}>
                    {MODE_TABS.map(item => (
                        <Tab key={item.value} value={item.value}
                            label={<Box sx={{ lineHeight: 1.2 }}><Box component="span" sx={{ display: "block", fontWeight: 900, fontSize: { xs: 12.5, sm: 14 } }}>{item.label}</Box><Box component="span" sx={{ display: "block", fontSize: { xs: 10.5, sm: 11.5 }, opacity: 0.8 }}>{item.sub}</Box></Box>}
                            sx={{ minWidth: 0, px: { xs: 0.5, sm: 1.5 }, minHeight: 54, textTransform: "none", color: "#66758a", "&.Mui-selected": { color: RED, bgcolor: "#fff7f5" } }} />
                    ))}
                </Tabs>
                <Box sx={{ px: { xs: 2, md: 3 }, py: { xs: 2.5, md: 3 }, maxWidth: 860, mx: "auto" }}>
                    {activeTab === "rules" && <RulesGuide onSwitchTab={onTabChange} />}
                    {activeTab === "offline" && <OfflineGuide onCreate={onCreate} onSwitchTab={onTabChange} />}
                    {activeTab === "online" && <OnlineGuide onCreate={onCreate} onSwitchTab={onTabChange} />}
                    {activeTab === "faq" && <FaqGuide />}

                    {/* 结尾：号召 + 网址 + 关注作者 + 更多玩法 */}
                    <Stack alignItems="center" spacing={0.6} sx={{ mt: 4, pt: 3, borderTop: "1px dashed #e6d7d3", textAlign: "center" }}>
                        <Typography sx={{ fontSize: 15, fontWeight: 900, color: "#102033" }}>{activeTab === "online" ? "叫上朋友，没带牌也能开一桌" : "叫上牌友，下次锄大D就用它记分吧"}</Typography>
                        <Typography sx={{ fontSize: 13, color: "#66758a" }}>记住网址，手机浏览器打开就能用</Typography>
                        <Typography sx={{ fontSize: 14, fontWeight: 900, color: RED }}>{siteInfo.siteUrl}</Typography>
                        <Typography sx={{ pt: 1, fontSize: 13, color: "#66758a" }}>觉得好用？关注作者、提建议，就是对我最好的鼓励～</Typography>
                        <Stack direction="row" spacing={1}>
                            <Button size="small" variant="outlined" color="secondary" startIcon={<GitHubIcon />} component={Link} href={siteInfo.author.githubUrl} target="_blank" rel="noopener noreferrer">关注作者</Button>
                        </Stack>
                        <ContactEmail subject="锄大D记分建议" label="提建议" fontSize={13} />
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
