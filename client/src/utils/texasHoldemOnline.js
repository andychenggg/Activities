// 线上德扑页面共用：轮询间隔与 409 自动重试判断

// 轮到自己时加快轮询；线上桌其余时间 1.5 秒（电脑行动、超时与下一手都靠轮询推进）
export function pollIntervalFor(snapshot) {
    const hand = snapshot?.online?.hand;
    if (hand && snapshot.actor_seat_id && hand.current_seat_id === snapshot.actor_seat_id) return 1000;
    return 1500;
}

// 409（revision 已变化）后是否可以用新 revision 自动重试：
// 行动命令只在“还是同一手、没有新动作、仍轮到自己”时重试，其余命令重试一次
export function canRetryAfterConflict(commandName, before, fresh) {
    if (!fresh?.online) return false;
    if (commandName !== "act") return true;
    const a = before?.online?.hand;
    const b = fresh.online.hand;
    return Boolean(a && b && a.hand_id === b.hand_id && a.actions.length === b.actions.length && b.current_seat_id === fresh.actor_seat_id);
}
