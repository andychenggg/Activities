import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, Stack } from "@mui/material";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/api";
import { fullViewportHeight } from "../utils/viewport";
import GuandanOnlineTable from "../components/guandan/online/GuandanOnlineTable";
import { useOnlinePolling } from "../components/guandan/online/useOnlinePolling";

const inviteKey = (gameId) => `scorehub:guandan-invite:${gameId}`;

// 登录用户（创建者或已坐下的玩家）按牌局 ID 进入线上掼蛋全屏牌桌。
export default function GuandanOnlineGame() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const [inviteToken, setInviteToken] = useState(() => {
        const fromUrl = searchParams.get("invite");
        if (fromUrl) {
            try { window.localStorage.setItem(inviteKey(gameId), fromUrl); } catch { /* 隐私模式忽略 */ }
            return fromUrl;
        }
        try { return window.localStorage.getItem(inviteKey(gameId)) || ""; } catch { return ""; }
    });
    const cleaned = useRef(false);
    useEffect(() => {
        if (cleaned.current || !searchParams.get("invite")) return;
        cleaned.current = true;
        setSearchParams({}, { replace: true });
    }, [searchParams, setSearchParams]);

    const fetcher = useCallback(() => api.getGuandanOnlineGame(gameId), [gameId]);
    const { snapshot, error, loading, reload, accept, revisionRef, connectionWarning } = useOnlinePolling(fetcher);

    const command = async (name, payload = {}) => {
        const { data } = await api.guandanOnlineCommand(gameId, { command: name, expectedRevision: revisionRef.current, ...payload });
        accept(data.snapshot);
        return data;
    };

    const rotated = (data) => {
        if (!data?.inviteToken) return;
        try { window.localStorage.setItem(inviteKey(gameId), data.inviteToken); } catch { /* 忽略 */ }
        setInviteToken(data.inviteToken);
    };

    if (loading) {
        return <Box sx={{ ...fullViewportHeight(), display: "grid", placeItems: "center", bgcolor: "#0f3d2e" }}><CircularProgress color="warning" /></Box>;
    }
    if (!snapshot) {
        return (
            <Box sx={{ ...fullViewportHeight(), display: "grid", placeItems: "center", p: 2 }}>
                <Stack spacing={2} alignItems="center">
                    <Alert severity="error">{error || "牌局加载失败"}</Alert>
                    <Button onClick={() => navigate("/games/guandan")}>返回掼蛋</Button>
                </Stack>
            </Box>
        );
    }

    const inviteUrl = inviteToken ? `${window.location.origin}/?guandan=${encodeURIComponent(inviteToken)}` : "";
    return (
        <GuandanOnlineTable
            snapshot={snapshot}
            connectionWarning={connectionWarning}
            onCommand={command}
            onRefresh={reload}
            onBack={() => navigate("/games/guandan")}
            inviteUrl={snapshot.viewer.can_manage ? inviteUrl : ""}
            onRotateInvite={rotated}
            detailPath={`/games/guandan/${gameId}`}
            onNavigate={navigate}
        />
    );
}
