import { useCallback, useEffect, useRef, useState } from "react";

// 轮询线上牌桌快照：出牌阶段约 1 秒一次（轮到电脑时 0.4 秒），大厅 2 秒，结束后停止；页面在后台时暂停。
// 只接受 revision 不倒退的快照，避免慢请求覆盖刚提交命令后的新状态。
function automatedTurn(snapshot) {
    const hand = snapshot?.table?.hand;
    if (!hand || snapshot.game.paused) return false;
    const automated = seat => {
        const player = snapshot.players.find(item => item.seat_index === seat);
        return Boolean(player && (player.is_bot || player.auto_play));
    };
    if (hand.status === "bidding" || hand.status === "playing") return automated(hand.current_seat);
    if (hand.status === "doubling") return snapshot.table.seats.some(seat => seat.doubled === null && seat.can_double !== false && automated(seat.seat_index));
    return false;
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

    const settled = snapshot?.game.status === "settled";
    // 轮到电脑或托管座位时 0.4 秒一查：电脑一出牌就能看到，不用再干等一个轮询周期
    const interval = snapshot?.game.online_status !== "playing" ? 2000 : automatedTurn(snapshot) ? 400 : 1000;
    useEffect(() => {
        if (settled) return undefined;
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible") reload();
        }, interval);
        const onVisible = () => { if (document.visibilityState === "visible") reload(); };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [reload, interval, settled]);

    return { snapshot, error, loading, reload, accept };
}
