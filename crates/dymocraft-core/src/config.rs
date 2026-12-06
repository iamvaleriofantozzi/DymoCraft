use crate::print::types::AppError;
use std::{
    io::{Read, Write},
    path::Path,
};

pub const CONFIG_FILENAME: &str = "offsets.config.json";
pub const MAX_CONFIG_BYTES: u64 = 2 * 1024 * 1024; // 2 MiB

pub fn atomic_write(
    path: &Path,
    write: impl FnOnce(&mut std::fs::File) -> std::io::Result<()>,
) -> std::io::Result<()> {
    let mut temporary = tempfile::NamedTempFile::new_in(path.parent().unwrap_or(Path::new(".")))?;
    write(temporary.as_file_mut())?;
    temporary.as_file_mut().sync_all()?;
    temporary.persist(path)?;
    Ok(())
}

pub fn read_config_from_path(path: &Path) -> Result<Option<String>, AppError> {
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

pub fn write_config_to_path(path: &Path, content: &str) -> Result<(), AppError> {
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
