//! Cycle records and their store.
//!
//! `Records` is what the user sees: the live cycles, newest first.  The
//! store keeps the device's `Replica` (versions, deletions, conflict
//! notes) in `records.yaml`; every change is applied to a copy, validated
//! whole, written atomically, then kept.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

use crate::files::write_atomically;
use crate::replica::{Entry, Replica};
use crate::version::DeviceId;

pub const RECORDS_FILE: &str = "records.yaml";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Cycle {
    pub id: u64,
    pub start: NaiveDate,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<NaiveDate>,
}

impl Cycle {
    pub fn length(&self) -> Option<i64> {
        self.end.map(|end| (end - self.start).num_days() + 1)
    }
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub struct Records {
    pub age: u8,
    pub birth: Option<NaiveDate>,
    pub cycles: Vec<Cycle>,
}

impl Records {
    pub fn validate(&self) -> Result<(), String> {
        let mut ids = HashSet::new();
        let mut starts = HashSet::new();
        for cycle in &self.cycles {
            if let Some(end) = cycle.end {
                if end < cycle.start {
                    return Err(format!(
                        "cycle {}: end {} is before start {}",
                        cycle.id, end, cycle.start
                    ));
                }
            }
            if !ids.insert(cycle.id) {
                return Err(format!("duplicate cycle id {}", cycle.id));
            }
            if !starts.insert(cycle.start) {
                return Err(format!("duplicate cycle start {}", cycle.start));
            }
        }
        if !self
            .cycles
            .windows(2)
            .all(|pair| pair[0].start > pair[1].start)
        {
            return Err("cycles must be sorted newest-first by start".to_string());
        }
        Ok(())
    }

