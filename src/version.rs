//! Version vectors and modification stamps: how the copies of the records
//! on several devices tell which change came after which.
//!
//! As in Syncthing, every stored piece carries a version vector (one
//! counter per device that changed it).  If one vector is ahead of the
//! other on every device, its change was made knowing the other one and
//! simply wins.  Otherwise the two changes were concurrent: the stamp (time
//! and device of the change) decides, newest first.

use std::cmp::Ordering;
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

const DEVICE_ID_LENGTH: usize = 64;
const SHORT_LENGTH: usize = 10;

/// A device, named by its iroh public key in lowercase hex.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct DeviceId(String);

impl DeviceId {
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The iroh key this id names (not every 64-digit hex string is one).
    pub fn public_key(&self) -> Result<iroh::PublicKey, String> {
        self.0
            .parse()
            .map_err(|error| format!("device id {self} is not a public key: {error}"))
    }

    /// The first digits, enough to tell devices apart in logs.
    pub fn short(&self) -> &str {
        &self.0[..SHORT_LENGTH]
    }
}

impl TryFrom<String> for DeviceId {
    type Error = String;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        let hex = |c: char| c.is_ascii_digit() || ('a'..='f').contains(&c);
        if value.len() != DEVICE_ID_LENGTH || !value.chars().all(hex) {
            return Err(format!(
                "invalid device id {value:?}: expected {DEVICE_ID_LENGTH} lowercase hex digits"
            ));
        }
        Ok(Self(value))
    }
}

impl From<DeviceId> for String {
    fn from(value: DeviceId) -> Self {
        value.0
    }
}

impl From<iroh::PublicKey> for DeviceId {
    fn from(key: iroh::PublicKey) -> Self {
        Self(key.to_string())
    }
}

impl std::fmt::Display for DeviceId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// How two versions relate.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Causality {
    Same,
    /// Every change of the first is known to the second, which has more.
    Before,
    /// The first has every change of the second, and more.
    After,
    /// Each has changes the other does not know.
    Concurrent,
}

/// One change counter per device; a missing device counts 0.
#[derive(Clone, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Version(BTreeMap<DeviceId, u64>);

impl Version {
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn validate(&self) -> Result<(), String> {
        match self.0.iter().find(|(_, count)| **count == 0) {
            Some((device, _)) => Err(format!("version counter of {device} is 0")),
            None => Ok(()),
        }
    }

    fn count(&self, device: &DeviceId) -> u64 {
        self.0.get(device).copied().unwrap_or(0)
    }

    pub fn compare(&self, other: &Self) -> Causality {
        let (mut behind, mut ahead) = (false, false);
        for device in self.0.keys().chain(other.0.keys()) {
            match self.count(device).cmp(&other.count(device)) {
                Ordering::Less => behind = true,
                Ordering::Greater => ahead = true,
                Ordering::Equal => {}
            }
        }
        match (behind, ahead) {
            (false, false) => Causality::Same,
            (true, false) => Causality::Before,
            (false, true) => Causality::After,
            (true, true) => Causality::Concurrent,
        }
    }

    /// Knows every change of both.
    pub fn merged(&self, other: &Self) -> Self {
        let mut merged = self.0.clone();
        for (device, count) in &other.0 {
            let mine = merged.entry(device.clone()).or_insert(0);
            *mine = (*mine).max(*count);
        }
        Self(merged)
    }

    /// One more change by `device`.
    pub fn bumped(&self, device: &DeviceId) -> Self {
        let mut bumped = self.0.clone();
        *bumped.entry(device.clone()).or_insert(0) += 1;
        Self(bumped)
    }
}

/// When (milliseconds since the Unix epoch) and on which device a piece was
/// last changed.  Ordered by time, then device.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Stamp {
    pub at: i64,
    pub by: DeviceId,
}

impl Stamp {
    /// A change made `now` by `by`, after `previous`: never earlier than
    /// it, so a device whose clock is behind still moves forward.
    pub fn after(previous: Option<&Stamp>, by: &DeviceId, now: i64) -> Self {
        let at = previous.map_or(now, |stamp| now.max(stamp.at + 1));
        Self { at, by: by.clone() }
    }
}

#[cfg(test)]
pub(crate) fn test_device(digit: char) -> DeviceId {
    DeviceId::try_from(digit.to_string().repeat(DEVICE_ID_LENGTH)).expect("test device id")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        let (a, b) = (test_device('a'), test_device('b'));
        let base = Version::default().bumped(&a);
        let later = base.bumped(&a);
        let other = base.bumped(&b);
        assert_eq!(base.compare(&base), Causality::Same);
        assert_eq!(base.compare(&later), Causality::Before);
        assert_eq!(later.compare(&base), Causality::After);
        assert_eq!(later.compare(&other), Causality::Concurrent);
        let merged = later.merged(&other);
        assert_eq!(merged.compare(&later), Causality::After);
        assert_eq!(merged.compare(&other), Causality::After);
        assert_eq!(merged, other.merged(&later));
    }

    #[test]
    fn device_ids_are_hex_public_keys() {
        assert!(DeviceId::try_from("abc".to_string()).is_err());
        assert!(DeviceId::try_from("A".repeat(64)).is_err());
        let key = iroh::SecretKey::from_bytes(&[7; 32]).public();
        let id = DeviceId::from(key);
        assert_eq!(id.as_str().len(), 64);
        assert_eq!(id.public_key().expect("key"), key);
        assert_eq!(id.short(), &id.as_str()[..10]);
        let yaml = serde_yaml::to_string(&test_device('c')).expect("yaml");
        let back: DeviceId = serde_yaml::from_str(&yaml).expect("parse");
        assert_eq!(back, test_device('c'));
        assert!(serde_yaml::from_str::<DeviceId>("xyz").is_err());
    }

    #[test]
    fn stamps_never_go_back() {
        let a = test_device('a');
        let first = Stamp::after(None, &a, 1_000);
        assert_eq!(first.at, 1_000);
        assert_eq!(Stamp::after(Some(&first), &a, 500).at, 1_001);
        assert_eq!(Stamp::after(Some(&first), &a, 2_000).at, 2_000);
        let zero = Version::default().bumped(&a);
        assert!(zero.validate().is_ok());
        let bad: Version = serde_yaml::from_str(&format!("{a}: 0")).expect("parse");
        assert!(bad.validate().is_err());
    }
}
