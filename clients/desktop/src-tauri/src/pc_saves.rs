//! Cross-device PC save sync (INSP-1).
//!
//! The companion packs a game's save folders into one zip, the server keeps
//! revisions of it, and another PC restores the newest one. Each folder is
//! stored under a key derived from its *template* (for example
//! `<winDocuments>/My Games/Title/Saves`), not from this PC's path, so the
//! same folder lines up on every machine.
//!
//! Packing is deterministic (sorted names, fixed timestamps), so the same
//! files always produce the same bytes and the server can tell "nothing
//! changed" from the hash alone. Restoring first zips each existing folder
//! into a local backup, then writes the archive's files over it. Files that
//! exist here but not in the archive are left alone.

use std::fs::{self, File};
use std::io::{self, Cursor, Read, Write};
use std::path::{Component, Path, PathBuf};

use serde::Deserialize;
use sha2::{Digest, Sha256};
use zip::write::{SimpleFileOptions, ZipWriter};
use zip::{CompressionMethod, DateTime, ZipArchive};

const MAX_FILES: usize = 20_000;
const DEFAULT_MAX_BYTES: u64 = 64 * 1024 * 1024;
const MAX_FOLDERS: usize = 32;
pub const NO_SAVES: &str = "no_saves";

#[derive(Deserialize, Clone, Debug)]
pub struct SaveFolder {
    /// The manifest template; identical on every PC.
    pub template: String,
    /// The template expanded for this PC.
    pub path: String,
}

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn hex(digest: impl AsRef<[u8]>) -> String {
    digest.as_ref().iter().map(|b| format!("{b:02x}")).collect()
}

/// Stable archive folder name for a save template.
pub fn folder_key(template: &str) -> String {
    let normalized = template.trim().replace('\\', "/");
    hex(Sha256::digest(normalized.trim_end_matches('/').as_bytes()))[..16].to_string()
}

fn check_folders(folders: &[SaveFolder]) -> Result<(), String> {
    if folders.is_empty() || folders.len() > MAX_FOLDERS {
        return Err(format!("Expected 1 to {MAX_FOLDERS} save folders"));
    }
    for folder in folders {
        let path = Path::new(&folder.path);
        if !path.is_absolute() || path.components().any(|c| c == Component::ParentDir) {
            return Err(format!(
                "Save folder must be an absolute path: {}",
                folder.path
            ));
        }
    }
    Ok(())
}

/// Relative file paths under `root`, sorted, skipping links.
fn walk(root: &Path, files: &mut Vec<PathBuf>, limit: usize) -> Result<(), String> {
    let mut stack = vec![PathBuf::new()];
    while let Some(rel) = stack.pop() {
        let entries = match fs::read_dir(root.join(&rel)) {
            Ok(entries) => entries,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(e) => return Err(err(e)),
        };
        for entry in entries {
            let entry = entry.map_err(err)?;
            let kind = entry.file_type().map_err(err)?;
            let child = rel.join(entry.file_name());
            if kind.is_dir() {
                stack.push(child);
            } else if kind.is_file() {
                files.push(child);
                if files.len() > limit {
                    return Err("Too many save files to sync".into());
                }
            }
        }
    }
    files.sort();
    Ok(())
}

fn entry_name(key: &str, rel: &Path) -> Option<String> {
    let mut parts = vec![key.to_string()];
    for component in rel.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_str()?.to_string()),
            _ => return None,
        }
    }
    Some(parts.join("/"))
}

fn options() -> SimpleFileOptions {
    SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .last_modified_time(DateTime::default())
        .unix_permissions(0o644)
}

