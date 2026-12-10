import { siteInfo } from "../../config/siteInfo";
import BilliardsGuide from "./GuideParts";

const CONTENT = {
    intro: [
        `我是 ${siteInfo.author.name}，做了这个中式八球记分工具：两个人打黑八时，手机横放在台边当记分牌。`,
        "每局打完点两下（赢的类型、谁赢），比分、炸清接清次数和比赛用时就都记好了。无需下载，手机浏览器打开即用。",
    ],
    overview: {
        image: "eight-overview",
        alt: "中式八球横屏记分台：左右双方比分、中间计时、底部按钮",
        caption: "横屏记分台：左右是双方比分和普胜/炸清/接清次数，中间是比赛用时",
    },
    fit: {
        good: "两个人约球打中式八球（黑八），想有个大字号的记分牌：记每局输赢、炸清接清各几次、打了多久；或者约好“抢 7”“抢 15”，到分自动结束。",
        bad: "三个人以上轮流打、或者打 9 球追分（请用「追分记分」）；需要判犯规、判进球的裁判功能（这里只记结果，不判规则）。",
    },
    steps: [
        { title: "建局，填上双方名字", text: "规则用默认就行：每赢一局记 1 分，打到散场为止。直接点「创建并开始记分」。", image: "eight-step-create" },
        { title: "手机横过来，点「进入全屏」", text: "进入球局后点右上角「进入全屏」，手机横放在台边，双方都能看到比分。", image: "eight-step-fullscreen" },
        { title: "每局打完：点类型，再点谁赢", text: "点底部绿色的「普胜」「炸清」或「接清」，弹出对应的记分框（例如「炸清记分」），点赢的一方，再点「确定」。", image: "eight-step-score", wide: true },
        { title: "散场点「结束比赛」", text: "计时停止、自动退出全屏，球局列表里显示最终比分；之后还能重新开启接着打。", image: "eight-step-finish", wide: true },
    ],
    ruleIntro: "各球房打法不同，下面是能调的规则。没特别约定就用默认，建局时一个都不用改：",
    ruleGroups: [
        {
            name: "三种赢法",
            items: [
                ["普胜", "最常见", "正常打进黑 8 赢下这一局。"],
                ["炸清", "开球方一杆清台", "开球后一杆没停，把自己的球和黑 8 全部打完。"],
                ["接清", "上手一杆清台", "对手开球后，你第一次上手就一杆清台。"],
            ],
        },
        {
            name: "每次得分",
            items: [
                ["都记 1 分", "默认 · 只数局数", "比分就是各自赢了几局，炸清、接清另外统计次数。"],
                ["炸清 / 接清多算分", "有奖励约定", "例如约好炸清算 2 分，就把炸清改成 2，比分自动按 2 分加。"],
            ],
        },
        {
            name: "结束判定",
            items: [
                ["无", "默认 · 约球练习", "比分一直累加，打到散场手动点「结束比赛」。"],
                ["抢分", "约好抢几局", "填抢分目标 N，谁先到 N 分谁赢，到分自动结束；记分台中间显示最多要打 2N−1 局。"],
            ],
            note: "球局名称、三种得分、结束判定都在建局时的「高级设置」里，不改就是默认；开打后也能在「球局设置」里改。",
        },
    ],
    defaultSteps: [
        "每局打完，按这局怎么赢的点「普胜」「炸清」或「接清」。",
        "在弹窗里点赢的一方，赢家加 1 分（三种赢法默认都是 1 分）。",
        "记分台同时给赢家的对应类型加 1 次，比分下方能看到各赢了几次炸清、接清。",
        "不设结束条件：想停的时候点「结束比赛」，最终比分就是双方各赢的局数。",
    ],
    defaultNote: "每条记录保存当时的分值。中途把炸清从 1 改成 2，只影响之后的炸清，前面已记的不会重算。",
    cases: [
        { title: "约好“抢 5”", text: "建局时在高级设置里选「抢分」、填 5。记分台中间显示（9），表示最多打 9 局；任一方到 5 分自动结束。", image: "eight-case-race", wide: true },
        { title: "点错了一方", text: "点底部「回退」，撤销最近一次记分，比分和次数一起退回去。", image: "eight-case-undo", wide: true },
    ],
    features: [
        {
            title: "直接改比分",
            text: "中途才开始记、或者比分对不上？「手动修改」直接输入某一方的总分，整次修改也能回退。",
            where: "全屏记分台 → 底部「手动修改」",
            image: "eight-feature-manual",
            wide: true,
        },
        {
            title: "比赛计时",
            text: "点「启动计时」开始计时，休息时「停止计时」；刷新页面、换手机打开都不会丢。",
            where: "全屏记分台 → 底部「启动计时」/「停止计时」",
            image: "eight-feature-timer",
            wide: true,
        },
        {
            title: "结束后还能接着打",
            text: "比赛结束（手动或抢分到分）后，点右上角的重新开启按钮，就能继续记分或回退。",
            where: "球局页 → 右上角圆形箭头（重新开启）",
            image: "eight-feature-reopen",
        },
        {
            title: "规则不一样？用高级设置",
            text: "改球局名称、炸清接清多算分、抢分目标，建局时一次设好；不改就是默认。",
            where: "创建新局 → 高级设置",
            image: "eight-feature-advanced",
        },
    ],
    cta: "现在就建一局",
    feedbackSubject: "中式八球记分建议",
};

export default function EightBallGuide({ open, onToggle, onCreate }) {
    return <BilliardsGuide open={open} onToggle={onToggle} onCreate={onCreate} accent="#087463" tint="#e1f1eb" title="中式八球记分指南" content={CONTENT} />;
}
