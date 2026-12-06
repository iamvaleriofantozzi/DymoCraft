use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
}

impl AppError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
    pub fn io(error: impl std::fmt::Display) -> Self {
        Self::new("IO_ERROR", error.to_string())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Roll {
    Left,
    Right,
    None,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Destination {
    pub id: String,
    pub label: String,
    pub transport: &'static str,
    pub queue: String,
    pub rolls: Vec<Roll>,
    /// Side configured in the driver. The 450 Twin Turbo has no roll sensor.
    pub default_roll: Option<Roll>,
    pub online: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintRequest {
    pub request_id: String,
    pub destination_id: String,
    pub roll: Roll,
    pub page_width_um: i64,
    pub page_height_um: i64,
    pub pdf_bytes: Vec<u8>,
}
