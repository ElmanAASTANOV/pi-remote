//! Shells on the device. Each is a session with a terminal at the far end.

use crate::process::{runtime, Opened};
use crate::ssh::{quote, Ssh};
use crate::devices::Device;
use russh::ChannelMsg;
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::{mpsc, watch, Notify};

pub enum Event {
    Data(Vec<u8>),
    Closed(u32),
}

/// What a shell takes to start.
pub struct Start {
    open: Pin<Box<dyn Future<Output = Result<Opened, String>> + Send>>,
    line: Option<String>,
}

struct Shell {
    /// What was typed. It waits here until the device has let us in.
    typed: mpsc::UnboundedSender<Vec<u8>>,
    size: watch::Sender<(u32, u32)>,
    close: Arc<Notify>,
}

#[derive(Default)]
pub struct Terminals {
    next: AtomicU32,
    shells: Arc<Mutex<HashMap<u32, Shell>>>,
}

impl Ssh {
    /// For an interactive shell, on the shared connection or on one of its own. For another user, sudo itself asks for the
    /// password there if it wants one.
    pub fn shell_args(&self, device: &Device, user: Option<&str>, shared: bool) -> Start {
        Start { open: Box::pin(self.open(device, !shared || !self.shares)), line: user.map(|u| format!("sudo -i -u {}", quote(u))) }
    }
}

fn size(cols: u16, rows: u16) -> (u32, u32) {
    (cols.max(2).into(), rows.max(1).into())
}

impl Terminals {
    pub fn open(&self, start: Start, _env: Vec<(&'static str, std::ffi::OsString)>, cols: u16, rows: u16, on_event: impl Fn(Event) + Send + 'static) -> Result<u32, String> {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (typed, mut keys) = mpsc::unbounded_channel::<Vec<u8>>();
        let (new_size, mut sizes) = watch::channel(size(cols, rows));
        let close = Arc::<Notify>::default();
        self.shells.lock().unwrap().insert(id, Shell { typed, size: new_size, close: Arc::clone(&close) });
        let shells = Arc::clone(&self.shells);
        let on_event = Mutex::new(on_event); // only one thread at a time may use it
        let on_event = move |event| on_event.lock().unwrap()(event);
        runtime().spawn(async move {
            let run = async {
                let (session, own) = tokio::select! {
                    opened = start.open => opened?,
                    () = close.notified() => return Ok(0),
                };
                let (channel, ending) = session.parts();
                let (mut from, to) = channel.split();
                let (cols, rows) = *sizes.borrow_and_update();
                let lost = |e: russh::Error| e.to_string();
                to.request_pty(false, "xterm-256color", cols, rows, 0, 0, &[]).await.map_err(lost)?;
                match start.line {
                    Some(line) => to.exec(false, line).await.map_err(lost)?,
                    None => to.request_shell(false).await.map_err(lost)?,
                }
                let write = async {
                    loop {
                        tokio::select! {
                            Some(bytes) = keys.recv() => drop(to.data_bytes(bytes).await),
                            Ok(()) = sizes.changed() => {
                                let (cols, rows) = *sizes.borrow_and_update();
                                let _ = to.window_change(cols, rows, 0, 0).await;
                            }
                            else => std::future::pending().await,
                        }
                    }
                };
                let read = async {
                    let mut code = None;
                    while let Some(message) = from.wait().await {
                        match message {
                            ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. } => on_event(Event::Data(data.to_vec())),
                            ChannelMsg::ExitStatus { exit_status } => code = Some(exit_status),
                            ChannelMsg::ExitSignal { .. } => code = Some(1),
                            ChannelMsg::Close => break,
                            _ => {}
                        }
                    }
                    code
                };
                let code = tokio::select! {
                    code = read => code,
                    () = write => None,
                    () = close.notified() => Some(0),
                };
                let _ = to.close().await;
                if let Some(own) = own {
                    own.close().await;
                }
                code.ok_or_else(|| ending.why().to_string())
            };
            let ended = run.await;
            shells.lock().unwrap().remove(&id);
            let code = ended.unwrap_or_else(|why| {
                on_event(Event::Data(format!("{why}\r\n").into_bytes()));
                255
            });
            on_event(Event::Closed(code));
        });
        Ok(id)
    }

    pub fn count(&self) -> usize {
        self.shells.lock().unwrap().len()
    }

    pub fn write(&self, id: u32, data: &[u8]) -> Result<(), String> {
        let sent = self.shells.lock().unwrap().get(&id).is_some_and(|shell| shell.typed.send(data.to_vec()).is_ok());
        if sent { Ok(()) } else { Err("This terminal is closed".into()) }
    }

    pub fn resize(&self, id: u32, cols: u16, rows: u16) {
        if let Some(shell) = self.shells.lock().unwrap().get(&id) {
            shell.size.send_replace(size(cols, rows));
        }
    }

    pub fn close(&self, id: u32) {
        let shell = self.shells.lock().unwrap().remove(&id);
        shell.iter().for_each(|shell| shell.close.notify_one());
    }

    pub fn close_all(&self) {
        std::mem::take(&mut *self.shells.lock().unwrap()).values().for_each(|shell| shell.close.notify_one());
    }
}
