//! Desktop side of Easy Chat Template: file access, LM Studio's folders, HTTP for AI calls,
//! settings and API keys. The template engine itself runs in the web view.

use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Manager;

const KEYRING_SERVICE: &str = "easy-chat-template";

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn home_dir() -> Result<PathBuf, String> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .ok_or_else(|| "Couldn't find your home folder".to_string())
}

// ------------------------------------------------------------------ files

#[tauri::command]
fn write_text_file(path: String, text: String) -> Result<(), String> {
    fs::write(path, text).map_err(err)
}

// ------------------------------------------------------------------ LM Studio

/// LM Studio's data folder: `~/.lmstudio-home-pointer` names it when present, otherwise `~/.lmstudio`.
fn lmstudio_dir() -> Result<PathBuf, String> {
    let home = home_dir()?;
    if let Ok(pointer) = fs::read_to_string(home.join(".lmstudio-home-pointer")) {
        let p = PathBuf::from(pointer.trim());
        if p.is_dir() {
            return Ok(p);
        }
    }
    let p = home.join(".lmstudio");
    if p.is_dir() {
        Ok(p)
    } else {
        Err("LM Studio's folder wasn't found on this computer".to_string())
    }
}

fn overrides_root(dir: &Path) -> PathBuf {
    dir.join(".internal").join("user-concrete-model-default-config")
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OverrideFile {
    rel_path: String,
    json: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LmStudioRaw {
    lmstudio_dir: String,
    models_folder: String,
    cache_json: Option<String>,
    overrides: Vec<OverrideFile>,
}

fn collect_json(root: &Path, dir: &Path, out: &mut Vec<OverrideFile>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_json(root, &path, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("json") {
            if let (Ok(rel), Ok(json)) = (path.strip_prefix(root), fs::read_to_string(&path)) {
                let rel = rel.to_string_lossy().replace('\\', "/");
                out.push(OverrideFile { rel_path: rel.trim_end_matches(".json").to_string(), json });
            }
        }
    }
}

#[tauri::command]
fn lmstudio_read() -> Result<LmStudioRaw, String> {
    let dir = lmstudio_dir()?;
    let models_folder = fs::read_to_string(dir.join("settings.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v.get("downloadsFolder").and_then(|f| f.as_str()).map(String::from))
        .unwrap_or_else(|| dir.join("models").to_string_lossy().to_string());
    let cache_json = fs::read_to_string(dir.join(".internal").join("gguf-metadata-cache.json")).ok();
    let mut overrides = Vec::new();
    let root = overrides_root(&dir);
    collect_json(&root, &root, &mut overrides);
    Ok(LmStudioRaw {
        lmstudio_dir: dir.to_string_lossy().to_string(),
        models_folder,
        cache_json,
        overrides,
    })
}

/// Only plain relative paths inside the override folder are allowed.
fn safe_relative(rel: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(rel);
    if p.components().all(|c| matches!(c, Component::Normal(_))) && !rel.is_empty() {
        Ok(p)
    } else {
        Err("Refusing to write outside LM Studio's settings folder".to_string())
    }
}

/// Writes `<rel>.json`, keeping a timestamped backup of the file it replaces.
#[tauri::command]
fn lmstudio_write_override(rel_path: String, json: String) -> Result<Option<String>, String> {
    serde_json::from_str::<serde_json::Value>(&json).map_err(|e| format!("Not valid JSON: {e}"))?;
    let dir = lmstudio_dir()?;
    // LM Studio names the file after the model file plus ".json", e.g. `Qwen3-8B-Q4_K_M.gguf.json`.
    let mut name = overrides_root(&dir).join(safe_relative(&rel_path)?).into_os_string();
    name.push(".json");
    let target = PathBuf::from(name);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(err)?;
    }
    let mut backup = None;
    if target.exists() {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let b = target.with_file_name(format!(
            "{}.ect-backup-{stamp}",
            target.file_name().unwrap_or_default().to_string_lossy()
        ));
        fs::copy(&target, &b).map_err(err)?;
        backup = Some(b.to_string_lossy().to_string());
    }
    let tmp = target.with_extension("json.ect-tmp");
    fs::write(&tmp, json).map_err(err)?;
    fs::rename(&tmp, &target).map_err(err)?;
    Ok(backup)
}

// ------------------------------------------------------------------ HTTP (AI calls)

#[derive(Serialize)]
struct HttpResponse {
    status: u16,
    body: String,
}

#[tauri::command]
async fn http_request(
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: Option<String>,
    timeout_secs: Option<u64>,
) -> Result<HttpResponse, String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Only http and https addresses are allowed".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs.unwrap_or(120).clamp(1, 900)))
        .build()
        .map_err(err)?;
    let mut req = match method.as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        other => return Err(format!("Unsupported method {other}")),
    };
    for (k, v) in headers {
        req = req.header(k, v);
    }
    if let Some(b) = body {
        req = req.body(b);
    }
    let resp = req.send().await.map_err(|e| {
        if e.is_connect() {
            format!("Couldn't connect to {url}")
        } else if e.is_timeout() {
            "The request timed out".to_string()
        } else {
            e.to_string()
        }
    })?;
    let status = resp.status().as_u16();
    let body = resp.text().await.map_err(err)?;
    Ok(HttpResponse { status, body })
}

// ------------------------------------------------------------------ backups (AppData)

fn backups_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(err)?.join("backups");
    fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir)
}

