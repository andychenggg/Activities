import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Tab, Tabs, Typography } from "@mui/material";
import { getTexasBeginnerFaq } from "./texasHoldemFaq";

const PLAY_LINES = [
    "系统洗牌发牌（去大小王 52 张，A 最大、2 最小）：每人 2 张暗底牌，桌面分批亮 5 张全桌共用的公共牌，系统自动从你的 7 张里选最大 5 张比大小。",
    "你固定坐在牌桌正下方。轮到你时底部出现按钮：弃牌、过牌/跟注、加注（点开后选“最小”“半池”“一池”“全下”或拖滑块，再确认）。每一轮想留场，没人下注可过牌，有人下注则至少跟注或全下。",
    "每条街下完注自动发下一街；任意一轮只剩 1 人没弃牌就立刻赢走底池，打到摊牌则由系统自动比牌、拆边池并分筹码；每手结果展示 10 秒后自动开始下一手，创建者可在倒计时旁点「下一手」或「结束本场」，新一手里还能在右上角 ⋮ →「上一手回顾」查看亮牌与输赢。",
    "每手发牌前小盲（SB）和大盲（BB）自动扣启动盲注，按钮位和大小盲每手顺时针轮转；不是大小盲时拿到烂牌可直接弃牌，一分不亏。",
];

// 短牌桌：替换发牌与盲注两句，并在规则最前面说明短牌的不同
const SHORT_DECK_DEAL_LINE = "系统洗牌发牌（去掉 2-5 和大小王共 36 张，A 最大、6 最小）：每人 2 张暗底牌，桌面分批亮 5 张全桌共用的公共牌，系统自动从你的 7 张里选最大 5 张比大小。";
const SHORT_DECK_PLAY_LINE = "每手人人自动交前注，庄位（按钮 D）再交按钮盲；翻牌前从庄位左边开始行动，庄位最后行动；按钮位每手顺时针轮转。";
const SHORT_DECK_RULE_LINES = [
    ["短牌是什么", "去掉 2、3、4、5，只用 6 到 A 共 36 张牌，其余打法和普通德州一样。牌少了，大牌出现得更频繁，底池也因为前注更大。"],
    ["牌型大小（Triton 规则）", "同花顺 > 四条 > 同花 > 葫芦 > 三条 > 顺子 > 两对 > 一对 > 高牌。和普通德州相比，同花大于葫芦、三条大于顺子；A-6-7-8-9 是最小的顺子（A 当 5 用）。"],
    ["前注和按钮盲", "前注是死钱，直接进底池，不算你这一轮的下注；按钮盲算庄位这一轮的下注，其他人要跟到这么多。最小下注和最小加注都以按钮盲为单位。"],
];

const RULE_LINES = [
    ["行动限时", "默认 30 秒（创建者可改 15/60 秒）。到时能过牌就自动过牌，否则自动弃牌。"],
    ["连续超时", "连续两手都超时会自动「暂离」：座位和筹码保留，点「回到座位」继续。"],
    ["暂停", "创建者可随时点「暂停」：倒计时冻结、电脑不行动、不开下一手；点「继续」从剩余时间接着打。"],
    ["亮牌规则", "打到摊牌时，所有没弃牌的人同时亮牌比大小，输家的牌也会亮出来，每个座位旁写着各自的牌型；弃牌的人不亮，其他人都弃牌时赢家也不用亮。有人全下且没人能再下注时，所有人提前亮牌再发完公共牌。"],
    ["筹码与补码", "只用虚拟筹码，输光就离桌，要珍惜。输光后可以「申请补码」一份初始筹码，桌上其他真人全部同意才入账（计入买入），有人拒绝则作废。"],
    ["对手全下不够", "对手全下的筹码比你少时，你最多只会输掉他那么多，多出来的筹码留在你手里（不是补码）。"],
    ["牌型大小", "同花顺 > 四条 > 葫芦 > 同花 > 顺子 > 三条 > 两对 > 一对 > 高牌；A-2-3-4-5 是最小的顺子。"],
];

