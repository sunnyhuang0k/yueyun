use std::net::SocketAddr;
use std::path::PathBuf;

use clap::Parser;

pub const DEFAULT_ADDR: &str = "127.0.0.1:7601";

#[derive(Parser)]
#[command(author, version, about, long_about = None)]
pub struct Args {
    /// Force color mode (defaults to checking the tty).
    #[arg(long)]
    pub color: bool,

    /// Force no-color mode (defaults to checking the tty).
    #[arg(long)]
    pub no_color: bool,

    /// -v / -l [OUTPUT/]TARGET:LEVEL / --log-out OUTPUT=DEST / --log-time
    #[command(flatten)]
    pub logging: kal_log::LogArgs,

    /// Address to listen on (port 0 picks a free port).
    #[arg(long, default_value = DEFAULT_ADDR)]
    pub addr: SocketAddr,

    /// Directory containing records.yaml.
    #[arg(long, required = true)]
    pub data_dir: PathBuf,
}
