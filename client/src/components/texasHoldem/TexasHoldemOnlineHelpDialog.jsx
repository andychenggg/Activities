import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Tab, Tabs, Typography } from "@mui/material";

const PLAY_LINES = [
    "系统洗牌发牌：你的两张底牌只有你自己能看到，公共牌按街翻开。",
    "轮到你时底部出现按钮：弃牌、过牌/跟注、下注/加注（可拖动或点“半池”“一池”）、全下。",
    "每条街下完注自动发下一街；摊牌、比牌、分主池边池都由系统完成，结果展示几秒后自动开始下一手。",
    "按钮位和大小盲每手自动轮转，盲注自动扣除。",
];

const RULE_LINES = [
    ["行动限时", "默认 30 秒（创建者可改 15/60 秒）。到时能过牌就自动过牌，否则自动弃牌。"],
    ["连续超时", "连续两手都超时会自动「暂离」：座位和筹码保留，点「回到座位」继续。"],
    ["亮牌规则", "被跟注到摊牌时，赢家必须亮牌，输家自动盖牌；没人跟注的赢家不亮。有人全下且没人能再下注时，所有人提前亮牌再发完公共牌。"],
    ["筹码与补码", "只用虚拟筹码。筹码少于初始筹码时，可以在两手之间点「补码」补一份初始筹码，统计会算进买入。"],
    ["牌型大小", "同花顺 > 四条 > 葫芦 > 同花 > 顺子 > 三条 > 两对 > 一对 > 高牌；A-2-3-4-5 是最小的顺子。"],
];

const BOT_LINES = [
    ["电脑看不到你的牌", "电脑和你拿到的是同一份信息：自己的两张底牌、公共牌、每人筹码、底池和大家的下注记录。它拿不到牌堆，也看不到任何人没亮出的底牌——服务端在结构上只把这份“座位视角”交给电脑，并有自动化测试锁定。"],
    ["简单", "只看自己的牌好不好：好牌跟注或加注，差牌就放弃，偶尔随性。不考虑下注大小。"],
    ["普通", "在牌力之外再算底池赔率（跟注划不划算）和位置（越晚行动越积极）。"],
    ["困难", "再加上两样：一是统计对手过去的公开下注习惯（爱加注还是爱弃牌）；二是蒙特卡洛估算胜率——把自己看不到的牌随机发给对手、补完公共牌，模拟几百次看自己赢的比例。只对“可能的牌”抽样，不偷看。"],
    ["电脑的节奏", "轮到电脑时它会停 1-2 秒再行动；牌桌至少要有一名真人，电脑不会自己开局。只有创建者能加入或移除电脑，移除在当前这手打完后生效。"],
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

export default function TexasHoldemOnlineHelpDialog({ open, tab = "play", onTabChange, onClose }) {
    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "10px" } }}>
            <DialogTitle sx={{ fontWeight: 900, pb: 0.5 }}>线上对局说明</DialogTitle>
            <Tabs value={tab} onChange={(_, value) => onTabChange?.(value)} sx={{ px: 2 }}>
                <Tab value="play" label="怎么玩" />
                <Tab value="bots" label="电脑怎么出牌？" />
            </Tabs>
            <DialogContent dividers>
                {tab === "play" ? (
                    <Stack spacing={1.5}>
                        <Stack spacing={0.6}>
                            {PLAY_LINES.map((line, index) => (
                                <Typography key={line} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>{index + 1}、{line}</Typography>
                            ))}
                        </Stack>
                        <Lines items={RULE_LINES} />
                    </Stack>
                ) : <Lines items={BOT_LINES} />}
            </DialogContent>
            <DialogActions sx={{ p: 2 }}><Button variant="contained" onClick={onClose}>知道了</Button></DialogActions>
        </Dialog>
    );
}
