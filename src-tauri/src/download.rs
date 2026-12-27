//! Brings files and folders to this computer. The device's tar packs them into one stream and unpack.rs unpacks it into a
//! hidden folder. Only what arrived whole moves into place, under a free name, so nothing is ever replaced and a stopped
//! download leaves nothing behind.

use crate::devices::Device;
use crate::files::{check_name, check_path, error_for, DENY};
use crate::ssh::{fnv1a, now_ms, sudo_error, ErrorKind, Ssh, SshError};
use crate::system::{can_keep, mode_of, private_folder, set_mode, COMPUTER};
use crate::unpack::{Unpacked, Unpacking};
use crate::upload::{read_all, Job};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{ErrorKind as Io, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

/// $1 folder, then the names. Prints the size of all of it and a line end, then the packed files. It lets all other
/// programs go first. A link you chose yourself arrives as what it leads to, since this computer has nothing at its target.
/// Links further down stay links.
const SEND: &str = r#"
cd -- "$1" 2>/dev/null || { [ -e "$1" ] && deny "$1"; exit 12; }
shift
for n; do
  [ -e "./$n" ] || [ -L "./$n" ] || exit 12
  case $(stat -f -c %T -- "./$n" 2>/dev/null) in proc|sysfs|devpts|cgroup*|debugfs|tracefs|securityfs|configfs) exit 30 ;; esac
  # With this at its end, a link to a folder is that folder.
  end=; [ -L "./$n" ] && [ -d "./$n" ] && end=/.
  set -- "$@" "./$n$end"; shift
done
renice -n 10 -p $$ >/dev/null 2>&1; ionice -c 2 -n 7 -p $$ 2>/dev/null
export LC_ALL=C
s=$(du -xscbD -- "$@" 2>/dev/null | tail -n 1); printf '%s\n' "${s%%[!0-9]*}"
worst=0
pack() { tar -c --one-file-system "$@"; c=$?; [ $c -le $worst ] || worst=$c; [ $c -lt 128 ] || exit $c; }
plain=0; for n; do [ -L "$n" ] && [ -f "$n" ] || plain=$((plain + 1)); done
k=$#; while [ $k -gt 0 ]; do
  n=$1; shift; k=$((k - 1))
  if [ -L "$n" ] && [ -f "$n" ]; then pack -h -f - -- "$n"; else set -- "$@" "$n"; fi
done
[ $plain = 0 ] || pack -f - -- "$@"
exit $worst
"#;

/// Up to this many bytes go over the shared connection. Opening another one would take longer.
const SMALL: u64 = 256 * 1024;

#[derive(Debug, Deserialize)]
pub struct DownloadRequest {
    pub download: u32,
    pub folder: String,
    pub names: Vec<String>,
    /// A folder on this computer, or with `exact` the very path that the only item gets.
    pub to: PathBuf,
    pub exact: bool,
    /// What the screen knows about the size. It only decides which connection to use.
    pub size: Option<u64>,
}

#[derive(Debug, Serialize)]
pub struct Downloaded {
    pub paths: Vec<PathBuf>,
    /// What this computer can't keep. The Mac does not tell "A" from "a", so of two such files only the first one arrives.
    pub left_out: Vec<String>,
}

/// Gives a file a new place, but never that of another one.
pub(crate) fn rename_new(from: &Path, to: &Path) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    match rename_exclusive(from, to) {
        // Disks for Windows and cameras don't know this kind of renaming.
        Err(e) if e.kind() == Io::Unsupported || e.raw_os_error() == Some(45) => {}
        done => return done,
    }
    if fs::symlink_metadata(to).is_ok() {
        return Err(Io::AlreadyExists.into());
    }
    fs::rename(from, to)
}

#[cfg(target_os = "macos")]
fn rename_exclusive(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::ffi::{c_char, CString};
    use std::os::unix::ffi::OsStrExt;
    extern "C" {
        fn renamex_np(from: *const c_char, to: *const c_char, flags: u32) -> i32;
    }
    const EXCLUSIVE: u32 = 4;
    let c = |p: &Path| CString::new(p.as_os_str().as_bytes()).map_err(|_| std::io::Error::from(Io::InvalidInput));
    let (a, b) = (c(from)?, c(to)?);
    // SAFETY: both are texts that end with a zero and live until the call is over.
    if unsafe { renamex_np(a.as_ptr(), b.as_ptr(), EXCLUSIVE) } == 0 { Ok(()) } else { Err(std::io::Error::last_os_error()) }
}

