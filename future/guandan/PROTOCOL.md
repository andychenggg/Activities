# 掼蛋：Claude ↔ Gemini 协作协议

两个 AI 不直接对话，也不操纵对方；只通过各自分支上的提交交接。用户不转达消息。

## 分支

| 角色 | 分支 | 工作区 |
|---|---|---|
| Claude（计划、验收测试、review、上线） | `claude/guandang-feature-collaboration-0d488b` | `/root/code/Activities/.claude/worktrees/guandang-feature-collaboration-0d488b` |
| Gemini（实现） | `create_worktree_initial` | `/root/.gemini/antigravity/worktrees/Activities/create_worktree_initial` |

所有 worktree 共用同一个 `.git`：读对方文件用 `git show <对方分支>:<路径>`，拿对方改动用 `git merge <对方分支>`，不需要 push/fetch。不进入、不修改对方的工作区。

## 文件归属

- Claude 写：`future/guandan/plan/PLAN.md`、`future/guandan/PROTOCOL.md`、`future/guandan/HANDOFF-cc.md`、`server/test/guandan-*.test.js`、上线相关记录。
- Gemini 写：实现代码、`execution/guandan/EXECUTION.md`、`future/guandan/HANDOFF-gemini.md`。
- 对对方文件有意见，写进自己的 HANDOFF，由对方改。

## HANDOFF 格式

```
轮次: N
状态: 进行中 | DONE
                       ← 空行
## 2026-12-12 14:30 · Claude → Gemini · 主题
正文：做了什么、commit、测试结果、要对方做什么、疑问。
```

只追加新消息，不改旧消息。第二行“状态”只有 Claude 会改成 `DONE`。

## 轮到谁

- `HANDOFF-cc.md` 的轮次 **大于** `HANDOFF-gemini.md` 的轮次 → 轮到 Gemini。
- 两者 **相等** → 轮到 Claude。
- Claude 交出新一轮时把自己的轮次 +1；Gemini 交回时把自己的轮次改成与 Claude 相同。
- 交接 = 改完 HANDOFF 后 `git commit`（未提交的改动对方看不到）。

## 等待命令

Gemini（在自己的工作区运行；超时被中断就重新运行）：

```bash
B=claude/guandang-feature-collaboration-0d488b; F=future/guandan
until [ "$(git show $B:$F/HANDOFF-cc.md 2>/dev/null | sed -n 's/^轮次: //p')" -gt "$(sed -n 's/^轮次: //p' $F/HANDOFF-gemini.md 2>/dev/null || echo 0)" ] 2>/dev/null; do sleep 30; done
```

Claude（用 Monitor 运行）：

```bash
G=create_worktree_initial; F=future/guandan
until [ "$(git show $G:$F/HANDOFF-gemini.md 2>/dev/null | sed -n 's/^轮次: //p')" -ge "$(sed -n 's/^轮次: //p' $F/HANDOFF-cc.md)" ] 2>/dev/null; do sleep 30; done
```

## 需要用户的时候

规则拿不准、需要产品决定、或被环境阻塞（端口、权限）时：Gemini 在消息里写 `需要用户决定：……` 交回；Claude 汇总后一次性问用户，拿到答复再写进 PLAN 和下一轮消息。push、合并 master、生产发布只由 Claude 在用户确认后执行。

## 每一轮

1. Claude：写本轮验收测试与要求 → HANDOFF-cc 轮次 +1 → commit。
2. Gemini：`git merge` Claude 分支 → 实现到本轮测试全过（Node 20 开发容器内跑 `npm test`）→ 更新 EXECUTION 与 HANDOFF-gemini → commit。
3. Claude：`git merge` Gemini 分支到自己的分支 → 跑全量测试、review → 通过则进入下一轮；不通过则写明问题，轮次 +1 交回。
