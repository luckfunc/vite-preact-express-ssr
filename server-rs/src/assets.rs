use axum::body::Body;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::Response;
use bytes::Bytes;
use std::collections::HashMap;
use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Encoding {
    Brotli,
    Gzip,
    Identity,
}

pub fn negotiate_encoding(headers: &HeaderMap) -> Encoding {
    let Some(raw) = headers.get(header::ACCEPT_ENCODING) else {
        return Encoding::Identity;
    };
    let Ok(value) = raw.to_str() else {
        return Encoding::Identity;
    };

    let mut allow_br = false;
    let mut allow_gzip = false;

    for part in value.split(',') {
        let mut segments = part.trim().split(';');
        let Some(name) = segments.next().map(str::trim) else {
            continue;
        };
        let mut q = 1.0_f32;
        for param in segments {
            let trimmed = param.trim();
            if let Some(q_val) = trimmed.strip_prefix("q=") {
                q = q_val.trim().parse::<f32>().unwrap_or(0.0);
            }
        }
        if q <= 0.0 {
            continue;
        }
        if name.eq_ignore_ascii_case("br") {
            allow_br = true;
        } else if name.eq_ignore_ascii_case("gzip") {
            allow_gzip = true;
        }
    }

    if allow_br {
        Encoding::Brotli
    } else if allow_gzip {
        Encoding::Gzip
    } else {
        Encoding::Identity
    }
}

pub fn compute_etag(bytes: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    format!("\"{:016x}-{}\"", hasher.finish(), bytes.len())
}

#[derive(Debug, Clone)]
pub struct StaticAsset {
    pub content_type: &'static str,
    pub etag: String,
    pub immutable: bool,
    pub identity: Bytes,
    pub brotli: Option<Bytes>,
    pub gzip: Option<Bytes>,
}

#[derive(Debug, Default)]
pub struct AssetStore {
    files: HashMap<String, StaticAsset>,
}

impl AssetStore {
    pub fn load_from_dir(root: &Path) -> Result<Self, String> {
        let mut store = Self::default();
        if !root.exists() {
            return Err(format!(
                "Client asset directory not found: {}",
                root.display()
            ));
        }
        store.walk(root, root)?;
        Ok(store)
    }

    pub fn insert(&mut self, url_path: String, asset: StaticAsset) {
        self.files.insert(url_path, asset);
    }

    fn walk(&mut self, root: &Path, current: &Path) -> Result<(), String> {
        let entries = fs::read_dir(current)
            .map_err(|err| format!("Failed to read dir {}: {err}", current.display()))?;

        for entry in entries {
            let entry = entry.map_err(|err| format!("Dir entry error: {err}"))?;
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

            let rel = path
                .strip_prefix(root)
                .map_err(|err| format!("Path strip error: {err}"))?;
            let url_path = format!("/{}", rel.to_string_lossy().replace('\\', "/"));

            let raw = fs::read(&path)
                .map_err(|err| format!("Failed to read asset {}: {err}", path.display()))?;
            let etag = compute_etag(&raw);

            let br_path = Path::new(&format!("{}.br", path.display())).to_path_buf();
            let gz_path = Path::new(&format!("{}.gz", path.display())).to_path_buf();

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

    pub fn serve(&self, url_path: &str, headers: &HeaderMap) -> Option<Response> {
        let asset = self.files.get(url_path)?;

        let cache_control = if asset.immutable {
            "public, max-age=31536000, immutable"
        } else {
            "public, max-age=86400"
        };

        if let Some(if_none_match) = headers.get(header::IF_NONE_MATCH)
            && if_none_match.to_str().ok() == Some(asset.etag.as_str())
        {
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

        let preferred = negotiate_encoding(headers);
        let (body_bytes, encoding_header) = match preferred {
            Encoding::Brotli if asset.brotli.is_some() => {
                (asset.brotli.as_ref().unwrap().clone(), Some("br"))
            }
            Encoding::Gzip if asset.gzip.is_some() => {
                (asset.gzip.as_ref().unwrap().clone(), Some("gzip"))
            }
            Encoding::Brotli if asset.gzip.is_some() => {
                (asset.gzip.as_ref().unwrap().clone(), Some("gzip"))
            }
            _ => (asset.identity.clone(), None),
        };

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
