import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";
import { describeDouDizhuRules, previewRound } from "../../utils/douDizhuScoring";

const FIELDS = [
    ["本把底分", "这把的基础分。叫地主叫了几分就填几分，不叫分的玩法用默认底分。"],
    ["胜方阵营", "地主出完牌算地主赢；任一农民先出完算农民赢。"],
    ["炸弹次数", "谁打出了炸弹就记在谁名下（王炸也算一次）。所有人的炸弹都会让本把单价加倍。"],
    ["春天", "地主一把打完、农民一张没出是春天；农民先走完、地主只出过一手是反春天。"],
    ["额外翻倍", "开启后才出现。农民加倍只影响自己和地主之间；地主加倍对两个农民都生效。"],
    ["公共单价", "底分乘上炸弹、春天之后的分数，就是这把一个农民输赢的分。"],
];

const sign = (value) => `${value > 0 ? "+" : ""}${value}`;

/** 对局页“怎么记分”：本局规则一句话 + 算例 + 字段含义 */
export default function DouDizhuRulesDialog({ open, onClose, game }) {
    const rules = {
        defaultBaseScore: game.default_base_score,
        scoreMode: game.score_mode,
        bombRule: game.bomb_rule,
        springRule: game.spring_rule,
    };
    const base = Number(game.default_base_score) || 1;
    const example = previewRound({
        players: [{ id: 1 }, { id: 2 }, { id: 3 }],
        landlordPlayerId: 1,
        winnerCamp: "landlord",
        springType: "none",
        baseScore: base,
        entries: [{ playerId: 1, bombCount: 1 }],
        rules,
    });
    const bombText = game.bomb_rule === "double" ? `${base} × 2` : `${base} + ${base}`;
    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: "8px" } }}>
            <DialogTitle sx={{ fontWeight: 900 }}>本局怎么记分</DialogTitle>
            <DialogContent dividers>
                <Box sx={{ px: 1.5, py: 1.15, mb: 1.5, borderLeft: "3px solid #0d9488", bgcolor: "#f6fbfa", fontSize: 14, color: "#33445a", fontWeight: 700, lineHeight: 1.7 }}>
                    {describeDouDizhuRules(rules)}
                </Box>
                {example && <>
                    <Typography sx={{ mb: 0.75, fontSize: 12.5, color: "#8491a3", fontWeight: 800 }}>举个例子：地主赢，地主打了 1 个炸弹</Typography>
                    <Stack direction="row" flexWrap="wrap" gap={0.75} alignItems="center" sx={{ fontSize: 13, color: "#33445a" }}>
                        <Box sx={{ px: 1, py: 0.4, borderRadius: 1, bgcolor: "#f2f6fa" }}>单价 {bombText} = <b>{example.unitScore}</b></Box>
                        <Box sx={{ px: 1, py: 0.4, borderRadius: 1, bgcolor: "#effaf4", color: "#197444", fontWeight: 800 }}>地主 {sign(example.changes.get(1))}</Box>
                        <Box sx={{ px: 1, py: 0.4, borderRadius: 1, bgcolor: "#f7f9fc", color: example.changes.get(2) < 0 ? "#c13f31" : "#66758a", fontWeight: 800 }}>两个农民各 {sign(example.changes.get(2))}</Box>
                    </Stack>
                </>}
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
