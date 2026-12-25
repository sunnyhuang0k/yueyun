//! Yueyun as an app: the app of the parent crate (records, sync with the
//! paired devices, web server) runs inside on a free loopback port, with
//! its files in the app's private data directory, and the app's single
//! window shows it.  Same server, same frontend as the browser version:
//! no second code base.

use std::net::{Ipv4Addr, SocketAddr, TcpListener};
use std::path::Path;
use std::sync::Arc;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};
use yueyun_ng::app::App;
use yueyun_ng::sync::Network;

const MAIN_WINDOW: &str = "main";
/// The loopback port the app served on last time (data directory).
const PORT_FILE: &str = "loopback-port";

#[cfg(target_os = "android")]
struct YueyunPlugin<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[cfg(target_os = "android")]
#[derive(Serialize)]
struct FilePayload {
    name: String,
    text: String,
}

/// A mobile command which waits for an Android file window without
/// blocking the other app commands.
#[cfg(target_os = "android")]
async fn mobile_window<R: Runtime>(
    app: &AppHandle<R>,
    command: &str,
    payload: impl Serialize,
) -> Result<Value, String> {
    app.state::<YueyunPlugin<R>>()
        .0
        .run_mobile_plugin_async(command, payload)
        .await
        .map_err(|error| error.to_string())
}

/// `{done}` is false when the user closed the save window.
#[tauri::command]
async fn save_file<R: Runtime>(
    app: AppHandle<R>,
    name: String,
    text: String,
) -> Result<Value, String> {
    #[cfg(target_os = "android")]
    return mobile_window(&app, "save_file", FilePayload { name, text }).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, name, text);
        Err("saving through the app shell is only available on Android".into())
    }
}

/// `{done, text}`; `done` is false when the user closed the open window.
#[tauri::command]
async fn open_file<R: Runtime>(app: AppHandle<R>) -> Result<Value, String> {
    #[cfg(target_os = "android")]
    return mobile_window(&app, "open_file", ()).await;
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Err("opening through the app shell is only available on Android".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    init_logging();
    let builder = tauri::Builder::default().plugin(
        tauri::plugin::Builder::<_, ()>::new("yueyun")
            .setup(|app, api| {
                #[cfg(target_os = "android")]
                {
                    let handle = api.register_android_plugin("fr.kal.yueyun", "YueyunPlugin")?;
                    app.manage(YueyunPlugin(handle));
                }
                #[cfg(not(target_os = "android"))]
                let _ = (app, api);
                Ok(())
            })
            .build(),
    );
    // The website's pages (privacy policy, terms), opened in the browser
    // rather than in the app's window.
    let builder = builder.plugin(tauri_plugin_opener::init());
    builder
        .invoke_handler(tauri::generate_handler![save_file, open_file])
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
