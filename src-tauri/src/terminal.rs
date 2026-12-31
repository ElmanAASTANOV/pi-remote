//! Shells on the device. With the system's `ssh`, each has a pseudo terminal of its own on this computer. Those over the
//! client inside the app are in shells.rs.

use crate::process::Opened;
use crate::seats::Seat;
use crate::shells;
use crate::ssh::{ErrorKind, SshError};
use crate::system;
use portable_pty::{native_pty_system, Child, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::ffi::OsString;
use std::fs;
use std::future::Future;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

/// How often to knock when sshd turns a shell away, as `let_in` in ssh.rs does for commands.
const TRIES: u64 = 4;
/// sshd turns a connection away at once. Whatever ends later than this was something else, also on a slow line.
const TURNED_AWAY_WITHIN: Duration = Duration::from_secs(20);

pub use crate::shells::Event;

/// Marks the number of a shell in shells.rs.
const OWN: u32 = 1 << 31;

/// One ssh in its terminal.
struct Line {
    master: Box<dyn MasterPty + Send>,
    /// What was typed. A thread of its own passes it on, because a slow line can make that wait.
    typed: mpsc::Sender<Vec<u8>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

struct Shell {
    /// None while there is no ssh, before the next try or at the end.
    line: Option<Line>,
    size: PtySize,
    /// What was typed before the device let this shell in, to type it again if it turns this one away.
    early: Option<Vec<u8>>,
}

/// What a shell takes to start, also a second time.
pub struct Start(By);

enum By {
    System(System),
    Own(shells::Start),
}

struct System {
    args: Vec<String>,
    env: Vec<(&'static str, OsString)>,
    _seat: Seat,
}

/// What ssh itself has to say. It goes to a file and not to the terminal, where it would mix with what the device sends.
struct Notes(PathBuf);

#[derive(Default)]
pub struct Terminals {
    next: AtomicU32,
    shells: Arc<Mutex<HashMap<u32, Shell>>>,
    own: shells::Terminals,
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { cols: cols.max(2), rows: rows.max(1), pixel_width: 0, pixel_height: 0 }
}

impl Notes {
    fn new() -> std::io::Result<Self> {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let name = format!("pi-remote-shell-{}-{}-{}", std::process::id(), crate::ssh::now_ms(), NEXT.fetch_add(1, Ordering::Relaxed));
        let file = std::env::temp_dir().join(name);
        system::private_file().write(true).create_new(true).open(&file)?;
        Ok(Notes(file))
    }

    fn read(&self) -> String {
        fs::read(&self.0).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default()
    }

    fn let_in(&self) -> bool {
        self.read().contains("Authenticated to ")
    }

    /// Says if sshd closed the connection before anybody could sign in. It does that with some when many come at once.
    fn turned_away(&self) -> bool {
        !self.let_in() && SshError::from_stderr(&self.read()).kind == ErrorKind::Dropped
    }

    /// What ssh says without being asked for more.
    fn for_user(&self) -> String {
        const MORE: [&str; 4] = ["Authenticated to ", "Transferred: ", "Bytes per second: ", "kex_exchange_identification: "];
        let said = self.read();
        said.lines().filter(|l| !MORE.iter().any(|m| l.starts_with(m))).map(|l| format!("{}\r\n", l.trim_end())).collect()
    }
}

impl Drop for Notes {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

impl Start {
    pub(crate) fn system(args: Vec<String>, env: Vec<(&'static str, OsString)>, seat: Seat) -> Self {
        Start(By::System(System { args, env, _seat: seat }))
    }

    pub(crate) fn own(open: impl Future<Output = Result<Opened, String>> + Send + 'static, line: Option<String>, seat: Seat) -> Self {
        Start(By::Own(shells::Start::new(open, line, Some(seat))))
    }
}

impl System {
    fn run(&self, size: PtySize) -> anyhow::Result<(Line, Box<dyn Read + Send>, Box<dyn Child + Send + Sync>, Notes)> {
        let notes = Notes::new()?;
        let pair = native_pty_system().openpty(size)?;
        let mut command = CommandBuilder::new(system::path_of("ssh"));
        command.arg("-E");
        command.arg(&notes.0);
        command.args(["-o", "LogLevel=VERBOSE"]); // tells when the device let us in
        command.args(&self.args);
        command.env("TERM", "xterm-256color");
        for (name, value) in system::own_environment() {
            match value {
                Some(value) => command.env(name, value),
                None => command.env_remove(name),
            }
        }
        self.env.iter().for_each(|(name, value)| command.env(name, value));
        let child = pair.slave.spawn_command(command)?;
        drop(pair.slave); // otherwise reads never end when ssh stops
        let reader = pair.master.try_clone_reader()?;
        let mut writer = pair.master.take_writer()?;
        let (typed, keys) = mpsc::channel::<Vec<u8>>();
        std::thread::spawn(move || keys.iter().try_for_each(|k| writer.write_all(&k)));
        Ok((Line { typed, master: pair.master, killer: child.clone_killer() }, reader, child, notes))
    }
}

/// Passes on what the shell sends until it ends. Returns the exit code of ssh.
fn follow(shells: &Arc<Mutex<HashMap<u32, Shell>>>, id: u32, mut reader: Box<dyn Read + Send>, mut child: Box<dyn Child + Send + Sync>, notes: &Notes, on_event: &impl Fn(Event)) -> u32 {
    let started = Instant::now();
    // On Windows a read ends only when the terminal closes, and not already when ssh stops. So wait for ssh meanwhile.
    #[cfg(windows)]
    let ended = {
        let shells = Arc::clone(shells);
        std::thread::spawn(move || {
            let code = child.wait().map_or(1, |s| s.exit_code());
            let line = shells.lock().unwrap().get_mut(&id).and_then(|s| s.line.take());
            drop(line);
            code
        })
    };
    let mut buffer = [0u8; 16 * 1024];
    let mut early = true;
    while let Ok(n) = reader.read(&mut buffer) {
        if n == 0 {
            break;
        }
        if early && (started.elapsed() > TURNED_AWAY_WITHIN || notes.let_in()) {
            early = false;
            if let Some(shell) = shells.lock().unwrap().get_mut(&id) {
                shell.early = None;
            }
        }
        on_event(Event::Data(buffer[..n].to_vec()));
    }
    #[cfg(windows)]
    return ended.join().unwrap_or(1);
    #[cfg(unix)]
    child.wait().map_or(1, |s| s.exit_code())
}

impl Terminals {
    pub fn open(&self, start: Start, cols: u16, rows: u16, on_event: impl Fn(Event) + Send + 'static) -> Result<u32, String> {
        let start = match start.0 {
            By::System(start) => start,
            By::Own(start) => return self.own.open(start, cols, rows, on_event).map(|id| id | OWN),
        };
        let (line, mut reader, mut child, mut notes) = start.run(size(cols, rows)).map_err(|e| said!("said.cantOpenTerminal", why = e))?;
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        self.shells.lock().unwrap().insert(id, Shell { line: Some(line), size: size(cols, rows), early: Some(Vec::new()) });

        let shells = Arc::clone(&self.shells);
        std::thread::spawn(move || {
            let mut tries = 1;
            let code = loop {
                let started = Instant::now();
                let code = follow(&shells, id, reader, child, &notes, &on_event);
                let line = shells.lock().unwrap().get_mut(&id).and_then(|s| s.line.take());
                drop(line);
                if tries == TRIES || started.elapsed() > TURNED_AWAY_WITHIN || !notes.turned_away() {
                    break code;
                }
                std::thread::sleep(Duration::from_millis(250 * tries));
                tries += 1;
                // Closed by the user meanwhile? It can also happen while the next one starts, so look again after that.
                let Some(size) = shells.lock().unwrap().get(&id).map(|s| s.size) else { break code };
                let Ok((mut line, next_reader, next_child, next_notes)) = start.run(size) else { break code };
                on_event(Event::Data(b"\x1b[2J\x1b[H".to_vec())); // so far it shows only what was typed, and that comes again
                match shells.lock().unwrap().get_mut(&id) {
                    Some(shell) => {
                        let _ = line.master.resize(shell.size);
                        let _ = line.typed.send(shell.early.clone().unwrap_or_default());
                        shell.line = Some(line);
                    }
                    None => drop(line.killer.kill()),
                }
                (reader, child, notes) = (next_reader, next_child, next_notes);
            };
            let shell = shells.lock().unwrap().remove(&id);
            drop(shell);
            let says = notes.for_user();
            if !says.is_empty() {
                on_event(Event::Data(says.into_bytes()));
            }
            on_event(Event::Closed(code));
        });
        Ok(id)
    }

    pub fn count(&self) -> usize {
        self.shells.lock().unwrap().len() + self.own.count()
    }

    pub fn write(&self, id: u32, data: &[u8]) -> Result<(), String> {
        if id & OWN != 0 {
            return self.own.write(id & !OWN, data);
        }
        let closed = || said!("said.terminalClosed").to_string();
        let mut shells = self.shells.lock().unwrap();
        let shell = shells.get_mut(&id).ok_or_else(closed)?;
        let sent = shell.line.as_ref().is_some_and(|line| line.typed.send(data.to_vec()).is_ok());
        match &mut shell.early {
            Some(early) => early.extend(data), // if this try does not get it, the next one does
            None if !sent => return Err(closed()),
            None => {}
        }
        Ok(())
    }

    pub fn resize(&self, id: u32, cols: u16, rows: u16) {
        if id & OWN != 0 {
            return self.own.resize(id & !OWN, cols, rows);
        }
        if let Some(shell) = self.shells.lock().unwrap().get_mut(&id) {
            shell.size = size(cols, rows);
            if let Some(line) = &shell.line {
                let _ = line.master.resize(shell.size);
            }
        }
    }

    pub fn close_all(&self) {
        self.own.close_all();
        let shells = std::mem::take(&mut *self.shells.lock().unwrap());
        shells.into_values().filter_map(|shell| shell.line).for_each(|mut line| drop(line.killer.kill()));
    }

    pub fn close(&self, id: u32) {
        if id & OWN != 0 {
            return self.own.close(id & !OWN);
        }
        let shell = self.shells.lock().unwrap().remove(&id);
        if let Some(mut line) = shell.and_then(|shell| shell.line) {
            let _ = line.killer.kill();
        }
    }
}
