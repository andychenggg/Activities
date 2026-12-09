import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";
import { TEXAS_CONCEPTS } from "./texasHoldemConcepts";

export default function TexasHoldemRulesDialog({ open, onClose }) {
    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "10px" } }}>
            <DialogTitle sx={{ fontWeight: 900 }}>怎么记一手牌</DialogTitle>
            <DialogContent>
                <Stack spacing={0.6} sx={{ mb: 2 }}>
                    {[
                        "下注：每条街下完注，每人在自己手机上填「本街总入池」→「提交记录」。",
                        "核对：全员看一遍金额 →「确认本街」；创建者选「下一街」，摊牌就选「进入 Take」。",
                        "分底池：赢家填拿走多少 →「提交 Take」→ 全员「确认 Take」。",
                        "手末：创建者核对筹码，大家「确认筹码」，然后「继续牌局」打下一手。",
                    ].map((line, index) => (
                        <Typography key={line} sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>{index + 1}、{line}</Typography>
                    ))}
                </Stack>
                <Stack spacing={1.25}>
                    {TEXAS_CONCEPTS.map(item => (
                        <Box key={item.name} sx={{ p: 1.25, borderRadius: "8px", bgcolor: "#f8fafc" }}>
                            <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033" }}>{item.name}<Box component="span" sx={{ ml: 0.75, fontSize: 12, fontWeight: 700, color: "#2563eb" }}>{item.scene}</Box></Typography>
                            <Typography sx={{ mt: 0.25, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>{item.text}</Typography>
                            {item.example && <Typography sx={{ mt: 0.25, fontSize: 12.5, color: "#8a6500", lineHeight: 1.6 }}>{item.example}</Typography>}
                        </Box>
                    ))}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ p: 2 }}><Button variant="contained" onClick={onClose}>知道了</Button></DialogActions>
        </Dialog>
    );
}
