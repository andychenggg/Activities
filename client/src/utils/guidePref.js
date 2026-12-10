/** 列表页用：无球局时默认展开，有球局默认收起，用户手动开合后记住选择 */
export function readGuidePref(key) {
    try {
        const value = window.localStorage.getItem(key);
        return value === null ? null : value === "0";
    } catch {
        return null;
    }
}

export function writeGuidePref(key, open) {
    try {
        window.localStorage.setItem(key, open ? "0" : "1");
    } catch {
        // 隐私模式等无法写入时忽略
    }
}
