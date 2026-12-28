use crate::render::island::{HydrateStrategy, island_div, island_section};
use crate::render::layout::{
    DocumentHead, render_footer, render_head_chunk, render_header, render_sidebar,
};
use crate::render::stream::stream_html_page;
use crate::state::AppState;
use axum::extract::{Query, State};
use axum::response::Response;
use maud::{Markup, html};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Debug, Deserialize)]
pub struct HomeQuery {
    pub count: Option<i64>,
    pub delay: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ThemeProps {
    default_theme: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CounterProps {
    initial_count: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MetricsProps {
    js_budget_bytes: usize,
}

/// `GET /` — Streaming SSR interactive home page with selective client islands.
pub async fn handler(State(state): State<AppState>, Query(query): Query<HomeQuery>) -> Response {
    let initial_count = query.count.unwrap_or(0);
    let delay_ms = query.delay.unwrap_or(0).min(500);
    let manifest = Arc::clone(&state.manifest);

    // Chunk 1: Flushed synchronously before spawning async work for sub-ms TTFB.
    let head = render_head_chunk(&DocumentHead {
        title: "Home Page",
        description: "Ultra-high-performance Rust streaming SSR with selective client islands.",
        critical_css: manifest.critical_css("home"),
        module_script_url: Some(&manifest.island_loader_url),
    });

    stream_html_page(head, move |stream| async move {
        let start = Instant::now();

        // Chunk 2: Above-the-fold layout + SSR-rendered selective islands.
        let shell = render_shell_chunk(initial_count, manifest.bundle_budget.total_js_gzip_bytes);
        if !stream.send(shell).await {
            return;
        }

        // Simulate async data resolution only when explicitly requested via `?delay=<ms>`.
        if delay_ms > 0 {
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
        }

        // Chunk 3: Streamed async server telemetry + footer + island loader script.
        let elapsed_us = start.elapsed().as_micros();
        let tail = render_tail_chunk(
            elapsed_us,
            &manifest.island_loader_url,
            manifest.bundle_budget.loader_gzip_bytes,
        );
        let _ = stream.send(tail).await;
    })
}

fn render_theme_island() -> Markup {
    // `idle` hydration: theme toggle is non-critical for first paint, so hydrate when main thread is idle.
    island_div(
        "home-theme",
        HydrateStrategy::Idle,
        &ThemeProps {
            default_theme: "light",
        },
        html! {
            button type="button" class="theme-btn" aria-pressed="false" { "Theme: Light" }
        },
    )
}

fn render_counter_island(initial_count: i64) -> Markup {
    // `interaction` hydration: zero JS executed until pointerover/focus/touch/click, with first-click replay.
    island_div(
        "home-counter",
        HydrateStrategy::Interaction,
        &CounterProps { initial_count },
        html! {
            div class="counter-controls" {
                button type="button" class="primary" data-action="inc" {
                    "Count: " (initial_count)
                }
                button type="button" data-action="dec" disabled[initial_count <= 0] {
                    "Decrement"
                }
                button type="button" data-action="reset" {
                    "Reset"
                }
            }
            p class="island-status" data-counter-status {
                "SSR Ready · Waiting for first interaction"
            }
        },
    )
}

fn render_metrics_island(js_budget_bytes: usize) -> Markup {
    // `visible` hydration: below-the-fold inspector hydrates only when scrolled near the viewport.
    island_section(
        "home-metrics",
        HydrateStrategy::Visible,
        "card metrics-section",
        &MetricsProps { js_budget_bytes },
        html! {
            h2 { "Live Web Vitals Inspector" }
            p class="card-desc" {
                "Hydrates only when scrolled into view via IntersectionObserver, rendered with CSS content-visibility: auto."
            }
            div class="metrics-grid" {
                div class="metric-box" {
                    div class="metric-label" { "Navigation TTFB" }
                    div class="metric-value" data-metric="ttfb" { "—" }
                }
                div class="metric-box" {
                    div class="metric-label" { "First Contentful Paint" }
                    div class="metric-value" data-metric="fcp" { "—" }
                }
                div class="metric-box" {
                    div class="metric-label" { "Total JS Budget" }
                    div class="metric-value" data-metric="js" {
                        (format!("{:.2} KB gz", js_budget_bytes as f64 / 1024.0))
                    }
                }
            }
            p class="island-status" data-metrics-status {
                "Awaiting visibility"
            }
        },
    )
}

/// Chunk 2: opens `<div class="home-page">...<main class="content">` and renders above-the-fold
/// sections so Chunk 3 can stream directly into `<main>` without closing-tag string surgery.
fn render_shell_chunk(initial_count: i64, js_budget_bytes: usize) -> String {
    let header = render_header("/", Some(render_theme_island())).into_string();
    let sidebar = render_sidebar().into_string();
    let main_sections = html! {
        section class="hero" {
            span class="badge" { "Native Rust · Streaming SSR · Selective Islands" }
            h1 { "Ultra-Fast Streaming SSR & Islands" }
            p {
                "Compiled native Rust HTTP server with instant head flushing, inlined critical CSS, zero-JS static routes, and sub-2 KB resumable client islands."
            }
        }

        section class="card" {
            h2 { "Interactive Counter Island" }
            p class="card-desc" {
                "Hydrates lazily on first interaction (pointerover, focus, touch, or click) via fine-grained native signals."
            }
            (render_counter_island(initial_count))
        }

        (render_metrics_island(js_budget_bytes))
    }
    .into_string();

    let mut out = String::with_capacity(header.len() + sidebar.len() + main_sections.len() + 96);
    out.push_str(r#"<div class="home-page">"#);
    out.push_str(&header);
    out.push_str(r#"<div class="main-content">"#);
    out.push_str(&sidebar);
    out.push_str(r#"<main class="content">"#);
    out.push_str(&main_sections);
    out
}

/// Chunk 3: streams deferred server telemetry, closes `<main>` + layout wrappers, appends footer
/// and the island loader `<script type="module">`, and closes `</body></html>`.
fn render_tail_chunk(
    stream_latency_us: u128,
    loader_url: &str,
    loader_gzip_bytes: usize,
) -> String {
    let telemetry = html! {
        section class="card stream-section" data-streamed-chunk="true" {
            h2 { "Streamed Server Telemetry" }
            p class="card-desc" {
                "This section was streamed asynchronously after <head> and the primary shell were already flushed to the browser."
            }
            div class="metrics-grid" {
                div class="metric-box" {
                    div class="metric-label" { "SSR Runtime" }
                    div class="metric-value" { "Rust + Axum" }
                }
                div class="metric-box" {
                    div class="metric-label" { "Stream Chunk Time" }
                    div class="metric-value" { (format!("{stream_latency_us} µs")) }
                }
                div class="metric-box" {
                    div class="metric-label" { "Island Loader" }
                    div class="metric-value" { (format!("{loader_gzip_bytes} B gz")) }
                }
            }
        }
    }
    .into_string();

    let footer = render_footer().into_string();
    let mut out = String::with_capacity(telemetry.len() + footer.len() + 160);
    out.push_str(&telemetry);
    out.push_str("</main></div>");
    out.push_str(&footer);
    out.push_str("</div>");
    out.push_str(r#"<script type="module" src=""#);
    out.push_str(loader_url);
    out.push_str(r#""></script></body></html>"#);
    out
}
