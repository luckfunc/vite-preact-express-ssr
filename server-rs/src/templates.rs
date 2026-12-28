use maud::{DOCTYPE, Markup, PreEscaped, html};

const SPECULATION_RULES: &str = r#"{"prerender":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/health"}}]},"eagerness":"moderate"}],"prefetch":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/health"}}]},"eagerness":"moderate"}]}"#;

/// Chunk 1 of streaming SSR: flushes `<!doctype html>` and `<head>` immediately
/// with inlined critical CSS, modulepreload hints (when interactive), and Speculation Rules.
pub fn render_head_chunk(
    title: &str,
    description: &str,
    critical_css: &str,
    module_script_url: Option<&str>,
) -> String {
    let mut out = String::with_capacity(critical_css.len() + 1024);
    out.push_str(DOCTYPE.0);
    out.push_str("<html lang=\"en\"><head>");
    let head_inner = html! {
        meta charset="utf-8";
        meta name="viewport" content="width=device-width, initial-scale=1.0";
        meta name="description" content=(description);
        title { (title) }
        link rel="icon" href="/favicon.ico";
        @if let Some(script_url) = module_script_url {
            link rel="modulepreload" href=(script_url) fetchpriority="high";
        }
        style { (PreEscaped(critical_css)) }
        script type="speculationrules" { (PreEscaped(SPECULATION_RULES)) }
    };
    out.push_str(&head_inner.into_string());
    out.push_str("</head><body>");
    out
}

fn render_header(active_path: &str, include_theme_island: bool) -> Markup {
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
                @if include_theme_island {
                    div data-island="home-theme" data-hydrate="idle" {
                        button type="button" class="theme-btn" aria-pressed="false" { "Theme: Light" }
                        script type="application/json" data-island-props {
                            (PreEscaped(r#"{"defaultTheme":"light"}"#))
                        }
                    }
                }
            }
        }
    }
}

