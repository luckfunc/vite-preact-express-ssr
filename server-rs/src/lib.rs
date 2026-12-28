//! Ultra-high-performance Rust streaming SSR + zero-JS selective islands server.
//!
//! ## Module Architecture
//! - [`config`] / [`error`] / [`state`]: Typed startup configuration, error handling, and shared state.
//! - [`manifest`]: Decoupled build contract between Vite (`dist/manifest.json`) and Rust SSR.
//! - [`http`] / [`assets`] / [`cache`] / [`middleware`]: Content negotiation, zero-copy asset serving,
//!   lock-free route caching, and security headers.
//! - [`render`]: Reusable compile-time HTML layout, selective island helpers, and streaming SSR engine.
//! - [`pages`] / [`router`]: Declarative page handlers and Axum router composition.

pub mod assets;
pub mod cache;
pub mod config;
pub mod error;
pub mod http;
pub mod manifest;
pub mod middleware;
pub mod pages;
pub mod render;
pub mod router;
pub mod state;
