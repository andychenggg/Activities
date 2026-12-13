/*
 * 生成德州扑克图文指南用的真实页面截图（client/public/guide/texas-holdem/*.jpg）。
 *
 * 用法（在仓库根目录）：
 *   NODE_PATH=<含 playwright-core 的 node_modules> node client/scripts/capture-texas-holdem-guide.cjs
 * 前提：client/ 与 server/ 已 npm ci（server 的 better-sqlite3 需与宿主机 Node ABI 匹配）。
 *
 * 与其他指南不同，德扑牌桌状态复杂，这里不伪造接口数据，而是：
 *   1. 在系统临时目录新建一个 SQLite 库，进程内启动真实后端（server/app.js）；
 *   2. 启动本仓库的 Vite（端口 GUIDE_PORT，默认 5180），API 指向该临时后端；
 *   3. 用真实命令接口跑一局 4 人牌局（入座、下注、全下边池、Take、平分、借贷、结束），
 *      在每个状态用 Playwright（390px iPhone 视口）打开真实页面截图并加橙色高亮框；
 *   4. 再开一张线上对局桌（创建者 + 游客 + 两台电脑），固定牌堆、真实电脑行动，截线上指南图（online-*.jpg）。
 * 不读写开发库或生产库；脚本结束时删除临时库。
 * UI 改动后重新运行本脚本即可让指南截图与页面保持一致。
 */
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn } = require("child_process");
const { chromium } = require("playwright-core");

const ROOT = path.join(__dirname, "..", "..");
const CLIENT_DIR = path.join(ROOT, "client");
const SERVER_DIR = path.join(ROOT, "server");
const OUT_DIR = path.join(CLIENT_DIR, "public", "guide", "texas-holdem");
const PORT = Number(process.env.GUIDE_PORT || 5180);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const VIEWPORT = { width: 390, height: 2400 };
const PHONE = { width: 390, height: 844 };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- 临时真实后端 ----------
function startBackend() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "scorehub-texas-guide-"));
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
    // 截图用的 Vite 端口不在默认开发白名单里，只为这个临时后端放行
    process.env.SCOREHUB_ALLOWED_ORIGINS = BASE_URL;
    const app = require(path.join(SERVER_DIR, "app"));
    const server = app.listen(0, "127.0.0.1");
    return new Promise((resolve) => server.once("listening", () => resolve({ server, tempDir, apiBase: `http://127.0.0.1:${server.address().port}` })));
}

function startVite(apiBase) {
    const child = spawn(path.join(CLIENT_DIR, "node_modules", ".bin", "vite"), ["--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
        cwd: CLIENT_DIR,
        env: { ...process.env, VITE_API_BASE: apiBase },
        stdio: ["ignore", "pipe", "pipe"],
    });
    return new Promise((resolve, reject) => {
        const onData = (chunk) => { if (String(chunk).includes("Local")) resolve(child); };
        child.stdout.on("data", onData);
        child.stderr.on("data", (chunk) => process.stderr.write(chunk));
        child.on("exit", (code) => reject(new Error(`vite exited ${code}`)));
    });
}

