//! A separate process owns a launch family; closing the UI must not kill games.
#![cfg(any(windows, target_os = "linux", target_os = "macos"))]
use fs2::FileExt;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::fs::{self, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

const MODE: &str = "--oneirodex-launch-supervisor";
#[cfg(target_os = "linux")]
mod linux;
#[cfg(any(target_os = "macos", test))]
mod macos;
#[cfg(windows)]
mod windows;
#[cfg(target_os = "linux")]
use linux::Family;
#[cfg(target_os = "macos")]
use macos::Family;
#[cfg(windows)]
use windows::Family;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    version: u32,
    launch_id: String,
    game_uuid: String,
    install_root: PathBuf,
    executable: PathBuf,
    #[cfg(test)]
    game_args: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "phase", rename_all = "snake_case", deny_unknown_fields)]
enum Phase {
    Prepared,
    Started { pid: u32 },
    Finished { pid: u32 },
    Failed,
}

#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
pub(super) struct Launch {
    pub child: Child,
    pub pid: u32,
    pub launch_id: String,
}

pub(super) fn live_record(
    base: &Path,
    id: &str,
) -> io::Result<Option<super::launch_tracking::LaunchRecord>> {
    let root = base.join(id);
    let request = read_request(&root)?;
    let Phase::Started { pid } = read_phase(&root)? else {
        return Ok(None);
    };
    if pid == 0 {
        return Err(io::Error::other("Invalid live launch receipt"));
    }
    if !status(base, pid, Some(id))? {
        return Ok(None);
    }
    Ok(Some(super::launch_tracking::LaunchRecord {
        game_uuid: request.game_uuid,
        pid,
        launch_id: request.launch_id,
    }))
}

pub(super) fn status(base: &Path, pid: u32, launch_id: Option<&str>) -> io::Result<bool> {
    let Some(id) = launch_id.and_then(|value| uuid::Uuid::parse_str(value).ok()) else {
        return Ok(false);
    };
    if pid == 0 || id.get_version_num() != 4 || Some(id.to_string().as_str()) != launch_id {
        return Ok(false);
    }
    let root = base.join(id.to_string());
    match fs::symlink_metadata(&root) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(error),
        Ok(_) => {}
    }
    let _request = read_request(&root)?;
    match read_phase(&root)? {
        Phase::Finished { .. } | Phase::Failed | Phase::Prepared => return Ok(false),
        Phase::Started { pid: recorded_pid } if recorded_pid != pid => return Ok(false),
        Phase::Started { .. } => {}
    }
    #[cfg(target_os = "macos")]
    return macos::status(&root, pid);
    #[cfg(not(target_os = "macos"))]
    if guardian_lease_held(&root)? {
        Ok(true)
    } else if matches!(read_phase(&root)?, Phase::Finished { .. } | Phase::Failed) {
        Ok(false)
    } else {
        Err(io::Error::other(
            "Launch tracking is unavailable; running game state is unverified",
        ))
    }
}

fn guardian_lease_held(root: &Path) -> io::Result<bool> {
    let path = root.join("alive.lock");
    let metadata = fs::symlink_metadata(&path)?;
    if !metadata.is_file() || metadata.file_type().is_symlink() {
        return Err(io::Error::other("Invalid launch lease"));
    }
    let lease = File::open(path)?;
    // All observers share compatible read locks. Only the exclusive guardian
    // can block this probe; a different observer must never count as a guardian.
    match FileExt::try_lock_shared(&lease) {
        Ok(()) => Ok(false),
        Err(error) if error.raw_os_error() == fs2::lock_contended_error().raw_os_error() => {
            Ok(true)
        }
        Err(error) => Err(error),
    }
}

pub(super) fn recovery_supported() -> bool {
    #[cfg(target_os = "macos")]
    return macos::is_available();
    #[cfg(not(target_os = "macos"))]
    true
}

#[cfg(any(windows, target_os = "linux", target_os = "macos", test))]
fn write_phase(root: &Path, phase: &Phase) -> io::Result<()> {
    super::install_recovery::atomic_write(&root.join("phase.json"), &serde_json::to_vec(phase)?)
}

