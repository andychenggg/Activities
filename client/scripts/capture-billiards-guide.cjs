/*
 * 生成桌球（中式八球 / 追分）图文指南用的真实页面截图（client/public/guide/billiards/*.jpg）。
 *
 * 用法（先启动前端：cd client && npm run dev）：
 *   NODE_PATH=<含 playwright-core 的 node_modules> node client/scripts/capture-billiards-guide.cjs
 * 可选环境变量：
 *   GUIDE_BASE_URL  前端地址，默认 http://127.0.0.1:5173
 *   GUIDE_API_HOST  前端请求的 API 主机（.env.development 的 VITE_API_BASE），默认 127.0.0.1:3002
 *
 * 竖屏页面用 390px（iPhone 宽度），全屏记分台用 844×390 横屏，截图即用户在手机上看到的样子。
 * 截图时拦截全部 API 请求返回示例数据：不登录、不读写任何数据库。
 * 示例比分直接调用 server/chinese-eight-ball.js 与 server/chase-score.js 的 buildSummary 计算，
 * 追分每条记录的加减分按 server/chase-score-routes.js 的同一公式生成，图上数字与真实记分一致。
 * UI 改动后重新运行本脚本即可让指南截图与页面保持一致。
 */
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright-core");
const eightBall = require("../../server/chinese-eight-ball.js");
const chase = require("../../server/chase-score.js");
const { timerSnapshot } = require("../../server/billiards-match-timer.js");

const BASE_URL = process.env.GUIDE_BASE_URL || "http://127.0.0.1:5173";
const API_HOST = process.env.GUIDE_API_HOST || "127.0.0.1:3002";
const OUT_DIR = path.join(__dirname, "..", "public", "guide", "billiards");

const NOW = Date.parse("2026-12-05T13:30:00.000Z");
const at = (minutes) => new Date(NOW - minutes * 60000).toISOString();
const LANDSCAPE = { width: 844, height: 390 };
// 追分弹窗在 390 高的横屏里需要内部滚动，单独用一个更高的横屏视口截完整弹窗（弹窗内容与横屏一致）
const TALL_LANDSCAPE = { width: 1000, height: 900 };

// ---------------- 中式八球示例 ----------------
const eightGame = (id, extra) => ({
    id,
    owner_id: 9,
    name: "周六约球（示例）",
    player_one_name: "阿杰",
    player_two_name: "小林",
    normal_score: 1,
    break_and_run_score: 1,
    come_from_behind_score: 1,
    end_mode: "none",
    race_target: null,
    status: "active",
    timer_elapsed_ms: (37 * 60 + 25) * 1000,
    timer_started_at_ms: null,
    created_at: at(60),
    updated_at: at(1),
    ...extra,
});
const eightDetail = (game, specs) => {
    const events = specs.map(([side, type], index) => ({
        id: 100 + index,
        game_id: game.id,
        side_index: side,
        score_type: type,
        score_delta: Number(game[eightBall.SCORE_FIELD_BY_TYPE[type]]),
        adjustment_data: null,
        created_at: at(specs.length - index),
    }));
    return { game, timer: timerSnapshot(game), ...eightBall.buildSummary(game, events) };
};
const EIGHT_SPECS = [[0, "normal"], [1, "normal"], [0, "break_and_run"], [0, "normal"], [1, "come_from_behind"], [0, "normal"], [1, "normal"], [0, "come_from_behind"]];
const EIGHT = {
    1: eightDetail(eightGame(1), EIGHT_SPECS),
    2: eightDetail(eightGame(2, { name: "抢 5 约战（示例）", end_mode: "race_to_score", race_target: 5, timer_elapsed_ms: (52 * 60 + 8) * 1000 }), [[0, "normal"], [1, "normal"], [1, "break_and_run"], [0, "normal"], [1, "normal"], [0, "come_from_behind"], [1, "normal"]]),
    3: eightDetail(eightGame(3, { name: "抢 5（示例）", end_mode: "race_to_score", race_target: 5, status: "completed" }), [[0, "normal"], [1, "normal"], [1, "break_and_run"], [0, "normal"], [1, "normal"], [0, "come_from_behind"], [1, "normal"], [1, "normal"]]),
};
const eightListItem = (detail) => ({ ...detail.game, event_count: detail.event_count, player_one_score: detail.sides[0].score, player_two_score: detail.sides[1].score });

