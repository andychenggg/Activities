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

const MODE_TABS = [
    { value: "rules", label: "游戏规则", sub: "玩法与算分" },
    { value: "offline", label: "线下记分", sub: "有纸牌" },
    { value: "online", label: "线上对局", sub: "没带纸牌" },
    { value: "faq", label: "常见问题", sub: "FAQ" },
];

/* ---------------- 一、游戏规则（与如何开局操作分离） ---------------- */

const BASIC_PLAY = [
    ["3 人局，1 对 2", "一副 54 张牌，每人发 17 张，留 3 张底牌。叫分最高者当地主拿走底牌（共 20 张），其余两人结成农民阵营合力对抗地主；哪一方有人先出完手牌，整方获胜。"],
    ["点数大小", "大王 > 小王 > 2 > A > K > Q > J > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3，花色不分大小。"],
    ["常见牌型", "单张、对子、三张、三带一/对、顺子（至少 5 张连续单牌，不含 2 和王）、连对（至少 3 对）、飞机（连续三张及带翅膀）、四带二；炸弹（四张同点数）大于普通牌型，王炸（大小王）最大。"],
    ["三种玩法", "经典（标准 54 张）；癞子（叫完地主随机翻一个点数当癞子，可充当 3 到 2 任意牌，软炸 ×2，硬炸/四癞子炸/王炸 ×4）；不洗牌（牌成团发下，炸弹更密集）。"],
];

