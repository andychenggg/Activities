import { Box, Button, Collapse, Link, Paper, Stack, Tab, Tabs, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import GitHubIcon from "@mui/icons-material/GitHub";
import { useNavigate } from "react-router-dom";
import { siteInfo } from "../../config/siteInfo";
import ContactEmail from "../ContactEmail";

const ACCENT = "#7c3aed";
const TINT = "#f5f3ff";

// 严格遵循全站四分类顺序（card-game-guides-and-scroll.test.js 校验）
const MODE_TABS = [
    { value: "rules", label: "游戏规则", sub: "零和筹码" },
    { value: "offline", label: "线下记分", sub: "单机/多人" },
    { value: "online", label: "线上对局", sub: "暂未提供" },
    { value: "faq", label: "常见问题", sub: "FAQ" },
];

const CORE_RULES = [
    ["通用记分，不绑地方规则", "不管你们打血战、推倒胡、广东麻将还是长沙麻将，这里都不算番、不卡胡法——桌上商量好这把几分，直接填整数就行。"],
    ["只算分不算钱，筹码时刻守恒", "建桌只填一个统一初始带入额（比如每人 100 分），没有「1 分 = 几元」换算。每把录入必须满足赢家收的等于输家付的（总和为 0），系统全程校验「全桌筹码和 = 全桌总投入」「全桌净胜负和 = 0」。"],
    ["余额允许为负，补码不影响输赢", "筹码扣成负数时会标红提醒「一键补码」，但不拦着继续打牌；补码后余额和累计投入同时增加，净胜负保持不变，结算时一眼看清谁赢谁输。"],
    ["7 类记分 + 一把可记多笔事件", "支持自摸、点炮（含一炮多响）、明杠、补杠、暗杠、流局和自由录入（填 N−1 家自动补齐最后一家）。打血战中途杠、多家胡牌时，点「+ 再加一笔事件」就能合并记在同一把里。"],
    ["终局最少笔数平账，还能随时重开", "点击「结算」自动算出最少转账笔数（纯分数，比如「小红 → 小明：151 分」）。散场后发现漏记或想加打几圈，房主随时可以「重新打开牌局」继续记，再次结算自动重算。"],
];

const OFFLINE_STEPS = [
    {
        title: "选模式建桌：一人记账，还是全桌手机核对？",
        text: "点「新建麻将牌局」，选人数（3 人或 4 人）并填统一的初始带入分。想一个人记、大家扫码看账就选「单机记分」；想每人拿着手机确认每把不出错，就选「多人核对」。",
    },
    {
        title: "扫码入座或扫码看账（本地二维码）",
        text: "单机记分建桌后直接进入主台，点右上角二维码让朋友扫码看只读实时看板。多人核对会进入大厅：朋友扫邀请码就能入座，没带手机的牌友由房主点「+ 线下席位」添上名字，坐满后房主点「开始记分」锁座开打。",
    },
    {
        title: "点底部「记一把」直接填整数分",
        text: "选胡牌（自摸/点炮一炮多响）、杠牌（明杠/补杠/暗杠）、流局或自由录入；自摸/暗杠/补杠还能展开勾选付家。多人核对模式下，普通牌局提交后全桌点「确认入账」生效，纯流局（0 分）免确认直接记。",
    },
    {
        title: "记错了能改能撤，全程留审计记录",
        text: "在「逐把流水」里随时可以修改或撤销已入账的把（多人模式下修改、撤销和补码同样走全桌确认，确认前原账不动）。所有改动、驳回和房主代确认都记在「补码与审计」时间线里，清清楚楚。",
    },
    {
        title: "散场「结算」看最少转账，还能一键复制发群",
        text: "房主点底部「结算」，页面立刻列出每人的带入、补码、最终筹码、净胜负和最少笔数平账方案，点「复制文字结算单」就能直接发到微信群。",
    },
];

// 大白话朋友答疑风格（先给直接结论，再举具体例子）
const FAQ_ITEMS = [
    {
        q: "为什么不能设「1 分 = 几块钱」，也不能算番？",
        a: "各地麻将的番数、买马、封顶千差万别，与其硬套一套谁都不顺手的算番表，不如大家口头报完直接填整数分，三秒记完一把最省心。至于分数背后大家怎么约定，那是牌桌下的事，工具只管把分算准、不出错。",
    },
    {
        q: "有人筹码输成负数了，是不是必须马上补码才能继续记？",
        a: "不用，负余额完全不影响继续记下一把！比如老张带入 100 分，一把放了个大炮变成 -20 分，卡片会标红提醒他可以点「一键补码」，但他不补也能继续正常记分。等他补 100 分后，他的余额变成 80 分、总投入变成 200 分，净胜负还是 -120 分，一分都不会算乱。",
    },
    {
        q: "「单机记分」和「多人核对」怎么选比较好？",
        a: "平时和特别熟的家人朋友打，一个人专心管账最快，选「单机记分」就行，其他人扫一下只读二维码也能随时在自己手机上盯着筹码看。要是大家怕口头报分记混、或者想每个人都能帮着录一把，就选「多人核对」，谁录完大家点一下确认再入账，有异议直接驳回写原因重填。",
    },
    {
        q: "多人核对时，有位长辈没带手机，或者中途有人手机没电了怎么办？",
        a: "两种情况都好办！开局前没带手机的牌友，房主在大厅点「+ 线下席位」写上名字就行，后面每次提案系统都会自动记成房主代确认（原因写「线下席位」）。要是打到一半有人手机没电或者走开了，房主也不用干等，直接点他名字旁边的「房主代确认」填一句原因（比如「手机没电」）就能代签，全桌在流水和审计里都能看到。",
    },
    {
        q: "游客中途不小心清了浏览器缓存，或者换了台手机，座位还能找回来吗？",
        a: "可以找回来！拿新手机重新打开原来的邀请链接，页面会发现你目前是观战身份，直接点「认领我的座位」选回你原来的名字发申请。房主在自己手机上点一下「批准认领」，新手机就立刻接管原座位，旧手机的凭证同时作废，不会出现两个人抢一个座的情况。",
    },
    {
        q: "多人核对模式下，流局（荒庄）也要四个人挨个点确认吗？",
        a: "不用！大家本来就都是 0 分变动，点「流局」提交后会直接记入流水，省得全桌再多点三下。万一谁手滑点错了，提交人或者房主在流水里点「撤销流局」也能直接撤掉，同样会留下审计记录。",
    },
    {
        q: "已经点了「结算」，结果大家又说再打半小时，只能重开新桌吗？",
        a: "不用重开新桌！在结算页顶部，房主直接点「重新打开牌局」就能把这桌恢复成进行中，接着刚才的筹码继续记分就行，最后再次结算时会按最新全部账目重新算最少转账方案，而且重开动作也会诚实记在审计历史里。",
    },
];

const MORE_GAMES = [
    { label: "德州扑克", path: "/games/texas-holdem" },
    { label: "斗地主", path: "/games/dou-dizhu" },
    { label: "锄大D", path: "/games/big-two" },
    { label: "掼蛋", path: "/games/guandan" },
    { label: "活动算账", path: "/accounting" },
];

function SectionTitle({ children }) {
    const line = { flex: 1, height: "1px", background: `linear-gradient(90deg, transparent, ${ACCENT}66)` };
    return (
        <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 1.75 }}>
            <Box sx={line} />
            <Typography component="h3" sx={{ fontSize: 16, fontWeight: 900, color: "#102033", whiteSpace: "nowrap" }}>
                {children}
            </Typography>
            <Box sx={{ ...line, transform: "scaleX(-1)" }} />
        </Stack>
    );
}

