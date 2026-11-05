//! Embedded future frontend with single-page application fallback.

use axum::http::{header, Uri};
use axum::response::{IntoResponse, Response};
use rust_embed::RustEmbed;

#[derive(RustEmbed)]
#[folder = "frontend/dist/"]
struct Assets;

const INDEX: &str = "index.html";

pub async fn handler(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let path = if path.is_empty() { INDEX } else { path };
    let (served, file) = match Assets::get(path) {
        Some(file) => (path, file),
        None => match Assets::get(INDEX) {
            Some(file) => (INDEX, file),
            None => {
                return (
                    axum::http::StatusCode::INTERNAL_SERVER_ERROR,
                    "frontend not embedded",
                )
                    .into_response()
            }
        },
    };
    let mime = mime_guess::from_path(served).first_or_octet_stream();
    let cache = if served == INDEX {
        "no-cache"
    } else {
        "public, max-age=31536000, immutable"
    };
    (
        [
            (header::CONTENT_TYPE, mime.as_ref().to_string()),
            (header::CACHE_CONTROL, cache.to_string()),
        ],
        file.data,
    )
        .into_response()
}
