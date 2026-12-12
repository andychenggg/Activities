/*
 * 生成锄大D线上对局指南用的真实页面截图（client/public/guide/big-two/online-*.jpg）。
 *
 * 用法（在仓库根目录）：
 *   NODE_PATH=<含 playwright-core 的 node_modules> node client/scripts/capture-big-two-guide.cjs
 * 前提：client/ 与 server/ 已 npm ci（server 的 better-sqlite3 需与宿主机 Node ABI 匹配）。
 *
 * 做法与德扑指南相同，不伪造接口数据：
 *   1. 在系统临时目录新建 SQLite 库，进程内启动真实后端（server/app.js）；
 *   2. 启动本仓库的 Vite（端口 GUIDE_PORT，默认 5181），API 指向该临时后端；
 *   3. 用 390×664 的 iPhone 视口真实点击：建局、补电脑、开局、提示、理牌、出牌、托管打完一把；
 *      发牌用固定种子（只为截图稳定），电脑按真实策略出牌。
 * 不读写开发库或生产库；脚本结束时删除临时库。UI 改动后重新运行本脚本即可。
 */
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn } = require("child_process");
const { chromium } = require("playwright-core");

const ROOT = path.join(__dirname, "..", "..");
const CLIENT_DIR = path.join(ROOT, "client");
const SERVER_DIR = path.join(ROOT, "server");
const OUT_DIR = path.join(CLIENT_DIR, "public", "guide", "big-two");
const PORT = Number(process.env.GUIDE_PORT || 5181);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const VIEWPORT = { width: 390, height: 664 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function seeded(seed) {
    let value = seed;
    return (max) => { value = (value * 1103515245 + 12345) % 2147483648; return value % max; };
}

// ---------- 临时真实后端 ----------
function startBackend() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "scorehub-big-two-guide-"));
    const dbPath = path.join(tempDir, "guide.db");
    const Database = require(path.join(SERVER_DIR, "node_modules", "better-sqlite3"));
    const bcrypt = require(path.join(SERVER_DIR, "node_modules", "bcryptjs"));
    const { initializeFreshDatabase } = require(path.join(SERVER_DIR, "migrations"));
    const db = new Database(dbPath);
    db.pragma("foreign_keys = ON");
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`).run("demo", bcrypt.hashSync("guide-demo-pass", 4), "小明");
    db.close();
    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, "missing-seed.json");
    process.env.NODE_ENV = "test";
    process.env.SCOREHUB_ALLOWED_ORIGINS = BASE_URL;
    // 电脑出得快一点；结果停留用默认的 8 秒，截图里的倒计时和实际一致
    process.env.BIG_TWO_BOT_DELAY_MS = "500";
    process.env.BIG_TWO_RESULT_DELAY_MS = "8000";
    fixDeal();
    const app = require(path.join(SERVER_DIR, "app"));
    const server = app.listen(0, "127.0.0.1");
    return new Promise((resolve) => server.once("listening", () => resolve({ server, tempDir, apiBase: `http://127.0.0.1:${server.address().port}` })));
}

// 固定发牌：找一个种子，让 0 号座位（小明）拿到 ♦3 先出、手里还有顺子，理牌和提示都有东西可截
function fixDeal() {
    const engine = require(path.join(SERVER_DIR, "big-two-online"));
    const cards = require(path.join(SERVER_DIR, "big-two-cards"));
    let seed = 1;
    for (; seed < 5000; seed += 1) {
        const hand = cards.deal(seeded(seed))[0];
        if (!hand.includes(0)) continue;
        const types = new Set(cards.generatePlays(hand).map((play) => play.combo.type));
        if (types.has("straight") && types.has("pair")) break;
    }
    const original = engine.createHandState;
    let count = 0;
    engine.createHandState = (options = {}) => original({ ...options, randomInt: seeded(seed + count++ * 7919) });
}

function startVite(apiBase) {
    const child = spawn(path.join(CLIENT_DIR, "node_modules", ".bin", "vite"), ["--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
        cwd: CLIENT_DIR,
        env: { ...process.env, VITE_API_BASE: apiBase },
        stdio: ["ignore", "pipe", "pipe"],
    });
    return new Promise((resolve, reject) => {
        child.stdout.on("data", (chunk) => { if (String(chunk).includes("Local")) resolve(child); });
        child.stderr.on("data", (chunk) => process.stderr.write(chunk));
        child.on("exit", (code) => reject(new Error(`vite exited ${code}`)));
    });
}

// ---------- 截图工具 ----------
async function highlight(locator, label, place = "top") {
    await locator.first().evaluate((el, { text, place }) => {
        const r = el.getBoundingClientRect();
        const box = document.createElement("div");
        box.className = "guide-hl";
        Object.assign(box.style, {
            position: "fixed", left: `${r.left - 5}px`, top: `${r.top - 5}px`, width: `${r.width + 10}px`, height: `${r.height + 10}px`,
            border: "3px solid #ff6b4a", borderRadius: "12px", boxShadow: "0 0 0 4px rgba(255,107,74,0.18)", pointerEvents: "none", zIndex: 5000,
        });
        if (text) {
            const tag = document.createElement("div");
            tag.textContent = text;
            Object.assign(tag.style, {
                position: "absolute", right: place === "inside" ? "6px" : "-3px", [place === "bottom" ? "bottom" : "top"]: place === "inside" ? "6px" : "-23px", padding: "1px 7px", borderRadius: "7px",
                background: "#ff6b4a", color: "#fff", font: "800 12px/1.4 sans-serif", whiteSpace: "nowrap",
            });
            box.appendChild(tag);
        }
        document.body.appendChild(box);
    }, { text: label || "", place });
}

const clearHighlights = (page) => page.evaluate(() => document.querySelectorAll(".guide-hl").forEach((el) => el.remove()));

