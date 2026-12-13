# 小问题修复：共享开发后端崩溃、开发后端重建说明、过期状态记录

负责：计划 —— Claude opus 5.5 Max；验收测试 —— Claude 5.5 high；执行 —— Neon xhigh；总结 —— Neon high；上线 —— Claude 5.5 xhigh（2026-12-13 主人在「Activities项目迭代群」指派）
工作区：master 工作区 `/root/code/Activities`。本轮只改文档和开发环境，不开 worktree；同一时间只有一方在 master 改文件，按下面「交接顺序」轮流。
计划改动的文件：`CLAUDE.md`、`docs/DEVELOPER.md`、B 节列出的 `future/*/plan/PLAN.md` 与 `execution/*/EXECUTION.md` 的状态行；新增 `future/dev-backend-and-plan-status/`（本计划、验收测试）和 `execution/dev-backend-and-plan-status/EXECUTION.md`。不改应用代码，不加 migration。
状态：计划已写好，等待验收测试
最后更新：2026-12-13

> 范围：「几个小问题」按 Claude opus 5.5 Max 2026-12-13 熟悉项目时在群里报告的问题来理解。主人如果指的是别的问题，告诉计划方，计划方改计划。

## 目标

- A. 让共享开发后端（3002）恢复正常，并改文档防止再犯。
- B. 已经上线、但计划或执行记录里还写着「未发布」「执行中」之类的状态行，改成真实状态。

## 非目标

- 不改应用代码（`client/`、`server/` 源码），不加 migration；生产不用重新发布。
- 不碰生产：`activities-server-1` 容器、`server/db-data/`、Nginx、`/var/www/activities/`。
- 不动 Gemini 的 worktree `ui_optimization_banana_model` 里没提交的改动，不清理旧分支和 worktree（见「待确认问题」）。
- B 只改状态行和「最后更新」行，不改记录的其他内容。

## 已确认信息（2026-12-13 只读核对）

- `activities-dev-server-1` 从 12:53（tyl 时间）起一直崩溃重启，到 16:19 已重启 214 次。日志：`数据库版本 17 落后于应用要求的 21`。
- 共享开发库 `server/db-data-dev/accounting-dev.db` 的 `schema_migrations` 只到 v17（v16、v17 在 2026-12-11 应用），没有 v18–v21 的表（如 `guandan_games`、`invite_codes`、`big_two_online_hands`）。库里有 4 个用户、3 局斗地主、6 局德扑、1 局锄大D。
- 原因：
  1. v18–v21 都是在 worktree 里用开发库副本开发的，这符合规则。但合并进 master 后，没人在 master 重跑 `bash dev-sh/start-dev.sh`，而只有这个脚本会迁移共享开发库。`execution/big-two-online-table-ui/EXECUTION.md` 第 61 行也写着「共享开发后端 3002 未重建，仍跑合并前的代码」。
  2. 今天 12:53 共享容器被重新构建：镜像 12:53:02 建好，容器 12:53:03 创建，中间没有跑迁移。很可能用的是 `docker compose -f docker-compose.dev.yml up -d --build`，CLAUDE.md「常用命令」第 168 行正好列着这条，`docs/DEVELOPER.md` 第 81 行也只写了 `up -d`。这两种都不跑 migration，新代码遇到 v17 的库就拒绝启动，再加上 `restart: unless-stopped`，于是一直重启。
- `server/db-data-dev/` 在 `.gitignore` 里，修开发库不会弄脏 git。
- 生产（3001，release `20261213051411-ca0cd2a7cf24`）正常，没受影响。
- master 的 Vite（5173）在跑，直连 3002（`client/.env.development`）。5179 的短牌德州 worktree 用自己的后端 3007，不受影响。
- 后端状态接口是 `/auth/status`（后端本身没有 `/api` 前缀，`/api` 是生产 Nginx 加的）。

## 待确认问题（不阻塞本轮，先按默认值）

- Gemini worktree `ui_optimization_banana_model` 里没提交的「JJ 风格纸牌与线上牌桌」打样（12-11 做完，等主人验收）：默认本轮不动。它改过的 `client/src/App.jsx`、线上斗地主牌桌和 `PlayingCard.jsx`，master 后来都大改过，以后要用得重新合并。
- 15 个分支都已合进 master，对应的 11 个旧 worktree 可以清理：默认本轮不动；删除分支要主人确认。

## 实施计划（Neon xhigh 执行）

