//! Why a game will not start, and which files here no game uses.
//!
//! Both only read. `check_install` returns short codes the companion puts into
//! plain words (check-up.ts). `list_leftovers` compares the app's own folders with
//! the install records, and `clear_leftovers` makes that list again and removes
//! only what is still on it, so a path from the page alone can never delete
//! anything. Saves and folders no record knows are listed as such, never chosen.

use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use fs2::FileExt;
use serde::Serialize;

use crate::InstallRecord;

/// Younger files may belong to a download or install that is still running.
const SETTLED: Duration = Duration::from_secs(60 * 60);
const LOW_SPACE: u64 = 1024 * 1024 * 1024;
const MAX_IMPORTS: usize = 512;

// ---------------------------------------------------------------- the check

#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Finding {
    pub code: &'static str,
    /// A file name or a system name to show; never a full path.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

fn finding(code: &'static str, detail: impl Into<Option<String>>) -> Finding {
    Finding {
        code,
        detail: detail.into(),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Os {
    Windows,
    Linux,
    Mac,
}

/// What this computer is, passed in so every case can be tested anywhere.
pub struct Seat<'a> {
    pub os: Os,
    /// `x86_64` or `aarch64`, as in `std::env::consts::ARCH`.
    pub arch: &'a str,
    /// Where Windows finds its own DLLs: (64-bit, 32-bit). None: do not look.
    pub system_dirs: Option<(PathBuf, PathBuf)>,
    /// Whether a Windows program can run here through Proton or Wine.
    pub runs_windows: bool,
    pub free_bytes: Option<u64>,
}

#[derive(Debug, Default, PartialEq, Eq)]
struct Program {
    kind: &'static str,
    arch: &'static str,
    imports: Vec<String>,
}

fn read_at(file: &mut File, at: u64, size: usize) -> Option<Vec<u8>> {
    let mut data = vec![0; size];
    file.seek(SeekFrom::Start(at)).ok()?;
    file.read_exact(&mut data).ok()?;
    Some(data)
}

fn u16_at(data: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(data.get(at..at + 2)?.try_into().ok()?))
}

fn u32_at(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(data.get(at..at + 4)?.try_into().ok()?))
}

/// The system and processor a program file is for, and the DLLs it starts with.
fn read_program(path: &Path) -> Option<Program> {
    let mut file = File::open(path).ok()?;
    let head = read_at(&mut file, 0, 20)?;
    let plain = |kind, arch| {
        Some(Program {
            kind,
            arch,
            imports: Vec::new(),
        })
    };
    if head.starts_with(b"\x7fELF") {
        return plain(
            "linux",
            match u16_at(&head, 18)? {
                0x3e => "x86_64",
                0xb7 => "aarch64",
                0x03 => "x86",
                _ => "",
            },
        );
    }
    if [
        [0xcf, 0xfa, 0xed, 0xfe],
        [0xce, 0xfa, 0xed, 0xfe],
        [0xca, 0xfe, 0xba, 0xbe],
    ]
    .iter()
    .any(|magic| head.starts_with(magic))
    {
        return plain("mac", "");
    }
    if head.starts_with(b"#!") {
        return plain("script", "");
    }
    if !head.starts_with(b"MZ") {
        return plain("unknown", "");
    }
    let Some(new_header) = read_at(&mut file, 0x3c, 4).and_then(|data| u32_at(&data, 0)) else {
        return plain("dos", "");
    };
    let Some(pe) = read_at(&mut file, u64::from(new_header), 24) else {
        return plain("dos", "");
    };
    if !pe.starts_with(b"PE\0\0") {
        return plain("dos", "");
    }
    let arch = match u16_at(&pe, 4)? {
        0x8664 => "x86_64",
        0x014c => "x86",
        0xaa64 => "aarch64",
        _ => "",
    };
    let imports = read_imports(&mut file, u64::from(new_header) + 24, &pe).unwrap_or_default();
    Some(Program {
        kind: "windows",
        arch,
        imports,
    })
}

