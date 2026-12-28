//! Declarative page handlers and route registry.
//!
//! To add a new page, create a module here (e.g., `pricing.rs`) and register its route in
//! [`routes`]. Core server plumbing (`router`, `assets`, `cache`, `manifest`) needs zero edits.

pub mod about;
pub mod home;
pub mod not_found;

use crate::state::AppState;
use axum::Router;
use axum::routing::get;

/// Registers all application page routes on the Axum router.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/", get(home::handler))
        .route("/about", get(about::handler))
}
