import { siteInfo } from "../config/siteInfo";

const EXPORT_WIDTH = 1080;
const EXPORT_SCALE = 2;
const FONT_FAMILY = "'Noto Sans SC', 'Microsoft YaHei', Arial, sans-serif";

const escapeXml = (value) => String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

const numberValue = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const formatAmount = (value) => `￥${numberValue(value).toFixed(2)}`;

const truncate = (value, maxLength) => {
    const text = String(value ?? "");
    return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
};

const text = (value, x, y, size, fill = "#102033", weight = 400, extra = "") => (
    `<text x="${x}" y="${y}" fill="${fill}" font-family="${FONT_FAMILY}" font-size="${size}px" font-weight="${weight}" ${extra}>${escapeXml(value)}</text>`
);

const roundedRect = (x, y, width, height, fill, stroke = "none", radius = 20) => (
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" stroke="${stroke}"/>`
);

export function buildAccountingShareSvg({ activity, persons = [], expenses = [], stats, transferPlan = [] }) {
    const totalExpense = numberValue(stats?.totalExpense) || expenses.reduce((sum, expense) => sum + numberValue(expense.amount), 0);
    const peopleById = new Map(persons.map((person) => [person.id, person.name]));
    const transferHeight = transferPlan.length ? 136 + transferPlan.length * 86 : 214;
    const detailHeight = expenses.length ? 198 + expenses.length * 74 : 230;
    const summaryHeight = 380;
    const footerHeight = 100;
    const height = summaryHeight + transferHeight + detailHeight + footerHeight;
    const parts = [];

    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${EXPORT_WIDTH}" height="${height}" viewBox="0 0 ${EXPORT_WIDTH} ${height}">`);
    parts.push(`<defs><linearGradient id="hero" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0b1220"/><stop offset="58%" stop-color="#12326f"/><stop offset="100%" stop-color="#177dff"/></linearGradient></defs>`);
    parts.push(`<rect width="${EXPORT_WIDTH}" height="${height}" fill="#f5f8fc"/>`);

    parts.push(roundedRect(32, 32, EXPORT_WIDTH - 64, summaryHeight - 56, "url(#hero)", "none", 30));
    parts.push(text("活动账本结算单", 72, 96, 24, "#b9d8ff", 800));
    parts.push(text(truncate(activity?.name || "未命名活动", 28), 72, 158, 48, "#ffffff", 900));
    parts.push(text(`${persons.length} 位参与人 · ${expenses.length} 笔支出`, 74, 198, 20, "#d9e8ff", 500));

    const cardY = 242;
    const cardWidth = 298;
    const cardGap = 20;
    [
        ["总支出", formatAmount(totalExpense), "#c9e4ff"],
        ["平账转账", `${transferPlan.length} 笔`, "#c5f5e4"],
        ["账目状态", transferPlan.length ? "待结算" : "已结清", transferPlan.length ? "#ffe2b7" : "#c5f5e4"],
    ].forEach(([label, value, color], index) => {
        const x = 72 + index * (cardWidth + cardGap);
        parts.push(roundedRect(x, cardY, cardWidth, 94, "rgba(255,255,255,0.12)", "rgba(255,255,255,0.16)", 18));
        parts.push(text(label, x + 20, cardY + 32, 16, "#d5e4fb", 700));
        parts.push(text(value, x + 20, cardY + 70, 26, color, 900));
    });

    let cursorY = summaryHeight;
    parts.push(roundedRect(32, cursorY, EXPORT_WIDTH - 64, transferHeight - 20, "#ffffff", "#dce6f1", 24));
    parts.push(text("平账方案", 68, cursorY + 56, 28, "#102033", 900));
    parts.push(text(transferPlan.length ? "按以下顺序转账即可完成结算" : "当前没有需要执行的转账", 68, cursorY + 88, 17, "#66758a", 500));

    if (transferPlan.length === 0) {
        parts.push(roundedRect(68, cursorY + 122, EXPORT_WIDTH - 136, 72, "#effaf4", "#c7ead7", 16));
        parts.push(text("✓ 所有账目已经结清", 94, cursorY + 168, 22, "#188565", 800));
    } else {
        transferPlan.forEach((transfer, index) => {
            const rowY = cursorY + 112 + index * 86;
            parts.push(roundedRect(68, rowY, EXPORT_WIDTH - 136, 70, index % 2 ? "#f8fbff" : "#eef6ff", "#dfeaf5", 14));
            parts.push(text(`第 ${index + 1} 笔`, 92, rowY + 26, 14, "#8491a3", 800));
            parts.push(text(truncate(transfer.from, 12), 92, rowY + 54, 21, "#c5535d", 900));
            parts.push(text("→", 468, rowY + 50, 26, "#8491a3", 800, `text-anchor="middle"`));
            parts.push(text(truncate(transfer.to, 12), 520, rowY + 54, 21, "#188565", 900));
            parts.push(text(formatAmount(transfer.amount), EXPORT_WIDTH - 94, rowY + 52, 23, "#177dff", 900, `text-anchor="end"`));
        });
    }

    cursorY += transferHeight;
    parts.push(roundedRect(32, cursorY, EXPORT_WIDTH - 64, detailHeight - 20, "#ffffff", "#dce6f1", 24));
    parts.push(text("支出明细", 68, cursorY + 56, 28, "#102033", 900));
    parts.push(text("记录本次活动中的所有付款", 68, cursorY + 88, 17, "#66758a", 500));

    const tableY = cursorY + 112;
    parts.push(roundedRect(68, tableY, EXPORT_WIDTH - 136, 46, "#f0f5fa", "none", 10));
    parts.push(text("付款人", 92, tableY + 30, 15, "#40516a", 800));
    parts.push(text("金额", 400, tableY + 30, 15, "#40516a", 800));
    parts.push(text("备注", 590, tableY + 30, 15, "#40516a", 800));

    if (expenses.length === 0) {
        parts.push(text("暂无支出记录", 92, tableY + 94, 18, "#8491a3", 500));
    } else {
        expenses.forEach((expense, index) => {
            const rowY = tableY + 46 + index * 74;
            if (index % 2 === 0) parts.push(`<rect x="68" y="${rowY}" width="${EXPORT_WIDTH - 136}" height="74" fill="#fbfdff"/>`);
            parts.push(text(truncate(peopleById.get(expense.person_id) || "未知人员", 16), 92, rowY + 44, 18, "#102033", 800));
            parts.push(text(formatAmount(expense.amount), 400, rowY + 44, 18, "#d34c55", 900));
            parts.push(text(truncate(expense.note || "无备注", 34), 590, rowY + 44, 17, "#66758a", 500));
        });
    }

    cursorY += detailHeight;
    parts.push(text("导出时间：", 68, cursorY + 40, 15, "#8491a3", 500));
    parts.push(text(new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" }).format(new Date()), 150, cursorY + 40, 15, "#8491a3", 500));
    parts.push(text("本图片由 ScoreHub 活动账本生成，仅供账目核对。", 68, cursorY + 70, 15, "#9aa8b8", 500));
    parts.push(text(siteInfo.siteUrl, EXPORT_WIDTH - 68, cursorY + 40, 15, "#177dff", 700, 'text-anchor="end"'));
    parts.push(text(`作者 GitHub @${siteInfo.author.name}`, EXPORT_WIDTH - 68, cursorY + 70, 15, "#9aa8b8", 500, 'text-anchor="end"'));
    parts.push("</svg>");

    return { svg: parts.join(""), width: EXPORT_WIDTH, height };
}

export async function createAccountingShareImage(data) {
    const { svg, width, height } = buildAccountingShareSvg(data);
    const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const svgUrl = URL.createObjectURL(svgBlob);

    try {
        const image = new Image();
        image.decoding = "async";
        await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(new Error("导出图片渲染失败"));
            image.src = svgUrl;
        });

        const canvas = document.createElement("canvas");
        canvas.width = width * EXPORT_SCALE;
        canvas.height = height * EXPORT_SCALE;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("当前浏览器不支持图片导出");
        context.scale(EXPORT_SCALE, EXPORT_SCALE);
        context.drawImage(image, 0, 0, width, height);

        const blob = await new Promise((resolve, reject) => {
            canvas.toBlob((result) => {
                if (result) resolve(result);
                else reject(new Error("图片生成失败"));
            }, "image/png");
        });

        const safeName = String(data.activity?.name || "活动账本")
            .replace(/[\\/:*?"<>|]/g, "-")
            .slice(0, 60) || "活动账本";
        return {
            blob,
            file: new File([blob], `${safeName}-结算单.png`, { type: "image/png" }),
        };
    } finally {
        URL.revokeObjectURL(svgUrl);
    }
}

export function downloadAccountingShareImage(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
}
