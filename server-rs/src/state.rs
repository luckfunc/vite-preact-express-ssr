use crate::assets::AssetStore;
use crate::cache::RouteCache;
use crate::manifest::BuildManifest;
use std::sync::Arc;
use std::time::Duration;

/// Shared immutable/lock-free server state cloned cheaply across Axum handlers.
#[derive(Clone)]
pub struct AppState {
    pub manifest: Arc<BuildManifest>,
    pub assets: Arc<AssetStore>,
    pub cache: Arc<RouteCache>,
    pub route_cache_ttl: Duration,
}
