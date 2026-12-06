mod cups_local;
mod discovery;
mod ipp_lan;
pub mod types;

use std::io::Write;
use types::*;

pub fn validate_pdf(bytes: &[u8]) -> Result<(), AppError> {
    if bytes.len() > 20 * 1024 * 1024 || !bytes.starts_with(b"%PDF-") {
        return Err(AppError::new(
            "INVALID_PDF",
            "PDF non valido o superiore a 20 MiB.",
        ));
    }
    Ok(())
}

#[tauri::command]
pub async fn list_destinations() -> Result<Vec<Destination>, AppError> {
    let local_task = tauri::async_runtime::spawn_blocking(cups_local::list);
    let lan_task = tauri::async_runtime::spawn_blocking(discovery::discover);

    let mut destinations = local_task.await.map_err(AppError::io)??;
    if let Ok(Ok(uris)) = lan_task.await {
        for uri in uris {
            if let Ok(dest) = ipp_lan::destination(&uri).await {
                if !destinations.iter().any(|existing| existing.id == dest.id) {
                    destinations.push(dest);
                }
            }
        }
    }
    destinations.sort_by_key(|dest| !dest.online);
    Ok(destinations)
}

#[tauri::command]
pub async fn discover_destinations() -> Result<Vec<String>, AppError> {
    tauri::async_runtime::spawn_blocking(discovery::discover)
        .await
        .map_err(AppError::io)?
}

#[tauri::command]
pub async fn add_destination(uri: String) -> Result<Destination, AppError> {
    ipp_lan::destination(&uri).await
}

#[tauri::command]
pub async fn submit_print_job(request: PrintRequest) -> Result<String, AppError> {
    validate_pdf(&request.pdf_bytes)?;
    if request.destination_id.starts_with("ipp://") || request.destination_id.starts_with("ipps://")
    {
        return ipp_lan::submit(request).await;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut pdf = tempfile::Builder::new()
            .suffix(".pdf")
            .tempfile()
            .map_err(AppError::io)?;
        pdf.write_all(&request.pdf_bytes).map_err(AppError::io)?;
        cups_local::submit(&request, pdf.path())
    })
    .await
    .map_err(AppError::io)?
}

#[tauri::command]
pub async fn advance_label(destination_id: String, roll: Roll) -> Result<String, AppError> {
    tauri::async_runtime::spawn_blocking(move || cups_local::advance(&destination_id, roll))
        .await
        .map_err(AppError::io)?
}

#[tauri::command]
pub async fn get_print_job(job_id: String) -> Result<String, AppError> {
    if job_id.starts_with("ipp") {
        ipp_lan::status(&job_id).await
    } else {
        tauri::async_runtime::spawn_blocking(move || cups_local::status(&job_id))
            .await
            .map_err(AppError::io)?
    }
}

#[tauri::command]
pub async fn cancel_print_job(job_id: String) -> Result<(), AppError> {
    if job_id.starts_with("ipp") {
        ipp_lan::cancel(&job_id).await
    } else {
        tauri::async_runtime::spawn_blocking(move || cups_local::cancel(&job_id))
            .await
            .map_err(AppError::io)?
    }
}
