use maud::{Markup, PreEscaped, html};
use serde::Serialize;

/// Controls when the client island loader fetches and mounts an island module.
///
/// Mirrors `HydrateDirective` in `src/runtime/types.ts`:
/// - [`Self::Load`]: hydrate immediately on DOM ready
/// - [`Self::Idle`]: hydrate when the browser main thread is idle (`requestIdleCallback`)
/// - [`Self::Visible`]: hydrate when scrolled near the viewport (`IntersectionObserver`)
/// - [`Self::Interaction`]: hydrate on first user interaction (`pointerover`, `focusin`, `touchstart`, `click`)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HydrateStrategy {
    Load,
    Idle,
    Visible,
    Interaction,
}

impl HydrateStrategy {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Load => "load",
            Self::Idle => "idle",
            Self::Visible => "visible",
            Self::Interaction => "interaction",
        }
    }
}

/// Serializes typed island props into a `<script type="application/json" data-island-props>` tag.
///
/// Escapes `</` sequences as `<\/` so arbitrary string payloads can never prematurely close
/// the surrounding `<script>` element (preventing script-breakout XSS).
pub fn island_props_script<P: Serialize>(props: &P) -> Markup {
    let json = serde_json::to_string(props).expect("island props must be JSON-serializable");
    let safe_json = json.replace("</", r"<\/");
    html! {
        script type="application/json" data-island-props {
            (PreEscaped(safe_json))
        }
    }
}

/// Renders a `<div>` island container with SSR fallback markup and serialized JSON props.
///
/// `name` must match a file in `src/islands/<name>.ts` (auto-discovered by Vite).
pub fn island_div<P: Serialize>(
    name: &str,
    strategy: HydrateStrategy,
    props: &P,
    children: Markup,
) -> Markup {
    html! {
        div data-island=(name) data-hydrate=(strategy.as_str()) {
            (children)
            (island_props_script(props))
        }
    }
}

/// Renders a `<section>` island container with a CSS class, SSR fallback markup, and JSON props.
pub fn island_section<P: Serialize>(
    name: &str,
    strategy: HydrateStrategy,
    class: &str,
    props: &P,
    children: Markup,
) -> Markup {
    html! {
        section class=(class) data-island=(name) data-hydrate=(strategy.as_str()) {
            (children)
            (island_props_script(props))
        }
    }
}
