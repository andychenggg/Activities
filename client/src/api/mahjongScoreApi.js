import axios from "axios";
import { buildMahjongTransferPlan, computeTableConservation, isPureLiujuRound } from "../utils/mahjongScore.js";

/**
 * 麻将记分（mahjong-score）统一前端 API 适配层与快照归一化器
 *
 * 与 server/mahjong-routes.js（commit 8b34aa9）逐字段对齐：
 * - 登录端：GET/POST /mahjong/games，GET/DELETE /mahjong/games/:gameId，POST /mahjong/games/:gameId/commands
 * - 公开端：GET /public/mahjong/:token，POST /public/mahjong/:token/join，POST /public/mahjong/:token/claim，POST /public/mahjong/:token/commands
 * - 游客令牌同时通过请求头 x-mahjong-token 与 query/body participantToken 透传
 * - 轻量轮询：支持 ?sinceRevision=N，无变化时后端返回 { unchanged: true, revision }（令牌失效时强制返回完整快照）
 * - 并发契约（PLAN §3.5）：
 *   · confirm_proposal / reject_proposal / proxy_confirm_proposal：校验 proposalId + proposalVersion（不传 expectedRevision）
 *   · heartbeat：免校验 expectedRevision
 *   · 其余写命令（含 update_proposal / approve_seat_claim / reject_seat_claim / reopen_game 等）：严格传 expectedRevision
 */

const API_BASE = import.meta.env?.VITE_API_BASE || "/api";

export const MAHJONG_ENDPOINTS = {
    games: () => `${API_BASE}/mahjong/games`,
    game: (gameId) => `${API_BASE}/mahjong/games/${gameId}`,
    commands: (gameId) => `${API_BASE}/mahjong/games/${gameId}/commands`,
    publicGame: (token) => `${API_BASE}/public/mahjong/${encodeURIComponent(token)}`,
    publicJoin: (token) => `${API_BASE}/public/mahjong/${encodeURIComponent(token)}/join`,
    publicClaim: (token) => `${API_BASE}/public/mahjong/${encodeURIComponent(token)}/claim`,
    publicCommands: (token) => `${API_BASE}/public/mahjong/${encodeURIComponent(token)}/commands`,
};

/**
 * 不校验 game.revision、改为校验 proposalId + proposalVersion 的命令集合（PLAN §3.5）。
 */
export const PROPOSAL_VERSION_COMMANDS = new Set([
    "confirm_proposal",
    "reject_proposal",
    "proxy_confirm_proposal",
]);

/**
 * 免校验 expectedRevision 的命令集合。
 */
export const NO_REVISION_COMMANDS = new Set([
    "heartbeat",
    ...PROPOSAL_VERSION_COMMANDS,
]);

const toInt = (val, fallback = 0) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
};

function normalizePlayer(raw, initialBuyInFallback, gameStatus) {
    const seatIndex = toInt(raw.seat_index ?? raw.seatIndex, 0);
    const initialBuyIn = toInt(raw.initial_buy_in ?? raw.initialBuyIn, initialBuyInFallback);
    const rebuyTotal = toInt(raw.rebuy_total ?? raw.rebuyTotal, 0);
    const totalBuyIn = toInt(raw.total_buy_in ?? raw.totalBuyIn, initialBuyIn + rebuyTotal);
    const currentChips = toInt(raw.current_chips ?? raw.currentChips, totalBuyIn);
    const netProfit = toInt(raw.net_profit ?? raw.netProfit, currentChips - totalBuyIn);
    const isOfflineSeat = Boolean(raw.is_offline_seat ?? raw.isOfflineSeat ?? raw.is_offline);
    const isOwner = Boolean(raw.is_owner ?? raw.isOwner);
    const isGuest = Boolean(raw.is_guest ?? raw.isGuest) && !isOfflineSeat;
    const claimable = raw.claimable !== undefined
        ? Boolean(raw.claimable)
        : Boolean(isGuest && !isOwner && !isOfflineSeat && gameStatus !== "settled");
    return {
        seat_index: seatIndex,
        name: String(raw.name || `座位 ${seatIndex + 1}`),
        is_owner: isOwner,
        is_guest: isGuest,
        is_offline_seat: isOfflineSeat,
        claimable,
        is_me: Boolean(raw.is_me ?? raw.isMe),
        initial_buy_in: initialBuyIn,
        rebuy_total: rebuyTotal,
        total_buy_in: totalBuyIn,
        current_chips: currentChips,
        net_profit: netProfit,
        is_negative: Boolean(raw.is_negative ?? (currentChips < 0)),
        online: isOfflineSeat ? false : (raw.online ?? null),
        last_seen_ms: raw.last_seen_ms ?? null,
    };
}

