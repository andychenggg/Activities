const SQLITE_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;

/**
 * 兼容标准 ISO-8601 UTC 字符串、SQLite CURRENT_TIMESTAMP（YYYY-MM-DD HH:MM:SS，按 UTC 解析）及时间戳数字。
 * 消除 iOS Safari/WebKit 对空格分隔时间串返回 Invalid Date 以及桌面端偏移 8 小时的问题。
 */
export function parseDbDate(value) {
    if (value === null || value === undefined || value === "") return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value;
    }
    if (typeof value === "number") {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? null : date;
    }
    if (typeof value !== "string") return null;

    const trimmed = value.trim();
    if (!trimmed) return null;

    const normalized = SQLITE_UTC_PATTERN.test(trimmed)
        ? `${trimmed.replace(" ", "T")}Z`
        : trimmed;
    const date = new Date(normalized);
    return Number.isNaN(date.getTime()) ? null : date;
}

export function formatLocalDateTime(value, fallback = "—") {
    const date = parseDbDate(value);
    if (!date) return fallback;
    return date.toLocaleString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    });
}
