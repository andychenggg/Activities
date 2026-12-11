# SQLite WAL 与后端性能基础优化

负责：Claude
工作区：`.claude/worktrees/sqlite-wal-perf`（分支 `claude/sqlite-wal-perf`）
主要文件：`server/db.js`、`server/app.js`、`server/scripts/migrate-db.js`、`release-sh/deploy-prod.sh`、`release-sh/deploy-prod.test.sh`
schema 版本：不占用（`journal_mode` 不是 DDL，不需要 migration）

## 目标

- SQLite 开启 WAL、`busy_timeout`、`synchronous = NORMAL`，让线上对局高频轮询时读写互不阻塞。
- 后端收到 SIGTERM/SIGINT 时关闭 HTTP 服务和数据库，正常合并 WAL。
- 发布、检查、回滚和开发脚本在 WAL 模式下不丢数据、不误判。
- 记录慢请求（默认 ≥ 500 ms），为后续扩容决策提供数据。

## 非目标

- 不换数据库（PostgreSQL）、不换语言、不引入 Redis/队列。
- 不改轮询协议（revision 空响应、SSE 另立任务）。
- 不改 schema。

## 已确认信息（2026-12-11 实测）

- 生产后端容器约 17 MiB，生产库 724 KB；`db.js` 只设置了 `foreign_keys`，库处于默认 rollback journal 模式。
- 容器内 `node app.js` 是 PID 1，且没有 SIGTERM 处理：`docker compose stop` 会等 10 秒后 SIGKILL。
- 在 node:20 + better-sqlite3 下实测：
  - WAL 库被 SIGKILL 后只复制主文件，**数据丢失**（新表都不存在）。
  - 写入方存活（存在 `-shm`）时，`:ro` 挂载可以只读打开并读到 WAL 中的数据。
  - 正常关闭后（没有 `-wal`/`-shm`），`:ro` 挂载只读打开报 `unable to open database file`。
- 因此以下位置必须适配：`deploy-prod.sh` 的 `cp` 备份、回滚时残留的 `-wal` 会被重放到恢复后的库上、`migrate-db.js --status/--dry-run` 在 `:ro` 挂载上打开、`migrate-db.js` 自带的 `copyFileSync` 备份。
- worktree 开发库副本已使用 SQLite backup API，不受影响。

## 实施计划

1. `db.js`：`journal_mode = WAL`、`busy_timeout = 5000`、`synchronous = NORMAL`。
2. `app.js`：保存 `app.listen` 返回的 server；SIGTERM/SIGINT 时 `server.close()` → `db.close()` → 退出；慢请求中间件只记录路由模板（不记录含邀请令牌的原始 URL）。
3. `migrate-db.js`：
   - 新增 `snapshotDatabase(source, target)`：无 `-wal` 时直接复制；有 `-wal` 时优先只读连接 + backup API，打不开时复制主文件和 `-wal` 后在副本上恢复。
   - `--status`、`--dry-run` 和自动备份都基于快照，不再直接打开或复制来源库。
   - 新增 `--checkpoint`：读写打开、`wal_checkpoint(TRUNCATE)`、校验无 busy、关闭，并确认 `-wal` 已消失或为空。
4. `deploy-prod.sh`：
   - `backup_database` 先执行 checkpoint，确认没有非空 `-wal` 再复制。
   - 回滚恢复前把 `-wal`/`-shm` 移到 `.failed.<release>` 副本，再复制备份，防止旧 WAL 重放。
5. `deploy-prod.test.sh`：回滚场景模拟残留 `-wal`，断言恢复后不存在。
6. 测试：新增 `server/test/sqlite-wal.test.js`，覆盖 pragma、存活写入方下的快照、模拟崩溃后的快照和 checkpoint。
7. 文档：`docs/DEVELOPER.md` 和 `CLAUDE.md` 补充 WAL 注意事项（不要只复制 `.db` 文件）。

## 验收标准

- `cd server && npm test` 全部通过（node:20 容器内）。
- `bash release-sh/deploy-prod.test.sh` 全部 PASS。
- 在 `--own-backend` 开发容器中：库进入 WAL；`docker compose stop` 在 10 秒内退出，并且 `-wal` 被合并。
- `migrate-db.js --status` 在 `:ro` 挂载下，无论后端是否运行都能输出正确行数。

## 风险 / 阻塞

- `synchronous = NORMAL` 在 WAL 下遇到断电可能丢失最后几笔已提交事务（进程崩溃不受影响）。对记分应用可以接受，如需更强保证可改回 FULL。
- 首次发布：备份发生在旧后端停止之后，旧库仍是 rollback journal 模式，回滚路径不受影响；新后端启动后库才切到 WAL。
- 手动 `rollback` 到旧镜像时，旧代码可以正常打开 WAL 库（journal_mode 是持久化的），但旧镜像没有优雅退出，之后的下一次发布依靠 checkpoint 步骤保证备份完整。

## 待确认问题

- 慢请求阈值默认 500 ms，是否需要调整（可用 `SCOREHUB_SLOW_REQUEST_MS` 覆盖）。

最后更新：2026-12-11
