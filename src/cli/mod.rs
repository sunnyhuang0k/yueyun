mod def;
pub mod log;

use std::sync::Arc;

use clap::Parser;

use crate::app::App;
use crate::sync::Network;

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
    let app = Arc::new(App::open(&cli.data_dir)?);
    let runtime =
        tokio::runtime::Runtime::new().map_err(|error| format!("tokio runtime: {error}"))?;
    runtime.block_on(async {
        let listener = tokio::net::TcpListener::bind(cli.addr)
            .await
            .map_err(|error| format!("cannot listen on {}: {error}", cli.addr))?;
        app.serve(listener, Network::Public).await
    })
}