/// "a.txt", "a 2.txt", "a 3.txt" and so on, as the Finder does.
pub(crate) fn numbered(name: &str, is_folder: bool, n: u32) -> String {
    match name.rsplit_once('.') {
        _ if n == 1 => name.into(),
        Some((stem, end)) if !is_folder && !stem.is_empty() => format!("{stem} {n}.{end}"),
        _ => format!("{name} {n}"),
    }
}

/// The hidden folder in which everything arrives. It goes away in the end, whatever happens.
pub(crate) struct Landing(pub PathBuf);

impl Landing {
    /// On the disk of the goal, so that the last step is quick. Where that is the Mac's own disk, its folder for
    /// temporary files does: macOS may not let the app make other files next to the one you dropped.
    pub fn new(folder: &Path, number: u32) -> std::io::Result<Self> {
        #[cfg(target_os = "macos")]
        let base = {
            use std::os::unix::fs::MetadataExt;
            let own = std::env::temp_dir();
            if fs::metadata(&own)?.dev() == fs::metadata(folder)?.dev() { own } else { folder.into() }
        };
        #[cfg(not(target_os = "macos"))]
        let base = folder;
        let path = base.join(format!(".pi-remote-download-{number}-{:016x}", fnv1a(&format!("{}{:?}", now_ms(), std::thread::current().id()))));
        // A folder that is gone must not come back.
        fs::metadata(folder)?;
        private_folder(&path)?;
        Ok(Landing(path))
    }
}

