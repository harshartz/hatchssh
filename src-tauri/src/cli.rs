//! Command-line entry points that run without opening the GUI:
//! `hatchssh --version`, `hatchssh check-update`, `hatchssh update`, `hatchssh --help`.

use std::process::Command;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// GitHub `owner/repo` that publishes releases. Baked in at build time by the
/// release workflow (`HATCH_REPO=${{ github.repository }}`).
pub fn release_repo() -> Option<&'static str> {
    option_env!("HATCH_REPO").filter(|r| r.contains('/'))
}

fn commit() -> Option<&'static str> {
    option_env!("HATCH_GIT_SHA").filter(|s| !s.is_empty())
}

/// Build a command for an external tool (curl, bash, powershell).
///
/// When running from an AppImage, the runtime points `LD_LIBRARY_PATH` (and GTK/GIO
/// module paths) at libraries bundled inside the image. System tools started from
/// here would load those instead of their own and crash, so strip them.
fn system_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    if std::env::var_os("APPIMAGE").is_some() {
        for var in [
            "LD_LIBRARY_PATH",
            "LD_PRELOAD",
            "GIO_MODULE_DIR",
            "GDK_PIXBUF_MODULE_FILE",
            "GDK_PIXBUF_MODULEDIR",
            "GSETTINGS_SCHEMA_DIR",
            "GTK_PATH",
            "GTK_EXE_PREFIX",
            "GTK_DATA_PREFIX",
            "GTK_IM_MODULE_FILE",
            "PYTHONHOME",
            "PYTHONPATH",
            "PERLLIB",
            "QT_PLUGIN_PATH",
        ] {
            cmd.env_remove(var);
        }
    }
    cmd
}

pub enum CliOutcome {
    /// Not a CLI invocation: start the desktop app.
    LaunchGui,
    Exit(i32),
}

/// Inspect process arguments. Unknown arguments fall through to the GUI so
/// desktop launchers that pass files/URLs keep working.
pub fn handle_args(args: &[String]) -> CliOutcome {
    let Some(cmd) = args.get(1).map(String::as_str) else {
        return CliOutcome::LaunchGui;
    };
    let force = args.iter().any(|a| a == "--force" || a == "-f");
    match cmd {
        "-V" | "--version" | "version" => {
            attach_console();
            println!("{}", version_line());
            CliOutcome::Exit(0)
        }
        "-h" | "--help" | "help" => {
            attach_console();
            print_help();
            CliOutcome::Exit(0)
        }
        "check-update" | "--check-update" => {
            attach_console();
            CliOutcome::Exit(match check_update() {
                Ok(Some(latest)) => {
                    println!("Update available: {VERSION} -> {latest}");
                    println!("Run `hatchssh update` to install it.");
                    0
                }
                Ok(None) => {
                    println!("Hatch {VERSION} is up to date.");
                    0
                }
                Err(e) => {
                    eprintln!("error: {e}");
                    1
                }
            })
        }
        "update" | "--update" => {
            attach_console();
            CliOutcome::Exit(run_update(force))
        }
        _ => CliOutcome::LaunchGui,
    }
}

pub fn version_line() -> String {
    let platform = format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH);
    match commit() {
        Some(sha) => format!(
            "hatchssh {VERSION} ({} {platform})",
            &sha[..sha.len().min(7)]
        ),
        None => format!("hatchssh {VERSION} ({platform})"),
    }
}

fn print_help() {
    println!(
        "Hatch {VERSION} - One Gateway. All Your Servers.\n\n\
         Usage: hatchssh [COMMAND]\n\n\
         Commands:\n  \
           (none)          Launch the desktop app\n  \
           --version, -V   Print the installed version\n  \
           check-update    Check GitHub for a newer release\n  \
           update          Download and install the latest release (--force to reinstall)\n  \
           --help, -h      Show this help"
    );
}

/// Parse "v1.2.3" / "1.2.3-beta.1" into comparable numeric parts.
/// Pre-release suffixes sort before the plain release of the same version.
fn parse_version(raw: &str) -> Option<(u64, u64, u64, bool)> {
    let raw = raw.trim().trim_start_matches('v');
    let (core, pre) = match raw.split_once('-') {
        Some((c, _)) => (c, true),
        None => (raw, false),
    };
    let mut parts = core.split('.').map(|p| p.parse::<u64>().ok());
    Some((
        parts.next()??,
        parts.next()??,
        parts.next().unwrap_or(Some(0))?,
        !pre,
    ))
}

