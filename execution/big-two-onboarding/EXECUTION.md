# 执行记录：锄大D新手引导、功能发现与默认/高级设置（第一期）

计划：`future/big-two-onboarding/plan/PLAN.md`

## 状态

已上线（release `20261209040240-911e19776e1e`，提交 `1f2755c`，最后更新 2026-12-13）

## 计划步骤

- [x] 前端罚分计算 `client/src/utils/bigTwoScoring.js`（与 `server/big-two.js` 一致，用于预览和示意图）
- [x] 列表页指南：按参考文章结构（作者自述 → 一图看懂 → 三步上手 → 规则概览【分类】+粗体名称（场景）→ 默认规则详解 1、2、3 + 注意 + 【特殊案例】→ 功能 → 结尾号召/网址/关注作者/更多玩法）
- [x] 建局弹窗：默认规则卡（一句话 + 实时示例）+ 高级设置折叠 + 恢复默认（默认值不变）
- [x] 对局页：新增一把说明与本把罚分实时预览、“怎么记分”规则弹窗
- [x] Dashboard 描述改为 2–4 人线下
- [x] lint/build；Playwright 390/1280 截图，无横向溢出、无控制台错误
- [x] Mac Simulator 验收（2026-12-09，iPhone 16 Pro / iOS 18.6 Safari，后台控制，未写入数据）
- [x] 更新 README.md、docs/USER.md、docs/DEVELOPER.md

## 已完成

- 2026-12-09：计划确认（不做示例牌局；线上对局另立项）。

## 涉及文件

- 新增：`client/src/components/bigTwo/{BigTwoGuide,BigTwoVisuals,BigTwoRulesDialog}.jsx`、`client/src/utils/bigTwoScoring.js`
- 修改：`client/src/pages/BigTwoHome.jsx`、`client/src/pages/BigTwoGame.jsx`、`client/src/pages/Dashboard.jsx`（仅锄大D描述一行）、`README.md`、`docs/USER.md`、`docs/DEVELOPER.md`（仅锄大D段落）
- 复用算账引导未提交的 `components/accounting/GuideVisuals.jsx`（MiniAvatar）、`config/siteInfo.js`、`SiteFooter.jsx`，提交前需先提交或一起提交这些依赖。

## 验证结果

- 2026-12-09：`npm run lint` 0 error（唯一 warning 在算账的 PersonTable.jsx）；`npm run build` 通过。
- Playwright（mock API，不写库）390×844 与 1280×900：列表空/非空、建局、高级设置、对局、规则弹窗、新增一把罚分预览均正常，无横向溢出、无控制台错误。

## 阻塞点

- Simulator（2026-12-09 通过）：经 SSH 隧道访问开发前端。锄大D列表与指南展开/收起、指南全文滚动（概览、三步上手、默认规则详解、特殊案例、你可能不知道的功能、结尾推广）显示正常；创建弹窗默认规则卡片（默认 chip + 剩 9 张示例 36 分）、高级设置展开、切换手动张数后显示“已自定义”/9 分/恢复默认，恢复默认后回到默认；牌局页“怎么记分”弹窗正常，“新增一把”按钮单行；新增一把弹窗输入 9 张实时显示“罚 18 分”。全部取消未保存，无写入。
- Simulator 操作提示：需 Mac 开隧道 `ssh -N -L 5173:127.0.0.1:5173 -L 3002:127.0.0.1:3002 <服务器>`；后台模式无法向地址栏键入，改为页面内点击导航；滚动用拖拽手势；与其他对话共用 Simulator，用完立即释放。

## 恢复提示

- 与活动算账引导（`execution/accounting-onboarding/`）同时未提交，提交时只提交锄大D相关文件。
- 参考文章：https://mp.weixin.qq.com/s/9Pe8GKfwPPNGOWnNyCRUog（五子棋规则，作者自述开头、规则概览带适用场景、编号步骤 + 注意 + 特殊案例、结尾号召与往期精选）。
- 讲解图文并茂：一句话 + 一张 React 示意小图，不堆文字。
