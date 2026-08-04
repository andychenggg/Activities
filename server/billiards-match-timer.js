function toNonNegativeInteger(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) && number >= 0 ? number : 0;
}

function toStartedAt(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function timerSnapshot(game) {
    return {
        elapsed_ms: toNonNegativeInteger(game?.timer_elapsed_ms),
        started_at_ms: toStartedAt(game?.timer_started_at_ms),
        running: toStartedAt(game?.timer_started_at_ms) !== null,
    };
}

function freezeTimer(game, now = Date.now()) {
    const timer = timerSnapshot(game);
    if (!timer.running) return { elapsedMs: timer.elapsed_ms, changed: false };
    const safeNow = Number.isSafeInteger(now) && now > 0 ? now : Date.now();
    const runningMs = Math.max(0, safeNow - timer.started_at_ms);
    return {
        elapsedMs: timer.elapsed_ms + runningMs,
        changed: true,
    };
}

module.exports = { freezeTimer, timerSnapshot };
