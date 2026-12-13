# 执行记录：小问题修复（共享开发后端崩溃、开发后端重建说明、过期状态记录）

- 状态：A1、A2、B 已执行完成并提交到 master，待验收确认
- 负责：执行 —— Neon xhigh（计划 —— Claude opus 5.5 Max；验收测试 —— Claude 5.5 high）
- 工作区：`/root/code/Activities`（`master` 工作区）
- 关联计划：`future/dev-backend-and-plan-status/plan/PLAN.md`
- 验收脚本：`future/dev-backend-and-plan-status/acceptance/acceptance.sh`
- 最后更新：2026-12-13

## 计划步骤

1. [x] A1：按 SQLite WAL 规范备份共享开发库 `server/db-data-dev/accounting-dev.db`，执行 `--dry-run` 与正式 migration（v17 → v21），重建并启动共享开发后端容器 `3002`，不影响 `5173` Vite 服务。
2. [x] A2：更新 `CLAUDE.md`（第 80、168 行）与 `docs/DEVELOPER.md`（第 81 行）共三处说明，明确 master 重建共享开发后端与合并带 migration 的分支后须运行 `bash dev-sh/start-dev.sh`。
3. [x] B：按 `/var/lib/scorehub-deploy/releases/*.env` 与 `git merge-base --is-ancestor` 核对并更新计划清单 20 个文件及全库排查额外发现的 3 个过期状态文件。
4. [x] 运行 `acceptance.sh`（含 UI 冒烟与 130 秒容器稳定性检查）完成自测。

## 已完成详情

### A1. 共享开发后端（3002）修复

- **备份方式与路径**：先执行 `docker compose -f docker-compose.dev.yml stop server` 停止崩溃重启中的 `activities-dev-server-1`，随后使用 Python SQLite `Connection.backup()` API（WAL 安全，不直接 `cp` `.db` 文件）生成修复前一致性备份：
  - 手动备份：`server/db-data-dev/accounting-dev.db.bak.20261213164900`（只读校验 `PRAGMA integrity_check = ok`，`max(version) = 17`）。
  - 迁移脚本自动快照备份：`server/db-data-dev/accounting-dev.db.bak.20261213084914`。
- **迁移输出**：
  - `docker compose -f docker-compose.dev.yml build server` 构建开发后端镜像。
  - `migrate-db.js --db /data/accounting-dev.db --dry-run` 预演通过，`beforeVersion: 17` → `afterVersion: 21`。
  - `migrate-db.js --db /data/accounting-dev.db` 正式迁移成功（依次应用 v18 `big_two_online_play`、v19 `invite_code_registration`、v20 `texas_holdem_short_deck`、v21 `guandan_online_play`）；迁移前后既有表行数完全一致（`users: 4`、`activities: 8`、`persons: 28`、`expenses: 43`、`big_two_games: 1`、`dou_dizhu_games: 3`、`texas_holdem_games: 6` 等），`integrityCheck: ok`、`foreignKeyIssueCount: 0`。
- **3002 容器状态与运行代码**：
  - 构建并启动时 master HEAD 为 `0cfe97c`（服务端应用源码对应合并提交 `ca0cd2a`），容器镜像 ID 为 `sha256:7b573227056e4c84033d1486fa370788ff64d30a1663a19e6b04d32a5cceb346`。
  - `docker compose -f docker-compose.dev.yml up -d` 启动后，`activities-dev-server-1` 状态为 `running`、`RestartCount = 0`，`curl -fsS http://127.0.0.1:3002/auth/status` 返回 HTTP 200（`{"authenticated":false,"role":null}`）。
- **5173 前端服务**：未直接运行整段 `dev-sh/start-dev.sh`，master 的 `127.0.0.1:5173` Vite 服务全程未中断。

### A2. 文档修正

