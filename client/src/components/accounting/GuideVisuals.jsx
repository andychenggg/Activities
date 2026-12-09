import { Box, Stack, Typography } from "@mui/material";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import AddIcon from "@mui/icons-material/Add";
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import LinkIcon from "@mui/icons-material/Link";
import BookmarkBorderIcon from "@mui/icons-material/BookmarkBorder";

import { SAMPLE_ACTIVITY } from "../../utils/accountingSampleData";

const PERSON_COLORS = {
    小明: "#177dff",
    小红: "#ff6b4a",
    阿强: "#0d9488",
    阿杰: "#8b5cf6",
};

const colorOf = (name) => PERSON_COLORS[name] || "#64748b";

export function MiniAvatar({ name, size = 30, badge }) {
    return (
        <Box sx={{ position: "relative", flexShrink: 0 }}>
            <Box
                sx={{
                    width: size,
                    height: size,
                    borderRadius: "50%",
                    bgcolor: colorOf(name),
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    fontSize: size * 0.42,
                    fontWeight: 900,
                    boxShadow: "0 4px 10px rgba(15,23,42,0.12)",
                }}
            >
                {Array.from(name).at(-1)}
            </Box>
            {badge && (
                <Box
                    sx={{
                        position: "absolute",
                        right: -8,
                        bottom: -6,
                        px: 0.5,
                        borderRadius: 1,
                        bgcolor: "#fff",
                        border: "1px solid #dfe7f0",
                        fontSize: 10,
                        fontWeight: 900,
                        color: "#40516a",
                        lineHeight: 1.4,
                    }}
                >
                    {badge}
                </Box>
            )}
        </Box>
    );
}

function PersonChip({ name, suffix }) {
    return (
        <Stack direction="row" alignItems="center" spacing={0.6} sx={{ pl: 0.4, pr: 1, py: 0.4, borderRadius: 99, bgcolor: "#fff", border: "1px solid #e3eaf3" }}>
            <MiniAvatar name={name} size={22} />
            <Typography sx={{ fontSize: 12.5, fontWeight: 800, color: "#33445a", whiteSpace: "nowrap" }}>
                {name}{suffix && <Box component="span" sx={{ color: "#8b5cf6", ml: 0.4 }}>{suffix}</Box>}
            </Typography>
        </Stack>
    );
}

export function TransferPill({ from, to, amount }) {
    return (
        <Stack
            direction="row"
            alignItems="center"
            spacing={0.75}
            sx={{ px: 1, py: 0.6, borderRadius: 2, bgcolor: "#fff", border: "1px solid #dfe7f0", boxShadow: "0 6px 14px rgba(15,61,138,0.06)" }}
        >
            <MiniAvatar name={from} size={24} />
            <ArrowForwardIcon sx={{ fontSize: 16, color: "#94a3b8" }} />
            <MiniAvatar name={to} size={24} />
            <Typography sx={{ fontSize: 13, fontWeight: 900, color: "#0f9f6e", ml: 0.5, whiteSpace: "nowrap" }}>¥{amount}</Typography>
        </Stack>
    );
}

function ExpenseLine({ payer, amount, note }) {
    return (
        <Stack direction="row" alignItems="center" spacing={1} sx={{ px: 1, py: 0.6, borderRadius: 1.5, bgcolor: "#fff", border: "1px solid #e3eaf3" }}>
            <MiniAvatar name={payer} size={22} />
            <Typography sx={{ fontSize: 12.5, color: "#33445a", fontWeight: 700, flex: 1, minWidth: 0 }} noWrap>
                {payer} 付了 {note}
            </Typography>
            <Typography sx={{ fontSize: 12.5, fontWeight: 900, color: "#102033" }}>¥{amount}</Typography>
        </Stack>
    );
}

const VisualFrame = ({ children, sx }) => (
    <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: "#f4f8fc", border: "1px dashed #cfdced", ...sx }}>{children}</Box>
);

