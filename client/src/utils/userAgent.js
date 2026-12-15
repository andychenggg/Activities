/**
 * 将浏览器原始 User-Agent 字符串解析为易读的设备/系统与浏览器摘要。
 */
export function parseUserAgent(ua) {
    const raw = typeof ua === "string" ? ua.trim() : "";
    if (!raw) {
        return {
            device: "未知设备",
            browser: "",
            summary: "未知设备",
            raw: "",
        };
    }

    let device = "未知设备";
    if (/iPhone/i.test(raw)) {
        device = "iPhone";
    } else if (/iPad/i.test(raw) || (/Macintosh/i.test(raw) && /Mobile/i.test(raw))) {
        device = "iPad";
    } else if (/Android/i.test(raw)) {
        device = "Android";
    } else if (/Macintosh|Mac OS X/i.test(raw)) {
        device = "Mac";
    } else if (/Windows/i.test(raw)) {
        device = "Windows";
    } else if (/Linux/i.test(raw)) {
        device = "Linux";
    }

    let browser = "未知浏览器";
    if (/MicroMessenger/i.test(raw)) {
        browser = "微信";
    } else if (/Edg(?:e|A|iOS)?\//i.test(raw)) {
        browser = "Edge";
    } else if (/Firefox\/|FxiOS\//i.test(raw)) {
        browser = "Firefox";
    } else if (/Chrome\/|CriOS\//i.test(raw)) {
        browser = "Chrome";
    } else if (/Safari\//i.test(raw) || ((device === "iPhone" || device === "iPad") && /AppleWebKit/i.test(raw))) {
        browser = "Safari";
    }

    let summary = "未知设备";
    if (device !== "未知设备" && browser !== "未知浏览器") {
        summary = `${device} · ${browser}`;
    } else if (device !== "未知设备") {
        summary = device;
    } else if (browser !== "未知浏览器") {
        summary = browser;
    }

    return { device, browser, summary, raw };
}