// ---------------- 追分示例 ----------------
const NAMES = ["小明", "小红", "阿强"];
const chaseGame = (id, extra) => ({
    id,
    owner_id: 9,
    name: "九球追分（示例）",
    player_count: 3,
    score_mode: "zero_sum",
    normal_win_score: 4,
    small_gold_score: 7,
    big_gold_score: 10,
    golden_nine_score: 4,
    foul_score: 1,
    multiplier_enabled: 1,
    status: "active",
    timer_elapsed_ms: (48 * 60 + 12) * 1000,
    timer_started_at_ms: null,
    created_at: at(90),
    updated_at: at(1),
    ...extra,
});
const chasePlayerId = (gameId, index) => gameId * 10 + index + 1;
// specs: [记分人序号, 类型, 对手序号[], 倍数]；加减分与 chase-score-routes.js 相同
const chaseDetail = (game, specs) => {
    const players = NAMES.slice(0, game.player_count).map((name, index) => ({ id: chasePlayerId(game.id, index), game_id: game.id, player_index: index, name, initial_score: 0 }));
    const events = [];
    const results = [];
    specs.forEach(([actor, type, opponents = [], multiplier = 1], index) => {
        const id = 500 + game.id * 50 + index;
        const base = Number(game[chase.SCORE_FIELD_BY_TYPE[type]]);
        const unit = base * multiplier;
        const signed = type === "foul" ? -unit : unit;
        events.push({ id, game_id: game.id, actor_player_id: players[actor].id, score_type: type, score_mode: game.score_mode, base_score: base, multiplier, is_manual: 0, created_at: at(specs.length - index) });
        const rows = game.score_mode === "individual"
            ? [[actor, signed]]
            : [[actor, signed * opponents.length], ...opponents.map((opponent) => [opponent, -signed])];
        rows.forEach(([playerIndex, delta]) => results.push({ event_id: id, player_id: players[playerIndex].id, score_delta: delta }));
    });
    const summary = chase.buildSummary(game, players, events, results);
    return { game, timer: timerSnapshot(game), players: summary.players, events: summary.events, event_count: summary.event_count };
};
const CHASE = {
    1: chaseDetail(chaseGame(1), [[0, "normal_win", [1, 2]], [1, "small_gold", [0]], [2, "foul", [0, 1]], [0, "big_gold", [1, 2]], [2, "golden_nine", [1], 2]]),
    2: chaseDetail(chaseGame(2, { name: "两人追分（示例）", player_count: 2, score_mode: "individual", multiplier_enabled: 0, timer_elapsed_ms: (12 * 60 + 40) * 1000 }), [[0, "normal_win"], [1, "small_gold"], [1, "foul"]]),
};
const chaseListItem = (detail) => ({ ...detail.game, players: detail.players, event_count: detail.event_count });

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
        if (p === "/chinese-eight-ball/games") return json([eightListItem(EIGHT[1])]);
        if (p === "/chase-score/games") return json([chaseListItem(CHASE[1])]);
        let m = p.match(/^\/chinese-eight-ball\/games\/(\d+)$/);
        if (m) return json(EIGHT[m[1]]);
        m = p.match(/^\/chase-score\/games\/(\d+)$/);
        if (m) return json(CHASE[m[1]]);
        return json({});
    });
}

// 在元素外画一个橙色高亮框，可带一个小标签（按视口坐标绘制，配合 shotRegion 使用）
async function highlight(locator, label, place = "top", align = "right") {
    await locator.evaluate((el, { text, place, align }) => {
        const r = el.getBoundingClientRect();
        const box = document.createElement("div");
        box.className = "guide-hl";
        Object.assign(box.style, {
            position: "fixed",
            left: `${r.left - 4}px`,
            top: `${r.top - 4}px`,
            width: `${r.width + 8}px`,
            height: `${r.height + 8}px`,
            border: "3px solid #ff6b4a",
            borderRadius: "10px",
            boxShadow: "0 0 0 4px rgba(255,107,74,0.2)",
            pointerEvents: "none",
            zIndex: 99999,
            boxSizing: "border-box",
        });
        if (text) {
            const tag = document.createElement("div");
            tag.textContent = text;
            Object.assign(tag.style, {
                position: "absolute",
                [align === "left" ? "left" : "right"]: "-3px",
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
    }, { text: label || "", place, align });
}

const clearHighlights = (page) => page.evaluate(() => document.querySelectorAll(".guide-hl").forEach((el) => el.remove()));

async function save(page, name, clip) {
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT_DIR, `${name}.jpg`), type: "jpeg", quality: 82, ...(clip ? { clip } : {}) });
    console.log("saved", name);
}

