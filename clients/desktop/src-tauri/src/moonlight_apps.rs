//! Publish installed games to an Apollo or Sunshine host as Moonlight apps (INSP-10).
//!
//! On a PC that streams with Apollo (a Sunshine fork with per-client virtual
//! displays) or Sunshine, each installed game becomes an app in the host's
//! `apps.json`. Moonlight then lists the library, and starting a game runs this
//! companion with the game's `oneirodex://launch/<game>` link as a *detached*
//! command, so the host keeps streaming while the companion launches the game
//! through its own install records.
//!
//! Only entries whose detached command is an Oneirodex launch link are ever
//! changed or removed. The original file is kept once as
//! `apps.json.oneirodex-backup`. Hosts read `apps.json` at start, so restart
//! Apollo or Sunshine after a sync.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

const MAX_GAMES: usize = 5_000;
const MAX_NAME: usize = 300;
const LINK_PREFIX: &str = "oneirodex://launch/";
const BACKUP_SUFFIX: &str = "oneirodex-backup";

#[derive(Serialize)]
pub struct StreamHost {
    kind: String,
    path: String,
    apps: usize,
    oneirodex_apps: usize,
}

#[derive(Deserialize)]
pub struct StreamGame {
    game_uuid: String,
    name: String,
}

#[derive(Serialize, Default, Debug, PartialEq)]
pub struct StreamSyncReport {
    pub path: String,
    pub added: usize,
    pub updated: usize,
    pub removed: usize,
    pub kept_other: usize,
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// Candidate `apps.json` files, Apollo first.
fn candidates() -> Vec<(String, PathBuf)> {
    let mut out = Vec::new();
    if let Some(path) = std::env::var_os("ONEIRODEX_STREAM_APPS_JSON") {
        out.push(("custom".to_string(), PathBuf::from(path)));
    }
    #[cfg(windows)]
    for var in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(base) = std::env::var_os(var) {
            let base = PathBuf::from(base);
            out.push((
                "apollo".into(),
                base.join("Apollo").join("config").join("apps.json"),
            ));
            out.push((
                "sunshine".into(),
                base.join("Sunshine").join("config").join("apps.json"),
            ));
        }
    }
    if let Some(home) = home() {
        out.push(("apollo".into(), home.join(".config/apollo/apps.json")));
        out.push(("sunshine".into(), home.join(".config/sunshine/apps.json")));
    }
    out
}

fn discovered() -> Vec<(String, PathBuf)> {
    let mut seen: Vec<PathBuf> = Vec::new();
    candidates()
        .into_iter()
        .filter_map(|(kind, path)| fs::canonicalize(&path).ok().map(|real| (kind, real)))
        .filter(|(_, path)| {
            let fresh = path.is_file() && !seen.contains(path);
            if fresh {
                seen.push(path.clone());
            }
            fresh
        })
        .collect()
}

fn valid_uuid(id: &str) -> bool {
    id.len() == 36
        && id.char_indices().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => c == '-',
            _ => c.is_ascii_hexdigit(),
        })
}

fn clean_games(games: Vec<StreamGame>) -> Result<Vec<(String, String)>, String> {
    if games.len() > MAX_GAMES {
        return Err("Too many games for one sync.".into());
    }
    games
        .into_iter()
        .map(|game| {
            let id = game.game_uuid.trim().to_ascii_lowercase();
            let name = game.name.trim().replace(['\0', '\r', '\n'], " ");
            if !valid_uuid(&id) || name.is_empty() || name.chars().count() > MAX_NAME {
                return Err("A game in the sync list is not valid.".to_string());
            }
            Ok((id, name))
        })
        .collect()
}

/// The Oneirodex game an app launches, if it is one of ours.
pub fn oneirodex_game(app: &Value) -> Option<String> {
    let detached = app.get("detached")?.as_array()?;
    detached
        .iter()
        .filter_map(Value::as_str)
        .find_map(|command| {
            let start = command.find(LINK_PREFIX)? + LINK_PREFIX.len();
            let id: String = command[start..]
                .chars()
                .take_while(|c| c.is_ascii_hexdigit() || *c == '-')
                .collect();
            valid_uuid(&id).then(|| id.to_ascii_lowercase())
        })
}

