# 掼蛋线下记分：执行记录

计划见 `future/guandan-offline-score/plan/PLAN.md`。

- 2026-12-15：Neon high 完成后端（schema v23 `guandan_score`），Neon xhigh 完成前端与指南；Claude 5.5 high 按 16 条验收标准验收通过。
- 2026-12-16：主人确认头游和末游同队时由对方三游进贡给头游；主人批准合入 master。两条分支各自合入 master `ee0c2c3`（麻将记分、用户设置、线上掼蛋修复），再在 `feat/guandan-score-int` 合并。
- 合并后复验（Claude 5.5 high）：
  - 后端全量测试 339/339；只有 server 目录时 327 通过、12 跳过、0 失败；掼蛋相关测试连跑 15 次无偶发失败。
  - 前端单测 18/18，lint 0 错误，build 通过。
  - 开发库副本 v22 → v23：`integrity_check = ok`，外键问题 0，原有表行数不变，新增 9 张 `guandan_score_*` 表。
  - iPhone 竖屏端到端：建桌入座、并发确认、升级、两种打 A 规则、驳回、过 A、结束后只读、首页进行中栏通过；线上掼蛋、麻将、斗地主、锄大D、个人资料页正常打开；无控制台报错、无横向溢出。
  - 合并时更新了指南测试：原断言要求掼蛋「线下记分」显示「暂无」占位，现改为检查 6 张真实截图。
- 待办：push 与生产发布（需主人确认，发布时输入 `MIGRATE PROD 23`）。
