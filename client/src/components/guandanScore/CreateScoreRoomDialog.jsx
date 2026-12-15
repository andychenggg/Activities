import { useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Paper,
    Radio,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import { ACE_RULE_OPTIONS, FAIL_A_RULES } from "../../utils/guandanScoreRules";

export default function CreateScoreRoomDialog({ open, onClose, onSubmit, creating, error }) {
    const [name, setName] = useState("");
    const [failARule, setFailARule] = useState(FAIL_A_RULES.KEEP_A);

    const handleSubmit = () => {
        if (creating) return;
        onSubmit({
            name: name.trim(),
            failARule,
        });
    };

    return (
        <Dialog
            open={open}
            onClose={() => !creating && onClose()}
            fullWidth
            maxWidth="xs"
            PaperProps={{ sx: { borderRadius: 3 } }}
        >
            <DialogTitle sx={{ fontWeight: 900, pb: 1 }}>新建线下记分桌</DialogTitle>
            <DialogContent dividers>
                <Stack spacing={2} sx={{ pt: 0.5 }}>
                    <Box
                        sx={{
                            p: 1.25,
                            borderRadius: 2,
                            bgcolor: "#fffbeb",
                            border: "1px solid #fde68a",
                            display: "flex",
                            alignItems: "center",
                            gap: 1,
                        }}
                    >
                        <GroupsOutlinedIcon sx={{ color: "#b45309", flexShrink: 0 }} />
                        <Typography sx={{ fontSize: 12.5, color: "#78350f", lineHeight: 1.5 }}>
                            固定 <b>4 人两队</b>（1/3 号位甲队、2/4 号位乙队），只记级数与胜局、不算钱；每把需全桌确认。
                        </Typography>
                    </Box>

                    {error && <Alert severity="error">{error}</Alert>}

                    <TextField
                        autoFocus
                        fullWidth
                        size="small"
                        label="记分桌名称（可选）"
                        placeholder="留空将自动按当前时间命名"
                        value={name}
                        onChange={e => setName(e.target.value)}
                        inputProps={{ maxLength: 30 }}
                        helperText="例如：周五客厅掼蛋局，最多 30 字"
                    />

                    <Box>
                        <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033", mb: 1 }}>
                            选择打 A 规则
                        </Typography>
                        <Stack spacing={1.25}>
                            {ACE_RULE_OPTIONS.map(opt => {
                                const selected = failARule === opt.value;
                                return (
                                    <Paper
                                        key={opt.value}
                                        component="button"
                                        type="button"
                                        elevation={0}
                                        onClick={() => setFailARule(opt.value)}
                                        aria-pressed={selected}
                                        sx={{
                                            p: 1.35,
                                            textAlign: "left",
                                            cursor: "pointer",
                                            borderRadius: 2,
                                            border: "1.5px solid",
                                            borderColor: selected ? "#b45309" : "#dfe7f0",
                                            bgcolor: selected ? "#fffdf5" : "#ffffff",
                                            display: "flex",
                                            alignItems: "flex-start",
                                            gap: 0.75,
                                            width: "100%",
                                            font: "inherit",
                                            transition: "border-color 140ms ease, background-color 140ms ease",
                                        }}
                                    >
                                        <Radio
                                            checked={selected}
                                            size="small"
                                            tabIndex={-1}
                                            sx={{
                                                p: 0.25,
                                                mt: 0.1,
                                                color: "#94a3b8",
                                                "&.Mui-checked": { color: "#b45309" },
                                            }}
                                        />
                                        <Box sx={{ minWidth: 0, flex: 1 }}>
                                            <Stack direction="row" alignItems="center" spacing={0.75} flexWrap="wrap" useFlexGap>
                                                <Typography sx={{ fontSize: 14, fontWeight: 900, color: "#102033" }}>
                                                    {opt.title}
                                                </Typography>
                                                {opt.value === FAIL_A_RULES.KEEP_A && (
                                                    <Chip
                                                        size="small"
                                                        label="推荐"
                                                        sx={{ height: 20, fontSize: 11, fontWeight: 800, bgcolor: "#fef3c7", color: "#92400e" }}
                                                    />
                                                )}
                                            </Stack>
                                            <Typography sx={{ mt: 0.4, fontSize: 12.5, color: "#475569", lineHeight: 1.55 }}>
                                                {opt.description}
                                            </Typography>
                                        </Box>
                                    </Paper>
                                );
                            })}
                        </Stack>
                    </Box>
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 2.5, py: 1.5 }}>
                <Button onClick={onClose} disabled={creating}>取消</Button>
                <Button
                    variant="contained"
                    disabled={creating}
                    onClick={handleSubmit}
                    sx={{ bgcolor: "#b45309", "&:hover": { bgcolor: "#92400e" } }}
                >
                    {creating ? "创建中..." : "创建记分桌"}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
