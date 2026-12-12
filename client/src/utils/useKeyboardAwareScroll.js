import { useEffect, useRef, useState } from "react";

// 软键盘跟随：页面自己做滚动容器时（html/body 全局 overflow: hidden），
// iOS Safari 弹出键盘后不会替我们把输入框滚出来，输入框会被键盘盖住。
// 这里用 visualViewport 算出键盘占掉的高度：
// - 返回 keyboardInset，调用方把它加到滚动容器的 paddingBottom，保证底部输入框也有滚动余量；
// - 键盘弹起、视口变化或输入框获得焦点时，把当前输入框（含标签和提示文字）滚到键盘上方。
const KEYBOARD_MIN_HEIGHT = 80; // 小于这个值视为浏览器工具栏伸缩，不是键盘
const VISIBLE_MARGIN = 24;
const FOCUS_SETTLE_MS = 300; // 等键盘动画开始、visualViewport 更新

function isTextEntry(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === "TEXTAREA") return true;
    if (el.tagName !== "INPUT") return false;
    return !["button", "checkbox", "radio", "range", "submit", "reset", "file", "color"].includes(el.type);
}

export default function useKeyboardAwareScroll() {
    const scrollRef = useRef(null);
    const [keyboardInset, setKeyboardInset] = useState(0);

    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return undefined;

        let frame = 0;
        let focusTimer = 0;

        const ensureFocusedVisible = () => {
            const container = scrollRef.current;
            const active = document.activeElement;
            if (!container || !isTextEntry(active) || !container.contains(active)) return;
            const target = active.closest(".MuiFormControl-root") || active;
            const rect = target.getBoundingClientRect();
            const visibleTop = viewport.offsetTop + VISIBLE_MARGIN;
            const visibleBottom = viewport.offsetTop + viewport.height - VISIBLE_MARGIN;
            if (rect.bottom > visibleBottom) {
                // 字段比可见区域还高时，优先保证顶部（标签和输入行）可见
                const delta = Math.min(rect.bottom - visibleBottom, rect.top - visibleTop);
                if (delta > 0) container.scrollTop += delta;
            } else if (rect.top < visibleTop) {
                container.scrollTop -= visibleTop - rect.top;
            }
        };

        const scheduleEnsure = () => {
            cancelAnimationFrame(frame);
            // 等 keyboardInset 的 padding 生效后再滚
            frame = requestAnimationFrame(() => {
                frame = requestAnimationFrame(ensureFocusedVisible);
            });
        };

        const handleViewportChange = () => {
            const covered = window.innerHeight - viewport.height - viewport.offsetTop;
            setKeyboardInset(covered > KEYBOARD_MIN_HEIGHT ? Math.round(covered) : 0);
            scheduleEnsure();
        };

        const handleFocusIn = () => {
            clearTimeout(focusTimer);
            focusTimer = setTimeout(scheduleEnsure, FOCUS_SETTLE_MS);
        };

        viewport.addEventListener("resize", handleViewportChange);
        viewport.addEventListener("scroll", handleViewportChange);
        document.addEventListener("focusin", handleFocusIn);
        handleViewportChange();

        return () => {
            viewport.removeEventListener("resize", handleViewportChange);
            viewport.removeEventListener("scroll", handleViewportChange);
            document.removeEventListener("focusin", handleFocusIn);
            cancelAnimationFrame(frame);
            clearTimeout(focusTimer);
        };
    }, []);

    return { scrollRef, keyboardInset };
}
