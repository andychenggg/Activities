# ScoreHub 生产发布与数据库迁移手册

## 安全原则

- 生产数据库固定为 `server/db-data/accounting.db`，不得被开发数据库、seed 文件或空数据库覆盖。
- 已有数据库只允许通过 `server/migrations/` 中的有序 migration 向前升级。
- 应用启动不会自动迁移旧数据库；版本落后时后端会拒绝启动。
- migration 前必须停写、备份、校验 SHA-256，并在临时副本上完成预演。
- 发布成功后，手工应用回滚不恢复旧数据库，避免丢失上线后的新数据。

当前应用最新 schema 版本由 `server/migrations/index.js` 的 `LATEST_SCHEMA_VERSION` 动态决定。本文不写死目标版本。

## 统一入口

```bash
# 显示当前 Git、前端、后端和数据库状态
bash release-sh/deploy-prod.sh status

# 运行测试、构建和 migration 副本预演，不修改生产服务或数据库
bash release-sh/deploy-prod.sh check

# 完整发布，默认命令
bash release-sh/deploy-prod.sh all

# 单独发布
bash release-sh/deploy-prod.sh backend
bash release-sh/deploy-prod.sh frontend

# 回滚上一版应用代码；数据库保持当前版本
bash release-sh/deploy-prod.sh rollback
```

`backend-bd.sh` 和 `client/frontend-bd.sh` 是兼容包装器，分别转发到 `backend` 和 `frontend`，不再维护独立发布逻辑。

## 发布前准备

1. 将准备上线的代码提交到 Git，确认 `git status --short` 为空。
2. 执行 `bash release-sh/deploy-prod.sh check`。
3. 检查输出中的 schema 版本、核心表行数、`integrityCheck=ok` 和 `foreignKeyIssueCount=0`。
4. 检查 migration dry-run 的迁移前后行数保持结果。
5. 执行 `bash release-sh/deploy-prod.test.sh`，确认所有成功与失败场景通过。
6. 选择业务访问较少的时间执行正式发布。

`check` 会运行后端测试、前端 lint/build、Nginx 配置检查、磁盘检查和生产数据库临时副本迁移。它不会停止容器、修改生产数据库或切换前端目录。

## 带 Migration 的发布

执行 `all` 或 `backend` 时，脚本会动态比较生产数据库版本和应用要求版本。存在待执行 migration 时：

1. 在只读生产数据库的临时副本上再次演练全部 migration。
2. 要求交互输入 `MIGRATE PROD <目标版本>`；非交互执行会被拒绝。
3. 构建新后端镜像，随后启用 Nginx API 维护状态。
4. 停止后端，在 `/var/backups/scorehub/<release-id>/` 保存数据库、SHA-256、迁移前状态和 Nginx 配置备份。
5. 对原生产数据库执行 migration，并校验 schema、核心表行数、完整性和外键。
6. 启动 release 镜像，通过 localhost 检查 `/` 和 `/auth/status`。
7. 完整发布还会原子切换前端，并检查首页、深层路由和静态资源。
8. 全部检查通过后解除维护状态。

首次使用统一脚本时，会让 `/var/www/activities/current` 指向现有 `/var/www/activities/dist`，安装仓库中的 Nginx 配置并验证后重载。后续前端发布写入 `/var/www/activities/releases/<release-id>/dist`，只切换 `current` 链接。

## 自动回滚

在 release 被标记成功之前，migration、容器启动或健康检查失败会触发自动回滚：

- 将失败数据库保留为 `accounting.db.failed.<release-id>`。
- 从本次发布备份恢复生产数据库。
- 重启发布前的后端镜像。
- 恢复发布前的前端符号链接。
- 解除维护状态并再次检查后端。

该自动恢复只发生在维护窗口内，外部 API 写入被阻断。后端生产端口仅绑定到 `127.0.0.1`，不能绕过 Nginx 直接写入。

## 发布成功后的回滚

`bash release-sh/deploy-prod.sh rollback` 只切回 manifest 中记录的上一版前端和后端，不降低 schema，也不恢复数据库备份。数据库 migration 必须设计为新旧应用在短期内兼容。

如果确实需要恢复旧数据库，必须先停止服务，评估发布成功后新增的数据，并单独获得确认。不要把旧备份直接覆盖到正在使用的数据库。

## 文件与保留策略

- 发布日志：`/var/log/scorehub-deploy/<release-id>.log`
- 发布 manifest：`/var/lib/scorehub-deploy/releases/<release-id>.env`
- 数据库与 Nginx 备份：`/var/backups/scorehub/<release-id>/`
- 迁移执行结果：`/var/backups/scorehub/<release-id>/migration-apply.json`
- 前端 release：`/var/www/activities/releases/<release-id>/dist`
- 后端镜像：`activities-server:<release-id>`

脚本保留最近 3 个前端 release 和 3 个版本化后端镜像。数据库备份不会自动删除。

## 隔离故障测试

`bash release-sh/deploy-prod.test.sh` 使用临时数据库、前端目录、manifest 和后端状态文件测试发布编排，不调用 Docker Compose、Nginx reload 或生产网络。当前覆盖：

- `check` 不修改应用或数据库状态。
- 仅前端、无 migration 的后端发布、完整发布和手工应用回滚。
- migration 失败后恢复数据库、后端和前端。
- 新后端启动失败后的自动恢复。
- 前端健康检查失败后的自动恢复。
- 回滚自身失败时保持 API 维护状态并记录不完整状态。
- 首次 Nginx 布局切换 reload 失败时恢复旧配置和目录布局。

失败恢复不完整时，manifest 会记录 `STATUS=failed_rollback_incomplete`，API 维护标记会保持启用，避免请求进入未确认的服务。此时必须立即人工检查数据库、容器和前端链接，确认恢复完成后再手动移除维护标记。

## 本次首次迁移验收

当前生产数据库迁移前必须再次确认以下数据：

- `users=2`
- `activities=7`
- `persons=25`
- `expenses=41`
- `configs=1`
- `share_links=7`
- 新增锄大D数据表迁移前按不存在处理，迁移后应为空。

用户社交系统 migration 会使旧数字 Cookie 失效，所有用户需要重新登录。现有用户名、密码哈希、活动、人员、支出、配置和分享链接必须保留。
