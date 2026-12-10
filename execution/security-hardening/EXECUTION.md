# 执行记录：安全加固

状态：已发布生产（release `20261210091300-91f92052a7d4`，2026-12-10）
负责：Claude（worktree `claude/project-security-assessment-063371`）
计划：`future/security-hardening/plan/PLAN.md`

## 已完成（2026-12-10）

- 新增 `server/security.js`：来源白名单（`SCOREHUB_ALLOWED_ORIGINS`，默认生产 `https://www.flowbyte.page`，其余环境 127.0.0.1/localhost:5173-5179）、CORS 选项、写请求来源校验；`Host` 无端口时同源判断只比主机名（兼容 Nginx `$host`）。
- `server/app.js`：接入白名单与校验中间件，关闭 `x-powered-by`；登录对不存在用户比较虚拟 bcrypt 哈希。
- `release-sh/nginx/flowbyte.page.conf`：`limit_req_zone scorehub_auth`（10r/m，burst 10）作用于 `/api/login`、`/api/me/password`，超限 JSON 429；主站和静态资源 location 加 HSTS、nosniff、`X-Frame-Options: DENY`、Referrer-Policy、最小 CSP。
- `client/src/pages/Login.jsx`：429 时显示服务端提示。
- 移除未使用的 `sqlite3`（package.json/lock）；`server.Dockerfile` 复制 `security.js`。
- 新增 `server/test/security.test.js`；更新 `docs/DEVELOPER.md`、`CLAUDE.md`。

## 验证结果

- 后端 `npm test`（Node 20 开发镜像临时容器）：33/33 通过。
- `release-sh/deploy-prod.test.sh`：全部 PASS，退出码 0。
- 前端 `npm run lint`（0 error，1 条既有 warning）、`npm run build` 通过。
- Nginx 模板按 `deploy-prod.sh check` 同样方式 `nginx -t`：通过。
- 临时 Nginx 实例（127.0.0.1:18080，主站 server 块去掉 SSL、反代改到 worktree 后端，非生产）：首页与静态资源均带全部安全头；连续 25 次错误登录前 11 次 401、之后 429 且返回 JSON；跨站 POST 403、同源 POST 200。
- worktree 后端直连：Origin `http://127.0.0.1:5173` 写请求 200 且回显 CORS 头（对应 master 直连 3002 场景）。
- 登录耗时：不存在用户与错误密码均约 0.095-0.10 s（修复前不存在用户约 0.0002 s）。
- Playwright（5174，经 Vite 代理）：开发测试账号登录、算账增改人员与记支出正常；拦截 429 时登录页显示“尝试过于频繁，请稍后再试”。
- 重建的 worktree 后端镜像中已无 `sqlite3`。

## 待办

- 已合并 master，合并后 master 上后端 33/33、前端 lint/build 通过。
- 重建共享开发后端（3002），确认 5173 直连登录正常（重建前需确认无其他助手在用）。
- 已发布：release `20261210091300-91f92052a7d4`，备份 `/var/backups/scorehub/20261210091300-91f92052a7d4/`，Nginx 站点与模板一致；线上安全头、跨站 403/同源 200、登录第 12 次起 429（JSON）均已验证。

## 阻塞点

无。

## 恢复提示

先读本文件；代码已在 master 合并提交 `8cee881`。
