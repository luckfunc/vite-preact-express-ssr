use crate::render::layout::{DocumentHead, render_header, render_static_document};
use crate::state::AppState;
use axum::body::Body;
use axum::extract::State;
use axum::http::{StatusCode, Uri, header};
use axum::response::Response;
use maud::html;

/// Fallback handler rendering a styled 0-JS `404 Not Found` HTML document.
pub async fn handler(State(state): State<AppState>, uri: Uri) -> Response {
    let head = DocumentHead {
        title: "404 - Page Not Found",
        description: "Page not found.",
        critical_css: state.manifest.critical_css("base"),
        module_script_url: None,
    };

    let body = html! {
        div class="about-page" {
            (render_header("", None))
            main style="max-width:720px;margin:0 auto;padding:3rem 2rem;" {
                h1 style="font-size:2rem;margin-bottom:0.75rem;" { "404 — Page Not Found" }
                p style="color:var(--text-muted);margin-bottom:1.5rem;" {
                    "No route matched " code { (uri.path()) } "."
                }
                a href="/" style="color:var(--accent);font-weight:500;text-decoration:none;" {
                    "Return to Home →"
                }
            }
        }
    };

    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(render_static_document(&head, body)))
        .expect("valid 404 response")
}
