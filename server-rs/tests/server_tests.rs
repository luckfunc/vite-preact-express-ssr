use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use bytes::Bytes;
use http_body_util::BodyExt;
use serde::Serialize;
use ssr_server::assets::{AssetStore, StaticAsset};
use ssr_server::cache::RouteCache;
use ssr_server::config::ServerConfig;
use ssr_server::http::{Encoding, compute_etag, negotiate_encoding};
use ssr_server::manifest::{BuildManifest, BundleBudget, MANIFEST_SCHEMA_VERSION};
use ssr_server::render::island::island_props_script;
use ssr_server::router::build_router;
use ssr_server::state::AppState;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tower::ServiceExt;

fn test_state() -> AppState {
    let mut critical_css = HashMap::new();
    critical_css.insert(
        "home".to_string(),
        "*{box-sizing:border-box}.home-page{display:flex}.footer{display:flex}".to_string(),
    );
    critical_css.insert(
        "about".to_string(),
        "*{box-sizing:border-box}.about-page{display:flex}".to_string(),
    );
    critical_css.insert("base".to_string(), "*{box-sizing:border-box}".to_string());

    let manifest = BuildManifest {
        schema_version: MANIFEST_SCHEMA_VERSION,
        island_loader_url: "/assets/island-loader-test.js".to_string(),
        critical_css,
        bundle_budget: BundleBudget {
            total_js_raw_bytes: 5000,
            total_js_gzip_bytes: 2500,
            total_js_brotli_bytes: 2100,
            loader_gzip_bytes: 1500,
            loader_brotli_bytes: 1300,
        },
    };

    let mut assets = AssetStore::default();
    let js_raw = b"console.log('island-loader');".to_vec();
    let js_etag = compute_etag(&js_raw);
    assets.insert(
        "/assets/island-loader-test.js".to_string(),
        StaticAsset {
            content_type: "text/javascript; charset=utf-8",
            etag: js_etag,
            immutable: true,
            identity: Bytes::from(js_raw),
            brotli: Some(Bytes::from_static(b"fake-br-payload")),
            gzip: Some(Bytes::from_static(b"fake-gz-payload")),
        },
    );
    let ico_raw = b"\x00\x00\x01\x00".to_vec();
    assets.insert(
        "/favicon.ico".to_string(),
        StaticAsset {
            content_type: "image/x-icon",
            etag: compute_etag(&ico_raw),
            immutable: false,
            identity: Bytes::from(ico_raw),
            brotli: None,
            gzip: None,
        },
    );

    AppState {
        manifest: Arc::new(manifest),
        assets: Arc::new(assets),
        cache: Arc::new(RouteCache::new()),
        route_cache_ttl: Duration::from_secs(60),
    }
}

#[test]
fn encoding_negotiation_prefers_brotli_over_gzip() {
    let mut headers = axum::http::HeaderMap::new();
    headers.insert(
        header::ACCEPT_ENCODING,
        "gzip, deflate, br".parse().unwrap(),
    );
    assert_eq!(negotiate_encoding(&headers), Encoding::Brotli);

    headers.insert(
        header::ACCEPT_ENCODING,
        "br;q=0, gzip;q=1.0".parse().unwrap(),
    );
    assert_eq!(negotiate_encoding(&headers), Encoding::Gzip);

    headers.insert(header::ACCEPT_ENCODING, "identity".parse().unwrap());
    assert_eq!(negotiate_encoding(&headers), Encoding::Identity);
}

#[test]
fn manifest_critical_css_falls_back_to_base() {
    let state = test_state();
    assert_eq!(
        state.manifest.critical_css("home"),
        "*{box-sizing:border-box}.home-page{display:flex}.footer{display:flex}"
    );
    assert_eq!(
        state.manifest.critical_css("unknown-page"),
        "*{box-sizing:border-box}"
    );
}

#[test]
fn server_config_validates_bind_addr() {
    let valid = ServerConfig::new(
        "127.0.0.1",
        8080,
        PathBuf::from("dist"),
        Duration::from_secs(30),
    );
    assert!(valid.is_ok());
    let invalid = ServerConfig::new(
        "not-an-ip",
        8080,
        PathBuf::from("dist"),
        Duration::from_secs(30),
    );
    assert!(invalid.is_err());
}

#[test]
fn island_props_script_escapes_closing_script_tags() {
    #[derive(Serialize)]
    struct Dangerous {
        text: &'static str,
    }
    let markup = island_props_script(&Dangerous {
        text: "</script><script>alert(1)</script>",
    })
    .into_string();
    assert!(!markup.contains("</script><script>"));
    assert!(markup.contains(r"<\/script>"));
}

