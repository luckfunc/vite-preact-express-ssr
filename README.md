# Go SSR + Vite Preact Islands

基于纯 Go（标准库 `net/http` + `html/template`）与 Vite + Preact Islands 的多页 SSR 模板。**生产环境仅运行单个 Go 二进制，零 Node.js 运行时依赖。**

## 环境要求

- Go `1.24+`
- Node.js + pnpm（仅开发期与构建前端资源使用）

## 快速开始

```sh
pnpm install
pnpm dev
```

打开 [http://localhost:5173](http://localhost:5173)，可用 `PORT` 修改 Go 监听端口，用 `VITE_PORT` 修改 Vite 开发端口（默认 `5174`）。

## 生产构建与运行

```sh
pnpm build
pnpm start
```

`pnpm build` 会编译前端静态资源到 `dist/client/`，并编译纯 Go 服务端二进制到 `dist/server`。部署时只需携带 `dist/server` 与 `dist/client/`，无需安装 Node.js。

## 测试与基准压测

```sh
pnpm test
pnpm lint
go test -bench=. -benchmem ./internal/server
```

健康检查端点为 `GET /health`。
