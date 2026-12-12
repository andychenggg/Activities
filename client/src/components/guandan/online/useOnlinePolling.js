import { useCallback, useEffect, useRef, useState } from "react";

// 轮询线上掼蛋牌桌快照：出牌/进贡阶段约 1 秒一次（轮到电脑或托管座位时 0.4 秒），大厅 2 秒，结束后停止；后台暂停。
function automatedTurn(snapshot) {
    const hand = snapshot?.table?.hand;
    if (!hand || snapshot.game.paused || hand.phase === "finished") return false;
    const acting = hand.acting_seats || [];
    return acting.some(seatIdx => {
        const player = snapshot.players.find(item => item.seat_index === seatIdx);
        return Boolean(player && (player.is_bot || player.auto_play));
    });
}

export function useOnlinePolling(fetcher) {
    const [snapshot, setSnapshot] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const revisionRef = useRef(-1);

    const accept = useCallback((data) => {
        if (!data) return;
        if (Number(data.game.revision) < revisionRef.current) return;
        revisionRef.current = Number(data.game.revision);
        setSnapshot(data);
        setError("");
    }, []);

    const reload = useCallback(async () => {
        try {
            const { data } = await fetcher();
            accept(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "牌桌加载失败，请稍后重试。");
        } finally {
            setLoading(false);
        }
    }, [fetcher, accept]);

    useEffect(() => {
        revisionRef.current = -1;
        const timer = window.setTimeout(reload, 0);
        return () => window.clearTimeout(timer);
    }, [reload]);

    const completed = snapshot?.game.status === "completed";
    const interval = snapshot?.game.status !== "playing" ? 2000 : automatedTurn(snapshot) ? 400 : 1000;
    useEffect(() => {
        if (completed) return undefined;
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible") reload();
        }, interval);
        const onVisible = () => { if (document.visibilityState === "visible") reload(); };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [reload, interval, completed]);

    return { snapshot, error, loading, reload, accept, revisionRef };
}
