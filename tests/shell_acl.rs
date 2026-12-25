//! The page reaches the app shell from a loopback (for Tauri: remote)
//! address: every command it calls must be declared and granted, or the
//! phone refuses it ("not allowed by ACL").

#[test]
fn every_shell_command_is_declared_and_granted() {
    let shell = include_str!("../src-tauri/src/lib.rs");
    let build = include_str!("../src-tauri/build.rs");
    let grants = include_str!("../src-tauri/capabilities/files.json");
    let commands: Vec<&str> = shell
        .split("#[tauri::command]")
        .skip(1)
        .filter_map(|after| after.split("fn ").nth(1)?.split(['<', '(']).next())
        .collect();
    assert!(!commands.is_empty());
    for name in commands {
        assert!(
            build.contains(&format!("\"{name}\"")),
            "{name} is not in build.rs"
        );
        let grant = format!("\"allow-{}\"", name.replace('_', "-"));
        assert!(grants.contains(&grant), "{name} is not granted");
    }
}
