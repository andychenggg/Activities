# 桌球新手指南执行记录

状态：已上线（2026-12-10 release 20261210080930-f4804e12f70e）
工作区：`/root/code/Activities/.claude/worktrees/billiards-user-guide-554076`（分支 `claude/billiards-user-guide-554076`）

## 计划

见 `future/billiards-onboarding/plan/PLAN.md`。

## 已完成

- 参考文章用浏览器读取（服务器直连被微信验证页拦截）：结构为作者自述 → 规则概览【分类】+ 粗体名称（场景）→ 编号步骤 + 注意 → 【特殊案例】→ 结尾号召。插图是游戏真实画面，因此本指南全部用真实页面截图。
- 桌球首页：用途说明改为“线下打台球时用手机当记分牌”；新增“第一次用？三步开打”；两个入口卡补充“适合：……”。
- 中式八球、追分列表页各加折叠指南（`components/billiards/EightBallGuide.jsx`、`ChaseScoreGuide.jsx`，共用 `GuideParts.jsx`）：一图看懂、适合/暂不适合、四步上手、规则概览、默认规则详解、特殊案例、你可能不知道的功能、结尾。截图可点开放大。无球局默认展开，开合状态存 localStorage（`utils/guidePref.js`）。
- 建局弹窗默认/高级拆分（`collapsible` 属性，编辑弹窗不传、保持原样）：
  - 八球默认只填双方名字 + 默认规则卡（每局 1 分、无结束条件、示例 3:2）；高级设置含名称、三种得分（手机上改为一行三列）、结束判定，每项附场景，非默认时显示“恢复默认”；高级字段有校验错误时自动展开。
  - 追分默认只选人数、填名字 + 默认规则卡（0 分起、个人增减、4/7/10/4/犯规扣 1、不翻倍、示例 4 和 6）；高级设置含名称、初始分、算分方式、五类底分、额外翻倍。
- 未改任何默认值、后端、数据库。
- 截图脚本 `client/scripts/capture-billiards-guide.cjs`，生成 23 张到 `client/public/guide/billiards/`（约 1.8 MB）。
- README、docs/USER.md、docs/DEVELOPER.md 已同步。

## 验证结果

- 定向 ESLint 通过；`npm run lint` 0 error（1 个既有 warning，不在本次文件）；`npm run build` 通过（既有单 chunk >500 kB 警告）。
- 23 张截图逐张核对：按钮文字、比分、预览分数与真实页面一致（示例数据由 `server/*` 的 `buildSummary` 计算，追分加减按路由同一公式）。
- Playwright 390×844，Chromium 与 WebKit：桌球首页、八球列表、追分列表（空列表、指南展开）无控制台错误、无破图、指南内无横向溢出。首页报出的两个溢出元素是既有的入口卡圆形图标容器，页面本身不横向滚动。
- 2026-12-09 Mac iPhone 16 Plus Simulator（iOS 18.6 Safari，经用户同意临时用本 worktree 的 Vite 接管 5173，结束后已恢复 master 的 Vite）：桌球首页三步卡片、中式八球/追分列表页指南、两个建局弹窗的默认规则卡与高级设置展开均显示正常，无溢出。
- Simulator 审查中发现：点图放大后横屏截图在竖屏手机上仍然很小。已修复：`Shot` 改为全屏查看，竖屏看横图时自动旋转 90° 铺满屏幕高度，并提示“点任意处关闭”；已在 Simulator 复查。lint 0 error，build 通过。
- 未做：真实后端建局联调（审查时只打开建局弹窗后取消，未写入数据；表单提交数据结构未变）。

## 待办

- 待用户验收后按需提交（中文提交信息，只提交本任务文件）。
- 用户确认追分“小金/大金/黄金九”口径，以及追分默认是否改为增减互补。
- 用户验收后提交（中文提交信息），合并回 master。

## 恢复提示

- 本 worktree 的 `client/node_modules` 是指向 master `client/node_modules` 的符号链接（已被 gitignore）。
- 截图：在 `client` 起 Vite（例如 `npx vite --host 127.0.0.1 --port 5180 --strictPort`），然后
  `NODE_PATH=/root/code/qmt_web/quanti/dashboard/web/node_modules GUIDE_BASE_URL=http://127.0.0.1:5180 node client/scripts/capture-billiards-guide.cjs`。
  注意德扑 worktree 的截图脚本也用 5180，别同时跑。

最后更新：2026-12-09


## 2026-12-10 用户验收

- 用户经 5180 单独预览审阅，指出结尾“倒金字塔”式居中排版；已改为左对齐分块（网址卡、关注作者卡、两列玩法按钮），开头介绍、截图说明左对齐，规则/默认规则详解改悬挂缩进。
- 用户确认无问题：小金/大金/黄金九含义按现文案；追分默认保持“个人增减”。
- 审查用临时 Vite 配置已删除，5180 预览已停止。

## 2026-12-10 生产发布

- 分支提交 4d0f03b，合并 master f4804e1，经用户确认 push。
- deploy-prod.test.sh 10/10 PASS；check 通过（schema 15→15，无 migration）；deploy-prod.sh all 完成 release 20261210080930-f4804e12f70e。
- 发布后：首页、/api/auth/status、/guide/billiards/eight-overview.jpg 为 200，匿名 /api/chinese-eight-ball/games 为 401，前端 bundle 含“中式八球记分指南”。
