# 用户社交系统数据库迁移手册

## 当前状态

- 应用要求 schema version：`1`。
- 正式数据库 `server/db-data/accounting.db` 仍保持 version `0`，本轮开发不得写入。
- 开发数据库已迁移到 version `1`，迁移前备份保存在 `server/db-data-dev/`。
- version `1` 为现有用户回填 `nickname=username`；历史创建时间不可恢复，因此 `created_at` 和 `updated_at` 使用迁移时间。
- 迁移后旧的数字 `session` Cookie 不再有效，所有用户需要重新登录。

## 文件

- `server/migrations/index.js`：有序 migration 定义。
- `server/scripts/migrate-db.js`：状态、备份、迁移和 dry-run。
- `server/scripts/check-db-version.js`：只读版本检查。
- `server/scripts/validate-production-copy.sh`：只迁移临时副本的演练脚本。
- `backend-bd.sh`：正式数据库版本落后时拒绝部署。

## 开发环境

`dev-sh/start-dev.sh` 会先停止开发后端，再使用 Node 20 容器执行幂等迁移，随后启动开发后端。首次迁移会自动创建时间戳备份。

只查看状态：

```bash
docker run --rm \
  -v /root/code/Activities/server:/app \
  -w /app node:20 \
  node scripts/migrate-db.js --db /app/db-data-dev/accounting-dev.db --status
```

## 正式迁移前演练

以下命令只读取正式数据库，并迁移容器内的临时副本：

```bash
bash server/scripts/validate-production-copy.sh \
  /root/code/Activities/server/db-data/accounting.db
```

验收要求：

- `beforeVersion=0`、`afterVersion=1`。
- `users`、`activities`、`persons`、`expenses`、`configs`、`share_links` 行数迁移前后一致。
- `PRAGMA integrity_check` 返回 `ok`。
- `PRAGMA foreign_key_check` 无记录。

## 正式迁移流程（必须另行确认）

不要在未取得明确批准时执行本节。

1. 记录当前 Git commit、数据库大小、SHA-256 和各表行数。
2. 停止正式后端：`docker compose -f docker-compose.yml stop server`。
3. 再次运行生产副本演练并核对报告。
4. 使用 Node 20 容器执行显式迁移；迁移器会在原目录创建时间戳备份：

```bash
docker run --rm \
  -v /root/code/Activities/server:/app \
  -w /app node:20 \
  node scripts/migrate-db.js --db /app/db-data/accounting.db
```

5. 运行版本检查和 SQLite 完整性检查。
6. 执行 `bash backend-bd.sh` 启动新版本。
7. 验证登录、用户资料、好友、通知、管理员统计和原有活动数据。

## 回滚

回滚属于强制覆盖数据库操作，必须再次确认后执行：

1. 停止正式后端。
2. 保留失败数据库副本用于排查。
3. 从本次迁移生成的 `.bak.<timestamp>` 恢复为 `accounting.db`。
4. 切回迁移前代码版本并启动。
5. 核对 SHA-256、行数和 `integrity_check`。
