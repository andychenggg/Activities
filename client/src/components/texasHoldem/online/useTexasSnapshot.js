import { useCallback, useEffect, useRef, useState } from "react";
import { canRetryAfterConflict, pollIntervalFor } from "../../../utils/texasHoldemOnline";

// 德扑牌局快照的加载、轮询与命令提交（登录端和邀请链接端共用）。
// fetcher() 取快照；send(base, name, payload) 提交命令并返回响应 data。
// 线上桌 409 时拿最新状态按规则自动重试一次；页面在后台时暂停轮询。
export function useTexasSnapshot({ fetcher, send, shouldPoll = () => true, errorText = "牌局加载失败，请稍后重试。" }) {
    const [snapshot, setSnapshot] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const snapshotRef = useRef(null);
    snapshotRef.current = snapshot;

    const load = useCallback(async () => {
        try {
            const { data } = await fetcher();
            setSnapshot(data);
            setError("");
            return data;
        } catch (requestError) {
            setError(requestError?.response?.data?.error || errorText);
            return null;
        } finally {
            setLoading(false);
        }
    }, [fetcher, errorText]);

    useEffect(() => { load(); }, [load]);

    const interval = pollIntervalFor(snapshot);
    const polling = Boolean(snapshot) && shouldPoll(snapshot);
    useEffect(() => {
        if (!polling) return undefined;
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible") load();
        }, interval);
        const onVisible = () => { if (document.visibilityState === "visible") load(); };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [load, interval, polling]);

    const command = useCallback(async (name, payload = {}) => {
        const run = async (base) => {
            const data = await send(base, name, payload);
            if (data?.snapshot) setSnapshot(data.snapshot);
            else await load();
            return data;
        };
        const before = snapshotRef.current;
        try {
            return await run(before);
        } catch (requestError) {
            // 线上桌电脑行动/轮询推进会频繁改变 revision：拿到最新状态后按规则自动重试一次
            if (requestError?.response?.status !== 409 || !before?.online) throw requestError;
            const fresh = await load();
            if (!canRetryAfterConflict(name, before, fresh)) throw requestError;
            return run(fresh);
        }
    }, [send, load]);

    return { snapshot, setSnapshot, error, setError, loading, load, command };
}
