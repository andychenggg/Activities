# 桌球记分模块执行记录

状态：已上线（release `20260804154809-482e4492d52f`，schema v12；追分结束流程修复见 release `20260804181008-9e74fd268920`）

## 当前范围

- 中式八球保留既有双人球局、三类得分、抢分结束与全屏记分能力，并支持可回退的目标总分手动调整。
- 追分记分新增 2/3 人球局 CRUD、持续账本、两种算分方式、五类结果、可选倍率、全屏记分、手动直接改分和全局最近一次回退。
- 追分不提供公开分享、实时协作、抢分自动结束或结算。

## 已完成

- 新增 schema v9：`chase_score_games`、`chase_score_players`、`chase_score_events`、`chase_score_event_results`，并在 `schema.sql` 和显式 migration 同步；删除球局会级联删除账本数据。
- 新增追分纯汇总模块与受登录保护 API，所有详情、写入、回退和删除均做 owner 隔离。事件固化底分、倍率、算分方式及各玩家实际增减分。
- 完成追分球局搜索、创建、编辑、删除、详情、配置展示、类型统计和最近事件展示；人数创建后锁定，逐人初始分可编辑。
- 全屏采用 Fullscreen API 与固定全视口降级。两人显示蓝红双区、三人显示蓝红黄三等区；黄色使用深色文字保证可读性。
- 全屏操作面板支持普胜、小金、大金、黄金九、犯规；互补模式可选对手，开启翻倍时可输入倍率；面板挂载在全屏根节点内，避免操作弹窗退出原生全屏。
- 新增 schema v11 `chase_score_events.is_manual` 和 `POST /chase-score/games/:gameId/manual-score-events`：将任一玩家总分直接调整为目标整数，账本只记录实际差额；汇总跳过五类类型计数，最近事件明确标注“不计类型统计”，且可由既有全局回退撤销。
- 新增中式八球 schema v10：得分账本支持 `manual_deduction` 调整事件及快照。手动修改输入目标总分；提高分数时差额作为普胜写入，降低分数时按普胜、接清、炸清的优先级回扣；回退该调整会恢复被删或被缩减的原记录。
- 修正抢分局数展示：全屏比分中央显示“（2N−1）”最多局数，抢 15 分显示“（29）”；该标记不接收指针事件，不影响任一方点击记分。
- 移除球种限定文案与旧占位路由，改用 `/games/billiards/chase-score` 及详情路由；同步 README、用户/开发者文档和本计划。
- 接入七张桌球素材：总入口使用 8/9 号球标志；中式八球页展示 8 球开球阵型；追分页展示 4/6/7/9 球常见开球阵型带，不改变现有记分流程。
- 中式八球与追分列表页新增“返回桌球记分”入口，统一回到桌球模块首页；球局详情页原有的“返回列表”入口保持不变。
- 新增 schema v12：两类球局持久保存累计计时和当前启动时刻，追分补充可恢复的完成状态；详情统一返回 `timer.elapsed_ms`、`timer.started_at_ms` 和 `timer.running`。
- 新增两类球局启动/停止计时和手动结束接口，追分新增重新开启接口；完成状态拒绝普通记分、手动改分、回退和再次启动计时，重新开启保留累计时间且保持暂停。
- 按两张参考图重构八球与追分全屏记分台：纯色红蓝黄黑白区域、中央/底部计时板、白色次数统计、绿色类型按钮及紧凑对象选择弹窗；横屏完整展示，竖屏显示旋转提示和退出入口。
- 八球手动结束或抢分自动结束均冻结计时并退出全屏；追分双人/三人布局分别使用蓝红和蓝红黄等宽面板，界面文案统一为“黄金九”。

## 涉及文件

- `server/schema.sql`、`server/migrations/index.js`
- `server/chase-score.js`、`server/chase-score-routes.js`、`server/app.js`、`server/server.Dockerfile`
- `server/test/chase-score.test.js`、`server/test/chinese-eight-ball.test.js`、`server/test/migrations.test.js`
- `client/src/App.jsx`、`client/src/api/api.js`
- `client/src/components/ChaseScoreFormFields.jsx`
- `client/src/pages/ChaseScoreHome.jsx`、`client/src/pages/ChaseScoreGame.jsx`、`client/src/pages/ChineseEightBallGame.jsx`、`client/src/pages/BilliardsHome.jsx`、`client/src/pages/Dashboard.jsx`
- `client/src/utils/chaseScoreForm.js`、`client/src/utils/chineseEightBallForm.js`
- `asset/billiards-eight-ball-mark.png`、`asset/billiards-nine-ball-mark.png`
- `asset/billiards-rack-eight-ball.png`、`asset/billiards-rack-four-ball.png`、`asset/billiards-rack-six-ball.png`、`asset/billiards-rack-seven-ball.png`、`asset/billiards-rack-nine-ball.png`
- `README.md`、`docs/USER.md`、`docs/DEVELOPER.md`

## 验证结果

