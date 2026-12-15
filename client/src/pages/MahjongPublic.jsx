import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress } from "@mui/material";
import { api } from "../api/api";
import {
    readClaimToken,
    readGuestToken,
    writeClaimToken,
    writeGuestToken,
} from "../api/mahjongScoreApi";
import MahjongTable from "../components/mahjong/MahjongTable";
import { useMahjongPolling } from "../components/mahjong/useMahjongPolling";
import { fullViewportHeight } from "../utils/viewport";

/**
 * 麻将公开链接入口（/?mahjong=<token>，对齐 PLAN §3.3 / §7 / §8.2）：
 * - 只读看板链接（link_type === "readonly"）：纯只读实时看板，不渲染任何写入控件
 * - 邀请链接（link_type === "invite"）：支持已登录用户自动匹配入座，支持游客填昵称入座并在 localStorage 按 gameId 持久化
 * - 游客丢令牌认领座位：发起 POST /public/mahjong/:token/claim 并暂存 claimToken；
 *   房主批准后，下次轮询自动接管座位并转为正式 participantToken；旧设备令牌失效后自动清理并友好提示
 */
export default function MahjongPublic({ token }) {
    const [participantToken, setParticipantToken] = useState(() => readGuestToken({ inviteToken: token }));
    const [claimToken, setClaimToken] = useState(() => readClaimToken(token));
    const [tokenRevokedNotice, setTokenRevokedNotice] = useState("");
    const knownGameIdRef = useRef(null);
    const hadActiveGuestTokenRef = useRef(Boolean(participantToken));

    // 当切换到新 token URL 时重置本地引用
    useEffect(() => {
        const storedGuest = readGuestToken({ inviteToken: token });
        const storedClaim = readClaimToken(token);
        setParticipantToken(storedGuest);
        setClaimToken(storedClaim);
        hadActiveGuestTokenRef.current = Boolean(storedGuest);
        knownGameIdRef.current = null;
        setTokenRevokedNotice("");
    }, [token]);

    const activeTokenForRequest = participantToken || claimToken;

    const fetcher = useCallback(
        () => api.mahjong.getPublicGame(token, {
            participantToken: activeTokenForRequest,
            claimToken,
        }),
        [token, activeTokenForRequest, claimToken]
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

        // 轮换链接后：如果按 gameId 存过游客令牌而当前 URL token 没存，自动续绑！
        if (!participantToken && !next.logged_in && next.viewer?.link_type === "invite") {
            const byGame = readGuestToken({ gameId: gid });
            if (byGame && byGame !== participantToken) {
                setParticipantToken(byGame);
                hadActiveGuestTokenRef.current = true;
                return;
            }
        }

        // 认领申请已获房主批准：claimToken 已被后端写入 participant_token_hash，服务端识别入座
        if (claimToken && !participantToken && next.viewer?.seat_index !== null && !next.logged_in) {
            writeGuestToken({ gameId: gid, inviteToken: token, participantToken: claimToken });
            writeClaimToken(token, "");
            setParticipantToken(claimToken);
            setClaimToken("");
            hadActiveGuestTokenRef.current = true;
            setTokenRevokedNotice("");
            return;
        }

        // 若认领申请已被拒绝，清除旧 claimToken 允许重新发起
        if (claimToken && next.viewer?.my_claim?.status === "rejected") {
            writeClaimToken(token, "");
            setClaimToken("");
        }

        // 检测旧设备令牌失效：显式 token_revoked，或原本持有游客令牌却在开局后被降级为观战
        const revoked = Boolean(next.viewer?.token_revoked)
            || (
                hadActiveGuestTokenRef.current
                && Boolean(participantToken)
                && !next.logged_in
                && next.viewer?.link_type === "invite"
                && next.game.status === "active"
                && next.viewer?.seat_index === null
            );

        if (revoked) {
            writeGuestToken({ gameId: gid, inviteToken: token, participantToken: "" });
            setParticipantToken("");
            hadActiveGuestTokenRef.current = false;
            setTokenRevokedNotice("你的座位凭证已失效（可能已被其他设备认领或重置）。如需恢复该座位，请点击「认领我的座位」重新申请。");
        }
    }, [token, participantToken, claimToken]);

    const { snapshot, loading, error, notice, setNotice, accept, runCommand } = useMahjongPolling({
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
            hadActiveGuestTokenRef.current = true;
            setTokenRevokedNotice("");
        }
        if (res.snapshot) accept(res.snapshot, { force: true });
    }, [token, participantToken, accept]);

    const handleRequestClaim = useCallback(async ({ seatIndex, note }) => {
        const res = await api.mahjong.requestSeatClaim(token, { seatIndex, note });
        if (res.claimToken) {
            writeClaimToken(token, res.claimToken);
            setClaimToken(res.claimToken);
        }
        if (res.snapshot) accept(res.snapshot, { force: true });
        setNotice("认领申请已提交，请告知房主在牌桌上点击「批准认领」。");
    }, [token, accept, setNotice]);

    const handleCommand = useCallback(async (commandName, payload = {}) => {
        try {
            return await runCommand(commandName, payload);
        } catch (err) {
            // AC-33：旧令牌调用写命令返回 403，清理旧令牌并引导重认领
            if (err?.response?.status === 403 && participantToken && !snapshot?.logged_in) {
                const gid = snapshot?.game?.id ?? knownGameIdRef.current;
                writeGuestToken({ gameId: gid, inviteToken: token, participantToken: "" });
                setParticipantToken("");
                hadActiveGuestTokenRef.current = false;
                setTokenRevokedNotice("当前设备凭证已失效（座位可能已被新设备认领），请点击「认领我的座位」重新申请。");
            }
            throw err;
        }
    }, [runCommand, participantToken, snapshot, token]);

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
