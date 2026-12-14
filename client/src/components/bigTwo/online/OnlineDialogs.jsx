import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Drawer, IconButton, MenuItem, Stack, TextField, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import MenuBookOutlinedIcon from "@mui/icons-material/MenuBookOutlined";
import { BOT_EXPLANATION, RULE_SUMMARY, describeAction } from "../../../utils/bigTwoCards";
import { CardRow } from "./PlayingCard";

export function BotExplainDialog({ open, onClose }) {
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "10px" } }}>
        <DialogTitle sx={{ fontWeight: 900, display: "flex", alignItems: "center", gap: 1 }}><SmartToyOutlinedIcon sx={{ color: "#e04f36" }} />电脑怎么出牌？</DialogTitle>
        <DialogContent dividers>
            <Stack spacing={1.4}>
                {BOT_EXPLANATION.map((item, index) => <Box key={item.title} sx={index === 0 ? { p: 1.25, borderRadius: "8px", bgcolor: "#fff3ef", border: "1px solid #f7d0c5" } : undefined}>
                    <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#102033" }}>{item.title}</Typography>
                    <Typography sx={{ mt: 0.3, fontSize: 13, color: "#44556a", lineHeight: 1.65 }}>{item.text}</Typography>
                </Box>)}
            </Stack>
        </DialogContent>
        <DialogActions><Button onClick={onClose} variant="contained" color="secondary">知道了</Button></DialogActions>
    </Dialog>;
}

export function RulesDialog({ open, onClose, penaltyText }) {
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "10px" } }}>
        <DialogTitle sx={{ fontWeight: 900, display: "flex", alignItems: "center", gap: 1 }}><MenuBookOutlinedIcon sx={{ color: "#e04f36" }} />线上锄大D规则</DialogTitle>
        <DialogContent dividers>
            <Stack spacing={1} component="ol" sx={{ m: 0, pl: 2.2 }}>
                {RULE_SUMMARY.map(text => <Typography component="li" key={text} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.65 }}>{text}</Typography>)}
                {penaltyText && <Typography component="li" sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.65 }}>本局罚分：{penaltyText}</Typography>}
            </Stack>
        </DialogContent>
        <DialogActions><Button onClick={onClose} variant="contained" color="secondary">知道了</Button></DialogActions>
    </Dialog>;
}

const actorChip = (actor) => {
    if (actor === "bot") return <Chip size="small" label="电脑" sx={{ height: 18, fontSize: 10.5, bgcolor: "#fff0ec", color: "#b33d2a", fontWeight: 800 }} />;
    if (actor === "auto") return <Chip size="small" label="托管" sx={{ height: 18, fontSize: 10.5, bgcolor: "#fff4dd", color: "#a16207", fontWeight: 800 }} />;
    return null;
};

export function HistoryDrawer({ open, onClose, history, nameOf }) {
    const entries = (history || []).slice().reverse();
    return <Drawer anchor="bottom" open={open} onClose={onClose} PaperProps={{ sx: { maxHeight: "72%", borderTopLeftRadius: 14, borderTopRightRadius: 14 } }}>
        <Stack direction="row" alignItems="center" sx={{ px: 2, py: 1.2, borderBottom: "1px solid #e6edf3" }}>
            <Typography sx={{ fontWeight: 900, flex: 1 }}>出牌记录</Typography>
            <Typography sx={{ fontSize: 12, color: "#8491a3", mr: 1 }}>电脑每一步都写了理由</Typography>
            <IconButton aria-label="关闭出牌记录" onClick={onClose}><CloseIcon /></IconButton>
        </Stack>
        <Box sx={{ overflowY: "auto", px: 2, py: 1 }}>
            {entries.length === 0 && <Typography sx={{ py: 3, textAlign: "center", color: "#8491a3" }}>这一把还没有动作</Typography>}
            {entries.map(entry => <Box key={entry.seq} sx={{ py: 1, borderBottom: "1px solid #f0f3f6" }}>
                <Stack direction="row" spacing={0.8} alignItems="center" flexWrap="wrap" useFlexGap>
                    <Typography sx={{ fontSize: 12, color: "#8491a3", width: 22 }}>{entry.seq}</Typography>
                    <Typography sx={{ fontWeight: 900, fontSize: 14 }}>{nameOf(entry.seat_index)}</Typography>
                    {actorChip(entry.actor)}
                    <Typography sx={{ fontSize: 14, color: entry.action === "play" ? "#b33d2a" : "#44556a", fontWeight: 800 }}>{describeAction(entry)}</Typography>
                </Stack>
                {entry.cards?.length > 0 && <CardRow cards={entry.cards} size="xs" overlap={0.3} sx={{ justifyContent: "flex-start", ml: "30px", mt: 0.6 }} />}
                {entry.reason && <Typography sx={{ ml: "30px", mt: 0.4, fontSize: 12.5, color: "#66758a", lineHeight: 1.5 }}>{entry.reason}</Typography>}
            </Box>)}
        </Box>
    </Drawer>;
}

export function SettingsDialog({ open, onClose, turnSeconds, onChangeTurnSeconds, busy }) {
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "10px" } }}>
        <DialogTitle sx={{ fontWeight: 900 }}>牌桌设置</DialogTitle>
        <DialogContent>
            <Stack spacing={1.5} sx={{ pt: 0.5 }}>
                <TextField
                    select
                    size="small"
                    label="每步思考时长"
                    value={turnSeconds || 30}
                    disabled={busy}
                    onChange={event => onChangeTurnSeconds(Number(event.target.value))}
                >
                    {[15, 30, 60].map(seconds => <MenuItem key={seconds} value={seconds}>{seconds} 秒</MenuItem>)}
                </TextField>
                <Typography sx={{ fontSize: 12.5, color: "#66758a" }}>
                    修改后立即生效，当前回合倒计时也会同步调整；超时将自动进入托管。
                </Typography>
            </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}><Button variant="contained" onClick={onClose}>完成</Button></DialogActions>
    </Dialog>;
}
