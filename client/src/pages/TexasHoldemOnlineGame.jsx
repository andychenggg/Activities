import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, Stack } from "@mui/material";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/api";
import { fullViewportHeight } from "../utils/viewport";
import TexasOnlineTable from "../components/texasHoldem/online/TexasOnlineTable";
import { useTexasSnapshot } from "../components/texasHoldem/online/useTexasSnapshot";

const inviteKey = (gameId) => `scorehub:texas-holdem-invite:${gameId}`;

// 登录用户（创建者）的线上德扑全屏牌桌，不带顶部导航栏。
export default function TexasHoldemOnlineGame() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    // 邀请令牌只在创建/轮换时返回一次：存在本机，刷新后仍能复制邀请链接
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

    const fetcher = useCallback(() => api.getTexasHoldemGame(gameId), [gameId]);
    const send = useCallback(async (base, name, payload) => {
        const { data } = await api.texasHoldemCommand(gameId, { command: name, expectedRevision: base.game.revision, ...payload });
        return data;
    }, [gameId]);
    const { snapshot, error, loading, load, command } = useTexasSnapshot({
        fetcher,
        send,
        shouldPoll: data => data.game.status !== "settled",
    });

    const rotateInvite = async () => {
        const { data } = await api.rotateTexasHoldemInvite(gameId, { expectedRevision: snapshot.game.revision });
        try { window.localStorage.setItem(inviteKey(gameId), data.inviteToken); } catch { /* 忽略 */ }
        setInviteToken(data.inviteToken);
        await load();
    };

    if (loading) return <Box sx={{ ...fullViewportHeight(), display: "grid", placeItems: "center", bgcolor: "#0b3b36" }}><CircularProgress color="secondary" /></Box>;
    if (!snapshot) {
        return <Box sx={{ ...fullViewportHeight(), display: "grid", placeItems: "center", p: 2 }}>
            <Stack spacing={2} alignItems="center"><Alert severity="error">{error || "牌局加载失败"}</Alert><Button onClick={() => navigate("/games/texas-holdem")}>返回德州扑克</Button></Stack>
        </Box>;
    }
    if (snapshot.game.play_mode !== "online") return <Navigate replace to={`/games/texas-holdem/${gameId}`} />;
    const inviteUrl = inviteToken ? `${window.location.origin}/?texas=${encodeURIComponent(inviteToken)}` : "";
    return <TexasOnlineTable
        snapshot={snapshot}
        actorSeatId={snapshot.actor_seat_id || null}
        canManage
        mode="player"
        inviteUrl={inviteUrl}
        error={error}
        onCommand={command}
        onRotateInvite={rotateInvite}
        onBack={() => navigate("/games/texas-holdem")}
        onOpenGuide={() => navigate("/games/texas-holdem?guide=online")}
    />;
}
