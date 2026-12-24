//! Add installed games to Steam as non-Steam shortcuts (INSP-9).
//!
//! Each shortcut runs this companion with the game's `oneirodex://launch/<game>`
//! link, so Steam (and Steam Big Picture / Game Mode on a Deck) starts games the
//! same way a link does: the companion looks the game up in its own install
//! records and asks before launching. Steam never learns a game's executable.
//!
//! Steam rewrites `shortcuts.vdf` when it exits, so changes show after Steam is
//! restarted. The first time a user's file is changed, the original is kept as
//! `shortcuts.vdf.oneirodex-backup` beside it.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::steam_vdf::{self, Shortcut};

const MAX_GAMES: usize = 5_000;
const MAX_NAME: usize = 300;
const MAX_ART_BYTES: usize = 12 * 1024 * 1024;
const BACKUP_SUFFIX: &str = "oneirodex-backup";

#[derive(Serialize)]
pub struct SteamUser {
    id: String,
    shortcuts: usize,
}

#[derive(Deserialize)]
pub struct SteamGame {
    game_uuid: String,
    name: String,
}

#[derive(Serialize)]
pub struct SteamSyncReport {
    user: String,
    added: usize,
    updated: usize,
    removed: usize,
    kept_other: usize,
    /// Game UUID → Steam's id for its shortcut (names the artwork files).
    app_ids: BTreeMap<String, u32>,
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// Where Steam says it is installed, which can be any drive.
#[cfg(windows)]
fn registry_steam_dirs() -> impl Iterator<Item = PathBuf> {
    use windows_registry::{CURRENT_USER, LOCAL_MACHINE};

    [
        (CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
        (
            LOCAL_MACHINE,
            r"SOFTWARE\WOW6432Node\Valve\Steam",
            "InstallPath",
        ),
        (LOCAL_MACHINE, r"SOFTWARE\Valve\Steam", "InstallPath"),
    ]
    .into_iter()
    .filter_map(|(hive, key, value)| hive.open(key).ok()?.get_string(value).ok())
    .filter(|dir| !dir.trim().is_empty())
    .map(PathBuf::from)
}

/// Every `userdata` folder a Steam install on this machine may use.
fn userdata_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Some(dir) = std::env::var_os("ONEIRODEX_STEAM_DIR") {
        roots.push(PathBuf::from(dir).join("userdata"));
    }
    #[cfg(windows)]
    roots.extend(registry_steam_dirs().map(|dir| dir.join("userdata")));
    #[cfg(windows)]
    for var in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Some(base) = std::env::var_os(var) {
            roots.push(PathBuf::from(base).join("Steam").join("userdata"));
        }
    }
    if let Some(home) = home() {
        #[cfg(target_os = "linux")]
        {
            roots.push(home.join(".steam/steam/userdata"));
            roots.push(home.join(".local/share/Steam/userdata"));
            roots.push(home.join(".var/app/com.valvesoftware.Steam/.local/share/Steam/userdata"));
        }
        #[cfg(target_os = "macos")]
        roots.push(home.join("Library/Application Support/Steam/userdata"));
        #[cfg(not(any(target_os = "linux", target_os = "macos")))]
        let _ = home;
    }
    let mut seen = Vec::new();
    roots
        .into_iter()
        .filter_map(|root| fs::canonicalize(root).ok())
        .filter(|root| {
            let fresh = !seen.contains(root);
            if fresh {
                seen.push(root.clone());
            }
            fresh
        })
        .collect()
}

/// Steam account folders (`userdata/<numeric id>`), id → folder.
fn user_dirs() -> BTreeMap<String, PathBuf> {
    let mut users = BTreeMap::new();
    for root in userdata_roots() {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let numeric =
                !name.is_empty() && name.len() <= 20 && name.bytes().all(|b| b.is_ascii_digit());
            if !numeric || name == "0" || !entry.path().is_dir() {
                continue;
            }
            users.entry(name).or_insert_with(|| entry.path());
        }
    }
    users
}

fn shortcuts_file(user_dir: &Path) -> PathBuf {
    user_dir.join("config").join("shortcuts.vdf")
}