// ---------- 牌局驱动（全部走真实接口）----------
function createDriver(apiBase) {
    let hostCookie = "";
    let gameId = null;
    let invite = "";
    const guests = {}; // name -> participantToken

    const call = async (route, { method = "GET", body, cookie } = {}) => {
        const response = await fetch(`${apiBase}${route}`, {
            method,
            headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(`${method} ${route} → ${response.status} ${data.error || ""}`);
        return { response, data };
    };

    const snapshot = async () => (await call(`/texas-holdem/games/${gameId}`, { cookie: hostCookie })).data;

    const command = async (name, commandName, payload = {}) => {
        const revision = (await snapshot()).game.revision;
        if (name === "小明") {
            return (await call(`/texas-holdem/games/${gameId}/commands`, { method: "POST", cookie: hostCookie, body: { command: commandName, expectedRevision: revision, ...payload } })).data.snapshot;
        }
        return (await call(`/public/texas-holdem/${invite}/commands`, { method: "POST", body: { command: commandName, participantToken: guests[name], expectedRevision: revision, ...payload } })).data.snapshot;
    };

    const seatOf = async (name) => (await snapshot()).seats.find((seat) => seat.name === name);
    const entryNames = async () => {
        const snap = await snapshot();
        return (snap.current_hand?.current_entries || []).map((entry) => entry.name);
    };

    return {
        get gameId() { return gameId; },
        get invite() { return invite; },
        guests,
        snapshot,
        command,
        seatOf,
        async login() {
            const { response } = await call("/login", { method: "POST", body: { username: "demo", password: "guide-demo-pass" } });
            hostCookie = response.headers.get("set-cookie").split(";")[0];
            return hostCookie;
        },
        async createOnlineGame() {
            const { data } = await call("/texas-holdem/games", { method: "POST", cookie: hostCookie, body: { name: "周末线上局", seatCount: 4, initialStack: 1000, smallBlind: 10, bigBlind: 20, playMode: "online" } });
            gameId = data.id;
            invite = data.inviteToken;
        },
        async createGame() {
            const { data } = await call("/texas-holdem/games", { method: "POST", cookie: hostCookie, body: { name: "周五德州局", seatCount: 6, initialStack: 1000, smallBlind: 10, bigBlind: 20 } });
            gameId = data.id;
            invite = data.inviteToken;
        },
        async join(name) {
            const { data } = await call(`/public/texas-holdem/${invite}/join`, { method: "POST", body: { name } });
            guests[name] = data.participantToken;
        },
        // 只提交，不确认：amounts = { 名字: 本街总入池 | [本街总入池, 是否弃牌] }
        async submit(amounts) {
            for (const [name, value] of Object.entries(amounts)) {
                const [total, folded] = Array.isArray(value) ? value : [value, false];
                await command(name, "submit_street", { totalContribution: total, folded });
            }
        },
        async confirmAll(except = []) {
            for (const name of await entryNames()) {
                if (except.includes(name)) continue;
                const snap = await snapshot();
                const entry = snap.current_hand?.current_entries?.find((item) => item.name === name);
                if (process.env.GUIDE_DEBUG) console.log("confirm", name, snap.current_hand?.status, snap.current_hand?.current_street, JSON.stringify(snap.current_hand?.current_entries?.map((item) => [item.name, item.submitted, item.confirmed, item.folded])));
                if (!entry || entry.confirmed) continue;
                await command(name, "confirm_street");
            }
        },
        async takes(amounts) {
            for (const [name, amount] of Object.entries(amounts)) await command(name, "submit_take", { amount });
        },
        async confirmTakes(except = []) {
            const snap = await snapshot();
            for (const result of snap.current_hand.take_results) {
                const name = snap.seats.find((seat) => seat.id === result.seat_id).name;
                if (!except.includes(name) && !result.confirmed) await command(name, "confirm_take");
            }
        },
        // 手末：创建者按当前筹码提交调整，其余在桌玩家全部确认
        async settleStacks() {
            const snap = await snapshot();
            const seated = snap.seats.filter((seat) => seat.status === "seated");
            await command("小明", "submit_stack_adjustment", { adjustments: seated.map((seat) => ({ seatId: seat.id, stack: Number(seat.current_stack) })) });
            for (const seat of seated) {
                const current = (await snapshot()).current_hand.stack_adjustments.find((item) => item.seat_id === seat.id);
                if (current && current.submitted && !current.confirmed) await command(seat.name, "confirm_stack_adjustment");
            }
        },
    };
}

// ---------- 截图工具 ----------
async function highlight(locator, label, place = "top") {
    await locator.evaluate((el, { text, place }) => {
        const r = el.getBoundingClientRect();
        const box = document.createElement("div");
        box.className = "guide-hl";
        Object.assign(box.style, {
            position: "absolute",
            left: `${r.left + window.scrollX - 5}px`,
            top: `${r.top + window.scrollY - 5}px`,
            width: `${r.width + 10}px`,
            height: `${r.height + 10}px`,
            border: "3px solid #ff6b4a",
            borderRadius: "12px",
            boxShadow: "0 0 0 4px rgba(255,107,74,0.18)",
            pointerEvents: "none",
            zIndex: 2000,
        });
        if (text) {
            const tag = document.createElement("div");
            tag.textContent = text;
            Object.assign(tag.style, {
                position: "absolute",
                right: "-3px",
                [place === "bottom" ? "bottom" : "top"]: "-23px",
                padding: "1px 7px",
                borderRadius: "7px",
                background: "#ff6b4a",
                color: "#fff",
                font: "800 12px/1.4 sans-serif",
                whiteSpace: "nowrap",
            });
            box.appendChild(tag);
        }
        document.body.appendChild(box);
    }, { text: label || "", place });
}

// 线上桌牌堆：按“按钮左手第一位起”的发牌顺序摆好底牌，公共牌每街先烧一张
function stackOnlineDeck(holes, board) {
    const { createDeck } = require(path.join(SERVER_DIR, "texas-holdem-engine"));
    const used = new Set([...holes.flat(), ...board]);
    const filler = createDeck().filter((card) => !used.has(card));
    const deck = [...holes.map((hole) => hole[0]), ...holes.map((hole) => hole[1])];
    const [f1, f2, f3, turn, river] = board;
    deck.push(filler.shift(), f1, f2, f3, filler.shift(), turn, filler.shift(), river);
    return [...deck, ...filler];
}

// 邀请链接显示成线上真实域名（脚本跑在本机临时端口）。React 轮询重绘会把 value 改回去，
// 所以换成一个静态副本，只影响截图
const showRealInviteUrl = (page) => page.locator("input[readonly]").first().evaluate((el) => { // 线下牌桌用
    const copy = el.cloneNode();
    copy.value = el.value.replace(/^https?:\/\/[^/]+/, "https://www.flowbyte.page");
    el.replaceWith(copy);
});

const clearHighlights = (page) => page.evaluate(() => document.querySelectorAll(".guide-hl").forEach((el) => el.remove()));

async function shot(locator, name) {
    await locator.screenshot({ path: path.join(OUT_DIR, `${name}.jpg`), type: "jpeg", quality: 82 });
    console.log("saved", name);
}

// 截几个元素的并集区域（含高亮框和标签）
async function shotRegion(page, name, locators, { pad = 12, padTop = 30, padBottom = pad } = {}) {
    const rects = [];
    for (const locator of locators) {
        rects.push(await locator.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        }));
    }
    const viewport = page.viewportSize();
    const left = Math.max(0, Math.min(...rects.map((r) => r.left)) - pad);
    const top = Math.max(0, Math.min(...rects.map((r) => r.top)) - padTop);
    const right = Math.min(viewport.width, Math.max(...rects.map((r) => r.right)) + pad);
    const bottom = Math.min(viewport.height, Math.max(...rects.map((r) => r.bottom)) + padBottom);
    await page.screenshot({ path: path.join(OUT_DIR, `${name}.jpg`), type: "jpeg", quality: 82, clip: { x: left, y: top, width: right - left, height: bottom - top } });
    console.log("saved", name);
}