impl Drop for Landing {
    fn drop(&mut self) {
        // Folders that nobody may write to would keep what they hold.
        fn open(folder: &Path) {
            set_mode(folder, 0o700);
            for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
                if entry.file_type().is_ok_and(|t| t.is_dir()) {
                    open(&entry.path());
                }
            }
        }
        if fs::remove_dir_all(&self.0).is_err() {
            open(&self.0);
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

pub(crate) fn on_this_computer(e: std::io::Error) -> SshError {
    match e.kind() {
        Io::PermissionDenied if cfg!(target_os = "macos") => SshError::other("This Mac does not let the app write there. Choose another folder, or allow it in System Settings, Privacy & Security."),
        Io::PermissionDenied => SshError::other("You may not write there. Choose another folder."),
        Io::NotFound => SshError::other(format!("The folder on this {COMPUTER} is no longer there")),
        Io::StorageFull => SshError::other(format!("There is not enough space on this {COMPUTER}")),
        Io::ReadOnlyFilesystem => SshError::other("Nothing can be saved on that disk"),
        _ => SshError::other(format!("Could not save it on this {COMPUTER}: {e}")),
    }
}

impl Ssh {
    pub fn download(&self, device: &Device, job: &Job, request: &DownloadRequest, progress: impl Fn(u64, u64)) -> Result<Downloaded, SshError> {
        let DownloadRequest { download, folder, names, to, exact, size } = request;
        check_path(folder)?;
        names.iter().try_for_each(|n| check_name(n))?;
        if names.is_empty() || (*exact && names.len() != 1) {
            return Err(SshError::other("There is nothing to save"));
        }
        let into = if *exact { to.parent().unwrap_or(to) } else { to };
        let landing = Landing::new(into, *download).map_err(on_this_computer)?;
        // Find out about a missing password before anything starts.
        let device = &self.settle_access(device)?;
        let said = self.receive(device, job, folder, names, size.is_some_and(|s| s <= SMALL), &landing.0, &progress);
        // Killing the programs makes them fail too, so say what really happened.
        job.check()?;
        let left_out = said?;
        let mut paths = Vec::new();
        for name in names.iter().filter(|n| can_keep(n)) {
            let from = landing.0.join(name);
            let Ok(about) = fs::symlink_metadata(&from) else { continue }; // it clashed with another one
            // A folder that its owner may not write to can't change its place either.
            let locked = mode_of(&about).filter(|mode| about.is_dir() && mode & 0o200 == 0);
            if let Some(mode) = locked {
                set_mode(&from, mode | 0o700);
            }
            let mut n = 1;
            let place = loop {
                let place = if *exact { to.clone() } else { to.join(numbered(name, about.is_dir(), n)) };
                match rename_new(&from, &place) {
                    Ok(()) => break place,
                    Err(e) if e.kind() == Io::AlreadyExists && !exact && n < 10_000 => n += 1,
                    Err(e) => return Err(on_this_computer(e)),
                }
            };
            if let Some(mode) = locked {
                set_mode(&place, mode);
            }
            paths.push(place);
        }
        Ok(Downloaded { paths, left_out })
    }

    /// Unpacks what the device sends and returns what this computer can't keep.
    #[allow(clippy::too_many_arguments)]
    fn receive(&self, device: &Device, job: &Job, folder: &str, names: &[String], small: bool, landing: &Path, progress: &impl Fn(u64, u64)) -> Result<Vec<String>, SshError> {
        let failed = |e: std::io::Error| SshError::other(format!("Can't start the download: {e}"));
        let args: Vec<&str> = std::iter::once(folder).chain(names.iter().map(String::as_str)).collect();
        let line = Self::script_line(device, &format!("{DENY}{SEND}"), &args);
        job.check()?;
        let (send, start) = if small {
            self.start(device, &line, true)?
        } else {
            let mut command = self.own_connection(device, &[]);
            command.arg(line).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
            (command.spawn().map_err(failed)?, Vec::new())
        };
        let sender = job.add(send);
        let (mut from, mut send_says, input) = job.with(sender, |c| (c.stdout.take().unwrap(), c.stderr.take().unwrap(), c.stdin.take()));
        if let Some(mut input) = input {
            let _ = input.write_all(&[start, Self::input_start(device)].concat());
        }
        let mut unpacking = Unpacking::start(job, landing).map_err(failed)?;
        // stop() may have come before both were in the list.
        if job.check().is_err() {
            job.stop();
        }

        std::thread::scope(|scope| {
            let send_says = scope.spawn(move || read_all(&mut send_says));
            let mut buffer = vec![0u8; 128 * 1024];
            let (mut first, mut total) = (Vec::new(), None);
            let (mut got, mut told) = (0u64, Instant::now());
            while let Ok(n) = from.read(&mut buffer) {
                if n == 0 {
                    break;
                }
                let mut bytes = &buffer[..n];
                if total.is_none() {
                    let Some(end) = bytes.iter().position(|b| *b == b'\n') else {
                        first.extend_from_slice(bytes);
                        continue;
                    };
                    first.extend_from_slice(&bytes[..end]);
                    bytes = &bytes[end + 1..];
                    total = Some(String::from_utf8_lossy(&first).trim().parse::<u64>().unwrap_or(0));
                    progress(0, total.unwrap_or(0));
                }
                if unpacking.to.write_all(bytes).is_err() {
                    break; // the exit codes below say why
                }
                got += bytes.len() as u64;
                if told.elapsed() > Duration::from_millis(80) {
                    progress(got.min(total.unwrap_or(0)), total.unwrap_or(0));
                    told = Instant::now();
                }
            }
            drop(from); // lets the device stop if this computer gave up
            let unpacked = unpacking.end(job);
            let sent = job.wait(sender)?;
            let send_says = send_says.join().unwrap_or_default();
            job.check()?;
            let Unpacked { left_out, trouble } = unpacked?;
            // If this computer could not write, the device fails only because of that.
            if let Some(trouble) = trouble.filter(|t| t.here || sent.success()) {
                return Err(trouble.error);
            }
            match sent.code() {
                Some(0 | 1) if total.is_some() => {} // 1: a file changed while tar read it
                Some(255) | None => return Err(SshError::from_stderr(&send_says)),
                code if device.run_as.is_some() && sudo_error(code, &send_says).is_some() => return Err(sudo_error(code, &send_says).unwrap()),
                Some(30) => return Err(SshError::other("The system makes this up as you look at it, so there is nothing to save")),
                Some(2) if send_says.contains("Permission denied") => {
                    return Err(SshError { helper: Some("root".into()), ..SshError::new(ErrorKind::Denied, "Your user on the device may not read all of it") });
                }
                Some(code) => return Err(error_for(code, &send_says).unwrap_or_else(|| SshError::other(send_says))),
            }
            progress(total.unwrap_or(0), total.unwrap_or(0));
            Ok(left_out)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_as_the_finder_does() {
        let all = [("a.txt", false), ("a.tar.gz", false), (".bashrc", false), ("v1.2", true), ("plain", false)];
        assert_eq!(all.map(|(n, f)| numbered(n, f, 2)), ["a 2.txt", "a.tar 2.gz", ".bashrc 2", "v1.2 2", "plain 2"]);
        assert_eq!(numbered("a.txt", false, 1), "a.txt");
    }

    #[test]
    fn never_takes_the_place_of_another_file() {
        let landing = Landing::new(&std::env::temp_dir(), 1).unwrap();
        let (a, b) = (landing.0.join("a"), landing.0.join("b"));
        fs::write(&a, "new").unwrap();
        fs::write(&b, "old").unwrap();
        assert_eq!(rename_new(&a, &b).unwrap_err().kind(), Io::AlreadyExists);
        assert_eq!(fs::read_to_string(&b).unwrap(), "old");
        rename_new(&a, &landing.0.join("c")).unwrap();
        let path = landing.0.clone();
        fs::create_dir_all(path.join("shut/in")).unwrap();
        set_mode(&path.join("shut"), 0o500);
        drop(landing);
        assert!(!path.exists());
    }
}
