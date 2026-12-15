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
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import EventSeatOutlinedIcon from "@mui/icons-material/EventSeatOutlined";
import ExitToAppOutlinedIcon from "@mui/icons-material/ExitToAppOutlined";
import HowToRegOutlinedIcon from "@mui/icons-material/HowToRegOutlined";
import PersonAddAltOutlinedIcon from "@mui/icons-material/PersonAddAltOutlined";
import PersonOffOutlinedIcon from "@mui/icons-material/PersonOffOutlined";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import QrCode2OutlinedIcon from "@mui/icons-material/QrCode2Outlined";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import MahjongQrCode from "./MahjongQrCode";
import { MahjongClaimBanner } from "./MahjongClaimBanner";
import { formatScore } from "../../utils/mahjongScore";

/**
 * B 模式（multi_confirm）waiting 阶段大厅（对齐 PLAN §3.1 / §6.2 / §8.2）：
 * - 展示 3 或 4 个固定座位槽位
 * - 已登录用户直接点击空座入座；游客填昵称入座（allow_guests=false 时提示仅登录可坐）
 * - 非房主已入座玩家支持 change_seat（换到空位）和 leave_seat（离座）
 * - 房主支持 add_offline_seat（添加线下席位）、remove_seat（移除非 0 号位含线下席位）、满座 start_game（开局并永久锁座）
 * - 展示本地邀请二维码 + 快捷打开双链接弹窗（邀请链接 & 只读看账链接）
 */
