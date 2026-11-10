//! This device's identity: an iroh secret key kept in the data directory.
//! Its public key names the device in the records' versions, and lets
//! paired devices recognize it.

use std::path::Path;

use iroh::SecretKey;

use crate::cycles::write_atomically;
use crate::version::DeviceId;

pub const KEY_FILE: &str = "device.key";
const KEY_LENGTH: usize = 32;

pub struct Device {
    secret: SecretKey,
}

impl Device {
    /// The key in `dir`, created on first use.
    pub fn open(dir: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(dir)
            .map_err(|error| format!("cannot create {}: {error}", dir.display()))?;
        let path = dir.join(KEY_FILE);
        if !path.exists() {
            let secret = SecretKey::generate();
            write_atomically(&path, &secret.to_bytes()).map_err(|error| error.to_string())?;
            log::info!("created the device key {}", path.display());
            return Ok(Self { secret });
        }
        let bytes = std::fs::read(&path)
            .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
        let bytes: [u8; KEY_LENGTH] = bytes.try_into().map_err(|bytes: Vec<u8>| {
            format!(
                "{}: expected {KEY_LENGTH} bytes, found {}",
                path.display(),
                bytes.len()
            )
        })?;
        Ok(Self {
            secret: SecretKey::from_bytes(&bytes),
        })
    }

    pub fn id(&self) -> DeviceId {
        DeviceId::from(self.secret.public())
    }

    pub fn secret_key(&self) -> &SecretKey {
        &self.secret
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_key_is_created_once_then_kept() {
        let dir = tempfile::tempdir().expect("temporary directory");
        let first = Device::open(dir.path()).expect("create").id();
        assert_eq!(Device::open(dir.path()).expect("reopen").id(), first);
        std::fs::write(dir.path().join(KEY_FILE), b"short").expect("corrupt");
        let error = Device::open(dir.path()).err().expect("short key accepted");
        assert!(error.contains("expected 32 bytes, found 5"), "{error}");
    }
}
