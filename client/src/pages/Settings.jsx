import { useCallback, useEffect, useState } from "react";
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
    FormControl,
    IconButton,
    InputAdornment,
    InputLabel,
    List,
    ListItem,
    MenuItem,
    Paper,
    Select,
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
import ConfirmationNumberOutlinedIcon from "@mui/icons-material/ConfirmationNumberOutlined";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import GroupOutlinedIcon from "@mui/icons-material/GroupOutlined";
import LinkIcon from "@mui/icons-material/Link";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import PersonSearchOutlinedIcon from "@mui/icons-material/PersonSearchOutlined";
import SearchIcon from "@mui/icons-material/Search";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api/api";
import AccountSecurityPanel from "../components/AccountSecurityPanel";
import SiteFooter from "../components/SiteFooter";
import {
    INVITE_STATUS_META,
    buildExpiryIso,
    copyToClipboard,
    formatInviteDateTime,
    inviteShareUrl,
    localDateInputMin,
    quotaSourceLabel,
} from "../utils/invites";
import { isActiveMember, membershipDescription, membershipTitle } from "../utils/membership";

const MAX_NICKNAME_LENGTH = 20;
const FRIEND_VIEWS = ["friends", "incoming", "outgoing", "blocked"];

const SETTINGS_TABS = [
    { value: "profile", label: "个人资料", icon: <PersonOutlineIcon /> },
    { value: "friends", label: "好友与隐私", icon: <GroupOutlinedIcon /> },
    { value: "invites", label: "邀请好友", icon: <ConfirmationNumberOutlinedIcon /> },
    { value: "security", label: "账号安全", icon: <ShieldOutlinedIcon /> },
];

const avatarText = (user) => Array.from(user?.nickname || user?.username || "用")[0];
const displayName = (user) => (
    user.nickname && user.nickname !== user.username
        ? `${user.nickname} (@${user.username})`
        : `@${user.username}`
);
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

    const trimmedNickname = nickname.trim();
    const nicknameLength = Array.from(trimmedNickname).length;
    const nicknameTooLong = nicknameLength > MAX_NICKNAME_LENGTH;

    const saveNickname = async (event) => {
        event?.preventDefault();
        if (saving || !trimmedNickname || nicknameTooLong || trimmedNickname === profile.nickname) return;
        setSaving(true);
        setMessage(null);
        try {
            const { data } = await api.updateProfile(trimmedNickname);
            setProfile(current => ({ ...current, nickname: data.nickname }));
            setNickname(data.nickname);
            onProfileUpdated(data.nickname);
            setMessage({ type: "success", text: "昵称已更新" });
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "昵称更新失败") });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Stack spacing={2.5}>
            {message && <Alert severity={message.type} onClose={() => setMessage(null)}>{message.text}</Alert>}
            <SectionPaper title="个人资料" description="用户名是账号的永久标识，昵称用于站内与牌桌展示（1-20 个字符）。">
                <Stack direction={{ xs: "column", sm: "row" }} spacing={3} alignItems={{ xs: "flex-start", sm: "center" }}>
                    <Avatar sx={{ width: 72, height: 72, bgcolor: "#177dff", fontSize: 28, fontWeight: 900 }}>
                        {avatarText(profile)}
                    </Avatar>
                    <Box component="form" noValidate onSubmit={saveNickname} sx={{ flex: 1, width: "100%" }}>
                        <Stack spacing={2}>
                            <TextField label="用户名" value={profile.username} disabled fullWidth helperText="用户名不可更改" />
                            <TextField
                                label="昵称"
                                value={nickname}
                                onChange={(event) => setNickname(event.target.value)}
                                fullWidth
                                error={nicknameTooLong}
                                helperText={nicknameTooLong
                                    ? `已超出上限（${nicknameLength}/${MAX_NICKNAME_LENGTH}，全站与牌桌统一最多 ${MAX_NICKNAME_LENGTH} 字）`
                                    : `${nicknameLength}/${MAX_NICKNAME_LENGTH}（全站与牌桌统一最多 ${MAX_NICKNAME_LENGTH} 字）`}
                            />
                            <Button
                                type="submit"
                                variant="contained"
                                disabled={saving || !trimmedNickname || nicknameTooLong || trimmedNickname === profile.nickname}
                                sx={{ alignSelf: { sm: "flex-start" } }}
                            >
                                {saving ? "保存中..." : "保存昵称"}
                            </Button>
                        </Stack>
                    </Box>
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
        </Stack>
    );
}

