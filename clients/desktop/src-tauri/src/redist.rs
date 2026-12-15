//! Runtime redistributables shipped inside PC game folders (INSP-14).
//!
//! Many Windows games carry the runtimes they need in `_CommonRedist`,
//! `Redist` or `DirectX` folders: Visual C++, DirectX June 2010, .NET,
//! XNA, OpenAL, PhysX. Store launchers run these on first launch; a game
//! installed from a library archive never had that step. The companion finds
//! the known installers in an install folder and, when the member asks, runs
//! them one at a time with their own unattended switches. Each installer
//! shows its own Windows elevation prompt; nothing runs without that.

use std::path::{Path, PathBuf};

use serde::Serialize;

const MAX_DEPTH: usize = 4;
const MAX_ENTRIES: usize = 20_000;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Redist {
    /// Stable kind, e.g. `vcredist`, `directx`.
    pub kind: &'static str,
    /// What to show the member.
    pub label: String,
    /// Absolute path of the installer.
    pub path: String,
    /// Unattended switches for this installer.
    pub args: Vec<&'static str>,
}

fn classify(name: &str) -> Option<(&'static str, &'static str, Vec<&'static str>)> {
    let lower = name.to_ascii_lowercase();
    let is_exe = lower.ends_with(".exe");
    let is_msi = lower.ends_with(".msi");
    if !is_exe && !is_msi {
        return None;
    }
    let msi = || vec!["/qn", "/norestart"];
    if is_exe && (lower.starts_with("vcredist") || lower.starts_with("vc_redist")) {
        // 2005-2008 use /q; 2010 and later accept /install /quiet /norestart.
        let old = ["2005", "2008"].iter().any(|year| lower.contains(year));
        let args = if old {
            vec!["/q"]
        } else {
            vec!["/install", "/quiet", "/norestart"]
        };
        return Some(("vcredist", "Visual C++ runtime", args));
    }
    if is_exe && lower == "dxsetup.exe" {
        return Some(("directx", "DirectX (June 2010) runtime", vec!["/silent"]));
    }
    if is_exe
        && (lower.starts_with("dotnetfx")
            || lower.starts_with("ndp4")
            || lower.starts_with("netfx")
            || lower.starts_with("windowsdesktop-runtime")
            || lower.starts_with("dotnet-runtime"))
    {
        return Some((
            "dotnet",
            ".NET runtime",
            vec!["/install", "/quiet", "/norestart"],
        ));
    }
    if lower.starts_with("xnafx") {
        return if is_msi {
            Some(("xna", "XNA Framework", msi()))
        } else {
            None
        };
    }
    if is_exe && lower == "oalinst.exe" {
        return Some(("openal", "OpenAL", vec!["/s"]));
    }
    if lower.starts_with("physx") {
        let args = if is_msi { msi() } else { vec!["/quiet"] };
        return Some(("physx", "PhysX system software", args));
    }
    None
}

/// Known runtime installers under `root`, sorted by path.
pub fn scan(root: &Path) -> Vec<Redist> {
    let mut found = Vec::new();
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    let mut seen = 0usize;
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            seen += 1;
            if seen > MAX_ENTRIES {
                break;
            }
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let path = entry.path();
            if kind.is_dir() {
                if depth < MAX_DEPTH {
                    stack.push((path, depth + 1));
                }
            } else if kind.is_file() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if let Some((kind, label, args)) = classify(&name) {
                    let arch = if name.to_ascii_lowercase().contains("x86") {
                        " (32-bit)"
                    } else if name.to_ascii_lowercase().contains("x64") {
                        " (64-bit)"
                    } else {
                        ""
                    };
                    found.push(Redist {
                        kind,
                        label: format!("{label}{arch}"),
                        path: path.to_string_lossy().into_owned(),
                        args,
                    });
                }
            }
        }
    }
    found.sort_by(|a, b| a.path.cmp(&b.path));
    found
}

/// The scanned installer at `path` under `root`, or an error.
pub fn resolve(root: &Path, path: &str) -> Result<Redist, String> {
    let root = root
        .canonicalize()
        .map_err(|_| "Install folder not found".to_string())?;
    let wanted = PathBuf::from(path)
        .canonicalize()
        .map_err(|_| "Installer not found".to_string())?;
    if !wanted.starts_with(&root) {
        return Err("Installer is outside this game's folder".into());
    }
    scan(&root)
        .into_iter()
        .find(|item| {
            PathBuf::from(&item.path)
                .canonicalize()
                .is_ok_and(|p| p == wanted)
        })
        .ok_or_else(|| "Not a known runtime installer".into())
}

