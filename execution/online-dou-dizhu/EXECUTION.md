# 线上斗地主执行记录

状态：已上线。2026-12-11 合并到 master（`f0a57cc`）并 push；生产 release `20261211023158-bf75fac5aa48`（commit `bf75fac`），生产库 v16 → v17（用户输入 `MIGRATE PROD 17`），发布前隔离测试 10/10、check 通过，发布后 status 完整性 ok、外键 0，首页/auth 200，匿名访问线上接口 401，无效邀请 404
负责：Claude，worktree `/root/code/Activities/.claude/worktrees/online-dou-dizhu-51af96`（分支 `claude/online-dou-dizhu-51af96`）
计划：`future/online-dou-dizhu/plan/PLAN.md`（7 项规则 2026-12-10 已确认）
schema：占用 v17；线上德扑 v16 已进入 master（67ddae0），并已合并到本分支，顺序为 v16 → v17

## 计划步骤

1. [x] 纯规则模块 `server/dou-dizhu-cards.js` + 测试
2. [x] 电脑决策 `server/dou-dizhu-bot.js` + 测试
3. [x] schema v17 migration + `schema.sql` + migration 测试
4. [x] 线上状态机 `server/dou-dizhu-online.js`、路由 `server/dou-dizhu-online-routes.js` + API 测试
5. [x] 前端线上牌桌、创建入口、邀请页、Dashboard 标签
6. [x] Playwright iPhone 竖/横屏自检，三人（含电脑）完整打完一局
7. [x] 文档同步（README、docs/USER.md、docs/DEVELOPER.md、CLAUDE.md、斗地主指南“暂时不适合”文案）

## 已完成

- 2026-12-10：读完 CLAUDE.md、线上德扑计划与现有斗地主代码；写 PLAN.md；与用户确认 7 项规则。
- 2026-12-10：提交 `ac8154c`（计划、牌型规则、电脑决策、单把状态机）、`02e946f`（schema v17、对局接口、惰性推进）、`1504b76`（前端牌桌与模式切换），随后提交文档与记录。
- 实施中的取舍：单把状态整体存 `dou_dizhu_online_hands.state_json`，不拆座位手牌表和动作表；观众不需要令牌；超时立即托管并由普通档电脑代打。

## 验证结果

- 2026-12-11 第三轮反馈：①头像每次出牌闪一下——轮到谁时头像外层在“带倒计时圈 / 不带”两种结构间切换导致图片重新挂载，改为外层结构固定只切换圆环，Playwright 打 15 手头像元素不变、0 次重新请求；②加倍只允许没轮到叫分的农民（`canDouble`，无人可加倍时跳过加倍阶段），引擎测试覆盖三种叫分顺序；③选中 333 再点一张单牌 333 掉下：手指轻点抖到相邻牌被当成滑选、滑选又会替换已选的牌，改为横移超过 12px 才算滑选，已选牌时滑选只追加；触屏复现脚本验证 3 次抖动点击后再点第 4 张为 4 张、再滑 3 张为 7 张。`npm test` 112/112，lint/build 通过。

- 2026-12-11 第二轮反馈（电脑出牌）：拆牌改为在所有顺子组合里选手数最少、单牌最少（3344567889 → 33、44、56789、8）；首出先调小单（小对更多时打对），顺子、三带后出，大牌留着；对手剩 1 张不出单、剩 2 张不出对；门板改为地主上家（顶地主和队友的小单小对），地主下家用小牌过。`npm test` 112/112；与上一版各 1200 局对打胜场 49-50%（持平），未变弱；游客 + 电脑整把回归通过。

- 2026-12-11 用户试玩反馈 5 点后的改动：①在座真人可暂停/继续（v17 增加 `online_paused_at_ms`、`online_paused_by`，v17 尚未发布，直接改在 v17 里；worktree 开发库副本重新复制，旧副本改名 `accounting-dev.db.pre-pause-columns`）；②手牌滑动提牌（`smartPick`）；③电脑：地主下家顶牌、拆连对压小对、必胜接管；④记牌器；⑤横屏本来就支持，已复查。`npm test` 109/109；lint/build 通过；新旧电脑各 1200 局对打，新版胜场占 52.6%，当地主胜率 67%（旧 63%）；Playwright Chromium + WebKit iPhone 竖屏：记牌器、滑动提牌、暂停冻结倒计时与继续、844×390 横屏无溢出；游客 + 电脑整把回归通过。

- 2026-12-10 合并 master（含线上德扑 v16）后，提交 `929d703`：migration 顺序为 v16 → v17，v17 对没有斗地主表的极简库按存在性跳过；`npm test` 105/105 通过；client lint/build 通过；worktree 开发库重新从共享开发库（v15）复制，依次执行 v16、v17 后，WebKit 游客 + 电脑 + simtest 打完一把癞子并正确结算，无控制台错误。合并前只跑过 v17 的旧副本改名保留为 `server/db-data-dev/accounting-dev.db.pre-merge-v17-only`（不进版本库）。

- `cd server && npm test`：全部通过（含牌型 13 项、电脑、状态机、API 隐私与重放测试、migration v15 → v17）。
- 电脑自对局模拟：每种玩法、每档各 300 局，出牌全部合法、全部终局；胜场 简单 < 普通 < 困难。
- `cd client && npm run lint && npm run build`：通过，仅既有 PersonTable 警告和已知 >500 kB chunk 警告。
- Playwright Chromium iPhone 390×844 竖屏与 844×390 横屏：simtest + 2 个普通电脑打完一整把并结算（地主输，-6/+3/+3），无溢出、无控制台错误。
- Playwright WebKit：simtest（创建者）+ 游客“小王同学”+ 电脑，癞子玩法打完一把并结算（-48/+24/+24，炸弹 3 次）；第三个未入座上下文作为观众，只看到出过的牌和剩余张数。WebKit 唯一的控制台报错是页面跳转时被取消的通知未读数请求，与本功能无关。

## 阻塞点

- 无。v16 已在本分支之前；v16 在生产尚未执行，须由用户亲手输入 `MIGRATE PROD 16`（届时若一并发布本分支则为 17）后才发布。

## 恢复提示

- 先读本文件与 PLAN.md；worktree 内用 `bash dev-sh/start-dev.sh --own-backend`，不要把 v17 migration 跑进共享开发库。
- 本 worktree 的开发后端容器项目名 `activities-dev-wt-online-dou-dizhu-51af96`（合并后重启，后端 3005，库为 `<worktree>/server/db-data-dev/` 副本），用完 `docker compose -p activities-dev-wt-online-dou-dizhu-51af96 -f docker-compose.dev.yml down`。
- 待办（可选）：为线上模式补一张真实截图的新手指南（按项目“一句话 + 一张截图”约定）。
