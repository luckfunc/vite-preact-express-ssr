# Rust Streaming SSR + Selective Islands

An ultra-high-performance, compiled native **Rust** streaming SSR and zero-JS-by-default selective islands template built with **Axum**, **Hyper**, **Tokio**, **Mimalloc**, **Maud**, and **Vite 8**.

Engineered for both **maximum runtime performance** (sub-ms TTFB, ~20 MB RSS, 0 KB JS static pages, < 3 KB gzipped total island JS, zero render-blocking CSS, CLS = 0) and **effortless developer iteration** (strict module boundaries, auto-discovered islands and critical CSS, zero-boilerplate page additions).

---

## Architecture & Module Boundaries

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Compiled Native Rust Server (server-rs/src/)                           │
│                                                                         │
│  main.rs ──► config.rs / error.rs / state.rs                            │
│                    │                                                    │
│               router.rs ──► middleware.rs (security headers)            │
│               ├── /health, /favicon.ico, /assets/* ──► assets.rs (RAM)  │
│               └── pages::routes()                                       │
│                   ├── pages/home.rs      ──► render/stream.rs + island  │
│                   ├── pages/about.rs     ──► cache.rs (DashMap br/gz)   │
│                   └── pages/not_found.rs ──► render/layout.rs           │
└───────────────────────────────▲─────────────────────────────────────────┘
                                │ dist/manifest.json (schemaVersion: 1)
                                │ Shared contract: src/shared/manifest.ts
                                │               ↔ server-rs/src/manifest.rs
┌───────────────────────────────┴─────────────────────────────────────────┐
│  Vite 8 Client & Critical CSS Pipeline (scripts/build.ts)               │
│                                                                         │
│  ├── src/runtime/island-loader.ts  (auto-discovers src/islands/*.ts)    │
│  ├── src/runtime/signals.ts        (fine-grained signals, ~250 B)       │
│  ├── src/islands/<name>.ts         (lazy code-split interactive chunks) │
│  ├── src/styles/base/*.less + pages/<page>.less  (minified critical CSS)│
│  └── Build-time pre-compression    (.br quality 11 + .gz level 9)       │
└─────────────────────────────────────────────────────────────────────────┘
```

### Module Directory Map

| Layer | Path | Responsibility |
| --- | --- | --- |
| **Server Core** | `server-rs/src/config.rs`, `error.rs`, `state.rs` | Typed env config (`HOST`, `PORT`, `DIST_DIR`, `ROUTE_CACHE_TTL_SECS`), `ServerError`, shared `AppState` |
| **HTTP & Caching** | `server-rs/src/http.rs`, `assets.rs`, `cache.rs`, `middleware.rs` | `Accept-Encoding` (`br > gzip > identity`), ETag/304, zero-copy `Bytes` asset store, lock-free `DashMap` route cache, security headers |
| **Manifest Contract** | `server-rs/src/manifest.rs` ↔ `src/shared/manifest.ts` | Versioned JSON contract (`criticalCss: Record<string, string>`, `islandLoaderUrl`, `bundleBudget`) |
| **HTML & Streaming** | `server-rs/src/render/{layout,island,stream}.rs` | Compile-time Maud `<head>`/layout, XSS-safe `island_div`/`island_section`, synchronous-head `stream_html_page` |
| **Pages & Router** | `server-rs/src/pages/`, `server-rs/src/router.rs` | Declarative page handlers + single route registry (`pages::routes()`) |
| **Client Runtime** | `src/runtime/{island-loader,signals,types}.ts` | Universal lazy island hydrator (`load`, `idle`, `visible`, `interaction`) + native signals |
| **Islands** | `src/islands/*.ts` | Auto-discovered, code-split island modules matched 1:1 to `data-island="<name>"` |
| **Critical CSS** | `src/styles/base/*.less`, `src/styles/pages/*.less` | Auto-discovered per-page isolated critical CSS inlined directly into `<head>` |

---

## How to Iterate

### How to Add a New Page

Adding a new page requires **zero edits** to `manifest.rs`, `router.rs`, `assets.rs`, `cache.rs`, or `scripts/build.ts`.

1. **(Optional) Add page-isolated critical CSS**: create `src/styles/pages/pricing.less`. `scripts/build.ts` automatically compiles `base/*.less` + `pages/pricing.less` into `manifest.critical_css("pricing")`.
2. **Create `server-rs/src/pages/pricing.rs`**:

   *Zero-JS cached static page:*
   ```rust
   use crate::render::layout::{DocumentHead, render_header, render_static_document};
   use crate::state::AppState;
   use axum::extract::State;
   use axum::http::HeaderMap;
   use axum::response::Response;
   use maud::html;

   pub async fn handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
       let css = state.manifest.critical_css("pricing");
       state.cache.get_or_render("/pricing", state.route_cache_ttl, &headers, || {
           let head = DocumentHead {
               title: "Pricing",
               description: "Simple transparent pricing.",
               critical_css: css,
               module_script_url: None, // 0 bytes of JS
           };
           render_static_document(&head, html! {
               (render_header("/pricing", None))
               main { h1 { "Pricing" } }
           })
       })
   }
   ```

   *Or streaming SSR page:* use `render_head_chunk(...)` + `stream_html_page(head, move |stream| async move { ... })` (see `server-rs/src/pages/home.rs`).
3. **Register the route** in `server-rs/src/pages/mod.rs`:
   ```rust
   pub mod pricing;
   // inside routes():
   .route("/pricing", get(pricing::handler))
   ```

### How to Add a New Island

Adding a new interactive island requires **zero edits** to `island-loader.ts`, `vite.config.ts`, `scripts/build.ts`, or core server plumbing.

1. **Create `src/islands/price-slider.ts`**:
   ```ts
   import { effect, signal } from '../runtime/signals.ts';

   export interface PriceSliderProps {
     initialSeats: number;
   }

   export default function mountPriceSlider(root: HTMLElement, props: PriceSliderProps): void {
     const seats = signal(props.initialSeats);
     const output = root.querySelector<HTMLElement>('[data-output]');
     effect(() => {
       if (output) output.textContent = `${seats.get()} seats`;
     });
   }
   ```
   Vite's `import.meta.glob('../islands/*.ts')` automatically discovers and code-splits `price-slider.ts`.
2. **Render the island in any Rust page** using `render::island::{HydrateStrategy, island_div}`:
   ```rust
   island_div(
       "price-slider",
       HydrateStrategy::Interaction, // or Load | Idle | Visible
       &PriceSliderProps { initial_seats: 5 },
       html! { span data-output { "5 seats" } },
   )
   ```
   Make sure the page passes `module_script_url: Some(&manifest.island_loader_url)` in `DocumentHead` and appends `<script type="module" src="...">` before `</body>`.

---

## Performance Invariants

- **Instant `<head>` Streaming**: `stream_html_page` pushes `<!DOCTYPE html>...<head>...` (with minified inlined critical CSS and `modulepreload`) synchronously before spawning async data tasks, keeping TTFB sub-millisecond.
- **Zero-Copy Pre-Compressed Assets**: `scripts/build.ts` writes `.br` (q=11) and `.gz` (level=9) siblings; `AssetStore` loads them into RAM as `bytes::Bytes` and serves hits with pointer-only clones, `ETag`/`304`, and `immutable` caching.
- **Zero-JS by Default**: Pages without islands omit `modulepreload` and `<script type="module">`, shipping 0 bytes of executable JS.
- **Selective Hydration**: Islands hydrate only when needed (`interaction` with first-click replay, `visible` via `IntersectionObserver`, `idle` via `requestIdleCallback`, or `load`).

---

## Benchmarks

Reproducible head-to-head benchmarks live in `benchmarks/` (strictly isolated from production code and dependencies), comparing this compiled native Rust SSR + Selective Islands server against an equivalent **Node.js + Express + Preact SSR** baseline (`benchmarks/baseline-express-preact/`) using a zero-dependency native HTTP/1.1 keep-alive load generator (`benchmarks/loadgen.rs`) and Headless Chrome CDP Web Vitals (`benchmarks/vitals.ts`).

### Test Environment

- **OS**: Linux 6.18.65 (`x86_64`)
- **CPU**: Intel(R) Xeon(R) CPU @ 2.30GHz (4 cores)
- **Rust**: `rustc 1.100.1` (`--release`, `lto = "thin"`, `mimalloc`, `TCP_NODELAY`)
- **Node.js**: `v22.23.5` (Express 5 + `compression` + Preact 10 + `preact-render-to-string`)
- **Load Profile**: 64 concurrent HTTP/1.1 keep-alive connections, 1s warmup + 5s measurement

### Server-Side Throughput, Latency & Memory

| Server | Route | Encoding | RPS | TTFB P50 | Latency P50 | Latency P95 | Latency P99 | RSS (MB) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Rust SSR (streaming, uncached)** | `GET /` | `identity` | **43,333** | 1.38 ms | 1.41 ms | 2.56 ms | 3.89 ms | **18.5 MB** |
| **Rust SSR (cached 0-JS)** | `GET /about` | `br` | **70,564** | 0.85 ms | 0.85 ms | 1.59 ms | 2.76 ms | **13.6 MB** |
| **Rust SSR (cached 0-JS)** | `GET /about` | `identity` | **69,579** | 0.87 ms | 0.87 ms | 1.60 ms | 2.83 ms | **13.4 MB** |
| **Rust SSR (zero-copy asset)** | `GET /assets/<loader>.js` | `br` | **72,373** | 0.84 ms | 0.84 ms | 1.54 ms | 2.56 ms | **13.1 MB** |
| Express + Preact SSR (baseline) | `GET /` | `identity` | 2,018 | 30.44 ms | 30.44 ms | 40.95 ms | 47.66 ms | 120.2 MB |
| Express + Preact SSR (baseline) | `GET /` | `br` | 1,716 | 37.16 ms | 37.16 ms | 47.75 ms | 52.71 ms | 124.2 MB |
| Express + Preact SSR (baseline) | `GET /about` | `identity` | 2,534 | 24.88 ms | 24.89 ms | 30.90 ms | 34.56 ms | 124.1 MB |
| Express + Preact SSR (baseline) | `GET /about` | `br` | 1,875 | 34.12 ms | 34.13 ms | 43.63 ms | 50.09 ms | 125.0 MB |

> **Highlights**: **21.5× higher RPS** on uncached streaming SSR (`GET /`), **37.6× higher RPS** on compressed static SSR (`GET /about` `br`), **21–40× lower P50 latency**, and **~6.5–9× lower RSS memory footprint** (13–18.5 MB vs 120–125 MB), with 0 errors across all runs.

### Client-Side & Payload Budgets

| Target / Route | HTML Raw | HTML Gzip | HTML Brotli | Initial JS (Gzip) | Total JS Raw | Total JS Gzip | Total JS Brotli |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Rust SSR `/about` (0-JS)** | 5.06 KB | 2.11 KB | 1.67 KB | **0 B** | 0 B | **0 B** | **0 B** |
| **Rust SSR `/` (Selective Islands)** | 11.29 KB | 3.61 KB | 2.97 KB | **1.54 KB** | 5.20 KB | **2.68 KB** | **2.30 KB** |
| Express + Preact `/` (Full Hydration) | 7.17 KB | 2.29 KB | 1.85 KB | 6.28 KB | 15.40 KB | 6.28 KB | 5.68 KB |
| Express + Preact `/about` (Full Hydration) | 4.02 KB | 1.62 KB | 1.25 KB | 6.28 KB | 15.40 KB | 6.28 KB | 5.68 KB |

### Headless Chrome Web Vitals (Cold Load, Median of 3 Runs)

| Target / Route | TTFB | FCP | DOMContentLoaded | JS Requests | JS Transfer |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Rust SSR `/about` (0-JS)** | **0.30 ms** | 56.00 ms | **23.20 ms** | **0** | **0 B** |
| **Rust SSR `/` (Selective Islands)** | **0.20 ms** | 76.00 ms | **27.10 ms** | 4 | **3.42 KB** |
| Express + Preact `/about` | 1.90 ms | 56.00 ms | 46.30 ms | 1 | 6.79 KB |
| Express + Preact `/` | 2.20 ms | 60.00 ms | 48.00 ms | 1 | 6.79 KB |

### Reproduce Locally

```sh
pnpm bench
# or
make bench
```

Optional environment overrides: `BENCH_CONNECTIONS=64`, `BENCH_WARMUP_SECS=1`, `BENCH_DURATION_SECS=5`.

---

## Prerequisites & Commands

- **Rust** (`rustc` + `cargo` 1.85+), **Node.js** `20.19+` or `22.12+`, **pnpm** `10+`

```sh
pnpm install
pnpm dev
```

| Command | Description |
| --- | --- |
| `pnpm dev` / `make dev` | Build client islands & run the Rust SSR server in dev mode |
| `pnpm build` / `make build` | Typecheck, build client islands + critical CSS + `.br`/`.gz`, and compile Rust release binary |
| `pnpm start` / `make start` | Start the compiled production binary (`./target/release/ssr-server`) |
| `pnpm test` / `make test` | Run full build, Rust unit/integration tests (`cargo test`), and Node E2E + bundle budget tests |
| `pnpm lint` / `make lint` | Run Biome, `cargo fmt --check`, and `cargo clippy --all-targets -- -D warnings` |
| `pnpm lint:fix` / `make lint-fix` | Auto-format TypeScript/CSS (Biome) and Rust (`cargo fmt`) |
| `pnpm bench` / `make bench` | Run head-to-head server, payload, and Chrome Web Vitals benchmarks against Express + Preact SSR |

### Endpoints

- `GET /` — Streaming interactive SSR Home page with selective islands (`interaction`, `visible`, `idle`)
- `GET /about` — Cached 0-JS static SSR page
- `GET /health` — Health check endpoint (`200 OK`, `ok`)
- `GET /assets/*` — Zero-copy pre-compressed immutable static assets (`br` / `gzip` / `ETag`)
- `GET /favicon.ico` — Pre-loaded favicon asset
