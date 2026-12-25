//! HTTP contract exercised through the real router and a temporary store.

use std::sync::Arc;

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use axum::Router;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;
use yueyun_ng::server::router;
use yueyun_ng::sync::Network;

struct App {
    dir: tempfile::TempDir,
    router: Router,
    app: Arc<yueyun_ng::app::App>,
}

impl App {
    async fn new() -> Self {
        let dir = tempfile::tempdir().expect("temporary directory");
        let app = Arc::new(yueyun_ng::app::App::open(dir.path()).expect("app"));
        app.start_sync(Network::LocalOnly).await;
        let router = router(Arc::clone(&app)).expect("router");
        Self { dir, router, app }
    }

    async fn request(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> (StatusCode, axum::http::HeaderMap, String) {
        let mut builder = Request::builder().method(method).uri(path);
        let body = if let Some(value) = body {
            builder = builder.header(header::CONTENT_TYPE, "application/json");
            Body::from(value.to_string())
        } else {
            Body::empty()
        };
        let response = self
            .router
            .clone()
            .oneshot(builder.body(body).expect("request"))
            .await
            .expect("response");
        let status = response.status();
        let headers = response.headers().clone();
        let bytes = response
            .into_body()
            .collect()
            .await
            .expect("body")
            .to_bytes();
        (
            status,
            headers,
            String::from_utf8_lossy(&bytes).into_owned(),
        )
    }

    async fn json(&self, method: Method, path: &str, body: Option<Value>) -> Value {
        let (status, _, text) = self.request(method, path, body).await;
        assert!(status.is_success(), "{status}: {text}");
        serde_json::from_str(&text).expect("JSON response")
    }
}

fn completed(start: &str, end: &str) -> Value {
    json!({"start": start, "end": end})
}

#[tokio::test]
async fn records_and_all_cycle_mutations_are_atomic_and_sorted() {
    let app = App::new().await;
    assert_eq!(
        app.json(Method::GET, "/api/records", None).await,
        json!({"age": 44, "birth": null, "cycles": [], "conflicts": [], "duplicates": []})
    );
    let older = app
        .json(
            Method::POST,
            "/api/cycles",
            Some(completed("2026-10-01", "2026-10-05")),
        )
        .await;
    let older_id = older["id"].as_u64().expect("id");
    let newer = app
        .json(
            Method::POST,
            "/api/cycles",
            Some(json!({"start": "2026-11-05", "end": null})),
        )
        .await;
    let newer_id = newer["id"].as_u64().expect("id");
    assert_ne!(older_id, newer_id);
    assert_eq!(newer["records"]["cycles"][0]["start"], "2026-11-05");
    assert_eq!(newer["records"]["cycles"][0]["length"], Value::Null);
    let updated = app
        .json(
            Method::PUT,
            &format!("/api/cycles/{newer_id}"),
            Some(completed("2026-11-05", "2026-11-10")),
        )
        .await;
    assert_eq!(updated["records"]["cycles"][0]["length"], 6);
    let deleted = app
        .json(Method::DELETE, &format!("/api/cycles/{older_id}"), None)
        .await;
    assert_eq!(deleted["records"]["cycles"].as_array().unwrap().len(), 1);
    assert!(app.dir.path().join("records.yaml").is_file());
    assert!(!app.dir.path().join("records.tmp").exists());
}

#[tokio::test]
async fn invalid_mutations_are_400_and_unknown_ids_are_404() {
    let app = App::new().await;
    let (status, _, text) = app
        .request(
            Method::POST,
            "/api/cycles",
            Some(completed("2026-11-10", "2026-11-05")),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(text.contains("before start"), "{text}");
    let (status, _, _) = app
        .request(
            Method::POST,
            "/api/cycles",
            Some(json!({"start": "2026-11-05", "colour": "red"})),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _, text) = app.request(Method::DELETE, "/api/cycles/999", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(text, "cycle 999 not found");
}

#[tokio::test]
async fn today_forecast_and_phases_routes_have_the_contract_shape() {
    let app = App::new().await;
    for (start, end) in [
        ("2026-11-01", "2026-11-05"),
        ("2026-10-04", "2026-10-09"),
        ("2026-09-06", "2026-09-10"),
        ("2026-08-09", "2026-08-13"),
    ] {
        app.json(Method::POST, "/api/cycles", Some(completed(start, end)))
            .await;
    }
    let today = app
        .json(Method::GET, "/api/today?today=2026-11-10", None)
        .await;
    assert_eq!(today["stats"]["avg-cycle-length"], 28);
    assert_eq!(today["phase"]["phase"], "follicular");
    assert!(today["prediction"]["date"].is_string());
    assert_eq!(today["signs"], serde_json::json!([]));
    // Today's next period is the forecast's first one, whatever "today".
    for day in ["2026-11-10", "2026-12-02", "2026-12-20"] {
        let today = app
            .json(Method::GET, &format!("/api/today?today={day}"), None)
            .await;
        let forecast = app
            .json(Method::GET, &format!("/api/forecast?today={day}"), None)
            .await;
        let next = forecast["predictions"][0]["date"].as_str().expect("date");
        assert_eq!(today["phase"]["next-period-date"], next, "{day}");
        let until = (chrono::NaiveDate::parse_from_str(next, "%Y-%m-%d").unwrap()
            - chrono::NaiveDate::parse_from_str(day, "%Y-%m-%d").unwrap())
        .num_days();
        assert_eq!(today["phase"]["days-until-next"], until, "{day}");
        assert_eq!(today["phase"]["is-late"], until < 0, "{day}");
    }
    app.json(
        Method::POST,
        "/api/cycles",
        Some(completed("2026-11-20", "2026-11-29")),
    )
    .await;
    let today = app
        .json(Method::GET, "/api/today?today=2026-11-30", None)
        .await;
    assert_eq!(
        today["signs"],
        serde_json::json!([
            {"sign": "frequent-periods", "days": 19},
            {"sign": "long-bleeding", "days": 10},
        ])
    );
    let forecast = app
        .json(Method::GET, "/api/forecast?today=2026-11-10", None)
        .await;
    assert_eq!(forecast["predictions"][0]["cycle-number"], 1);
    let phases = app.json(Method::GET, "/api/phases", None).await;
    assert_eq!(phases.as_object().unwrap().len(), 4);
    assert_eq!(phases["menstruation"]["name"]["zh"], "月经期");
    assert_eq!(phases["menstruation"]["name"]["fr"], "Phase menstruelle");
}

#[tokio::test]
async fn a_period_going_on_is_menstruation_on_today_until_it_ends() {
    let app = App::new().await;
    for (start, end) in [
        ("2026-10-04", "2026-10-08"),
        ("2026-09-06", "2026-09-10"),
        ("2026-08-09", "2026-08-13"),
    ] {
        app.json(Method::POST, "/api/cycles", Some(completed(start, end)))
            .await;
    }
    // Started on 11-01, not ended: day 7, past the 5-day average.
    let going = app
        .json(
            Method::POST,
            "/api/cycles",
            Some(json!({"start": "2026-11-01", "end": null})),
        )
        .await;
    let today = app
        .json(Method::GET, "/api/today?today=2026-11-07", None)
        .await;
    assert_eq!(today["phase"]["phase"], "menstruation");
    assert_eq!(today["phase"]["cycle-day"], 7);
    assert_eq!(today["phase"]["menstruation-end"], 7);
    assert_eq!(today["phase"]["is-ongoing-period"], true);
    // Its end recorded: the desktop calculation again.
    let id = going["id"].as_u64().expect("id");
    app.json(
        Method::PUT,
        &format!("/api/cycles/{id}"),
        Some(completed("2026-11-01", "2026-11-05")),
    )
    .await;
    let today = app
        .json(Method::GET, "/api/today?today=2026-11-07", None)
        .await;
    assert_eq!(today["phase"]["phase"], "follicular");
    assert_eq!(today["phase"]["menstruation-end"], 5);
}

#[tokio::test]
async fn missing_or_invalid_today_is_400() {
    let app = App::new().await;
    for path in [
        "/api/today",
        "/api/today?today=05-11-2026",
        "/api/forecast?today=2026-02-30",
        "/api/export",
    ] {
        let (status, _, _) = app.request(Method::GET, path, None).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{path}");
    }
}

#[tokio::test]
async fn desktop_import_replaces_records_and_export_is_an_attachment() {
    let app = App::new().await;
    let document = json!({
        "cycles": [
            {"startDate": "2026-11-05", "endDate": "2026-11-10", "length": 6, "id": 10},
            {"startDate": "2026-10-12", "endDate": "", "length": null, "id": 9}
        ],
        "userAge": 47,
        "lastSaved": "2026-11-05T10:00:00",
        "bodyCondition": {"trackedItems": ["spotting"], "records": {}},
        "symptoms": {}
    });
    let imported = app.json(Method::POST, "/api/import", Some(document)).await;
    assert_eq!(imported["imported"], 2);
    assert_eq!(imported["records"]["age"], 47);
    assert_eq!(
        app.json(Method::GET, "/api/records", None).await,
        imported["records"]
    );
    let (status, headers, text) = app
        .request(Method::GET, "/api/export?today=2026-11-05", None)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        headers[header::CONTENT_DISPOSITION],
        "attachment; filename=\"yueyun-2026-11-05.json\""
    );
    let exported: Value = serde_json::from_str(&text).expect("export JSON");
    assert_eq!(exported["cycles"][0]["length"], 6);
    assert_eq!(exported["cycles"][1]["endDate"], "");
    assert_eq!(
        exported["bodyCondition"],
        json!({"trackedItems": [], "records": {}})
    );
}

#[tokio::test]
async fn restore_preview_validates_without_changing_and_warns_about_newer_records() {
    let app = App::new().await;
    app.json(
        Method::POST,
        "/api/cycles",
        Some(json!({"start": "2026-12-20", "end": "2026-12-24"})),
    )
    .await;
    let mut backup = app
        .json(Method::GET, "/api/export?today=2026-12-25", None)
        .await;
    let cycles = backup["cycles"].take();
    let preview = |cycles: &Value, saved: Value| {
        let file = json!({"cycles": cycles, "userAge": 44, "lastSaved": saved});
        app.json(Method::POST, "/api/import/preview", Some(file))
    };
    // Recorded here after the backup, and not in it: it would be lost.
    let older = preview(&json!([]), json!("2020-01-01T10:00:00.000Z")).await;
    let at = 1_577_872_800_000_i64;
    assert_eq!(
        older,
        json!({"last-saved": at, "imported": 0, "current": 1, "newer": true})
    );
    // The same without a time zone: local time, still a date.
    let local = preview(&json!([]), json!("2020-01-01T10:00:00")).await;
    assert!(local["last-saved"].is_i64());
    assert_eq!(local["newer"], true);
    // Nothing to lose: the same record is in the file, or the file is newer.
    let same = preview(&cycles, json!("2020-01-01T10:00:00.000Z")).await;
    assert_eq!(
        (&same["imported"], &same["newer"]),
        (&json!(1), &json!(false))
    );
    let newer = preview(&json!([]), json!("2199-01-01T10:00:00.000Z")).await;
    assert_eq!(newer["newer"], false);
    let undated = preview(&json!([]), json!("some day")).await;
    assert_eq!(undated["last-saved"], Value::Null);
    assert_eq!(
        app.json(Method::GET, "/api/records", None).await["cycles"]
            .as_array()
            .map(Vec::len),
        Some(1),
        "a preview restores nothing"
    );
}

#[tokio::test]
async fn bad_desktop_documents_are_rejected_without_replacement() {
    let app = App::new().await;
    let bad = json!({"cycles": [{"startDate": "2026-11-05", "endDate": "2026-11-10",
        "length": 5, "id": 1}], "userAge": 44});
    let (status, _, text) = app.request(Method::POST, "/api/import", Some(bad)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(text.contains("expected 6"));
    let unknown = json!({"cycles": [], "userAge": 44, "secret": true});
    assert_eq!(
        app.request(Method::POST, "/api/import", Some(unknown))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        app.json(Method::GET, "/api/records", None).await["cycles"],
        json!([])
    );
}

#[tokio::test]
async fn unknown_api_is_404_while_other_paths_use_the_spa() {
    let app = App::new().await;
    let (status, _, text) = app.request(Method::GET, "/api/no-such-route", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(text, "unknown API endpoint");
    let (status, headers, text) = app.request(Method::GET, "/records", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers[header::CONTENT_TYPE], "text/html");
    // The SPA page is whatever is built (or the build.rs placeholder).
    let index = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/frontend/dist/index.html"
    ))
    .expect("frontend/dist/index.html exists (build.rs creates a placeholder)");
    assert_eq!(text, index);
}

#[tokio::test]
async fn settings_are_validated_and_kept() {
    let app = App::new().await;
    let settings = app.json(Method::GET, "/api/settings", None).await;
    assert_eq!(settings["device"]["id"].as_str().map(str::len), Some(64));
    assert!(!settings["device"]["name"]
        .as_str()
        .expect("name")
        .is_empty());
    assert_eq!(settings["relays"], json!([]));
    assert_eq!(settings["sync"], true);
    assert_eq!(settings["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(settings["last-backup"], Value::Null);
    let changed = json!({"name": "Phone", "relays": ["https://relay.example.org/"]});
    let saved = app.json(Method::PUT, "/api/settings", Some(changed)).await;
    assert_eq!(saved["device"]["name"], "Phone");
    assert_eq!(saved["relays"], json!(["https://relay.example.org/"]));
    let backed_up = app
        .json(
            Method::PUT,
            "/api/settings/last-backup",
            Some(json!({"date": "2026-12-25"})),
        )
        .await;
    assert_eq!(backed_up["last-backup"], "2026-12-25");
    assert!(app.dir.path().join("settings.yaml").is_file());
    for bad in [
        json!({"name": "", "relays": []}),
        json!({"name": "Phone", "relays": ["nonsense"]}),
        json!({"name": "Phone", "relays": [], "other": 1}),
    ] {
        let (status, _, text) = app.request(Method::PUT, "/api/settings", Some(bad)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{text}");
    }
    let kept = app.json(Method::GET, "/api/settings", None).await;
    assert_eq!(kept["device"]["name"], "Phone");
    assert_eq!(kept["last-backup"], "2026-12-25");
}

#[tokio::test]
async fn pairing_api_contract() {
    let app = App::new().await;
    assert_eq!(app.json(Method::GET, "/api/devices", None).await, json!([]));
    let none = app.json(Method::GET, "/api/pairing", None).await;
    assert_eq!(none, json!({"invitation": null}));
    let (status, _, _) = app.request(Method::GET, "/api/pairing/qr.svg", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let created = app.json(Method::POST, "/api/pairing", None).await;
    let code = created["invitation"]["code"]
        .as_str()
        .expect("code")
        .to_string();
    assert!(code.starts_with("YUEYUN1"));
    assert_eq!(created["invitation"]["request"], Value::Null);
    assert_eq!(app.json(Method::GET, "/api/pairing", None).await, created);
    let (status, headers, svg) = app.request(Method::GET, "/api/pairing/qr.svg", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers[header::CONTENT_TYPE], "image/svg+xml");
    assert!(svg.contains("<svg"));

    let (status, _, text) = app
        .request(
            Method::POST,
            "/api/pairing/answer",
            Some(json!({"accept": true})),
        )
        .await;
    assert_eq!(
        (status, text.as_str()),
        (StatusCode::NOT_FOUND, "no device is asking to pair")
    );
    let (status, _, text) = app
        .request(
            Method::POST,
            "/api/pairing/join",
            Some(json!({"code": code})),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(text.contains("own pairing code"), "{text}");
    let (status, _, _) = app
        .request(
            Method::POST,
            "/api/pairing/join",
            Some(json!({"code": "hello"})),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let cancelled = app.json(Method::DELETE, "/api/pairing", None).await;
    assert_eq!(cancelled, json!({"invitation": null}));
    let unknown = format!("/api/devices/{}", "a".repeat(64));
    let (status, _, _) = app.request(Method::DELETE, &unknown, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _, _) = app
        .request(Method::POST, &format!("{unknown}/sync"), None)
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _, _) = app.request(Method::DELETE, "/api/devices/xyz", None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn conflicts_and_duplicates_are_shown_and_settled() {
    let app = App::new().await;
    let id = app
        .json(
            Method::POST,
            "/api/cycles",
            Some(json!({"start": "2026-10-01", "end": null})),
        )
        .await["id"]
        .as_u64()
        .expect("id");
    // Another device (not paired here, so unnamed) gets it and edits it,
    // and records the November period too.
    let other_dir = tempfile::tempdir().expect("other");
    let other_key = yueyun_ng::device::Device::open(other_dir.path()).expect("device");
    let other = yueyun_ng::cycles::Store::open(other_dir.path(), other_key.id()).expect("store");
    other
        .merge(&app.app.store.replica())
        .expect("other gets it");
    let edit = |end: &str| yueyun_ng::cycles::NewCycle {
        start: chrono::NaiveDate::from_ymd_opt(2026, 10, 1).expect("date"),
        end: Some(end.parse().expect("date")),
    };
    other.update(id, edit("2026-10-06")).expect("edit there");
    let november = |end: Option<&str>| yueyun_ng::cycles::NewCycle {
        start: chrono::NaiveDate::from_ymd_opt(2026, 11, 2).expect("date"),
        end: end.map(|end| end.parse().expect("date")),
    };
    other
        .add(november(Some("2026-11-06")))
        .expect("november there");
    tokio::time::sleep(std::time::Duration::from_millis(5)).await;
    app.json(
        Method::PUT,
        &format!("/api/cycles/{id}"),
        Some(completed("2026-10-01", "2026-10-08")),
    )
    .await;
    app.json(
        Method::POST,
        "/api/cycles",
        Some(json!({"start": "2026-11-02", "end": null})),
    )
    .await;
    app.app.store.merge(&other.replica()).expect("merge");

    let records = app.json(Method::GET, "/api/records", None).await;
    assert_eq!(records["cycles"].as_array().map(Vec::len), Some(2));
    let conflict = &records["conflicts"][0];
    assert_eq!(conflict["id"], id);
    assert_eq!(conflict["current"]["end"], "2026-10-08");
    assert!(
        conflict["current"]["by"].is_string(),
        "this device is named"
    );
    assert_eq!(conflict["other"]["end"], "2026-10-06");
    assert_eq!(conflict["other"]["by"], Value::Null, "an unknown device");
    let duplicate = &records["duplicates"][0];
    assert_eq!(duplicate["shown"]["start"], "2026-11-02");
    assert_eq!(
        duplicate["shown"]["end"],
        Value::Null,
        "the newest is shown"
    );
    assert_eq!(duplicate["hidden"]["end"], "2026-11-06");

    // Take the other version; delete the hidden duplicate.
    let (status, _, _) = app
        .request(
            Method::POST,
            &format!("/api/conflicts/{id}/take"),
            Some(json!({"start": "2026-10-01", "end": "2026-10-07", "deleted": false})),
        )
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "not a noted version");
    let taken = app
        .json(
            Method::POST,
            &format!("/api/conflicts/{id}/take"),
            Some(json!({"start": "2026-10-01", "end": "2026-10-06", "deleted": false})),
        )
        .await;
    assert_eq!(taken["records"]["conflicts"], json!([]));
    assert_eq!(taken["records"]["cycles"][1]["end"], "2026-10-06");
    let hidden = duplicate["hidden"]["id"].as_u64().expect("hidden id");
    let left = app
        .json(Method::DELETE, &format!("/api/cycles/{hidden}"), None)
        .await;
    assert_eq!(left["records"]["duplicates"], json!([]));
    let (status, _, _) = app
        .request(Method::POST, &format!("/api/conflicts/{id}/keep"), None)
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "nothing left to settle");
}

#[tokio::test]
async fn the_date_of_birth_is_kept_and_gives_the_exported_age() {
    let app = App::new().await;
    let records = app
        .json(
            Method::PUT,
            "/api/birth",
            Some(json!({"birth": "1982-05-14"})),
        )
        .await;
    assert_eq!(records["birth"], "1982-05-14");
    assert_eq!(
        app.json(Method::GET, "/api/records", None).await["birth"],
        "1982-05-14"
    );
    let (_, _, text) = app
        .request(Method::GET, "/api/export?today=2026-11-10", None)
        .await;
    let exported: Value = serde_json::from_str(&text).expect("json");
    assert_eq!(exported["userAge"], 44);
    for bad in [
        json!({"birth": "2999-01-01"}),
        json!({"birth": "1800-01-01"}),
        json!({"birth": "x"}),
    ] {
        let (status, _, _) = app.request(Method::PUT, "/api/birth", Some(bad)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
    let cleared = app
        .json(Method::PUT, "/api/birth", Some(json!({"birth": null})))
        .await;
    assert_eq!(cleared["birth"], Value::Null);
}
