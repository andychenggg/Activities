export const GUIDE_PREF_KEYS = {
    accounting: "scorehub.accounting.guideCollapsed",
    bigTwo: "scorehub.bigTwo.guideCollapsed",
    douDizhu: "scorehub.douDizhu.guideCollapsed",
    guandan: "scorehub.guandan.guideCollapsed",
    chineseEightBall: "scorehub.chineseEightBall.guideCollapsed",
    chaseScore: "scorehub.chaseScore.guideCollapsed",
    texasHoldem: "scorehub.texasHoldem.guideCollapsed",
};

export const TEXAS_HOLDEM_LEGACY_GUIDE_KEY = "scorehub:texas-holdem:guide-open";

/** 列表页用：无牌局/活动时默认展开，有记录默认收起，用户手动开合后记住选择 */
export function readGuidePref(key, { legacyOpenKey } = {}) {
    try {
        const value = window.localStorage.getItem(key);
        if (value === "0") return true;
        if (value === "1") return false;
        if (value === null && legacyOpenKey) {
            const legacy = window.localStorage.getItem(legacyOpenKey);
            if (legacy === "1") return true;
            if (legacy === "0") return false;
        }
        return null;
    } catch {
        return null;
    }
}

export function writeGuidePref(key, open, { legacyOpenKey } = {}) {
    try {
        window.localStorage.setItem(key, open ? "0" : "1");
        if (legacyOpenKey) {
            window.localStorage.removeItem(legacyOpenKey);
        }
    } catch {
        // 隐私模式等无法写入时忽略
    }
}