fn read_imports(file: &mut File, optional_at: u64, pe: &[u8]) -> Option<Vec<String>> {
    let sections = usize::from(u16_at(pe, 6)?);
    let optional_size = usize::from(u16_at(pe, 20)?);
    let optional = read_at(file, optional_at, optional_size)?;
    let directories = match u16_at(&optional, 0)? {
        0x10b => 96,
        0x20b => 112,
        _ => return None,
    };
    let import_at = u32_at(&optional, directories + 8)?;
    if import_at == 0 {
        return Some(Vec::new());
    }
    let table = read_at(file, optional_at + optional_size as u64, sections * 40)?;
    let offset = |address: u32| -> Option<u64> {
        table.as_chunks::<40>().0.iter().find_map(|row| {
            let start = u32_at(row, 12)?;
            let size = u32_at(row, 8)?.max(u32_at(row, 16)?);
            let inside = address.checked_sub(start).filter(|by| *by < size)?;
            Some(u64::from(u32_at(row, 20)?) + u64::from(inside))
        })
    };
    let mut names = Vec::new();
    let first = offset(import_at)?;
    for index in 0..MAX_IMPORTS {
        let Some(row) = read_at(file, first + index as u64 * 20, 20) else {
            break;
        };
        let name = u32_at(&row, 12)?;
        if name == 0 {
            break;
        }
        let Some(at) = offset(name) else { break };
        file.seek(SeekFrom::Start(at)).ok()?;
        let mut text = Vec::new();
        file.take(128).read_to_end(&mut text).ok()?;
        text.truncate(text.iter().position(|byte| *byte == 0).unwrap_or(0));
        if let Ok(text) = String::from_utf8(text) {
            if !text.is_empty() {
                names.push(text);
            }
        }
    }
    Some(names)
}

/// File names in a folder and one level below, in lower case.
fn names_near(dir: &Path) -> BTreeSet<String> {
    let mut names = BTreeSet::new();
    let mut folders = vec![(dir.to_path_buf(), true)];
    while let Some((folder, deeper)) = folders.pop() {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            match entry.file_type() {
                Ok(kind) if kind.is_dir() && deeper => folders.push((entry.path(), false)),
                Ok(kind) if !kind.is_dir() => {
                    names.insert(entry.file_name().to_string_lossy().to_lowercase());
                }
                _ => {}
            }
        }
    }
    names
}

/// Runtimes Windows resolves through a game's manifest instead of a file name.
fn found_another_way(name: &str) -> bool {
    name.starts_with("api-ms-")
        || name.starts_with("ext-ms-")
        || ["80.dll", "90.dll"].iter().any(|end| name.ends_with(end)) && name.starts_with("msvc")
        || name == "mfc80.dll"
        || name == "mfc90.dll"
}

fn missing_dlls(exe: &Path, program: &Program, system: &(PathBuf, PathBuf)) -> Vec<String> {
    let folder = if program.arch == "x86" {
        &system.1
    } else {
        &system.0
    };
    let near = exe.parent().map(names_near).unwrap_or_default();
    let mut missing: Vec<String> = program
        .imports
        .iter()
        .map(|name| name.to_lowercase())
        // A name with a folder in it is not one Windows would look up.
        .filter(|name| !name.contains(['/', '\\', ':']))
        .filter(|name| !found_another_way(name) && !near.contains(name))
        .filter(|name| !folder.join(name).exists())
        .collect();
    missing.sort();
    missing.dedup();
    missing
}

