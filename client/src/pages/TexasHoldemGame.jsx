import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, CircularProgress } from "@mui/material";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/api";
import TexasHoldemTable from "../components/TexasHoldemTable";
import TexasHoldemOnlineTable from "../components/TexasHoldemOnlineTable";
import { canRetryAfterConflict, pollIntervalFor } from "../utils/texasHoldemOnline";

export default function TexasHoldemGame() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const [snapshot, setSnapshot] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const inviteToken = searchParams.get("invite") || "";
    const inviteUrl = inviteToken ? `${window.location.origin}/?texas=${encodeURIComponent(inviteToken)}` : "";

    const snapshotRef = useRef(null);
    snapshotRef.current = snapshot;

    const load = useCallback(async () => {
        try {
            const { data } = await api.getTexasHoldemGame(gameId);
            setSnapshot(data);
            setError("");
            return data;
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "牌局加载失败，请稍后重试。");
        } finally {
            setLoading(false);
        }
    }, [gameId]);

    useEffect(() => { load(); }, [load]);
    const interval = pollIntervalFor(snapshot);
    useEffect(() => {
        const timer = window.setInterval(load, interval);
        return () => window.clearInterval(timer);
    }, [load, interval]);

    // 创建者自己的座位；不能按 seats 里有 user_id 判断（线上桌其他登录用户的座位也有 user_id）
    const actorSeatId = snapshot?.actor_seat_id || null;

    const command = async (name, payload = {}) => {
        const run = async (base) => {
            const { data } = await api.texasHoldemCommand(gameId, { command: name, expectedRevision: base.game.revision, ...payload });
            if (data.snapshot) setSnapshot(data.snapshot);
            else await load();
        };
        const before = snapshotRef.current;
        try {
            await run(before);
        } catch (requestError) {
            // 线上桌电脑行动/轮询推进会频繁改变 revision：拿到最新状态后按规则自动重试一次
            if (requestError?.response?.status !== 409 || !before?.online) throw requestError;
            const fresh = await load();
            if (!canRetryAfterConflict(name, before, fresh)) throw requestError;
            await run(fresh);
        }
    };

    const rotateInvite = async () => {
        const { data } = await api.rotateTexasHoldemInvite(gameId, { expectedRevision: snapshot.game.revision });
        setSearchParams({ invite: data.inviteToken });
        await load();
    };

    if (loading) return <Box sx={{ flex: 1, display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}><CircularProgress /></Box>;
    if (error || !snapshot) return <Box sx={{ flex: 1, p: 3, bgcolor: "#f6f8fb" }}><Alert severity="error">{error || "无法加载牌局"}</Alert></Box>;
    if (snapshot.game.play_mode === "online") {
        return <TexasHoldemOnlineTable snapshot={snapshot} actorSeatId={actorSeatId} canManage mode="player" inviteUrl={inviteUrl} onCommand={command} onRotateInvite={rotateInvite} onBack={() => navigate("/games/texas-holdem")} onOpenGuide={() => navigate("/games/texas-holdem?guide=online")} />;
    }
    return <TexasHoldemTable snapshot={snapshot} actorSeatId={actorSeatId} actorStatus={snapshot.actor_status} canManage mode="player" inviteUrl={inviteUrl} onCommand={command} onRotateInvite={rotateInvite} onBack={() => navigate("/games/texas-holdem")} />;
}
