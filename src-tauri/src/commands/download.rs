use serde::Serialize;
use std::env;
use std::process::Command;

#[derive(Serialize)]
pub struct DownloadResult {
    pub title: String,
    pub data: Vec<u8>,
}

#[tauri::command]
pub fn download_audio(url: String) -> Result<DownloadResult, String> {
    let out_dir = env::temp_dir();
    let out_template = out_dir
        .join("mofusand-synth-%(id)s.%(ext)s")
        .to_string_lossy()
        .to_string();

    let output = Command::new("yt-dlp")
        .args([
            "--extract-audio",
            "--audio-format",
            "mp3",
            "--audio-quality",
            "0",
            "--output",
            &out_template,
            "--no-playlist",
            "--print",
            "after_move:%(title)s\t%(filepath)s",
            &url,
        ])
        .output()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "yt-dlp not found — please install it and add it to your PATH".to_string()
            } else {
                format!("Failed to run yt-dlp: {}", e)
            }
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        return Err(format!("yt-dlp error: {}", stderr));
    }

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let mut parts = stdout.splitn(2, '\t');
    let title = parts.next().unwrap_or("Unknown").to_string();
    let path = parts.next().unwrap_or("").trim().to_string();

    if path.is_empty() {
        return Err("yt-dlp did not report a downloaded file path".to_string());
    }

    // Read the audio into memory, then delete the temp file — we only ever
    // need the bytes, so nothing should linger in the temp directory.
    let data = std::fs::read(&path)
        .map_err(|e| format!("Could not read downloaded file: {}", e))?;
    let _ = std::fs::remove_file(&path); // best-effort cleanup

    Ok(DownloadResult { title, data })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn returns_error_for_invalid_url() {
        let result = download_audio("not-a-url".to_string());
        assert!(result.is_err());
    }
}
