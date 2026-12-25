//! This device's settings (`settings.yaml` in the data directory): the
//! name other devices know it by, and the relay servers it uses.  They
//! stay on the device: they are not synced.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::NaiveDate;
use iroh::RelayUrl;
use serde::{Deserialize, Serialize};

use crate::files::write_atomically;

pub const SETTINGS_FILE: &str = "settings.yaml";
const MAX_NAME_CHARS: usize = 40;
/// When the system tells nothing better.
const FALLBACK_NAME: &str = "Yueyun";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Settings {
    /// What other devices call this one.
    pub name: String,
    /// Relay servers to use instead of n0's public ones (none: n0's).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub relays: Vec<String>,
    /// The local day of the last backup which was written and verified.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_backup: Option<NaiveDate>,
}

impl Settings {
    pub fn validate(&self) -> Result<(), String> {
        let name = self.name.trim();
        if name.is_empty() {
            return Err("the device name is empty".to_string());
        }
        if name.chars().count() > MAX_NAME_CHARS {
            return Err(format!(
                "the device name is longer than {MAX_NAME_CHARS} characters"
            ));
        }
        if name != self.name {
            return Err("the device name starts or ends with spaces".to_string());
        }
        self.relay_urls().map(|_| ())
    }

    /// The custom relays, parsed; empty for n0's public relays.
    pub fn relay_urls(&self) -> Result<Vec<RelayUrl>, String> {
        let mut urls: Vec<RelayUrl> = Vec::with_capacity(self.relays.len());
        for relay in &self.relays {
            let url: RelayUrl = relay
                .parse()
                .map_err(|error| format!("invalid relay URL {relay:?}: {error}"))?;
            if !matches!(url.scheme(), "https" | "http") {
                return Err(format!("relay URL {relay:?} is not http(s)"));
            }
            if urls.contains(&url) {
                return Err(format!("relay {relay:?} is listed twice"));
            }
            urls.push(url);
        }
        Ok(urls)
    }
}

/// The settings of the device, kept in a file once changed.
pub struct SettingsStore {
    path: PathBuf,
    settings: Mutex<Settings>,
}

impl SettingsStore {
    pub fn open(dir: &Path) -> Result<Self, String> {
        let path = dir.join(SETTINGS_FILE);
        let settings = if path.exists() {
            let text = std::fs::read_to_string(&path)
                .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
            let settings: Settings = serde_yaml::from_str(&text)
                .map_err(|error| format!("{}: {error}", path.display()))?;
            settings
                .validate()
                .map_err(|error| format!("{}: {error}", path.display()))?;
            settings
        } else {
            Settings {
                name: system_name(),
                relays: Vec::new(),
                last_backup: None,
            }
        };
        Ok(Self {
            path,
            settings: Mutex::new(settings),
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Settings> {
        self.settings
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub fn get(&self) -> Settings {
        self.lock().clone()
    }

    pub fn set(&self, settings: Settings) -> Result<(), String> {
        settings.validate()?;
        let mut current = self.lock();
        let yaml = serde_yaml::to_string(&settings)
            .map_err(|error| format!("cannot serialize the settings: {error}"))?;
        write_atomically(&self.path, yaml.as_bytes())?;
        *current = settings;
        Ok(())
    }

    pub fn set_last_backup(&self, date: NaiveDate) -> Result<Settings, String> {
        let mut settings = self.get();
        settings.last_backup = Some(date);
        self.set(settings.clone())?;
        Ok(settings)
    }
}

/// A name for this device from the system: the phone model on Android,
/// the host name elsewhere.
fn system_name() -> String {
    let name = system_name_raw().map(|name| name.trim().to_string());
    let name = name.filter(|name| !name.is_empty() && name != "localhost");
    let name = name.unwrap_or_else(|| FALLBACK_NAME.to_string());
    name.chars()
        .take(MAX_NAME_CHARS)
        .collect::<String>()
        .trim()
        .to_string()
}

#[cfg(target_os = "android")]
fn system_name_raw() -> Option<String> {
    const MODEL: &std::ffi::CStr = c"ro.product.model";
    let mut value = [0 as std::ffi::c_char; libc::PROP_VALUE_MAX as usize];
    // SAFETY: the buffer holds PROP_VALUE_MAX bytes, as the call requires,
    // and the property name is a NUL-terminated string.
    let length = unsafe { libc::__system_property_get(MODEL.as_ptr(), value.as_mut_ptr()) };
    if length <= 0 {
        return None;
    }
    // SAFETY: the call wrote a NUL-terminated string into the buffer.
    let model = unsafe { std::ffi::CStr::from_ptr(value.as_ptr()) };
    Some(model.to_string_lossy().into_owned())
}

#[cfg(not(target_os = "android"))]
fn system_name_raw() -> Option<String> {
    std::fs::read_to_string("/proc/sys/kernel/hostname").ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_then_kept_once_changed() {
        let dir = tempfile::tempdir().expect("temporary directory");
        let store = SettingsStore::open(dir.path()).expect("open");
        let default = store.get();
        default.validate().expect("the default is valid");
        assert!(default.relays.is_empty());
        assert!(
            !dir.path().join(SETTINGS_FILE).exists(),
            "nothing written by default"
        );
        let changed = Settings {
            name: "Phone".to_string(),
            relays: vec!["https://relay.example.org/".to_string()],
            last_backup: Some(NaiveDate::from_ymd_opt(2026, 12, 25).expect("test date")),
        };
        store.set(changed.clone()).expect("set");
        assert_eq!(
            SettingsStore::open(dir.path()).expect("reopen").get(),
            changed
        );
    }

    #[test]
    fn rejects_bad_names_and_relays() {
        let with = |name: &str, relays: &[&str]| Settings {
            name: name.to_string(),
            relays: relays.iter().map(ToString::to_string).collect(),
            last_backup: None,
        };
        let error = |settings: Settings| settings.validate().expect_err("accepted");
        assert!(error(with(" ", &[])).contains("empty"));
        assert!(error(with(" A", &[])).contains("spaces"));
        assert!(error(with(&"x".repeat(41), &[])).contains("longer"));
        assert!(error(with("A", &["not a url"])).contains("invalid relay URL"));
        assert!(error(with("A", &["ftp://relay.example.org"])).contains("not http(s)"));
        let twice = ["https://r.example.org", "https://r.example.org/"];
        assert!(error(with("A", &twice)).contains("twice"));
        with("手机", &["https://r.example.org"])
            .validate()
            .expect("valid");
    }
}
