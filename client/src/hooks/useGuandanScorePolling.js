import { useCallback, useEffect, useRef, useState } from "react";
import { extractGuandanScoreError } from "../api/guandanScoreAdapter";

// 掼蛋线下记分自适应轮询 Hook（严格对齐后端契约 room.revision / sinceRevision）：
// - 大厅或局间可换座阶段：2s
// - 存在待确认提案或待审批认领（含本地正在等待审批的认领）：2s
// - 牌局进行中空闲：5s
// - 整场结束后（room.status === 'finished'）：停止轮询
// - 监听 visibilitychange / focus，切回前台立即刷新
// - 携带 sinceRevision，服务端返回 { unchanged: true, revision } 时不覆盖快照；递增请求序号防并发覆盖。

export const POLL_INTERVAL_FAST_MS = 2000;
export const POLL_INTERVAL_IDLE_MS = 5000;

export function computeGuandanScorePollInterval(snapshot, { hasLocalPendingClaim = false } = {}) {
    if (!snapshot?.room) return POLL_INTERVAL_FAST_MS;
    if (snapshot.room.status === "finished") return null;
    if (snapshot.room.status === "lobby" || snapshot.room.canManageSeats) return POLL_INTERVAL_FAST_MS;
    const hasPendingProposal = Boolean(snapshot.pendingProposal);
    const hasPendingClaims = Boolean(snapshot.claimRequests?.some(c => c.status === "pending")) || hasLocalPendingClaim;
    if (hasPendingProposal || hasPendingClaims) return POLL_INTERVAL_FAST_MS;
    return POLL_INTERVAL_IDLE_MS;
}

export function useGuandanScorePolling(fetcher, { onSnapshot, hasLocalPendingClaim = false } = {}) {
    const [snapshot, setSnapshot] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [refreshing, setRefreshing] = useState(false);

    const revisionRef = useRef(-1);
    const requestSeqRef = useRef(0);
    const inFlightCountRef = useRef(0);
    const onSnapshotRef = useRef(onSnapshot);

    useEffect(() => {
        onSnapshotRef.current = onSnapshot;
    }, [onSnapshot]);

    const accept = useCallback((nextSnapshot) => {
        if (!nextSnapshot || nextSnapshot.unchanged || !nextSnapshot.room) return;
        const nextRev = Number(nextSnapshot.room.revision ?? 0);
        if (nextRev < revisionRef.current) return;
        revisionRef.current = nextRev;
        requestSeqRef.current += 1;
        setSnapshot(nextSnapshot);
        setLoading(false);
        setRefreshing(false);
        setError("");
        onSnapshotRef.current?.(nextSnapshot);
    }, []);

    const reload = useCallback(async ({ force = false, silent = false } = {}) => {
        if (inFlightCountRef.current > 0 && !force) return;
        inFlightCountRef.current += 1;
        const seq = ++requestSeqRef.current;
        if (!silent) setRefreshing(true);

        try {
            const sinceRevision = force ? undefined : (revisionRef.current >= 0 ? revisionRef.current : undefined);
            const { data } = await fetcher(sinceRevision);
            if (seq !== requestSeqRef.current) return;
            if (!data) return;
            if (data.unchanged) {
                setError("");
                return;
            }
            const nextRev = Number(data.room?.revision ?? data.revision ?? 0);
            if (!force && nextRev < revisionRef.current) return;
            revisionRef.current = nextRev;
            setSnapshot(data);
            setError("");
            onSnapshotRef.current?.(data);
        } catch (err) {
            if (seq !== requestSeqRef.current) return;
            setError(extractGuandanScoreError(err, "加载记分桌失败，请稍后重试。"));
        } finally {
            inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
            if (seq === requestSeqRef.current) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, [fetcher]);

    useEffect(() => {
        revisionRef.current = -1;
        inFlightCountRef.current = 0;
        setLoading(true);
        const timer = window.setTimeout(() => {
            reload({ force: true, silent: true });
        }, 0);
        return () => {
            window.clearTimeout(timer);
            requestSeqRef.current += 1;
        };
    }, [reload]);

    const intervalMs = computeGuandanScorePollInterval(snapshot, { hasLocalPendingClaim });

    useEffect(() => {
        if (intervalMs === null) return undefined;
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible") {
                reload({ silent: true });
            }
        }, intervalMs);

        const handleWake = () => {
            if (document.visibilityState === "visible") {
                reload({ force: true, silent: true });
            }
        };
        document.addEventListener("visibilitychange", handleWake);
        window.addEventListener("focus", handleWake);

        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", handleWake);
            window.removeEventListener("focus", handleWake);
        };
    }, [intervalMs, reload]);

    return {
        snapshot,
        loading,
        refreshing,
        error,
        intervalMs,
        reload,
        accept,
        revisionRef,
    };
}