// 截几个元素的并集区域（含高亮框和标签）
async function shotRegion(page, name, locators, { pad = 12, padTop = 30, padBottom = pad } = {}) {
    const rects = [];
    for (const locator of locators) rects.push(await locator.boundingBox());
    const viewport = page.viewportSize();
    const left = Math.max(0, Math.min(...rects.map((r) => r.x)) - pad);
    const top = Math.max(0, Math.min(...rects.map((r) => r.y)) - padTop);
    const right = Math.min(viewport.width, Math.max(...rects.map((r) => r.x + r.width)) + pad);
    const bottom = Math.min(viewport.height, Math.max(...rects.map((r) => r.y + r.height)) + padBottom);
    await save(page, name, { x: left, y: top, width: right - left, height: bottom - top });
}

async function openPage(browser, url, viewport = { width: 390, height: 1500 }) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.addInitScript(() => {
        // 指南截图里不展开列表页指南，避免遮挡
        window.localStorage.setItem("scorehub.chineseEightBall.guideCollapsed", "1");
        window.localStorage.setItem("scorehub.chaseScore.guideCollapsed", "1");
        // 与 iPhone Safari 一致：不支持任意元素全屏，记分台走固定全视口降级（也让高亮框能盖在记分台上）
        Element.prototype.requestFullscreen = () => Promise.reject(new Error("unsupported"));
    });
    await mockApi(page);
    await page.goto(`${BASE_URL}${url}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    return { context, page };
}

const blur = (page) => page.evaluate(() => document.activeElement && document.activeElement.blur());
const dialog = (page) => page.locator(".MuiDialog-paper").first();
const enterFullscreen = async (page) => {
    await page.getByRole("button", { name: "进入全屏" }).click();
    await page.waitForTimeout(600);
};

(async () => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const browser = await chromium.launch();

    // ================= 中式八球 =================
    // 建局弹窗（默认）+ 高级设置
    {
        const { context, page } = await openPage(browser, "/games/billiards/chinese-eight-ball");
        await page.getByRole("button", { name: "创建新局" }).first().click();
        await page.waitForTimeout(400);
        const d = dialog(page);
        await d.getByLabel("甲方").fill("阿杰");
        await d.getByLabel("乙方").fill("小林");
        await blur(page);
        await highlight(d.locator('[data-guide="default-rules"]'), "默认就好，不用改", "bottom");
        await highlight(d.getByRole("button", { name: "创建并开始记分" }), "点这里");
        await shotRegion(page, "eight-step-create", [d], { pad: 0, padTop: 0, padBottom: 0 });
        await clearHighlights(page);

        const advancedButton = d.getByRole("button", { name: /高级设置/ });
        await advancedButton.click();
        await page.waitForTimeout(450);
        await d.getByRole("button", { name: "抢分", exact: true }).click();
        await d.getByLabel("抢分目标").fill("5");
        await blur(page);
        await page.waitForTimeout(250);
        await highlight(advancedButton, "点开才看得到");
        await highlight(d.getByRole("group").first(), "约好抢几局");
        await shotRegion(page, "eight-feature-advanced", [d.locator('[data-guide="default-rules"]'), d.getByLabel("抢分目标")], { pad: 14, padTop: 12, padBottom: 14 });
        await clearHighlights(page);
        await context.close();
    }

    // 球局页（竖屏）：进入全屏
    {
        const { context, page } = await openPage(browser, "/games/billiards/chinese-eight-ball/1");
        const card = page.locator(".MuiPaper-root").filter({ hasText: "CURRENT SCORE" }).first();
        await highlight(page.getByRole("button", { name: "进入全屏" }), "点这里", "bottom");
        await shotRegion(page, "eight-step-fullscreen", [page.getByRole("heading").first(), card], { pad: 10, padTop: 10, padBottom: 10 });
        await context.close();
    }

    // 已完成球局：重新开启
    {
        const { context, page } = await openPage(browser, "/games/billiards/chinese-eight-ball/3");
        await highlight(page.getByRole("button", { name: "重新开启球局" }), "接着打", "bottom");
        const alert = page.locator(".MuiAlert-root").first();
        await shotRegion(page, "eight-feature-reopen", [page.getByRole("heading").first(), alert, page.getByRole("button", { name: "重新开启球局" })], { pad: 10, padTop: 12, padBottom: 30 });
        await context.close();
    }

    // 横屏记分台
    {
        const { context, page } = await openPage(browser, "/games/billiards/chinese-eight-ball/1", LANDSCAPE);
        await enterFullscreen(page);
        const board = page.getByTestId("chinese-eight-ball-fullscreen-board");
        await save(page, "eight-overview");

        // 记一局：炸清 → 选阿杰 → 确定
        await board.getByRole("button", { name: "炸清", exact: true }).click();
        await page.waitForTimeout(300);
        const menu = page.getByRole("dialog", { name: "炸清记分" });
        await highlight(menu.getByText("炸清记分", { exact: true }), "① 怎么赢的", "top", "left");
        await highlight(menu.getByRole("button", { name: "阿杰" }), "② 谁赢", "bottom", "left");
        await save(page, "eight-step-score");
        await clearHighlights(page);
        await menu.getByRole("button", { name: "取消" }).click();
        await page.waitForTimeout(250);

        // 回退
        await highlight(board.getByRole("button", { name: "回退" }), "点错了点这里");
        await save(page, "eight-case-undo");
        await clearHighlights(page);

        // 计时
        await highlight(page.getByTestId("chinese-eight-ball-time-board"), "比赛用时", "bottom");
        await highlight(board.getByRole("button", { name: "启动计时" }), "开始 / 继续", "top", "left");
        await save(page, "eight-feature-timer");
        await clearHighlights(page);

        // 手动修改
        await board.getByRole("button", { name: "手动修改" }).click();
        await page.waitForTimeout(300);
        const manual = page.getByRole("dialog", { name: "手动修改分数" });
        await manual.getByLabel(/修改后总分/).fill("6");
        await blur(page);
        await highlight(manual.getByLabel(/修改后总分/).locator("xpath=ancestor::div[contains(@class,'MuiTextField-root')]"), "输入总分", "top");
        await save(page, "eight-feature-manual");
        await clearHighlights(page);
        await manual.getByRole("button", { name: "取消" }).click();
        await page.waitForTimeout(250);

        // 结束比赛
        await board.getByRole("button", { name: "结束比赛" }).click();
        await page.waitForTimeout(300);
        const finish = page.getByRole("dialog", { name: "结束比赛" });
        await highlight(finish.getByRole("button", { name: "确定结束" }), "散场点这里", "bottom");
        await save(page, "eight-step-finish");
        await clearHighlights(page);
        await context.close();
    }

    // 抢 5：中间显示（9）
    {
        const { context, page } = await openPage(browser, "/games/billiards/chinese-eight-ball/2", LANDSCAPE);
        await enterFullscreen(page);
        await highlight(page.getByTestId("chinese-eight-ball-max-games"), "最多 9 局", "bottom");
        await save(page, "eight-case-race");
        await context.close();
    }

    // ================= 追分 =================
    {
        const { context, page } = await openPage(browser, "/games/billiards/chase-score");
        await page.getByRole("button", { name: "创建追分球局" }).first().click();
        await page.waitForTimeout(400);
        const d = dialog(page);
        await d.getByLabel("甲方昵称").fill("小明");
        await d.getByLabel("乙方昵称").fill("小红");
        await blur(page);
        await highlight(d.getByRole("group").first(), "2 人还是 3 人");
        await highlight(d.locator('[data-guide="default-rules"]'), "默认就好，不用改", "bottom");
        await highlight(d.getByRole("button", { name: "创建并开始记分" }), "点这里");
        await shotRegion(page, "chase-step-create", [d], { pad: 0, padTop: 0, padBottom: 0 });
        await clearHighlights(page);

        const advancedButton = d.getByRole("button", { name: /高级设置/ });
        await advancedButton.click();
        await page.waitForTimeout(450);
        await d.getByRole("button", { name: "增减互补", exact: true }).click();
        await page.waitForTimeout(200);
        await blur(page);
        const modeBox = d.getByRole("button", { name: "增减互补", exact: true }).locator("xpath=../..");
        await modeBox.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.waitForTimeout(250);
        await highlight(modeBox, "按需要改", "top", "left");
        const multiplierBox = d.locator("label").filter({ hasText: "开启额外翻倍" }).locator("xpath=..");
        await shotRegion(page, "chase-feature-advanced", [modeBox, multiplierBox], { pad: 14, padTop: 26, padBottom: 10 });
        await clearHighlights(page);
        await context.close();
    }

    // 球局页（竖屏）：进入全屏 / 最近记分
    {
        const { context, page } = await openPage(browser, "/games/billiards/chase-score/2");
        const card = page.locator(".MuiPaper-root").filter({ hasText: "CHASE SCOREBOARD" }).first();
        await highlight(page.getByRole("button", { name: "进入全屏" }), "点这里", "bottom");
        await shotRegion(page, "chase-step-fullscreen", [page.getByRole("heading").first(), card], { pad: 10, padTop: 10, padBottom: 10 });
        await context.close();
    }
    {
        const { context, page } = await openPage(browser, "/games/billiards/chase-score/1");
        const recent = page.locator(".MuiPaper-root").filter({ hasText: "最近记分" }).first();
        await recent.evaluate((el) => el.scrollIntoView({ block: "start" }));
        await page.waitForTimeout(250);
        const box = await recent.boundingBox();
        await save(page, "chase-feature-recent", { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 330) });
        await context.close();
    }

    // 横屏记分台：三人互补
    {
        const { context, page } = await openPage(browser, "/games/billiards/chase-score/1", LANDSCAPE);
        await enterFullscreen(page);
        const board = page.getByTestId("chase-score-fullscreen-board");
        await save(page, "chase-overview");
        await highlight(board.getByRole("button", { name: "回退" }), "点错了点这里");
        await save(page, "chase-feature-undo");
        await clearHighlights(page);
        await context.close();
    }

    // 两人默认局：结束比赛（横屏）
    {
        const { context, page } = await openPage(browser, "/games/billiards/chase-score/2", LANDSCAPE);
        await enterFullscreen(page);
        await page.getByTestId("chase-score-fullscreen-board").getByRole("button", { name: "结束比赛" }).click();
        await page.waitForTimeout(300);
        await highlight(page.getByRole("dialog", { name: "结束比赛" }).getByRole("button", { name: "确定结束" }), "散场点这里", "bottom");
        await save(page, "chase-step-finish");
        await context.close();
    }

    // 记分弹窗：用高一点的横屏视口截完整弹窗
    const chaseDialogShot = async (gameId, name, scoreType, setup) => {
        const { context, page } = await openPage(browser, `/games/billiards/chase-score/${gameId}`, TALL_LANDSCAPE);
        await enterFullscreen(page);
        await page.getByTestId("chase-score-fullscreen-board").getByRole("button", { name: scoreType, exact: true }).click();
        await page.waitForTimeout(400);
        const d = dialog(page);
        await setup(d, page);
        await blur(page);
        await page.waitForTimeout(250);
        await shotRegion(page, name, [d], { pad: 0, padTop: 0, padBottom: 0 });
        await context.close();
    };
    const actorButton = (d, name) => d.getByRole("group").first().getByRole("button", { name });
    const opponentButton = (d, name) => d.locator("button:not(.MuiToggleButton-root)").filter({ hasText: name });
    const preview = (d) => d.getByText("本次预览").locator("xpath=..");

    await chaseDialogShot(2, "chase-step-score", "普胜", async (d) => {
        await actorButton(d, "小明").click();
        await highlight(actorButton(d, "小明"), "选是谁");
        await highlight(preview(d), "先核对再确定", "top", "left");
    });
    await chaseDialogShot(2, "chase-case-foul", "犯规", async (d) => {
        await actorButton(d, "小红").click();
        await highlight(preview(d), "只扣犯规的人", "top", "left");
    });
    await chaseDialogShot(1, "chase-case-zero-sum", "小金", async (d) => {
        await actorButton(d, "小明").click();
        await opponentButton(d, "小红").click();
        await opponentButton(d, "阿强").click();
        await highlight(opponentButton(d, "小红").locator("xpath=.."), "两个对手都选", "top", "left");
        await highlight(preview(d), "各出 7 分", "top", "left");
    });
    await chaseDialogShot(1, "chase-case-multiplier", "普胜", async (d) => {
        await actorButton(d, "小明").click();
        await opponentButton(d, "小红").click();
        await d.getByLabel("本轮自定义倍数").fill("2");
        await highlight(d.getByLabel("本轮自定义倍数").locator("xpath=ancestor::div[contains(@class,'MuiTextField-root')]"), "填倍数", "top", "left");
        await highlight(preview(d), "4 × 2 = 8", "top", "left");
    });

    // 手动改分弹窗
    {
        const { context, page } = await openPage(browser, "/games/billiards/chase-score/2", TALL_LANDSCAPE);
        await enterFullscreen(page);
        await page.getByTestId("chase-score-fullscreen-board").getByRole("button", { name: "手动修改" }).click();
        await page.waitForTimeout(400);
        const d = dialog(page);
        await d.getByLabel("修改后总分").fill("20");
        await blur(page);
        await highlight(d.getByLabel("修改后总分").locator("xpath=ancestor::div[contains(@class,'MuiTextField-root')]"), "直接填总分", "top", "left");
        await shotRegion(page, "chase-feature-manual", [d], { pad: 0, padTop: 0, padBottom: 0 });
        await context.close();
    }

    await browser.close();
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