fn read_root(path: &Path) -> Result<steam_vdf::Map, String> {
    match fs::read(path) {
        Ok(bytes) => steam_vdf::parse(&bytes),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(format!("Could not read Steam shortcuts: {error}")),
    }
}

fn count_entries(root: &steam_vdf::Map) -> usize {
    root.iter()
        .find(|(key, _)| key.eq_ignore_ascii_case(b"shortcuts"))
        .map(|(_, value)| match value {
            steam_vdf::Value::Map(entries) => entries.len(),
            _ => 0,
        })
        .unwrap_or(0)
}

/// What Steam runs for every Oneirodex shortcut: this companion (the AppImage
/// file rather than its temporary mount on Linux), or `open` on macOS so the
/// link reaches the running app.
fn launcher() -> Result<(String, String), String> {
    #[cfg(target_os = "macos")]
    {
        Ok(("\"/usr/bin/open\"".to_string(), "\"/usr/bin/\"".to_string()))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let exe = std::env::var_os("APPIMAGE")
            .map(PathBuf::from)
            .filter(|path| path.is_file())
            .map(Ok)
            .unwrap_or_else(std::env::current_exe)
            .map_err(|error| format!("Could not find the companion executable: {error}"))?;
        let dir = exe
            .parent()
            .map(|dir| dir.to_string_lossy().to_string())
            .unwrap_or_default();
        Ok((
            format!("\"{}\"", exe.to_string_lossy()),
            format!("\"{dir}\""),
        ))
    }
}

fn valid_uuid(id: &str) -> bool {
    id.len() == 36
        && id.char_indices().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => c == '-',
            _ => c.is_ascii_hexdigit(),
        })
}

fn clean_games(games: Vec<SteamGame>) -> Result<Vec<(String, String)>, String> {
    if games.len() > MAX_GAMES {
        return Err("Too many games for one Steam sync.".into());
    }
    games
        .into_iter()
        .map(|game| {
            let id = game.game_uuid.trim().to_ascii_lowercase();
            let name = game.name.trim().replace(['\0', '\r', '\n'], " ");
            if !valid_uuid(&id) || name.is_empty() || name.chars().count() > MAX_NAME {
                return Err("A game in the Steam sync list is not valid.".to_string());
            }
            Ok((id, name))
        })
        .collect()
}

#[tauri::command]
pub fn steam_users() -> Vec<SteamUser> {
    user_dirs()
        .into_iter()
        .map(|(id, dir)| SteamUser {
            shortcuts: read_root(&shortcuts_file(&dir))
                .map(|root| count_entries(&root))
                .unwrap_or(0),
            id,
        })
        .collect()
}

/// Write `games` as Steam shortcuts for every account (or the ones named).
/// With `prune`, Oneirodex shortcuts for games not in the list are removed.
#[tauri::command]
pub fn steam_sync_shortcuts(
    games: Vec<SteamGame>,
    prune: bool,
    users: Option<Vec<String>>,
) -> Result<Vec<SteamSyncReport>, String> {
    let games = clean_games(games)?;
    let (exe, start_dir) = launcher()?;
    let wanted: Vec<Shortcut> = games
        .iter()
        .map(|(id, name)| Shortcut {
            game_uuid: id.clone(),
            name: name.clone(),
            exe: exe.clone(),
            start_dir: start_dir.clone(),
        })
        .collect();
    let all = user_dirs();
    if all.is_empty() {
        return Err("Steam is not installed for this user, or has never been signed in.".into());
    }
    let mut reports = Vec::new();
    for (id, dir) in all {
        if let Some(only) = &users {
            if !only.contains(&id) {
                continue;
            }
        }
        let path = shortcuts_file(&dir);
        let root = read_root(&path)?;
        let (merged, report) = steam_vdf::merge(&root, &wanted, prune);
        if path.exists() {
            let backup = path.with_extension(format!("vdf.{BACKUP_SUFFIX}"));
            if !backup.exists() {
                fs::copy(&path, &backup)
                    .map_err(|error| format!("Could not back up Steam shortcuts: {error}"))?;
            }
        } else if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        crate::install_recovery::atomic_write(&path, &steam_vdf::serialize(&merged))
            .map_err(|error| format!("Could not write Steam shortcuts: {error}"))?;
        reports.push(SteamSyncReport {
            user: id,
            added: report.added,
            updated: report.updated,
            removed: report.removed,
            kept_other: report.kept_other,
            app_ids: wanted
                .iter()
                .map(|shortcut| (shortcut.game_uuid.clone(), shortcut.app_id()))
                .collect(),
        });
    }
    Ok(reports)
}

