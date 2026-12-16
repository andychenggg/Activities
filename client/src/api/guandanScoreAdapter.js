// 掼蛋线下记分（guandan-offline-score）前端 API 适配层。
// 100% 严格对齐后端接口契约 feat/guandan-score-backend (commit 781b4ef)。
// 默认严格走真实后端 HTTP 接口（经 client/src/api/api.js 导出）；
// 仅在开发环境且 URL 显式带 ?demo=1 时切到本地演示驱动，方便无后端时做 Playwright UI 自检。

import { guandanScoreDemoDriver } from "./guandanScoreDemoDriver";

// 公开邀请链接 query 参数名（对齐契约 /?guandan-score=<inviteCode>，同时兼容常见别名）
export const GUANDAN_SCORE_INVITE_PARAM = "guandan-score";
export const GUANDAN_SCORE_INVITE_ALIASES = ["guandan-score", "guandan_score", "gdscore"];

// 自定义请求头（对齐契约 1.2）
export const GUEST_TOKEN_HEADER = "X-Guandan-Score-Guest-Token";
export const CLAIM_SECRET_HEADER = "X-Guandan-Score-Claim-Secret";

// 错误码常量（对齐契约 1.3）
export const GUANDAN_SCORE_ERROR_CODES = {
    INVALID_RANKINGS: "INVALID_RANKINGS",
    HANDS_AFTER_GAME_WIN: "HANDS_AFTER_GAME_WIN",
    GUEST_TOKEN_INVALID: "GUEST_TOKEN_INVALID",
    INVALID_CLAIM_SECRET: "INVALID_CLAIM_SECRET",
    PENDING_PROPOSAL_EXISTS: "PENDING_PROPOSAL_EXISTS",
    PROPOSAL_VERSION_MISMATCH: "PROPOSAL_VERSION_MISMATCH",
    PROPOSAL_ALREADY_RESOLVED: "PROPOSAL_ALREADY_RESOLVED",
    CLAIM_ALREADY_CONSUMED: "CLAIM_ALREADY_CONSUMED",
};

export function isGuandanScoreDemoMode() {
    if (!import.meta.env.DEV || typeof window === "undefined") return false;
    try {
        const params = new URLSearchParams(window.location.search || "");
        return params.get("demo") === "1";
    } catch {
        return false;
    }
}

export function readGuandanScoreInviteToken(search = "") {
    const params = new URLSearchParams(search || "");
    for (const key of GUANDAN_SCORE_INVITE_ALIASES) {
        const val = params.get(key)?.trim();
        if (val) return val;
    }
    return "";
}

export function buildGuandanScoreInviteUrl(inviteCode) {
    if (!inviteCode || typeof window === "undefined") return "";
    const demoSuffix = isGuandanScoreDemoMode() ? "&demo=1" : "";
    return `${window.location.origin}/?${GUANDAN_SCORE_INVITE_PARAM}=${encodeURIComponent(inviteCode)}${demoSuffix}`;
}

export function extractGuandanScoreErrorCode(error) {
    return error?.response?.data?.code || null;
}

export function extractGuandanScoreError(error, fallback = "操作失败，请稍后重试") {
    const code = extractGuandanScoreErrorCode(error);
    const serverMsg = error?.response?.data?.error || error?.response?.data?.message;
    if (code === GUANDAN_SCORE_ERROR_CODES.GUEST_TOKEN_INVALID) {
        return serverMsg || "当前设备的游客座位令牌已失效（可能已被其他设备认领或已被移出座位），请重新认领座位。";
    }
    if (code === GUANDAN_SCORE_ERROR_CODES.PROPOSAL_VERSION_MISMATCH) {
        return serverMsg || "提案内容已被修改为新版本，已为你刷新最新内容，请核对后再操作。";
    }
    if (code === GUANDAN_SCORE_ERROR_CODES.PROPOSAL_ALREADY_RESOLVED) {
        return serverMsg || "该待确认提案已被他人处理完成。";
    }
    if (code === GUANDAN_SCORE_ERROR_CODES.PENDING_PROPOSAL_EXISTS) {
        return serverMsg || "全桌已有待确认提案，请先处理当前提案。";
    }
    if (code === GUANDAN_SCORE_ERROR_CODES.HANDS_AFTER_GAME_WIN) {
        return serverMsg || "修改或作废后，前面某把已经过 A 结束本局，请先作废其后的把次。";
    }
    if (code === GUANDAN_SCORE_ERROR_CODES.INVALID_RANKINGS) {
        return serverMsg || "名次数据无效，请重新选择 4 位玩家名次。";
    }
    if (serverMsg) return String(serverMsg);
    const status = error?.response?.status;
    if (status === 409) return "牌桌状态已变化，已为你刷新，请重试。";
    if (status === 403) return "当前没有权限执行此操作。";
    if (status === 404) return "目标记分桌、邀请链接或记录不存在。";
    return fallback;
}

