export const COUNTER_PREF_KEYS = {
    douDizhu: "scorehub:dou-dizhu-counter",
    bigTwo: "scorehub:big-two-counter",
    guandan: "scorehub:guandan-counter",
};

export const BIG_TWO_SORT_KEY = "scorehub:big-two-sort";
const VALID_BIG_TWO_SORTS = new Set(["rank", "suit"]);

export function readCounterPref(game, defaultOpen = true) {
    const key = COUNTER_PREF_KEYS[game];
    if (!key) return defaultOpen;
    try {
        const value = window.localStorage.getItem(key);
        if (value === "off") return false;
        if (value === "on") return true;
        return defaultOpen;
    } catch {
        return defaultOpen;
    }
}

export function writeCounterPref(game, open) {
    const key = COUNTER_PREF_KEYS[game];
    if (!key) return;
    try {
        window.localStorage.setItem(key, open ? "on" : "off");
    } catch {
        // 隐私模式或存储受限时静默降级
    }
}

export function readBigTwoSortMode(defaultMode = "rank") {
    try {
        const value = window.localStorage.getItem(BIG_TWO_SORT_KEY);
        return VALID_BIG_TWO_SORTS.has(value) ? value : defaultMode;
    } catch {
        return defaultMode;
    }
}

export function writeBigTwoSortMode(mode) {
    if (!VALID_BIG_TWO_SORTS.has(mode)) return;
    try {
        window.localStorage.setItem(BIG_TWO_SORT_KEY, mode);
    } catch {
        // 隐私模式或存储受限时静默降级
    }
}
