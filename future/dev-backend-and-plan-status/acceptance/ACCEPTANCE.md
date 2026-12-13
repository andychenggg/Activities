# 验收：小问题修复（dev-backend-and-plan-status）

负责：Claude 5.5 high（验收测试与执行）
对应计划：`future/dev-backend-and-plan-status/plan/PLAN.md`「验收标准」1–9
状态：验收测试已写好，等待 Neon xhigh 执行 A1、A2、B
最后更新：2026-12-13

## 文件

- `capture-baseline.sh`：执行方动手前记录基线（生产容器镜像与启动时间、生产库 inode 与目录清单、时间戳），写到 `baseline.env`。已在交接前运行并提交。
- `acceptance.sh`：一键跑完 1–9 项，有 FAIL 退出码为 1。只读，不改文件、不写库、不重启容器。
- `ui-smoke.cjs`：第 4 项的 Playwright 脚本，iPhone 视口，simtest 一键登录后只读打开斗地主、锄大D、德扑、掼蛋列表页，收集接口 ≥400、控制台 error、页面异常。

## 怎么跑

```bash
cd /root/code/Activities
bash future/dev-backend-and-plan-status/acceptance/acceptance.sh
```

第 1 项默认观察 130 秒（`STABLE_SECONDS` 可调）。第 4 项依赖 master 的 Vite 在 5173 运行。

## 每项怎么判定

| # | 判定 |
|---|---|
| 1 | `activities-dev-server-1` 为 running，观察 130 秒 RestartCount 不变 |
| 2 | 容器内 `migrate-db.js --status`：currentVersion = latestVersion = 代码 `LATEST_SCHEMA_VERSION`，integrity ok |
| 3 | `curl http://127.0.0.1:3002/auth/status` 为 200 |
| 4 | `ui-smoke.cjs` 通过：进入 Dashboard（`#section-in-progress`），四个列表页无跳转、无接口 ≥400、无控制台 error |
| 5 | 基线之后新建的 `accounting-dev.db.bak.*` 中至少一个 integrity ok 且版本低于最新版（即修复前的库） |
| 6 | CLAUDE.md、docs/DEVELOPER.md 中带 `docker-compose.dev.yml up -d` 的行要么已删除，要么同行说明用 start-dev.sh 或"不要"；CLAUDE.md 有一行同时提到 start-dev.sh、迁移和合并；DEVELOPER.md「开发环境端口」一节提到 start-dev.sh 会迁移 |
| 7 | B 节 20 个文件：清单里的每一行都改了；其他改动只能是「最后更新」行，否则 WARN 人工确认；改后的行不能还是过期状态；引用的 release 号必须在 `/var/lib/scorehub-deploy/releases/` 存在；release 是否对应正确功能由验收人人工复核 |
| 8 | 工作区干净、在 master；基线之后的改动文件都在计划范围内且没有 `client/`、`server/` 等应用代码；执行记录存在；每个提交是「类型: 描述」并带 Co-Authored-By |
| 9 | 生产容器镜像、启动时间不变且 running；生产库 inode 与 `server/db-data/` 文件清单不变（库内容随线上用户正常变化，不比对） |

## 验收结果

（执行方交回后填写）