fn app_entry(launcher: &str, id: &str, name: &str, existing: Option<&Value>) -> Value {
    let mut entry: Map<String, Value> = existing
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    entry.insert("name".into(), json!(name));
    entry.insert("cmd".into(), json!(""));
    entry.insert(
        "detached".into(),
        json!([format!("{launcher} {LINK_PREFIX}{id}")]),
    );
    entry.entry("output").or_insert_with(|| json!(""));
    entry.entry("image-path").or_insert_with(|| json!(""));
    entry.insert("auto-detach".into(), json!("true"));
    entry.insert("wait-all".into(), json!("true"));
    entry
        .entry("exclude-global-prep-cmd")
        .or_insert_with(|| json!("false"));
    entry.entry("elevated").or_insert_with(|| json!("false"));
    // Apollo keys apps by UUID; a stable one keeps client pins and per-app
    // settings across syncs. Sunshine ignores it.
    entry.insert("uuid".into(), json!(id.to_ascii_uppercase()));
    Value::Object(entry)
}

/// Merge `games` into an `apps.json` document.
pub fn merge(
    doc: &Value,
    launcher: &str,
    games: &[(String, String)],
    prune: bool,
) -> Result<(Value, StreamSyncReport), String> {
    let mut root = match doc {
        Value::Object(map) => map.clone(),
        Value::Null => Map::new(),
        _ => return Err("apps.json is not a JSON object.".into()),
    };
    let apps = match root.get("apps") {
        Some(Value::Array(apps)) => apps.clone(),
        None | Some(Value::Null) => Vec::new(),
        Some(_) => return Err("apps.json has an unexpected \"apps\" value.".into()),
    };
    let mut report = StreamSyncReport::default();
    let mut placed: Vec<String> = Vec::new();
    let mut out: Vec<Value> = Vec::new();
    for app in apps {
        match oneirodex_game(&app) {
            None => {
                report.kept_other += 1;
                out.push(app);
            }
            Some(id) => {
                if placed.contains(&id) {
                    report.removed += 1;
                    continue;
                }
                if let Some((_, name)) = games.iter().find(|(gid, _)| *gid == id) {
                    out.push(app_entry(launcher, &id, name, Some(&app)));
                    placed.push(id);
                    report.updated += 1;
                } else if prune {
                    report.removed += 1;
                } else {
                    out.push(app);
                }
            }
        }
    }
    for (id, name) in games {
        if !placed.contains(id) {
            out.push(app_entry(launcher, id, name, None));
            placed.push(id.clone());
            report.added += 1;
        }
    }
    root.insert("apps".into(), Value::Array(out));
    root.entry("env").or_insert_with(|| json!({}));
    Ok((Value::Object(root), report))
}

fn read_doc(path: &Path) -> Result<Value, String> {
    let text = fs::read_to_string(path)
        .map_err(|error| format!("Could not read {}: {error}", path.display()))?;
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text)
        .map_err(|error| format!("{} is not valid JSON: {error}", path.display()))
}

fn launcher() -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        Ok("\"/usr/bin/open\"".to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let exe = std::env::var_os("APPIMAGE")
            .map(PathBuf::from)
            .filter(|path| path.is_file())
            .map(Ok)
            .unwrap_or_else(std::env::current_exe)
            .map_err(|error| format!("Could not find the companion executable: {error}"))?;
        Ok(format!("\"{}\"", exe.to_string_lossy()))
    }
}

#[tauri::command]
pub fn stream_hosts() -> Vec<StreamHost> {
    discovered()
        .into_iter()
        .map(|(kind, path)| {
            let (apps, ours) = read_doc(&path)
                .ok()
                .and_then(|doc| doc.get("apps").and_then(Value::as_array).cloned())
                .map(|apps| {
                    let ours = apps
                        .iter()
                        .filter(|app| oneirodex_game(app).is_some())
                        .count();
                    (apps.len(), ours)
                })
                .unwrap_or((0, 0));
            StreamHost {
                kind,
                path: path.to_string_lossy().to_string(),
                apps,
                oneirodex_apps: ours,
            }
        })
        .collect()
}

