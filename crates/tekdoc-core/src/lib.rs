//! TekDoc core: everything on the Rust side that is not the window.
//! Kept free of Tauri so every piece can be tested headless and run by "TekDoc --diagnose".
pub mod bundle;
pub mod cli;
pub mod diagnose;
pub mod files;
pub mod pdf;
pub mod settings;
pub mod snapshots;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const APP_NAME: &str = "TekDoc";
pub const REPO: &str = "Napistu69/TekDoc";
