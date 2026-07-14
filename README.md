# ScoreHub

> 活动算账、牌局记分、多人结算。


## 目录
- [ScoreHub](#scorehub)
  - [目录](#目录)
  - [项目展示](#项目展示)
  - [亮点与痛点](#亮点与痛点)
  - [快速上手](#快速上手)
  - [功能概览](#功能概览)
  - [更多文档](#更多文档)

## 项目展示
- 活动注册与平账
  ![alt text](docs/images/image.png)
  ![alt text](docs/images/image-6.png)
- 只读链接分享
  ![alt text](docs/images/image-5.png)
- 人员导入/导出与常用配置
  ![alt text](docs/images/image-1.png)
- 支出分别/合并提交
  ![alt text](docs/images/image-3.png)
  ![alt text](docs/images/image-2.png)
- 管理员管理用户
  ![alt text](docs/images/image-4.png)

## 亮点与痛点
- 多人聚会/旅行/AA 账本难对齐？支持人员权重与支出记录，自动算出谁该付/谁该收。
- 不想让外部人注册？生成免登录的公开只读链接，设置有效期，分享即看。
- 安全与权限？密码哈希存储，管理员/普通用户分权，分享页只读。

## 快速上手
1. 登录后进入 ScoreHub 功能中心（管理员账号直接进入管理员控制台）。
2. 选择“活动算账”，在活动首页创建或打开账本 → 添加人员（可设权重）→ 录入支出。
3. 查看统计与最佳平账方案。
4. 生成“免登录查看”链接并复制给他人。

“锄大D记分”已可使用；斗地主记分仍在开发中。

## 功能概览
- Dashboard 功能中心与独立模块路由
- 用户资料、密码修改与登录设备管理
- 好友申请、好友列表、拉黑和站内通知
- 活动/人员/支出管理，支持权重分摊
- 统计与最佳平账方案
- 模板（配置）保存与导入
- 公共只读分享链接（可设有效期）
- 管理员用户管理（创建/重置密码）
- 管理员用户查询、活跃统计与安全审计
- 锄大D记分：2-4 人牌局、逐把剩牌记录、可配置抓 2 / 大牌倍率、结算与公开战绩链接
- 斗地主记分入口（开发中）

## 更多文档
- 用户指南：`docs/USER.md`
- 开发者文档：`docs/DEVELOPER.md`
- 生产发布与数据库迁移：`docs/DB_MIGRATION_USER_SOCIAL.md`

## 生产发布

生产环境统一通过版本化发布脚本管理：

```bash
# 只读检查、测试和数据库迁移预演
bash release-sh/deploy-prod.sh check

# 发布前后端；存在待执行 migration 时会要求输入确认文本
bash release-sh/deploy-prod.sh all
```

脚本不会使用开发数据库覆盖生产数据库。数据库结构升级只通过 `server/migrations/` 中的有序 migration 执行，并在停服后先创建带校验信息的生产备份。