const section = (page, title) => page.locator("div.MuiPaper-root").filter({ has: page.locator("p").filter({ hasText: title }) }).filter({ has: page.locator("div.MuiBox-root") }).first();
const handSection = (page) => page.locator("div.MuiPaper-root").filter({ has: page.locator("p").filter({ hasText: /^第 \d+ 手/ }) }).first();
const tableSection = (page) => page.locator("div.MuiPaper-root").filter({ has: page.locator("p").filter({ hasText: /^牌桌$/ }) }).first();

(async () => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { server, tempDir, apiBase } = await startBackend();
    const vite = await startVite(apiBase);
    const browser = await chromium.launch();
    const driver = createDriver(apiBase);
    const contextOptions = { viewport: VIEWPORT, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "zh-CN" };

    // 每个玩家一个浏览器上下文：小明是登录创建者，其余是邀请链接游客
    const pages = {};
    const openHost = async () => {
        const context = await browser.newContext(contextOptions);
        const cookie = await driver.login();
        const [cookieName, cookieValue] = cookie.split("=");
        await context.addCookies([{ name: cookieName, value: cookieValue, domain: "127.0.0.1", path: "/" }]);
        return context.newPage();
    };
    const openGuest = async (name) => {
        const context = await browser.newContext(contextOptions);
        const token = driver.guests[name];
        if (token) await context.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [`scorehub:texas-holdem:${driver.invite}`, token]);
        return context.newPage();
    };
    const hostUrl = () => `${BASE_URL}/games/texas-holdem/${driver.gameId}?invite=${encodeURIComponent(driver.invite)}`;
    const guestUrl = () => `${BASE_URL}/?texas=${encodeURIComponent(driver.invite)}`;
    const view = async (name) => {
        const page = pages[name];
        await page.goto(name === "小明" ? hostUrl() : guestUrl(), { waitUntil: "networkidle" });
        await page.waitForTimeout(400);
        await clearHighlights(page);
        return page;
    };

    try {
        // ---- 建局弹窗（默认 + 高级设置）----
        pages.小明 = await openHost();
        const host = pages.小明;
        await host.goto(`${BASE_URL}/games/texas-holdem`, { waitUntil: "networkidle" });
        await host.getByRole("button", { name: "创建新牌局" }).first().click();
        await host.waitForTimeout(500);
        const dialog = host.locator(".MuiDialog-paper").first();
        await dialog.getByLabel("牌局名称").fill("周五德州局");
        await dialog.getByLabel("牌局名称").blur();
        await highlight(dialog.locator("div").filter({ hasText: /^默认规则/ }).first(), "不用改，直接用");
        await highlight(dialog.getByRole("button", { name: "创建并进入牌桌" }), "点这里");
        await shot(dialog, "step-create");
        await clearHighlights(host);
        await dialog.getByRole("button", { name: "高级设置" }).click();
        await host.waitForTimeout(500);
        await highlight(dialog.getByRole("button", { name: /^快速局/ }).locator(".."), "三档预设");
        await shot(dialog, "feature-advanced");
        await host.keyboard.press("Escape");

        // ---- 建局、游客加入 ----
        await driver.createGame();
        for (const name of ["小红", "阿强", "阿杰"]) await driver.join(name);
        await driver.command("小红", "sit_down", { seatIndex: 1 });
        await driver.command("阿强", "sit_down", { seatIndex: 2 });

        // 游客第一次打开链接：加入弹窗
        const stranger = await openGuest("路人");
        await stranger.goto(guestUrl(), { waitUntil: "networkidle" });
        await stranger.waitForTimeout(500);
        await stranger.locator(".MuiDialog-paper").getByLabel("你的昵称").fill("阿杰");
        await shot(stranger.locator(".MuiDialog-paper").first(), "step-join");

        // 阿杰观战中，看到空座位“坐下”
        pages.阿杰 = await openGuest("阿杰");
        let page = await view("阿杰");
        await highlight(page.getByRole("button", { name: "坐下" }).first(), "点空座坐下");
        await shotRegion(page, "step-sit", [page.locator(".MuiAlert-root").first(), tableSection(page)], { padTop: 8 });
        await driver.command("阿杰", "sit_down", { seatIndex: 3 });

        // 创建者：复制邀请链接 + 开始第一手
        page = await view("小明");
        // 邀请链接显示成线上真实域名（脚本跑在本机临时端口，用户实际看到的是正式网址）
        await showRealInviteUrl(page);
        await highlight(page.locator("input[readonly]").first().locator("xpath=ancestor::div[contains(@class,'MuiTextField-root')]"), "复制发到群里");
        await highlight(page.getByRole("button", { name: "开始第一手" }), "人齐了点这里", "bottom");
        await shotRegion(page, "step-invite", [page.locator("h1").first(), tableSection(page)], { padTop: 40, padBottom: 34 });
        await driver.command("小明", "start_game");

        pages.小红 = await openGuest("小红");
        pages.阿强 = await openGuest("阿强");

        // ---- 第 1 手：翻牌前 阿杰加注到 60，小明跟，小红（小盲）弃牌，阿强（大盲）跟 ----
        await driver.submit({ 阿杰: 60, 小明: 60, 小红: [10, true] });
        page = await view("阿强");
        const streetInput = page.getByLabel("本街总入池");
        await streetInput.fill("60");
        await streetInput.blur();
        await page.waitForTimeout(200);
        await highlight(streetInput.locator("xpath=ancestor::div[contains(@class,'MuiTextField-root')]"), "大盲 20 跟到 60，填 60");
        await highlight(page.getByRole("button", { name: "提交记录" }), "提交", "bottom");
        const hand = handSection(page);
        await shotRegion(page, "step-street", [hand.locator("[data-guide=hand-hint]"), page.getByText("提交本街记录").locator(".."), page.getByText("本街记录", { exact: true }).locator("..")], { padTop: 8 });
        await driver.submit({ 阿强: 60 });
        await driver.confirmAll();
        page = await view("小明");
        await highlight(page.getByRole("button", { name: "下一街" }), "继续发牌");
        await highlight(page.getByRole("button", { name: "进入 Take" }), "摊牌分底池", "bottom");
        await shotRegion(page, "step-review", [page.getByText("全员复核本街").locator("..")], { padTop: 26, padBottom: 30 });
        await driver.command("小明", "street_decision", { choice: "next" });

        // 翻牌：阿杰下注 100，小明跟，阿强弃牌
        await driver.submit({ 阿杰: 100, 小明: 100, 阿强: [0, true] });
        page = await view("小明");
        await shotRegion(page, "overview-table", [tableSection(page), handSection(page).getByText("当前底池").locator("../.."), handSection(page).locator("[data-guide=hand-hint]")], { padTop: 12, padBottom: 12 });
        await driver.confirmAll();
        await driver.command("小明", "street_decision", { choice: "next" });
        await driver.submit({ 阿杰: 0, 小明: 0 });
        await driver.confirmAll();
        await driver.command("小明", "street_decision", { choice: "next" });
        await driver.submit({ 阿杰: 0, 小明: 0 });
        await driver.confirmAll();
        await driver.command("小明", "street_decision", { choice: "take" });
        // 摊牌阿杰赢：阿杰填 390，小明填 0
        await driver.takes({ 阿杰: 390, 小明: 0 });
        await driver.command("阿杰", "confirm_take");
        page = await view("小明");
        const takeBox = page.getByText(/^Take 分底池/).locator("..");
        await highlight(page.getByRole("button", { name: "确认 Take" }), "核对后确认", "bottom");
        await shotRegion(page, "step-take", [takeBox], { padTop: 8, padBottom: 30 });
        await driver.confirmTakes();

        // 手末：创建者核对筹码
        page = await view("小明");
        const adjustBox = page.getByText("手末筹码调整与确认").locator("..");
        await highlight(page.getByRole("button", { name: "提交筹码调整" }), "和桌上对一遍", "bottom");
        await shotRegion(page, "feature-adjust", [adjustBox], { padTop: 8, padBottom: 30 });
        await driver.settleStacks();
        await driver.command("小明", "start_next_hand");

        // ---- 第 2 手：全下产生边池 ----
        // 按钮轮到小红；阿强小盲、阿杰大盲、小明枪口
        await driver.submit({ 小明: 840, 小红: [0, true], 阿强: 940, 阿杰: 940 });
        await driver.confirmAll();
        page = await view("小明");
        const pots = handSection(page).locator("div.MuiStack-root").filter({ hasText: /^主池/ }).first().locator("..");
        await highlight(pots, "系统自动拆边池");
        await shotRegion(page, "case-sidepot", [handSection(page).getByText("当前底池").locator("../.."), pots], { padTop: 30 });
        await driver.command("小明", "street_decision", { choice: "take" });
        // 小明赢主池，阿杰比阿强大赢边池
        await driver.takes({ 小明: 2520, 阿强: 0, 阿杰: 200 });
        await driver.confirmTakes();
        await driver.settleStacks();
        // 阿强输光，向小明借 500
        const borrower = await driver.seatOf("阿强");
        const lender = await driver.seatOf("小明");
        await driver.command("小明", "propose_loan", { borrowerSeatId: borrower.id, lenderSeatId: lender.id, amount: 500 });
        await driver.command("阿杰", "confirm_loan");
        page = await view("小红");
        const loanBox = page.getByText("待确认借贷").locator("..");
        await highlight(page.getByRole("button", { name: "确认借贷" }), "全桌确认", "bottom");
        await shotRegion(page, "feature-loan", [page.getByText(/^筹码归零/).first(), loanBox], { padTop: 10, padBottom: 30 });
        await driver.command("小红", "confirm_loan");
        const snapAfterLoan = await driver.snapshot();
        const pendingConfirm = snapAfterLoan.current_hand.loans.find((loan) => loan.status === "pending");
        if (pendingConfirm) {
            for (const confirmation of pendingConfirm.confirmations.filter((item) => !item.confirmed)) {
                const name = snapAfterLoan.seats.find((seat) => seat.id === confirmation.seat_id).name;
                await driver.command(name, "confirm_loan");
            }
        }
        await driver.command("小明", "start_next_hand");

        // ---- 第 3 手：平分底池 ----
        const snap3 = await driver.snapshot();
        const preflop = {};
        for (const entry of snap3.current_hand.current_entries) preflop[entry.name] = 20;
        await driver.submit(preflop);
        await driver.confirmAll();
        await driver.command("小明", "street_decision", { choice: "next" });
        await driver.submit({ 小明: 0, 小红: [0, true], 阿强: 0, 阿杰: [0, true] });
        await driver.confirmAll();
        await driver.command("小明", "street_decision", { choice: "next" });
        await driver.submit({ 小明: 0, 阿强: 0 });
        await driver.confirmAll();
        await driver.command("小明", "street_decision", { choice: "next" });
        await driver.submit({ 小明: 0, 阿强: 0 });
        await driver.confirmAll();
        await driver.command("小明", "street_decision", { choice: "take" });
        await driver.takes({ 小明: 40, 阿强: 40 });
        await driver.command("阿强", "confirm_take");
        page = await view("小明");
        await highlight(page.getByText(/^Take 分底池/).locator("..").locator("div.MuiStack-root").last(), "一样大，各拿一半");
        await shotRegion(page, "case-split", [page.getByText(/^Take 分底池/).locator("..")], { padTop: 8, padBottom: 12 });
        await driver.confirmTakes();
        await driver.settleStacks();

        // “怎么玩”规则弹窗
        page = await view("小明");
        await page.getByRole("button", { name: "怎么玩" }).click();
        await page.waitForTimeout(500);
        const rules = page.locator(".MuiDialog-paper").first();
        await shotRegion(page, "feature-help", [rules.locator(".MuiDialogTitle-root"), rules.locator(".MuiDialogContent-root > .MuiStack-root").first()], { pad: 0, padTop: 0, padBottom: 16 });
        await page.keyboard.press("Escape");

        // 结束牌局：创建者确认弹窗 + 统计
        page = await view("小明");
        await page.getByRole("button", { name: "结束牌局" }).click();
        await page.waitForTimeout(400);
        await page.locator(".MuiDialog-paper").getByRole("button", { name: "确认结束" }).click();
        await page.waitForTimeout(800);
        page = await view("小明");
        const stats = section(page, "牌局统计");
        await highlight(stats.locator("thead th").nth(1), "谁赢多少");
        await shotRegion(page, "step-settle", [stats], { padTop: 26 });

        // 结束后：没有身份的人打开同一链接，只读整局统计
        const viewer = await openGuest("路人2");
        await viewer.goto(guestUrl(), { waitUntil: "networkidle" });
        await viewer.waitForTimeout(500);
        await highlight(viewer.locator(".MuiAlert-root").first(), "链接变成只读战绩");
        await shotRegion(viewer, "feature-readonly", [viewer.locator(".MuiAlert-root").first(), section(viewer, "牌局统计")], { padTop: 30 });

        // ================= 线上对局 =================
        // 固定牌堆让截图稳定；时钟与电脑随机数保持真实，电脑按真实策略和 1-2 秒延迟行动
        require(path.join(SERVER_DIR, "texas-holdem-online")).setTestHooks({
            deck: () => stackOnlineDeck([["9c", "9d"], ["7h", "6h"], ["Kd", "Qc"], ["As", "Ks"]], ["Ah", "Kh", "5c", "2d", "8s"]),
        });
        page = pages.小明;
        await page.goto(`${BASE_URL}/games/texas-holdem`, { waitUntil: "networkidle" });
        await page.getByRole("button", { name: "创建新牌局" }).first().click();
        await page.waitForTimeout(500);
        const onlineDialog = page.locator(".MuiDialog-paper").first();
        await onlineDialog.getByRole("button", { name: /线上对局/ }).click();
        await page.waitForTimeout(300);
        await highlight(onlineDialog.locator("[data-guide=play-mode]"), "选「线上对局」");
        await highlight(onlineDialog.getByRole("button", { name: "创建并进入牌桌" }), "点这里");
        await shot(onlineDialog, "online-create");
        await clearHighlights(page);
        // 短牌：玩法切到「短牌」，摘要换成前注/按钮盲
        await onlineDialog.getByRole("button", { name: /^短牌/ }).click();
        await page.waitForTimeout(300);
        await highlight(onlineDialog.locator("[data-guide=game-variant]"), "选「短牌」");
        await shot(onlineDialog, "online-short-deck");
        await page.keyboard.press("Escape");

        await driver.createOnlineGame();
        await driver.join("阿杰");
        // 线上牌桌是全屏页面：按 iPhone 屏幕尺寸截整屏
        const tableView = async (name) => {
            // 线上桌一直轮询，networkidle 可能等不到：按 load 打开再稍等
            const target = pages[name];
            await target.goto(name === "小明" ? hostUrl() : guestUrl(), { waitUntil: "load" });
            await target.waitForTimeout(1200);
            // 多个页面同时打开时，后台页面可能不出帧导致截图卡住：先切到前台
            await target.bringToFront();
            await target.setViewportSize(PHONE);
            await target.waitForTimeout(900);
            await clearHighlights(target);
            return target;
        };
        const shotScreen = async (target, name) => {
            await target.bringToFront();
            await target.screenshot({ path: path.join(OUT_DIR, `${name}.jpg`), type: "jpeg", quality: 82 });
            console.log("saved", name);
        };
        const openTableMenu = async (target, item) => {
            await target.getByRole("button", { name: "牌桌菜单" }).click();
            await target.waitForTimeout(300);
            await target.getByRole("menuitem", { name: item }).click();
            await target.waitForTimeout(500);
        };
        // 创建者：等待开局时桌心「邀请」复制链接
        page = await tableView("小明");
        await highlight(page.getByRole("button", { name: "邀请" }), "复制链接发到群里");
        await shotScreen(page, "online-invite");
        // 朋友打开链接：点空座位「+」坐下
        pages.阿杰 = await openGuest("阿杰");
        page = await tableView("阿杰");
        await highlight(page.locator("[aria-label$='号空座位']:not([disabled])").first(), "点「+」坐下");
        await shotScreen(page, "online-sit");
        await driver.command("阿杰", "sit_down", { seatIndex: 1 });
        // 创建者点空座位「+」选电脑难度
        page = await tableView("小明");
        await page.locator("[aria-label$='号空座位']:not([disabled])").first().click();
        await page.waitForTimeout(400);
        const botMenu = page.locator(".MuiMenu-paper").first();
        await highlight(botMenu, "三档难度");
        await shotScreen(page, "online-add-bot");
        await botMenu.getByRole("menuitem", { name: /困难/ }).click();
        await page.waitForTimeout(800);
        await driver.command("小明", "add_bot", { level: "normal" });
        await driver.command("小明", "start_game");

        // 推进到满足条件：电脑靠轮询行动，游客阿杰能过就过、否则跟注
        const hostSeatId = (await driver.seatOf("小明")).id;
        const jieSeatId = (await driver.seatOf("阿杰")).id;
        const playUntil = async (done) => {
            for (let i = 0; i < 200; i += 1) {
                const snap = await driver.snapshot();
                if (done(snap)) return snap;
                const hand = snap.online.hand;
                if (hand && hand.current_seat_id === jieSeatId) {
                    await driver.command("阿杰", "act", { action: "check" }).catch(() => driver.command("阿杰", "act", { action: "call" }));
                }
                await sleep(400);
            }
            throw new Error("线上牌局没有推进到预期状态");
        };
        await playUntil((snap) => snap.online.hand?.current_seat_id === hostSeatId);
        page = await tableView("小明");
        await highlight(page.locator("[data-guide=online-actions]"), "轮到你：点一个", "top");
        await shotScreen(page, "online-turn");
        await shotRegion(page, "online-actions", [page.locator("[data-guide=my-hand]")], { padTop: 40, pad: 0, padBottom: 0 });
        await clearHighlights(page);
        for (const role of ["D", "SB", "BB"]) await highlight(page.locator("[data-guide=online-seats]").getByText(role, { exact: true }).first(), role);
        await shotScreen(page, "online-positions");

        // 创建者一律跟注/过牌，打到摊牌；结果只展示几秒，错过就等下一手的结果
        for (let attempt = 0; ; attempt += 1) {
            await playUntil((snap) => {
                const hand = snap.online.hand;
                if (hand?.current_seat_id === hostSeatId) {
                    driver.command("小明", "act", { action: hand.legal_actions.can_check ? "check" : "call" }).catch(() => {});
                }
                return !hand && snap.online.last_hand;
            });
            page = await tableView("小明");
            const shown = await page.locator("[data-guide=online-result]").waitFor({ timeout: 6000 }).then(() => true).catch(() => false);
            if (shown) break;
            if (attempt >= 4) throw new Error("没有截到摊牌结果");
            await driver.command("小明", "deal_next_hand");
            await playUntil((snap) => Boolean(snap.online.hand));
        }
        await highlight(page.locator("[data-guide=online-result]"), "自动比牌分池");
        await shotScreen(page, "online-result");

        await openTableMenu(page, "电脑怎么出牌？");
        await shot(page.locator(".MuiDialog-paper").first(), "online-bot-help");
        await page.keyboard.press("Escape");

        // 房主手动开下一手后：右上角菜单「上一手回顾」
        await driver.command("小明", "deal_next_hand");
        await playUntil((snap) => snap.online.hand && snap.online.last_hand);
        page = await tableView("小明");
        await openTableMenu(page, "上一手回顾");
        await shot(page.locator(".MuiDialog-paper").first(), "online-last-hand");
        await page.keyboard.press("Escape");

        // 创建者暂停：倒计时冻结
        await driver.command("小明", "pause_game");
        page = await tableView("小明");
        await highlight(page.locator("[data-guide=pause]"), "点继续接着打", "bottom");
        await shotScreen(page, "online-pause");
        await driver.command("小明", "resume_game");

        // 散场：本桌战绩
        await driver.command("小明", "end_game");
        page = await tableView("小明");
        await page.getByRole("button", { name: "查看战绩" }).click();
        await page.waitForTimeout(500);
        await highlight(page.locator("[data-guide=online-stats] thead th").nth(3), "谁赢多少");
        await shot(page.locator(".MuiDialog-paper").first(), "online-settle");
    } finally {
        await browser.close();
        vite.kill();
        server.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
