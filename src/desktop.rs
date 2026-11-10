//! Import and export of the desktop application's `data.json` format.

use chrono::{NaiveDate, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::cycles::{Cycle, Records};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopData {
    pub cycles: Vec<DesktopCycle>,
    pub user_age: u8,
    #[serde(default)]
    pub last_saved: Option<String>,
    #[serde(default)]
    pub body_condition: Option<Value>,
    #[serde(default)]
    pub symptoms: Option<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopCycle {
    pub start_date: NaiveDate,
    #[serde(default, deserialize_with = "empty_date")]
    pub end_date: Option<NaiveDate>,
    #[serde(default)]
    pub length: Option<i64>,
    pub id: u64,
}

fn empty_date<'de, D>(deserializer: D) -> Result<Option<NaiveDate>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = Option::<String>::deserialize(deserializer)?;
    match value.as_deref() {
        None | Some("") => Ok(None),
        Some(text) => NaiveDate::parse_from_str(text, "%Y-%m-%d")
            .map(Some)
            .map_err(serde::de::Error::custom),
    }
}

pub fn import(data: DesktopData) -> Result<Records, String> {
    let mut cycles = Vec::with_capacity(data.cycles.len());
    for input in data.cycles {
        let cycle = Cycle {
            id: input.id,
            start: input.start_date,
            end: input.end_date,
        };
        if let Some(length) = input.length {
            let expected = cycle.length().ok_or_else(|| {
                format!(
                    "cycle {} (start {}): length is {length} but endDate is missing",
                    cycle.id, cycle.start
                )
            })?;
            if length != expected {
                return Err(format!(
                    "cycle {} (start {}): length is {length}, expected {expected}",
                    cycle.id, cycle.start
                ));
            }
        }
        cycles.push(cycle);
    }
    let mut records = Records {
        age: data.user_age,
        birth: None,
        cycles,
    };
    records.sort();
    records.validate()?;
    Ok(records)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Export<'a> {
    cycles: Vec<ExportCycle>,
    user_age: u8,
    body_condition: Value,
    last_saved: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportCycle {
    start_date: NaiveDate,
    end_date: String,
    length: Option<i64>,
    id: u64,
}

pub fn export(records: &Records) -> Result<Value, String> {
    let saved = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
    export_at(records, &saved)
}

fn export_at(records: &Records, saved: &str) -> Result<Value, String> {
    let cycles = records
        .cycles
        .iter()
        .map(|cycle| ExportCycle {
            start_date: cycle.start,
            end_date: cycle.end.map_or_else(String::new, |date| date.to_string()),
            length: cycle.length(),
            id: cycle.id,
        })
        .collect();
    serde_json::to_value(Export {
        cycles,
        user_age: records.age,
        body_condition: json!({"trackedItems": [], "records": {}}),
        last_saved: saved,
    })
    .map_err(|error| format!("cannot serialize desktop export: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exported_records_import_without_change() {
        let records = Records {
            age: 44,
            birth: None,
            cycles: vec![Cycle {
                id: 42,
                start: NaiveDate::from_ymd_opt(2026, 11, 5).expect("test date"),
                end: Some(NaiveDate::from_ymd_opt(2026, 11, 10).expect("test date")),
            }],
        };
        let value = export_at(&records, "2026-11-05T10:00:00.000Z").expect("export");
        let desktop: DesktopData = serde_json::from_value(value).expect("desktop JSON");
        assert_eq!(import(desktop).expect("import"), records);
    }

    #[test]
    fn rejects_wrong_length_and_unknown_keys() {
        let wrong = json!({"cycles": [{"startDate": "2026-11-05", "endDate": "2026-11-10",
            "length": 5, "id": 1}], "userAge": 44});
        let data: DesktopData = serde_json::from_value(wrong).expect("shape");
        assert!(import(data).unwrap_err().contains("expected 6"));
        let unknown = json!({"cycles": [], "userAge": 44, "other": true});
        assert!(serde_json::from_value::<DesktopData>(unknown).is_err());
    }
}
