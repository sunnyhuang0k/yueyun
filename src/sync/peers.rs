//! The paired devices: the only ones this device syncs with (`peers.yaml`
//! in the data directory).

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::files::write_atomically;
use crate::version::DeviceId;

pub const PEERS_FILE: &str = "peers.yaml";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Peer {
    pub id: DeviceId,
    /// What the user calls it ("Redmi Note 7").
    pub name: String,
}

#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
struct PeersFile {
    #[serde(default)]
    peers: Vec<Peer>,
}

impl PeersFile {
    fn validate(&self) -> Result<(), String> {
        let mut ids = HashSet::new();
        for peer in &self.peers {
            if !ids.insert(&peer.id) {
                return Err(format!("device {} is listed twice", peer.id));
            }
            if peer.name.trim().is_empty() {
                return Err(format!("device {} has no name", peer.id));
            }
        }
        Ok(())
    }
}

pub struct Peers {
    path: PathBuf,
    file: Mutex<PeersFile>,
}

impl Peers {
    pub fn open(dir: &Path) -> Result<Self, String> {
        let path = dir.join(PEERS_FILE);
        let file = if path.exists() {
            let text = std::fs::read_to_string(&path)
                .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
            let file: PeersFile = serde_yaml::from_str(&text)
                .map_err(|error| format!("{}: {error}", path.display()))?;
            file.validate()
                .map_err(|error| format!("{}: {error}", path.display()))?;
            file
        } else {
            PeersFile::default()
        };
        Ok(Self {
            path,
            file: Mutex::new(file),
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, PeersFile> {
        self.file
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub fn list(&self) -> Vec<Peer> {
        self.lock().peers.clone()
    }

    pub fn contains(&self, id: &DeviceId) -> bool {
        self.lock().peers.iter().any(|peer| &peer.id == id)
    }

    /// Pair with `peer`, or rename it if already paired.
    pub fn add(&self, peer: Peer) -> Result<(), String> {
        self.change(
            |file| match file.peers.iter_mut().find(|known| known.id == peer.id) {
                Some(known) => known.name = peer.name,
                None => file.peers.push(peer),
            },
        )
    }

    /// Unpair; false if `id` was not paired.
    pub fn remove(&self, id: &DeviceId) -> Result<bool, String> {
        let mut removed = false;
        self.change(|file| {
            let before = file.peers.len();
            file.peers.retain(|peer| &peer.id != id);
            removed = file.peers.len() != before;
        })?;
        Ok(removed)
    }

    fn change(&self, change: impl FnOnce(&mut PeersFile)) -> Result<(), String> {
        let mut current = self.lock();
        let mut next = PeersFile {
            peers: current.peers.clone(),
        };
        change(&mut next);
        next.validate()?;
        let yaml = serde_yaml::to_string(&next)
            .map_err(|error| format!("cannot serialize the paired devices: {error}"))?;
        write_atomically(&self.path, yaml.as_bytes())?;
        *current = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::version::test_device;

    #[test]
    fn pairs_renames_and_unpairs() {
        let dir = tempfile::tempdir().expect("temporary directory");
        let peers = Peers::open(dir.path()).expect("open");
        assert!(peers.list().is_empty());
        let phone = Peer {
            id: test_device('a'),
            name: "Phone".to_string(),
        };
        peers.add(phone.clone()).expect("pair");
        peers
            .add(Peer {
                name: "Redmi".to_string(),
                ..phone.clone()
            })
            .expect("rename");
        let reopened = Peers::open(dir.path()).expect("reopen");
        assert_eq!(reopened.list().len(), 1);
        assert_eq!(reopened.list()[0].name, "Redmi");
        assert!(reopened.contains(&phone.id));
        assert!(!reopened.contains(&test_device('b')));
        let error = peers
            .add(Peer {
                id: test_device('b'),
                name: " ".to_string(),
            })
            .expect_err("no name");
        assert!(error.contains("has no name"), "{error}");
        assert!(peers.remove(&phone.id).expect("unpair"));
        assert!(!peers.remove(&phone.id).expect("again"));
        assert!(Peers::open(dir.path()).expect("reopen").list().is_empty());
    }

    #[test]
    fn rejects_a_device_listed_twice() {
        let dir = tempfile::tempdir().expect("temporary directory");
        let id = test_device('a');
        let yaml = format!("peers:\n- id: {id}\n  name: A\n- id: {id}\n  name: B\n");
        std::fs::write(dir.path().join(PEERS_FILE), yaml).expect("write");
        let error = Peers::open(dir.path()).err().expect("accepted");
        assert!(error.contains("listed twice"), "{error}");
    }
}
