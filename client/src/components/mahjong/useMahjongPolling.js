import { useCallback, useEffect, useRef, useState } from "react";
import { extractMahjongError, PROPOSAL_VERSION_COMMANDS } from "../../api/mahjongScoreApi";
import { getMahjongPollInterval } from "../../utils/mahjongScore";

/**
 * 麻将记分统一轮询与命令管理 Hook（对齐 PLAN.md §5.4 / §5.5 / §3.5）：
 * - 单调版本号守卫：忽略旧 revision 的过期轮询响应
 * - 自适应轮询间隔：
 *   · settled：停止轮询
 *   · B 模式有 pending_proposal 或 pending 认领：1500ms
 *   · B 模式空闲：2000ms
 *   · A 模式公开只读看板：3000ms
 *   · A 模式房主页：不开启后台定时轮询（切回前台时刷新一次）
 * - visibilitychange / focus 回到前台立即拉取最新快照
 * - 409 冲突（REVISION_CONFLICT / PROPOSAL_VERSION_CONFLICT）：刷新最新快照并提示核对，不静默重试写账命令
 */
export function useMahjongPolling({
    fetcher,
    sender,
    onSnapshot,
    errorText = "牌局加载失败，请稍后重试。",
}) {
    const [snapshot, setSnapshot] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const snapshotRef = useRef(null);
    const revisionRef = useRef(0);
    const inFlightRef = useRef(false);
    const onSnapshotRef = useRef(onSnapshot);

    snapshotRef.current = snapshot;
    onSnapshotRef.current = onSnapshot;

    const accept = useCallback((next, { force = false } = {}) => {
        if (!next?.game) return;
        const nextRev = Number(next.game.revision || 0);
        // 单调版本号守卫：同一牌局下不让旧轮询响应覆盖更新的状态
        const sameGame = snapshotRef.current?.game?.id === next.game.id;
        if (!force && sameGame && nextRev < revisionRef.current) {
            return;
        }
        revisionRef.current = nextRev;
        snapshotRef.current = next;
        setSnapshot(next);
        setError("");
        onSnapshotRef.current?.(next);
    }, []);

    const load = useCallback(async ({ force = false } = {}) => {
        if (inFlightRef.current && !force) return null;
        inFlightRef.current = true;
        try {
            const data = await fetcher();
            if (data) accept(data, { force });
            return data;
        } catch (err) {
            setError(extractMahjongError(err, errorText));
            return null;
        } finally {
            inFlightRef.current = false;
            setLoading(false);
        }
    }, [fetcher, accept, errorText]);

    // 首次加载或 fetcher 变化时（如 token 变化）重置版本号并全量加载
    useEffect(() => {
        revisionRef.current = 0;
        load({ force: true });
    }, [load]);

    const pollInterval = getMahjongPollInterval(snapshot);
    const isSettled = snapshot?.game?.status === "settled";

    useEffect(() => {
        if (isSettled) return undefined;

        const timer = pollInterval
            ? window.setInterval(() => {
                if (document.visibilityState === "visible") {
                    load({ force: false });
                }
            }, pollInterval)
            : null;

        const handleWake = () => {
            if (document.visibilityState === "visible" && snapshotRef.current?.game?.status !== "settled") {
                load({ force: false });
            }
        };

        document.addEventListener("visibilitychange", handleWake);
        window.addEventListener("focus", handleWake);

        return () => {
            if (timer) window.clearInterval(timer);
            document.removeEventListener("visibilitychange", handleWake);
            window.removeEventListener("focus", handleWake);
        };
    }, [pollInterval, isSettled, load]);

    const runCommand = useCallback(async (commandName, payload = {}) => {
        const current = snapshotRef.current;
        const expectedRevision = current?.game?.revision;
        const commandPayload = { command: commandName, ...payload };

        if (PROPOSAL_VERSION_COMMANDS.has(commandName)) {
            // PLAN §3.5：确认 / 驳回 / 代确认校验 proposalId + proposalVersion，不传 expectedRevision
            const pending = current?.pending_proposal;
            if (commandPayload.proposalId === undefined && pending) {
                commandPayload.proposalId = pending.id;
            }
            if (commandPayload.proposalVersion === undefined && pending) {
                commandPayload.proposalVersion = pending.version;
            }
        } else if (commandName !== "heartbeat") {
            commandPayload.expectedRevision = expectedRevision;
        }

        try {
            const result = await sender(commandPayload);
            if (result?.snapshot) {
                accept(result.snapshot, { force: true });
            } else {
                await load({ force: true });
            }
            return result;
        } catch (err) {
            const status = err?.response?.status;
            const code = err?.response?.data?.code;
            if (status === 409) {
                // 收到 409 冲突时立即拉取最新快照并提示核对，不静默重试写账命令
                await load({ force: true });
                const conflictMsg = code === "PROPOSAL_VERSION_CONFLICT" || code === "PROPOSAL_NOT_PENDING"
                    ? "提案已被更新或处理，已为你刷新最新状态，请核对后再操作。"
                    : extractMahjongError(err, "牌局状态已更新，已为你刷新最新数据，请核对后再提交。");
                setNotice(conflictMsg);
            }
            throw err;
        }
    }, [sender, accept, load]);

    return {
        snapshot,
        loading,
        error,
        setError,
        notice,
        setNotice,
        load,
        accept,
        runCommand,
        pollInterval,
    };
}
