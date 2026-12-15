import { useCallback, useEffect, useState } from "react";
import {
    Alert,
    Avatar,
    Box,
    Button,
    Chip,
    CircularProgress,
    Collapse,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    IconButton,
    InputAdornment,
    List,
    ListItem,
    Paper,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import DevicesOutlinedIcon from "@mui/icons-material/DevicesOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import { api } from "../api/api";
import { formatLocalDateTime } from "../utils/dateTime";
import { parseUserAgent } from "../utils/userAgent";

const errorText = (error, fallback) => error?.response?.data?.error || fallback;

function SecuritySectionPaper({ title, description, action, children }) {
    return (
        <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
            <Stack
                direction={{ xs: "column", sm: "row" }}
                alignItems={{ xs: "flex-start", sm: "center" }}
                justifyContent="space-between"
                spacing={1.5}
                sx={{ px: { xs: 2, md: 3 }, py: 2.25, borderBottom: "1px solid #edf2f7" }}
            >
                <Box>
                    <Typography sx={{ color: "#102033", fontWeight: 900, fontSize: 18 }}>{title}</Typography>
                    {description && <Typography sx={{ mt: 0.5, color: "#66758a", fontSize: 14 }}>{description}</Typography>}
                </Box>
                {action && <Box sx={{ flexShrink: 0 }}>{action}</Box>}
            </Stack>
            <Box sx={{ p: { xs: 2, md: 3 } }}>{children}</Box>
        </Paper>
    );
}

export default function AccountSecurityPanel({ onPasswordChanged, onCurrentSessionRevoked }) {
    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showCurrentPassword, setShowCurrentPassword] = useState(false);
    const [showNewPassword, setShowNewPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    const [sessions, setSessions] = useState([]);
    const [loadingSessions, setLoadingSessions] = useState(true);
    const [expandedUa, setExpandedUa] = useState({});
    const [message, setMessage] = useState(null);
    const [savingPassword, setSavingPassword] = useState(false);
    const [revokingId, setRevokingId] = useState(null);
    const [revokingOthers, setRevokingOthers] = useState(false);
    const [confirmDialog, setConfirmDialog] = useState(null);

    const handleCurrentEnded = onCurrentSessionRevoked || onPasswordChanged;

    const loadSessions = useCallback(async () => {
        setLoadingSessions(true);
        try {
            const { data } = await api.getSessions();
            setSessions(Array.isArray(data) ? data : []);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "登录设备加载失败") });
        } finally {
            setLoadingSessions(false);
        }
    }, []);

    useEffect(() => {
        loadSessions();
    }, [loadSessions]);

    const passwordMismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;
    const canSubmitPassword = !savingPassword
        && Boolean(currentPassword)
        && newPassword.length >= 8
        && Boolean(confirmPassword)
        && !passwordMismatch;

    const handleChangePassword = async (event) => {
        event.preventDefault();
        if (!canSubmitPassword) return;
        setSavingPassword(true);
        setMessage(null);
        try {
            await api.changePassword(currentPassword, newPassword, confirmPassword);
            onPasswordChanged?.();
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "密码修改失败") });
        } finally {
            setSavingPassword(false);
        }
    };

    const otherSessionsCount = sessions.filter(session => !session.is_current).length;

    const confirmRevokeAction = async () => {
        if (!confirmDialog) return;
        if (confirmDialog.type === "others") {
            setRevokingOthers(true);
            setMessage(null);
            try {
                const { data } = await api.revokeOtherSessions();
                const revokedCount = Number(data?.revoked ?? otherSessionsCount);
                setConfirmDialog(null);
                await loadSessions();
                setMessage({
                    type: "success",
                    text: revokedCount > 0 ? `已退出 ${revokedCount} 台其他设备` : "当前没有其他有效登录设备",
                });
            } catch (error) {
                setConfirmDialog(null);
                setMessage({ type: "error", text: errorText(error, "退出其他设备失败") });
            } finally {
                setRevokingOthers(false);
            }
            return;
        }

        const targetSession = confirmDialog.session;
        if (!targetSession) return;
        setRevokingId(targetSession.id);
        setMessage(null);
        try {
            const { data } = await api.revokeSession(targetSession.id);
            setConfirmDialog(null);
            if (data?.revokedCurrent || targetSession.is_current) {
                handleCurrentEnded?.();
                return;
            }
            await loadSessions();
            setMessage({ type: "success", text: "所选登录设备已注销" });
        } catch (error) {
            setConfirmDialog(null);
            setMessage({ type: "error", text: errorText(error, "会话注销失败") });
        } finally {
            setRevokingId(null);
        }
    };

    const toggleUa = (sessionId) => {
        setExpandedUa(current => ({ ...current, [sessionId]: !current[sessionId] }));
    };

    return (
        <Stack spacing={2.5}>
            {message && (
                <Alert severity={message.type} onClose={() => setMessage(null)}>
                    {message.text}
                </Alert>
            )}

            <SecuritySectionPaper
                title="修改密码"
                description="修改成功后，所有设备都需要使用新密码重新登录。"
            >
                <Box component="form" noValidate onSubmit={handleChangePassword}>
                    <Stack spacing={2} sx={{ maxWidth: 560 }}>
                        <TextField
                            label="当前密码"
                            name="currentPassword"
                            type={showCurrentPassword ? "text" : "password"}
                            autoComplete="current-password"
                            value={currentPassword}
                            onChange={(event) => setCurrentPassword(event.target.value)}
                            InputProps={{
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            aria-label="切换当前密码可见性"
                                            onClick={() => setShowCurrentPassword(prev => !prev)}
                                            edge="end"
                                        >
                                            {showCurrentPassword ? <VisibilityOff /> : <Visibility />}
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            }}
                        />
                        <TextField
                            label="新密码"
                            name="newPassword"
                            type={showNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(event) => setNewPassword(event.target.value)}
                            helperText="至少 8 个字符"
                            InputProps={{
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            aria-label="切换新密码可见性"
                                            onClick={() => setShowNewPassword(prev => !prev)}
                                            edge="end"
                                        >
                                            {showNewPassword ? <VisibilityOff /> : <Visibility />}
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            }}
                        />
                        <TextField
                            label="确认新密码"
                            name="confirmPassword"
                            type={showConfirmPassword ? "text" : "password"}
                            autoComplete="new-password"
                            value={confirmPassword}
                            onChange={(event) => setConfirmPassword(event.target.value)}
                            error={passwordMismatch}
                            helperText={passwordMismatch ? "两次输入的新密码不一致" : undefined}
                            InputProps={{
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            aria-label="切换确认新密码可见性"
                                            onClick={() => setShowConfirmPassword(prev => !prev)}
                                            edge="end"
                                        >
                                            {showConfirmPassword ? <VisibilityOff /> : <Visibility />}
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            }}
                        />
                        <Button
                            type="submit"
                            variant="contained"
                            startIcon={<LockOutlinedIcon />}
                            disabled={!canSubmitPassword}
                            sx={{ alignSelf: "flex-start" }}
                        >
                            {savingPassword ? "修改中..." : "修改密码"}
                        </Button>
                    </Stack>
                </Box>
            </SecuritySectionPaper>

            <SecuritySectionPaper
                title={`登录设备（${sessions.length}）`}
                description="可以查看当前有效会话，并注销不再使用的设备。"
                action={(
                    <Button
                        variant="outlined"
                        color="error"
                        disabled={loadingSessions || revokingOthers || otherSessionsCount === 0}
                        onClick={() => setConfirmDialog({ type: "others", count: otherSessionsCount })}
                    >
                        {revokingOthers ? "退出中..." : "退出其他设备"}
                    </Button>
                )}
            >
                {loadingSessions ? (
                    <Box sx={{ py: 5, textAlign: "center" }}>
                        <CircularProgress size={28} />
                    </Box>
                ) : sessions.length === 0 ? (
                    <Typography sx={{ py: 4, textAlign: "center", color: "#8491a3" }}>
                        暂无有效登录设备
                    </Typography>
                ) : (
                    <List disablePadding>
                        {sessions.map((session, index) => {
                            const parsedUa = parseUserAgent(session.user_agent);
                            const uaOpen = Boolean(expandedUa[session.id]);
                            const isBusy = revokingId === session.id || revokingOthers;
                            return (
                                <ListItem
                                    key={session.id}
                                    divider={index < sessions.length - 1}
                                    sx={{
                                        px: 0,
                                        py: 2,
                                        display: "block",
                                    }}
                                >
                                    <Stack
                                        direction={{ xs: "column", sm: "row" }}
                                        alignItems={{ xs: "stretch", sm: "flex-start" }}
                                        justifyContent="space-between"
                                        spacing={1.5}
                                    >
                                        <Stack direction="row" spacing={1.5} alignItems="flex-start" sx={{ flex: 1, minWidth: 0 }}>
                                            <Avatar sx={{ bgcolor: "#eef6ff", color: "#177dff", flexShrink: 0 }}>
                                                <DevicesOutlinedIcon />
                                            </Avatar>
                                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                                                    <Typography sx={{ fontWeight: 800, color: "#102033", fontSize: 15 }}>
                                                        {parsedUa.summary}
                                                    </Typography>
                                                    {session.is_current && (
                                                        <Chip
                                                            size="small"
                                                            color="primary"
                                                            label="当前设备"
                                                            sx={{ height: 22, fontSize: 11, fontWeight: 800 }}
                                                        />
                                                    )}
                                                </Stack>
                                                <Stack
                                                    direction={{ xs: "column", md: "row" }}
                                                    spacing={{ xs: 0.35, md: 2 }}
                                                    sx={{ mt: 0.75, color: "#66758a" }}
                                                >
                                                    <Typography variant="caption">
                                                        最近活动：{formatLocalDateTime(session.last_seen_at)}
                                                    </Typography>
                                                    <Typography variant="caption">
                                                        登录时间：{formatLocalDateTime(session.created_at)}
                                                    </Typography>
                                                    <Typography variant="caption">
                                                        到期时间：{formatLocalDateTime(session.expires_at)}
                                                    </Typography>
                                                </Stack>
                                                {parsedUa.raw && (
                                                    <Box sx={{ mt: 0.75 }}>
                                                        <Button
                                                            size="small"
                                                            color="inherit"
                                                            onClick={() => toggleUa(session.id)}
                                                            endIcon={uaOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                                                            sx={{ px: 0, minWidth: 0, fontSize: 12, color: "#66758a" }}
                                                        >
                                                            {uaOpen ? "收起原始 UA" : "查看原始 UA"}
                                                        </Button>
                                                        <Collapse in={uaOpen} unmountOnExit>
                                                            <Box
                                                                sx={{
                                                                    mt: 0.75,
                                                                    p: 1.25,
                                                                    borderRadius: "6px",
                                                                    bgcolor: "#f8fafc",
                                                                    border: "1px solid #e5edf5",
                                                                    fontFamily: "monospace",
                                                                    fontSize: 12,
                                                                    color: "#475569",
                                                                    wordBreak: "break-all",
                                                                    overflowWrap: "anywhere",
                                                                }}
                                                            >
                                                                {parsedUa.raw}
                                                            </Box>
                                                        </Collapse>
                                                    </Box>
                                                )}
                                            </Box>
                                        </Stack>

                                        <Box sx={{ flexShrink: 0, alignSelf: { xs: "flex-end", sm: "center" } }}>
                                            <Button
                                                size="small"
                                                variant="outlined"
                                                color={session.is_current ? "error" : "inherit"}
                                                disabled={isBusy}
                                                onClick={() => setConfirmDialog({ type: "single", session })}
                                            >
                                                {session.is_current ? "退出当前设备" : "注销"}
                                            </Button>
                                        </Box>
                                    </Stack>
                                </ListItem>
                            );
                        })}
                    </List>
                )}
            </SecuritySectionPaper>

            <Dialog
                open={Boolean(confirmDialog)}
                onClose={() => !(revokingId || revokingOthers) && setConfirmDialog(null)}
                fullWidth
                maxWidth="xs"
            >
                <DialogTitle sx={{ fontWeight: 900 }}>
                    {confirmDialog?.type === "others"
                        ? "退出其他设备"
                        : confirmDialog?.session?.is_current
                            ? "退出当前设备"
                            : "注销登录设备"}
                </DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {confirmDialog?.type === "others"
                            ? `确认退出除当前设备外的其余 ${confirmDialog.count} 台登录设备吗？退出后这些设备需要重新登录。`
                            : confirmDialog?.session?.is_current
                                ? "确认退出当前设备的登录会话吗？退出后将返回登录页，需要重新登录。"
                                : `确认注销「${parseUserAgent(confirmDialog?.session?.user_agent).summary}」的登录会话吗？注销后该设备需要重新登录。`}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button
                        color="inherit"
                        disabled={Boolean(revokingId || revokingOthers)}
                        onClick={() => setConfirmDialog(null)}
                    >
                        取消
                    </Button>
                    <Button
                        color="error"
                        variant="contained"
                        disabled={Boolean(revokingId || revokingOthers)}
                        onClick={confirmRevokeAction}
                    >
                        {revokingId || revokingOthers ? "处理中..." : "确认"}
                    </Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
}
