use crate::print::types::AppError;
use serde::Serialize;
use std::{
    io::{Read, Write},
    path::Path,
};
use tauri_plugin_dialog::DialogExt;

const LIMIT: u64 = 20 * 1024 * 1024;

#[derive(Serialize)]
pub struct OpenedDocument {
    pub extension: String,
    pub bytes: Vec<u8>,
}

pub(crate) fn atomic_write(
    path: &Path,
    write: impl FnOnce(&mut std::fs::File) -> std::io::Result<()>,
) -> std::io::Result<()> {
    let mut temporary = tempfile::NamedTempFile::new_in(path.parent().unwrap_or(Path::new(".")))?;
    write(temporary.as_file_mut())?;
    temporary.as_file_mut().sync_all()?;
    temporary.persist(path)?;
    Ok(())
}

#[tauri::command]
pub async fn open_document(app: tauri::AppHandle) -> Result<Option<OpenedDocument>, AppError> {
    let Some(file) = app
        .dialog()
        .file()
        .add_filter("Progetti etichette", &["dymocraft", "dymo", "label"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(AppError::io)?;
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("dymocraft")
        .to_lowercase();
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .map_err(AppError::io)?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(AppError::io)?;
    if bytes.len() as u64 > LIMIT {
        return Err(AppError::new(
            "FILE_TOO_LARGE",
            "Il file supera 20 MiB.",
        ));
    }
    Ok(Some(OpenedDocument { extension, bytes }))
}

#[tauri::command]
pub async fn save_document(
    app: tauri::AppHandle,
    name: String,
    content: String,
) -> Result<bool, AppError> {
    if content.len() as u64 > LIMIT {
        return Err(AppError::new(
            "FILE_TOO_LARGE",
            "Il progetto supera 20 MiB.",
        ));
    }
    save_file(app, name, "dymocraft", content.as_bytes())
}

#[tauri::command]
pub async fn save_pdf(
    app: tauri::AppHandle,
    name: String,
    bytes: Vec<u8>,
) -> Result<bool, AppError> {
    crate::print::validate_pdf(&bytes)?;
    save_file(app, name, "pdf", &bytes)
}

fn save_file(
    app: tauri::AppHandle,
    name: String,
    extension: &str,
    bytes: &[u8],
) -> Result<bool, AppError> {
    let safe_name = name.replace(['/', '\\', ':', '\0'], "_");
    let Some(file) = app
        .dialog()
        .file()
        .add_filter(extension, &[extension])
        .set_file_name(format!("{safe_name}.{extension}"))
        .blocking_save_file()
    else {
        return Ok(false);
    };
    atomic_write(&file.into_path().map_err(AppError::io)?, |file| {
        file.write_all(bytes)
    })
    .map_err(AppError::io)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn failed_write_preserves_previous_document() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("test.dymocraft");
        std::fs::write(&path, "original").unwrap();
        assert!(
            atomic_write(&path, |file| {
                file.write_all(b"partial")?;
                Err(std::io::Error::other("simulated failure"))
            })
            .is_err()
        );
        assert_eq!(std::fs::read(path).unwrap(), b"original");
    }
}
