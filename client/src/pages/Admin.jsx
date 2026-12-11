import { useEffect, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    FormControl,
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
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";
import LinkIcon from "@mui/icons-material/Link";
import PersonAddAlt1Icon from "@mui/icons-material/PersonAddAlt1";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import SearchIcon from "@mui/icons-material/Search";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { api } from "../api/api";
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

const errorText = (error, fallback) => error?.response?.data?.error || fallback;
const auditLabels = {
    "admin.membership_activated": "开通会员",
    "admin.membership_updated": "调整会员",
    "admin.membership_revoked": "取消会员",
    "admin.user_created": "管理员创建用户",
    "admin.password_reset": "管理员重置密码",
    "admin.invite_created": "管理员创建邀请码",
    "admin.invite_revoked": "管理员撤销邀请码",
    "admin.invite_quota_updated": "调整用户邀请额度",
    "invite.created": "用户创建邀请码",
    "invite.revoked": "用户撤销邀请码",
    "user.registered_with_invite": "邀请码注册新用户",
    "user.password_changed": "用户修改密码",
};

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
        <Paper elevation={0} sx={{ p: 2.5, border: "1px solid #dfe7f0", borderRadius: "8px", borderTop: `3px solid ${accent}` }}>
            <Typography sx={{ color: "#8491a3", fontSize: 13, fontWeight: 700 }}>{label}</Typography>
            <Typography sx={{ mt: 0.75, color: "#102033", fontSize: 28, fontWeight: 950 }}>{value ?? 0}</Typography>
        </Paper>
    );
}