/// Look at one install. An empty list means nothing was found wrong.
pub fn check(folder: &Path, exe: Option<&Path>, seat: &Seat<'_>) -> Vec<Finding> {
    let mut found = Vec::new();
    let mut entries = match fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied => {
            return vec![finding("folder_closed", None)]
        }
        Err(_) => return vec![finding("folder_missing", None)],
    };
    if entries.next().is_none() {
        return vec![finding("folder_empty", None)];
    }
    if seat.free_bytes.is_some_and(|free| free < LOW_SPACE) {
        found.push(finding("low_space", None));
    }
    let Some(exe) = exe else {
        found.push(finding("no_program", None));
        return found;
    };
    let name = exe
        .file_name()
        .map(|name| name.to_string_lossy().into_owned());
    let Ok(metadata) = fs::metadata(exe) else {
        found.push(finding("program_missing", name));
        return found;
    };
    if metadata.len() == 0 {
        found.push(finding("program_empty", name));
        return found;
    }
    let Some(program) = read_program(exe) else {
        found.push(finding("program_closed", name));
        return found;
    };
    let here = match seat.os {
        Os::Windows => "windows",
        Os::Linux => "linux",
        Os::Mac => "mac",
    };
    match program.kind {
        "dos" => found.push(finding("dos_program", name)),
        "script" | "unknown" => {}
        kind if kind == here => {
            // 32-bit Windows programs run on 64-bit Windows, and Windows on ARM runs both.
            let other = match (seat.os, program.arch, seat.arch) {
                (_, "", _) => false,
                (Os::Windows, "x86" | "x86_64", _) => false,
                (Os::Linux, "x86", "x86_64") => false,
                (_, wanted, own) => wanted != own,
            };
            if other {
                found.push(finding("other_processor", name));
            }
        }
        "windows" if seat.os == Os::Linux => {
            if !seat.runs_windows {
                found.push(finding("needs_proton", name));
            }
        }
        kind => found.push(finding("other_system", Some(kind.to_string()))),
    }
    #[cfg(unix)]
    if program.kind == here {
        use std::os::unix::fs::PermissionsExt;
        if metadata.permissions().mode() & 0o111 == 0 {
            found.push(finding("not_runnable", None));
        }
    }
    if let (Os::Windows, "windows", Some(system)) = (seat.os, program.kind, &seat.system_dirs) {
        for dll in missing_dlls(exe, &program, system) {
            found.push(finding("missing_dll", Some(dll)));
        }
    }
    found
}

// ------------------------------------------------------------- the clean-up

#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Leftover {
    pub path: String,
    /// `partial`, `archive`, `stage`, `installer`, `previous`, `saves` or `folder`.
    pub kind: &'static str,
    /// The first part of the file name, which is the game's id for our own files.
    pub name: String,
    pub bytes: u64,
    pub days: u64,
}

/// The install records, as sets of the paths they use.
#[derive(Default)]
struct Used {
    /// Extracted folders, snapshots to reinstall from, and archives still needed.
    needed: BTreeSet<PathBuf>,
    /// Archives of games that are installed: only good for installing again.
    installers: BTreeSet<PathBuf>,
    /// The copy an update replaced.
    previous: BTreeSet<PathBuf>,
}

/// A recorded path as written and as it really is, so either one matches.
fn places(path: Option<&str>, roots: &[&Path]) -> Vec<PathBuf> {
    let Some(path) = path.map(Path::new).filter(|path| path.is_absolute()) else {
        return Vec::new();
    };
    let mut found = vec![path.to_path_buf()];
    // Looking at a network path would sign in to that computer, unless it is our own folder.
    if roots
        .iter()
        .any(|root| crate::check_path_text_before_probe(path, root).is_ok())
    {
        found.extend(path.canonicalize());
    }
    found
}

impl Used {
    fn new(records: &[InstallRecord], others: &[String], roots: &[&Path]) -> Self {
        let mut used = Used::default();
        for record in records {
            let archive = places(Some(&record.archive_path), roots);
            let folder = places(Some(&record.extract_path), roots);
            if !record.pending_uninstall && folder.iter().any(|path| path.is_dir()) {
                used.installers.extend(archive);
            } else {
                used.needed.extend(archive);
            }
            used.needed.extend(folder);
            used.needed
                .extend(places(record.retained_path.as_deref(), roots));
            if let Some(old) = &record.superseded {
                used.previous.extend(places(Some(&old.archive_path), roots));
                used.previous.extend(places(Some(&old.extract_path), roots));
                used.previous
                    .extend(places(old.retained_path.as_deref(), roots));
            }
        }
        for path in others {
            used.needed.extend(places(Some(path), roots));
        }
        used.previous.retain(|path| !used.needed.contains(path));
        used
    }
}

fn size_of(path: &Path) -> u64 {
    let Ok(metadata) = fs::symlink_metadata(path) else {
        return 0;
    };
    if !metadata.is_dir() {
        return metadata.len();
    }
    fs::read_dir(path)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| size_of(&entry.path()))
        .sum()
}

/// Whether an install is running that owns this staging folder.
fn install_running(installs: &Path, game: &str) -> bool {
    File::open(installs.join(format!(".{game}.install.lock")))
        .is_ok_and(|lock| lock.try_lock_exclusive().is_err())
}

fn starts_with_any(dir: &Path, prefix: &str) -> bool {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .any(|entry| entry.file_name().to_string_lossy().starts_with(prefix))
}

