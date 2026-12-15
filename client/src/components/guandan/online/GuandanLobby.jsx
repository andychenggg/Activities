import { useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    MenuItem,
    Paper,
    Select,
    Stack,
    Typography,
} from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import RefreshIcon from "@mui/icons-material/Refresh";
import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import PersonRemoveOutlinedIcon from "@mui/icons-material/PersonRemoveOutlined";
import { fullViewportHeight } from "../../../utils/viewport";

const BOT_LEVEL_LABELS = { easy: "简单", normal: "普通", hard: "困难" };
const SEAT_META = [
    { index: 0, label: "1 号位", team: 0, teamName: "甲队" },
    { index: 2, label: "3 号位", team: 0, teamName: "甲队" },
    { index: 1, label: "2 号位", team: 1, teamName: "乙队" },
    { index: 3, label: "4 号位", team: 1, teamName: "乙队" },
];

export default function GuandanLobby({
    snapshot,
    busy,
    error,
    connectionWarning = "",
    notice = "",
    inviteUrl,
    onCommand,
    onSit,
    onBack,
    onRotateInvite,
    onOpenSettings,
}) {
    const [copied, setCopied] = useState(false);
    const [botLevelBySeat, setBotLevelBySeat] = useState({ 1: "normal", 2: "normal", 3: "normal" });
    const isOwner = snapshot.viewer.can_manage;
    const mySeat = snapshot.viewer.seat_index;
    const playerBySeat = new Map(snapshot.players.map(p => [p.seat_index, p]));
    const full = snapshot.players.length === 4;

    const copyLink = async () => {
        if (!inviteUrl) return;
        try {
            await navigator.clipboard.writeText(inviteUrl);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            setCopied(false);
        }
    };

    const rotateLink = async () => {
        const res = await onCommand("rotate_invite");
        if (res && onRotateInvite) onRotateInvite(res);
    };

    return (
        <Box sx={{ ...fullViewportHeight(), bgcolor: "#0f3d2e", color: "#fff", overflowY: "auto", p: { xs: 1.5, sm: 2.5 } }}>
            <Box sx={{ maxWidth: 680, mx: "auto" }}>
                <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                        {onBack && (
                            <Button size="small" variant="outlined" onClick={onBack} sx={{ color: "#fff", borderColor: "rgba(255,255,255,.35)" }}>
                                返回
                            </Button>
                        )}
                        <Typography sx={{ fontWeight: 900, fontSize: { xs: 17, sm: 20 } }}>{snapshot.game.name}</Typography>
                    </Stack>
                    <Chip
                        size="small"
                        label={isOwner && onOpenSettings ? `出牌 ${snapshot.game.turn_seconds} 秒 ✎` : `出牌 ${snapshot.game.turn_seconds} 秒`}
                        onClick={isOwner && onOpenSettings ? onOpenSettings : undefined}
                        sx={{ bgcolor: "rgba(255,255,255,.16)", color: "#fff", fontWeight: 700, cursor: isOwner && onOpenSettings ? "pointer" : "default" }}
                    />
                </Stack>

                {connectionWarning && (
                    <Alert severity="warning" data-testid="connection-banner" sx={{ mb: 1.5, py: 0.25 }}>
                        {connectionWarning}
                    </Alert>
                )}
                {notice && (
                    <Alert severity="info" data-testid="lobby-notice" sx={{ mb: 1.5, py: 0.25, fontSize: 12.5 }}>
                        {notice}
                    </Alert>
                )}
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

                <Paper sx={{ p: 2, mb: 2, borderRadius: 2.5, bgcolor: "rgba(255,255,255,.97)", color: "#102033" }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 15, mb: 0.5 }}>四人两队大厅（1/3 号甲队 vs 2/4 号乙队）</Typography>
                    <Typography sx={{ fontSize: 12.5, color: "#66758a", mb: 2 }}>
                        两副牌 108 张，从打 2 起，过 A 获胜。坐满 4 人即可开局，空位可由电脑补位。
                    </Typography>

                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.25 }}>
                        {SEAT_META.map(meta => {
                            const player = playerBySeat.get(meta.index);
                            const teamColor = meta.team === 0 ? "#0f766e" : "#b45309";
                            const teamBg = meta.team === 0 ? "#e6f6f3" : "#fef3c7";
                            return (
                                <Paper
                                    key={meta.index}
                                    variant="outlined"
                                    sx={{ p: 1.5, borderRadius: 2, borderColor: player?.is_me ? teamColor : "#dfe7f0" }}
                                >
                                    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
                                        <Stack direction="row" spacing={0.75} alignItems="center">
                                            <Chip size="small" label={meta.teamName} sx={{ bgcolor: teamBg, color: teamColor, fontWeight: 900, height: 22 }} />
                                            <Typography sx={{ fontWeight: 800, fontSize: 13.5 }}>{meta.label}</Typography>
                                        </Stack>
                                        {player?.is_owner && <Chip size="small" label="房主" color="primary" sx={{ height: 22, fontWeight: 700 }} />}
                                        {player?.is_me && !player?.is_owner && <Chip size="small" label="我" color="secondary" sx={{ height: 22, fontWeight: 700 }} />}
                                    </Stack>

                                    {player ? (
                                        <Stack spacing={1}>
                                            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                                                <Typography sx={{ fontWeight: 900, fontSize: 15 }} noWrap>
                                                    {player.name}
                                                </Typography>
                                                {player.is_bot && (
                                                    <Chip size="small" label={`电脑·${BOT_LEVEL_LABELS[player.bot_level] || "普通"}`} variant="outlined" />
                                                )}
                                            </Stack>
                                            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                                                {isOwner && player.is_bot && (
                                                    <Select
                                                        size="small"
                                                        value={player.bot_level || "normal"}
                                                        disabled={busy}
                                                        onChange={e => onCommand("set_bot_level", { seatIndex: meta.index, level: e.target.value })}
                                                        sx={{ height: 30, fontSize: 12.5, minWidth: 82 }}
                                                    >
                                                        <MenuItem value="easy">简单</MenuItem>
                                                        <MenuItem value="normal">普通</MenuItem>
                                                        <MenuItem value="hard">困难</MenuItem>
                                                    </Select>
                                                )}
                                                {isOwner && meta.index !== 0 && (
                                                    <Button
                                                        size="small"
                                                        color="error"
                                                        variant="outlined"
                                                        startIcon={<PersonRemoveOutlinedIcon />}
                                                        disabled={busy}
                                                        onClick={() => onCommand("remove_seat", { seatIndex: meta.index })}
                                                    >
                                                        移出
                                                    </Button>
                                                )}
                                                {!isOwner && player.is_me && (
                                                    <Button
                                                        size="small"
                                                        color="warning"
                                                        variant="outlined"
                                                        disabled={busy}
                                                        onClick={() => onCommand("leave_seat")}
                                                    >
                                                        离座
                                                    </Button>
                                                )}
                                            </Stack>
                                        </Stack>
                                    ) : (
                                        <Stack spacing={1}>
                                            <Typography sx={{ fontSize: 13, color: "#8491a3" }}>空位</Typography>
                                            <Stack direction="row" spacing={1} alignItems="center">
                                                {isOwner && (
                                                    <>
                                                        <Select
                                                            size="small"
                                                            value={botLevelBySeat[meta.index] || "normal"}
                                                            onChange={e => setBotLevelBySeat(prev => ({ ...prev, [meta.index]: e.target.value }))}
                                                            sx={{ height: 30, fontSize: 12.5, minWidth: 78 }}
                                                        >
                                                            <MenuItem value="easy">简单</MenuItem>
                                                            <MenuItem value="normal">普通</MenuItem>
                                                            <MenuItem value="hard">困难</MenuItem>
                                                        </Select>
                                                        <Button
                                                            size="small"
                                                            variant="contained"
                                                            startIcon={<SmartToyOutlinedIcon />}
                                                            disabled={busy}
                                                            onClick={() => onCommand("add_bot", { seatIndex: meta.index, level: botLevelBySeat[meta.index] || "normal" })}
                                                        >
                                                            加电脑
                                                        </Button>
                                                    </>
                                                )}
                                                {!isOwner && mySeat === null && onSit && (
                                                    <Button size="small" variant="contained" disabled={busy} onClick={() => onSit(meta.index)}>
                                                        坐下
                                                    </Button>
                                                )}
                                            </Stack>
                                        </Stack>
                                    )}
                                </Paper>
                            );
                        })}
                    </Box>

                    {isOwner && (
                        <Stack spacing={1.25} sx={{ mt: 2.25, pt: 2, borderTop: "1px solid #e5edf5" }}>
                            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                                {inviteUrl && (
                                    <Button variant="outlined" startIcon={<ContentCopyIcon />} onClick={copyLink}>
                                        {copied ? "已复制链接" : "复制邀请链接"}
                                    </Button>
                                )}
                                <Button variant="outlined" startIcon={<RefreshIcon />} disabled={busy} onClick={rotateLink}>
                                    生成新链接
                                </Button>
                                <Box sx={{ flexGrow: 1 }} />
                                <Button
                                    variant="contained"
                                    color="success"
                                    size="large"
                                    startIcon={<PlayArrowIcon />}
                                    disabled={busy || !full}
                                    onClick={() => onCommand("start")}
                                >
                                    开局
                                </Button>
                            </Stack>
                            {!full && (
                                <Typography sx={{ fontSize: 12, color: "#66758a" }}>
                                    还差 {4 - snapshot.players.length} 人，可邀请朋友或点击“加电脑”补满四座后开局。
                                </Typography>
                            )}
                        </Stack>
                    )}
                </Paper>
            </Box>
        </Box>
    );
}