- `cd server && npm test`：通过（18 项）；覆盖 v11→v12 migration、owner 隔离、计时启动/暂停/继续、刷新后累计、手动与自动结束、重新开启、完成状态写入拒绝，以及既有 2/3 人、五类类型、个人与互补算分、双对手、犯规、倍率、历史固化、手动改分统计隔离与回退。
- `cd server && npm test`：通过；另覆盖中式八球 v9→v10 迁移、目标总分增加、按普胜/接清/炸清优先级减少与可回退恢复。
- `cd client && npx eslint src/pages/ChaseScoreGame.jsx src/api/api.js` 与 `cd client && npm run build`：通过；构建保留既有单 chunk 超 500 kB 警告。全仓 `npm run lint` 仍被 9 个既有 React 规则错误阻断，均不在本次文件。
- 素材接入后定向 lint（`BilliardsHome.jsx`、`ChineseEightBallHome.jsx`、`ChaseScoreHome.jsx`）通过；Vite 构建确认七张 PNG 均进入产物；本地浏览器检查总入口、八球列表页和追分页，图片加载、文案和空状态均正常。
- 共享开发数据库此前已从 v8 升级到 v9；本次已再次备份后执行 v9→v11（先重建中式八球事件表、再追加追分字段），重建开发后端容器，并确认完整性和外键检查通过。
- 已通过本地页面创建三人互补翻倍球局、进入全屏、打开操作面板、提交记分并删除测试球局；全局回退由 API/后端测试覆盖。
- 使用独立临时 v11 数据库完成手动改分页面联调：将甲方从 0 直接改为 17，确认五类统计仍全为 0、事件显示“不计类型统计”，并由全局回退恢复到 0；页面控制台无应用错误。
- 使用 Xcode 16.4 的 iPhone 16 Plus Simulator（iOS 18.6）在 Safari 打开本机 `127.0.0.1:5173`，确认中式八球移动端页面可访问，竖屏安全区、卡片、底部浏览器栏与既有测试球局展示正常；已将此流程补入项目 `AGENTS.md`，作为移动端 UI 改动的验收方法之一。
- 返回入口改动后，`ChineseEightBallHome.jsx` 与 `ChaseScoreHome.jsx` 的定向 lint 及前端生产构建通过；在 Xcode iPhone Simulator 实际点击中式八球“返回桌球记分”，已回到 `/games/billiards`。追分页使用相同的固定跳转目标，未对现有球局执行写入操作。
- 按验收反馈替换 `asset/billiards-rack-eight-ball.png`：以用户提供的 15 球原图为唯一内容来源，仅移除洋红背景，保留 1–15 全部数字、颜色与原始排布；输出为 1254×1254 RGBA PNG，透明角点已检查。
- 开发后端镜像已重建，共享开发数据库在备份后执行 v11→v12；`db:status` 确认当前与最新版本均为 12、完整性为 `ok`、外键问题为 0。
- 定向 ESLint 与 Vite 生产构建通过；使用 Xcode 16.4 的 iPhone 16 Plus Simulator（iOS 18.6）在 Safari 实测八球和三人追分横屏、类型弹窗、计时启动/暂停及退出全屏，并实际旋转到竖屏确认旋转遮罩、退出按钮、Safari 底栏和 Home Indicator 安全区；未对现有测试球局提交记分写入。
- 后续恢复固定视口工具并以 1060×602 复核八球全屏 DOM 与截图；页面使用 `100dvh`、安全区内边距、横屏弹性尺寸和竖屏媒体查询。700×410 仍作为更小横屏的后续视觉回归档位。
- 按 Simulator 反馈将八球记分台安全区外圈改为纯黑，并把抢 15 的局数提示简化为中央大号“（29）”；补充 `viewport-fit=cover`、Web App manifest 和 iOS standalone 元数据。支持 Fullscreen API 的浏览器改为在点击事件内立即请求原生全屏；iPhone Safari 标签页继续使用固定全视口降级，从主屏幕 Web App 打开可隐藏 Safari 地址栏和工具栏。
- 在 iPhone 16 Plus Simulator（iOS 18.6）重新载入并进入八球记分台，确认左右安全区和记分台外圈均为黑色、旧“抢 15 分 · 最多 29 局”文案已消失、中央大号“（29）”可见；Safari 分享面板已读取 ScoreHub 名称和图标。Safari 标签页地址栏仍按 iOS 系统设计保留。
- 按主屏幕 Web App 验收反馈再次收紧八球记分台：移除根节点安全区外边距，外框缩至 2px；红、蓝、黑、深蓝区域直接铺满独立应用视口，仅在姓名与底部按钮内部避让刘海和圆角。中央时间改为整栏定宽居中并降低响应式字号，时间单位与“（29）”共用中央栏中心线。
- 直接在 iPhone 16 Plus Simulator（iOS 18.6）已安装的 ScoreHub 主屏幕 Web App 中验收，而非 Safari 标签页：无地址栏/工具栏，`00:00:39` 完整显示且与“（29）”居中，记分台内容铺满 2796×1290 横屏截图，仅保留 2px 网页边框和设备自身安全区。`ChineseEightBallGame.jsx` 定向 ESLint、Vite 生产构建及 `git diff --check` 均通过；构建只保留既有单 chunk 警告。
- 按中式八球 UI 验收反馈调整全屏记分台：沿用追分的安全区根节点、等宽七按钮控制栏和“球局设置”入口，保留中间计时/抢局数区域；在 1060×602 横屏视口下确认左右 padding、按钮布局、设置入口和控制台状态正常。

## 恢复提示

追分 API 前缀为 `/chase-score/games`；手动改分使用 `manual-score-events` 与 `is_manual=1`，不得增加类型统计。中式八球的目标总分调整端点为 `/chinese-eight-ball/games/:gameId/manual-score`。计时使用服务端 Unix 毫秒时间，页面只在本地逐秒刷新；停止或结束时再累计写库。任何新增写入都必须保存实际 `score_delta`，不能用当前配置回算历史。生产发布前先读本文件与 `future/billiards-score/plan/PLAN.md`，并仅使用统一发布脚本；不得用开发数据库覆盖生产数据库。

最后更新：2026-12-13