const BOT_LINES = [
    ["电脑看不到你的牌", "电脑和你拿到的是同一份信息：自己的两张底牌、公共牌、每人筹码、底池和大家的下注记录。它拿不到牌堆，也看不到任何人没亮出的底牌——服务端在结构上只把这份“座位视角”交给电脑，并有自动化测试锁定。"],
    ["三档共同点", "都按朋友局偏松、敢打敢诈的风格：大约四成多的手会入池；会开池加注、3bet、持续下注，好牌下重注、听牌半诈唬，对手少时也会拿空气牌诈唬。都会看自己的筹码：跟注要动用的筹码比例越大，要求的牌越好；只有很强的牌或筹码很短时才全下；输光后不会自己补码，由创建者决定补码还是移走。"],
    ["简单", "只看自己的牌好不好：好牌跟注或加注，差牌就放弃，随机性较大，偶尔乱诈唬。不算底池赔率。"],
    ["普通", "在牌力之外再算底池赔率（跟注划不划算）和位置（越晚行动越积极、后位开池更宽）；翻牌前加注过的一方翻牌后常会继续下注。"],
    ["困难", "再加上两样：一是统计对手过去的公开下注习惯（爱加注还是爱弃牌，对爱弃牌的人诈唬更多）；二是蒙特卡洛估算胜率——把自己看不到的牌随机发给对手、补完公共牌，模拟几百次看自己赢的比例。只对“可能的牌”抽样，不偷看。"],
    ["电脑的节奏", "轮到电脑时它会停 1-2 秒再行动；牌桌至少要有一名真人，电脑不会自己开局。只有创建者能加入或移除电脑，移除在当前这手打完后生效；电脑输光后牌桌先不发下一手，创建者会看到弹窗，选「补码」（创建者一人决定，补一份初始筹码，计入买入）或「移走」后才继续。"],
];

function Lines({ items }) {
    return (
        <Stack spacing={1.1}>
            {items.map(([title, text]) => (
                <Box key={title} sx={{ p: 1.25, borderRadius: "8px", bgcolor: "#f8fafc" }}>
                    <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033" }}>{title}</Typography>
                    <Typography sx={{ mt: 0.25, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>{text}</Typography>
                </Box>
            ))}
        </Stack>
    );
}

export default function TexasHoldemOnlineHelpDialog({ open, tab = "play", variant = "holdem", onTabChange, onClose, onOpenGuide }) {
    const shortDeck = variant === "short_deck";
    const playLines = shortDeck ? [SHORT_DECK_DEAL_LINE, ...PLAY_LINES.slice(1, -1), SHORT_DECK_PLAY_LINE] : PLAY_LINES;
    const ruleLines = shortDeck ? [...SHORT_DECK_RULE_LINES, ...RULE_LINES.filter(([title]) => title !== "牌型大小")] : RULE_LINES;
    const botLines = shortDeck ? [...BOT_LINES, ["短牌桌", "电脑按短牌规则估算：只在 36 张牌里模拟、按“同花大于葫芦、三条大于顺子”比牌，起手牌更看重同花和连张。"]] : BOT_LINES;
    const faqItems = getTexasBeginnerFaq(variant).map((item, index) => [`Q${index + 1}. ${item.q}`, item.a]);
    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "10px" } }}>
            <DialogTitle sx={{ fontWeight: 900, pb: 0.5 }}>{shortDeck ? "线上短牌说明" : "线上对局说明"}</DialogTitle>
            <Tabs value={tab} onChange={(_, value) => onTabChange?.(value)} variant="scrollable" scrollButtons="auto" sx={{ px: 2 }}>
                <Tab value="play" label="怎么玩" />
                <Tab value="faq" label="新手 FAQ" />
                <Tab value="bots" label="电脑怎么出牌？" />
            </Tabs>
            <DialogContent dividers>
                {tab === "play" ? (
                    <Stack spacing={1.5}>
                        <Stack spacing={0.6}>
                            {playLines.map((line, index) => (
                                <Typography key={line} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>{index + 1}、{line}</Typography>
                            ))}
                        </Stack>
                        <Lines items={ruleLines} />
                    </Stack>
                ) : tab === "faq" ? (
                    <Lines items={faqItems} />
                ) : <Lines items={botLines} />}
            </DialogContent>
            <DialogActions sx={{ p: 2 }}>{onOpenGuide && <Button onClick={onOpenGuide} sx={{ mr: "auto" }}>看图文指南</Button>}<Button variant="contained" onClick={onClose}>知道了</Button></DialogActions>
        </Dialog>
    );
}
