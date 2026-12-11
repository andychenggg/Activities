import { useCallback } from "react";
import { Alert, Box, CircularProgress } from "@mui/material";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/api";
import TexasHoldemTable from "../components/TexasHoldemTable";
import { useTexasSnapshot } from "../components/texasHoldem/online/useTexasSnapshot";

// 线下记分牌桌（带顶部导航栏）。线上对局跳到全屏路由 /games/texas-holdem/online/:gameId。
export default function TexasHoldemGame() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const inviteToken = searchParams.get("invite") || "";
    const inviteUrl = inviteToken ? `${window.location.origin}/?texas=${encodeURIComponent(inviteToken)}` : "";

    const fetcher = useCallback(() => api.getTexasHoldemGame(gameId), [gameId]);
    const send = useCallback(async (base, name, payload) => {
        const { data } = await api.texasHoldemCommand(gameId, { command: name, expectedRevision: base.game.revision, ...payload });
        return data;
    }, [gameId]);
    const { snapshot, error, loading, load, command } = useTexasSnapshot({
        fetcher,
        send,
        shouldPoll: data => data.game.play_mode !== "online",
    });

    const rotateInvite = async () => {
        const { data } = await api.rotateTexasHoldemInvite(gameId, { expectedRevision: snapshot.game.revision });
        setSearchParams({ invite: data.inviteToken });
        await load();
    };

    if (loading) return <Box sx={{ flex: 1, display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}><CircularProgress /></Box>;
    if (error && !snapshot) return <Box sx={{ flex: 1, p: 3, bgcolor: "#f6f8fb" }}><Alert severity="error">{error}</Alert></Box>;
    if (!snapshot) return null;
    if (snapshot.game.play_mode === "online") {
        return <Navigate replace to={`/games/texas-holdem/online/${gameId}${inviteToken ? `?invite=${encodeURIComponent(inviteToken)}` : ""}`} />;
    }
    // 创建者自己的座位；不能按 seats 里有 user_id 判断（线上桌其他登录用户的座位也有 user_id）
    return <TexasHoldemTable snapshot={snapshot} actorSeatId={snapshot.actor_seat_id || null} actorStatus={snapshot.actor_status} canManage mode="player" inviteUrl={inviteUrl} onCommand={command} onRotateInvite={rotateInvite} onBack={() => navigate("/games/texas-holdem")} />;
}
