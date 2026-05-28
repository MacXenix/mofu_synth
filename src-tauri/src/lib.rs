mod commands;

use commands::download::download_audio;
use commands::file::{read_audio_file, save_audio_file};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            download_audio,
            read_audio_file,
            save_audio_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tauri application");
}
