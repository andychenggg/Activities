// 来源白名单：CORS 只放行可信前端；跨站写请求在进入路由前拒绝（CSRF 防线）。

const PRODUCTION_ORIGINS = ['https://www.flowbyte.page'];
const DEV_PORTS = [5173, 5174, 5175, 5176, 5177, 5178, 5179];
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function defaultAllowedOrigins(nodeEnv) {
    if (nodeEnv === 'production') return PRODUCTION_ORIGINS;
    return DEV_PORTS.flatMap(port => [`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
}

function parseAllowedOrigins(env = process.env) {
    const raw = typeof env.SCOREHUB_ALLOWED_ORIGINS === 'string' ? env.SCOREHUB_ALLOWED_ORIGINS.trim() : '';
    const list = raw
        ? raw.split(',').map(item => item.trim().replace(/\/+$/, '')).filter(Boolean)
        : defaultAllowedOrigins(env.NODE_ENV);
    return new Set(list);
}

// Nginx 以 `proxy_set_header Host $host` 反代时 Host 不带端口，此时只比较主机名
function isSameOrigin(origin, host) {
    if (!host) return false;
    try {
        const url = new URL(origin);
        if (url.host === host) return true;
        return !host.includes(':') && url.hostname === host;
    } catch {
        return false;
    }
}

function createOriginPolicy(env = process.env) {
    const allowed = parseAllowedOrigins(env);

    const corsOptions = {
        origin: (origin, callback) => callback(null, Boolean(origin) && allowed.has(origin)),
        credentials: true,
    };

    // 浏览器跨站写请求一定带 Origin；没有 Origin 的多为同源旧浏览器或非浏览器客户端，放行。
    const requireTrustedOrigin = (req, res, next) => {
        if (SAFE_METHODS.has(req.method)) return next();
        const origin = req.get('origin');
        if (!origin || allowed.has(origin) || isSameOrigin(origin, req.get('host'))) return next();
        return res.status(403).json({ error: '请求来源不受信任' });
    };

    return { allowed, corsOptions, requireTrustedOrigin };
}

module.exports = { createOriginPolicy, isSameOrigin, parseAllowedOrigins };
