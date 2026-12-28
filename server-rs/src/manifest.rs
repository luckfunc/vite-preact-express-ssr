use serde::Deserialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CriticalCss {
    pub home: String,
    pub about: String,
    pub not_found: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BundleBudget {
    pub total_js_raw_bytes: usize,
    pub total_js_gzip_bytes: usize,
    pub total_js_brotli_bytes: usize,
    pub loader_gzip_bytes: usize,
    pub loader_brotli_bytes: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildManifest {
    pub island_loader_url: String,
    pub critical_css: CriticalCss,
    pub bundle_budget: BundleBudget,
}

impl BuildManifest {
    pub fn load_from_file(path: &Path) -> Result<Self, String> {
        let raw = fs::read_to_string(path)
            .map_err(|err| format!("Failed to read manifest at {}: {err}", path.display()))?;
        serde_json::from_str(&raw)
            .map_err(|err| format!("Failed to parse manifest at {}: {err}", path.display()))
    }
}
