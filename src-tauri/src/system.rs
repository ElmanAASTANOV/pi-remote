//! What the Mac, Linux and Windows do differently: where programs are, how to open a page, and who may read a file.

use std::ffi::OsString;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

/// What the app calls the computer it runs on.
pub const COMPUTER: &str = if cfg!(target_os = "macos") { "Mac" } else { "computer" };

/// The full path of a program that comes with the system, such as `ssh`.
pub fn path_of(program: &str) -> PathBuf {
    #[cfg(windows)]
    let path = {
        let system = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into())).join("System32");
        system.join("OpenSSH").join(program).with_extension("exe")
    };
    #[cfg(unix)]
    let path = Path::new("/usr/bin").join(program);
    // Some systems keep it elsewhere. Then the PATH says where.
    if path.exists() { path } else { program.into() }
}

/// A program of the system, ready to get its arguments. It never opens a window of its own.
pub fn program(name: &str) -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut command = Command::new(path_of(name));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    for (name, value) in own_environment() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
    command
}

/// An AppImage brings its own libraries and tells every program it starts to use them. Those of the system must not:
/// their ssh would load another OpenSSL than it was built for. So this says what to set back, or to leave out.
pub fn own_environment() -> Vec<(OsString, Option<OsString>)> {
    let Some(image) = std::env::var_os("APPDIR").filter(|_| cfg!(target_os = "linux")).and_then(|d| d.into_string().ok()) else { return Vec::new() };
    std::env::vars_os().filter_map(|(name, value)| Some((name, without(value.to_str()?, &image)?))).collect()
}

/// The value of a variable without the paths inside `folder`. `None` if it holds none of them.
fn without(value: &str, folder: &str) -> Option<Option<OsString>> {
    let inside = |part: &str| !folder.is_empty() && part.trim_start_matches('/').starts_with(folder.trim_start_matches('/'));
    if value == folder || !value.split(':').any(inside) {
        return None;
    }
    let rest: Vec<&str> = value.split(':').filter(|part| !part.is_empty() && !inside(part)).collect();
    Some((!rest.is_empty()).then(|| rest.join(":").into()))
}

/// Makes a folder only this user can open. On Windows that already holds for everything in the user's own folder.
pub fn private_folder(folder: &Path) -> io::Result<()> {
    let mut make = fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut make, 0o700);
    make.recursive(true).create(folder)
}

/// How to open a file that only this user can read, once it is made.
pub fn private_file() -> fs::OpenOptions {
    #[cfg_attr(not(unix), allow(unused_mut))]
    let mut options = File::options();
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options
}

/// Gives a file or folder the mode it has on a device. Windows has nothing like it.
pub fn set_mode(_path: &Path, _mode: u32) {
    #[cfg(unix)]
    let _ = fs::set_permissions(_path, std::os::unix::fs::PermissionsExt::from_mode(_mode));
}

/// The mode of a file, where there is such a thing.
pub fn mode_of(_about: &fs::Metadata) -> Option<u32> {
    #[cfg(unix)]
    return Some(std::os::unix::fs::PermissionsExt::mode(&_about.permissions()) & 0o7777);
    #[cfg(not(unix))]
    None
}

/// Windows can't have some names that are fine on a device. There, a `\` or a `:` in one could even lead somewhere else.
pub fn can_keep(path: &str) -> bool {
    !cfg!(windows) || fits_windows(path)
}

fn fits_windows(path: &str) -> bool {
    let taken = |part: &str| {
        let stem = part.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
        matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") || ["COM", "LPT"].iter().any(|p| stem.strip_prefix(p).is_some_and(|n| n.chars().count() == 1 && n != "0"))
    };
    !path.contains(|c: char| c < ' ' || "<>:\"\\|?*\u{fffd}".contains(c)) && path.split('/').all(|p| p == "." || (!p.ends_with(['.', ' ']) && !taken(p)))
}

/// Shows a web page in the user's browser.
pub fn open_page(address: &str) -> io::Result<()> {
    #[cfg(target_os = "macos")]
    let mut open = program("open");
    #[cfg(target_os = "linux")]
    let mut open = program("xdg-open");
    #[cfg(windows)]
    let mut open = {
        let mut open = Command::new("rundll32.exe");
        open.arg("url.dll,FileProtocolHandler");
        open
    };
    start(open.arg(address))
}

/// Shows several files at once where the system can do that, or else the first one.
pub fn show_files(files: &[PathBuf]) -> io::Result<()> {
    #[cfg(target_os = "macos")]
    return if files.is_empty() { Ok(()) } else { start(program("open").arg("-R").args(files)) };
    #[cfg(not(target_os = "macos"))]
    files.first().map_or(Ok(()), |file| show_file(file))
}

/// Shows a file in Finder, Explorer or what Linux uses for it. On Linux that is only the folder it lies in.
pub fn show_file(file: &Path) -> io::Result<()> {
    #[cfg(target_os = "macos")]
    return start(program("open").arg("-R").arg(file));
    #[cfg(target_os = "linux")]
    return start(program("xdg-open").arg(file.parent().unwrap_or(file)));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut what = OsString::from("/select,\"");
        what.push(file);
        what.push("\""); // Explorer wants the quotes here, and not around it all
        start(Command::new("explorer.exe").raw_arg(what))
    }
}

/// Waits for it on the side, so that no ended program stays in the list of processes.
fn start(command: &mut Command) -> io::Result<()> {
    let mut child = command.spawn()?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// The name of this computer, without its network. Empty if there is none.
pub fn computer_name() -> String {
    #[cfg(target_os = "macos")]
    let name = Command::new("/bin/hostname").output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    #[cfg(target_os = "linux")]
    let name = fs::read_to_string("/proc/sys/kernel/hostname").unwrap_or_default();
    #[cfg(windows)]
    let name = std::env::var("COMPUTERNAME").unwrap_or_default();
    name.trim().trim_end_matches(".local").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_out_what_an_app_image_adds() {
        let app = "/tmp/.mount_Pi";
        assert_eq!(without("/tmp/.mount_Pi/usr/lib:/tmp/.mount_Pi/usr/lib64:/opt/lib", app), Some(Some("/opt/lib".into())));
        assert_eq!(without("/tmp/.mount_Pi/usr/lib::", app), Some(None));
        assert_eq!(without("//tmp/.mount_Pi/usr/lib/gtk-3.0", app), Some(None));
        for other in ["/usr/bin:/bin", "", "C.UTF-8", app] {
            assert_eq!(without(other, app), None, "{other}");
        }
    }

    #[test]
    fn knows_what_windows_can_not_keep() {
        for good in ["a", "./a b/ü.txt", ".bashrc", "console.log", "in/.", "com10"] {
            assert!(fits_windows(good), "{good}");
        }
        for bad in ["a:b", "..", "../x", "..\\..\\x", "C:\\x", "in/what?", "end.", "end ", "nul", "in/COM1.txt", "new\nline"] {
            assert!(!fits_windows(bad), "{bad}");
        }
    }

    #[test]
    fn finds_ssh() {
        assert!(program("ssh").arg("-V").output().is_ok_and(|o| o.status.success()));
    }
}
