import { useCallback, useEffect, useRef, useState } from "react";
import {
    Alert,
    Box,
    Button,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Paper,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import TexasHoldemTable from "../components/TexasHoldemTable";
import TexasOnlineTable from "../components/texasHoldem/online/TexasOnlineTable";
import { useTexasSnapshot } from "../components/texasHoldem/online/useTexasSnapshot";
import { api } from "../api/api";
import { fullViewportHeight } from "../utils/viewport";

const MAX_NICKNAME_LENGTH = 20;

export default function TexasHoldemPublic({ token }) {
    const storageKey = `scorehub:texas-holdem:${token}`;
    const [participantToken, setParticipantToken] = useState(() => {
        try { return window.localStorage.getItem(storageKey) || ""; } catch { return ""; }
    });
    const [name, setName] = useState("");
    const [joining, setJoining] = useState(false);
    const [guestJoinError, setGuestJoinError] = useState("");
    const [autoJoinError, setAutoJoinError] = useState("");
    const autoJoinAttemptedRef = useRef("");
    const joinRequestRef = useRef(false);

    const fetcher = useCallback(() => api.getPublicTexasHoldem(token, participantToken), [token, participantToken]);
    const send = useCallback(async (base, nameValue, payload) => {
        const { data } = await api.publicTexasHoldemCommand(token, { command: nameValue, participantToken, expectedRevision: base.game.revision, ...payload });
        return data;
    }, [token, participantToken]);
    // 线上桌没有令牌的观众也轮询，牌局才会持续推进；结束后不再轮询。线下桌只有加入后才轮询。
    const shouldPoll = useCallback((data) => (data.game.play_mode === "online" ? data.game.status !== "settled" : Boolean(participantToken)), [participantToken]);
    const { snapshot, setSnapshot, error, setError, loading, command } = useTexasSnapshot({ fetcher, send, shouldPoll, errorText: "分享链接不可用。" });

    const runAutoJoin = useCallback(async () => {
        if (joinRequestRef.current) return;
        joinRequestRef.current = true;
        setJoining(true);
        setAutoJoinError("");
        setError("");
        try {
            const { data } = await api.joinPublicTexasHoldem(token, {});
            try { window.localStorage.setItem(storageKey, data.participantToken); } catch { /* 隐私模式忽略 */ }
            setParticipantToken(data.participantToken);
            setSnapshot(data.snapshot);
        } catch (requestError) {
            setAutoJoinError(requestError?.response?.data?.error || "自动进入牌桌失败，请稍后重试。");
        } finally {
            joinRequestRef.current = false;
            setJoining(false);
        }
    }, [token, storageKey, setSnapshot, setError]);

    useEffect(() => {
        if (!snapshot || snapshot.mode !== "join" || !snapshot.logged_in) return;
        if (autoJoinAttemptedRef.current === token) return;
        autoJoinAttemptedRef.current = token;
        runAutoJoin();
    }, [snapshot, token, runAutoJoin]);

    const trimmedName = name.trim();
    const nameLength = Array.from(trimmedName).length;
    const nameTooLong = nameLength > MAX_NICKNAME_LENGTH;

    const joinAsGuest = async (event) => {
        event?.preventDefault();
        if (joinRequestRef.current || !trimmedName || nameTooLong) return;
        joinRequestRef.current = true;
        setJoining(true);
        setGuestJoinError("");
        setError("");
        try {
            const { data } = await api.joinPublicTexasHoldem(token, { name: trimmedName });
            try { window.localStorage.setItem(storageKey, data.participantToken); } catch { /* 隐私模式忽略 */ }
            setParticipantToken(data.participantToken);
            setSnapshot(data.snapshot);
        } catch (requestError) {
            const message = requestError?.response?.data?.error || "占座失败，请重新选择空座位。";
            setGuestJoinError(message);
            setError(message);
        } finally {
            joinRequestRef.current = false;
            setJoining(false);
        }
    };

    const isOnline = snapshot?.game?.play_mode === "online";
    const goHostTable = snapshot?.game_path ? () => { window.location.href = snapshot.game_path; } : null;

    if (loading) {
        return (
            <Box sx={{ ...fullViewportHeight("minHeight"), display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}>
                <CircularProgress />
            </Box>
        );
    }
    if (error && !snapshot) {
        return (
            <Box sx={{ ...fullViewportHeight("minHeight"), display: "grid", placeItems: "center", p: 2, bgcolor: "#f6f8fb" }}>
                <Alert severity="error">{error}</Alert>
            </Box>
        );
    }
    if (!snapshot) return null;

    const isLoggedInJoining = snapshot.mode === "join" && Boolean(snapshot.logged_in);

    if (isLoggedInJoining && !autoJoinError) {
        return (
            <Box sx={{ ...fullViewportHeight("minHeight"), display: "grid", placeItems: "center", p: 2, bgcolor: isOnline ? "#0b3b36" : "#f6f8fb" }}>
                <Stack spacing={2} alignItems="center" sx={{ textAlign: "center", maxWidth: 360 }}>
                    <CircularProgress color={isOnline ? "warning" : "primary"} />
                    <Typography sx={{ fontWeight: 800, color: isOnline ? "#ffffff" : "#102033" }}>
                        正在以 {snapshot.logged_in_nickname || "账号昵称"} 进入牌桌...
                    </Typography>
                    {goHostTable && (
                        <Button
                            variant="contained"
                            color={isOnline ? "warning" : "primary"}
                            startIcon={<ArrowBackIcon />}
                            onClick={goHostTable}
                        >
                            回到房主牌桌
                        </Button>
                    )}
                </Stack>
            </Box>
        );
    }

    if (isLoggedInJoining && autoJoinError) {
        return (
            <Box sx={{ ...fullViewportHeight("minHeight"), display: "grid", placeItems: "center", p: 2, bgcolor: "#f6f8fb" }}>
                <Paper elevation={0} sx={{ width: "100%", maxWidth: 420, p: 3, borderRadius: "10px", border: "1px solid #dfe7f0" }}>
                    <Stack spacing={2}>
                        <Typography variant="h6" sx={{ fontWeight: 900, color: "#102033" }}>
                            无法加入 {snapshot.game?.name || "德州扑克牌桌"}
                        </Typography>
                        <Alert severity="error">{autoJoinError}</Alert>
                        <Stack direction="row" spacing={1.25} flexWrap="wrap" useFlexGap>
                            <Button variant="contained" disabled={joining} onClick={runAutoJoin}>
                                {joining ? "重试中..." : "重试进入"}
                            </Button>
                            {goHostTable && (
                                <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={goHostTable}>
                                    回到房主牌桌
                                </Button>
                            )}
                            <Button color="inherit" onClick={() => { window.location.href = "/"; }}>
                                返回首页
                            </Button>
                        </Stack>
                    </Stack>
                </Paper>
            </Box>
        );
    }

    const inviteUrl = `${window.location.origin}/?texas=${encodeURIComponent(token)}`;
    const joinOpen = snapshot.mode === "join" && !snapshot.logged_in;

    return (
        <Box sx={{ ...fullViewportHeight(), display: "flex", flexDirection: "column", overflow: "hidden", bgcolor: isOnline ? "#0b3b36" : "#f6f8fb" }}>
            {isOnline ? (
                <>
                    {goHostTable && (
                        <Button
                            size="small"
                            variant="contained"
                            color="warning"
                            startIcon={<ArrowBackIcon />}
                            onClick={goHostTable}
                            sx={{
                                position: "fixed",
                                top: 52,
                                right: 12,
                                zIndex: 30,
                                borderRadius: 99,
                                fontWeight: 900,
                                boxShadow: "0 4px 14px rgba(0,0,0,0.35)",
                            }}
                        >
                            回到房主牌桌
                        </Button>
                    )}
                    <TexasOnlineTable
                        snapshot={snapshot}
                        actorSeatId={snapshot.actor_seat_id || null}
                        canManage={false}
                        mode={snapshot.mode}
                        inviteUrl={inviteUrl}
                        error={error}
                        onCommand={command}
                        onBack={goHostTable}
                    />
                </>
            ) : (
                <>
                    {goHostTable && (
                        <Alert
                            severity="info"
                            action={(
                                <Button size="small" variant="contained" onClick={goHostTable}>
                                    回到房主牌桌
                                </Button>
                            )}
                            sx={{ borderRadius: 0, flexShrink: 0, alignItems: "center" }}
                        >
                            你是本局房主，当前处于公开邀请视角。
                        </Alert>
                    )}
                    {error && !joinOpen && (
                        <Alert severity="error" sx={{ position: "fixed", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 20 }}>
                            {error}
                        </Alert>
                    )}
                    <TexasHoldemTable
                        snapshot={snapshot}
                        actorSeatId={snapshot.actor_seat_id || null}
                        actorStatus={snapshot.actor_status}
                        canManage={false}
                        mode={snapshot.mode}
                        inviteUrl={inviteUrl}
                        onCommand={command}
                        onBack={goHostTable}
                    />
                </>
            )}

            <Dialog open={joinOpen} fullWidth maxWidth="xs" PaperProps={{ sx: { borderRadius: "8px" } }}>
                <Box component="form" noValidate onSubmit={joinAsGuest}>
                    <DialogTitle sx={{ fontWeight: 900 }}>加入 {snapshot.game.name}</DialogTitle>
                    <DialogContent>
                        <Stack spacing={1.5} sx={{ pt: 1 }}>
                            {isOnline ? (
                                <>
                                    <Box sx={{ p: 1.25, borderRadius: "8px", bgcolor: "#e7f8f5" }}>
                                        <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033" }}>朋友邀请你来打线上德州扑克</Typography>
                                        <Typography sx={{ mt: 0.4, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>
                                            不用纸牌：系统洗牌发牌，你的底牌只有你看得到，轮到你时直接在手机上点按钮下注。只用虚拟筹码。
                                        </Typography>
                                    </Box>
                                    <Typography sx={{ color: "#66758a", fontSize: 13, lineHeight: 1.7 }}>
                                        1、输入昵称，进入观战<br />
                                        2、点空座位的「坐下」{snapshot.game.guest_can_sit ? "" : "（本桌仅登录用户可坐下）"}<br />
                                        3、轮到你时在底部选择弃牌、跟注或加注
                                    </Typography>
                                </>
                            ) : (
                                <>
                                    <Box sx={{ p: 1.25, borderRadius: "8px", bgcolor: "#eef6ff" }}>
                                        <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033" }}>朋友邀请你来打德州扑克</Typography>
                                        <Typography sx={{ mt: 0.4, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>
                                            大家用真的扑克牌打，这个页面代替筹码：每条街你在手机上填自己下了多少，系统自动算底池和输赢。
                                        </Typography>
                                    </Box>
                                    <Typography sx={{ color: "#66758a", fontSize: 13, lineHeight: 1.7 }}>
                                        1、输入昵称，进入观战<br />
                                        2、在牌桌上点空座位的「坐下」<br />
                                        3、等创建者开始，按页面提示填每条街的下注
                                    </Typography>
                                </>
                            )}
                            {guestJoinError && <Alert severity="error">{guestJoinError}</Alert>}
                            <TextField
                                label="你的昵称"
                                value={name}
                                onChange={event => setName(event.target.value)}
                                error={nameTooLong}
                                helperText={nameTooLong
                                    ? `已超出上限（${nameLength}/${MAX_NICKNAME_LENGTH}，最多 ${MAX_NICKNAME_LENGTH} 字）`
                                    : `${nameLength}/${MAX_NICKNAME_LENGTH}`}
                                autoFocus
                            />
                        </Stack>
                    </DialogContent>
                    <DialogActions sx={{ p: 2 }}>
                        <Button type="submit" variant="contained" disabled={joining || !trimmedName || nameTooLong}>
                            {joining ? "进入中..." : "进入观战"}
                        </Button>
                    </DialogActions>
                </Box>
            </Dialog>
        </Box>
    );
}
