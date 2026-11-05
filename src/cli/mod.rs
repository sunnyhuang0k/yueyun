mod def;
pub mod log;

use std::sync::Arc;

use clap::Parser;

use crate::{cycles::Store, server};

pub fn run() -> Result<(), String> {
    let cli = def::Args::parse();
    if cli.color && cli.no_color {
        return Err("Cannot use both --color and --no-color".to_string());
    }
    if cli.color {
        colored::control::set_override(true);
    }
    if cli.no_color {
        colored::control::set_override(false);
    }
    let _log = log::setup(&cli.logging)?;
    let store = Store::open(&cli.data_dir)?;
    ::log::info!(
        "loaded {} cycles from {}",
        store.records().cycles.len(),
        cli.data_dir.display()
    );
    let runtime =
        tokio::runtime::Runtime::new().map_err(|error| format!("tokio runtime: {error}"))?;
    runtime.block_on(server::serve(cli.addr, Arc::new(store)))
}