/// `.game.staging-1-2` and `.game.previous-1-2` as (game, is staging).
fn stage_name(name: &str) -> Option<(&str, bool)> {
    let rest = name.strip_prefix('.')?;
    let (at, staging) = rest
        .find(".staging-")
        .map(|at| (at, true))
        .or_else(|| rest.find(".previous-").map(|at| (at, false)))?;
    (at > 0).then(|| (&rest[..at], staging))
}

fn leftovers(downloads: &Path, installs: &Path, used: &Used, now: SystemTime) -> Vec<Leftover> {
    let mut found = Vec::new();
    for (root, folders) in [(downloads, false), (installs, true)] {
        for entry in fs::read_dir(root).into_iter().flatten().flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            // A link points at something that is not ours.
            let Ok(metadata) = fs::symlink_metadata(&path) else {
                continue;
            };
            if metadata.file_type().is_symlink() || metadata.is_dir() != folders {
                continue;
            }
            let Ok(full) = path.canonicalize() else {
                continue;
            };
            let age = metadata
                .modified()
                .ok()
                .and_then(|then| now.duration_since(then).ok())
                .unwrap_or_default();
            let among = |set: &BTreeSet<PathBuf>| set.contains(&path) || set.contains(&full);
            let kind = if among(&used.needed) {
                continue;
            } else if among(&used.installers) {
                "installer"
            } else if among(&used.previous) {
                "previous"
            } else if age < SETTLED {
                continue;
            } else if !folders {
                if name.ends_with(".part") {
                    "partial"
                } else if name.ends_with(".zip") {
                    "archive"
                } else {
                    continue;
                }
            } else if name.ends_with(".kept-saves") {
                "saves"
            } else if let Some((game, staging)) = stage_name(&name) {
                // The next install of this game may still need these to recover.
                let recovering = starts_with_any(
                    installs,
                    &format!(".{game}{}", crate::GAME_INSTALL_READY_MARKER),
                );
                if recovering
                    || install_running(installs, game)
                    || (!staging && !installs.join(game).is_dir())
                {
                    continue;
                }
                "stage"
            } else if name.starts_with('.') {
                continue;
            } else {
                "folder"
            };
            found.push(Leftover {
                name: name
                    .trim_start_matches('.')
                    .split('.')
                    .next()
                    .unwrap_or_default()
                    .to_string(),
                bytes: size_of(&path),
                days: age.as_secs() / 86_400,
                path: path.to_string_lossy().into_owned(),
                kind,
            });
        }
    }
    found.sort_by(|a, b| b.bytes.cmp(&a.bytes).then_with(|| a.path.cmp(&b.path)));
    found
}

#[derive(Serialize, Debug, Default, PartialEq, Eq)]
pub struct Cleared {
    pub removed: usize,
    pub bytes: u64,
    /// Names of what could not be removed, such as a file that is in use.
    pub failed: Vec<String>,
}

fn clear(list: Vec<Leftover>, wanted: &[String]) -> Cleared {
    let mut done = Cleared::default();
    for item in list.into_iter().filter(|item| wanted.contains(&item.path)) {
        match crate::remove_path_inner(Path::new(&item.path)) {
            Ok(()) => {
                done.removed += 1;
                done.bytes += item.bytes;
            }
            Err(_) => done.failed.push(
                Path::new(&item.path)
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_default(),
            ),
        }
    }
    done
}

// ---------------------------------------------------------------- commands

fn current_leftovers(app: &tauri::AppHandle, in_use: &[String]) -> Result<Vec<Leftover>, String> {
    let downloads = crate::resolve_subdir(app, "downloads")?;
    let installs = crate::installs_root(app)?;
    // A record file that cannot be read stops here: without it everything looks unused.
    let records: Vec<InstallRecord> = crate::load_installs(app.clone())?
        .installs
        .into_values()
        .collect();
    let used = Used::new(&records, in_use, &[&downloads, &installs]);
    Ok(leftovers(&downloads, &installs, &used, SystemTime::now()))
}

#[tauri::command]
pub async fn list_leftovers(
    app: tauri::AppHandle,
    in_use: Vec<String>,
) -> Result<Vec<Leftover>, String> {
    tauri::async_runtime::spawn_blocking(move || current_leftovers(&app, &in_use))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn clear_leftovers(
    app: tauri::AppHandle,
    in_use: Vec<String>,
    paths: Vec<String>,
) -> Result<Cleared, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(clear(current_leftovers(&app, &in_use)?, &paths))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(windows)]
fn system_dirs() -> Option<(PathBuf, PathBuf)> {
    let windows = PathBuf::from(std::env::var_os("SystemRoot")?);
    let system = windows.join("System32");
    let small = windows.join("SysWOW64");
    system
        .is_dir()
        .then(|| (system.clone(), if small.is_dir() { small } else { system }))
}