/// Keeps a file name to one plain segment: no folders, no characters Windows rejects.
fn plain_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() { "template".to_string() } else { trimmed.chars().take(150).collect() }
}

/// Saves the untouched original template (and where it came from) before any change is made.
#[tauri::command]
fn backup_save(app: tauri::AppHandle, base_name: String, template: String, source_json: String) -> Result<String, String> {
    let dir = backups_dir(&app)?;
    let base = plain_file_name(&base_name);
    let mut path = dir.join(format!("{base}.jinja"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{base} ({n}).jinja"));
        n += 1;
    }
    fs::write(&path, template).map_err(err)?;
    fs::write(path.with_extension("source.json"), source_json).map_err(err)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn open_backups_folder(app: tauri::AppHandle) -> Result<(), String> {
    let dir = backups_dir(&app)?;
    #[cfg(target_os = "windows")]
    let program = "explorer";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let program = "xdg-open";
    std::process::Command::new(program).arg(&dir).spawn().map_err(err)?;
    Ok(())
}

// ------------------------------------------------------------------ settings & secrets

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(err)?;
    fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join("settings.json"))
}

#[tauri::command]
fn settings_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let p = settings_path(&app)?;
    Ok(fs::read_to_string(p).ok())
}

#[tauri::command]
fn settings_write(app: tauri::AppHandle, text: String) -> Result<(), String> {
    fs::write(settings_path(&app)?, text).map_err(err)
}

#[tauri::command]
fn secret_get(name: String) -> Result<Option<String>, String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &name).map_err(err)?;
    match entry.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn secret_set(name: String, value: Option<String>) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &name).map_err(err)?;
    match value.filter(|v| !v.is_empty()) {
        Some(v) => entry.set_password(&v).map_err(err),
        None => match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        },
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            write_text_file,
            backup_save,
            open_backups_folder,
            lmstudio_read,
            lmstudio_write_override,
            http_request,
            settings_read,
            settings_write,
            secret_get,
            secret_set
        ])
        .run(tauri::generate_context!())
        .expect("error while running Easy Chat Template");
}

#[cfg(test)]
mod tests {
    use super::{plain_file_name, safe_relative};

    #[test]
    fn backup_names_stay_in_the_backups_folder() {
        assert_eq!(plain_file_name("Qwen/Qwen3-8B 2026-12-09 14-32"), "Qwen_Qwen3-8B 2026-12-09 14-32");
        assert_eq!(plain_file_name("../.."), "_");
        assert_eq!(plain_file_name("  "), "template");
    }

    #[test]
    fn rejects_paths_that_leave_the_folder() {
        assert!(safe_relative("qwen/Qwen3-8B-GGUF/Qwen3-8B-Q4_K_M.gguf").is_ok());
        assert!(safe_relative("../secrets").is_err());
        assert!(safe_relative("/etc/passwd").is_err());
        #[cfg(windows)]
        assert!(safe_relative("C:\\Windows\\x").is_err());
        assert!(safe_relative("").is_err());
    }
}
