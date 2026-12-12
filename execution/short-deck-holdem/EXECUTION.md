# 短牌德州（线上对局）：执行记录

## 状态

- 状态：开发完成，待用户验收（未合并 master、未 push、未发布）
- 负责：Claude
- 工作区：`/root/code/Activities/.claude/worktrees/texas-holdem-immersive-experience-3c8b5c`（分支 `claude/short-deck-holdem`）
- 对应计划：`future/short-deck-holdem/plan/PLAN.md`
- 开始时间：2026-12-12
- schema：占用 v20（`texas_holdem_short_deck`）

## 计划

见 PLAN.md“实施计划”。

## 已完成

- 需求确认（2026-12-12）：只做线上、Triton 牌型、前注 + 按钮盲（按钮盲默认 2 倍）、庄位左边先行动、2-6 人、德州建局里选玩法。
- 沉浸式牌桌已合并 master（`cc6a347`），本分支从 master `36daa03` 开出。
- 后端（`223731c`）：引擎 `variant`（36 张牌、Triton 牌型 power、A-6-7-8-9 最小顺子、前注 `commitAnte` + 按钮盲、庄位下家先行动）、线上状态机按 `game_variant` 建牌堆、建局参数 `gameVariant/ante/buttonBlind`（仅线上、2-6 座）、migration v20、电脑按短牌起手表/牌堆/比牌。
- 行动日志表 `texas_holdem_actions.action` 的 CHECK 不含新动作：为避免重建表（需用户批准），持久化时跳过 `ante`、`button_blind` 记为 `big_blind`；完整序列在 `state_json`，前端从快照读取不受影响。
- 前端：建局“玩法：标准 / 短牌”（仅线上，最多 6 座，前注/按钮盲字段，按钮盲随前注 2 倍联动）、列表“短牌”标签与“前注/按钮盲”、牌桌标题“短牌 · 前注 · 按钮盲”与桌面水印、前注不占座位气泡、按钮盲气泡、当前牌型提示按短牌排序、“怎么玩”弹窗与电脑说明的短牌版本、图文指南新增短牌一条与截图 `online-short-deck.jpg`。
- 文档：README、docs/USER.md、docs/DEVELOPER.md、CLAUDE.md。
- 用户验收反馈（2026-12-12）：摊牌时电脑跟到底却没亮牌、结果框两行“两对”易误会。用户确认改为“打到摊牌所有未弃牌者同时亮牌”（标准与短牌通用，弃牌者仍不公开）；结果框按赢家合并为“底池 X（含主池和 N 个边池）/ 某某 赢 Y（牌型）”。相关测试、怎么玩、指南文案与截图已更新。
- 用户验收反馈（2026-12-12）：真人输光后桌上只剩电脑，服务端按规则不发下一手，但前端一直显示上一手结果和“正在发下一手…”，补码按钮只在非结果状态出现，导致卡死。修复：本手结束且自己可补码/已申请补码时底部换成补码面板；发不了下一手时结果框写明原因（自己输光时提示“补码后接着打”）；底部小字本手结束后显示“本手结束”。补 API 测试：真人对电脑输光 → `waiting_reason` → 无其他真人时补码直接入账并发第 2 手。（测试钩子固定随机数会让困难档蒙特卡洛失真，测试用普通档电脑。）

## 待办

- 用户验收（`bash dev-sh/start-dev.sh --own-backend`）；确认后合并 master、push、发布（发布有 migration v20，需输入 `MIGRATE PROD 20`）。

## 涉及文件

- 见 PLAN.md。

## 验证结果

- 后端 `npm test`：177/177 通过（含短牌引擎 10 项、短牌 API 3 项、短牌电脑 2 项、migration v20）。
- 前端 `npm run lint` 0 错误（1 个既有 warning），`npm run build` 通过。
- Playwright（独立临时后端 + 本分支前端）：6 座短牌桌 4 电脑，竖屏 390×844 / 横屏 844×390 / 桌面 1680×960 底部区高度轮到与否一致、无溢出、无控制台错误；标题显示“短牌 · 前注 10 · 按钮盲 20”，庄位显示“按钮盲 20”气泡。
- 指南截图脚本完整跑通，线上图片已重新生成。

## 阻塞点

- 无。

## 恢复提示

- 先读本文件，再读 PLAN.md；后端改动需用 `bash dev-sh/start-dev.sh --own-backend` 验收（含 migration，不能跑进共享开发库）。