    pub fn sort(&mut self) {
        self.cycles
            .sort_by_key(|cycle| std::cmp::Reverse(cycle.start));
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum StoreError {
    NotFound(String),
    Invalid(String),
    Io(String),
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotFound(message) | Self::Invalid(message) | Self::Io(message) => {
                f.write_str(message)
            }
        }
    }
}

type StoreResult<T> = std::result::Result<T, StoreError>;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct NewCycle {
    pub start: NaiveDate,
    pub end: Option<NaiveDate>,
}

impl NewCycle {
    fn cycle(&self, id: u64) -> Cycle {
        Cycle {
            id,
            start: self.start,
            end: self.end,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct Mutation {
    pub id: u64,
    pub records: Records,
}

pub struct Store {
    dir: PathBuf,
    device: DeviceId,
    replica: Mutex<Replica>,
    /// Bumped on every change of the records, local or merged: the sync
    /// sends changes as they happen, the interface reloads.
    revision: tokio::sync::watch::Sender<u64>,
}

/// Largest id a JavaScript number holds exactly (the frontend and the
/// desktop app read ids as numbers).
const MAX_ID: u64 = (1 << 53) - 1;

fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

impl Store {
    /// The records in `dir`, changed on this `device`.  Records written
    /// before versions existed become this device's first version.
    pub fn open(dir: &Path, device: DeviceId) -> std::result::Result<Self, String> {
        std::fs::create_dir_all(dir)
            .map_err(|error| format!("cannot create {}: {error}", dir.display()))?;
        let path = dir.join(RECORDS_FILE);
        let in_file = |error: String| format!("{}: {error}", path.display());
        let mut replica = if path.exists() {
            let text = std::fs::read_to_string(&path)
                .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
            serde_yaml::from_str::<Replica>(&text).map_err(|error| in_file(error.to_string()))?
        } else {
            Replica::default()
        };
        replica.sort();
        replica.validate().map_err(in_file)?;
        let store = Self {
            dir: dir.to_path_buf(),
            device,
            replica: Mutex::new(replica.clone()),
            revision: tokio::sync::watch::Sender::new(0),
        };
        if path.exists() && replica.is_legacy() {
            replica.adopt(&store.device, now());
            store.write(&replica).map_err(|error| error.to_string())?;
            *store.lock() = replica;
            log::info!("{}: records versioned for synchronization", path.display());
        }
        Ok(store)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Replica> {
        self.replica
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// What the user sees.
    pub fn records(&self) -> Records {
        self.lock().records()
    }

    /// Everything stored, versions and conflict notes included.
    pub fn replica(&self) -> Replica {
        self.lock().clone()
    }

    /// Apply a change to a copy, validate it whole, write it, then keep it.
    fn mutate<T>(
        &self,
        change: impl FnOnce(&mut Replica, &DeviceId, i64) -> StoreResult<T>,
    ) -> StoreResult<(T, Records)> {
        let mut current = self.lock();
        let mut next = current.clone();
        let value = change(&mut next, &self.device, now())?;
        next.validate().map_err(StoreError::Invalid)?;
        if next != *current {
            self.write(&next)?;
            *current = next;
            self.changed();
        }
        Ok((value, current.records()))
    }

    fn changed(&self) {
        self.revision.send_modify(|revision| *revision += 1);
    }

    /// How many times the records changed since the app started.
    pub fn revision(&self) -> u64 {
        *self.revision.borrow()
    }

    /// Told of every change of the records.
    pub fn subscribe(&self) -> tokio::sync::watch::Receiver<u64> {
        self.revision.subscribe()
    }

    pub fn add(&self, new: NewCycle) -> StoreResult<Mutation> {
        let (id, records) = self.mutate(|replica, device, now| {
            check(replica, &new, None)?;
            let id = std::iter::repeat_with(|| rand::random_range(1..=MAX_ID))
                .find(|id| replica.entry(*id).is_none())
                .expect("an unused id");
            replica.edit(device, now, new.cycle(id), false);
            Ok(id)
        })?;
        Ok(Mutation { id, records })
    }

    pub fn update(&self, id: u64, new: NewCycle) -> StoreResult<Mutation> {
        let (id, records) = self.mutate(|replica, device, now| {
            live(replica, id)?;
            check(replica, &new, Some(id))?;
            replica.edit(device, now, new.cycle(id), false);
            Ok(id)
        })?;
        Ok(Mutation { id, records })
    }

    pub fn delete(&self, id: u64) -> StoreResult<Mutation> {
        let (id, records) = self.mutate(|replica, device, now| {
            let cycle = live(replica, id)?.cycle();
            replica.edit(device, now, cycle, true);
            Ok(id)
        })?;
        Ok(Mutation { id, records })
    }

    /// Make the records exactly `records` (an import; the date of birth,
    /// which desktop files do not have, is kept): changed and new
    /// cycles are written, the others deleted, unchanged ones kept as they
    /// are (so the same import on two devices does not conflict).
    pub fn replace(&self, mut records: Records) -> StoreResult<Records> {
        records.sort();
        records.validate().map_err(StoreError::Invalid)?;
        let ((), records) = self.mutate(|replica, device, now| {
            for cycle in &records.cycles {
                let unchanged = replica.entry(cycle.id).is_some_and(|entry| {
                    !entry.deleted && entry.start == cycle.start && entry.end == cycle.end
                });
                if !unchanged {
                    replica.edit(device, now, cycle.clone(), false);
                }
            }
            let kept: HashSet<u64> = records.cycles.iter().map(|cycle| cycle.id).collect();
            let gone: Vec<Cycle> = replica
                .cycles
                .iter()
                .filter(|entry| !entry.deleted && !kept.contains(&entry.id))
                .map(Entry::cycle)
                .collect();
            for cycle in gone {
                replica.edit(device, now, cycle, true);
            }
            if replica.age != records.age || replica.age_version.is_empty() {
                replica.set_age(device, now, records.age);
            }
            Ok(())
        })?;
        Ok(records)
    }

    /// Settle the conflicts on cycle `id` by keeping its current version:
    /// the notes of the other versions go, here and on every device.
    pub fn keep_current(&self, id: u64) -> StoreResult<Mutation> {
        let (id, records) = self.mutate(|replica, device, now| {
            let entry = conflicted(replica, id)?;
            let cycle = entry.cycle();
            let deleted = entry.deleted;
            replica.edit(device, now, cycle, deleted);
            Ok(id)
        })?;
        Ok(Mutation { id, records })
    }

    /// Settle the conflicts on cycle `id` by taking the noted version
    /// `other` (its content: start, end, deleted).
    pub fn take_other(&self, id: u64, other: NewCycle, deleted: bool) -> StoreResult<Mutation> {
        let (id, records) = self.mutate(|replica, device, now| {
            conflicted(replica, id)?;
            let noted = replica.conflicts.iter().any(|conflict| {
                conflict.id == id
                    && conflict.start == other.start
                    && conflict.end == other.end
                    && conflict.deleted == deleted
            });
            if !noted {
                return Err(StoreError::NotFound(format!(
                    "no such other version of cycle {id}"
                )));
            }
            if !deleted {
                check(replica, &other, Some(id))?;
            }
            replica.edit(device, now, other.cycle(id), deleted);
            Ok(id)
        })?;
        Ok(Mutation { id, records })
    }

    /// The user's date of birth (None: not given).
    pub fn set_birth(&self, birth: Option<NaiveDate>) -> StoreResult<Records> {
        let ((), records) = self.mutate(|replica, device, now| {
            if replica.birth != birth {
                replica.set_birth(device, now, birth);
            }
            Ok(())
        })?;
        Ok(records)
    }

    /// Take in another device's replica; true if anything changed here.
    pub fn merge(&self, theirs: &Replica) -> StoreResult<bool> {
        theirs
            .validate()
            .map_err(|error| StoreError::Invalid(format!("received records: {error}")))?;
        let mut current = self.lock();
        let mut next = current.clone();
        next.merge(theirs);
        next.validate().map_err(StoreError::Invalid)?;
        if next == *current {
            return Ok(false);
        }
        self.write(&next)?;
        *current = next;
        self.changed();
        Ok(true)
    }

    fn write(&self, replica: &Replica) -> StoreResult<()> {
        let yaml = serde_yaml::to_string(replica)
            .map_err(|error| StoreError::Io(format!("cannot serialize records: {error}")))?;
        write_atomically(&self.dir.join(RECORDS_FILE), yaml.as_bytes()).map_err(StoreError::Io)
    }
}

/// The live cycle `id`.
fn live(replica: &Replica, id: u64) -> StoreResult<&Entry> {
    replica
        .entry(id)
        .filter(|entry| !entry.deleted)
        .ok_or_else(|| StoreError::NotFound(format!("cycle {id} not found")))
}

/// Cycle `id`, which has conflict notes.
fn conflicted(replica: &Replica, id: u64) -> StoreResult<&Entry> {
    if !replica.conflicts.iter().any(|conflict| conflict.id == id) {
        return Err(StoreError::NotFound(format!("cycle {id} has no conflict")));
    }
    replica
        .entry(id)
        .ok_or_else(|| StoreError::NotFound(format!("cycle {id} not found")))
}

/// A cycle `new` may be saved as `id` (None: a new cycle).
fn check(replica: &Replica, new: &NewCycle, id: Option<u64>) -> StoreResult<()> {
    if let Some(end) = new.end.filter(|end| *end < new.start) {
        return Err(StoreError::Invalid(format!(
            "end {end} is before start {}",
            new.start
        )));
    }
    if replica.start_taken(new.start, id) {
        return Err(StoreError::Invalid(format!(
            "duplicate cycle start {}",
            new.start
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::version::test_device;

    fn date(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("test date")
    }

    #[test]
    fn validates_derived_length_and_uniqueness() {
        let cycle = Cycle {
            id: 1,
            start: date("2026-11-05"),
            end: Some(date("2026-11-10")),
        };
        assert_eq!(cycle.length(), Some(6));
        let mut records = Records {
            age: 44,
            birth: None,
            cycles: vec![cycle.clone(), Cycle { id: 2, ..cycle }],
        };
        assert!(records
            .validate()
            .unwrap_err()
            .contains("duplicate cycle start"));
        records.cycles[1].start = date("2026-11-11");
        records.sort();
        records.cycles[0].end = Some(date("2026-11-01"));
        assert!(records.validate().unwrap_err().contains("before start"));
    }

    fn new(start: &str, end: Option<&str>) -> NewCycle {
        NewCycle {
            start: date(start),
            end: end.map(date),
        }
    }

    #[test]
    fn legacy_records_are_versioned_on_open() {
        let dir = tempfile::tempdir().expect("temporary directory");
        let path = dir.path().join(RECORDS_FILE);
        std::fs::write(&path, "age: 47\ncycles:\n- id: 1\n  start: 2026-11-05\n").expect("legacy");
        let device = test_device('a');
        let store = Store::open(dir.path(), device.clone()).expect("open");
        let replica = store.replica();
        assert!(!replica.is_legacy());
        assert_eq!(
            replica.cycles[0].modified.as_ref().map(|stamp| &stamp.by),
            Some(&device)
        );
        let reopened = Store::open(dir.path(), test_device('b')).expect("reopen");
        assert_eq!(
            reopened.replica(),
            replica,
            "versioned once, by the first device"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&path)
                .expect("metadata")
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, crate::files::OWNER_ONLY);
        }
    }

    #[test]
    fn deleted_cycles_stay_as_tombstones() {
        let dir = tempfile::tempdir().expect("temporary directory");
        let store = Store::open(dir.path(), test_device('a')).expect("open");
        assert!(
            !dir.path().join(RECORDS_FILE).exists(),
            "nothing written before a change"
        );
        let id = store.add(new("2026-11-05", None)).expect("add").id;
        assert!(id <= MAX_ID);
        let error = store.add(new("2026-11-05", None)).expect_err("same start");
        assert_eq!(
            error,
            StoreError::Invalid("duplicate cycle start 2026-11-05".to_string())
        );
        let error = store
            .update(id, new("2026-11-05", Some("2026-11-01")))
            .expect_err("end");
        assert!(error.to_string().contains("before start"));
        store
            .update(id, new("2026-11-05", Some("2026-11-10")))
            .expect("update");
        assert!(store.delete(id).expect("delete").records.cycles.is_empty());
        assert_eq!(
            store.delete(id).expect_err("deleted twice"),
            StoreError::NotFound(format!("cycle {id} not found"))
        );
        assert!(store.update(id, new("2026-11-05", None)).is_err());
        let replica = store.replica();
        assert!(replica.cycles[0].deleted);
        assert_eq!(replica.cycles[0].end, Some(date("2026-11-10")));
        let reopened = Store::open(dir.path(), test_device('a')).expect("reopen");
        assert_eq!(reopened.replica(), replica);
        store
            .add(new("2026-11-05", None))
            .expect("the day is free again");
    }

    #[test]
    fn importing_the_same_records_twice_changes_nothing() {
        let dir = tempfile::tempdir().expect("temporary directory");
        let store = Store::open(dir.path(), test_device('a')).expect("open");
        let old = store.add(new("2026-01-01", None)).expect("add").id;
        let imported = Records {
            age: 44,
            birth: None,
            cycles: vec![Cycle {
                id: 7,
                start: date("2026-02-01"),
                end: Some(date("2026-02-05")),
            }],
        };
        assert_eq!(store.replace(imported.clone()).expect("import"), imported);
        let replica = store.replica();
        assert!(replica.entry(old).expect("tombstone").deleted);
        assert!(
            !replica.age_version.is_empty(),
            "an imported age is a version"
        );
        let revision = store.revision();
        store.replace(imported).expect("again");
        assert_eq!(store.replica(), replica);
        assert_eq!(store.revision(), revision);
    }

    /// A and B each changed cycle 1; merged on A, with B's version noted.
    fn conflict() -> (tempfile::TempDir, Store, u64) {
        let (dir_a, dir_b) = (
            tempfile::tempdir().expect("a"),
            tempfile::tempdir().expect("b"),
        );
        let a = Store::open(dir_a.path(), test_device('a')).expect("open a");
        let b = Store::open(dir_b.path(), test_device('b')).expect("open b");
        let id = a.add(new("2026-10-01", None)).expect("add").id;
        b.merge(&a.replica()).expect("b gets it");
        b.update(id, new("2026-10-01", Some("2026-10-06")))
            .expect("edit b");
        std::thread::sleep(std::time::Duration::from_millis(5));
        a.update(id, new("2026-10-01", Some("2026-10-08")))
            .expect("edit a, later");
        a.merge(&b.replica()).expect("merge");
        assert_eq!(a.replica().conflicts.len(), 1);
        (dir_a, a, id)
    }

    #[test]
    fn a_conflict_is_settled_by_keeping_or_taking() {
        let (_dir, store, id) = conflict();
        assert_eq!(store.records().cycles[0].end, Some(date("2026-10-08")));
        let other = new("2026-10-01", Some("2026-10-06"));
        let wrong = new("2026-10-01", Some("2026-10-07"));
        assert!(matches!(
            store.take_other(id, wrong, false),
            Err(StoreError::NotFound(_))
        ));
        let records = store.take_other(id, other, false).expect("take").records;
        assert_eq!(records.cycles[0].end, Some(date("2026-10-06")));
        assert!(store.replica().conflicts.is_empty());
        assert!(
            matches!(store.keep_current(id), Err(StoreError::NotFound(_))),
            "settled"
        );

        let (_dir, store, id) = conflict();
        store.keep_current(id).expect("keep");
        assert!(store.replica().conflicts.is_empty());
        assert_eq!(store.records().cycles[0].end, Some(date("2026-10-08")));
    }

    #[test]
    fn merging_writes_only_changes() {
        let (dir_a, dir_b) = (
            tempfile::tempdir().expect("a"),
            tempfile::tempdir().expect("b"),
        );
        let a = Store::open(dir_a.path(), test_device('a')).expect("open a");
        let b = Store::open(dir_b.path(), test_device('b')).expect("open b");
        a.add(new("2026-01-01", Some("2026-01-05")))
            .expect("add on a");
        b.add(new("2026-02-01", None)).expect("add on b");
        assert!(b.merge(&a.replica()).expect("merge into b"));
        assert!(a.merge(&b.replica()).expect("merge into a"));
        let revision = a.revision();
        assert!(!a.merge(&b.replica()).expect("again"));
        assert_eq!(a.revision(), revision, "no change, no new revision");
        assert_eq!(a.records(), b.records());
        assert_eq!(a.records().cycles.len(), 2);
        let reopened = Store::open(dir_b.path(), test_device('b')).expect("reopen");
        assert_eq!(reopened.records(), a.records());
        let mut bad = a.replica();
        bad.cycles.reverse();
        let error = b.merge(&bad).expect_err("unsorted");
        assert!(
            error.to_string().starts_with("received records:"),
            "{error}"
        );
    }
}