function guestHeaders(guestToken) {
    return guestToken ? { [GUEST_TOKEN_HEADER]: guestToken } : {};
}

function claimHeaders(claimSecret) {
    return claimSecret ? { [CLAIM_SECRET_HEADER]: claimSecret } : {};
}

// 构造挂入 client/src/api/api.js 的全部掼蛋线下记分接口方法（全部 23 个契约端点）
export function createGuandanScoreApi({ axios, apiBase }) {
    const base = `${apiBase}/guandan-score`;

    return {
        // 3.1 列表与创建
        getGuandanScoreRooms: () => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.listRooms()
                : axios.get(`${base}/rooms`)
        ),
        createGuandanScoreRoom: ({ name, failARule }) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.createRoom({ name, failARule })
                : axios.post(`${base}/rooms`, { name, failARule })
        ),

        // 3.2 详情、邀请查询、历史局详情与重置邀请
        getGuandanScoreRoom: (roomId, { sinceRevision, guestToken } = {}) => {
            if (isGuandanScoreDemoMode()) {
                return guandanScoreDemoDriver.getRoom(roomId, { sinceRevision, guestToken });
            }
            const params = {};
            if (sinceRevision !== undefined && sinceRevision !== null && sinceRevision >= 0) {
                params.sinceRevision = sinceRevision;
            }
            return axios.get(`${base}/rooms/${roomId}`, {
                params,
                headers: guestHeaders(guestToken),
            });
        },
        getGuandanScoreInvite: (inviteCode, { sinceRevision, guestToken } = {}) => {
            if (isGuandanScoreDemoMode()) {
                return guandanScoreDemoDriver.getInvite(inviteCode, { sinceRevision, guestToken });
            }
            const params = {};
            if (sinceRevision !== undefined && sinceRevision !== null && sinceRevision >= 0) {
                params.sinceRevision = sinceRevision;
            }
            return axios.get(`${base}/invite/${encodeURIComponent(inviteCode)}`, {
                params,
                headers: guestHeaders(guestToken),
            });
        },
        getGuandanScoreRoomRound: (roomId, roundId, { guestToken } = {}) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.getRoundDetail({ roomId, roundId })
                : axios.get(`${base}/rooms/${roomId}/rounds/${roundId}`, {
                    headers: guestHeaders(guestToken),
                })
        ),
        getGuandanScoreInviteRound: (inviteCode, roundId, { guestToken } = {}) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.getRoundDetail({ inviteCode, roundId })
                : axios.get(`${base}/invite/${encodeURIComponent(inviteCode)}/rounds/${roundId}`, {
                    headers: guestHeaders(guestToken),
                })
        ),
        resetGuandanScoreInvite: (roomId) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.resetInvite(roomId)
                : axios.post(`${base}/rooms/${roomId}/reset-invite`)
        ),

        // 3.3 入座与大厅管理
        joinGuandanScoreInvite: (inviteCode, { seatIndex, displayName } = {}, { guestToken } = {}) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.joinInvite(inviteCode, { seatIndex, displayName, guestToken })
                : axios.post(
                    `${base}/invite/${encodeURIComponent(inviteCode)}/join`,
                    {
                        ...(seatIndex !== undefined && seatIndex !== null ? { seatIndex } : {}),
                        ...(displayName !== undefined && displayName !== null && String(displayName).trim() !== ""
                            ? { displayName: String(displayName).trim() }
                            : {}),
                    },
                    { headers: guestHeaders(guestToken) },
                )
        ),
        swapGuandanScoreSeats: (roomId, { fromSeat, toSeat }) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.swapSeats(roomId, { fromSeat, toSeat })
                : axios.post(`${base}/rooms/${roomId}/seats/swap`, { fromSeat, toSeat })
        ),
        kickGuandanScoreSeat: (roomId, seatIndex) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.kickSeat(roomId, seatIndex)
                : axios.post(`${base}/rooms/${roomId}/seats/${seatIndex}/kick`)
        ),
        addGuandanScoreOfflineSeat: (roomId, { seatIndex, displayName }) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.addOfflineSeat(roomId, { seatIndex, displayName })
                : axios.post(`${base}/rooms/${roomId}/seats/offline`, {
                    ...(seatIndex !== undefined && seatIndex !== null ? { seatIndex } : {}),
                    displayName,
                })
        ),
        removeGuandanScoreOfflineSeat: (roomId, seatIndex) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.removeOfflineSeat(roomId, seatIndex)
                : axios.delete(`${base}/rooms/${roomId}/seats/${seatIndex}/offline`)
        ),

        // 3.4 游客认领座位
        createGuandanScoreClaimRequest: (inviteCode, { seatIndex, note = "" }) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.createClaimRequest(inviteCode, { seatIndex, note })
                : axios.post(`${base}/invite/${encodeURIComponent(inviteCode)}/claim-requests`, { seatIndex, note })
        ),
        getGuandanScoreClaimRequest: (inviteCode, requestId, claimSecret) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.pollClaimRequest(inviteCode, requestId, claimSecret)
                : axios.get(
                    `${base}/invite/${encodeURIComponent(inviteCode)}/claim-requests/${requestId}`,
                    { headers: claimHeaders(claimSecret) },
                )
        ),
        approveGuandanScoreClaim: (roomId, requestId) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.approveClaim(roomId, requestId)
                : axios.post(`${base}/rooms/${roomId}/claim-requests/${requestId}/approve`)
        ),
        rejectGuandanScoreClaim: (roomId, requestId, { reason = "" } = {}) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.rejectClaim(roomId, requestId, { reason })
                : axios.post(`${base}/rooms/${roomId}/claim-requests/${requestId}/reject`, { reason })
        ),

        // 3.5 开局 / 再来一局
        startGuandanScoreRound: (roomId) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.startRound(roomId)
                : axios.post(`${base}/rooms/${roomId}/rounds/start`)
        ),

        // 3.6 预览（纯计算不落库）
        previewGuandanScoreAction: (roomId, payload, { guestToken } = {}) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.preview(roomId, payload, guestToken)
                : axios.post(`${base}/rooms/${roomId}/preview`, payload, {
                    headers: guestHeaders(guestToken),
                })
        ),

        // 3.7 统一提案与全桌确认
        createGuandanScoreProposal: (roomId, payload, { guestToken } = {}) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.createProposal(roomId, payload, guestToken)
                : axios.post(`${base}/rooms/${roomId}/proposals`, payload, {
                    headers: guestHeaders(guestToken),
                })
        ),
        updateGuandanScoreProposal: (roomId, proposalId, payload, { guestToken } = {}) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.updateProposal(roomId, proposalId, payload, guestToken)
                : axios.patch(`${base}/rooms/${roomId}/proposals/${proposalId}`, payload, {
                    headers: guestHeaders(guestToken),
                })
        ),
        confirmGuandanScoreProposal: (roomId, proposalId, { version, proxySeatIndex } = {}, { guestToken } = {}) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.confirmProposal(roomId, proposalId, { version, proxySeatIndex }, guestToken)
                : axios.post(
                    `${base}/rooms/${roomId}/proposals/${proposalId}/confirm`,
                    {
                        version,
                        ...(proxySeatIndex !== undefined && proxySeatIndex !== null ? { proxySeatIndex } : {}),
                    },
                    { headers: guestHeaders(guestToken) },
                )
        ),
        rejectGuandanScoreProposal: (roomId, proposalId, { version, reason }, { guestToken } = {}) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.rejectProposal(roomId, proposalId, { version, reason }, guestToken)
                : axios.post(
                    `${base}/rooms/${roomId}/proposals/${proposalId}/reject`,
                    { version, reason },
                    { headers: guestHeaders(guestToken) },
                )
        ),
        cancelGuandanScoreProposal: (roomId, proposalId, { version } = {}, { guestToken } = {}) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.cancelProposal(roomId, proposalId, { version }, guestToken)
                : axios.post(
                    `${base}/rooms/${roomId}/proposals/${proposalId}/cancel`,
                    version !== undefined && version !== null ? { version } : {},
                    { headers: guestHeaders(guestToken) },
                )
        ),

        // 3.8 结束整场
        finishGuandanScoreRoom: (roomId) => (
            isGuandanScoreDemoMode()
                ? guandanScoreDemoDriver.finishRoom(roomId)
                : axios.post(`${base}/rooms/${roomId}/finish`)
        ),
    };
}
