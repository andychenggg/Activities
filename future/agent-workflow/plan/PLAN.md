# 多智能体协作流程改造

负责：Claude
工作区：master 工作区 `/root/code/Activities`（本阶段只写计划，不改代码）
计划改动的主要文件：`CLAUDE.md`（多 AI 协作约定章节）、新增 `workflow/`（脚本与模板）、`.githooks/`、`release-sh/deploy-prod.sh`（只追加事件记录）
schema 版本：不占用
状态：计划待用户审阅（未开始执行）

原始设计：[`design-v0.md`](design-v0.md)（用户 2026-12-12 撰写的《多智能体开发流程设计》，含阶段图 `stages.png`）。本计划是把它落到 ScoreHub 的版本，取舍理由写在各节里。

## 目标

- 把 `CLAUDE.md` 中写死“Claude / Gemini”、按场景逐条列规则的协作约定，换成可配置的四层结构：**角色槽位、阶段契约、按可逆性分级的红线、共享状态**。同一套规则可以换人执行，参与者从 Claude、Gemini 扩展到 Codex 等也不用改规则。
- 规则要能**被检查**，不能只写在文档里：认领、文件租约、交接、发布记录由脚本和 git hook 落地。
- 按任务类型分档（hotfix / feature / migration），避免一个滚动 bug 和一次 schema 变更走同一套流程。
- 用户发现 bug 时有固定的复盘流程，产出必须是回归测试或流程修改，而不是一句“下次注意”。

## 非目标

- 不做常驻的调度器、工作流引擎或 Web 任务板；状态用文件加脚本。
- 第一版不做加权投票、历史准确率和奖惩计分（只预留审计字段，见“暂缓项”）。
- 不改生产发布脚本的门禁逻辑（`MIGRATE PROD`、`require_clean_worktree` 保持不变），只追加事件记录。
- 不改业务代码。

## 已确认信息（2026-12-13 核对）

现有机制与设计四层的对应：

| 设计里的概念 | ScoreHub 现状 | 缺口 |
| --- | --- | --- |
| 角色 | `CLAUDE.md` 写死 Claude、Gemini；`AGENTS.md` 符号链接给 Gemini | 没有登记表，没有能力和权限声明，新加入的参与者（如 Codex）没有位置 |
| 阶段契约 | `future/<slug>/plan/PLAN.md` ≈ plan 阶段的产物；`execution/<slug>/EXECUTION.md` ≈ 交接文档 | 没有必填字段，也没人检查；test 阶段没有独立负责人 |
| 红线 | push、`deploy-prod.sh all`/`rollback`、生产 SSH 写操作、破坏性数据库操作需要用户确认；`MIGRATE PROD <版本>` 交互门禁 | 按场景逐条写，没有分级；新增动作时不知道该归哪一级 |
| 共享状态 | git；`PLAN.md` 顶部手写认领；`CLAUDE.md` 手写“当前状态/最近发布” | 认领没有过期时间、不可查询；状态靠手改，必然过时 |
| 并发 | “同一时间只有一方在 master 工作区修改代码”一句话 | 没有锁或租约，无法检查 |

本仓库 2026-12-12 实际发生的问题（本计划要防住的反例）：

1. **同一工作区并发提交**：Claude 会话 A 在 master 提交 `aafc842` 后准备 push，期间另一个会话在同一个 master 工作区提交了 `874b9ee`（改 `execution/dou-dizhu-surrender/EXECUTION.md`），被 A 的 push 和发布一起带上线。没有租约，双方都不知道对方存在。
2. **状态过时**：release `20261212054044-c7dd23de58bf`（v19 → v20）上线后，`CLAUDE.md` 仍写“v20 尚未发布，下次需输入 `MIGRATE PROD 20`”，由后来的会话根据 `/var/lib/scorehub-deploy/releases/*.env` 补录。之后又有 release `20261212090412-ea9115ffce54`（schema v21）上线。
3. **没有分档**：登录/注册页滚动修复（只改一个前端文件）走了完整的 `check` + `all`，包括维护窗口；“前端小修复”能走什么流程没有定义。
4. **没有职责分离**：同一个会话写修复、测修复（键盘跟随用模拟 `visualViewport` 测试），没有独立测试者；真机没验证就上线了。
5. **用户发现的 bug 没有复盘**：注册页在手机上无法下滑，是用户在生产环境发现的；邀请码注册功能上线前有 UI 验收规则，但没拦住。目前没有记录“为什么没拦住”的地方。

