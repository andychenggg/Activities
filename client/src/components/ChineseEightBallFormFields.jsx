import {
    Box,
    MenuItem,
    Stack,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material";

const END_MODES = [
    { value: "none", label: "无" },
    { value: "race_to_score", label: "抢分" },
];

const choiceGroupSx = {
    p: "3px",
    gap: "3px",
    border: "1px solid #cfe1da",
    borderRadius: "9px",
    bgcolor: "#f2f7f4",
    "& .MuiToggleButton-root": {
        minHeight: 38,
        border: "0 !important",
        borderRadius: "6px !important",
        color: "#526a60",
        fontWeight: 800,
        textTransform: "none",
    },
    "& .MuiToggleButton-root.Mui-selected": {
        color: "#fff !important",
        bgcolor: "#087463 !important",
        boxShadow: "0 2px 7px rgba(8,116,99,.35)",
    },
    "& .MuiToggleButton-root.Mui-selected:hover": { bgcolor: "#087463 !important" },
};

export default function ChineseEightBallFormFields({ form, onChange, errors = {}, autoFocusName = false }) {
    return (
        <Stack spacing={2.1} sx={{ pt: 0.5 }}>
            <TextField
                autoFocus={autoFocusName}
                label="球局名称"
                value={form.name}
                onChange={(event) => onChange("name", event.target.value)}
                inputProps={{ maxLength: 50 }}
                error={Boolean(errors.name)}
                helperText={errors.name}
                fullWidth
            />
            <Box>
                <Typography sx={{ mb: 0.9, color: "#204238", fontSize: 13, fontWeight: 900 }}>双方昵称</Typography>
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1.2}>
                    <TextField
                        fullWidth
                        label="甲方"
                        value={form.playerOneName}
                        onChange={(event) => onChange("playerOneName", event.target.value)}
                        inputProps={{ maxLength: 20 }}
                        error={Boolean(errors.playerOneName)}
                        helperText={errors.playerOneName}
                    />
                    <TextField
                        fullWidth
                        label="乙方"
                        value={form.playerTwoName}
                        onChange={(event) => onChange("playerTwoName", event.target.value)}
                        inputProps={{ maxLength: 20 }}
                        error={Boolean(errors.playerTwoName)}
                        helperText={errors.playerTwoName}
                    />
                </Stack>
            </Box>
            <Box>
                <Typography sx={{ mb: 0.9, color: "#204238", fontSize: 13, fontWeight: 900 }}>每次得分</Typography>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" }, gap: 1.2 }}>
                    <TextField label="普胜" type="number" value={form.normalScore} onChange={(event) => onChange("normalScore", event.target.value)} inputProps={{ min: 1, step: 1 }} error={Boolean(errors.normalScore)} helperText={errors.normalScore} />
                    <TextField label="炸清" type="number" value={form.breakAndRunScore} onChange={(event) => onChange("breakAndRunScore", event.target.value)} inputProps={{ min: 1, step: 1 }} error={Boolean(errors.breakAndRunScore)} helperText={errors.breakAndRunScore} />
                    <TextField label="接清" type="number" value={form.comeFromBehindScore} onChange={(event) => onChange("comeFromBehindScore", event.target.value)} inputProps={{ min: 1, step: 1 }} error={Boolean(errors.comeFromBehindScore)} helperText={errors.comeFromBehindScore} />
                </Box>
                <Typography sx={{ mt: 0.7, color: "#71867c", fontSize: 12 }}>每条得分记录会保存当时的实际分值，之后调整设置不会重算历史。</Typography>
            </Box>
            <Box>
                <Typography sx={{ mb: 0.9, color: "#204238", fontSize: 13, fontWeight: 900 }}>结束判定</Typography>
                <ToggleButtonGroup
                    exclusive
                    fullWidth
                    size="small"
                    value={form.endMode}
                    onChange={(_, value) => value && onChange("endMode", value)}
                    sx={choiceGroupSx}
                >
                    {END_MODES.map((mode) => <ToggleButton key={mode.value} value={mode.value}>{mode.label}</ToggleButton>)}
                </ToggleButtonGroup>
                {form.endMode === "race_to_score" && (
                    <TextField
                        sx={{ mt: 1.2 }}
                        fullWidth
                        label="抢分目标"
                        type="number"
                        value={form.raceTarget}
                        onChange={(event) => onChange("raceTarget", event.target.value)}
                        inputProps={{ min: 1, step: 1 }}
                        error={Boolean(errors.raceTarget)}
                        helperText={errors.raceTarget || "任一方累计积分达到该数值后，球局自动结束。"}
                    />
                )}
            </Box>
        </Stack>
    );
}
