use chrono::NaiveDate;
use serde::Deserialize;
use serde_json::Value;
use yueyun_ng::cycles::Cycle;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DesktopCycle {
    start_date: NaiveDate,
    end_date: String,
    id: u64,
}

#[derive(Deserialize)]
struct Case {
    index: usize,
    today: NaiveDate,
    cycles: Vec<DesktopCycle>,
    expected: Value,
}

fn field(case: usize, name: &str, actual: Value, expected: &Value) {
    assert_eq!(actual, expected[name], "parity case {case}, field {name}");
}

#[test]
fn rust_matches_desktop_javascript_for_all_synthetic_cases() {
    let cases: Vec<Case> = serde_json::from_str(include_str!("parity/cases.json"))
        .expect("valid generated parity fixture");
    assert!(cases.len() >= 200);
    for case in cases {
        let cycles: Vec<Cycle> = case
            .cycles
            .into_iter()
            .map(|cycle| Cycle {
                id: cycle.id,
                start: cycle.start_date,
                end: if cycle.end_date.is_empty() {
                    None
                } else {
                    Some(
                        NaiveDate::parse_from_str(&cycle.end_date, "%Y-%m-%d")
                            .expect("fixture end date"),
                    )
                },
            })
            .collect();
        field(
            case.index,
            "stats",
            serde_json::to_value(yueyun_ng::stats::calculate(&cycles)).expect("serialize stats"),
            &case.expected,
        );
        field(
            case.index,
            "prediction",
            serde_json::to_value(yueyun_ng::forecast::predict_next(&cycles))
                .expect("serialize prediction"),
            &case.expected,
        );
        field(
            case.index,
            "predictions",
            serde_json::to_value(yueyun_ng::forecast::predict_year(&cycles, case.today))
                .expect("serialize predictions"),
            &case.expected,
        );
        field(
            case.index,
            "phase",
            serde_json::to_value(yueyun_ng::phase::calculate(&cycles, case.today))
                .expect("serialize phase"),
            &case.expected,
        );
    }
}
