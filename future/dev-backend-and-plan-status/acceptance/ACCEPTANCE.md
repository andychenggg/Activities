# 验收：小问题修复（dev-backend-and-plan-status）

负责：Claude 5.5 high（验收测试与执行）
对应计划：`future/dev-backend-and-plan-status/plan/PLAN.md`「验收标准」1–9
状态：验收通过（2026-12-13 17:04，HEAD `7d33f34`）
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

2026-12-13 17:01–17:04（tyl 时间），在 master `7d33f34` 上运行 `acceptance.sh`（第 1 项观察 130 秒）：**FAIL 0，WARN 0**。执行方提交：`5bcab96`（文档）、`692fccd`（状态记录）、`7d33f34`（执行记录）。

| # | 结果 |
|---|---|
| 1 | PASS：`activities-dev-server-1` running，130 秒内 RestartCount 保持 0（容器 08:49:14Z 启动） |
| 2 | PASS：开发库 v21 = 代码 v21，integrity ok，外键问题 0 |
| 3 | PASS：`/auth/status` 200 |
| 4 | PASS：simtest 一键登录进 Dashboard，斗地主、锄大D、德扑、掼蛋列表页无接口报错、无控制台 error |
| 5 | PASS：`accounting-dev.db.bak.20261213164900`（执行方手动备份）与 `accounting-dev.db.bak.20261213084914`（migrate-db 自动备份）都是 v17、integrity ok |
| 6 | PASS：CLAUDE.md 第 80、168 行和 docs/DEVELOPER.md 第 81 行已改，`up -d` 只出现在「不要」语境 |
| 7 | PASS：20 个文件清单里的行全部改了，没有多改；引用的 release 都存在 |
| 8 | PASS：工作区干净，改动文件 26 个都在计划范围内，没有应用代码，3 个提交格式合规 |
| 9 | PASS：生产容器镜像、启动时间（05:15:13Z）不变；生产库 inode 与目录清单不变 |

### 人工复核（第 7 项证据）

用 `git merge-base --is-ancestor` 找出每个被引用提交**最早**进入的 release（按 `/var/lib/scorehub-deploy/releases/*.env` 的 `GIT_COMMIT`），全部与新状态行一致：

- `72774f7` 活动算账引导、`1f2755c` 锄大D引导、`7b75660` 斗地主引导 → `20261209040240-911e19776e1e`
- `8f56fa9` 锄大D线上牌桌、`c11324b` 斗地主电脑策略、`f8dc735` SQLite WAL、`48f9aaf` 短牌德州、`cc6a347` 沉浸式德扑、斗地主投降（计划首提交 `8d1c2ab`）→ `20261212054044-c7dd23de58bf`
- 线上锄大D（`d1f289e`）→ `20261211031651-ab32928bc7db`；掼蛋（`246b97d`）→ `20261212090412-ea9115ffce54`
- 功能中心分组/进行中栏（`server/dashboard-routes.js` 首提交 `900a393`）→ `20261210094645-900a3939faab`
- 中式八球/追分（`482e449`）→ `20260804154809-482e4492d52f`；线下德扑（`46f62b2`）→ `20260715215143-46f62b226b81`

执行方额外改了 3 个计划清单外的过期状态行（`execution/big-two-onboarding/EXECUTION.md` 第 7 行、`future/online-dou-dizhu/plan/PLAN.md` 第 106 行、`future/dashboard-categories/plan/PLAN.md` 第 7、52 行），已列在执行记录里，内容和证据都对，接受。

### 验收中的修正

- 第 5 项第一次运行时用 `mode=ro` 打开 WAL 备份，在备份旁生成了空的 `-wal`/`-shm` 文件。已改为 `immutable=1` 只读打开，并删除了这 4 个空文件（`-wal` 为 0 字节，没有数据）。两份备份复查 integrity 仍为 ok。
- 第 7 项改为把所有改动后的状态行都列出来，方便人工复核；含「最后更新」的行不做过期词判断。
