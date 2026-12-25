/// The app's own commands.  The page comes from the loopback server, which
/// Tauri treats as remote: a command it calls must be declared here and
/// granted in `capabilities/`.
const COMMANDS: &[&str] = &["save_file", "open_file"];

fn main() {
    let attributes = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS));
    tauri_build::try_build(attributes).expect("tauri build script failed");
}
