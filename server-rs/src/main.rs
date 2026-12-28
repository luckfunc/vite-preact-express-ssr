use mimalloc::MiMalloc;
use ssr_server::assets::AssetStore;
use ssr_server::cache::RouteCache;
use ssr_server::manifest::BuildManifest;
use ssr_server::routes::{AppState, build_router};
use std::env;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::net::TcpListener;

#[global_allocator]
static GLOBAL: MiMalloc = MiMalloc;

#[tokio::main]
async fn main() {
    let dist_dir = env::var("DIST_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("dist"));
    let manifest_path = dist_dir.join("manifest.json");
    let client_dir = dist_dir.join("client");

    let manifest = BuildManifest::load_from_file(&manifest_path)
        .expect("Run `pnpm build:client` before starting the Rust SSR server");
    let assets = AssetStore::load_from_dir(&client_dir)
        .expect("Failed to load pre-compressed client assets");

    let state = AppState {
        manifest: Arc::new(manifest),
        assets: Arc::new(assets),
        cache: Arc::new(RouteCache::new()),
    };

    let app = build_router(state);

    let host = env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
    let port: u16 = env::var("PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(3000);

    let addr: SocketAddr = format!("{host}:{port}")
        .parse()
        .expect("Invalid HOST:PORT bind address");

    let listener = TcpListener::bind(addr)
        .await
        .expect("Failed to bind TCP listener");
    let bound_port = listener
        .local_addr()
        .expect("Failed to read bound local address")
        .port();

    println!("Server listening on http://localhost:{bound_port}");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("Server error");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("failed to install SIGTERM handler");
        sigterm.recv().await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