function UserRow({ user, secondary, actions }) {
    return (
        <ListItem
            divider
            sx={{
                px: 0,
                py: 1.25,
                minHeight: 72,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 1.5,
            }}
        >
            <Stack direction="row" alignItems="center" spacing={1.5} sx={{ flex: 1, minWidth: 0 }}>
                <Avatar sx={{ bgcolor: "#eaf3ff", color: "#177dff", fontWeight: 900, flexShrink: 0 }}>
                    {avatarText(user)}
                </Avatar>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography noWrap sx={{ fontWeight: 800, color: "#102033", fontSize: 15 }}>
                        {user.nickname || user.username}
                    </Typography>
                    <Typography noWrap sx={{ color: "#8491a3", fontSize: 13 }}>
                        {secondary || `@${user.username}`}
                    </Typography>
                </Box>
            </Stack>
            {actions && <Box sx={{ flexShrink: 0 }}>{actions}</Box>}
        </ListItem>
    );
}

function FriendsSettings({ onNotificationsChanged }) {
    const [searchParams, setSearchParams] = useSearchParams();
    const tabParam = searchParams.get("tab");
    const view = FRIEND_VIEWS.includes(tabParam) ? tabParam : "friends";

    const [allowFriendRequests, setAllowFriendRequests] = useState(true);
    const [privacySaving, setPrivacySaving] = useState(false);
    const [friends, setFriends] = useState([]);
    const [requests, setRequests] = useState({ incoming: [], outgoing: [] });
    const [blocks, setBlocks] = useState([]);
    const [username, setUsername] = useState("");
    const [blockUsername, setBlockUsername] = useState("");
    const [candidate, setCandidate] = useState(null);
    const [message, setMessage] = useState(null);
    const [loading, setLoading] = useState(true);
    const [confirmAction, setConfirmAction] = useState(null);

    const setView = (nextView) => {
        const nextParams = new URLSearchParams(searchParams);
        if (nextView === "friends") nextParams.delete("tab");
        else nextParams.set("tab", nextView);
        setSearchParams(nextParams, { replace: true });
    };

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [profileRes, friendsRes, requestsRes, blocksRes] = await Promise.all([
                api.getProfile(),
                api.getFriends(),
                api.getFriendRequests(),
                api.getBlocks(),
            ]);
            setAllowFriendRequests(Boolean(profileRes.data?.allow_friend_requests));
            setFriends(friendsRes.data);
            setRequests(requestsRes.data);
            setBlocks(blocksRes.data);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "好友与隐私数据加载失败") });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const updatePrivacy = async (checked) => {
        if (privacySaving) return;
        setPrivacySaving(true);
        setMessage(null);
        try {
            await api.updatePrivacy(checked);
            setAllowFriendRequests(checked);
            setMessage({ type: "success", text: checked ? "已允许好友申请" : "已暂停接收好友申请" });
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "隐私设置更新失败") });
        } finally {
            setPrivacySaving(false);
        }
    };

    const lookup = async () => {
        if (!username.trim()) return;
        setCandidate(null);
        setMessage(null);
        try {
            const { data } = await api.lookupUser(username.trim());
            setCandidate(data);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "未找到用户") });
        }
    };

    const runAction = async (action, successText, { clearBlockInput = false } = {}) => {
        setMessage(null);
        try {
            await action();
            setCandidate(null);
            setUsername("");
            if (clearBlockInput) setBlockUsername("");
            setConfirmAction(null);
            setMessage({ type: "success", text: successText });
            await load();
            onNotificationsChanged?.();
        } catch (error) {
            setConfirmAction(null);
            setMessage({ type: "error", text: errorText(error, "操作失败") });
        }
    };

    const sendRequest = () => runAction(() => api.sendFriendRequest(candidate.username), "好友申请已发送");

    const requestDirectBlock = () => {
        const target = blockUsername.trim();
        if (!target) return;
        setConfirmAction({ type: "block", user: { username: target, nickname: "" }, fromDirectInput: true });
    };

    return (
        <Stack spacing={2.5}>
            {message && <Alert severity={message.type} onClose={() => setMessage(null)}>{message.text}</Alert>}

            <SectionPaper title="好友隐私" description="关闭后，其他用户无法向你发起新的好友申请。">
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
                    <Box>
                        <Typography sx={{ fontWeight: 800, color: "#33445a" }}>允许好友申请</Typography>
                        <Typography sx={{ mt: 0.4, color: "#8491a3", fontSize: 13 }}>
                            已有好友关系不受影响。
                        </Typography>
                    </Box>
                    <Switch
                        checked={allowFriendRequests}
                        disabled={loading || privacySaving}
                        onChange={(event) => updatePrivacy(event.target.checked)}
                        slotProps={{ input: { "aria-label": "允许好友申请", role: "switch" } }}
                    />
                </Stack>
            </SectionPaper>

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
                    <Button variant="outlined" startIcon={<PersonSearchOutlinedIcon />} onClick={lookup} disabled={!username.trim()} sx={{ whiteSpace: "nowrap", flexShrink: 0 }}>
                        查找
                    </Button>
                </Stack>
                {candidate && (
                    <Paper elevation={0} sx={{ mt: 2, p: 2, border: "1px solid #dfe7f0", borderRadius: "8px" }}>
                        <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "center" }} justifyContent="space-between" spacing={2}>
                            <Stack direction="row" alignItems="center" spacing={1.5} sx={{ minWidth: 0 }}>
                                <Avatar sx={{ bgcolor: "#eaf3ff", color: "#177dff", fontWeight: 900, flexShrink: 0 }}>{avatarText(candidate)}</Avatar>
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography noWrap sx={{ fontWeight: 900, color: "#102033" }}>{candidate.nickname}</Typography>
                                    <Typography noWrap sx={{ color: "#8491a3", fontSize: 13 }}>@{candidate.username}</Typography>
                                </Box>
                            </Stack>
                            <Stack direction="row" spacing={1} alignItems="center" justifyContent={{ xs: "flex-end", sm: "flex-start" }} flexWrap="wrap" useFlexGap>
                                {candidate.relationship === "none" ? (
                                    <Button variant="contained" onClick={sendRequest} disabled={!candidate.allow_friend_requests}>
                                        {candidate.allow_friend_requests ? "发送申请" : "暂不接受申请"}
                                    </Button>
                                ) : (
                                    <Typography sx={{ color: "#66758a", fontWeight: 800, mr: 0.5 }}>
                                        {{ friends: "已是好友", outgoing_pending: "申请已发送", incoming_pending: "有待处理申请" }[candidate.relationship]}
                                    </Typography>
                                )}
                                <Button
                                    variant="outlined"
                                    color="error"
                                    startIcon={<BlockOutlinedIcon />}
                                    onClick={() => setConfirmAction({ type: "block", user: candidate })}
                                >
                                    拉黑
                                </Button>
                            </Stack>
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
                {view === "blocked" && (
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25} sx={{ mt: 1.5, mb: 1.5 }}>
                        <TextField
                            size="small"
                            value={blockUsername}
                            onChange={(event) => setBlockUsername(event.target.value)}
                            placeholder="输入用户名直接拉黑（非好友也可拉黑）"
                            fullWidth
                            onKeyDown={(event) => { if (event.key === "Enter") requestDirectBlock(); }}
                        />
                        <Button
                            variant="outlined"
                            color="error"
                            startIcon={<BlockOutlinedIcon />}
                            disabled={!blockUsername.trim()}
                            onClick={requestDirectBlock}
                            sx={{ whiteSpace: "nowrap", flexShrink: 0 }}
                        >
                            拉黑
                        </Button>
                    </Stack>
                )}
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
                                    <Stack direction="row" spacing={0.25}>
                                        <Tooltip title="删除好友">
                                            <IconButton size="small" color="error" aria-label="删除好友" onClick={() => setConfirmAction({ type: "remove", user: friend })}>
                                                <DeleteOutlineIcon />
                                            </IconButton>
                                        </Tooltip>
                                        <Tooltip title="拉黑">
                                            <IconButton size="small" aria-label="拉黑" onClick={() => setConfirmAction({ type: "block", user: friend })}>
                                                <BlockOutlinedIcon />
                                            </IconButton>
                                        </Tooltip>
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
                                    <Stack direction="row" spacing={0.25}>
                                        <Tooltip title="接受">
                                            <IconButton size="small" color="success" aria-label="接受" onClick={() => runAction(() => api.acceptFriendRequest(request.id), "已接受好友申请")}>
                                                <CheckIcon />
                                            </IconButton>
                                        </Tooltip>
                                        <Tooltip title="拒绝">
                                            <IconButton size="small" color="error" aria-label="拒绝" onClick={() => runAction(() => api.rejectFriendRequest(request.id), "已拒绝好友申请")}>
                                                <CloseIcon />
                                            </IconButton>
                                        </Tooltip>
                                        <Tooltip title="拉黑">
                                            <IconButton
                                                size="small"
                                                aria-label="拉黑"
                                                onClick={() => setConfirmAction({ type: "block", user: { username: request.username, nickname: request.nickname } })}
                                            >
                                                <BlockOutlinedIcon />
                                            </IconButton>
                                        </Tooltip>
                                    </Stack>
                                )}
                            />
                        ))}
                        {view === "outgoing" && requests.outgoing.map(request => (
                            <UserRow
                                key={request.id}
                                user={{ username: request.username, nickname: request.nickname }}
                                secondary={`等待 @${request.username} 处理`}
                                actions={<Button size="small" color="inherit" onClick={() => runAction(() => api.cancelFriendRequest(request.id), "好友申请已撤回")}>撤回</Button>}
                            />
                        ))}
                        {view === "blocked" && blocks.map(user => (
                            <UserRow
                                key={user.id}
                                user={user}
                                secondary={`@${user.username}`}
                                actions={<Button size="small" color="inherit" onClick={() => runAction(() => api.unblockUser(user.id), "已解除拉黑")}>解除</Button>}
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
                            ? `拉黑 ${confirmAction ? displayName(confirmAction.user) : ""} 后，将解除好友关系并取消双方待处理申请，且对方无法再查找或申请添加你。`
                            : `删除 ${confirmAction ? displayName(confirmAction.user) : ""} 后，对方会收到站内通知。`}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button color="inherit" onClick={() => setConfirmAction(null)}>取消</Button>
                    <Button
                        color="error"
                        variant="contained"
                        onClick={() => confirmAction?.type === "block"
                            ? runAction(
                                () => api.blockUser(confirmAction.user.username),
                                "用户已拉黑",
                                { clearBlockInput: Boolean(confirmAction.fromDirectInput) }
                            )
                            : runAction(() => api.removeFriend(confirmAction.user.id), "好友已删除")}
                    >
                        确认
                    </Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
}

function SecuritySettings({ onPasswordChanged, onCurrentSessionRevoked }) {
    return (
        <AccountSecurityPanel
            onPasswordChanged={onPasswordChanged}
            onCurrentSessionRevoked={onCurrentSessionRevoked}
        />
    );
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

function InviteSettings() {
    const [loading, setLoading] = useState(true);
    const [quota, setQuota] = useState(null);
    const [items, setItems] = useState([]);
    const [maxUses, setMaxUses] = useState("1");
    const [expiryOption, setExpiryOption] = useState("never");
    const [customDate, setCustomDate] = useState("");
    const [note, setNote] = useState("");
    const [creating, setCreating] = useState(false);
    const [revokingId, setRevokingId] = useState(null);
    const [confirmTarget, setConfirmTarget] = useState(null);
    const [latestInvite, setLatestInvite] = useState(null);
    const [message, setMessage] = useState(null);

    const loadInvites = async () => {
        try {
            const { data } = await api.getMyInvites();
            setQuota(data.quota);
            setItems(data.items || []);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "邀请码加载失败") });
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadInvites();
    }, []);

    const handleCopy = async (text, label) => {
        const ok = await copyToClipboard(text);
        setMessage(ok
            ? { type: "success", text: `${label}已复制到剪贴板` }
            : { type: "error", text: "复制失败，请手动选中复制" });
    };

    const createInvite = async () => {
        setMessage(null);
        const parsedUses = Number(maxUses);
        if (!Number.isInteger(parsedUses) || parsedUses < 1) {
            setMessage({ type: "error", text: "可用次数需为大于 0 的整数" });
            return;
        }
        const { expiresAt, error: expiryError } = buildExpiryIso(expiryOption, customDate);
        if (expiryError) {
            setMessage({ type: "error", text: expiryError });
            return;
        }
        setCreating(true);
        try {
            const { data } = await api.createMyInvite({
                maxUses: parsedUses,
                expiresAt,
                note: note.trim() || undefined,
            });
            setQuota(data.quota);
            setItems(current => [data.invite, ...current]);
            setLatestInvite(data.invite);
            setMaxUses("1");
            setExpiryOption("never");
            setCustomDate("");
            setNote("");
            setMessage({ type: "success", text: `邀请码 ${data.invite.formatted_code} 已生成` });
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "生成邀请码失败") });
        } finally {
            setCreating(false);
        }
    };

    const revokeInvite = async (target) => {
        if (!target) return;
        setRevokingId(target.id);
        setMessage(null);
        try {
            const { data } = await api.revokeMyInvite(target.id);
            setQuota(data.quota);
            setItems(current => current.map(item => item.id === target.id ? data.invite : item));
            if (latestInvite?.id === target.id) setLatestInvite(null);
            setMessage({ type: "success", text: `邀请码 ${target.formatted_code} 已撤销，未使用的名额已退回` });
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "撤销邀请码失败") });
        } finally {
            setRevokingId(null);
            setConfirmTarget(null);
        }
    };

    if (loading) return <Box sx={{ py: 8, textAlign: "center" }}><CircularProgress /></Box>;

    const remainingSlots = quota?.unlimited ? null : Number(quota?.remaining_slots ?? 0);

    return (
        <Stack spacing={2.5}>
            {message && <Alert severity={message.type} onClose={() => setMessage(null)}>{message.text}</Alert>}

            {quota && (
                <SectionPaper
                    title="我的邀请额度"
                    description="普通账号默认可邀请 3 人，有效会员默认可邀请 10 人；撤销未用完或已过期的邀请码后，剩余名额会自动退回。"
                >
                    <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }} flexWrap="wrap" useFlexGap>
                        <Chip
                            size="small"
                            label={quotaSourceLabel(quota)}
                            sx={{
                                fontWeight: 800,
                                bgcolor: quota.quota_source === "member" ? "#fff3c4" : "#eef6ff",
                                color: quota.quota_source === "member" ? "#6b4700" : "#177dff",
                            }}
                        />
                        {quota.quota_override !== null && (
                            <Typography variant="caption" color="text.secondary">
                                当前使用管理员设置的自定义额度（默认额度：{quota.default_quota} 人）
                            </Typography>
                        )}
                    </Stack>
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(4, minmax(0, 1fr))" }, gap: 1.5 }}>
                        {[
                            { label: "总额度", value: quota.unlimited ? "不限" : quota.effective_quota, color: "#177dff" },
                            { label: "已成功邀请", value: quota.used_slots, color: "#0f766e" },
                            { label: "待用预留", value: quota.unlimited ? "—" : quota.reserved_slots, color: "#b45309" },
                            { label: "剩余可分配", value: quota.unlimited ? "不限" : quota.remaining_slots, color: "#102033" },
                        ].map(tile => (
                            <Paper key={tile.label} elevation={0} sx={{ p: 2, border: "1px solid #e5edf5", borderRadius: "8px", bgcolor: "#fafcff" }}>
                                <Typography sx={{ fontSize: 12, fontWeight: 700, color: "#66758a" }}>{tile.label}</Typography>
                                <Typography sx={{ mt: 0.5, fontSize: 24, fontWeight: 950, color: tile.color }}>{tile.value}</Typography>
                            </Paper>
                        ))}
                    </Box>
                </SectionPaper>
            )}

            <SectionPaper
                title="生成邀请码"
                description="新用户凭你的邀请码或专属注册链接完成注册后，将自动登录进入 ScoreHub 并与你自动成为好友。"
            >
                <Stack spacing={2} sx={{ maxWidth: 620 }}>
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                        <TextField
                            label="可用次数"
                            type="number"
                            value={maxUses}
                            onChange={(event) => setMaxUses(event.target.value)}
                            inputProps={{ min: 1, max: remainingSlots !== null ? Math.max(remainingSlots, 1) : 1000 }}
                            helperText={remainingSlots !== null ? `最多可设 ${remainingSlots} 次` : "默认单次有效"}
                            sx={{ flex: 1 }}
                        />
                        <FormControl sx={{ flex: 1 }}>
                            <InputLabel id="my-invite-expiry-label">有效期</InputLabel>
                            <Select labelId="my-invite-expiry-label" id="my-invite-expiry" label="有效期" value={expiryOption} onChange={(event) => setExpiryOption(event.target.value)}>
                                <MenuItem value="never">永不过期</MenuItem>
                                <MenuItem value="7d">7 天后过期</MenuItem>
                                <MenuItem value="30d">30 天后过期</MenuItem>
                                <MenuItem value="custom">自定义日期</MenuItem>
                            </Select>
                        </FormControl>
                    </Stack>
                    {expiryOption === "custom" && (
                        <TextField
                            label="过期日期"
                            type="date"
                            value={customDate}
                            onChange={(event) => setCustomDate(event.target.value)}
                            InputLabelProps={{ shrink: true }}
                            inputProps={{ min: localDateInputMin() }}
                            sx={{ maxWidth: 260 }}
                        />
                    )}
                    <TextField
                        label="备注（可选）"
                        placeholder="例如：给周五牌局群的朋友"
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        inputProps={{ maxLength: 100 }}
                    />
                    <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Button
                            variant="contained"
                            startIcon={<ConfirmationNumberOutlinedIcon />}
                            onClick={createInvite}
                            disabled={creating || (remainingSlots !== null && remainingSlots <= 0)}
                        >
                            {creating ? "生成中..." : "生成邀请码"}
                        </Button>
                        {remainingSlots !== null && remainingSlots <= 0 && (
                            <Typography variant="body2" color="text.secondary">
                                当前剩余可分配名额为 0，可撤销下方未用完的邀请码以释放名额。
                            </Typography>
                        )}
                    </Stack>

                    {latestInvite && (
                        <Paper elevation={0} sx={{ p: 2, borderRadius: "8px", border: "1px solid #bfe0ff", bgcolor: "#f1f8ff" }}>
                            <Typography sx={{ fontSize: 13, fontWeight: 800, color: "#0f3d8a" }}>新邀请码已生成，可直接分享给好友</Typography>
                            <Typography sx={{ mt: 0.75, fontFamily: "monospace", fontSize: 22, fontWeight: 900, letterSpacing: "0.08em", color: "#102033" }}>
                                {latestInvite.formatted_code}
                            </Typography>
                            <Typography variant="caption" sx={{ display: "block", mt: 0.5, color: "#52657c", wordBreak: "break-all" }}>
                                {inviteShareUrl(latestInvite.formatted_code)}
                            </Typography>
                            <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
                                <Button size="small" variant="contained" startIcon={<LinkIcon />} onClick={() => handleCopy(inviteShareUrl(latestInvite.formatted_code), "注册链接")}>
                                    复制注册链接
                                </Button>
                                <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} onClick={() => handleCopy(latestInvite.formatted_code, "邀请码")}>
                                    复制邀请码
                                </Button>
                            </Stack>
                        </Paper>
                    )}
                </Stack>
            </SectionPaper>

            <SectionPaper title={`我创建的邀请码（${items.length}）`}>
                {items.length === 0 ? (
                    <Typography color="text.secondary">还没有生成过邀请码，点击上方按钮即可创建。</Typography>
                ) : (
                    <Stack spacing={1.5}>
                        {items.map(item => (
                            <Paper key={item.id} elevation={0} sx={{ p: 2, border: "1px solid #e5edf5", borderRadius: "8px" }}>
                                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "center" }} spacing={1.25}>
                                    <Stack direction="row" alignItems="center" spacing={1.25} flexWrap="wrap" useFlexGap>
                                        <Typography sx={{ fontFamily: "monospace", fontSize: 18, fontWeight: 900, letterSpacing: "0.06em", color: "#102033" }}>
                                            {item.formatted_code}
                                        </Typography>
                                        <InviteStatusChip status={item.status} />
                                        <Chip
                                            size="small"
                                            variant="outlined"
                                            label={`已用 ${item.used_count} / ${item.max_uses === null ? "不限" : item.max_uses}`}
                                            sx={{ fontWeight: 700 }}
                                        />
                                    </Stack>
                                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                                        {item.status === "active" && (
                                            <>
                                                <Button size="small" variant="outlined" startIcon={<LinkIcon />} onClick={() => handleCopy(inviteShareUrl(item.formatted_code), "注册链接")}>
                                                    复制链接
                                                </Button>
                                                <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} onClick={() => handleCopy(item.formatted_code, "邀请码")}>
                                                    复制码
                                                </Button>
                                                <Button
                                                    size="small"
                                                    color="error"
                                                    disabled={revokingId === item.id}
                                                    onClick={() => setConfirmTarget(item)}
                                                >
                                                    撤销
                                                </Button>
                                            </>
                                        )}
                                    </Stack>
                                </Stack>

                                <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 0.5, sm: 2 }} sx={{ mt: 1, color: "#66758a" }}>
                                    <Typography variant="caption">创建时间：{formatInviteDateTime(item.created_at)}</Typography>
                                    <Typography variant="caption">有效期：{formatInviteDateTime(item.expires_at)}</Typography>
                                    {item.note && <Typography variant="caption">备注：{item.note}</Typography>}
                                </Stack>

                                {item.uses?.length > 0 && (
                                    <Box sx={{ mt: 1.25, pt: 1.25, borderTop: "1px dashed #e5edf5" }}>
                                        <Typography variant="caption" sx={{ display: "block", mb: 0.75, fontWeight: 800, color: "#52657c" }}>
                                            已邀请注册用户：
                                        </Typography>
                                        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                                            {item.uses.map(use => (
                                                <Chip
                                                    key={use.id}
                                                    size="small"
                                                    label={`${use.nickname} (@${use.username})`}
                                                    sx={{ bgcolor: "#f3f7fc", fontWeight: 700 }}
                                                />
                                            ))}
                                        </Stack>
                                    </Box>
                                )}
                            </Paper>
                        ))}
                    </Stack>
                )}
            </SectionPaper>

            <Dialog open={Boolean(confirmTarget)} onClose={() => setConfirmTarget(null)}>
                <DialogTitle sx={{ fontWeight: 900 }}>撤销邀请码</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        确认撤销邀请码 {confirmTarget?.formatted_code} 吗？撤销后该码无法再用于注册，尚未使用的名额将退回你的剩余可分配额度。
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmTarget(null)}>返回</Button>
                    <Button color="error" variant="contained" onClick={() => revokeInvite(confirmTarget)}>确认撤销</Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
}

