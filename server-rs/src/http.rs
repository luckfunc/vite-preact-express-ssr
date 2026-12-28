use axum::http::{HeaderMap, header};
use std::hash::{DefaultHasher, Hash, Hasher};

/// Negotiated HTTP content encoding ordered by compression efficiency (`br > gzip > identity`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Encoding {
    Brotli,
    Gzip,
    Identity,
}

/// Parses `Accept-Encoding` (respecting `q=0` exclusions) and selects the best
/// supported encoding. Prefers Brotli over Gzip for smaller transfer sizes.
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

/// Computes a fast, deterministic strong `ETag` from raw response bytes and length.
pub fn compute_etag(bytes: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    format!("\"{:016x}-{}\"", hasher.finish(), bytes.len())
}

/// Returns `true` when the request's `If-None-Match` header matches `etag`.
pub fn if_none_match_matches(headers: &HeaderMap, etag: &str) -> bool {
    headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|candidate| candidate.split(',').any(|part| part.trim() == etag))
}