#[cfg(not(windows))]
fn system_dirs() -> Option<(PathBuf, PathBuf)> {
    None
}

#[cfg(target_os = "linux")]
fn runs_windows() -> bool {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    crate::proton::pick_runner(&|name| std::env::var(name).ok(), home.as_deref()).is_some()
}

#[cfg(not(target_os = "linux"))]
fn runs_windows() -> bool {
    false
}

#[tauri::command]
pub async fn check_install(
    app: tauri::AppHandle,
    game_uuid: String,
    extract_path: String,
    exe_path: Option<String>,
) -> Result<Vec<Finding>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let folder = PathBuf::from(&extract_path);
        // The same folders `launch_game` accepts.
        let root = match crate::sideload::registered_root(&app, &game_uuid, &folder) {
            Some(root) => root,
            // A folder the member picked and has moved or deleted since.
            None if !crate::is_network_or_device_path(&extract_path) && !folder.exists() => {
                return Ok(vec![finding("folder_missing", None)]);
            }
            None => {
                let installs = crate::installs_root(&app)?;
                crate::ensure_path_strictly_under_root(&folder, &installs)?;
                installs
            }
        };
        let exe = match exe_path.filter(|path| !path.is_empty()) {
            Some(path) => {
                let path = PathBuf::from(path);
                crate::ensure_path_under_root(&path, &root)?;
                Some(path)
            }
            None => crate::find_likely_exe(&folder, 2).map(PathBuf::from),
        };
        let seat = Seat {
            os: if cfg!(windows) {
                Os::Windows
            } else if cfg!(target_os = "macos") {
                Os::Mac
            } else {
                Os::Linux
            },
            arch: std::env::consts::ARCH,
            system_dirs: system_dirs(),
            runs_windows: runs_windows(),
            free_bytes: fs2::available_space(&folder).ok(),
        };
        Ok(check(&folder, exe.as_deref(), &seat))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seat(os: Os) -> Seat<'static> {
        Seat {
            os,
            arch: "x86_64",
            system_dirs: None,
            runs_windows: false,
            free_bytes: None,
        }
    }

    fn put(data: &mut [u8], at: usize, value: &[u8]) {
        data[at..at + value.len()].copy_from_slice(value);
    }

    /// A Windows program with one section that holds its import names.
    fn windows_program(machine: u16, imports: &[&str]) -> Vec<u8> {
        let wide = machine != 0x014c;
        let optional: usize = if wide { 240 } else { 224 };
        let directories = if wide { 112 } else { 96 };
        let mut data = vec![0u8; 0x1000];
        put(&mut data, 0, b"MZ");
        put(&mut data, 0x3c, &0x80u32.to_le_bytes());
        put(&mut data, 0x80, b"PE\0\0");
        put(&mut data, 0x84, &machine.to_le_bytes());
        put(&mut data, 0x86, &1u16.to_le_bytes());
        put(&mut data, 0x94, &(optional as u16).to_le_bytes());
        let magic: u16 = if wide { 0x20b } else { 0x10b };
        put(&mut data, 0x98, &magic.to_le_bytes());
        put(&mut data, 0x98 + directories + 8, &0x2000u32.to_le_bytes());
        let section = 0x98 + optional;
        put(&mut data, section + 8, &0x800u32.to_le_bytes());
        put(&mut data, section + 12, &0x2000u32.to_le_bytes());
        put(&mut data, section + 16, &0x800u32.to_le_bytes());
        put(&mut data, section + 20, &0x400u32.to_le_bytes());
        for (index, name) in imports.iter().enumerate() {
            let at = 0x200 + index * 64;
            put(
                &mut data,
                0x400 + index * 20 + 12,
                &(0x2000 + at as u32).to_le_bytes(),
            );
            put(&mut data, 0x400 + at, name.as_bytes());
        }
        data
    }

    fn codes(found: &[Finding]) -> Vec<&'static str> {
        found.iter().map(|item| item.code).collect()
    }

    #[test]
    fn says_what_is_wrong_with_the_folder() {
        let work = tempfile::tempdir().unwrap();
        let game = work.path().join("game");
        assert_eq!(
            codes(&check(&game, None, &seat(Os::Windows))),
            ["folder_missing"]
        );
        fs::create_dir(&game).unwrap();
        assert_eq!(
            codes(&check(&game, None, &seat(Os::Windows))),
            ["folder_empty"]
        );
        fs::write(game.join("readme.txt"), "hello").unwrap();
        assert_eq!(
            codes(&check(&game, None, &seat(Os::Windows))),
            ["no_program"]
        );
        let exe = game.join("Game.exe");
        assert_eq!(
            check(&game, Some(&exe), &seat(Os::Windows)),
            [finding("program_missing", Some("Game.exe".to_string()))]
        );
        fs::write(&exe, "").unwrap();
        assert_eq!(
            codes(&check(&game, Some(&exe), &seat(Os::Windows))),
            ["program_empty"]
        );
        let mut full = seat(Os::Windows);
        full.free_bytes = Some(5);
        assert_eq!(
            codes(&check(&game, Some(&exe), &full)),
            ["low_space", "program_empty"]
        );
    }

    #[test]
    fn knows_programs_for_another_system_or_processor() {
        let work = tempfile::tempdir().unwrap();
        let exe = work.path().join("Game.exe");
        let look = |data: &[u8], seat: &Seat<'_>| {
            fs::write(&exe, data).unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(&exe, fs::Permissions::from_mode(0o755)).unwrap();
            }
            codes(&check(work.path(), Some(&exe), seat))
        };
        let wide = windows_program(0x8664, &[]);
        assert!(look(&wide, &seat(Os::Windows)).is_empty());
        assert_eq!(look(&wide, &seat(Os::Linux)), ["needs_proton"]);
        assert_eq!(look(&wide, &seat(Os::Mac)), ["other_system"]);
        let mut proton = seat(Os::Linux);
        proton.runs_windows = true;
        assert!(look(&wide, &proton).is_empty());
        assert_eq!(
            look(&windows_program(0xaa64, &[]), &seat(Os::Windows)),
            ["other_processor"]
        );
        let mut dos = vec![0u8; 0x100];
        put(&mut dos, 0, b"MZ");
        assert_eq!(look(&dos, &seat(Os::Windows)), ["dos_program"]);
        let mut elf = vec![0u8; 64];
        put(&mut elf, 0, b"\x7fELF");
        elf[18] = 0x3e;
        assert!(look(&elf, &seat(Os::Linux)).is_empty());
        assert_eq!(look(&elf, &seat(Os::Windows)), ["other_system"]);
        assert!(look(b"@echo off\r\nstart game.exe\r\n", &seat(Os::Windows)).is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn a_program_without_the_right_to_run_is_named() {
        let work = tempfile::tempdir().unwrap();
        let exe = work.path().join("game");
        let mut elf = vec![0u8; 64];
        put(&mut elf, 0, b"\x7fELF");
        elf[18] = 0x3e;
        fs::write(&exe, elf).unwrap();
        assert_eq!(
            codes(&check(work.path(), Some(&exe), &seat(Os::Linux))),
            ["not_runnable"]
        );
    }

    #[test]
    fn names_the_files_windows_would_not_find() {
        let work = tempfile::tempdir().unwrap();
        let (big, small) = (work.path().join("System32"), work.path().join("SysWOW64"));
        let game = work.path().join("game");
        for dir in [&big, &small, &game] {
            fs::create_dir(dir).unwrap();
        }
        fs::write(big.join("kernel32.dll"), "x").unwrap();
        fs::write(small.join("kernel32.dll"), "x").unwrap();
        fs::write(big.join("vcruntime140.dll"), "x").unwrap();
        fs::write(game.join("Engine.dll"), "x").unwrap();
        let exe = game.join("Game.exe");
        let imports = [
            "KERNEL32.dll",
            "engine.DLL",
            "VCRUNTIME140.dll",
            "api-ms-win-crt-runtime-l1-1-0.dll",
            "MSVCR90.dll",
            "d3dx9_43.dll",
        ];
        let mut windows = seat(Os::Windows);
        windows.system_dirs = Some((big, small));
        let missing = |machine: u16| {
            fs::write(&exe, windows_program(machine, &imports)).unwrap();
            check(&game, Some(&exe), &windows)
                .into_iter()
                .filter(|item| item.code == "missing_dll")
                .filter_map(|item| item.detail)
                .collect::<Vec<_>>()
        };
        assert_eq!(missing(0x8664), ["d3dx9_43.dll"]);
        assert_eq!(missing(0x014c), ["d3dx9_43.dll", "vcruntime140.dll"]);
    }

    #[test]
    fn a_broken_program_never_panics() {
        let work = tempfile::tempdir().unwrap();
        let exe = work.path().join("Game.exe");
        let whole = windows_program(0x8664, &["a.dll", "b.dll"]);
        for size in (1..whole.len()).step_by(7) {
            fs::write(&exe, &whole[..size]).unwrap();
            let _ = read_program(&exe);
        }
        for at in (0..0x500).step_by(3) {
            let mut bad = whole.clone();
            bad[at] = 0xff;
            fs::write(&exe, bad).unwrap();
            let _ = read_program(&exe);
        }
    }

    fn record(archive: &Path, folder: &Path) -> InstallRecord {
        serde_json::from_value(serde_json::json!({
            "archive_path": archive, "extract_path": folder,
        }))
        .unwrap()
    }

    #[test]
    fn lists_only_what_no_game_needs() {
        let work = tempfile::tempdir().unwrap();
        let (downloads, installs) = (work.path().join("downloads"), work.path().join("installs"));
        for dir in [&downloads, &installs] {
            fs::create_dir(dir).unwrap();
        }
        let file = |name: &str| {
            let path = downloads.join(name);
            fs::write(&path, "12345").unwrap();
            path
        };
        let folder = |name: &str| {
            let path = installs.join(name);
            fs::create_dir(&path).unwrap();
            fs::write(path.join("data"), "1234567").unwrap();
            path
        };
        let mut installed = record(&file("one.zip"), &folder("one"));
        installed.superseded = serde_json::from_value(serde_json::json!({
            "archive_path": file("one-update-a.zip"), "extract_path": folder("one-update-a"),
        }))
        .unwrap();
        let waiting = record(&file("two.zip"), &installs.join("two"));
        let port = folder("one-port-ship");
        file("three.zip");
        file("four.zip.abc.part");
        file("notes.txt");
        folder("five");
        folder("six.kept-saves");
        folder(".one.staging-1-2");
        folder(".seven.previous-1-2");
        folder(".eight.staging-1-2");
        fs::write(installs.join(".eight.oneirodex-ready-1-2"), "1-2").unwrap();

        let used = Used::new(
            &[installed, waiting],
            &[port.to_string_lossy().into_owned()],
            &[&downloads, &installs],
        );
        let list = |later: u64| {
            let now = SystemTime::now() + Duration::from_secs(later);
            let mut rows: Vec<_> = leftovers(&downloads, &installs, &used, now)
                .into_iter()
                .map(|item| (item.kind, item.name, item.bytes))
                .collect();
            rows.sort();
            rows
        };
        let row = |kind, name: &str, bytes| (kind, name.to_string(), bytes);
        assert_eq!(
            list(3 * 3600),
            [
                row("archive", "three", 5),
                row("folder", "five", 7),
                row("installer", "one", 5),
                row("partial", "four", 5),
                row("previous", "one-update-a", 5),
                row("previous", "one-update-a", 7),
                row("saves", "six", 7),
                row("stage", "one", 7),
            ]
        );
        // Nothing that was just written, except what the records place.
        assert_eq!(list(0).len(), 3);
    }

    #[test]
    fn removes_only_what_is_on_the_list() {
        let work = tempfile::tempdir().unwrap();
        let (listed, other) = (work.path().join("a.zip"), work.path().join("b.zip"));
        fs::write(&listed, "123").unwrap();
        fs::write(&other, "123").unwrap();
        let text = |path: &Path| path.to_string_lossy().into_owned();
        let list = vec![Leftover {
            path: text(&listed),
            kind: "archive",
            name: "a".into(),
            bytes: 3,
            days: 1,
        }];
        let done = clear(list, &[text(&listed), text(&other)]);
        assert_eq!((done.removed, done.bytes, done.failed.len()), (1, 3, 0));
        assert!(!listed.exists());
        assert!(other.exists());
    }
}
