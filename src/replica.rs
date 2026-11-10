//! The records as stored on one device, made to be merged with the copy of
//! another device.
//!
//! Every cycle ever known is kept, deleted ones as tombstones (so a
//! deletion travels instead of the cycle coming back), each with its
//! version and stamp (see `version`).  Merging two replicas gives the same
//! result in any order and any number of times:
//!
//! - per cycle, a change made knowing the other wins;
//! - two concurrent different changes: the newest wins, and the other is
//!   kept as a conflict note so the user can take it back;
//! - two live cycles starting the same day (added on two devices): the
//!   most recently changed is shown, the other is hidden until the user
//!   deletes one of them.
//!
//! Conflict notes travel with the records, so the user sees them on every
//! device; one disappears once its cycle is changed again after the
//! conflict, on any device.  The age follows the same rules, without
//! notes.

use std::collections::{BTreeMap, HashSet};

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

use crate::cycles::{Cycle, Records};
use crate::version::{Causality, DeviceId, Stamp, Version};

pub const DEFAULT_AGE: u8 = 44;

/// A cycle as stored: live or deleted, with its version.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Entry {
    pub id: u64,
    pub start: NaiveDate,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<NaiveDate>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub deleted: bool,
    #[serde(default, skip_serializing_if = "Version::is_empty")]
    pub version: Version,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modified: Option<Stamp>,
}

type Content = (NaiveDate, Option<NaiveDate>, bool);

impl Entry {
    fn content(&self) -> Content {
        (self.start, self.end, self.deleted)
    }

    /// Order among concurrent versions: newest change first, then content
    /// (any fixed order will do, all devices must pick the same).
    fn rank(&self) -> (Option<&Stamp>, Content) {
        (self.modified.as_ref(), self.content())
    }

    pub fn cycle(&self) -> Cycle {
        Cycle {
            id: self.id,
            start: self.start,
            end: self.end,
        }
    }
}

/// The version of a cycle that lost against a concurrent change.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Conflict {
    pub id: u64,
    pub start: NaiveDate,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<NaiveDate>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub deleted: bool,
    /// When and where the losing version was made.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modified: Option<Stamp>,
    /// The cycle's version when the conflict was found.
    pub version: Version,
}

