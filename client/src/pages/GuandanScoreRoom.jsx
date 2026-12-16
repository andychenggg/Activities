import { useCallback, useState } from "react";
import { Alert, Box, Button, CircularProgress, Container } from "@mui/material";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { api } from "../api/api";
import {
    GUANDAN_SCORE_ERROR_CODES,
    extractGuandanScoreError,
    extractGuandanScoreErrorCode,
} from "../api/guandanScoreAdapter";
import GuandanScoreBoard from "../components/guandanScore/GuandanScoreBoard";
import { useGuandanScorePolling } from "../hooks/useGuandanScorePolling";

// 登录端掼蛋线下记分桌页（/games/guandan/score/:roomId）
export default function GuandanScoreRoom() {
    const { roomId } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const [busy, setBusy] = useState(false);
    const [actionError, setActionError] = useState("");

    const fetcher = useCallback(
        (sinceRevision) => api.getGuandanScoreRoom(roomId, { sinceRevision }),
        [roomId],
    );

    const { snapshot, loading, refreshing, error, reload, accept } = useGuandanScorePolling(fetcher);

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
            if (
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
    }, [busy, accept, reload]);

    const goBack = () => {
        navigate(`/games/guandan${location.search || ""}`);
    };

    if (loading) {
        return (
            <Box sx={{ flex: 1, display: "grid", placeItems: "center", bgcolor: "#f6f8fb", py: 8 }}>
                <CircularProgress sx={{ color: "#b45309" }} />
            </Box>
        );
    }

    if (!snapshot) {
        return (
            <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", bgcolor: "#f6f8fb", py: 4 }}>
                <Container maxWidth="md">
                    <Alert severity="error" sx={{ mb: 2 }}>{error || "记分桌不存在或无权访问"}</Alert>
                    <Button variant="outlined" onClick={goBack}>返回掼蛋首页</Button>
                </Container>
            </Box>
        );
    }

    const inviteCode = snapshot.room.inviteCode;

    return (
        <GuandanScoreBoard
            snapshot={snapshot}
            busy={busy}
            refreshing={refreshing}
            actionError={actionError || error}
            onClearActionError={() => setActionError("")}
            onRefresh={reload}
            onBack={goBack}
            onResetInvite={() => runAction(() => api.resetGuandanScoreInvite(roomId))}
            onJoinSeat={({ seatIndex }) => runAction(() => api.joinGuandanScoreInvite(inviteCode, { seatIndex }))}
            onSwapSeats={(fromSeat, toSeat) => runAction(() => api.swapGuandanScoreSeats(roomId, { fromSeat, toSeat }))}
            onKickSeat={(seatIndex) => runAction(() => api.kickGuandanScoreSeat(roomId, seatIndex))}
            onAddOfflineSeat={({ seatIndex, displayName }) => runAction(() => api.addGuandanScoreOfflineSeat(roomId, { seatIndex, displayName }))}
            onRemoveOfflineSeat={(seatIndex) => runAction(() => api.removeGuandanScoreOfflineSeat(roomId, seatIndex))}
            onApproveClaim={(claimId) => runAction(() => api.approveGuandanScoreClaim(roomId, claimId))}
            onRejectClaim={(claimId) => runAction(() => api.rejectGuandanScoreClaim(roomId, claimId))}
            onStartRound={() => runAction(() => api.startGuandanScoreRound(roomId))}
            onCreateProposal={(payload) => runAction(() => api.createGuandanScoreProposal(roomId, payload), { rethrow: payload.type !== "void_hand" && payload.type !== "finish_round" })}
            onUpdateProposal={({ proposalId, version, rankings, reason }) => runAction(
                () => api.updateGuandanScoreProposal(roomId, proposalId, { version, rankings, reason }),
                { rethrow: true },
            )}
            onConfirmProposal={({ proposalId, version }) => runAction(() => api.confirmGuandanScoreProposal(roomId, proposalId, { version }))}
            onProxyConfirmProposal={({ proposalId, version, proxySeatIndex }) => runAction(
                () => api.confirmGuandanScoreProposal(roomId, proposalId, { version, proxySeatIndex }),
            )}
            onRejectProposal={({ proposalId, version, reason }) => runAction(
                () => api.rejectGuandanScoreProposal(roomId, proposalId, { version, reason }),
            )}
            onCancelProposal={({ proposalId, version }) => runAction(
                () => api.cancelGuandanScoreProposal(roomId, proposalId, { version }),
            )}
            onFinishRoom={() => runAction(() => api.finishGuandanScoreRoom(roomId))}
            onFetchRoundDetail={async (roundId) => {
                const { data } = await api.getGuandanScoreRoomRound(roomId, roundId);
                return data;
            }}
        />
    );
}