/// Zip every file of the folders that exist here. `Err(NO_SAVES)` when none do.
pub fn pack(folders: &[SaveFolder], max_bytes: u64) -> Result<Vec<u8>, String> {
    check_folders(folders)?;
    let mut named: Vec<(String, PathBuf)> = Vec::new();
    for folder in folders {
        let key = folder_key(&folder.template);
        let root = PathBuf::from(&folder.path);
        let mut files = Vec::new();
        walk(&root, &mut files, MAX_FILES)?;
        for rel in files {
            if let Some(name) = entry_name(&key, &rel) {
                named.push((name, root.join(rel)));
            }
        }
    }
    if named.is_empty() {
        return Err(NO_SAVES.into());
    }
    if named.len() > MAX_FILES {
        return Err("Too many save files to sync".into());
    }
    named.sort_by(|a, b| a.0.cmp(&b.0));
    named.dedup_by(|a, b| a.0 == b.0);
    let mut total = 0u64;
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let mut buf = Vec::new();
    for (name, path) in named {
        buf.clear();
        File::open(&path)
            .and_then(|mut f| f.read_to_end(&mut buf))
            .map_err(err)?;
        total += buf.len() as u64;
        if total > max_bytes {
            return Err("These saves are larger than the sync limit".into());
        }
        writer.start_file(name, options()).map_err(err)?;
        writer.write_all(&buf).map_err(err)?;
    }
    Ok(writer.finish().map_err(err)?.into_inner())
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[derive(Debug, Default, PartialEq, serde::Serialize)]
pub struct RestoreReport {
    pub files: usize,
    pub backups: Vec<String>,
}

/// Back up each existing target folder, then write the archive's files over it.
pub fn restore(
    archive: &[u8],
    folders: &[SaveFolder],
    backup_dir: &Path,
    max_bytes: u64,
) -> Result<RestoreReport, String> {
    check_folders(folders)?;
    let mut zip = ZipArchive::new(Cursor::new(archive)).map_err(err)?;
    if zip.len() > MAX_FILES {
        return Err("The save archive has too many files".into());
    }
    let mut report = RestoreReport::default();
    let stamp = now_secs();
    for folder in folders {
        let root = PathBuf::from(&folder.path);
        let key = folder_key(&folder.template);
        let prefix = format!("{key}/");
        let has_entries = zip
            .file_names()
            .any(|n| n.is_ok_and(|n| n.starts_with(&prefix)));
        if !has_entries {
            continue;
        }
        if root.is_dir() {
            let snapshot = SaveFolder {
                template: folder.template.clone(),
                path: folder.path.clone(),
            };
            match pack(std::slice::from_ref(&snapshot), u64::MAX) {
                Ok(bytes) => {
                    fs::create_dir_all(backup_dir).map_err(err)?;
                    let target = backup_dir.join(format!("{key}-{stamp}.zip"));
                    fs::write(&target, bytes).map_err(err)?;
                    report.backups.push(target.to_string_lossy().into_owned());
                }
                Err(e) if e == NO_SAVES => {}
                Err(e) => return Err(e),
            }
        }
    }
    let mut total = 0u64;
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(err)?;
        if entry.is_dir() {
            continue;
        }
        let Some(name) = entry.enclosed_name() else {
            return Err("The save archive has an unsafe file name".into());
        };
        let mut parts = name.components();
        let Some(Component::Normal(first)) = parts.next() else {
            continue;
        };
        let Some(folder) = folders
            .iter()
            .find(|f| folder_key(&f.template) == first.to_string_lossy())
        else {
            continue;
        };
        let rel: PathBuf = parts.collect();
        if rel.as_os_str().is_empty() {
            continue;
        }
        total += entry.size();
        if total > max_bytes {
            return Err("The save archive is larger than the sync limit".into());
        }
        let target = Path::new(&folder.path).join(rel);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(err)?;
        }
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).map_err(err)?;
        super::install_recovery::atomic_write(&target, &bytes).map_err(err)?;
        report.files += 1;
    }
    Ok(report)
}

#[tauri::command]
pub fn pc_save_pack(folders: Vec<SaveFolder>) -> Result<tauri::ipc::Response, String> {
    pack(&folders, DEFAULT_MAX_BYTES).map(tauri::ipc::Response::new)
}

#[derive(Deserialize)]
struct RestoreHeader {
    folders: Vec<SaveFolder>,
    backup_dir: String,
}

