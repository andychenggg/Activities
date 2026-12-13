# 执行记录：活动算账新手引导、功能发现与默认/高级设置

计划：`future/accounting-onboarding/plan/PLAN.md`

## 状态

已上线（release `20261209040240-911e19776e1e`，提交 `72774f7`，最后更新 2026-12-13）。

## 计划步骤

- [x] 作者信息集中配置 `client/src/config/siteInfo.js`；顶部栏 GitHub 图标；浏览类页面低调页脚；登录页署名
- [x] 算账首页：场景图文说明、三步上手示意图、功能发现、生成示例账本
- [x] 详情页：区块顺序 人员 → 支出 → 结算 → 分享；顶部三步进度；无支出时结算区示意占位
- [x] 默认/高级设置：按份数分摊开关（默认 AA）、人员模板改名并加说明、分享有效期默认 7 天收进“修改有效期”
- [x] 公开分享页署名卡片、分享图片底部网址与作者
- [x] lint/build；Playwright 手机（390）/桌面（1280）截图验收
- [x] 更新 README.md、docs/USER.md、docs/DEVELOPER.md

## 已完成

- 研究参考文章：每条规则一句话 + 一张演示小图；作者介绍开头、关注入口结尾。
- （第一轮）指南插图为 React/MUI/SVG 示意图；第二轮已按用户反馈换成真实截图。示例数据在 `utils/accountingSampleData.js`：总 1400、3.5 份、阿杰→小红 200、阿强→小明 120。
- 头像取名字最后一个字（小明/小红、阿强/阿杰首字相同）。
- 指南折叠状态：用户未操作过时，无活动展开、有活动收起；用户点过后记在 localStorage。
- 页脚只加在 Dashboard、各模块首页、设置页、登录页；记分/牌局/全屏页未加。

## 第二轮（用户反馈：指南与实际页面 UI 对不上）

- 指南插图全部改为真实页面截图（390px iPhone 宽度、2x），橙色框高亮要点的控件；由 `client/scripts/capture-accounting-guide.cjs` 生成到 `client/public/guide/accounting/`（8 张 JPG，约 450 KB，懒加载）。脚本拦截 API 返回示例数据，不登录、不写库。UI 改动后重新运行即可。
- 指南文案改为页面上的真实名称：「人员」「添加」「支出记录」「提交」「查看最佳平账方案」「人员模板」「导出与共享」。
- 发现并修复：支出录入的提交按钮原名“结算”，与结算区冲突 → 改为“提交”；人员模板弹窗标题“常用人员配置模板” → “人员模板”。
- 发现并修复：手机上支出表最小宽 500px，需横向滚动才能看到“提交”。手机布局改为两行堆叠（谁支付的+金额 / 备注+提交），表格固定列宽、不再横向滚动；顺带把 `-webkit-appearance` 改为 `WebkitAppearance`，消除控制台警告。
- 详情页进度提示、无支出时的结算占位、份数提示改为引用真实按钮名称；结算占位改用真实转账清单截图。
- `components/accounting/GuideVisuals.jsx` 不再被算账模块使用，但 `components/bigTwo/BigTwoVisuals.jsx`（另一会话的锄大D引导工作）引用其中的 `MiniAvatar`，所以保留未删。

## 涉及文件

新增：
- `client/src/config/siteInfo.js`
- `client/src/components/SiteFooter.jsx`
- `client/src/components/accounting/AccountingGuide.jsx`、`GuideVisuals.jsx`、`ActivitySteps.jsx`、`PublicShareCredit.jsx`
- `client/src/utils/accountingSample.js`、`accountingSampleData.js`

修改：
- `client/src/App.jsx`（顶部栏 GitHub 图标）
- `client/src/pages/AccountingHome.jsx`、`ActivityDetail.jsx`、`PublicShare.jsx`、`Login.jsx`
- `client/src/components/PersonTable.jsx`、`client/src/components/ExpenseTable.jsx`、`client/src/components/StatsCard.jsx`
- `client/scripts/capture-accounting-guide.cjs`、`client/public/guide/accounting/*.jpg`
- `client/src/utils/accountingExport.js`
- 页脚：`Dashboard.jsx`、`Settings.jsx`、`BigTwoHome.jsx`、`DouDizhuHome.jsx`、`BilliardsHome.jsx`、`ChineseEightBallHome.jsx`、`ChaseScoreHome.jsx`、`TexasHoldemHome.jsx`、`StockCostHome.jsx`
- 文档：`README.md`、`docs/USER.md`、`docs/DEVELOPER.md`

无后端、数据库改动。

## 验证结果

- `npm run lint`：0 error，1 warning（PersonTable 未使用的 eslint-disable，改动前已存在）。
- `npm run build`：通过（单 chunk 超 500 kB 为已知警告）。
- Playwright（Chromium，拦截 API 返回模拟数据，不登录、不写库）：算账首页（空/有活动）、详情（完整/空/无支出）、Dashboard、公开分享页，390 与 1280 宽度均无横向滚动。
- 控制台：仅有改动前就存在的警告（ExpenseTable 的 kebab-case CSS、StatsCard 列表 key）。

- Mac Simulator（iPhone 16 Pro，iOS 18.6 Safari，经 SSH 隧道 5173+3002 访问开发环境，用户自行登录）：
  - 算账首页：已有活动时指南默认收起，展开后真实截图清晰、无横向溢出；页脚与顶部 GitHub 图标正常。
  - “生成这个示例账本试试”在真实开发后端跑通：创建活动、4 人（阿杰 0.5 份）、4 笔支出，自动跳转详情；进度条显示第 3 步。
  - 详情页：支出录入两行布局正常、“提交”无需横向滚动；结算 +120/+200/−120/−200；最佳平账方案弹窗 阿杰→小红 200、阿强→小明 120，与指南截图一致。
  - 发现并修复：手机上“结算详情”名字被挤成一字一行 → `StatsCard.jsx` 手机端改为两列（名字+总付 / 总结算），热更新后复验正常。
  - 验收后已在页面上删除示例活动，开发库只剩用户原有活动。

## 未验证

- 分享图片的新增署名行未实际导出查看。

## 阻塞点

无

## 恢复提示

- 讲解必须图文并茂，插图必须是真实页面截图（脚本生成），不要自绘与页面不一致的示意图。
- 作者/联系方式只改 `siteInfo.js`。
