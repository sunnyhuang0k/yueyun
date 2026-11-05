fn main() {
    if let Err(error) = yueyun_ng::cli::run() {
        eprintln!("Error: {error}");
        std::process::exit(1);
    }
}
