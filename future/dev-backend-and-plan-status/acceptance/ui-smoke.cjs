/*
 * 验收第 4 项：只读 UI 冒烟。打开 master 的 5173，点“开发测试账号登录（simtest）”进 Dashboard，
 * 依次打开斗地主、锄大D、德扑、掼蛋列表页，收集登录后的接口 >=400 响应、控制台 error 和页面异常。
 * 只读：不点任何新建/删除按钮。
 *
 * 用法（仓库根目录）：
 *   NODE_PATH=/root/code/qmt_web/quanti/dashboard/web/node_modules \
 *     node future/dev-backend-and-plan-status/acceptance/ui-smoke.cjs
 * 截图写到 $UI_SMOKE_OUT（默认 /tmp/dev-backend-ui-smoke），不进版本库。
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");

const BASE = process.env.UI_SMOKE_BASE || "http://127.0.0.1:5173";
const OUT = process.env.UI_SMOKE_OUT || "/tmp/dev-backend-ui-smoke";
const PAGES = [
    ["斗地主", "/games/dou-dizhu"],
    ["锄大D", "/games/big-two"],
    ["德扑", "/games/texas-holdem"],
    ["掼蛋", "/games/guandan"],
];

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const problems = [];
    let loggedIn = false;
    let current = "登录前";
    page.on("console", (msg) => { if (loggedIn && msg.type() === "error") problems.push(`[${current}] console.error: ${msg.text()}`); });
    page.on("pageerror", (err) => problems.push(`[${current}] pageerror: ${err.message}`));
    page.on("response", (res) => {
        const url = res.url();
        if (loggedIn && res.status() >= 400 && (url.includes(":3002") || url.includes("/api/"))) problems.push(`[${current}] HTTP ${res.status()} ${url}`);
    });

    let ok = true;
    try {
        await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
        const devBtn = page.getByRole("button", { name: /开发测试账号登录/ });
        await devBtn.waitFor({ timeout: 15000 });
        loggedIn = true;
        current = "Dashboard";
        await devBtn.click();
        await page.locator("#section-in-progress").waitFor({ timeout: 15000 });
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: path.join(OUT, "0-dashboard.png") });
        console.log("PASS 登录后进入 Dashboard");

        for (const [i, [name, route]] of PAGES.entries()) {
            current = name;
            await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
            await page.waitForTimeout(800);
            const finalPath = new URL(page.url()).pathname;
            if (finalPath !== route) { ok = false; problems.push(`[${name}] 跳转到了 ${finalPath}，期望 ${route}`); }
            await page.screenshot({ path: path.join(OUT, `${i + 1}-${route.split("/").pop()}.png`) });
            console.log(`已打开 ${name} ${route}`);
        }
    } catch (err) {
        ok = false;
        problems.push(`[${current}] 步骤失败: ${err.message.split("\n")[0]}`);
    } finally {
        await browser.close();
    }

    if (problems.length) {
        ok = false;
        console.log("问题：");
        for (const p of problems) console.log("  " + p);
    }
    console.log(`截图：${OUT}`);
    console.log(ok ? "UI_SMOKE PASS" : "UI_SMOKE FAIL");
    process.exit(ok ? 0 : 1);
})();
