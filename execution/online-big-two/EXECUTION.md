# 锄大D线上对局：执行记录

计划：`future/online-big-two/plan/PLAN.md`
分支：`claude/online-big-two-d6450b`（worktree `/root/code/Activities/.claude/worktrees/online-big-two-d6450b`）
schema：v18（依赖 v16 线上德扑、v17 线上斗地主先合并）

## 状态

已上线。2026-12-11 合并 master（含线上斗地主 v17，合并提交 `ab32928`）后快进 master 并 push；生产 release `20261211031651-ab32928bc7db`（commit `ab32928`），生产库 v17 → v18（用户在交互终端输入 `MIGRATE PROD 18`）。发布前隔离测试 10/10、check 通过（容器内后端 147 项、临时副本演练 17 → 18）；发布后 status 完整性 ok、外键 0，首页与 `/api/auth/status` 为 200，匿名访问锄大D列表、线上牌桌读写与 `/api/dashboard/in-progress` 为 401，无效邀请令牌为 404。

## 已完成

- 2026-12-11 读完 CLAUDE.md、线上德扑计划、线上斗地主分支（计划、纯规则、状态机、路由、电脑、前端牌桌）和现有锄大D代码。
- 2026-12-11 写计划并与用户逐项确认 10 条规则（见 PLAN.md“已确认规则”）。提交 `d1f289e`。
- 2026-12-11 后端：牌型规则、单把状态机与 `buildSeatView`、三档电脑、schema v18、牌桌 API、app.js 线上牌局读取/锁定。提交 `71ad6f8`。
- 2026-12-11 前端：建局“线下记分 / 线上对局”切换、大厅、牌桌（竖屏/横屏两套布局）、每把结算浮层、游客入口 `/?bigtwo=`、记录页只读与“回到牌桌”。提交 `27d8355`。
- 2026-12-11 文档：README、docs/USER.md、docs/DEVELOPER.md、CLAUDE.md 概览/schema/路径。
- 2026-12-11 用户新增需求：暂停、记牌器、电脑残局算账。用户确认普通和困难都要在“跑不了”时压制；随后补充“下家报单、自己 ≤7 张、另外两家被抓时应放小单让他走”，合并为“先估现在结束谁罚得多，再决定放走还是顶住”。暂停与斗地主分支一致（任一在座真人可暂停/继续，列加在未发布的 v18 里）。提交 `0f8e1bc`（暂停与记牌器）、`dadb367`（电脑残局）。

## 待办

- 合并顺序：先合并线上斗地主（v17），再合并本分支（v18）；合并后把 `server/test/migrations.test.js` 中 `[..., 16, 18]` 版本数组改为含 17，并重跑全部测试。若斗地主放弃，把本分支 migration 改号为 v17。
- 两个分支都合并后，把共用的线上牌桌代码（`useOnlinePolling`、邀请/游客令牌、懒推进 tick、PlayingCard）抽成公共模块（见 PLAN.md“可复用部分”）。

## 涉及文件

- 后端新增：`server/big-two-cards.js`、`server/big-two-online.js`、`server/big-two-bot.js`、`server/big-two-online-routes.js`；测试 `server/test/big-two-cards.test.js`、`big-two-online.test.js`、`big-two-bot.test.js`、`big-two-online-api.test.js`。
- 后端修改：`server/app.js`、`server/schema.sql`、`server/migrations/index.js`、`server/server.Dockerfile`、`server/test/migrations.test.js`。
- 前端新增：`client/src/pages/BigTwoOnlineGame.jsx`、`BigTwoOnlinePublic.jsx`、`client/src/components/bigTwo/online/*`、`client/src/utils/bigTwoCards.js`。
- 前端修改：`App.jsx`、`api/api.js`、`pages/BigTwoHome.jsx`、`pages/BigTwoGame.jsx`、`pages/Dashboard.jsx`。

## 验证结果

- `cd server && npm test`：96/96 通过（宿主 Node 20.19.6）。
- `cd client && npm run lint`：0 error（1 个既有 warning 在 PersonTable.jsx）；`npm run build` 通过（单 chunk 超 500 kB 为已知警告）。
- `bash dev-sh/start-dev.sh --own-backend`：本 worktree 前端 5177、后端 3004，开发库副本迁移到 v18；共享开发库未动。
- Playwright（Chromium，iPhone 13 视口）：simtest 登录 → 建线上牌桌 → 电脑补满 → 竖屏打完第 1 把 → 切横屏 844×390 打完第 2 把，无控制台错误、无横向溢出；记录页罚分与规则一致（含 8 张以上 ×2、剩 2 翻倍）。首轮发现竖/横屏结算面板被挤压截断，已改为整桌浮层并复测通过。
- Playwright 游客流程：未登录上下文打开 `/?bigtwo=` 邀请链接 → 坐下 → 开局后游客拿 ♦3 首出，无控制台错误。
- 暂停/记牌器/电脑残局：`npm test` 101/101；新增暂停服务测试（非创建者可暂停、路人不能、暂停期间电脑与超时冻结、继续后计时顺延、结束牌局清除暂停）与电脑残局测试（放走、顶住、打掉对 2、简单档不受影响）。本 worktree 开发库副本重新从共享库复制并迁移到 v18（旧副本已改名保留为 .bak）。Playwright 竖/横屏复测：记牌器条与花色详情、暂停浮层（3 秒内牌桌无变化）、继续后打完两把，无控制台错误；横屏顶部对手改为单行标签，避免与记牌器重叠。
- 划牌提牌：用户要求“划牌自动整理出规律牌型”，参照斗地主分支的滑动提牌实现。前端移植牌型识别（`bigTwoCombos.js`），新增前后端一致性测试（宿主 3/3 通过；只挂载 server 的 node:20 容器里自动跳过，避免阻塞发布预检）。`npm test` 104 项通过、3 项在无前端目录时才跳过。Playwright：每轮把整手划一遍，提出的同花、葫芦、顺子、单张、对子都被服务端接受；凑不出能出的牌时不选牌并提示；单击/再次单击/鼠标点选仍正常。
- 修复“取消不了托管”（用户在 Simulator 发现）：命令先惰性推进电脑再比 revision，托管时四家都在自动出牌，点击到达时 revision 几乎总已变化 → 409。改为接受推进前或推进后的 revision，意图类命令（托管开关、暂停/继续、准备、结束）不比较；出牌/不要仍受乐观锁保护。新增回归测试（旧代码下失败），`npm test` 105 项通过。斗地主分支 `executeCommand` 有同样写法，未改其分支，已在汇报中提示。
- 用户看到的多张“进行中”线上牌局（id 4–11）是 Playwright 自检脚本建的，只在本 worktree 的开发库副本里；脚本离开后 simtest 超时进入托管，所以打开时看到“托管中”。
- 未做：真实 iOS Safari / Simulator 验收（安全区、主屏 Web App）。

## 阻塞点

- 无。

## 恢复提示

- 先读本文件，再读 PLAN.md。
- 本分支 migration 版本 v18 在 master 上缺 v17（斗地主未合并）；只在本 worktree 的开发库副本（`--own-backend`）上跑 v18。