async function shot(page, name) {
    await sleep(250);
    await page.screenshot({ path: path.join(OUT_DIR, `${name}.jpg`), type: "jpeg", quality: 80 });
    console.log("saved", name);
    await clearHighlights(page);
}

(async () => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { server, tempDir, apiBase } = await startBackend();
    const vite = await startVite(apiBase);
    const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
    try {
        const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "zh-CN" });
        const login = await fetch(`${apiBase}/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "demo", password: "guide-demo-pass" }) });
        const [cookieName, cookieValue] = login.headers.get("set-cookie").split(";")[0].split("=");
        await context.addCookies([{ name: cookieName, value: cookieValue, domain: "127.0.0.1", path: "/" }]);
        // 指南截图不需要记住“指南已收起”
        await context.addInitScript(() => window.localStorage.setItem("scorehub.bigTwo.guideCollapsed", "1"));
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(String(error)));

        // 1. 建局：选「线上对局」
        await page.goto(`${BASE_URL}/games/big-two`, { timeout: 120000 });
        await page.getByRole("button", { name: "创建新局" }).first().waitFor({ timeout: 60000 }).catch(async (error) => { console.log("url", page.url(), "body", (await page.locator("body").innerText()).slice(0, 300), "errors", errors); throw error; });
        await page.getByRole("button", { name: "创建新局" }).first().click();
        await page.getByRole("button", { name: "线上对局" }).click();
        await sleep(300);
        await highlight(page.locator("[data-guide=play-mode]"), "选「线上对局」", "bottom");
        await highlight(page.getByRole("button", { name: "创建线上牌桌" }), "点这里");
        await shot(page, "online-create");
        await page.getByRole("button", { name: "创建线上牌桌" }).click();

        // 2. 大厅：邀请朋友 / 电脑补位
        await page.getByRole("button", { name: "空位全部让电脑补上" }).waitFor();
        await sleep(400);
        await page.evaluate(() => {
            // 邀请链接显示成线上真实域名（脚本跑在本机临时端口）
            document.querySelectorAll("div").forEach((el) => {
                if (el.children.length === 0 && /^https?:\/\/127\.0\.0\.1/.test(el.textContent)) el.textContent = el.textContent.replace(/^https?:\/\/[^/]+/, "https://www.flowbyte.page");
            });
        });
        const invite = page.getByRole("button", { name: /^复制$/ });
        await page.getByRole("button", { name: "空位全部让电脑补上" }).scrollIntoViewIfNeeded();
        await highlight(page.getByRole("button", { name: "空位全部让电脑补上" }), "人不够让电脑补");
        await highlight(invite, "把链接发给朋友");
        await shot(page, "online-lobby");

        await page.getByRole("button", { name: "空位全部让电脑补上" }).click();
        const start = page.getByRole("button", { name: "开始游戏" });
        await start.waitFor();
        await start.scrollIntoViewIfNeeded();
        await sleep(400);
        await highlight(start, "坐满 4 人就能开始");
        await shot(page, "online-start");
        await start.click();

        // 3. 轮到我：先点「提示」，提起的牌和按钮一起截
        const play = page.getByRole("button", { name: "出牌" });
        await play.waitFor({ timeout: 30000 });
        await sleep(800);
        await page.getByRole("button", { name: "提示" }).click();
        await sleep(400);
        await highlight(page.locator("[data-guide=hand]"), "点牌或按住横向划过", "inside");
        await highlight(page.locator("[data-guide=actions]"), "「提示」帮你挑，「出牌」打出");
        await shot(page, "online-turn");

        // 4. 理牌：点「顺子」把顺子理到最左边
        await page.locator("[data-guide=arrange]").getByRole("button", { name: "顺子" }).click();
        await sleep(400);
        await highlight(page.locator("[data-guide=arrange]"), "点一下理出一组");
        await shot(page, "online-arrange");
        await page.locator("[data-guide=arrange]").getByRole("button", { name: "复原" }).click().catch(() => {});

        // 出第一手（提示给的带 ♦3 的牌），电脑接着出
        await page.getByRole("button", { name: "提示" }).click();
        await sleep(200);
        await play.click();
        await page.getByLabel("思考中").first().waitFor({ timeout: 10000 });
        await sleep(300);
        await highlight(page.getByLabel("思考中").first());
        await highlight(page.getByLabel("记牌器，点开看花色"), "外面每种点数还剩几张", "bottom");
        await shot(page, "online-table");

        // 5. 托管：菜单里开启，按钮区变成「取消托管」
        await play.waitFor({ timeout: 30000 });
        await page.getByRole("button", { name: "牌桌菜单" }).click();
        await page.getByRole("menuitem", { name: /托管/ }).click();
        await page.getByRole("button", { name: "取消托管" }).waitFor({ timeout: 10000 });
        await sleep(300);
        await highlight(page.locator("[data-guide=actions]"), "超时也会自动托管，点这里收回");
        await shot(page, "online-auto");

        // 6. 托管打完这一把：桌上摊牌、结果条
        await page.locator("[data-guide=result]").waitFor({ timeout: 240000 });
        await sleep(300);
        await highlight(page.locator("[data-guide=result]"), "这把谁赢、你罚几分");
        await shot(page, "online-result");

        // 7. 电脑怎么出牌
        await page.getByRole("button", { name: "牌桌菜单" }).click();
        await page.getByRole("menuitem", { name: "电脑怎么出牌？" }).click();
        await page.locator(".MuiDialog-paper").first().waitFor();
        await sleep(400);
        await shot(page, "online-bot-help");

        console.log("errors", JSON.stringify(errors));
    } finally {
        await browser.close();
        vite.kill();
        server.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
})().catch((error) => { console.error(error); process.exit(1); });
