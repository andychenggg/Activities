# 斗地主线下记分器执行记录

状态：已完成

## 已完成

- 已确认产品规则、计分公式和页面范围。
- 已生成地主、农民、炸弹/王炸、春天四张透明卡通素材。
- 已完成 schema v7、后端纯计算与受登录保护 API。
- 已完成牌局列表、逐把录入、结算总结、PNG 战绩图下载与 Dashboard 入口。
- 已完成后端全量测试、前端构建和桌面/移动端浏览器验证。
- 已修复开发启动脚本在 Linux 容器误加载宿主机 macOS `better-sqlite3` 二进制的问题，并补齐斗地主后端模块的 Docker 构建复制项。
- 已增强创建与逐把录入弹窗的分段选择控件：已选积分模式、胜方阵营和春天状态均以高对比主题色显示，不再依赖灰色深浅区分。
- 已修复 PNG 战绩图导出中名次人物纵坐标未叠加卡片位置、导致三张人物重叠在顶部的问题；新建牌局默认底分调整为 3。

## 涉及文件

- `server/schema.sql`、`server/migrations/index.js`
- `server/dou-dizhu.js`、`server/dou-dizhu-routes.js`
- `client/src/pages/`、`client/src/utils/`、`client/src/api/api.js`
- `asset/dou-dizhu-*.png`

## 恢复提示

验证结果：

- `cd server && npm test`：10/10 通过。
- 斗地主新增页面与导出工具 ESLint 通过；全量 lint 仍有 9 项既有页面的 React effect 规则问题（非本轮引入）。
- `cd client && npm run build`：通过，保留既有单 chunk 超 500 kB 警告。
- 临时 v7 数据库 migration、完整性检查和外键检查通过；浏览器实测创建、录入、结算、总结与下载提示均正常。
- `bash dev-sh/start-dev.sh`：开发数据库成功从 v6 升级到 v7，后端根路径返回 HTTP 200，Vite 成功监听 `127.0.0.1:5173`。
- 本地浏览器验证创建弹窗：默认“胜方只加分”呈青绿色实底；切换“三人互补记分”后呈紫色实底且 `aria-pressed=true`；无控制台告警或错误。
- 本地浏览器创建临时牌局并导出 PNG：三张名次人物分别位于各自积分榜卡片，下载成功提示正常；临时牌局已删除。

最后更新：2026-08-03
