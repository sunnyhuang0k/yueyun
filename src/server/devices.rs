//! Settings, paired devices and pairing (see the table in `server`).

use std::sync::Arc;

use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

use super::AppState;
use crate::sync::pairing::{DeviceView, InvitationView, JoinOutcome};
use crate::sync::{PeerStatus, Syncer};
use crate::version::DeviceId;

type Failure = (StatusCode, String);
type Answer<T> = Result<Json<T>, Failure>;

fn bad_request(message: impl Into<String>) -> Failure {
    (StatusCode::BAD_REQUEST, message.into())
}

fn internal(message: String) -> Failure {
    log::error!("{message}");
    (StatusCode::INTERNAL_SERVER_ERROR, message)
}

fn body<T>(body: Result<Json<T>, JsonRejection>) -> Result<T, Failure> {
    body.map(|Json(value)| value)
        .map_err(|error| bad_request(error.body_text()))
}

fn syncer(state: &AppState) -> Result<&Arc<Syncer>, Failure> {
    state.app.syncer().ok_or_else(|| {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            "sync could not start on this device".to_string(),
        )
    })
}

fn device_id(id: String) -> Result<DeviceId, Failure> {
    DeviceId::try_from(id).map_err(bad_request)
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(super) struct SettingsView {
    device: DeviceView,
    relays: Vec<String>,
    /// Whether sync runs on this device.
    sync: bool,
    relay_connected: bool,
    /// The program's version, shown in About.
    version: &'static str,
    last_backup: Option<NaiveDate>,
}

fn settings_view(state: &AppState) -> SettingsView {
    let settings = state.app.settings.get();
    let syncer = state.app.syncer();
    SettingsView {
        device: DeviceView {
            id: state.app.device_id(),
            name: settings.name,
        },
        relays: settings.relays,
        sync: syncer.is_some(),
        relay_connected: syncer.is_some_and(|syncer| syncer.relay_connected()),
        version: env!("CARGO_PKG_VERSION"),
        last_backup: settings.last_backup,
    }
}

pub(super) async fn get_settings(State(state): State<AppState>) -> Json<SettingsView> {
    Json(settings_view(&state))
}

pub(super) async fn put_settings(
    State(state): State<AppState>,
    update: Result<Json<SettingsUpdate>, JsonRejection>,
) -> Answer<SettingsView> {
    let update = body(update)?;
    let mut settings = state.app.settings.get();
    settings.name = update.name;
    settings.relays = update.relays;
    settings.validate().map_err(bad_request)?;
    let relays_changed = settings.relays != state.app.settings.get().relays;
    state.app.settings.set(settings).map_err(internal)?;
    if let (true, Some(syncer)) = (relays_changed, state.app.syncer()) {
        syncer.apply_relays().await.map_err(internal)?;
    }
    Ok(Json(settings_view(&state)))
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub(super) struct SettingsUpdate {
    name: String,
    relays: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub(super) struct BackupCompleted {
    date: NaiveDate,
}

pub(super) async fn put_last_backup(
    State(state): State<AppState>,
    completed: Result<Json<BackupCompleted>, JsonRejection>,
) -> Answer<SettingsView> {
    let completed = body(completed)?;
    state
        .app
        .settings
        .set_last_backup(completed.date)
        .map_err(internal)?;
    Ok(Json(settings_view(&state)))
}

fn peers(state: &AppState) -> Vec<PeerStatus> {
    match state.app.syncer() {
        Some(syncer) => syncer.peers(),
        None => state
            .app
            .peers
            .list()
            .into_iter()
            .map(|peer| PeerStatus {
                id: peer.id,
                name: peer.name,
                last_seen: peer.last_seen,
                error: None,
            })
            .collect(),
    }
}

pub(super) async fn list(State(state): State<AppState>) -> Json<Vec<PeerStatus>> {
    Json(peers(&state))
}

pub(super) async fn unpair(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Answer<Vec<PeerStatus>> {
    let id = device_id(id)?;
    let removed = match state.app.syncer() {
        Some(syncer) => syncer.unpair(&id),
        None => state.app.peers.remove(&id),
    }
    .map_err(internal)?;
    if !removed {
        return Err((StatusCode::NOT_FOUND, format!("device {id} is not paired")));
    }
    Ok(Json(peers(&state)))
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case", tag = "outcome")]
pub(super) enum SyncOutcome {
    Synced { changed: bool },
    Unreachable { detail: String },
}

pub(super) async fn sync_now(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Answer<SyncOutcome> {
    let id = device_id(id)?;
    let syncer = syncer(&state)?;
    if !state.app.peers.contains(&id) {
        return Err((StatusCode::NOT_FOUND, format!("device {id} is not paired")));
    }
    Ok(Json(match syncer.sync_with(&id).await {
        Ok(changed) => SyncOutcome::Synced { changed },
        Err(detail) => SyncOutcome::Unreachable { detail },
    }))
}

#[derive(Serialize)]
pub(super) struct InvitationAnswer {
    invitation: Option<InvitationView>,
}

pub(super) async fn get_invitation(State(state): State<AppState>) -> Answer<InvitationAnswer> {
    Ok(Json(InvitationAnswer {
        invitation: syncer(&state)?.invitation(),
    }))
}

pub(super) async fn invite(State(state): State<AppState>) -> Answer<InvitationAnswer> {
    let invitation = syncer(&state)?.invite().map_err(internal)?;
    Ok(Json(InvitationAnswer {
        invitation: Some(invitation),
    }))
}

pub(super) async fn cancel_invitation(State(state): State<AppState>) -> Answer<InvitationAnswer> {
    syncer(&state)?.cancel_invitation();
    Ok(Json(InvitationAnswer { invitation: None }))
}

/// Size of the QR code image, in pixels (it is scaled by the page).
const QR_PIXELS: u32 = 320;

pub(super) async fn invitation_qr(State(state): State<AppState>) -> Result<Response, Failure> {
    let invitation = syncer(&state)?
        .invitation()
        .ok_or_else(|| (StatusCode::NOT_FOUND, "no pairing invitation".to_string()))?;
    let code = qrcode::QrCode::new(invitation.code.as_bytes())
        .map_err(|error| internal(format!("cannot draw the QR code: {error}")))?;
    let svg = code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(QR_PIXELS, QR_PIXELS)
        .build();
    Ok((
        [
            (header::CONTENT_TYPE, "image/svg+xml"),
            (header::CACHE_CONTROL, "no-store"),
        ],
        svg,
    )
        .into_response())
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub(super) struct AnswerRequest {
    accept: bool,
}

#[derive(Serialize)]
pub(super) struct AnswerResponse {
    device: DeviceView,
}

pub(super) async fn answer(
    State(state): State<AppState>,
    request: Result<Json<AnswerRequest>, JsonRejection>,
) -> Answer<AnswerResponse> {
    let accept = body(request)?.accept;
    let device = syncer(&state)?
        .answer(accept)
        .map_err(internal)?
        .ok_or_else(|| {
            (
                StatusCode::NOT_FOUND,
                "no device is asking to pair".to_string(),
            )
        })?;
    Ok(Json(AnswerResponse { device }))
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub(super) struct JoinRequest {
    code: String,
}

pub(super) async fn join(
    State(state): State<AppState>,
    request: Result<Json<JoinRequest>, JsonRejection>,
) -> Answer<JoinOutcome> {
    let code = body(request)?.code;
    let outcome = syncer(&state)?.join(&code).await.map_err(bad_request)?;
    Ok(Json(outcome))
}