其他事实：

- 仓库没有 git hook（`core.hooksPath` 未设置，`.git/hooks` 只有 sample）。
- worktree 已有在 git 公共目录登记信息的先例：`start-dev.sh` 把端口写在 worktree 的 git 目录（`scorehub-dev-port`）。共享状态可以沿用这个思路，放在 `git rev-parse --git-common-dir` 下，所有 worktree 都能看到，也不会产生分支合并冲突。
- 生产发布 manifest 在 `/var/lib/scorehub-deploy/releases/`，本身就是只追加的发布记录，可以作为事件来源之一。

## 设计

### 1. 角色：槽位和填充者分离

`workflow/actors.yaml`（进版本库）：

```yaml
actors:
  claude:      { kind: agent, vendor: anthropic, perms: [write_branch, run_tests, run_dev_env] }
  codex:       { kind: agent, vendor: openai,    perms: [write_branch, run_tests] }
  antigravity: { kind: agent, vendor: google,    perms: [write_branch, run_tests, run_dev_env] }
  andy:        { kind: human, perms: [all] }
```

- 规则里只出现槽位（`execute.owner`、`test.owner`）和约束，不出现模型名。
- 同一厂家的多个会话算同一个 actor 的不同实例，事件日志里记录 `actor` 和 `session`；职责分离按会话判断，`vendor` 不同时再加分（见下文 test 阶段）。
- 每个会话开始时执行 `workflow/wf whoami <actor>` 登记身份；没有登记的会话，脚本拒绝 claim。

### 2. 红线：按可逆性分三级

新增动作时只需给它定级，不用再逐条写规则。

| 等级 | 本仓库的动作 | 要求 |
| --- | --- | --- |
| L0 可逆 | 改代码、开分支或 worktree、本地提交、跑测试、启动自己的开发容器（`--own-backend`）、写计划和执行记录 | agent 自己做，但改文件前必须持有租约 |
| L1 可撤销但有成本 | 合并到 master、重建共享开发后端（3002）、改共享配置（`CLAUDE.md`、`docker-compose*.yml`、`release-sh/`、`workflow/`）、往共享开发库写批量数据 | 另一个角色同意：另一个 agent 的 review，或用户同意 |
| L2 不可逆或对外 | push、生产发布或回滚、生产 migration、生产 SSH 写操作、删除或覆盖数据库、删除分支或 worktree、对外发消息 | 每次由用户拍板，不因自动审批模式而跳过 |

- 红线只能由用户放松；agent 可以提议收紧。
- push 归为 L2，因为在这个仓库里它几乎等于“即将上线”（服务器只拉 GitHub master）。

### 3. 任务分档

| 档位 | 适用 | 流程 |
| --- | --- | --- |
| `chore` | 只改 `future/`、`execution/`、文档措辞 | claim → 提交 → release |
| `hotfix` | 用户发现的 bug，改动小、无 schema 变化 | claim → 修复 + **回归测试** → 独立验证（可以是用户本人或另一个会话）→ merge → 用户签字发布 → 复盘 |
| `feature` | 新功能、跨模块改动 | plan（用户批准）→ execute（可按子任务并行，各自 worktree）→ test（另一个会话，只按 spec 的验收标准）+ lint（不阻塞）→ merge（L1）→ 发布（L2）|
| `migration` | 任何 schema 变化 | 在 feature 的基础上：plan 里登记 schema 版本号；test 必须包含 migration 测试和生产副本预演（`deploy-prod.sh check`）；发布时输入 `MIGRATE PROD <版本>` |

