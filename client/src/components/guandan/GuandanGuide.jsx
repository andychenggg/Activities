import { useState } from "react";
import { Box, Button, Collapse, Link, Paper, Stack, Tab, Tabs, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import EditNoteOutlinedIcon from "@mui/icons-material/EditNoteOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import GitHubIcon from "@mui/icons-material/GitHub";
import PhotoCameraOutlinedIcon from "@mui/icons-material/PhotoCameraOutlined";
import { useNavigate } from "react-router-dom";
import { siteInfo } from "../../config/siteInfo";
import ContactEmail from "../ContactEmail";

const ACCENT = "#b45309";
const shot = (name) => `${import.meta.env.BASE_URL}guide/guandan/${name}.jpg`;

const MODE_TABS = [
    { value: "rules", label: "游戏规则", sub: "牌型与升级" },
    { value: "offline", label: "线下记分", sub: "实体牌记级" },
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
    ["进贡、还贡与抗贡", "从第二把起，上把末游向头游进贡除红桃级牌外最大的一张牌（双下时三游、末游同时进贡，最大牌归头游、次大牌归二游），收贡方还一张 2–10 的自然牌（不含红桃级牌），随后由进贡最大牌的一方先出。若进贡方抓齐两张大王（单下一人双大王，或双下两人合计两张大王）则自动抗贡，免进贡且由头游先出。"],
    ["接风与限时托管", "某玩家出完最后一手牌后，若其余还在桌上的玩家全部选「不出」，下一轮首出权直接交给他的队友接风。线上默认每步 30 秒（可选 15/60 秒，房主在大厅或局中可点「牌桌设置」随时调整并立即生效），超时由普通电脑代打并进入托管，随时可点「取消托管」收回。"],
];

/* ---------------- 二、如何开启：线下记分 ---------------- */

const OFFLINE_INTRO = [
    "围坐在一起打实体纸牌，总忘两队各打到几、这把该打谁的级、打 A 失败几次了？",
    "打开「线下记分」只记级数和胜局（不记分数不算钱），每人手机实时同步",
    "快捷点选头游和二游即可出结果，每把全桌确认入账、有错随时可改可作废",
    "打完一局换搭档再来一局，每人胜局数按人累计，散场自动生成只读战绩页",
];

// 真实流程截图槽位：Phase 2 前后端联调完成后由 capture-guandan-guide.cjs 跑出真实页面截图，将 imageReady 置为 true 即可自动展示
const OFFLINE_STEPS = [
    {
        title: "点「新建线下记分」，选好打 A 规则",
        text: "固定 4 人两队。建桌时从两种打 A 规则里选一个：默认是一直打 A 不退回；如果你们平时玩“打 A 三次不过打回 2”，直接勾选第二种就行。",
        image: "offline-create",
        slotCaption: "建桌弹窗：桌名与两种打 A 规则选择",
        imageReady: false,
    },
    {
        title: "面对面扫码或发链接，也能添「线下席位」",
        text: "大厅会直接在本地生成二维码和邀请链接，牌友扫一下填个昵称就能入座，不用注册；要是长辈没拿手机，房主点空位的「添加线下席位」填上名字，后面提案由房主代确认就行。",
        image: "offline-lobby",
        slotCaption: "大厅分队座位、本地二维码与线下席位",
        imageReady: false,
    },
    {
        title: "点「录一把」：双下只点两个人就能提交",
        text: "打完一把点「录一把」，顺手点头游和二游就行：如果是同一队拿了头游和二游（双下），系统直接帮你补齐三游和末游；不同队时再补点一个三游，末游自动补齐。提交前会实时预览谁升几级、有没有过 A、下把打谁的几以及进贡方向。",
        image: "offline-record",
        slotCaption: "快捷点选名次与提交前实时结果预览",
        imageReady: false,
    },
    {
        title: "全桌确认入账，房主可代确认线下席位",
        text: "提案提交后会置顶展示，所有人点「确认无误」才正式改级数；点错名次可以点「驳回」写上原因重填，或者由发起人/房主点「撤销提案」。房主可以代线下席位或临时走开的牌友确认，审计里会醒目标出「房主代确认」，全桌看得一清二楚。",
        image: "offline-proposal",
        slotCaption: "置顶待确认提案、四人进度与房主代确认",
        imageReady: false,
    },
    {
        title: "录错了能改能作废，系统自动从头重算",
        text: "已经入账的把次发现记错，随时在「本局记录」里点「修改」或「作废」，全桌确认后会从第 1 把按顺序全部重放一遍，把后面的级数、打 A 失败次数和胜负全算准，审计里留好改前改后对比。如果改完后前面某把其实已经过 A 赢了，系统会拦住并提醒你先把后面的把次作废。",
        image: "offline-history",
        slotCaption: "本局记录、展开审计详情与改/作废重放预览",
        imageReady: false,
    },
    {
        title: "一局结束换搭档重打，散场留只读战绩",
        text: "有队过 A（或全桌确认「结束本局」）后，房主点「再来一局」就能在大厅自由换座换搭档，新局两队从 2 重新打起，每个人的胜局数还是按人头准确累计。整晚打完点「结束整场」，原来的邀请链接自动变成只读战绩页，发群里随时回看。",
        image: "offline-summary",
        slotCaption: "个人胜局排行、多局战绩与只读战绩页",
        imageReady: false,
    },
];

const OFFLINE_RULE_NOTES = [
    [
        "「打 A 三次不过退回打 2」到底怎么算？",
        "只有选了这种规则才会生效。某队升到 A 之后，只要这一把打的是他们队的 A、而且这把他们没能过 A，就记 1 次失败——不管是因为对面拿了头游，还是自己拿了头游可队友垫底落了末游，这两种都算失败 1 次；如果这一把打的是对手的级数，不算本队打 A 失败。失败第 1 次、第 2 次时依然留在 A 级，顶部卡片会提示“打 A 失败 1/3、2/3 次”；累计满 3 次时，该队立刻退回打 2、失败次数清零，下一把照常打这一把胜方的级。比如甲队打 A 已经失败 2 次，这把甲队拿了头游但队友末游，那就是第 3 次失败，甲队退回 2 级、下一把因为甲队是本把胜方所以打甲队的 2；要是这把被乙队拿了头游升到 10，那甲队退回 2、下一把就打乙队的 10。",
    ],
    [
        "下把进贡方向提示",
        "每把记完后，顶部卡片和记录里会自动提示下一把谁给谁进贡：双下时负方两人都要给头游、二游进贡（大牌给头游）；单下时只有输方排名靠后的那位给头游进贡（队友三游时是末游进贡，队友末游时则是三游进贡）。这里只做文字提醒，不记录抗贡也不影响级数。",
    ],
    [
        "游客清缓存找不到座位怎么办？",
        "点开原来的邀请链接，直接点「认领我的座位」选中自己原来的游客席位发给房主；房主在顶部点「批准」后，你的新设备马上接管座位，旧设备上的旧凭证会自动作废，不怕别人误点。",
    ],
    [
        "全桌同时只留 1 个待确认提案",
        "不管是录一把、改某把、作废某把还是手动结束本局，全桌同一时间只能有一个待确认提案，没处理完前不能提交新提案，也不能开新局或结束整场，避免大家同时点乱掉。",
    ],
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
        a: "不能当大小王，除此之外从 2 到 A 的任意点数、任意花色都能替！牌面右下角标着红色「配」字的就是本把逢人配（比如打 5 时的两张红桃 5）。举个例子，你手里有红桃 5 加 ♦3、♦4、♦6、♦7，把它们一起选上，红桃 5 就能自动替成 ♦5 凑成同花顺；如果同一手牌既能当普通顺子又能当同花顺，点「出牌」时会弹窗让你自己挑按哪种打。注意单出一张或一对逢人配时，它就只按普通级牌算。",
    },
    {
        q: "同花顺和普通炸弹谁更大？",
        a: "同花顺正好夹在 5 张炸弹和 6 张炸弹中间！简单记就是：4 张炸 < 5 张炸 < 5 张同花顺 < 6 张炸 < 7 张炸……一直到最大的四王「天王炸」。比如别人出了四个 A 的 4 炸、或者五个 K 的 5 炸，你手里的 5-6-7-8-9 同花顺可以直接压过去；但要是别人出了六个 3 的 6 炸，同花顺就压不过了。",
    },
    {
        q: "什么时候要进贡？怎么才算「抗贡」不用交牌？",
        a: "从第二把开始，上一把输掉垫底的人要拿手里最大的一张牌孝敬赢家（红桃逢人配不用交）。如果上一把你们队两个人排在最后两名（双下），那你们俩都得交一张最大牌；要是你们队有人挤进了前三，就只有排第四名（末游）的那个人交。唯一不用交牌的情况叫「抗贡」：该交贡的人手里凑齐了两张大王（单下末游自己抓了两张大王，或者双下两人加起来有两张大王），系统会自动免掉进贡，直接由上一把的头游先出牌。",
    },
    {
        q: "收到贡牌以后，还贡能随便挑一张牌给对方吗？",
        a: "不能塞大牌，只能从手里的 2 到 10 里挑一张普通牌还回去（10 也能还，但 J、Q、K、A、王和红桃逢人配都不能还）。轮到你还贡时不用自己背规则，系统已经把所有能还的牌加了金色高亮框，你在高亮的牌里挑一张自己不要的闲牌、点「还贡」就行。",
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
    {
        q: "线下记分的「打 A 三次不过退回打 2」具体怎么算？",
        a: "很简单，只盯着「这把是不是在打你们队的 A」就行！你们升到 A 之后，轮到打你们队的 A 那一把，只要没打过——不管是被对面抢了头游，还是自己拿了头游但队友垫了底——都记一次失败。第 1 次和第 2 次没过都还在 A 级，凑满第 3 次时你们队直接退回打 2、失败次数清零；下一把照老规矩打这一把赢家的级。注意如果中间某把打的是对手的级，输赢都不会算进你们队的打 A 失败次数。",
    },
    {
        q: "线下打牌时有人没拿手机、或者清缓存把游客座位弄丢了怎么办？",
        a: "没拿手机的牌友，房主在大厅空位点「添加线下席位」写个昵称就行，后面每把确认时系统自动由房主代确认，审计记录里也会清楚标着「房主代确认」。要是游客不小心清了浏览器缓存或换了手机，重新点开邀请链接再点「认领我的座位」，选好自己原来的位子等房主点一下「批准」，新手机马上接管，旧手机的凭证自动失效。",
    },
    {
        q: "线下记分不小心把某一把的名次记错了，后面都打了好几把还能改吗？",
        a: "能改也能作废！在「本局记录」里找到那一把点「修改」或「作废」，提交前就能预览改完以后两队会变成几级，全桌确认通过后系统会从第 1 把重新顺着算一遍，后面的级数和打 A 失败次数自动全部更正，审计日志里也会保留改前改后记录。唯一要注意的是，如果按新名次算前面某把其实早就过 A 赢了，系统会拦住并提示你先把它后面多打的那几把先作废掉。",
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
                        <Button size="small" variant="contained" sx={{ bgcolor: ACCENT, "&:hover": { bgcolor: "#92400e" } }} onClick={() => onSwitchTab("offline")}>
                            查看线下记分指南
                        </Button>
                        <Button size="small" variant="outlined" sx={{ color: ACCENT, borderColor: ACCENT }} onClick={() => onSwitchTab("online")}>
                            查看线上对局指南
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

function OfflineGuide({ onCreateOffline, onSwitchTab }) {
    return (
        <>
            <Stack spacing={0.5} alignItems="center" sx={{ mb: 2, textAlign: "center" }}>
                {OFFLINE_INTRO.map(line => <Typography key={line} sx={{ fontSize: 14, color: "#33445a" }}>{line}</Typography>)}
            </Stack>

            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1 }}>
                <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#effaf4" }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#197444" }}>适合你，如果……</Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>
                        4 个人围坐打实体掼蛋，想省掉口头记级、争论打几或打 A 几次的麻烦，每人手机实时同步、每把确认留档。
                    </Typography>
                </Box>
                <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#f7f9fc" }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#66758a" }}>暂时不包含</Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>
                        算钱记分、记录具体进贡/抗贡牌张和局中换人；如果没带实体牌想手机直接发牌打，请切到「线上对局」标签页。
                    </Typography>
                </Box>
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>六步上手线下记分</SectionTitle>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2 }}>
                    {OFFLINE_STEPS.map((step, index) => (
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
                            <Typography sx={{ fontSize: 12.5, color: "#475569", mb: 1.25, lineHeight: 1.65 }}>{step.text}</Typography>
                            {step.imageReady ? (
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
                            ) : (
                                <Box
                                    data-guide-slot={step.image}
                                    sx={{
                                        py: 3,
                                        px: 2,
                                        borderRadius: 1.5,
                                        border: "1px dashed #e5cfa6",
                                        bgcolor: "#fffdf8",
                                        display: "flex",
                                        flexDirection: "column",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        textAlign: "center",
                                        gap: 0.5,
                                    }}
                                >
                                    <PhotoCameraOutlinedIcon sx={{ fontSize: 22, color: "#c28733" }} />
                                    <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#78350f" }}>
                                        {step.slotCaption}
                                    </Typography>
                                    <Typography sx={{ fontSize: 11, color: "#9a7b4f" }}>
                                        真实流程截图槽位（待联调脚本自动生成）
                                    </Typography>
                                </Box>
                            )}
                        </Paper>
                    ))}
                </Box>
                {onCreateOffline && (
                    <Box sx={{ mt: 2.5, textAlign: "center" }}>
                        <Button
                            variant="contained"
                            startIcon={<EditNoteOutlinedIcon />}
                            onClick={onCreateOffline}
                            sx={{ bgcolor: ACCENT, "&:hover": { bgcolor: "#92400e" } }}
                        >
                            新建线下记分桌
                        </Button>
                    </Box>
                )}
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>规则细节与实用说明</SectionTitle>
                <Stack spacing={1.1}>
                    {OFFLINE_RULE_NOTES.map(([title, text]) => (
                        <Typography key={title} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.75 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{title}</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
                <Note>
                    基本牌型与升级幅度见
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("rules")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, color: ACCENT, verticalAlign: "baseline" }}>「游戏规则」</Button> : "「游戏规则」"}
                    ，更多问答见
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("faq")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, color: ACCENT, verticalAlign: "baseline" }}>「常见问题」</Button> : "「常见问题」"}。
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
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>想和朋友打掼蛋但不在一起、或者没带两副扑克牌；凑不齐 4 个人也行，空位可让三档电脑补位。</Typography>
                </Box>
                <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#f7f9fc" }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#66758a" }}>暂时不适合</Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>
                        想围坐打实体牌只用手机记级？直接切到上方「线下记分」标签页；线上暂不支持全是电脑的单机观战（每桌至少需要一名真人入座）。
                    </Typography>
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

export default function GuandanGuide({ open, onToggle, tab, onTabChange, onCreate, onCreateOffline }) {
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
                    {activeTab === "offline" && <OfflineGuide onCreateOffline={onCreateOffline} onSwitchTab={handleTabChange} />}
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
