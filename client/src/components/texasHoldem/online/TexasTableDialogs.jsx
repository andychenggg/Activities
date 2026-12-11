import {
    Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Drawer, FormControlLabel, IconButton, MenuItem,
    Stack, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import PlayingCard from "../PlayingCard";
import { STREET_LABELS, describeAction, numberText, signedText } from "./texasOnlineText";

// 行动记录（本手；新一手刚开始时附上一手）
export function HistoryDrawer({ open, onClose, hand, last, seatNames }) {
    const sections = [hand && { title: `第 ${hand.hand_number} 手（进行中）`, view: hand }, last && { title: `第 ${last.hand_number} 手`, view: last }].filter(Boolean);
    return <Drawer anchor="bottom" open={open} onClose={onClose} PaperProps={{ sx: { maxHeight: "72%", borderTopLeftRadius: 16, borderTopRightRadius: 16 } }}>
        <Stack direction="row" alignItems="center" sx={{ px: 2, pt: 1.5, pb: 0.5 }}>
            <Typography sx={{ flex: 1, fontWeight: 900, fontSize: 16 }}>行动记录</Typography>
            <IconButton aria-label="关闭" onClick={onClose}><CloseIcon /></IconButton>
        </Stack>
        <Box sx={{ px: 2, pb: "calc(16px + env(safe-area-inset-bottom))", overflowY: "auto" }}>
            {sections.length === 0 && <Typography sx={{ color: "#66758a" }}>还没有行动。</Typography>}
            {sections.map(({ title, view }) => <Box key={title} sx={{ mb: 2 }}>
                <Typography sx={{ fontWeight: 900, fontSize: 13.5, mb: 0.5 }}>{title}</Typography>
                <Stack spacing={0.35}>
                    {view.actions.filter(action => action.type !== "uncalled_return" || action.amount > 0).map(action => <Typography key={action.seq} sx={{ fontSize: 13, color: action.auto ? "#b45309" : "#33445a" }}>
                        <Box component="span" sx={{ display: "inline-block", minWidth: 46, color: "#8491a3" }}>{STREET_LABELS[action.street] || ""}</Box>
                        {describeAction(action, seatNames.get(action.seat_id) || "")}
                    </Typography>)}
                </Stack>
            </Box>)}
        </Box>
    </Drawer>;
}

export function StatsDialog({ open, onClose, stats }) {
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "12px" } }}>
        <DialogTitle sx={{ fontWeight: 900 }}>本桌战绩</DialogTitle>
        <DialogContent sx={{ px: 0 }} data-guide="online-stats">
            <Box sx={{ overflowX: "auto" }}>
                <Table size="small" sx={{ "& th, & td": { whiteSpace: "nowrap", px: { xs: 1.2, sm: 2 } } }}>
                    <TableHead><TableRow><TableCell>玩家</TableCell><TableCell align="right">买入</TableCell><TableCell align="right">当前</TableCell><TableCell align="right">净结果</TableCell><TableCell align="right">手数</TableCell></TableRow></TableHead>
                    <TableBody>
                        {(stats || []).map(item => <TableRow key={item.player_id}>
                            <TableCell>{item.is_bot && <SmartToyOutlinedIcon sx={{ fontSize: 14, mr: 0.4, verticalAlign: "-2px", color: "#4338ca" }} />}{item.name}</TableCell>
                            <TableCell align="right">{numberText(item.total_buy_in)}</TableCell>
                            <TableCell align="right">{numberText(item.final_stack)}</TableCell>
                            <TableCell align="right" sx={{ fontWeight: 900, color: item.net_result > 0 ? "#0d766d" : item.net_result < 0 ? "#b33d2a" : "#33445a" }}>{signedText(item.net_result)}</TableCell>
                            <TableCell align="right">{item.hands_played}</TableCell>
                        </TableRow>)}
                    </TableBody>
                </Table>
            </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}><Button variant="contained" onClick={onClose}>关闭</Button></DialogActions>
    </Dialog>;
}

