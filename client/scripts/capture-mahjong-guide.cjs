/*
 * 生成麻将记分指南用的真实页面截图（client/public/guide/mahjong/*.jpg）。
 *
 * 用法（在仓库根目录）：
 *   NODE_PATH=<含 playwright-core 的 node_modules>:<server/node_modules> node client/scripts/capture-mahjong-guide.cjs
 *
 * 不伪造接口数据或页面状态：
 *   1. 在系统临时目录新建 SQLite 库，进程内启动真实后端（server/app.js）；
 *   2. 启动本仓库前端（端口 GUIDE_PORT，默认 5185；若已构建 dist 且设置 GUIDE_USE_DIST=1 则直出 dist 并反代 /api，否则启动 Vite）；
 *   3. 用 390×664 的 iPhone 竖屏视口真实操作并截图：
 *      dashboard / create / lobby / table / record / pending / audit / settlement；
 *   4. 不读写开发库或生产库；脚本结束时自动清理临时库。
 */
const path = require("path");
const fs = require("fs");
const os = require("os");
const http = require("http");
const { spawn } = require("child_process");
const { chromium } = require("playwright-core");

const ROOT = path.join(__dirname, "..", "..");
const CLIENT_DIR = path.join(ROOT, "client");
const SERVER_DIR = path.join(ROOT, "server");
const OUT_DIR = path.join(CLIENT_DIR, "public", "guide", "mahjong");
const PORT = Number(process.env.GUIDE_PORT || 5185);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const VIEWPORT = { width: 390, height: 664 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".json": "application/json; charset=utf-8",
    ".ico": "image/x-icon",
};

function resolveServerModule(name) {
    const local = path.join(SERVER_DIR, "node_modules", name);
    if (fs.existsSync(local)) return require(local);
    return require(name);
}

function startBackend() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "scorehub-mahjong-guide-"));
    const dbPath = path.join(tempDir, "guide.db");
    const Database = resolveServerModule("better-sqlite3");
    const bcrypt = resolveServerModule("bcryptjs");
    const { initializeFreshDatabase } = require(path.join(SERVER_DIR, "migrations"));

    const db = new Database(dbPath);
    db.pragma("foreign_keys = ON");
    db.transaction(() => initializeFreshDatabase(db))();
    const passHash = bcrypt.hashSync("guide-demo-pass", 4);
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`).run("demo", passHash, "小明");
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`).run("friend", passHash, "小红");
    db.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, "missing-seed.json");
    process.env.NODE_ENV = "test";
    process.env.SCOREHUB_ALLOWED_ORIGINS = BASE_URL;

    const app = require(path.join(SERVER_DIR, "app"));
    const server = app.listen(0, "127.0.0.1");
    return new Promise((resolve) => server.once("listening", () => resolve({
        server,
        tempDir,
        apiBase: `http://127.0.0.1:${server.address().port}`,
    })));
}

function startDistProxy(apiBase) {
    const distDir = path.join(CLIENT_DIR, "dist");
    const target = new URL(apiBase);
    const srv = http.createServer((req, res) => {
        const reqUrl = req.url || "/";
        if (reqUrl.startsWith("/api/") || reqUrl === "/api") {
            const upstreamPath = reqUrl.replace(/^\/api/, "") || "/";
            const proxyReq = http.request(
                {
                    hostname: target.hostname,
                    port: target.port,
                    path: upstreamPath,
                    method: req.method,
                    headers: { ...req.headers, host: `${target.hostname}:${target.port}` },
                },
                (proxyRes) => {
                    res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
                    proxyRes.pipe(res);
                }
            );
            proxyReq.on("error", (err) => {
                if (!res.headersSent) res.writeHead(502);
                res.end(String(err));
            });
            req.pipe(proxyReq);
            return;
        }
        const urlPath = decodeURIComponent(reqUrl.split("?")[0]);
        let filePath = path.join(distDir, urlPath === "/" ? "index.html" : urlPath);
        if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            filePath = path.join(distDir, "index.html");
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        fs.createReadStream(filePath).pipe(res);
    });
    return new Promise((resolve) => srv.listen(PORT, "127.0.0.1", () => resolve({
        stop: () => srv.close(),
    })));
}

