/*
 * 生成活动算账图文指南用的真实页面截图（client/public/guide/accounting/*.jpg）。
 *
 * 用法（先启动前端：cd client && npm run dev）：
 *   NODE_PATH=<含 playwright-core 的 node_modules> node client/scripts/capture-accounting-guide.cjs
 * 可选环境变量：
 *   GUIDE_BASE_URL  前端地址，默认 http://127.0.0.1:5173
 *   GUIDE_API_HOST  前端请求的 API 主机（.env.development 的 VITE_API_BASE），默认 127.0.0.1:3002
 *
 * 视口 390px（iPhone 宽度），截图即用户在手机上看到的样子。
 * 截图时拦截全部 API 请求返回示例数据：不登录、不读写任何数据库。
 * 示例数据与 src/utils/accountingSampleData.js 保持一致。
 * UI 改动后重新运行本脚本即可让指南截图与页面保持一致。
 */
const path = require("path");
const { chromium } = require("playwright-core");

const BASE_URL = process.env.GUIDE_BASE_URL || "http://127.0.0.1:5173";
const API_HOST = process.env.GUIDE_API_HOST || "127.0.0.1:3002";
const OUT_DIR = path.join(__dirname, "..", "public", "guide", "accounting");

const SAMPLE_PERSONS = [
    { id: 1, name: "小明", weight: 1 },
    { id: 2, name: "小红", weight: 1 },
    { id: 3, name: "阿强", weight: 1 },
    { id: 4, name: "阿杰", weight: 0.5 },
];
const SAMPLE_EXPENSES = [
    { id: 11, person_id: 1, amount: 300, note: "油费" },
    { id: 12, person_id: 2, amount: 600, note: "民宿" },
    { id: 13, person_id: 3, amount: 280, note: "烧烤晚餐" },
    { id: 14, person_id: 1, amount: 220, note: "景区门票" },
];

const ACTIVITIES = {
    // 完整示例账本
    1: { activity: { id: 1, name: "周末自驾游（示例）" }, persons: SAMPLE_PERSONS, expenses: SAMPLE_EXPENSES },
    // 刚加了 3 个人、还没记账
    2: {
        activity: { id: 2, name: "周末自驾游（示例）" },
        persons: SAMPLE_PERSONS.slice(0, 3).map((p) => ({ ...p, weight: 1 })),
        expenses: [],
    },
};

const statsOf = ({ persons, expenses }) => {
    const totalExpense = expenses.reduce((s, e) => s + e.amount, 0);
    const totalWeight = persons.reduce((s, p) => s + p.weight, 0) || 1;
    return {
        totalExpense,
        totalWeight,
        persons: persons.map((p) => {
            const spent = expenses.filter((e) => e.person_id === p.id).reduce((s, e) => s + e.amount, 0);
            const shouldPay = (totalExpense * p.weight) / totalWeight;
            return { person_id: p.id, name: p.name, weight: p.weight, total_spent: spent, should_pay: shouldPay, should_receive: spent - shouldPay };
        }),
    };
};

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
        if (p === "/configs") return json([{ id: 1, name: "自驾小队", persons: SAMPLE_PERSONS.map(({ name, weight }) => ({ name, weight })) }]);
        let m = p.match(/^\/activities\/(\d+)\/stats$/);
        if (m) return json(statsOf(ACTIVITIES[m[1]]));
        m = p.match(/^\/activities\/(\d+)$/);
        if (m) return json(ACTIVITIES[m[1]]);
        return json({});
    });
}

