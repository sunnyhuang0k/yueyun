//! Yueyun as an app: the app of the parent crate (records, sync with the
//! paired devices, web server) runs inside on a free loopback port, with
//! its files in the app's private data directory, and the app's single
//! window shows it.  Same server, same frontend as the browser version:
//! no second code base.

use std::net::{Ipv4Addr, SocketAddr, TcpListener};
use std::sync::Arc;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use yueyun_ng::app::App;
use yueyun_ng::sync::Network;

const MAIN_WINDOW: &str = "main";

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
            let addr = start_server(Arc::new(App::open(&data_dir)?))?;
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

/// Bind a free loopback port, then serve on it from a thread of its own.
fn start_server(app: Arc<App>) -> Result<SocketAddr, String> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .map_err(|error| format!("cannot bind a loopback port: {error}"))?;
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