档位在 claim 时声明，脚本据此检查该有的交接文档。

### 4. 阶段契约

| 阶段 | 输入 | 输出 | 完成标准 | 阻塞 |
| --- | --- | --- | --- | --- |
| plan | 需求 | `future/<slug>/plan/PLAN.md`，含验收标准 | 用户批准（feature / migration） | 是 |
| execute | PLAN.md | 分支或 worktree 上的提交 + `execution/<slug>/EXECUTION.md` 的交接段 | 自测通过，交接段必填字段齐全 | 是 |
| test | PLAN.md 的验收标准 + 接口或页面 | `execution/<slug>/test-report.md` | 逐条覆盖验收标准；执行者与测试者不是同一个会话 | 是 |
| lint | 分支 | 警告 | 只记录 | 否 |
| merge | 通过测试的分支 | master 上的合并提交 | L1：另一个角色同意 | 是 |
| deploy | master | release | L2：用户签字；`deploy-prod.sh` 自动写事件 | 是 |

交接段必填字段：做了什么、没做什么、改了哪些文件、怎么验证的（命令和结果）、已知问题、下一步给谁。

**测试独立性**的现实做法：同一个仓库里没法真正让测试者看不到实现，所以要求测试者**只依据 PLAN.md 的验收标准写黑盒测试**（Playwright 走页面、调 API），由执行者以外的会话完成；feature / migration 档优先选不同厂家。

### 5. 共享状态：只追加的事件日志 + 文件租约

- 位置：`$(git rev-parse --git-common-dir)/scorehub-workflow/events.jsonl`。所有 worktree 共用、不进版本库，所以不会因为分支不同而冲突，也不会被 `require_clean_worktree` 判为脏文件。代价是 GitHub 上看不到，必要时用 `wf export` 导出快照提交到 `execution/`（见待确认问题 3）。
- 写入用 `flock` 加锁，每行一个 JSON：`{ts, actor, session, workspace, branch, type, task, files?, ttl?, detail}`。
- 事件类型：`whoami`、`claim`、`lease`、`heartbeat`、`handoff`、`test_result`、`merge`、`deploy`、`release`、`escalate`、`postmortem`。
- **租约**：`wf lease <task> <路径或通配符...> --ttl 2h`。同一工作区内，与他人未过期租约重叠的路径拒绝发放；过期自动释放，`wf heartbeat` 续期。不同 worktree 改同一批文件时给出警告（最终会在合并时冲突）。
- `wf status` 汇总：当前认领、租约、待测试、待合并，以及最近一次生产发布（读 `/var/lib/scorehub-deploy/releases/` 的 manifest）。`CLAUDE.md` 里的“当前状态”“最近生产发布”两段改成指向 `wf status` 和 `deploy-prod.sh status`，不再手写，从根上避免状态过时。

### 6. 强制执行

- `.githooks/pre-commit`（`git config core.hooksPath .githooks`）：暂存的每个文件都必须被当前会话的有效租约覆盖。第一阶段只警告，跑一周后改为拒绝。`chore` 档只能提交 `future/`、`execution/`、`docs/`。
- `.githooks/pre-push`：检查推送范围内没有别的会话、未经交接的提交，有就列出来并拒绝。2026-12-12 的 `874b9ee` 事件会在这里被拦下。
- `deploy-prod.sh`：发布成功或失败都追加一条 `deploy` 事件（release id、commit、schema 前后版本）。门禁不变。
- 所有检查都能被 `--no-verify` 绕过；绕过本身算违规，复盘时会被追查。这一层防的是疏忽，不防恶意。

### 7. 冲突裁决、回环与预算

