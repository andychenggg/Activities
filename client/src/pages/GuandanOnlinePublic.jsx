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
import { api } from "../api/api";
import { fullViewportHeight } from "../utils/viewport";
import GuandanOnlineTable from "../components/guandan/online/GuandanOnlineTable";
import { useOnlinePolling } from "../components/guandan/online/useOnlinePolling";

// 邀请链接入口（/?guandan=令牌）：游客或登录用户均可打开，未坐下即观战。
export default function GuandanOnlinePublic({ token }) {
    const storageKey = `scorehub:guandan-guest:${token}`;
    const [participantToken, setParticipantToken] = useState(() => {
        try { return window.localStorage.getItem(storageKey) || ""; } catch { return ""; }
    });
    const [seatTarget, setSeatTarget] = useState(null);
    const [name, setName] = useState("");
    const [joinError, setJoinError] = useState("");
    const [joining, setJoining] = useState(false);

    const fetcher = useCallback(() => api.getPublicGuandanOnline(token, participantToken), [token, participantToken]);
    const { snapshot, error, loading, reload, accept, revisionRef, connectionWarning } = useOnlinePolling(fetcher);

    const command = async (commandName, payload = {}) => {
        const { data } = await api.publicGuandanOnlineCommand(token, {
            command: commandName,
            participantToken,
            expectedRevision: revisionRef.current,
            ...payload,
        });
        accept(data.snapshot);
        return data;
    };

    const join = async (seatIndex, guestName) => {
        if (joining) return;
        setJoining(true);
        setJoinError("");
        try {
            const { data } = await api.joinPublicGuandanOnline(token, { seatIndex, name: guestName, participantToken });
            if (data.participantToken) {
                try { window.localStorage.setItem(storageKey, data.participantToken); } catch { /* 隐私模式忽略 */ }
                setParticipantToken(data.participantToken);
            }
            accept(data.snapshot);
            setSeatTarget(null);
        } catch (requestError) {
            setJoinError(requestError?.response?.data?.error || "坐下失败，请换个座位再试。");
        } finally {
            setJoining(false);
        }
    };

    const sit = (seatIndex) => {
        if (snapshot?.logged_in) join(seatIndex, "");
        else { setSeatTarget(seatIndex); setJoinError(""); }
    };

    if (loading) {
        return <Box sx={{ ...fullViewportHeight(), display: "grid", placeItems: "center", bgcolor: "#0f3d2e" }}><CircularProgress color="warning" /></Box>;
    }
    if (!snapshot) {
        return <Box sx={{ ...fullViewportHeight(), display: "grid", placeItems: "center", p: 2, bgcolor: "#f6f8fb" }}><Alert severity="error">{error || "邀请链接不可用"}</Alert></Box>;
    }

    const canSit = snapshot.game.status === "lobby"
        && snapshot.viewer.seat_index === null
        && (snapshot.logged_in || snapshot.game.allow_guests);
    const lobbyNotice = !canSit && snapshot.viewer.seat_index === null && snapshot.game.status === "lobby" && !snapshot.logged_in && !snapshot.game.allow_guests
        ? "创建者设置了仅登录用户可坐下。登录 ScoreHub 后再打开这个链接即可坐下，现在可以观战。"
        : "";
    const backPath = typeof snapshot.game_path === "string" && snapshot.game_path
        ? snapshot.game_path
        : "/games/guandan";

    return (
        <>
            <GuandanOnlineTable
                snapshot={snapshot}
                connectionWarning={connectionWarning}
                lobbyNotice={lobbyNotice}
                onCommand={command}
                onRefresh={reload}
                onSit={canSit ? sit : null}
                detailPath={null}
                onNavigate={(path) => { window.location.href = path; }}
                onBack={snapshot.logged_in || snapshot.game_path ? () => { window.location.href = backPath; } : null}
            />
            <Dialog open={seatTarget !== null} onClose={() => !joining && setSeatTarget(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>坐到 {seatTarget !== null ? seatTarget + 1 : ""} 号位</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.5} sx={{ pt: 1 }}>
                        <Typography sx={{ fontSize: 13, color: "#66758a" }}>
                            不用注册，起个昵称就能和朋友一起打掼蛋。
                        </Typography>
                        {joinError && <Alert severity="error">{joinError}</Alert>}
                        <TextField
                            autoFocus
                            label="你的昵称"
                            value={name}
                            onChange={event => setName(event.target.value)}
                            inputProps={{ maxLength: 20 }}
                        />
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setSeatTarget(null)} disabled={joining}>取消</Button>
                    <Button variant="contained" color="warning" disabled={joining || !name.trim()} onClick={() => join(seatTarget, name.trim())}>
                        坐下
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
}
