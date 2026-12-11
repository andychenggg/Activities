import { useCallback, useEffect, useRef, useState } from "react";

// 轮询线上牌桌快照：出牌阶段约 1 秒一次，大厅 2 秒，结束后停止；页面在后台时暂停。
// 只接受 revision 不倒退的快照，避免慢请求覆盖刚提交命令后的新状态。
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
    const interval = snapshot?.game.online_status === "playing" ? 1000 : 2000;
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

    // revisionRef：最新已接受的 revision，连续发命令时用它而不是渲染时的旧值
    return { snapshot, error, loading, reload, accept, revisionRef };
}
