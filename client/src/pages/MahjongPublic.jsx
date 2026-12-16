import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress } from "@mui/material";
import { api } from "../api/api";
import {
    readGuestToken,
    writeGuestToken,
} from "../api/mahjongScoreApi";
import MahjongTable from "../components/mahjong/MahjongTable";
import { useMahjongPolling } from "../components/mahjong/useMahjongPolling";
import { fullViewportHeight } from "../utils/viewport";

/**
 * 麻将公开链接入口（/?mahjong=<token>，对齐 server/mahjong-routes.js）：
 * - 只读看板链接（link_type === "readonly"）：纯只读实时看板，不渲染任何写入控件
 * - 邀请链接（link_type === "invite"）：支持已登录用户自动匹配入座，支持游客填昵称入座并在 localStorage 按 gameId 持久化
 * - 游客丢令牌认领座位：POST /public/mahjong/:token/claim 返回 participantToken（=== claimToken），
 *   前端直接作为本地游客令牌持久化；待审批期间快照根级返回 my_claim；房主批准后自动识别为已入座玩家；
 *   旧设备收到 viewer.token_invalidated === true 或写命令 403 SEAT_REQUIRED 时，自动清理失效令牌并引导重认领
 */
export default function MahjongPublic({ token }) {
    const [participantToken, setParticipantToken] = useState(() => readGuestToken({ inviteToken: token }));
    const [tokenRevokedNotice, setTokenRevokedNotice] = useState("");
    const knownGameIdRef = useRef(null);

    useEffect(() => {
        const storedGuest = readGuestToken({ inviteToken: token });
        setParticipantToken(storedGuest);
        knownGameIdRef.current = null;
        setTokenRevokedNotice("");
    }, [token]);

    const fetcher = useCallback(
        (sinceRevision) => api.mahjong.getPublicGame(token, {
            participantToken,
            sinceRevision,
        }),
        [token, participantToken]
    );

    const sender = useCallback(
        (commandPayload) => api.mahjong.sendPublicCommand(token, {
            ...commandPayload,
            ...(participantToken ? { participantToken } : {}),
        }),
        [token, participantToken]
    );

    const handleSnapshot = useCallback((next) => {
        if (!next?.game) return;
        const gid = next.game.id;
        knownGameIdRef.current = gid;

        // 轮换链接后：如果按 gameId 存过游客令牌而当前 URL token 没存，自动续绑
        if (!participantToken && !next.logged_in && next.viewer?.link_type === "invite") {
            const byGame = readGuestToken({ gameId: gid });
            if (byGame && byGame !== participantToken) {
                setParticipantToken(byGame);
                return;
            }
        }

        // 若本地有 token 且后端已将其关联到该 gameId，则同步按 gameId 备份（轮换邀请链接后不丢失）
        if (participantToken && !next.logged_in && next.viewer?.seat_index !== null) {
            writeGuestToken({ gameId: gid, inviteToken: token, participantToken });
        }

        // 旧设备令牌失效检测（服务端强制返回完整快照且 viewer.token_invalidated === true）
        if (next.viewer?.token_invalidated) {
            writeGuestToken({ gameId: gid, inviteToken: token, participantToken: "" });
            setParticipantToken("");
            setTokenRevokedNotice("座位令牌已失效（已被新设备认领或重置）。如需恢复该座位，请点击下方「认领我的座位」重新申请。");
        }
    }, [token, participantToken]);

    const { snapshot, loading, error, notice, setNotice, load, accept, runCommand } = useMahjongPolling({
        fetcher,
        sender,
        onSnapshot: handleSnapshot,
        errorText: "分享链接无效或已被房主重置。",
    });

    const handleJoinSeat = useCallback(async ({ seatIndex, name }) => {
        const res = await api.mahjong.joinPublicGame(token, {
            seatIndex,
            name,
            participantToken,
        });
        const gid = res.snapshot?.game?.id ?? knownGameIdRef.current;
        if (res.participantToken) {
            writeGuestToken({ gameId: gid, inviteToken: token, participantToken: res.participantToken });
            setParticipantToken(res.participantToken);
            setTokenRevokedNotice("");
        }
        if (res.snapshot) accept(res.snapshot, { force: true });
    }, [token, participantToken, accept]);

    const handleRequestClaim = useCallback(async ({ seatIndex, note }) => {
        const res = await api.mahjong.requestSeatClaim(token, { seatIndex, note });
        const gid = res.snapshot?.game?.id ?? knownGameIdRef.current;
        const issued = res.participantToken || res.claimToken;
        if (issued) {
            // 后端批准后直接使该 claimToken 成为该座位的新 participantToken
            writeGuestToken({ gameId: gid, inviteToken: token, participantToken: issued });
            setParticipantToken(issued);
            setTokenRevokedNotice("");
        }
        if (res.snapshot) accept(res.snapshot, { force: true });
        setNotice("认领申请已提交，请告知房主在牌桌上点击「批准认领」。");
    }, [token, accept, setNotice]);

    const handleCommand = useCallback(async (commandName, payload = {}) => {
        try {
            return await runCommand(commandName, payload);
        } catch (err) {
            const status = err?.response?.status;
            const code = err?.response?.data?.code;
            // 旧令牌提交写命令返回 403 SEAT_REQUIRED：清理本地失效令牌、强制刷新并提示重认领
            if (status === 403 && code === "SEAT_REQUIRED" && participantToken && !snapshot?.logged_in) {
                const gid = snapshot?.game?.id ?? knownGameIdRef.current;
                writeGuestToken({ gameId: gid, inviteToken: token, participantToken: "" });
                setParticipantToken("");
                setTokenRevokedNotice("座位令牌已失效（已被新设备认领或你尚未入座）。如需恢复该座位，请点击「认领我的座位」重新申请。");
                load({ force: true });
            }
            throw err;
        }
    }, [runCommand, participantToken, snapshot, token, load]);

    if (loading) {
        return (
            <Box sx={{ ...fullViewportHeight(), display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}>
                <CircularProgress />
            </Box>
        );
    }

    if (error && !snapshot) {
        return (
            <Box sx={{ ...fullViewportHeight(), display: "grid", placeItems: "center", p: 2.5, bgcolor: "#f6f8fb" }}>
                <Alert
                    severity="error"
                    action={(
                        <Button size="small" color="inherit" onClick={() => { window.location.href = "/"; }}>
                            回到首页
                        </Button>
                    )}
                >
                    {error}
                </Alert>
            </Box>
        );
    }

    if (!snapshot) return null;

    const isInviteLink = snapshot.viewer?.link_type === "invite";

    return (
        <Box sx={{ ...fullViewportHeight(), display: "flex", flexDirection: "column", overflow: "hidden", bgcolor: "#f6f8fb" }}>
            <MahjongTable
                snapshot={snapshot}
                readonlyToken={isInviteLink ? "" : token}
                inviteToken={isInviteLink ? token : ""}
                notice={notice}
                onClearNotice={() => setNotice("")}
                tokenRevokedNotice={tokenRevokedNotice}
                onClearTokenRevoked={() => setTokenRevokedNotice("")}
                onBack={snapshot.game_path ? () => { window.location.href = snapshot.game_path; } : null}
                onCommand={handleCommand}
                onJoinSeat={handleJoinSeat}
                onRequestClaim={isInviteLink ? handleRequestClaim : null}
            />
        </Box>
    );
}
