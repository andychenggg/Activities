import { useEffect, useState } from "react";
import {
    Alert,
    Avatar,
    Box,
    Button,
    CircularProgress,
    Chip,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Divider,
    IconButton,
    InputAdornment,
    List,
    ListItem,
    ListItemAvatar,
    ListItemText,
    Paper,
    Stack,
    Switch,
    Tab,
    Tabs,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import BlockOutlinedIcon from "@mui/icons-material/BlockOutlined";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import DevicesOutlinedIcon from "@mui/icons-material/DevicesOutlined";
import GroupOutlinedIcon from "@mui/icons-material/GroupOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import PersonSearchOutlinedIcon from "@mui/icons-material/PersonSearchOutlined";
import SearchIcon from "@mui/icons-material/Search";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import { isActiveMember, membershipDescription, membershipTitle } from "../utils/membership";
import SiteFooter from "../components/SiteFooter";

const SETTINGS_TABS = [
    { value: "profile", label: "个人资料", icon: <PersonOutlineIcon /> },
    { value: "friends", label: "好友与隐私", icon: <GroupOutlinedIcon /> },
    { value: "security", label: "账号安全", icon: <ShieldOutlinedIcon /> },
];

const avatarText = (user) => Array.from(user?.nickname || user?.username || "用")[0];
const displayName = (user) => `${user.nickname || user.username} (@${user.username})`;
const errorText = (error, fallback) => error?.response?.data?.error || fallback;

function SectionPaper({ title, description, children }) {
    return (
        <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
            <Box sx={{ px: { xs: 2, md: 3 }, py: 2.25, borderBottom: "1px solid #edf2f7" }}>
                <Typography sx={{ color: "#102033", fontWeight: 900, fontSize: 18 }}>{title}</Typography>
                {description && <Typography sx={{ mt: 0.5, color: "#66758a", fontSize: 14 }}>{description}</Typography>}
            </Box>
            <Box sx={{ p: { xs: 2, md: 3 } }}>{children}</Box>
        </Paper>
    );
}

function ProfileSettings({ onProfileUpdated, onMembershipLoaded = () => {} }) {
    const [profile, setProfile] = useState(null);
    const [nickname, setNickname] = useState("");
    const [message, setMessage] = useState(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        let active = true;
        api.getProfile()
            .then(({ data }) => {
                if (!active) return;
                setProfile(data);
                setNickname(data.nickname || data.username);
                onMembershipLoaded(data.membership);
            })
            .catch(() => active && setMessage({ type: "error", text: "个人资料加载失败" }));
        return () => { active = false; };
    }, [onMembershipLoaded]);

    if (!profile) return <Box sx={{ py: 8, textAlign: "center" }}><CircularProgress /></Box>;

    const saveNickname = async () => {
        setSaving(true);
        setMessage(null);
        try {
            const { data } = await api.updateProfile(nickname);
            setProfile(current => ({ ...current, nickname: data.nickname }));
            onProfileUpdated(data.nickname);
            setMessage({ type: "success", text: "昵称已更新" });
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "昵称更新失败") });
        } finally {
            setSaving(false);
        }
    };

    const updatePrivacy = async (checked) => {
        setMessage(null);
        try {
            await api.updatePrivacy(checked);
            setProfile(current => ({ ...current, allow_friend_requests: checked }));
            setMessage({ type: "success", text: checked ? "已允许好友申请" : "已暂停接收好友申请" });
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "隐私设置更新失败") });
        }
    };

    return (
        <Stack spacing={2.5}>
            {message && <Alert severity={message.type}>{message.text}</Alert>}
            <SectionPaper title="个人资料" description="用户名是账号的永久标识，昵称用于站内展示。">
                <Stack direction={{ xs: "column", sm: "row" }} spacing={3} alignItems={{ xs: "flex-start", sm: "center" }}>
                    <Avatar sx={{ width: 72, height: 72, bgcolor: "#177dff", fontSize: 28, fontWeight: 900 }}>
                        {avatarText(profile)}
                    </Avatar>
                    <Stack spacing={2} sx={{ flex: 1, width: "100%" }}>
                        <TextField label="用户名" value={profile.username} disabled fullWidth helperText="用户名不可更改" />
                        <TextField
                            label="昵称"
                            value={nickname}
                            onChange={(event) => setNickname(event.target.value)}
                            fullWidth
                            inputProps={{ maxLength: 30 }}
                            helperText={`${Array.from(nickname).length}/30`}
                        />
                        <Button
                            variant="contained"
                            onClick={saveNickname}
                            disabled={saving || !nickname.trim() || nickname.trim() === profile.nickname}
                            sx={{ alignSelf: { sm: "flex-start" } }}
                        >
                            {saving ? "保存中" : "保存昵称"}
                        </Button>
                    </Stack>
                </Stack>
            </SectionPaper>

            <Paper
                elevation={0}
                sx={{
                    position: "relative",
                    overflow: "hidden",
                    border: isActiveMember(profile.membership) ? "1px solid #e6bd52" : "1px solid #dfe7f0",
                    borderRadius: "8px",
                    background: isActiveMember(profile.membership)
                        ? "linear-gradient(115deg, #fffdf5 0%, #fff4c8 100%)"
                        : "#fff",
                }}
            >
                {isActiveMember(profile.membership) && (
                    <Box sx={{ position: "absolute", width: 180, height: 180, border: "32px solid rgba(178, 116, 0, 0.06)", borderRadius: "50%", top: -110, right: -45 }} />
                )}
                <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "flex-start", sm: "center" }} justifyContent="space-between" spacing={2.5} sx={{ position: "relative", p: { xs: 2.25, md: 3 } }}>
                    <Stack direction="row" spacing={2} alignItems="center">
                        <Box sx={{ width: 52, height: 52, display: "grid", placeItems: "center", borderRadius: "50%", color: isActiveMember(profile.membership) ? "#6b4600" : "#66758a", bgcolor: isActiveMember(profile.membership) ? "#f6c453" : "#edf2f7" }}>
                            <WorkspacePremiumOutlinedIcon sx={{ fontSize: 28 }} />
                        </Box>
                        <Box>
                            <Typography sx={{ color: "#102033", fontSize: 18, fontWeight: 950 }}>会员状态</Typography>
                            <Typography sx={{ mt: 0.35, color: "#66758a", fontSize: 14 }}>{membershipDescription(profile.membership)}</Typography>
                        </Box>
                    </Stack>
                    <Chip
                        icon={isActiveMember(profile.membership) ? <WorkspacePremiumOutlinedIcon /> : undefined}
                        label={membershipTitle(profile.membership)}
                        sx={isActiveMember(profile.membership) ? {
                            color: "#5b3a00",
                            bgcolor: "#fff",
                            border: "1px solid #dfb94d",
                            fontWeight: 900,
                            "& .MuiChip-icon": { color: "#9a6500" },
                        } : { fontWeight: 800 }}
                    />
                </Stack>
            </Paper>

            <SectionPaper title="好友隐私" description="关闭后，其他用户无法向你发起新的好友申请。">
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
                    <Box>
                        <Typography sx={{ fontWeight: 800, color: "#33445a" }}>允许好友申请</Typography>
                        <Typography sx={{ mt: 0.4, color: "#8491a3", fontSize: 13 }}>
                            已有好友关系不受影响。
                        </Typography>
                    </Box>
                    <Switch
                        checked={Boolean(profile.allow_friend_requests)}
                        onChange={(event) => updatePrivacy(event.target.checked)}
                    />
                </Stack>
            </SectionPaper>
        </Stack>
    );
}

