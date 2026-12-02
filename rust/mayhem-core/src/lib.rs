#![deny(clippy::all)]

pub mod engine;
pub mod models;

/// Crate version string.
pub fn core_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}
