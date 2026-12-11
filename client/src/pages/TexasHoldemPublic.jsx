import { useCallback, useState } from "react";
import {
    Alert,
    Box,
    Button,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import TexasHoldemTable from "../components/TexasHoldemTable";
import TexasOnlineTable from "../components/texasHoldem/online/TexasOnlineTable";
import { useTexasSnapshot } from "../components/texasHoldem/online/useTexasSnapshot";
import { api } from "../api/api";
import { fullViewportHeight } from "../utils/viewport";

export default function TexasHoldemPublic({ token }) {
    const storageKey = `scorehub:texas-holdem:${token}`;
    const [participantToken, setParticipantToken] = useState(() => {
        try { return window.localStorage.getItem(storageKey) || ""; } catch { return ""; }
    });
    const [name, setName] = useState("");
    const [joining, setJoining] = useState(false);

    const fetcher = useCallback(() => api.getPublicTexasHoldem(token, participantToken), [token, participantToken]);
    const send = useCallback(async (base, nameValue, payload) => {
        const { data } = await api.publicTexasHoldemCommand(token, { command: nameValue, participantToken, expectedRevision: base.game.revision, ...payload });
        return data;
    }, [token, participantToken]);
    // 线上桌没有令牌的观众也轮询，牌局才会持续推进；结束后不再轮询。线下桌只有加入后才轮询。
    const shouldPoll = useCallback((data) => (data.game.play_mode === "online" ? data.game.status !== "settled" : Boolean(participantToken)), [participantToken]);
    const { snapshot, setSnapshot, error, setError, loading, command } = useTexasSnapshot({ fetcher, send, shouldPoll, errorText: "分享链接不可用。" });

    const join = async () => {
        if (joining) return;
        setJoining(true);
        try {
            const { data } = await api.joinPublicTexasHoldem(token, { name });
            try { window.localStorage.setItem(storageKey, data.participantToken); } catch { /* 隐私模式忽略 */ }
            setParticipantToken(data.participantToken);
            setSnapshot(data.snapshot);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "占座失败，请重新选择空座位。");
        } finally {
            setJoining(false);
        }
    };

    const isOnline = snapshot?.game?.play_mode === "online";
    if (loading) return <Box sx={{ ...fullViewportHeight("minHeight"), display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}><CircularProgress /></Box>;
    if (error && !snapshot) return <Box sx={{ ...fullViewportHeight("minHeight"), display: "grid", placeItems: "center", p: 2, bgcolor: "#f6f8fb" }}><Alert severity="error">{error}</Alert></Box>;
    if (!snapshot) return null;

    const inviteUrl = `${window.location.origin}/?texas=${encodeURIComponent(token)}`;
    const joinOpen = snapshot.mode === "join";
    return <Box sx={{ ...fullViewportHeight(), display: "flex", flexDirection: "column", overflow: "hidden", bgcolor: isOnline ? "#0b3b36" : "#f6f8fb" }}>
        {isOnline
            ? <TexasOnlineTable snapshot={snapshot} actorSeatId={snapshot.actor_seat_id || null} canManage={false} mode={snapshot.mode} inviteUrl={inviteUrl} error={error} onCommand={command} />
            : <>
                {error && <Alert severity="error" sx={{ position: "fixed", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 20 }}>{error}</Alert>}
                <TexasHoldemTable snapshot={snapshot} actorSeatId={snapshot.actor_seat_id || null} actorStatus={snapshot.actor_status} canManage={false} mode={snapshot.mode} inviteUrl={inviteUrl} onCommand={command} />
            </>}
        <Dialog open={joinOpen} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "8px" } }}>
            <DialogTitle sx={{ fontWeight: 900 }}>加入 {snapshot.game.name}</DialogTitle>
            <DialogContent><Stack spacing={1.5} sx={{ pt: 1 }}>{isOnline ? <><Box sx={{ p: 1.25, borderRadius: "8px", bgcolor: "#e7f8f5" }}><Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033" }}>朋友邀请你来打线上德州扑克</Typography><Typography sx={{ mt: 0.4, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>不用纸牌：系统洗牌发牌，你的底牌只有你看得到，轮到你时直接在手机上点按钮下注。只用虚拟筹码。</Typography></Box><Typography sx={{ color: "#66758a", fontSize: 13, lineHeight: 1.7 }}>1、输入昵称，进入观战<br />2、点空座位的「坐下」{snapshot.game.guest_can_sit ? "" : "（本桌仅登录用户可坐下）"}<br />3、轮到你时在底部选择弃牌、跟注或加注</Typography></> : <><Box sx={{ p: 1.25, borderRadius: "8px", bgcolor: "#eef6ff" }}><Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033" }}>朋友邀请你来打德州扑克</Typography><Typography sx={{ mt: 0.4, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>大家用真的扑克牌打，这个页面代替筹码：每条街你在手机上填自己下了多少，系统自动算底池和输赢。</Typography></Box><Typography sx={{ color: "#66758a", fontSize: 13, lineHeight: 1.7 }}>1、输入昵称，进入观战<br />2、在牌桌上点空座位的「坐下」<br />3、等创建者开始，按页面提示填每条街的下注</Typography></>}<TextField label="你的昵称" value={name} onChange={event => setName(event.target.value)} inputProps={{ maxLength: 20 }} autoFocus /></Stack></DialogContent>
            <DialogActions sx={{ p: 2 }}><Button variant="contained" onClick={join} disabled={joining || !name.trim()}>{joining ? "进入中" : "进入观战"}</Button></DialogActions>
        </Dialog>
    </Box>;
}