function UserRow({ user, secondary, actions }) {
    return (
        <ListItem
            divider
            secondaryAction={actions}
            sx={{ px: 0, pr: actions ? 12 : 0, minHeight: 72 }}
        >
            <ListItemAvatar>
                <Avatar sx={{ bgcolor: "#eaf3ff", color: "#177dff", fontWeight: 900 }}>{avatarText(user)}</Avatar>
            </ListItemAvatar>
            <ListItemText
                primary={user.nickname || user.username}
                secondary={secondary || `@${user.username}`}
                primaryTypographyProps={{ fontWeight: 800, color: "#102033" }}
                secondaryTypographyProps={{ color: "#8491a3" }}
            />
        </ListItem>
    );
}

function FriendsSettings({ onNotificationsChanged }) {
    const [friends, setFriends] = useState([]);
    const [requests, setRequests] = useState({ incoming: [], outgoing: [] });
    const [blocks, setBlocks] = useState([]);
    const [view, setView] = useState("friends");
    const [username, setUsername] = useState("");
    const [candidate, setCandidate] = useState(null);
    const [message, setMessage] = useState(null);
    const [loading, setLoading] = useState(true);
    const [confirmAction, setConfirmAction] = useState(null);

    const load = async () => {
        setLoading(true);
        try {
            const [friendsRes, requestsRes, blocksRes] = await Promise.all([
                api.getFriends(),
                api.getFriendRequests(),
                api.getBlocks(),
            ]);
            setFriends(friendsRes.data);
            setRequests(requestsRes.data);
            setBlocks(blocksRes.data);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "好友数据加载失败") });
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, []);

    const lookup = async () => {
        setCandidate(null);
        setMessage(null);
        try {
            const { data } = await api.lookupUser(username.trim());
            setCandidate(data);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "未找到用户") });
        }
    };

    const runAction = async (action, successText) => {
        setMessage(null);
        try {
            await action();
            setCandidate(null);
            setUsername("");
            setConfirmAction(null);
            setMessage({ type: "success", text: successText });
            await load();
            onNotificationsChanged();
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "操作失败") });
        }
    };

    const sendRequest = () => runAction(() => api.sendFriendRequest(candidate.username), "好友申请已发送");

    return (
        <Stack spacing={2.5}>
            {message && <Alert severity={message.type}>{message.text}</Alert>}
            <SectionPaper title="添加好友" description="通过不可变用户名精确查找用户。">
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                    <TextField
                        value={username}
                        onChange={(event) => setUsername(event.target.value)}
                        placeholder="输入用户名"
                        fullWidth
                        InputProps={{
                            startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment>,
                        }}
                        onKeyDown={(event) => { if (event.key === "Enter") lookup(); }}
                    />
                    <Button variant="outlined" startIcon={<PersonSearchOutlinedIcon />} onClick={lookup} disabled={!username.trim()}>
                        查找
                    </Button>
                </Stack>
                {candidate && (
                    <Paper elevation={0} sx={{ mt: 2, p: 2, border: "1px solid #dfe7f0", borderRadius: "8px" }}>
                        <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "center" }} justifyContent="space-between" spacing={2}>
                            <Stack direction="row" alignItems="center" spacing={1.5}>
                                <Avatar sx={{ bgcolor: "#eaf3ff", color: "#177dff", fontWeight: 900 }}>{avatarText(candidate)}</Avatar>
                                <Box>
                                    <Typography sx={{ fontWeight: 900, color: "#102033" }}>{candidate.nickname}</Typography>
                                    <Typography sx={{ color: "#8491a3", fontSize: 13 }}>@{candidate.username}</Typography>
                                </Box>
                            </Stack>
                            {candidate.relationship === "none" ? (
                                <Button variant="contained" onClick={sendRequest} disabled={!candidate.allow_friend_requests}>发送申请</Button>
                            ) : (
                                <Typography sx={{ color: "#66758a", fontWeight: 800 }}>
                                    {{ friends: "已是好友", outgoing_pending: "申请已发送", incoming_pending: "有待处理申请" }[candidate.relationship]}
                                </Typography>
                            )}
                        </Stack>
                    </Paper>
                )}
            </SectionPaper>

            <SectionPaper title="好友关系">
                <Tabs value={view} onChange={(_, value) => setView(value)} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 1 }}>
                    <Tab value="friends" label={`好友 ${friends.length}`} />
                    <Tab value="incoming" label={`收到 ${requests.incoming.length}`} />
                    <Tab value="outgoing" label={`发出 ${requests.outgoing.length}`} />
                    <Tab value="blocked" label={`已拉黑 ${blocks.length}`} />
                </Tabs>
                {loading ? (
                    <Box sx={{ py: 6, textAlign: "center" }}><CircularProgress size={30} /></Box>
                ) : (
                    <List disablePadding>
                        {view === "friends" && friends.map(friend => (
                            <UserRow
                                key={friend.id}
                                user={friend}
                                secondary={`@${friend.username}`}
                                actions={(
                                    <Stack direction="row">
                                        <Tooltip title="删除好友"><IconButton color="error" onClick={() => setConfirmAction({ type: "remove", user: friend })}><DeleteOutlineIcon /></IconButton></Tooltip>
                                        <Tooltip title="拉黑"><IconButton onClick={() => setConfirmAction({ type: "block", user: friend })}><BlockOutlinedIcon /></IconButton></Tooltip>
                                    </Stack>
                                )}
                            />
                        ))}
                        {view === "incoming" && requests.incoming.map(request => (
                            <UserRow
                                key={request.id}
                                user={{ username: request.username, nickname: request.nickname }}
                                secondary={`@${request.username} 请求添加你为好友`}
                                actions={(
                                    <Stack direction="row">
                                        <Tooltip title="接受"><IconButton color="success" onClick={() => runAction(() => api.acceptFriendRequest(request.id), "已接受好友申请")}><CheckIcon /></IconButton></Tooltip>
                                        <Tooltip title="拒绝"><IconButton color="error" onClick={() => runAction(() => api.rejectFriendRequest(request.id), "已拒绝好友申请")}><CloseIcon /></IconButton></Tooltip>
                                    </Stack>
                                )}
                            />
                        ))}
                        {view === "outgoing" && requests.outgoing.map(request => (
                            <UserRow
                                key={request.id}
                                user={{ username: request.username, nickname: request.nickname }}
                                secondary={`等待 @${request.username} 处理`}
                                actions={<Button color="inherit" onClick={() => runAction(() => api.cancelFriendRequest(request.id), "好友申请已撤回")}>撤回</Button>}
                            />
                        ))}
                        {view === "blocked" && blocks.map(user => (
                            <UserRow
                                key={user.id}
                                user={user}
                                secondary={`@${user.username}`}
                                actions={<Button color="inherit" onClick={() => runAction(() => api.unblockUser(user.id), "已解除拉黑")}>解除</Button>}
                            />
                        ))}
                        {((view === "friends" && friends.length === 0) ||
                          (view === "incoming" && requests.incoming.length === 0) ||
                          (view === "outgoing" && requests.outgoing.length === 0) ||
                          (view === "blocked" && blocks.length === 0)) && (
                            <Typography sx={{ py: 5, textAlign: "center", color: "#8491a3" }}>这里暂时没有内容</Typography>
                        )}
                    </List>
                )}
            </SectionPaper>

            <Dialog open={Boolean(confirmAction)} onClose={() => setConfirmAction(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>{confirmAction?.type === "block" ? "拉黑用户" : "删除好友"}</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {confirmAction?.type === "block"
                            ? `拉黑 ${confirmAction ? displayName(confirmAction.user) : ""} 后，将解除好友关系并取消双方待处理申请。`
                            : `删除 ${confirmAction ? displayName(confirmAction.user) : ""} 后，对方会收到站内通知。`}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button color="inherit" onClick={() => setConfirmAction(null)}>取消</Button>
                    <Button
                        color="error"
                        variant="contained"
                        onClick={() => confirmAction?.type === "block"
                            ? runAction(() => api.blockUser(confirmAction.user.username), "用户已拉黑")
                            : runAction(() => api.removeFriend(confirmAction.user.id), "好友已删除")}
                    >
                        确认
                    </Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
}

function SecuritySettings({ onPasswordChanged }) {
    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [sessions, setSessions] = useState([]);
    const [message, setMessage] = useState(null);
    const [saving, setSaving] = useState(false);

    const loadSessions = async () => {
        try {
            const { data } = await api.getSessions();
            setSessions(data);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "登录设备加载失败") });
        }
    };

    useEffect(() => { loadSessions(); }, []);

    const changePassword = async () => {
        setSaving(true);
        setMessage(null);
        try {
            await api.changePassword(currentPassword, newPassword, confirmPassword);
            onPasswordChanged();
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "密码修改失败") });
        } finally {
            setSaving(false);
        }
    };

    const revoke = async (session) => {
        try {
            const { data } = await api.revokeSession(session.id);
            if (data.revokedCurrent) onPasswordChanged();
            else loadSessions();
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "会话注销失败") });
        }
    };

    return (
        <Stack spacing={2.5}>
            {message && <Alert severity={message.type}>{message.text}</Alert>}
            <SectionPaper title="修改密码" description="修改成功后，所有设备都需要使用新密码重新登录。">
                <Stack spacing={2} sx={{ maxWidth: 560 }}>
                    <TextField label="当前密码" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
                    <TextField label="新密码" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} helperText="至少 8 个字符" />
                    <TextField label="确认新密码" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
                    <Button
                        variant="contained"
                        startIcon={<LockOutlinedIcon />}
                        onClick={changePassword}
                        disabled={saving || !currentPassword || newPassword.length < 8 || !confirmPassword}
                        sx={{ alignSelf: "flex-start" }}
                    >
                        {saving ? "修改中" : "修改密码"}
                    </Button>
                </Stack>
            </SectionPaper>

            <SectionPaper title="登录设备" description="可以注销不再使用的浏览器会话。">
                <Stack direction="row" justifyContent="flex-end" sx={{ mb: 1 }}>
                    <Button variant="outlined" onClick={async () => { await api.revokeOtherSessions(); loadSessions(); }}>
                        退出其他设备
                    </Button>
                </Stack>
                <List disablePadding>
                    {sessions.map(session => (
                        <ListItem
                            key={session.id}
                            divider
                            secondaryAction={<Button color={session.is_current ? "error" : "inherit"} onClick={() => revoke(session)}>注销</Button>}
                            sx={{ px: 0, pr: 9 }}
                        >
                            <ListItemAvatar><Avatar sx={{ bgcolor: "#eef6ff", color: "#177dff" }}><DevicesOutlinedIcon /></Avatar></ListItemAvatar>
                            <ListItemText
                                primary={session.is_current ? "当前设备" : "其他登录设备"}
                                secondary={`${session.user_agent || "未知浏览器"} · 最近活动 ${new Date(session.last_seen_at).toLocaleString("zh-CN")}`}
                                primaryTypographyProps={{ fontWeight: 800 }}
                            />
                        </ListItem>
                    ))}
                </List>
            </SectionPaper>
        </Stack>
    );
}

