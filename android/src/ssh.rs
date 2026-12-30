//! Talks to devices over SSH, with the client inside the app. It offers what src-tauri/src/ssh.rs of the desktop app
//! offers, so all that builds on it is the same code in both apps. The scripts and errors must stay the same too: the tests
//! of the desktop app run against this one.
//!
//! The first command opens one shared connection. Later commands and terminals reuse it, see own.rs and seats.rs. What counts is how often
//! something has to go there and back. Opening a session takes one trip, so the app keeps a few of them open. A session that
//! waits costs the device next to nothing: no program runs in it yet.

use crate::command::Command;
use crate::devices::{Device, RunAs};
use crate::find::addresses;
use crate::link::{look, Connection, Way};
use crate::login::Logins;
use crate::own::Own;
use crate::process::{runtime, Child};
use crate::seats::Seats;
use crate::system::private_folder;
use crate::terminal::Start;
use crate::upload::Job;
use russh::keys::HashAlg;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::Output;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub use crate::seats::{How, Use};

const PROBE: &str = include_str!("../../src-tauri/src/probe.sh");
const AFTER_PASSWORD: &str = "pi-remote-input-starts";
const PASSWORD_NOT_USED: i32 = 30;
const PATIENCE: Duration = Duration::from_secs(15);
/// How long a device that let us in may take for its first answer, before the app looks into it.
const FIRST_ANSWER: Duration = Duration::from_secs(5);
/// The page knows this one by its text.
const LOST: &str = "Your network loses the answers of this device";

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

    /// All seats are taken. See seats.rs.
    fn full() -> Self {
        Self::new(ErrorKind::Full, "Too much is open on this device at the same time. Close a page or a terminal and try again")
    }

    pub(crate) fn from_stderr(stderr: &str) -> Self {
        let has = |s: &str| stderr.contains(s);
        let kind = if has("Session open refused by peer") {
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
        } else if has("timed out") || has("refused") || has("No route to host") || has("unreachable") || has("Host is down") {
            ErrorKind::Unreachable
        } else if has("Connection closed by") || has("Connection reset by") {
            ErrorKind::Dropped
        } else {
            ErrorKind::Other
        };
        let message = stderr.trim();
        Self::new(kind, if message.is_empty() { "The connection ended without saying why" } else { message })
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
    /// Something that went wrong on this phone, though the reading is fine.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trouble: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Settings {
    pub address: String,
    pub user: String,
    pub port: u16,
    /// Says if the phone keeps one. The password itself takes another question.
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

impl HostKey {
    /// Saves exactly the keys the user saw.
    pub fn trust(&self) -> std::io::Result<()> {
        if let Some(dir) = self.file.parent().filter(|d| !d.exists()) {
            private_folder(dir)?;
        }
        let ends_clean = fs::read(&self.file).map_or(true, |b| b.is_empty() || b.ends_with(b"\n"));
        let mut file = crate::system::private_file().create(true).append(true).open(&self.file)?;
        let gap = if ends_clean { "" } else { "\n" };
        file.write_all(format!("{gap}{}", self.lines).as_bytes())
    }
}

/// Where a device is, before any password.
pub(crate) struct Place {
    pub host: String,
    pub port: u16,
    pub user: String,
    pub keys: Vec<PathBuf>,
    pub known: PathBuf,
}

impl Place {
    /// Its name in the list of trusted devices.
    pub fn known_as(&self) -> String {
        let host = self.host.to_lowercase();
        if self.port == 22 { host } else { format!("[{host}]:{}", self.port) }
    }
}

pub struct Ssh {
    /// Whether sessions share a connection. Only tests set it.
    pub how: How,
    /// An SSH config to read hosts from. Only tests have one.
    config: Option<PathBuf>,
    /// Holds the key of this phone and the list of trusted devices.
    pub(crate) folder: PathBuf,
    /// Passwords to sign in with, for devices that don't take the key.
    pub logins: Logins,
    /// By the id of the device: its name in the local network, if the plain one leads nowhere.
    local_names: Mutex<HashMap<String, String>>,
    lines: Mutex<HashMap<String, Arc<Own>>>,
    /// Devices whose answers get lost, unless the command runs in a terminal. See `loses_answers`.
    lost: Mutex<HashSet<String>>,
    /// By the device and the user to act as: the password that was right, and whether sudo asked for it at all. To check one
    /// takes a small Pi seconds of its only core, so nothing checks twice.
    settled: Mutex<HashMap<(String, String), (String, bool)>>,
}

impl Ssh {
    pub fn new(config: Option<PathBuf>, folder: PathBuf) -> std::io::Result<Self> {
        private_folder(&folder)?;
        Ok(Ssh { how: How::Own, config, folder, logins: Logins::default(), local_names: Mutex::default(), lines: Mutex::default(), lost: Mutex::default(), settled: Mutex::default() })
    }

    pub(crate) fn place_of(&self, device: &Device) -> Place {
        let config = self.config.as_ref().and_then(|f| fs::read_to_string(f).ok()).unwrap_or_default();
        let get = |key: &str| of_config(&config, &device.target, key).into_iter();
        let name = self.local_names.lock().unwrap().get(&device.id).cloned();
        let host = name.or(device.address.clone()).or_else(|| get("hostname").next()).unwrap_or_else(|| device.target.clone());
        Place {
            host,
            port: device.port.or_else(|| get("port").next()?.parse().ok()).unwrap_or(22),
            user: device.user.clone().or_else(|| get("user").next()).unwrap_or_else(|| "pi".into()),
            keys: if self.config.is_some() { get("identityfile").filter(|f| f != "none").map(PathBuf::from).collect() } else { vec![self.own_key()] },
            known: get("userknownhostsfile").next().map_or_else(|| self.folder.join("known_hosts"), PathBuf::from),
        }
    }

    pub(crate) fn way(&self, device: &Device) -> Way {
        let place = self.place_of(device);
        Way {
            known_as: place.known_as(),
            password: self.logins.password(&device.id),
            patience: PATIENCE,
            alive: Duration::from_secs(10),
            compress: true,
            host: place.host,
            port: place.port,
            user: place.user,
            keys: place.keys,
            known: place.known,
        }
    }

    fn line(&self, device: &Device) -> Arc<Own> {
        Arc::clone(self.lines.lock().unwrap().entry(device.id.clone()).or_insert_with(|| Arc::new(Own::new(Arc::<Seats>::default()))))
    }

    /// Runs a command line in a session on a shared connection. The bytes that come with it belong before the input. Here
    /// there are none, since the session takes the line itself.
    pub fn start(&self, device: &Device, command_line: &str, what: Use) -> Result<(Child, Vec<u8>), SshError> {
        self.start_while(device, command_line, what, || true)
    }

    /// The same for large files, on a connection that all of them share, so that they don't hold up clicks. May wait for
    /// others to end.
    pub(crate) fn transfer(&self, device: &Device, job: &Job, command_line: &str) -> Result<(Child, Vec<u8>), SshError> {
        let started = self.start_while(device, command_line, Use::Files, || job.check().is_ok());
        started.map_err(|e| job.check().err().unwrap_or(e))
    }

    fn start_while(&self, device: &Device, command_line: &str, what: Use, go_on: impl Fn() -> bool) -> Result<(Child, Vec<u8>), SshError> {
        let (line, way) = (self.line(device), self.way(device));
        let seat = line.seats.take(what, go_on).ok_or_else(SshError::full)?;
        let child = match self.how {
            How::Apart => Child::run(async move { Connection::with_session(&way).await }, command_line.to_string(), false, line.left.subscribe()).with(seat),
            _ => line.run(way, seat, command_line),
        };
        Ok((child, Vec::new()))
    }

    /// The device took no more sessions where it should have. Next time the second connection gets them.
    pub(crate) fn refused(&self, device: &Device) {
        self.line(device).seats.refused();
    }

    /// An interactive shell. For another user, sudo itself asks for the password there if it wants one.
    pub fn shell(&self, device: &Device, user: Option<&str>) -> Result<Start, SshError> {
        let (line, way) = (self.line(device), self.way(device));
        let seat = line.seats.take(Use::Stay, || false).ok_or_else(SshError::full)?;
        let command = user.map(|u| format!("sudo -i -u {}", quote(u)));
        Ok(match self.how {
            How::Apart => Start::new(async move { Connection::with_session(&way).await }, command, Some(seat)),
            _ => Start::new(line.open(way, seat.place), command, Some(seat)),
        })
    }

    /// Runs a command line to its end. If many come at once, some wait for their turn.
    fn run_line(&self, device: &Device, command_line: &str, input: &[u8]) -> Result<Output, SshError> {
        let (mut child, _) = self.start(device, command_line, Use::Click)?;
        let stdin = child.stdin.take();
        std::thread::scope(|scope| {
            // Write on the side while reading, so a long text can't block both ends.
            scope.spawn(move || stdin.map(|mut to| to.write_all(input)));
            child.wait_with_output().map_err(|e| SshError::other(e.to_string()))
        })
    }

    /// A connection of its own, for checks that prove nothing on one that stands: whether this phone still gets in, or
    /// whether the device is back. Never for data. `options` are those of ssh, as far as the app uses them.
    pub(crate) fn own_connection(&self, device: &Device, options: &[&str]) -> Command {
        let mut way = self.way(device);
        for (key, value) in options.iter().filter(|o| **o != "-o").filter_map(|o| o.split_once('=')) {
            let seconds = value.parse().map(Duration::from_secs);
            match (key, seconds) {
                ("ConnectTimeout", Ok(limit)) => way.patience = limit,
                ("ServerAliveInterval", Ok(pause)) => way.alive = pause,
                ("HostKeyAlias", _) => way.known_as = value.to_string(),
                ("PasswordAuthentication", _) if value == "no" => way.password = None,
                _ => {}
            }
        }
        Command::new(Ok(way))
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
        let input_all = [&Self::input_start(device), input].concat();
        let output = if self.lost.lock().unwrap().contains(&device.id) { self.run_in_terminal(device, &line, &input_all)? } else { self.run_line(device, &line, &input_all)? };
        let code = output.status.code();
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

    /// Reads everything the app needs. If there is no device with this name, looks in the local network too.
    pub fn probe(&self, device: &Device) -> Result<Snapshot, SshError> {
        self.lost.lock().unwrap().remove(&device.id);
        match self.read_first(device) {
            Err(e) if e.kind == ErrorKind::NotFound && self.find_local(device) => self.read_first(device),
            result => result,
        }
    }

    /// Reads everything. If the device lets us in and then stays silent, finds out if its answers get lost on the way.
    fn read_first(&self, device: &Device) -> Result<Snapshot, SshError> {
        std::thread::scope(|scope| {
            let (done, is_done) = std::sync::mpsc::channel();
            scope.spawn(move || done.send(self.read_all(device)));
            let mut inside: Option<Instant> = None;
            loop {
                match is_done.recv_timeout(Duration::from_millis(500)) {
                    Ok(read) => return read,
                    Err(_) if inside.is_some_and(|since| since.elapsed() > FIRST_ANSWER) => break,
                    // Not before that: with a wrong password, each more try could make the device block us.
                    Err(_) => inside = inside.or_else(|| self.is_inside(device).then(Instant::now)),
                }
            }
            if self.loses_answers(device) {
                // Perhaps it was only slow, and the answer has come by now.
                if let Ok(read) = is_done.try_recv() {
                    return read;
                }
                self.lost.lock().unwrap().insert(device.id.clone());
                self.disconnect(device);
                return Err(SshError::new(ErrorKind::Unreachable, LOST));
            }
            is_done.recv().unwrap_or_else(|_| Err(SshError::other("The reading stopped")))
        })
    }

    fn is_inside(&self, device: &Device) -> bool {
        self.line(device).stands()
    }

    /// sshd marks its packets as urgent for a terminal, and as something for the background for plain commands. Some Wi-Fi
    /// loses the second kind, as seen with a Raspberry Pi Zero W: signing in works, and then nothing comes back. So this
    /// runs the same small command both ways, each on a connection of its own.
    fn loses_answers(&self, device: &Device) -> bool {
        let command = || {
            let mut command = self.own_connection(device, &["-o", "ConnectTimeout=8", "-o", "ServerAliveInterval=4"]);
            command.arg("echo answer");
            command
        };
        let Ok(mut plain) = command().spawn() else { return false };
        let in_terminal = command().in_terminal().output().is_ok_and(|o| o.status.success());
        let since = Instant::now();
        while in_terminal && since.elapsed() < FIRST_ANSWER {
            if let Ok(Some(_)) = plain.try_wait() {
                return false; // it came, or failed in another way
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = plain.kill();
        in_terminal
    }

    /// Tells the device to send plain packets, which every network takes. It takes the change back by itself if a plain
    /// command still gets no answer.
    pub fn stop_marks(&self, device: &Device) -> Result<(), SshError> {
        self.lost.lock().unwrap().insert(device.id.clone());
        self.tool(device, "ssh-marks", &["marks".into(), "off".into()], "")?;
        self.lost.lock().unwrap().remove(&device.id);
        Ok(())
    }

    /// The slow but sure way for a script. A terminal knows no second way out for errors, so they come with the rest. Nor does
    /// it know an end of input, so `head` takes just what we send and makes one.
    fn run_in_terminal(&self, device: &Device, command_line: &str, input: &[u8]) -> Result<Output, SshError> {
        let failed = |e: std::io::Error| SshError::other(e.to_string());
        let mut child = self.own_connection(device, &[]).arg(format!("head -c {} | {command_line}", input.len())).in_terminal().spawn().map_err(failed)?;
        let mut stdin = child.stdin.take();
        if let Some(to) = &mut stdin {
            let _ = to.write_all(input);
        }
        let mut output = child.wait_with_output().map_err(failed)?;
        if !output.status.success() {
            output.stderr.splice(0..0, output.stdout.iter().copied());
        }
        Ok(output)
    }

    /// A Raspberry Pi called "pi-zero" tells its network that it is "pi-zero.local". Few routers know the short name.
    fn find_local(&self, device: &Device) -> bool {
        let name = self.place_of(device).host;
        if !name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')) {
            return false; // an address, or a name that already says where to look
        }
        let local = format!("{name}.local");
        if runtime().block_on(addresses(&local, 22)).is_err() {
            return false;
        }
        self.local_names.lock().unwrap().insert(device.id.clone(), local);
        true
    }

    /// Forgets the password to sign in with and where the device was found.
    pub fn forget(&self, device: &str) {
        self.logins.forget(device);
        self.local_names.lock().unwrap().remove(device);
        self.settled.lock().unwrap().retain(|(id, _), _| id != device);
    }

    /// Takes one trip, because the script is in the command line. As input it would take two: sshd says only after the start of a
    /// command that it takes any.
    fn read_all(&self, device: &Device) -> Result<Snapshot, SshError> {
        let started = Instant::now();
        let marker = format!("==pi:{:016x}==", fnv1a(&format!("{:?}{}", started, now_ms())));
        let script = PROBE.replace("@@MARKER@@", &marker);
        let output = self.run_line(device, &format!("sh -c {}", quote(&script)), b"")?;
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

    /// The name of this device in the list of trusted ones, and that list.
    pub(crate) fn known_as(&self, device: &Device) -> Result<Option<(String, PathBuf)>, SshError> {
        let place = self.place_of(device);
        Ok(Some((place.known_as(), place.known)))
    }

    /// Where the app would go for this device, and as whom.
    pub fn settings(&self, device: &Device) -> Result<Settings, SshError> {
        let Place { host: address, user, port, .. } = self.place_of(device);
        Ok(Settings { address, user, port, password: false })
    }

    /// From now on signs in with this password, until `logins.forget`. The device has not seen it yet.
    pub fn sign_in_with(&self, device: &Device, password: &str) -> Result<(), SshError> {
        if password.is_empty() || password.contains(['\n', '\r', '\0']) {
            return Err(SshError::other("A password can't be empty or contain a line break"));
        }
        self.logins.keep(&device.id, password);
        Ok(())
    }

    /// Asks the device for its host key, for the user to check. Saves nothing.
    pub fn scan_host_key(&self, device: &Device) -> Result<HostKey, SshError> {
        let way = self.way(device);
        let key = runtime().block_on(look(&way)).map_err(|e| SshError::from_stderr(&e))?;
        let line = key.to_openssh().map_err(|e| SshError::other(e.to_string()))?;
        let kind = match key.algorithm().as_str().trim_start_matches("ssh-") {
            "ed25519" => "ED25519",
            "rsa" => "RSA",
            _ => "ECDSA",
        };
        Ok(HostKey { host: way.host, fingerprints: vec![format!("{kind} {}", key.fingerprint(HashAlg::Sha256))], lines: format!("{} {line}\n", way.known_as), file: way.known })
    }

    /// Closes the connections. It's fine if there are none.
    pub fn disconnect(&self, device: &Device) {
        let line = self.lines.lock().unwrap().remove(&device.id);
        line.inspect(|line| line.close());
    }
}

/// The values of a setting for this host, as far as the tests need them. The first one counts.
fn of_config(config: &str, target: &str, key: &str) -> Vec<String> {
    let (mut ours, mut found) = (true, Vec::new());
    for (name, value) in config.lines().filter_map(|l| l.trim().split_once(' ')) {
        if name.eq_ignore_ascii_case("host") {
            ours = value.split_whitespace().any(|h| h == "*" || h == target);
        } else if ours && name.eq_ignore_ascii_case(key) {
            found.push(value.trim().to_string());
        }
    }
    found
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

/// If the device refused to let us in, but would take a password. The text lists the ways that are left.
fn takes_password(stderr: &str) -> bool {
    let ways = stderr.lines().filter_map(|l| l.split_once("Permission denied (")).map(|(_, ways)| ways);
    ways.last().is_some_and(|w| w.contains("password") || w.contains("keyboard-interactive"))
}

/// Quotes text so the shell on the device takes it as one word, whatever it contains.
pub(crate) fn quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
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
