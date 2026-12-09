import { Box, Paper, Stack, Typography } from "@mui/material";
import CheckIcon from "@mui/icons-material/Check";

const STEPS = [
    { label: "加人", hint: "在「人员」里输入名字、点「添加」（至少 2 人），默认大家平摊。" },
    { label: "记账", hint: "在「支出记录」里选谁付的、填金额和备注，点「提交」。" },
    { label: "结算分享", hint: "账记完了！点下方「查看最佳平账方案」，再用「导出与共享」发到群里。" },
];

const currentStepOf = (persons, expenses) => {
    if (!persons || persons.length < 2) return 0;
    if (!expenses || expenses.length === 0) return 1;
    return 2;
};

// 活动详情顶部的三步进度条：告诉用户现在该做什么。
export default function ActivitySteps({ persons, expenses, isMobile }) {
    const current = currentStepOf(persons, expenses);

    return (
        <Paper
            elevation={0}
            sx={{ p: isMobile ? 1.75 : 2.25, mb: isMobile ? 2 : 3, borderRadius: 3, border: "1px solid #dfe7f0", bgcolor: "#fff" }}
        >
            <Stack direction="row" alignItems="center">
                {STEPS.map((step, index) => {
                    const done = index < current;
                    const active = index === current;
                    return (
                        <Stack key={step.label} direction="row" alignItems="center" sx={{ flex: index < STEPS.length - 1 ? 1 : "0 0 auto" }}>
                            <Stack direction="row" alignItems="center" spacing={0.5}>
                                <Box
                                    sx={{
                                        width: 24,
                                        height: 24,
                                        flexShrink: 0,
                                        borderRadius: "50%",
                                        display: "grid",
                                        placeItems: "center",
                                        fontSize: 13,
                                        fontWeight: 900,
                                        color: done || active ? "#fff" : "#8491a3",
                                        bgcolor: done ? "#0f9f6e" : active ? "#177dff" : "#e6edf5",
                                        boxShadow: active ? "0 0 0 4px rgba(23,125,255,0.15)" : "none",
                                    }}
                                >
                                    {done ? <CheckIcon sx={{ fontSize: 16 }} /> : index + 1}
                                </Box>
                                <Typography sx={{ fontSize: { xs: 12.5, sm: 13.5 }, fontWeight: 900, color: active ? "#102033" : "#8491a3", whiteSpace: "nowrap" }}>
                                    {step.label}
                                </Typography>
                            </Stack>
                            {index < STEPS.length - 1 && (
                                <Box sx={{ flex: 1, minWidth: 8, height: 2, mx: { xs: 0.5, sm: 1 }, borderRadius: 99, bgcolor: done ? "#0f9f6e" : "#e6edf5" }} />
                            )}
                        </Stack>
                    );
                })}
            </Stack>
            <Typography sx={{ mt: 1.25, fontSize: 13, color: "#40516a", fontWeight: 700 }}>
                {current < 2 ? "下一步：" : ""}{STEPS[current].hint}
            </Typography>
        </Paper>
    );
}

// 尚无支出时，结算区的占位说明。
export function SettlePlaceholder({ isMobile }) {
    return (
        <Paper
            elevation={0}
            sx={{ p: isMobile ? 2.5 : 3, mb: isMobile ? 2.5 : 3, borderRadius: 3, border: "1px dashed #cbd8e7", bgcolor: "#fbfdff" }}
        >
            <Typography variant={isMobile ? "h5" : "h4"} fontWeight={850} sx={{ color: "#8491a3" }}>
                结算
            </Typography>
            <Typography sx={{ mt: 0.5, mb: 1.5, fontSize: 13.5, color: "#66758a" }}>
                记下第一笔支出后，这里会出现总支出和每人结算；点「查看最佳平账方案」得到转账清单，像这样：
            </Typography>
            <Box
                component="img"
                src="/guide/accounting/overview-transfer.jpg"
                alt="最佳平账方案示例"
                loading="lazy"
                sx={{ display: "block", width: "100%", maxWidth: 240, height: "auto", borderRadius: 2, border: "1px solid #dfe7f0", opacity: 0.9 }}
            />
        </Paper>
    );
}