/// Save one piece of artwork (`portrait`, `hero`, `header` or `logo`, PNG or
/// JPEG) into a Steam account's grid folder for a shortcut.
#[tauri::command]
pub fn steam_write_artwork(
    user: String,
    app_id: u32,
    kind: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    if app_id & 0x8000_0000 == 0 {
        return Err("Not a shortcut id.".into());
    }
    if bytes.len() > MAX_ART_BYTES {
        return Err("Artwork is too large.".into());
    }
    let stem = steam_vdf::artwork_stem(app_id, &kind).ok_or("Unknown artwork kind.")?;
    let ext = steam_vdf::image_extension(&bytes).ok_or("Artwork must be PNG or JPEG.")?;
    let dir = user_dirs()
        .remove(&user)
        .ok_or("That Steam account was not found.")?
        .join("config")
        .join("grid");
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    for other in ["png", "jpg"] {
        if other != ext {
            let _ = fs::remove_file(dir.join(format!("{stem}.{other}")));
        }
    }
    crate::install_recovery::atomic_write(&dir.join(format!("{stem}.{ext}")), &bytes)
        .map_err(|error| format!("Could not save artwork: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const GAME: &str = "0123abcd-4567-89ab-cdef-0123456789ab";

    #[test]
    fn sync_writes_backs_up_and_refreshes_a_users_shortcuts() {
        let steam = tempfile::tempdir().unwrap();
        let config = steam.path().join("userdata").join("12345").join("config");
        fs::create_dir_all(&config).unwrap();
        fs::create_dir_all(steam.path().join("userdata").join("0")).unwrap();
        let original = steam_vdf::serialize(&vec![(
            b"shortcuts".to_vec(),
            steam_vdf::Value::Map(Vec::new()),
        )]);
        fs::write(config.join("shortcuts.vdf"), &original).unwrap();
        std::env::set_var("ONEIRODEX_STEAM_DIR", steam.path());

        let users = steam_users();
        assert!(users.iter().any(|user| user.id == "12345"));
        assert!(!users.iter().any(|user| user.id == "0"));

        let games = || {
            vec![SteamGame {
                game_uuid: GAME.to_uppercase(),
                name: "Moonfall".into(),
            }]
        };
        let first = steam_sync_shortcuts(games(), true, Some(vec!["12345".into()])).unwrap();
        assert_eq!(first[0].added, 1);
        let app_id = first[0].app_ids[GAME];
        let second = steam_sync_shortcuts(games(), true, Some(vec!["12345".into()])).unwrap();
        assert_eq!((second[0].added, second[0].updated), (0, 1));
        assert_eq!(
            fs::read(config.join("shortcuts.vdf.oneirodex-backup")).unwrap(),
            original
        );
        let root = steam_vdf::parse(&fs::read(config.join("shortcuts.vdf")).unwrap()).unwrap();
        assert_eq!(count_entries(&root), 1);

        let png = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0];
        steam_write_artwork("12345".into(), app_id, "portrait".into(), png.to_vec()).unwrap();
        assert!(config.join("grid").join(format!("{app_id}p.png")).is_file());
        assert!(steam_write_artwork("12345".into(), app_id, "../x".into(), png.to_vec()).is_err());
        assert!(steam_write_artwork("12345".into(), 5, "hero".into(), png.to_vec()).is_err());
        assert!(steam_write_artwork("999".into(), app_id, "hero".into(), png.to_vec()).is_err());
        assert!(
            steam_write_artwork("12345".into(), app_id, "hero".into(), b"GIF89a".to_vec()).is_err()
        );

        let bad = vec![SteamGame {
            game_uuid: "../../x".into(),
            name: "x".into(),
        }];
        assert!(steam_sync_shortcuts(bad, false, None).is_err());
        std::env::remove_var("ONEIRODEX_STEAM_DIR");
    }
}
