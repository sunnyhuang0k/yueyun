//! HTTP API and embedded frontend.
//!
//! All JSON API field names are kebab-case. Errors are plain text: invalid
//! input is 400, missing cycle ids, devices and unknown `api/*` endpoints
//! are 404, and sync or pairing requests while sync could not start are
//! 503.
//!
//! | Method | Path | Request JSON | Response JSON (example) |
//! |---|---|---|---|
//! | GET | `api/revision` | – | `{"revision":"8301…-12"}`: changes whenever the records change (also by sync) |
//! | GET | `api/records` | – | `{"age":44,"cycles":[{"id":1,"start":"2026-11-05","end":"2026-11-10","length":6}],"conflicts":[{"id":1,"current":{"start":"2026-11-05","end":"2026-11-10","deleted":false,"at":1794330000000,"by":"Laptop"},"other":{…}}],"duplicates":[{"shown":{"id":1,"start":…,…},"hidden":{"id":2,…}}]}` |
//! | PUT | `api/birth` | `{"birth":"1982-05-14"}` (or `null`) | the records, as GET `api/records` (`"birth":"1982-05-14"`) |
//! | POST | `api/conflicts/{id}/keep` | – | as a cycle change: the current version stays, the notes go |
//! | POST | `api/conflicts/{id}/take` | `{"start":"2026-11-05","end":"2026-11-08","deleted":false}` (a noted version) | as a cycle change |
//! | POST | `api/cycles` | `{"start":"2026-11-05","end":null}` | `{"id":1,"records":{"age":44,"cycles":[…]}}` |
//! | PUT | `api/cycles/{id}` | `{"start":"2026-11-05","end":"2026-11-10"}` | `{"id":1,"records":{"age":44,"cycles":[…]}}` |
//! | DELETE | `api/cycles/{id}` | – | `{"id":1,"records":{"age":44,"cycles":[]}}` |
//! | GET | `api/today?today=YYYY-MM-DD` | – | `{"stats":null,"prediction":null,"phase":null,"stage":{"stage":"not-enough","cycles":0,"variable-pairs":0,"longest-gap":0,"since-last":0},"signs":[]}` (stage: `not-enough`, `no-change`, `early`, `late`, `post`; signs: `{"sign":"bleeding-after-menopause"\|"frequent-periods"\|"long-bleeding","days":N}`) |
//! | GET | `api/forecast?today=YYYY-MM-DD` | – | `{"stats":null,"predictions":null}` |
//! | GET | `api/phases` | – | `{"menstruation":{"emoji":"🩸","name":{"zh":"月经期","en":"Menstruation","fr":…},…},…}` |
//! | POST | `api/import` | desktop `data.json` object | `{"imported":2,"records":{"age":44,"cycles":[…]}}` |
//! | POST | `api/import/preview` | desktop `data.json` object | `{"last-saved":1794330000000,"imported":2,"current":3,"newer":true}`, nothing changed (newer: changes made here since would be lost) |
//! | GET | `api/export?today=YYYY-MM-DD` | – | desktop JSON attachment `{"cycles":[…],"userAge":44,…}` |
//! | GET | `api/settings` | – | `{"device":{"id":"9f…","name":"Redmi Note 7"},"relays":[],"sync":true,"relay-connected":true}` |
//! | PUT | `api/settings` | `{"name":"Redmi Note 7","relays":["https://relay.example.org"]}` | as GET |
//! | PUT | `api/settings/last-backup` | `{"date":"2026-12-25"}` | as GET `api/settings` (`"last-backup":"2026-12-25"`) |
//! | GET | `api/devices` | – | `[{"id":"9f…","name":"Laptop","last-seen":1794330000000,"error":null}]` |
//! | DELETE | `api/devices/{id}` | – | the remaining devices, as GET |
//! | POST | `api/devices/{id}/sync` | – | `{"outcome":"synced","changed":true}` or `{"outcome":"unreachable","detail":"…"}` |
//! | GET | `api/pairing` | – | `{"invitation":{"code":"YUEYUN1…","expires-at":1794330600000,"request":{"id":"9f…","name":"Laptop"}}}` (or `null`) |
//! | POST | `api/pairing` | – | a new invitation, as GET |
//! | DELETE | `api/pairing` | – | `{"invitation":null}` |
//! | GET | `api/pairing/qr.svg` | – | the invitation's code as a QR code (SVG) |
//! | POST | `api/pairing/answer` | `{"accept":true}` | `{"device":{"id":"9f…","name":"Laptop"}}` (404: nobody asks) |
//! | POST | `api/pairing/join` | `{"code":"YUEYUN1…"}` | `{"outcome":"paired","device":{…}}`, `{"outcome":"refused","refusal":"expired"}` (or `invalid`, `busy`, `refused`, `no-answer`), `{"outcome":"unreachable","detail":"…"}` |

