# Preact + Express SSR

使用 Preact、Express、Vite、TypeScript、Less 和 Biome 的多页 SSR 骨架。需要 Node.js `20.19+`（20.x）或 `22.12+`，以及 pnpm。

```sh
pnpm install
pnpm dev          # http://localhost:5173
pnpm lint
pnpm test         # 先构建，再验证开发和生产入口
pnpm build
pnpm start
```

在项目根目录执行命令。`PORT` 可覆盖 HTTP 端口；开发环境的 `HMR_PORT` 默认 `24678`。生产只启动 Express，不运行 Vite。`GET /health` 是存活检查。

## 从请求到页面

1. `server/routes/pages.ts` 匹配 HTTP 路由，准备页面数据，再调用 `renderPage`。
2. `pages.config.ts` 登记页面的类型和入口；`server/render.ts` 在开发时用 Vite 加载源码，在生产时用 manifest 定位产物。
3. `src/pages/<name>/server.tsx` 接收 props 和资源，由 `src/runtime/document.tsx` 输出完整 HTML、SEO 和首屏 CSS。
4. 客户端入口只注册需要水合的交互岛。首页计数器（`src/pages/home/islands/counter`）是示例，关于页不执行客户端水合，它的空入口只用于输出 CSS。多个交互岛是独立的水合根；需要跨 SSR 和水合保持一致的 DOM ID 时，通过 props 传入稳定且唯一的 ID。

新增页面时，在 `src/pages/<name>/` 维护标准入口（`index.tsx`、`server.tsx`、`client.tsx`、`style.less`），在 `pages.config.ts` 登记入口，并添加 Express 路由。`src/runtime/` 存放 SSR 与 Island 框架运行时；跨页纯静态组件放 `src/components/`，跨页交互岛放 `src/islands/`，页面私有组件和交互岛分别放 `src/pages/<name>/components/` 与 `src/pages/<name>/islands/`。跨服务端和页面的类型放在 `shared/`。样式由组件或 Document 自己导入，不在客户端入口重复登记。

## 构建产物

`tooling/vite/` 负责资源收集：先生成 `dist/server`（SSR 页面和样式映射），再生成 `dist/client`（浏览器资源），最后用 TypeScript 编译 `dist/node`（Express 入口）。生产部署需要保留同一次构建的三个目录，包括两个 `.vite/manifest.json`。