impl Conflict {
    fn lost(entry: &Entry, version: Version) -> Self {
        Self {
            id: entry.id,
            start: entry.start,
            end: entry.end,
            deleted: entry.deleted,
            modified: entry.modified.clone(),
            version,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Replica {
    pub age: u8,
    #[serde(default, skip_serializing_if = "Version::is_empty")]
    pub age_version: Version,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub age_modified: Option<Stamp>,
    /// The user's date of birth, when given (her age follows from it).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub birth: Option<NaiveDate>,
    #[serde(default, skip_serializing_if = "Version::is_empty")]
    pub birth_version: Version,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub birth_modified: Option<Stamp>,
    #[serde(default)]
    pub cycles: Vec<Entry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub conflicts: Vec<Conflict>,
}

impl Default for Replica {
    /// Nothing recorded yet; the default age is unversioned, so any age
    /// set on a device wins over it.
    fn default() -> Self {
        Self {
            age: DEFAULT_AGE,
            age_version: Version::default(),
            age_modified: None,
            birth: None,
            birth_version: Version::default(),
            birth_modified: None,
            cycles: Vec::new(),
            conflicts: Vec::new(),
        }
    }
}

/// The result of merging one cycle.
fn merge_entry(mine: &Entry, theirs: &Entry) -> (Entry, Option<Conflict>) {
    match mine.version.compare(&theirs.version) {
        Causality::After => (mine.clone(), None),
        Causality::Before => (theirs.clone(), None),
        Causality::Same | Causality::Concurrent => {
            let version = mine.version.merged(&theirs.version);
            if mine.content() == theirs.content() {
                let modified = mine.modified.clone().max(theirs.modified.clone());
                let merged = Entry {
                    version,
                    modified,
                    ..mine.clone()
                };
                return (merged, None);
            }
            let (winner, loser) = if mine.rank() >= theirs.rank() {
                (mine, theirs)
            } else {
                (theirs, mine)
            };
            let conflict = Conflict::lost(loser, version.clone());
            let merged = Entry {
                version,
                ..winner.clone()
            };
            (merged, Some(conflict))
        }
    }
}

impl Replica {
    /// Written before versions existed: nothing carries a version.
    pub fn is_legacy(&self) -> bool {
        self.age_version.is_empty()
            && self.age_modified.is_none()
            && self
                .cycles
                .iter()
                .all(|entry| entry.version.is_empty() && entry.modified.is_none())
    }

    /// Make a legacy replica's content this device's first version of it.
    pub fn adopt(&mut self, by: &DeviceId, now: i64) {
        assert!(self.is_legacy(), "only legacy records are adopted");
        self.age_version = self.age_version.bumped(by);
        self.age_modified = Some(Stamp::after(None, by, now));
        for entry in &mut self.cycles {
            entry.version = entry.version.bumped(by);
            entry.modified = Some(Stamp::after(None, by, now));
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        self.age_version.validate()?;
        self.birth_version.validate()?;
        let mut ids = HashSet::new();
        for entry in &self.cycles {
            if !ids.insert(entry.id) {
                return Err(format!("duplicate cycle id {}", entry.id));
            }
            check_dates(entry.id, entry.start, entry.end)?;
            entry
                .version
                .validate()
                .map_err(|error| format!("cycle {}: {error}", entry.id))?;
        }
        if !self
            .cycles
            .windows(2)
            .all(|pair| sort_key(&pair[0]) < sort_key(&pair[1]))
        {
            return Err("cycles must be sorted newest-first by start, then by id".to_string());
        }
        for conflict in &self.conflicts {
            if !ids.contains(&conflict.id) {
                return Err(format!("conflict on unknown cycle {}", conflict.id));
            }
            check_dates(conflict.id, conflict.start, conflict.end)?;
            conflict.version.validate()?;
        }
        Ok(())
    }

    pub fn sort(&mut self) {
        self.cycles.sort_by_key(sort_key);
    }

    pub fn entry(&self, id: u64) -> Option<&Entry> {
        self.cycles.iter().find(|entry| entry.id == id)
    }

    /// Whether a live cycle other than `except` starts on `start`.
    pub fn start_taken(&self, start: NaiveDate, except: Option<u64>) -> bool {
        self.cycles
            .iter()
            .any(|entry| !entry.deleted && entry.start == start && Some(entry.id) != except)
    }

    /// Of the live cycles starting the same day, the one shown.
    fn shown(&self) -> BTreeMap<NaiveDate, &Entry> {
        let mut shown: BTreeMap<NaiveDate, &Entry> = BTreeMap::new();
        for entry in self.cycles.iter().filter(|entry| !entry.deleted) {
            let current = shown.entry(entry.start).or_insert(entry);
            if (entry.modified.as_ref(), entry.id) > (current.modified.as_ref(), current.id) {
                *current = entry;
            }
        }
        shown
    }

    /// What the user sees: the live cycles, newest first, one per start.
    pub fn records(&self) -> Records {
        let cycles = self
            .shown()
            .values()
            .rev()
            .map(|entry| entry.cycle())
            .collect();
        Records {
            age: self.age,
            birth: self.birth,
            cycles,
        }
    }

    /// Live cycles hidden behind a more recent one starting the same day.
    pub fn hidden(&self) -> Vec<&Entry> {
        let shown: HashSet<u64> = self.shown().values().map(|entry| entry.id).collect();
        self.cycles
            .iter()
            .filter(|entry| !entry.deleted && !shown.contains(&entry.id))
            .collect()
    }

    /// A change made on this device: a new cycle, or new content for one.
    pub fn edit(&mut self, by: &DeviceId, now: i64, cycle: Cycle, deleted: bool) {
        match self.cycles.iter_mut().find(|entry| entry.id == cycle.id) {
            Some(entry) => {
                entry.start = cycle.start;
                entry.end = cycle.end;
                entry.deleted = deleted;
                entry.version = entry.version.bumped(by);
                entry.modified = Some(Stamp::after(entry.modified.as_ref(), by, now));
            }
            None => self.cycles.push(Entry {
                id: cycle.id,
                start: cycle.start,
                end: cycle.end,
                deleted,
                version: Version::default().bumped(by),
                modified: Some(Stamp::after(None, by, now)),
            }),
        }
        self.sort();
        self.settle_conflicts();
    }

    pub fn set_birth(&mut self, by: &DeviceId, now: i64, birth: Option<NaiveDate>) {
        self.birth = birth;
        self.birth_version = self.birth_version.bumped(by);
        self.birth_modified = Some(Stamp::after(self.birth_modified.as_ref(), by, now));
    }

    pub fn set_age(&mut self, by: &DeviceId, now: i64, age: u8) {
        self.age = age;
        self.age_version = self.age_version.bumped(by);
        self.age_modified = Some(Stamp::after(self.age_modified.as_ref(), by, now));
    }

    /// Take in another device's replica.
    pub fn merge(&mut self, theirs: &Replica) {
        self.merge_age(theirs);
        merge_value(
            (
                &mut self.birth,
                &mut self.birth_version,
                &mut self.birth_modified,
            ),
            (&theirs.birth, &theirs.birth_version, &theirs.birth_modified),
        );
        self.conflicts.extend(theirs.conflicts.iter().cloned());
        for their_entry in &theirs.cycles {
            match self
                .cycles
                .iter()
                .position(|entry| entry.id == their_entry.id)
            {
                None => self.cycles.push(their_entry.clone()),
                Some(index) => {
                    let (merged, conflict) = merge_entry(&self.cycles[index], their_entry);
                    self.cycles[index] = merged;
                    self.conflicts.extend(conflict);
                }
            }
        }
        self.sort();
        self.settle_conflicts();
    }

    fn merge_age(&mut self, theirs: &Replica) {
        match self.age_version.compare(&theirs.age_version) {
            Causality::After => {}
            Causality::Before => {
                self.age = theirs.age;
                self.age_version = theirs.age_version.clone();
                self.age_modified = theirs.age_modified.clone();
            }
            Causality::Same | Causality::Concurrent => {
                let mine = (self.age_modified.clone(), self.age);
                let their = (theirs.age_modified.clone(), theirs.age);
                (self.age_modified, self.age) = mine.max(their);
                self.age_version = self.age_version.merged(&theirs.age_version);
            }
        }
    }

    /// Drop the notes of cycles changed again since their conflict.
    fn settle_conflicts(&mut self) {
        let versions: BTreeMap<u64, &Version> = self
            .cycles
            .iter()
            .map(|entry| (entry.id, &entry.version))
            .collect();
        self.conflicts.retain(|conflict| {
            versions
                .get(&conflict.id)
                .is_some_and(|version| version.compare(&conflict.version) != Causality::After)
        });
        self.conflicts.sort();
        self.conflicts.dedup();
    }
}

/// Merge one versioned value (like the age): causal first, then newest.
fn merge_value<T: Clone + Ord>(
    mine: (&mut T, &mut Version, &mut Option<Stamp>),
    theirs: (&T, &Version, &Option<Stamp>),
) {
    let (value, version, modified) = mine;
    match version.compare(theirs.1) {
        Causality::After => {}
        Causality::Before => {
            *value = theirs.0.clone();
            *version = theirs.1.clone();
            *modified = theirs.2.clone();
        }
        Causality::Same | Causality::Concurrent => {
            let newest =
                (modified.clone(), value.clone()).max((theirs.2.clone(), theirs.0.clone()));
            (*modified, *value) = newest;
            *version = version.merged(theirs.1);
        }
    }
}

fn sort_key(entry: &Entry) -> (std::cmp::Reverse<NaiveDate>, u64) {
    (std::cmp::Reverse(entry.start), entry.id)
}

fn check_dates(id: u64, start: NaiveDate, end: Option<NaiveDate>) -> Result<(), String> {
    match end {
        Some(end) if end < start => Err(format!("cycle {id}: end {end} is before start {start}")),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use rand::rngs::StdRng;
    use rand::{RngExt, SeedableRng};

    use super::*;
    use crate::version::test_device;

    fn day(n: i64) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 1, 1).expect("test date") + chrono::Duration::days(n)
    }

    fn cycle(id: u64, start: i64, end: Option<i64>) -> Cycle {
        Cycle {
            id,
            start: day(start),
            end: end.map(day),
        }
    }

    /// `a` merged with `b`, without changing either.
    fn merged(a: &Replica, b: &Replica) -> Replica {
        let mut result = a.clone();
        result.merge(b);
        result
    }

    #[test]
    fn legacy_records_parse_and_are_adopted() {
        let yaml = "age: 47\ncycles:\n- id: 2\n  start: 2026-02-01\n- id: 1\n  start: 2026-01-01\n  end: 2026-01-05\n";
        let mut replica: Replica = serde_yaml::from_str(yaml).expect("legacy YAML");
        replica.validate().expect("valid");
        assert!(replica.is_legacy());
        assert_eq!(replica.records().cycles.len(), 2);
        let a = test_device('a');
        replica.adopt(&a, 1_000);
        assert!(!replica.is_legacy());
        assert_eq!(replica.cycles[0].version, Version::default().bumped(&a));
        assert_eq!(
            replica.age_modified.as_ref().map(|stamp| stamp.at),
            Some(1_000)
        );
        let back: Replica =
            serde_yaml::from_str(&serde_yaml::to_string(&replica).expect("yaml")).expect("parse");
        assert_eq!(back, replica);
    }

    #[test]
    fn rejects_unknown_keys_and_bad_entries() {
        let unknown = serde_yaml::from_str::<Replica>("age: 44\ncycles: []\nextra: true\n");
        assert!(unknown
            .expect_err("accepted")
            .to_string()
            .contains("unknown field"));
        let mut replica = Replica::default();
        let a = test_device('a');
        replica.edit(&a, 1, cycle(1, 5, Some(9)), false);
        replica.cycles[0].end = Some(day(1));
        assert!(replica.validate().unwrap_err().contains("before start"));
        replica.cycles[0].end = None;
        replica.cycles.push(replica.cycles[0].clone());
        assert!(replica
            .validate()
            .unwrap_err()
            .contains("duplicate cycle id"));
    }

    #[test]
    fn independent_changes_meet() {
        let (a, b) = (test_device('a'), test_device('b'));
        let mut on_a = Replica::default();
        on_a.edit(&a, 10, cycle(1, 0, Some(4)), false);
        let mut on_b = merged(&Replica::default(), &on_a);
        on_b.edit(&b, 20, cycle(2, 30, None), false);
        on_a.edit(&a, 30, cycle(1, 0, Some(5)), false);
        on_a.set_age(&a, 31, 47);
        let (ab, ba) = (merged(&on_a, &on_b), merged(&on_b, &on_a));
        assert_eq!(ab, ba);
        assert!(ab.conflicts.is_empty());
        assert_eq!(
            ab.records().cycles,
            vec![cycle(2, 30, None), cycle(1, 0, Some(5))]
        );
        assert_eq!(ab.records().age, 47);
        assert_eq!(merged(&ab, &on_a), ab, "merging again changes nothing");
    }

    #[test]
    fn a_deletion_travels_and_does_not_come_back() {
        let (a, b) = (test_device('a'), test_device('b'));
        let mut on_a = Replica::default();
        on_a.edit(&a, 10, cycle(1, 0, Some(4)), false);
        let on_b = merged(&Replica::default(), &on_a);
        on_a.edit(&a, 20, cycle(1, 0, Some(4)), true);
        assert!(on_a.records().cycles.is_empty());
        let on_b = merged(&on_b, &on_a);
        assert!(on_b.records().cycles.is_empty());
        assert_eq!(merged(&on_a, &on_b), on_a);
        let _ = b;
    }

    #[test]
    fn concurrent_changes_keep_the_newest_and_note_the_other() {
        let (a, b) = (test_device('a'), test_device('b'));
        let mut on_a = Replica::default();
        on_a.edit(&a, 10, cycle(1, 0, None), false);
        let mut on_b = merged(&Replica::default(), &on_a);
        on_a.edit(&a, 20, cycle(1, 0, Some(4)), false);
        on_b.edit(&b, 30, cycle(1, 0, Some(6)), false);
        let (ab, ba) = (merged(&on_a, &on_b), merged(&on_b, &on_a));
        assert_eq!(ab, ba, "both devices end up the same, notes included");
        assert_eq!(ab.records().cycles, vec![cycle(1, 0, Some(6))]);
        assert_eq!(ab.conflicts.len(), 1);
        let note = &ab.conflicts[0];
        assert_eq!((note.id, note.end, note.deleted), (1, Some(day(4)), false));
        assert_eq!(
            note.modified.as_ref().map(|stamp| (stamp.at, &stamp.by)),
            Some((20, &a))
        );
        assert_eq!(merged(&ab, &on_a), ab, "the note is not repeated");
        // The user keeps one version on A: the note goes, here and on B.
        let mut on_a = ab.clone();
        on_a.edit(&a, 40, cycle(1, 0, Some(4)), false);
        assert!(on_a.conflicts.is_empty());
        let on_b = merged(&ba, &on_a);
        assert!(on_b.conflicts.is_empty());
        assert_eq!(on_b.records().cycles, vec![cycle(1, 0, Some(4))]);
    }

    #[test]
    fn the_same_change_on_both_sides_is_no_conflict() {
        let (a, b) = (test_device('a'), test_device('b'));
        let mut on_a = Replica::default();
        on_a.edit(&a, 10, cycle(1, 0, Some(4)), false);
        let mut on_b = Replica::default();
        on_b.edit(&b, 20, cycle(1, 0, Some(4)), false);
        let ab = merged(&on_a, &on_b);
        assert!(ab.conflicts.is_empty());
        assert_eq!(ab, merged(&on_b, &on_a));
        assert_eq!(
            ab.cycles[0].version,
            on_a.cycles[0].version.merged(&on_b.cycles[0].version)
        );
    }

    #[test]
    fn a_period_entered_on_two_devices_shows_once() {
        let (a, b) = (test_device('a'), test_device('b'));
        let mut on_a = Replica::default();
        on_a.edit(&a, 10, cycle(1, 0, Some(4)), false);
        let mut on_b = Replica::default();
        on_b.edit(&b, 20, cycle(2, 0, Some(5)), false);
        let ab = merged(&on_a, &on_b);
        assert_eq!(ab, merged(&on_b, &on_a));
        assert_eq!(ab.records().cycles, vec![cycle(2, 0, Some(5))]);
        ab.records().validate().expect("one cycle per start");
        assert_eq!(
            ab.hidden().iter().map(|entry| entry.id).collect::<Vec<_>>(),
            vec![1]
        );
        assert!(
            ab.start_taken(day(0), Some(2)),
            "a new cycle cannot take that day"
        );
        let mut resolved = ab.clone();
        resolved.edit(&a, 30, cycle(2, 0, Some(5)), true);
        assert_eq!(resolved.records().cycles, vec![cycle(1, 0, Some(4))]);
        assert!(resolved.hidden().is_empty());
    }

    #[test]
    fn the_date_of_birth_travels_and_the_newest_wins() {
        let (a, b) = (test_device('a'), test_device('b'));
        let (mut on_a, mut on_b) = (Replica::default(), Replica::default());
        on_a.set_birth(&a, 10, Some(day(-15_000)));
        let mut on_b2 = merged(&on_b, &on_a);
        assert_eq!(on_b2.records().birth, Some(day(-15_000)));
        on_b2.set_birth(&b, 20, Some(day(-15_100)));
        assert_eq!(
            merged(&on_a, &on_b2).birth,
            Some(day(-15_100)),
            "a later change wins"
        );
        on_b.set_birth(&b, 5, Some(day(-14_000)));
        assert_eq!(merged(&on_a, &on_b), merged(&on_b, &on_a));
        assert_eq!(
            merged(&on_a, &on_b).birth,
            Some(day(-15_000)),
            "concurrent: newest"
        );
    }

    #[test]
    fn concurrent_ages_take_the_newest() {
        let (a, b) = (test_device('a'), test_device('b'));
        let (mut on_a, mut on_b) = (Replica::default(), Replica::default());
        on_a.set_age(&a, 10, 46);
        on_b.set_age(&b, 20, 45);
        assert_eq!(merged(&on_a, &on_b).age, 45);
        assert_eq!(merged(&on_b, &on_a), merged(&on_a, &on_b));
        assert_eq!(
            merged(&Replica::default(), &on_a).age,
            46,
            "a set age beats the default"
        );
        assert_eq!(merged(&on_a, &Replica::default()).age, 46);
    }

    /// Random changes on three devices, random merges, then everyone meets:
    /// all end up with the same records, valid at every step.
    #[test]
    fn random_histories_converge() {
        let devices = [test_device('a'), test_device('b'), test_device('c')];
        let (mut conflicts, mut hidden, mut tombstones) = (0, 0, 0);
        for seed in 0..300 {
            let mut rng = StdRng::seed_from_u64(seed);
            let mut replicas = vec![Replica::default(); devices.len()];
            for step in 0..40 {
                let now = step * 10 + rng.random_range(0..10);
                let d = rng.random_range(0..devices.len());
                if rng.random_bool(0.3) {
                    let other = rng.random_range(0..devices.len());
                    let theirs = replicas[other].clone();
                    replicas[d].merge(&theirs);
                } else {
                    let id = rng.random_range(1..6);
                    let start = rng.random_range(0..8) * 30;
                    let replica = &mut replicas[d];
                    let live = replica.entry(id).filter(|entry| !entry.deleted).cloned();
                    if let Some(entry) = live.filter(|_| rng.random_bool(0.3)) {
                        replica.edit(&devices[d], now, entry.cycle(), true);
                    } else if !replica.start_taken(day(start), Some(id)) {
                        let end = rng.random_bool(0.5).then(|| start + rng.random_range(0..7));
                        replica.edit(&devices[d], now, cycle(id, start, end), false);
                    } else if rng.random_bool(0.2) {
                        replica.set_age(&devices[d], now, rng.random_range(40..55));
                    } else if rng.random_bool(0.1) {
                        let birth = day(-rng.random_range(14_000..20_000));
                        replica.set_birth(&devices[d], now, Some(birth));
                    }
                }
                let replica = &replicas[d];
                replica
                    .validate()
                    .unwrap_or_else(|error| panic!("seed {seed}: {error}"));
                replica
                    .records()
                    .validate()
                    .unwrap_or_else(|error| panic!("seed {seed}: {error}"));
            }
            let mut everything = Replica::default();
            for replica in &replicas {
                everything.merge(replica);
            }
            for (index, replica) in replicas.iter_mut().enumerate() {
                replica.merge(&everything);
                assert_eq!(replica, &everything, "seed {seed}, device {index}");
            }
            let (x, y) = (&replicas[0], &replicas[1]);
            assert_eq!(merged(x, y), merged(y, x), "seed {seed}");
            conflicts += replicas.iter().map(|r| r.conflicts.len()).sum::<usize>();
            hidden += everything.hidden().len();
            tombstones += everything.cycles.iter().filter(|e| e.deleted).count();
        }
        // The histories did go through the hard cases.
        assert!(
            conflicts > 100 && hidden > 100 && tombstones > 100,
            "{conflicts} {hidden} {tombstones}"
        );
    }
}
