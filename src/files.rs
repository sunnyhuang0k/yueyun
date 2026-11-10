//! Files of the data directory: written whole or not at all, readable by
//! the owner only (health data, device key, paired devices).

use std::io::Write;
use std::path::Path;

#[cfg(unix)]
pub(crate) const OWNER_ONLY: u32 = 0o600;

pub(crate) fn write_atomically(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let io = |error: std::io::Error| format!("cannot write {}: {error}", path.display());
    let temporary = path.with_extension("tmp");
    let result = (|| {
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, OWNER_ONLY);
        let mut file = options.open(&temporary).map_err(io)?;
        file.write_all(bytes).map_err(io)?;
        file.sync_all().map_err(io)?;
        std::fs::rename(&temporary, path).map_err(io)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temporary);
    }
    result
}