#[cfg(any(windows, target_os = "linux", target_os = "macos", test))]
fn read_phase(root: &Path) -> io::Result<Phase> {
    let path = root.join("phase.json");
    let metadata = fs::symlink_metadata(&path)?;
    if !metadata.is_file() || metadata.file_type().is_symlink() || metadata.len() > 1024 {
        return Err(io::Error::other("Invalid launch phase"));
    }
    serde_json::from_slice(&fs::read(path)?).map_err(io::Error::other)
}

fn read_request(root: &Path) -> io::Result<Request> {
    if !root.is_absolute() || fs::symlink_metadata(root)?.file_type().is_symlink() {
        return Err(io::Error::other("Invalid launch directory"));
    }
    let path = root.join("request.json");
    let metadata = fs::symlink_metadata(&path)?;
    if !metadata.is_file() || metadata.file_type().is_symlink() || metadata.len() > 16_384 {
        return Err(io::Error::other("Invalid launch descriptor"));
    }
    let request: Request = serde_json::from_slice(&fs::read(path)?)?;
    let id = uuid::Uuid::parse_str(&request.launch_id).map_err(io::Error::other)?;
    if request.version != 1
        || id.get_version_num() != 4
        || id.to_string() != request.launch_id
        || root.file_name().and_then(|name| name.to_str()) != Some(request.launch_id.as_str())
        || request.game_uuid.is_empty()
        || request.game_uuid.len() > 128
        || !request.install_root.is_absolute()
        || !request.executable.is_absolute()
    {
        return Err(io::Error::other("Invalid launch descriptor"));
    }
    Ok(request)
}

fn validate_executable(request: &Request) -> io::Result<()> {
    super::ensure_path_under_root(&request.executable, &request.install_root)
        .map_err(|_| io::Error::other("Executable is outside the install root"))
}

#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
fn supervise(root: &Path) -> io::Result<()> {
    let request = read_request(root)?;
    validate_executable(&request)?;
    let mut options = OpenOptions::new();
    options.create_new(true).write(true).read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    // Rust opens a non-inheritable handle / CLOEXEC descriptor. Only this
    // guardian holds the lease; no stale file/PID implies a living launch.
    let lease = options.open(root.join("alive.lock"))?;
    lease.lock_exclusive()?;
    #[cfg(target_os = "macos")]
    let family_result = Family::new(root);
    #[cfg(not(target_os = "macos"))]
    let family_result = Family::new();
    let family = match family_result {
        Ok(family) => family,
        Err(error) => {
            let _ = write_phase(root, &Phase::Failed);
            return Err(error);
        }
    };
    write_phase(root, &Phase::Prepared)?;
    let deadline = Instant::now() + Duration::from_secs(10);
    while fs::read(root.join("start")).ok().as_deref() != Some(request.launch_id.as_bytes()) {
        if Instant::now() >= deadline {
            return Err(io::Error::other("Launch was not authorized"));
        }
        thread::sleep(Duration::from_millis(10));
    }
    let mut command = match windows_runner(root, &request) {
        Ok(command) => command,
        Err(error) => {
            let _ = write_phase(root, &Phase::Failed);
            return Err(error);
        }
    };
    command
        .current_dir(
            request
                .executable
                .parent()
                .ok_or_else(|| io::Error::other("Missing executable directory"))?,
        )
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(test)]
    command.args(&request.game_args);
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            let _ = write_phase(root, &Phase::Failed);
            return Err(error);
        }
    };
    let pid = child.id();
    let started = write_phase(root, &Phase::Started { pid });
    // A failed receipt write must not kill or abandon a possible running game.
    family.wait(&mut child)?;
    write_phase(root, &Phase::Finished { pid })?;
    #[cfg(target_os = "macos")]
    let _ = macos::cleanup(root);
    started
}

