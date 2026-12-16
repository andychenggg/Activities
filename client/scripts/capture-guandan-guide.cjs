/*
 * 生成掼蛋指南用的真实页面截图（client/public/guide/guandan/*.jpg），覆盖：
 *   - 线上对局（10 张）：dashboard, create, lobby, table, turn, wild-choice, result, tribute, detail, return
 *   - 线下记分（6 张）：offline-create, offline-lobby, offline-record, offline-proposal, offline-history, offline-summary
 *
 * 用法（在仓库根目录）：
 *   NODE_PATH=<含 playwright-core 的 node_modules> node client/scripts/capture-guandan-guide.cjs
 *   可选参数：
 *     --only=online   仅重拍线上对局 10 张截图
 *     --only=offline  仅重拍线下记分 6 张截图
 *   可选环境变量：
 *     GUIDE_PORT=5183             临时 Vite 端口
 *     GUIDE_API_BASE=http://...   外部已启动的隔离测试后端地址（不设则在进程内以临时空库启动 server/app.js）
 *     GUIDE_USER / GUIDE_PASS     配合 GUIDE_API_BASE 使用的测试账号（默认 demo / guide-demo-pass）
 *
 * 不伪造接口数据或局间状态，不读写开发库或生产库；进程内模式结束时自动删除临时库。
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

const ONLY_ARG = process.argv.find(arg => arg.startsWith("--only="));
const ONLY_MODE = ONLY_ARG ? ONLY_ARG.slice("--only=".length) : "all";
const RUN_ONLINE = ONLY_MODE === "all" || ONLY_MODE === "online";
const RUN_ONLINE_ENTRY = ONLY_MODE === "online-entry";
const RUN_OFFLINE = ONLY_MODE === "all" || ONLY_MODE === "offline";
const CHROMIUM_EXECUTABLE_PATH = (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || "").trim();

const EXTERNAL_API_BASE = (process.env.GUIDE_API_BASE || "").trim().replace(/\/+$/, "");
const DEMO_USER = process.env.GUIDE_USER || "demo";
const DEMO_PASS = process.env.GUIDE_PASS || "guide-demo-pass";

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
    const rest = cards.shuffle(cards.createDeck().filter(id => !used.has(id)), seeded(20261215));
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
    if (EXTERNAL_API_BASE) {
        return Promise.resolve({
            server: null,
            tempDir: null,
            apiBase: EXTERNAL_API_BASE,
        });
    }
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "scorehub-guandan-guide-"));
    const dbPath = path.join(tempDir, "guide.db");
    const Database = resolveServerModule("better-sqlite3");
    const bcrypt = resolveServerModule("bcryptjs");
    const { initializeFreshDatabase } = require(path.join(SERVER_DIR, "migrations"));
    const db = new Database(dbPath);
    db.pragma("foreign_keys = ON");
    db.transaction(() => initializeFreshDatabase(db))();
    db.prepare(`INSERT INTO users (username, password, role, nickname) VALUES (?, ?, 'user', ?)`).run(DEMO_USER, bcrypt.hashSync(DEMO_PASS, 4), "小明");
    db.close();

    process.env.DB_PATH = dbPath;
    process.env.USERS_SEED_PATH = path.join(tempDir, "missing-seed.json");
    process.env.NODE_ENV = "test";
    process.env.SCOREHUB_ALLOWED_ORIGINS = BASE_URL;
    process.env.GUANDAN_BOT_DELAY_MS = "100";
    process.env.GUANDAN_RESULT_DELAY_MS = "8000";

    if (RUN_ONLINE) {
        const engine = require(path.join(SERVER_DIR, "guandan-online"));
        const cards = require(path.join(SERVER_DIR, "guandan-cards"));
        const originalCreate = engine.createHandState;
        const dealQueue = [
            (options) => ({ ...options, leaderSeat: 0, hands: buildDemoFirstHands(cards) }),
            (options) => ({ ...options, hands: buildNonAntiHands(cards, options.level, 3001) }),
            (options) => ({ ...options, leaderSeat: 0, hands: buildSeat0WinHands(cards, options.level) }),
            (options) => ({ ...options, hands: buildNonAntiHands(cards, options.level, 3002) }),
        ];
        engine.createHandState = (options = {}) => {
            const nextDeal = dealQueue.shift();
            if (nextDeal) return originalCreate(nextDeal(options));
            return originalCreate({ ...options, randomInt: seeded(555) });
        };
    }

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
        env: {
            ...process.env,
            VITE_API_BASE: "/api",
            DEV_API_TARGET: apiBase,
            DEV_ISOLATE_COOKIE: "1",
        },
        stdio: ["ignore", "pipe", "pipe"],
    });
    return new Promise((resolve, reject) => {
        let started = false;
        child.stdout.on("data", (chunk) => {
            if (!started && String(chunk).includes("Local")) {
                started = true;
                resolve(child);
            }
        });
        child.stderr.on("data", (chunk) => process.stderr.write(chunk));
        child.on("exit", (code) => {
            if (!started) reject(new Error(`vite exited ${code}`));
        });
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

async function apiJson(apiBase, endpoint, { method = "GET", cookie = "", headers = {}, body = null } = {}) {
    const res = await fetch(`${apiBase}${endpoint}`, {
        method,
        headers: {
            ...(body ? { "content-type": "application/json" } : {}),
            ...(cookie ? { cookie } : {}),
            origin: BASE_URL,
            ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* 忽略 */ }
    if (!res.ok) throw new Error(`${method} ${endpoint} -> ${res.status}: ${text}`);
    return json;
}

