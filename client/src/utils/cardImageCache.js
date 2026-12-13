// 牌面图片内存 Data URL 缓存：
// 在 iOS Safari / 移动端浏览器中，每次新挂载 <img src="/cards/..."> 即使命中 HTTP 缓存也会异步解码 1-2 帧，
// 导致先闪纯白卡片再出现点数和花色；而用 <canvas> 缓存位图又会在切去其他页面后被 WebKit 回收变全白。
// 将轻量 WebP 预取为内存 base64 Data URL 字符串后，配合 <img decoding="sync">：
// 1) 挂载当帧零网络/零缓存校验直接同步绘制，彻底消除白板闪烁；
// 2) JS 字符串不会被 WebKit 当作离屏位图回收，切去其他页面再回来也永不变白。

const dataUrls = new Map();
const inflight = new Map();

function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return window.btoa(binary);
}

function loadOne(url) {
    if (typeof window === "undefined" || !url) return Promise.resolve(url);
    if (dataUrls.has(url)) return Promise.resolve(dataUrls.get(url));
    if (inflight.has(url)) return inflight.get(url);
    const task = window.fetch(url, { credentials: "same-origin" })
        .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const mime = (res.headers.get("content-type") || "image/webp").split(";")[0].trim();
            return res.arrayBuffer().then(buf => `data:${mime};base64,${arrayBufferToBase64(buf)}`);
        })
        .then(dataUrl => {
            dataUrls.set(url, dataUrl);
            inflight.delete(url);
            return dataUrl;
        })
        .catch(() => {
            inflight.delete(url);
            return url;
        });
    inflight.set(url, task);
    return task;
}

export function preloadCardDataUrls(urls) {
    if (typeof window === "undefined") return Promise.resolve();
    return Promise.all(urls.map(url => loadOne(url)));
}

export function cachedCardSrc(url) {
    if (!url) return url;
    if (dataUrls.has(url)) return dataUrls.get(url);
    // 若尚未预取（例如直接跳进某页），顺手触发一次后台缓存，供下次挂载立即可用
    loadOne(url);
    return url;
}
