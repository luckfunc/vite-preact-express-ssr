use crate::error::ServerError;
use serde::Deserialize;
use std::collections::HashMap;
use std::fs;
use std::path::Path;

/// Expected schema version shared with `src/shared/manifest.ts` and `scripts/build.ts`.
pub const MANIFEST_SCHEMA_VERSION: u32 = 1;

/// Pre-computed client JS payload metrics written by `scripts/build.ts`.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BundleBudget {
    pub total_js_raw_bytes: usize,
    pub total_js_gzip_bytes: usize,
    pub total_js_brotli_bytes: usize,
    pub loader_gzip_bytes: usize,
    pub loader_brotli_bytes: usize,
}

/// Decoupled build contract emitted by `scripts/build.ts` (`dist/manifest.json`)
/// and consumed by the Rust SSR server.
///
/// `critical_css` is keyed by page identifier (e.g., `"home"`, `"about"`, `"base"`),
/// so adding a new page stylesheet in `src/styles/pages/<name>.less` requires zero
/// changes to this struct or any core server plumbing.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildManifest {
    pub schema_version: u32,
    pub island_loader_url: String,
    pub critical_css: HashMap<String, String>,
    pub bundle_budget: BundleBudget,
}

impl BuildManifest {
    pub fn load_from_file(path: &Path) -> Result<Self, ServerError> {
        let raw = fs::read_to_string(path).map_err(|err| {
            ServerError::io(
                format!("failed to read manifest at {}", path.display()),
                err,
            )
        })?;
        let manifest: Self =
            serde_json::from_str(&raw).map_err(|source| ServerError::ManifestParse {
                path: path.to_path_buf(),
                source,
            })?;

        if manifest.schema_version != MANIFEST_SCHEMA_VERSION {
            return Err(ServerError::UnsupportedManifestVersion {
                found: manifest.schema_version,
                expected: MANIFEST_SCHEMA_VERSION,
            });
        }

        Ok(manifest)
    }

    /// Returns the minified critical CSS for `page`, falling back to `"base"` (or `""`).
    pub fn critical_css(&self, page: &str) -> &str {
        self.critical_css
            .get(page)
            .or_else(|| self.critical_css.get("base"))
            .map(String::as_str)
            .unwrap_or("")
    }
}