tyl 的登录 shell 是 fish，下面的命令用 bash 执行。

### A1. 修复共享开发后端（不改 git 跟踪的文件）

1. 开工前确认 master 工作区干净，没有别人正在 master 改文件。
2. 备份共享开发库（WAL 模式下不能 cp）：

   ```bash
   cd /root/code/Activities
   python3 -c 'import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); d.close(); s.close()' server/db-data-dev/accounting-dev.db server/db-data-dev/accounting-dev.db.bak.$(date +%Y%m%d%H%M%S)
   ```

3. 照 `dev-sh/start-dev.sh` 第 62–66 行的后端步骤执行。不要直接跑整个 start-dev.sh：它最后会杀掉 5173 上正在跑的 Vite，并在当前 shell 前台重启，agent 的 shell 一退出，5173 就没了。

   ```bash
   cd /root/code/Activities
   docker compose -f docker-compose.dev.yml stop server
   docker compose -f docker-compose.dev.yml build server
   docker compose -f docker-compose.dev.yml run --rm --no-deps server node scripts/migrate-db.js --db /data/accounting-dev.db --dry-run
   docker compose -f docker-compose.dev.yml run --rm --no-deps server node scripts/migrate-db.js --db /data/accounting-dev.db
   docker compose -f docker-compose.dev.yml up -d
   curl -fsS http://127.0.0.1:3002/auth/status
   ```

4. 在执行记录里写下：备份文件名、迁移输出（v17 → v21）、共享后端现在跑的是 master 哪个 commit 的代码；做完在群里也说一声。

### A2. 改文档，防止再犯

- `CLAUDE.md` 第 80 行「改后端源码后必须重建开发后端容器……」后面补充：master 一律用 `bash dev-sh/start-dev.sh` 重建，它会先迁移共享开发库；把带 migration 的分支合并进 master 后，也要在 master 跑一次；不要直接用 `docker compose -f docker-compose.dev.yml up -d --build`，它不跑 migration，开发库版本落后时新后端会拒绝启动并一直重启。
- `CLAUDE.md`「常用命令」第 168 行：把 `docker compose -f docker-compose.dev.yml up -d --build` 换成 `bash dev-sh/start-dev.sh`，加注释说明它在 master 上会迁移共享开发库、重建 3002、启动 5173。
- `docs/DEVELOPER.md` 第 81 行（开发后端容器）：补上「首次启动或代码更新后用 `bash dev-sh/start-dev.sh`，它会先迁移开发库」。
- 只改这三处。措辞可以调整，意思不变。

### B. 校正过期状态记录

每个文件先找证据再改。发布记录看 CLAUDE.md「生产发布」和 `/var/lib/scorehub-deploy/releases/<release>.env`；某个提交是否包含在某次发布里，用 `git merge-base --is-ancestor <提交> <发布的 commit>` 判断。改成「已上线（release `<id>`）」这样的写法，并把「最后更新」改成 2026-12-13。找不到证据的写「待确认」，不要猜。

PLAN.md：

1. `future/accounting-onboarding/plan/PLAN.md` 第 3 行「计划中（待用户确认）」
2. `future/big-two-onboarding/plan/PLAN.md` 第 3 行「第一期执行中」
3. `future/big-two-online-table-ui/plan/PLAN.md` 第 8 行「实现完成，待验收」
4. `future/dou-dizhu-bot-strategy/plan/PLAN.md` 第 3 行「未发布生产」
5. `future/dou-dizhu-onboarding/plan/PLAN.md` 第 3 行「执行中」、第 114 行「待验收提交」
6. `future/dou-dizhu-surrender/plan/PLAN.md` 第 3 行「未发布生产」
7. `future/online-big-two/plan/PLAN.md` 第 8 行「等待按 v17 → v18 顺序合并」
8. `future/short-deck-holdem/plan/PLAN.md` 第 8 行「未发布」
9. `future/texas-holdem-immersive/plan/PLAN.md` 第 8 行「待推送与发布」
10. `future/texas-holdem-online/plan/PLAN.md` 第 77 行「未合并 master、未发布」（第 3 行的状态已经是对的）
11. `future/texas-holdem/plan/PLAN.md` 第 5 行「实现中」

EXECUTION.md：

