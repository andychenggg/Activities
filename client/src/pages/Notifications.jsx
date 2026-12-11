import { useEffect, useState } from "react";
import {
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
    Typography,
} from "@mui/material";
import DoneAllIcon from "@mui/icons-material/DoneAll";
import NotificationsNoneIcon from "@mui/icons-material/NotificationsNone";
import { api } from "../api/api";
import { membershipDescription, membershipTitle } from "../utils/membership";

const notificationCopy = {
    friend_request: actor => `${actor} 向你发送了好友申请`,
    friend_accepted: actor => `${actor} 接受了你的好友申请`,
    friend_rejected: actor => `${actor} 拒绝了你的好友申请`,
    friend_removed: actor => `${actor} 删除了与你的好友关系`,
    security_password_changed: () => "你的账号密码已修改，所有设备已退出登录",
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

const actorName = item => item.actor_nickname || item.actor_username || "系统";

export default function Notifications({ onNotificationsChanged }) {
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);

    const load = async () => {
        try {
            const { data } = await api.getNotifications({ limit: 100 });
            setItems(data.items);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, []);

    const markRead = async (item) => {
        if (item.read_at) return;
        await api.markNotificationRead(item.id);
        setItems(current => current.map(entry => entry.id === item.id ? { ...entry, read_at: new Date().toISOString() } : entry));
        onNotificationsChanged();
    };

    const markAllRead = async () => {
        await api.markAllNotificationsRead();
        setItems(current => current.map(item => ({ ...item, read_at: item.read_at || new Date().toISOString() })));
        onNotificationsChanged();
    };

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#f6f8fb", py: { xs: 3, md: 5 } }}>
            <Container maxWidth="md">
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "stretch", sm: "flex-end" }} spacing={2} sx={{ mb: 3 }}>
                    <Box>
                        <Typography sx={{ color: "#177dff", fontSize: 13, fontWeight: 800 }}>NOTIFICATIONS</Typography>
                        <Typography component="h1" variant="h4" sx={{ mt: 0.75, color: "#102033", fontWeight: 900 }}>通知中心</Typography>
                        <Typography sx={{ mt: 1, color: "#66758a" }}>好友关系、账号安全和会员状态变化会显示在这里。</Typography>
                    </Box>
                    <Button variant="outlined" startIcon={<DoneAllIcon />} onClick={markAllRead} disabled={!items.some(item => !item.read_at)}>
                        全部标为已读
                    </Button>
                </Stack>

                <Paper elevation={0} sx={{ border: "1px solid #dfe7f0", borderRadius: "8px", overflow: "hidden" }}>
                    {loading ? (
                        <Box sx={{ py: 10, textAlign: "center" }}><CircularProgress /></Box>
                    ) : items.length === 0 ? (
                        <Box sx={{ py: 10, textAlign: "center" }}>
                            <NotificationsNoneIcon sx={{ fontSize: 46, color: "#93a3b7" }} />
                            <Typography sx={{ mt: 1.5, color: "#33445a", fontWeight: 900 }}>暂时没有通知</Typography>
                        </Box>
                    ) : (
                        <List disablePadding>
                            {items.map(item => {
                                const copy = notificationCopy[item.type] || (() => "收到一条新通知");
                                return (
                                    <ListItem
                                        key={item.id}
                                        divider
                                        component="button"
                                        type="button"
                                        onClick={() => markRead(item)}
                                        sx={{
                                            width: "100%",
                                            border: 0,
                                            textAlign: "left",
                                            cursor: item.read_at ? "default" : "pointer",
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
                                            secondary={new Date(item.created_at).toLocaleString("zh-CN")}
                                            primaryTypographyProps={{ fontWeight: item.read_at ? 600 : 900, color: "#102033" }}
                                            secondaryTypographyProps={{ color: "#8491a3", mt: 0.4 }}
                                        />
                                        {!item.read_at && <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "#177dff", ml: 2 }} />}
                                    </ListItem>
                                );
                            })}
                        </List>
                    )}
                </Paper>
            </Container>
        </Box>
    );
}
