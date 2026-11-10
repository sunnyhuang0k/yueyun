//! HTTP contract exercised through the real router and a temporary store.

use std::sync::Arc;

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use axum::Router;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;
use yueyun_ng::cycles::Store;
use yueyun_ng::device::Device;
use yueyun_ng::server::router;

struct App {
    dir: tempfile::TempDir,
    router: Router,
}

impl App {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("temporary directory");
        let device = Device::open(dir.path()).expect("device");
        let store = Store::open(dir.path(), device.id()).expect("store");
        let router = router(Arc::new(store)).expect("router");
        Self { dir, router }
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
    let app = App::new();
    assert_eq!(
        app.json(Method::GET, "/api/records", None).await,
        json!({"age": 44, "cycles": []})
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
    let app = App::new();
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
    let app = App::new();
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
    let forecast = app
        .json(Method::GET, "/api/forecast?today=2026-11-10", None)
        .await;
    assert_eq!(forecast["predictions"][0]["cycle-number"], 1);
    let phases = app.json(Method::GET, "/api/phases", None).await;
    assert_eq!(phases.as_object().unwrap().len(), 4);
    assert_eq!(phases["menstruation"]["name"]["zh"], "月经期");
}

#[tokio::test]
async fn missing_or_invalid_today_is_400() {
    let app = App::new();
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
    let app = App::new();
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
async fn bad_desktop_documents_are_rejected_without_replacement() {
    let app = App::new();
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
    let app = App::new();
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
