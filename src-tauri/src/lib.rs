//! Yueyun as an app: the app of the parent crate (records, sync with the
//! paired devices, web server) runs inside on a free loopback port, with
//! its files in the app's private data directory, and the app's single
//! window shows it.  Same server, same frontend as the browser version:
//! no second code base.

use std::net::{Ipv4Addr, SocketAddr, TcpListener};
use std::path::Path;
use std::sync::Arc;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use yueyun_ng::app::App;
use yueyun_ng::sync::Network;

const MAIN_WINDOW: &str = "main";
/// The loopback port the app served on last time (data directory).
const PORT_FILE: &str = "loopback-port";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    init_logging();
    let builder = tauri::Builder::default();
    // Scanning a pairing QR code with the camera (the page asks through IPC).
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    // Saving an export where the user chooses (the page asks through IPC):
    // the system "save as" picker, then the file written there.
    #[cfg(mobile)]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());
    // The website's pages (privacy policy, terms), opened in the browser
    // rather than in the app's window.
    let builder = builder.plugin(tauri_plugin_opener::init());
    builder
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let listener = bind_loopback(&data_dir)?;
            let addr = start_server(listener, Arc::new(App::open(&data_dir)?))?;
            let url = format!("http://{addr}/").parse()?;
            let window = WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::External(url));
            #[cfg(desktop)]
            let window = window
                .title(&app.package_info().name)
                .inner_size(430.0, 860.0);
            window.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Yueyun app");
}

/// Bind the loopback port of last time, else a free one, kept for next
/// time.  The page's address must stay the same across starts: the web
/// view keeps what the page saves (the language, the last screen) per
/// address, port included.
fn bind_loopback(data_dir: &Path) -> Result<TcpListener, String> {
    let file = data_dir.join(PORT_FILE);
    let last = std::fs::read_to_string(&file)
        .ok()
        .and_then(|text| text.trim().parse::<u16>().ok())
        .filter(|port| *port != 0);
    if let Some(listener) =
        last.and_then(|port| TcpListener::bind((Ipv4Addr::LOCALHOST, port)).ok())
    {
        return Ok(listener);
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .map_err(|error| format!("cannot bind a loopback port: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("cannot read the bound address: {error}"))?
        .port();
    if let Some(previous) = last {
        log::warn!("loopback port {previous} is taken: the page's saved language and screen start afresh on {port}");
    }
    std::fs::create_dir_all(data_dir)
        .and_then(|()| std::fs::write(&file, port.to_string()))
        .map_err(|error| format!("cannot write {}: {error}", file.display()))?;
    Ok(listener)
}

/// Serve on `listener` from a thread of its own.
fn start_server(listener: TcpListener, app: Arc<App>) -> Result<SocketAddr, String> {
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("cannot make the listener non-blocking: {error}"))?;
    let addr = listener
        .local_addr()
        .map_err(|error| format!("cannot read the bound address: {error}"))?;
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(|error| format!("tokio runtime: {error}"))?;
    std::thread::spawn(move || {
        let result = runtime.block_on(async move {
            let listener = tokio::net::TcpListener::from_std(listener)
                .map_err(|error| format!("cannot use the listener: {error}"))?;
            app.serve(listener, Network::Public).await
        });
        if let Err(error) = result {
            log::error!("server stopped: {error}");
        }
    });
    Ok(addr)
}

#[cfg(target_os = "android")]
fn init_logging() {
    let mut filter = android_logger::FilterBuilder::new();
    filter.filter_level(log::LevelFilter::Info);
    for (target, level) in yueyun_ng::app::NOISY_LOG_TARGETS {
        filter.filter_module(target, *level);
    }
    android_logger::init_once(
        android_logger::Config::default()
            .with_max_level(log::LevelFilter::Info)
            .with_filter(filter.build())
            .with_tag("yueyun"),
    );
}

#[cfg(not(target_os = "android"))]
fn init_logging() {}