mod devices;
mod static_files;

use std::sync::Arc;

use axum::extract::rejection::JsonRejection;
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, delete, get, post, put};
use axum::{Json, Router};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

use crate::app::App;
use crate::cycles::{Cycle, Mutation, NewCycle, Records, StoreError};
use crate::desktop::DesktopData;
use crate::replica::{Entry, Replica};
use crate::version::Stamp;

pub const MAX_IMPORT_BYTES: usize = 1024 * 1024;
/// Earliest date of birth accepted.
const MIN_BIRTH: NaiveDate = NaiveDate::from_ymd_opt(1900, 1, 1).expect("valid date");

#[derive(Clone)]
struct AppState {
    app: Arc<App>,
    phases: Arc<Phases>,
    /// Tells this run of the app from earlier ones.
    boot: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Localized {
    zh: String,
    en: String,
    fr: String,
}

impl Localized {
    fn texts(&self) -> [&str; 3] {
        [&self.zh, &self.en, &self.fr]
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct LocalizedList {
    zh: Vec<String>,
    en: Vec<String>,
    fr: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct PhaseKnowledge {
    emoji: String,
    name: Localized,
    description: Localized,
    hormone_info: Localized,
    symptoms: LocalizedList,
    /// Shown as « tips » (小贴士): the former precautions are merged in.
    relief: LocalizedList,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Phases {
    menstruation: PhaseKnowledge,
    follicular: PhaseKnowledge,
    ovulation: PhaseKnowledge,
    luteal: PhaseKnowledge,
}

impl Phases {
    fn load() -> Result<Self, String> {
        let phases: Self = serde_yaml::from_str(include_str!("../../data/phases.yaml"))
            .map_err(|error| format!("data/phases.yaml: {error}"))?;
        for (id, phase) in [
            ("menstruation", &phases.menstruation),
            ("follicular", &phases.follicular),
            ("ovulation", &phases.ovulation),
            ("luteal", &phases.luteal),
        ] {
            validate_phase(id, phase)?;
        }
        Ok(phases)
    }
}

fn validate_phase(id: &str, phase: &PhaseKnowledge) -> Result<(), String> {
    let text = [&phase.name, &phase.description, &phase.hormone_info]
        .into_iter()
        .flat_map(Localized::texts)
        .chain([phase.emoji.as_str()]);
    if text.into_iter().any(|value| value.trim().is_empty()) {
        return Err(format!("phase {id}: text must not be empty"));
    }
    for (name, list) in [("symptoms", &phase.symptoms), ("relief", &phase.relief)] {
        if list.zh.len() != list.en.len() || list.zh.len() != list.fr.len() {
            return Err(format!("phase {id}: {name} zh/en/fr lengths differ"));
        }
        if list.zh.is_empty()
            || list
                .zh
                .iter()
                .chain(&list.en)
                .chain(&list.fr)
                .any(|value| value.trim().is_empty())
        {
            return Err(format!("phase {id}: {name} contains empty text"));
        }
    }
    Ok(())
}

pub fn router(app: Arc<App>) -> Result<Router, String> {
    let state = AppState {
        app,
        phases: Arc::new(Phases::load()?),
        boot: rand::random(),
    };
    Ok(Router::new()
        .route("/api/records", get(get_records))
        .route("/api/revision", get(get_revision))
        .route("/api/cycles", post(add_cycle))
        .route("/api/cycles/{id}", put(update_cycle).delete(delete_cycle))
        .route("/api/birth", put(put_birth))
        .route("/api/conflicts/{id}/keep", post(keep_current))
        .route("/api/conflicts/{id}/take", post(take_other))
        .route("/api/today", get(get_today))
        .route("/api/forecast", get(get_forecast))
        .route("/api/phases", get(get_phases))
        .route(
            "/api/import",
            post(import_desktop).layer(DefaultBodyLimit::max(MAX_IMPORT_BYTES)),
        )
        .route(
            "/api/import/preview",
            post(preview_import).layer(DefaultBodyLimit::max(MAX_IMPORT_BYTES)),
        )
        .route("/api/export", get(export_desktop))
        .route(
            "/api/settings",
            get(devices::get_settings).put(devices::put_settings),
        )
        .route("/api/settings/last-backup", put(devices::put_last_backup))
        .route("/api/devices", get(devices::list))
        .route("/api/devices/{id}", delete(devices::unpair))
        .route("/api/devices/{id}/sync", post(devices::sync_now))
        .route(
            "/api/pairing",
            get(devices::get_invitation)
                .post(devices::invite)
                .delete(devices::cancel_invitation),
        )
        .route("/api/pairing/qr.svg", get(devices::invitation_qr))
        .route("/api/pairing/answer", post(devices::answer))
        .route("/api/pairing/join", post(devices::join))
        .route("/api/{*rest}", any(api_not_found))
        .fallback(static_files::handler)
        .with_state(state))
}

struct ApiError(StoreError);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = match &self.0 {
            StoreError::NotFound(_) => StatusCode::NOT_FOUND,
            StoreError::Invalid(_) => StatusCode::BAD_REQUEST,
            StoreError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        if status == StatusCode::INTERNAL_SERVER_ERROR {
            log::error!("{}", self.0);
        }
        (status, self.0.to_string()).into_response()
    }
}

type ApiResult<T> = Result<T, ApiError>;

fn invalid(message: impl Into<String>) -> ApiError {
    ApiError(StoreError::Invalid(message.into()))
}

fn json_body<T>(body: Result<Json<T>, JsonRejection>) -> ApiResult<T> {
    body.map(|Json(value)| value)
        .map_err(|error| invalid(error.body_text()))
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ApiCycle {
    id: u64,
    start: NaiveDate,
    end: Option<NaiveDate>,
    length: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ApiRecords {
    age: u8,
    /// The user's date of birth, if given (synced like the records).
    birth: Option<NaiveDate>,
    cycles: Vec<ApiCycle>,
    /// Cycles changed differently on two devices: the version kept and
    /// the other one, for the user to choose.
    conflicts: Vec<ApiConflict>,
    /// The same period recorded on two devices: one is shown, the other
    /// hidden until the user deletes one of them.
    duplicates: Vec<ApiDuplicate>,
}

/// One version of a cycle, as the user may choose it.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ApiVersion {
    start: NaiveDate,
    end: Option<NaiveDate>,
    deleted: bool,
    /// When it was made (milliseconds since the epoch), and on which
    /// device (its name; None if unknown to this device).
    at: Option<i64>,
    by: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ApiConflict {
    id: u64,
    current: ApiVersion,
    other: ApiVersion,
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ApiDuplicate {
    shown: ApiCycleVersion,
    hidden: ApiCycleVersion,
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ApiCycleVersion {
    id: u64,
    #[serde(flatten)]
    version: ApiVersion,
}

/// What the user sees of the records, notes included.
fn api_records(app: &App) -> ApiRecords {
    let replica = app.store.replica();
    let me = app.device_id();
    let my_name = app.settings.get().name;
    let peers = app.peers.list();
    let name = |stamp: Option<&Stamp>| -> (Option<i64>, Option<String>) {
        let Some(stamp) = stamp else {
            return (None, None);
        };
        let by = if stamp.by == me {
            Some(my_name.clone())
        } else {
            peers
                .iter()
                .find(|peer| peer.id == stamp.by)
                .map(|peer| peer.name.clone())
        };
        (Some(stamp.at), by)
    };
    let version = |entry: &Entry| {
        let (at, by) = name(entry.modified.as_ref());
        ApiVersion {
            start: entry.start,
            end: entry.end,
            deleted: entry.deleted,
            at,
            by,
        }
    };
    let conflicts = replica
        .conflicts
        .iter()
        .filter_map(|conflict| {
            let entry = replica.entry(conflict.id)?;
            let (at, by) = name(conflict.modified.as_ref());
            Some(ApiConflict {
                id: conflict.id,
                current: version(entry),
                other: ApiVersion {
                    start: conflict.start,
                    end: conflict.end,
                    deleted: conflict.deleted,
                    at,
                    by,
                },
            })
        })
        .collect();
    let records = replica.records();
    let duplicates = replica
        .hidden()
        .into_iter()
        .filter_map(|hidden| {
            let shown = records
                .cycles
                .iter()
                .find(|cycle| cycle.start == hidden.start)?;
            let shown = replica.entry(shown.id)?;
            Some(ApiDuplicate {
                shown: ApiCycleVersion {
                    id: shown.id,
                    version: version(shown),
                },
                hidden: ApiCycleVersion {
                    id: hidden.id,
                    version: version(hidden),
                },
            })
        })
        .collect();
    ApiRecords {
        age: records.age,
        birth: records.birth,
        cycles: records.cycles.iter().map(ApiCycle::from).collect(),
        conflicts,
        duplicates,
    }
}

impl From<&Cycle> for ApiCycle {
    fn from(cycle: &Cycle) -> Self {
        Self {
            id: cycle.id,
            start: cycle.start,
            end: cycle.end,
            length: cycle.length(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ApiMutation {
    id: u64,
    records: ApiRecords,
}

fn mutation(state: &AppState, mutation: Mutation) -> ApiMutation {
    ApiMutation {
        id: mutation.id,
        records: api_records(&state.app),
    }
}

async fn get_records(State(state): State<AppState>) -> Json<ApiRecords> {
    Json(api_records(&state.app))
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct Revision {
    revision: String,
}

/// Changes as the records change (here or by sync); differs after a
/// restart of the app.
async fn get_revision(State(state): State<AppState>) -> Json<Revision> {
    Json(Revision {
        revision: format!("{}-{}", state.boot, state.app.store.revision()),
    })
}

async fn add_cycle(
    State(state): State<AppState>,
    body: Result<Json<NewCycle>, JsonRejection>,
) -> ApiResult<Json<ApiMutation>> {
    let done = state.app.store.add(json_body(body)?).map_err(ApiError)?;
    Ok(Json(mutation(&state, done)))
}

async fn update_cycle(
    State(state): State<AppState>,
    Path(id): Path<u64>,
    body: Result<Json<NewCycle>, JsonRejection>,
) -> ApiResult<Json<ApiMutation>> {
    let done = state
        .app
        .store
        .update(id, json_body(body)?)
        .map_err(ApiError)?;
    Ok(Json(mutation(&state, done)))
}

async fn delete_cycle(
    State(state): State<AppState>,
    Path(id): Path<u64>,
) -> ApiResult<Json<ApiMutation>> {
    let done = state.app.store.delete(id).map_err(ApiError)?;
    Ok(Json(mutation(&state, done)))
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
struct Birth {
    birth: Option<NaiveDate>,
}

async fn put_birth(
    State(state): State<AppState>,
    body: Result<Json<Birth>, JsonRejection>,
) -> ApiResult<Json<ApiRecords>> {
    let birth = json_body(body)?.birth;
    if let Some(date) = birth {
        let today = chrono::Utc::now().date_naive();
        if date > today || date < MIN_BIRTH {
            return Err(invalid(format!("unlikely date of birth {date}")));
        }
    }
    state.app.store.set_birth(birth).map_err(ApiError)?;
    Ok(Json(api_records(&state.app)))
}

async fn keep_current(
    State(state): State<AppState>,
    Path(id): Path<u64>,
) -> ApiResult<Json<ApiMutation>> {
    let done = state.app.store.keep_current(id).map_err(ApiError)?;
    Ok(Json(mutation(&state, done)))
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
struct OtherVersion {
    start: NaiveDate,
    end: Option<NaiveDate>,
    deleted: bool,
}

async fn take_other(
    State(state): State<AppState>,
    Path(id): Path<u64>,
    body: Result<Json<OtherVersion>, JsonRejection>,
) -> ApiResult<Json<ApiMutation>> {
    let other = json_body(body)?;
    let cycle = NewCycle {
        start: other.start,
        end: other.end,
    };
    let done = state
        .app
        .store
        .take_other(id, cycle, other.deleted)
        .map_err(ApiError)?;
    Ok(Json(mutation(&state, done)))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TodayQuery {
    today: String,
}

fn today(query: TodayQuery) -> ApiResult<NaiveDate> {
    NaiveDate::parse_from_str(&query.today, "%Y-%m-%d").map_err(|_| {
        invalid(format!(
            "invalid today {:?}: expected YYYY-MM-DD",
            query.today
        ))
    })
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct TodayResponse {
    stats: Option<crate::stats::Stats>,
    prediction: Option<crate::forecast::Prediction>,
    phase: Option<crate::phase::CurrentPhase>,
    /// Where in the menopausal transition, from the records (not in the
    /// desktop app).
    stage: crate::stage::Stage,
    /// Bleeding patterns worth a doctor's opinion (not in the desktop app).
    signs: Vec<crate::signs::Sign>,
}

async fn get_today(
    State(state): State<AppState>,
    Query(query): Query<TodayQuery>,
) -> ApiResult<Json<TodayResponse>> {
    let today = today(query)?;
    let records = state.app.store.records();
    // One next period for the whole app: the forecast's (see `with_next_period`);
    // a period going on is menstruation until its end (see `with_period_going_on`).
    let first = crate::forecast::predict_year(&records.cycles, today)
        .and_then(|predictions| predictions.into_iter().next());
    let phase = crate::phase::calculate(&records.cycles, today).map(|phase| {
        let phase = phase.with_period_going_on();
        match &first {
            Some(first) => phase.with_next_period(first.date, today),
            None => phase,
        }
    });
    Ok(Json(TodayResponse {
        stats: crate::stats::calculate(&records.cycles),
        prediction: crate::forecast::predict_next(&records.cycles),
        phase,
        stage: crate::stage::judge(&records.cycles, today),
        signs: crate::signs::find(&records.cycles),
    }))
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ForecastResponse {
    stats: Option<crate::stats::Stats>,
    predictions: Option<Vec<crate::forecast::YearlyPrediction>>,
}

async fn get_forecast(
    State(state): State<AppState>,
    Query(query): Query<TodayQuery>,
) -> ApiResult<Json<ForecastResponse>> {
    let today = today(query)?;
    let records = state.app.store.records();
    Ok(Json(ForecastResponse {
        stats: crate::stats::calculate(&records.cycles),
        predictions: crate::forecast::predict_year(&records.cycles, today),
    }))
}

async fn get_phases(State(state): State<AppState>) -> Json<Phases> {
    Json((*state.phases).clone())
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ImportResponse {
    imported: usize,
    records: ApiRecords,
}

async fn import_desktop(
    State(state): State<AppState>,
    body: Result<Json<DesktopData>, JsonRejection>,
) -> ApiResult<Json<ImportResponse>> {
    let records = crate::desktop::import(json_body(body)?).map_err(invalid)?;
    let imported = records.cycles.len();
    state.app.store.replace(records).map_err(ApiError)?;
    Ok(Json(ImportResponse {
        imported,
        records: api_records(&state.app),
    }))
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct ImportPreview {
    /// When the file was made (milliseconds since the epoch), if it says so.
    last_saved: Option<i64>,
    imported: usize,
    current: usize,
    /// Records changed here (added, edited or deleted) after the backup
    /// was made, and not as in the backup: restoring loses these changes.
    newer: bool,
}

async fn preview_import(
    State(state): State<AppState>,
    body: Result<Json<DesktopData>, JsonRejection>,
) -> ApiResult<Json<ImportPreview>> {
    let data = json_body(body)?;
    let last_saved = data.last_saved.as_deref().and_then(saved_at);
    let backup = crate::desktop::import(data).map_err(invalid)?;
    Ok(Json(ImportPreview {
        last_saved,
        imported: backup.cycles.len(),
        current: state.app.store.records().cycles.len(),
        newer: last_saved.is_some_and(|at| changed_since(&state.app.store.replica(), &backup, at)),
    }))
}

/// `lastSaved` of a desktop file: with its time zone, or in local time.
fn saved_at(text: &str) -> Option<i64> {
    if let Ok(date) = chrono::DateTime::parse_from_rfc3339(text) {
        return Some(date.timestamp_millis());
    }
    let local: chrono::NaiveDateTime = text.parse().ok()?;
    let date = local.and_local_timezone(chrono::Local).earliest()?;
    Some(date.timestamp_millis())
}

/// Whether a cycle changed after `at` differs from its version in `backup`.
fn changed_since(replica: &Replica, backup: &Records, at: i64) -> bool {
    replica
        .cycles
        .iter()
        .filter(|entry| entry.modified.as_ref().is_some_and(|stamp| stamp.at > at))
        .any(|entry| {
            let here = (!entry.deleted).then(|| entry.cycle());
            let there = backup.cycles.iter().find(|cycle| cycle.id == entry.id);
            here.as_ref() != there
        })
}

async fn export_desktop(
    State(state): State<AppState>,
    Query(query): Query<TodayQuery>,
) -> ApiResult<Response> {
    let today = today(query)?;
    let mut records = state.app.store.records();
    // The desktop app keeps an age: the one of the date of birth, if given.
    if let Some(age) = records.birth.and_then(|birth| today.years_since(birth)) {
        records.age = u8::try_from(age).map_err(|_| invalid(format!("age {age} out of range")))?;
    }
    let value = crate::desktop::export(&records).map_err(invalid)?;
    let body = serde_json::to_vec(&value)
        .map_err(|error| invalid(format!("cannot serialize export: {error}")))?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/json".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"yueyun-{today}.json\""),
            ),
        ],
        body,
    )
        .into_response())
}

async fn api_not_found() -> (StatusCode, &'static str) {
    (StatusCode::NOT_FOUND, "unknown API endpoint")
}

pub async fn serve(listener: tokio::net::TcpListener, app: Arc<App>) -> Result<(), String> {
    let app = router(app)?;
    let bound = listener
        .local_addr()
        .map_err(|error| format!("cannot read bound address: {error}"))?;
    log::info!("listening on http://{bound}/");
    axum::serve(listener, app)
        .await
        .map_err(|error| format!("server error: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shipped_phases_are_complete_and_balanced() {
        Phases::load().expect("valid embedded phases");
    }

    #[test]
    fn a_missing_french_item_is_refused() {
        let mut phases = Phases::load().expect("valid embedded phases");
        phases.luteal.relief.fr.pop();
        let error = validate_phase("luteal", &phases.luteal).expect_err("refused");
        assert!(error.contains("lengths differ"), "{error}");
        phases.luteal.relief.fr.push(" ".into());
        assert!(validate_phase("luteal", &phases.luteal).is_err());
    }
}
