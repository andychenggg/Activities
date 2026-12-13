# 执行记录：斗地主新手引导、功能发现与默认/高级设置

计划：`future/dou-dizhu-onboarding/plan/PLAN.md`

## 状态

已上线（release `20261209040240-911e19776e1e`，提交 `7b75660`，最后更新 2026-12-13）。

## 计划步骤

- [x] 前端计分 `client/src/utils/douDizhuScoring.js`（与 `server/dou-dizhu.js` 一致，1152 种组合对拍 0 差异）
- [x] 建局弹窗：只填三个名字 + 默认规则卡（一句话 + 实时算例）+ 高级设置折叠 + 恢复默认；默认积分模式改为三人互补
- [x] 对局页：“怎么记分”规则弹窗、新增一把实时得失预览、底分“叫了几分就填几分”、空记录引导；手机端标题与按钮分两行
- [x] 截图脚本 `client/scripts/capture-dou-dizhu-guide.cjs` → `client/public/guide/dou-dizhu/*.jpg`（11 张，真实页面 + 橙色高亮）
- [x] 列表页指南 `components/douDizhu/DouDizhuGuide.jsx`（作者自述 → 一图看懂 → 适合/不适合 → 三步上手 → 规则概览 → 默认规则详解 + 注意 + 特殊案例 → 功能 → 结尾）
- [x] Dashboard 斗地主描述改为 3 人线下
- [x] lint/build；Playwright 390/1280 自检
- [x] Mac Simulator（iPhone 16 Pro / iOS 18.6 Safari）审查
- [x] 更新 README.md、docs/USER.md、docs/DEVELOPER.md

## 涉及文件

- 新增：`client/src/utils/douDizhuScoring.js`、`client/src/components/douDizhu/{DouDizhuGuide,DouDizhuRulesDialog}.jsx`、`client/scripts/capture-dou-dizhu-guide.cjs`、`client/public/guide/dou-dizhu/*.jpg`
- 修改：`client/src/pages/DouDizhuHome.jsx`、`client/src/pages/DouDizhuGame.jsx`、`client/src/pages/Dashboard.jsx`（仅斗地主描述一行）、`README.md`、`docs/USER.md`、`docs/DEVELOPER.md`（仅斗地主段落）
- 依赖算账引导未提交的 `config/siteInfo.js`、`SiteFooter.jsx`；`DouDizhuHome.jsx` 的页脚改动属于算账引导那批。
- 无后端、数据库改动。

## 验证结果

- `npm run lint` 0 error（唯一 warning 在 PersonTable.jsx，改动前已存在）；`npm run build` 通过。
- 前端计分与 `server/dou-dizhu.js` 对拍 1152 种组合，0 差异。
- Playwright（mock API，不写库）：列表页含展开指南 390/1280 无横向溢出、无失效图片、无控制台错误/警告；对局页与规则弹窗 390 无溢出。
- Simulator：列表页指南自动展开、截图清晰；建局弹窗默认卡、高级设置展开、切换胜方只加分后提示变化/额外翻倍禁用/出现“恢复默认”均正常；取消，未创建数据。
- 开发后端容器原为 2026-07 旧镜像（无斗地主路由，列表 404）：已备份 `server/db-data-dev/accounting-dev.db.bak.20261209084431`，按 start-dev.sh 流程重建并迁移开发库。

## 未验证

- Simulator 未走“新增一把/结算”写入流程（该账号无牌局，避免写入用户数据）；该部分由 Playwright mock 覆盖。

## 恢复提示

- UI 改动后重跑：`NODE_PATH=<含 playwright-core 1.49 的 node_modules> node client/scripts/capture-dou-dizhu-guide.cjs`（本机可用 `/root/code/qmt_web/quanti/dashboard/web/node_modules`）。
- 参考微信文章服务器上抓取被拦，按此前记录结构执行。