// 在元素外画一个橙色高亮框，可带一个小标签
async function highlight(locator, label, place = "top") {
    // 不调用 scrollIntoView：它会把横向滚动的表格滚走；遮罩按文档坐标定位，整页截图不受影响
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

const clearHighlights = (page) => page.evaluate(() => document.querySelectorAll(".guide-hl").forEach((el) => el.remove()));

const sectionByTitle = (page, title) => page
    .locator("div.MuiPaper-root")
    .filter({ has: page.locator("h4, h5, h6").filter({ hasText: new RegExp(`^\\s*${title}\\s*$`) }) })
    .first();

// 输入框聚焦会让表格横向滚动，截图前滚回最左并让输入框失焦
// （外层 Container 是 overflow-x: hidden，也会被聚焦滚动，所以全页面都要复位）
const resetScroll = (section) => section.evaluate(() => {
    if (document.activeElement) document.activeElement.blur();
    document.querySelectorAll("*").forEach((el) => { if (el.scrollLeft) el.scrollLeft = 0; });
});

async function shot(locator, name) {
    await locator.screenshot({ path: path.join(OUT_DIR, `${name}.jpg`), type: "jpeg", quality: 82 });
    console.log("saved", name);
}

// 只截几个元素的并集区域（含高亮框和标签），让插图紧凑
async function shotRegion(page, name, locators, { pad = 14, padTop = 32, padBottom = pad } = {}) {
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
    await page.screenshot({
        path: path.join(OUT_DIR, `${name}.jpg`),
        type: "jpeg",
        quality: 82,
        clip: { x: left, y: top, width: right - left, height: bottom - top },
    });
    console.log("saved", name);
}

// 先把区域滚进视口再画高亮（页面在内部容器滚动，高亮框按当前视口位置绘制）
async function prepare(page, section) {
    await section.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await resetScroll(section);
    await page.waitForTimeout(150);
}

async function openActivity(browser, id) {
    const context = await browser.newContext({ viewport: { width: 390, height: 1400 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await mockApi(page);
    await page.goto(`${BASE_URL}/accounting/activities/${id}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    return { context, page };
}

async function pickPayer(page, rowIndex, name) {
    const expense = sectionByTitle(page, "支出记录");
    await expense.getByRole("combobox").nth(rowIndex).click();
    await page.getByRole("option", { name, exact: true }).click();
}

async function fillEntry(page, rowIndex, { payer, amount, note }, pressEnter) {
    const expense = sectionByTitle(page, "支出记录");
    await pickPayer(page, rowIndex, payer);
    const amountInput = expense.locator("tbody tr").filter({ has: page.getByRole("combobox") }).nth(rowIndex).locator("input[type=number]");
    await amountInput.fill(String(amount));
    const noteInput = expense.locator("tbody tr").filter({ has: page.getByRole("combobox") }).nth(rowIndex).locator("textarea:not([aria-hidden]), input[type=text]").first();
    await noteInput.fill(note);
    if (pressEnter) {
        await amountInput.focus();
        await amountInput.press("Enter");
        await page.waitForTimeout(200);
    }
}

(async () => {
    const browser = await chromium.launch();

    // ---- 示例账本（完整数据）----
    {
        const { context, page } = await openActivity(browser, 1);

        // 按份数分摊：开关 + 阿杰的 0.5 份
        const people = sectionByTitle(page, "人员");
        await prepare(page, people);
        const weightSwitch = people.locator("label").filter({ hasText: "按份数分摊" });
        await highlight(weightSwitch, "高级设置");
        await highlight(people.locator("tbody tr").nth(3).locator("td").nth(1), "只来一天 0.5", "bottom");
        await shotRegion(page, "feature-weight", [weightSwitch, people.locator("table")], { padTop: 30 });
        await clearHighlights(page);

        // 结算卡片：查看最佳平账方案按钮
        const card = page.locator(".MuiCard-root").first();
        await prepare(page, card);
        const planButton = card.getByRole("button", { name: /最佳平账方案/ });
        await highlight(planButton, "点这里");
        await shotRegion(page, "step-settle", [card.locator(".MuiCardContent-root").first()], { pad: 0, padTop: 0, padBottom: 0 });
        await clearHighlights(page);

        // 最佳平账方案弹窗
        await planButton.click();
        await page.waitForTimeout(500);
        await shot(page.locator(".MuiDialog-paper").first(), "overview-transfer");
        await page.keyboard.press("Escape");
        await page.waitForTimeout(400);

        // 导出与共享
        const share = page.locator("div.MuiPaper-root").filter({ hasText: "导出与共享" }).last();
        await prepare(page, share);
        await highlight(share.getByRole("button", { name: "分享图片" }), "发到群里", "bottom");
        await highlight(share.getByRole("button", { name: /生成链接/ }), "免登录查看", "bottom");
        await shot(share, "feature-share");
        await clearHighlights(page);

        // 人员模板弹窗
        await prepare(page, people);
        await people.locator("button").filter({ hasText: "人员模板" }).click();
        await page.waitForTimeout(500);
        const templateDialog = page.locator(".MuiDialog-paper").first();
        await shotRegion(page, "feature-template", [templateDialog.locator(".MuiDialogTitle-root"), templateDialog.locator(".MuiAccordion-root").last()], { pad: 0, padTop: 0, padBottom: 20 });
        await page.keyboard.press("Escape");

        await context.close();
    }

    // ---- 新账本：加人、记账 ----
    {
        const { context, page } = await openActivity(browser, 2);

        const people = sectionByTitle(page, "人员");
        await people.getByLabel("新成员姓名").fill("阿杰");
        await prepare(page, people);
        const addButton = people.getByRole("button", { name: "添加" });
        await highlight(addButton, "输入名字，点添加");
        await shotRegion(page, "step-people", [people.locator("table")], { padTop: 8 });
        await clearHighlights(page);

        const expense = sectionByTitle(page, "支出记录");
        const entryRows = expense.locator("tbody tr").filter({ has: page.getByRole("combobox") });
        await fillEntry(page, 0, { payer: "小明", amount: 300, note: "油费" }, false);
        await prepare(page, expense);
        await highlight(entryRows.first(), "谁付的 · 多少钱 · 买了什么", "bottom");
        await shotRegion(page, "step-expense", [entryRows.first()], { padTop: 10, padBottom: 32 });
        await clearHighlights(page);

        // 一次记多笔：回车加行
        await fillEntry(page, 0, { payer: "小明", amount: 300, note: "油费" }, true);
        await fillEntry(page, 1, { payer: "小红", amount: 600, note: "民宿" }, true);
        await fillEntry(page, 2, { payer: "阿强", amount: 280, note: "烧烤晚餐" }, false);
        await prepare(page, expense);
        await highlight(entryRows.nth(1).locator("input[type=number]"), "按回车加一行");
        await highlight(expense.getByRole("button", { name: "提交" }), "一起提交");
        await shotRegion(page, "feature-batch", [entryRows.first(), entryRows.last()], { padTop: 16 });

        await context.close();
    }

    await browser.close();
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
