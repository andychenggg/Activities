import { useState } from "react";
import {
    Box,
    Button,
    Chip,
    Collapse,
    FormControlLabel,
    Stack,
    Switch,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import TuneIcon from "@mui/icons-material/Tune";
import { CHASE_SCORE_RULE_KEYS, createDefaultChaseScoreForm, describeChaseScoreRules, isDefaultChaseScoreRules } from "../utils/chaseScoreForm";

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

const SCORE_MODE_HINTS = {
    individual: "默认。各记各的：点谁就只改谁的分。两人对打只看分差，三人局也不用算谁欠谁。",
    zero_sum: "输赢对冲：谁得分就由所选对手各出一份，所有人总分之和不变，散场直接按分数结账。",
};

export default function ChaseScoreFormFields({ form, onChange, playerCountLocked = false, autoFocusName = false, collapsible = false }) {
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const playerCount = Number(form.playerCount);
    const rulesAreDefault = isDefaultChaseScoreRules(form);
    const updatePlayer = (index, key, value) => {
        const players = form.players.map((player, playerIndex) => playerIndex === index ? { ...player, [key]: value } : player);
        onChange("players", players);
    };
    const resetRules = () => {
        const defaults = createDefaultChaseScoreForm();
        CHASE_SCORE_RULE_KEYS.forEach(key => onChange(key, defaults[key]));
        onChange("players", form.players.map(player => ({ ...player, initialScore: 0 })));
    };

    const nameField = (
        <TextField
            autoFocus={autoFocusName && !collapsible}
            fullWidth
            label="球局名称"
            value={form.name}
            onChange={(event) => onChange("name", event.target.value)}
            inputProps={{ maxLength: 50 }}
            helperText={collapsible ? "已按日期时间自动生成，可以不改。" : undefined}
        />
    );
    const playerCountField = (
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
    );
    const playerFields = (withInitialScore) => (
        <Box>
            <Typography sx={{ mb: 0.85, color: "#1f2b43", fontSize: 13, fontWeight: 900 }}>{withInitialScore ? "玩家与初始分" : "玩家昵称"}</Typography>
            <Stack spacing={1.1}>
                {form.players.slice(0, playerCount).map((player, index) => (
                    <Stack key={index} direction={{ xs: "column", sm: "row" }} spacing={1.1}>
                        <TextField
                            autoFocus={autoFocusName && collapsible && index === 0}
                            fullWidth
                            label={`${PLAYER_LABELS[index]}昵称`}
                            value={player.name}
                            onChange={(event) => updatePlayer(index, "name", event.target.value)}
                            inputProps={{ maxLength: 20 }}
                            size={collapsible ? "small" : "medium"}
                        />
                        {withInitialScore && <TextField
                            label="初始分"
                            type="number"
                            value={player.initialScore}
                            onChange={(event) => updatePlayer(index, "initialScore", event.target.value)}
                            inputProps={{ step: 1 }}
                            sx={{ width: { xs: "100%", sm: 160 } }}
                        />}
                    </Stack>
                ))}
            </Stack>
            {withInitialScore && collapsible && <Typography sx={{ mt: 0.65, color: "#748197", fontSize: 12 }}>接着上次的分数继续打、或者给新手让分时填，平时都是 0。</Typography>}
        </Box>
    );
    const ruleFields = (
        <>
            <Box>
                <Typography sx={{ mb: 0.85, color: "#1f2b43", fontSize: 13, fontWeight: 900 }}>算分方式</Typography>
                <ToggleButtonGroup exclusive fullWidth size="small" value={form.scoreMode} onChange={(_, value) => value && onChange("scoreMode", value)} sx={choiceGroupSx}>
                    <ToggleButton value="individual">个人增减</ToggleButton>
                    <ToggleButton value="zero_sum">增减互补</ToggleButton>
                </ToggleButtonGroup>
                <Typography sx={{ mt: 0.65, color: "#748197", fontSize: 12 }}>
                    {collapsible ? SCORE_MODE_HINTS[form.scoreMode] : form.scoreMode === "zero_sum" ? "互补模式会按每位已选对手分别结算，所有变化守恒。" : "个人增减只改变点击玩家的分数，不影响其他人。"}
                </Typography>
            </Box>
            <Box>
                <Typography sx={{ mb: 0.85, color: "#1f2b43", fontSize: 13, fontWeight: 900 }}>五类底分</Typography>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" }, gap: 1.1 }}>
                    {SCORE_FIELDS.map(([key, label]) => <TextField key={key} label={label} type="number" value={form[key]} onChange={(event) => onChange(key, event.target.value)} inputProps={{ min: 1, step: 1 }} />)}
                </Box>
                {collapsible && <Typography sx={{ mt: 0.65, color: "#748197", fontSize: 12 }}>默认 4 / 7 / 10 / 4 / 1 是常见的追分底分；犯规填正数，记分时自动扣分。你们约的不一样就照着改。</Typography>}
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
        </>
    );

    if (!collapsible) {
        return (
            <Stack spacing={2.15} sx={{ pt: 0.5 }}>
                {nameField}
                {playerCountField}
                {playerFields(true)}
                {ruleFields}
            </Stack>
        );
    }

    return (
        <Stack spacing={2.15} sx={{ pt: 0.5 }}>
            {playerCountField}
            {!advancedOpen && playerFields(false)}
            <Box data-guide="default-rules" sx={{ px: 1.5, py: 1.25, borderRadius: "8px", border: "1px solid #d8e0f0", borderLeft: "4px solid #3155a6", bgcolor: "#f6f8ff" }}>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
                    <Typography sx={{ color: "#1f2b43", fontWeight: 900 }}>{rulesAreDefault ? "默认规则" : "本局规则"}</Typography>
                    <Chip size="small" label={rulesAreDefault ? "常见追分直接用" : "已修改"} color={rulesAreDefault ? "default" : "warning"} sx={{ height: 20, fontSize: 11 }} />
                </Stack>
                <Typography sx={{ color: "#33445a", fontSize: 13, lineHeight: 1.65 }}>{describeChaseScoreRules(form)}</Typography>
                {rulesAreDefault && <Typography sx={{ mt: 0.6, color: "#748197", fontSize: 12.5 }}>例：甲方普胜一局 +4，乙方接着打出小金 +7、又犯规一次 −1 → 甲方 4，乙方 6。</Typography>}
            </Box>
            <Box>
                <Button fullWidth color="inherit" startIcon={<TuneIcon />} endIcon={advancedOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />} onClick={() => setAdvancedOpen(open => !open)} sx={{ justifyContent: "space-between", px: 1.25, py: 0.9, borderRadius: "8px", bgcolor: "#f2f5fc", color: "#33445a", fontWeight: 800, "& .MuiButton-endIcon": { ml: "auto" } }}>
                    高级设置（底分、互补、翻倍等）
                </Button>
                <Collapse in={advancedOpen} unmountOnExit>
                    <Stack spacing={2.15} sx={{ pt: 2 }}>
                        {nameField}
                        {playerFields(true)}
                        {ruleFields}
                        {!rulesAreDefault && <Button size="small" startIcon={<RestartAltIcon />} onClick={resetRules} sx={{ alignSelf: "flex-start", color: "#3155a6" }}>恢复默认</Button>}
                    </Stack>
                </Collapse>
            </Box>
        </Stack>
    );
}