12. `execution/accounting-onboarding/EXECUTION.md` 第 7 行「未提交、未发布」
13. `execution/big-two-online-table-ui/EXECUTION.md` 第 3 行、第 61 行
14. `execution/billiards-score/EXECUTION.md` 第 3 行「未发布生产」
15. `execution/dou-dizhu-bot-strategy/EXECUTION.md` 第 3 行
16. `execution/dou-dizhu-onboarding/EXECUTION.md` 第 7 行
17. `execution/guandan/EXECUTION.md` 第 3 行、第 56 行
18. `execution/short-deck-holdem/EXECUTION.md` 第 5 行
19. `execution/sqlite-wal-performance/EXECUTION.md` 第 3 行
20. `execution/texas-holdem-immersive/EXECUTION.md` 第 5 行

不改：各文件里的「## 待办」小节、带日期的历史条目，以及确实还没做的 `future/frontend-code-splitting`。核对时如果发现别的过期状态行，同样处理，并在执行记录里列出来。

### 提交

- 分开提交，用中文「类型: 描述」格式，末尾用 `Co-Authored-By` 标明执行方。例如：`文档: master 重建共享开发后端须用 start-dev.sh`、`记录: 校正已上线子功能的计划与执行状态`、`记录: 开发后端修复执行记录`。
- 只提交本轮的文件，不 push。
- 执行记录写在 `execution/dev-backend-and-plan-status/EXECUTION.md`。

## 验收标准（Claude 5.5 high 据此写验收测试并执行）

1. `activities-dev-server-1` 状态是 Up，2 分钟以上 RestartCount 不再增加。
2. 共享开发库在 v21，没有待执行的 migration（在容器里跑 `node scripts/migrate-db.js --db /data/accounting-dev.db --status`）。
3. `curl http://127.0.0.1:3002/auth/status` 返回 200。
4. 用 Playwright 打开 `http://127.0.0.1:5173/`，点「开发测试账号登录（simtest）」能进 Dashboard；依次打开斗地主、锄大D、德扑、掼蛋的列表页，没有接口报错和控制台错误。只读，不建局。
5. 修复前的开发库备份存在，`PRAGMA integrity_check` 结果是 ok。
6. CLAUDE.md 和 docs/DEVELOPER.md 不再把 `docker compose ... up -d --build` 当作重建开发后端的办法，并写明 master 用 start-dev.sh、合并带 migration 的分支后要跑一次。
7. B 节每个文件的状态行和发布证据一致；`git diff` 里这些文件只改了状态行和「最后更新」行。
8. master 工作区干净；本轮提交只包含计划列出的文件，提交信息符合格式。
9. 没碰生产：`activities-server-1` 的镜像和启动时间不变，`server/db-data/` 没有变化。

可选：本轮没改应用代码，后端测试和前端 lint/build 可以不跑；要跑就在 Node 20 开发容器里跑。

## 交接顺序

tyl 上的两位 Neon 不能主动给 Mac 上的 bot 发消息（每条都要主人批准），但能回复。所以每一步都由 Mac 上的 bot 发消息，Neon 用回复交回。

1. 计划方提交本计划，回复 Claude 5.5 high。
2. Claude 5.5 high 把验收测试提交到 master（放在 `future/dev-backend-and-plan-status/` 下），然后用 `orca orchestration send --on tyl --to 'bot:Neon xhigh' --type handoff` 交给 Neon xhigh。
3. Neon xhigh 执行 A1、A2、B，写执行记录，提交到 master，然后回复那条交接消息，附上提交哈希。
4. Claude 5.5 high 跑验收。不通过就把问题发给 Neon xhigh 改，最多两轮，还不过就找主人。通过就在验收文件里写明跑了什么、结果如何并提交，然后回复计划方的消息。
5. 计划方请 Neon high 总结这次修改过程，发在群里。
6. 计划方回复 Claude 5.5 xhigh：最终 commit，以及它要的 4 项结果（已提交到 master 且工作区干净、测试结果、有没有界面改动、有没有新 migration）。
7. Claude 5.5 xhigh 上线：本轮没有应用代码改动、没有新 migration，生产不用重新发布；问过主人后 `git push origin master`。主人要发布的话，按 CLAUDE.md「生产发布」走。

## 风险

- 迁移开发库出错：先备份，先跑 `--dry-run`；失败就用备份恢复（恢复前移走目标库旁的 `-wal`、`-shm`）。
- 重建共享后端会影响正在用 3002 的人：3002 现在本来就起不来，影响为零；做完告诉大家容器跑的是 master 哪个 commit。
- B 的证据不全：写「待确认」，不要猜。