function startVite(apiBase) {
    const child = spawn(
        path.join(CLIENT_DIR, "node_modules", ".bin", "vite"),
        ["--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
        {
            cwd: CLIENT_DIR,
            env: { ...process.env, VITE_API_BASE: "/api", DEV_API_TARGET: apiBase, DEV_ISOLATE_COOKIE: "1" },
            stdio: ["ignore", "pipe", "pipe"],
        }
    );
    return new Promise((resolve, reject) => {
        child.stdout.on("data", (chunk) => {
            if (String(chunk).includes("Local")) resolve({ stop: () => child.kill("SIGTERM") });
        });
        child.stderr.on("data", (chunk) => process.stderr.write(chunk));
        child.on("exit", (code) => reject(new Error(`vite exited ${code}`)));
    });
}

async function highlight(locator, label, place = "top") {
    await locator.first().evaluate((el, { text, place: pos }) => {
        const r = el.getBoundingClientRect();
        const box = document.createElement("div");
        box.className = "guide-hl";
        Object.assign(box.style, {
            position: "fixed",
            left: `${Math.max(2, r.left - 4)}px`,
            top: `${Math.max(2, r.top - 4)}px`,
            width: `${Math.min(window.innerWidth - 4, r.width + 8)}px`,
            height: `${r.height + 8}px`,
            border: "3px solid #7c3aed",
            borderRadius: "10px",
            boxShadow: "0 0 0 4px rgba(124,58,237,0.22)",
            pointerEvents: "none",
            zIndex: 5000,
        });
        if (text) {
            const tag = document.createElement("div");
            tag.textContent = text;
            Object.assign(tag.style, {
                position: "absolute",
                ...(pos === "left" ? { left: "-2px" } : { right: pos === "inside" ? "6px" : "-2px" }),
                [pos === "bottom" ? "bottom" : "top"]: pos === "inside" ? "6px" : "-23px",
                padding: "1px 8px",
                borderRadius: "7px",
                background: "#6d28d9",
                color: "#fff",
                font: "800 12px/1.4 sans-serif",
                whiteSpace: "nowrap",
            });
            box.appendChild(tag);
        }
        document.body.appendChild(box);
    }, { text: label || "", place });
}

const clearHighlights = (page) => page.evaluate(() => document.querySelectorAll(".guide-hl").forEach((el) => el.remove()));

async function scrollTable(page, top) {
    await page.evaluate((y) => {
        const el = document.querySelector("[data-mahjong-scroll='1']");
        if (el) el.scrollTop = y;
    }, top);
    await sleep(220);
}

async function shot(page, name) {
    await sleep(280);
    await page.screenshot({ path: path.join(OUT_DIR, `${name}.jpg`), type: "jpeg", quality: 84 });
    console.log("saved", name);
    await clearHighlights(page);
}

async function createLoggedContext(browser, apiBase, username) {
    const context = await browser.newContext({
        viewport: VIEWPORT,
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        locale: "zh-CN",
    });
    await context.addInitScript(() => window.localStorage.setItem("scorehub.mahjong.guideCollapsed", "1"));
    const login = await fetch(`${apiBase}/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password: "guide-demo-pass" }),
    });
    const [cookieName, cookieValue] = login.headers.get("set-cookie").split(";")[0].split("=");
    await context.addCookies([{ name: cookieName, value: cookieValue, domain: "127.0.0.1", path: "/" }]);
    return context;
}

(async () => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { server, tempDir, apiBase } = await startBackend();
    const useDist = process.env.GUIDE_USE_DIST === "1" && fs.existsSync(path.join(CLIENT_DIR, "dist", "index.html"));
    const frontend = useDist ? await startDistProxy(apiBase) : await startVite(apiBase);
    const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });

    try {
        const hostCtx = await createLoggedContext(browser, apiBase, "demo");
        const friendCtx = await createLoggedContext(browser, apiBase, "friend");
        const guestCtx = await browser.newContext({
            viewport: VIEWPORT,
            deviceScaleFactor: 2,
            isMobile: true,
            hasTouch: true,
            locale: "zh-CN",
        });

        const page = await hostCtx.newPage();
        const friendPage = await friendCtx.newPage();
        const guestPage = await guestCtx.newPage();
        const errors = [];
        for (const p of [page, friendPage, guestPage]) {
            p.on("pageerror", (err) => errors.push(String(err)));
            p.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
        }

        // 1. dashboard.jpg — 功能中心麻将卡片
        await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
        const mjCard = page.getByText("麻将", { exact: true }).first();
        await mjCard.waitFor({ timeout: 30000 });
        await mjCard.scrollIntoViewIfNeeded();
        await highlight(mjCard.locator("xpath=ancestor::*[contains(@class,'MuiPaper-root')][1]"), "点这里进入麻将", "top");
        await shot(page, "dashboard");

        // 2. create.jpg — 新建麻将记分牌局弹窗（多人核对模式）
        await page.goto(`${BASE_URL}/games/mahjong`, { waitUntil: "domcontentloaded", timeout: 60000 });
        await page.getByRole("button", { name: "新建麻将牌局" }).first().click();
        const createDlg = page.getByRole("dialog");
        await createDlg.waitFor();
        await createDlg.getByText("多人核对").first().click();
        await createDlg.getByLabel("牌局名称（可选）").fill("周五朋友麻将局");
        await createDlg.getByLabel(/统一初始带入额/).fill("100");
        await highlight(createDlg.getByRole("button", { name: /多人核对/ }), "支持单机与多人核对", "bottom");
        await shot(page, "create");

        // 创建多人核对局进入大厅
        await createDlg.getByRole("button", { name: "创建并进入牌桌" }).click();
        await page.waitForURL(/\/games\/mahjong\/\d+/);
        await page.getByText("多人核对大厅").waitFor();

        // 获取邀请链接
        await page.getByRole("button", { name: "邀请 / 只读链接" }).click();
        const shareDlg = page.getByRole("dialog");
        await shareDlg.locator("img[src^='data:image/png;base64,']").first().waitFor();
        const inviteUrl = await shareDlg.getByLabel("邀请链接").inputValue();
        await shareDlg.getByRole("button", { name: "关闭" }).click();
        await shareDlg.waitFor({ state: "hidden" });

        // 小红（已登录）和阿强（游客）扫码入座，房主加线下席位「老王」
        await friendPage.goto(inviteUrl, { waitUntil: "domcontentloaded" });
        await friendPage.getByRole("button", { name: "坐下" }).first().click();
        await friendPage.getByText("小红").waitFor();

        await guestPage.goto(inviteUrl, { waitUntil: "domcontentloaded" });
        await guestPage.getByRole("button", { name: "坐下" }).first().click();
        const joinDlg = guestPage.getByRole("dialog");
        await joinDlg.getByLabel("你的昵称").fill("阿强");
        await joinDlg.getByRole("button", { name: "确认坐下" }).click();
        await joinDlg.waitFor({ state: "hidden" });

        await page.getByText("阿强").waitFor({ timeout: 10000 });
        await page.getByRole("button", { name: "+ 线下席位" }).first().click();
        const offDlg = page.getByRole("dialog");
        await offDlg.getByLabel("线下席位昵称").fill("老王");
        await offDlg.getByRole("button", { name: "确认添加" }).click();
        await offDlg.waitFor({ state: "hidden" });
        await page.getByText("老王").waitFor();

        // 3. lobby.jpg — 大厅坐满 + 线下席位 + 本地邀请二维码
        await scrollTable(page, 210);
        await highlight(page.getByText("老王").locator("xpath=ancestor::*[contains(@class,'MuiPaper-root')][1]"), "没带手机加线下席位", "top");
        await shot(page, "lobby");

        // 开局
        await page.getByRole("button", { name: /开始记分/ }).click();
        await page.getByText("总筹码 400 = 总投入 400").waitFor();

        // 4. record.jpg — 记一把弹窗（展示点炮一炮双响实时分值预览）
        await page.getByRole("button", { name: "记一把" }).click();
        const recDlg = page.getByRole("dialog");
        await recDlg.waitFor();
        await recDlg.getByRole("button", { name: "点炮" }).click();
        await recDlg.getByRole("button", { name: /3号 · 阿强/ }).click();
        await recDlg.getByRole("button", { name: "小明", exact: true }).click();
        await recDlg.getByRole("button", { name: "小红", exact: true }).click();
        const winInputs = recDlg.getByPlaceholder("赢分（正整数）");
        await winInputs.nth(0).fill("80");
        await winInputs.nth(1).fill("40");
        await sleep(200);
        await shot(page, "record");

        // 提交待确认提案 -> 5. pending.jpg（完整展示待确认卡片 + 线下席位自动代确认 + 原地修改）
        await recDlg.getByRole("button", { name: "提交并等待全桌确认" }).click();
        await recDlg.waitFor({ state: "hidden" });
        await page.getByText("待确认 · 记一把").waitFor();
        await page.getByText("房主代确认·线下席位").waitFor();
        await scrollTable(page, 55);
        await highlight(page.getByRole("button", { name: "修改提案" }), "发起人/房主可原地修改", "top");
        await shot(page, "pending");

        // 小红正常确认，房主为阿强代确认（原因：手机没电）让本把生效，阿强变成负余额 -20
        await friendPage.getByRole("button", { name: "确认入账" }).waitFor({ timeout: 10000 });
        await friendPage.getByRole("button", { name: "确认入账" }).click();
        await page.getByText("已确认 3/4").waitFor({ timeout: 10000 });
        await page.getByRole("button", { name: "房主代确认" }).first().click();
        const proxyDlg = page.getByRole("dialog");
        await proxyDlg.getByLabel("代确认原因（必填）").fill("手机没电");
        await proxyDlg.getByRole("button", { name: "确认代签" }).click();
        await proxyDlg.waitFor({ state: "hidden" });
        await page.getByText("负余额").waitFor({ timeout: 10000 });

        // 6. table.jpg — 主台（从顶部展示守恒条 + 4 位筹码卡 + 阿强红框负余额一键补码）
        await scrollTable(page, 0);
        await highlight(page.getByRole("button", { name: "一键补码" }).first(), "负余额标红可一键补码", "bottom");
        await shot(page, "table");

        // 给阿强补码 100 分并全员确认
        await page.getByRole("button", { name: "一键补码" }).first().click();
        const rebuyDlg = page.getByRole("dialog");
        await rebuyDlg.getByRole("button", { name: "提交补码待确认" }).click();
        await rebuyDlg.waitFor({ state: "hidden" });
        await friendPage.getByText("待确认 · 补码").waitFor({ timeout: 10000 });
        await guestPage.getByText("待确认 · 补码").waitFor({ timeout: 10000 });
        await Promise.all([
            friendPage.getByRole("button", { name: "确认入账" }).click(),
            guestPage.getByRole("button", { name: "确认入账" }).click(),
        ]);
        await page.getByText("总投入 500").waitFor({ timeout: 10000 });

        // 7. audit.jpg — 补码与审计标签页（滚到 Tab 顶部展示补码记录 + 审计时间线）
        await page.getByRole("tab", { name: /补码与审计/ }).click();
        await page.getByText("补码入账").first().waitFor();
        await page.getByText("手机没电").first().waitFor();
        await scrollTable(page, 460);
        await shot(page, "audit");

        // 8. settlement.jpg — 结算页（从顶部完整展示终局平账 + 守恒 + 最少转账 + 重新打开牌局）
        await page.getByRole("button", { name: "结算" }).click();
        const settleDlg = page.getByRole("dialog");
        await settleDlg.getByRole("button", { name: "确认结束并结算" }).click();
        await settleDlg.waitFor({ state: "hidden" });
        await page.getByText("零和守恒校验通过").waitFor();
        await scrollTable(page, 0);
        await highlight(page.getByRole("button", { name: "重新打开牌局" }), "散场后随时可重开续打", "bottom");
        await shot(page, "settlement");

        if (errors.length > 0) {
            throw new Error(`截图期间发生前端错误:\n${errors.join("\n")}`);
        }
        console.log("All 8 mahjong guide screenshots saved successfully.");
    } finally {
        await browser.close().catch(() => {});
        frontend.stop();
        server.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
})();
