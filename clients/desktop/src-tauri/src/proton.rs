//! Windows games on Linux seats through Proton (harvest: Proton launch path).
//!
//! A Linux companion that installs a Windows build runs it through, in order:
//! `ONEIRODEX_WINDOWS_RUNNER` (an umu-run, a Proton `proton` script or a
//! `wine`), `umu-run` on PATH (umu-launcher picks UMU-Proton itself), the
//! newest Proton that Steam installed (custom compatibility tools such as
//! GE-Proton first), then `wine`. Every game gets its own prefix under the
//! companion's app data, so one game's runtimes and saves never touch another's.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq)]
pub enum Runner {
    Umu(PathBuf),
    /// The `proton` script and the Steam root it needs.
    Proton {
        script: PathBuf,
        steam_root: PathBuf,
    },
    Wine(PathBuf),
}

#[derive(Debug, PartialEq)]
pub struct Plan {
    pub program: PathBuf,
    pub args: Vec<OsString>,
    pub envs: Vec<(String, OsString)>,
}

pub fn is_windows_exe(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
}

/// Windows executables that are never a game's entry point.
pub fn is_helper_exe(path: &Path) -> bool {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    name.starts_with("unins")
        || name.starts_with("vcredist")
        || name.starts_with("vc_redist")
        || name.starts_with("dxsetup")
        || name.starts_with("dotnet")
        || name.starts_with("oalinst")
        || name.starts_with("unitycrashhandler")
        || name.contains("setup")
        || name.contains("crashreport")
}

fn classify(path: PathBuf, steam_root: &Path) -> Runner {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if name.starts_with("umu") {
        Runner::Umu(path)
    } else if name == "proton" {
        Runner::Proton {
            script: path,
            steam_root: steam_root.to_path_buf(),
        }
    } else {
        Runner::Wine(path)
    }
}

fn newest_proton(dir: &Path, prefix: Option<&str>) -> Option<PathBuf> {
    let mut names: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            prefix.is_none_or(|want| {
                p.file_name()
                    .is_some_and(|n| n.to_string_lossy().starts_with(want))
            })
        })
        .filter(|p| p.join("proton").is_file())
        .collect();
    // "Proton - Experimental" and "Proton Hotfix" carry no number and are test
    // builds: a numbered release goes first whenever there is one.
    names.sort_by_key(|p| {
        let name = p
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        (
            name.contains(|c: char| c.is_ascii_digit()),
            version_key(&name),
        )
    });
    names.pop().map(|p| p.join("proton"))
}

/// Sort key that reads digit runs as numbers, so "Proton 10.0" and
/// "GE-Proton10-4" come after "Proton 9.0" and "GE-Proton9-27".
fn version_key(name: &str) -> Vec<(u64, String)> {
    let mut key = Vec::new();
    let mut chars = name.chars().peekable();
    while let Some(&c) = chars.peek() {
        if c.is_ascii_digit() {
            let mut number = 0u64;
            while let Some(d) = chars.peek().and_then(|c| c.to_digit(10)) {
                number = number.saturating_mul(10).saturating_add(u64::from(d));
                chars.next();
            }
            key.push((number, String::new()));
        } else {
            let mut text = String::new();
            while let Some(&c) = chars.peek() {
                if c.is_ascii_digit() {
                    break;
                }
                text.push(c);
                chars.next();
            }
            key.push((0, text));
        }
    }
    key
}

/// Pick a runner. `env` reads an environment variable; `home` is $HOME.
pub fn pick_runner(env: &dyn Fn(&str) -> Option<String>, home: Option<&Path>) -> Option<Runner> {
    let steam_root = home
        .map(|h| {
            [h.join(".steam/steam"), h.join(".local/share/Steam")]
                .into_iter()
                .find(|p| p.is_dir())
                .unwrap_or_else(|| h.join(".steam/steam"))
        })
        .unwrap_or_default();
    if let Some(explicit) = env("ONEIRODEX_WINDOWS_RUNNER").filter(|v| !v.trim().is_empty()) {
        let path = PathBuf::from(explicit.trim());
        if path.is_file() {
            return Some(classify(path, &steam_root));
        }
    }
    let on_path = |name: &str| -> Option<PathBuf> {
        let paths = env("PATH")?;
        std::env::split_paths(&OsString::from(paths))
            .map(|dir| dir.join(name))
            .find(|p| p.is_file())
    };
    if let Some(umu) = on_path("umu-run") {
        return Some(Runner::Umu(umu));
    }
    if home.is_some() {
        let tools = [
            steam_root.join("compatibilitytools.d"),
            steam_root
                .parent()
                .unwrap_or(&steam_root)
                .join("root/compatibilitytools.d"),
        ];
        for dir in tools {
            if let Some(script) = newest_proton(&dir, None) {
                return Some(Runner::Proton {
                    script,
                    steam_root: steam_root.clone(),
                });
            }
        }
        if let Some(script) = newest_proton(&steam_root.join("steamapps/common"), Some("Proton")) {
            return Some(Runner::Proton {
                script,
                steam_root: steam_root.clone(),
            });
        }
    }
    on_path("wine").map(Runner::Wine)
}

