// 线上德扑电脑玩家（占位：被动策略，第 5 步替换为三档策略）。
// 输入只能是该座位的裁剪视图（buildSeatView），拿不到牌堆和他人底牌。
const BOT_LEVELS = ['easy', 'normal', 'hard'];

function decideBotAction({ view }) {
    const legal = view.legal_actions;
    if (!legal) return null;
    if (legal.can_check) return { type: 'check' };
    if (legal.call_amount <= view.big_blind * 2) return { type: 'call' };
    return { type: 'fold' };
}

module.exports = { BOT_LEVELS, decideBotAction };