function RulesGuide({ onSwitchTab }) {
    return (
        <Box>
            <SectionTitle>麻将记分台核心规则</SectionTitle>
            <Stack spacing={1}>
                {CORE_RULES.map(([title, text]) => (
                    <Box key={title} sx={{ p: 1.25, borderRadius: 2, bgcolor: "#faf8ff", border: "1px solid #ede9fe" }}>
                        <Typography sx={{ fontSize: 14, fontWeight: 900, color: "#102033" }}>{title}</Typography>
                        <Typography sx={{ mt: 0.35, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>{text}</Typography>
                    </Box>
                ))}
            </Stack>
            {onSwitchTab && (
                <Stack direction="row" spacing={1} justifyContent="center" sx={{ mt: 2.5 }} flexWrap="wrap" useFlexGap>
                    <Button size="small" variant="contained" sx={{ bgcolor: ACCENT, "&:hover": { bgcolor: "#6d28d9" } }} onClick={() => onSwitchTab("offline")}>
                        看线下记分怎么上手
                    </Button>
                    <Button size="small" variant="outlined" sx={{ color: ACCENT, borderColor: ACCENT }} onClick={() => onSwitchTab("faq")}>
                        看常见问题
                    </Button>
                </Stack>
            )}
        </Box>
    );
}

function OfflineGuide({ onCreate }) {
    return (
        <Box>
            <SectionTitle>五步开启实体麻将记分</SectionTitle>
            <Stack spacing={2}>
                {OFFLINE_STEPS.map((step, index) => (
                    <Box key={step.title} sx={{ p: 1.35, borderRadius: 2, border: "1px solid #ede9fe", bgcolor: "#ffffff" }}>
                        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
                            <Box
                                sx={{
                                    width: 24,
                                    height: 24,
                                    flexShrink: 0,
                                    borderRadius: "50%",
                                    bgcolor: ACCENT,
                                    color: "#fff",
                                    display: "grid",
                                    placeItems: "center",
                                    fontSize: 13,
                                    fontWeight: 900,
                                }}
                            >
                                {index + 1}
                            </Box>
                            <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>
                                {step.title}
                            </Typography>
                        </Stack>
                        <Typography sx={{ fontSize: 13, color: "#475569", lineHeight: 1.7 }}>
                            {step.text}
                        </Typography>
                    </Box>
                ))}
            </Stack>
            {/* Phase 2 联调真实后端后将在此通过 capture-mahjong-guide.cjs 补入真实流程截图 */}
            {onCreate && (
                <Box sx={{ mt: 2.5, textAlign: "center" }}>
                    <Button
                        variant="contained"
                        startIcon={<AddIcon />}
                        onClick={onCreate}
                        sx={{ bgcolor: ACCENT, "&:hover": { bgcolor: "#6d28d9" } }}
                    >
                        现在就建一桌麻将记分
                    </Button>
                </Box>
            )}
        </Box>
    );
}

function OnlineGuide({ onSwitchTab }) {
    return (
        <Box
            sx={{
                py: 5,
                px: 3,
                textAlign: "center",
                borderRadius: 2.5,
                border: "1px dashed #d8b4fe",
                bgcolor: "#faf8ff",
            }}
        >
            <Typography sx={{ fontWeight: 900, fontSize: 15, color: "#33445a" }}>
                暂无线上发牌对局
            </Typography>
            <Typography sx={{ mt: 0.75, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>
                麻将模块本期专注线下实体麻将的通用零和筹码记分台，支持「单机记分 + 扫码只读看账」与「多人手机入座核对确认」两种模式。
            </Typography>
            {onSwitchTab && (
                <Button
                    size="small"
                    variant="contained"
                    onClick={() => onSwitchTab("offline")}
                    sx={{ mt: 2, bgcolor: ACCENT, "&:hover": { bgcolor: "#6d28d9" } }}
                >
                    查看线下记分指南
                </Button>
            )}
        </Box>
    );
}

function FaqGuide() {
    return (
        <Box>
            <SectionTitle>常见问题 FAQ</SectionTitle>
            <Stack spacing={1.25}>
                {FAQ_ITEMS.map((item) => (
                    <Box key={item.q} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #ede9fe", bgcolor: "#faf8ff" }}>
                        <Stack direction="row" spacing={1} alignItems="flex-start">
                            <Box sx={{ px: 0.7, py: 0.1, mt: 0.15, borderRadius: 1, bgcolor: ACCENT, color: "#fff", fontSize: 11.5, fontWeight: 900, flexShrink: 0 }}>
                                Q
                            </Box>
                            <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#102033", lineHeight: 1.5 }}>
                                {item.q}
                            </Typography>
                        </Stack>
                        <Typography sx={{ mt: 0.75, pl: 3.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>
                            {item.a}
                        </Typography>
                    </Box>
                ))}
            </Stack>
        </Box>
    );
}

export default function MahjongGuide({ open, onToggle, onCreate, tab = "rules", onTabChange }) {
    const navigate = useNavigate();
    const activeTab = MODE_TABS.some((item) => item.value === tab) ? tab : "rules";

    return (
        <Paper elevation={0} data-guide="guide" sx={{ mb: 2.5, borderRadius: "12px", border: "1px solid #dfe7f0", overflow: "hidden", bgcolor: "#fff" }}>
            <Stack direction="row" alignItems="center" spacing={1.25} sx={{ px: { xs: 2, md: 3 }, py: 1.65, borderBottom: open ? "1px solid #ede9fe" : 0, bgcolor: TINT }}>
                <AutoStoriesOutlinedIcon sx={{ color: ACCENT }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900, color: "#102033" }}>麻将记分指南</Typography>
                    {!open && (
                        <Typography sx={{ fontSize: 12.5, color: "#64748b" }} noWrap>
                            零和筹码规则、单机/多人核对上手与常见问题
                        </Typography>
                    )}
                </Box>
                <Button size="small" onClick={onToggle} endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />} sx={{ flexShrink: 0, color: ACCENT }}>
                    {open ? "收起" : "展开指南"}
                </Button>
            </Stack>
            <Collapse in={open} unmountOnExit>
                <Tabs
                    value={activeTab}
                    onChange={(_, value) => onTabChange?.(value)}
                    variant="fullWidth"
                    data-guide="guide-tabs"
                    sx={{ borderBottom: "1px solid #ede9fe", "& .MuiTabs-indicator": { bgcolor: ACCENT, height: 3 } }}
                >
                    {MODE_TABS.map((item) => (
                        <Tab
                            key={item.value}
                            value={item.value}
                            label={(
                                <Box sx={{ lineHeight: 1.2 }}>
                                    <Box component="span" sx={{ display: "block", fontWeight: 900, fontSize: { xs: 12.5, sm: 14 } }}>
                                        {item.label}
                                    </Box>
                                    <Box component="span" sx={{ display: "block", fontSize: { xs: 10.5, sm: 11.5 }, opacity: 0.8 }}>
                                        {item.sub}
                                    </Box>
                                </Box>
                            )}
                            sx={{
                                minWidth: 0,
                                px: { xs: 0.5, sm: 1.5 },
                                minHeight: 54,
                                textTransform: "none",
                                color: "#66758a",
                                "&.Mui-selected": { color: ACCENT, bgcolor: TINT },
                            }}
                        />
                    ))}
                </Tabs>
                <Box sx={{ px: { xs: 2, md: 3 }, py: { xs: 2.5, md: 3 }, maxWidth: 860, mx: "auto" }}>
                    {activeTab === "rules" && <RulesGuide onSwitchTab={onTabChange} />}
                    {activeTab === "offline" && <OfflineGuide onCreate={onCreate} />}
                    {activeTab === "online" && <OnlineGuide onSwitchTab={onTabChange} />}
                    {activeTab === "faq" && <FaqGuide />}

                    <Stack alignItems="center" spacing={0.6} sx={{ mt: 4, pt: 3, borderTop: "1px dashed #ddd6fe", textAlign: "center" }}>
                        <Typography sx={{ fontSize: 15, fontWeight: 900, color: "#102033" }}>
                            下次搓麻将，手机直接当筹码台
                        </Typography>
                        <Typography sx={{ fontSize: 13, color: "#66758a" }}>
                            记住网址，微信或手机浏览器打开就能用
                        </Typography>
                        <Typography sx={{ fontSize: 14, fontWeight: 900, color: ACCENT }}>
                            {siteInfo.siteUrl}
                        </Typography>
                        <Stack direction="row" spacing={1} sx={{ pt: 0.5 }}>
                            <Button size="small" variant="outlined" startIcon={<GitHubIcon />} component={Link} href={siteInfo.author.githubUrl} target="_blank" rel="noopener noreferrer">
                                关注作者
                            </Button>
                        </Stack>
                        <ContactEmail subject="麻将记分建议" label="提建议" fontSize={13} />
                        <Typography sx={{ pt: 1.5, fontSize: 12.5, fontWeight: 900, color: "#8491a3" }}>
                            更多聚会玩法
                        </Typography>
                        <Stack direction="row" flexWrap="wrap" justifyContent="center" gap={0.75}>
                            {MORE_GAMES.map((game) => (
                                <Button key={game.path} size="small" onClick={() => navigate(game.path)} sx={{ borderRadius: 99, bgcolor: "#f6f8fb", color: "#33445a", px: 1.5 }}>
                                    {game.label}
                                </Button>
                            ))}
                        </Stack>
                    </Stack>
                </Box>
            </Collapse>
        </Paper>
    );
}