export default function Settings({ section, onProfileUpdated, onMembershipLoaded, onPasswordChanged, onNotificationsChanged }) {
    const navigate = useNavigate();

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 3, md: 5 } }}>
            <Container maxWidth="lg">
                <Typography sx={{ color: "#177dff", fontSize: 13, fontWeight: 800 }}>ACCOUNT SETTINGS</Typography>
                <Typography component="h1" variant="h4" sx={{ mt: 0.75, color: "#102033", fontWeight: 900 }}>用户设置</Typography>
                <Typography sx={{ mt: 1, mb: 3, color: "#66758a" }}>管理个人资料、好友关系和账号安全。</Typography>

                <Paper elevation={0} sx={{ mb: 3, border: "1px solid #dfe7f0", borderRadius: "8px" }}>
                    <Tabs value={section} onChange={(_, value) => navigate(`/settings/${value}`)} variant="scrollable" allowScrollButtonsMobile>
                        {SETTINGS_TABS.map(tab => <Tab key={tab.value} value={tab.value} label={tab.label} icon={tab.icon} iconPosition="start" />)}
                    </Tabs>
                </Paper>

                {section === "profile" && <ProfileSettings onProfileUpdated={onProfileUpdated} onMembershipLoaded={onMembershipLoaded} />}
                {section === "friends" && <FriendsSettings onNotificationsChanged={onNotificationsChanged} />}
                {section === "security" && <SecuritySettings onPasswordChanged={onPasswordChanged} />}
                <SiteFooter sx={{ mt: 4 }} />
            </Container>
        </Box>
    );
}
