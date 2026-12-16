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
    const [isOffline, setIsOffline] = useState(() => (typeof navigator !== "undefined" ? navigator.onLine === false : false));
    const [consecutiveErrors, setConsecutiveErrors] = useState(0);
    const revisionRef = useRef(-1);

    const accept = useCallback((data) => {
        if (!data) return;
        if (Number(data.game.revision) < revisionRef.current) return;
        revisionRef.current = Number(data.game.revision);
        setSnapshot(data);
        setError("");
        setConsecutiveErrors(0);
        setIsOffline(false);
    }, []);

    const reload = useCallback(async () => {
        try {
            const { data } = await fetcher();
            accept(data);
        } catch (requestError) {
            setError(requestError?.response?.data?.error || "牌桌加载失败，请稍后重试。");
            setConsecutiveErrors(prev => prev + 1);
            if (typeof navigator !== "undefined" && navigator.onLine === false) {
                setIsOffline(true);
            }
        } finally {
            setLoading(false);
        }
    }, [fetcher, accept]);

    useEffect(() => {
        revisionRef.current = -1;
        const timer = window.setTimeout(reload, 0);
        return () => window.clearTimeout(timer);
    }, [reload]);

    useEffect(() => {
        const onOffline = () => setIsOffline(true);
        const onOnline = () => {
            setIsOffline(false);
            reload();
        };
        window.addEventListener("offline", onOffline);
        window.addEventListener("online", onOnline);
        return () => {
            window.removeEventListener("offline", onOffline);
            window.removeEventListener("online", onOnline);
        };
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

    const connectionWarning = isOffline
        ? "网络已断开，正在等待重连…"
        : (consecutiveErrors >= 2 ? "连接中断，正在尝试重连…" : "");

    return { snapshot, error, loading, reload, accept, revisionRef, isOffline, consecutiveErrors, connectionWarning };
}