#[tokio::test]
async fn health_and_404_routes() {
    let app = build_router(test_state());

    let health = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(health.status(), StatusCode::OK);
    let body = health.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(&body[..], b"ok");

    let missing = app
        .oneshot(
            Request::builder()
                .uri("/does-not-exist")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        missing
            .headers()
            .get(header::X_CONTENT_TYPE_OPTIONS)
            .unwrap(),
        "nosniff"
    );
    let html = String::from_utf8(
        missing
            .into_body()
            .collect()
            .await
            .unwrap()
            .to_bytes()
            .to_vec(),
    )
    .unwrap();
    assert!(html.contains("404"));
    assert!(html.contains("/does-not-exist"));
}

#[tokio::test]
async fn home_streams_critical_css_and_islands() {
    let app = build_router(test_state());
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/?count=7")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(resp.headers().get("x-ssr-mode").unwrap(), "streaming");

    let html = String::from_utf8(
        resp.into_body()
            .collect()
            .await
            .unwrap()
            .to_bytes()
            .to_vec(),
    )
    .unwrap();
    assert!(html.starts_with("<!DOCTYPE html>"));
    assert!(html.contains("<title>Home Page</title>"));
    assert!(html.contains(".home-page{display:flex}"));
    assert!(!html.contains(".about-page"));
    assert!(html.contains(r#"data-island="home-counter" data-hydrate="interaction""#));
    assert!(html.contains(r#"data-island="home-metrics" data-hydrate="visible""#));
    assert!(html.contains(r#"data-island="home-theme" data-hydrate="idle""#));
    assert!(html.contains(r#"{"initialCount":7}"#));
    assert!(html.contains("Count: 7"));
    assert!(html.contains(r#"data-streamed-chunk="true""#));
    assert!(html.contains(r#"<script type="speculationrules">"#));
    assert!(
        html.contains(r#"<script type="module" src="/assets/island-loader-test.js"></script>"#)
    );
}

#[tokio::test]
async fn about_ships_zero_js_and_uses_route_cache() {
    let app = build_router(test_state());

    // First request -> cache MISS
    let first = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/about")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(first.status(), StatusCode::OK);
    assert_eq!(first.headers().get("x-cache").unwrap(), "MISS");
    let etag = first.headers().get(header::ETAG).unwrap().clone();
    let html = String::from_utf8(
        first
            .into_body()
            .collect()
            .await
            .unwrap()
            .to_bytes()
            .to_vec(),
    )
    .unwrap();

    assert!(html.contains("<title>About Us</title>"));
    assert!(html.contains(".about-page{display:flex}"));
    assert!(!html.contains(".home-page"));
    assert!(!html.contains("data-island="));
    assert!(!html.contains(r#"<script type="module""#));
    assert!(!html.contains("island-loader"));

    // Second request -> cache HIT
    let second = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/about")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(second.status(), StatusCode::OK);
    assert_eq!(second.headers().get("x-cache").unwrap(), "HIT");

    // Conditional request -> 304 Not Modified
    let third = app
        .oneshot(
            Request::builder()
                .uri("/about")
                .header(header::IF_NONE_MATCH, etag)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(third.status(), StatusCode::NOT_MODIFIED);
}

#[tokio::test]
async fn static_assets_serve_precompressed_br_gzip_and_immutable_headers() {
    let app = build_router(test_state());

    let br_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/assets/island-loader-test.js")
                .header(header::ACCEPT_ENCODING, "gzip, br")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(br_resp.status(), StatusCode::OK);
    assert_eq!(
        br_resp.headers().get(header::CONTENT_ENCODING).unwrap(),
        "br"
    );
    assert_eq!(
        br_resp.headers().get(header::CACHE_CONTROL).unwrap(),
        "public, max-age=31536000, immutable"
    );
    let etag = br_resp.headers().get(header::ETAG).unwrap().clone();
    assert_eq!(
        &br_resp.into_body().collect().await.unwrap().to_bytes()[..],
        b"fake-br-payload"
    );

    let gz_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/assets/island-loader-test.js")
                .header(header::ACCEPT_ENCODING, "gzip")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(gz_resp.status(), StatusCode::OK);
    assert_eq!(
        gz_resp.headers().get(header::CONTENT_ENCODING).unwrap(),
        "gzip"
    );
    assert_eq!(
        &gz_resp.into_body().collect().await.unwrap().to_bytes()[..],
        b"fake-gz-payload"
    );

    let not_modified = app
        .oneshot(
            Request::builder()
                .uri("/assets/island-loader-test.js")
                .header(header::IF_NONE_MATCH, etag)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(not_modified.status(), StatusCode::NOT_MODIFIED);
}
