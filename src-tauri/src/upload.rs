//! Sends files and folders from this computer. pack.rs makes one stream of them and the device's tar unpacks it
//! into a hidden folder next to the goal. Only a complete upload is then moved into place, so a lost connection
//! or a stopped upload never leaves half a file behind.
//!
//! Every clean-up below spells out the fixed part of that folder's name, so it can only ever hit an upload folder.

use crate::devices::Device;
use crate::files::{check_path, error_for, DENY};
use crate::pack::Packing;
use crate::ssh::{fnv1a, now_ms, sudo_error, ErrorKind, Ssh, SshError};
use crate::system::COMPUTER;
use crate::trash::{encode, full_path, trash_name, TO_TRASH};
use std::collections::HashSet;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

// If the connection breaks, tar here notices that the stream ended early and the script removes its own folder.
const RECEIVE: &str = r#"
[ "$4" = create ] && mkdir -p -- "$1"
[ -d "$1" ] || exit 12
[ -w "$1" ] || deny "$1"
free=$(($(stat -f -c '%a * %S' -- "$1")))
[ "$3" -lt "$free" ] || exit 26
mkdir -- "$1/.pi-remote-upload-$2" || exit
# Files of a backup keep their owners, where the user may give files away. New ones belong to whoever adds them.
own=--no-same-owner; [ "$5" = owners ] && own=--same-owner
tar -x -p -f - -C "$1/.pi-remote-upload-$2" "$own" || { rm -rf -- "${1:?}/.pi-remote-upload-${2:?}"; exit 1; }
"#;

// For each item: its name, its name for the trash and its encoded path. Prints the name it got in the end.
const FINISH: &str = r#"
real "$1" || exit 12
d=$r; u=$2; how=$3; aside=; shift 3
taken() { [ -e "$d/$1" ] || [ -L "$d/$1" ]; }
while [ $# -gt 0 ]; do
  name=$1
  # Replacing moves the old one to the trash. If that fails, both are kept.
  if [ "$how" = replace ] && taken "$name"; then to_trash "$d" "$name" "$2" "$3"; fi
  # A backup must get its old name back, so what the trash can't take makes room under another one.
  if [ "$how" = swap ] && taken "$name"; then
    to_trash "$d" "$name" "$2" "$3"; c=$?
    case $c in 0) ;; 25)
      k=; while taken "$name (before)$k"; do k=" $((${k:-1} + 1))"; done
      mv -nT -- "$d/$name" "$d/$name (before)$k" && ! taken "$name" || deny "$d"
      aside="$name (before)$k" ;;
    27 | 28) exit 32 ;; *) deny "$d" ;; esac
  fi
  if taken "$name"; then
    stem=$name; end=
    if ! [ -d "$d/.pi-remote-upload-$u/$1" ]; then case "$name" in ?*.*) stem=${name%.*}; end=.${name##*.} ;; esac; fi
    k=2; while taken "$stem $k$end"; do k=$((k + 1)); done
    name="$stem $k$end"
  fi
  mv -nT -- "$d/.pi-remote-upload-$u/$1" "$d/$name" || exit
  printf '%s\0' "$name"
  shift 3
done
rmdir -- "$d/.pi-remote-upload-${u:?}" 2>/dev/null
[ -z "$aside" ] || printf '%s\0' "$aside"
exit 0
"#;

/// Up to this many bytes go over the shared connection. Opening another one would take longer than sending them.
const SMALL: u64 = 256 * 1024;

const CLEAN_UP: &str = r#"
[ -d "$1/.pi-remote-upload-$2" ] || exit 0
rm -rf -- "${1:?}/.pi-remote-upload-${2:?}"
"#;

/// One running upload or stream of readings, so another thread can stop it.
#[derive(Default)]
pub struct Job {
    stopped: AtomicBool,
    children: Mutex<Vec<Child>>,
    /// The input of a stream. It stays open as long as somebody reads.
    pub(crate) input: Mutex<Option<ChildStdin>>,
}

impl Job {
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        self.children.lock().unwrap().iter_mut().for_each(|c| drop(c.kill()));
    }

    /// Sends a line to the script of a stream.
    pub fn say(&self, line: &str) {
        if let Some(input) = self.input.lock().unwrap().as_mut() {
            let _ = input.write_all(format!("{line}\n").as_bytes()).and_then(|()| input.flush());
        }
    }

    pub(crate) fn check(&self) -> Result<(), SshError> {
        if self.stopped.load(Ordering::SeqCst) {
            return Err(SshError::new(ErrorKind::Stopped, "You stopped it"));
        }
        Ok(())
    }

    pub(crate) fn add(&self, child: Child) -> usize {
        let mut children = self.children.lock().unwrap();
        children.push(child);
        children.len() - 1
    }

    pub(crate) fn with<T>(&self, child: usize, work: impl FnOnce(&mut Child) -> T) -> T {
        work(&mut self.children.lock().unwrap()[child])
    }

    /// Waits without holding the lock, so stop() still gets through.
    pub(crate) fn wait(&self, child: usize) -> Result<ExitStatus, SshError> {
        loop {
            if let Some(status) = self.children.lock().unwrap()[child].try_wait().map_err(|e| SshError::other(e.to_string()))? {
                return Ok(status);
            }
            std::thread::sleep(Duration::from_millis(15));
        }
    }
}

