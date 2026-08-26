const EXPORT_WIDTH = 1080;
const EXPORT_SCALE = 2;

const scoreText = (value) => new Intl.NumberFormat("zh-CN").format(Number(value || 0));
const escapeXml = (value) => String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
}[character]));

async function toDataUrl(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("素材加载失败");
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

function text(value, x, y, size, color, weight = 400, anchor = "start") {
    return `<text x="${x}" y="${y}" fill="${color}" font-family="Inter, PingFang SC, Arial, sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${escapeXml(value)}</text>`;
}

function roundedRect(x, y, width, height, fill, radius = 24, stroke = "none") {
    return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" stroke="${stroke}"/>`;
}

export async function createDouDizhuSummaryImage({ detail, personas, springImage }) {
    const personaImages = await Promise.all(personas.map(async persona => {
        try { return await toDataUrl(persona.image); } catch { return ""; }
    }));
    let springData = "";
    try { springData = await toDataUrl(springImage); } catch { /* decorative asset is optional */ }

    const { game, summary, overall } = detail;
    const height = 570 + summary.length * 250;
    const parts = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${EXPORT_WIDTH}" height="${height}" viewBox="0 0 ${EXPORT_WIDTH} ${height}">`,
        "<defs><linearGradient id=\"hero\" x1=\"0\" x2=\"1\" y1=\"0\" y2=\"1\"><stop stop-color=\"#163556\"/><stop offset=\"1\" stop-color=\"#0d766f\"/></linearGradient></defs>",
        `<rect width="${EXPORT_WIDTH}" height="${height}" fill="#f4f8fa"/>`,
        roundedRect(34, 34, EXPORT_WIDTH - 68, 286, "url(#hero)", 30),
        text("DOU DIZHU SCOREBOARD", 78, 96, 18, "#a9f0df", 800),
        text(game.name, 78, 156, 42, "#ffffff", 900),
        text(`${overall.round_count} 把 · ${game.score_mode === "zero_sum" ? "三人互补记分" : "胜方只加分"}`, 78, 202, 22, "#c8dde7", 700),
        text(`炸弹 ${overall.total_bombs} 次 · 额外翻倍 ${overall.total_extra_doubles} 次 · 春天 ${overall.spring_count} 次 · 反春天 ${overall.reverse_spring_count} 次`, 78, 242, 21, "#c8dde7", 600),
        text(`最高结算单价 ${scoreText(overall.highest_unit_score)} 分`, 78, 280, 21, "#ffe6a9", 800),
        roundedRect(34, 350, EXPORT_WIDTH - 68, 154, "#ffffff", 26, "#dbe7ea"),
        text("最终积分榜", 76, 408, 26, "#163556", 900),
        text("初始积分", 638, 408, 18, "#6b7e8e", 800, "middle"),
        text("净变动", 792, 408, 18, "#6b7e8e", 800, "middle"),
        text("当前积分", 958, 408, 18, "#6b7e8e", 800, "middle"),
    ];
    if (springData) parts.push(`<image href="${springData}" x="795" y="36" width="238" height="238" preserveAspectRatio="xMidYMid meet"/>`);

    summary.forEach((item, index) => {
        const y = 530 + index * 250;
        const persona = personas[index];
        const image = personaImages[index];
        const accent = ["#dd7b24", "#177dff", "#0d9488"][index] || "#66758a";
        parts.push(roundedRect(34, y, EXPORT_WIDTH - 68, 208, "#ffffff", 26, "#dbe7ea"));
        parts.push(roundedRect(58, y + 25, 146, 158, `${accent}18`, 20));
        if (image) parts.push(`<image href="${image}" x="64" y="${y + 14}" width="138" height="180" preserveAspectRatio="xMidYMax meet"/>`);
        parts.push(
            text(`#${item.rank}`, 236, y + 72, 22, accent, 900),
            text(item.name, 236, y + 121, 34, "#102033", 900),
            text(`${persona.title} · ${persona.quote}`, 236, y + 161, 17, "#66758a", 600),
            text(scoreText(item.initial_score), 638, y + 113, 30, "#33445a", 800, "middle"),
            text(`${item.total_change > 0 ? "+" : ""}${scoreText(item.total_change)}`, 792, y + 113, 30, item.total_change >= 0 ? "#197444" : "#c13f31", 900, "middle"),
            text(scoreText(item.current_score), 958, y + 113, 34, "#102033", 900, "middle"),
            text(`地主胜 ${item.landlord_wins} · 农民胜 ${item.farmer_wins} · 炸弹 ${item.bomb_count} · 额外翻倍 ${item.extra_double_count}`, 792, y + 155, 17, "#66758a", 700, "middle"),
        );
    });
    parts.push(text("ScoreHub · 线下斗地主记分", EXPORT_WIDTH / 2, height - 30, 16, "#8491a3", 700, "middle"), "</svg>");
    const svg = parts.join("");
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    try {
        const image = await new Promise((resolve, reject) => {
            const element = new Image();
            element.onload = () => resolve(element);
            element.onerror = reject;
            element.src = url;
        });
        const canvas = document.createElement("canvas");
        canvas.width = EXPORT_WIDTH * EXPORT_SCALE;
        canvas.height = height * EXPORT_SCALE;
        const context = canvas.getContext("2d");
        context.scale(EXPORT_SCALE, EXPORT_SCALE);
        context.drawImage(image, 0, 0, EXPORT_WIDTH, height);
        return await new Promise((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error("战绩图生成失败")), "image/png"));
    } finally {
        URL.revokeObjectURL(url);
    }
}

export function downloadDouDizhuSummaryImage(blob, gameName) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${gameName.replace(/[\\/:*?"<>|]/g, "-")}战绩.png`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
