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
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import PersonAddAlt1OutlinedIcon from "@mui/icons-material/PersonAddAlt1Outlined";
import PersonOffOutlinedIcon from "@mui/icons-material/PersonOffOutlined";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import QrCode2Icon from "@mui/icons-material/QrCode2";
import RefreshIcon from "@mui/icons-material/Refresh";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import LocalQrCode from "../LocalQrCode";

const TEAM_STYLES = {
    0: { name: "甲队", sub: "1 号位 / 3 号位", accent: "#0f766e", bg: "#f0fdfa", border: "#99f6e4", chipBg: "#ccfbf1" },
    1: { name: "乙队", sub: "2 号位 / 4 号位", accent: "#b45309", bg: "#fffbeb", border: "#fde68a", chipBg: "#fef3c7" },
};

const SEAT_TYPE_META = {
    user: { label: "登录玩家", color: "primary" },
    guest: { label: "游客", color: "default" },
    offline: { label: "线下席位 · 房主代确认", color: "warning" },
};

export default function ScoreLobbyPanel({
    snapshot,
    inviteUrl,
    busy,
    onCopyInvite,
    onResetInvite,
    onJoinSeat,
    onSwapSeats,
    onKickSeat,
    onAddOfflineSeat,
    onRemoveOfflineSeat,
    onStartRound,
    onOpenClaimDialog,
    compact = false,
}) {
    const { room, me, seats = [], rounds = [] } = snapshot;
    const [swapFrom, setSwapFrom] = useState(null);
    const [offlineTargetSeat, setOfflineTargetSeat] = useState(null);
    const [offlineName, setOfflineName] = useState("");
    const [joinTargetSeat, setJoinTargetSeat] = useState(null);
    const [guestName, setGuestName] = useState("");
    const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
    const [showQr, setShowQr] = useState(!compact);

    const canManage = Boolean(me?.canManage && room?.canManageSeats);
    const seatedCount = seats.filter(s => s.type !== null).length;
    const guestSeats = seats.filter(s => s.type === "guest");
    const canSitAsVisitor = Boolean(room?.canManageSeats && me?.seatIndex === null && room?.status !== "finished");
    const nextRoundNumber = rounds.length + 1;

    const handleSwapClick = (seatIndex) => {
        if (busy) return;
        if (swapFrom === null) {
            if (seats[seatIndex]?.type === null) return;
            setSwapFrom(seatIndex);
            return;
        }
        if (swapFrom === seatIndex) {
            setSwapFrom(null);
            return;
        }
        const from = swapFrom;
        setSwapFrom(null);
        onSwapSeats(from, seatIndex);
    };

    const handleSitClick = (seatIndex) => {
        if (busy) return;
        if (me?.loggedIn) {
            onJoinSeat({ seatIndex });
        } else {
            setGuestName("");
            setJoinTargetSeat(seatIndex);
        }
    };

    const submitGuestJoin = () => {
        const trimmed = guestName.trim();
        if (!trimmed || joinTargetSeat === null) return;
        const target = joinTargetSeat;
        setJoinTargetSeat(null);
        onJoinSeat({ seatIndex: target, displayName: trimmed });
    };

    const submitAddOffline = () => {
        const trimmed = offlineName.trim();
        if (!trimmed || offlineTargetSeat === null) return;
        const target = offlineTargetSeat;
        setOfflineTargetSeat(null);
        setOfflineName("");
        onAddOfflineSeat({ seatIndex: target, displayName: trimmed });
    };

    const renderTeamColumn = (teamIdx, seatIndices) => {
        const style = TEAM_STYLES[teamIdx];
        return (
            <Paper
                key={teamIdx}
                elevation={0}
                sx={{
                    p: 1.5,
                    borderRadius: 2.5,
                    border: `1.5px solid ${style.border}`,
                    bgcolor: style.bg,
                    minWidth: 0,
                }}
            >
                <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.25 }}>
                    <Typography sx={{ fontWeight: 900, fontSize: 15, color: style.accent }}>
                        {style.name}
                    </Typography>
                    <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: style.accent, opacity: 0.85 }}>
                        {style.sub}
                    </Typography>
                </Stack>

                <Stack spacing={1.1}>
                    {seatIndices.map(seatIdx => {
                        const seat = seats.find(s => s.seatIndex === seatIdx) || { seatIndex: seatIdx, type: null };
                        const occupied = seat.type !== null;
                        const isSwapSource = swapFrom === seatIdx;
                        const isSwapTarget = swapFrom !== null && swapFrom !== seatIdx;
                        const typeMeta = seat.type ? SEAT_TYPE_META[seat.type] : null;

                        return (
                            <Paper
                                key={seatIdx}
                                elevation={0}
                                sx={{
                                    p: 1.25,
                                    borderRadius: 2,
                                    bgcolor: isSwapSource ? "#eff6ff" : "#ffffff",
                                    border: "1.5px solid",
                                    borderColor: isSwapSource
                                        ? "#177dff"
                                        : isSwapTarget
                                            ? "#38bdf8"
                                            : occupied
                                                ? "#e2e8f0"
                                                : "#cbd5e1",
                                    borderStyle: occupied ? "solid" : "dashed",
                                }}
                            >
                                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={0.75}>
                                    <Stack direction="row" alignItems="center" spacing={0.75} sx={{ minWidth: 0, flex: 1 }}>
                                        <Chip
                                            size="small"
                                            label={`${seatIdx + 1} 号位`}
                                            sx={{
                                                height: 22,
                                                fontSize: 11.5,
                                                fontWeight: 900,
                                                bgcolor: style.chipBg,
                                                color: style.accent,
                                                flexShrink: 0,
                                            }}
                                        />
                                        <Typography
                                            noWrap
                                            sx={{
                                                fontWeight: occupied ? 900 : 600,
                                                fontSize: 14.5,
                                                color: occupied ? "#102033" : "#94a3b8",
                                            }}
                                        >
                                            {occupied ? seat.displayName : "空座位"}
                                        </Typography>
                                    </Stack>
                                    {seat.isMe && (
                                        <Chip size="small" label="我" color="primary" sx={{ height: 20, fontSize: 11, fontWeight: 800, flexShrink: 0 }} />
                                    )}
                                </Stack>

                                {occupied && (
                                    <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.75 }}>
                                        {seat.isOwner && (
                                            <Chip size="small" label="房主" sx={{ height: 20, fontSize: 11, fontWeight: 800, bgcolor: "#e0f2fe", color: "#0369a1" }} />
                                        )}
                                        {typeMeta && (
                                            <Chip
                                                size="small"
                                                label={typeMeta.label}
                                                color={typeMeta.color}
                                                variant={seat.type === "offline" ? "filled" : "outlined"}
                                                sx={{ height: 20, fontSize: 11, fontWeight: 700 }}
                                            />
                                        )}
                                    </Stack>
                                )}

                                {/* 座位操作按钮 */}
                                <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
                                    {isSwapTarget && canManage && (
                                        <Button
                                            size="small"
                                            variant="contained"
                                            startIcon={<SwapHorizIcon />}
                                            disabled={busy}
                                            onClick={() => handleSwapClick(seatIdx)}
                                            sx={{ py: 0.35, fontSize: 12 }}
                                        >
                                            换到此位
                                        </Button>
                                    )}

                                    {!isSwapTarget && canManage && occupied && (
                                        <Button
                                            size="small"
                                            variant={isSwapSource ? "contained" : "outlined"}
                                            color={isSwapSource ? "primary" : "inherit"}
                                            startIcon={<SwapHorizIcon />}
                                            disabled={busy}
                                            onClick={() => handleSwapClick(seatIdx)}
                                            sx={{ py: 0.35, fontSize: 12, borderColor: "#cbd5e1" }}
                                        >
                                            {isSwapSource ? "取消换座" : "换座"}
                                        </Button>
                                    )}

                                    {!isSwapTarget && canManage && occupied && seat.isOffline && (
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            color="error"
                                            startIcon={<PersonOffOutlinedIcon />}
                                            disabled={busy}
                                            onClick={() => onRemoveOfflineSeat(seatIdx)}
                                            sx={{ py: 0.35, fontSize: 12 }}
                                        >
                                            删线下席
                                        </Button>
                                    )}

                                    {!isSwapTarget && canManage && occupied && !seat.isOffline && !seat.isOwner && (
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            color="error"
                                            startIcon={<PersonOffOutlinedIcon />}
                                            disabled={busy}
                                            onClick={() => onKickSeat(seatIdx)}
                                            sx={{ py: 0.35, fontSize: 12 }}
                                        >
                                            踢出
                                        </Button>
                                    )}

                                    {!isSwapTarget && !occupied && canManage && (
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            startIcon={<PersonAddAlt1OutlinedIcon />}
                                            disabled={busy}
                                            onClick={() => {
                                                setOfflineName("");
                                                setOfflineTargetSeat(seatIdx);
                                            }}
                                            sx={{ py: 0.35, fontSize: 12, color: style.accent, borderColor: style.accent }}
                                        >
                                            添加线下席位
                                        </Button>
                                    )}

                                    {!isSwapTarget && !occupied && canSitAsVisitor && (
                                        <Button
                                            size="small"
                                            variant="contained"
                                            disabled={busy}
                                            onClick={() => handleSitClick(seatIdx)}
                                            sx={{ py: 0.35, fontSize: 12, bgcolor: style.accent, "&:hover": { bgcolor: style.accent } }}
                                        >
                                            {me?.loggedIn ? "坐这个位置" : "输入昵称入座"}
                                        </Button>
                                    )}
                                </Stack>
                            </Paper>
                        );
                    })}
                </Stack>
            </Paper>
        );
    };

    return (
        <Stack spacing={2}>
            {/* 座位与分队区 */}
            <Paper elevation={0} sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 3, border: "1px solid #dfe7f0", bgcolor: "#ffffff" }}>
                <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={1} sx={{ mb: 1.25 }}>
                    <Box>
                        <Typography sx={{ fontWeight: 900, fontSize: 16, color: "#102033" }}>
                            {compact ? `第 ${nextRoundNumber} 局换座与准备` : "入座与分队"}
                        </Typography>
                        <Typography sx={{ fontSize: 12.5, color: "#66758a" }}>
                            已入座 {seatedCount}/4 人 · 同队两人坐在 1/3 号位或 2/4 号位
                        </Typography>
                    </Box>
                    {swapFrom !== null && (
                        <Chip
                            size="small"
                            color="primary"
                            label={`已选 ${swapFrom + 1} 号位，请点目标座位完成互换`}
                            onDelete={() => setSwapFrom(null)}
                        />
                    )}
                </Stack>

                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5 }}>
                    {renderTeamColumn(0, [0, 2])}
                    {renderTeamColumn(1, [1, 3])}
                </Box>

                {/* 游客丢失令牌：认领我的座位入口 */}
                {!me?.loggedIn && me?.seatIndex === null && guestSeats.length > 0 && room?.status !== "finished" && (
                    <Box
                        sx={{
                            mt: 1.5,
                            p: 1.25,
                            borderRadius: 2,
                            bgcolor: "#f8fafc",
                            border: "1px dashed #cbd5e1",
                            display: "flex",
                            flexDirection: { xs: "column", sm: "row" },
                            alignItems: { xs: "stretch", sm: "center" },
                            justifyContent: "space-between",
                            gap: 1,
                        }}
                    >
                        <Typography sx={{ fontSize: 12.5, color: "#475569" }}>
                            清了缓存或换了手机，找不到原来的游客座位？
                        </Typography>
                        <Button
                            size="small"
                            variant="outlined"
                            startIcon={<VerifiedUserOutlinedIcon />}
                            onClick={onOpenClaimDialog}
                            sx={{ flexShrink: 0 }}
                        >
                            认领我的座位
                        </Button>
                    </Box>
                )}

                {/* 房主开局按钮 */}
                {me?.canManage && (
                    <Box sx={{ mt: 2 }}>
                        <Button
                            fullWidth
                            size="large"
                            variant="contained"
                            startIcon={<PlayArrowIcon />}
                            disabled={busy || !room?.canStartRound}
                            onClick={onStartRound}
                            sx={{
                                py: 1.25,
                                fontSize: 15.5,
                                bgcolor: "#b45309",
                                "&:hover": { bgcolor: "#92400e" },
                            }}
                        >
                            {seatedCount < 4
                                ? `还差 ${4 - seatedCount} 人满座后开始第 ${nextRoundNumber} 局`
                                : `开始第 ${nextRoundNumber} 局（两队从 2 打起）`}
                        </Button>
                        {!room?.canStartRound && seatedCount === 4 && (
                            <Typography sx={{ mt: 0.75, fontSize: 12, color: "#b45309", textAlign: "center" }}>
                                当前存在待确认提案，处理完成后才能开新局。
                            </Typography>
                        )}
                    </Box>
                )}
            </Paper>

            {/* 邀请链接与本地二维码卡片 */}
            {room?.inviteCode && (
                <Paper elevation={0} sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 3, border: "1px solid #dfe7f0", bgcolor: "#ffffff" }}>
                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 1.25 }}>
                        <Box>
                            <Typography sx={{ fontWeight: 900, fontSize: 15, color: "#102033" }}>
                                邀请朋友加入
                            </Typography>
                            <Typography sx={{ fontSize: 12.5, color: "#66758a" }}>
                                微信发链接或面对面扫码，朋友无需注册填昵称就能一起记分。
                            </Typography>
                        </Box>
                        <Button
                            size="small"
                            variant="text"
                            startIcon={<QrCode2Icon />}
                            onClick={() => setShowQr(v => !v)}
                            sx={{ flexShrink: 0 }}
                        >
                            {showQr ? "收起码" : "显示二维码"}
                        </Button>
                    </Stack>

                    {showQr && (
                        <Box sx={{ display: "flex", justifyContent: "center", my: 1.5 }}>
                            <LocalQrCode value={inviteUrl} size={172} label="掼蛋记分桌邀请二维码" />
                        </Box>
                    )}

                    <Box
                        sx={{
                            p: 1,
                            borderRadius: 1.5,
                            bgcolor: "#f8fafc",
                            border: "1px solid #e2e8f0",
                            fontSize: 12,
                            color: "#334155",
                            fontFamily: "monospace",
                            wordBreak: "break-all",
                            mb: 1.25,
                        }}
                    >
                        {inviteUrl}
                    </Box>

                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        <Button
                            variant="contained"
                            startIcon={<ContentCopyIcon />}
                            onClick={onCopyInvite}
                            sx={{ flex: 1, minWidth: 140 }}
                        >
                            复制邀请链接
                        </Button>
                        {me?.canManage && (
                            <Button
                                variant="outlined"
                                color="warning"
                                startIcon={<RefreshIcon />}
                                disabled={busy}
                                onClick={() => setResetConfirmOpen(true)}
                            >
                                重置邀请链接
                            </Button>
                        )}
                    </Stack>
                </Paper>
            )}

            {/* 房主添加线下席位弹窗 */}
            <Dialog open={offlineTargetSeat !== null} onClose={() => setOfflineTargetSeat(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>
                    添加线下席位（{offlineTargetSeat !== null ? offlineTargetSeat + 1 : ""} 号位）
                </DialogTitle>
                <DialogContent>
                    <Stack spacing={1.5} sx={{ pt: 0.75 }}>
                        <Alert severity="info" sx={{ py: 0.5 }}>
                            适合没带手机或不想扫码的牌友。添加后每把提案将由房主自动代确认，审计记录会清晰标明「房主代确认」。
                        </Alert>
                        <TextField
                            autoFocus
                            fullWidth
                            size="small"
                            label="玩家昵称"
                            placeholder="例如：老李"
                            value={offlineName}
                            onChange={e => setOfflineName(e.target.value)}
                            inputProps={{ maxLength: 20 }}
                            onKeyDown={e => { if (e.key === "Enter") submitAddOffline(); }}
                        />
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setOfflineTargetSeat(null)}>取消</Button>
                    <Button
                        variant="contained"
                        disabled={!offlineName.trim() || busy}
                        onClick={submitAddOffline}
                        sx={{ bgcolor: "#b45309", "&:hover": { bgcolor: "#92400e" } }}
                    >
                        确认添加
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 游客输入昵称入座弹窗 */}
            <Dialog open={joinTargetSeat !== null} onClose={() => setJoinTargetSeat(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>
                    坐到 {joinTargetSeat !== null ? joinTargetSeat + 1 : ""} 号位（{joinTargetSeat !== null ? (joinTargetSeat % 2 === 0 ? "甲队" : "乙队") : ""}）
                </DialogTitle>
                <DialogContent>
                    <Stack spacing={1.5} sx={{ pt: 0.75 }}>
                        <Typography sx={{ fontSize: 13, color: "#66758a" }}>
                            不用注册账号，起个昵称就能入座参与记分与全桌确认。你的座位凭证会保存在本机浏览器。
                        </Typography>
                        <TextField
                            autoFocus
                            fullWidth
                            size="small"
                            label="你的昵称"
                            placeholder="例如：老王"
                            value={guestName}
                            onChange={e => setGuestName(e.target.value)}
                            inputProps={{ maxLength: 20 }}
                            onKeyDown={e => { if (e.key === "Enter") submitGuestJoin(); }}
                        />
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setJoinTargetSeat(null)}>取消</Button>
                    <Button
                        variant="contained"
                        disabled={!guestName.trim() || busy}
                        onClick={submitGuestJoin}
                    >
                        确认入座
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 重置邀请链接二次确认弹窗 */}
            <Dialog open={resetConfirmOpen} onClose={() => setResetConfirmOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>确认重置邀请链接？</DialogTitle>
                <DialogContent>
                    <Typography sx={{ fontSize: 13.5, color: "#475569", lineHeight: 1.7 }}>
                        重置后旧邀请链接和旧二维码会立即失效（打开提示不存在），已入座的牌友不受影响；需要把新链接重新发给未入座的朋友。
                    </Typography>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setResetConfirmOpen(false)}>取消</Button>
                    <Button
                        variant="contained"
                        color="warning"
                        disabled={busy}
                        onClick={() => {
                            setResetConfirmOpen(false);
                            onResetInvite();
                        }}
                    >
                        确认重置
                    </Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
}
