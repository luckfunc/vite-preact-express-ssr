use crate::error::ServerError;
use std::env;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;

/// Runtime configuration parsed from environment variables with sensible defaults.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerConfig {
    pub bind_addr: SocketAddr,
    pub dist_dir: PathBuf,
    pub route_cache_ttl: Duration,
}

impl ServerConfig {
    /// Parses configuration from process environment variables:
    /// - `HOST` (default: `0.0.0.0`)
    /// - `PORT` (default: `3000`, `0` binds an ephemeral port)
    /// - `DIST_DIR` (default: `dist`)
    /// - `ROUTE_CACHE_TTL_SECS` (default: `60`)
    pub fn from_env() -> Result<Self, ServerError> {
        let host = env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let port = env::var("PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(3000);
        let dist_dir = env::var("DIST_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("dist"));
        let ttl_secs = env::var("ROUTE_CACHE_TTL_SECS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(60);

        Self::new(&host, port, dist_dir, Duration::from_secs(ttl_secs))
    }

    pub fn new(
        host: &str,
        port: u16,
        dist_dir: PathBuf,
        route_cache_ttl: Duration,
    ) -> Result<Self, ServerError> {
        let raw = format!("{host}:{port}");
        let bind_addr = raw
            .parse::<SocketAddr>()
            .map_err(|source| ServerError::InvalidBindAddr { raw, source })?;

        Ok(Self {
            bind_addr,
            dist_dir,
            route_cache_ttl,
        })
    }

    pub fn manifest_path(&self) -> PathBuf {
        self.dist_dir.join("manifest.json")
    }

    pub fn client_assets_dir(&self) -> PathBuf {
        self.dist_dir.join("client")
    }
}
