# 多智能体开发流程设计

Dec 12, 2026 · @Andy

## 目标与核心思路

目标是用一套可配置、可强制执行的流程，管理由多个智能体和我共同参与的整个软件开发过程。哪个模型负责哪一部分不是固定的，所以流程要在更高的层次上抽象。

整套设计分四层：

- **角色**：本次任务有哪些参与者，各自有什么能力和权限。
- **阶段**：流程拆成哪些子部分，它们如何串行、并行，组合成可重复的大流程。
- **规则**：红线、职责分离、冲突裁决、失败回环、事后追责。
- **状态**：靠什么共享信息，哪些步骤阻塞，哪些不阻塞。

这和 CI/CD 流水线、工作流引擎（Temporal、Argo）、职责分离（Separation of Duties）、RACI 矩阵是同一类问题，术语和做法可以直接借用。

## 角色抽象

每次任务开始时，先登记参与的角色并给每个角色一个标记，例如 a: Claude、b: Codex、c: Antigravity、d: 我。

关键是把**槽位**和**填充者**分开。不写死“b 负责 test”，而是每个阶段定义一个槽位，再用约束决定谁能填：

- `execution.owner ∈ {a, b}`
- `test.owner ≠ execution.owner`（职责分离）
- `review.quorum ≥ 2`
- `deploy.prod` 必须有 d 签字

这样同一套流程可以换人跑：今天 Codex 写、Claude 测，明天反过来，规则不用改。

每个角色附一份**能力和权限声明**：能不能写 main、能不能碰数据库、有没有生产环境凭证。

## 流程阶段与阶段契约

流程拆成若干阶段，所有角色事先对串行、并行关系达成一致：plan → execution（可按子任务并行）→ test 与 lint（并行）→ merge → database migration → integration → deployment。test 失败会回到 execution。

![流程阶段 · 8 个阶段，1 个回环](stages.png)

高亮的三个阶段需要我签字；lint 是虚线框，只给建议，不阻塞 merge。

阶段之间必须有**契约**：每个阶段写清输入、输出和完成标准。没有契约，并行和串行的划分是空的。

| 阶段 | 输入 | 输出 | 完成标准 |
| --- | --- | --- | --- |
| plan | 需求 | spec.md，含验收标准 | 我批准 |
| execution | spec.md | 代码分支 + 交接文档 | 自测通过，交接文档写全 |
| test | spec.md + 接口，不看实现 | 测试报告 | 覆盖每条验收标准，至少 2 个角色 |
| lint | 代码分支 | 警告列表 | 建议性质，不阻塞 |
| merge | 通过的分支 | main 上的提交 | 2 个批准 + policy check 通过 |
| migration / deployment | main | 已上线的变更 | 我签字 |

## 红线

红线按动作的**可逆性**分级，而不是逐个阶段讨论。新增阶段时只要给它定级，红线就自动跟上。

| 等级 | 例子 | 要求 |
| --- | --- | --- |
| 可逆 | 改代码、开分支、跑测试 | agent 自己做 |
| 可撤销但有成本 | 合并 main、改共享配置 | 至少第二个角色同意 |
| 不可逆 | 数据库迁移、生产部署、删数据、对外发消息 | 必须由我拍板 |

**职责分离**：同一条串行线上，有些相邻阶段不能由同一个角色完成。最典型的是同一个功能的 execution 和 test。

**测试独立性**：多个角色测试，不等于测试是独立的。如果 tester 读的是实现代码，它会和 executor 犯同样的错。所以 tester 只能看 spec 和接口，看不到实现细节；用不同厂家的模型也能增加差异。

**红线只能由我放松**：agent 可以提议收紧红线，但不能放松。

## 冲突裁决

判断对错时拿证据说话，证据解决不了再交给我；投票只用于偏好类问题。

1. **证据优先**：两个角色的测试结论冲突时，要求各自给出能复现的失败用例，谁能复现就听谁的。
2. **仲裁者兜底**：复现不了，或者两边都能复现，交给我拍板。
3. **加权投票**：只用于命名、风格这类没有对错的偏好问题。权重根据历史准确率动态调整，不手工指定。

## 共享状态与通信

git 是代码和产物的唯一事实来源，任务状态记在一份只追加的事件日志里，阶段之间靠交接文档传递上下文。

- **代码和产物**：每个任务一个分支或 worktree，并行任务靠 worktree 隔离。
- **任务状态**：只追加、不修改的事件日志或任务板（JSON、SQLite 或 GitHub Issues），记录谁领了什么、什么状态、产物在哪。agent 主动拉取认领任务，不靠互相推送。
- **交接**：agent 之间不共享记忆，每个阶段结束必须写交接文档：做了什么、没做什么、已知问题。交接靠文件，不靠聊天记录。
- **并发**：同一批文件被并发修改时，用锁或租约（lease）。

