import { useState } from "react";
import { Alert, Box, Button, Chip, MenuItem, Paper, Stack, TextField, Typography } from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import LinkIcon from "@mui/icons-material/Link";
import MenuBookOutlinedIcon from "@mui/icons-material/MenuBookOutlined";
import PersonAddAltIcon from "@mui/icons-material/PersonAddAlt";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import { BOT_LEVEL_LABELS, withBotFaces } from "../../../utils/bigTwoCards";

const SEATS = [0, 1, 2, 3];

export default function OnlineLobby({ snapshot, inviteUrl, onCommand, onRotateInvite, onSit, onExplain, onRules, onSettings, busy }) {
    const { game, viewer } = snapshot;
    const players = withBotFaces(snapshot.players);
    const canManage = viewer.can_manage;
    const [levels, setLevels] = useState({ 1: "normal", 2: "normal", 3: "normal" });
    const [copied, setCopied] = useState(false);
    const bySeat = new Map(players.map(player => [player.seat_index, player]));
    const full = players.length === 4;
    const emptySeats = SEATS.filter(seat => !bySeat.has(seat));

    const copy = async () => {
        if (!inviteUrl) return;
        try {
            await navigator.clipboard.writeText(inviteUrl);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            window.prompt("复制邀请链接", inviteUrl);
        }
    };
    const fillBots = async () => {
        for (const seatIndex of emptySeats) {
            const data = await onCommand("add_bot", { seatIndex, level: levels[seatIndex] || "normal" });
            if (!data) break;
        }
    };

    return <Box sx={{ flex: 1, overflowY: "auto", px: 2, py: 2 }}>
        <Box sx={{ maxWidth: 520, mx: "auto" }}>
            <Typography sx={{ color: "#ffd6c9", fontSize: 12, fontWeight: 900 }}>等待开局</Typography>
            <Typography sx={{ color: "#fff", fontSize: 20, fontWeight: 900, mt: 0.3 }}>{game.name}</Typography>
            <Stack direction="row" spacing={0.7} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
                <Chip size="small" label="4 人 · 每人 13 张" sx={{ bgcolor: "rgba(255,255,255,.14)", color: "#fff", fontWeight: 700 }} />
                <Chip
                    size="small"
                    label={canManage && onSettings ? `每步 ${game.turn_seconds} 秒 ✎` : `每步 ${game.turn_seconds} 秒`}
                    onClick={canManage && onSettings ? onSettings : undefined}
                    sx={{ bgcolor: "rgba(255,255,255,.14)", color: "#fff", fontWeight: 700, cursor: canManage && onSettings ? "pointer" : "default" }}
                />
                {[game.score_mode === "rules" ? "规则罚分" : "剩几张罚几分", game.allow_guests ? "游客可坐下" : "仅登录用户可坐下"]
                    .map(label => <Chip key={label} size="small" label={label} sx={{ bgcolor: "rgba(255,255,255,.14)", color: "#fff", fontWeight: 700 }} />)}
            </Stack>

            <Stack spacing={1.1} sx={{ mt: 2 }}>
                {SEATS.map(seatIndex => {
                    const player = bySeat.get(seatIndex);
                    return <Paper key={seatIndex} elevation={0} sx={{ p: 1.3, borderRadius: "10px", bgcolor: player ? "#fff" : "rgba(255,255,255,.1)", border: player ? "1px solid #f1d6ce" : "1px dashed rgba(255,255,255,.45)" }}>
                        <Stack direction="row" alignItems="center" spacing={1.2}>
                            <Box sx={{ width: 36, height: 36, flex: "0 0 auto", borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: player ? (player.is_bot ? "#fff0ec" : "#e04f36") : "transparent", color: player ? (player.is_bot ? "#b33d2a" : "#fff") : "#fff", fontWeight: 900, border: player ? 0 : "1px dashed rgba(255,255,255,.5)" }}>
                                {player ? (player.avatar_url ? <Box component="img" src={player.avatar_url} alt="" sx={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover", display: "block" }} /> : player.is_bot ? <SmartToyOutlinedIcon fontSize="small" /> : Array.from(player.name)[0]) : seatIndex + 1}
                            </Box>
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                {player ? <>
                                    <Typography noWrap sx={{ fontWeight: 900 }}>{player.name}{player.is_me ? "（我）" : ""}</Typography>
                                    <Typography sx={{ fontSize: 12, color: "#66758a" }}>{player.is_owner ? "创建者" : player.is_bot ? `电脑 · ${BOT_LEVEL_LABELS[player.bot_level]}` : player.is_guest ? "游客" : "登录用户"}{!player.is_bot && !player.online ? " · 离线" : ""}</Typography>
                                </> : <Typography sx={{ color: "#fff", fontWeight: 800 }}>{seatIndex + 1} 号座位空着</Typography>}
                            </Box>
                            {player && canManage && player.is_bot && <TextField select size="small" value={player.bot_level} onChange={event => onCommand("set_bot_level", { seatIndex, level: event.target.value })} disabled={busy} sx={{ width: 84 }} inputProps={{ "aria-label": `${seatIndex + 1} 号电脑难度` }}>
                                {Object.entries(BOT_LEVEL_LABELS).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
                            </TextField>}
                            {player && canManage && seatIndex !== 0 && <Button size="small" color="error" onClick={() => onCommand("remove_seat", { seatIndex })} disabled={busy} sx={{ minWidth: 0 }}>移除</Button>}
                            {player && player.is_me && !canManage && <Button size="small" onClick={() => onCommand("leave_seat")} disabled={busy}>离座</Button>}
                            {!player && canManage && <Stack direction="row" spacing={0.6} alignItems="center">
                                <TextField select size="small" value={levels[seatIndex]} onChange={event => setLevels(current => ({ ...current, [seatIndex]: event.target.value }))} sx={{ width: 78, "& .MuiInputBase-root": { bgcolor: "#fff" } }} inputProps={{ "aria-label": `${seatIndex + 1} 号位电脑难度` }}>
                                    {Object.entries(BOT_LEVEL_LABELS).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
                                </TextField>
                                <Button size="small" variant="contained" color="secondary" startIcon={<SmartToyOutlinedIcon />} onClick={() => onCommand("add_bot", { seatIndex, level: levels[seatIndex] })} disabled={busy} sx={{ whiteSpace: "nowrap" }}>加电脑</Button>
                            </Stack>}
                            {!player && !canManage && viewer.seat_index === null && onSit && <Button size="small" variant="contained" color="secondary" startIcon={<PersonAddAltIcon />} onClick={() => onSit(seatIndex)} disabled={busy}>坐这里</Button>}
                        </Stack>
                    </Paper>;
                })}
            </Stack>
            {canManage && emptySeats.length > 1 && <Button fullWidth size="small" onClick={fillBots} disabled={busy} startIcon={<SmartToyOutlinedIcon />} sx={{ mt: 1, color: "#ffd6c9" }}>空位全部让电脑补上</Button>}

            {canManage && <Paper elevation={0} sx={{ mt: 2, p: 1.5, borderRadius: "10px", bgcolor: "rgba(255,255,255,.1)", color: "#fff" }}>
                <Typography sx={{ fontWeight: 900, display: "flex", alignItems: "center", gap: 0.8 }}><LinkIcon fontSize="small" />邀请朋友</Typography>
                <Typography sx={{ mt: 0.4, fontSize: 12.5, color: "rgba(255,255,255,.8)" }}>把链接发给朋友，打开后就能挑空座位坐下；不想等人就让电脑补位。</Typography>
                {inviteUrl ? <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                    <Box sx={{ flex: 1, minWidth: 0, px: 1, py: 0.8, borderRadius: "6px", bgcolor: "rgba(0,0,0,.25)", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{inviteUrl}</Box>
                    <Button size="small" variant="contained" color="secondary" startIcon={<ContentCopyIcon />} onClick={copy}>{copied ? "已复制" : "复制"}</Button>
                </Stack> : <Alert severity="info" sx={{ mt: 1 }}>邀请链接只在创建它的设备上保存。点“生成新链接”换一个（旧链接会失效）。</Alert>}
                <Button size="small" onClick={onRotateInvite} disabled={busy} sx={{ mt: 0.8, color: "#ffd6c9" }}>生成新链接</Button>
            </Paper>}

            <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                <Button fullWidth variant="outlined" onClick={onRules} startIcon={<MenuBookOutlinedIcon />} sx={{ color: "#fff", borderColor: "rgba(255,255,255,.5)" }}>规则</Button>
                <Button fullWidth variant="outlined" onClick={onExplain} startIcon={<SmartToyOutlinedIcon />} sx={{ color: "#fff", borderColor: "rgba(255,255,255,.5)", whiteSpace: "nowrap" }}>电脑怎么出牌？</Button>
            </Stack>
            {canManage && <Button fullWidth variant="contained" color="warning" startIcon={<PlayArrowIcon />} disabled={!full || busy} onClick={() => onCommand("start")} sx={{ mt: 1.2, py: 1.1, fontWeight: 900 }}>{full ? "开始游戏" : "坐满 4 人才能开始"}</Button>}
            {!canManage && <Typography sx={{ mt: 1.5, textAlign: "center", color: "rgba(255,255,255,.8)", fontSize: 13 }}>{viewer.seat_index === null ? "挑一个空座位坐下，或者留在这里观战。" : "已坐下，等创建者开局。"}</Typography>}
        </Box>
    </Box>;
}