async function captureOnlineEntryShots(page) {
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
}

async function captureOnlineFlow(page) {
    await captureOnlineEntryShots(page);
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
    const cancelAuto = page.getByRole("button", { name: "取消托管", exact: true });
    if (await cancelAuto.count()) await cancelAuto.click();
    await sleep(250);
    const readyBtn = page.getByRole("button", { name: "准备", exact: true });
    if (await readyBtn.count()) await highlight(readyBtn, "提前开下一把", "top");
    await shot(page, "result");

    // 8. 真实第 2 把：进贡阶段
    if (await readyBtn.count()) await readyBtn.click();
    const tributeBtn = page.getByRole("button", { name: "进贡", exact: true });
    await tributeBtn.waitFor({ timeout: 30000 });
    await sleep(350);
    await highlight(tributeBtn, "选中高亮的最大牌点「进贡」", "left");
    await shot(page, "tribute");

    // 9. 详情页：逐把记录
    await page.goto(`${BASE_URL}/games/guandan/${gameId}`, { timeout: 60000 });
    await page.getByText("逐把记录").waitFor();
    await sleep(300);
    await highlight(page.getByRole("button", { name: "进入牌桌" }), "随时回到牌桌", "top");
    await shot(page, "detail");

    // 10. 第 2 局：还贡阶段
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
}

