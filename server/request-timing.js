// 慢请求日志：只记录方法、路由模板、状态码和耗时，不记录原始 URL。
// 公开/游客接口的路径里带邀请令牌，原始 URL 不能进日志。
const DEFAULT_SLOW_REQUEST_MS = 500;

function resolveThreshold(value) {
    if (value === undefined || value === null || value === '') return DEFAULT_SLOW_REQUEST_MS;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_SLOW_REQUEST_MS;
}

function routeTemplate(req) {
    if (req.route && req.route.path) {
        const routePath = Array.isArray(req.route.path) ? req.route.path.join('|') : String(req.route.path);
        return `${req.baseUrl || ''}${routePath}`;
    }
    return '(unmatched)';
}

function createSlowRequestLogger({
    thresholdMs = resolveThreshold(process.env.SCOREHUB_SLOW_REQUEST_MS),
    log = line => console.warn(line),
    now = () => process.hrtime.bigint(),
} = {}) {
    return function slowRequestLogger(req, res, next) {
        const startedAt = now();
        res.on('finish', () => {
            const durationMs = Number(now() - startedAt) / 1e6;
            if (durationMs < thresholdMs) return;
            log(JSON.stringify({
                type: 'slow_request',
                method: req.method,
                route: routeTemplate(req),
                status: res.statusCode,
                durationMs: Math.round(durationMs),
            }));
        });
        next();
    };
}

module.exports = { DEFAULT_SLOW_REQUEST_MS, createSlowRequestLogger, resolveThreshold, routeTemplate };
