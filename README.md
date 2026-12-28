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

### Endpoints

- `GET /` — Streaming interactive SSR Home page with selective islands (`interaction`, `visible`, `idle`)
- `GET /about` — Cached 0-JS static SSR page
- `GET /health` — Health check endpoint (`200 OK`, `ok`)
- `GET /assets/*` — Zero-copy pre-compressed immutable static assets (`br` / `gzip` / `ETag`)
- `GET /favicon.ico` — Pre-loaded favicon asset
