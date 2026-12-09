import { Box, Stack, Typography } from "@mui/material";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LinkIcon from "@mui/icons-material/Link";
import PhoneIphoneOutlinedIcon from "@mui/icons-material/PhoneIphoneOutlined";
import ReplayIcon from "@mui/icons-material/Replay";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { MiniAvatar } from "../accounting/GuideVisuals";
import { BIG_TWO_DEFAULT_RULES, computeBigTwoPenalty } from "../../utils/bigTwoScoring";

const RED = "#e04f36";
const SUIT_COLOR = { "♥": "#d9363e", "♦": "#d9363e", "♠": "#1f2937", "♣": "#1f2937" };

const VisualFrame = ({ children, sx }) => (
    <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: "#fdf6f4", border: "1px dashed #efc9bf", ...sx }}>{children}</Box>
);

export function PlayingCard({ rank, suit, size = 26, highlight = false }) {
    return (
        <Box
            sx={{
                width: size,
                height: size * 1.38,
                borderRadius: "4px",
                bgcolor: "#fff",
                border: highlight ? `1.5px solid ${RED}` : "1px solid #d6dde7",
                boxShadow: "0 2px 5px rgba(15,23,42,0.10)",
                color: SUIT_COLOR[suit] || "#1f2937",
                display: "grid",
                placeItems: "center",
                lineHeight: 1,
                flexShrink: 0,
                fontWeight: 900,
                fontSize: size * 0.4,
                textAlign: "center",
            }}
        >
            <Box>
                {rank}
                <Box sx={{ fontSize: size * 0.36 }}>{suit}</Box>
            </Box>
        </Box>
    );
}

const CardBack = ({ size = 18 }) => (
    <Box
        sx={{
            width: size,
            height: size * 1.38,
            borderRadius: "3px",
            border: "1px solid #fff",
            background: `repeating-linear-gradient(45deg, ${RED} 0 3px, #f07a63 3px 6px)`,
            boxShadow: "0 1px 3px rgba(15,23,42,0.18)",
            flexShrink: 0,
        }}
    />
);

/** 一名玩家：头像 + 剩余手牌（叠放牌背）+ 张数 */
function HandRow({ name, cards, twos = 0, penalty }) {
    const shown = Math.min(cards, 8);
    return (
        <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
            <MiniAvatar name={name} size={24} />
            <Box sx={{ display: "flex", flex: 1, minWidth: 0, alignItems: "center", "& > *:not(:first-of-type)": { ml: "-9px" } }}>
                {cards === 0 ? (
                    <Typography sx={{ fontSize: 12, fontWeight: 900, color: "#197444" }}>出完了！</Typography>
                ) : (
                    <>
                        {Array.from({ length: shown - twos }).map((_, i) => <CardBack key={i} />)}
                        {Array.from({ length: twos }).map((_, i) => <PlayingCard key={`two-${i}`} rank="2" suit="♠" size={18} highlight />)}
                    </>
                )}
            </Box>
            <Typography sx={{ fontSize: 12, color: "#66758a", whiteSpace: "nowrap" }}>剩 {cards} 张</Typography>
            {penalty !== undefined && (
                <Typography sx={{ width: 44, textAlign: "right", fontSize: 13, fontWeight: 900, color: penalty === 0 ? "#197444" : RED }}>
                    {penalty === 0 ? "0" : `+${penalty}`}
                </Typography>
            )}
        </Stack>
    );
}

const EXAMPLE_ROUND = [
    { name: "小明", cards: 0, twos: 0 },
    { name: "小红", cards: 3, twos: 0 },
    { name: "阿强", cards: 9, twos: 0 },
    { name: "阿杰", cards: 5, twos: 1 },
];