function normalizeProposal(rawProposal, seatCountFallback = 4) {
    if (!rawProposal || typeof rawProposal !== "object") return null;
    const rawVotes = Array.isArray(rawProposal.votes)
        ? rawProposal.votes
        : Array.isArray(rawProposal.confirmations)
            ? rawProposal.confirmations
            : [];
    const votes = rawVotes.map((v) => ({
        seat_index: toInt(v.seat_index ?? v.seatIndex, 0),
        name: v.name || "",
        is_offline_seat: Boolean(v.is_offline_seat ?? v.isOfflineSeat),
        decision: String(v.decision || (v.confirmed ? "confirmed" : "pending")),
        is_proxy: Boolean(v.is_proxy ?? v.isProxy),
        confirmed_by_seat: v.confirmed_by_seat ?? v.confirmedBySeat ?? null,
        proxy_reason: v.proxy_reason ?? v.proxyReason ?? null,
        target_was_offline: v.target_was_offline ?? v.targetWasOffline ?? null,
        decided_at: v.decided_at ?? v.decidedAt ?? null,
    }));
    const confirmedCount = rawProposal.confirmed_count !== undefined
        ? toInt(rawProposal.confirmed_count, 0)
        : votes.filter((v) => v.decision === "confirmed").length;

    const payload = rawProposal.payload
        || (typeof rawProposal.payload_json === "string"
            ? (() => { try { return JSON.parse(rawProposal.payload_json); } catch { return {}; } })()
            : {});
    const before = rawProposal.before
        || (typeof rawProposal.before_json === "string"
            ? (() => { try { return JSON.parse(rawProposal.before_json); } catch { return null; } })()
            : null);

    return {
        id: rawProposal.id,
        proposal_type: String(rawProposal.proposal_type ?? rawProposal.proposalType ?? "new_round"),
        status: String(rawProposal.status || "pending"),
        version: toInt(rawProposal.version ?? rawProposal.proposal_version ?? rawProposal.proposalVersion, 1),
        proposer_seat: toInt(rawProposal.proposer_seat ?? rawProposal.proposerSeat, 0),
        proposer_name: rawProposal.proposer_name ?? rawProposal.proposerName ?? "",
        target_round_id: rawProposal.target_round_id ?? rawProposal.targetRoundId ?? null,
        target_rebuy_id: rawProposal.target_rebuy_id ?? rawProposal.targetRebuyId ?? null,
        target_seat_index: rawProposal.target_seat_index ?? rawProposal.targetSeatIndex ?? null,
        parent_proposal_id: rawProposal.parent_proposal_id ?? rawProposal.parentProposalId ?? null,
        before,
        payload,
        reason: String(rawProposal.reason || ""),
        rejected_by_seat: rawProposal.rejected_by_seat ?? rawProposal.rejectedBySeat ?? null,
        rejected_by_name: rawProposal.rejected_by_name ?? rawProposal.rejectedByName ?? "",
        reject_reason: rawProposal.reject_reason ?? rawProposal.rejectReason ?? null,
        votes,
        confirmed_count: confirmedCount,
        required_count: toInt(rawProposal.required_count ?? rawProposal.requiredCount, seatCountFallback),
        created_at: rawProposal.created_at ?? rawProposal.createdAt ?? "",
        resolved_at: rawProposal.resolved_at ?? rawProposal.resolvedAt ?? null,
    };
}

function normalizeClaim(rawClaim) {
    if (!rawClaim || typeof rawClaim !== "object") return null;
    return {
        id: rawClaim.id ?? rawClaim.claim_id ?? rawClaim.claimId,
        seat_index: toInt(rawClaim.seat_index ?? rawClaim.seatIndex, 0),
        seat_name: rawClaim.seat_name ?? rawClaim.seatName ?? "",
        status: String(rawClaim.status || "pending"),
        note: String(rawClaim.note || ""),
        reject_reason: rawClaim.reject_reason ?? rawClaim.rejectReason ?? null,
        created_at: rawClaim.created_at ?? rawClaim.createdAt ?? "",
        resolved_at: rawClaim.resolved_at ?? rawClaim.resolvedAt ?? null,
    };
}

