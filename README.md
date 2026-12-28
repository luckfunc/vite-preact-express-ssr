# Rust Streaming SSR + Selective Islands

An ultra-high-performance, compiled native **Rust** streaming SSR and zero-JS-by-default selective islands template built with **Axum**, **Hyper**, **Tokio**, **Mimalloc**, **Maud**, and **Vite 8**.

Designed to surpass mainstream SSR frameworks across both server-side (sub-ms TTFB, minimal RSS memory, zero-copy pre-compressed asset serving) and client-side (0 KB JS static routes, < 3 KB gzipped total island JS, zero render-blocking CSS, CLS = 0) performance metrics.

## Architecture Overview

```
┌────────────────────────────────────────────────────────────────────┐
│  Compiled Native Rust Server (Axum + Hyper + Tokio + Mimalloc)     │
│                                                                    │
│  ├── Compile-Time HTML Templates (Maud) — zero runtime VDOM        │
│  ├── True Streaming SSR (/) — flushes <head> + critical CSS first  │
│  ├── Lock-Free Concurrent Cache (/about) — DashMap + br/gz + ETag  │
│  └── Zero-Copy Static Assets (/assets/*) — in-memory Bytes + br/gz │
└───────────────────────────────┬────────────────────────────────────┘
                                │
┌───────────────────────────────▼────────────────────────────────────┐
│  Vite 8 Client Build Pipeline (scripts/build.ts)                   │
│                                                                    │
│  ├── Native Signals + Lazy Island Loader (~1.5 KB gzipped)         │
│  │   └── Directives: load | idle | visible | interaction           │
│  ├── Per-Page Isolated Critical CSS (Less → minified → inlined)    │
│  └── Build-Time Pre-Compression (Brotli q=11 + Gzip level=9)       │
└────────────────────────────────────────────────────────────────────┘
```

### Key Performance Design Decisions

1. **Native Rust Runtime + Mimalloc (`server-rs/`)**: Replaces Node.js/Express with a compiled native binary (`lto = "thin"`, `opt-level = 3`, `mimalloc` global allocator), keeping production RSS under ~20 MB under load.
2. **Compile-Time HTML Rendering (`server-rs/src/templates.rs`)**: Uses `maud` compile-time macros directly into string/byte buffers with zero runtime virtual DOM allocation.
3. **True Streaming SSR (`GET /`)**: Immediately flushes `<!DOCTYPE html>` and `<head>` (with minified inlined critical CSS, `modulepreload` hints, and Speculation Rules) as Chunk 1 before streaming the page shell and async server telemetry chunks. Supports optional `?count=<n>` and `?delay=<ms>` query params.
4. **Zero-Copy Pre-Compressed Assets (`server-rs/src/assets.rs`)**: `scripts/build.ts` pre-compresses all client assets at build time with Brotli (quality 11) and Gzip (level 9). The Rust server loads them into memory as `bytes::Bytes` and serves them zero-copy with `Accept-Encoding` negotiation (`br` > `gzip` > `identity`), `ETag` / `304 Not Modified`, and `Cache-Control: public, max-age=31536000, immutable`.
5. **Lock-Free Concurrent Route Caching (`server-rs/src/cache.rs`)**: Cacheable static/semi-static routes (`/about`) use `DashMap` to cache pre-compressed HTML (`br`, `gzip`, `identity`) with `ETag`, `304 Not Modified`, `Cache-Control: public, max-age=60, stale-while-revalidate=300`, and `X-Cache: HIT|MISS`.
6. **Zero-JS by Default (`GET /about`)**: Static pages ship **0 bytes of executable JavaScript** — pure semantic HTML, page-isolated inlined critical CSS, CSS View Transitions (`@view-transition { navigation: auto; }`), and browser-native Speculation Rules (`prerender`/`prefetch` on `moderate` eagerness).
7. **Ultra-Lightweight Selective Islands (`src/client/`)**: Interactive pages load a tiny native signals + DOM island loader (~1.5 KB gzipped; ~2.65 KB gzipped across the loader, signals, and all 3 islands combined) supporting:
   - `data-hydrate="load"` — immediate hydration
   - `data-hydrate="idle"` — `requestIdleCallback` (`home-theme`)
   - `data-hydrate="visible"` — `IntersectionObserver` (`home-metrics`)
   - `data-hydrate="interaction"` — first `pointerover` / `focusin` / `touchstart` / `click` with seamless first-click replay (`home-counter`)

## Prerequisites

- **Rust** (`rustc` + `cargo` 1.85+)
- **Node.js** `20.19+` or `22.12+`
- **pnpm** `10+`

## Quick Start

```sh
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) (or set `PORT` / `HOST`).

### Available Commands (`package.json` & `Makefile`)

| Command | Description |
| --- | --- |
| `pnpm dev` / `make dev` | Build client islands & run the Rust SSR server in dev mode |
| `pnpm build` / `make build` | Typecheck, build client islands + critical CSS + `.br`/`.gz`, and compile Rust release binary |
| `pnpm start` / `make start` | Start the compiled production binary (`./target/release/ssr-server`) |
| `pnpm test` / `make test` | Run full build, Rust integration tests (`cargo test`), and Node E2E + bundle budget tests |
| `pnpm lint` / `make lint` | Run Biome, `cargo fmt --check`, and `cargo clippy --all-targets -- -D warnings` |
| `pnpm lint:fix` / `make lint-fix` | Auto-format TypeScript/CSS (Biome) and Rust (`cargo fmt`) |

## Endpoints

- `GET /` — Streaming interactive SSR Home page with selective islands (`interaction`, `visible`, `idle`)
- `GET /about` — Cached 0-JS static SSR page
- `GET /health` — Health check endpoint (`200 OK`, `ok`)
- `GET /assets/*` — Zero-copy pre-compressed immutable static assets (`br` / `gzip` / `ETag`)
- `GET /favicon.ico` — Pre-loaded favicon asset
