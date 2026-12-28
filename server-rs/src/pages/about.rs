use crate::render::layout::{DocumentHead, render_header, render_static_document};
use crate::state::AppState;
use axum::extract::State;
use axum::http::HeaderMap;
use axum::response::Response;
use maud::html;

/// `GET /about` — Cached zero-JS static SSR page served from the lock-free `RouteCache`.
pub async fn handler(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let css = state.manifest.critical_css("about");
    state
        .cache
        .get_or_render("/about", state.route_cache_ttl, &headers, || {
            render_page(css)
        })
}

fn render_page(critical_css: &str) -> String {
    let head = DocumentHead {
        title: "About Us",
        description: "Zero-JS static server-side rendered page powered by Rust and Axum.",
        critical_css,
        module_script_url: None,
    };

    let body = html! {
        div class="about-page" {
            (render_header("/about", None))
            main class="about-content" {
                span class="zero-js-badge" { "0 Bytes of JavaScript" }
                h1 { "About Us" }
                p {
                    "This page is rendered statically by a compiled native Rust (Axum + Tokio + Mimalloc) server using compile-time Maud templates and served from a lock-free in-memory cache with pre-compressed Brotli and Gzip variants."
                }
                p {
                    "It ships zero executable JavaScript to the browser—only semantic HTML, inlined critical CSS, CSS View Transitions, and browser-native Speculation Rules for instant navigation."
                }
                ul class="feature-list" {
                    li { strong { "Sub-ms Server TTFB:" } " Compiled Rust templates with zero runtime VDOM allocation." }
                    li { strong { "Zero Render-Blocking CSS:" } " Page-isolated critical CSS is minified and inlined into <head>." }
                    li { strong { "Instant MPA Transitions:" } " Native Speculation Rules prerendering + CSS View Transitions API." }
                    li { strong { "Lock-Free Caching:" } " Pre-compressed Brotli/Gzip HTML responses with ETag & 304 support." }
                }
                a href="/" class="home-link" { "Go back to Home" }
            }
        }
    };

    render_static_document(&head, body)
}