- 判断对错：要求双方给出能复现的失败用例，谁能复现就听谁的；复现不了或两边都能复现，交给用户。
- 投票只用于命名、风格等偏好问题；第一版由用户直接定，不做加权。
- test 失败回到 execute，**最多 3 轮**，之后写 `escalate` 事件并停下来问用户。
- 租约过期且没有 heartbeat，任务视为释放，其他会话可以接手（先读交接段）。

### 8. 用户发现 bug 的复盘

- 触发条件：用户在生产环境或验收中发现的 bug。
- 复盘由**没有参与该任务的会话**写，文件放在 `execution/postmortem/<日期>-<slug>.md`；当事会话只陈述事实（当时看到什么、做了什么判断）。
- 模板字段：现象、影响、分层归因（plan / execute / test / review / 环境集成，每层回答“为什么没拦住”）、反事实测试（换一个合格的角色大概率能发现吗）、分类（`spec_gap` / `impl_error` / `test_gap` / `review_gap` / `env_integration`）、产出。
- 产出：**必须**有回归测试。个体疏忽：给对应 agent 的规则文件加一条具体规则。流程问题：修改阶段契约或增加 gate，需要用户批准。同一类问题出现 2 次及以上，按流程问题处理。
- 第一个复盘对象：2026-12-12 注册页手机端无法下滑、键盘遮挡输入框（邀请码注册已上线，用户在真机上发现）。

### 9. 暂缓项（先记录数据，等数据够了再做）

- test quorum ≥ 2、merge 需要 2 个批准：先只对 `migration` 档启用 test quorum 2。
- 按历史准确率加权投票、奖惩计分、逃逸率统计：事件日志先记录 `test_result`、`postmortem` 的归因字段，积累 20 个以上任务后再评估。
- token 和费用预算：各工具暴露的用量口径不同，先记录耗时。

## 新版 CLAUDE.md 协作章节草稿

替换现有“多 AI 协作约定”整节（任务认领、工作区与未提交改动、migration 版本号、开发环境、提交与发布五个小节）：

```markdown
## 多智能体协作

参与者、阶段和红线由 `workflow/` 定义，规则里不写具体模型名。每个会话开始先 `workflow/wf whoami <actor>`，再 `workflow/wf status` 看当前认领和租约。

- 红线按可逆性分三级（详见 `workflow/README.md`）：L0 可逆，agent 自己做，但改文件前必须持有租约；L1 可撤销有成本（合并 master、重建共享开发后端、改共享配置），需要另一个角色同意；L2 不可逆或对外（push、生产发布/回滚/migration、生产写操作、删库删分支、对外发消息），每次由用户拍板。红线只能由用户放松。
- 任务分档：chore / hotfix / feature / migration，在 `wf claim` 时声明；各档的阶段和交接要求见 `workflow/README.md`。
- 改文件前 `wf lease <task> <路径...>`；与他人未过期租约重叠时停下来，不要改，也不要接手。`git status` 里不属于自己租约的改动不提交、不还原、不 stash。
- 每个阶段结束写交接段（做了什么、没做什么、改了哪些文件、怎么验证、已知问题、下一步给谁）；交接靠文件，不靠聊天记录。
- feature / migration 的测试由执行者以外的会话完成，只依据 PLAN.md 的验收标准做黑盒测试；hotfix 必须带回归测试。
- test 失败最多回到 execute 3 轮，之后停下来问用户。对错之争先要能复现的失败用例，复现不了交给用户。
- migration 仍在 PLAN.md 登记 schema 版本号；合并时版本号冲突，由后合并的一方顺延。
- 用户发现的 bug 由没参与该任务的会话写复盘（`execution/postmortem/`），必须补回归测试。
- 当前状态和最近发布以 `wf status` 和 `deploy-prod.sh status` 为准，不在本文件手写。
```

## 实施计划

