# ScoreHub 生产 v2 迁移上线记录

Date: 2026-07-15 (Asia/Shanghai)

## 第一次发布尝试

- Release: `20260714171223-0ee684d8d60b`
- v0→v2 migration、生产备份和新后端启动成功。
- 前端健康检查失败，原因是 `/var/www/activities/releases` 及 release 父目录为 `0700`，Nginx worker 无法遍历目录，首页返回 `500`。
- 自动回滚恢复了 v0 数据库、旧后端和旧前端；维护标记保持启用。
- 失败数据库副本保留在 `server/db-data/accounting.db.failed.20260714171223-0ee684d8d60b`。

## 第二次成功发布

- Release: `20260714171912-d5038b0d11fc`
- Git commit: `d5038b0d11fc4c4142fe99a221f1572cb31b370c`
- 数据库备份：`/var/backups/scorehub/20260714171912-d5038b0d11fc/accounting.db`
- 迁移结果：schema `0 -> 2`
- 备份 SHA-256：`8c798e6557a2e4ea175bd025b8ba78b08e5f08fd1052fabcede33c2d0f72a281`

## 数据验收

- `users`: `2 -> 2`
- `activities`: `7 -> 7`
- `persons`: `25 -> 25`
- `expenses`: `41 -> 41`
- `configs`: `1 -> 1`
- `share_links`: `7 -> 7`
- Big Two 新增表：迁移后均为 `0`
- `PRAGMA integrity_check`: `ok`
- `PRAGMA foreign_key_check`: 无记录

## 服务验收

- 后端镜像：`activities-server:20260714171912-d5038b0d11fc`
- 后端端口：仅监听 `127.0.0.1:3001`
- Nginx 配置检查：通过
- 前端 current：`/var/www/activities/releases/20260714171912-d5038b0d11fc/dist`
- 首页、BrowserRouter 深层路径、静态资源：HTTP `200`
- `/api/auth/status`：HTTP `200`
- 现有公开分享链接：HTTP `200`
- 维护标记：已解除

登录后的 Dashboard、活动算账、设置和管理员页面仍需使用实际生产账号做人工验收；本次未修改任何用户密码，也未使用开发 seed 覆盖生产用户。
