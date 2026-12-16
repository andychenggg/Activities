import axios from "axios";
import { createGuandanScoreApi } from "./guandanScoreAdapter";
import { mahjongScoreApi } from "./mahjongScoreApi";

const API_BASE = import.meta.env.VITE_API_BASE || "/api";

axios.defaults.withCredentials = true;

axios.interceptors.response.use(
    response => response,
    error => {
        const requestUrl = error?.config?.url || "";
        const isPublicRequest = requestUrl.includes("/public/");
        if (error?.response?.status === 401 && !isPublicRequest && !requestUrl.endsWith("/login") && !requestUrl.endsWith("/register")) {
            window.dispatchEvent(new Event("scorehub:unauthorized"));
        }
        return Promise.reject(error);
    }
);

export const api = {
    // --- 原有活动接口 ---
    login: (username, password) => axios.post(`${API_BASE}/login`, { username, password }, { withCredentials: true }),
    register: (inviteCode, username, password, passwordConfirm, nickname) => axios.post(`${API_BASE}/register`, {
        inviteCode,
        username,
        password,
        passwordConfirm,
        nickname,
    }, { withCredentials: true }),
    logout: () => axios.post(`${API_BASE}/logout`, {}, { withCredentials: true }),
    getActivities: () => axios.get(`${API_BASE}/activities`),
    createActivity: (name, num_people) => axios.post(`${API_BASE}/activities`, { name, num_people }),
    deleteActivity: (id) => axios.delete(`${API_BASE}/activities/${id}`),
    getActivityDetail: (id) => axios.get(`${API_BASE}/activities/${id}`),

    // --- 原有人员接口 ---
    addPerson: (activity_id, name, weight) => axios.post(`${API_BASE}/activities/${activity_id}/persons`, { name, weight }),
    updatePerson: (id, data) => axios.put(`${API_BASE}/persons/${id}`, data),
    deletePerson: (id) => axios.delete(`${API_BASE}/persons/${id}`),

    // --- ⭐ 新增：批量导入人员 (用于配置导入) ---
    batchAddPersons: (activity_id, persons) => axios.post(`${API_BASE}/activities/${activity_id}/persons/batch`, { persons }),

    // --- 原有支出接口 ---
    addExpense: (activity_id, person_id, amount, note) => axios.post(`${API_BASE}/activities/${activity_id}/expenses`, { person_id, amount, note }),
    updateExpense: (id, data) => axios.put(`${API_BASE}/expenses/${id}`, data),
    deleteExpense: (id) => axios.delete(`${API_BASE}/expenses/${id}`),

    // --- 原有统计接口 ---
    getStats: (id) => axios.get(`${API_BASE}/activities/${id}/stats`),

    // --- ⭐ 新增：配置(模板)接口 ---
    // ⭐ 新增：更新活动信息 (放在 getActivities 附近即可)
    updateActivity: (id, name) => axios.put(`${API_BASE}/activities/${id}`, { name }),
    getConfigs: () => axios.get(`${API_BASE}/configs`),
    createConfig: (name, persons) => axios.post(`${API_BASE}/configs`, { name, persons }),
    deleteConfig: (id) => axios.delete(`${API_BASE}/configs/${id}`),
    updateConfig: (id, name, persons) => axios.put(`${API_BASE}/configs/${id}`, { name, persons }),

    // --- 功能中心 ---
    getInProgressGames: () => axios.get(`${API_BASE}/dashboard/in-progress`),

    // --- 管理员接口 ---
    authStatus: () => axios.get(`${API_BASE}/auth/status`, { withCredentials: true }),
    getProfile: () => axios.get(`${API_BASE}/me`),
    updateProfile: (nickname) => axios.patch(`${API_BASE}/me/profile`, { nickname }),
    updatePrivacy: (allowFriendRequests) => axios.patch(`${API_BASE}/me/privacy`, { allowFriendRequests }),
    changePassword: (currentPassword, newPassword, newPasswordConfirm) => axios.post(`${API_BASE}/me/password`, {
        currentPassword,
        newPassword,
        newPasswordConfirm,
    }),
    getSessions: () => axios.get(`${API_BASE}/me/sessions`),
    revokeSession: (id) => axios.delete(`${API_BASE}/me/sessions/${id}`),
    revokeOtherSessions: () => axios.delete(`${API_BASE}/me/sessions/others`),
    getMyInvites: () => axios.get(`${API_BASE}/me/invites`),
    createMyInvite: (data) => axios.post(`${API_BASE}/me/invites`, data),
    revokeMyInvite: (id) => axios.post(`${API_BASE}/me/invites/${id}/revoke`),

    // --- 好友与拉黑 ---
    lookupUser: (username) => axios.get(`${API_BASE}/users/lookup`, { params: { username } }),
    getFriends: () => axios.get(`${API_BASE}/friends`),
    getFriendRequests: () => axios.get(`${API_BASE}/friend-requests`),
    sendFriendRequest: (username) => axios.post(`${API_BASE}/friend-requests`, { username }),
    acceptFriendRequest: (id) => axios.post(`${API_BASE}/friend-requests/${id}/accept`),
    rejectFriendRequest: (id) => axios.post(`${API_BASE}/friend-requests/${id}/reject`),
    cancelFriendRequest: (id) => axios.delete(`${API_BASE}/friend-requests/${id}`),
    removeFriend: (userId) => axios.delete(`${API_BASE}/friends/${userId}`),
    getBlocks: () => axios.get(`${API_BASE}/blocks`),
    blockUser: (username) => axios.post(`${API_BASE}/blocks`, { username }),
    unblockUser: (userId) => axios.delete(`${API_BASE}/blocks/${userId}`),

    // --- 站内通知 ---
    getNotifications: (params = {}) => axios.get(`${API_BASE}/notifications`, { params }),
    getUnreadNotificationCount: () => axios.get(`${API_BASE}/notifications/unread-count`),
    markNotificationRead: (id) => axios.patch(`${API_BASE}/notifications/${id}/read`),
    markAllNotificationsRead: () => axios.post(`${API_BASE}/notifications/read-all`),

    // --- 管理员 ---
    adminCreateUser: (username, password, passwordConfirm, nickname) => axios.post(`${API_BASE}/admin/users`, {
        username,
        password,
        passwordConfirm,
        nickname,
    }),
    adminResetPassword: (username, newPassword, newPasswordConfirm) => axios.post(`${API_BASE}/admin/users/reset-password`, {
        username,
        newPassword,
        newPasswordConfirm,
    }),
    adminGetStats: () => axios.get(`${API_BASE}/admin/stats`),
    adminGetUsers: (params = {}) => axios.get(`${API_BASE}/admin/users`, { params }),
    adminGetUser: (id) => axios.get(`${API_BASE}/admin/users/${id}`),
    adminRevokeUserSessions: (id) => axios.delete(`${API_BASE}/admin/users/${id}/sessions`),
    adminUpdateMembership: (id, data) => axios.patch(`${API_BASE}/admin/users/${id}/membership`, data),
    adminUpdateUserInviteQuota: (id, quotaOverride) => axios.patch(`${API_BASE}/admin/users/${id}/invite-quota`, { quotaOverride }),
    adminGetInvites: (params = {}) => axios.get(`${API_BASE}/admin/invites`, { params }),
    adminCreateInvite: (data) => axios.post(`${API_BASE}/admin/invites`, data),
    adminRevokeInvite: (id) => axios.post(`${API_BASE}/admin/invites/${id}/revoke`),
    adminGetAuditLogs: (params = {}) => axios.get(
        `${API_BASE}/admin/audit-logs`,
        { params: typeof params === "number" ? { limit: params } : params }
    ),

    // --- 股票仓位成本分析 ---
    getStockCostBooks: (q = "") => axios.get(`${API_BASE}/stock-cost/books`, { params: q ? { q } : {} }),
    createStockCostBook: (data) => axios.post(`${API_BASE}/stock-cost/books`, data),
    getStockCostBook: (bookId) => axios.get(`${API_BASE}/stock-cost/books/${bookId}`),
    updateStockCostBook: (bookId, data) => axios.patch(`${API_BASE}/stock-cost/books/${bookId}`, data),
    createStockCostPosition: (bookId, data) => axios.post(`${API_BASE}/stock-cost/books/${bookId}/positions`, data),
    getStockCostPosition: (positionId) => axios.get(`${API_BASE}/stock-cost/positions/${positionId}`),
    deleteStockCostPosition: (positionId) => axios.delete(`${API_BASE}/stock-cost/positions/${positionId}`),
    addStockCostTrade: (positionId, data) => axios.post(`${API_BASE}/stock-cost/positions/${positionId}/trades`, data),
    updateStockCostTrade: (positionId, tradeId, data) => axios.patch(`${API_BASE}/stock-cost/positions/${positionId}/trades/${tradeId}`, data),
    deleteStockCostTrade: (positionId, tradeId) => axios.delete(`${API_BASE}/stock-cost/positions/${positionId}/trades/${tradeId}`),
    closeStockCostPosition: (positionId, data = {}) => axios.post(`${API_BASE}/stock-cost/positions/${positionId}/close`, data),
    reopenStockCostPosition: (positionId) => axios.post(`${API_BASE}/stock-cost/positions/${positionId}/reopen`),
    splitStockCostPosition: (bookId, data) => axios.post(`${API_BASE}/stock-cost/books/${bookId}/splits`, data),
    mergeStockCostPositions: (bookId, data) => axios.post(`${API_BASE}/stock-cost/books/${bookId}/merges`, data),
    undoStockCostOperation: (bookId, operationId) => axios.post(`${API_BASE}/stock-cost/books/${bookId}/operations/${operationId}/undo`),

    // --- 活动分享 ---
    createShareLink: (activityId, validDays) => axios.post(`${API_BASE}/activities/${activityId}/share`, { validDays }),
    getSharedActivity: (token) => axios.get(`${API_BASE}/public/activities/${token}`),

    // --- 锄大D记分 ---
    getBigTwoGames: (q = "") => axios.get(`${API_BASE}/big-two/games`, { params: q ? { q } : {} }),
    createBigTwoGame: (data) => axios.post(`${API_BASE}/big-two/games`, data),
    getBigTwoGame: (gameId) => axios.get(`${API_BASE}/big-two/games/${gameId}`),
    addBigTwoRound: (gameId, results) => axios.post(`${API_BASE}/big-two/games/${gameId}/rounds`, { results }),
    updateBigTwoRound: (gameId, roundId, results) => axios.put(`${API_BASE}/big-two/games/${gameId}/rounds/${roundId}`, { results }),
    deleteBigTwoRound: (gameId, roundId) => axios.delete(`${API_BASE}/big-two/games/${gameId}/rounds/${roundId}`),
    settleBigTwoGame: (gameId) => axios.post(`${API_BASE}/big-two/games/${gameId}/settle`),
    reopenBigTwoGame: (gameId) => axios.post(`${API_BASE}/big-two/games/${gameId}/reopen`),
    createBigTwoSummaryShare: (gameId, playerId) => axios.post(`${API_BASE}/big-two/games/${gameId}/players/${playerId}/share`),
    getPublicBigTwoSummary: (token) => axios.get(`${API_BASE}/public/big-two/summary/${token}`),
    // --- 线上锄大D ---
    createBigTwoOnlineGame: (data) => axios.post(`${API_BASE}/big-two/online/games`, data),
    getBigTwoOnlineGame: (gameId) => axios.get(`${API_BASE}/big-two/online/games/${gameId}`),
    bigTwoOnlineCommand: (gameId, data) => axios.post(`${API_BASE}/big-two/online/games/${gameId}/commands`, data),
    getPublicBigTwoOnline: (token, participantToken = "") => axios.get(`${API_BASE}/public/big-two/online/${token}`, {
        params: participantToken ? { participantToken } : {},
    }),
    joinPublicBigTwoOnline: (token, data) => axios.post(`${API_BASE}/public/big-two/online/${token}/join`, data),
    publicBigTwoOnlineCommand: (token, data) => axios.post(`${API_BASE}/public/big-two/online/${token}/commands`, data),

    // --- 斗地主记分 ---
    getDouDizhuGames: (q = "") => axios.get(`${API_BASE}/dou-dizhu/games`, { params: q ? { q } : {} }),
    createDouDizhuGame: (data) => axios.post(`${API_BASE}/dou-dizhu/games`, data),
    getDouDizhuGame: (gameId) => axios.get(`${API_BASE}/dou-dizhu/games/${gameId}`),
    updateDouDizhuGame: (gameId, data) => axios.put(`${API_BASE}/dou-dizhu/games/${gameId}`, data),
    deleteDouDizhuGame: (gameId) => axios.delete(`${API_BASE}/dou-dizhu/games/${gameId}`),
    addDouDizhuRound: (gameId, data) => axios.post(`${API_BASE}/dou-dizhu/games/${gameId}/rounds`, data),
    updateDouDizhuRound: (gameId, roundId, data) => axios.put(`${API_BASE}/dou-dizhu/games/${gameId}/rounds/${roundId}`, data),
    deleteDouDizhuRound: (gameId, roundId) => axios.delete(`${API_BASE}/dou-dizhu/games/${gameId}/rounds/${roundId}`),
    settleDouDizhuGame: (gameId) => axios.post(`${API_BASE}/dou-dizhu/games/${gameId}/settle`),
    reopenDouDizhuGame: (gameId) => axios.post(`${API_BASE}/dou-dizhu/games/${gameId}/reopen`),
    // --- 线上斗地主 ---
    createDouDizhuOnlineGame: (data) => axios.post(`${API_BASE}/dou-dizhu/online/games`, data),
    getDouDizhuOnlineGame: (gameId) => axios.get(`${API_BASE}/dou-dizhu/online/games/${gameId}`),
    douDizhuOnlineCommand: (gameId, data) => axios.post(`${API_BASE}/dou-dizhu/online/games/${gameId}/commands`, data),
    getPublicDouDizhu: (token, participantToken = "") => axios.get(`${API_BASE}/public/dou-dizhu/${token}`, {
        params: participantToken ? { participantToken } : {},
    }),
    joinPublicDouDizhu: (token, data) => axios.post(`${API_BASE}/public/dou-dizhu/${token}/join`, data),
    publicDouDizhuCommand: (token, data) => axios.post(`${API_BASE}/public/dou-dizhu/${token}/commands`, data),

    // --- 中式八球记分 ---
    getChineseEightBallGames: (q = "") => axios.get(`${API_BASE}/chinese-eight-ball/games`, { params: q ? { q } : {} }),
    createChineseEightBallGame: (data) => axios.post(`${API_BASE}/chinese-eight-ball/games`, data),
    getChineseEightBallGame: (gameId) => axios.get(`${API_BASE}/chinese-eight-ball/games/${gameId}`),
    updateChineseEightBallGame: (gameId, data) => axios.put(`${API_BASE}/chinese-eight-ball/games/${gameId}`, data),
    deleteChineseEightBallGame: (gameId) => axios.delete(`${API_BASE}/chinese-eight-ball/games/${gameId}`),
    addChineseEightBallScoreEvent: (gameId, data) => axios.post(`${API_BASE}/chinese-eight-ball/games/${gameId}/score-events`, data),
    setChineseEightBallManualScore: (gameId, data) => axios.post(`${API_BASE}/chinese-eight-ball/games/${gameId}/manual-score`, data),
    undoChineseEightBallScoreEvent: (gameId) => axios.post(`${API_BASE}/chinese-eight-ball/games/${gameId}/undo`),
    startChineseEightBallTimer: (gameId) => axios.post(`${API_BASE}/chinese-eight-ball/games/${gameId}/timer/start`),
    stopChineseEightBallTimer: (gameId) => axios.post(`${API_BASE}/chinese-eight-ball/games/${gameId}/timer/stop`),
    finishChineseEightBallGame: (gameId) => axios.post(`${API_BASE}/chinese-eight-ball/games/${gameId}/finish`),
    reopenChineseEightBallGame: (gameId) => axios.post(`${API_BASE}/chinese-eight-ball/games/${gameId}/reopen`),

    // --- 追分记分 ---
    getChaseScoreGames: (q = "") => axios.get(`${API_BASE}/chase-score/games`, { params: q ? { q } : {} }),
    createChaseScoreGame: (data) => axios.post(`${API_BASE}/chase-score/games`, data),
    getChaseScoreGame: (gameId) => axios.get(`${API_BASE}/chase-score/games/${gameId}`),
    updateChaseScoreGame: (gameId, data) => axios.put(`${API_BASE}/chase-score/games/${gameId}`, data),
    deleteChaseScoreGame: (gameId) => axios.delete(`${API_BASE}/chase-score/games/${gameId}`),
    addChaseScoreEvent: (gameId, data) => axios.post(`${API_BASE}/chase-score/games/${gameId}/score-events`, data),
    setChaseScoreManualScore: (gameId, data) => axios.post(`${API_BASE}/chase-score/games/${gameId}/manual-score-events`, data),
    undoChaseScoreEvent: (gameId) => axios.post(`${API_BASE}/chase-score/games/${gameId}/undo`),
    startChaseScoreTimer: (gameId) => axios.post(`${API_BASE}/chase-score/games/${gameId}/timer/start`),
    stopChaseScoreTimer: (gameId) => axios.post(`${API_BASE}/chase-score/games/${gameId}/timer/stop`),
    finishChaseScoreGame: (gameId) => axios.post(`${API_BASE}/chase-score/games/${gameId}/finish`),
    reopenChaseScoreGame: (gameId) => axios.post(`${API_BASE}/chase-score/games/${gameId}/reopen`),

    // --- 德州扑克简易现金桌 ---
    getTexasHoldemGames: (q = "") => axios.get(`${API_BASE}/texas-holdem/games`, { params: q ? { q } : {} }),
    createTexasHoldemGame: (data) => axios.post(`${API_BASE}/texas-holdem/games`, data),
    getTexasHoldemGame: (gameId) => axios.get(`${API_BASE}/texas-holdem/games/${gameId}`),
    deleteTexasHoldemGame: (gameId) => axios.delete(`${API_BASE}/texas-holdem/games/${gameId}`),
    texasHoldemCommand: (gameId, data) => axios.post(`${API_BASE}/texas-holdem/games/${gameId}/commands`, data),
    rotateTexasHoldemInvite: (gameId, data) => axios.post(`${API_BASE}/texas-holdem/games/${gameId}/invite/rotate`, data),
    getPublicTexasHoldem: (token, participantToken = "") => axios.get(`${API_BASE}/public/texas-holdem/${token}`, {
        params: participantToken ? { participantToken } : {},
    }),
    joinPublicTexasHoldem: (token, data) => axios.post(`${API_BASE}/public/texas-holdem/${token}/join`, data),
    publicTexasHoldemCommand: (token, data) => axios.post(`${API_BASE}/public/texas-holdem/${token}/commands`, data),

    // --- 线上掼蛋 ---
    getGuandanGames: () => axios.get(`${API_BASE}/guandan/games`),
    getGuandanGame: (gameId) => axios.get(`${API_BASE}/guandan/games/${gameId}`),
    createGuandanOnlineGame: (data) => axios.post(`${API_BASE}/guandan/online/games`, data),
    getGuandanOnlineGame: (gameId) => axios.get(`${API_BASE}/guandan/online/games/${gameId}`),
    guandanOnlineCommand: (gameId, data) => axios.post(`${API_BASE}/guandan/online/games/${gameId}/commands`, data),
    getPublicGuandanOnline: (token, participantToken = "") => axios.get(`${API_BASE}/public/guandan/online/${token}`, {
        params: participantToken ? { participantToken } : {},
    }),
    joinPublicGuandanOnline: (token, data) => axios.post(`${API_BASE}/public/guandan/online/${token}/join`, data),
    publicGuandanOnlineCommand: (token, data) => axios.post(`${API_BASE}/public/guandan/online/${token}/commands`, data),

    // --- 掼蛋线下记分 ---
    ...createGuandanScoreApi({ axios, apiBase: API_BASE }),

    // --- 麻将记分（统一适配层，详见 ./mahjongScoreApi.js） ---
    mahjong: mahjongScoreApi,
};