pub fn is_newer(candidate: &str, current: &str) -> bool {
    match (parse_version(candidate), parse_version(current)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

/// Returns `Some(tag)` when a newer release than the running build exists.
pub fn check_update() -> Result<Option<String>, String> {
    let latest = latest_release_tag()?;
    if parse_version(&latest).is_none() {
        return Err(format!(
            "latest release tag '{latest}' is not a version (expected vX.Y.Z)"
        ));
    }
    Ok(is_newer(&latest, VERSION).then_some(latest))
}

fn latest_release_tag() -> Result<String, String> {
    let repo = release_repo().ok_or(
        "this build has no release repository configured (built outside the release workflow)",
    )?;
    // curl ships with Linux, macOS and Windows 10+, which avoids bundling an HTTP/TLS stack.
    let output = system_command("curl")
        .args([
            "-fsSL",
            "--max-time",
            "15",
            "-H",
            "Accept: application/vnd.github+json",
            "-H",
            &format!("User-Agent: hatchssh/{VERSION}"),
            &format!("https://api.github.com/repos/{repo}/releases/latest"),
        ])
        .output()
        .map_err(|e| format!("could not run curl: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "could not reach GitHub releases for {repo}: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("unexpected response from GitHub: {e}"))?;
    json.get("tag_name")
        .and_then(|t| t.as_str())
        .map(str::to_owned)
        .ok_or_else(|| "latest release has no tag".into())
}

fn run_update(force: bool) -> i32 {
    let Some(repo) = release_repo() else {
        eprintln!("error: this build has no release repository configured.");
        return 1;
    };
    if !force {
        match check_update() {
            Ok(None) => {
                println!(
                    "Hatch {VERSION} is already the latest version. Use --force to reinstall."
                );
                return 0;
            }
            Ok(Some(latest)) => println!("Updating Hatch {VERSION} -> {latest}..."),
            Err(e) => {
                eprintln!("error: {e}");
                return 1;
            }
        }
    }

    let base = format!("https://github.com/{repo}/releases/latest/download");
    let status = if cfg!(windows) {
        // The installer must replace hatchssh.exe, which is locked while this process runs,
        // so hand off to a separate PowerShell window and exit immediately.
        let script = format!("irm {base}/install.ps1 | iex");
        system_command("powershell")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command"])
            .arg(format!("Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-NoExit','-Command','{script}'"))
            .status()
            .inspect(|s| {
                if s.success() {
                    println!("The installer opened in a new window.");
                }
            })
    } else {
        system_command("bash")
            .arg("-c")
            .arg(format!(
                "set -o pipefail; curl -fsSL {base}/install.sh | bash -s -- --force"
            ))
            .status()
    };
    match status {
        Ok(s) if s.success() => 0,
        Ok(s) => s.code().unwrap_or(1),
        Err(e) => {
            eprintln!("error: could not start installer: {e}");
            1
        }
    }
}

/// Release builds on Windows use the GUI subsystem and have no console; attach
/// to the parent terminal so CLI output is visible.
#[cfg(windows)]
fn attach_console() {
    use windows_sys::Win32::System::Console::{AttachConsole, ATTACH_PARENT_PROCESS};
    // SAFETY: plain Win32 call with a constant argument; failure just means no console.
    unsafe {
        AttachConsole(ATTACH_PARENT_PROCESS);
    }
}

#[cfg(not(windows))]
fn attach_console() {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert!(is_newer("v0.2.0", "0.1.9"));
        assert!(is_newer("1.0.0", "1.0.0-beta.2"));
        assert!(!is_newer("v0.1.0", "0.1.0"));
        assert!(!is_newer("0.1.0-rc.1", "0.1.0"));
        assert!(!is_newer("garbage", "0.1.0"));
        assert!(is_newer("v1.10.0", "1.9.3"));
    }

    #[test]
    fn non_cli_args_launch_gui() {
        let args = vec!["hatchssh".to_string(), "/some/file".to_string()];
        assert!(matches!(handle_args(&args), CliOutcome::LaunchGui));
        assert!(matches!(
            handle_args(&["hatchssh".into()]),
            CliOutcome::LaunchGui
        ));
    }

    #[test]
    fn version_line_contains_version() {
        assert!(version_line().starts_with(&format!("hatchssh {VERSION}")));
    }
}