/// Write `games` into every Apollo/Sunshine `apps.json` found on this computer.
#[tauri::command]
pub fn stream_sync_apps(
    games: Vec<StreamGame>,
    prune: bool,
) -> Result<Vec<StreamSyncReport>, String> {
    let games = clean_games(games)?;
    let hosts = discovered();
    if hosts.is_empty() {
        return Err(
            "No Apollo or Sunshine apps.json was found. Install Apollo or Sunshine on this computer, or set ONEIRODEX_STREAM_APPS_JSON."
                .into(),
        );
    }
    let launcher = launcher()?;
    let mut reports = Vec::new();
    for (_kind, path) in hosts {
        let doc = read_doc(&path)?;
        let (merged, mut report) = merge(&doc, &launcher, &games, prune)?;
        let backup = path.with_extension(format!("json.{BACKUP_SUFFIX}"));
        if !backup.exists() {
            fs::copy(&path, &backup).map_err(|error| {
                format!(
                    "Could not back up {}: {error}. Give your account write access to that folder, or run the companion once as administrator.",
                    path.display()
                )
            })?;
        }
        let text = serde_json::to_string_pretty(&merged).map_err(|error| error.to_string())?;
        crate::install_recovery::atomic_write(&path, text.as_bytes()).map_err(|error| {
            format!(
                "Could not write {}: {error}. Give your account write access to that folder, or run the companion once as administrator.",
                path.display()
            )
        })?;
        report.path = path.to_string_lossy().to_string();
        reports.push(report);
    }
    Ok(reports)
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: &str = "0f8fad5b-d9cb-469f-a165-70867728950e";
    const B: &str = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

    fn doc() -> Value {
        json!({
            "env": {"PATH": "$(PATH)"},
            "apps": [
                {"name": "Desktop", "image-path": "desktop.png"},
                {"name": "Old", "detached": [format!("\"C:\\\\od.exe\" oneirodex://launch/{A}")], "image-path": "a.png"},
                {"name": "Gone", "detached": [format!("\"C:\\\\od.exe\" oneirodex://launch/{B}")]},
            ]
        })
    }

    #[test]
    fn recognises_only_oneirodex_links() {
        assert_eq!(oneirodex_game(&doc()["apps"][1]).as_deref(), Some(A));
        assert_eq!(oneirodex_game(&doc()["apps"][0]), None);
        assert_eq!(
            oneirodex_game(&json!({"detached": ["steam://rungameid/1"]})),
            None
        );
    }

    #[test]
    fn updates_adds_and_keeps_other_apps() {
        let games = vec![(A.to_string(), "New Name".to_string())];
        let (merged, report) = merge(&doc(), "\"/opt/od\"", &games, false).unwrap();
        assert_eq!(report.updated, 1);
        assert_eq!(report.kept_other, 1);
        assert_eq!(report.removed, 0);
        let apps = merged["apps"].as_array().unwrap();
        assert_eq!(apps.len(), 3);
        assert_eq!(apps[1]["name"], "New Name");
        assert_eq!(apps[1]["image-path"], "a.png");
        assert_eq!(
            apps[1]["detached"][0],
            format!("\"/opt/od\" oneirodex://launch/{A}")
        );
        assert_eq!(apps[1]["uuid"], A.to_ascii_uppercase());
        assert_eq!(merged["env"]["PATH"], "$(PATH)");
    }

    #[test]
    fn prune_removes_only_our_missing_games() {
        let (merged, report) = merge(&doc(), "od", &[], true).unwrap();
        assert_eq!(report.removed, 2);
        assert_eq!(merged["apps"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn empty_file_gets_a_fresh_document() {
        let games = vec![(B.to_string(), "Game".to_string())];
        let (merged, report) = merge(&Value::Null, "od", &games, false).unwrap();
        assert_eq!(report.added, 1);
        assert_eq!(merged["apps"][0]["auto-detach"], "true");
        assert!(merged["env"].is_object());
    }

    #[test]
    fn rejects_bad_documents_and_games() {
        assert!(merge(&json!([1]), "od", &[], false).is_err());
        assert!(merge(&json!({"apps": 3}), "od", &[], false).is_err());
        let bad = vec![StreamGame {
            game_uuid: "x".into(),
            name: "y".into(),
        }];
        assert!(clean_games(bad).is_err());
    }
}