/**
 * 归一化后端统一快照响应（兼容 { unchanged: true, revision } 轻量返回）。
 */
export function normalizeMahjongSnapshot(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (raw.unchanged === true) {
        return { unchanged: true, revision: toInt(raw.revision, 0) };
    }

    const rawGame = raw.game || raw;
    const seatCount = toInt(rawGame.seat_count ?? rawGame.seatCount, 4);
    const initialBuyIn = toInt(rawGame.initial_buy_in ?? rawGame.initialBuyIn, 100);
    const gameStatus = String(rawGame.status || "active");

    const game = {
        id: rawGame.id,
        name: String(rawGame.name || "麻将记分"),
        record_mode: String(rawGame.record_mode ?? rawGame.recordMode ?? "host_only"),
        seat_count: seatCount,
        initial_buy_in: initialBuyIn,
        allow_guests: Boolean(rawGame.allow_guests ?? rawGame.allowGuests ?? true),
        status: gameStatus,
        revision: toInt(rawGame.revision, 1),
        created_at: rawGame.created_at ?? rawGame.createdAt ?? "",
        updated_at: rawGame.updated_at ?? rawGame.updatedAt ?? "",
        started_at: rawGame.started_at ?? rawGame.startedAt ?? null,
        settled_at: rawGame.settled_at ?? rawGame.settledAt ?? null,
    };

    const players = (Array.isArray(raw.players) ? raw.players : [])
        .map((p) => normalizePlayer(p, initialBuyIn, gameStatus))
        .sort((a, b) => a.seat_index - b.seat_index);

    const rawViewer = raw.viewer || {};
    const viewer = {
        kind: String(rawViewer.kind || "spectator"),
        seat_index: rawViewer.seat_index !== undefined && rawViewer.seat_index !== null
            ? toInt(rawViewer.seat_index, null)
            : null,
        can_manage: Boolean(rawViewer.can_manage ?? rawViewer.canManage),
        can_act: Boolean(rawViewer.can_act ?? rawViewer.canAct),
        can_join: Boolean(rawViewer.can_join ?? rawViewer.canJoin),
        link_type: rawViewer.link_type ?? rawViewer.linkType ?? null,
        token_invalidated: Boolean(rawViewer.token_invalidated ?? rawViewer.tokenInvalidated ?? rawViewer.token_revoked),
    };

    const conservation = raw.conservation
        ? {
            total_buy_in: toInt(raw.conservation.total_buy_in, 0),
            total_chips: toInt(raw.conservation.total_chips, 0),
            net_sum: toInt(raw.conservation.net_sum, 0),
            balanced: Boolean(raw.conservation.balanced),
        }
        : computeTableConservation(players);

    const rounds = Array.isArray(raw.rounds)
        ? raw.rounds.map((r) => {
            const events = Array.isArray(r.events) ? r.events : [];
            const deltas = Array.isArray(r.deltas) ? r.deltas.map((d) => toInt(d, 0)) : Array(seatCount).fill(0);
            const isLiuju = r.is_liuju !== undefined ? Boolean(r.is_liuju) : isPureLiujuRound({ events, deltas });
            const createdBySeat = toInt(r.created_by_seat ?? r.createdBySeat, 0);
            const canDirectVoid = r.can_direct_void !== undefined
                ? Boolean(r.can_direct_void)
                : Boolean(
                    gameStatus === "active"
                    && r.status === "committed"
                    && viewer.link_type !== "readonly"
                    && (
                        (game.record_mode === "host_only" && viewer.can_manage)
                        || (game.record_mode === "multi_confirm" && isLiuju && (viewer.can_manage || viewer.seat_index === createdBySeat))
                    )
                );
            return {
                id: r.id,
                round_number: toInt(r.round_number ?? r.roundNumber, 1),
                status: String(r.status || "committed"),
                version: toInt(r.version, 1),
                events,
                deltas,
                note: String(r.note || ""),
                created_by_seat: createdBySeat,
                created_by_name: r.created_by_name ?? r.createdByName ?? "",
                is_liuju: isLiuju,
                can_direct_void: canDirectVoid,
                has_proxy_confirm: Boolean(r.has_proxy_confirm ?? r.hasProxyConfirm),
                proxy_confirmations: Array.isArray(r.proxy_confirmations) ? r.proxy_confirmations : [],
                void_reason: r.void_reason ?? r.voidReason ?? null,
                voided_at: r.voided_at ?? r.voidedAt ?? null,
                created_at: r.created_at ?? r.createdAt ?? "",
                updated_at: r.updated_at ?? r.updatedAt ?? "",
            };
        })
        : [];

    const rebuys = Array.isArray(raw.rebuys)
        ? raw.rebuys.map((b) => ({
            id: b.id,
            seat_index: toInt(b.seat_index ?? b.seatIndex, 0),
            seat_name: b.seat_name ?? b.seatName ?? (players.find((p) => p.seat_index === toInt(b.seat_index, -1))?.name || ""),
            amount: toInt(b.amount, 0),
            status: String(b.status || "committed"),
            note: String(b.note || ""),
            created_by_seat: toInt(b.created_by_seat ?? b.createdBySeat, 0),
            created_by_name: b.created_by_name ?? b.createdByName ?? "",
            has_proxy_confirm: Boolean(b.has_proxy_confirm ?? b.hasProxyConfirm),
            proxy_confirmations: Array.isArray(b.proxy_confirmations) ? b.proxy_confirmations : [],
            void_reason: b.void_reason ?? b.voidReason ?? null,
            voided_at: b.voided_at ?? b.voidedAt ?? null,
            created_at: b.created_at ?? b.createdAt ?? "",
        }))
        : [];

    const auditLogs = Array.isArray(raw.audit_logs)
        ? raw.audit_logs.map((a) => ({
            id: a.id,
            revision: toInt(a.revision, 1),
            action: String(a.action || ""),
            actor_seat: a.actor_seat !== undefined && a.actor_seat !== null ? toInt(a.actor_seat, null) : null,
            actor_name: String(a.actor_name || ""),
            target_type: a.target_type ?? null,
            target_id: a.target_id ?? null,
            before: a.before ?? null,
            after: a.after ?? null,
            reason: String(a.reason || ""),
            meta: a.meta && typeof a.meta === "object" ? a.meta : {},
            created_at: a.created_at ?? "",
        }))
        : [];

    // 后端根级字段：pending_claims（仅房主可见）与 my_claim（认领者本人可见）
    const rawPendingClaims = raw.pending_claims ?? raw.pendingClaims ?? raw.seat_claims ?? [];
    const pendingClaims = Array.isArray(rawPendingClaims)
        ? rawPendingClaims.map(normalizeClaim).filter(Boolean)
        : [];
    const myClaim = normalizeClaim(raw.my_claim ?? raw.myClaim ?? rawViewer.my_claim);

    const rawSettlement = raw.settlement || {};
    const settlementPlayers = Array.isArray(rawSettlement.players) && rawSettlement.players.length > 0
        ? rawSettlement.players
        : players;
    const transfers = Array.isArray(rawSettlement.transfers) && rawSettlement.transfers.length > 0
        ? rawSettlement.transfers
        : buildMahjongTransferPlan(settlementPlayers);

    return {
        game,
        viewer,
        logged_in: Boolean(raw.logged_in ?? raw.loggedIn),
        game_path: raw.game_path ?? raw.gamePath ?? null,
        players,
        conservation,
        pending_proposal: normalizeProposal(raw.pending_proposal ?? raw.pendingProposal, seatCount),
        last_rejected_proposal: normalizeProposal(raw.last_rejected_proposal ?? raw.lastRejectedProposal, seatCount),
        pending_claims: pendingClaims,
        my_claim: myClaim,
        rounds,
        rebuys,
        audit_logs: auditLogs,
        settlement: {
            players: settlementPlayers,
            transfers,
        },
        server_now_ms: raw.server_now_ms ?? Date.now(),
    };
}