/// The command for this launch: the executable itself, or on Linux a
/// Windows `.exe` wrapped in Proton with the game's own prefix.
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
fn windows_runner(root: &Path, request: &Request) -> io::Result<Command> {
    #[cfg(target_os = "linux")]
    if super::proton::is_windows_exe(&request.executable) {
        let home = std::env::var_os("HOME").map(std::path::PathBuf::from);
        let runner = super::proton::pick_runner(&|key| std::env::var(key).ok(), home.as_deref())
            .ok_or_else(|| {
                io::Error::other(
                    "This is a Windows game. Install umu-launcher, Proton (through Steam) or Wine to play it here.",
                )
            })?;
        let app_data = root
            .parent()
            .and_then(Path::parent)
            .ok_or_else(|| io::Error::other("Invalid launch directory"))?;
        let prefix = super::proton::prefix_for(app_data, &request.game_uuid);
        fs::create_dir_all(&prefix)?;
        let plan = super::proton::plan(&runner, &request.executable, &prefix);
        let mut command = Command::new(&plan.program);
        command.args(&plan.args).envs(plan.envs);
        return Ok(command);
    }
    let _ = root;
    Ok(Command::new(&request.executable))
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
fn supervise(root: &Path) -> io::Result<()> {
    let _ = read_request(root)?;
    Err(io::Error::other(
        "Verified launch families are not supported on this platform yet",
    ))
}

#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
pub(super) fn start(
    base: &Path,
    installs: &Path,
    executable: &Path,
    game_uuid: String,
    profile_binding: Option<&str>,
) -> io::Result<Launch> {
    let launch_id = uuid::Uuid::new_v4().to_string();
    fs::create_dir_all(base)?;
    let root = base.join(&launch_id);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        fs::DirBuilder::new().mode(0o700).create(&root)?;
    }
    #[cfg(not(unix))]
    fs::create_dir(&root)?;
    let request = Request {
        version: 1,
        launch_id,
        game_uuid,
        install_root: installs.to_owned(),
        executable: executable.to_owned(),
        #[cfg(test)]
        game_args: Vec::new(),
    };
    super::install_recovery::atomic_write(
        &root.join("request.json"),
        &serde_json::to_vec(&request)?,
    )?;
    super::launch_tracking::bind(&root, profile_binding)?;
    let mut command = Command::new(std::env::current_exe()?);
    command.arg(MODE).arg(&root);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    start_with_command(&root, command)
}

pub(super) fn run_from_args() -> Option<i32> {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new(MODE)) {
        return None;
    }
    let result = match (args.next(), args.next()) {
        (Some(root), None) => supervise(Path::new(&root)),
        _ => Err(io::Error::other("Invalid launch supervisor invocation")),
    };
    Some(if result.is_ok() { 0 } else { 1 })
}

