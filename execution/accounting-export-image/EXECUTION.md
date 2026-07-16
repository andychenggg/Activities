# 活动账本导出分享图执行记录

## 状态

- 状态：MVP 已实现，生产已发布；交互 bug 修复已再次发布
- 对应计划：`future/accounting-export-image/plan/PLAN.md`
- 开始时间：2026-07-16
- 当前阶段：前端导出分享图已接入活动详情页，完成生产发布和交互 bug 修复发布

## 已完成

- 新增浏览器原生 SVG → Canvas → PNG 导出工具。
- 导出内容包含活动名称、参与人数、总支出、平账方案和支出明细。
- 支持文件分享的移动端调用系统分享面板；其他环境自动下载 PNG。
- 抽取平账方案算法，详情页导出和统计卡片复用同一实现。
- 将“导出分享图”按钮放到活动标题右侧，避免被平账弹窗或页面滚动区域遮挡。
- 将图片导出和链接分享合并到“导出与共享”栏，活动名称编辑不再影响导出操作。
- 将导出动作拆为“下载分享图”和“分享图片”；网页端明确下载，iPhone 使用系统分享面板。
- 未修改数据库、后端接口和现有链接分享流程。

## 待办事项

- 暂无 MVP 阻塞项。
- 后续可根据真实使用反馈增加 PDF、分页图片或导出预览。

## 涉及文件

- `client/src/utils/accountingSettlement.js`
- `client/src/utils/accountingExport.js`
- `client/src/components/StatsCard.jsx`
- `client/src/pages/ActivityDetail.jsx`

## 验证记录

- `cd client && npm run lint`：通过。
- `cd client && npm run build`：通过；保留项目已有的单 chunk 超 500 kB 警告。
- `git diff --check`：通过。
- `curl http://127.0.0.1:5173/src/pages/ActivityDetail.jsx`：确认开发服务已加载“导出分享图”按钮。
- `curl http://127.0.0.1:5173/src/pages/ActivityDetail.jsx`：确认开发服务已加载“导出与共享”“下载分享图”“分享图片”。
- `cd client && npm run lint`：通过（开发环境修复后）。
- `cd client && npm run build`：通过（开发环境修复后）。
- `git diff --check`：通过（开发环境修复后）。
- `bash release-sh/deploy-prod.sh check`：通过；生产 schema `5 -> 5`，未执行 migration。
- `bash release-sh/deploy-prod.sh all`：通过；release `20260715221355-d549b12785b1`，前后端健康检查通过。
- 生产备份：`/var/backups/scorehub/20260715221355-d549b12785b1/accounting.db`。
- `bash release-sh/deploy-prod.sh check`：通过；本次生产 schema `5 -> 5`，未执行 migration。
- `bash release-sh/deploy-prod.sh all`：通过；release `20260716154256-f296379d0495`，前后端健康检查通过。
- 本次生产备份：`/var/backups/scorehub/20260716154256-f296379d0495/accounting.db`。

## 阻塞与恢复提示

- 当前工作区原有 `execution/texas-holdem/EXECUTION.md` 修改未触碰。
- 浏览器真实文件分享能力依赖运行环境；下载 PNG 是统一兜底路径。