export default function Settings({
    section,
    onProfileUpdated,
    onMembershipLoaded,
    onPasswordChanged,
    onCurrentSessionRevoked,
    onNotificationsChanged,
}) {
    const navigate = useNavigate();

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 3, md: 5 } }}>
            <Container maxWidth="lg">
                <Typography sx={{ color: "#177dff", fontSize: 13, fontWeight: 800 }}>ACCOUNT SETTINGS</Typography>
                <Typography component="h1" variant="h4" sx={{ mt: 0.75, color: "#102033", fontWeight: 900 }}>用户设置</Typography>
                <Typography sx={{ mt: 1, mb: 3, color: "#66758a" }}>管理个人资料、好友与隐私、邀请码和账号安全。</Typography>

                <Paper elevation={0} sx={{ mb: 3, border: "1px solid #dfe7f0", borderRadius: "8px" }}>
                    <Tabs value={section} onChange={(_, value) => navigate(`/settings/${value}`)} variant="scrollable" allowScrollButtonsMobile>
                        {SETTINGS_TABS.map(tab => <Tab key={tab.value} value={tab.value} label={tab.label} icon={tab.icon} iconPosition="start" />)}
                    </Tabs>
                </Paper>

                {section === "profile" && <ProfileSettings onProfileUpdated={onProfileUpdated} onMembershipLoaded={onMembershipLoaded} />}
                {section === "friends" && <FriendsSettings onNotificationsChanged={onNotificationsChanged} />}
                {section === "invites" && <InviteSettings />}
                {section === "security" && (
                    <SecuritySettings
                        onPasswordChanged={onPasswordChanged}
                        onCurrentSessionRevoked={onCurrentSessionRevoked}
                    />
                )}
                <SiteFooter sx={{ mt: 4 }} />
            </Container>
        </Box>
    );
}
