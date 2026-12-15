import { useCallback, useEffect, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Collapse,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    FormControl,
    IconButton,
    InputAdornment,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Stack,
    Tab,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Tabs,
    TextField,
    Typography,
} from "@mui/material";
import AdminPanelSettingsOutlinedIcon from "@mui/icons-material/AdminPanelSettingsOutlined";
import ConfirmationNumberOutlinedIcon from "@mui/icons-material/ConfirmationNumberOutlined";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";
import LinkIcon from "@mui/icons-material/Link";
import LogoutIcon from "@mui/icons-material/Logout";
import PersonAddAlt1Icon from "@mui/icons-material/PersonAddAlt1";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import SearchIcon from "@mui/icons-material/Search";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { api } from "../api/api";
import AccountSecurityPanel from "../components/AccountSecurityPanel";
import { formatLocalDateTime } from "../utils/dateTime";
import {
    INVITE_STATUS_META,
    buildExpiryIso,
    copyToClipboard,
    formatInviteDateTime,
    inviteShareUrl,
    localDateInputMin,
    quotaSourceLabel,
} from "../utils/invites";
import { formatMembershipTime, isActiveMember, membershipDescription, membershipTitle } from "../utils/membership";

const MAX_NICKNAME_LENGTH = 20;
const errorText = (error, fallback) => error?.response?.data?.error || fallback;
const auditLabels = {
    "admin.membership_activated": "开通会员",
    "admin.membership_updated": "调整会员",
    "admin.membership_revoked": "取消会员",
    "admin.user_created": "管理员创建用户",
    "admin.password_reset": "管理员重置密码",
    "admin.sessions_revoked": "管理员强制下线",
    "admin.invite_created": "管理员创建邀请码",
    "admin.invite_revoked": "管理员撤销邀请码",
    "admin.invite_quota_updated": "调整用户邀请额度",
    "invite.created": "用户创建邀请码",
    "invite.revoked": "用户撤销邀请码",
    "user.registered_with_invite": "邀请码注册新用户",
    "user.password_changed": "用户修改密码",
};

function normalizeAuditResponse(data, fallbackPage = 1, fallbackLimit = 20) {
    if (Array.isArray(data)) {
        return {
            items: data,
            page: 1,
            limit: data.length || fallbackLimit,
            total: data.length,
            totalPages: 1,
        };
    }
    return {
        items: Array.isArray(data?.items) ? data.items : [],
        page: Number(data?.page || fallbackPage),
        limit: Number(data?.limit || fallbackLimit),
        total: Number(data?.total ?? 0),
        totalPages: Math.max(1, Number(data?.totalPages || 1)),
    };
}

function parseMetadata(raw) {
    if (!raw) return null;
    if (typeof raw === "object") return raw;
    if (typeof raw === "string") {
        try {
            return JSON.parse(raw);
        } catch {
            return null;
        }
    }
    return null;
}

function formatAuditMetadata(log) {
    const meta = parseMetadata(log?.metadata);
    if (!meta || typeof meta !== "object") return "";
    const action = log.action;

    if (action === "admin.sessions_revoked") {
        return `强制下线 ${meta.revoked ?? 0} 台登录设备`;
    }
    if (action === "admin.membership_activated" || action === "admin.membership_updated" || action === "admin.membership_revoked") {
        const beforeText = meta.before ? membershipTitle(meta.before) : null;
        const afterText = meta.after ? `${membershipTitle(meta.after)}${meta.after?.expires_at && meta.after?.kind !== "lifetime" ? `（至 ${formatMembershipTime(meta.after.expires_at)}）` : ""}` : null;
        if (beforeText && afterText) return `会员状态：${beforeText} → ${afterText}`;
        if (afterText) return `当前状态：${afterText}`;
    }
    if (action === "admin.invite_quota_updated") {
        const beforeQuota = meta.before?.effective_quota;
        const afterQuota = meta.after?.effective_quota;
        const afterOverride = meta.after?.quota_override;
        if (beforeQuota !== undefined && afterQuota !== undefined) {
            return `邀请总额度：${beforeQuota} → ${afterQuota} 人（${afterOverride === null ? "默认规则" : "自定义覆盖"}）`;
        }
    }
    if (action === "admin.invite_created" || action === "invite.created") {
        const code = meta.formatted_code || meta.code;
        const uses = meta.maxUses === null ? "不限次数" : meta.maxUses !== undefined ? `${meta.maxUses} 次` : "";
        const parts = [code ? `邀请码 ${code}` : "", uses, meta.note ? `备注：${meta.note}` : ""].filter(Boolean);
        if (parts.length) return parts.join(" · ");
    }
    if (action === "admin.invite_revoked" || action === "invite.revoked") {
        const code = meta.formatted_code || meta.code;
        const used = meta.usedCount !== undefined ? `已用 ${meta.usedCount}/${meta.maxUses === null ? "不限" : meta.maxUses}` : "";
        const parts = [code ? `邀请码 ${code}` : "", used].filter(Boolean);
        if (parts.length) return parts.join(" · ");
    }
    if (action === "user.registered_with_invite") {
        const code = meta.formatted_code || meta.code;
        const parts = [code ? `使用邀请码 ${code}` : "", meta.autoFriended ? "已自动互加好友" : ""].filter(Boolean);
        if (parts.length) return parts.join(" · ");
    }

    const entries = Object.entries(meta)
        .filter(([, value]) => value !== null && value !== undefined && typeof value !== "object")
        .slice(0, 4)
        .map(([key, value]) => `${key}: ${String(value)}`);
    return entries.join(" · ");
}

function InviteStatusChip({ status }) {
    const meta = INVITE_STATUS_META[status] || INVITE_STATUS_META.revoked;
    return (
        <Chip
            size="small"
            label={meta.label}
            sx={{
                color: meta.color,
                bgcolor: meta.bgcolor,
                border: `1px solid ${meta.border}`,
                fontWeight: 800,
            }}
        />
    );
}

function MembershipChip({ membership, role }) {
    if (role === "admin") return <Chip size="small" label="不适用" sx={{ fontWeight: 800 }} />;
    const active = isActiveMember(membership);
    return (
        <Chip
            size="small"
            icon={active ? <WorkspacePremiumOutlinedIcon /> : undefined}
            label={membershipTitle(membership)}
            sx={active ? {
                color: "#5b3a00",
                bgcolor: "#fff3c4",
                border: "1px solid #edc45b",
                fontWeight: 900,
                "& .MuiChip-icon": { color: "#9a6500" },
            } : { fontWeight: 800 }}
        />
    );
}

function dateEndIso(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day, 23, 59, 59, 999);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function localDateInputValue(date = new Date()) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000);
    return local.toISOString().slice(0, 10);
}

function StatTile({ label, value, accent = "#177dff" }) {
    return (
        <Paper elevation={0} sx={{ p: 2.25, border: "1px solid #dfe7f0", borderRadius: "8px", borderTop: `3px solid ${accent}` }}>
            <Typography sx={{ color: "#8491a3", fontSize: 13, fontWeight: 700 }}>{label}</Typography>
            <Typography sx={{ mt: 0.65, color: "#102033", fontSize: 26, fontWeight: 950 }}>{value ?? 0}</Typography>
        </Paper>
    );
}