/// Counts what will be sent. Links are sent as links, except for the dropped items themselves.
fn total_size(path: &Path, top: bool, job: &Job) -> Result<u64, SshError> {
    job.check()?;
    let cannot = |e: std::io::Error| SshError::other(format!("Can't read {} on this {COMPUTER}: {e}", path.display()));
    let about = if top { std::fs::metadata(path) } else { std::fs::symlink_metadata(path) }.map_err(cannot)?;
    if !about.is_dir() {
        return Ok(about.len() + 1024); // tar puts a header before each file and rounds up
    }
    let mut total = 1024;
    for entry in std::fs::read_dir(path).map_err(cannot)? {
        total += total_size(&entry.map_err(cannot)?.path(), false, job)?;
    }
    Ok(total)
}

impl Ssh {
    /// Uploads and returns the names the items got. Never overwrites: a taken name gets a number,
    /// or with `replace` the old item goes to the trash.
    #[allow(clippy::too_many_arguments)]
    pub fn upload(
        &self, device: &Device, job: &Job, sources: &[PathBuf], folder: &str, create: bool, replace: bool,
        progress: impl Fn(u64, u64),
    ) -> Result<Vec<String>, SshError> {
        check_path(folder)?;
        let mut names = Vec::new();
        let mut total = 0;
        for source in sources {
            let name = source.file_name().and_then(|n| n.to_str());
            let name = name.ok_or_else(|| SshError::other(format!("Can't upload {}", source.display())))?;
            names.push(name.to_string());
            total += total_size(source, true, job)?;
        }
        if names.is_empty() {
            return Ok(names);
        }
        if names.iter().collect::<HashSet<_>>().len() < names.len() {
            return Err(SshError::other("Two of these items have the same name. Upload them one after the other."));
        }

        // Find out about a missing password, or one that sudo does not want, before sending anything.
        let device = &self.settle_access(device)?;
        let goal = Goal { folder, create, replace, swap: false, owners: false };
        self.place(device, job, &names, &goal, total, &progress, |to| pack(job, sources, &names, to))
    }