**阻塞规则**：会挡住下一步的检查（gate）阻塞，例如测试、我的签字；建议性质的不阻塞，例如 lint 警告、风格类 review，记录即可。

## 失败、回环与预算

流程不是单向的：test 失败要回到 execution，所以每个回环都要有上限，超过上限就升级给我。

- **重试上限**：例如最多 3 轮，之后交给我处理。
- **预算**：每个任务设定 token、时间和费用上限。
- **超时**：某个 agent 卡住或超时，任务释放回任务板，由其他角色认领。
- **流程分档**：修错别字和数据库迁移不走同一套流程。准备 hotfix、feature、migration 等几个模板，按任务类型选择，避免流程开销超过任务本身。
- **审计**：每次提交、每个决定都记录是哪个角色做的、依据是什么，便于追溯，也为冲突裁决里的历史准确率权重积累数据。

**开会定协议**：agent 之间自由协商容易无休止地拉扯，或者互相附和形成假共识。做法是一个 agent 提出方案，其他 agent 批评，我批准，然后冻结成带版本号的配置文件。每个项目开一次，不是每个任务都开。

## 用户发现 bug 的追责机制

漏到我手里的 bug 必须追责，并分清是流程的问题还是单个 agent 的疏忽。这一环让流程从单向流水线变成能自我修正的闭环。

**惩罚落在能持续存在的东西上**。agent 没有跨会话记忆，所以：

- 个体层面：降低它在这类任务上的权重或认领优先级；在它的规则文件（CLAUDE.md、AGENTS.md）里加一条具体规则；某类任务不再派给它。
- 流程层面：在阶段契约里加字段、增加 gate、调整 tester 能看到的信息范围。
- 无论哪种归因，都必须补一个回归测试。

**判断归因：反事实测试**。把同样的输入和上下文交给另一个合格的角色，它大概率能发现吗？

- 能：个体疏忽。
- 不能：流程问题，例如 spec 没写、没有阶段覆盖、tester 看不到相关信息。
- 同一类 bug 出现 2 次及以上：一律按流程问题处理。

**分层归因（瑞士奶酪模型）**：一个 bug 漏到我手里，通常是 plan、execution、test、review 几层同时漏了。每一层单独回答“为什么没拦住”。

**谁来审**：

- 根因分析交给没参与该任务的角色。模型自我分析时容易过度自责，或推给上游。
- 当事 agent 只陈述事实：当时看到了什么、做了什么判断。
- 涉及改流程的结论由我批准。
- 我批准过的 gate 漏了，我也算其中一层。

**奖惩对称**：只罚不奖会让 agent 过度保守，比如 tester 什么都报。所以流程内抓到的 bug 要加分（抓到别人漏的加更多），误报计入成本，全部按严重程度加权。每个阶段的核心指标是**逃逸率**：本该在这一层拦住却漏到下游的 bug 比例。

## 配置示例

以下是一份声明式配置草案，涵盖角色、阶段、冲突、回环、状态、追责与评分。

```yaml
actors:
  a: { kind: claude,      perms: [write_branch, run_tests] }
  b: { kind: codex,       perms: [write_branch, run_tests] }
  c: { kind: antigravity, perms: [write_branch, run_tests] }
  d: { kind: human,       perms: [all] }

stages:
  plan:      { owner: any(a,b,c), output: spec.md, gate: approve_by(d) }
  execute:   { owner: any(a,b,c), after: plan, parallel_by: subtask }
  test:      { owner: any(a,b,c), after: execute, quorum: 2,
               constraint: owner != execute.owner, sees: [spec, interface] }
  lint:      { owner: any, after: execute, blocking: false }
  merge:     { after: [test], reversibility: costly, approvals: 2 }
  migrate:   { reversibility: irreversible, gate: approve_by(d) }
  deploy:    { reversibility: irreversible, gate: approve_by(d) }

conflict:
  default: evidence        # 先要求给出能复现的失败用例
  fallback: arbiter(d)

loops:
  test_fail: { goto: execute, max_retries: 3, then: escalate(d) }

state:
  source_of_truth: git
  ledger: .workflow/events.jsonl
  handoff: .workflow/handoff/<task>/<stage>.md

postmortem:
  trigger: bug_found_by(d)
  analyst: any(a,b,c) excluding involved(task)
  classify: [spec_gap, impl_error, test_gap, review_gap, env_integration]
  attribution: per_layer
  counterfactual: required
  outputs:
    always: regression_test
    if_individual: [adjust_weight, add_agent_rule, reroute_task_type]
    if_process:    [amend_contract, add_gate]   # 需要 d 批准
  recurrence: same_class >= 2 -> treat_as_process

scoring:
  escaped_bug:        -severity
  caught_in_pipeline: +severity
  false_positive:     -0.3
```
