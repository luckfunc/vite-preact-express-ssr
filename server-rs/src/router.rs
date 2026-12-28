use crate::middleware::security_headers;
use crate::pages;
use crate::state::AppState;
use axum::Router;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware;
use axum::response::{IntoResponse, Response};
use axum::routing::get;

/// Builds the complete Axum router by composing core infrastructure endpoints
/// (`/health`, `/favicon.ico`, `/assets/*`) with declarative page routes from [`pages::routes`].
pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health_handler))
        .route("/favicon.ico", get(favicon_handler))
        .route("/assets/{*path}", get(asset_handler))
        .merge(pages::routes())
        .fallback(pages::not_found::handler)
        .layer(middleware::from_fn(security_headers))
        .with_state(state)
}

async fn health_handler() -> impl IntoResponse {
    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        "ok",
    )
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
