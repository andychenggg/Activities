export const createDefaultChineseEightBallForm = () => ({
    name: `中式八球 · ${new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).format(new Date()).replaceAll("/", "-").replace(", ", " ")}`,
    playerOneName: "甲方",
    playerTwoName: "乙方",
    normalScore: 1,
    breakAndRunScore: 1,
    comeFromBehindScore: 1,
    endMode: "none",
    raceTarget: "",
});

export const formFromChineseEightBallGame = (game) => ({
    name: game.name,
    playerOneName: game.player_one_name,
    playerTwoName: game.player_two_name,
    normalScore: game.normal_score,
    breakAndRunScore: game.break_and_run_score,
    comeFromBehindScore: game.come_from_behind_score,
    endMode: game.end_mode,
    raceTarget: game.race_target || "",
});

const hasText = (value) => typeof value === "string" && value.trim().length > 0;
const isPositiveInteger = (value) => {
    if (value === "" || value === null || value === undefined) return false;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0;
};

export const validateChineseEightBallForm = (form) => {
    const errors = {};
    if (!hasText(form.name)) errors.name = "请输入球局名称";
    else if (Array.from(form.name.trim()).length > 50) errors.name = "球局名称不能超过 50 个字符";

    if (!hasText(form.playerOneName)) errors.playerOneName = "请输入甲方昵称";
    else if (Array.from(form.playerOneName.trim()).length > 20) errors.playerOneName = "甲方昵称不能超过 20 个字符";
    if (!hasText(form.playerTwoName)) errors.playerTwoName = "请输入乙方昵称";
    else if (Array.from(form.playerTwoName.trim()).length > 20) errors.playerTwoName = "乙方昵称不能超过 20 个字符";
    if (hasText(form.playerOneName) && hasText(form.playerTwoName) && form.playerOneName.trim().toLocaleLowerCase("zh-CN") === form.playerTwoName.trim().toLocaleLowerCase("zh-CN")) {
        errors.playerTwoName = "双方昵称不能相同";
    }

    [
        ["normalScore", "普胜"],
        ["breakAndRunScore", "炸清"],
        ["comeFromBehindScore", "接清"],
    ].forEach(([key, label]) => {
        if (!isPositiveInteger(form[key])) errors[key] = `${label}必须为正整数`;
    });
    if (form.endMode === "race_to_score" && !isPositiveInteger(form.raceTarget)) {
        errors.raceTarget = "抢分目标必须为正整数";
    }
    return errors;
};

export const CHINESE_EIGHT_BALL_RULE_KEYS = ["normalScore", "breakAndRunScore", "comeFromBehindScore", "endMode", "raceTarget"];

export const isDefaultChineseEightBallRules = (form) => {
    const defaults = createDefaultChineseEightBallForm();
    return CHINESE_EIGHT_BALL_RULE_KEYS.every(key => String(form[key] ?? "") === String(defaults[key] ?? ""));
};

/** 一句话说明当前规则，建局弹窗的规则卡与指南共用 */
export const describeChineseEightBallRules = (form) => {
    const normal = Number(form.normalScore) || "?";
    const breakAndRun = Number(form.breakAndRunScore) || "?";
    const comeFromBehind = Number(form.comeFromBehindScore) || "?";
    const sameScore = normal === breakAndRun && normal === comeFromBehind;
    const scoreText = sameScore
        ? `每赢一局记 ${normal} 分（普胜、炸清、接清都一样${normal === 1 ? "，等于直接数局数" : ""}）`
        : `普胜 ${normal} 分、炸清 ${breakAndRun} 分、接清 ${comeFromBehind} 分`;
    const target = Number(form.raceTarget);
    const endText = form.endMode === "race_to_score"
        ? (Number.isSafeInteger(target) && target > 0 ? `抢 ${target} 分：谁先到 ${target} 分自动结束（最多 ${target * 2 - 1} 局）` : "抢分：先到目标分自动结束")
        : "不设结束条件，打到散场点「结束比赛」";
    return `${scoreText}；${endText}。`;
};
