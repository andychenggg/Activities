/*
 * 生成掼蛋线上对局指南用的真实页面截图（client/public/guide/guandan/*.jpg）。
 *
 * 用法（在仓库根目录）：
 *   NODE_PATH=<含 playwright-core 的 node_modules> node client/scripts/capture-guandan-guide.cjs
 *
 * 做法与斗地主/锄大D指南相同，不伪造接口数据或局间状态：
 *   1. 在系统临时目录新建 SQLite 库，进程内启动真实后端（server/app.js）；
 *   2. 启动本仓库的 Vite（端口 GUIDE_PORT，默认 5183），API 指向该临时后端；
 *   3. 只固定发牌（hands，首把可选 leaderSeat），level 与 prevFinishOrder 一律由真实对局产生，
 *      结果停留时间保持默认的 8 秒（GUANDAN_RESULT_DELAY_MS=8000）；
 *   4. 用 390×664 的 iPhone 视口真实点击并截图：功能中心、新建、大厅、牌桌、提示出牌、
 *      逢人配选择牌型、每把结果与升级、真实进贡、真实还贡、逐把记录详情页。
 * 不读写开发库或生产库；脚本结束时删除临时库。
 */
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn } = require("child_process");
const { chromium } = require("playwright-core");

const ROOT = path.join(__dirname, "..", "..");
const CLIENT_DIR = path.join(ROOT, "client");
const SERVER_DIR = path.join(ROOT, "server");
const OUT_DIR = path.join(CLIENT_DIR, "public", "guide", "guandan");
const PORT = Number(process.env.GUIDE_PORT || 5183);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const VIEWPORT = { width: 390, height: 664 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function resolveServerModule(name) {
    const local = path.join(SERVER_DIR, "node_modules", name);
    if (fs.existsSync(local)) return require(local);
    return require(name);
}

function seeded(seed) {
    let value = seed;
    return (max) => { value = (value * 1103515245 + 12345) % 2147483648; return value % max; };
}

// 第 1 局第 1 把：座位 0（小明）首出，手牌含 ♥2（打 2 逢人配）与 ♦3-6（可演示“选择牌型”），
// 且该固定种子下乙队真实双下，确保第 2 把小明天然成为进贡方（不伪造 prevFinishOrder 或 level）。
function buildDemoFirstHands(cards) {
    const c = (rank, suit, deck = 0) => cards.cardId(rank, suit, deck);
    const fixedSeat0 = [
        c(2, 2, 0), // ♥2 逢人配
        c(3, 0, 0), c(4, 0, 0), c(5, 0, 0), c(6, 0, 0), // ♦3-6
    ];
    const used = new Set(fixedSeat0);
    const rest = cards.shuffle(cards.createDeck().filter(id => !used.has(id)), seeded(20261212));
    return [
        cards.sortCards([...fixedSeat0, ...rest.slice(0, 22)], 2),
        cards.sortCards(rest.slice(22, 49), 2),
        cards.sortCards(rest.slice(49, 76), 2),
        cards.sortCards(rest.slice(76, 103), 2),
    ];
}

// 第 2 局第 1 把：把最大牌（王、级牌 2、A、K、Q）集中发给甲队（座位 0/2），
// 让小明真实打出头游，从而第 2 局第 2 把小明天然成为收贡/还贡方。
function buildSeat0WinHands(cards, level = 2) {
    const sortedDeck = cards.sortCards(cards.createDeck(), level);
    const seat0 = [];
    const seat2 = [];
    const seat1 = [];
    const seat3 = [];
    // 前 54 张大牌交替发给 0 和 2（0 拿最强的奇数张），后 54 张小牌交替发给 1 和 3
    for (let i = 0; i < 54; i += 1) {
        if (i % 2 === 0) seat0.push(sortedDeck[i]);
        else seat2.push(sortedDeck[i]);
    }
    for (let i = 54; i < 108; i += 1) {
        if (i % 2 === 0) seat1.push(sortedDeck[i]);
        else seat3.push(sortedDeck[i]);
    }
    return [seat0, seat1, seat2, seat3].map(h => cards.sortCards(h, level));
}

// 进贡/还贡局发牌：只固定牌堆分布（把两张大王分给不同队伍，避免随机抗贡），不改动真实 level 与 prevFinishOrder。
function buildNonAntiHands(cards, level, seed) {
    const all = cards.shuffle(cards.createDeck(), seeded(seed));
    const bigJokers = all.filter(id => cards.cardRank(id) === 17);
    const rest = all.filter(id => cards.cardRank(id) !== 17);
    return [
        cards.sortCards([bigJokers[0], ...rest.slice(0, 26)], level),
        cards.sortCards([bigJokers[1], ...rest.slice(26, 52)], level),
        cards.sortCards(rest.slice(52, 79), level),
        cards.sortCards(rest.slice(79, 106), level),
    ];
}

function startBackend() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "scorehub-guandan-guide-"));
    const dbPath = path.join(tempDir, "guide.db");
    const Database = resolveServerModule("better-sqlite3");
    const bcrypt = resolveServerModule("bcryptjs");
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
    process.env.GUANDAN_BOT_DELAY_MS = "100";
    // 保持真实默认 8 秒，让截图里的倒计时与线上一致
    process.env.GUANDAN_RESULT_DELAY_MS = "8000";

    const engine = require(path.join(SERVER_DIR, "guandan-online"));
    const cards = require(path.join(SERVER_DIR, "guandan-cards"));
    const originalCreate = engine.createHandState;
    const dealQueue = [
        // 第 1 局第 1 把：固定发牌，小明首出
        (options) => ({ ...options, leaderSeat: 0, hands: buildDemoFirstHands(cards) }),
        // 第 1 局第 2 把：真实承接上一把 level/prevFinishOrder，只固定不抗贡的手牌
        (options) => ({ ...options, hands: buildNonAntiHands(cards, options.level, 3001) }),
        // 第 2 局第 1 把：固定发牌让小明真实拿头游
        (options) => ({ ...options, leaderSeat: 0, hands: buildSeat0WinHands(cards, options.level) }),
        // 第 2 局第 2 把：真实承接上一把 level/prevFinishOrder，只固定不抗贡的手牌
        (options) => ({ ...options, hands: buildNonAntiHands(cards, options.level, 3002) }),
    ];
    engine.createHandState = (options = {}) => {
        const nextDeal = dealQueue.shift();
        if (nextDeal) return originalCreate(nextDeal(options));
        return originalCreate({ ...options, randomInt: seeded(555) });
    };

    const app = require(path.join(SERVER_DIR, "app"));
    const server = app.listen(0, "127.0.0.1");
    return new Promise((resolve) => server.once("listening", () => resolve({
        server,
        tempDir,
        apiBase: `http://127.0.0.1:${server.address().port}`,
    })));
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

