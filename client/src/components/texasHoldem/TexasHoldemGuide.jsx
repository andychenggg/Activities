import { Box, Button, Collapse, Link, Paper, Stack, Tab, Tabs, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import GitHubIcon from "@mui/icons-material/GitHub";
import { useNavigate } from "react-router-dom";
import { siteInfo } from "../../config/siteInfo";
import ContactEmail from "../ContactEmail";
import { TEXAS_CONCEPTS } from "./texasHoldemConcepts";
import { getTexasBeginnerFaq } from "./texasHoldemFaq";
import { TEXAS_MODES } from "./texasModes";
import PlayingCard from "./PlayingCard";

const BLUE = TEXAS_MODES.offline.color;
const TEAL = TEXAS_MODES.online.color;

// 指南插图全部是真实页面截图，由 client/scripts/capture-texas-holdem-guide.cjs 生成：
// 脚本用临时库启动真实后端、按真实命令打完几手牌后截图，图上的按钮、底池和边池数字与实际使用完全一致。
const shot = (name) => `/guide/texas-holdem/${name}.jpg`;

const MODE_TABS = [
    { value: "rules", label: "游戏规则", sub: "牌型与流程", color: BLUE, bg: "#f4f8ff" },
    { value: "offline", label: "线下记分", sub: "有扑克牌", color: BLUE, bg: TEXAS_MODES.offline.bg },
    { value: "online", label: "线上对局", sub: "没有扑克牌", color: TEAL, bg: TEXAS_MODES.online.bg },
    { value: "faq", label: "常见问题", sub: "FAQ", color: BLUE, bg: "#f4f8ff" },
];

/* ---------------- 一、游戏规则（面向零基础新手，与如何开局操作分离） ---------------- */

const ONLINE_BASICS = [
    ["用牌与大小", "去掉大小王共 52 张牌。A 最大、2 最小（A > K > Q > J > 10 > … > 2，和斗地主反过来），花色不分大小。"],
    ["怎么配牌", "每人发 2 张只有自己能看的底牌，桌中间再分批亮 5 张大家共用的公共牌。比大小时，拿自己的 2 张加桌上的 5 张（共 7 张），凑出最大的 5 张去比——公共牌不是抢走的，你用了别人也能用。"],
    ["筹码与池子", "下注就是在押“我这把能赢”。这一把所有人扔进桌中间的筹码堆在一起，就叫「底池」（池子），最后赢家全拿走。"],
    ["怎么算赢", "要么中途把别人都吓得弃牌，只剩你一个直接拿走池子（不用翻完后面的牌、也不用亮牌）；要么 5 张公共牌全翻完，没弃牌的人一起亮牌比大小，谁大归谁。"],
];

const ONLINE_STREETS = [
    { name: "翻牌前（第 1 轮下注）", text: "系统先自动扣大小盲注，再给每人发 2 张底牌（只有自己看得到）；从大盲左手边第一位开始，按顺时针轮流决定怎么下注（俗称“说话”）", cards: [] },
    { name: "翻牌（第 2 轮下注）", text: "桌面一次亮出 3 张公共牌（全桌共用），再进行一轮下注", cards: ["Ah", "Kh", "5c"] },
    { name: "转牌（第 3 轮下注）", text: "桌面亮出第 4 张公共牌，再进行一轮下注", cards: ["2d"] },
    { name: "河牌（第 4 轮下注）", text: "桌面亮出第 5 张公共牌，进行最后一轮下注", cards: ["8s"] },
    { name: "摊牌（比大小分底池）", text: "如果还有 2 人及以上没弃牌，大家同时亮出底牌，系统自动从各自 7 张里选出最大 5 张比大小、分筹码", cards: [] },
];

// 牌型从大到小；hit 为构成牌型的牌（高亮），其余是踢脚
const HAND_RANKS = [
    { name: "同花顺", text: "五张同花色且点数相连；A K Q J 10 同花叫皇家同花顺", cards: ["9h", "8h", "7h", "6h", "5h"], hit: 5 },
    { name: "四条", text: "四张同点数", cards: ["Qs", "Qh", "Qd", "Qc", "7s"], hit: 4 },
    { name: "葫芦", text: "三条加一对", cards: ["Js", "Jh", "Jd", "4c", "4s"], hit: 5 },
    { name: "同花", text: "五张同花色，不用相连", cards: ["Ad", "Jd", "8d", "6d", "2d"], hit: 5 },
    { name: "顺子", text: "五张点数相连，花色不限；A 也能当 1 用（A 2 3 4 5）", cards: ["Ts", "9h", "8d", "7c", "6s"], hit: 5 },
    { name: "三条", text: "三张同点数", cards: ["7s", "7h", "7d", "Kc", "2s"], hit: 3 },
    { name: "两对", text: "两个对子", cards: ["As", "Ad", "9c", "9h", "5s"], hit: 4 },
    { name: "一对", text: "两张同点数", cards: ["Kh", "Kc", "Js", "8d", "3c"], hit: 2 },
    { name: "高牌", text: "以上都不是，从最大的一张比起", cards: ["Ah", "Qd", "9s", "6c", "3h"], hit: 1 },
];

const ONLINE_ACTIONS = [
    ["弃牌", "放弃这一手直接离局，之前已经放进底池的筹码不退"],
    ["过牌", "这一轮目前还没人下注时，不掏筹码免费看下一张，把行动权交给下一个人"],
    ["跟注", "这一轮有人下注或加注了，你补上筹码到和当前最高下注一样多，继续留在牌局里"],
    ["加注", "下得比当前最高下注更多，别人想继续留场就必须至少跟到你这个数"],
    ["全下", "把剩下的筹码全推进去（筹码不够跟注时也能选），之后不用再行动，直接看完全部公共牌并比到摊牌"],
];

const ONLINE_POSITIONS = [
    ["按钮 D", "翻牌后每一轮都最后行动，能先看完别人怎么下再决定，位置最好"],
    ["小盲 SB", "按钮左手第一位，发牌前自动下小盲注（默认 10），不看牌先交且不退"],
    ["大盲 BB", "再下一位，发牌前自动下大盲注（默认 20，通常是小盲两倍），不看牌先交且不退"],
];

const SHORT_DECK_RULES = [
    ["36 张牌，最多 6 人", "去掉 2、3、4、5，只保留 6 到 A；起手强牌更多、波动更大。"],
    ["前注 + 按钮盲", "不设小盲/大盲：每手人人交一份「前注」（直接进底池），庄位 D 再交一份「按钮盲」（默认前注 2 倍，高级设置可改）。翻牌前从庄位左边先说话、庄位最后说话。"],
    ["Triton 牌型大小", "同花 > 葫芦，三条 > 顺子（其余与普通德州一致）；A 可作 5 组成最小顺子 A-6-7-8-9。"],
];

const DEFAULT_RULES = [
    ["每人 1000 筹码，盲注 10/20", "默认 · 朋友局", "起手 50 个大盲，一晚上打两三个小时不会很快有人输光。"],
    ["快速局 500 / 深筹局 2000", "高级设置", "时间少选快速局（25 个大盲）；熟手想多打几条街选深筹局（100 个大盲）。"],
    ["座位数 默认 6", "座位可以空着", "常规德州最多 10 人（短牌最多 6 人）。人到了再坐，中途来的人从下一手开始。"],
    ["按钮、盲注自动轮转", "不用自己记", "创建者坐 1 号位当第一手按钮，之后每手顺时针移一位，两人单挑时按钮兼小盲；盲注全程固定，不涨盲。"],
];

const ONLINE_CAUTIONS = [
    "比的是自己 2 张底牌 + 桌面 5 张公共牌，共 7 张里选最好的 5 张；底牌用上 2 张、1 张或者 1 张都不用都可以。",
    "桌面 5 张公共牌本身就是最大组合时（例如桌面 10-J-Q-K-A 顺子，你手牌 33、对手手牌 44），没弃牌的人平分底池。",
    "线上限时到了没操作：能过牌就自动过牌，否则自动弃牌。",
];

const ONLINE_CASES = [
    { title: "两人都是一对 K", text: "比剩下三张里最大的单张（踢脚），踢脚也一样就平分。" },
    { title: "对手全下比你少", text: "你最多输他那么多，多出来的筹码退回你手里。" },
    { title: "三人以上有人全下", text: "系统自动拆主池和边池，筹码投得不够的人赢不了边池。" },
];

/* ---------------- 二、如何开启：线下记分 ---------------- */

const INTRO_LINES = [
    `我是 ${siteInfo.author.name}，做了这个德州扑克记分工具`,
    "朋友聚会有扑克牌，却没有筹码？",
    "每人用自己的手机当筹码，下多少填多少",
    "主池、边池、谁该拿多少，系统自动算",
    "无需下载，打开链接就能入座",
];

const STEPS = [
    { title: "建局，把链接发到群里", text: "规则用默认就行，点「创建并进入牌桌」，复制牌桌上方的邀请链接。", images: [["step-create", "建局弹窗"], ["step-invite", "复制邀请链接、开始第一手"]] },
    { title: "朋友打开链接，坐下", text: "已登录 ScoreHub 的朋友打开链接会自动用账号昵称进入观战，未登录游客输入昵称进入观战，再点空座位的「坐下」。人齐后创建者点「开始第一手」，盲注自动扣。", images: [["step-join", "游客输入昵称"], ["step-sit", "点空座坐下"]] },
    { title: "每条街下完注，各填各的", text: "填这条街自己一共下了多少（含盲注）→「提交记录」。全员「确认本街」后，创建者选「下一街」或「进入 Take」。", images: [["step-street", "填本街总入池"], ["step-review", "全员复核本街"]] },
    { title: "摊牌后，赢家填拿走多少", text: "赢家填底池总数、输家填 0，大家「确认 Take」。核对筹码后「继续牌局」打下一手。", images: [["step-take", "Take 分底池"]] },
    { title: "散场，看净结果", text: "创建者点「结束牌局」，统计表里“净结果”就是每人输赢了多少筹码。", images: [["step-settle", "牌局统计"]] },
];

const SPECIAL_CASES = [
    { title: "有人全下：自动拆边池", text: "阿强全下 940、小明全下 840、阿杰跟到 940：主池 2,520 三人都能赢，边池 200 只有阿强和阿杰能赢。", image: "case-sidepot" },
    { title: "一样大：平分底池", text: "底池 80，小明和阿强牌一样大，各填 40。", image: "case-split" },
];

const FEATURES = [
    { title: "规则说明随时看", text: "牌桌右上角「怎么玩」，打到一半忘了怎么填也不慌。", where: "牌桌页 → 怎么玩", image: "feature-help" },
    { title: "记错了能改", text: "提交后按钮变「修改记录」；进了 Take 还能「返回街道选择」；手末由创建者按桌上实际筹码兜底修正。", where: "牌桌页 → 手末筹码调整与确认", image: "feature-adjust" },
    { title: "输光了：补码或借", text: "全员投票补一份初始筹码；或者向别人借，全桌确认后入账，结算时自动算进净结果。", where: "手末处理 → 投票全员补码 / 创建者初始化借贷", image: "feature-loan" },
    { title: "散场链接变战绩页", text: "牌局结束后，同一个邀请链接只能查看整局统计，直接发群里不怕被改。", where: "结束牌局后的邀请链接", image: "feature-readonly" },
    { title: "改筹码和盲注", text: "建局时展开「高级设置」，选预设或自己填筹码、小盲、大盲，随时「恢复默认」。", where: "创建新牌局 → 高级设置", image: "feature-advanced" },
];

/* ---------------- 三、如何开启：线上对局 ---------------- */

const ONLINE_INTRO = [
    "朋友不在一起，或者手边没有扑克牌？",
    "系统洗牌发牌，每人手机上只看得到自己的两张底牌",
    "下注点按钮就行，比牌、拆边池、分筹码全自动",
    "人不够还能加电脑，三档难度",
];

const ONLINE_STEPS = [
    { title: "建局时选「线上对局」", text: "其余默认就行：每人 1000 筹码、盲注 10/20、每步限时 30 秒；想玩短牌在玩法里切换「短牌」。", images: [["online-create", "建局时选线上对局"]] },
    { title: "把邀请链接发到群里，朋友点空座位坐下", text: "等待开局时点桌心的「邀请」（开局后在右上角 ⋮ →「复制邀请链接」）。已登录的朋友打开链接会自动用账号昵称进桌，游客输入昵称即可进入，再点空座位的「+」坐下，不用注册登录。", images: [["online-invite", "复制邀请链接"], ["online-sit", "朋友点空座坐下"]] },
    { title: "人不够？空座位加电脑，再「开始第一手」", text: "创建者点空座位的「+」选电脑难度；至少 2 人（电脑也算）且至少 1 名真人才能开始。", images: [["online-add-bot", "空座位加电脑"]] },
    { title: "轮到你时点一个按钮", text: "牌桌全屏，你在正下方，底牌和按钮固定在屏幕底部。「弃牌」「过牌/跟注」一点即可；点「加注」弹出面板，选「最小」「半池」「一池」「全下」或拖滑块，再点确认。超时能过牌就自动过牌，否则弃牌。", images: [["online-turn", "轮到你时的下注按钮"]] },
    { title: "自动比牌、自动分池", text: "摊牌时所有没弃牌的人同时亮牌，系统比大小、拆边池、把筹码分给赢家；每手结束后由创建者点「下一手」继续或点「结束本场」。", images: [["online-result", "摊牌结果"]] },
    { title: "没看清？看「上一手回顾」", text: "新一手开始后，右上角 ⋮ →「上一手回顾」能看上一手的公共牌、亮出的底牌和每人输赢；「行动记录」里有每一步。", images: [["online-last-hand", "上一手回顾"]] },
    { title: "散场，看「本桌战绩」", text: "创建者在每手结果处点「结束本场」（或右上角 ⋮ 点「结束牌局」），再点「查看战绩」（打到一半也能从 ⋮ →「本桌战绩」查看），“净结果”就是每人输赢了多少筹码；电脑的输赢也单独列出。", images: [["online-settle", "本桌战绩"]] },
];

const ONLINE_RULES = [
    ["每人 1000 筹码，盲注 10/20", "默认 · 高级设置可改", "盲注每手自动扣，全程不涨；按钮每手顺时针移一位，两人单挑时按钮兼小盲。"],
    ["每步限时 30 秒", "高级设置可选 15/60 秒", "超时能过牌就自动过牌，否则弃牌；连续两手超时会自动暂离。"],
    ["什么时候发下一手", "房主点「下一手」开始", "每手结束后不倒计时自动开局，由创建者选择「下一手」或「结束本场」。要求至少 2 名有筹码的玩家（电脑也算）且至少 1 名真人在座，有电脑输光时先由创建者选补码或移走。"],
    ["游客可以坐下", "牌桌设置里可关", "关掉后没登录的人只能观战。"],
];

const ONLINE_FEATURES = [
    { title: "想玩短牌：建局时玩法选「短牌」", text: "去掉 2-5 只用 36 张牌，人人交前注、庄位交按钮盲，同花大于葫芦、三条大于顺子，最多 6 人；电脑也按短牌打。", where: "创建新牌局 → 线上对局 → 玩法「短牌」", image: "online-short-deck" },
    { title: "临时有事：创建者「暂停」", text: "倒计时冻结、电脑不行动、不开下一手；点「继续」从剩余时间接着打。", where: "牌桌右上角 ⏸ / ▶", image: "online-pause" },
    { title: "查看电脑出牌思路", text: "电脑只拿到和你一样的座位视角，看不到别人未亮底牌；三档难度各自怎么想，点「电脑怎么出牌？」查看。", where: "牌桌右上角 ⋮ → 电脑怎么出牌？", image: "online-bot-help" },
];

const ONLINE_NOTES = [
    ["要离开一会儿：「暂离」", "这手打完后离座，座位和筹码保留；回来点「回到座位」，下一手开始发牌。"],
    ["输光了：「申请补码」", "补一份初始筹码，要桌上其他真人全部同意才入账，有人拒绝就作废；电脑输光后先暂停发牌，创建者在弹窗里选「补码」或「移走」后继续。"],
    ["对手全下比你少", "你最多输他那么多，多出来的筹码会退回你手里，结果框里写着“你本手 ±X，剩 Y 筹码”。"],
];

/* ---------------- 四、常见问题 FAQ（大白话答疑：新手困惑 + 牌桌操作） ---------------- */

const EXTRA_FAQ = [
    {
        q: "线上电脑会偷看我的底牌或还没发的牌吗？",
        a: "绝对不会！服务端给每个座位发数据时都会严格裁剪，电脑拿到的视角和你一模一样：只有它自己的两张底牌、桌面上已经翻出来的公共牌和大家的下注记录，别人的暗牌和牌堆它一张都看不见。想了解三档电脑怎么思考，随时在牌桌右上角菜单点「电脑怎么出牌？」就能看。",
    },
    {
        q: "线下记分填「本街总入池」的时候，大盲 20 跟注到 60 应该填 40 还是 60？",
        a: "填 60！这里填的是“你在这一轮一共往池子里放了多少”，不是“你刚才又补了多少”。翻牌前系统自动扣掉的小盲 10、大盲 20 已经算在里面了，服务端保存时会自动把盲注扣掉，不会重复算你两遍钱。",
    },
    {
        q: "筹码输光了还能接着玩吗？怎么补码或借筹码？",
        a: "能接着玩。线上对局输光后点「申请补码」，只要桌上其他真人都点头同意，就会给你补上一份初始筹码（计入买入）；如果是电脑输光了，房主在弹窗里选「补码」或「移走」就行。线下记分则可以在每手结束时发起「投票全员补码」，或者由房主记一笔玩家之间的借贷，大家确认后散场会自动算进净结果。",
    },
    {
        q: "朋友没注册账号能上桌吗？打到一半有事离开怎么办？",
        a: "不用注册！把邀请链接发到微信群，已登录 ScoreHub 的朋友点开会自动用账号昵称直接进桌（房主点开自己的链接也可一键回到房主牌桌），未登录的游客起个昵称就能直接坐下或观战（房主也能在牌桌设置里改成仅登录用户可坐下，或者点「轮换链接」让旧链接失效）。中途你有事走开几分钟，点菜单里的「暂离」就能保住座位和筹码；要是全桌都想停下来等一等，房主点右上角的暂停键就能把倒计时冻住。",
    },
    {
        q: "短牌德州和普通德州玩起来有什么不一样？",
        a: "短牌把 2、3、4、5 全抽掉了，只留 6 到 A 共 36 张牌（最多 6 个人玩），好牌撞好牌特别刺激。它没有大小盲，改成每把人人都交一份「前注」，坐庄位（D）的人再多交一份「按钮盲」，翻牌前由庄位左手边先说话、庄位最后说话；另外比大小的时候记住两件事就行：短牌里**同花比葫芦大**、**三条比顺子大**，而且 A 可以当 5 凑出最小的顺子 A-6-7-8-9。",
    },
];

const FAQ_ITEMS = [...getTexasBeginnerFaq("holdem"), ...EXTRA_FAQ];

const MORE_GAMES = [
    { label: "斗地主记分", path: "/games/dou-dizhu" },
    { label: "锄大D记分", path: "/games/big-two" },
    { label: "掼蛋", path: "/games/guandan" },
    { label: "桌球记分", path: "/games/billiards" },
    { label: "活动算账", path: "/accounting" },
];

function SectionTitle({ children, color = BLUE }) {
    const line = { flex: 1, height: "1px", background: `linear-gradient(90deg, transparent, ${color}66)` };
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

function StepList({ steps, color }) {
    return (
        <Stack spacing={3}>
            {steps.map((step, index) => (
                <Box key={step.title}>
                    <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
                        <Box sx={{ width: 24, height: 24, flexShrink: 0, borderRadius: "50%", bgcolor: color, color: "#fff", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 900 }}>{index + 1}</Box>
                        <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{step.title}</Typography>
                    </Stack>
                    <Typography sx={{ mb: 1, fontSize: 13, color: "#66758a" }}>{step.text}</Typography>
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: step.images.length > 1 ? "1fr 1fr" : "1fr" }, gap: 1.5, alignItems: "start" }}>
                        {step.images.map(([name, alt]) => <Shot key={name} name={name} alt={alt} />)}
                    </Box>
                </Box>
            ))}
        </Stack>
    );
}

