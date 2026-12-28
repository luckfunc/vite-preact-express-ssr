use crate::error::ServerError;
use crate::http::{Encoding, compute_etag, if_none_match_matches, negotiate_encoding};
use axum::body::Body;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::Response;
use bytes::Bytes;
use std::collections::HashMap;
use std::fs;
use std::path::Path;

/// Pre-loaded static asset with optional build-time compressed variants.
///
/// Payloads are stored as reference-counted [`Bytes`], so serving an asset clones
/// only a pointer + length (zero buffer copies on the hot request path).
#[derive(Debug, Clone)]
pub struct StaticAsset {
    pub content_type: &'static str,
    pub etag: String,
    pub immutable: bool,
    pub identity: Bytes,
    pub brotli: Option<Bytes>,
    pub gzip: Option<Bytes>,
}

/// Immutable in-memory store of static client assets loaded once at startup.
#[derive(Debug, Default)]
pub struct AssetStore {
    files: HashMap<String, StaticAsset>,
}

impl AssetStore {
    /// Recursively loads all assets from `root`, pairing each file with its
    /// build-time `.br` (Brotli q=11) and `.gz` (Gzip level=9) siblings if present.
    pub fn load_from_dir(root: &Path) -> Result<Self, ServerError> {
        if !root.exists() {
            return Err(ServerError::MissingAssetDir(root.to_path_buf()));
        }
        let mut store = Self::default();
        store.walk(root, root)?;
        Ok(store)
    }

    pub fn insert(&mut self, url_path: String, asset: StaticAsset) {
        self.files.insert(url_path, asset);
    }

    fn walk(&mut self, root: &Path, current: &Path) -> Result<(), ServerError> {
        let entries = fs::read_dir(current)
            .map_err(|err| ServerError::io(format!("failed to read {}", current.display()), err))?;

        for entry in entries {
            let entry = entry.map_err(|err| ServerError::io("failed to read dir entry", err))?;
            let path = entry.path();
            let file_name = entry.file_name();
            let name_str = file_name.to_string_lossy();

            if name_str == ".vite" {
                continue;
            }

            if path.is_dir() {
                self.walk(root, &path)?;
                continue;
            }

            if name_str.ends_with(".br") || name_str.ends_with(".gz") {
                continue;
            }

            let rel = path.strip_prefix(root).expect("walked path under root");
            let url_path = format!("/{}", rel.to_string_lossy().replace('\\', "/"));

            let raw = fs::read(&path).map_err(|err| {
                ServerError::io(format!("failed to read asset {}", path.display()), err)
            })?;
            let etag = compute_etag(&raw);

            let br_path = format!("{}.br", path.display());
            let gz_path = format!("{}.gz", path.display());

            let brotli = fs::read(&br_path).ok().map(Bytes::from);
            let gzip = fs::read(&gz_path).ok().map(Bytes::from);

            let immutable = url_path.starts_with("/assets/");
            let content_type = mime_for_path(&url_path);

            self.files.insert(
                url_path,
                StaticAsset {
                    content_type,
                    etag,
                    immutable,
                    identity: Bytes::from(raw),
                    brotli,
                    gzip,
                },
            );
        }

        Ok(())
    }

    /// Serves a pre-loaded asset zero-copy with `Accept-Encoding` negotiation
    /// (`br > gzip > identity`), `ETag` / `304 Not Modified`, and immutable cache headers.
    pub fn serve(&self, url_path: &str, headers: &HeaderMap) -> Option<Response> {
        let asset = self.files.get(url_path)?;

        let cache_control = if asset.immutable {
            "public, max-age=31536000, immutable"
        } else {
            "public, max-age=86400"
        };

        if if_none_match_matches(headers, &asset.etag) {
            return Some(
                Response::builder()
                    .status(StatusCode::NOT_MODIFIED)
                    .header(header::ETAG, &asset.etag)
                    .header(header::CACHE_CONTROL, cache_control)
                    .header(header::VARY, "Accept-Encoding")
                    .body(Body::empty())
                    .expect("valid 304 response"),
            );
        }

        let (body_bytes, encoding_header) = select_variant(asset, negotiate_encoding(headers));

        let mut builder = Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, asset.content_type)
            .header(header::CACHE_CONTROL, cache_control)
            .header(header::ETAG, &asset.etag)
            .header(header::VARY, "Accept-Encoding")
            .header(header::CONTENT_LENGTH, body_bytes.len().to_string());

        if let Some(enc) = encoding_header {
            builder = builder.header(header::CONTENT_ENCODING, HeaderValue::from_static(enc));
        }

        Some(
            builder
                .body(Body::from(body_bytes))
                .expect("valid asset response"),
        )
    }
}

fn select_variant(asset: &StaticAsset, preferred: Encoding) -> (Bytes, Option<&'static str>) {
    match preferred {
        Encoding::Brotli => {
            if let Some(br) = &asset.brotli {
                (br.clone(), Some("br"))
            } else if let Some(gz) = &asset.gzip {
                (gz.clone(), Some("gzip"))
            } else {
                (asset.identity.clone(), None)
            }
        }
        Encoding::Gzip => {
            if let Some(gz) = &asset.gzip {
                (gz.clone(), Some("gzip"))
            } else {
                (asset.identity.clone(), None)
            }
        }
        Encoding::Identity => (asset.identity.clone(), None),
    }
}

fn mime_for_path(path: &str) -> &'static str {
    if path.ends_with(".js") || path.ends_with(".mjs") {
        "text/javascript; charset=utf-8"
    } else if path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if path.ends_with(".ico") {
        "image/x-icon"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if path.ends_with(".wasm") {
        "application/wasm"
    } else if path.ends_with(".png") {
        "image/png"
    } else if path.ends_with(".webp") {
        "image/webp"
    } else {
        "application/octet-stream"
    }
}
