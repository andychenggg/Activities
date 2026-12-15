import { useEffect, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Stack,
    Tab,
    Tabs,
    TextField,
    Typography,
} from "@mui/material";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import RefreshOutlinedIcon from "@mui/icons-material/RefreshOutlined";
import MahjongQrCode from "./MahjongQrCode";

function LinkPanel({
    linkType,
    token,
    canManage,
    onRotate,
    status,
}) {
    const [copied, setCopied] = useState(false);
    const [copyError, setCopyError] = useState("");
    const [confirmRotate, setConfirmRotate] = useState(false);
    const [rotating, setRotating] = useState(false);
    const [rotateError, setRotateError] = useState("");

    const url = token ? `${window.location.origin}/?mahjong=${encodeURIComponent(token)}` : "";
    const isInvite = linkType === "invite";
    const isSettled = status === "settled";

    const handleCopy = async () => {
        if (!url) return;
        setCopyError("");
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            setCopyError("自动复制失败，请长按输入框手动复制。");
        }
    };

    const handleRotate = async () => {
        if (!onRotate || rotating) return;
        setRotating(true);
        setRotateError("");
        try {
            await onRotate(linkType);
            setConfirmRotate(false);
        } catch (err) {
            setRotateError(err?.message || "重置链接失败，请稍后重试。");
        } finally {
            setRotating(false);
        }
    };

    return (
        <Stack spacing={1.75} sx={{ pt: 1 }}>
            <Box
                sx={{
                    p: 1.25,
                    borderRadius: 2,
                    bgcolor: isInvite ? "#faf5ff" : "#f0f9ff",
                    border: `1px solid ${isInvite ? "#ddd6fe" : "#bae6fd"}`,
                }}
            >
                <Typography sx={{ fontSize: 13, fontWeight: 900, color: isInvite ? "#5b21b6" : "#0369a1" }}>
                    {isInvite ? "玩家入座邀请链接（可入座、可记分确认）" : "观众只读看板链接（仅实时看账，不可改动）"}
                </Typography>
                <Typography sx={{ mt: 0.4, fontSize: 12.5, color: "#475569", lineHeight: 1.6 }}>
                    {isInvite
                        ? isSettled
                            ? "牌局已结算，打开此链接仅可查看终局战绩与平账方案；如房主重开牌局将恢复参与。"
                            : "牌友扫码或打开链接即可入座（已登录用户自动匹配账号，游客填昵称即可；开局后游客丢凭证也可在此认领座位）。"
                        : "适合发到群里或给旁观朋友扫码看实时筹码、逐把流水和终局平账方案，任何写入请求都会被服务端拒绝。"}
                </Typography>
            </Box>

            {url ? (
                <>
                    <Box sx={{ textAlign: "center" }}>
                        <MahjongQrCode value={url} size={188} />
                        <Typography sx={{ mt: 0.9, fontSize: 12, color: "#64748b" }}>
                            纯本地生成二维码 · 微信/相机直接扫码
                        </Typography>
                    </Box>

                    <TextField
                        size="small"
                        label={isInvite ? "邀请链接" : "只读看账链接"}
                        value={url}
                        InputProps={{ readOnly: true }}
                        onFocus={(e) => e.target.select()}
                        fullWidth
                    />

                    <Button
                        variant="contained"
                        startIcon={<ContentCopyOutlinedIcon />}
                        onClick={handleCopy}
                        sx={{ bgcolor: "#7c3aed", "&:hover": { bgcolor: "#6d28d9" } }}
                        fullWidth
                    >
                        {copied ? "链接已复制 ✓" : isInvite ? "复制邀请链接" : "复制只读链接"}
                    </Button>
                    {copyError && <Alert severity="warning">{copyError}</Alert>}
                </>
            ) : (
                <Alert severity="info">
                    该链接令牌仅保存在创建或上次重置它的浏览器中。
                    {canManage ? "如需在当前设备获取新链接与二维码，请点击下方「重置链接」。" : ""}
                </Alert>
            )}

            {canManage && (
                <Box sx={{ pt: 1, borderTop: "1px dashed #e2e8f0" }}>
                    {rotateError && <Alert severity="error" sx={{ mb: 1 }}>{rotateError}</Alert>}
                    {!confirmRotate ? (
                        <Button
                            size="small"
                            color="warning"
                            variant="outlined"
                            startIcon={<RefreshOutlinedIcon />}
                            onClick={() => setConfirmRotate(true)}
                            fullWidth
                        >
                            {url ? (isInvite ? "重置邀请链接" : "重置只读链接") : (isInvite ? "生成新的邀请链接" : "生成新的只读链接")}
                        </Button>
                    ) : (
                        <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#fffbeb", border: "1px solid #fde68a" }}>
                            <Typography sx={{ fontSize: 12.5, color: "#92400e", lineHeight: 1.6 }}>
                                重置后，旧的{isInvite ? "邀请" : "只读"}链接与二维码将立即失效
                                {isInvite ? "（已在座牌友不受影响）" : ""}。确认继续吗？
                            </Typography>
                            <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                                <Button size="small" variant="outlined" onClick={() => setConfirmRotate(false)} disabled={rotating} fullWidth>
                                    取消
                                </Button>
                                <Button size="small" variant="contained" color="warning" onClick={handleRotate} disabled={rotating} fullWidth>
                                    {rotating ? "重置中..." : "确认重置"}
                                </Button>
                            </Stack>
                        </Box>
                    )}
                </Box>
            )}
        </Stack>
    );
}

