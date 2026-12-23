//! Gamepad-to-keyboard profiles through AntiMicroX (INSP-25).
//!
//! The member's layout lives on the server; the web side turns it into an
//! AntiMicroX profile (`.amgp`). This module writes that profile under the
//! companion's app data and asks a running or new AntiMicroX to load it, or to
//! unload Oneirodex's profile when the next game has none. AntiMicroX is
//! single-instance, so a second start hands its arguments to the first.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Serialize;

const MAX_PROFILE_BYTES: usize = 256 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct MapperResult {
    pub mapper: Option<String>,
    pub profile_path: Option<String>,
    pub loaded: bool,
}

fn candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(explicit) = std::env::var("ANTIMICROX_PATH") {
        if !explicit.trim().is_empty() {
            out.push(PathBuf::from(explicit.trim()));
        }
    }
    let names: &[&str] = if cfg!(windows) {
        &["antimicrox.exe"]
    } else {
        &["antimicrox"]
    };
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            for name in names {
                out.push(dir.join(name));
            }
        }
    }
    if cfg!(windows) {
        for base in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
            if let Ok(root) = std::env::var(base) {
                out.push(Path::new(&root).join("AntiMicroX/bin/antimicrox.exe"));
                out.push(Path::new(&root).join("AntiMicroX/antimicrox.exe"));
            }
        }
    }
    out
}

/// The AntiMicroX program, or `flatpak` when only the Flatpak is installed.
pub fn find_mapper() -> Option<(PathBuf, Vec<String>)> {
    if let Some(found) = candidates().into_iter().find(|p| p.is_file()) {
        return Some((found, Vec::new()));
    }
    if cfg!(target_os = "linux") {
        let home = std::env::var_os("HOME").map(PathBuf::from);
        let installed = [
            Some(PathBuf::from(
                "/var/lib/flatpak/app/io.github.antimicrox.antimicrox",
            )),
            home.map(|h| h.join(".local/share/flatpak/app/io.github.antimicrox.antimicrox")),
        ]
        .into_iter()
        .flatten()
        .any(|p| p.is_dir());
        if installed {
            return Some((
                PathBuf::from("flatpak"),
                vec!["run".into(), "io.github.antimicrox.antimicrox".into()],
            ));
        }
    }
    None
}

/// Arguments for loading a profile, or unloading when `profile` is None.
pub fn mapper_args(prefix: &[String], profile: Option<&Path>) -> Vec<String> {
    let mut args = prefix.to_vec();
    args.push("--tray".into());
    match profile {
        Some(path) => {
            args.push("--profile".into());
            args.push(path.to_string_lossy().into_owned());
        }
        None => args.push("--unload".into()),
    }
    args
}

pub fn safe_profile_name(game_uuid: &str) -> Result<String, String> {
    if game_uuid.is_empty()
        || game_uuid.len() > 64
        || !game_uuid
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err("Invalid game id".into());
    }
    Ok(format!("{game_uuid}.gamecontroller.amgp"))
}

/// Load `xml` for this game in AntiMicroX, or unload when `xml` is None.
#[tauri::command]
pub fn gamepad_profile_apply(
    app: tauri::AppHandle,
    game_uuid: String,
    xml: Option<String>,
) -> Result<MapperResult, String> {
    let Some((program, prefix)) = find_mapper() else {
        return Ok(MapperResult {
            mapper: None,
            profile_path: None,
            loaded: false,
        });
    };
    let profile_path = match &xml {
        Some(text) => {
            if text.len() > MAX_PROFILE_BYTES || !text.contains("<gamecontroller") {
                return Err("Not an AntiMicroX profile".into());
            }
            let dir = super::resolve_subdir(&app, "gamepad")?;
            let path = dir.join(safe_profile_name(&game_uuid)?);
            super::install_recovery::atomic_write(&path, text.as_bytes())
                .map_err(|e| e.to_string())?;
            Some(path)
        }
        None => None,
    };
    Command::new(&program)
        .args(mapper_args(&prefix, profile_path.as_deref()))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|mut child| {
            // Reap the mapper when it exits so it does not linger as a zombie.
            std::thread::spawn(move || {
                let _ = child.wait();
            });
        })
        .map_err(|e| format!("Could not start AntiMicroX: {e}"))?;
    Ok(MapperResult {
        mapper: Some(program.to_string_lossy().into_owned()),
        profile_path: profile_path.map(|p| p.to_string_lossy().into_owned()),
        loaded: xml.is_some(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_load_and_unload_arguments() {
        assert_eq!(
            mapper_args(&[], Some(Path::new("/data/g.gamecontroller.amgp"))),
            vec!["--tray", "--profile", "/data/g.gamecontroller.amgp"]
        );
        let flatpak = vec![
            "run".to_string(),
            "io.github.antimicrox.antimicrox".to_string(),
        ];
        assert_eq!(
            mapper_args(&flatpak, None),
            vec![
                "run",
                "io.github.antimicrox.antimicrox",
                "--tray",
                "--unload"
            ]
        );
    }

    #[test]
    fn profile_names_are_plain() {
        assert_eq!(
            safe_profile_name("0f8fad5b-d9cb").unwrap(),
            "0f8fad5b-d9cb.gamecontroller.amgp"
        );
        assert!(safe_profile_name("../x").is_err());
        assert!(safe_profile_name("").is_err());
    }
}
