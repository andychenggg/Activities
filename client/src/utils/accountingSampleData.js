// 示例账本：引导插图与"创建示例活动"共用同一组数据，保证图上数字和真实结果一致。
// 总支出 1400，共 3.5 份，每份 400。
export const SAMPLE_ACTIVITY = {
    name: "周末自驾游（示例）",
    persons: [
        { name: "小明", weight: 1 },
        { name: "小红", weight: 1 },
        { name: "阿强", weight: 1 },
        { name: "阿杰", weight: 0.5, note: "只来一天" },
    ],
    expenses: [
        { payer: "小明", amount: 300, note: "油费" },
        { payer: "小红", amount: 600, note: "民宿" },
        { payer: "阿强", amount: 280, note: "烧烤晚餐" },
        { payer: "小明", amount: 220, note: "景区门票" },
    ],
    transfers: [
        { from: "阿杰", to: "小红", amount: 200 },
        { from: "阿强", to: "小明", amount: 120 },
    ],
};