function AdminMySecurity({ userInfo, onProfileUpdated, onPasswordChanged, onCurrentSessionRevoked }) {
    const [profile, setProfile] = useState(null);
    const [nickname, setNickname] = useState(userInfo?.nickname || userInfo?.username || "");
    const [loadingProfile, setLoadingProfile] = useState(true);
    const [savingNickname, setSavingNickname] = useState(false);
    const [profileMessage, setProfileMessage] = useState(null);

    useEffect(() => {
        let active = true;
        api.getProfile()
            .then(({ data }) => {
                if (!active) return;
                setProfile(data);
                setNickname(data.nickname || data.username);
            })
            .catch(() => active && setProfileMessage({ type: "error", text: "个人资料加载失败" }))
            .finally(() => active && setLoadingProfile(false));
        return () => { active = false; };
    }, []);

    const currentNickname = profile?.nickname || userInfo?.nickname || "";
    const trimmedNickname = nickname.trim();
    const nicknameLength = Array.from(trimmedNickname).length;
    const nicknameTooLong = nicknameLength > MAX_NICKNAME_LENGTH;

    const saveNickname = async (event) => {
        event.preventDefault();
        if (savingNickname || !trimmedNickname || nicknameTooLong || trimmedNickname === currentNickname) return;
        setSavingNickname(true);
        setProfileMessage(null);
        try {
            const { data } = await api.updateProfile(trimmedNickname);
            setProfile(current => (current ? { ...current, nickname: data.nickname } : { username: userInfo?.username, nickname: data.nickname }));
            setNickname(data.nickname);
            onProfileUpdated?.(data.nickname);
            setProfileMessage({ type: "success", text: "管理员昵称已更新" });
        } catch (error) {
            setProfileMessage({ type: "error", text: errorText(error, "昵称更新失败") });
        } finally {
            setSavingNickname(false);
        }
    };

    return (
        <Stack spacing={2.5}>
            <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
                <Box sx={{ px: { xs: 2, md: 3 }, py: 2.25, borderBottom: "1px solid #edf2f7" }}>
                    <Typography sx={{ color: "#102033", fontWeight: 900, fontSize: 18 }}>我的昵称</Typography>
                    <Typography sx={{ mt: 0.5, color: "#66758a", fontSize: 14 }}>
                        修改当前管理员账号的展示昵称（1-20 个字符），顶栏和审计日志操作人名称会同步更新。
                    </Typography>
                </Box>
                <Box sx={{ p: { xs: 2, md: 3 } }}>
                    {profileMessage && (
                        <Alert severity={profileMessage.type} onClose={() => setProfileMessage(null)} sx={{ mb: 2 }}>
                            {profileMessage.text}
                        </Alert>
                    )}
                    {loadingProfile ? (
                        <Box sx={{ py: 3, textAlign: "center" }}><CircularProgress size={26} /></Box>
                    ) : (
                        <Box component="form" noValidate onSubmit={saveNickname}>
                            <Stack spacing={2} sx={{ maxWidth: 560 }}>
                                <TextField
                                    label="用户名"
                                    value={profile?.username || userInfo?.username || ""}
                                    disabled
                                    helperText="用户名不可更改"
                                />
                                <TextField
                                    label="昵称"
                                    value={nickname}
                                    onChange={(event) => setNickname(event.target.value)}
                                    error={nicknameTooLong}
                                    helperText={nicknameTooLong
                                        ? `已超出上限（${nicknameLength}/${MAX_NICKNAME_LENGTH}，全站与牌桌统一最多 ${MAX_NICKNAME_LENGTH} 字）`
                                        : `${nicknameLength}/${MAX_NICKNAME_LENGTH}`}
                                />
                                <Button
                                    type="submit"
                                    variant="contained"
                                    disabled={savingNickname || !trimmedNickname || nicknameTooLong || trimmedNickname === currentNickname}
                                    sx={{ alignSelf: "flex-start" }}
                                >
                                    {savingNickname ? "保存中..." : "保存昵称"}
                                </Button>
                            </Stack>
                        </Box>
                    )}
                </Box>
            </Paper>

            <AccountSecurityPanel
                onPasswordChanged={onPasswordChanged}
                onCurrentSessionRevoked={onCurrentSessionRevoked}
            />
        </Stack>
    );
}

