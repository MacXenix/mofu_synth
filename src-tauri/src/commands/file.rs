use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub fn read_audio_file(path: String) -> Result<Vec<u8>, String> {
    std::fs::read(&path).map_err(|e| format!("Could not read file {}: {}", path, e))
}

#[tauri::command]
pub async fn save_audio_file(
    app: tauri::AppHandle,
    bytes: Vec<u8>,
    filename: String,
) -> Result<(), String> {
    let path = app
        .dialog()
        .file()
        .set_file_name(&filename)
        .blocking_save_file();

    match path {
        Some(tauri_plugin_dialog::FilePath::Path(p)) => {
            std::fs::write(p, bytes).map_err(|e| format!("Could not save file: {}", e))
        }
        Some(_) => Err("Unexpected path type".to_string()),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn reads_existing_file() {
        let mut tmp = tempfile::NamedTempFile::new().unwrap();
        tmp.write_all(b"hello audio").unwrap();
        let path = tmp.path().to_string_lossy().to_string();
        let result = read_audio_file(path);
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), b"hello audio");
    }

    #[test]
    fn returns_error_for_missing_file() {
        let result = read_audio_file("/nonexistent/path/audio.mp3".to_string());
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Could not read file"));
    }
}