async function captureOfflineFlow(browser, page, { apiBase, hostCookie }) {
    // 1. offline-create：新建线下记分桌弹窗（选规则②）
    await page.goto(`${BASE_URL}/games/guandan`, { timeout: 60000 });
    const createOfflineBtn = page.getByRole("button", { name: "新建线下记分" }).first();
    await createOfflineBtn.waitFor({ timeout: 30000 });
    await createOfflineBtn.click();
    const createDlg = page.getByRole("dialog");
    await createDlg.getByRole("heading", { name: "新建线下记分桌" }).waitFor();
    await createDlg.getByLabel("记分桌名称（可选）").fill("周五客厅掼蛋局");
    await createDlg.getByText("打 A 三次不过退回打 2").click();
    await sleep(250);
    await highlight(createDlg.getByRole("button", { name: "创建记分桌" }), "选好打 A 规则即可建桌", "top");
    await shot(page, "offline-create");
    await createDlg.getByRole("button", { name: "创建记分桌" }).click();
    await page.waitForURL(/\/games\/guandan\/score\/\d+/, { timeout: 15000 });
    const roomId = Number(page.url().match(/\/score\/(\d+)/)[1]);

    // 真实入座：2 号位游客小红、3 号位游客老王、4 号位线下席位小美
    const roomSnap = await apiJson(apiBase, `/guandan-score/rooms/${roomId}`, { cookie: hostCookie });
    const inviteCode = roomSnap.room.inviteCode;
    const g1 = await apiJson(apiBase, `/guandan-score/invite/${inviteCode}/join`, {
        method: "POST",
        body: { seatIndex: 1, displayName: "小红" },
    });
    const g2 = await apiJson(apiBase, `/guandan-score/invite/${inviteCode}/join`, {
        method: "POST",
        body: { seatIndex: 2, displayName: "老王" },
    });
    await apiJson(apiBase, `/guandan-score/rooms/${roomId}/seats/offline`, {
        method: "POST",
        cookie: hostCookie,
        body: { seatIndex: 3, displayName: "小美" },
    });

    // 2. offline-lobby：大厅分队座位 + 线下席位 + 本地二维码
    await page.getByRole("button", { name: "刷新" }).click();
    await page.getByText("小美").first().waitFor({ timeout: 10000 });
    const qrImg = page.locator('img[alt="掼蛋记分桌邀请二维码"]').first();
    await qrImg.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForFunction(
        () => {
            const img = document.querySelector('img[alt="掼蛋记分桌邀请二维码"]');
            return Boolean(img && img.complete && img.naturalWidth > 0);
        },
        { timeout: 10000 },
    );
    await sleep(250);
    const startBtn = page.getByRole("button", { name: /开始第 1 局/ });
    await startBtn.scrollIntoViewIfNeeded();
    await sleep(250);
    await highlight(
        page.getByText("线下席位 · 房主代确认").first().locator("xpath=ancestor::*[contains(@class,'MuiPaper-root')][1]"),
        "没带手机可添线下席位",
        "top",
    );
    await highlight(startBtn, "满 4 人开局", "top");
    await shot(page, "offline-lobby");
    await startBtn.click();
    await page.getByText("本把打 2（首把开打）").waitFor({ timeout: 10000 });

    // 3. offline-record：快捷录一把（只点头游+二游同队双下）+ 提交前实时预览
    await page.getByRole("button", { name: "录一把" }).click();
    await page.getByRole("button", { name: /甲·1号位/ }).click();
    await page.getByRole("button", { name: /甲·3号位/ }).click();
    await page.getByText("提交前结果预览").waitFor();
    await sleep(250);
    await highlight(page.getByRole("button", { name: "提交本把（待全桌确认）" }), "双下点两人即可提交", "top");
    await shot(page, "offline-record");
    await page.getByRole("button", { name: "取消" }).click();

    // 4. offline-proposal：游客老王发起第 1 把提案，房主端置顶显示待全桌确认（含房主代确认入口）
    const p1 = await apiJson(apiBase, `/guandan-score/rooms/${roomId}/proposals`, {
        method: "POST",
        headers: { "X-Guandan-Score-Guest-Token": g2.guestToken },
        body: { type: "record_hand", rankings: [0, 2, 1, 3] },
    });
    await page.getByRole("button", { name: "刷新" }).click();
    const proposalCard = page.locator('[data-testid="pending-proposal-card"]');
    await proposalCard.waitFor({ timeout: 10000 });
    await proposalCard.scrollIntoViewIfNeeded();
    await sleep(250);
    await highlight(proposalCard, "全桌确认才入账，线下席由房主代确认", "top");
    await shot(page, "offline-proposal");

    // 辅助函数：全桌确认某提案
    const confirmAll = async (proposalId, version) => {
        await apiJson(apiBase, `/guandan-score/rooms/${roomId}/proposals/${proposalId}/confirm`, {
            method: "POST",
            cookie: hostCookie,
            body: { version },
        });
        await apiJson(apiBase, `/guandan-score/rooms/${roomId}/proposals/${proposalId}/confirm`, {
            method: "POST",
            headers: { "X-Guandan-Score-Guest-Token": g1.guestToken },
            body: { version },
        });
        await apiJson(apiBase, `/guandan-score/rooms/${roomId}/proposals/${proposalId}/confirm`, {
            method: "POST",
            headers: { "X-Guandan-Score-Guest-Token": g2.guestToken },
            body: { version },
        });
    };

    const playHand = async (rankings) => {
        const res = await apiJson(apiBase, `/guandan-score/rooms/${roomId}/proposals`, {
            method: "POST",
            cookie: hostCookie,
            body: { type: "record_hand", rankings },
        });
        const prop = res.proposal;
        await confirmAll(prop.id, prop.version);
    };

    // 第 1 把确认生效（2 → 5）
    await confirmAll(p1.proposal.id, p1.proposal.version);
    // 第 2 把（+2：5 → 7）
    await playHand([0, 1, 2, 3]);

    // 5. offline-history：本局记录 + 展开审计详情（展示房主代确认与修改/作废入口）
    await page.getByRole("button", { name: "刷新" }).click();
    await page.getByText("第 2 把").first().waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: /审计详情/ }).first().click();
    await sleep(300);
    const editBtn = page.getByRole("button", { name: "修改" }).first();
    await editBtn.scrollIntoViewIfNeeded();
    await sleep(250);
    await highlight(editBtn.locator("xpath=.."), "录错可随时修改或作废重放", "bottom");
    await shot(page, "offline-history");

    // 继续推进第 1 局过 A 获胜：7→10→13(K)→14(A)→过 A
    await playHand([0, 2, 1, 3]); // 7->10
    await playHand([0, 2, 1, 3]); // 10->13
    await playHand([0, 2, 1, 3]); // 13->14(A)
    await playHand([0, 2, 1, 3]); // 甲队（小明/老王）过 A 赢第 1 局！

    // 换搭档再来第 2 局：小红(1) 与 老王(2) 互换，第 2 局甲队为 小明/小红
    await apiJson(apiBase, `/guandan-score/rooms/${roomId}/seats/swap`, {
        method: "POST",
        cookie: hostCookie,
        body: { fromSeat: 1, toSeat: 2 },
    });
    await apiJson(apiBase, `/guandan-score/rooms/${roomId}/rounds/start`, {
        method: "POST",
        cookie: hostCookie,
    });
    await playHand([0, 2, 1, 3]); // 2->5
    await playHand([0, 2, 1, 3]); // 5->8
    await playHand([0, 2, 1, 3]); // 8->11
    await playHand([0, 2, 1, 3]); // 11->14(A)
    await playHand([0, 2, 1, 3]); // 甲队（小明/小红）过 A 赢第 2 局！

    // 房主结束整场，公开邀请链接变为只读战绩页
    await apiJson(apiBase, `/guandan-score/rooms/${roomId}/finish`, {
        method: "POST",
        cookie: hostCookie,
    });

    // 6. offline-summary：未登录访客打开公开只读战绩页，展示个人胜局排行与各局战绩
    const publicCtx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "zh-CN" });
    try {
        const pubPage = await publicCtx.newPage();
        await pubPage.goto(`${BASE_URL}/?guandan-score=${inviteCode}`, { timeout: 60000 });
        await pubPage.getByText("整场已结束 · 只读战绩页").waitFor({ timeout: 15000 });
        await pubPage.getByText("个人胜局排行").waitFor();
        await sleep(300);
        await highlight(pubPage.getByText("个人胜局排行").locator("xpath=ancestor::*[contains(@class,'MuiPaper-root')][1]"), "换搭档仍按人准确累计胜局", "top");
        await shot(pubPage, "offline-summary");
    } finally {
        await publicCtx.close();
    }
}

