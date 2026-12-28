//! Talks to devices through the system's own `ssh`, so keys, agent and ~/.ssh/config work as usual.
//! The first command opens one shared connection. Later commands and terminals reuse it.
//!
//! The device may be far away, so what counts is how often something has to go there and back. A new session on the
//! open connection takes one trip and running a command in it a second one. So the app always keeps a few sessions
//! open that wait for their command. Then each click takes a single trip. tests/far_away.rs counts them.
//!
//! The ssh of Windows can't share a connection. There each session is a connection of its own, and those that wait make
//! up for most of it. See `Ssh::shares`.

use crate::devices::{Device, RunAs};
use crate::login::Logins;
use crate::system::{private_file, private_folder, program};
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{Read, Write};
use std::net::ToSocketAddrs;
use std::path::PathBuf;
use std::process::{Child, Command, Output, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

const PROBE: &str = include_str!("probe.sh");
const AFTER_PASSWORD: &str = "pi-remote-input-starts";
const PASSWORD_NOT_USED: i32 = 30;
/// What a session says first when no socket tells that the connection stands.
const READY: &str = "pi-remote-is-in";

/// What a session runs while it waits. It takes the length of a command line and then the line itself, and leaves the
/// rest of the input to that command. The mark at the end tells that the line is whole: when the connection breaks
/// half way, half a command must never run.
const WAIT: &str = r##"IFS= read -r n && l=$(head -c "$n") && case $l in *"#whole") eval "$l" ;; *) exit 255 ;; esac"##;
/// Sessions kept open ahead of time.
const SPARES: usize = 2;
/// How long to leave the shared connection alone after it was full.
const FULL_FOR: Duration = Duration::from_secs(20);
/// Commands that run at the same time. sshd allows 10 sessions, and terminals, readings and spare ones need some too.
const AT_ONCE: usize = 4;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorKind {
    HostKeyUnknown,
    HostKeyChanged,
    /// The device takes neither the key nor a password.
    Auth,
    /// The device did not take the key, or the password if there was one. It would take a password.
    NeedsLogin,
    NotFound,
    Unreachable,
    Dropped,
    // From files.rs
    Missing,
    Denied,
    Exists,
    Changed,
    NotText,
    TooLarge,
    NoTrash,
    NeedsPassword,
    WrongPassword,
    NoAdmin,
    Stopped,
    /// The device takes no more sessions on the shared connection.
    Full,
    Other,
}

#[derive(Debug, Clone, Serialize)]
pub struct SshError {
    pub kind: ErrorKind,
    pub message: String,
    /// The user who may do what this one may not.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub helper: Option<String>,
}

impl SshError {
    pub(crate) fn new(kind: ErrorKind, message: impl Into<String>) -> Self {
        SshError { kind, message: message.into(), helper: None }
    }

    pub(crate) fn missing(message: &str) -> Self {
        Self::new(ErrorKind::Missing, message)
    }

    pub fn other(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::Other, message)
    }

    pub(crate) fn from_stderr(stderr: &str) -> Self {
        let has = |s: &str| stderr.contains(s);
        let kind = if is_full(stderr.as_bytes()) {
            ErrorKind::Full
        } else if has("REMOTE HOST IDENTIFICATION HAS CHANGED") {
            ErrorKind::HostKeyChanged
        } else if has("Host key verification failed") {
            ErrorKind::HostKeyUnknown
        } else if takes_password(stderr) {
            ErrorKind::NeedsLogin
        } else if has("Permission denied") || has("Too many authentication failures") {
            ErrorKind::Auth
        } else if has("Could not resolve hostname") {
            ErrorKind::NotFound
        } else if has("timed out") || has("refused") || has("No route to host") || has("unreachable")
            || has("Host is down")
        {
            ErrorKind::Unreachable
        } else if has("Connection closed by") || has("Connection reset by") {
            ErrorKind::Dropped
        } else {
            ErrorKind::Other
        };
        let message = stderr.trim();
        let message = if message.is_empty() { "ssh stopped without saying why" } else { message };
        Self::new(kind, message)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    /// The raw text the device sent back. The screen side splits and reads it.
    pub text: String,
    /// When it was read, in milliseconds since 1970.
    pub taken_at: u64,
    pub elapsed_ms: u64,
    /// Something that went wrong on this computer, though the reading is fine.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trouble: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Settings {
    pub address: String,
    pub user: String,
    pub port: u16,
    /// Says if the keychain holds one. The password itself takes another question.
    pub password: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostKey {
    pub host: String,
    pub fingerprints: Vec<String>,
    /// The exact lines to save if the user trusts them. Never sent to the screen side.
    #[serde(skip)]
    pub(crate) lines: String,
    #[serde(skip)]
    pub(crate) file: PathBuf,
}

pub struct Ssh {
    /// Whether sessions share one connection. The ssh of Windows can't. Tests turn it off to try that way elsewhere.
    pub shares: bool,
    /// Another SSH config to use instead of ~/.ssh/config. Tests use this.
    config: Option<PathBuf>,
    sockets: PathBuf,
    /// Different for each start of the app.
    run: String,
    /// Passwords to sign in with, for devices that don't take the key.
    pub logins: Logins,
    /// By the id of the device: its name in the local network, if the plain one leads nowhere.
    local_names: Mutex<HashMap<String, String>>,
    lines: Mutex<HashMap<PathBuf, Arc<Line>>>,
    /// By the device and the user to act as: the password that was right, and whether sudo asked for it at all. To check one
    /// takes a small Pi seconds of its only core, so nothing checks twice.
    settled: Mutex<HashMap<(String, String), (String, bool)>>,
    running: Mutex<usize>,
    one_ended: Condvar,
}

/// The shared connection to one device.
#[derive(Default)]
struct Line {
    /// Held while the connection opens.
    opening: Mutex<Opening>,
    spares: Mutex<VecDeque<Child>>,
    /// When the device last refused a session. The backup connection takes over for a while then.
    full: Mutex<Option<Instant>>,
    /// Without a shared connection: true once the device let us in, until a session breaks.
    stands: AtomicBool,
}

#[derive(Default)]
struct Opening {
    /// How the last try ended, for those that waited for it.
    failed: Option<SshError>,
}

impl Line {
    fn is_full(&self) -> bool {
        self.full.lock().unwrap().is_some_and(|t| t.elapsed() < FULL_FOR)
    }

    /// Spare sessions end when the connection breaks, or at once if the device takes no more of them.
    fn drop_ended(&self, spares: &mut VecDeque<Child>) {
        spares.retain_mut(|c| {
            if matches!(c.try_wait(), Ok(None)) {
                return true;
            }
            let mut says = Vec::new();
            let _ = c.stderr.take().map(|mut e| e.read_to_end(&mut says));
            if is_full(&says) {
                *self.full.lock().unwrap() = Some(Instant::now());
            }
            self.stands.store(false, Ordering::Relaxed);
            false
        });
    }
}

impl Ssh {
    pub fn new(config: Option<PathBuf>, sockets: PathBuf) -> std::io::Result<Self> {
        private_folder(&sockets)?;
        let run = format!("{} {}", std::process::id(), now_ms());
        let logins = Logins::new(sockets.join(format!("ask-{:016x}", fnv1a(&run))))?;
        Ok(Ssh { shares: cfg!(unix), config, sockets, run, logins, local_names: Mutex::default(), lines: Mutex::default(), settled: Mutex::default(), running: Mutex::new(0), one_ended: Condvar::new() })
    }

    fn socket(&self, device: &Device) -> PathBuf {
        // New for each start of the app. A connection left over from a crash would skip the host key check.
        // macOS allows about 100 characters for a socket path, so the name stays short.
        self.sockets.join(format!("{:016x}", fnv1a(&format!("{} {}", self.run, device.id))))
    }

    /// A second connection, for when the first one takes no more sessions. Most of the time there is none.
    fn backup(&self, device: &Device) -> PathBuf {
        self.socket(device).with_extension("b")
    }

    fn base_args(&self, device: &Device) -> Vec<String> {
        let mut args = Vec::new();
        if let Some(config) = &self.config {
            args.extend(["-F".into(), config.display().to_string()]);
        }
        // Each wrong try counts on the device, and many block an address after a few. So with a password, ssh tries only
        // that, and only once.
        let sign_in: &[&str] = if self.logins.has(&device.id) {
            &[
                "BatchMode=no",
                "PubkeyAuthentication=no",
                "PasswordAuthentication=yes",
                "KbdInteractiveAuthentication=yes",
                "PreferredAuthentications=password,keyboard-interactive",
                "NumberOfPasswordPrompts=1",
            ]
        } else {
            &["BatchMode=yes"]
        };
        for option in sign_in {
            args.extend(["-o".into(), option.to_string()]);
        }
        for option in [
            "StrictHostKeyChecking=yes",
            "ConnectTimeout=15",
            "ServerAliveInterval=10",
            "ServerAliveCountMax=3",
            "Compression=yes", // most of what comes back is text, and packs to a fifth or less
            "RemoteCommand=none",
            "ClearAllForwardings=yes",
        ] {
            args.extend(["-o".into(), option.into()]);
        }
        if self.shares {
            args.extend(["-o".into(), format!("ControlPath={}", self.socket(device).display())]);
        } else {
            // Also when the SSH config asks for it.
            args.extend(["-o".into(), "ControlPath=none".into(), "-o".into(), "ControlMaster=no".into()]);
        }
        if let Some(name) = self.local_names.lock().unwrap().get(&device.id).or(device.address.as_ref()) {
            args.extend(["-o".into(), format!("HostName={name}")]);
        }
        if let Some(port) = device.port {
            args.extend(["-p".into(), port.to_string()]);
        }
        if let Some(user) = &device.user {
            args.extend(["-l".into(), user.clone()]);
        }
        args
    }

    /// Says if the device let us in and the connection is still there, as far as we know.
    fn stands(&self, device: &Device, line: &Line) -> bool {
        if self.shares { self.socket(device).exists() } else { line.stands.load(Ordering::Relaxed) }
    }

    /// A new session on the shared connection, opening that connection first if needed.
    pub(crate) fn session(&self, device: &Device, remote_command: &str) -> Command {
        let mut command = program("ssh");
        command
            .envs(self.logins.env(&device.id))
            .args(self.base_args(device))
            .arg("-T")
            .args(if self.shares { &["-o", "ControlMaster=auto", "-o", "ControlPersist=600"][..] } else { &[] })
            .args(["--", &device.target, remote_command]);
        command
    }

    fn line(&self, device: &Device) -> Arc<Line> {
        Arc::clone(self.lines.lock().unwrap().entry(self.socket(device)).or_default())
    }

    /// Opens sessions ahead of time, but only on a connection that stands.
    fn keep_spares(&self, device: &Device) {
        let line = self.line(device);
        if !self.stands(device, &line) || line.is_full() {
            return;
        }
        let mut spares = line.spares.lock().unwrap();
        line.drop_ended(&mut spares);
        while spares.len() < SPARES {
            let mut command = if self.shares {
                let mut command = program("ssh");
                // If the shared connection takes no more sessions, ssh would open another connection. The proxy stops that.
                command.args(["-T", "-o", "ControlMaster=no", "-o", "ProxyCommand=/usr/bin/false"]);
                command.args(self.base_args(device)).args(["--", &device.target, &waiting()]);
                command
            } else {
                self.session(device, &waiting_apart())
            };
            match command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn() {
                Ok(child) => spares.push_back(child),
                Err(_) => return,
            }
        }
    }

    /// Runs a command line in a session on the shared connection. Its input has to begin with the bytes given back.
    /// A `spare` one may turn out to be refused by a device that has too many. Any other goes
    /// over the backup connection.
    pub fn start(&self, device: &Device, command_line: &str, spare: bool) -> Result<(Child, Vec<u8>), SshError> {
        let line = self.line(device);
        let waiting = {
            let mut spares = line.spares.lock().unwrap();
            line.drop_ended(&mut spares);
            if spare { spares.pop_front() } else { None }
        };
        let child = match waiting {
            Some(mut child) if !self.shares => match until_ready(&mut child) {
                None => child,
                // It never got in, so nothing ran.
                Some(_) => {
                    let _ = child.wait();
                    line.stands.store(false, Ordering::Relaxed);
                    self.new_session(device, &line)?
                }
            },
            Some(child) => child,
            None if self.shares && (!spare || line.is_full()) => self.backup_session(device)?,
            None => self.new_session(device, &line)?,
        };
        self.keep_spares(device);
        let whole = format!("{command_line} #whole");
        Ok((child, format!("{}\n{whole}", whole.len()).into_bytes()))
    }

    fn backup_session(&self, device: &Device) -> Result<Child, SshError> {
        *self.line(device).full.lock().unwrap() = Some(Instant::now());
        let mut command = program("ssh");
        command.envs(self.logins.env(&device.id)).args(self.over_backup(device)).args(self.base_args(device));
        command.args(["-T", "--", &device.target, &waiting()]);
        let command = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        command.spawn().map_err(|e| SshError::other(format!("Can't run ssh: {e}")))
    }

    /// ssh takes the first value it sees, so these have to come before `base_args`.
    fn over_backup(&self, device: &Device) -> Vec<String> {
        if !self.shares {
            return Vec::new();
        }
        let path = format!("ControlPath={}", self.backup(device).display());
        vec!["-o".into(), path, "-o".into(), "ControlMaster=auto".into(), "-o".into(), "ControlPersist=60".into()]
    }

    /// If the connection does not stand yet, the first one to come here opens it. The others wait and share the result,
    /// so that five clicks don't open five connections, or wait for five that fail one after the other.
    fn new_session(&self, device: &Device, line: &Line) -> Result<Child, SshError> {
        let open = |command: &str| {
            let mut command = self.session(device, command);
            let command = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
            command.spawn().map_err(|e| SshError::other(format!("Can't run ssh: {e}")))
        };
        if self.stands(device, line) {
            return if self.shares { open(&waiting()) } else { let_in(&open) };
        }
        let mut opening = match line.opening.try_lock() {
            Ok(mine) => mine,
            Err(_) => {
                let opening = line.opening.lock().unwrap();
                match &opening.failed {
                    _ if self.stands(device, line) && self.shares => return open(&waiting()),
                    _ if self.stands(device, line) => {
                        drop(opening); // the others need not wait for this one
                        return let_in(&open);
                    }
                    Some(error) => return Err(error.clone()),
                    None => opening,
                }
            }
        };
        opening.failed = None;
        if !self.shares {
            let first = let_in(&open);
            line.stands.store(first.is_ok(), Ordering::Relaxed);
            opening.failed = first.as_ref().err().cloned();
            return first;
        }
        let mut child = open(&waiting())?;
        let started = Instant::now();
        while !self.stands(device, line) && started.elapsed() < Duration::from_secs(90) {
            if !matches!(child.try_wait(), Ok(None)) {
                let output = child.wait_with_output().map_err(|e| SshError::other(e.to_string()))?;
                let error = SshError::from_stderr(&String::from_utf8_lossy(&output.stderr));
                opening.failed = Some(error.clone());
                return Err(error);
            }
            std::thread::sleep(Duration::from_millis(8));
        }
        Ok(child)
    }

    /// Runs a command line to its end. If many come at once, some wait for their turn.
    fn run_line(&self, device: &Device, command_line: &str, input: &[u8]) -> Result<Output, SshError> {
        struct Turn<'a>(&'a Ssh);
        impl Drop for Turn<'_> {
            fn drop(&mut self) {
                *self.0.running.lock().unwrap() -= 1;
                self.0.one_ended.notify_one();
            }
        }
        *self.one_ended.wait_while(self.running.lock().unwrap(), |n| *n >= AT_ONCE).unwrap() += 1;
        let _turn = Turn(self);
        let run = |spare| {
            let (child, start) = self.start(device, command_line, spare)?;
            finish(child, &[&start, input].concat())
        };
        let mut output = run(true)?;
        if output.status.code() == Some(255) && is_full(&output.stderr) {
            output = run(false)?; // nothing of it ran yet
        }
        if output.status.code() == Some(255) {
            self.line(device).stands.store(false, Ordering::Relaxed);
        }
        if is_full(&output.stderr) {
            output.stderr = without_ssh_notes(&output.stderr);
        }
        Ok(output)
    }

    /// A connection of its own for long transfers, so they don't hold up clicks on the shared one.
    /// `options` win over the usual ones. The command to run on the device goes in as the last argument.
    pub(crate) fn own_connection(&self, device: &Device, options: &[&str]) -> Command {
        let mut command = program("ssh");
        // ssh takes the first value it sees, so these win over the ones in base_args.
        command.envs(self.logins.env(&device.id)).args(options).args(["-T", "-o", "ControlPath=none", "-o", "ControlMaster=no", "-o", "Compression=no"]);
        command.args(self.base_args(device)).args(["--", &device.target]);
        command
    }

    /// The command line for a script and its arguments, each safely quoted.
    pub(crate) fn script_line(device: &Device, script: &str, args: &[&str]) -> String {
        let script = format!("LC_ALL=C; export LC_ALL{script}");
        let mut line = match &device.run_as {
            None => format!("sh -c {} sh", quote(&script)),
            Some(RunAs { user, password: None }) => {
                format!("LC_ALL=C sudo -n -H -u {} sh -c {} sh", quote(user), quote(&script))
            }
            // sudo takes the password from the first line of the input. If it did not want one, that line would end up
            // in the script's input, so the script first checks that the line after the password comes next.
            Some(RunAs { user, password: Some(_) }) => format!(
                "LC_ALL=C sudo -k -S -p '' -H -u {} sh -c {} sh",
                quote(user),
                quote(&format!("IFS= read -r l; [ \"$l\" = {AFTER_PASSWORD} ] || exit {PASSWORD_NOT_USED}\n{script}"))
            ),
        };
        for arg in args {
            line += &format!(" {}", quote(arg));
        }
        line
    }

    /// What has to go into the input before the script's own.
    pub(crate) fn input_start(device: &Device) -> Vec<u8> {
        match &device.run_as {
            Some(RunAs { password: Some(password), .. }) => format!("{password}\n{AFTER_PASSWORD}\n").into_bytes(),
            _ => Vec::new(),
        }
    }

    /// Runs a script with arguments and input. A failing script is not an error here, a failing connection is.
    pub fn script(&self, device: &Device, script: &str, args: &[&str], input: &[u8]) -> Result<Output, SshError> {
        let line = Self::script_line(device, script, args);
        let output = self.run_line(device, &line, &[&Self::input_start(device), input].concat())?;
        let code = output.status.code();
        // ssh's own code for a failed connection. None of our scripts use it.
        if matches!(code, Some(255) | None) {
            return Err(SshError::from_stderr(&String::from_utf8_lossy(&output.stderr)));
        }
        if let Some(run_as) = &device.run_as {
            if code == Some(PASSWORD_NOT_USED) && run_as.password.is_some() {
                self.note_access(device, Some(false));
                let run_as = Some(RunAs { password: None, ..run_as.clone() });
                return self.script(&Device { run_as, ..device.clone() }, script, args, input);
            }
            if let Some(error) = sudo_error(code, &String::from_utf8_lossy(&output.stderr)) {
                self.note_access(device, None);
                return Err(error);
            }
            self.note_access(device, Some(true));
        }
        Ok(output)
    }

    /// Remembers whether sudo asked for the password of `device`, or forgets it.
    fn note_access(&self, device: &Device, asked: Option<bool>) {
        let Some(RunAs { user, password: Some(password) }) = &device.run_as else { return };
        let (mut settled, key) = (self.settled.lock().unwrap(), (device.id.clone(), user.clone()));
        match asked {
            Some(asked) => drop(settled.insert(key, (password.clone(), asked))),
            None => drop(settled.remove(&key)),
        }
    }

    /// Like `settle_access`, but without a new check if an earlier request already told. Then the request itself may still
    /// find that this changed, and has to call `forget_access`.
    pub(crate) fn known_access(&self, device: &Device) -> Result<Device, SshError> {
        if let Some(RunAs { user, password: Some(password) }) = &device.run_as {
            let known = self.settled.lock().unwrap().get(&(device.id.clone(), user.clone())).filter(|(p, _)| p == password).map(|(_, asked)| *asked);
            match known {
                Some(true) => return Ok(device.clone()),
                Some(false) => return Ok(Device { run_as: Some(RunAs { user: user.clone(), password: None }), ..device.clone() }),
                None => {}
            }
        }
        self.settle_access(device)
    }

    pub(crate) fn forget_access(&self, device: &Device) {
        self.note_access(device, None);
    }

    /// The device with the password left out if its sudo does not want one. For input that can only be sent once.
    pub(crate) fn settle_access(&self, device: &Device) -> Result<Device, SshError> {
        let Some(RunAs { user, password: Some(_) }) = &device.run_as else {
            self.check_access(device)?;
            return Ok(device.clone());
        };
        let without = Device { run_as: Some(RunAs { user: user.clone(), password: None }), ..device.clone() };
        match self.check_access(&without) {
            Ok(()) => {
                self.note_access(device, Some(false));
                Ok(without)
            }
            Err(e) if e.kind == ErrorKind::NeedsPassword => self.check_access(device).map(|()| device.clone()),
            Err(e) => Err(e),
        }
    }

    fn check_access(&self, device: &Device) -> Result<(), SshError> {
        if device.run_as.is_some() {
            self.script(device, "\ntrue", &[], b"")?;
        }
        Ok(())
    }

    /// Reads everything the desktop needs. If there is no device with this name, looks in the local network too.
    pub fn probe(&self, device: &Device) -> Result<Snapshot, SshError> {
        match self.read_all(device) {
            Err(e) if e.kind == ErrorKind::NotFound && self.find_local(device) => self.read_all(device),
            result => result,
        }
    }

    /// A Raspberry Pi called "pi-zero" tells its network that it is "pi-zero.local". Few routers know the short name.
    fn find_local(&self, device: &Device) -> bool {
        let Some(name) = self.resolve(device).ok().and_then(|get| get("hostname")) else { return false };
        if !name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')) {
            return false; // an address, or a name that already says where to look
        }
        let local = format!("{name}.local");
        if (local.as_str(), 22).to_socket_addrs().is_err() {
            return false;
        }
        self.logins.renamed(&device.id, &name, &local);
        self.local_names.lock().unwrap().insert(device.id.clone(), local);
        true
    }

    /// Forgets the password to sign in with and where the device was found.
    pub fn forget(&self, device: &str) {
        self.logins.forget(device);
        self.local_names.lock().unwrap().remove(device);
        self.settled.lock().unwrap().retain(|(id, _), _| id != device);
    }

    /// Takes one trip.
    fn read_all(&self, device: &Device) -> Result<Snapshot, SshError> {
        let started = Instant::now();
        let marker = format!("==pi:{:016x}==", fnv1a(&format!("{:?}{}", started, now_ms())));
        let script = PROBE.replace("@@MARKER@@", &marker);
        let output = self.run_line(device, "sh -s", script.as_bytes())?;
        let text = String::from_utf8_lossy(&output.stdout);
        let start = text.find(&format!("{marker} start"));
        let complete = text.contains(&format!("{marker} end"));
        match start {
            Some(start) if complete => Ok(Snapshot {
                text: text[start..].to_string(),
                taken_at: now_ms(),
                elapsed_ms: started.elapsed().as_millis() as u64,
                trouble: None,
            }),
            _ => Err(SshError::from_stderr(&String::from_utf8_lossy(&output.stderr))),
        }
    }

    /// What ssh makes of the device after reading its config.
    fn resolve(&self, device: &Device) -> Result<impl Fn(&str) -> Option<String>, SshError> {
        let mut resolve = program("ssh");
        resolve.arg("-G").args(self.base_args(device)).args(["--", &device.target]);
        let resolved = String::from_utf8_lossy(&run(resolve, b"")?.stdout).into_owned();
        Ok(move |key: &str| {
            let value = resolved.lines().find_map(|l| l.strip_prefix(key)?.strip_prefix(' '));
            value.filter(|v| *v != "none").map(String::from)
        })
    }

    /// Every value of a setting that ssh would try, in its order.
    pub(crate) fn resolve_all(&self, device: &Device, key: &str) -> Result<Vec<String>, SshError> {
        let mut resolve = program("ssh");
        resolve.arg("-G").args(self.base_args(device)).args(["--", &device.target]);
        let resolved = String::from_utf8_lossy(&run(resolve, b"")?.stdout).into_owned();
        Ok(resolved.lines().filter_map(|l| l.strip_prefix(key)?.strip_prefix(' ')).filter(|v| *v != "none").map(String::from).collect())
    }

    /// The name of this device in the list of known hosts, and that list. `None` if the name has nothing to do with the port.
    pub(crate) fn known_as(&self, device: &Device) -> Result<Option<(String, PathBuf)>, SshError> {
        let get = self.resolve(device)?;
        if get("hostkeyalias").is_some() {
            return Ok(None);
        }
        let host = get("hostname").unwrap_or_else(|| device.target.clone()).to_lowercase();
        let port = get("port").unwrap_or_else(|| "22".into());
        let files = get("userknownhostsfile").unwrap_or_default();
        let file = first_file(&files);
        Ok(Some((if port == "22" { host } else { format!("[{host}]:{port}") }, file)))
    }

    /// Where ssh would go for this device, and as whom.
    pub fn settings(&self, device: &Device) -> Result<Settings, SshError> {
        let get = self.resolve(device)?;
        Ok(Settings {
            address: get("hostname").unwrap_or_else(|| device.target.clone()),
            user: get("user").unwrap_or_default(),
            port: get("port").and_then(|p| p.parse().ok()).unwrap_or(22),
            password: false,
        })
    }

    /// From now on signs in with this password, until `logins.forget`. The device has not seen it yet.
    pub fn sign_in_with(&self, device: &Device, password: &str) -> Result<(), SshError> {
        if password.is_empty() || password.contains(['\n', '\r', '\0']) {
            return Err(SshError::other("A password can't be empty or contain a line break"));
        }
        let get = self.resolve(device)?;
        let host = get("hostkeyalias").or_else(|| get("hostname")).unwrap_or_else(|| device.target.clone());
        let user = get("user").ok_or_else(|| SshError::other("ssh does not say which user to sign in as"))?;
        self.logins.keep(&device.id, &user, &host, password);
        Ok(())
    }

    /// Asks the device for its host keys, for the user to check. Saves nothing.
    pub fn scan_host_key(&self, device: &Device) -> Result<HostKey, SshError> {
        let get = self.resolve(device)?;
        if get("proxyjump").is_some() || get("proxycommand").is_some() {
            return Err(SshError::other(
                "This device is reached through another host. Connect once with ssh in Terminal to trust its key.",
            ));
        }
        let host = get("hostname").unwrap_or_else(|| device.target.clone());
        let port = get("port").unwrap_or_else(|| "22".into());

        // ssh-keyscan opens one connection per key type and never logs in. Newer SSH servers block an
        // address that does this a lot, so ask for the usual type first and the older ones only if needed.
        // It also tries only the first address of a name, often an IPv6 one, where ssh tries them all. So if that one
        // leads nowhere, ask again over IPv4.
        let mut found = if self.shares { String::new() } else { self.key_from_ssh(device)? };
        'search: for family in [None, Some("-4")].into_iter().filter(|_| self.shares) {
            for kind in ["ed25519", "ecdsa", "rsa"] {
                let mut scan = program("ssh-keyscan");
                scan.args(family).args(["-T", "15", "-t", kind, "-p", &port, "--", &host]);
                let scan = run(scan, b"")?;
                found = String::from_utf8_lossy(&scan.stdout).into_owned();
                if !found.is_empty() {
                    break 'search;
                }
                let refused = SshError::from_stderr(&String::from_utf8_lossy(&scan.stderr)).kind;
                if matches!(refused, ErrorKind::Unreachable | ErrorKind::NotFound) {
                    break;
                }
            }
        }
        let mut lines = String::new();
        for line in found.lines().filter(|l| !l.starts_with('#')) {
            match (get("hostkeyalias"), line.split_once(' ')) {
                (Some(alias), Some((_, key))) => lines += &format!("{alias} {key}\n"),
                _ => lines += &format!("{line}\n"),
            }
        }
        if lines.is_empty() {
            return Err(SshError::new(ErrorKind::Unreachable, format!("{host} did not send a host key")));
        }

        let mut print = program("ssh-keygen");
        print.args(["-l", "-f", "-"]);
        let print = run(print, lines.as_bytes())?;
        let mut fingerprints: Vec<String> = String::from_utf8_lossy(&print.stdout)
            .lines()
            .filter_map(|l| {
                let mut words = l.split_whitespace();
                let hash = words.nth(1)?;
                Some(format!("{} {hash}", words.last()?.trim_matches(['(', ')'])))
            })
            .collect();
        fingerprints.sort();

        let files = get("userknownhostsfile").unwrap_or_default();
        Ok(HostKey { host, fingerprints, lines, file: first_file(&files) })
    }

    /// The host key as ssh itself gets it, up to where one would sign in. The `ssh-keyscan` of some versions of Windows
    /// can't talk to new devices.
    fn key_from_ssh(&self, device: &Device) -> Result<String, SshError> {
        let file = self.sockets.join(format!("key-{:016x}", fnv1a(&format!("{} {} {}", self.run, device.id, now_ms()))));
        let path = file.display().to_string().replace('\\', "/");
        let mut ask = program("ssh");
        // ssh takes the first value it sees, so these win over the ones in base_args.
        for option in [&format!("UserKnownHostsFile=\"{path}\""), &format!("GlobalKnownHostsFile=\"{path}-none\""), "StrictHostKeyChecking=accept-new", "HashKnownHosts=no", "CheckHostIP=no", "UpdateHostKeys=no", "PreferredAuthentications=none"] {
            ask.args(["-o", option]);
        }
        ask.args(self.base_args(device)).args(["-T", "--", &device.target, "true"]);
        let says = run(ask, b"")?;
        let found = fs::read_to_string(&file).unwrap_or_default();
        let _ = fs::remove_file(&file);
        let error = SshError::from_stderr(&String::from_utf8_lossy(&says.stderr));
        if found.is_empty() && matches!(error.kind, ErrorKind::NotFound) { Err(error) } else { Ok(found) }
    }

    /// The arguments for an interactive shell, on the shared connection or the backup. For another user, sudo itself asks for the
    /// password there if it wants one.
    pub fn shell_args(&self, device: &Device, user: Option<&str>, shared: bool) -> Vec<String> {
        let mut args = Vec::new();
        if !shared {
            args.extend(self.over_backup(device));
        }
        args.extend(self.base_args(device));
        args.extend(["-tt".into(), "-o".into(), "ControlMaster=no".into(), "--".into(), device.target.clone()]);
        args.extend(user.map(|u| format!("sudo -i -u {}", quote(u))));
        args
    }

    /// Closes the shared connection and the backup. It's fine if there is none.
    pub fn disconnect(&self, device: &Device) {
        if let Some(line) = self.lines.lock().unwrap().remove(&self.socket(device)) {
            for mut child in std::mem::take(&mut *line.spares.lock().unwrap()) {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
        for socket in [self.socket(device), self.backup(device)].iter().filter(|s| self.shares && s.exists()) {
            let _ = program("ssh")
                .args(["-o", &format!("ControlPath={}", socket.display())])
                .args(self.base_args(device))
                .args(["-O", "exit", "--", &device.target])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
    }
}

impl HostKey {
    /// Saves exactly the keys the user saw.
    pub fn trust(&self) -> std::io::Result<()> {
        if let Some(dir) = self.file.parent().filter(|d| !d.exists()) {
            private_folder(dir)?;
        }
        let ends_clean = fs::read(&self.file).map_or(true, |b| b.is_empty() || b.ends_with(b"\n"));
        let mut file = private_file().create(true).append(true).open(&self.file)?;
        let gap = if ends_clean { "" } else { "\n" };
        file.write_all(format!("{gap}{}", self.lines).as_bytes())
    }
}

/// Why sudo itself refused, if it did.
pub(crate) fn sudo_error(code: Option<i32>, stderr: &str) -> Option<SshError> {
    let has = |s: &str| stderr.contains(s);
    if code != Some(1) {
        return None;
    }
    let (kind, message) = if has("sudo: a password is required") {
        (ErrorKind::NeedsPassword, "The device asks for your password first")
    } else if has("incorrect password") || has("no password was provided") || has("Sorry, try again") {
        (ErrorKind::WrongPassword, "That password is not right")
    } else if has("not in the sudoers") || has("is not allowed to") || has("may not run sudo") {
        (ErrorKind::NoAdmin, "Your user on the device has no right to act as others")
    } else if has("sudo: unknown user") {
        (ErrorKind::Missing, "This user no longer exists on the device")
    } else if has("sudo: not found") || has("sudo: command not found") {
        (ErrorKind::NoAdmin, "The device has no sudo, so the app can't act as others there")
    } else {
        return None;
    };
    Some(SshError::new(kind, message))
}

/// If the device refused to let us in, but would take a password. ssh lists the ways that are left.
fn takes_password(stderr: &str) -> bool {
    // A host on the way refused, not the device. The app has no password for that one.
    if stderr.contains("UNKNOWN port") {
        return false;
    }
    let ways = stderr.lines().filter_map(|l| l.split_once("Permission denied (")).map(|(_, ways)| ways);
    ways.last().is_some_and(|w| w.contains("password") || w.contains("keyboard-interactive"))
        || stderr.contains("Too many authentication failures") // the Mac offered so many keys that it never got that far
}

/// Quotes text so the shell on the device takes it as one word, whatever it contains.
fn quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

/// A device takes 10 sessions on one connection, unless its owner changed that.
fn is_full(says: &[u8]) -> bool {
    String::from_utf8_lossy(says).contains("Session open refused by peer")
}

/// What ssh itself says when it opens another connection instead.
fn without_ssh_notes(says: &[u8]) -> Vec<u8> {
    let text = String::from_utf8_lossy(says);
    let ours = |l: &&str| !l.starts_with("mux_client_") && !l.starts_with("ControlSocket ");
    text.split_inclusive('\n').filter(ours).collect::<String>().into_bytes()
}

/// The command for a session that waits, for whatever shell the user has on the device.
fn waiting() -> String {
    format!("sh -c {}", quote(WAIT))
}

/// The same for a session with a connection of its own. It says when the device has let it in.
fn waiting_apart() -> String {
    format!("sh -c {}", quote(&format!("echo {READY} >&2; {WAIT}")))
}

/// Opens a session with a connection of its own, and waits until the device has let it in. sshd turns some away when many
/// come at once, so those knock again.
fn let_in(open: impl Fn(&str) -> Result<Child, SshError>) -> Result<Child, SshError> {
    let mut tries = 0;
    loop {
        let mut child = open(&waiting_apart())?;
        let Some(says) = until_ready(&mut child) else { return Ok(child) };
        let _ = child.wait();
        let error = SshError::from_stderr(&says);
        tries += 1;
        if error.kind != ErrorKind::Dropped || tries == 4 {
            return Err(error);
        }
        std::thread::sleep(Duration::from_millis(250 * tries));
    }
}

pub(crate) fn run(mut command: Command, input: &[u8]) -> Result<Output, SshError> {
    let child = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn();
    finish(child.map_err(|e| SshError::other(format!("Can't run ssh: {e}")))?, input)
}

fn finish(mut child: Child, input: &[u8]) -> Result<Output, SshError> {
    let failed = |e: std::io::Error| SshError::other(format!("Can't run ssh: {e}"));
    let stdin = child.stdin.take();
    std::thread::scope(|scope| {
        // Write on the side while reading, so a long text can't block both ends.
        // If ssh fails early the pipe is closed. The reason is in stderr, so ignore the write error.
        scope.spawn(move || stdin.map(|mut pipe| pipe.write_all(input)));
        child.wait_with_output().map_err(failed)
    })
}

pub(crate) fn expand_home(path: &str) -> PathBuf {
    match (path.strip_prefix("~/"), std::env::home_dir()) {
        (Some(rest), Some(home)) => home.join(rest),
        _ => PathBuf::from(path),
    }
}

/// The first of the files with known hosts. ssh lists them with a space between, and does not mark one in the name of
/// the user's own folder, which is common on Windows.
fn first_file(files: &str) -> PathBuf {
    let home = std::env::home_dir().map(|h| h.display().to_string()).filter(|h| !h.is_empty());
    let (start, rest) = match home.as_ref().and_then(|h| Some((h.as_str(), files.strip_prefix(h.as_str())?))) {
        Some((home, rest)) if rest.starts_with(['/', '\\']) => (home, rest),
        _ => ("", files),
    };
    match rest.split_whitespace().next() {
        Some(first) => expand_home(&format!("{start}{first}")),
        None => expand_home("~/.ssh/known_hosts"),
    }
}

/// Reads what ssh says until the device has let us in. Otherwise returns all of it.
fn until_ready(child: &mut Child) -> Option<String> {
    let (mut says, mut byte) = (Vec::new(), [0]);
    let from = child.stderr.as_mut()?;
    // One by one, because what comes after belongs to the command.
    while from.read(&mut byte).is_ok_and(|n| n == 1) {
        says.push(byte[0]);
        if byte[0] == b'\n' && says.trim_ascii_end().ends_with(READY.as_bytes()) {
            return None;
        }
    }
    Some(String::from_utf8_lossy(&says).into_owned())
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// A short, stable name for a device. Not for security.
pub fn fnv1a(text: &str) -> u64 {
    text.bytes().fold(0xcbf29ce484222325, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn finds_the_file_with_known_hosts() {
        let home = std::env::home_dir().unwrap();
        let named = home.join(".ssh/known_hosts");
        let own = format!("{}/.ssh/known_hosts", home.display());
        assert_eq!(first_file(&format!("{own} {own}2")), named);
        assert_eq!(first_file("~/.ssh/known_hosts ~/.ssh/known_hosts2"), named);
        assert_eq!(first_file(""), named);
        assert_eq!(first_file("/etc/hosts_a /etc/hosts_b"), Path::new("/etc/hosts_a"));
    }

    #[test]
    fn tells_if_a_password_would_help() {
        let kind = |text: &str| SshError::from_stderr(text).kind;
        assert_eq!(kind("pi@pi.local: Permission denied (publickey,password)."), ErrorKind::NeedsLogin);
        assert_eq!(kind("pi@pi.local: Permission denied (publickey,keyboard-interactive)."), ErrorKind::NeedsLogin);
        assert_eq!(kind("Received disconnect from 10.0.0.5 port 22:2: Too many authentication failures"), ErrorKind::NeedsLogin);
        assert_eq!(kind("pi@pi.local: Permission denied (publickey)."), ErrorKind::Auth);
        let on_the_way = "me@jump: Permission denied (publickey,password).\r\nConnection closed by UNKNOWN port 65535";
        assert_eq!(kind(on_the_way), ErrorKind::Auth);
    }
}
