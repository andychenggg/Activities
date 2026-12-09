/*
 * 生成斗地主图文指南用的真实页面截图（client/public/guide/dou-dizhu/*.jpg）。
 *
 * 用法（先启动前端：cd client && npm run dev）：
 *   NODE_PATH=<含 playwright-core 的 node_modules> node client/scripts/capture-dou-dizhu-guide.cjs
 * 可选环境变量：
 *   GUIDE_BASE_URL  前端地址，默认 http://127.0.0.1:5173
 *   GUIDE_API_HOST  前端请求的 API 主机（.env.development 的 VITE_API_BASE），默认 127.0.0.1:3002
 *
 * 视口 390px（iPhone 宽度），截图即用户在手机上看到的样子。
 * 截图时拦截全部 API 请求返回示例数据：不登录、不读写任何数据库。
 * 示例牌局的积分直接调用 server/dou-dizhu.js 的 buildSummary 计算，图上数字与真实结算完全一致。
 * UI 改动后重新运行本脚本即可让指南截图与页面保持一致。
 */
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright-core");
const { buildSummary } = require("../../server/dou-dizhu.js");

const BASE_URL = process.env.GUIDE_BASE_URL || "http://127.0.0.1:5173";
const API_HOST = process.env.GUIDE_API_HOST || "127.0.0.1:3002";
const OUT_DIR = path.join(__dirname, "..", "public", "guide", "dou-dizhu");

const NOW = "2026-12-05T21:30:00.000Z";
const PLAYERS = [
    { id: 1, game_id: 1, seat_index: 0, name: "小明", initial_score: 0 },
    { id: 2, game_id: 1, seat_index: 1, name: "小红", initial_score: 0 },
    { id: 3, game_id: 1, seat_index: 2, name: "阿强", initial_score: 0 },
];
// [地主, 胜方, 春天, {玩家: [炸弹, 额外翻倍]}]
const ROUND_SPECS = [
    [1, "landlord", "none", {}],
    [2, "farmers", "none", { 3: [1, 0] }],
    [3, "landlord", "spring", { 3: [1, 0] }],
    [1, "farmers", "none", { 2: [0, 1] }],
    [2, "landlord", "none", { 1: [2, 0] }],
];

const makeGame = (id, status) => ({
    id,
    owner_id: 9,
    name: "周五牌局（示例）",
    default_base_score: 3,
    score_mode: "zero_sum",
    bomb_rule: "double",
    spring_rule: "double",
    extra_multiplier_enabled: 1,
    status,
    created_at: NOW,
    updated_at: NOW,
    settled_at: status === "settled" ? NOW : null,
});

const detailOf = (id, status) => {
    const game = makeGame(id, status);
    const players = PLAYERS.map((player) => ({ ...player, game_id: id }));
    const rounds = ROUND_SPECS.map(([landlord, winner, spring, bombs], index) => ({
        id: 100 + index,
        game_id: id,
        round_number: index + 1,
        base_score: 3,
        landlord_player_id: landlord,
        winner_camp: winner,
        spring_type: spring,
        created_at: NOW,
        updated_at: NOW,
        bombs: players.map((player) => ({
            round_id: 100 + index,
            player_id: player.id,
            bomb_count: bombs[player.id]?.[0] || 0,
            extra_double_count: bombs[player.id]?.[1] || 0,
        })),
    }));
    return { game, players, ...buildSummary(players, rounds, game) };
};

const GAMES = { 1: detailOf(1, "active"), 2: detailOf(2, "settled") };