function RuleList({ rules }) {
    return (
        <Stack spacing={0.4}>
            {rules.map(([name, scene, text]) => (
                <Typography key={name} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                    ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}（{scene}）</Box>：{text}
                </Typography>
            ))}
        </Stack>
    );
}

function FeatureGrid({ features, color }) {
    return (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 1.5 }}>
            {features.map(feature => (
                <Box key={feature.title} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #e3ecf8" }}>
                    <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{feature.title}</Typography>
                    <Typography sx={{ mt: 0.25, mb: 1, fontSize: 13, color: "#66758a" }}>{feature.text}</Typography>
                    <Shot name={feature.image} alt={feature.title} />
                    <Typography sx={{ mt: 0.75, fontSize: 11.5, color, fontWeight: 800 }}>在哪：{feature.where}</Typography>
                </Box>
            ))}
        </Box>
    );
}

function FitBoxes({ fit, notFit }) {
    return (
        <Box sx={{ mt: 1.75, display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1 }}>
            <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#effaf4" }}>
                <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#197444" }}>适合你，如果……</Typography>
                <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>{fit}</Typography>
            </Box>
            <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#f7f9fc" }}>
                <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#66758a" }}>暂时不适合</Typography>
                <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>{notFit}</Typography>
            </Box>
        </Box>
    );
}