(async () => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { server, tempDir, apiBase } = await startBackend();
    const vite = await startVite(apiBase);
    const browser = await chromium.launch({
        ...(CHROMIUM_EXECUTABLE_PATH ? { executablePath: CHROMIUM_EXECUTABLE_PATH } : {}),
        args: ["--disable-dev-shm-usage"],
    });
    try {
        const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "zh-CN" });
        const login = await fetch(`${apiBase}/login`, {
            method: "POST",
            headers: { "content-type": "application/json", origin: BASE_URL },
            body: JSON.stringify({ username: DEMO_USER, password: DEMO_PASS }),
        });
        if (!login.ok) throw new Error(`Login failed: ${login.status} ${await login.text()}`);
        const rawCookie = login.headers.get("set-cookie").split(";")[0];
        const [cookieName, cookieValue] = rawCookie.split("=");
        await context.addCookies([{ name: cookieName, value: cookieValue, domain: "127.0.0.1", path: "/" }]);
        await context.addInitScript(() => window.localStorage.setItem("scorehub.guandan.guideCollapsed", "1"));
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

        if (RUN_ONLINE) {
            await captureOnlineFlow(page);
        } else if (RUN_ONLINE_ENTRY) {
            await captureOnlineEntryShots(page);
        }
        if (RUN_OFFLINE) {
            await captureOfflineFlow(browser, page, { apiBase, hostCookie: rawCookie });
        }

        console.log("errors", JSON.stringify(errors));
        if (errors.length > 0) process.exitCode = 1;
    } finally {
        await browser.close();
        vite.kill("SIGTERM");
        if (server) server.close();
        if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
    }
})();
