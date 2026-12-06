use crate::config::ServerConfig;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use dymocraft_core::{
    config::{CONFIG_FILENAME, read_config_from_path, write_config_to_path},
    print::{
        self,
        types::{AppError, Destination, PrintRequest, Roll},
    },
};
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, sync::Arc};
use tower_http::services::{ServeDir, ServeFile};

const PRINT_BODY_LIMIT_BYTES: usize = 25 * 1024 * 1024; // 25 MiB (decision D11)

#[derive(Clone)]
pub struct AppState {
    pub data_dir: PathBuf,
    pub web_ui_enabled: bool,
}

pub struct ApiError(pub AppError);

impl From<AppError> for ApiError {
    fn from(value: AppError) -> Self {
        Self(value)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = match self.0.code {
            "INVALID_PDF" | "CONFIG_TOO_LARGE" | "INVALID_ENCODING" | "INVALID_URI" => {
                StatusCode::BAD_REQUEST
            }
            _ => StatusCode::INTERNAL_SERVER_ERROR,
        };
        (status, Json(self.0)).into_response()
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HealthResponse {
    status: &'static str,
    web_ui_enabled: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CapabilitiesResponse {
    platform: &'static str,
    supports_background_removal: bool,
    web_ui_enabled: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DisabledUiResponse {
    service: &'static str,
    web_ui_enabled: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddDestinationBody {
    uri: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdvanceBody {
    destination_id: String,
    roll: Roll,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OffsetConfigBody {
    content: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveOffsetConfigBody {
    content: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JobIdResponse {
    job_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JobStatusResponse {
    status: String,
}

async fn health(State(state): State<Arc<AppState>>) -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        web_ui_enabled: state.web_ui_enabled,
    })
}

async fn capabilities(State(state): State<Arc<AppState>>) -> Json<CapabilitiesResponse> {
    Json(CapabilitiesResponse {
        platform: "web",
        supports_background_removal: false,
        web_ui_enabled: state.web_ui_enabled,
    })
}

async fn list_destinations() -> Result<Json<Vec<Destination>>, ApiError> {
    Ok(Json(print::list_destinations().await?))
}

async fn discover_destinations() -> Result<Json<Vec<String>>, ApiError> {
    Ok(Json(print::discover_destinations().await?))
}

async fn add_destination(
    Json(body): Json<AddDestinationBody>,
) -> Result<Json<Destination>, ApiError> {
    Ok(Json(print::add_destination(body.uri).await?))
}

async fn submit_print_job(
    Json(request): Json<PrintRequest>,
) -> Result<Json<JobIdResponse>, ApiError> {
    let job_id = print::submit_print_job(request).await?;
    Ok(Json(JobIdResponse { job_id }))
}

async fn advance_label(Json(body): Json<AdvanceBody>) -> Result<Json<JobIdResponse>, ApiError> {
    let job_id = print::advance_label(body.destination_id, body.roll).await?;
    Ok(Json(JobIdResponse { job_id }))
}

async fn get_print_job(Path(id): Path<String>) -> Result<Json<JobStatusResponse>, ApiError> {
    let status = print::get_print_job(id).await?;
    Ok(Json(JobStatusResponse { status }))
}

async fn cancel_print_job(Path(id): Path<String>) -> Result<StatusCode, ApiError> {
    print::cancel_print_job(id).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn load_offsets(
    State(state): State<Arc<AppState>>,
) -> Result<Json<OffsetConfigBody>, ApiError> {
    let path = state.data_dir.join(CONFIG_FILENAME);
    let content = read_config_from_path(&path)?;
    Ok(Json(OffsetConfigBody { content }))
}

async fn save_offsets(
    State(state): State<Arc<AppState>>,
    Json(body): Json<SaveOffsetConfigBody>,
) -> Result<StatusCode, ApiError> {
    let path = state.data_dir.join(CONFIG_FILENAME);
    write_config_to_path(&path, &body.content)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn web_ui_disabled() -> Json<DisabledUiResponse> {
    Json(DisabledUiResponse {
        service: "dymocraft-server",
        web_ui_enabled: false,
    })
}

pub fn build_router(cfg: &ServerConfig) -> Router {
    let web_ui_enabled = cfg.web_ui_enabled();
    let state = Arc::new(AppState {
        data_dir: cfg.data_dir.clone(),
        web_ui_enabled,
    });

    let api = Router::new()
        .route("/health", get(health))
        .route("/capabilities", get(capabilities))
        .route("/destinations", get(list_destinations).post(add_destination))
        .route("/destinations/discover", post(discover_destinations))
        .route(
            "/print",
            post(submit_print_job).layer(DefaultBodyLimit::max(PRINT_BODY_LIMIT_BYTES)),
        )
        .route("/advance", post(advance_label))
        .route("/jobs/{id}", get(get_print_job).delete(cancel_print_job))
        .route("/offsets", get(load_offsets).put(save_offsets))
        .with_state(state);

    let base = Router::new().nest("/api", api);

    if web_ui_enabled {
        let index = cfg.static_dir.join("index.html");
        let static_service = ServeDir::new(&cfg.static_dir).fallback(ServeFile::new(index));
        base.fallback_service(static_service)
    } else {
        base.route("/", get(web_ui_disabled))
    }
}