async function mockApi(page) {
    await page.route((url) => url.host === API_HOST || url.pathname.startsWith("/api/"), async (route) => {
        const url = new URL(route.request().url());
        const p = url.pathname.replace(/^\/api(?=\/)/, "");
        const json = (body) => route.fulfill({
            status: 200,
            contentType: "application/json",
            headers: { "access-control-allow-origin": BASE_URL, "access-control-allow-credentials": "true" },
            body: JSON.stringify(body),
        });
        if (p === "/auth/status") return json({ authenticated: true, id: 9, username: "demo", nickname: "演示", role: "user", membership: null });
        if (p === "/notifications/unread-count") return json({ count: 0 });
        if (p === "/dou-dizhu/games") return json([{ ...GAMES[1].game, round_count: 5, player_names: "小明 / 小红 / 阿强" }]);
        const m = p.match(/^\/dou-dizhu\/games\/(\d+)$/);
        if (m) return json(GAMES[m[1]]);
        return json({});
    });
}

// 在元素外画一个橙色高亮框，可带一个小标签（按视口坐标绘制，配合 shotRegion 使用）
async function highlight(locator, label, place = "top") {
    await locator.evaluate((el, { text, place }) => {
        const r = el.getBoundingClientRect();
        const box = document.createElement("div");
        box.className = "guide-hl";
        Object.assign(box.style, {
            position: "fixed",
            left: `${r.left - 5}px`,
            top: `${r.top - 5}px`,
            width: `${r.width + 10}px`,
            height: `${r.height + 10}px`,
            border: "3px solid #ff6b4a",
            borderRadius: "12px",
            boxShadow: "0 0 0 4px rgba(255,107,74,0.18)",
            pointerEvents: "none",
            zIndex: 5000,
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

const clearHighlights = (page) => page.evaluate(() => document.querySelectorAll(".guide-hl").forEach((el) => el.remove()));

// 截几个元素的并集区域（含高亮框和标签）
async function shotRegion(page, name, locators, { pad = 12, padTop = 30, padBottom = pad } = {}) {
    const rects = [];
    for (const locator of locators) rects.push(await locator.boundingBox());
    const viewport = page.viewportSize();
    const left = Math.max(0, Math.min(...rects.map((r) => r.x)) - pad);
    const top = Math.max(0, Math.min(...rects.map((r) => r.y)) - padTop);
    const right = Math.min(viewport.width, Math.max(...rects.map((r) => r.x + r.width)) + pad);
    const bottom = Math.min(viewport.height, Math.max(...rects.map((r) => r.y + r.height)) + padBottom);
    await page.screenshot({ path: path.join(OUT_DIR, `${name}.jpg`), type: "jpeg", quality: 82, clip: { x: left, y: top, width: right - left, height: bottom - top } });
    console.log("saved", name);
}

// 页面在内部容器滚动：先把目标滚到视口顶部再画高亮和截图
const scrollTo = async (page, locator) => {
    await locator.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.waitForTimeout(200);
};

async function openPage(browser, url, height = 1500) {
    const context = await browser.newContext({ viewport: { width: 390, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await mockApi(page);
    await page.goto(`${BASE_URL}${url}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    return { context, page };
}

const dialog = (page) => page.locator(".MuiDialog-paper").first();

async function setNumber(locator, value) {
    await locator.fill(String(value));
    await locator.blur();
}

(async () => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const browser = await chromium.launch();

    // ---- 建局弹窗 ----
    {
        const { context, page } = await openPage(browser, "/games/dou-dizhu");
        await page.getByRole("button", { name: "创建新局" }).first().click();
        await page.waitForTimeout(400);
        const d = dialog(page);
        const names = ["小明", "小红", "阿强"];
        for (let i = 0; i < 3; i += 1) await d.getByLabel(`玩家 ${i + 1} 昵称`).fill(names[i]);
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        await highlight(d.locator('[data-guide="default-rules"]'), "默认就好，不用改", "bottom");
        await highlight(d.getByRole("button", { name: "创建并开始记分" }), "点这里");
        await page.waitForTimeout(150);
        await shotRegion(page, "step-create", [d], { pad: 0, padTop: 0, padBottom: 0 });
        await clearHighlights(page);

        // 高级设置展开
        await d.getByRole("button", { name: /高级设置/ }).click();
        await page.waitForTimeout(500);
        const advanced = d.locator(".MuiCollapse-root").first();
        await advanced.evaluate((el) => el.scrollIntoView({ block: "start" }));
        await page.waitForTimeout(200);
        await highlight(d.getByRole("button", { name: /高级设置/ }), "点开才看得到");
        await shotRegion(page, "feature-advanced", [d.getByRole("button", { name: /高级设置/ }), advanced], { padTop: 30, padBottom: 8 });
        await clearHighlights(page);

        // 额外翻倍开关
        const extraSwitch = d.locator("label").filter({ hasText: "允许玩家额外翻倍" });
        await extraSwitch.click();
        await page.waitForTimeout(250);
        const extraBox = extraSwitch.locator("xpath=..");
        await extraBox.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.waitForTimeout(200);
        await highlight(extraBox, "打开开关");
        await shotRegion(page, "feature-extra", [extraBox], { padTop: 30 });
        await clearHighlights(page);
        await context.close();
    }

    // ---- 对局页（进行中）----
    {
        const { context, page } = await openPage(browser, "/games/dou-dizhu/1");

        // 一图看懂：积分卡 + 第 1 把
        const board = page.locator('[data-guide="scoreboard"]');
        await scrollTo(page, board);
        await shotRegion(page, "overview-game", [board, page.locator('[data-guide="round-1"]'), page.locator('[data-guide="round-2"]')], { pad: 8, padTop: 8, padBottom: 4 });

        // 特殊案例：第 2/3/4 把
        for (const [n, name] of [[2, "case-bomb"], [3, "case-spring"], [4, "case-extra"]]) {
            const row = page.locator(`[data-guide="round-${n}"]`);
            await scrollTo(page, row);
            await shotRegion(page, name, [row], { pad: 0, padTop: 0, padBottom: 0 });
        }

        // 记错可改：第 1 把的编辑/删除
        const row1 = page.locator('[data-guide="round-1"]');
        await scrollTo(page, page.getByText("逐把记录", { exact: true }));
        await highlight(row1.getByRole("button").first().locator("xpath=.."), "改 / 删");
        await shotRegion(page, "feature-edit", [row1], { pad: 0, padTop: 26, padBottom: 6 });
        await clearHighlights(page);

        // 新增一把：小明当地主，地主胜，小明打了 1 个炸弹
        await page.evaluate(() => document.querySelector('[data-guide="scoreboard"]').scrollIntoView({ block: "start" }));
        await page.getByRole("button", { name: "新增一把" }).click();
        await page.waitForTimeout(500);
        const d = dialog(page);
        const firstBomb = d.getByLabel("炸弹次数").first();
        await setNumber(firstBomb, 1);
        await page.waitForTimeout(250);
        await highlight(d.getByRole("group").first(), "谁赢了");
        await highlight(firstBomb, "谁炸的记谁", "bottom");
        await highlight(d.locator('[data-guide="round-preview"]'), "保存前先核对");
        await page.waitForTimeout(150);
        await shotRegion(page, "step-record", [d], { pad: 0, padTop: 0, padBottom: 0 });
        await clearHighlights(page);
        await context.close();
    }

    // ---- 战况总结（已结算）----
    {
        const { context, page } = await openPage(browser, "/games/dou-dizhu/2/summary", 1200);
        const save = page.getByRole("button", { name: "保存战绩图" });
        const banner = page.locator(".MuiPaper-root").filter({ hasText: "DOU DIZHU SCOREBOARD" }).first();
        await highlight(save, "发到群里", "bottom");
        await shotRegion(page, "step-settle", [page.getByRole("heading", { name: "战况总结" }), save, banner], { pad: 10, padTop: 10, padBottom: 6 });
        await clearHighlights(page);
        const cards = page.locator(".MuiPaper-root").filter({ hasText: "地主胜" });
        await shotRegion(page, "feature-summary", [cards.first(), cards.last()], { pad: 10, padTop: 10, padBottom: 10 });
        await context.close();
    }

    await browser.close();
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
