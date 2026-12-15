import { useCallback, useEffect, useRef, useState } from "react";
import {
    Alert,
    Avatar,
    Box,
    Button,
    CircularProgress,
    Container,
    List,
    ListItem,
    ListItemAvatar,
    ListItemText,
    Paper,
    Stack,
    Tab,
    Tabs,
    Typography,
} from "@mui/material";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import DoneAllIcon from "@mui/icons-material/DoneAll";
import NotificationsNoneIcon from "@mui/icons-material/NotificationsNone";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import SiteFooter from "../components/SiteFooter";
import { formatLocalDateTime } from "../utils/dateTime";
import { membershipDescription, membershipTitle } from "../utils/membership";

const PAGE_SIZE = 30;

const notificationCopy = {
    friend_request: actor => `${actor} 向你发送了好友申请`,
    friend_accepted: actor => `${actor} 接受了你的好友申请`,
    friend_rejected: actor => `${actor} 拒绝了你的好友申请`,
    friend_removed: actor => `${actor} 删除了与你的好友关系`,
    security_password_changed: () => "你的账号密码已修改，所有设备已退出登录",
    admin_password_reset: () => "管理员已重置你的账号密码，所有设备已退出登录",
    admin_sessions_revoked: (_, item) => (
        Number(item.data?.revoked) > 0
            ? `管理员已强制退出你的 ${item.data.revoked} 台登录设备`
            : "管理员已强制退出你的所有登录设备"
    ),
    membership_activated: (_, item) => `会员已开通：${membershipTitle(item.data?.membership)}，${membershipDescription(item.data?.membership)}`,
    membership_updated: (_, item) => `会员状态已更新：${membershipTitle(item.data?.membership)}，${membershipDescription(item.data?.membership)}`,
    membership_revoked: () => "你的会员身份已取消，账号已恢复为普通用户",
    invite_code_used: (actor, item) => item.data?.auto_friended
        ? `${actor} 使用你的邀请码（${item.data?.formatted_code || item.data?.code || ""}）完成了注册，已自动成为好友`
        : `${actor} 使用你的邀请码（${item.data?.formatted_code || item.data?.code || ""}）完成了注册`,
    invite_auto_friended: (actor, item) => `你通过 ${actor} 的邀请码（${item.data?.formatted_code || item.data?.code || ""}）完成了注册，已自动成为好友`,
    invite_quota_updated: (_, item) => item.data?.quota
        ? `管理员已将你的邀请总额度调整为 ${item.data.quota.effective_quota} 人（当前剩余可分配 ${item.data.quota.remaining_slots} 人）`
        : "管理员已调整你的邀请额度",
};

function notificationTarget(item) {
    switch (item?.type) {
        case "friend_request":
            return "/settings/friends?tab=incoming";
        case "friend_accepted":
        case "invite_auto_friended":
            return "/settings/friends?tab=friends";
        case "friend_rejected":
        case "friend_removed":
            return "/settings/friends";
        case "invite_code_used":
        case "invite_quota_updated":
            return "/settings/invites";
        case "membership_activated":
        case "membership_updated":
        case "membership_revoked":
            return "/settings/profile";
        case "security_password_changed":
        case "admin_password_reset":
        case "admin_sessions_revoked":
            return "/settings/security";
        default:
            return null;
    }
}

const actorName = item => item.actor_nickname || item.actor_username || "系统";

