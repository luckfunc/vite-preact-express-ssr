use axum::serve::ListenerExt;
use mimalloc::MiMalloc;
use ssr_server::assets::AssetStore;
use ssr_server::cache::RouteCache;
use ssr_server::config::ServerConfig;
use ssr_server::error::ServerError;
use ssr_server::manifest::BuildManifest;
use ssr_server::router::build_router;
use ssr_server::state::AppState;
use std::process::ExitCode;
use std::sync::Arc;
use tokio::net::TcpListener;

#[global_allocator]
static GLOBAL: MiMalloc = MiMalloc;

#[tokio::main]
async fn main() -> ExitCode {
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("ssr-server fatal error: {err}");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), ServerError> {
    let config = ServerConfig::from_env()?;
    let manifest = BuildManifest::load_from_file(&config.manifest_path())?;
    let assets = AssetStore::load_from_dir(&config.client_assets_dir())?;

    let state = AppState {
        manifest: Arc::new(manifest),
        assets: Arc::new(assets),
        cache: Arc::new(RouteCache::new()),
        route_cache_ttl: config.route_cache_ttl,
    };

    let app = build_router(state);
    let listener = TcpListener::bind(config.bind_addr)
        .await
        .map_err(|err| ServerError::io(format!("failed to bind {}", config.bind_addr), err))?;
    let bound_port = listener
        .local_addr()
        .map_err(|err| ServerError::io("failed to inspect bound local address", err))?
        .port();

    println!("Server listening on http://localhost:{bound_port}");

    // Disable Nagle's algorithm so multi-chunk streaming SSR flushes immediately without
    // hitting the Linux 40ms TCP Delayed ACK stall between chunks.
    let listener = listener.tap_io(|tcp_stream| {
        let _ = tcp_stream.set_nodelay(true);
    });

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .map_err(|err| ServerError::io("http server error", err))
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
