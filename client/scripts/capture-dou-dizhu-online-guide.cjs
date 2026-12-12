/*
 * 生成斗地主线上对局指南用的真实页面截图（client/public/guide/dou-dizhu/online-*.jpg）。
 * 线下记分部分的截图由 capture-dou-dizhu-guide.cjs 生成，两份脚本互不影响。
 *
 * 用法（在仓库根目录）：
 *   NODE_PATH=<含 playwright-core 的 node_modules> node client/scripts/capture-dou-dizhu-online-guide.cjs
 * 前提：client/ 与 server/ 已 npm ci（server 的 better-sqlite3 需与宿主机 Node ABI 匹配）。
 *
 * 做法与锄大D、德扑指南相同，不伪造接口数据：
 *   1. 在系统临时目录新建 SQLite 库，进程内启动真实后端（server/app.js）；
 *   2. 启动本仓库的 Vite（端口 GUIDE_PORT，默认 5182），API 指向该临时后端；
 *   3. 用 390×664 的 iPhone 视口真实点击：建局、补电脑、开局、叫分、提示出牌、投降按钮、托管打完一把；
 *      发牌用固定种子并让“我”先叫（只为截图稳定），电脑按真实策略出牌。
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
const OUT_DIR = path.join(CLIENT_DIR, "public", "guide", "dou-dizhu");
const PORT = Number(process.env.GUIDE_PORT || 5182);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const VIEWPORT = { width: 390, height: 664 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function seeded(seed) {
    let value = seed;
    return (max) => { value = (value * 1103515245 + 12345) % 2147483648; return value % max; };
}

// ---------- 临时真实后端 ----------
function startBackend() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "scorehub-dou-dizhu-guide-"));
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
    process.env.DOU_DIZHU_BOT_DELAY_MS = "500";
    process.env.DOU_DIZHU_RESULT_DELAY_MS = "8000";
    fixDeal();
    const app = require(path.join(SERVER_DIR, "app"));
    const server = app.listen(0, "127.0.0.1");
    return new Promise((resolve) => server.once("listening", () => resolve({ server, tempDir, apiBase: `http://127.0.0.1:${server.address().port}` })));
}

// 固定发牌：找一个种子，让 0 号座位（小明）牌好、值得叫 3 分当地主，并且第一把由小明先叫
function fixDeal() {
    const engine = require(path.join(SERVER_DIR, "dou-dizhu-online"));
    const cards = require(path.join(SERVER_DIR, "dou-dizhu-cards"));
    let seed = 1;
    for (; seed < 5000; seed += 1) {
        const dealt = cards.deal("classic", seeded(seed));
        const hand = dealt.hands[0].concat(dealt.bottom);
        const big = hand.filter((card) => card >= 48).length; // 2 和王
        const pairs = cards.generatePlays(hand, null, null).filter((play) => play.combo.type === "pair").length;
        if (big >= 4 && pairs >= 4) break;
    }
    const original = engine.createHandState;
    let count = 0;
    engine.createHandState = (options = {}) => {
        const first = count === 0;
        const state = original({ ...options, firstBidder: first ? 0 : options.firstBidder, randomInt: seeded(seed + count * 7919) });
        count += 1;
        return state;
    };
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
                // left：标签靠框的左边（框贴着屏幕左边时用，免得标签被裁掉）
                position: "absolute", ...(place === "left" ? { left: "-3px" } : { right: place === "inside" ? "6px" : "-3px" }), [place === "bottom" ? "bottom" : "top"]: place === "inside" ? "6px" : "-23px", padding: "1px 7px", borderRadius: "7px",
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
        // 截图时指南保持收起，不挡“创建新局”
        await context.addInitScript(() => window.localStorage.setItem("scorehub.douDizhu.guideCollapsed", "1"));
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(String(error)));

        // 1. 建局：选「线上对局」
        await page.goto(`${BASE_URL}/games/dou-dizhu`, { timeout: 120000 });
        await page.getByRole("button", { name: "创建新局" }).first().waitFor({ timeout: 60000 });
        await page.getByRole("button", { name: "创建新局" }).first().click();
        await page.getByRole("button", { name: "线上对局" }).click();
        await sleep(300);
        await highlight(page.locator("[data-guide=play-mode]"), "选「线上对局」", "bottom");
        await highlight(page.getByRole("button", { name: "创建线上牌桌" }), "点这里");
        await shot(page, "online-create");
        await page.getByRole("button", { name: "创建线上牌桌" }).click();

        // 2. 大厅：邀请朋友 / 电脑补位
        const addBot = page.getByRole("button", { name: "加电脑" });
        await addBot.first().waitFor();
        await sleep(400);
        await page.evaluate(() => {
            // 邀请链接显示成线上真实域名（脚本跑在本机临时端口）
            document.querySelectorAll("div").forEach((el) => {
                if (el.children.length === 0 && /^https?:\/\/127\.0\.0\.1/.test(el.textContent)) el.textContent = el.textContent.replace(/^https?:\/\/[^/]+/, "https://www.flowbyte.page");
            });
        });
        await highlight(addBot.first(), "人不够让电脑补");
        await page.getByRole("button", { name: /^复制$/ }).scrollIntoViewIfNeeded();
        await highlight(page.getByRole("button", { name: /^复制$/ }), "把链接发给朋友");
        await shot(page, "online-lobby");

        for (let index = 0; index < 2; index += 1) {
            await addBot.first().click();
            await sleep(700);
        }
        const start = page.getByRole("button", { name: "开始游戏" });
        await start.waitFor();
        await start.scrollIntoViewIfNeeded();
        await sleep(400);
        await highlight(start, "坐满 3 人就能开始");
        await shot(page, "online-start");
        await start.click();

        // 3. 叫分：小明先叫
        const bid3 = page.getByRole("button", { name: /^3\s*分$/ });
        await bid3.waitFor({ timeout: 30000 });
        await sleep(600);
        await highlight(page.locator("[data-guide=actions]"), "叫 1-3 分，叫得最高的当地主");
        await shot(page, "online-bid");
        await bid3.click();

        // 4. 当上地主、轮到我：底牌插进手牌（带小圆圈），点「提示」
        const play = page.getByRole("button", { name: "出牌" });
        await play.waitFor({ timeout: 30000 });
        await sleep(1800);
        await page.getByRole("button", { name: "提示" }).click();
        await sleep(400);
        await highlight(page.locator("[data-guide=bottom]"), "三张底牌归地主", "bottom");
        await highlight(page.locator("[data-guide=hand]"), "带小圆圈的是底牌", "inside");
        await highlight(page.locator("[data-guide=actions]"), "「提示」帮你挑，「出牌」打出");
        await shot(page, "online-turn");

        // 出第一手，电脑接着出
        await play.click();
        await page.getByLabel("思考中").first().waitFor({ timeout: 10000 });
        await sleep(300);
        await highlight(page.locator("[data-guide=counter]"), "外面每种点数还剩几张", "bottom");
        await shot(page, "online-table");

        // 5. 再出一手（按提示出，压不过就不出），地主出过两手后出现「投降」
        const surrender = page.locator("[data-guide=surrender]");
        for (let step = 0; step < 60 && !(await surrender.count()); step += 1) {
            if (await play.count()) {
                await page.getByRole("button", { name: "提示" }).click();
                await sleep(300);
                const alert = page.getByRole("alert");
                if ((await alert.count()) && /没有能大过/.test(await alert.first().innerText())) await page.getByRole("button", { name: "不出" }).click();
                else await play.click();
                await sleep(900);
            } else {
                await sleep(400);
            }
        }
        await surrender.waitFor({ timeout: 5000 });
        await sleep(600);
        await highlight(surrender, "地主出过两手后可以投降", "left");
        await shot(page, "online-surrender");

        // 6. 托管：菜单里开启，按钮区变成「取消托管」
        await page.getByRole("button", { name: "牌桌菜单" }).click();
        await page.getByRole("menuitem", { name: /托管/ }).click();
        await page.getByRole("button", { name: "取消托管" }).waitFor({ timeout: 10000 });
        await sleep(300);
        await highlight(page.locator("[data-guide=actions]"), "超时也会自动托管，点这里收回");
        await shot(page, "online-auto");

        // 7. 托管打完这一把：桌上摊牌、结果条
        await page.getByText(/地主赢了|农民赢了/).first().waitFor({ timeout: 240000 });
        await sleep(500);
        await highlight(page.locator("[data-guide=actions]"), "这把谁赢、你得失几分");
        await shot(page, "online-result");

        // 8. 电脑怎么出牌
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
