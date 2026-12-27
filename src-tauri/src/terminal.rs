//! Shells on the device, each in its own pseudo terminal on this computer.

use crate::system;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::ffi::OsString;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{mpsc, Arc, Mutex};

pub enum Event {
    Data(Vec<u8>),
    Closed(u32),
}

struct Shell {
    master: Box<dyn MasterPty + Send>,
    /// What was typed. A thread of its own passes it on, because a slow line can make that wait.
    typed: mpsc::Sender<Vec<u8>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

#[derive(Default)]
pub struct Terminals {
    next: AtomicU32,
    shells: Arc<Mutex<HashMap<u32, Shell>>>,
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { cols: cols.max(2), rows: rows.max(1), pixel_width: 0, pixel_height: 0 }
}

impl Terminals {
    pub fn open(
        &self,
        args: Vec<String>,
        env: Vec<(&'static str, OsString)>,
        cols: u16,
        rows: u16,
        on_event: impl Fn(Event) + Send + 'static,
    ) -> Result<u32, String> {
        let text = |e: anyhow::Error| format!("Can't open a terminal: {e}");
        let pair = native_pty_system().openpty(size(cols, rows)).map_err(text)?;
        let mut command = CommandBuilder::new(system::path_of("ssh"));
        command.args(args);
        command.env("TERM", "xterm-256color");
        for (name, value) in system::own_environment() {
            match value {
                Some(value) => command.env(name, value),
                None => command.env_remove(name),
            }
        }
        env.into_iter().for_each(|(name, value)| command.env(name, value));
        let mut child = pair.slave.spawn_command(command).map_err(text)?;
        drop(pair.slave); // otherwise reads never end when ssh stops
        let mut reader = pair.master.try_clone_reader().map_err(text)?;
        let mut writer = pair.master.take_writer().map_err(text)?;
        let (typed, keys) = mpsc::channel::<Vec<u8>>();
        std::thread::spawn(move || keys.iter().try_for_each(|k| writer.write_all(&k)));
        let shell = Shell {
            typed,
            master: pair.master,
            killer: child.clone_killer(),
        };
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        self.shells.lock().unwrap().insert(id, shell);

        let shells = Arc::clone(&self.shells);
        // On Windows a read ends only when the terminal closes, and not already when ssh stops. So wait for ssh meanwhile.
        #[cfg(windows)]
        let ended = {
            let shells = Arc::clone(&shells);
            std::thread::spawn(move || {
                let code = child.wait().map_or(1, |s| s.exit_code());
                let shell = shells.lock().unwrap().remove(&id);
                drop(shell);
                code
            })
        };
        std::thread::spawn(move || {
            let mut buffer = [0u8; 16 * 1024];
            while let Ok(n) = reader.read(&mut buffer) {
                if n == 0 {
                    break;
                }
                on_event(Event::Data(buffer[..n].to_vec()));
            }
            #[cfg(windows)]
            let code = ended.join().unwrap_or(1);
            #[cfg(unix)]
            let code = child.wait().map_or(1, |s| s.exit_code());
            shells.lock().unwrap().remove(&id);
            on_event(Event::Closed(code));
        });
        Ok(id)
    }

    pub fn count(&self) -> usize {
        self.shells.lock().unwrap().len()
    }

    pub fn write(&self, id: u32, data: &[u8]) -> Result<(), String> {
        match self.shells.lock().unwrap().get(&id) {
            Some(shell) => shell.typed.send(data.to_vec()).map_err(|_| "This terminal is closed".into()),
            None => Err("This terminal is closed".into()),
        }
    }

    pub fn resize(&self, id: u32, cols: u16, rows: u16) {
        if let Some(shell) = self.shells.lock().unwrap().get(&id) {
            let _ = shell.master.resize(size(cols, rows));
        }
    }

    pub fn close_all(&self) {
        let shells = std::mem::take(&mut *self.shells.lock().unwrap());
        shells.into_values().for_each(|mut shell| drop(shell.killer.kill()));
    }

    pub fn close(&self, id: u32) {
        if let Some(mut shell) = self.shells.lock().unwrap().remove(&id) {
            let _ = shell.killer.kill();
        }
    }
}