1. **第 1 步：规则与模板（只改文本）**
   - 新增 `workflow/README.md`（完整规则）、`workflow/actors.yaml`、`workflow/templates/`（PLAN、交接段、test-report、postmortem 模板）。
   - `CLAUDE.md` 协作章节替换为上面的草稿；“当前状态”“最近生产发布”两段暂时保留，第 2 步完成后再改为指向 `wf status`。
   - 档位：`chore`，修改 `CLAUDE.md` 属于 L1，需要用户同意。
2. **第 2 步：事件日志与租约脚本（只警告）**
   - `workflow/wf`（bash + `flock` + `jq`，不引入 Node 依赖）：`whoami`、`claim`、`lease`、`heartbeat`、`handoff`、`release`、`status`、`export`。
   - `workflow/wf.test.sh`：与 `deploy-prod.test.sh` 同样的隔离测试风格，覆盖租约冲突、过期释放、并发写入。
   - `.githooks/pre-commit` 先只警告；`deploy-prod.sh` 追加 deploy 事件，并同步更新 `deploy-prod.test.sh`。
3. **第 3 步：转为强制**
   - 试运行一周没有误报后，pre-commit 改为拒绝，并加上 pre-push 检查。
   - 同步更新 `~/.gemini/GEMINI.md` 等各工具的本机入口说明（只放“先跑 wf whoami”这类操作提示，不放规则）。
4. **第 4 步：复盘落地**
   - 按模板写第一份复盘（注册页滚动与键盘问题），并补上对应的回归测试（Playwright：注册页在 iPhone 视口下能滚到提交按钮；模拟键盘时聚焦的输入框在键盘上方）。

## 验收标准

- `CLAUDE.md` 协作章节不再出现具体模型名；新增一个参与者时只需改 `workflow/actors.yaml`。
- 用两个会话在同一个工作区对同一个文件申请租约，第二个被拒绝；租约过期后可以申请。
- 复现 2026-12-12 的场景：会话 B 在会话 A 的租约之外提交文件，第 2 步给出警告，第 3 步拒绝；A push 时 pre-push 列出 B 未交接的提交并拒绝。
- 一次生产发布后，不手改任何文件，`wf status` 就能显示最新 release 和 schema 版本。
- `workflow/wf.test.sh` 与 `release-sh/deploy-prod.test.sh` 全部通过。
- 第一份复盘按模板完成，附回归测试并能通过。

## 风险 / 阻塞

- **其他工具不一定遵守**：Gemini、Codex 读的是同一份 `AGENTS.md`（即 `CLAUDE.md`），但会不会真的调用 `wf` 取决于各自的执行情况，所以必须靠 hook 兜底。
- **流程开销**：租约和交接会拖慢小改动。用 `chore` 和 `hotfix` 档控制，第 2 步只警告不拒绝，给一周观察期。
- **hook 可以被绕过**：`--no-verify` 无法从技术上禁止，只能靠复盘追查。
- **事件日志不在 GitHub 上**：服务器重装或 `.git` 损坏会丢失，需要定期 `wf export`，或接受这个风险。
- **租约粒度**：按路径通配符申请，粒度太粗会互相阻塞，太细又容易漏，需要试运行后调整。

## 待确认问题

1. “写得太死”指的是现有 `CLAUDE.md` 的协作约定，还是设计文档里的 YAML 配置？本计划按前者理解。
2. 参与者名单：Claude、Codex、Antigravity（Gemini）和你本人，是否还有别的？Codex 现在在哪里运行（本机 CLI、云端）？
3. 事件日志放在 `.git` 公共目录（推荐：不冲突、不弄脏工作区，但 GitHub 上看不到），还是进版本库的 `.workflow/events.jsonl`（可见，但多个 worktree 会冲突）？
4. L1（合并到 master）的“另一个角色同意”，是否允许由另一个 agent 会话给出，还是必须由你给出？
5. hotfix 的独立验证由你本人做（例如真机测试）是否可以接受？
6. pre-commit 从只警告切换到拒绝，观察期一周是否合适？

最后更新：2026-12-13
