import { useCallback, useEffect, useState } from "react";
import { Alert, Box, CircularProgress, Paper, Typography } from "@mui/material";
import { api } from "../api/api";
import {
    GUANDAN_SCORE_ERROR_CODES,
    extractGuandanScoreError,
    extractGuandanScoreErrorCode,
} from "../api/guandanScoreAdapter";
import GuandanScoreBoard from "../components/guandanScore/GuandanScoreBoard";
import { POLL_INTERVAL_FAST_MS, useGuandanScorePolling } from "../hooks/useGuandanScorePolling";
import { fullViewportHeight } from "../utils/viewport";

function readStorage(key) {
    try {
        return window.localStorage.getItem(key) || "";
    } catch {
        return "";
    }
}

function writeStorage(key, value) {
    try {
        if (!value) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
    } catch {
        // 隐私模式下忽略本地存储失败
    }
}

function readJsonStorage(key) {
    const raw = readStorage(key);
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

// 顶层免登录公开邀请入口（/?guandan-score=<inviteCode>）：
// - 支持已登录用户直接打开、游客填昵称入座（按桌隔离保存 guestToken）、游客丢失令牌后认领座位并轮询换取新令牌；
// - 整场结束后自动转为公开只读战绩页并停止轮询。
export default function GuandanScorePublic({ token: inviteCode }) {
    const guestKey = `scorehub:guandan-score-guest:${inviteCode}`;
    const claimKey = `scorehub:guandan-score-claim:${inviteCode}`;

    const [guestToken, setGuestToken] = useState(() => readStorage(guestKey));
    const [pendingClaim, setPendingClaim] = useState(() => readJsonStorage(claimKey));
    const [tokenRevokedNotice, setTokenRevokedNotice] = useState(false);
    const [busy, setBusy] = useState(false);
    const [actionError, setActionError] = useState("");
    const [claimFeedback, setClaimFeedback] = useState(null);

    const saveGuestToken = useCallback((nextToken) => {
        writeStorage(guestKey, nextToken);
        setGuestToken(nextToken || "");
        if (nextToken) setTokenRevokedNotice(false);
    }, [guestKey]);

    const savePendingClaim = useCallback((nextClaim) => {
        writeStorage(claimKey, nextClaim ? JSON.stringify(nextClaim) : "");
        setPendingClaim(nextClaim || null);
    }, [claimKey]);

    const fetcher = useCallback(
        (sinceRevision) => api.getGuandanScoreInvite(inviteCode, { sinceRevision, guestToken }),
        [inviteCode, guestToken],
    );

    const handleSnapshot = useCallback((nextSnap) => {
        // 游客旧令牌在快照里被标明失效时，清理本地与内存里的失效令牌，并保留醒目失效提示直到重新入座或认领
        if (nextSnap?.me?.guestTokenInvalid) {
            setTokenRevokedNotice(true);
            if (guestToken) {
                writeStorage(guestKey, "");
                setGuestToken("");
            }
        }
    }, [guestKey, guestToken]);

    const { snapshot, loading, refreshing, error, reload, accept } = useGuandanScorePolling(fetcher, {
        onSnapshot: handleSnapshot,
        hasLocalPendingClaim: Boolean(pendingClaim),
    });

    // 游客提交认领申请后，按 2s 轮询 GET /invite/:inviteCode/claim-requests/:requestId 换取一次性新 guestToken
    useEffect(() => {
        if (!pendingClaim?.requestId || !pendingClaim?.claimSecret) return undefined;
        if (snapshot?.room?.status === "finished") return undefined;
        let cancelled = false;

        const pollClaim = async () => {
            if (cancelled || document.visibilityState !== "visible") return;
            try {
                const { data } = await api.getGuandanScoreClaimRequest(
                    inviteCode,
                    pendingClaim.requestId,
                    pendingClaim.claimSecret,
                );
                if (cancelled || !data) return;
                if (data.status === "approved" && data.guestToken) {
                    savePendingClaim(null);
                    saveGuestToken(data.guestToken);
                    setClaimFeedback({ severity: "success", text: `房主已批准认领，你已重新接管 ${data.seatIndex + 1} 号位！` });
                } else if (data.status === "rejected") {
                    savePendingClaim(null);
                    setClaimFeedback({
                        severity: "warning",
                        text: data.rejectReason ? `认领申请被房主拒绝：${data.rejectReason}` : "认领申请已被房主拒绝。",
                    });
                }
            } catch (err) {
                if (cancelled) return;
                const code = extractGuandanScoreErrorCode(err);
                const status = err?.response?.status;
                if (
                    code === GUANDAN_SCORE_ERROR_CODES.CLAIM_ALREADY_CONSUMED
                    || code === GUANDAN_SCORE_ERROR_CODES.INVALID_CLAIM_SECRET
                    || status === 404
                ) {
                    savePendingClaim(null);
                }
            }
        };

        const immediate = window.setTimeout(pollClaim, 300);
        const timer = window.setInterval(pollClaim, POLL_INTERVAL_FAST_MS);
        const onWake = () => { if (document.visibilityState === "visible") pollClaim(); };
        document.addEventListener("visibilitychange", onWake);
        window.addEventListener("focus", onWake);

        return () => {
            cancelled = true;
            window.clearTimeout(immediate);
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onWake);
            window.removeEventListener("focus", onWake);
        };
    }, [inviteCode, pendingClaim, snapshot?.room?.status, saveGuestToken, savePendingClaim]);

    const runAction = useCallback(async (fn, { rethrow = false } = {}) => {
        if (busy) return null;
        setBusy(true);
        setActionError("");
        try {
            const result = await fn();
            const nextSnap = result?.data?.snapshot || (result?.data?.room ? result.data : null);
            if (nextSnap) accept(nextSnap);
            else await reload({ force: true, silent: true });
            return result;
        } catch (err) {
            const code = extractGuandanScoreErrorCode(err);
            const msg = extractGuandanScoreError(err);
            if (code === GUANDAN_SCORE_ERROR_CODES.GUEST_TOKEN_INVALID) {
                setTokenRevokedNotice(true);
                saveGuestToken("");
                reload({ force: true, silent: true });
            } else if (
                code === GUANDAN_SCORE_ERROR_CODES.PROPOSAL_VERSION_MISMATCH
                || code === GUANDAN_SCORE_ERROR_CODES.PROPOSAL_ALREADY_RESOLVED
                || code === GUANDAN_SCORE_ERROR_CODES.PENDING_PROPOSAL_EXISTS
            ) {
                reload({ force: true, silent: true });
            }
            if (rethrow) {
                const wrapped = new Error(msg);
                wrapped.code = code;
                throw wrapped;
            }
            setActionError(msg);
            return null;
        } finally {
            setBusy(false);
        }
    }, [busy, accept, reload, saveGuestToken]);

    if (loading) {
        return (
            <Box sx={{ ...fullViewportHeight(), display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}>
                <Box sx={{ textAlign: "center" }}>
                    <CircularProgress sx={{ color: "#b45309" }} />
                    <Typography sx={{ mt: 1.5, fontSize: 13.5, color: "#66758a", fontWeight: 700 }}>
                        正在进入掼蛋线下记分桌...
                    </Typography>
                </Box>
            </Box>
        );
    }

    if (!snapshot) {
        return (
            <Box sx={{ ...fullViewportHeight("minHeight"), display: "grid", placeItems: "center", bgcolor: "#f6f8fb", p: 2 }}>
                <Paper elevation={0} sx={{ width: "100%", maxWidth: 420, p: 3, borderRadius: 3, border: "1px solid #dfe7f0" }}>
                    <Alert severity="error">{error || "邀请链接不存在或已被房主重置"}</Alert>
                </Paper>
            </Box>
        );
    }

    const roomId = snapshot.room.id;
    const authOpts = { guestToken };

    return (
        <Box sx={{ ...fullViewportHeight(), display: "flex", flexDirection: "column", bgcolor: "#f6f8fb" }}>
            <GuandanScoreBoard
                snapshot={snapshot}
                busy={busy}
                refreshing={refreshing}
                actionError={actionError || error}
                onClearActionError={() => setActionError("")}
                onRefresh={reload}
                onBack={null}
                localPendingClaim={pendingClaim}
                tokenRevokedNotice={tokenRevokedNotice}
                claimFeedback={claimFeedback}
                onClearClaimFeedback={() => setClaimFeedback(null)}
                onResetInvite={() => runAction(() => api.resetGuandanScoreInvite(roomId))}
                onJoinSeat={async ({ seatIndex, displayName }) => {
                    const res = await runAction(() => api.joinGuandanScoreInvite(inviteCode, { seatIndex, displayName }, authOpts));
                    if (res?.data?.guestToken) {
                        saveGuestToken(res.data.guestToken);
                    }
                }}
                onSwapSeats={(fromSeat, toSeat) => runAction(() => api.swapGuandanScoreSeats(roomId, { fromSeat, toSeat }))}
                onKickSeat={(seatIndex) => runAction(() => api.kickGuandanScoreSeat(roomId, seatIndex))}
                onAddOfflineSeat={({ seatIndex, displayName }) => runAction(() => api.addGuandanScoreOfflineSeat(roomId, { seatIndex, displayName }))}
                onRemoveOfflineSeat={(seatIndex) => runAction(() => api.removeGuandanScoreOfflineSeat(roomId, seatIndex))}
                onCreateClaim={async ({ seatIndex, note }) => {
                    const res = await runAction(() => api.createGuandanScoreClaimRequest(inviteCode, { seatIndex, note }));
                    if (res?.data?.id && res?.data?.claimSecret) {
                        savePendingClaim({
                            requestId: res.data.id,
                            claimSecret: res.data.claimSecret,
                            seatIndex: res.data.seatIndex,
                        });
                    }
                }}
                onApproveClaim={(claimId) => runAction(() => api.approveGuandanScoreClaim(roomId, claimId))}
                onRejectClaim={(claimId) => runAction(() => api.rejectGuandanScoreClaim(roomId, claimId))}
                onStartRound={() => runAction(() => api.startGuandanScoreRound(roomId))}
                onCreateProposal={(payload) => runAction(
                    () => api.createGuandanScoreProposal(roomId, payload, authOpts),
                    { rethrow: payload.type !== "void_hand" && payload.type !== "finish_round" },
                )}
                onUpdateProposal={({ proposalId, version, rankings, reason }) => runAction(
                    () => api.updateGuandanScoreProposal(roomId, proposalId, { version, rankings, reason }, authOpts),
                    { rethrow: true },
                )}
                onConfirmProposal={({ proposalId, version }) => runAction(
                    () => api.confirmGuandanScoreProposal(roomId, proposalId, { version }, authOpts),
                )}
                onProxyConfirmProposal={({ proposalId, version, proxySeatIndex }) => runAction(
                    () => api.confirmGuandanScoreProposal(roomId, proposalId, { version, proxySeatIndex }, authOpts),
                )}
                onRejectProposal={({ proposalId, version, reason }) => runAction(
                    () => api.rejectGuandanScoreProposal(roomId, proposalId, { version, reason }, authOpts),
                )}
                onCancelProposal={({ proposalId, version }) => runAction(
                    () => api.cancelGuandanScoreProposal(roomId, proposalId, { version }, authOpts),
                )}
                onFinishRoom={() => runAction(() => api.finishGuandanScoreRoom(roomId))}
                onFetchRoundDetail={async (roundId) => {
                    const { data } = await api.getGuandanScoreInviteRound(inviteCode, roundId, authOpts);
                    return data;
                }}
            />
        </Box>
    );
}