/**
 * 麻将牌桌双链接分享与本地二维码弹窗（对齐 PLAN §3、§8.2、AC-36）：
 * - A 模式（host_only）：只读看账链接 + 本地二维码 + 重置
 * - B 模式（multi_confirm）：Tab 切换「邀请链接」与「只读看账链接」，双链接均显示本地二维码并独立重置
 */
export default function MahjongShareDialog({
    open,
    onClose,
    recordMode = "host_only",
    status = "active",
    readonlyToken = "",
    inviteToken = "",
    canManage = false,
    onRotateLink,
    initialTab,
}) {
    const isMulti = recordMode === "multi_confirm";
    const defaultTab = initialTab || (isMulti ? "invite" : "readonly");
    const [tab, setTab] = useState(defaultTab);

    useEffect(() => {
        if (open) {
            setTab(initialTab || (isMulti ? "invite" : "readonly"));
        }
    }, [open, initialTab, isMulti]);

    const activeTab = isMulti ? tab : "readonly";

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullWidth
            maxWidth="xs"
            PaperProps={{ sx: { borderRadius: 2.5 } }}
        >
            <DialogTitle sx={{ fontWeight: 900, pb: isMulti ? 0.5 : 1 }}>
                分享链接与二维码
            </DialogTitle>
            <DialogContent>
                {isMulti && (
                    <Tabs
                        value={activeTab}
                        onChange={(_, val) => setTab(val)}
                        variant="fullWidth"
                        sx={{
                            borderBottom: "1px solid #e2e8f0",
                            "& .MuiTabs-indicator": { bgcolor: "#7c3aed" },
                            "& .MuiTab-root": { fontWeight: 800, minHeight: 42 },
                            "& .Mui-selected": { color: "#7c3aed !important" },
                        }}
                    >
                        <Tab value="invite" label="玩家邀请链接" />
                        <Tab value="readonly" label="只读看账链接" />
                    </Tabs>
                )}

                {activeTab === "invite" ? (
                    <LinkPanel
                        key="invite"
                        linkType="invite"
                        token={inviteToken}
                        canManage={canManage}
                        onRotate={onRotateLink}
                        status={status}
                    />
                ) : (
                    <LinkPanel
                        key="readonly"
                        linkType="readonly"
                        token={readonlyToken}
                        canManage={canManage}
                        onRotate={onRotateLink}
                        status={status}
                    />
                )}
            </DialogContent>
            <DialogActions sx={{ px: 2.5, pb: 2 }}>
                <Button onClick={onClose}>关闭</Button>
            </DialogActions>
        </Dialog>
    );
}
