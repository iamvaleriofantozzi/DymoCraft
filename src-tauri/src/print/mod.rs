pub use dymocraft_core::print::types;
use dymocraft_core::print::types::{AppError, Destination, PrintRequest, Roll};

#[tauri::command]
pub async fn list_destinations() -> Result<Vec<Destination>, AppError> {
    dymocraft_core::print::list_destinations().await
}

#[tauri::command]
pub async fn discover_destinations() -> Result<Vec<String>, AppError> {
    dymocraft_core::print::discover_destinations().await
}

#[tauri::command]
pub async fn add_destination(uri: String) -> Result<Destination, AppError> {
    dymocraft_core::print::add_destination(uri).await
}

#[tauri::command]
pub async fn submit_print_job(request: PrintRequest) -> Result<String, AppError> {
    dymocraft_core::print::submit_print_job(request).await
}

#[tauri::command]
pub async fn advance_label(destination_id: String, roll: Roll) -> Result<String, AppError> {
    dymocraft_core::print::advance_label(destination_id, roll).await
}

#[tauri::command]
pub async fn get_print_job(job_id: String) -> Result<String, AppError> {
    dymocraft_core::print::get_print_job(job_id).await
}

#[tauri::command]
pub async fn cancel_print_job(job_id: String) -> Result<(), AppError> {
    dymocraft_core::print::cancel_print_job(job_id).await
}