#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
fn start_with_command(root: &Path, command: Command) -> io::Result<Launch> {
    let request = read_request(root)?;
    validate_executable(&request)?;
    #[cfg(target_os = "macos")]
    let mut command = macos::bootstrap_command(root, &command)?;
    #[cfg(not(target_os = "macos"))]
    let mut command = command;
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let result = (|| {
        let deadline = Instant::now() + Duration::from_secs(8);
        loop {
            match read_phase(root) {
                Ok(Phase::Prepared) => {
                    #[cfg(target_os = "macos")]
                    {
                        match child.try_wait()? {
                            Some(exit) if exit.success() => macos::prepared(root)?,
                            Some(_) => {
                                return Err(io::Error::other(
                                    "Supervisor preparation failed; no game was started",
                                ))
                            }
                            None if Instant::now() < deadline => {
                                thread::sleep(Duration::from_millis(10));
                                continue;
                            }
                            None => {
                                return Err(io::Error::other(
                                    "Supervisor preparation failed; no game was started",
                                ))
                            }
                        }
                    }
                    break;
                }
                Ok(_) => {
                    return Err(io::Error::other(
                        "Supervisor preparation failed; no game was started",
                    ))
                }
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(error),
            }
            #[cfg(target_os = "macos")]
            let failed = child.try_wait()?.is_some_and(|exit| !exit.success());
            #[cfg(not(target_os = "macos"))]
            let failed = child.try_wait()?.is_some();
            if failed || Instant::now() >= deadline {
                return Err(io::Error::other(
                    "Supervisor preparation failed; no game was started",
                ));
            }
            thread::sleep(Duration::from_millis(10));
        }
        super::install_recovery::atomic_write(&root.join("start"), request.launch_id.as_bytes())?;
        let deadline = Instant::now() + Duration::from_secs(8);
        loop {
            match read_phase(root) {
                Ok(Phase::Started { pid } | Phase::Finished { pid }) if pid > 0 => return Ok(pid),
                Ok(Phase::Failed) => return Err(io::Error::other("Game could not be started")),
                _ => {}
            }
            #[cfg(target_os = "macos")]
            let failed = child.try_wait()?.is_some_and(|exit| !exit.success());
            #[cfg(not(target_os = "macos"))]
            let failed = child.try_wait()?.is_some();
            if failed || Instant::now() >= deadline {
                return Err(io::Error::other(
                    "Launch status is uncertain. Check the game before retrying.",
                ));
            }
            thread::sleep(Duration::from_millis(10));
        }
    })();
    match result {
        Ok(pid) => Ok(Launch {
            child,
            pid,
            launch_id: request.launch_id,
        }),
        Err(error) => {
            #[cfg(target_os = "macos")]
            if !root.join("start").try_exists().unwrap_or(true) {
                let _ = macos::cleanup(root);
                let _ = write_phase(root, &Phase::Failed);
            }
            // Never kill a possible game on an ambiguous reply or UI close.
            thread::spawn(move || {
                let _ = child.wait();
            });
            Err(error)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    pub(super) fn signal_wrapper_reaped() {
        if let Some(root) = std::env::var_os(ROOT_ENV) {
            fs::write(
                Path::new(&root).join("wrapper-reaped"),
                b"OS wait reaped direct wrapper",
            )
            .unwrap();
        }
    }
    const ROOT_ENV: &str = "ONEIRODEX_SUPERVISOR_OWNED_FIXTURE";
    fn fixture_command(root: &Path, name: &str) -> Command {
        let mut command = Command::new(std::env::current_exe().unwrap());
        command
            .args([
                "--ignored",
                "--exact",
                &format!("launch_supervisor::tests::{name}"),
                "--nocapture",
            ])
            .env(ROOT_ENV, root);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000);
        }
        command
    }
    fn fixture_root() -> PathBuf {
        let root = PathBuf::from(std::env::var_os(ROOT_ENV).expect("owned synthetic fixture only"));
        assert_eq!(
            fs::read(root.join("owned-marker")).unwrap(),
            b"DT006 supervisor fixture"
        );
        root
    }
    fn await_file(path: &Path) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while !path.exists() {
            assert!(
                Instant::now() < deadline,
                "Missing fixture receipt: {}",
                path.display()
            );
            thread::sleep(Duration::from_millis(5));
        }
    }
    #[test]
    #[ignore = "Synthetic child role, invoked only by the bounded parent test"]
    fn guardian_fixture() {
        supervise(&fixture_root()).unwrap();
    }
    #[test]
    #[ignore = "Synthetic child role, invoked only by the bounded parent test"]
    #[allow(clippy::zombie_processes)] // Intentionally orphaned fixture; the guardian must reap it.
    fn wrapper_fixture() {
        let root = fixture_root();
        let child = fixture_command(&root, "middle_fixture")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        fs::write(root.join("middle-pid"), child.id().to_string()).unwrap();
    }
    #[test]
    #[ignore = "Synthetic child role, invoked only by the bounded parent test"]
    #[allow(clippy::zombie_processes)] // Intentionally orphaned fixture; the guardian must reap it.
    fn middle_fixture() {
        let root = fixture_root();
        let mut command = fixture_command(&root, "leaf_fixture");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0900_0000); // Includes explicit breakaway.
        }
        #[cfg(any(target_os = "linux", target_os = "macos"))]
        {
            use std::os::unix::process::CommandExt;
            // A new session escapes both the guardian's group and session.
            // Only async-signal-safe setsid is called between fork and exec.
            unsafe {
                command.pre_exec(|| {
                    extern "C" {
                        fn setsid() -> i32;
                    }
                    if setsid() < 0 {
                        Err(io::Error::last_os_error())
                    } else {
                        Ok(())
                    }
                });
            }
        }
        let child = command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        fs::write(root.join("leaf-pid"), child.id().to_string()).unwrap();
        // Return immediately. No process-tree snapshot can rely on this parent staying alive.
    }
    #[test]
    #[ignore = "Synthetic child role, invoked only by the bounded parent test"]
    fn leaf_fixture() {
        let root = fixture_root();
        fs::write(root.join("leaf-ready"), b"live").unwrap();
        let deadline = Instant::now() + Duration::from_secs(15);
        while !root.join("release-leaf").exists() && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(10));
        }
        fs::write(root.join("leaf-exited"), b"exited").unwrap();
    }
    struct ReleaseLeaf(PathBuf);
    impl Drop for ReleaseLeaf {
        fn drop(&mut self) {
            let _ = fs::write(self.0.join("release-leaf"), b"release");
        }
    }
    struct RunningFixture {
        launch: Launch,
        root: PathBuf,
    }
    impl std::ops::Deref for RunningFixture {
        type Target = Launch;
        fn deref(&self) -> &Launch {
            &self.launch
        }
    }
    impl std::ops::DerefMut for RunningFixture {
        fn deref_mut(&mut self) -> &mut Launch {
            &mut self.launch
        }
    }
    impl Drop for RunningFixture {
        fn drop(&mut self) {
            let _ = fs::write(self.root.join("release-leaf"), b"release");
            let _ = self.launch.child.wait(); // Fixture leaf has its own 15-second deadman.
            #[cfg(target_os = "macos")]
            {
                let _ = macos::cleanup(&self.root);
            }
        }
    }
    fn launch_fixture(root: &Path) -> RunningFixture {
        RunningFixture {
            launch: start_with_command(root, fixture_command(root, "guardian_fixture")).unwrap(),
            root: root.to_owned(),
        }
    }
    fn prepare_fixture(container: &Path) -> (PathBuf, Request) {
        let id = uuid::Uuid::new_v4().to_string();
        let root = container.join(&id);
        fs::create_dir(&root).unwrap();
        fs::write(root.join("owned-marker"), b"DT006 supervisor fixture").unwrap();
        let executable = std::env::current_exe().unwrap();
        let request = Request {
            version: 1,
            launch_id: id,
            game_uuid: "synthetic-game".into(),
            install_root: executable.parent().unwrap().to_owned(),
            executable,
            game_args: vec![
                "--ignored".into(),
                "--exact".into(),
                "launch_supervisor::tests::wrapper_fixture".into(),
                "--nocapture".into(),
            ],
        };
        fs::write(
            root.join("request.json"),
            serde_json::to_vec(&request).unwrap(),
        )
        .unwrap();
        (root, request)
    }
    fn guardian_alive(launch: &mut RunningFixture) -> bool {
        #[cfg(target_os = "macos")]
        return macos::lease_held(&launch.root).unwrap();
        #[cfg(not(target_os = "macos"))]
        launch.child.try_wait().unwrap().is_none()
    }
    fn await_finished(launch: &mut RunningFixture) {
        #[cfg(target_os = "macos")]
        {
            let deadline = Instant::now() + Duration::from_secs(8);
            while !matches!(read_phase(&launch.root), Ok(Phase::Finished { .. }))
                || macos::lease_held(&launch.root).unwrap()
                || macos::fixture_loaded(&launch.root).unwrap()
            {
                assert!(Instant::now() < deadline);
                thread::sleep(Duration::from_millis(10));
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let deadline = Instant::now() + Duration::from_secs(5);
            while launch.child.try_wait().unwrap().is_none() {
                assert!(Instant::now() < deadline);
                thread::sleep(Duration::from_millis(10));
            }
        }
        assert!(launch.child.wait().unwrap().success());
    }
    #[test]
    fn independent_families_exclude_an_unrelated_live_process() {
        let container = tempfile::tempdir().unwrap();
        let (root_a, _) = prepare_fixture(container.path());
        let (root_b, _) = prepare_fixture(container.path());
        let (outsider, _) = prepare_fixture(container.path());
        let _release_a = ReleaseLeaf(root_a.clone());
        let _release_b = ReleaseLeaf(root_b.clone());
        let _release_outsider = ReleaseLeaf(outsider.clone());
        let mut unrelated = fixture_command(&outsider, "leaf_fixture")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        await_file(&outsider.join("leaf-ready"));
        let mut a = launch_fixture(&root_a);
        let mut b = launch_fixture(&root_b);
        await_file(&root_a.join("leaf-ready"));
        await_file(&root_b.join("leaf-ready"));
        await_file(&root_a.join("wrapper-reaped"));
        await_file(&root_b.join("wrapper-reaped"));
        assert_ne!(a.launch_id, b.launch_id);
        fs::write(root_a.join("release-leaf"), b"release").unwrap();
        await_finished(&mut a);
        assert!(guardian_alive(&mut b));
        assert!(unrelated.try_wait().unwrap().is_none());
        fs::write(root_b.join("release-leaf"), b"release").unwrap();
        await_finished(&mut b);
        assert!(
            unrelated.try_wait().unwrap().is_none(),
            "unrelated live process cannot extend either family"
        );
        fs::write(outsider.join("release-leaf"), b"release").unwrap();
        assert!(unrelated.wait().unwrap().success());
    }
    #[test]
    fn malformed_or_moved_descriptor_cannot_start_a_game() {
        let container = tempfile::tempdir().unwrap();
        let (root, mut request) = prepare_fixture(container.path());
        request.launch_id = uuid::Uuid::new_v4().to_string();
        fs::write(
            root.join("request.json"),
            serde_json::to_vec(&request).unwrap(),
        )
        .unwrap();
        assert!(supervise(&root).is_err());
        assert!(!root.join("alive.lock").exists());
        assert!(!root.join("start").exists());
        assert!(!root.join("leaf-pid").exists());
        fs::write(root.join("request.json"), b"{ broken").unwrap();
        assert!(supervise(&root).is_err());
        assert!(!root.join("alive.lock").exists());
    }
    #[test]
    fn stale_started_record_and_unrelated_pid_do_not_establish_liveness() {
        let container = tempfile::tempdir().unwrap();
        let (root, request) = prepare_fixture(container.path());
        let pid = std::process::id(); // This unrelated process is definitely alive.
        fs::write(root.join("alive.lock"), b"").unwrap();
        write_phase(&root, &Phase::Started { pid }).unwrap();
        assert!(status(container.path(), pid, Some(&request.launch_id)).is_err());
        assert!(!status(container.path(), pid + 1, Some(&request.launch_id)).unwrap());
        assert!(!status(container.path(), pid, Some("../../another-launch")).unwrap());
        assert!(!status(
            container.path(),
            pid,
            Some(&uuid::Uuid::new_v4().to_string())
        )
        .unwrap());
        write_phase(&root, &Phase::Finished { pid }).unwrap();
        assert!(!status(container.path(), pid, Some(&request.launch_id)).unwrap());
        fs::write(root.join("phase.json"), b"{ broken").unwrap();
        assert!(status(container.path(), pid, Some(&request.launch_id)).is_err());
    }

    #[test]
    #[cfg(not(target_os = "macos"))]
    fn another_status_reader_is_not_evidence_of_a_living_guardian() {
        let container = tempfile::tempdir().unwrap();
        let (root, request) = prepare_fixture(container.path());
        fs::write(root.join("alive.lock"), b"").unwrap();
        write_phase(&root, &Phase::Started { pid: 123 }).unwrap();
        let other_reader = File::open(root.join("alive.lock")).unwrap();
        FileExt::lock_shared(&other_reader).unwrap();
        assert!(
            status(container.path(), 123, Some(&request.launch_id)).is_err(),
            "a compatible observer lock cannot impersonate the exclusive guardian"
        );
    }
    #[test]
    fn shared_observers_do_not_block_each_other_but_guardian_does() {
        let container = tempfile::tempdir().unwrap();
        let (root, _) = prepare_fixture(container.path());
        fs::write(root.join("alive.lock"), b"").unwrap();
        let reader = File::open(root.join("alive.lock")).unwrap();
        FileExt::lock_shared(&reader).unwrap();
        assert!(!guardian_lease_held(&root).unwrap());
        drop(reader);
        let guardian = OpenOptions::new()
            .read(true)
            .write(true)
            .open(root.join("alive.lock"))
            .unwrap();
        FileExt::lock_exclusive(&guardian).unwrap();
        assert!(guardian_lease_held(&root).unwrap());
    }
    #[test]
    fn profile_bound_family_can_be_recovered_without_old_registry() {
        let container = tempfile::tempdir().unwrap();
        let (root, _) = prepare_fixture(container.path());
        let profile = "a".repeat(64);
        let other = "b".repeat(64);
        super::super::launch_tracking::bind(&root, Some(&profile)).unwrap();
        let mut launch = launch_fixture(&root);
        await_file(&root.join("leaf-ready"));
        await_file(&root.join("wrapper-reaped"));
        let recovered =
            super::super::launch_tracking::list(container.path(), &profile, true, live_record)
                .unwrap();
        assert_eq!(
            recovered.launches.len(),
            1,
            "fresh native reader must recover the exact account-bound live family"
        );
        assert_eq!(recovered.launches[0].pid, launch.pid);
        assert_eq!(recovered.launches[0].launch_id, launch.launch_id);
        let denied = super::super::launch_tracking::list(container.path(), &other, true, |_, _| {
            panic!("other account's launch must never be inspected")
        })
        .unwrap();
        assert!(denied.launches.is_empty());
        super::super::launch_tracking::forget(container.path()).unwrap();
        assert!(guardian_alive(&mut launch));
        assert!(status(container.path(), launch.pid, Some(&launch.launch_id)).unwrap());
        let forgotten =
            super::super::launch_tracking::list(container.path(), &profile, true, live_record)
                .unwrap();
        assert!(forgotten.launches.is_empty());
        fs::write(root.join("release-leaf"), b"release").unwrap();
        await_finished(&mut launch);
    }
    #[test]
    fn prepared_supervisor_requires_its_exact_start_authorization() {
        let container = tempfile::tempdir().unwrap();
        let (root, _) = prepare_fixture(container.path());
        let command = fixture_command(&root, "guardian_fixture");
        #[cfg(target_os = "macos")]
        let mut command = macos::bootstrap_command(&root, &command).unwrap();
        #[cfg(not(target_os = "macos"))]
        let mut command = command;
        let mut child = command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            await_file(&root.join("phase.json"));
            assert_eq!(read_phase(&root).unwrap(), Phase::Prepared);
            fs::write(root.join("start"), b"another-launch").unwrap();
            thread::sleep(Duration::from_millis(100));
            assert_eq!(read_phase(&root).unwrap(), Phase::Prepared);
            assert!(!root.join("leaf-pid").exists());
            #[cfg(not(target_os = "macos"))]
            assert!(child.try_wait().unwrap().is_none());
            #[cfg(target_os = "macos")]
            assert!(macos::lease_held(&root).unwrap());
        }));
        // This owned guardian has never been authorized to create a game.
        #[cfg(not(target_os = "macos"))]
        child.kill().unwrap();
        #[cfg(target_os = "macos")]
        macos::kill_fixture(&root).unwrap();
        child.wait().unwrap();
        #[cfg(target_os = "macos")]
        {
            let deadline = Instant::now() + Duration::from_secs(5);
            while macos::lease_held(&root).unwrap() {
                assert!(Instant::now() < deadline);
                thread::sleep(Duration::from_millis(10));
            }
            macos::cleanup(&root).unwrap();
        }
        let lease = File::open(root.join("alive.lock")).unwrap();
        lease
            .try_lock_exclusive()
            .expect("crashed guardian cannot retain a live lease");
        if let Err(error) = result {
            std::panic::resume_unwind(error);
        }
    }
    #[test]
    #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
    fn fast_wrapper_retains_detached_child_until_it_exits() {
        let container = tempfile::tempdir().unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let root = container.path().join(&id);
        fs::create_dir(&root).unwrap();
        let root = root.as_path();
        let _cleanup = ReleaseLeaf(root.to_owned());
        fs::write(root.join("owned-marker"), b"DT006 supervisor fixture").unwrap();
        let executable = std::env::current_exe().unwrap();
        let request = Request {
            version: 1,
            launch_id: id,
            game_uuid: "synthetic-game".into(),
            install_root: executable.parent().unwrap().to_owned(),
            executable,
            game_args: vec![
                "--ignored".into(),
                "--exact".into(),
                "launch_supervisor::tests::wrapper_fixture".into(),
                "--nocapture".into(),
            ],
        };
        fs::write(
            root.join("request.json"),
            serde_json::to_vec(&request).unwrap(),
        )
        .unwrap();
        let mut launch = launch_fixture(root);
        await_file(&root.join("leaf-ready"));
        await_file(&root.join("middle-pid"));
        await_file(&root.join("wrapper-reaped"));
        assert!(launch.pid > 0);
        assert_eq!(launch.launch_id, request.launch_id);
        assert!(
            status(container.path(), launch.pid, Some(&launch.launch_id)).unwrap(),
            "a held lease and exact native receipt must identify this live launch"
        );
        assert!(!status(container.path(), launch.pid + 1, Some(&launch.launch_id)).unwrap());
        assert!(!status(container.path(), launch.pid, None).unwrap());
        assert!(
            guardian_alive(&mut launch),
            "guardian must outlive the wrapper while its child lives"
        );
        assert!(matches!(read_phase(root).unwrap(), Phase::Started { .. }));
        let lease = File::open(root.join("alive.lock")).unwrap();
        assert_eq!(
            lease.try_lock_exclusive().unwrap_err().raw_os_error(),
            fs2::lock_contended_error().raw_os_error()
        );
        fs::write(root.join("release-leaf"), b"release").unwrap();
        await_file(&root.join("leaf-exited"));
        await_finished(&mut launch);
        assert_eq!(
            read_phase(root).unwrap(),
            Phase::Finished { pid: launch.pid }
        );
        lease
            .try_lock_exclusive()
            .expect("completed launch no longer holds the live lease");
        drop(lease);
        assert!(!status(container.path(), launch.pid, Some(&launch.launch_id)).unwrap());
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn macos_guardian_loss_keeps_detached_game_and_exact_profile_recovery() {
        let container = tempfile::tempdir().unwrap();
        let (root, _) = prepare_fixture(container.path());
        let profile = "a".repeat(64);
        super::super::launch_tracking::bind(&root, Some(&profile)).unwrap();
        let mut launch = launch_fixture(&root);
        await_file(&root.join("leaf-ready"));
        await_file(&root.join("wrapper-reaped"));
        let receipt = fs::read(root.join("macos-family.json")).unwrap();
        // Another valid boot id means the Mac restarted and the game ended; one
        // that cannot be read proves nothing.
        let mut unreadable_boot: serde_json::Value = serde_json::from_slice(&receipt).unwrap();
        unreadable_boot["boot"] = serde_json::Value::String("not-a-boot".into());
        fs::write(
            root.join("macos-family.json"),
            serde_json::to_vec(&unreadable_boot).unwrap(),
        )
        .unwrap();
        assert!(status(container.path(), launch.pid, Some(&launch.launch_id)).is_err());
        fs::write(root.join("macos-family.json"), &receipt).unwrap();
        assert!(status(container.path(), launch.pid, Some(&launch.launch_id)).unwrap());
        macos::kill_fixture(&root).unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while macos::lease_held(&root).unwrap() {
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(10));
        }
        assert!(status(container.path(), launch.pid, Some(&launch.launch_id)).unwrap());
        let recovered =
            super::super::launch_tracking::list(container.path(), &profile, true, live_record)
                .unwrap();
        assert_eq!(recovered.launches.len(), 1);
        assert_eq!(recovered.launches[0].launch_id, launch.launch_id);
        let other = "b".repeat(64);
        assert!(super::super::launch_tracking::list(
            container.path(),
            &other,
            true,
            |_, _| panic!("another profile reached the kernel")
        )
        .unwrap()
        .launches
        .is_empty());
        fs::write(root.join("release-leaf"), b"release").unwrap();
        while status(container.path(), launch.pid, Some(&launch.launch_id)).unwrap() {
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(10));
        }
        await_finished(&mut launch);
    }
}