// 上一手回顾：公共牌、亮出的底牌、谁赢了和每人输赢
export function LastHandDialog({ open, onClose, last, seatNames, actorSeatId }) {
    const result = last?.result;
    const shown = result ? last.players.filter(player => Array.isArray(player.hole) && !player.folded) : [];
    const changes = result ? last.players.map(player => ({ ...player, change: Number(player.stack) - Number(player.starting_stack) })).filter(player => player.change !== 0) : [];
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "12px" } }}>
        <DialogTitle sx={{ fontWeight: 900 }}>上一手回顾{last ? ` · 第 ${last.hand_number} 手` : ""}</DialogTitle>
        <DialogContent data-guide="last-hand">
            {!result ? <Typography color="text.secondary">还没有打完的手牌。</Typography> : <>
                <Stack direction="row" spacing={0.5} justifyContent="center" sx={{ p: 1, borderRadius: "10px", bgcolor: "#0f5f57" }}>
                    {[0, 1, 2, 3, 4].map(index => <PlayingCard key={index} card={last.board?.[index]} size="md" />)}
                </Stack>
                {shown.length > 0 && <Stack spacing={0.8} sx={{ mt: 1.5 }}>
                    {shown.map(player => {
                        const won = result.payouts?.[player.seat_id] > 0;
                        return <Stack key={player.seat_id} direction="row" spacing={1} alignItems="center">
                            <Stack direction="row" spacing={0.3}>{player.hole.map(card => <PlayingCard key={card} card={card} size="sm" highlight={won} />)}</Stack>
                            <Typography noWrap sx={{ fontSize: 13.5, fontWeight: won ? 900 : 600, color: won ? "#0d766d" : "#33445a" }}>{seatNames.get(player.seat_id)}{result.hands?.[player.seat_id]?.name ? ` · ${result.hands[player.seat_id].name}` : ""}{won ? " · 赢" : ""}</Typography>
                        </Stack>;
                    })}
                </Stack>}
                <Typography sx={{ mt: 1.5, fontSize: 13, color: "#33445a", lineHeight: 1.8 }}>
                    {changes.map(player => `${player.seat_id === actorSeatId ? "你" : seatNames.get(player.seat_id)} ${signedText(player.change)}（剩 ${numberText(player.stack)}）`).join("；")}
                    {result.uncontested ? "；其他人都弃牌，赢家不亮牌。" : ""}
                </Typography>
            </>}
        </DialogContent>
        <DialogActions sx={{ p: 2 }}><Button variant="contained" onClick={onClose}>知道了</Button></DialogActions>
    </Dialog>;
}

export function SettingsDialog({ open, onClose, game, online, onSend }) {
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "12px" } }}>
        <DialogTitle sx={{ fontWeight: 900 }}>牌桌设置</DialogTitle>
        <DialogContent>
            <Stack spacing={1.5} sx={{ pt: 0.5 }}>
                <FormControlLabel control={<Switch checked={Boolean(game.guest_can_sit)} onChange={event => onSend("update_online_settings", { guestCanSit: event.target.checked })} />} label="允许未登录游客凭链接坐下" />
                <Typography sx={{ fontSize: 12.5, color: "#66758a", mt: -1 }}>关闭后游客只能观战；登录用户打开邀请链接仍可坐下。</Typography>
                <TextField select size="small" label="行动限时" value={online.action_timeout_seconds} onChange={event => onSend("update_online_settings", { actionTimeoutSeconds: Number(event.target.value) })}>
                    {[15, 30, 60].map(seconds => <MenuItem key={seconds} value={seconds}>{seconds} 秒</MenuItem>)}
                </TextField>
            </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}><Button variant="contained" onClick={onClose}>完成</Button></DialogActions>
    </Dialog>;
}

export function EndDialog({ open, onClose, onConfirm, busy }) {
    return <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "12px" } }}>
        <DialogTitle sx={{ fontWeight: 900 }}>结束牌局</DialogTitle>
        <DialogContent><Typography>确定结束吗？正在进行的这一手会作废并退回下注，之后邀请链接只能查看战绩。</Typography></DialogContent>
        <DialogActions sx={{ p: 2 }}><Button onClick={onClose}>取消</Button><Button variant="contained" color="error" disabled={busy} onClick={onConfirm}>结束牌局</Button></DialogActions>
    </Dialog>;
}
