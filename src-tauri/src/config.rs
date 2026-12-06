use crate::{documents::atomic_write, print::types::AppError};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

const CONFIG_FILENAME: &str = "offsets.config.json";
const MAX_CONFIG_BYTES: u64 = 2 * 1024 * 1024; // 2 MiB

fn config_file_path(app: &tauri::AppHandle) -> Result<PathBuf, AppError> {
    let dir = app.path().app_config_dir().map_err(AppError::io)?;
    Ok(dir.join(CONFIG_FILENAME))
}

fn read_config_from_path(path: &Path) -> Result<Option<String>, AppError> {
    if !path.exists() {
        return Ok(None);
    }
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .map_err(AppError::io)?
        .take(MAX_CONFIG_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(AppError::io)?;
    if bytes.len() as u64 > MAX_CONFIG_BYTES {
        return Err(AppError::new(
            "CONFIG_TOO_LARGE",
            "Il file di configurazione offset supera 2 MiB.",
        ));
    }
    let content = String::from_utf8(bytes).map_err(|_| {
        AppError::new(
            "INVALID_ENCODING",
            "Il file di configurazione offset non è codificato in UTF-8.",
        )
    })?;
    Ok(Some(content))
}

fn write_config_to_path(path: &Path, content: &str) -> Result<(), AppError> {
    if content.len() as u64 > MAX_CONFIG_BYTES {
        return Err(AppError::new(
            "CONFIG_TOO_LARGE",
            "La configurazione offset supera 2 MiB.",
        ));
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(AppError::io)?;
    }
    atomic_write(path, |file| file.write_all(content.as_bytes())).map_err(AppError::io)?;
    Ok(())
}

#[tauri::command]
pub async fn load_offset_config(app: tauri::AppHandle) -> Result<Option<String>, AppError> {
    let path = config_file_path(&app)?;
    read_config_from_path(&path)
}

#[tauri::command]
pub async fn save_offset_config(app: tauri::AppHandle, content: String) -> Result<(), AppError> {
    let path = config_file_path(&app)?;
    write_config_to_path(&path, &content)
}

#[tauri::command]
pub async fn export_offset_config(
    app: tauri::AppHandle,
    content: String,
) -> Result<bool, AppError> {
    if content.len() as u64 > MAX_CONFIG_BYTES {
        return Err(AppError::new(
            "CONFIG_TOO_LARGE",
            "La configurazione offset supera 2 MiB.",
        ));
    }
    let Some(file) = app
        .dialog()
        .file()
        .add_filter("Configurazione offset JSON", &["json"])
        .set_file_name("dymocraft-offsets.json")
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = file.into_path().map_err(AppError::io)?;
    atomic_write(&path, |file| file.write_all(content.as_bytes())).map_err(AppError::io)?;
    Ok(true)
}

#[tauri::command]
pub async fn import_offset_config(app: tauri::AppHandle) -> Result<Option<String>, AppError> {
    let Some(file) = app
        .dialog()
        .file()
        .add_filter("Configurazione offset JSON", &["json"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(AppError::io)?;
    read_config_from_path(&path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_config_returns_none() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(CONFIG_FILENAME);
        let loaded = read_config_from_path(&path).unwrap();
        assert!(loaded.is_none());
    }

    #[test]
    fn write_creates_parent_dirs_and_roundtrips() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested").join("config").join(CONFIG_FILENAME);
        let sample = r#"{"schemaVersion":1,"activeMachineId":null,"machines":[]}"#;
        write_config_to_path(&path, sample).unwrap();
        let loaded = read_config_from_path(&path).unwrap();
        assert_eq!(loaded.as_deref(), Some(sample));
    }

    #[test]
    fn oversize_config_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(CONFIG_FILENAME);
        let huge = "a".repeat((MAX_CONFIG_BYTES + 1) as usize);
        let err = write_config_to_path(&path, &huge).unwrap_err();
        assert_eq!(err.code, "CONFIG_TOO_LARGE");
    }
}