/**
 * 构造命令请求体：
 * - confirm_proposal / reject_proposal / proxy_confirm_proposal：仅传 proposalId + proposalVersion（不传 expectedRevision）
 * - heartbeat：不传 expectedRevision
 * - 其他所有写命令（含 update_proposal / approve_seat_claim / reject_seat_claim / reopen_game 等）：严格传 expectedRevision
 */
export function buildMahjongCommandBody({ command, expectedRevision, participantToken, ...payload }) {
    const body = { command, ...payload };
    if (!NO_REVISION_COMMANDS.has(command) && expectedRevision !== undefined && expectedRevision !== null) {
        body.expectedRevision = Math.trunc(Number(expectedRevision));
    }
    if (participantToken) {
        body.participantToken = participantToken;
    }
    return body;
}

function publicTokenHeaders(participantToken) {
    return participantToken ? { "x-mahjong-token": participantToken } : {};
}

/**
 * 麻将记分统一 API 封装（经 api.js 导出）。
 */
export const mahjongScoreApi = {
    async listGames(query = "") {
        const { data } = await axios.get(MAHJONG_ENDPOINTS.games(), {
            params: query ? { q: query } : {},
        });
        return Array.isArray(data) ? data : [];
    },

    async createGame({ name, recordMode, seatCount, initialBuyIn, playerNames, allowGuests }) {
        // 严禁传 baseScore / fanCalcMode / scoreCap（服务端返回 400 UNKNOWN_FIELD）
        const body = {
            recordMode,
            seatCount: Math.trunc(Number(seatCount)),
            initialBuyIn: Math.trunc(Number(initialBuyIn)),
            ...(String(name || "").trim() ? { name: String(name).trim() } : {}),
            ...(recordMode === "host_only"
                ? { playerNames: (playerNames || []).map((n) => String(n || "").trim()) }
                : { allowGuests: Boolean(allowGuests) }),
        };
        const { data } = await axios.post(MAHJONG_ENDPOINTS.games(), body);
        return {
            id: data.id,
            readonlyToken: data.readonlyToken || null,
            inviteToken: data.inviteToken || null,
            snapshot: normalizeMahjongSnapshot(data.snapshot),
        };
    },

    async getGame(gameId, { sinceRevision } = {}) {
        const params = {};
        if (Number.isInteger(sinceRevision) && sinceRevision > 0) {
            params.sinceRevision = sinceRevision;
        }
        const { data } = await axios.get(MAHJONG_ENDPOINTS.game(gameId), { params });
        return normalizeMahjongSnapshot(data);
    },

    async deleteGame(gameId) {
        await axios.delete(MAHJONG_ENDPOINTS.game(gameId));
    },

    async sendCommand(gameId, commandInput) {
        const body = buildMahjongCommandBody(commandInput);
        const { data } = await axios.post(MAHJONG_ENDPOINTS.commands(gameId), body);
        return {
            ...data,
            snapshot: normalizeMahjongSnapshot(data.snapshot),
        };
    },

    // --- 公开链接接口（只读看板 & 邀请入座） ---
    async getPublicGame(token, { participantToken = "", sinceRevision } = {}) {
        const params = {};
        if (participantToken) params.participantToken = participantToken;
        if (Number.isInteger(sinceRevision) && sinceRevision > 0) params.sinceRevision = sinceRevision;
        const { data } = await axios.get(MAHJONG_ENDPOINTS.publicGame(token), {
            params,
            headers: publicTokenHeaders(participantToken),
        });
        return normalizeMahjongSnapshot(data);
    },

    async joinPublicGame(token, { seatIndex, name = "", participantToken = "" }) {
        const { data } = await axios.post(
            MAHJONG_ENDPOINTS.publicJoin(token),
            {
                seatIndex: Math.trunc(Number(seatIndex)),
                ...(String(name || "").trim() ? { name: String(name).trim() } : {}),
                ...(participantToken ? { participantToken } : {}),
            },
            { headers: publicTokenHeaders(participantToken) }
        );
        return {
            seatIndex: data.seatIndex,
            participantToken: data.participantToken || null,
            snapshot: normalizeMahjongSnapshot(data.snapshot),
        };
    },

    async requestSeatClaim(token, { seatIndex, note = "" }) {
        const { data } = await axios.post(MAHJONG_ENDPOINTS.publicClaim(token), {
            seatIndex: Math.trunc(Number(seatIndex)),
            ...(String(note || "").trim() ? { note: String(note).trim() } : {}),
        });
        const issuedToken = data.participantToken || data.claimToken || null;
        return {
            claimId: data.claimId ?? data.claim_id ?? null,
            seatIndex: data.seatIndex,
            claimToken: issuedToken,
            participantToken: issuedToken,
            status: data.status || "pending",
            revision: data.revision,
            snapshot: data.snapshot ? normalizeMahjongSnapshot(data.snapshot) : null,
        };
    },

    async sendPublicCommand(token, commandInput) {
        const body = buildMahjongCommandBody(commandInput);
        const { data } = await axios.post(
            MAHJONG_ENDPOINTS.publicCommands(token),
            body,
            { headers: publicTokenHeaders(commandInput.participantToken) }
        );
        return {
            ...data,
            snapshot: normalizeMahjongSnapshot(data.snapshot),
        };
    },
};

