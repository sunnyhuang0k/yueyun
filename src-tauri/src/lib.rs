//! Yueyun as an app: the web server of the parent crate runs inside the
//! app on a free loopback port, with the records in the app's private
//! data directory, and the app's single window shows it.  Same server,
//! same frontend as the browser version: no second code base.

use std::net::{Ipv4Addr, SocketAddr, TcpListener};
use std::sync::Arc;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use yueyun_ng::{cycles::Store, device::Device, server};

const MAIN_WINDOW: &str = "main";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    init_logging();
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let device = Device::open(&data_dir)?;
            let store = Store::open(&data_dir, device.id())?;
            log::info!(
                "loaded {} cycles from {}",
                store.records().cycles.len(),
                data_dir.display()
            );
            let addr = start_server(store)?;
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
fn start_server(store: Store) -> Result<SocketAddr, String> {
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
            server::serve_on(listener, Arc::new(store)).await
        });
        if let Err(error) = result {
            log::error!("server stopped: {error}");
        }
    });
    Ok(addr)
}

#[cfg(target_os = "android")]
fn init_logging() {
    android_logger::init_once(
        android_logger::Config::default()
            .with_max_level(log::LevelFilter::Info)
            .with_tag("yueyun"),
    );
}

#[cfg(not(target_os = "android"))]
fn init_logging() {}
