use crate::http::{Encoding, compute_etag, if_none_match_matches, negotiate_encoding};
use axum::body::Body;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::Response;
use brotli::enc::BrotliEncoderParams;
use bytes::Bytes;
use dashmap::DashMap;
use flate2::Compression;
use flate2::write::GzEncoder;
use std::io::Write;
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Debug)]
struct CachedEntry {
    identity: Bytes,
    brotli: Bytes,
    gzip: Bytes,
    etag: String,
    created_at: Instant,
}

/// Lock-free concurrent HTML response cache for static and semi-static SSR routes.
///
/// Each cached route pre-compresses `brotli` and `gzip` variants once on cache miss
/// and serves subsequent hits zero-copy via `Bytes` with `ETag`/`304` and
/// `Cache-Control: public, max-age=60, stale-while-revalidate=300`.
#[derive(Debug, Default)]
pub struct RouteCache {
    entries: DashMap<String, Arc<CachedEntry>>,
}

impl RouteCache {
    pub fn new() -> Self {
        Self {
            entries: DashMap::new(),
        }
    }

    pub fn get_or_render<F>(
        &self,
        key: &str,
        ttl: Duration,
        headers: &HeaderMap,
        render: F,
    ) -> Response
    where
        F: FnOnce() -> String,
    {
        if let Some(entry) = self.entries.get(key)
            && entry.created_at.elapsed() < ttl
        {
            return build_cached_response(&entry, headers, "HIT");
        }

        let html = render();
        let raw = html.into_bytes();
        let etag = compute_etag(&raw);
        let brotli = compress_brotli(&raw);
        let gzip = compress_gzip(&raw);

        let entry = Arc::new(CachedEntry {
            identity: Bytes::from(raw),
            brotli: Bytes::from(brotli),
            gzip: Bytes::from(gzip),
            etag,
            created_at: Instant::now(),
        });

        self.entries.insert(key.to_string(), Arc::clone(&entry));
        build_cached_response(&entry, headers, "MISS")
    }
}

fn build_cached_response(
    entry: &CachedEntry,
    headers: &HeaderMap,
    cache_status: &'static str,
) -> Response {
    const CACHE_CONTROL: &str = "public, max-age=60, stale-while-revalidate=300";

    if if_none_match_matches(headers, &entry.etag) {
        return Response::builder()
            .status(StatusCode::NOT_MODIFIED)
            .header(header::ETAG, &entry.etag)
            .header(header::CACHE_CONTROL, CACHE_CONTROL)
            .header(header::VARY, "Accept-Encoding")
            .header("x-cache", cache_status)
            .body(Body::empty())
            .expect("valid 304 cached response");
    }

    let (body, enc) = match negotiate_encoding(headers) {
        Encoding::Brotli => (entry.brotli.clone(), Some("br")),
        Encoding::Gzip => (entry.gzip.clone(), Some("gzip")),
        Encoding::Identity => (entry.identity.clone(), None),
    };

    let mut builder = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        .header(header::CACHE_CONTROL, CACHE_CONTROL)
        .header(header::ETAG, &entry.etag)
        .header(header::VARY, "Accept-Encoding")
        .header("x-cache", cache_status)
        .header(header::CONTENT_LENGTH, body.len().to_string());

    if let Some(encoding) = enc {
        builder = builder.header(header::CONTENT_ENCODING, HeaderValue::from_static(encoding));
    }

    builder
        .body(Body::from(body))
        .expect("valid cached html response")
}

fn compress_brotli(input: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(input.len() / 2);
    let params = BrotliEncoderParams {
        // Quality 6 balances high compression ratio with sub-ms runtime compression on cache miss.
        quality: 6,
        ..Default::default()
    };
    let mut reader = input;
    let _ = brotli::BrotliCompress(&mut reader, &mut out, &params);
    out
}

fn compress_gzip(input: &[u8]) -> Vec<u8> {
    let mut encoder = GzEncoder::new(Vec::with_capacity(input.len() / 2), Compression::default());
    let _ = encoder.write_all(input);
    encoder.finish().unwrap_or_default()
}