// 记分规则概览：【分类】+「粗体名称（适用场景）：一句话」
const RULE_GROUPS = [
    {
        name: "底分",
        items: [["默认 3 分", "不叫分的朋友局", "每把的基础分。线下叫 1/2/3 分的，记录时把本把底分改成叫的分；线上自动按「叫分 × 默认底分」计算。"]],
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

const ONLINE_EXTRA_RULES = [
    ["每步限时", "默认 15 秒，可选 30/60 秒（房主局中可改）", "房主可随时在右上角菜单「牌桌设置」调整思考时长并立即生效；超时自动托管：不叫分、不加倍，有能压过的就出最小的一手，压不过就不出。"],
    ["地主投降", "地主出过两手后可点", "这把直接判农民赢；已出的炸弹加上两个农民手里没出的炸弹都算倍数，地主手里的不算，也不算春天/反春天。"],
    ["农民加倍", "高级设置可选开启", "只有没轮到叫分的农民可以加倍（例如前面有人直接叫 3 分），地主和叫过分（含不叫）的人不能加倍。"],
];

/* ---------------- 二、如何开启：线下记分 ---------------- */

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

/* ---------------- 三、如何开启：线上对局 ---------------- */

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
    { title: "一把打完，桌上直接摊牌", text: "每家按统一大小亮出剩下的牌（牌多自动换行）和本把得失，按钮区写着谁赢、你得失几分，由房主点「下一把」继续或点「结束牌局」散场。", image: "online-result" },
];

const ONLINE_FEATURES = [
    { title: "记牌器：外面还剩几张", text: "顶部一排是每个点数外面还剩几张（一副牌减去你的手牌和出过的牌）；底牌出掉后顶部那张会变暗。不想看可在菜单里隐藏。", where: "牌桌顶部；右上角菜单 → 隐藏记牌器", image: "online-table" },
    { title: "牌太差：地主可以投降", text: "地主出过两手后，头像上方（手机横屏在手牌右侧）出现「投降」，不必轮到自己也能点；确认后这把判农民赢，比硬打到底输得少。", where: "地主头像上方（手机横屏在手牌右侧）；右上角菜单 → 投降", image: "online-surrender" },
    { title: "临时走开：托管", text: "托管时按最简单的规则代打；按钮区变成「取消托管」，点一下立刻收回。", where: "右上角菜单 → 托管（电脑代打）", image: "online-auto" },
    { title: "查看电脑出牌思路", text: "三档难度（简单/普通/困难）各自怎么拆牌、顶牌和配合，菜单里写得清清楚楚；每一步的决策理由也能在出牌记录里查。", where: "右上角菜单 → 电脑怎么出牌？ / 出牌记录", image: "online-bot-help" },
];

const ONLINE_NOTES = [
    ["要改思考时长：菜单里「牌桌设置」", "房主在大厅或局中随时可把每步思考时长在 15/30/60 秒间切换，当前回合倒计时同步生效。"],
    ["要暂停：点标题栏的暂停键", "暂停期间不计时、电脑不出牌，桌上任何真人点「继续」恢复。"],
    ["看每一步：菜单里「出牌记录」", "每个人出了什么、电脑为什么这么出，都写在里面。"],
    ["散场：菜单里「结束牌局」", "打完的每一把都保留，结束后可以「查看战绩」、保存战绩图。"],
    ["只想让登录用户上桌", "建局时在高级设置里打开「仅登录用户可坐下」，游客就只能观战。"],
];

/* ---------------- 四、常见问题 FAQ ---------------- */

const FAQ_ITEMS = [
    {
        q: "线上电脑会偷看我的手牌或未亮的底牌吗？",
        a: "不会。电脑和你拿到的牌桌信息完全一致：只有它自己的手牌、桌上已出的牌、各家剩余张数以及公开亮出的底牌，服务端通过统一的座位视角裁剪，绝不把别人手牌交给电脑。菜单里可以随时查看「电脑怎么出牌？」和「出牌记录（含电脑理由）」。",
    },
    {
        q: "朋友没有注册账号能一起打线上斗地主吗？",
        a: "可以。打开邀请链接起个昵称就能直接挑空座位坐下或观战，无需注册。如果只想让已登录的好友上桌，创建者可以在建局的「高级设置」里打开「仅登录用户可坐下」。",
    },
    {
        q: "线下记分记错了，或者已经结算了还能改吗？",
        a: "可以。对局中每一把都可以点右上角的铅笔修改或垃圾桶删除，积分实时重算；哪怕已经点了「结算牌局」，也能随时点「重新开启」继续修改或加打新把。",
    },
    {
        q: "炸弹记在谁名下会影响这一把的输赢分数吗？",
        a: "不会。把炸弹记在打出它的人名下，只是为了散场时统计谁是“炸弹王”；不管地主还是农民炸的，本把公共单价都会按规则统一翻倍（或加底分）。",
    },
    {
        q: "线上每步限时多久？临时有事走开怎么办？",
        a: "默认每步 15 秒（建局可选 30/60 秒），房主在大厅或打牌中途随时可以点右上角菜单「牌桌设置」改思考时长，当前回合倒计时会立刻跟着变。超时会自动进入托管（按最简规则代打，随时点「取消托管」收回）。如果大家都需要停一下，任何在座真人都可以点标题栏的暂停键，暂停期间不计时、电脑也不出牌。",
    },
    {
        q: "地主什么时候可以投降？投降后倍数怎么算？",
        a: "地主出过至少两手牌后随时可点「投降」（不必轮到自己），只出过一手不能投降。确认后本把直接判农民赢，倍数计入已出过的炸弹以及两个农民手里还没出的炸弹，地主手里没出的炸弹不计，也不算春天/反春天。",
    },
    {
        q: "为什么线上有时没有「加倍」环节？",
        a: "加倍默认关闭，需要在建局的「高级设置」里开启；开启后也只有「没轮到叫分的农民」才能加倍（比如前面有人直接叫了 3 分），如果三家都叫过分或没人符合条件，会直接进入出牌阶段。",
    },
    {
        q: "手机横屏和竖屏都能玩吗？",
        a: "都可以。竖屏适合单手操作；手机横屏会自动切为单行顶栏（合并底牌缩略版与记牌器）、单行操作栏，并放大手牌方便点击。",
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

function RulesGuide({ onSwitchTab }) {
    return (
        <>
            <Box>
                <SectionTitle>基本玩法与牌型</SectionTitle>
                <Stack spacing={0.75}>
                    {BASIC_PLAY.map(([name, text]) => (
                        <Typography key={name} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>记分规则概览</SectionTitle>
                <Typography sx={{ mb: 1.5, fontSize: 13.5, color: "#33445a" }}>
                    线下记分与线上对局共用同一套记分规则。各地打法不同，没特别要求就用默认，建局时一个都不用改：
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
                <SectionTitle>默认算分详解</SectionTitle>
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
                <SectionTitle>线上对局补充规则</SectionTitle>
                <Stack spacing={0.5}>
                    {ONLINE_EXTRA_RULES.map(([name, scene, text]) => (
                        <Typography key={name} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}（{scene}）</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
                {onSwitchTab && (
                    <Stack direction="row" spacing={1} justifyContent="center" sx={{ mt: 2.5 }} flexWrap="wrap" useFlexGap>
                        <Button size="small" variant="outlined" color="secondary" onClick={() => onSwitchTab("offline")}>查看如何开启线下记分</Button>
                        <Button size="small" variant="contained" color="secondary" onClick={() => onSwitchTab("online")}>查看如何开启线上对局</Button>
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
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>手边没有纸牌：请切到「线上对局」；四人斗地主等其他玩法暂不支持。</Typography>
                </Box>
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>三步开启线下记分</SectionTitle>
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
                {onCreate && <Box sx={{ mt: 2, textAlign: "center" }}><Button variant="contained" color="secondary" startIcon={<AddIcon />} onClick={() => onCreate("offline")}>现在就建一局线下记分</Button></Box>}
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>线下记分实用功能</SectionTitle>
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
                <Note>
                    详细底分、炸弹、春天与互补算分规则请查看
                    {onSwitchTab ? <Button size="small" color="secondary" onClick={() => onSwitchTab("rules")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, verticalAlign: "baseline" }}>「游戏规则」</Button> : "「游戏规则」"}。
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
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>想打斗地主但不在一起、或者没带纸牌；凑不齐 3 个人也行，空位让电脑补。每人用自己的手机。</Typography>
                </Box>
                <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#f7f9fc" }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#66758a" }}>暂时不适合</Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>四人斗地主（线上固定 3 人）；全是电脑的单机练习（至少要一名真人）。有纸牌面对面打，请看「线下记分」。</Typography>
                </Box>
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>六步开启线上对局</SectionTitle>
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
                <SectionTitle>牌桌实用功能与操作</SectionTitle>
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
                <Note>
                    玩法、记分与投降倍数规则详见
                    {onSwitchTab ? <Button size="small" color="secondary" onClick={() => onSwitchTab("rules")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, verticalAlign: "baseline" }}>「游戏规则」</Button> : "「游戏规则」"}
                    ，高频疑问见
                    {onSwitchTab ? <Button size="small" color="secondary" onClick={() => onSwitchTab("faq")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, verticalAlign: "baseline" }}>「常见问题」</Button> : "「常见问题」"}。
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
                    <Box key={item.q} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #e1efec", bgcolor: "#fafdfb" }}>
                        <Stack direction="row" spacing={1} alignItems="flex-start">
                            <Box sx={{ px: 0.7, py: 0.1, mt: 0.15, borderRadius: 1, bgcolor: TEAL, color: "#fff", fontSize: 11.5, fontWeight: 900, flexShrink: 0 }}>Q</Box>
                            <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#102033", lineHeight: 1.5 }}>{item.q}</Typography>
                        </Stack>
                        <Typography sx={{ mt: 0.75, pl: 3.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>{item.a}</Typography>
                    </Box>
                ))}
            </Stack>
        </Box>
    );
}

export default function DouDizhuGuide({ open, onToggle, tab = "rules", onTabChange, onCreate }) {
    const navigate = useNavigate();
    const activeTab = MODE_TABS.some(item => item.value === tab) ? tab : "rules";
    return (
        <Paper elevation={0} sx={{ mb: 2.5, borderRadius: "12px", border: "1px solid #dfe7f0", overflow: "hidden", bgcolor: "#fff" }}>
            <Stack direction="row" alignItems="center" spacing={1.25} sx={{ px: { xs: 2, md: 3 }, py: 1.75, borderBottom: open ? "1px solid #e1efec" : 0, bgcolor: "#f4fbf9" }}>
                <AutoStoriesOutlinedIcon sx={{ color: TEAL }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900, color: "#102033" }}>斗地主指南</Typography>
                    {!open && <Typography sx={{ fontSize: 12.5, color: "#8491a3" }} noWrap>游戏规则、如何开启线下记分 / 线上对局及常见问题</Typography>}
                </Box>
                <Button size="small" color="secondary" onClick={onToggle} endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />} sx={{ flexShrink: 0 }}>
                    {open ? "收起" : "展开指南"}
                </Button>
            </Stack>
            <Collapse in={open} unmountOnExit>
                <Tabs value={activeTab} onChange={(_, value) => onTabChange?.(value)} variant="fullWidth"
                    sx={{ borderBottom: "1px solid #e1efec", "& .MuiTabs-indicator": { bgcolor: TEAL, height: 3 } }}>
                    {MODE_TABS.map(item => (
                        <Tab key={item.value} value={item.value}
                            label={<Box sx={{ lineHeight: 1.2 }}><Box component="span" sx={{ display: "block", fontWeight: 900, fontSize: { xs: 12.5, sm: 14 } }}>{item.label}</Box><Box component="span" sx={{ display: "block", fontSize: { xs: 10.5, sm: 11.5 }, opacity: 0.8 }}>{item.sub}</Box></Box>}
                            sx={{ minWidth: 0, px: { xs: 0.5, sm: 1.5 }, minHeight: 54, textTransform: "none", color: "#66758a", "&.Mui-selected": { color: TEAL, bgcolor: "#f1faf8" } }} />
                    ))}
                </Tabs>
                <Box sx={{ px: { xs: 2, md: 3 }, py: { xs: 2.5, md: 3 }, maxWidth: 860, mx: "auto" }}>
                    {activeTab === "rules" && <RulesGuide onSwitchTab={onTabChange} />}
                    {activeTab === "offline" && <OfflineGuide onCreate={onCreate} onSwitchTab={onTabChange} />}
                    {activeTab === "online" && <OnlineGuide onCreate={onCreate} onSwitchTab={onTabChange} />}
                    {activeTab === "faq" && <FaqGuide />}

                    {/* 结尾：号召 + 网址 + 关注作者 + 更多玩法 */}
                    <Stack alignItems="center" spacing={0.6} sx={{ mt: 4, pt: 3, borderTop: "1px dashed #cfe6e1", textAlign: "center" }}>
                        <Typography sx={{ fontSize: 15, fontWeight: 900, color: "#102033" }}>{activeTab === "online" ? "叫上朋友，没带牌也能开一桌" : "叫上牌友，下次斗地主就用它记分吧"}</Typography>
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
