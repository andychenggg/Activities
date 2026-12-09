// 整屏高度：优先使用 100dvh（随 iOS Safari 底部/顶部工具栏动态变化的可见高度），
// 不支持 dvh 的旧浏览器回退到 100vh。
// 不要直接写 100vh：iOS Safari 的 100vh 是工具栏收起后的大视口高度，
// 比实际可见区域高，整页会被顶上去，顶部导航栏（含返回功能中心按钮）跑出屏幕。
export const fullViewportHeight = (property = "height") => ({
    [property]: "100vh",
    "@supports (height: 100dvh)": { [property]: "100dvh" },
});