// --- 本地存储工具（链接令牌 & 游客令牌按 gameId 持久续绑） ---

export function readStoredLinks(gameId) {
    if (!gameId) return { readonlyToken: "", inviteToken: "" };
    try {
        const raw = window.localStorage.getItem(`scorehub:mahjong-links:${gameId}`);
        if (!raw) return { readonlyToken: "", inviteToken: "" };
        const parsed = JSON.parse(raw);
        return {
            readonlyToken: String(parsed.readonlyToken || ""),
            inviteToken: String(parsed.inviteToken || ""),
        };
    } catch {
        return { readonlyToken: "", inviteToken: "" };
    }
}

export function writeStoredLinks(gameId, partial) {
    if (!gameId) return;
    try {
        const prev = readStoredLinks(gameId);
        const next = {
            readonlyToken: partial.readonlyToken !== undefined ? String(partial.readonlyToken || "") : prev.readonlyToken,
            inviteToken: partial.inviteToken !== undefined ? String(partial.inviteToken || "") : prev.inviteToken,
        };
        window.localStorage.setItem(`scorehub:mahjong-links:${gameId}`, JSON.stringify(next));
    } catch {
        // 隐私模式忽略
    }
}

export function readGuestToken({ gameId, inviteToken }) {
    try {
        if (gameId) {
            const byGame = window.localStorage.getItem(`scorehub:mahjong-guest:${gameId}`);
            if (byGame) return byGame;
        }
        if (inviteToken) {
            return window.localStorage.getItem(`scorehub:mahjong-guest-tok:${inviteToken}`) || "";
        }
        return "";
    } catch {
        return "";
    }
}

