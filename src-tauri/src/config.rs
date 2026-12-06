use dymocraft_core::{
    config::{
        CONFIG_FILENAME, MAX_CONFIG_BYTES, atomic_write, read_config_from_path,
        write_config_to_path,
    },
    print::types::AppError,
};
use std::{io::Write, path::PathBuf};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

fn config_file_path(app: &tauri::AppHandle) -> Result<PathBuf, AppError> {
    let dir = app.path().app_config_dir().map_err(AppError::io)?;
    Ok(dir.join(CONFIG_FILENAME))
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