const Bracket = ({ children, color = BLUE }) => (
    <Typography sx={{ mt: 2.25, mb: 1, fontSize: 13.5, fontWeight: 900, color }}>【{children}】</Typography>
);

const Term = ({ name, text }) => (
    <Typography sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
        <Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}</Box>（{text}）
    </Typography>
);

/** 一排真实牌面（与线上牌桌同一组件），前 hit 张高亮 */
const CardRow = ({ cards, hit = 0 }) => (
    <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, mb: 1.25, justifyContent: "center" }}>
        {cards.map((card, index) => <PlayingCard key={card} card={card} size="sm" highlight={index < hit} dim={index >= hit} />)}
    </Stack>
);

function RulesGuide({ onSwitchTab }) {
    return (
        <Box>
            <SectionTitle>德州扑克基本规则</SectionTitle>
            <Typography sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                第一次玩德州扑克？先看懂下面 4 件事，就可以直接上桌：
            </Typography>
            <Stack spacing={0.75} sx={{ mt: 1 }}>
                {ONLINE_BASICS.map(([name, text]) => (
                    <Box key={name} sx={{ p: 1.25, borderRadius: "8px", bgcolor: "#f6fbfa", border: "1px solid #d9efea" }}>
                        <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033" }}>{name}</Typography>
                        <Typography sx={{ mt: 0.25, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>{text}</Typography>
                    </Box>
                ))}
            </Stack>

            <Bracket>一手牌的流程（最多 4 轮下注）</Bracket>
            {ONLINE_STREETS.map(street => (
                <Box key={street.name}>
                    <Term name={street.name} text={street.text} />
                    {street.cards.length > 0 && <CardRow cards={street.cards} hit={street.cards.length} />}
                </Box>
            ))}

            <Bracket>轮到你时能做什么（下注规则）</Bracket>
            <Box sx={{ mb: 1.25, p: 1.25, borderRadius: "8px", bgcolor: "#fff9eb", border: "1px solid #f3e0b2" }}>
                <Typography sx={{ fontSize: 13, color: "#5c4500", lineHeight: 1.7 }}>
                    <Box component="b" sx={{ fontWeight: 900, color: "#8a6500" }}>一句话记住下注规则：</Box>
                    这一轮没人加钱，就能点「过牌」白看下一张；只要有人加钱了，想继续看就必须掏同样多的筹码「跟注」（或把剩下的「全下」）。
                    <Box component="b" sx={{ fontWeight: 900, color: "#8a6500" }}>不能不加钱、靠上一轮的筹码留着观望</Box>——不想跟就只能「弃牌」，之前扔进池子的筹码也不退了。
                </Typography>
            </Box>
            {ONLINE_ACTIONS.map(([name, text]) => <Term key={name} name={name} text={text} />)}
            <Box sx={{ mt: 1 }}><Shot name="online-actions" alt="轮到你时的操作按钮" /></Box>

            <Bracket>牌型大小（从大到小）</Bracket>
            <Typography sx={{ mb: 1, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>
                先比牌型；牌型一样比点数（<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>A 最大，2 最小</Box>）；点数也一样再比剩下的单张（踢脚）。花色不分大小。
            </Typography>
            {HAND_RANKS.map(rank => (
                <Box key={rank.name}>
                    <Term name={rank.name} text={rank.text} />
                    <CardRow cards={rank.cards} hit={rank.hit} />
                </Box>
            ))}

            <Bracket>座位上的 D / SB / BB 是什么（位置与盲注）</Bracket>
            <Typography sx={{ mb: 0.75, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>
                为了防止大家都不肯先放筹码、牌局开不起来，德州规定每手发牌前由两个位置强制先放一笔启动筹码（叫「盲注」）；除了这两个位置，其他人拿到烂牌可以直接弃牌，一分不亏。
            </Typography>
            {ONLINE_POSITIONS.map(([name, text]) => <Term key={name} name={name} text={text} />)}
            <Box sx={{ mt: 1 }}><Shot name="online-positions" alt="座位上的 D、SB、BB 标记" /></Box>
            <Typography sx={{ mt: 1, fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>每手按钮顺时针移一位，小盲和大盲也跟着轮，大家轮流交；两人单挑时按钮兼小盲。线上对局由系统自动轮转、自动扣除，不用自己操心。</Typography>

            <Box sx={{ mt: 4 }}>
                <SectionTitle color={TEAL}>短牌德州规则差异（线上专属）</SectionTitle>
                <Stack spacing={0.6}>
                    {SHORT_DECK_RULES.map(([name, text]) => (
                        <Typography key={name} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>默认筹码与盲注</SectionTitle>
                <Typography sx={{ mb: 1.25, fontSize: 13.5, color: "#33445a" }}>建局时一个都不用改，下面是默认值和适合的场景：</Typography>
                <RuleList rules={DEFAULT_RULES} />
                <Note>这里的筹码只是记分用的数字，散场后怎么处理由你们自己约定。</Note>
            </Box>

            <Bracket>注意事项</Bracket>
            <Stack spacing={0.4}>
                {ONLINE_CAUTIONS.map(text => <Typography key={text} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>· {text}</Typography>)}
            </Stack>

            <Bracket>特殊案例</Bracket>
            <Stack spacing={0.4}>
                {ONLINE_CASES.map(item => <Term key={item.title} name={item.title} text={item.text} />)}
            </Stack>

            {onSwitchTab && (
                <Stack direction="row" spacing={1} justifyContent="center" sx={{ mt: 2.5 }} flexWrap="wrap" useFlexGap>
                    <Button size="small" variant="outlined" onClick={() => onSwitchTab("offline")}>查看如何开启线下记分</Button>
                    <Button size="small" variant="contained" sx={{ bgcolor: TEAL, "&:hover": { bgcolor: TEAL } }} onClick={() => onSwitchTab("online")}>查看如何开启线上对局</Button>
                </Stack>
            )}
        </Box>
    );
}

function OfflineGuide({ onCreate, onSwitchTab }) {
    return (
        <>
            <Stack spacing={0.5} alignItems="center" sx={{ mb: 2, textAlign: "center" }}>
                {INTRO_LINES.map(line => <Typography key={line} sx={{ fontSize: 14, color: "#33445a" }}>{line}</Typography>)}
                <Typography sx={{ pt: 0.5, fontSize: 12.5, color: "#a3afbf" }}>下面的图都是真实页面截图，照着点就行</Typography>
            </Stack>
            <Shot name="overview-table" alt="德州扑克牌桌页：座位、当前手底池和本街记录" />
            <FitBoxes fit="2-10 人线下打德州，桌上有一副扑克牌，但没有筹码或懒得数筹码；每个人都带着手机。" notFit="锦标赛（涨盲、前注）；一个人替全桌记账（每人要用自己的手机提交）。没有扑克牌请看上面的「线上对局」。" />

            <Box sx={{ mt: 4 }}>
                <SectionTitle>五步开启线下记分</SectionTitle>
                <StepList steps={STEPS} color={BLUE} />
                {onCreate && <Box sx={{ mt: 2.5, textAlign: "center" }}><Button variant="contained" startIcon={<AddIcon />} onClick={() => onCreate("offline")}>现在就建一局线下记分</Button></Box>}
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle>怎么填才不出错</SectionTitle>
                <Stack spacing={1.1}>
                    {TEXAS_CONCEPTS.map(item => (
                        <Box key={item.name}>
                            <Typography sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                                <Box component="span" sx={{ fontWeight: 900, color: BLUE }}>【{item.name}】</Box>
                                <Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>（{item.scene}）</Box>{item.text}
                            </Typography>
                            {item.example && <Typography sx={{ fontSize: 12.5, color: "#8a6500", lineHeight: 1.6 }}>{item.example}</Typography>}
                        </Box>
                    ))}
                </Stack>

                <Typography sx={{ mt: 2.25, mb: 1, fontSize: 13.5, fontWeight: 900, color: BLUE }}>【特殊案例】</Typography>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>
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
                <SectionTitle>线下记分实用功能</SectionTitle>
                <FeatureGrid features={FEATURES} color={BLUE} />
                <Note>
                    创建者可以「踢出」玩家，任何人都能「站起」回到观战；担心链接外传就点「轮换链接」，旧链接立即失效。牌型大小与流程详见
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("rules")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, verticalAlign: "baseline" }}>「游戏规则」</Button> : "「游戏规则」"}
                    ，常见疑问见
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("faq")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, verticalAlign: "baseline" }}>「常见问题」</Button> : "「常见问题」"}。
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
            <FitBoxes fit="2-10 人想打德州，但不在一起或没带扑克牌；人不够可以加电脑凑桌。每人用自己的手机。" notFit="锦标赛（涨盲、前注）；全是电脑的单机练习（至少要一名真人）。有扑克牌、想线下面对面打，请看「线下记分」。" />

            <Box sx={{ mt: 4 }}>
                <SectionTitle color={TEAL}>七步开启线上对局</SectionTitle>
                <StepList steps={ONLINE_STEPS} color={TEAL} />
                {onCreate && <Box sx={{ mt: 2.5, textAlign: "center" }}><Button variant="contained" startIcon={<AddIcon />} onClick={() => onCreate("online")} sx={{ bgcolor: TEAL, "&:hover": { bgcolor: TEAL } }}>建一局线上对局</Button></Box>}
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle color={TEAL}>线上对局默认设置</SectionTitle>
                <RuleList rules={ONLINE_RULES} />
                <Note>和线下记分不同：不用填本街总入池，也没有 Take，系统算好每一笔；统计和净结果的算法与线下一致。</Note>
            </Box>

            <Box sx={{ mt: 4 }}>
                <SectionTitle color={TEAL}>牌桌实用功能与操作</SectionTitle>
                <FeatureGrid features={ONLINE_FEATURES} color={TEAL} />
                <Stack spacing={1} sx={{ mt: 1.5 }}>
                    {ONLINE_NOTES.map(([title, text]) => (
                        <Typography key={title} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                            ·<Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{title}</Box>：{text}
                        </Typography>
                    ))}
                </Stack>
                <Note>
                    牌型大小、位置与短牌规则详见
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("rules")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, color: TEAL, verticalAlign: "baseline" }}>「游戏规则」</Button> : "「游戏规则」"}
                    ，高频疑问见
                    {onSwitchTab ? <Button size="small" onClick={() => onSwitchTab("faq")} sx={{ p: 0, minWidth: 0, ml: 0.5, fontSize: 12.5, fontWeight: 800, color: TEAL, verticalAlign: "baseline" }}>「常见问题」</Button> : "「常见问题」"}。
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
                    <Box key={item.q} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #e3ecf8", bgcolor: "#f9fbff" }}>
                        <Stack direction="row" spacing={1} alignItems="flex-start">
                            <Box sx={{ px: 0.7, py: 0.1, mt: 0.15, borderRadius: 1, bgcolor: BLUE, color: "#fff", fontSize: 11.5, fontWeight: 900, flexShrink: 0 }}>Q</Box>
                            <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#102033", lineHeight: 1.5 }}>{item.q}</Typography>
                        </Stack>
                        <Typography sx={{ mt: 0.75, pl: 3.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>{item.a}</Typography>
                    </Box>
                ))}
            </Stack>
        </Box>
    );
}

export default function TexasHoldemGuide({ open, onToggle, onCreate, tab = "rules", onTabChange }) {
    const navigate = useNavigate();
    const activeTab = MODE_TABS.some(item => item.value === tab) ? tab : "rules";
    const accent = activeTab === "online" ? TEAL : BLUE;
    return (
        <Paper elevation={0} data-guide="guide" sx={{ mb: 2.5, borderRadius: "12px", border: "1px solid #dfe7f0", overflow: "hidden", bgcolor: "#fff" }}>
            <Stack direction="row" alignItems="center" spacing={1.25} sx={{ px: { xs: 2, md: 3 }, py: 1.75, borderBottom: open ? "1px solid #e3ecf8" : 0, bgcolor: "#f4f8ff" }}>
                <AutoStoriesOutlinedIcon sx={{ color: BLUE }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900, color: "#102033" }}>德州扑克指南</Typography>
                    {!open && <Typography sx={{ fontSize: 12.5, color: "#8491a3" }} noWrap>游戏规则、如何开启线下记分 / 线上对局及常见问题</Typography>}
                </Box>
                <Button size="small" onClick={onToggle} endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />} sx={{ flexShrink: 0 }}>
                    {open ? "收起" : "展开指南"}
                </Button>
            </Stack>
            <Collapse in={open} unmountOnExit>
                <Tabs
                    value={activeTab}
                    onChange={(_, value) => onTabChange?.(value)}
                    variant="fullWidth"
                    data-guide="guide-tabs"
                    sx={{ borderBottom: "1px solid #e3ecf8", "& .MuiTabs-indicator": { bgcolor: accent, height: 3 } }}
                >
                    {MODE_TABS.map(item => (
                        <Tab
                            key={item.value}
                            value={item.value}
                            label={<Box sx={{ lineHeight: 1.2 }}><Box component="span" sx={{ display: "block", fontWeight: 900, fontSize: { xs: 12.5, sm: 14 } }}>{item.label}</Box><Box component="span" sx={{ display: "block", fontSize: { xs: 10.5, sm: 11.5 }, opacity: 0.8 }}>{item.sub}</Box></Box>}
                            sx={{ minWidth: 0, px: { xs: 0.5, sm: 1.5 }, minHeight: 54, textTransform: "none", color: "#66758a", "&.Mui-selected": { color: item.color, bgcolor: item.bg } }}
                        />
                    ))}
                </Tabs>
                <Box sx={{ px: { xs: 2, md: 3 }, py: { xs: 2.5, md: 3 }, maxWidth: 860, mx: "auto" }}>
                    {activeTab === "rules" && <RulesGuide onSwitchTab={onTabChange} />}
                    {activeTab === "offline" && <OfflineGuide onCreate={onCreate} onSwitchTab={onTabChange} />}
                    {activeTab === "online" && <OnlineGuide onCreate={onCreate} onSwitchTab={onTabChange} />}
                    {activeTab === "faq" && <FaqGuide />}

                    {/* 结尾：号召 + 网址 + 关注作者 + 更多玩法 */}
                    <Stack alignItems="center" spacing={0.6} sx={{ mt: 4, pt: 3, borderTop: "1px dashed #cfdcef", textAlign: "center" }}>
                        <Typography sx={{ fontSize: 15, fontWeight: 900, color: "#102033" }}>{activeTab === "online" ? "叫上朋友，没带牌也能开一桌" : "叫上牌友，下次打德州就用它记筹码吧"}</Typography>
                        <Typography sx={{ fontSize: 13, color: "#66758a" }}>记住网址，手机浏览器打开就能用</Typography>
                        <Typography sx={{ fontSize: 14, fontWeight: 900, color: accent }}>{siteInfo.siteUrl}</Typography>
                        <Typography sx={{ pt: 1, fontSize: 13, color: "#66758a" }}>觉得好用？关注作者、提建议，就是对我最好的鼓励～</Typography>
                        <Stack direction="row" spacing={1}>
                            <Button size="small" variant="outlined" startIcon={<GitHubIcon />} component={Link} href={siteInfo.author.githubUrl} target="_blank" rel="noopener noreferrer">关注作者</Button>
                        </Stack>
                        <ContactEmail subject="德州扑克记分建议" label="提建议" fontSize={13} />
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
