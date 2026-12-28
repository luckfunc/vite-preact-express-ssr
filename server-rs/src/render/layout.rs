use maud::{DOCTYPE, Markup, PreEscaped, html};

const SPECULATION_RULES: &str = r#"{"prerender":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/health"}}]},"eagerness":"moderate"}],"prefetch":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/health"}}]},"eagerness":"moderate"}]}"#;

/// Metadata for rendering an HTML document `<head>`.
pub struct DocumentHead<'a> {
    pub title: &'a str,
    pub description: &'a str,
    pub critical_css: &'a str,
    /// When `Some`, emits a `fetchpriority="high"` `modulepreload` hint for the island loader.
    /// Static zero-JS pages pass `None` so zero JS is preloaded or executed.
    pub module_script_url: Option<&'a str>,
}

/// Renders `<!DOCTYPE html><html lang="en"><head>...</head><body>`.
///
/// In streaming SSR, this chunk is flushed synchronously before any async work starts so
/// the browser can immediately parse inlined critical CSS and initiate `modulepreload`.
pub fn render_head_chunk(head: &DocumentHead<'_>) -> String {
    let mut out = String::with_capacity(head.critical_css.len() + 1024);
    out.push_str(DOCTYPE.0);
    out.push_str("<html lang=\"en\"><head>");
    let head_inner = html! {
        meta charset="utf-8";
        meta name="viewport" content="width=device-width, initial-scale=1.0";
        meta name="description" content=(head.description);
        title { (head.title) }
        link rel="icon" href="/favicon.ico";
        @if let Some(script_url) = head.module_script_url {
            link rel="modulepreload" href=(script_url) fetchpriority="high";
        }
        style { (PreEscaped(head.critical_css)) }
        script type="speculationrules" { (PreEscaped(SPECULATION_RULES)) }
    };
    out.push_str(&head_inner.into_string());
    out.push_str("</head><body>");
    out
}

/// Renders a complete static (non-streaming) HTML document.
pub fn render_static_document(head: &DocumentHead<'_>, body: Markup) -> String {
    let mut out = render_head_chunk(head);
    out.push_str(&body.into_string());
    out.push_str("</body></html>");
    out
}

/// Renders the shared site header. Interactive pages may pass an optional right-side slot
/// (e.g., the `home-theme` island) while static 0-JS pages pass `None`.
pub fn render_header(active_path: &str, right_slot: Option<Markup>) -> Markup {
    html! {
        header class="header" {
            a class="logo" href="/" {
                svg
                    aria-hidden="true"
                    xmlns="http://www.w3.org/2000/svg"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    class="feather feather-home"
                {
                    path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" {}
                    polyline points="9 22 9 12 15 12 15 22" {}
                }
                span { "Rust Streaming SSR" }
            }
            div class="header-right" {
                nav class="navigation" aria-label="Main navigation" {
                    a href="/" aria-current=[if active_path == "/" { Some("page") } else { None }] { "Home" }
                    a href="/about" aria-current=[if active_path == "/about" { Some("page") } else { None }] { "About" }
                }
                @if let Some(slot) = right_slot {
                    (slot)
                }
            }
        }
    }
}

pub fn render_sidebar() -> Markup {
    html! {
        aside class="sidebar" aria-label="Quick navigation" {
            a class="sidebar-item" href="/" aria-label="Home" {
                svg
                    aria-hidden="true"
                    xmlns="http://www.w3.org/2000/svg"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                {
                    path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" {}
                    circle cx="12" cy="7" r="4" {}
                }
            }
            a class="sidebar-item" href="/about" aria-label="About" {
                svg
                    aria-hidden="true"
                    xmlns="http://www.w3.org/2000/svg"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                {
                    circle cx="12" cy="12" r="3" {}
                    path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" {}
                }
            }
        }
    }
}

pub fn render_footer() -> Markup {
    html! {
        footer class="footer" {
            a href="https://github.com/luckfunc" target="_blank" rel="noopener noreferrer" aria-label="GitHub" {
                svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                {
                    title { "GitHub" }
                    path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22" {}
                }
            }
            a href="/about" { "Zero-JS Static Page →" }
        }
    }
}
