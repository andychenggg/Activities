import { formatLocalDateTime, parseDbDate } from "./dateTime";

export const INVITE_STATUS_META = {
    active: { label: "有效", color: "#0f766e", bgcolor: "#e6f7f5", border: "#99dfd7" },
    exhausted: { label: "已用完", color: "#475569", bgcolor: "#f1f5f9", border: "#cbd5e1" },
    expired: { label: "已过期", color: "#b45309", bgcolor: "#fef3c7", border: "#fcd34d" },
    revoked: { label: "已撤销", color: "#b91c1c", bgcolor: "#fee2e2", border: "#fca5a5" },
};

export function inviteShareUrl(code) {
    if (!code) return "";
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/register?invite=${encodeURIComponent(code)}`;
}

export function quotaSourceLabel(quota) {
    if (!quota) return "";
    if (quota.quota_source === "override") return "管理员自定义";
    if (quota.quota_source === "member") return "有效会员默认";
    if (quota.quota_source === "admin") return "管理员不限";
    return "普通用户默认";
}

export function buildExpiryIso(expiryOption, customDate) {
    if (expiryOption === "never") return { expiresAt: null };
    if (expiryOption === "7d") {
        return { expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString() };
    }
    if (expiryOption === "30d") {
        return { expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() };
    }
    if (expiryOption === "custom") {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(customDate || "")) {
            return { error: "请选择有效的过期日期" };
        }
        const [year, month, day] = customDate.split("-").map(Number);
        const date = new Date(year, month - 1, day, 23, 59, 59, 999);
        if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
            return { error: "过期日期必须晚于当前时间" };
        }
        return { expiresAt: date.toISOString() };
    }
    return { expiresAt: null };
}

export function localDateInputMin(date = new Date()) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000);
    return local.toISOString().slice(0, 10);
}

export function formatInviteDateTime(value) {
    if (!value) return "永不过期";
    const date = parseDbDate(value);
    return date ? formatLocalDateTime(date) : "—";
}

export async function copyToClipboard(text) {
    if (!text) return false;
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // fallback below
        }
    }
    try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand("copy");
        document.body.removeChild(textarea);
        return copied;
    } catch {
        return false;
    }
}
