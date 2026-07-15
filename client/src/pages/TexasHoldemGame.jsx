import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Box, CircularProgress } from "@mui/material";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/api";
import TexasHoldemTable from "../components/TexasHoldemTable";

export default function TexasHoldemGame() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const [snapshot, setSnapshot] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const inviteToken = searchParams.get("invite") || "";
    const inviteUrl = inviteToken ? `${window.location.origin}/?texas=${encodeURIComponent(inviteToken)}` : "";

    const load = useCallback(async () => {
        try {
            const { data } = await api.getTexasHoldemGame(gameId);
            setSnapshot(data);
            setError("");
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "牌局加载失败，请稍后重试。");
        } finally {
            setLoading(false);
        }
    }, [gameId]);

    useEffect(() => { load(); }, [load]);
    useEffect(() => {
        const timer = window.setInterval(load, 1500);
        return () => window.clearInterval(timer);
    }, [load]);

    const actorSeatId = useMemo(() => snapshot?.seats?.find(seat => seat.user_id)?.id || null, [snapshot]);

    const command = async (name, payload = {}) => {
        const { data } = await api.texasHoldemCommand(gameId, { command: name, expectedRevision: snapshot.game.revision, ...payload });
        if (data.snapshot) setSnapshot(data.snapshot);
        else await load();
    };

    const rotateInvite = async () => {
        const { data } = await api.rotateTexasHoldemInvite(gameId, { expectedRevision: snapshot.game.revision });
        setSearchParams({ invite: data.inviteToken });
        await load();
    };

    if (loading) return <Box sx={{ flex: 1, display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}><CircularProgress /></Box>;
    if (error || !snapshot) return <Box sx={{ flex: 1, p: 3, bgcolor: "#f6f8fb" }}><Alert severity="error">{error || "无法加载牌局"}</Alert></Box>;
    return <TexasHoldemTable snapshot={snapshot} actorSeatId={actorSeatId} actorStatus={snapshot.actor_status} canManage mode="player" inviteUrl={inviteUrl} onCommand={command} onRotateInvite={rotateInvite} onBack={() => navigate("/games/texas-holdem")} />;
}