/* ---------- 一图看懂：线下打牌，手机只记剩牌 ---------- */
export function OverviewVisual() {
    return (
        <VisualFrame>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 1.25fr) auto minmax(0, 1fr)" }, gap: 1.5, alignItems: "center" }}>
                <Box>
                    <Typography sx={{ fontSize: 11.5, fontWeight: 900, color: "#8491a3", mb: 0.75 }}>桌上：用真的纸牌打完一把</Typography>
                    <Stack spacing={0.75}>
                        {EXAMPLE_ROUND.map(p => <HandRow key={p.name} {...p} />)}
                    </Stack>
                </Box>
                <Stack alignItems="center" sx={{ color: "#c0a199", transform: { xs: "rotate(90deg)", sm: "none" } }}>
                    <ArrowForwardIcon />
                </Stack>
                <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#fff", border: "1px solid #f1d6ce" }}>
                    <Stack direction="row" spacing={0.6} alignItems="center" sx={{ mb: 0.75 }}>
                        <PhoneIphoneOutlinedIcon sx={{ fontSize: 16, color: RED }} />
                        <Typography sx={{ fontSize: 11.5, fontWeight: 900, color: "#8491a3" }}>手机：自动算罚分、排名</Typography>
                    </Stack>
                    {EXAMPLE_ROUND
                        .map(p => ({ ...p, penalty: computeBigTwoPenalty({ remainingCards: p.cards, caughtTwos: p.twos }).penalty }))
                        .sort((a, b) => a.penalty - b.penalty)
                        .map(({ penalty, ...p }, index) => {
                        return (
                            <Stack key={p.name} direction="row" alignItems="center" spacing={0.75} sx={{ py: 0.35 }}>
                                <Typography sx={{ width: 18, fontSize: 11, fontWeight: 900, color: "#a3afbf" }}>#{index + 1}</Typography>
                                <MiniAvatar name={p.name} size={20} />
                                <Typography sx={{ flex: 1, fontSize: 12.5, fontWeight: 800, color: "#33445a" }}>{p.name}</Typography>
                                <Typography sx={{ fontSize: 13, fontWeight: 900, color: penalty === 0 ? "#197444" : "#102033" }}>{penalty}</Typography>
                            </Stack>
                        );
                    })}
                </Box>
            </Box>
        </VisualFrame>
    );
}

/* ---------- 三步上手 ---------- */
export function StepCreateVisual() {
    return (
        <VisualFrame>
            <Stack direction="row" flexWrap="wrap" gap={0.75}>
                {EXAMPLE_ROUND.map(p => (
                    <Stack key={p.name} direction="row" alignItems="center" spacing={0.5} sx={{ pl: 0.4, pr: 1, py: 0.35, borderRadius: 99, bgcolor: "#fff", border: "1px solid #ecdcd7" }}>
                        <MiniAvatar name={p.name} size={20} />
                        <Typography sx={{ fontSize: 12.5, fontWeight: 800, color: "#33445a" }}>{p.name}</Typography>
                    </Stack>
                ))}
            </Stack>
            <Typography sx={{ mt: 1, fontSize: 11.5, color: "#8491a3" }}>2–4 人都行，规则用默认即可</Typography>
        </VisualFrame>
    );
}

export function StepRecordVisual() {
    return (
        <VisualFrame>
            <Stack spacing={0.6}>
                {EXAMPLE_ROUND.slice(1).map(p => (
                    <Stack key={p.name} direction="row" alignItems="center" spacing={0.75}>
                        <MiniAvatar name={p.name} size={20} />
                        <Typography sx={{ width: 34, fontSize: 12.5, fontWeight: 800, color: "#33445a" }}>{p.name}</Typography>
                        <Box sx={{ px: 0.9, py: 0.2, borderRadius: 1, bgcolor: "#fff", border: "1px solid #ecdcd7", fontSize: 12, fontWeight: 900 }}>剩 {p.cards}</Box>
                        {p.twos > 0 && <Box sx={{ px: 0.9, py: 0.2, borderRadius: 1, bgcolor: "#fff0ec", color: RED, fontSize: 12, fontWeight: 900 }}>2 ×{p.twos}</Box>}
                    </Stack>
                ))}
            </Stack>
            <Typography sx={{ mt: 1, fontSize: 11.5, color: "#8491a3" }}>出完牌的人填 0</Typography>
        </VisualFrame>
    );
}

export function StepSettleVisual() {
    const podium = [
        { name: "小红", place: 2, height: 30 },
        { name: "小明", place: 1, height: 42 },
        { name: "阿杰", place: 3, height: 22 },
    ];
    return (
        <VisualFrame>
            <Stack direction="row" alignItems="flex-end" justifyContent="center" spacing={1}>
                {podium.map(p => (
                    <Stack key={p.name} alignItems="center" spacing={0.4}>
                        {p.place === 1 && <WorkspacePremiumOutlinedIcon sx={{ fontSize: 18, color: "#c99400" }} />}
                        <MiniAvatar name={p.name} size={24} />
                        <Box sx={{ width: 44, height: p.height, borderRadius: "4px 4px 0 0", bgcolor: p.place === 1 ? "#ffe8a3" : "#f1e2dd", display: "grid", placeItems: "center", fontWeight: 900, fontSize: 13, color: "#7a5a00" }}>
                            {p.place}
                        </Box>
                    </Stack>
                ))}
            </Stack>
            <Typography sx={{ mt: 1, fontSize: 11.5, color: "#8491a3", textAlign: "center" }}>罚分最少的是第一</Typography>
        </VisualFrame>
    );
}