export function writeGuestToken({ gameId, inviteToken, participantToken }) {
    try {
        if (gameId) {
            if (participantToken) window.localStorage.setItem(`scorehub:mahjong-guest:${gameId}`, participantToken);
            else window.localStorage.removeItem(`scorehub:mahjong-guest:${gameId}`);
        }
        if (inviteToken) {
            if (participantToken) window.localStorage.setItem(`scorehub:mahjong-guest-tok:${inviteToken}`, participantToken);
            else window.localStorage.removeItem(`scorehub:mahjong-guest-tok:${inviteToken}`);
        }
    } catch {
        // 隐私模式忽略
    }
}

export function extractMahjongError(error, fallback = "操作失败，请稍后重试。") {
    const code = error?.response?.data?.code;
    const message = error?.response?.data?.error || error?.response?.data?.message;
    if (message) return message;
    switch (code) {
        case "REVISION_CONFLICT":
            return "牌局状态已更新，已为你刷新最新数据，请核对后再操作。";
        case "PENDING_PROPOSAL_EXISTS":
            return "当前已有一笔待确认提案，请先处理完成后再提交。";
        case "PROPOSAL_VERSION_CONFLICT":
            return "提案内容已更新，已为你刷新最新版本，请核对后再确认。";
        case "PROPOSAL_NOT_PENDING":
            return "该提案已结束，已为你刷新最新牌桌状态。";
        case "CLAIM_ALREADY_PENDING":
            return "该座位已有待审批的认领申请，请等待房主处理。";
        case "ZERO_SUM_VIOLATION":
            return "分值总和必须为 0，请检查录入。";
        case "READONLY_LINK_FORBIDDEN":
            return "当前为只读看账链接，不能修改牌局数据。";
        case "GUESTS_DISABLED":
            return "房主已关闭游客入座，请登录 ScoreHub 账号后再入座。";
        case "SEAT_REQUIRED":
            return "你还没有入座或座位令牌已失效。";
        case "OWNER_ONLY":
            return "仅房主可执行此操作。";
        default:
            return fallback;
    }
}
