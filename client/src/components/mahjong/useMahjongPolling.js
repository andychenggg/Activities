import { useCallback, useEffect, useRef, useState } from "react";
import { extractMahjongError, PROPOSAL_VERSION_COMMANDS } from "../../api/mahjongScoreApi";
import { getMahjongPollInterval } from "../../utils/mahjongScore";

/**
 * 麻将记分统一轮询与命令管理 Hook（对齐 server/mahjong-routes.js）：
 * - 单调版本号守卫：忽略旧 revision 的过期轮询响应
 * - 轻量轮询：后台轮询携带 sinceRevision，无变化（{ unchanged: true }）时不触发 React 重渲染或重置表单
 * - 自适应轮询间隔：settled 停止；B 模式有待确认/待认领 1500ms、空闲 2000ms；A 模式公开只读 3000ms、房主不定时轮询
 * - visibilitychange / focus 回到前台立即拉取
 * - 409 冲突（REVISION_CONFLICT / PROPOSAL_VERSION_CONFLICT / PROPOSAL_NOT_PENDING）：强制全量刷新并提示核对，不静默重试写账命令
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
        if (!next || next.unchanged) return;
        if (!next.game) return;
        const nextRev = Number(next.game.revision || 0);
        const sameGame = snapshotRef.current?.game?.id === next.game.id;
        // 若收到 token_invalidated 信号，即便 revision 相同也要放行更新
        if (!force && sameGame && nextRev < revisionRef.current && !next.viewer?.token_invalidated) {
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
            const sinceRevision = (!force && revisionRef.current > 0) ? revisionRef.current : undefined;
            const data = await fetcher(sinceRevision);
            if (data && !data.unchanged) {
                accept(data, { force });
            } else if (data?.unchanged) {
                setError("");
            }
            return data;
        } catch (err) {
            setError(extractMahjongError(err, errorText));
            return null;
        } finally {
            inFlightRef.current = false;
            setLoading(false);
        }
    }, [fetcher, accept, errorText]);

    // 首次加载或 fetcher 变化时（如 token 变化）强制全量拉取
    useEffect(() => {
        revisionRef.current = 0;
        load({ force: true });
    }, [load]);

    const pollInterval = getMahjongPollInterval(snapshot);
    const isSettled = snapshot?.game?.status === "settled";

    useEffect(() => {
        // 结算后严格停止后台定时轮询；仅在切回前台/聚焦时做一次轻量 sinceRevision 检查，以便房主「重新打开牌局」时自动恢复
        const timer = !isSettled && pollInterval
            ? window.setInterval(() => {
                if (document.visibilityState === "visible") {
                    load({ force: false });
                }
            }, pollInterval)
            : null;

        const handleWake = () => {
            if (document.visibilityState === "visible") {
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
            setNotice("");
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
                await load({ force: true });
                const conflictMsg = code === "PROPOSAL_VERSION_CONFLICT"
                    ? `提案内容已更新至 v${err?.response?.data?.proposalVersion || ""}，已为你刷新最新内容，请核对后再操作。`
                    : code === "PROPOSAL_NOT_PENDING"
                        ? "该提案已结束，已为你刷新最新牌桌状态。"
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
