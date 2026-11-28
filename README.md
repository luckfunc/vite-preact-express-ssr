# Preact + Express SSR

基于 Preact、Express 和 Vite 的多页 SSR 模板，使用 TypeScript、Less 和 Biome。需要 pnpm 和 Node.js `20.19+`（20.x）或 `22.12+`。

## 快速开始

```sh
pnpm install
pnpm dev
```

打开 [http://localhost:5173](http://localhost:5173)，可用 `PORT` 修改端口。代码检查和测试分别运行 `pnpm lint`、`pnpm test`。

## 新增页面

1. 在 `src/pages/<name>/` 写页面组件、服务端入口和客户端入口。静态页可参考 `src/pages/about/`，交互页可参考 `src/pages/home/`。
2. 在 `pages.config.ts` 登记页面入口和 Props 类型。
3. 在 `server/routes/pages.ts` 添加路由并调用 `renderPage`。

首屏样式直接在参与 SSR 的页面或组件中导入，不用在客户端入口重复引入。

## 生产运行

```sh
pnpm build
pnpm start
```

部署时保留完整的 `dist/` 和生产依赖。健康检查端点为 `GET /health`。
