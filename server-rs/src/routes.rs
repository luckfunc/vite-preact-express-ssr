use crate::assets::AssetStore;
use crate::cache::RouteCache;
use crate::manifest::BuildManifest;
use crate::templates::{
    render_about_page, render_head_chunk, render_home_shell_chunk, render_home_tail_chunk,
    render_not_found_page,
};
use axum::Router;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use bytes::Bytes;
use serde::Deserialize;
use std::convert::Infallible;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;

#[derive(Clone)]
pub struct AppState {
    pub manifest: Arc<BuildManifest>,
    pub assets: Arc<AssetStore>,
    pub cache: Arc<RouteCache>,
}

#[derive(Debug, Deserialize)]
pub struct HomeQuery {
    pub count: Option<i64>,
    pub delay: Option<u64>,
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health_handler))
        .route("/", get(home_streaming_handler))
        .route("/about", get(about_cached_handler))
        .route("/favicon.ico", get(favicon_handler))
        .route("/assets/{*path}", get(asset_handler))
        .fallback(not_found_handler)
        .layer(middleware::from_fn(security_headers_middleware))
        .with_state(state)
}

async fn security_headers_middleware(request: axum::http::Request<Body>, next: Next) -> Response {
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("strict-origin-when-cross-origin"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    response
}

async fn health_handler() -> impl IntoResponse {
    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        "ok",
    )
}

async fn home_streaming_handler(
    State(state): State<AppState>,
    Query(query): Query<HomeQuery>,
) -> Response {
    let initial_count = query.count.unwrap_or(0);
    let delay_ms = query.delay.unwrap_or(0).min(500);
    let manifest = Arc::clone(&state.manifest);

    let (tx, rx) = mpsc::channel::<Result<Bytes, Infallible>>(4);

    // Chunk 1: Flush `<head>` immediately before spawning async work so TTFB is sub-ms.
    let head = render_head_chunk(
        "Home Page",
        "Ultra-high-performance Rust streaming SSR with selective client islands.",
        &manifest.critical_css.home,
        Some(&manifest.island_loader_url),
    );
    let _ = tx.try_send(Ok(Bytes::from(head)));

    // Spawn async streaming producer for shell + async data chunks.
    tokio::spawn(async move {
        let start = Instant::now();

        // Chunk 2: Above-the-fold layout + interactive islands.
        let shell =
            render_home_shell_chunk(initial_count, manifest.bundle_budget.total_js_gzip_bytes);
        if tx.send(Ok(Bytes::from(shell))).await.is_err() {
            return;
        }

        // Simulate async data resolution only when explicitly requested via `?delay=<ms>`.
        if delay_ms > 0 {
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
        }

        // Chunk 3: Async server telemetry + footer + island loader script.
        let elapsed_us = start.elapsed().as_micros();
        let tail = render_home_tail_chunk(
            elapsed_us,
            &manifest.island_loader_url,
            manifest.bundle_budget.loader_gzip_bytes,
        );
        let _ = tx.send(Ok(Bytes::from(tail))).await;
    });

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-cache")
        .header("x-ssr-mode", "streaming")
        .body(Body::from_stream(ReceiverStream::new(rx)))
        .expect("valid streaming response")
}

async fn about_cached_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let css = &state.manifest.critical_css.about;
    state
        .cache
        .get_or_render("/about", Duration::from_secs(60), &headers, || {
            render_about_page(css)
        })
}

async fn favicon_handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    state
        .assets
        .serve("/favicon.ico", &headers)
        .unwrap_or_else(|| StatusCode::NOT_FOUND.into_response())
}

async fn asset_handler(
    State(state): State<AppState>,
    Path(path): Path<String>,
    headers: HeaderMap,
) -> Response {
    let url_path = format!("/assets/{path}");
    state
        .assets
        .serve(&url_path, &headers)
        .unwrap_or_else(|| StatusCode::NOT_FOUND.into_response())
}

async fn not_found_handler(State(state): State<AppState>, uri: Uri) -> Response {
    let html = render_not_found_page(&state.manifest.critical_css.not_found, uri.path());
    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(html))
        .expect("valid 404 response")
}
