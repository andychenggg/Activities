import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress } from "@mui/material";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/api";
import { readStoredLinks, writeStoredLinks } from "../api/mahjongScoreApi";
import MahjongTable from "../components/mahjong/MahjongTable";
import { useMahjongPolling } from "../components/mahjong/useMahjongPolling";

/**
 * 登录端麻将记分主台页面（/games/mahjong/:gameId）：
 * - 房主或已入座登录玩家均可通过此路由进入
 * - 遵循 AuthenticatedLayout 独立滚动规范（声明 overflowY: "auto"）
 */
export default function MahjongGame() {
    const { gameId } = useParams();
    const navigate = useNavigate();
    const [links, setLinks] = useState(() => readStoredLinks(gameId));

    useEffect(() => {
        setLinks(readStoredLinks(gameId));
    }, [gameId]);

    const fetcher = useCallback((sinceRevision) => api.mahjong.getGame(gameId, { sinceRevision }), [gameId]);
    const sender = useCallback((commandPayload) => api.mahjong.sendCommand(gameId, commandPayload), [gameId]);

    const { snapshot, loading, error, notice, setNotice, runCommand } = useMahjongPolling({
        fetcher,
        sender,
        errorText: "牌局不存在、已删除或当前账号无权访问。",
    });

    const handleRotateLink = useCallback(async (linkType) => {
        const res = await runCommand("rotate_link", { linkType });
        if (res?.token) {
            const patch = linkType === "invite"
                ? { inviteToken: res.token }
                : { readonlyToken: res.token };
            writeStoredLinks(gameId, patch);
            setLinks((prev) => ({ ...prev, ...patch }));
        }
    }, [gameId, runCommand]);

    if (loading) {
        return (
            <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}>
                <CircularProgress />
            </Box>
        );
    }

    if (error && !snapshot) {
        return (
            <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", p: 3, bgcolor: "#f6f8fb" }}>
                <Alert
                    severity="error"
                    action={<Button size="small" color="inherit" onClick={() => navigate("/games/mahjong")}>返回列表</Button>}
                >
                    {error}
                </Alert>
            </Box>
        );
    }

    if (!snapshot) return null;

    return (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column" }}>
            <MahjongTable
                snapshot={snapshot}
                readonlyToken={links.readonlyToken}
                inviteToken={links.inviteToken}
                notice={notice}
                onClearNotice={() => setNotice("")}
                onBack={() => navigate("/games/mahjong")}
                onCommand={runCommand}
                onRotateLink={handleRotateLink}
            />
        </Box>
    );
}