export default function Admin({ userInfo }) {
    const [tab, setTab] = useState("overview");
    const [stats, setStats] = useState(null);
    const [auditLogs, setAuditLogs] = useState([]);
    const [users, setUsers] = useState({ items: [], page: 1, total: 0, totalPages: 1 });
    const [query, setQuery] = useState("");
    const [role, setRole] = useState("");
    const [membership, setMembership] = useState("");
    const [selectedUser, setSelectedUser] = useState(null);
    const [customExpiry, setCustomExpiry] = useState("");
    const [membershipSaving, setMembershipSaving] = useState(false);
    const [membershipMessage, setMembershipMessage] = useState(null);
    const [confirmRevoke, setConfirmRevoke] = useState(false);
    const [message, setMessage] = useState(null);
    const [loading, setLoading] = useState(true);

    const [createForm, setCreateForm] = useState({ username: "", nickname: "", password: "", confirm: "" });
    const [resetForm, setResetForm] = useState({ username: "", password: "", confirm: "" });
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

    const loadOverview = async () => {
        const [statsRes, logsRes] = await Promise.all([api.adminGetStats(), api.adminGetAuditLogs(20)]);
        setStats(statsRes.data);
        setAuditLogs(logsRes.data);
    };

    const loadUsers = async (page = 1) => {
        const { data } = await api.adminGetUsers({
            page,
            limit: 20,
            query: query.trim() || undefined,
            role: role || undefined,
            membership: membership || undefined,
        });
        setUsers(data);
    };

    const loadInvites = async (page = 1) => {
        const { data } = await api.adminGetInvites({
            page,
            limit: 20,
            query: inviteQuery.trim() || undefined,
            status: inviteStatus || undefined,
        });
        setInvites(data);
    };

    useEffect(() => {
        let active = true;
        Promise.all([
            api.adminGetStats(),
            api.adminGetAuditLogs(20),
            api.adminGetUsers({ page: 1, limit: 20 }),
            api.adminGetInvites({ page: 1, limit: 20 }),
        ])
            .then(([statsRes, logsRes, usersRes, invitesRes]) => {
                if (!active) return;
                setStats(statsRes.data);
                setAuditLogs(logsRes.data);
                setUsers(usersRes.data);
                setInvites(invitesRes.data);
            })
            .catch(error => active && setMessage({ type: "error", text: errorText(error, "管理员数据加载失败") }))
            .finally(() => active && setLoading(false));
        return () => { active = false; };
    }, []);

    const createUser = async () => {
        setMessage(null);
        try {
            await api.adminCreateUser(createForm.username, createForm.password, createForm.confirm, createForm.nickname);
            setCreateForm({ username: "", nickname: "", password: "", confirm: "" });
            setMessage({ type: "success", text: "用户创建成功" });
            await Promise.all([loadOverview(), loadUsers(1)]);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "用户创建失败") });
        }
    };

    const resetPassword = async () => {
        setMessage(null);
        try {
            await api.adminResetPassword(resetForm.username, resetForm.password, resetForm.confirm);
            setResetForm({ username: "", password: "", confirm: "" });
            setMessage({ type: "success", text: "密码已重置，目标用户的所有会话已注销" });
            await loadOverview();
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "密码重置失败") });
        }
    };

    const openUser = async (id) => {
        const { data } = await api.adminGetUser(id);
        setSelectedUser(data);
        setCustomExpiry("");
        setMembershipMessage(null);
        setQuotaInput(data.invite_quota?.quota_override !== null && data.invite_quota?.quota_override !== undefined
            ? String(data.invite_quota.quota_override)
            : "");
        setQuotaMessage(null);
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
                    <Box sx={{ width: 46, height: 46, display: "grid", placeItems: "center", borderRadius: "8px", bgcolor: "#eaf3ff", color: "#177dff" }}>
                        <AdminPanelSettingsOutlinedIcon />
                    </Box>
                    <Box>
                        <Typography component="h1" variant="h4" sx={{ color: "#102033", fontWeight: 900 }}>管理员控制台</Typography>
                        <Typography sx={{ mt: 0.4, color: "#66758a" }}>{userInfo?.nickname || userInfo?.username} · 用户数据与安全管理</Typography>
                    </Box>
                </Stack>

                {message && <Alert severity={message.type} sx={{ mb: 2.5 }}>{message.text}</Alert>}

                <Paper elevation={0} sx={{ mb: 3, border: "1px solid #dfe7f0", borderRadius: "8px" }}>
                    <Tabs value={tab} onChange={(_, value) => setTab(value)} variant="scrollable" allowScrollButtonsMobile>
                        <Tab value="overview" label="概览" />
                        <Tab value="users" label="用户查询" />
                        <Tab value="invites" label="邀请码" />
                        <Tab value="create" label="创建用户" />
                        <Tab value="reset" label="重置密码" />
                    </Tabs>
                </Paper>

                {tab === "overview" && (
                    <Stack spacing={3}>
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(5, minmax(0, 1fr))" }, gap: 2 }}>
                            <StatTile label="全部用户" value={stats?.users} />
                            <StatTile label="7 天活跃" value={stats?.activeUsers7d} accent="#0d9488" />
                            <StatTile label="30 天活跃" value={stats?.activeUsers30d} accent="#0d9488" />
                            <StatTile label="活动数量" value={stats?.activities} accent="#e04f36" />
                            <StatTile label="支出记录" value={stats?.expenses} accent="#e04f36" />
                            <StatTile label="好友关系" value={stats?.friendships} accent="#7c3aed" />
                            <StatTile label="待处理申请" value={stats?.pendingFriendRequests} accent="#7c3aed" />
                            <StatTile label="普通账号" value={stats?.normalUsers} />
                            <StatTile label="管理员" value={stats?.admins} />
                            <StatTile label="7 天新增" value={stats?.newUsers7d} />
                            <StatTile label="有效会员" value={stats?.activeMembers} accent="#c58a13" />
                            <StatTile label="30 天内到期" value={stats?.expiringMembers30d} accent="#c58a13" />
                            <StatTile label="有效邀请码" value={stats?.activeInviteCodes} accent="#0ea5e9" />
                            <StatTile label="邀请注册用户" value={stats?.invitedUsers} accent="#10b981" />
                        </Box>

                        <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
                            <Stack direction="row" alignItems="center" spacing={1} sx={{ px: 2.5, py: 2, borderBottom: "1px solid #edf2f7" }}>
                                <HistoryOutlinedIcon sx={{ color: "#66758a" }} />
                                <Typography sx={{ color: "#102033", fontWeight: 900 }}>最近安全操作</Typography>
                            </Stack>
                            <ListLikeLogs logs={auditLogs} />
                        </Paper>
                    </Stack>
                )}

                {tab === "users" && (
                    <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
                        <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ p: 2 }}>
                            <TextField label="用户名或昵称" value={query} onChange={event => setQuery(event.target.value)} fullWidth />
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
                            <Button variant="contained" startIcon={<SearchIcon />} onClick={() => loadUsers(1)}>查询</Button>
                        </Stack>
                        <Box sx={{ overflowX: "auto" }}>
                            <Table>
                                <TableHead><TableRow><TableCell>用户</TableCell><TableCell>角色</TableCell><TableCell>会员</TableCell><TableCell>到期时间</TableCell><TableCell>活动</TableCell><TableCell>好友</TableCell><TableCell>最后登录</TableCell><TableCell /></TableRow></TableHead>
                                <TableBody>
                                    {users.items.map(user => (
                                        <TableRow key={user.id} hover>
                                            <TableCell><Typography sx={{ fontWeight: 800 }}>{user.nickname}</Typography><Typography variant="caption" color="text.secondary">@{user.username}</Typography></TableCell>
                                            <TableCell>{user.role}</TableCell>
                                            <TableCell><MembershipChip membership={user.membership} role={user.role} /></TableCell>
                                            <TableCell sx={{ whiteSpace: "nowrap" }}>{user.membership?.kind === "lifetime" && user.membership?.is_member ? "永久" : user.membership?.expires_at ? formatMembershipTime(user.membership.expires_at) : "—"}</TableCell>
                                            <TableCell>{user.activity_count}</TableCell><TableCell>{user.friend_count}</TableCell>
                                            <TableCell>{user.last_login_at ? new Date(user.last_login_at).toLocaleString("zh-CN") : "从未"}</TableCell>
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
                                                                <Chip key={use.id} size="small" label={`@${use.username}`} sx={{ height: 22, fontSize: 11 }} />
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
                    <FormPanel title="创建普通用户" description="用户名创建后不可修改，新密码至少 8 个字符。" icon={<PersonAddAlt1Icon />}>
                        <TextField label="用户名" value={createForm.username} onChange={event => setCreateForm({ ...createForm, username: event.target.value })} />
                        <TextField label="昵称（可选）" value={createForm.nickname} onChange={event => setCreateForm({ ...createForm, nickname: event.target.value })} />
                        <TextField label="密码" type="password" value={createForm.password} onChange={event => setCreateForm({ ...createForm, password: event.target.value })} />
                        <TextField label="确认密码" type="password" value={createForm.confirm} onChange={event => setCreateForm({ ...createForm, confirm: event.target.value })} />
                        <Button variant="contained" onClick={createUser} disabled={!createForm.username.trim() || createForm.password.length < 8 || !createForm.confirm}>创建用户</Button>
                    </FormPanel>
                )}

                {tab === "reset" && (
                    <FormPanel title="重置用户密码" description="重置后该用户的所有登录设备会立即退出。" icon={<RestartAltIcon />}>
                        <TextField label="目标用户名" value={resetForm.username} onChange={event => setResetForm({ ...resetForm, username: event.target.value })} />
                        <TextField label="新密码" type="password" value={resetForm.password} onChange={event => setResetForm({ ...resetForm, password: event.target.value })} />
                        <TextField label="确认新密码" type="password" value={resetForm.confirm} onChange={event => setResetForm({ ...resetForm, confirm: event.target.value })} />
                        <Button variant="contained" onClick={resetPassword} disabled={!resetForm.username.trim() || resetForm.password.length < 8 || !resetForm.confirm}>重置密码</Button>
                    </FormPanel>
                )}

                <Dialog open={Boolean(selectedUser)} onClose={() => setSelectedUser(null)} fullWidth maxWidth="md">
                    <DialogTitle sx={{ fontWeight: 900 }}>用户数据</DialogTitle>
                    <DialogContent>
                        {selectedUser && (
                            <Stack spacing={2} sx={{ mt: 1 }}>
                                {membershipMessage && <Alert severity={membershipMessage.type}>{membershipMessage.text}</Alert>}
                                <Typography variant="h6" fontWeight={900}>{selectedUser.nickname} (@{selectedUser.username})</Typography>
                                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1.5 }}>
                                    <StatTile label="活动" value={selectedUser.activity_count} /><StatTile label="支出记录" value={selectedUser.expense_count} />
                                    <StatTile label="配置" value={selectedUser.config_count} /><StatTile label="分享链接" value={selectedUser.share_count} />
                                    <StatTile label="好友" value={selectedUser.friend_count} /><StatTile label="有效会话" value={selectedUser.session_count} />
                                </Box>
                                <Typography color="text.secondary">创建时间：{selectedUser.created_at || "未知"}</Typography>
                                <Typography color="text.secondary">最后登录：{selectedUser.last_login_at || "从未"}</Typography>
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

function FormPanel({ title, description, icon, children }) {
    return (
        <Paper elevation={0} sx={{ maxWidth: 620, p: { xs: 2, md: 3 }, border: "1px solid #dfe7f0", borderRadius: "8px" }}>
            <Stack direction="row" spacing={1} alignItems="center"><Box sx={{ color: "#177dff" }}>{icon}</Box><Typography variant="h6" fontWeight={900}>{title}</Typography></Stack>
            <Typography sx={{ mt: 0.75, mb: 2.5, color: "#66758a" }}>{description}</Typography>
            <Stack spacing={2}>{children}</Stack>
        </Paper>
    );
}

function ListLikeLogs({ logs }) {
    if (logs.length === 0) return <Typography sx={{ p: 3, color: "#8491a3" }}>暂无安全操作记录</Typography>;
    return logs.map(log => (
        <Stack key={log.id} direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1} sx={{ px: 2.5, py: 1.5, borderBottom: "1px solid #edf2f7" }}>
            <Box><Typography sx={{ fontWeight: 800, color: "#33445a" }}>{auditLabels[log.action] || log.action}</Typography><Typography variant="caption" color="text.secondary">{log.actor_nickname || "系统"} → {log.target_nickname || "-"}</Typography></Box>
            <Typography variant="caption" color="text.secondary">{new Date(log.created_at).toLocaleString("zh-CN")}</Typography>
        </Stack>
    ));
}