export default function Admin({
    userInfo,
    onProfileUpdated,
    onPasswordChanged,
    onCurrentSessionRevoked,
}) {
    const [tab, setTab] = useState("overview");
    const [stats, setStats] = useState(null);
    const [auditLogs, setAuditLogs] = useState({ items: [], page: 1, limit: 20, total: 0, totalPages: 1 });
    const [auditAction, setAuditAction] = useState("");
    const [auditQuery, setAuditQuery] = useState("");
    const [auditLoading, setAuditLoading] = useState(false);

    const [users, setUsers] = useState({ items: [], page: 1, total: 0, totalPages: 1 });
    const [query, setQuery] = useState("");
    const [role, setRole] = useState("");
    const [membership, setMembership] = useState("");
    const [selectedUser, setSelectedUser] = useState(null);
    const [customExpiry, setCustomExpiry] = useState("");
    const [membershipSaving, setMembershipSaving] = useState(false);
    const [membershipMessage, setMembershipMessage] = useState(null);
    const [confirmRevoke, setConfirmRevoke] = useState(false);
    const [confirmKickSessions, setConfirmKickSessions] = useState(false);
    const [revokingUserSessions, setRevokingUserSessions] = useState(false);
    const [message, setMessage] = useState(null);
    const [loading, setLoading] = useState(true);

    const [createForm, setCreateForm] = useState({ username: "", nickname: "", password: "", confirm: "" });
    const [showCreatePassword, setShowCreatePassword] = useState(false);
    const [creatingUser, setCreatingUser] = useState(false);

    const [resetForm, setResetForm] = useState({ username: "", password: "", confirm: "" });
    const [showResetPassword, setShowResetPassword] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [confirmResetOpen, setConfirmResetOpen] = useState(false);

    const [invites, setInvites] = useState({ items: [], page: 1, total: 0, totalPages: 1 });
    const [inviteQuery, setInviteQuery] = useState("");
    const [inviteStatus, setInviteStatus] = useState("");
    const [inviteUsageMode, setInviteUsageMode] = useState("single");
    const [inviteMaxUses, setInviteMaxUses] = useState("5");
    const [inviteExpiryOption, setInviteExpiryOption] = useState("never");
    const [inviteCustomDate, setInviteCustomDate] = useState("");
    const [inviteNote, setInviteNote] = useState("");
    const [inviteCreating, setInviteCreating] = useState(false);
    const [latestAdminInvite, setLatestAdminInvite] = useState(null);
    const [confirmRevokeInvite, setConfirmRevokeInvite] = useState(null);
    const [quotaInput, setQuotaInput] = useState("");
    const [quotaSaving, setQuotaSaving] = useState(false);
    const [quotaMessage, setQuotaMessage] = useState(null);

    const loadAuditLogs = useCallback(async (page = 1, overrides = {}) => {
        const nextAction = Object.hasOwn(overrides, "action") ? overrides.action : auditAction;
        const nextQuery = Object.hasOwn(overrides, "query") ? overrides.query : auditQuery;
        setAuditLoading(true);
        try {
            const { data } = await api.adminGetAuditLogs({
                page,
                limit: 20,
                action: nextAction || undefined,
                query: nextQuery.trim() || undefined,
            });
            setAuditLogs(normalizeAuditResponse(data, page, 20));
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "安全审计日志加载失败") });
        } finally {
            setAuditLoading(false);
        }
    }, [auditAction, auditQuery]);

    const loadOverview = async () => {
        const [statsRes, logsRes] = await Promise.all([
            api.adminGetStats(),
            api.adminGetAuditLogs({
                page: 1,
                limit: 20,
                action: auditAction || undefined,
                query: auditQuery.trim() || undefined,
            }),
        ]);
        setStats(statsRes.data);
        setAuditLogs(normalizeAuditResponse(logsRes.data, 1, 20));
    };

    const loadUsers = async (page = 1) => {
        try {
            const { data } = await api.adminGetUsers({
                page,
                limit: 20,
                query: query.trim() || undefined,
                role: role || undefined,
                membership: membership || undefined,
            });
            setUsers(data);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "用户列表加载失败") });
        }
    };

    const loadInvites = async (page = 1) => {
        try {
            const { data } = await api.adminGetInvites({
                page,
                limit: 20,
                query: inviteQuery.trim() || undefined,
                status: inviteStatus || undefined,
            });
            setInvites(data);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "邀请码列表加载失败") });
        }
    };

    useEffect(() => {
        let active = true;
        Promise.all([
            api.adminGetStats(),
            api.adminGetAuditLogs({ page: 1, limit: 20 }),
            api.adminGetUsers({ page: 1, limit: 20 }),
            api.adminGetInvites({ page: 1, limit: 20 }),
        ])
            .then(([statsRes, logsRes, usersRes, invitesRes]) => {
                if (!active) return;
                setStats(statsRes.data);
                setAuditLogs(normalizeAuditResponse(logsRes.data, 1, 20));
                setUsers(usersRes.data);
                setInvites(invitesRes.data);
            })
            .catch(error => active && setMessage({ type: "error", text: errorText(error, "管理员数据加载失败") }))
            .finally(() => active && setLoading(false));
        return () => { active = false; };
    }, []);

    const createNickLength = Array.from(createForm.nickname.trim()).length;
    const createNickTooLong = createNickLength > MAX_NICKNAME_LENGTH;
    const createPasswordMismatch = createForm.confirm.length > 0 && createForm.confirm !== createForm.password;
    const canCreateUser = !creatingUser
        && Boolean(createForm.username.trim())
        && createForm.password.length >= 8
        && Boolean(createForm.confirm)
        && !createPasswordMismatch
        && !createNickTooLong;

    const createUser = async (event) => {
        event?.preventDefault();
        if (!canCreateUser) return;
        setCreatingUser(true);
        setMessage(null);
        try {
            await api.adminCreateUser(createForm.username, createForm.password, createForm.confirm, createForm.nickname);
            setCreateForm({ username: "", nickname: "", password: "", confirm: "" });
            setMessage({ type: "success", text: "用户创建成功" });
            await Promise.all([loadOverview(), loadUsers(1)]);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "用户创建失败") });
        } finally {
            setCreatingUser(false);
        }
    };

    const resetPasswordMismatch = resetForm.confirm.length > 0 && resetForm.confirm !== resetForm.password;
    const canResetPassword = !resetting
        && Boolean(resetForm.username.trim())
        && resetForm.password.length >= 8
        && Boolean(resetForm.confirm)
        && !resetPasswordMismatch;

    const resetPassword = async () => {
        if (!canResetPassword) return;
        setResetting(true);
        setMessage(null);
        try {
            await api.adminResetPassword(resetForm.username.trim(), resetForm.password, resetForm.confirm);
            setResetForm({ username: "", password: "", confirm: "" });
            setConfirmResetOpen(false);
            setMessage({ type: "success", text: "密码已重置，目标用户的所有会话已注销并已发送站内通知" });
            await loadOverview();
        } catch (error) {
            setConfirmResetOpen(false);
            setMessage({ type: "error", text: errorText(error, "密码重置失败") });
        } finally {
            setResetting(false);
        }
    };

    const openUser = async (id) => {
        try {
            const { data } = await api.adminGetUser(id);
            setSelectedUser(data);
            setCustomExpiry("");
            setMembershipMessage(null);
            setQuotaInput(data.invite_quota?.quota_override !== null && data.invite_quota?.quota_override !== undefined
                ? String(data.invite_quota.quota_override)
                : "");
            setQuotaMessage(null);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "用户详情加载失败") });
        }
    };

    const revokeSelectedUserSessions = async () => {
        if (!selectedUser || revokingUserSessions) return;
        setRevokingUserSessions(true);
        setMembershipMessage(null);
        try {
            const { data } = await api.adminRevokeUserSessions(selectedUser.id);
            setConfirmKickSessions(false);
            await Promise.all([openUser(selectedUser.id), loadOverview(), loadUsers(users.page)]);
            setMembershipMessage({
                type: "success",
                text: `已强制下线 ${Number(data?.revoked ?? 0)} 台设备`,
            });
        } catch (error) {
            setConfirmKickSessions(false);
            setMembershipMessage({ type: "error", text: errorText(error, "强制下线失败") });
        } finally {
            setRevokingUserSessions(false);
        }
    };

    const goResetForSelectedUser = () => {
        if (!selectedUser) return;
        setResetForm({ username: selectedUser.username, password: "", confirm: "" });
        setSelectedUser(null);
        setTab("reset");
    };

    const handleCopy = async (text, label) => {
        const ok = await copyToClipboard(text);
        setMessage(ok
            ? { type: "success", text: `${label}已复制到剪贴板` }
            : { type: "error", text: "复制失败，请手动选中复制" });
    };

    const createAdminInvite = async () => {
        setMessage(null);
        let maxUses = 1;
        if (inviteUsageMode === "unlimited") {
            maxUses = null;
        } else if (inviteUsageMode === "multi") {
            const parsed = Number(inviteMaxUses);
            if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
                setMessage({ type: "error", text: "可用次数需为 1-1000 的整数" });
                return;
            }
            maxUses = parsed;
        }
        const { expiresAt, error: expiryError } = buildExpiryIso(inviteExpiryOption, inviteCustomDate);
        if (expiryError) {
            setMessage({ type: "error", text: expiryError });
            return;
        }
        setInviteCreating(true);
        try {
            const { data } = await api.adminCreateInvite({
                maxUses,
                expiresAt,
                note: inviteNote.trim() || undefined,
            });
            setLatestAdminInvite(data.invite);
            setInviteNote("");
            setInviteExpiryOption("never");
            setInviteCustomDate("");
            setMessage({ type: "success", text: `邀请码 ${data.invite.formatted_code} 已生成` });
            await Promise.all([loadOverview(), loadInvites(1)]);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "生成邀请码失败") });
        } finally {
            setInviteCreating(false);
        }
    };

    const revokeAdminInvite = async (target) => {
        if (!target) return;
        setMessage(null);
        try {
            await api.adminRevokeInvite(target.id);
            if (latestAdminInvite?.id === target.id) setLatestAdminInvite(null);
            setMessage({ type: "success", text: `邀请码 ${target.formatted_code} 已撤销` });
            await Promise.all([loadOverview(), loadInvites(invites.page)]);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "撤销邀请码失败") });
        } finally {
            setConfirmRevokeInvite(null);
        }
    };

    const saveUserInviteQuota = async (nextOverride, successText) => {
        if (!selectedUser) return;
        setQuotaSaving(true);
        setQuotaMessage(null);
        try {
            await api.adminUpdateUserInviteQuota(selectedUser.id, nextOverride);
            await Promise.all([openUser(selectedUser.id), loadOverview()]);
            setQuotaMessage({ type: "success", text: successText });
        } catch (error) {
            setQuotaMessage({ type: "error", text: errorText(error, "邀请额度更新失败") });
        } finally {
            setQuotaSaving(false);
        }
    };

    const updateMembership = async (payload, successText) => {
        if (!selectedUser) return;
        setMembershipSaving(true);
        setMembershipMessage(null);
        try {
            await api.adminUpdateMembership(selectedUser.id, payload);
            await Promise.all([openUser(selectedUser.id), loadOverview(), loadUsers(users.page)]);
            setMembershipMessage({ type: "success", text: successText });
        } catch (error) {
            setMembershipMessage({ type: "error", text: errorText(error, "会员状态更新失败") });
        } finally {
            setMembershipSaving(false);
        }
    };

    const setCustomMembershipExpiry = () => {
        const expiresAt = dateEndIso(customExpiry);
        if (!expiresAt) {
            setMembershipMessage({ type: "error", text: "请选择有效的到期日期" });
            return;
        }
        updateMembership({ action: "setExpiry", expiresAt }, "会员到期时间已更新");
    };

    if (loading) return <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}><CircularProgress /></Box>;

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 3, md: 5 } }}>
            <Container maxWidth="lg">
                <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 3 }}>
                    <Box sx={{ width: 46, height: 46, display: "grid", placeItems: "center", borderRadius: "8px", bgcolor: "#eaf3ff", color: "#177dff", flexShrink: 0 }}>
                        <AdminPanelSettingsOutlinedIcon />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography component="h1" variant="h4" sx={{ color: "#102033", fontWeight: 900 }}>管理员控制台</Typography>
                        <Typography sx={{ mt: 0.4, color: "#66758a" }}>{userInfo?.nickname || userInfo?.username} · 用户数据与安全管理</Typography>
                    </Box>
                </Stack>

                {message && <Alert severity={message.type} onClose={() => setMessage(null)} sx={{ mb: 2.5 }}>{message.text}</Alert>}

                <Paper elevation={0} sx={{ mb: 3, border: "1px solid #dfe7f0", borderRadius: "8px" }}>
                    <Tabs value={tab} onChange={(_, value) => setTab(value)} variant="scrollable" allowScrollButtonsMobile>
                        <Tab value="overview" label="概览" />
                        <Tab value="users" label="用户查询" />
                        <Tab value="invites" label="邀请码" />
                        <Tab value="create" label="创建用户" />
                        <Tab value="reset" label="重置密码" />
                        <Tab value="security" label="我的安全" />
                    </Tabs>
                </Paper>

                {tab === "overview" && (
                    <Stack spacing={3}>
                        <Box>
                            <Typography sx={{ mb: 1.5, color: "#33445a", fontWeight: 900, fontSize: 15 }}>
                                用户与社交
                            </Typography>
                            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(5, minmax(0, 1fr))" }, gap: 2 }}>
                                <StatTile label="全部用户" value={stats?.users} />
                                <StatTile label="普通账号" value={stats?.normalUsers} />
                                <StatTile label="管理员" value={stats?.admins} />
                                <StatTile label="有效会话" value={stats?.activeSessions} accent="#0284c7" />
                                <StatTile label="7 天新增" value={stats?.newUsers7d} />
                                <StatTile label="7 天活跃" value={stats?.activeUsers7d} accent="#0d9488" />
                                <StatTile label="30 天活跃" value={stats?.activeUsers30d} accent="#0d9488" />
                                <StatTile label="有效会员" value={stats?.activeMembers} accent="#c58a13" />
                                <StatTile label="30 天内到期" value={stats?.expiringMembers30d} accent="#c58a13" />
                                <StatTile label="好友关系" value={stats?.friendships} accent="#7c3aed" />
                                <StatTile label="待处理申请" value={stats?.pendingFriendRequests} accent="#7c3aed" />
                                <StatTile label="有效邀请码" value={stats?.activeInviteCodes} accent="#0ea5e9" />
                                <StatTile label="邀请注册用户" value={stats?.invitedUsers} accent="#10b981" />
                            </Box>
                        </Box>

                        <Box>
                            <Typography sx={{ mb: 1.5, color: "#33445a", fontWeight: 900, fontSize: 15 }}>
                                牌局与账本
                            </Typography>
                            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(5, minmax(0, 1fr))" }, gap: 2 }}>
                                <StatTile label="活动数量" value={stats?.activities} accent="#e04f36" />
                                <StatTile label="支出记录" value={stats?.expenses} accent="#e04f36" />
                                <StatTile label="锄大D牌局" value={stats?.bigTwoGames} accent="#ea580c" />
                                <StatTile label="斗地主牌局" value={stats?.douDizhuGames} accent="#d97706" />
                                <StatTile label="德扑牌局" value={stats?.texasHoldemGames} accent="#0f766e" />
                                <StatTile label="掼蛋牌局" value={stats?.guandanGames} accent="#15803d" />
                                <StatTile label="中式八球" value={stats?.chineseEightBallGames} accent="#087463" />
                                <StatTile label="追分球局" value={stats?.chaseScoreGames} accent="#3155a6" />
                                <StatTile label="股票账本" value={stats?.stockCostBooks} accent="#2563eb" />
                            </Box>
                        </Box>

                        <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
                            <Stack direction="row" alignItems="center" spacing={1} sx={{ px: 2.5, py: 2, borderBottom: "1px solid #edf2f7" }}>
                                <HistoryOutlinedIcon sx={{ color: "#66758a" }} />
                                <Typography sx={{ color: "#102033", fontWeight: 900 }}>安全审计日志</Typography>
                            </Stack>
                            <Stack
                                direction={{ xs: "column", md: "row" }}
                                spacing={1.5}
                                sx={{ p: 2, borderBottom: "1px solid #edf2f7", bgcolor: "#fafcff" }}
                            >
                                <FormControl size="small" sx={{ minWidth: { xs: "100%", md: 210 } }}>
                                    <InputLabel id="admin-audit-action-label">操作类型</InputLabel>
                                    <Select
                                        labelId="admin-audit-action-label"
                                        id="admin-audit-action"
                                        label="操作类型"
                                        value={auditAction}
                                        onChange={(event) => {
                                            const nextAction = event.target.value;
                                            setAuditAction(nextAction);
                                            loadAuditLogs(1, { action: nextAction });
                                        }}
                                    >
                                        <MenuItem value="">全部操作</MenuItem>
                                        {Object.entries(auditLabels).map(([key, label]) => (
                                            <MenuItem key={key} value={key}>{label}</MenuItem>
                                        ))}
                                    </Select>
                                </FormControl>
                                <TextField
                                    size="small"
                                    label="操作人或目标用户"
                                    placeholder="输入用户名或昵称关键字"
                                    value={auditQuery}
                                    onChange={(event) => setAuditQuery(event.target.value)}
                                    onKeyDown={(event) => { if (event.key === "Enter") loadAuditLogs(1); }}
                                    fullWidth
                                />
                                <Button
                                    variant="contained"
                                    startIcon={<SearchIcon />}
                                    disabled={auditLoading}
                                    onClick={() => loadAuditLogs(1)}
                                    sx={{ whiteSpace: "nowrap", flexShrink: 0 }}
                                >
                                    筛选
                                </Button>
                            </Stack>
                            {auditLoading ? (
                                <Box sx={{ py: 5, textAlign: "center" }}><CircularProgress size={28} /></Box>
                            ) : (
                                <ListLikeLogs logs={auditLogs.items} />
                            )}
                            <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "flex-start", sm: "center" }} justifyContent="space-between" spacing={1} sx={{ p: 2, borderTop: "1px solid #edf2f7" }}>
                                <Typography color="text.secondary" variant="body2">
                                    共 {auditLogs.total} 条记录 · 第 {auditLogs.page} / {Math.max(1, auditLogs.totalPages)} 页
                                </Typography>
                                <Stack direction="row" spacing={1}>
                                    <Button disabled={auditLoading || auditLogs.page <= 1} onClick={() => loadAuditLogs(auditLogs.page - 1)}>
                                        上一页
                                    </Button>
                                    <Button disabled={auditLoading || auditLogs.page >= auditLogs.totalPages} onClick={() => loadAuditLogs(auditLogs.page + 1)}>
                                        下一页
                                    </Button>
                                </Stack>
                            </Stack>
                        </Paper>
                    </Stack>
                )}

                {tab === "users" && (
                    <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
                        <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ p: 2 }}>
                            <TextField
                                label="用户名或昵称"
                                value={query}
                                onChange={event => setQuery(event.target.value)}
                                onKeyDown={event => { if (event.key === "Enter") loadUsers(1); }}
                                fullWidth
                            />
                            <FormControl sx={{ minWidth: 150 }}>
                                <InputLabel>角色</InputLabel>
                                <Select label="角色" value={role} onChange={event => setRole(event.target.value)}>
                                    <MenuItem value="">全部</MenuItem>
                                    <MenuItem value="user">普通账号</MenuItem>
                                    <MenuItem value="admin">管理员</MenuItem>
                                </Select>
                            </FormControl>
                            <FormControl sx={{ minWidth: 150 }}>
                                <InputLabel>会员</InputLabel>
                                <Select label="会员" value={membership} onChange={event => setMembership(event.target.value)}>
                                    <MenuItem value="">全部</MenuItem>
                                    <MenuItem value="member">有效会员</MenuItem>
                                    <MenuItem value="standard">普通用户</MenuItem>
                                </Select>
                            </FormControl>
                            <Button variant="contained" startIcon={<SearchIcon />} onClick={() => loadUsers(1)} sx={{ whiteSpace: "nowrap", flexShrink: 0 }}>
                                查询
                            </Button>
                        </Stack>
                        <Box sx={{ overflowX: "auto" }}>
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>用户</TableCell>
                                        <TableCell>角色</TableCell>
                                        <TableCell>会员</TableCell>
                                        <TableCell>到期时间</TableCell>
                                        <TableCell>活动</TableCell>
                                        <TableCell>好友</TableCell>
                                        <TableCell>最后登录</TableCell>
                                        <TableCell />
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {users.items.map(user => (
                                        <TableRow key={user.id} hover>
                                            <TableCell>
                                                <Typography sx={{ fontWeight: 800 }}>{user.nickname}</Typography>
                                                <Typography variant="caption" color="text.secondary">@{user.username}</Typography>
                                            </TableCell>
                                            <TableCell sx={{ whiteSpace: "nowrap" }}>{user.role === "admin" ? "管理员" : "普通账号"}</TableCell>
                                            <TableCell><MembershipChip membership={user.membership} role={user.role} /></TableCell>
                                            <TableCell sx={{ whiteSpace: "nowrap" }}>
                                                {user.membership?.kind === "lifetime" && user.membership?.is_member
                                                    ? "永久"
                                                    : user.membership?.expires_at ? formatMembershipTime(user.membership.expires_at) : "—"}
                                            </TableCell>
                                            <TableCell>{user.activity_count}</TableCell>
                                            <TableCell>{user.friend_count}</TableCell>
                                            <TableCell sx={{ whiteSpace: "nowrap" }}>
                                                {user.last_login_at ? formatLocalDateTime(user.last_login_at) : "从未"}
                                            </TableCell>
                                            <TableCell><Button onClick={() => openUser(user.id)}>查看</Button></TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </Box>
                        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ p: 2, borderTop: "1px solid #edf2f7" }}>
                            <Typography color="text.secondary">共 {users.total} 个用户</Typography>
                            <Stack direction="row" spacing={1}>
                                <Button disabled={users.page <= 1} onClick={() => loadUsers(users.page - 1)}>上一页</Button>
                                <Button disabled={users.page >= users.totalPages} onClick={() => loadUsers(users.page + 1)}>下一页</Button>
                            </Stack>
                        </Stack>
                    </Paper>
                )}

                {tab === "invites" && (
                    <Stack spacing={3}>
                        <Paper elevation={0} sx={{ p: { xs: 2, md: 3 }, border: "1px solid #dfe7f0", borderRadius: "8px" }}>
                            <Stack direction="row" spacing={1} alignItems="center">
                                <Box sx={{ color: "#177dff" }}><ConfirmationNumberOutlinedIcon /></Box>
                                <Typography variant="h6" fontWeight={900}>生成邀请码</Typography>
                            </Stack>
                            <Typography sx={{ mt: 0.75, mb: 2.5, color: "#66758a" }}>
                                管理员可生成单次、指定次数或不限次数的邀请码；未登录访客可凭邀请码或注册链接自助注册普通账号。
                            </Typography>
                            <Stack spacing={2} sx={{ maxWidth: 680 }}>
                                <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                                    <FormControl sx={{ flex: 1 }}>
                                        <InputLabel id="admin-invite-usage-label">使用次数</InputLabel>
                                        <Select labelId="admin-invite-usage-label" id="admin-invite-usage" label="使用次数" value={inviteUsageMode} onChange={event => setInviteUsageMode(event.target.value)}>
                                            <MenuItem value="single">单次有效（1 次）</MenuItem>
                                            <MenuItem value="multi">指定次数</MenuItem>
                                            <MenuItem value="unlimited">不限次数</MenuItem>
                                        </Select>
                                    </FormControl>
                                    {inviteUsageMode === "multi" && (
                                        <TextField
                                            label="可用次数"
                                            type="number"
                                            value={inviteMaxUses}
                                            onChange={event => setInviteMaxUses(event.target.value)}
                                            inputProps={{ min: 1, max: 1000 }}
                                            sx={{ width: { xs: "100%", sm: 160 } }}
                                        />
                                    )}
                                    <FormControl sx={{ flex: 1 }}>
                                        <InputLabel id="admin-invite-expiry-label">有效期</InputLabel>
                                        <Select labelId="admin-invite-expiry-label" id="admin-invite-expiry" label="有效期" value={inviteExpiryOption} onChange={event => setInviteExpiryOption(event.target.value)}>
                                            <MenuItem value="never">永不过期</MenuItem>
                                            <MenuItem value="7d">7 天后过期</MenuItem>
                                            <MenuItem value="30d">30 天后过期</MenuItem>
                                            <MenuItem value="custom">自定义日期</MenuItem>
                                        </Select>
                                    </FormControl>
                                </Stack>
                                {inviteExpiryOption === "custom" && (
                                    <TextField
                                        label="过期日期"
                                        type="date"
                                        value={inviteCustomDate}
                                        onChange={event => setInviteCustomDate(event.target.value)}
                                        InputLabelProps={{ shrink: true }}
                                        inputProps={{ min: localDateInputMin() }}
                                        sx={{ maxWidth: 260 }}
                                    />
                                )}
                                <TextField
                                    label="备注（可选）"
                                    placeholder="例如：内测群发放 / 新朋友注册"
                                    value={inviteNote}
                                    onChange={event => setInviteNote(event.target.value)}
                                    inputProps={{ maxLength: 100 }}
                                />
                                <Box>
                                    <Button variant="contained" startIcon={<ConfirmationNumberOutlinedIcon />} disabled={inviteCreating} onClick={createAdminInvite}>
                                        {inviteCreating ? "生成中..." : "生成邀请码"}
                                    </Button>
                                </Box>

                                {latestAdminInvite && (
                                    <Paper elevation={0} sx={{ p: 2, borderRadius: "8px", border: "1px solid #bfe0ff", bgcolor: "#f1f8ff" }}>
                                        <Typography sx={{ fontSize: 13, fontWeight: 800, color: "#0f3d8a" }}>最新生成的邀请码</Typography>
                                        <Typography sx={{ mt: 0.75, fontFamily: "monospace", fontSize: 22, fontWeight: 900, letterSpacing: "0.08em", color: "#102033" }}>
                                            {latestAdminInvite.formatted_code}
                                        </Typography>
                                        <Typography variant="caption" sx={{ display: "block", mt: 0.5, color: "#52657c", wordBreak: "break-all" }}>
                                            {inviteShareUrl(latestAdminInvite.formatted_code)}
                                        </Typography>
                                        <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
                                            <Button size="small" variant="contained" startIcon={<LinkIcon />} onClick={() => handleCopy(inviteShareUrl(latestAdminInvite.formatted_code), "注册链接")}>
                                                复制注册链接
                                            </Button>
                                            <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} onClick={() => handleCopy(latestAdminInvite.formatted_code, "邀请码")}>
                                                复制邀请码
                                            </Button>
                                        </Stack>
                                    </Paper>
                                )}
                            </Stack>
                        </Paper>

                        <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
                            <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ p: 2 }}>
                                <TextField
                                    label="邀请码、备注或创建者"
                                    value={inviteQuery}
                                    onChange={event => setInviteQuery(event.target.value)}
                                    onKeyDown={event => { if (event.key === "Enter") loadInvites(1); }}
                                    fullWidth
                                />
                                <FormControl sx={{ minWidth: 150 }}>
                                    <InputLabel id="admin-invite-status-label">状态</InputLabel>
                                    <Select labelId="admin-invite-status-label" id="admin-invite-status" label="状态" value={inviteStatus} onChange={event => setInviteStatus(event.target.value)}>
                                        <MenuItem value="">全部</MenuItem>
                                        <MenuItem value="active">有效</MenuItem>
                                        <MenuItem value="exhausted">已用完</MenuItem>
                                        <MenuItem value="expired">已过期</MenuItem>
                                        <MenuItem value="revoked">已撤销</MenuItem>
                                    </Select>
                                </FormControl>
                                <Button variant="contained" startIcon={<SearchIcon />} onClick={() => loadInvites(1)} sx={{ whiteSpace: "nowrap", flexShrink: 0 }}>查询</Button>
                            </Stack>
                            <Box sx={{ overflowX: "auto" }}>
                                <Table>
                                    <TableHead>
                                        <TableRow>
                                            <TableCell>邀请码 / 备注</TableCell>
                                            <TableCell>状态</TableCell>
                                            <TableCell>创建者</TableCell>
                                            <TableCell>使用进度 / 已注册用户</TableCell>
                                            <TableCell>有效期</TableCell>
                                            <TableCell>操作</TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {invites.items.length === 0 ? (
                                            <TableRow>
                                                <TableCell colSpan={6} align="center" sx={{ py: 4, color: "#8491a3" }}>
                                                    暂无符合条件的邀请码
                                                </TableCell>
                                            </TableRow>
                                        ) : invites.items.map(item => (
                                            <TableRow key={item.id} hover>
                                                <TableCell sx={{ whiteSpace: "nowrap" }}>
                                                    <Typography sx={{ fontFamily: "monospace", fontWeight: 900, letterSpacing: "0.05em" }}>{item.formatted_code}</Typography>
                                                    {item.note && <Typography variant="caption" color="text.secondary">{item.note}</Typography>}
                                                </TableCell>
                                                <TableCell><InviteStatusChip status={item.status} /></TableCell>
                                                <TableCell sx={{ whiteSpace: "nowrap" }}>
                                                    <Typography sx={{ fontWeight: 700 }}>{item.creator?.nickname || "未知"}</Typography>
                                                    <Typography variant="caption" color="text.secondary">
                                                        @{item.creator?.username}{item.creator?.role === "admin" ? " · 管理员" : ""}
                                                    </Typography>
                                                </TableCell>
                                                <TableCell>
                                                    <Typography sx={{ fontWeight: 800, fontSize: 13 }}>
                                                        {item.used_count} / {item.max_uses === null ? "不限" : item.max_uses}
                                                    </Typography>
                                                    {item.uses?.length > 0 && (
                                                        <Stack direction="row" spacing={0.5} sx={{ mt: 0.5 }} flexWrap="wrap" useFlexGap>
                                                            {item.uses.map(use => (
                                                                <Chip
                                                                    key={use.id}
                                                                    size="small"
                                                                    label={`${use.nickname || use.username} (@${use.username})`}
                                                                    sx={{ height: 22, fontSize: 11 }}
                                                                />
                                                            ))}
                                                        </Stack>
                                                    )}
                                                </TableCell>
                                                <TableCell sx={{ whiteSpace: "nowrap" }}>{formatInviteDateTime(item.expires_at)}</TableCell>
                                                <TableCell sx={{ whiteSpace: "nowrap" }}>
                                                    {item.status === "active" ? (
                                                        <Stack direction="row" spacing={0.5}>
                                                            <Button size="small" onClick={() => handleCopy(inviteShareUrl(item.formatted_code), "注册链接")}>链接</Button>
                                                            <Button size="small" onClick={() => handleCopy(item.formatted_code, "邀请码")}>复制</Button>
                                                            <Button size="small" color="error" onClick={() => setConfirmRevokeInvite(item)}>撤销</Button>
                                                        </Stack>
                                                    ) : (
                                                        <Typography variant="caption" color="text.secondary">—</Typography>
                                                    )}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </Box>
                            <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ p: 2, borderTop: "1px solid #edf2f7" }}>
                                <Typography color="text.secondary">共 {invites.total} 个邀请码</Typography>
                                <Stack direction="row" spacing={1}>
                                    <Button disabled={invites.page <= 1} onClick={() => loadInvites(invites.page - 1)}>上一页</Button>
                                    <Button disabled={invites.page >= invites.totalPages} onClick={() => loadInvites(invites.page + 1)}>下一页</Button>
                                </Stack>
                            </Stack>
                        </Paper>
                    </Stack>
                )}

                {tab === "create" && (
                    <FormPanel
                        title="创建普通用户"
                        description="用户名 3-24 位字母、数字、下划线或连字符，创建后不可修改；密码至少 8 个字符。"
                        icon={<PersonAddAlt1Icon />}
                        onSubmit={createUser}
                    >
                        <TextField
                            label="用户名"
                            value={createForm.username}
                            onChange={event => setCreateForm({ ...createForm, username: event.target.value })}
                            helperText="3-24 位字母、数字、下划线或连字符，创建后不可修改"
                        />
                        <TextField
                            label="昵称（可选）"
                            value={createForm.nickname}
                            onChange={event => setCreateForm({ ...createForm, nickname: event.target.value })}
                            error={createNickTooLong}
                            helperText={createNickTooLong
                                ? `已超出上限（${createNickLength}/${MAX_NICKNAME_LENGTH}，全站与牌桌统一最多 ${MAX_NICKNAME_LENGTH} 字）`
                                : (createForm.nickname.trim()
                                    ? `${createNickLength}/${MAX_NICKNAME_LENGTH}`
                                    : `留空则默认使用用户名，最多 ${MAX_NICKNAME_LENGTH} 字`)}
                        />
                        <TextField
                            label="密码"
                            type={showCreatePassword ? "text" : "password"}
                            autoComplete="new-password"
                            helperText="至少 8 个字符"
                            value={createForm.password}
                            onChange={event => setCreateForm({ ...createForm, password: event.target.value })}
                            InputProps={{
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            type="button"
                                            aria-label="切换创建用户密码可见性"
                                            onClick={() => setShowCreatePassword(prev => !prev)}
                                            edge="end"
                                        >
                                            {showCreatePassword ? <VisibilityOff /> : <Visibility />}
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            }}
                        />
                        <TextField
                            label="确认密码"
                            type={showCreatePassword ? "text" : "password"}
                            autoComplete="new-password"
                            error={createPasswordMismatch}
                            helperText={createPasswordMismatch ? "两次输入的密码不一致" : undefined}
                            value={createForm.confirm}
                            onChange={event => setCreateForm({ ...createForm, confirm: event.target.value })}
                        />
                        <Button type="submit" variant="contained" disabled={!canCreateUser}>
                            {creatingUser ? "创建中..." : "创建用户"}
                        </Button>
                    </FormPanel>
                )}

                {tab === "reset" && (
                    <FormPanel
                        title="重置用户密码"
                        description="重置后该用户的所有登录设备会立即退出，并收到站内安全通知。"
                        icon={<RestartAltIcon />}
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (canResetPassword) setConfirmResetOpen(true);
                        }}
                    >
                        <TextField
                            label="目标用户名"
                            value={resetForm.username}
                            onChange={event => setResetForm({ ...resetForm, username: event.target.value })}
                        />
                        <TextField
                            label="新密码"
                            type={showResetPassword ? "text" : "password"}
                            autoComplete="new-password"
                            helperText="至少 8 个字符"
                            value={resetForm.password}
                            onChange={event => setResetForm({ ...resetForm, password: event.target.value })}
                            InputProps={{
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            type="button"
                                            aria-label="切换重置密码可见性"
                                            onClick={() => setShowResetPassword(prev => !prev)}
                                            edge="end"
                                        >
                                            {showResetPassword ? <VisibilityOff /> : <Visibility />}
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            }}
                        />
                        <TextField
                            label="确认新密码"
                            type={showResetPassword ? "text" : "password"}
                            autoComplete="new-password"
                            error={resetPasswordMismatch}
                            helperText={resetPasswordMismatch ? "两次输入的新密码不一致" : undefined}
                            value={resetForm.confirm}
                            onChange={event => setResetForm({ ...resetForm, confirm: event.target.value })}
                        />
                        <Button type="submit" variant="contained" color="error" disabled={!canResetPassword}>
                            {resetting ? "重置中..." : "重置密码"}
                        </Button>
                    </FormPanel>
                )}

                {tab === "security" && (
                    <AdminMySecurity
                        userInfo={userInfo}
                        onProfileUpdated={onProfileUpdated}
                        onPasswordChanged={onPasswordChanged}
                        onCurrentSessionRevoked={onCurrentSessionRevoked}
                    />
                )}

                <Dialog open={Boolean(selectedUser)} onClose={() => setSelectedUser(null)} fullWidth maxWidth="md">
                    <DialogTitle sx={{ fontWeight: 900 }}>用户数据</DialogTitle>
                    <DialogContent>
                        {selectedUser && (
                            <Stack spacing={2} sx={{ mt: 1 }}>
                                {membershipMessage && (
                                    <Alert severity={membershipMessage.type} onClose={() => setMembershipMessage(null)}>
                                        {membershipMessage.text}
                                    </Alert>
                                )}
                                <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "flex-start", sm: "center" }} justifyContent="space-between" spacing={1.5}>
                                    <Box>
                                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                                            <Typography variant="h6" fontWeight={900}>{selectedUser.nickname} (@{selectedUser.username})</Typography>
                                            <Chip size="small" label={selectedUser.role === "admin" ? "管理员" : "普通账号"} sx={{ fontWeight: 800 }} />
                                        </Stack>
                                    </Box>
                                    {selectedUser.id !== userInfo?.id ? (
                                        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                                            <Button
                                                size="small"
                                                variant="outlined"
                                                color="error"
                                                startIcon={<LogoutIcon />}
                                                disabled={revokingUserSessions || Number(selectedUser.session_count || 0) === 0}
                                                onClick={() => setConfirmKickSessions(true)}
                                            >
                                                强制下线
                                            </Button>
                                            <Button
                                                size="small"
                                                variant="outlined"
                                                startIcon={<RestartAltIcon />}
                                                onClick={goResetForSelectedUser}
                                            >
                                                去重置密码
                                            </Button>
                                        </Stack>
                                    ) : (
                                        <Typography variant="caption" color="text.secondary">
                                            当前登录账号，请前往「我的安全」管理密码与设备
                                        </Typography>
                                    )}
                                </Stack>

                                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" }, gap: 1.5 }}>
                                    <StatTile label="活动" value={selectedUser.activity_count} />
                                    <StatTile label="支出记录" value={selectedUser.expense_count} />
                                    <StatTile label="配置" value={selectedUser.config_count} />
                                    <StatTile label="分享链接" value={selectedUser.share_count} />
                                    <StatTile label="好友" value={selectedUser.friend_count} />
                                    <StatTile label="有效会话" value={selectedUser.session_count} accent="#0284c7" />
                                    <StatTile label="锄大D牌局" value={selectedUser.big_two_game_count} accent="#ea580c" />
                                    <StatTile label="斗地主牌局" value={selectedUser.dou_dizhu_game_count} accent="#d97706" />
                                    <StatTile label="德扑牌局" value={selectedUser.texas_holdem_game_count} accent="#0f766e" />
                                    <StatTile label="掼蛋牌局" value={selectedUser.guandan_game_count} accent="#15803d" />
                                    <StatTile label="中式八球" value={selectedUser.chinese_eight_ball_game_count} accent="#087463" />
                                    <StatTile label="追分球局" value={selectedUser.chase_score_game_count} accent="#3155a6" />
                                    <StatTile label="股票账本" value={selectedUser.stock_cost_book_count} accent="#2563eb" />
                                </Box>
                                <Typography color="text.secondary">创建时间：{formatLocalDateTime(selectedUser.created_at, "未知")}</Typography>
                                <Typography color="text.secondary">最后登录：{selectedUser.last_login_at ? formatLocalDateTime(selectedUser.last_login_at) : "从未"}</Typography>
                                {selectedUser.invited_by && (
                                    <Typography color="text.secondary">
                                        注册来源：由 {selectedUser.invited_by.inviter ? `${selectedUser.invited_by.inviter.nickname} (@${selectedUser.invited_by.inviter.username})` : "未知用户"} 邀请（邀请码 {selectedUser.invited_by.formatted_code}）
                                    </Typography>
                                )}
                                {selectedUser.role === "user" && (
                                    <Paper
                                        elevation={0}
                                        sx={{
                                            mt: 1,
                                            p: { xs: 2, sm: 2.5 },
                                            border: isActiveMember(selectedUser.membership) ? "1px solid #e4bc52" : "1px solid #dfe7f0",
                                            borderRadius: "8px",
                                            background: isActiveMember(selectedUser.membership) ? "linear-gradient(125deg, #fffdf7 0%, #fff4c8 100%)" : "#f8fafc",
                                        }}
                                    >
                                        <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "flex-start", sm: "center" }} justifyContent="space-between" spacing={1.5}>
                                            <Box>
                                                <Stack direction="row" alignItems="center" spacing={1}>
                                                    <WorkspacePremiumOutlinedIcon sx={{ color: "#9a6500" }} />
                                                    <Typography sx={{ color: "#102033", fontWeight: 950, fontSize: 18 }}>会员管理</Typography>
                                                </Stack>
                                                <Typography sx={{ mt: 0.6, color: "#66758a", fontSize: 14 }}>{membershipDescription(selectedUser.membership)}</Typography>
                                                {selectedUser.membership?.started_at && (
                                                    <Typography sx={{ mt: 0.25, color: "#8491a3", fontSize: 12 }}>本周期开始：{formatMembershipTime(selectedUser.membership.started_at)}</Typography>
                                                )}
                                            </Box>
                                            <MembershipChip membership={selectedUser.membership} role={selectedUser.role} />
                                        </Stack>
                                        <Divider sx={{ my: 2 }} />
                                        <Typography sx={{ mb: 1, color: "#66758a", fontSize: 13, fontWeight: 800 }}>快捷开通或续期</Typography>
                                        <Stack direction="row" flexWrap="wrap" gap={1}>
                                            {[30, 90, 365].map(days => (
                                                <Button
                                                    key={days}
                                                    variant="outlined"
                                                    disabled={membershipSaving || (selectedUser.membership?.kind === "lifetime" && selectedUser.membership?.is_member)}
                                                    onClick={() => updateMembership({ action: "extend", durationDays: days }, `会员已续期 ${days} 天`)}
                                                >
                                                    +{days} 天
                                                </Button>
                                            ))}
                                            <Button
                                                variant="outlined"
                                                disabled={membershipSaving || (selectedUser.membership?.kind === "lifetime" && selectedUser.membership?.is_member)}
                                                onClick={() => updateMembership({ action: "setLifetime" }, "已设置为永久会员")}
                                            >
                                                设置永久会员
                                            </Button>
                                        </Stack>
                                        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }} sx={{ mt: 2 }}>
                                            <TextField
                                                label="自定义到期日期"
                                                type="date"
                                                value={customExpiry}
                                                onChange={event => setCustomExpiry(event.target.value)}
                                                InputLabelProps={{ shrink: true }}
                                                inputProps={{ min: localDateInputValue() }}
                                                size="small"
                                                sx={{ minWidth: 220 }}
                                            />
                                            <Button variant="contained" disabled={membershipSaving || !customExpiry} onClick={setCustomMembershipExpiry}>应用日期</Button>
                                            {isActiveMember(selectedUser.membership) && (
                                                <Button color="error" disabled={membershipSaving} onClick={() => setConfirmRevoke(true)}>取消会员</Button>
                                            )}
                                        </Stack>
                                    </Paper>
                                )}
                                {selectedUser.role === "user" && selectedUser.invite_quota && (
                                    <Paper elevation={0} sx={{ p: { xs: 2, sm: 2.5 }, border: "1px solid #dfe7f0", borderRadius: "8px", bgcolor: "#f8fafc" }}>
                                        <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "flex-start", sm: "center" }} justifyContent="space-between" spacing={1}>
                                            <Box>
                                                <Stack direction="row" alignItems="center" spacing={1}>
                                                    <ConfirmationNumberOutlinedIcon sx={{ color: "#177dff" }} />
                                                    <Typography sx={{ color: "#102033", fontWeight: 950, fontSize: 18 }}>邀请额度管理</Typography>
                                                </Stack>
                                                <Typography sx={{ mt: 0.5, color: "#66758a", fontSize: 14 }}>
                                                    当前总额度 {selectedUser.invite_quota.effective_quota} 人（已邀请 {selectedUser.invite_quota.used_slots} · 预留 {selectedUser.invite_quota.reserved_slots} · 剩余 {selectedUser.invite_quota.remaining_slots}）
                                                </Typography>
                                            </Box>
                                            <Chip size="small" label={quotaSourceLabel(selectedUser.invite_quota)} sx={{ fontWeight: 800 }} />
                                        </Stack>
                                        {quotaMessage && <Alert severity={quotaMessage.type} sx={{ mt: 1.5 }}>{quotaMessage.text}</Alert>}
                                        <Divider sx={{ my: 2 }} />
                                        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
                                            <TextField
                                                label="自定义总额度（0-1000）"
                                                type="number"
                                                size="small"
                                                value={quotaInput}
                                                onChange={event => setQuotaInput(event.target.value)}
                                                inputProps={{ min: 0, max: 1000 }}
                                                sx={{ minWidth: 220 }}
                                            />
                                            <Button
                                                variant="contained"
                                                disabled={quotaSaving || quotaInput.trim() === ""}
                                                onClick={() => {
                                                    const parsed = Number(quotaInput);
                                                    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000) {
                                                        setQuotaMessage({ type: "error", text: "请输入 0-1000 的整数" });
                                                        return;
                                                    }
                                                    saveUserInviteQuota(parsed, `已将邀请总额度调整为 ${parsed} 人`);
                                                }}
                                            >
                                                保存自定义额度
                                            </Button>
                                            {selectedUser.invite_quota.quota_override !== null && (
                                                <Button
                                                    variant="outlined"
                                                    disabled={quotaSaving}
                                                    onClick={() => saveUserInviteQuota(null, "已恢复默认邀请额度")}
                                                >
                                                    恢复默认（{selectedUser.invite_quota.default_quota}）
                                                </Button>
                                            )}
                                        </Stack>
                                    </Paper>
                                )}
                            </Stack>
                        )}
                    </DialogContent>
                    <DialogActions><Button onClick={() => setSelectedUser(null)}>关闭</Button></DialogActions>
                </Dialog>

                <Dialog open={confirmRevoke} onClose={() => setConfirmRevoke(false)}>
                    <DialogTitle sx={{ fontWeight: 900 }}>取消会员</DialogTitle>
                    <DialogContent>
                        <Typography color="text.secondary">确认取消 {selectedUser?.nickname} 的会员身份吗？历史记录会保留，用户将立即恢复为普通用户。</Typography>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setConfirmRevoke(false)}>返回</Button>
                        <Button
                            color="error"
                            variant="contained"
                            disabled={membershipSaving}
                            onClick={async () => {
                                setConfirmRevoke(false);
                                await updateMembership({ action: "revoke" }, "会员身份已取消");
                            }}
                        >
                            确认取消
                        </Button>
                    </DialogActions>
                </Dialog>

                <Dialog open={confirmKickSessions} onClose={() => !revokingUserSessions && setConfirmKickSessions(false)}>
                    <DialogTitle sx={{ fontWeight: 900 }}>强制下线</DialogTitle>
                    <DialogContent>
                        <Typography color="text.secondary">
                            确认强制退出 {selectedUser?.nickname || selectedUser?.username}（@{selectedUser?.username}）的全部 {selectedUser?.session_count ?? 0} 台登录设备吗？该用户所有设备将立即失效并收到站内通知。
                        </Typography>
                    </DialogContent>
                    <DialogActions>
                        <Button disabled={revokingUserSessions} onClick={() => setConfirmKickSessions(false)}>取消</Button>
                        <Button color="error" variant="contained" disabled={revokingUserSessions} onClick={revokeSelectedUserSessions}>
                            {revokingUserSessions ? "处理中..." : "确认强制下线"}
                        </Button>
                    </DialogActions>
                </Dialog>

                <Dialog open={confirmResetOpen} onClose={() => !resetting && setConfirmResetOpen(false)}>
                    <DialogTitle sx={{ fontWeight: 900 }}>确认重置密码</DialogTitle>
                    <DialogContent>
                        <Typography color="text.secondary">
                            确认重置用户 <strong>@{resetForm.username.trim()}</strong> 的密码吗？重置后该用户的所有登录设备将立即退出，并收到站内安全通知。
                        </Typography>
                    </DialogContent>
                    <DialogActions>
                        <Button disabled={resetting} onClick={() => setConfirmResetOpen(false)}>取消</Button>
                        <Button color="error" variant="contained" disabled={resetting} onClick={resetPassword}>
                            {resetting ? "重置中..." : "确认重置"}
                        </Button>
                    </DialogActions>
                </Dialog>

                <Dialog open={Boolean(confirmRevokeInvite)} onClose={() => setConfirmRevokeInvite(null)}>
                    <DialogTitle sx={{ fontWeight: 900 }}>撤销邀请码</DialogTitle>
                    <DialogContent>
                        <Typography color="text.secondary">
                            确认撤销邀请码 {confirmRevokeInvite?.formatted_code} 吗？撤销后无法继续用于注册；若创建者为普通用户，未消耗的名额将退回其剩余额度。
                        </Typography>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setConfirmRevokeInvite(null)}>返回</Button>
                        <Button color="error" variant="contained" onClick={() => revokeAdminInvite(confirmRevokeInvite)}>确认撤销</Button>
                    </DialogActions>
                </Dialog>
            </Container>
        </Box>
    );
}