/* ---------------- 一图看懂：谁垫了钱 → 自动算出谁转给谁 ---------------- */
export function OverviewVisual() {
    const paid = SAMPLE_ACTIVITY.persons.map((p) => ({
        name: p.name,
        amount: SAMPLE_ACTIVITY.expenses.filter((e) => e.payer === p.name).reduce((s, e) => s + e.amount, 0),
    }));
    const max = Math.max(...paid.map((p) => p.amount));

    return (
        <Box
            sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", sm: "1fr auto 1fr" },
                gap: { xs: 1.5, sm: 2 },
                alignItems: "center",
            }}
        >
            <VisualFrame>
                <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#66758a", mb: 1 }}>出去玩时，大家各自垫钱</Typography>
                <Stack spacing={0.9}>
                    {paid.map((p) => (
                        <Stack key={p.name} direction="row" alignItems="center" spacing={1}>
                            <MiniAvatar name={p.name} size={24} />
                            <Box sx={{ flex: 1, height: 12, borderRadius: 99, bgcolor: "#e6edf5", overflow: "hidden" }}>
                                <Box sx={{ width: `${(p.amount / max) * 100}%`, height: "100%", bgcolor: colorOf(p.name), borderRadius: 99 }} />
                            </Box>
                            <Typography sx={{ width: 44, textAlign: "right", fontSize: 12.5, fontWeight: 900, color: "#33445a" }}>¥{p.amount}</Typography>
                        </Stack>
                    ))}
                </Stack>
            </VisualFrame>

            <Stack alignItems="center" spacing={0.25} sx={{ color: "#177dff" }}>
                <ArrowForwardIcon sx={{ transform: { xs: "rotate(90deg)", sm: "none" } }} />
                <Typography sx={{ fontSize: 11.5, fontWeight: 900 }}>自动算账</Typography>
            </Stack>

            <VisualFrame sx={{ bgcolor: "#effaf5", borderColor: "#bfe6d4" }}>
                <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#0b7a55", mb: 1 }}>只需转 2 次，人人两清</Typography>
                <Stack spacing={0.9} alignItems="flex-start">
                    {SAMPLE_ACTIVITY.transfers.map((t) => <TransferPill key={t.from} {...t} />)}
                </Stack>
            </VisualFrame>
        </Box>
    );
}

/* ---------------- 三步上手 ---------------- */
export function StepAddPeopleVisual() {
    return (
        <VisualFrame>
            <Stack direction="row" flexWrap="wrap" gap={0.75}>
                {SAMPLE_ACTIVITY.persons.map((p) => <PersonChip key={p.name} name={p.name} />)}
                <Stack direction="row" alignItems="center" sx={{ px: 1, borderRadius: 99, border: "1px dashed #9fb4cc", color: "#66758a" }}>
                    <AddIcon sx={{ fontSize: 16 }} />
                </Stack>
            </Stack>
        </VisualFrame>
    );
}

export function StepExpenseVisual() {
    return (
        <VisualFrame>
            <Stack spacing={0.6}>
                {SAMPLE_ACTIVITY.expenses.slice(0, 2).map((e) => <ExpenseLine key={e.note} {...e} />)}
                <Typography sx={{ fontSize: 11.5, color: "#8491a3", textAlign: "center" }}>…谁付了钱就记一笔</Typography>
            </Stack>
        </VisualFrame>
    );
}

export function StepSettleVisual() {
    return (
        <VisualFrame sx={{ bgcolor: "#effaf5", borderColor: "#bfe6d4" }}>
            <Stack spacing={0.6} alignItems="flex-start">
                {SAMPLE_ACTIVITY.transfers.map((t) => <TransferPill key={t.from} {...t} />)}
            </Stack>
        </VisualFrame>
    );
}

/* ---------------- 功能小图 ---------------- */
// 按份数分摊：一条总额被按份切开
export function WeightShareVisual({ compact = false }) {
    const total = SAMPLE_ACTIVITY.expenses.reduce((s, e) => s + e.amount, 0);
    const totalWeight = SAMPLE_ACTIVITY.persons.reduce((s, p) => s + p.weight, 0);
    return (
        <VisualFrame>
            {!compact && (
                <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#66758a", mb: 0.75 }}>总花费 ¥{total}，共 {totalWeight} 份</Typography>
            )}
            <Stack direction="row" sx={{ height: 34, borderRadius: 1.5, overflow: "hidden", border: "1px solid #dfe7f0" }}>
                {SAMPLE_ACTIVITY.persons.map((p) => (
                    <Box
                        key={p.name}
                        sx={{
                            flex: p.weight,
                            bgcolor: colorOf(p.name),
                            color: "#fff",
                            display: "grid",
                            placeItems: "center",
                            borderRight: "2px solid #fff",
                            "&:last-of-type": { borderRight: 0 },
                        }}
                    >
                        <Typography sx={{ fontSize: 11.5, fontWeight: 900, lineHeight: 1.1, textAlign: "center" }}>
                            {p.name}<br />¥{(total * p.weight) / totalWeight}
                        </Typography>
                    </Box>
                ))}
            </Stack>
            <Stack direction="row" spacing={0.5} sx={{ mt: 0.75 }}>
                {SAMPLE_ACTIVITY.persons.map((p) => (
                    <Typography key={p.name} sx={{ flex: p.weight, textAlign: "center", fontSize: 11, fontWeight: 800, color: p.weight !== 1 ? "#8b5cf6" : "#8491a3" }}>
                        {p.weight} 份
                    </Typography>
                ))}
            </Stack>
        </VisualFrame>
    );
}

export function TemplateVisual() {
    return (
        <VisualFrame>
            <Stack direction="row" alignItems="center" spacing={1}>
                <Stack direction="row" alignItems="center" spacing={0.5} sx={{ px: 1, py: 0.6, borderRadius: 1.5, bgcolor: "#fff", border: "1px solid #e3eaf3", flexShrink: 0 }}>
                    <BookmarkBorderIcon sx={{ fontSize: 16, color: "#177dff" }} />
                    <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#33445a", whiteSpace: "nowrap" }}>自驾小队 · 4人</Typography>
                </Stack>
                <ArrowForwardIcon sx={{ fontSize: 16, color: "#94a3b8" }} />
                <Stack direction="row" spacing={-0.75}>
                    {SAMPLE_ACTIVITY.persons.map((p) => <MiniAvatar key={p.name} name={p.name} size={26} />)}
                </Stack>
            </Stack>
        </VisualFrame>
    );
}

