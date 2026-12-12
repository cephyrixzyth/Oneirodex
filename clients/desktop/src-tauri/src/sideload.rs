//! Games installed outside Oneirodex (HEROIC-SIDELOAD-01).
//!
//! Launching is confined to the companion's installs folder. A sideloaded game
//! is the one exception, and only the user can make it: a folder becomes
//! launchable for one game only when the user picks it in the operating
//! system's own folder dialog, which the webview cannot drive or answer. The
//! registrations live in `sideloads.json` in the app data folder, written only
//! here. Forgetting a registration never touches the folder.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use tauri::Manager;

const FILE: &str = "sideloads.json";
/// A household with more sideloaded games than this is a runaway loop.
const MAX_SIDELOADS: usize = 512;

/// UNC, device and similar paths are never probed (see `check_path_text_before_probe`).
fn network(path: &Path) -> bool {
    super::is_network_or_device_path(&path.to_string_lossy())
}

fn store_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(super::app_data_dir(app)?.join(FILE))
}

pub fn load(path: &Path) -> BTreeMap<String, String> {
    fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn save(path: &Path, map: &BTreeMap<String, String>) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(map).map_err(|error| error.to_string())?;
    super::install_recovery::atomic_write(path, &bytes).map_err(|error| error.to_string())
}

/// The registered root for `game_uuid`, if `extract` is exactly that folder.
pub fn registered_root(app: &tauri::AppHandle, game_uuid: &str, extract: &Path) -> Option<PathBuf> {
    let map = load(&store_path(app).ok()?);
    let root = PathBuf::from(map.get(game_uuid)?);
    if network(&root) || network(extract) {
        return None;
    }
    let canonical_root = root.canonicalize().ok()?;
    let canonical_extract = extract.canonicalize().ok()?;
    (canonical_root == canonical_extract && canonical_root.is_dir()).then_some(canonical_root)
}

/// Is `folder` a sensible game folder to register? Pure checks on a canonical path.
pub fn check_folder(folder: &Path, app_data: &Path, home: Option<&Path>) -> Result<(), String> {
    if !folder.is_absolute() || folder.parent().is_none() {
        return Err("Pick the game's own folder, not a whole drive.".into());
    }
    if home.is_some_and(|home| folder == home) {
        return Err("Pick the game's own folder, not your home folder.".into());
    }
    if folder.starts_with(app_data) || app_data.starts_with(folder) {
        return Err("That folder belongs to the companion. Pick the game's own folder.".into());
    }
    if !folder.is_dir() {
        return Err("That folder no longer exists.".into());
    }
    Ok(())
}

fn valid_game_uuid(id: &str) -> bool {
    id.len() == 36
        && id.char_indices().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => c == '-',
            _ => c.is_ascii_hexdigit(),
        })
}

#[derive(serde::Serialize)]
pub struct Sideload {
    path: String,
    exe_path: Option<String>,
}

/// Ask the user, in the OS folder dialog, which folder holds this game.
/// `None` when they cancel.
#[tauri::command]
pub async fn pick_sideload_folder(
    app: tauri::AppHandle,
    game_uuid: String,
    game_name: String,
) -> Result<Option<Sideload>, String> {
    use tauri_plugin_dialog::DialogExt;

    if !valid_game_uuid(&game_uuid) {
        return Err("Invalid game".into());
    }
    let title: String = format!("Choose the folder where {game_name} is installed")
        .chars()
        .filter(|c| !c.is_control())
        .take(200)
        .collect();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(picked) = app.dialog().file().set_title(title).blocking_pick_folder() else {
            return Ok(None);
        };
        let picked = picked.into_path().map_err(|error| error.to_string())?;
        if network(&picked) {
            return Err("Network folders can't be registered. Pick a folder on this PC.".into());
        }
        let folder = picked.canonicalize().map_err(|error| error.to_string())?;
        let app_data = super::app_data_dir(&app)?
            .canonicalize()
            .map_err(|error| error.to_string())?;
        let home = app
            .path()
            .home_dir()
            .ok()
            .and_then(|home| home.canonicalize().ok());
        check_folder(&folder, &app_data, home.as_deref())?;
        let path = store_path(&app)?;
        let mut map = load(&path);
        if !map.contains_key(&game_uuid) && map.len() >= MAX_SIDELOADS {
            return Err("Too many registered folders. Remove some first.".into());
        }
        let text = folder.to_string_lossy().into_owned();
        map.insert(game_uuid, text.clone());
        save(&path, &map)?;
        Ok(Some(Sideload {
            exe_path: super::find_likely_exe(&folder, 2),
            path: text,
        }))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Forget a registration. The folder and its files are left exactly as they are.
#[tauri::command]
pub fn forget_sideload(app: tauri::AppHandle, game_uuid: String) -> Result<(), String> {
    let path = store_path(&app)?;
    let mut map = load(&path);
    if map.remove(&game_uuid).is_some() {
        save(&path, &map)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_roots_home_and_the_companions_own_folders() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path().canonicalize().unwrap();
        let app_data = base.join("appdata");
        let game = base.join("Games").join("Fixture");
        fs::create_dir_all(&app_data).unwrap();
        fs::create_dir_all(&game).unwrap();

        assert!(check_folder(&game, &app_data, Some(&base)).is_ok());
        assert!(check_folder(&base, &app_data, Some(&base)).is_err());
        assert!(check_folder(&app_data.join("installs"), &app_data, None).is_err());
        assert!(
            check_folder(&base, &app_data, None).is_err(),
            "contains app data"
        );
        assert!(check_folder(&base.join("missing"), &app_data, None).is_err());
        let root = game.ancestors().last().unwrap();
        assert!(check_folder(root, &app_data, None).is_err());
    }

    #[test]
    fn store_round_trips_and_tolerates_a_corrupt_file() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join(FILE);
        assert!(load(&path).is_empty());
        let mut map = BTreeMap::new();
        map.insert("a".to_string(), "/games/a".to_string());
        save(&path, &map).unwrap();
        assert_eq!(load(&path), map);
        fs::write(&path, b"{not json").unwrap();
        assert!(load(&path).is_empty());
    }

    #[test]
    fn game_ids_must_be_uuids() {
        assert!(valid_game_uuid("0123abcd-4567-89ab-cdef-0123456789ab"));
        assert!(!valid_game_uuid("../../etc/passwd"));
        assert!(!valid_game_uuid("0123abcd_4567_89ab_cdef_0123456789ab"));
    }
}