    /// Sends a tar stream with items of these names and puts them in place, all or none.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn place(
        &self, device: &Device, job: &Job, names: &[String], goal: &Goal, total: u64, progress: &impl Fn(u64, u64),
        fill: impl FnOnce(&mut dyn Write) -> Result<(), SshError>,
    ) -> Result<Vec<String>, SshError> {
        let Goal { folder, replace, .. } = *goal;
        let number = format!("{:016x}", fnv1a(&format!("{}{:?}{folder}", now_ms(), std::thread::current().id())));
        let done = self.send(device, job, goal, &number, total, progress, fill).and_then(|()| {
            job.check()?;
            let how = if goal.swap { "swap" } else if replace { "replace" } else { "keep" };
            let mut args = vec![folder.to_string(), number.clone(), how.to_string()];
            args.extend(names.iter().flat_map(|n| [n.clone(), trash_name(n), encode(&full_path(folder, n))]));
            let args: Vec<&str> = args.iter().map(String::as_str).collect();
            self.file_script(device, &format!("{DENY}{TO_TRASH}{FINISH}"), &args, b"")
        });
        match done {
            Ok(output) => Ok(String::from_utf8_lossy(&output).split_terminator('\0').map(String::from).collect()),
            Err(e) => {
                let _ = self.file_script(device, CLEAN_UP, &[folder, &number], b""); // what arrived so far
                // Killing the programs makes them fail too, so say what really happened.
                job.check()?;
                Err(e)
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn send(
        &self, device: &Device, job: &Job, goal: &Goal, number: &str, total: u64, progress: &impl Fn(u64, u64),
        fill: impl FnOnce(&mut dyn Write) -> Result<(), SshError>,
    ) -> Result<(), SshError> {
        let words = [if goal.create { "create" } else { "existing" }, if goal.owners { "owners" } else { "mine" }];
        let args = [goal.folder, number, &total.to_string(), words[0], words[1]];
        let line = Self::script_line(device, &format!("{DENY}{RECEIVE}"), &args);
        job.check()?;
        let (receive, start) = if total <= SMALL {
            self.start(device, &line, true)?
        } else {
            let mut command = self.own_connection(device, &[]);
            command.arg(line).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped());
            (command.spawn().map_err(cannot_start)?, Vec::new())
        };
        let receiver = job.add(receive);
        let (to, mut receive_says) = job.with(receiver, |c| (c.stdin.take().unwrap(), c.stderr.take().unwrap()));
        // stop() may have come before it was in the list.
        if job.check().is_err() {
            job.stop();
        }

        std::thread::scope(|scope| {
            let receive_says = scope.spawn(move || read_all(&mut receive_says));
            progress(0, total);
            let mut to = Counted { to, sent: 0, total, told: Instant::now(), progress };
            let _ = to.to.write_all(&[start, Self::input_start(device)].concat());
            let filled = fill(&mut to);
            drop(to);
            let received = job.wait(receiver)?;
            let receive_says = receive_says.join().unwrap_or_default();
            job.check()?;
            match received.code() {
                Some(0) => {}
                Some(255) | None => return Err(SshError::from_stderr(&receive_says)),
                code if device.run_as.is_some() && sudo_error(code, &receive_says).is_some() => {
                    return Err(sudo_error(code, &receive_says).unwrap());
                }
                Some(26) => return Err(SshError::other("There is not enough space on the device")),
                // Without the end of the stream the device can only say that it is broken.
                Some(1) if filled.is_err() => return filled,
                Some(code) => return Err(error_for(code, &receive_says).unwrap_or_else(|| SshError::other(receive_says))),
            }
            filled?;
            progress(total, total);
            Ok(())
        })
    }
}

/// Where items go, and how.
pub(crate) struct Goal<'a> {
    pub folder: &'a str,
    /// Make the folder if it isn't there yet.
    pub create: bool,
    /// Old items with the same name go to the trash. Otherwise the new ones get a number.
    pub replace: bool,
    /// The new one must get exactly this name. An old one that can't go to the trash gets another name, which comes back too.
    pub swap: bool,
    /// Keep the owners that the stream names.
    pub owners: bool,
}

struct Counted<'a, P: Fn(u64, u64)> {
    to: ChildStdin,
    sent: u64,
    total: u64,
    told: Instant,
    progress: &'a P,
}

impl<P: Fn(u64, u64)> Write for Counted<'_, P> {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        let n = self.to.write(bytes)?;
        self.sent += n as u64;
        if self.told.elapsed() > Duration::from_millis(80) {
            (self.progress)(self.sent.min(self.total), self.total);
            self.told = Instant::now();
        }
        Ok(n)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.to.flush()
    }
}

fn cannot_start(e: std::io::Error) -> SshError {
    SshError::other(format!("Can't start the upload: {e}"))
}

/// Packs files of this computer.
fn pack(job: &Job, sources: &[PathBuf], names: &[String], to: &mut dyn Write) -> Result<(), SshError> {
    let mut packing = Packing::start(job, sources, names).map_err(cannot_start)?;
    // stop() may have come before it was in the list.
    if job.check().is_err() {
        job.stop();
    }
    let mut buffer = vec![0u8; 128 * 1024];
    while let Ok(n) = packing.from.read(&mut buffer) {
        if n == 0 || to.write_all(&buffer[..n]).is_err() {
            break; // the exit codes say why
        }
    }
    packing.end(job) // also stops it if the device gave up
}

pub(crate) fn read_all(from: &mut impl Read) -> String {
    let mut bytes = Vec::new();
    let _ = from.read_to_end(&mut bytes);
    String::from_utf8_lossy(&bytes).trim().to_string()
}
