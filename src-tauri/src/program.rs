//! The programs that apps from the Store bring along. A tool runs once for each question of its window. A service runs in
//! Stoker, and its window asks it through a second start of the same program. Both speak JSON, one line there and one back.
//! What they say to each other is only between them: this passes it on. Any app of the types "tool" and "service" can use it.
//!
//! They run as the one whose files the window shows, never as root by themselves.

use crate::devices::Device;
use crate::download::{numbered, on_this_computer, rename_new, Landing};
use crate::files::{check_name, check_path};
use crate::ssh::{sudo_error, ErrorKind, Ssh, SshError};
use crate::stoker::Lines;
use crate::store::is_id;
use crate::system::can_keep;
use crate::upload::{read_all, Job};
use serde::Deserialize;
use serde_json::Value;
use std::fs::File;
use std::io::{ErrorKind as Io, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// $1 app, $2 its type, $3 the file it is about, if there is one. The question comes in the input. With "follow" as $4 it says
/// when the program ended, which a broken connection can't.
const RUN: &str = r#"
p=/usr/local/lib/pi-remote/apps/${1:?}/program
[ -x "$p" ] || exit 12
[ "$2" != service ] || export DATA="/var/lib/pi-remote/$1"
if [ "$4" = follow ]; then
  if [ "$2" = service ]; then "$p" window; elif [ -n "$3" ]; then "$p" "$3"; else "$p"; fi
  echo '{"end":true}'; exit 0
fi
[ "$2" != service ] || exec "$p" window
[ -n "$3" ] || exec "$p"
exec "$p" "$3"
"#;

/// An answer goes through the window, so it has to stay small. What is larger can be saved as a file.
const MOST_ANSWER: usize = 2 * 1024 * 1024;
const MOST_QUESTION: usize = 64 * 1024;

/// What to run, and what about.
#[derive(Debug, Clone, Deserialize)]
pub struct Asked {
    pub app: String,
    pub kind: String,
    pub file: Option<String>,
    /// One line of JSON.
    pub question: String,
}

impl Asked {
    fn args(&self) -> Result<[&str; 3], SshError> {
        if !is_id(&self.app) || !matches!(self.kind.as_str(), "tool" | "service") {
            return Err(SshError::other("This app has no program"));
        }
        if self.question.len() > MOST_QUESTION || self.question.contains('\n') {
            return Err(SshError::other("The app asked for something in a wrong way"));
        }
        self.file.as_deref().map_or(Ok(()), check_path)?;
        Ok([&self.app, &self.kind, self.file.as_deref().unwrap_or_default()])
    }

    fn input(&self) -> Vec<u8> {
        format!("{}\n", self.question).into_bytes()
    }
}

fn gone() -> SshError {
    SshError::missing("The app is not on this device any more")
}

/// What went wrong, in the words of the program if it found any.
fn why(says: &str) -> SshError {
    let last = says.lines().last().unwrap_or_default();
    let told = serde_json::from_str::<Value>(last).ok();
    let part = |name: &str| told.as_ref().and_then(|t| t["error"][name].as_str());
    let kind = match part("kind") {
        Some("missing") => ErrorKind::Missing,
        Some("denied") => ErrorKind::Denied,
        Some("changed") => ErrorKind::Changed,
        _ => ErrorKind::Other,
    };
    match part("message").unwrap_or(says).trim() {
        "" => SshError::other("The program of the app ended without an answer"),
        words => SshError::new(kind, words),
    }
}

/// A name that every computer takes.
fn plain(name: &str) -> String {
    let name: String = name.chars().map(|c| if c < ' ' || "/\\<>:\"|?*".contains(c) { '-' } else { c }).collect();
    let name = name.trim_matches(|c: char| c == '.' || c == ' ');
    if name.is_empty() || !can_keep(name) { format!("file {name}").trim().into() } else { name.into() }
}

impl Ssh {
    /// Gives the line that the program answers with, which says `ok` or `error`.
    pub fn app_ask(&self, device: &Device, asked: &Asked) -> Result<String, SshError> {
        let output = self.script(device, RUN, &asked.args()?, &asked.input())?;
        match output.status.code() {
            Some(12) => Err(gone()),
            Some(0) if output.stdout.len() > MOST_ANSWER => Err(SshError::other("That is too much to show at once")),
            Some(0) if !output.stdout.is_empty() => Ok(String::from_utf8_lossy(&output.stdout).trim_end().to_string()),
            _ => Err(why(&String::from_utf8_lossy(&output.stderr))),
        }
    }

    /// Hands on each line that the program writes, until `job` is stopped, the program ends or the connection breaks.
    pub fn app_follow(&self, device: &Device, job: &Job, asked: &Asked, on_lines: impl Fn(String)) -> Result<(), SshError> {
        let mut lines = Lines::default();
        let [app, kind, file] = asked.args()?;
        self.stream_with(device, job, RUN, &[app, kind, file, "follow"], &asked.input(), |bytes| {
            if let Some(text) = lines.take(bytes) {
                on_lines(text);
            }
        })
    }

    /// Puts what the program writes into a new file in the folder `to` of this computer. It shows there only once it is whole.
    pub fn app_save(&self, device: &Device, job: &Job, number: u32, asked: &Asked, to: &Path, name: &str, progress: impl Fn(u64)) -> Result<PathBuf, SshError> {
        let name = &plain(name);
        check_name(name)?;
        let args = asked.args()?;
        let landing = Landing::new(to, number).map_err(on_this_computer)?;
        let device = &self.settle_access(device)?;
        let half = landing.0.join("file");
        let mut file = File::create(&half).map_err(on_this_computer)?;
        let said = self.app_receive(device, job, &args, &asked.input(), &mut file, &progress);
        said?;
        drop(file);
        for n in 1..10_000 {
            let place = to.join(numbered(name, false, n));
            match rename_new(&half, &place) {
                Ok(()) => return Ok(place),
                Err(e) if e.kind() == Io::AlreadyExists => {}
                Err(e) => return Err(on_this_computer(e)),
            }
        }
        Err(SshError::other("The folder holds too many files with this name"))
    }

    fn app_receive(&self, device: &Device, job: &Job, args: &[&str], input: &[u8], file: &mut File, progress: &impl Fn(u64)) -> Result<(), SshError> {
        job.check()?;
        let (child, start) = self.transfer(device, job, &Self::script_line(device, RUN, args))?;
        let child = job.add(child);
        let (mut from, mut says) = job.with(child, |c| {
            let _ = c.stdin.take().unwrap().write_all(&[&start[..], &Self::input_start(device)[..], input].concat());
            (c.stdout.take().unwrap(), c.stderr.take().unwrap())
        });
        // stop() may have come before it was in the list.
        if job.check().is_err() {
            job.stop();
        }
        // Not one of those threads that have to end first: a program that was stopped may hold on to this for a while.
        let says = std::thread::spawn(move || read_all(&mut says));
        let mut buffer = vec![0u8; 64 * 1024];
        let (mut got, mut told, mut trouble) = (0u64, Instant::now(), None);
        while let Ok(n) = from.read(&mut buffer) {
            if n == 0 {
                break;
            }
            if let Err(e) = file.write_all(&buffer[..n]) {
                trouble = Some(on_this_computer(e));
                job.stop();
                break;
            }
            got += n as u64;
            if told.elapsed() > Duration::from_millis(120) {
                progress(got);
                told = Instant::now();
            }
        }
        drop(from);
        let ended = job.wait(child)?;
        if let Some(trouble) = trouble {
            return Err(trouble);
        }
        job.check()?;
        let says = says.join().unwrap_or_default();
        match ended.code() {
            Some(0) => {
                progress(got);
                Ok(())
            }
            Some(12) => Err(gone()),
            Some(255) | None => Err(SshError::from_stderr(&says)),
            code => Err(sudo_error(code, &says).filter(|_| device.run_as.is_some()).unwrap_or_else(|| why(&says))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(app: &str, kind: &str, file: Option<&str>, question: &str) -> Asked {
        Asked { app: app.into(), kind: kind.into(), file: file.map(String::from), question: question.into() }
    }

    #[test]
    fn runs_nothing_but_the_program_of_an_app() {
        assert_eq!(asked("a-b", "tool", Some("/x y"), "{}").args().unwrap(), ["a-b", "tool", "/x y"]);
        for bad in [asked("../x", "tool", None, "{}"), asked("a", "window", None, "{}"), asked("a", "tool", Some("x"), "{}"), asked("a", "tool", Some("/x\0"), "{}"), asked("a", "tool", None, "{}\n{}")] {
            assert!(bad.args().is_err(), "{bad:?}");
        }
    }

    #[test]
    fn says_what_the_program_says() {
        let e = why("{\"error\":{\"kind\":\"missing\",\"message\":\"The file is gone\"}}\n");
        assert_eq!((e.kind, e.message.as_str()), (ErrorKind::Missing, "The file is gone"));
        assert_eq!(why("Killed\n").message, "Killed");
        assert!(why("").message.contains("without an answer"));
    }

    #[test]
    fn names_files_so_that_every_computer_takes_them() {
        assert_eq!(plain("orders.csv"), "orders.csv");
        assert_eq!(plain("a/b: c?.csv"), "a-b- c-.csv");
        assert_eq!(plain("../.."), "-");
        assert_eq!(plain(""), "file");
    }
}
