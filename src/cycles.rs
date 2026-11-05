//! Cycle records and their atomic YAML store.

use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

pub const RECORDS_FILE: &str = "records.yaml";
const DEFAULT_AGE: u8 = 44;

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

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Records {
    pub age: u8,
    #[serde(default)]
    pub cycles: Vec<Cycle>,
}

impl Default for Records {
    fn default() -> Self {
        Self {
            age: DEFAULT_AGE,
            cycles: Vec::new(),
        }
    }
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

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct Mutation {
    pub id: u64,
    pub records: Records,
}

pub struct Store {
    dir: PathBuf,
    records: Mutex<Records>,
}

impl Store {
    pub fn open(dir: &Path) -> std::result::Result<Self, String> {
        std::fs::create_dir_all(dir)
            .map_err(|error| format!("cannot create {}: {error}", dir.display()))?;
        let path = dir.join(RECORDS_FILE);
        let mut records = if path.exists() {
            let text = std::fs::read_to_string(&path)
                .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
            serde_yaml::from_str::<Records>(&text)
                .map_err(|error| format!("{}: {error}", path.display()))?
        } else {
            Records::default()
        };
        records.sort();
        records
            .validate()
            .map_err(|error| format!("{}: {error}", path.display()))?;
        Ok(Self {
            dir: dir.to_path_buf(),
            records: Mutex::new(records),
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Records> {
        self.records
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub fn records(&self) -> Records {
        self.lock().clone()
    }

    fn mutate(
        &self,
        change: impl FnOnce(&mut Records) -> StoreResult<u64>,
    ) -> StoreResult<Mutation> {
        let mut current = self.lock();
        let mut next = current.clone();
        let id = change(&mut next)?;
        next.sort();
        next.validate().map_err(StoreError::Invalid)?;
        self.write(&next)?;
        *current = next.clone();
        Ok(Mutation { id, records: next })
    }

    pub fn add(&self, new: NewCycle) -> StoreResult<Mutation> {
        self.mutate(|records| {
            let now = chrono::Utc::now().timestamp_millis();
            let mut id = u64::try_from(now).unwrap_or(0);
            while records.cycles.iter().any(|cycle| cycle.id == id) {
                id = id
                    .checked_add(1)
                    .ok_or_else(|| StoreError::Invalid("cannot allocate cycle id".to_string()))?;
            }
            records.cycles.push(Cycle {
                id,
                start: new.start,
                end: new.end,
            });
            Ok(id)
        })
    }

    pub fn update(&self, id: u64, new: NewCycle) -> StoreResult<Mutation> {
        self.mutate(|records| {
            let cycle = records
                .cycles
                .iter_mut()
                .find(|cycle| cycle.id == id)
                .ok_or_else(|| StoreError::NotFound(format!("cycle {id} not found")))?;
            cycle.start = new.start;
            cycle.end = new.end;
            Ok(id)
        })
    }

    pub fn delete(&self, id: u64) -> StoreResult<Mutation> {
        self.mutate(|records| {
            let before = records.cycles.len();
            records.cycles.retain(|cycle| cycle.id != id);
            if records.cycles.len() == before {
                return Err(StoreError::NotFound(format!("cycle {id} not found")));
            }
            Ok(id)
        })
    }

    pub fn replace(&self, mut records: Records) -> StoreResult<Records> {
        records.sort();
        records.validate().map_err(StoreError::Invalid)?;
        let mut current = self.lock();
        self.write(&records)?;
        *current = records.clone();
        Ok(records)
    }

    fn write(&self, records: &Records) -> StoreResult<()> {
        let yaml = serde_yaml::to_string(records)
            .map_err(|error| StoreError::Io(format!("cannot serialize records: {error}")))?;
        write_atomically(&self.dir.join(RECORDS_FILE), yaml.as_bytes())
    }
}

fn write_atomically(path: &Path, bytes: &[u8]) -> StoreResult<()> {
    let io =
        |error: std::io::Error| StoreError::Io(format!("cannot write {}: {error}", path.display()));
    let temporary = path.with_extension("tmp");
    let result = (|| {
        let mut file = std::fs::File::create(&temporary).map_err(io)?;
        file.write_all(bytes).map_err(io)?;
        file.sync_all().map_err(io)?;
        std::fs::rename(&temporary, path).map_err(io)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temporary);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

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

    #[test]
    fn yaml_rejects_unknown_keys() {
        let error = serde_yaml::from_str::<Records>("age: 44\ncycles: []\nextra: true\n")
            .expect_err("unknown key accepted");
        assert!(error.to_string().contains("unknown field"));
    }
}
