# 前端代码分割与首屏体积优化

状态：待办（未开始）

## 目标

- 把单个超大 JS bundle 按模块拆分，登录页和 Dashboard 首屏只加载必要代码，其余模块（算账、锄大D、斗地主、德扑、台球、股票、管理员等）进入时再按需加载。
- 消除或明显缩小 Vite 的"单 chunk 超 500 kB"警告。

## 非目标

- 不改页面功能、路由路径和视觉。
- 不升级 React / MUI / Vite 大版本。
- 不改后端。

## 已确认信息（2026-12-09 核对）

- `client/dist/assets/index-*.js` 约 957 kB（未 gzip，来自 2026-08-26 的构建），只有一个 JS chunk。
- `client/src/App.jsx` 有 34 条静态 import，未使用 `React.lazy` / 动态 `import()`。
- `client/src/pages/` 共 25 个页面组件，全部静态打进主包。
- `client/dist/assets` 中还有多张 200–800 kB 的 PNG（锄大D人格图、台球图），不影响 JS 体积但影响对应页面加载。

## 待确认问题

- 是否同时做图片压缩/转 WebP（可作为本项的第二阶段或单独待办）。
- 懒加载时的加载占位样式：沿用 MUI `CircularProgress` 居中即可？
- 是否需要对 MUI、Axios 等第三方库单独拆 vendor chunk（`build.rollupOptions.output.manualChunks`）。

## 实施计划

1. 构建一次并记录基线：各 chunk 大小（原始 / gzip）。
2. 在 `App.jsx` 中把各模块页面改为 `React.lazy(() => import(...))`，用 `Suspense` 包裹路由，保留登录页、Dashboard 为静态导入。
3. 视情况配置 `manualChunks` 拆出 react / mui vendor。
4. 重新构建对比体积；`npm run lint && npm run build` 通过。
5. Playwright 走查：登录 → Dashboard → 逐个进入模块，确认无白屏、无控制台错误；公开分享页（算账分享、锄大D战绩、德扑公开页）也要验证。
6. 检查 Nginx 对新 chunk 文件的缓存与 404 行为（发布切换 current 后旧页面引用旧 chunk 的情况）。
7. 更新 `docs/DEVELOPER.md` 和 CLAUDE.md 中的 bundle 说明。

## 验收标准

- 主入口 chunk 明显变小（目标 < 500 kB 未压缩），构建无超限警告或仅剩合理的 vendor chunk。
- 所有模块和公开页面在手机视口下正常打开，无控制台错误。
- lint、build 通过。

## 风险/阻塞

- 发布后用户浏览器缓存的旧 `index.html` 可能请求已不存在的旧 chunk，导致切换模块时报错；需确认发布脚本保留旧 release 资源或前端做 chunk 加载失败后刷新的兜底。
- 公开页面属于 App.jsx 顶层短路入口，拆分时注意不要把登录态逻辑带进公开页。

最后更新：2026-12-09