/// How to run `exe` with `runner` in the game's own `prefix` folder.
pub fn plan(runner: &Runner, exe: &Path, prefix: &Path) -> Plan {
    match runner {
        Runner::Umu(path) => Plan {
            program: path.clone(),
            args: vec![exe.as_os_str().to_owned()],
            envs: vec![
                ("WINEPREFIX".into(), prefix.join("pfx").into_os_string()),
                ("GAMEID".into(), "umu-default".into()),
            ],
        },
        Runner::Proton { script, steam_root } => Plan {
            program: script.clone(),
            args: vec!["run".into(), exe.as_os_str().to_owned()],
            envs: vec![
                (
                    "STEAM_COMPAT_DATA_PATH".into(),
                    prefix.as_os_str().to_owned(),
                ),
                (
                    "STEAM_COMPAT_CLIENT_INSTALL_PATH".into(),
                    steam_root.as_os_str().to_owned(),
                ),
            ],
        },
        Runner::Wine(path) => Plan {
            program: path.clone(),
            args: vec![exe.as_os_str().to_owned()],
            envs: vec![("WINEPREFIX".into(), prefix.join("pfx").into_os_string())],
        },
    }
}

/// The per-game prefix folder under the companion's app data.
pub fn prefix_for(app_data: &Path, game_uuid: &str) -> PathBuf {
    let safe: String = game_uuid
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .take(64)
        .collect();
    app_data
        .join("prefixes")
        .join(if safe.is_empty() { "game" } else { &safe })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn touch(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, b"#!/bin/sh\n").unwrap();
    }

    #[test]
    fn recognises_windows_and_helper_executables() {
        assert!(is_windows_exe(Path::new("/g/Game.EXE")));
        assert!(!is_windows_exe(Path::new("/g/game.x86_64")));
        assert!(is_helper_exe(Path::new("/g/unins000.exe")));
        assert!(is_helper_exe(Path::new("/g/UnityCrashHandler64.exe")));
        assert!(!is_helper_exe(Path::new("/g/Hades.exe")));
    }

    #[test]
    fn prefers_explicit_then_umu_then_newest_proton_then_wine() {
        let temp = tempfile::tempdir().unwrap();
        let home = temp.path().join("home");
        let bin = temp.path().join("bin");
        touch(&bin.join("wine"));
        let path = bin.to_string_lossy().into_owned();
        let env_path = path.clone();
        let env = move |k: &str| (k == "PATH").then(|| env_path.clone());
        assert_eq!(
            pick_runner(&env, Some(&home)),
            Some(Runner::Wine(bin.join("wine")))
        );

        let common = home.join(".steam/steam/steamapps/common");
        touch(&common.join("Proton 8.0/proton"));
        touch(&common.join("Proton 9.0 (Beta)/proton"));
        touch(&common.join("Half-Life/proton"));
        match pick_runner(&env, Some(&home)) {
            Some(Runner::Proton { script, steam_root }) => {
                assert_eq!(script, common.join("Proton 9.0 (Beta)/proton"));
                assert_eq!(steam_root, home.join(".steam/steam"));
            }
            other => panic!("{other:?}"),
        }
        touch(&home.join(".steam/steam/compatibilitytools.d/GE-Proton9-20/proton"));
        assert!(matches!(
            pick_runner(&env, Some(&home)),
            Some(Runner::Proton { script, .. }) if script.ends_with("GE-Proton9-20/proton")
        ));
        touch(&bin.join("umu-run"));
        assert_eq!(
            pick_runner(&env, Some(&home)),
            Some(Runner::Umu(bin.join("umu-run")))
        );

        let custom = temp.path().join("opt/wine-tkg/bin/wine");
        touch(&custom);
        let custom_s = custom.to_string_lossy().into_owned();
        let env2 = move |k: &str| match k {
            "PATH" => Some(path.clone()),
            "ONEIRODEX_WINDOWS_RUNNER" => Some(custom_s.clone()),
            _ => None,
        };
        assert_eq!(pick_runner(&env2, Some(&home)), Some(Runner::Wine(custom)));
    }

    #[test]
    fn plans_each_runner_with_its_own_prefix() {
        let prefix = prefix_for(Path::new("/data"), "0f8f-../x");
        assert_eq!(prefix, Path::new("/data/prefixes/0f8f-x"));
        let exe = Path::new("/games/Hades/Hades.exe");
        let proton = plan(
            &Runner::Proton {
                script: "/s/proton".into(),
                steam_root: "/home/me/.steam/steam".into(),
            },
            exe,
            &prefix,
        );
        assert_eq!(
            proton.args,
            vec![OsString::from("run"), exe.as_os_str().to_owned()]
        );
        assert_eq!(proton.envs[0].1, prefix.as_os_str());
        let umu = plan(&Runner::Umu("/bin/umu-run".into()), exe, &prefix);
        assert_eq!(umu.envs[0].1, prefix.join("pfx").as_os_str());
    }

    #[test]
    fn newest_proton_reads_version_numbers_not_text_order() {
        let temp = tempfile::tempdir().unwrap();
        for name in ["GE-Proton9-27", "GE-Proton10-4", "GE-Proton8-32"] {
            let dir = temp.path().join(name);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("proton"), b"#!/bin/sh\n").unwrap();
        }
        assert_eq!(
            newest_proton(temp.path(), None).unwrap(),
            temp.path().join("GE-Proton10-4/proton")
        );
        assert!(version_key("Proton 10.0") > version_key("Proton 9.0"));
    }

    #[test]
    fn numbered_proton_goes_before_test_builds() {
        let temp = tempfile::tempdir().unwrap();
        for name in [
            "Proton 9.0 (Beta)",
            "Proton Hotfix",
            "Proton - Experimental",
        ] {
            touch(&temp.path().join(name).join("proton"));
        }
        assert_eq!(
            newest_proton(temp.path(), Some("Proton")).unwrap(),
            temp.path().join("Proton 9.0 (Beta)/proton")
        );

        std::fs::remove_dir_all(temp.path().join("Proton 9.0 (Beta)")).unwrap();
        assert!(newest_proton(temp.path(), Some("Proton")).is_some());
    }
}