- `CLAUDE.md` 第 80 行：补充说明 master 一律用 `bash dev-sh/start-dev.sh` 重建（先迁移开发库），把带 migration 的分支合并进 master 后也要在 master 跑一次 `bash dev-sh/start-dev.sh`，不要直接用 `docker compose -f docker-compose.dev.yml up -d --build`。
- `CLAUDE.md` 第 168 行（常用命令）：将 `docker compose -f docker-compose.dev.yml up -d --build` 替换为 `bash dev-sh/start-dev.sh  # master 上迁移共享开发库、重建 3002、启动 5173`。
- `docs/DEVELOPER.md` 第 81 行（开发环境端口）：补充首次启动或代码更新后用 `bash dev-sh/start-dev.sh`（先迁移开发库再重建启动，不要直接运行 `docker compose -f docker-compose.dev.yml up -d`）。
- `AGENTS.md` 保持为指向 `CLAUDE.md` 的符号链接，未被替换为普通文件。

### B. 过期状态记录校正

所有引用的 release 号均已在 `/var/lib/scorehub-deploy/releases/<release>.env`（只读）确认 `STATUS=success`，并通过 `git merge-base --is-ancestor <功能提交> <发布提交>` 验证包含关系：

#### 计划清单 20 个文件

1. `future/accounting-onboarding/plan/PLAN.md`（第 3、119 行）：提交 `72774f7` → `20261209040240-911e19776e1e`
2. `future/big-two-onboarding/plan/PLAN.md`（第 3、109 行）：第一期提交 `1f2755c` → `20261209040240-911e19776e1e`；线上对局 → `20261211031651-ab32928bc7db`
3. `future/big-two-online-table-ui/plan/PLAN.md`（第 8、45 行）：合并提交 `8f56fa9` → `20261212054044-c7dd23de58bf`
4. `future/dou-dizhu-bot-strategy/plan/PLAN.md`（第 3、8 行）：合并提交 `c11324b`（`8ec7c51`）→ `20261212054044-c7dd23de58bf`
5. `future/dou-dizhu-onboarding/plan/PLAN.md`（第 3、114 行）：提交 `7b75660` → `20261209040240-911e19776e1e`
6. `future/dou-dizhu-surrender/plan/PLAN.md`（第 3、6 行）：提交 `8d1c2ab` → `20261212054044-c7dd23de58bf`
7. `future/online-big-two/plan/PLAN.md`（第 8、114 行）：合并提交 `ab32928` → `20261211031651-ab32928bc7db`（schema v18）
8. `future/short-deck-holdem/plan/PLAN.md`（第 8、61 行）：合并提交 `48f9aaf` → `20261212054044-c7dd23de58bf`（schema v20）
9. `future/texas-holdem-immersive/plan/PLAN.md`（第 8、73 行）：合并提交 `cc6a347` → `20261212054044-c7dd23de58bf`
10. `future/texas-holdem-online/plan/PLAN.md`（第 77 行）：去除过期尾注「未合并 master、未发布」，更新日期为 `2026-12-13`（第 8 行已记录 `20261211013853-67ddae073eb3`）
11. `future/texas-holdem/plan/PLAN.md`（第 5、7 行）：首发 `46f62b2` → `20260715215143-46f62b226b81`，SB 总分修复与 schema v6 `e9f873b` → `20260726165523-e9f873baef83`
12. `execution/accounting-onboarding/EXECUTION.md`（第 7 行）：提交 `72774f7` → `20261209040240-911e19776e1e`
13. `execution/big-two-online-table-ui/EXECUTION.md`（第 3、61 行）：合并提交 `8f56fa9` → `20261212054044-c7dd23de58bf`，同步更新共享开发后端 3002 已迁移至 v21 并重建
14. `execution/billiards-score/EXECUTION.md`（第 3、67 行）：提交 `482e449` → `20260804154809-482e4492d52f`（schema v12；追分修复 `20260804181008-9e74fd268920`）
15. `execution/dou-dizhu-bot-strategy/EXECUTION.md`（第 3、4 行）：合并提交 `c11324b` → `20261212054044-c7dd23de58bf`
16. `execution/dou-dizhu-onboarding/EXECUTION.md`（第 7 行）：提交 `7b75660` → `20261209040240-911e19776e1e`
17. `execution/guandan/EXECUTION.md`（第 3、56 行）：提交 `ea9115f` → `20261212090412-ea9115ffce54`（schema v21）
18. `execution/short-deck-holdem/EXECUTION.md`（第 5 行）：合并提交 `48f9aaf` → `20261212054044-c7dd23de58bf`（schema v20）
19. `execution/sqlite-wal-performance/EXECUTION.md`（第 3 行）：合并提交 `f8dc735` → `20261212054044-c7dd23de58bf`
20. `execution/texas-holdem-immersive/EXECUTION.md`（第 5 行）：合并提交 `cc6a347` → `20261212054044-c7dd23de58bf`