export default function Notifications({ onNotificationsChanged }) {
    const navigate = useNavigate();
    const [filter, setFilter] = useState("all");
    const [items, setItems] = useState([]);
    const [nextCursor, setNextCursor] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [markingAll, setMarkingAll] = useState(false);
    const [error, setError] = useState("");
    const requestSeqRef = useRef(0);

    const load = useCallback(async (targetFilter) => {
        const seq = ++requestSeqRef.current;
        setLoading(true);
        setError("");
        try {
            const params = {
                limit: PAGE_SIZE,
                ...(targetFilter === "unread" ? { unreadOnly: "true" } : {}),
            };
            const { data } = await api.getNotifications(params);
            if (seq !== requestSeqRef.current) return;
            setItems(Array.isArray(data?.items) ? data.items : []);
            setNextCursor(data?.nextCursor ?? null);
        } catch (requestError) {
            if (seq !== requestSeqRef.current) return;
            setItems([]);
            setNextCursor(null);
            setError(requestError?.response?.data?.error || "通知加载失败，请稍后重试");
        } finally {
            if (seq === requestSeqRef.current) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        load(filter);
    }, [filter, load]);

    const loadMore = async () => {
        if (loadingMore || nextCursor === null) return;
        const seq = requestSeqRef.current;
        setLoadingMore(true);
        setError("");
        try {
            const params = {
                limit: PAGE_SIZE,
                cursor: nextCursor,
                ...(filter === "unread" ? { unreadOnly: "true" } : {}),
            };
            const { data } = await api.getNotifications(params);
            if (seq !== requestSeqRef.current) return;
            const incoming = Array.isArray(data?.items) ? data.items : [];
            setItems(current => {
                const seen = new Set(current.map(entry => entry.id));
                return [...current, ...incoming.filter(entry => !seen.has(entry.id))];
            });
            setNextCursor(data?.nextCursor ?? null);
        } catch (requestError) {
            if (seq !== requestSeqRef.current) return;
            setError(requestError?.response?.data?.error || "加载更多通知失败，请稍后重试");
        } finally {
            if (seq === requestSeqRef.current) {
                setLoadingMore(false);
            }
        }
    };

    const handleItemClick = async (item) => {
        const target = notificationTarget(item);
        if (!item.read_at) {
            setError("");
            try {
                await api.markNotificationRead(item.id);
                const nowIso = new Date().toISOString();
                setItems(current => {
                    const updated = current.map(entry => (
                        entry.id === item.id ? { ...entry, read_at: nowIso } : entry
                    ));
                    return filter === "unread" ? updated.filter(entry => !entry.read_at) : updated;
                });
                onNotificationsChanged?.();
            } catch (requestError) {
                setError(requestError?.response?.data?.error || "标记通知已读失败，请稍后重试");
                return;
            }
        }
        if (target) {
            navigate(target);
        }
    };

    const markAllRead = async () => {
        if (markingAll) return;
        setMarkingAll(true);
        setError("");
        try {
            await api.markAllNotificationsRead();
            const nowIso = new Date().toISOString();
            if (filter === "unread") {
                setItems([]);
                setNextCursor(null);
            } else {
                setItems(current => current.map(item => ({ ...item, read_at: item.read_at || nowIso })));
            }
            onNotificationsChanged?.();
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "全部标为已读失败，请稍后重试");
        } finally {
            setMarkingAll(false);
        }
    };

    const hasUnread = filter === "unread"
        ? items.length > 0
        : items.some(item => !item.read_at);

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 3, md: 5 } }}>
            <Container maxWidth="md">
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "flex-end" }} spacing={2} sx={{ mb: 2.5 }}>
                    <Box>
                        <Typography sx={{ color: "#177dff", fontSize: 13, fontWeight: 800 }}>NOTIFICATIONS</Typography>
                        <Typography component="h1" variant="h4" sx={{ mt: 0.75, color: "#102033", fontWeight: 900 }}>通知中心</Typography>
                        <Typography sx={{ mt: 1, color: "#66758a" }}>好友关系、账号安全和会员状态变化会显示在这里，点击可直达对应页面。</Typography>
                    </Box>
                    <Button
                        variant="outlined"
                        startIcon={<DoneAllIcon />}
                        onClick={markAllRead}
                        disabled={loading || markingAll || !hasUnread}
                    >
                        {markingAll ? "处理中..." : "全部标为已读"}
                    </Button>
                </Stack>

                <Paper elevation={0} sx={{ mb: 2, border: "1px solid #dfe7f0", borderRadius: "8px" }}>
                    <Tabs
                        value={filter}
                        onChange={(_, nextValue) => setFilter(nextValue)}
                        sx={{ px: 1 }}
                    >
                        <Tab value="all" label="全部" />
                        <Tab value="unread" label="未读" />
                    </Tabs>
                </Paper>

                {error && (
                    <Alert severity="error" onClose={() => setError("")} sx={{ mb: 2 }}>
                        {error}
                    </Alert>
                )}

                <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
                    {loading ? (
                        <Box sx={{ py: 10, textAlign: "center" }}><CircularProgress /></Box>
                    ) : items.length === 0 ? (
                        <Box sx={{ py: 10, textAlign: "center" }}>
                            <NotificationsNoneIcon sx={{ fontSize: 46, color: "#93a3b7" }} />
                            <Typography sx={{ mt: 1.5, color: "#33445a", fontWeight: 900 }}>
                                {filter === "unread" ? "暂无未读通知" : "暂时没有通知"}
                            </Typography>
                        </Box>
                    ) : (
                        <>
                            <List disablePadding>
                                {items.map(item => {
                                    const copy = notificationCopy[item.type] || (() => "收到一条新通知");
                                    const target = notificationTarget(item);
                                    return (
                                        <ListItem
                                            key={item.id}
                                            divider
                                            component="button"
                                            type="button"
                                            onClick={() => handleItemClick(item)}
                                            sx={{
                                                width: "100%",
                                                border: 0,
                                                textAlign: "left",
                                                cursor: target || !item.read_at ? "pointer" : "default",
                                                bgcolor: item.read_at ? "#ffffff" : "#f1f7ff",
                                                py: 2,
                                                "&:hover": { bgcolor: item.read_at ? "#f8fafc" : "#eaf3ff" },
                                            }}
                                        >
                                            <ListItemAvatar>
                                                <Avatar sx={{ bgcolor: item.read_at ? "#edf2f7" : "#177dff", color: item.read_at ? "#66758a" : "#fff", fontWeight: 900 }}>
                                                    {Array.from(actorName(item))[0]}
                                                </Avatar>
                                            </ListItemAvatar>
                                            <ListItemText
                                                primary={copy(actorName(item), item)}
                                                secondary={formatLocalDateTime(item.created_at)}
                                                primaryTypographyProps={{ fontWeight: item.read_at ? 600 : 900, color: "#102033" }}
                                                secondaryTypographyProps={{ color: "#8491a3", mt: 0.4 }}
                                            />
                                            {!item.read_at && (
                                                <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "#177dff", ml: 1.5, flexShrink: 0 }} />
                                            )}
                                            {target && (
                                                <ChevronRightIcon sx={{ color: "#93a3b7", ml: 1, flexShrink: 0 }} />
                                            )}
                                        </ListItem>
                                    );
                                })}
                            </List>
                            {nextCursor !== null && (
                                <Box sx={{ py: 2, textAlign: "center", borderTop: "1px solid #edf2f7" }}>
                                    <Button variant="outlined" onClick={loadMore} disabled={loadingMore}>
                                        {loadingMore ? "加载中..." : "加载更多"}
                                    </Button>
                                </Box>
                            )}
                        </>
                    )}
                </Paper>
                <SiteFooter sx={{ mt: 4 }} />
            </Container>
        </Box>
    );
}
