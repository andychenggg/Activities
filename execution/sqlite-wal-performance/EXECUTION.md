# SQLite WAL 与后端性能基础优化：执行记录

状态：已上线（release `20261212054044-c7dd23de58bf`，合并提交 `f8dc735`，最后更新 2026-12-13）
负责：Claude
工作区：`.claude/worktrees/sqlite-wal-perf`（分支 `claude/sqlite-wal-perf`，基于 master `55542b6`）
计划：`future/sqlite-wal-performance/plan/PLAN.md`

## 已完成

- 2026-12-11：在 node:20 容器中实测 WAL 下的复制、只读挂载和 SIGKILL 行为，结论写入 PLAN“已确认信息”。

- `server/db.js`：WAL、`busy_timeout = 5000`、`synchronous = NORMAL`。
- `server/app.js`：SIGTERM/SIGINT 优雅退出（关闭 HTTP 后关闭数据库，最多等 5 秒）；挂载慢请求日志。
- `server/request-timing.js`（新增，已加入 `server.Dockerfile`）：只记录路由模板，不记录令牌。
- `server/scripts/migrate-db.js`：`snapshotDatabase`（copy / backup API / .db + -wal 恢复三种路径，产物是单个自包含文件）；`--status`、`--dry-run` 和自动备份都基于快照；新增 `--checkpoint`。
- `release-sh/deploy-prod.sh`：`backup_database` 先 checkpoint，`-wal` 非空即拒绝复制；回滚恢复前把 `-wal`/`-shm` 移到 `.failed.<release>`。
- `release-sh/deploy-prod.test.sh`：失败场景模拟残留 WAL，断言恢复后被移走。
- `server/test/sqlite-wal.test.js`（新增）：pragma、只复制 .db 丢数据、存活写入方快照、强杀残留恢复、无 WAL 直接复制、checkpoint、慢请求日志。
- 文档：`docs/DEVELOPER.md`、`CLAUDE.md`（备份示例从 `cp` 改为 backup API）。

## 待办

- [x] 2026-12-11 经用户确认合并到 master（不需要 migration，schema 仍为 v19）。
- [ ] 合并后在 master 运行 `start-dev.sh` 重建共享开发后端，开发库会切到 WAL。
- [ ] 随下一次生产发布上线；首次发布时旧后端仍是 rollback journal 模式，新后端启动后才切到 WAL。

## 验证结果（2026-12-11）

- `npm test`（node:20 容器）：162 项，159 通过，0 失败，3 跳过（锄大D前后端牌型一致性测试只挂载 server 目录时跳过，属于原有行为）。
- `bash release-sh/deploy-prod.test.sh`：10 个场景全部 PASS。
- 用本分支镜像和开发库副本做端到端测试：`journal_mode` 为 wal；后端运行时 `:ro` 挂载 `--status` 输出 v19、integrity ok；`--dry-run` 正常；`docker stop` 耗时 0.26 秒，日志出现“收到 SIGTERM”，退出后 `-wal`/`-shm` 被合并删除；停止后 `:ro` 挂载 `--status` 仍然正常。测试镜像和临时文件已清理。

- 合并后在 master 复跑（挂载整个仓库）：`npm test` 162 项全部通过，0 跳过；`deploy-prod.test.sh` 10 个场景全部 PASS。

## 恢复提示

- 不要把 WAL 库只复制 `.db` 文件；参考 PLAN 中的实测结论。
- 已合并；共享开发后端（3002）需在 master 运行 `start-dev.sh` 重建后才会使用 WAL。
