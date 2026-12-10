# 执行记录：功能中心分类与紧凑布局

状态：已完成（2026-12-10）
计划：`future/dashboard-categories/plan/PLAN.md`

## 已完成

- `Dashboard.jsx` 改为 `SECTIONS` 分组：牌桌游戏（锄大D、斗地主、德州扑克、麻将）、球类运动（桌球）、账本工具（活动算账、股票仓位成本分析、个人消费统计）。
- 紧凑横条卡片：左侧图标，中间是名称、模式/会员/即将上线标签和最多两行说明，右侧箭头；开发中的卡片弱化显示。斗地主改用 Agriculture 图标，与德扑区分；桌球改用 Adjust 图标。
- 所有入口路径不变；桌球仍进入 `/games/billiards` 二级页。
- 更新 `docs/USER.md`、`docs/DEVELOPER.md`。

## 验证

- Playwright WebKit，iPhone 13 视口：可滚动高度 1281px，可视高度 591px（约 2.2 屏，含页脚；改前约 4.5 屏），无横向溢出，无控制台错误。
- 桌面 1280 宽：三列网格，单屏可以看全。
- 点击“麻将”弹出“开发中”对话框；点击“桌球”进入 `/games/billiards`。
- `npm run lint`、`npm run build` 通过。

## 待办

- “进行中”栏（未结束牌局快速继续）需要后端汇总接口，另行立项。
- 线上德扑合并时在德扑卡片的 `modes` 中加入 `线上对战`。
