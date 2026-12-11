// 线上德扑牌桌共用的文案与格式化
export const numberText = (value) => new Intl.NumberFormat("zh-CN").format(Number(value || 0));
export const signedText = (value) => `${Number(value) > 0 ? "+" : ""}${numberText(value)}`;
export const BOT_LEVEL_LABELS = { easy: "简单", normal: "普通", hard: "困难" };
export const BOT_LEVEL_HINTS = { easy: "只看自己牌力", normal: "再算底池赔率和位置", hard: "再看对手习惯、模拟胜率" };
export const STREET_LABELS = { preflop: "翻牌前", flop: "翻牌", turn: "转牌", river: "河牌", complete: "本手结束" };
// 玩法：短牌复用 small_blind 存前注、big_blind 存按钮盲
export const isShortDeck = (game) => game?.game_variant === "short_deck";
export const VARIANT_LABELS = { holdem: "标准", short_deck: "短牌" };
export function stakesText(game) {
    return isShortDeck(game)
        ? `前注 ${numberText(game.small_blind)} · 按钮盲 ${numberText(game.big_blind)}`
        : `盲注 ${numberText(game.small_blind)}/${numberText(game.big_blind)}`;
}
export const ACTION_LABELS = {
    small_blind: "小盲", big_blind: "大盲", ante: "前注", button_blind: "按钮盲", fold: "弃牌", check: "过牌", call: "跟注",
    bet: "下注", raise: "加注到", all_in: "全下", uncalled_return: "退回未被跟注",
};

const actionAmount = (action) => (["bet", "raise", "all_in"].includes(action.type) ? action.to : action.amount);

// 座位旁的行动气泡
export function actionBubble(action) {
    const amount = actionAmount(action);
    const text = action.type === "fold" ? "弃牌"
        : action.type === "check" ? "过牌"
        : `${ACTION_LABELS[action.type] || action.type}${amount ? ` ${numberText(amount)}` : ""}`;
    const tone = {
        fold: ["rgba(0,0,0,.55)", "#fca5a5"],
        check: ["rgba(255,255,255,.9)", "#0f3d3a"],
        call: ["#bbf7d0", "#14532d"],
        bet: ["#fde68a", "#713f12"],
        raise: ["#fdba74", "#7c2d12"],
        all_in: ["#ef4444", "#fff"],
        small_blind: ["rgba(255,255,255,.75)", "#1e3a8a"],
        big_blind: ["rgba(255,255,255,.75)", "#1e3a8a"],
        button_blind: ["rgba(255,255,255,.75)", "#1e3a8a"],
    }[action.type] || ["rgba(255,255,255,.85)", "#0f3d3a"];
    return { text: action.auto ? `${text}·${action.auto === "timeout" ? "超时" : "暂离"}` : text, bg: tone[0], fg: tone[1] };
}

export function describeAction(action, seatName) {
    const label = ACTION_LABELS[action.type] || action.type;
    const amount = actionAmount(action);
    const auto = action.auto === "timeout" ? "（超时自动）" : action.auto === "away" ? "（暂离自动）" : "";
    return `${seatName} ${label}${amount ? ` ${numberText(amount)}` : ""}${auto}`;
}
