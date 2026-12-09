import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";
import { describeBigTwoRules } from "../../utils/bigTwoScoring";
import { PenaltyExampleVisual } from "./BigTwoVisuals";

const FIELDS = [
    ["剩余张数", "这把结束时手里还剩几张牌；出完牌的人填 0（记为赢一把）。"],
    ["被抓2", "剩下的牌里有几张 2。只在「使用规则」模式下计入罚分。"],
    ["罚分", "按本局规则算出的分数，越少越好；累计罚分最少的人排第一。"],
    ["收 2", "你赢的那几把里，其他人手里剩下的 2 的总数。"],
];

/** 对局页“?”：本局规则一句话 + 示例 + 字段含义 */
export default function BigTwoRulesDialog({ open, onClose, scoreMode, rules }) {
    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "8px" } }}>
            <DialogTitle sx={{ fontWeight: 900 }}>本局怎么记分</DialogTitle>
            <DialogContent dividers>
                <Box sx={{ px: 1.5, py: 1.15, mb: 1.5, borderLeft: "3px solid #e04f36", bgcolor: "#fff7f5", fontSize: 14, color: "#33445a", fontWeight: 700 }}>
                    {scoreMode === "rules" ? "使用规则：" : "手动张数："}{describeBigTwoRules(scoreMode, rules)}
                </Box>
                <Typography sx={{ mb: 0.75, fontSize: 12.5, color: "#8491a3", fontWeight: 800 }}>举个例子</Typography>
                <PenaltyExampleVisual cards={9} twos={scoreMode === "rules" ? 1 : 0} scoreMode={scoreMode} rules={rules} />
                <Stack spacing={1} sx={{ mt: 2 }}>
                    {FIELDS.map(([name, text]) => (
                        <Stack key={name} direction="row" spacing={1.25}>
                            <Typography sx={{ width: 64, flexShrink: 0, fontWeight: 900, fontSize: 13 }}>{name}</Typography>
                            <Typography sx={{ fontSize: 13, color: "#66758a" }}>{text}</Typography>
                        </Stack>
                    ))}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ p: 2 }}><Button onClick={onClose}>知道了</Button></DialogActions>
        </Dialog>
    );
}