#[tauri::command]
pub fn redist_scan(path: String) -> Result<Vec<Redist>, String> {
    let root = PathBuf::from(path.trim());
    if !root.is_absolute() || !root.is_dir() {
        return Err("Install folder not found".into());
    }
    Ok(scan(&root))
}

/// Run one scanned installer and wait for it. Returns its exit code.
#[tauri::command]
pub async fn redist_run(root: String, path: String) -> Result<i32, String> {
    let item = resolve(Path::new(root.trim()), &path)?;
    tauri::async_runtime::spawn_blocking(move || run_installer(&item))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(windows)]
fn run_installer(item: &Redist) -> Result<i32, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    // Start-Process goes through ShellExecute, so an installer that needs
    // administrator rights gets its UAC prompt instead of failing with 740.
    // Paths travel in environment variables, never in the script text.
    let (file, args) = if item.path.to_ascii_lowercase().ends_with(".msi") {
        let mut args = vec!["/i".to_string(), format!("\"{}\"", item.path)];
        args.extend(item.args.iter().map(|a| a.to_string()));
        ("msiexec.exe".to_string(), args.join(" "))
    } else {
        (item.path.clone(), item.args.join(" "))
    };
    let status = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "$p = Start-Process -FilePath $env:OD_REDIST_FILE -ArgumentList $env:OD_REDIST_ARGS -Wait -PassThru; exit $p.ExitCode",
        ])
        .env("OD_REDIST_FILE", file)
        .env("OD_REDIST_ARGS", args)
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Could not start the installer: {e}"))?;
    Ok(status.code().unwrap_or(-1))
}

#[cfg(not(windows))]
fn run_installer(_item: &Redist) -> Result<i32, String> {
    Err(
        "Runtime installers run on Windows. Under Proton, the prefix installs its own runtimes."
            .into(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn classifies_known_installers() {
        assert_eq!(classify("vcredist_x86.exe").unwrap().0, "vcredist");
        assert_eq!(classify("vcredist_2008_x64.exe").unwrap().2, vec!["/q"]);
        assert_eq!(
            classify("VC_redist.x64.exe").unwrap().2,
            vec!["/install", "/quiet", "/norestart"]
        );
        assert_eq!(classify("DXSETUP.exe").unwrap().0, "directx");
        assert_eq!(classify("dotNetFx40_Full_x86_x64.exe").unwrap().0, "dotnet");
        assert_eq!(
            classify("xnafx40_redist.msi").unwrap().2,
            vec!["/qn", "/norestart"]
        );
        assert_eq!(classify("oalinst.exe").unwrap().0, "openal");
        assert_eq!(
            classify("PhysX-9.13.0604-SystemSoftware.msi").unwrap().0,
            "physx"
        );
        assert!(classify("game.exe").is_none());
        assert!(classify("vcredist.txt").is_none());
        assert!(classify("dxsetup.dll").is_none());
    }

    #[test]
    fn scans_nested_redist_folders_and_resolves_only_inside_root() {
        let temp = tempfile::tempdir().unwrap();
        let game = temp.path().join("Game");
        let redist = game.join("_CommonRedist/vcredist/2015");
        fs::create_dir_all(&redist).unwrap();
        fs::create_dir_all(game.join("_CommonRedist/DirectX/Jun2010")).unwrap();
        fs::write(redist.join("VC_redist.x64.exe"), b"MZ").unwrap();
        fs::write(
            game.join("_CommonRedist/DirectX/Jun2010/DXSETUP.exe"),
            b"MZ",
        )
        .unwrap();
        fs::write(game.join("Game.exe"), b"MZ").unwrap();
        let found = scan(&game);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].kind, "directx");
        assert_eq!(found[1].label, "Visual C++ runtime (64-bit)");

        let resolved = resolve(&game, &found[1].path).unwrap();
        assert_eq!(resolved.kind, "vcredist");
        assert!(resolve(&game, &game.join("Game.exe").to_string_lossy()).is_err());
        let outside = temp.path().join("vcredist_x86.exe");
        fs::write(&outside, b"MZ").unwrap();
        assert!(resolve(&game, &outside.to_string_lossy()).is_err());
    }
}