#### 全库排查额外发现并修正的 3 个过期状态文件

1. `execution/big-two-onboarding/EXECUTION.md`（第 7 行）：原为 `进行中（2026-12-09 开始）`，对应提交 `1f2755c` 已随 `20261209040240-911e19776e1e` 上线，已校正为已上线状态。
2. `future/online-dou-dizhu/plan/PLAN.md`（第 106 行）：原为 `最后更新：2026-12-10（实现完成，测试与手机自检通过，未合并）`（第 8 行已正确记录 release `20261211023158-bf75fac5aa48`），已去除过期尾注并更新为 `最后更新：2026-12-13`。
3. `future/dashboard-categories/plan/PLAN.md`（第 7、52 行）：第 52 行原为 `最后更新：2026-12-10（第二步开工）`，功能提交 `900a393` 已随 `20261210094645-900a3939faab` 上线，已补充 release 号并更新日期为 `2026-12-13`。

## 待办

- 交由验收方（Claude 5.5 high）复核验收，再按计划交接上线方处理 git push。

## 涉及文件

- 文档：`CLAUDE.md`、`docs/DEVELOPER.md`
- 计划状态（13 个）：`future/{accounting-onboarding,big-two-onboarding,big-two-online-table-ui,dashboard-categories,dou-dizhu-bot-strategy,dou-dizhu-onboarding,dou-dizhu-surrender,online-big-two,online-dou-dizhu,short-deck-holdem,texas-holdem-immersive,texas-holdem-online,texas-holdem}/plan/PLAN.md`
- 执行状态（10 个）：`execution/{accounting-onboarding,big-two-onboarding,big-two-online-table-ui,billiards-score,dou-dizhu-bot-strategy,dou-dizhu-onboarding,guandan,short-deck-holdem,sqlite-wal-performance,texas-holdem-immersive}/EXECUTION.md`
- 本轮执行记录：`execution/dev-backend-and-plan-status/EXECUTION.md`

## 验证结果

- `bash future/dev-backend-and-plan-status/acceptance/acceptance.sh` 1–9 项全部通过（`FAIL 0，WARN 0`）：
  1. `activities-dev-server-1` 持续 `running`，`RestartCount` 保持 `0` 不再增加。
  2. 共享开发库 `currentVersion=21`、`latestVersion=21`（与 `LATEST_SCHEMA_VERSION=21` 一致），`integrity=ok`、`foreignKeyIssues=0`。
  3. `http://127.0.0.1:3002/auth/status` 返回 HTTP `200`。
  4. `ui-smoke.cjs`（Playwright iPhone 视口，`5173` `simtest` 一键登录进入 Dashboard，依次只读打开斗地主、锄大D、德扑、掼蛋列表页）通过，无接口 ≥400、无控制台 error。
  5. 基线后创建的修复前备份 `accounting-dev.db.bak.20261213164900`（及 `20261213084914`）为 `v17` 且 `integrity=ok`。
  6. `CLAUDE.md` 与 `docs/DEVELOPER.md` 重建说明校验通过。
  7. B 节状态行变更、日期更新及 `/var/lib/scorehub-deploy/releases/` release 存在性校验全部通过。
  8. `master` 工作区干净，改动文件（26 个）均在计划范围内，无应用代码/脚本/migration 改动，3 个提交格式均符合规范。
  9. 生产容器 `activities-server-1` 镜像与启动时间不变且 `running`，`server/db-data/` inode 与文件清单不变。

## 阻塞点

- 无。

## 恢复提示

- 共享开发库修复前 v17 备份位于 `server/db-data-dev/accounting-dev.db.bak.20261213164900`（不纳入 git）。
- 本轮不触碰生产环境（`3001` / `activities-server-1` / `server/db-data/`），也不执行 `git push`。