/* ---------- 罚分怎么算：一条算式链 ---------- */
const Token = ({ children, color = "#102033", bg = "#fff" }) => (
    <Box sx={{ px: 1, py: 0.45, borderRadius: 1.5, bgcolor: bg, border: "1px solid #ecdcd7", color, fontSize: 13, fontWeight: 900, whiteSpace: "nowrap" }}>{children}</Box>
);

export function PenaltyExampleVisual({ cards = 9, twos = 1, rules = BIG_TWO_DEFAULT_RULES, scoreMode = "rules" }) {
    const result = computeBigTwoPenalty({ remainingCards: cards, caughtTwos: twos }, scoreMode, rules);
    const twoRule = rules?.twoRule || "double";
    return (
        <VisualFrame>
            <Stack direction="row" flexWrap="wrap" alignItems="center" gap={0.75}>
                <Token>剩 {cards} 张</Token>
                {scoreMode === "rules" && twoRule === "add_cards" && twos > 0 && <Token color={RED} bg="#fff0ec">+ 2 补 {result.base - cards} 张</Token>}
                {scoreMode === "rules" && result.threshold && <Token color="#8a6500" bg="#fff8dc">≥{result.threshold} 张 ×{result.thresholdMultiplier}</Token>}
                {scoreMode === "rules" && twos > 0 && twoRule !== "add_cards" && <Token color={RED} bg="#fff0ec">剩 {twos} 张 2 ×{result.twoMultiplier}</Token>}
                <Typography sx={{ fontWeight: 900, color: "#8491a3" }}>=</Typography>
                <Token color="#fff" bg={RED}>{result.penalty} 分</Token>
            </Stack>
        </VisualFrame>
    );
}

/* ---------- 你可能不知道的功能 ---------- */
export function EditRoundVisual() {
    return (
        <VisualFrame>
            <Stack direction="row" alignItems="center" spacing={1}>
                <Typography sx={{ fontSize: 12.5, fontWeight: 900 }}>#3</Typography>
                <Box sx={{ flex: 1, display: "flex", gap: 0.75 }}>
                    {[0, 6, 2, 11].map((v, i) => <Box key={i} sx={{ flex: 1, textAlign: "center", py: 0.3, borderRadius: 1, bgcolor: "#fff", fontSize: 12.5, fontWeight: 900 }}>{v}</Box>)}
                </Box>
                <EditOutlinedIcon sx={{ fontSize: 18, color: "#177dff" }} />
                <ReplayIcon sx={{ fontSize: 18, color: "#66758a" }} />
            </Stack>
        </VisualFrame>
    );
}

export function HighlightsVisual() {
    const items = [
        ["本局 MVP", "#197444", "#e9f8ef"],
        ["单把最重", RED, "#fff0ec"],
        ["收 2 最多", "#0f67c7", "#eaf3ff"],
        ["被抓 2 最多", "#8a6500", "#fff8dc"],
    ];
    return (
        <VisualFrame>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 0.6 }}>
                {items.map(([label, color, bg]) => (
                    <Box key={label} sx={{ px: 0.9, py: 0.5, borderRadius: 1, bgcolor: bg, color, fontSize: 12, fontWeight: 900 }}>{label}</Box>
                ))}
            </Box>
        </VisualFrame>
    );
}

export function ShareLinkVisual() {
    return (
        <VisualFrame>
            <Stack direction="row" alignItems="center" spacing={1} sx={{ px: 1, py: 0.6, borderRadius: 2, bgcolor: "#fff", border: "1px solid #ecdcd7" }}>
                <MiniAvatar name="小明" size={24} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: 12.5, fontWeight: 900 }} noWrap>小明的战绩 · 牌桌魔术师</Typography>
                    <Typography sx={{ fontSize: 11, color: "#8491a3" }} noWrap>免登录查看 · 30 天有效</Typography>
                </Box>
                <LinkIcon sx={{ fontSize: 18, color: RED }} />
            </Stack>
        </VisualFrame>
    );
}

export function ManualModeVisual() {
    return <PenaltyExampleVisual cards={9} twos={1} scoreMode="manual" />;
}
