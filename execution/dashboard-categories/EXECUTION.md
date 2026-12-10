# 执行记录：功能中心分类与紧凑布局

状态：第一步、第二步均已完成（2026-12-10）
计划：`future/dashboard-categories/plan/PLAN.md`

## 已完成

- `Dashboard.jsx` 改为 `SECTIONS` 分组：牌桌游戏（锄大D、斗地主、德州扑克、麻将）、球类运动（桌球）、账本工具（活动算账、股票仓位成本分析、个人消费统计）。
- 紧凑横条卡片：左侧图标，中间是名称、模式/会员/即将上线标签和最多两行说明，右侧箭头；开发中的卡片弱化显示。牌桌和球类游戏改用自绘图标 `client/src/components/GameIcons.jsx`：锄大D 为两张牌加黑桃，斗地主为三张扇形牌加皇冠，德扑为筹码，麻将为“中”字牌，桌球为 8 号球。MUI 图标库没有对应图标，此前借用的拖拉机、网格、骰子图标会误导用户。
- 所有入口路径不变；桌球仍进入 `/games/billiards` 二级页。
- 更新 `docs/USER.md`、`docs/DEVELOPER.md`。

## 验证

- Playwright WebKit，iPhone 13 视口：可滚动高度 1281px，可视高度 591px（约 2.2 屏，含页脚；改前约 4.5 屏），无横向溢出，无控制台错误。
- 桌面 1280 宽：三列网格，单屏可以看全。
- 点击“麻将”弹出“开发中”对话框；点击“桌球”进入 `/games/billiards`。
- `npm run lint`、`npm run build` 通过。

## 第二步：“进行中”栏

- 新增 `server/dashboard-routes.js`（`GET /dashboard/in-progress`），在 `app.js` 注册，并加入 `server/server.Dockerfile`。新增 `server/test/dashboard.test.js`，覆盖未登录 401、只返回本人数据、排除已结算/已完成、排序和 12 条上限。
- 前端：`api.getInProgressGames()`。功能中心标题下方显示横向滑动卡片（模块图标和名称、牌局名、进度、相对时间），点击进入牌局详情；没有数据或接口失败时隐藏。数据库时间按 UTC 解析，兼容 iOS Safari。
- 验证：
  - Node 20 容器内后端测试 34/34 通过。
  - 共享开发后端已用 master 代码重建：匿名访问返回 401，simtest 返回 `[]`，空数据时不显示该栏。
  - Playwright（iPhone 13）用 5 条模拟数据检查：横向滚动，无页面横向溢出，首卡与页面左边距对齐，点击德扑卡片跳到 `/games/texas-holdem/12`，无控制台错误。
  - lint、build 通过。

## 待办
- 线上德扑合并时在德扑卡片的 `modes` 中加入 `线上对战`。
