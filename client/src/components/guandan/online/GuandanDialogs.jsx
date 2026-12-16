import {
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    List,
    ListItemButton,
    ListItemText,
    MenuItem,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import { CardRow } from "./PlayingCard";

export function HistoryDialog({ open, onClose, history = [], players = [], level = 2 }) {
    const nameOf = (seat) => players.find(p => p.seat_index === seat)?.name || `${seat + 1} 号位`;
    const list = history.slice().reverse();
    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
            <DialogTitle sx={{ fontWeight: 900 }}>出牌记录</DialogTitle>
            <DialogContent dividers>
                {list.length === 0 ? (
                    <Typography sx={{ color: "#66758a", py: 2, textAlign: "center" }}>本把还没有出牌记录</Typography>
                ) : (
                    <Stack spacing={1.25}>
                        {list.map(item => (
                            <Stack key={item.seq} spacing={0.5} sx={{ p: 1, borderRadius: 1.5, bgcolor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                                    <Stack direction="row" spacing={0.75} alignItems="center">
                                        <Typography sx={{ fontWeight: 800, fontSize: 13.5 }}>{nameOf(item.seat_index)}</Typography>
                                        <Chip
                                            size="small"
                                            label={item.action === "pass" ? "不出" : (item.combo?.label || "出牌")}
                                            color={item.action === "pass" ? "default" : "primary"}
                                            sx={{ height: 22, fontWeight: 700 }}
                                        />
                                        {item.actor === "bot" && <Chip size="small" label="电脑" variant="outlined" sx={{ height: 20 }} />}
                                        {item.actor === "auto" && <Chip size="small" label="托管" variant="outlined" sx={{ height: 20 }} />}
                                    </Stack>
                                    <Typography sx={{ fontSize: 11.5, color: "#94a3b8" }}>#{item.seq}</Typography>
                                </Stack>
                                {item.cards && item.cards.length > 0 && (
                                    <CardRow cards={item.cards} size="xs" overlap={0.4} level={level} sx={{ justifyContent: "flex-start" }} />
                                )}
                                {item.reason && (
                                    <Typography sx={{ fontSize: 12, color: "#475569" }}>理由：{item.reason}</Typography>
                                )}
                            </Stack>
                        ))}
                    </Stack>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>关闭</Button>
            </DialogActions>
        </Dialog>
    );
}

export function BotGuideDialog({ open, onClose }) {
    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
            <DialogTitle sx={{ fontWeight: 900 }}>电脑怎么出牌？</DialogTitle>
            <DialogContent dividers>
                <Stack spacing={1.25} sx={{ fontSize: 13.5, color: "#334155" }}>
                    <Typography sx={{ fontSize: 13.5 }}>
                        电脑和真人一样，只能看到自己的手牌、已经打出的牌、公开的贡牌以及各家剩余张数，服务端绝不把其他人的底牌传给电脑。
                    </Typography>
                    <Typography sx={{ fontSize: 13.5 }}>
                        <strong>简单</strong>：能一手出完就出完；跟牌出能压过的最小一手（优先非炸弹）；首出出最小的一手。
                    </Typography>
                    <Typography sx={{ fontSize: 13.5 }}>
                        <strong>普通</strong>：会评估手牌结构，小牌先走、尽量不拆炸弹和连牌；不压队友的牌（除非自己能一手出完）；对手只剩 1 张时首出避开单张；进贡和还贡尽量不拆好牌。
                    </Typography>
                    <Typography sx={{ fontSize: 13.5 }}>
                        <strong>困难</strong>：在普通基础上根据已出牌记录做记牌，判断外面是否还有更大的同型牌或炸弹，优先打明大牌控牌与收尾。
                    </Typography>
                    <Typography sx={{ fontSize: 13.5 }}>
                        <strong>超时与托管</strong>：真人超过时限未行动（含进贡、还贡）将由普通电脑代打并自动进入托管，可随时点击“取消托管”恢复手动。
                    </Typography>
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>知道了</Button>
            </DialogActions>
        </Dialog>
    );
}

export function ChooseComboDialog({ open, options = [], onChoose, onClose }) {
    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
            <DialogTitle sx={{ fontWeight: 900 }}>选择牌型</DialogTitle>
            <DialogContent dividers>
                <Typography sx={{ fontSize: 12.5, color: "#64748b", mb: 1 }}>
                    当前选中的牌含逢人配，可以按以下不同牌型打出，请选择：
                </Typography>
                <List dense disablePadding>
                    {options.map(combo => (
                        <ListItemButton key={combo.key} onClick={() => onChoose(combo.key)} sx={{ borderRadius: 1.5, mb: 0.5, border: "1px solid #e2e8f0" }}>
                            <ListItemText primary={combo.label} primaryTypographyProps={{ fontWeight: 800 }} />
                        </ListItemButton>
                    ))}
                </List>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>取消</Button>
            </DialogActions>
        </Dialog>
    );
}

export function SettingsDialog({ open, onClose, turnSeconds, onChangeTurnSeconds, busy }) {
    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "10px" } }}>
            <DialogTitle sx={{ fontWeight: 900 }}>牌桌设置</DialogTitle>
            <DialogContent dividers sx={{ pt: 2 }}>
                <Stack spacing={1.5}>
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
                        修改后立即生效，当前回合倒计时也会同步调整；超时将由普通电脑代打并自动进入托管。
                    </Typography>
                </Stack>
            </DialogContent>
            <DialogActions sx={{ p: 2 }}>
                <Button variant="contained" onClick={onClose}>完成</Button>
            </DialogActions>
        </Dialog>
    );
}
