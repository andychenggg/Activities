# 执行记录：德州扑克新手引导、功能发现与默认/高级设置

计划：`future/texas-holdem-onboarding/plan/PLAN.md`

## 状态

已完成并上线（2026-12-09，worktree 分支 `claude/texas-holdem-user-feedback-270b95`）

## 计划步骤

- [x] 建局弹窗：名称 + 座位数 + 默认规则卡；高级设置（三档预设 + 自定义筹码/盲注 + 恢复默认）
- [x] 牌桌页：中文阶段名、去掉“同步版本”、“现在该做什么”提示、“怎么玩”规则弹窗
- [x] 游客加入弹窗：用途说明 + 三步
- [x] 截图脚本 `client/scripts/capture-texas-holdem-guide.cjs`（临时库 + 真实后端）→ `client/public/guide/texas-holdem/*.jpg`
- [x] 列表页指南 `components/texasHoldem/TexasHoldemGuide.jsx`
- [x] lint/build/后端测试；Playwright 390/1280 自检
- [x] Mac Simulator 审查
- [x] 更新 README.md、docs/USER.md、docs/DEVELOPER.md；另立 `future/texas-holdem-online/`

## 已完成

- 2026-12-09：建局弹窗默认/高级拆分（三档预设、恢复默认）；牌桌页中文阶段名、“现在”提示、“怎么玩”弹窗；游客加入说明；指南组件；截图脚本（真实后端临时库）生成 16 张截图。
- 2026-12-09：发现并修复两个线上德扑 bug（均有测试）：
  1. `ab939c2` 回归：3 人以上有人前一街弃牌后，下一街永远进不了复核（牌局卡死）。改为只要求本街有记录的玩家提交/确认（`currentStreetParticipants`）。
  2. 弃牌玩家投入少会拆出资格相同的多个“边池”；`buildPots` 现合并相邻同资格池，只在有人全下时出现边池。
- 后端测试 29/29 通过；client eslint 无新增错误。

- 2026-12-09：计划确认——无纸牌线上对局另立项；默认值保持 6 座 / 1000 / 10-20。

## 验证结果（2026-12-09）

- 后端 `npm test` 29/29；client `npm run lint` 0 error（1 条 PersonTable.jsx 既有 warning）；`npm run build` 通过（既有 chunk > 500 kB 警告）。
- Playwright 390×(全高)/1280：指南页无横向溢出、17 张图全部加载、无控制台错误。
- 统计表手机适配：净结果移到第二列，入池/拿取在 xs 隐藏，外层横向滚动兜底。
- Mac Simulator（iPhone 16 Pro / iOS 18.6 Safari）：列表页新文案、指南展开与截图、建局默认规则卡、高级设置预设切换（卡片变“已改用自定义规则”）、牌桌中文阶段名、“怎么玩”弹窗均正常。审查时临时停用 master 工作区 5173 的 Vite，结束后已用原命令恢复。
- 指南截图中的邀请链接显示为正式域名；Dashboard 德扑卡片描述去掉不准确的“盲注变化”。

## 发布（2026-12-09）

- 已合并进 master（变基到 eb6a234 之上，`README.md`、`TexasHoldemHome.jsx` 冲突手动合并，保留 `SiteFooter`；指南“提建议”改用 master 的 `ContactEmail`）：`5eaeeb7` bug 修复、`da80824` 指南与设置。
- 开发后端容器已用 master 重建；已 push 到 GitHub。
- 生产 release `20261209040240-911e19776e1e`（commit `911e197`）发布成功，无 migration；发布后核对 status、公网首页、`/api/auth/status`、德扑指南截图与匿名德扑列表 401 均正常。

## 待办

- 无纸牌线上对局见 `future/texas-holdem-online/plan/PLAN.md`（待确认，未开始）。

## 阻塞点

- 参考微信文章在服务器上抓取被拦（验证页），按斗地主指南记录的结构执行。

## 恢复提示

- `client/src/config/siteInfo.js` 是从 master 工作区未提交文件原样复制的，合并时内容相同。
- master 工作区 `TexasHoldemHome.jsx` 有未提交的页脚改动（`SiteFooter`），合并本分支时需手动保留。
- 指南插图必须是真实页面截图；UI 改后重跑截图脚本。
