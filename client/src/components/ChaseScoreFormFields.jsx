import {
    Box,
    FormControlLabel,
    Stack,
    Switch,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material";

const PLAYER_LABELS = ["甲方", "乙方", "丙方"];

const choiceGroupSx = {
    p: "3px",
    gap: "3px",
    border: "1px solid #d6dce8",
    borderRadius: "9px",
    bgcolor: "#f5f7fb",
    "& .MuiToggleButton-root": {
        minHeight: 38,
        border: "0 !important",
        borderRadius: "6px !important",
        color: "#56657a",
        fontWeight: 800,
        textTransform: "none",
    },
    "& .MuiToggleButton-root.Mui-selected": {
        color: "#fff !important",
        bgcolor: "#3155a6 !important",
        boxShadow: "0 2px 7px rgba(49,85,166,.32)",
    },
    "& .MuiToggleButton-root.Mui-selected:hover": { bgcolor: "#3155a6 !important" },
};

const SCORE_FIELDS = [
    ["normalWinScore", "普胜"],
    ["smallGoldScore", "小金"],
    ["bigGoldScore", "大金"],
    ["goldenNineScore", "黄金九"],
    ["foulScore", "犯规"],
];

export default function ChaseScoreFormFields({ form, onChange, playerCountLocked = false, autoFocusName = false }) {
    const playerCount = Number(form.playerCount);
    const updatePlayer = (index, key, value) => {
        const players = form.players.map((player, playerIndex) => playerIndex === index ? { ...player, [key]: value } : player);
        onChange("players", players);
    };

    return (
        <Stack spacing={2.15} sx={{ pt: 0.5 }}>
            <TextField
                autoFocus={autoFocusName}
                fullWidth
                label="球局名称"
                value={form.name}
                onChange={(event) => onChange("name", event.target.value)}
                inputProps={{ maxLength: 50 }}
            />
            <Box>
                <Typography sx={{ mb: 0.85, color: "#1f2b43", fontSize: 13, fontWeight: 900 }}>玩家人数</Typography>
                <ToggleButtonGroup
                    exclusive
                    fullWidth
                    size="small"
                    value={playerCount}
                    disabled={playerCountLocked}
                    onChange={(_, value) => value && onChange("playerCount", value)}
                    sx={choiceGroupSx}
                >
                    <ToggleButton value={2}>2 人</ToggleButton>
                    <ToggleButton value={3}>3 人</ToggleButton>
                </ToggleButtonGroup>
                {playerCountLocked && <Typography sx={{ mt: 0.6, color: "#748197", fontSize: 12 }}>已有账本记录，玩家人数不可修改。</Typography>}
            </Box>
            <Box>
                <Typography sx={{ mb: 0.85, color: "#1f2b43", fontSize: 13, fontWeight: 900 }}>玩家与初始分</Typography>
                <Stack spacing={1.1}>
                    {form.players.slice(0, playerCount).map((player, index) => (
                        <Stack key={index} direction={{ xs: "column", sm: "row" }} spacing={1.1}>
                            <TextField
                                fullWidth
                                label={`${PLAYER_LABELS[index]}昵称`}
                                value={player.name}
                                onChange={(event) => updatePlayer(index, "name", event.target.value)}
                                inputProps={{ maxLength: 20 }}
                            />
                            <TextField
                                label="初始分"
                                type="number"
                                value={player.initialScore}
                                onChange={(event) => updatePlayer(index, "initialScore", event.target.value)}
                                inputProps={{ step: 1 }}
                                sx={{ width: { xs: "100%", sm: 160 } }}
                            />
                        </Stack>
                    ))}
                </Stack>
            </Box>
            <Box>
                <Typography sx={{ mb: 0.85, color: "#1f2b43", fontSize: 13, fontWeight: 900 }}>算分方式</Typography>
                <ToggleButtonGroup exclusive fullWidth size="small" value={form.scoreMode} onChange={(_, value) => value && onChange("scoreMode", value)} sx={choiceGroupSx}>
                    <ToggleButton value="individual">个人增减</ToggleButton>
                    <ToggleButton value="zero_sum">增减互补</ToggleButton>
                </ToggleButtonGroup>
                <Typography sx={{ mt: 0.65, color: "#748197", fontSize: 12 }}>
                    {form.scoreMode === "zero_sum" ? "互补模式会按每位已选对手分别结算，所有变化守恒。" : "个人增减只改变点击玩家的分数，不影响其他人。"}
                </Typography>
            </Box>
            <Box>
                <Typography sx={{ mb: 0.85, color: "#1f2b43", fontSize: 13, fontWeight: 900 }}>五类底分</Typography>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" }, gap: 1.1 }}>
                    {SCORE_FIELDS.map(([key, label]) => <TextField key={key} label={label} type="number" value={form[key]} onChange={(event) => onChange(key, event.target.value)} inputProps={{ min: 1, step: 1 }} />)}
                </Box>
                <Typography sx={{ mt: 0.65, color: "#748197", fontSize: 12 }}>保存事件时会固化当时底分，之后调整不会重算历史。</Typography>
            </Box>
            <Box sx={{ px: 1.35, py: 0.9, border: "1px solid #dbe3f1", borderRadius: "10px", bgcolor: "#f8faff" }}>
                <FormControlLabel
                    control={<Switch checked={Boolean(form.multiplierEnabled)} onChange={(event) => onChange("multiplierEnabled", event.target.checked)} />}
                    label={<Typography sx={{ color: "#1f2b43", fontWeight: 900 }}>开启额外翻倍</Typography>}
                    sx={{ m: 0 }}
                />
                <Typography sx={{ mt: 0.15, color: "#748197", fontSize: 12 }}>用于点石成金、反踢等本轮特殊情况；记分时填写正整数倍数，默认 1 倍。</Typography>
            </Box>
        </Stack>
    );
}