fn render_sidebar() -> Markup {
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

fn render_footer() -> Markup {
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

/// Chunk 2 of Home streaming SSR: above-the-fold layout and interactive islands.
pub fn render_home_shell_chunk(initial_count: i64, js_budget_bytes: usize) -> String {
    let counter_props = format!(r#"{{"initialCount":{initial_count}}}"#);
    let metrics_props = format!(r#"{{"jsBudgetBytes":{js_budget_bytes}}}"#);

    let shell = html! {
        div class="home-page" {
            (render_header("/", true))
            div class="main-content" {
                (render_sidebar())
                main class="content" {
                    section class="hero" {
                        span class="badge" { "Native Rust · Streaming SSR · Selective Islands" }
                        h1 { "Ultra-Fast Streaming SSR & Islands" }
                        p {
                            "Compiled native Rust HTTP server with instant head flushing, inlined critical CSS, zero-JS static routes, and sub-2 KB resumable client islands."
                        }
                    }

                    section class="card" {
                        h2 { "Interactive Counter Island" }
                        p class="card-desc" {
                            "Hydrates lazily on first interaction (pointerover, focus, touch, or click) via fine-grained native signals."
                        }
                        div data-island="home-counter" data-hydrate="interaction" {
                            div class="counter-controls" {
                                button type="button" class="primary" data-action="inc" {
                                    "Count: " (initial_count)
                                }
                                button type="button" data-action="dec" disabled[initial_count <= 0] {
                                    "Decrement"
                                }
                                button type="button" data-action="reset" {
                                    "Reset"
                                }
                            }
                            p class="island-status" data-counter-status {
                                "SSR Ready · Waiting for first interaction"
                            }
                            script type="application/json" data-island-props {
                                (PreEscaped(counter_props))
                            }
                        }
                    }

                    section class="card metrics-section" data-island="home-metrics" data-hydrate="visible" {
                        h2 { "Live Web Vitals Inspector" }
                        p class="card-desc" {
                            "Hydrates only when scrolled into view via IntersectionObserver, rendered with CSS content-visibility: auto."
                        }
                        div class="metrics-grid" {
                            div class="metric-box" {
                                div class="metric-label" { "Navigation TTFB" }
                                div class="metric-value" data-metric="ttfb" { "—" }
                            }
                            div class="metric-box" {
                                div class="metric-label" { "First Contentful Paint" }
                                div class="metric-value" data-metric="fcp" { "—" }
                            }
                            div class="metric-box" {
                                div class="metric-label" { "Total JS Budget" }
                                div class="metric-value" data-metric="js" {
                                    (format!("{:.2} KB gz", js_budget_bytes as f64 / 1024.0))
                                }
                            }
                        }
                        p class="island-status" data-metrics-status {
                            "Awaiting visibility"
                        }
                        script type="application/json" data-island-props {
                            (PreEscaped(metrics_props))
                        }
                    }
                }
            }
        }
    };

    // Strip the trailing closing tags for `</main></div></div>` so we can stream the async chunk inside `<main>`
    let mut s = shell.into_string();
    let suffix = "</main></div></div>";
    if let Some(stripped) = s.strip_suffix(suffix) {
        s = stripped.to_string();
    }
    s
}

/// Chunk 3 of Home streaming SSR: streamed async server telemetry, footer, and island loader script.
pub fn render_home_tail_chunk(
    stream_latency_us: u128,
    loader_url: &str,
    loader_gzip_bytes: usize,
) -> String {
    let tail = html! {
        section class="card stream-section" data-streamed-chunk="true" {
            h2 { "Streamed Server Telemetry" }
            p class="card-desc" {
                "This section was streamed asynchronously after <head> and the primary shell were already flushed to the browser."
            }
            div class="metrics-grid" {
                div class="metric-box" {
                    div class="metric-label" { "SSR Runtime" }
                    div class="metric-value" { "Rust + Axum" }
                }
                div class="metric-box" {
                    div class="metric-label" { "Stream Chunk Time" }
                    div class="metric-value" { (format!("{stream_latency_us} µs")) }
                }
                div class="metric-box" {
                    div class="metric-label" { "Island Loader" }
                    div class="metric-value" { (format!("{loader_gzip_bytes} B gz")) }
                }
            }
        }
    };

    let footer = render_footer().into_string();
    let mut out = String::with_capacity(tail.0.len() + footer.len() + 160);
    out.push_str(&tail.into_string());
    out.push_str("</main></div>");
    out.push_str(&footer);
    out.push_str("</div>");
    out.push_str(r#"<script type="module" src=""#);
    out.push_str(loader_url);
    out.push_str(r#""></script></body></html>"#);
    out
}

/// Pure zero-JS static SSR page for `/about`.
pub fn render_about_page(critical_css: &str) -> String {
    let mut out = render_head_chunk(
        "About Us",
        "Zero-JS static server-side rendered page powered by Rust and Axum.",
        critical_css,
        None,
    );

    let body = html! {
        div class="about-page" {
            (render_header("/about", false))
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

    out.push_str(&body.into_string());
    out.push_str("</body></html>");
    out
}

/// Styled 404 SSR page.
pub fn render_not_found_page(critical_css: &str, path: &str) -> String {
    let mut out = render_head_chunk(
        "404 - Page Not Found",
        "Page not found.",
        critical_css,
        None,
    );

    let body = html! {
        div class="about-page" {
            (render_header("", false))
            main style="max-width:720px;margin:0 auto;padding:3rem 2rem;" {
                h1 style="font-size:2rem;margin-bottom:0.75rem;" { "404 — Page Not Found" }
                p style="color:var(--text-muted);margin-bottom:1.5rem;" {
                    "No route matched " code { (path) } "."
                }
                a href="/" style="color:var(--accent);font-weight:500;text-decoration:none;" {
                    "Return to Home →"
                }
            }
        }
    };

    out.push_str(&body.into_string());
    out.push_str("</body></html>");
    out
}
