import { useState } from "react";
import {
    Box,
    Button,
    Chip,
    Collapse,
    Stack,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import TuneIcon from "@mui/icons-material/Tune";
import { createDefaultChineseEightBallForm, describeChineseEightBallRules, isDefaultChineseEightBallRules } from "../utils/chineseEightBallForm";

const END_MODES = [
    { value: "none", label: "无" },
    { value: "race_to_score", label: "抢分" },
];

const END_MODE_HINTS = {
    none: "适合约球练习、打到散场为止：比分一直累加，想停时在全屏记分台点「结束比赛」。",
    race_to_score: "适合约好“抢 N”的比赛：谁先拿到 N 分谁赢，到分自动结束，全屏中央显示最多要打几局。",
};

const ADVANCED_KEYS = ["name", "normalScore", "breakAndRunScore", "comeFromBehindScore", "raceTarget"];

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

export default function ChineseEightBallFormFields({ form, onChange, errors = {}, autoFocusName = false, collapsible = false }) {
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const advancedHasError = ADVANCED_KEYS.some(key => errors[key]);
    const showAdvanced = !collapsible || advancedOpen || advancedHasError;
    const rulesAreDefault = isDefaultChineseEightBallRules(form);
    const resetRules = () => {
        const defaults = createDefaultChineseEightBallForm();
        ["normalScore", "breakAndRunScore", "comeFromBehindScore", "endMode", "raceTarget"].forEach(key => onChange(key, defaults[key]));
    };

    const nameField = (
        <TextField
            autoFocus={autoFocusName && !collapsible}
            label="球局名称"
            value={form.name}
            onChange={(event) => onChange("name", event.target.value)}
            inputProps={{ maxLength: 50 }}
            error={Boolean(errors.name)}
            helperText={errors.name || (collapsible ? "已按日期时间自动生成，可以不改。" : undefined)}
            fullWidth
        />
    );
    const playerFields = (
        <Box>
            <Typography sx={{ mb: 0.9, color: "#204238", fontSize: 13, fontWeight: 900 }}>双方昵称</Typography>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.2}>
                <TextField
                    autoFocus={autoFocusName && collapsible}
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
    );
    const ruleFields = (
        <>
            <Box>
                <Typography sx={{ mb: 0.9, color: "#204238", fontSize: 13, fontWeight: 900 }}>每次得分</Typography>
                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 1.2 }}>
                    <TextField label="普胜" type="number" value={form.normalScore} onChange={(event) => onChange("normalScore", event.target.value)} inputProps={{ min: 1, step: 1 }} error={Boolean(errors.normalScore)} helperText={errors.normalScore} />
                    <TextField label="炸清" type="number" value={form.breakAndRunScore} onChange={(event) => onChange("breakAndRunScore", event.target.value)} inputProps={{ min: 1, step: 1 }} error={Boolean(errors.breakAndRunScore)} helperText={errors.breakAndRunScore} />
                    <TextField label="接清" type="number" value={form.comeFromBehindScore} onChange={(event) => onChange("comeFromBehindScore", event.target.value)} inputProps={{ min: 1, step: 1 }} error={Boolean(errors.comeFromBehindScore)} helperText={errors.comeFromBehindScore} />
                </Box>
                {collapsible && <Typography sx={{ mt: 0.7, color: "#71867c", fontSize: 12 }}>只数局数就都填 1（默认）。约好“炸清、接清多算分”时再改，例如炸清 2 分、接清 2 分。</Typography>}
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
                {collapsible && <Typography sx={{ mt: 0.7, color: "#71867c", fontSize: 12 }}>{END_MODE_HINTS[form.endMode]}</Typography>}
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
        </>
    );

    if (!collapsible) {
        return (
            <Stack spacing={2.1} sx={{ pt: 0.5 }}>
                {nameField}
                {playerFields}
                {ruleFields}
            </Stack>
        );
    }

    return (
        <Stack spacing={2.1} sx={{ pt: 0.5 }}>
            {playerFields}
            <Box data-guide="default-rules" sx={{ px: 1.5, py: 1.25, borderRadius: "8px", border: "1px solid #cfe1da", borderLeft: "4px solid #087463", bgcolor: "#f4faf7" }}>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
                    <Typography sx={{ color: "#102c25", fontWeight: 900 }}>{rulesAreDefault ? "默认规则" : "本局规则"}</Typography>
                    <Chip size="small" label={rulesAreDefault ? "朋友约球直接用" : "已修改"} color={rulesAreDefault ? "default" : "warning"} sx={{ height: 20, fontSize: 11 }} />
                </Stack>
                <Typography sx={{ color: "#33445a", fontSize: 13, lineHeight: 1.65 }}>{describeChineseEightBallRules(form)}</Typography>
                {rulesAreDefault && <Typography sx={{ mt: 0.6, color: "#71867c", fontSize: 12.5 }}>例：打了 5 局，甲方赢 3 局、乙方赢 2 局 → 比分 3 : 2。</Typography>}
            </Box>
            <Box>
                <Button fullWidth color="inherit" startIcon={<TuneIcon />} endIcon={showAdvanced ? <ExpandLessIcon /> : <ExpandMoreIcon />} onClick={() => setAdvancedOpen(open => !(open || advancedHasError))} sx={{ justifyContent: "space-between", px: 1.25, py: 0.9, borderRadius: "8px", bgcolor: "#f2f7f4", color: "#33445a", fontWeight: 800, "& .MuiButton-endIcon": { ml: "auto" } }}>
                    高级设置（名称、得分、抢分）
                </Button>
                <Collapse in={showAdvanced} unmountOnExit>
                    <Stack spacing={2.1} sx={{ pt: 2 }}>
                        {nameField}
                        {ruleFields}
                        {!rulesAreDefault && <Button size="small" startIcon={<RestartAltIcon />} onClick={resetRules} sx={{ alignSelf: "flex-start", color: "#087463" }}>恢复默认</Button>}
                    </Stack>
                </Collapse>
            </Box>
        </Stack>
    );
}