function FormPanel({ title, description, icon, onSubmit, children }) {
    return (
        <Paper elevation={0} sx={{ maxWidth: 620, p: { xs: 2, md: 3 }, border: "1px solid #dfe7f0", borderRadius: "8px" }}>
            <Stack direction="row" spacing={1} alignItems="center"><Box sx={{ color: "#177dff" }}>{icon}</Box><Typography variant="h6" fontWeight={900}>{title}</Typography></Stack>
            <Typography sx={{ mt: 0.75, mb: 2.5, color: "#66758a" }}>{description}</Typography>
            <Box component="form" noValidate onSubmit={onSubmit}>
                <Stack spacing={2}>{children}</Stack>
            </Box>
        </Paper>
    );
}

function ListLikeLogs({ logs }) {
    const [expanded, setExpanded] = useState({});
    if (!logs || logs.length === 0) return <Typography sx={{ p: 3, color: "#8491a3" }}>暂无安全操作记录</Typography>;

    return logs.map(log => {
        const summary = formatAuditMetadata(log);
        const parsedMeta = parseMetadata(log.metadata);
        const rawOpen = Boolean(expanded[log.id]);
        return (
            <Box key={log.id} sx={{ px: 2.5, py: 1.5, borderBottom: "1px solid #edf2f7" }}>
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "center" }} spacing={0.75}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 800, color: "#33445a" }}>{auditLabels[log.action] || log.action}</Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                            {log.actor_nickname || log.actor_username || "系统"} → {log.target_nickname || log.target_username || "-"}
                        </Typography>
                        {summary && (
                            <Typography variant="caption" sx={{ display: "block", mt: 0.35, color: "#475569", fontWeight: 700 }}>
                                {summary}
                            </Typography>
                        )}
                    </Box>
                    <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: "nowrap", flexShrink: 0 }}>
                        {formatLocalDateTime(log.created_at)}
                    </Typography>
                </Stack>
                {parsedMeta && (
                    <Box sx={{ mt: 0.5 }}>
                        <Button
                            size="small"
                            color="inherit"
                            onClick={() => setExpanded(current => ({ ...current, [log.id]: !current[log.id] }))}
                            endIcon={rawOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                            sx={{ px: 0, minWidth: 0, fontSize: 11.5, color: "#8491a3" }}
                        >
                            {rawOpen ? "收起详情 JSON" : "查看详情 JSON"}
                        </Button>
                        <Collapse in={rawOpen} unmountOnExit>
                            <Box
                                component="pre"
                                sx={{
                                    mt: 0.5,
                                    mb: 0,
                                    p: 1.25,
                                    borderRadius: "6px",
                                    bgcolor: "#f8fafc",
                                    border: "1px solid #e5edf5",
                                    fontFamily: "monospace",
                                    fontSize: 11.5,
                                    color: "#475569",
                                    whiteSpace: "pre-wrap",
                                    wordBreak: "break-all",
                                    overflowWrap: "anywhere",
                                }}
                            >
                                {JSON.stringify(parsedMeta, null, 2)}
                            </Box>
                        </Collapse>
                    </Box>
                )}
            </Box>
        );
    });
}
