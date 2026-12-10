# 安全加固：登录限流、来源白名单、安全响应头、登录时序与依赖清理

负责：Claude
工作区：`.claude/worktrees/project-security-assessment-063371`（分支 `claude/project-security-assessment-063371`）
计划改动：`server/security.js`（新增）、`server/app.js`、`server/server.Dockerfile`、`server/package.json`、`server/package-lock.json`、`server/test/security.test.js`（新增）、`release-sh/nginx/flowbyte.page.conf`、`client/src/pages/Login.jsx`、`docs/DEVELOPER.md`、`CLAUDE.md`

状态：已完成并发布生产（release `20261210091300-91f92052a7d4`）

## 目标

1. 登录限流：Nginx 对 `/api/login` 与 `/api/me/password` 按 IP 限流，超限返回 JSON 429，登录页给出明确提示。
2. 来源白名单：CORS 只对白名单来源返回跨域头；写请求（非 GET/HEAD/OPTIONS）带 `Origin` 且既非同源也不在白名单时直接 403，作为 CSRF 防线。
3. 安全响应头：主站 HTTPS 加 HSTS、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy` 和最小 CSP（`frame-ancestors`/`object-src`/`base-uri`）。
4. 登录时序：用户名不存在时也做一次 bcrypt 比较，消除用户名枚举的时间差。
5. 移除未使用的 `sqlite3` 依赖。

## 非目标

- 不做完整 `script-src`/`style-src` CSP（MUI 内联样式需逐项验证，另立待办）。
- 不做账户级锁定、验证码。
- 不改数据库 schema（不占用 migration 版本号）。

## 已确认信息

- 生产前端与 API 同源（Nginx `/api/` 反代，Host 透传），浏览器同源写请求 Origin 与 Host 一致。
- 开发：master 5173 直连 3002（跨域，需白名单）；worktree 517x 经 Vite 代理（`changeOrigin` 改 Host、保留 Origin，需白名单）。
- 生产 Nginx 1.18，站点文件被 `http{}` include，可在文件顶层声明 `limit_req_zone`；`deploy-prod.sh check` 以 `http { include 模板; }` 校验模板。
- 静态资源 location 自带 `add_header`，会屏蔽 server 级 `add_header`，需在该 location 重复安全头。
- 前端无 iframe 嵌入。

## 待确认问题

- 无。限流参数暂定每 IP 每分钟 10 次、突发 10 次，可按需调整。

## 实施计划

1. 新增 `server/security.js`：白名单解析（`SCOREHUB_ALLOWED_ORIGINS`，未设置时生产为 `https://www.flowbyte.page`，开发为 127.0.0.1/localhost 的 5173-5179）、CORS 选项、写请求来源校验中间件。
2. `app.js` 接入；登录对不存在用户比较虚拟哈希。
3. Nginx 模板加限流与安全头；登录页显示 429 提示。
4. 移除 `sqlite3`（只更新 package.json/lock）。
5. 测试：新增 `server/test/security.test.js`；后端全量测试；前端 lint/build；Nginx 模板 `nginx -t`（临时配置，不动线上）；worktree 页面走查登录与算账写操作。
6. 更新 `docs/DEVELOPER.md`、`CLAUDE.md`。

## 验收标准

- 跨站来源的写请求 403，白名单/同源/无 Origin 请求正常；后端测试全过。
- Nginx 模板语法校验通过；生产发布后响应头可见、超限返回 429。
- 开发环境（5173 直连与 worktree 代理）登录和写操作正常。

## 风险/阻塞

- 白名单漏配会导致开发或生产写请求 403：生产同源判断不依赖白名单；开发默认覆盖 5173-5179。
- Nginx 改动只在正式发布时由 `deploy-prod.sh` 安装，失败会自动恢复原配置。
- 同一出口 IP 多人同时登录可能触发限流（突发 10 次可缓冲）。

最后更新：2026-12-10