/// Body: the raw zip. Header `x-oneirodex-restore`: `{folders, backup_dir}` JSON.
#[tauri::command]
pub fn pc_save_restore(request: tauri::ipc::Request<'_>) -> Result<RestoreReport, String> {
    let tauri::ipc::InvokeBody::Raw(archive) = request.body() else {
        return Err("Expected the save archive as raw bytes".into());
    };
    let header = request
        .headers()
        .get("x-oneirodex-restore")
        .ok_or("Missing restore folders")?;
    let parsed: RestoreHeader = serde_json::from_slice(header.as_bytes()).map_err(err)?;
    let backup_dir = PathBuf::from(&parsed.backup_dir);
    if !backup_dir.is_absolute() {
        return Err("Backup folder must be an absolute path".into());
    }
    restore(archive, &parsed.folders, &backup_dir, DEFAULT_MAX_BYTES * 4)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(template: &str, path: &Path) -> SaveFolder {
        SaveFolder {
            template: template.into(),
            path: path.to_string_lossy().into_owned(),
        }
    }

    #[test]
    fn key_ignores_slash_style_and_trailing_slash() {
        assert_eq!(folder_key("<home>/Game/"), folder_key("<home>\\Game"));
        assert_eq!(folder_key("a").len(), 16);
    }

    #[test]
    fn pack_is_deterministic_and_skips_missing_folders() {
        let temp = tempfile::tempdir().unwrap();
        let saves = temp.path().join("saves");
        fs::create_dir_all(saves.join("slot")).unwrap();
        fs::write(saves.join("slot/one.sav"), b"1").unwrap();
        fs::write(saves.join("config.ini"), b"c").unwrap();
        let folders = vec![
            folder("<home>/Game", &saves),
            folder("<home>/Missing", &temp.path().join("nope")),
        ];
        let first = pack(&folders, DEFAULT_MAX_BYTES).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1100));
        fs::write(saves.join("config.ini"), b"c").unwrap();
        assert_eq!(first, pack(&folders, DEFAULT_MAX_BYTES).unwrap());
        let zip = ZipArchive::new(Cursor::new(first)).unwrap();
        let key = folder_key("<home>/Game");
        let mut names: Vec<_> = zip.file_names().map(|n| n.unwrap().into_owned()).collect();
        names.sort();
        assert_eq!(
            names,
            vec![format!("{key}/config.ini"), format!("{key}/slot/one.sav")]
        );
    }

    #[test]
    fn pack_reports_no_saves_and_size_limit() {
        let temp = tempfile::tempdir().unwrap();
        let empty = vec![folder("<home>/Game", &temp.path().join("none"))];
        assert_eq!(pack(&empty, DEFAULT_MAX_BYTES).unwrap_err(), NO_SAVES);
        fs::write(temp.path().join("big.sav"), vec![0u8; 100]).unwrap();
        let one = vec![folder("<home>/Game", temp.path())];
        assert!(pack(&one, 10).is_err());
        assert!(pack(&[], 10).is_err());
        assert!(pack(&[folder("x", Path::new("relative"))], 10).is_err());
    }

    #[test]
    fn restore_backs_up_then_overwrites_on_another_pc() {
        let temp = tempfile::tempdir().unwrap();
        let pc_a = temp.path().join("a");
        fs::create_dir_all(&pc_a).unwrap();
        fs::write(pc_a.join("slot1.sav"), b"new").unwrap();
        let archive = pack(&[folder("<winDocuments>/Game", &pc_a)], DEFAULT_MAX_BYTES).unwrap();

        let pc_b = temp.path().join("b");
        fs::create_dir_all(&pc_b).unwrap();
        fs::write(pc_b.join("slot1.sav"), b"old").unwrap();
        fs::write(pc_b.join("local-only.cfg"), b"keep").unwrap();
        let backups = temp.path().join("backups");
        let report = restore(
            &archive,
            &[folder("<winDocuments>/Game", &pc_b)],
            &backups,
            DEFAULT_MAX_BYTES,
        )
        .unwrap();
        assert_eq!(report.files, 1);
        assert_eq!(report.backups.len(), 1);
        assert_eq!(fs::read(pc_b.join("slot1.sav")).unwrap(), b"new");
        assert_eq!(fs::read(pc_b.join("local-only.cfg")).unwrap(), b"keep");
        let backup = fs::read(&report.backups[0]).unwrap();
        let mut zip = ZipArchive::new(Cursor::new(backup)).unwrap();
        assert_eq!(zip.len(), 2);
        let key = folder_key("<winDocuments>/Game");
        let mut old = String::new();
        zip.by_name(&format!("{key}/slot1.sav"))
            .unwrap()
            .read_to_string(&mut old)
            .unwrap();
        assert_eq!(old, "old");
    }

    #[test]
    fn restore_creates_missing_folder_and_ignores_unknown_keys() {
        let temp = tempfile::tempdir().unwrap();
        let src = temp.path().join("src");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("s.sav"), b"x").unwrap();
        let archive = pack(&[folder("<home>/A", &src)], DEFAULT_MAX_BYTES).unwrap();
        let dest = temp.path().join("fresh/dir");
        let report = restore(
            &archive,
            &[
                folder("<home>/A", &dest),
                folder("<home>/B", &temp.path().join("b")),
            ],
            &temp.path().join("bk"),
            DEFAULT_MAX_BYTES,
        )
        .unwrap();
        assert_eq!(report.files, 1);
        assert!(report.backups.is_empty());
        assert_eq!(fs::read(dest.join("s.sav")).unwrap(), b"x");
        assert!(!temp.path().join("b").exists());
    }
}