export default function MahjongLobby({
    snapshot,
    inviteToken = "",
    onOpenShareDialog,
    onJoinSeat,
    onCommand,
    onOpenClaimDialog,
    onApproveClaim,
    onRejectClaim,
}) {
    const [copied, setCopied] = useState(false);
    const [showQrInline, setShowQrInline] = useState(true);
    const [busyKey, setBusyKey] = useState("");
    const [localError, setLocalError] = useState("");

    // 游客入座昵称弹窗
    const [joinSeatIndex, setJoinSeatIndex] = useState(null);
    const [guestName, setGuestName] = useState("");

    // 房主添加线下席位弹窗
    const [offlineSeatIndex, setOfflineSeatIndex] = useState(null);
    const [offlineName, setOfflineName] = useState("");

    // 移除座位二次确认
    const [removeTarget, setRemoveTarget] = useState(null);

    const { game, viewer, players = [], logged_in: loggedIn, pending_claims: pendingClaims = [], my_claim: myClaim = null } = snapshot;
    const seatCount = game.seat_count;
    const playerBySeat = new Map(players.map((p) => [p.seat_index, p]));
    const slots = Array.from({ length: seatCount }, (_, idx) => ({
        seatIndex: idx,
        player: playerBySeat.get(idx) || null,
    }));

    const isOwner = viewer.can_manage;
    const isSeated = viewer.seat_index !== null && viewer.seat_index !== undefined;
    const isReadonly = viewer.kind === "readonly";
    const allFull = players.length >= seatCount;
    const guestPlayers = players.filter((p) => p.claimable);
    const inviteUrl = inviteToken ? `${window.location.origin}/?mahjong=${encodeURIComponent(inviteToken)}` : "";

    const runAction = async (key, fn) => {
        if (busyKey) return;
        setBusyKey(key);
        setLocalError("");
        try {
            await fn();
        } catch (err) {
            setLocalError(err?.response?.data?.error || err?.message || "操作失败，请稍后重试。");
        } finally {
            setBusyKey("");
        }
    };

    const handleCopyInvite = async () => {
        if (!inviteUrl) return;
        try {
            await navigator.clipboard.writeText(inviteUrl);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            onOpenShareDialog?.("invite");
        }
    };

    const handleClickSit = (seatIndex) => {
        if (loggedIn) {
            runAction(`sit-${seatIndex}`, () => onJoinSeat({ seatIndex, name: "" }));
        } else {
            setGuestName("");
            setLocalError("");
            setJoinSeatIndex(seatIndex);
        }
    };

    const handleConfirmGuestJoin = async () => {
        if (joinSeatIndex === null || !guestName.trim()) return;
        const idx = joinSeatIndex;
        const name = guestName.trim();
        await runAction(`sit-${idx}`, async () => {
            await onJoinSeat({ seatIndex: idx, name });
            setJoinSeatIndex(null);
            setGuestName("");
        });
    };

    const handleConfirmAddOffline = async () => {
        if (offlineSeatIndex === null || !offlineName.trim()) return;
        const idx = offlineSeatIndex;
        const name = offlineName.trim();
        await runAction("add-offline", async () => {
            await onCommand("add_offline_seat", { seatIndex: idx, name });
            setOfflineSeatIndex(null);
            setOfflineName("");
        });
    };

    const handleConfirmRemove = async () => {
        if (!removeTarget) return;
        const idx = removeTarget.seat_index;
        await runAction(`remove-${idx}`, async () => {
            await onCommand("remove_seat", { seatIndex: idx });
            setRemoveTarget(null);
        });
    };

    const firstEmptyIndex = slots.find((s) => !s.player)?.seatIndex ?? null;

    return (
        <Stack spacing={2}>
            {localError && <Alert severity="error" onClose={() => setLocalError("")}>{localError}</Alert>}

            {/* 大厅状态摘要 */}
            <Paper elevation={0} sx={{ p: 1.75, borderRadius: 2.5, border: "1px solid #ddd6fe", bgcolor: "#faf5ff" }}>
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} flexWrap="wrap" useFlexGap>
                    <Box>
                        <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#6d28d9" }}>
                            多人核对大厅 · 已入座 {players.length}/{seatCount} 人
                        </Typography>
                        <Typography sx={{ mt: 0.35, fontSize: 15, fontWeight: 900, color: "#102033" }}>
                            统一初始带入 {formatScore(game.initial_buy_in)} 分 / 人（纯整数分 · 不算钱）
                        </Typography>
                    </Box>
                    <Chip
                        size="small"
                        label={`${seatCount} 人桌`}
                        sx={{ bgcolor: "#7c3aed", color: "#fff", fontWeight: 900 }}
                    />
                </Stack>
                <Typography sx={{ mt: 0.75, fontSize: 12.5, color: "#52657c", lineHeight: 1.6 }}>
                    坐满后由房主点击「开始记分」并永久锁定座位。没带手机的牌友可由房主添加到空位作为「线下席位」，提案时自动由房主代确认并留痕。
                </Typography>
            </Paper>

            {/* 游客开关关闭提示 */}
            {!isReadonly && !isSeated && !loggedIn && !game.allow_guests && (
                <Alert severity="info" sx={{ borderRadius: 2 }}>
                    房主设置了「仅登录用户可入座」。请先登录 ScoreHub 账号再打开此链接即可入座，当前可观战。
                </Alert>
            )}

            {/* 房主待审批认领 */}
            {isOwner && (
                <MahjongClaimBanner
                    seatClaims={pendingClaims}
                    players={players}
                    onApprove={onApproveClaim}
                    onReject={onRejectClaim}
                />
            )}

            {/* 游客大厅待审批认领状态 */}
            {!isReadonly && !isSeated && myClaim?.status === "pending" && (
                <Alert severity="info" sx={{ borderRadius: 2 }}>
                    你已申请认领 {myClaim.seat_index + 1} 号位（{myClaim.seat_name || ""}），等待房主批准…
                </Alert>
            )}
            {!isReadonly && !isSeated && myClaim?.status === "rejected" && (
                <Alert severity="warning" sx={{ borderRadius: 2 }}>
                    你的认领申请已被房主拒绝{myClaim.reject_reason ? `（原因：${myClaim.reject_reason}）` : ""}，核实后可重新申请。
                </Alert>
            )}

            {/* 座位网格 */}
            <Box>
                <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
                    <Typography sx={{ fontSize: 15, fontWeight: 900, color: "#102033" }}>
                        选择座位入座
                    </Typography>
                    {isOwner && firstEmptyIndex !== null && (
                        <Button
                            size="small"
                            variant="outlined"
                            startIcon={<PersonAddAltOutlinedIcon />}
                            onClick={() => {
                                setOfflineName("");
                                setOfflineSeatIndex(firstEmptyIndex);
                            }}
                            sx={{ borderColor: "#cbd5e1", color: "#33445a" }}
                        >
                            加线下席位
                        </Button>
                    )}
                </Stack>

                <Box
                    sx={{
                        display: "grid",
                        gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: seatCount === 3 ? "repeat(3, minmax(0, 1fr))" : "repeat(2, minmax(0, 1fr))" },
                        gap: 1.25,
                    }}
                >
                    {slots.map(({ seatIndex, player }) => {
                        const isEmpty = !player;
                        const canSitHere = isEmpty && !isReadonly && !isSeated && viewer.can_join;
                        const canMoveHere = isEmpty && !isReadonly && isSeated && !isOwner;
                        return (
                            <Paper
                                key={seatIndex}
                                elevation={0}
                                sx={{
                                    p: 1.4,
                                    borderRadius: 2.5,
                                    border: player?.is_me ? "1.5px solid #7c3aed" : "1px solid #dfe7f0",
                                    bgcolor: player?.is_me ? "#faf5ff" : isEmpty ? "#f8fafc" : "#ffffff",
                                    display: "flex",
                                    flexDirection: "column",
                                    justifyContent: "space-between",
                                    minHeight: 132,
                                }}
                            >
                                <Box>
                                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={0.5}>
                                        <Typography sx={{ fontSize: 12, fontWeight: 800, color: "#64748b" }}>
                                            {seatIndex + 1} 号位
                                        </Typography>
                                        <Stack direction="row" spacing={0.35} flexWrap="wrap" justifyContent="flex-end" useFlexGap>
                                            {player?.is_owner && (
                                                <Chip size="small" label="房主" sx={{ height: 19, fontSize: 10, fontWeight: 800, bgcolor: "#ede9fe", color: "#5b21b6", "& .MuiChip-label": { px: 0.65 } }} />
                                            )}
                                            {player?.is_me && (
                                                <Chip size="small" label="我" sx={{ height: 19, fontSize: 10, fontWeight: 800, bgcolor: "#dbeafe", color: "#1d4ed8", "& .MuiChip-label": { px: 0.65 } }} />
                                            )}
                                            {player?.is_offline_seat && (
                                                <Chip size="small" label="线下席位" sx={{ height: 19, fontSize: 10, fontWeight: 800, bgcolor: "#e2e8f0", color: "#475569", "& .MuiChip-label": { px: 0.65 } }} />
                                            )}
                                            {player && !player.is_owner && !player.is_offline_seat && player.is_guest && (
                                                <Chip size="small" label="游客" sx={{ height: 19, fontSize: 10, fontWeight: 700, bgcolor: "#f1f5f9", color: "#64748b", "& .MuiChip-label": { px: 0.65 } }} />
                                            )}
                                        </Stack>
                                    </Stack>

                                    <Typography
                                        noWrap
                                        sx={{ mt: 1, fontSize: 15.5, fontWeight: 900, color: isEmpty ? "#94a3b8" : "#102033" }}
                                    >
                                        {isEmpty ? "空座位" : player.name}
                                    </Typography>
                                    <Typography sx={{ mt: 0.25, fontSize: 12, color: "#64748b" }}>
                                        {isEmpty
                                            ? "等待牌友加入"
                                            : player.is_offline_seat
                                                ? "无设备 · 提案自动由房主代确认"
                                                : `初始带入 ${formatScore(player.initial_buy_in)} 分`}
                                    </Typography>
                                </Box>

                                <Stack direction="row" spacing={0.6} sx={{ mt: 1.2 }} flexWrap="wrap" useFlexGap>
                                    {canSitHere && (
                                        <Button
                                            size="small"
                                            variant="contained"
                                            startIcon={<EventSeatOutlinedIcon sx={{ fontSize: 15 }} />}
                                            disabled={Boolean(busyKey)}
                                            onClick={() => handleClickSit(seatIndex)}
                                            sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" }, flex: 1, minHeight: 30, fontSize: 12 }}
                                        >
                                            坐下
                                        </Button>
                                    )}
                                    {canMoveHere && (
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            startIcon={<SwapHorizIcon sx={{ fontSize: 15 }} />}
                                            disabled={Boolean(busyKey)}
                                            onClick={() => runAction(`move-${seatIndex}`, () => onCommand("change_seat", { seatIndex }))}
                                            sx={{ flex: 1, minHeight: 30, fontSize: 12, borderColor: "#c4b5fd", color: "#5b21b6" }}
                                        >
                                            换到此座
                                        </Button>
                                    )}
                                    {isEmpty && isOwner && (
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            disabled={Boolean(busyKey)}
                                            onClick={() => {
                                                setOfflineName("");
                                                setOfflineSeatIndex(seatIndex);
                                            }}
                                            sx={{ flex: 1, minHeight: 30, fontSize: 11.5, borderColor: "#cbd5e1", color: "#33445a" }}
                                        >
                                            + 线下席位
                                        </Button>
                                    )}
                                    {!isEmpty && player.is_me && !player.is_owner && !isReadonly && (
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            color="inherit"
                                            startIcon={<ExitToAppOutlinedIcon sx={{ fontSize: 15 }} />}
                                            disabled={Boolean(busyKey)}
                                            onClick={() => runAction("leave", () => onCommand("leave_seat", {}))}
                                            sx={{ flex: 1, minHeight: 28, fontSize: 11.5, borderColor: "#cbd5e1", color: "#475569" }}
                                        >
                                            离座
                                        </Button>
                                    )}
                                    {!isEmpty && isOwner && !player.is_owner && (
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            color="error"
                                            startIcon={<PersonOffOutlinedIcon sx={{ fontSize: 15 }} />}
                                            disabled={Boolean(busyKey)}
                                            onClick={() => setRemoveTarget(player)}
                                            sx={{ flex: 1, minHeight: 28, fontSize: 11.5 }}
                                        >
                                            {player.is_offline_seat ? "删除线下席位" : "移出"}
                                        </Button>
                                    )}
                                </Stack>
                            </Paper>
                        );
                    })}
                </Box>
            </Box>

            {/* 游客丢失令牌认领入口（大厅阶段若已占游客座亦可认领） */}
            {!isReadonly && !isSeated && !loggedIn && guestPlayers.length > 0 && onOpenClaimDialog && (
                <Paper elevation={0} sx={{ p: 1.4, borderRadius: 2.5, border: "1px solid #e2e8f0", bgcolor: "#ffffff" }}>
                    <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "center" }} justifyContent="space-between" spacing={1}>
                        <Typography sx={{ fontSize: 12.5, color: "#475569" }}>
                            已经入座过但换手机或清缓存丢了凭证？
                        </Typography>
                        <Button
                            size="small"
                            variant="outlined"
                            startIcon={<HowToRegOutlinedIcon />}
                            onClick={onOpenClaimDialog}
                            sx={{ flexShrink: 0, borderColor: "#7c3aed", color: "#7c3aed" }}
                        >
                            认领我的座位
                        </Button>
                    </Stack>
                </Paper>
            )}

            {/* 房主/邀请本地二维码卡片 */}
            {!isReadonly && (inviteUrl || isOwner) && (
                <Paper elevation={0} sx={{ p: 1.6, borderRadius: 2.5, border: "1px solid #dfe7f0", bgcolor: "#ffffff" }}>
                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={0.75}>
                        <Typography sx={{ fontWeight: 900, fontSize: 14, color: "#102033", whiteSpace: "nowrap" }}>
                            扫码入座二维码
                        </Typography>
                        <Stack direction="row" spacing={0.25} sx={{ flexShrink: 0 }}>
                            {inviteUrl && (
                                <Button
                                    size="small"
                                    startIcon={<QrCode2OutlinedIcon />}
                                    onClick={() => setShowQrInline((v) => !v)}
                                    sx={{ color: "#6d28d9", whiteSpace: "nowrap", minWidth: 0, px: 0.75 }}
                                >
                                    {showQrInline ? "隐藏" : "显示"}
                                </Button>
                            )}
                            <Button
                                size="small"
                                onClick={() => onOpenShareDialog?.("invite")}
                                sx={{ color: "#475569", whiteSpace: "nowrap", minWidth: 0, px: 0.75 }}
                            >
                                邀请 / 只读链接
                            </Button>
                        </Stack>
                    </Stack>

                    {inviteUrl ? (
                        <>
                            {showQrInline && (
                                <Box sx={{ mt: 1.5, textAlign: "center" }}>
                                    <MahjongQrCode value={inviteUrl} size={172} />
                                </Box>
                            )}
                            <Button
                                variant="outlined"
                                startIcon={<ContentCopyOutlinedIcon />}
                                onClick={handleCopyInvite}
                                fullWidth
                                sx={{ mt: 1.5, borderColor: "#c4b5fd", color: "#5b21b6" }}
                            >
                                {copied ? "邀请链接已复制 ✓" : "复制玩家邀请链接"}
                            </Button>
                        </>
                    ) : (
                        <Button
                            variant="outlined"
                            startIcon={<QrCode2OutlinedIcon />}
                            onClick={() => onOpenShareDialog?.("invite")}
                            fullWidth
                            sx={{ mt: 1.25 }}
                        >
                            打开分享弹窗（可重置生成新链接与二维码）
                        </Button>
                    )}
                </Paper>
            )}

            {/* 房主开局按钮 */}
            {isOwner ? (
                <Paper elevation={0} sx={{ p: 1.6, borderRadius: 2.5, border: "1px solid #dfe7f0", bgcolor: "#ffffff" }}>
                    <Button
                        variant="contained"
                        size="large"
                        fullWidth
                        startIcon={<PlayArrowRoundedIcon />}
                        disabled={!allFull || Boolean(busyKey)}
                        onClick={() => runAction("start", () => onCommand("start_game", {}))}
                        sx={{
                            py: 1.2,
                            fontSize: 15.5,
                            bgcolor: "#7c3aed",
                            "&:hover": { bgcolor: "#6d28d9" },
                        }}
                    >
                        {busyKey === "start"
                            ? "开局中..."
                            : allFull
                                ? "开始记分（永久锁定座位）"
                                : `还差 ${seatCount - players.length} 人入座后可开局`}
                    </Button>
                    <Typography sx={{ mt: 0.75, fontSize: 12, color: "#64748b", textAlign: "center" }}>
                        开局后禁止换座或中途换人，全员初始筹码统一为 {formatScore(game.initial_buy_in)} 分。
                    </Typography>
                </Paper>
            ) : (
                <Paper elevation={0} sx={{ p: 1.5, borderRadius: 2.5, border: "1px dashed #cbd5e1", bgcolor: "#f8fafc", textAlign: "center" }}>
                    <Typography sx={{ fontSize: 13, fontWeight: 700, color: "#52657c" }}>
                        {isReadonly
                            ? `当前为只读看板（已入座 ${players.length}/${seatCount} 人），等待房主开局…`
                            : isSeated
                                ? allFull ? "全桌已坐满，等待房主点击「开始记分」…" : `你已入座，还差 ${seatCount - players.length} 人入座…`
                                : "请选择上方空位坐下，坐满后由房主开局。"}
                    </Typography>
                </Paper>
            )}

            {/* 游客入座弹窗 */}
            <Dialog open={joinSeatIndex !== null} onClose={() => !busyKey && setJoinSeatIndex(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>
                    坐到 {joinSeatIndex !== null ? joinSeatIndex + 1 : ""} 号位
                </DialogTitle>
                <DialogContent>
                    <Stack spacing={1.5} sx={{ pt: 0.5 }}>
                        <Typography sx={{ fontSize: 13, color: "#64748b" }}>
                            不用注册账号，起个昵称就能入座记分。你的游客身份会保存在当前浏览器，换设备可向房主申请认领。
                        </Typography>
                        <TextField
                            autoFocus
                            label="你的昵称"
                            placeholder="例如：阿明"
                            value={guestName}
                            onChange={(e) => setGuestName(e.target.value)}
                            inputProps={{ maxLength: 20 }}
                            onKeyDown={(e) => { if (e.key === "Enter" && guestName.trim()) handleConfirmGuestJoin(); }}
                            fullWidth
                        />
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setJoinSeatIndex(null)} disabled={Boolean(busyKey)}>取消</Button>
                    <Button
                        variant="contained"
                        disabled={!guestName.trim() || Boolean(busyKey)}
                        onClick={handleConfirmGuestJoin}
                        sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                    >
                        {busyKey ? "入座中..." : "确认坐下"}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 房主添加线下席位弹窗 */}
            <Dialog open={offlineSeatIndex !== null} onClose={() => !busyKey && setOfflineSeatIndex(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>
                    在 {offlineSeatIndex !== null ? offlineSeatIndex + 1 : ""} 号位添加线下席位
                </DialogTitle>
                <DialogContent>
                    <Stack spacing={1.5} sx={{ pt: 0.5 }}>
                        <Typography sx={{ fontSize: 13, color: "#64748b", lineHeight: 1.65 }}>
                            适合没带手机的牌友：只需填写昵称（不能与已有座位重名）。开局后每次创建提案，该席位会自动由房主代确认，原因记为「线下席位」并写入审计记录。
                        </Typography>
                        <TextField
                            autoFocus
                            label="线下席位昵称"
                            placeholder="例如：老王"
                            value={offlineName}
                            onChange={(e) => setOfflineName(e.target.value)}
                            inputProps={{ maxLength: 20 }}
                            onKeyDown={(e) => { if (e.key === "Enter" && offlineName.trim()) handleConfirmAddOffline(); }}
                            fullWidth
                        />
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setOfflineSeatIndex(null)} disabled={Boolean(busyKey)}>取消</Button>
                    <Button
                        variant="contained"
                        disabled={!offlineName.trim() || Boolean(busyKey)}
                        onClick={handleConfirmAddOffline}
                        sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                    >
                        {busyKey === "add-offline" ? "添加中..." : "确认添加"}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* 移除座位确认 */}
            <Dialog open={Boolean(removeTarget)} onClose={() => !busyKey && setRemoveTarget(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>
                    {removeTarget?.is_offline_seat ? "删除线下席位" : "移出该座位玩家"}
                </DialogTitle>
                <DialogContent>
                    <Typography sx={{ fontSize: 13.5, color: "#33445a" }}>
                        确定将 <strong>{removeTarget ? `${removeTarget.seat_index + 1} 号位 · ${removeTarget.name}` : ""}</strong> 移出当前座位吗？
                    </Typography>
                </DialogContent>
                <DialogActions sx={{ px: 2.5, pb: 2 }}>
                    <Button onClick={() => setRemoveTarget(null)} disabled={Boolean(busyKey)}>取消</Button>
                    <Button variant="contained" color="error" onClick={handleConfirmRemove} disabled={Boolean(busyKey)}>
                        {busyKey ? "处理中..." : "确认移出"}
                    </Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
}
