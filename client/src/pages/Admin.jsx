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
import GroupOutlinedIcon from "@mui/icons-material/GroupOutlined";
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";
import PersonAddAlt1Icon from "@mui/icons-material/PersonAddAlt1";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import SearchIcon from "@mui/icons-material/Search";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { api } from "../api/api";
import { formatMembershipTime, isActiveMember, membershipDescription, membershipTitle } from "../utils/membership";

const errorText = (error, fallback) => error?.response?.data?.error || fallback;
const auditLabels = {
    "admin.membership_activated": "开通会员",
    "admin.membership_updated": "调整会员",
    "admin.membership_revoked": "取消会员",
};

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

    useEffect(() => {
        let active = true;
        Promise.all([api.adminGetStats(), api.adminGetAuditLogs(20), api.adminGetUsers({ page: 1, limit: 20 })])
            .then(([statsRes, logsRes, usersRes]) => {
                if (!active) return;
                setStats(statsRes.data);
                setAuditLogs(logsRes.data);
                setUsers(usersRes.data);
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