export function BatchVisual() {
    return (
        <VisualFrame>
            <Stack spacing={0.5}>
                {SAMPLE_ACTIVITY.expenses.slice(0, 3).map((e) => <ExpenseLine key={e.note} {...e} />)}
            </Stack>
            <Box sx={{ mt: 0.75, py: 0.5, borderRadius: 1.5, bgcolor: "#177dff", color: "#fff", textAlign: "center", fontSize: 12, fontWeight: 900 }}>
                一次提交 3 笔
            </Box>
        </VisualFrame>
    );
}

const GRAPH_NODES = [
    { name: "小明", x: 22, y: 20 },
    { name: "小红", x: 98, y: 20 },
    { name: "阿强", x: 22, y: 80 },
    { name: "阿杰", x: 98, y: 80 },
];
const GRAPH_POS = Object.fromEntries(GRAPH_NODES.map((n) => [n.name, n]));
const MESSY_EDGES = [["阿强", "小明"], ["阿强", "小红"], ["阿杰", "小明"], ["阿杰", "小红"], ["小明", "小红"], ["阿杰", "阿强"]];
const CLEAN_EDGES = SAMPLE_ACTIVITY.transfers.map((t) => [t.from, t.to]);

function TransferGraph({ edges, color, label, ok }) {
    return (
        <Box sx={{ flex: 1, textAlign: "center" }}>
            <Box component="svg" viewBox="0 0 120 100" sx={{ width: "100%", maxWidth: 140, display: "block", mx: "auto" }}>
                <defs>
                    <marker id={`arrow-${ok ? "ok" : "bad"}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                        <path d="M0,0 L10,5 L0,10 z" fill={color} />
                    </marker>
                </defs>
                {edges.map(([a, b]) => {
                    const p1 = GRAPH_POS[a];
                    const p2 = GRAPH_POS[b];
                    const dx = p2.x - p1.x;
                    const dy = p2.y - p1.y;
                    const len = Math.hypot(dx, dy);
                    const r = 13;
                    return (
                        <line
                            key={`${a}-${b}`}
                            x1={p1.x + (dx / len) * r}
                            y1={p1.y + (dy / len) * r}
                            x2={p2.x - (dx / len) * (r + 2)}
                            y2={p2.y - (dy / len) * (r + 2)}
                            stroke={color}
                            strokeWidth="2"
                            markerEnd={`url(#arrow-${ok ? "ok" : "bad"})`}
                        />
                    );
                })}
                {GRAPH_NODES.map((n) => (
                    <g key={n.name}>
                        <circle cx={n.x} cy={n.y} r="12" fill={colorOf(n.name)} />
                        <text x={n.x} y={n.y + 4} textAnchor="middle" fontSize="11" fontWeight="900" fill="#fff">{Array.from(n.name).at(-1)}</text>
                    </g>
                ))}
            </Box>
            <Typography sx={{ fontSize: 12, fontWeight: 900, color: ok ? "#0b7a55" : "#c5535d" }}>{label}</Typography>
        </Box>
    );
}

// 最少转账：互相转 vs 合并后只转 2 次
export function MinTransferVisual() {
    return (
        <VisualFrame>
            <Stack direction="row" alignItems="center" spacing={1}>
                <TransferGraph edges={MESSY_EDGES} color="#f19aa1" label="各算各的：转 6 次" />
                <ArrowForwardIcon sx={{ color: "#94a3b8" }} />
                <TransferGraph edges={CLEAN_EDGES} color="#0f9f6e" label="最佳方案：转 2 次" ok />
            </Stack>
        </VisualFrame>
    );
}

function ShareTile({ icon, title, sub }) {
    return (
        <Stack alignItems="center" spacing={0.4} sx={{ flex: 1, py: 1, borderRadius: 1.5, bgcolor: "#fff", border: "1px solid #e3eaf3" }}>
            {icon}
            <Typography sx={{ fontSize: 12, fontWeight: 900, color: "#33445a" }}>{title}</Typography>
            <Typography sx={{ fontSize: 10.5, color: "#8491a3" }}>{sub}</Typography>
        </Stack>
    );
}

export function ShareVisual() {
    return (
        <VisualFrame>
            <Stack direction="row" spacing={1}>
                <ShareTile icon={<ImageOutlinedIcon sx={{ color: "#177dff" }} />} title="结算图片" sub="直接发到群里" />
                <ShareTile icon={<LinkIcon sx={{ color: "#0d9488" }} />} title="免登录链接" sub="点开就能看明细" />
            </Stack>
        </VisualFrame>
    );
}
