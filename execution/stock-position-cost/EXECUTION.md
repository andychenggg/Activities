# 股票仓位成本分析执行记录

状态：已实现、验证并随 release `20260819193430-13cbe5a82630` 发布生产

## 当前范围

- 会员专属写入、到期后只读的手工股票成本账本。
- 固定数量整仓买卖、摊薄成本、平仓结算、分仓合仓、血缘和安全回退。

## 已完成

- 已确认成本、状态机、会员访问、分合仓、精度和输出形式。
- 已建立计划与执行记录，并确认当前会员机制改动需要完整保留。
- 新增 schema v14 五类股票成本表、`decimal.js` 十进制计算、股票级汇总和会员写权限中间件。
- 完成 owner 隔离的股票、仓位、交易、平仓/撤销、分仓、合仓和结构撤销 API；所有结构写入使用事务。
- 完成 Dashboard 会员入口、股票列表、股票详情、固定仓位时间线、平仓结算卡、分支血缘和只读模式。
- 补充纯计算、API 和 v13→v14 migration 测试；当前后端 25 项测试全部通过。
- 前端全仓 lint 无错误并完成生产构建；保留一个既有无关警告和单 chunk 体积警告。
- 更新 README、用户/开发者文档和项目 schema 状态；开发库已备份并升级至 v14，后端容器已重建。
- 完成桌面与 390×844 移动视口浏览器验收，并修复分仓完成瞬间的 MUI Select 状态警告。
- 简化创建表单：股票名称改为可选，空值回退股票代码；仓位名称按账本顺序默认生成“仓位 N”，仍允许手动修改。

## 待办

- 无。

## 涉及文件

- `server/schema.sql`、`server/migrations/index.js`、`server/membership.js`
- `server/stock-position-cost.js`、`server/stock-position-cost-routes.js`、`server/app.js`、`server/server.Dockerfile`
- `server/package.json`、`server/package-lock.json`
- `server/test/stock-position-cost.test.js`、`server/test/stock-position-cost-api.test.js`、`server/test/migrations.test.js`
- `client/src/App.jsx`、`client/src/api/api.js`、`client/src/pages/Dashboard.jsx`
- `client/src/pages/StockCostHome.jsx`、`client/src/pages/StockCostBook.jsx`、`client/src/utils/stockCost.js`
- `README.md`、`docs/USER.md`、`docs/DEVELOPER.md`、`AGENTS.md`、`CLAUDE.md`

## 验证结果

- `cd server && npm test`：25 项全部通过。覆盖摊薄成本、未买入、买回、负成本、平仓利润率、分仓/合仓守恒、owner 隔离、会员写权限、到期只读、安全纠错、v13→v14 migration 和既有模块回归。
- `cd client && npm run lint && npm run build`：无错误并构建成功；仅保留 `PersonTable.jsx` 的既有无效 eslint-disable 提示和单 chunk 超 500 kB 警告。
- `node -c`、`git diff --check`：通过。
- `bash release-sh/deploy-prod.test.sh`：隔离发布编排全部通过，未连接或修改生产资源。
- 共享开发数据库从 v13 升级至 v14，迁移前后既有业务表行数一致；当前完整性 `ok`、外键问题 0。备份：`server/db-data-dev/accounting-dev.db.bak.stock-cost.20260820011247`。
- 开发后端容器已重建，`http://127.0.0.1:3002/auth/status` 正常返回匿名状态。
- 浏览器实际完成：会员入口、股票创建、100 股@10 买入、12 卖出、11 买回后摊薄成本 9、30/70 分仓、合仓、50 股@20→25 平仓利润 250/利润率 25%、分仓撤销、到期只读和移动端布局；最终新页面控制台无 warning/error。
- 浏览器验收使用的临时会员、股票、仓位、交易、分合仓、会员和会话数据已级联清理；开发库恢复为原 3 个用户，五张股票表均为 0 行。
- 生产隔离测试与 `check` 通过，生产库副本成功预演 v12→v14；正式发布创建备份 `/var/backups/scorehub/20260819193430-13cbe5a82630/accounting.db`，迁移前后全部既有表行数一致。
- release `20260819193430-13cbe5a82630` 已成功发布：后端新镜像和前端 current 均指向该 release，生产 schema v14、完整性 `ok`、外键问题 0、维护标记已解除；首页/认证接口 200，匿名股票成本与斗地主接口 401。

## 阻塞点

- 无。

## 恢复提示

该功能不调用 moomoo/OpenD 或任何真实交易接口。所有写入必须同时校验有效会员和 owner；读取仅校验登录与 owner 以保证到期只读。生产当前为 schema v14，后续不得使用开发数据库覆盖生产。

最后更新：2026-08-20
