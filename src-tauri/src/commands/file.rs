use tauri_plugin_dialog::DialogExt;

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