async function highlight(locator, label, place = "top") {
    await locator.first().evaluate((el, { text, place }) => {
        const r = el.getBoundingClientRect();
        const box = document.createElement("div");
        box.className = "guide-hl";
        Object.assign(box.style, {
            position: "fixed", left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px`,
            border: "3px solid #f59e0b", borderRadius: "10px", boxShadow: "0 0 0 4px rgba(245,158,11,0.22)", pointerEvents: "none", zIndex: 5000,
        });
        if (text) {
            const tag = document.createElement("div");
            tag.textContent = text;
            Object.assign(tag.style, {
                position: "absolute",
                ...(place === "left" ? { left: "-2px" } : { right: place === "inside" ? "6px" : "-2px" }),
                [place === "bottom" ? "bottom" : "top"]: place === "inside" ? "6px" : "-23px",
                padding: "1px 7px",
                borderRadius: "7px",
                background: "#b45309",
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

async function shot(page, name) {
    await sleep(250);
    await page.screenshot({ path: path.join(OUT_DIR, `${name}.jpg`), type: "jpeg", quality: 82 });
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
        await context.addInitScript(() => window.localStorage.setItem("scorehub.guandan.guideCollapsed", "1"));
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

        // 1. 功能中心：掼蛋卡片
        await page.goto(`${BASE_URL}/`, { timeout: 120000 });
        const guandanCard = page.getByText("掼蛋", { exact: true }).first();
        await guandanCard.waitFor({ timeout: 60000 });
        await guandanCard.scrollIntoViewIfNeeded();
        await highlight(guandanCard.locator("xpath=ancestor::*[contains(@class,'MuiPaper-root')][1]"), "点这里进入掼蛋", "top");
        await shot(page, "dashboard");

        // 2. 掼蛋首页 + 新建线上牌局对话框
        await page.goto(`${BASE_URL}/games/guandan`, { timeout: 60000 });
        const createBtn = page.getByRole("button", { name: "新建线上牌局" }).first();
        await createBtn.waitFor();
        await createBtn.click();
        await page.getByRole("button", { name: "高级设置" }).click();
        await sleep(300);
        await highlight(page.getByRole("button", { name: "创建并进入牌桌" }), "直接创建");
        await shot(page, "create");
        await page.getByRole("button", { name: "创建并进入牌桌" }).click();

        // 3. 大厅：加电脑、复制邀请链接、开局
        const addBot = page.getByRole("button", { name: "加电脑" });
        await addBot.first().waitFor({ timeout: 30000 });
        for (let i = 0; i < 3; i += 1) {
            await addBot.first().click();
            await sleep(400);
        }
        const startBtn = page.getByRole("button", { name: "开局" });
        await startBtn.waitFor();
        await startBtn.scrollIntoViewIfNeeded();
        await highlight(page.getByRole("button", { name: "复制邀请链接" }), "发给朋友", "left");
        await highlight(startBtn, "坐满 4 人开局", "top");
        await shot(page, "lobby");
        await startBtn.click();
        const gameId = page.url().match(/\/online\/(\d+)/)[1];

        // 4. 牌桌全貌（级数顶栏、队友、记牌器）
        const playBtn = page.getByRole("button", { name: "出牌", exact: true });
        await playBtn.waitFor({ timeout: 30000 });
        await sleep(350);
        await highlight(page.locator("[data-guide=counter]"), "两副牌记牌器（点开看花色）", "bottom");
        await shot(page, "table");

        // 5. 点「提示」后出牌
        await page.getByRole("button", { name: "提示", exact: true }).click();
        await sleep(300);
        await highlight(page.locator("[data-guide=actions]"), "点「提示」选牌，再点「出牌」", "top");
        await shot(page, "turn");

        await page.reload();
        await playBtn.waitFor({ timeout: 30000 });
        await sleep(350);

        // 6. 逢人配“选择牌型”：点选 ♥2(2) ♦3(4) ♦4(8) ♦5(12) ♦6(16) 再点「出牌」
        for (const id of [2, 4, 8, 12, 16]) {
            await page.locator(`[data-card-id="${id}"]`).click({ position: { x: 8, y: 14 } });
            await sleep(100);
        }
        await playBtn.click();
        await page.getByText("选择牌型").waitFor({ timeout: 10000 });
        await sleep(250);
        await highlight(page.locator(".MuiDialog-paper").first(), "逢人配多种解释可自选", "inside");
        await shot(page, "wild-choice");
        await page.locator(".MuiDialog-paper .MuiListItemButton-root").last().click();
        await sleep(350);

        // 7. 托管打完第 1 把（乙队双下升 3 级 → 乙 5 级），在 8 秒倒计时内截 result.jpg
        await page.getByRole("button", { name: "托管", exact: true }).click();
        await page.getByText(/第 1 把结束/).waitFor({ timeout: 120000 });
        // 取消托管，这样第 2 把进贡阶段不会自动代交，能清晰停留在“我”进贡的界面
        const cancelAuto = page.getByRole("button", { name: "取消托管", exact: true });
        if (await cancelAuto.count()) await cancelAuto.click();
        await sleep(250);
        const readyBtn = page.getByRole("button", { name: "准备", exact: true });
        if (await readyBtn.count()) await highlight(readyBtn, "提前开下一把", "top");
        await shot(page, "result");

        // 8. 真实第 2 把：进贡阶段（上一把乙队双下打 5 级，我是输方进贡人）
        if (await readyBtn.count()) await readyBtn.click();
        const tributeBtn = page.getByRole("button", { name: "进贡", exact: true });
        await tributeBtn.waitFor({ timeout: 30000 });
        await sleep(350);
        await highlight(tributeBtn, "选中高亮的最大牌点「进贡」", "left");
        await shot(page, "tribute");

        // 9. 详情页：逐把记录（第 1 局已完成第 1 把）
        await page.goto(`${BASE_URL}/games/guandan/${gameId}`, { timeout: 60000 });
        await page.getByText("逐把记录").waitFor();
        await sleep(300);
        await highlight(page.getByRole("button", { name: "进入牌桌" }), "随时回到牌桌", "top");
        await shot(page, "detail");

        // 10. 第 2 局：真实打完第 1 把（甲队拿头游），第 2 把电脑进贡后我自然进入还贡阶段
        await page.goto(`${BASE_URL}/games/guandan`, { timeout: 60000 });
        await page.getByRole("button", { name: "新建线上牌局" }).first().click();
        await page.getByRole("button", { name: "创建并进入牌桌" }).click();
        await addBot.first().waitFor({ timeout: 30000 });
        for (let i = 0; i < 3; i += 1) {
            await addBot.first().click();
            await sleep(350);
        }
        await page.getByRole("button", { name: "开局" }).click();
        await playBtn.waitFor({ timeout: 30000 });
        await page.getByRole("button", { name: "托管", exact: true }).click();
        await page.getByText(/第 1 把结束/).waitFor({ timeout: 120000 });
        if (await cancelAuto.count()) await cancelAuto.click();
        await sleep(250);
        if (await readyBtn.count()) await readyBtn.click();
        const returnBtn = page.getByRole("button", { name: "还贡", exact: true });
        await returnBtn.waitFor({ timeout: 30000 });
        await sleep(350);
        await highlight(returnBtn, "选中高亮的 2-10 牌点「还贡」", "left");
        await shot(page, "return");

        console.log("errors", JSON.stringify(errors));
        if (errors.length > 0) process.exitCode = 1;
    } finally {
        await browser.close();
        vite.kill("SIGTERM");
        server.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
})();
