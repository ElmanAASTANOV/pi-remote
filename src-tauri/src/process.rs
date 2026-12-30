//! A command on a device, with the same handles as a program of this computer has in Rust's own library. It is either the
//! system's `ssh`, or a session on a connection of the app itself: an Android phone has no `ssh`, and the one of Windows
//! can't share a connection. Whoever runs a command need not know which it is.

use crate::link::{Connection, Session};
use crate::seats::Seat;
use russh::{ChannelMsg, Pty};
use std::future::Future;
use std::io::{self, Read, Write};
#[cfg(unix)]
use std::os::unix::process::ExitStatusExt;
#[cfg(windows)]
use std::os::windows::process::ExitStatusExt;
use std::process::{self, Output};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use tokio::runtime::Runtime;
use tokio::sync::{mpsc, watch, Notify};

pub use std::process::ExitStatus;

/// What ssh gives back when the connection fails. None of our scripts use it.
const NO_CONNECTION: u8 = 255;
/// Pieces that may wait for whoever reads. After that the device has to wait too.
const WAITING: usize = 256;
const PIECE: usize = 32 * 1024;
/// A terminal that hands on every byte as it is, and does not repeat what comes in.
const PLAIN: &[(Pty, u32)] = &[
    (Pty::ECHO, 0), (Pty::ECHONL, 0), (Pty::ICANON, 0), (Pty::ISIG, 0), (Pty::IEXTEN, 0), (Pty::ICRNL, 0), (Pty::INLCR, 0),
    (Pty::IGNCR, 0), (Pty::IXON, 0), (Pty::IXOFF, 0), (Pty::ISTRIP, 0), (Pty::OPOST, 0), (Pty::ONLCR, 0),
];

fn ended_with(code: u8) -> ExitStatus {
    #[cfg(unix)]
    return ExitStatus::from_raw(i32::from(code) << 8);
    #[cfg(windows)]
    ExitStatus::from_raw(code.into())
}

/// As the system itself reports a program that somebody ended.
fn killed() -> ExitStatus {
    #[cfg(unix)]
    return ExitStatus::from_raw(9);
    #[cfg(windows)]
    ExitStatus::from_raw(1)
}

/// Where all connections live.
pub(crate) fn runtime() -> &'static Runtime {
    static RUNTIME: OnceLock<Runtime> = OnceLock::new();
    RUNTIME.get_or_init(|| tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().thread_name("ssh").build().expect("threads for the connections"))
}

/// A session, and the connection to close along with it if nobody else uses that.
pub(crate) type Opened = (Session, Option<Connection>);

#[derive(Default)]
struct End {
    status: Mutex<Option<ExitStatus>>,
    came: Condvar,
    kill: Notify,
}

pub struct Child {
    pub stdin: Option<ChildStdin>,
    pub stdout: Option<ChildOutput>,
    pub stderr: Option<ChildOutput>,
    runs: Runs,
    /// Given back as soon as somebody sees that it has ended.
    seat: Option<Seat>,
}

enum Runs {
    /// A program of this computer.
    Here(process::Child),
    /// A session on a connection of the app.
    There(Arc<End>),
}

pub struct ChildStdin(To);

enum To {
    Program(process::ChildStdin),
    Session(mpsc::Sender<Vec<u8>>),
}

pub struct ChildOutput(Source);

enum Source {
    Out(process::ChildStdout),
    Err(process::ChildStderr),
    Session { from: mpsc::Receiver<Vec<u8>>, piece: Vec<u8>, read: usize },
}

impl From<process::Child> for Child {
    fn from(mut child: process::Child) -> Self {
        Child {
            stdin: child.stdin.take().map(|to| ChildStdin(To::Program(to))),
            stdout: child.stdout.take().map(|from| ChildOutput(Source::Out(from))),
            stderr: child.stderr.take().map(|from| ChildOutput(Source::Err(from))),
            runs: Runs::Here(child),
            seat: None,
        }
    }
}

impl Child {
    pub(crate) fn with(self, seat: Seat) -> Self {
        Child { seat: Some(seat), ..self }
    }

    /// Runs a command line in the session that `open` brings. If it brings none, that looks as if ssh had failed: the
    /// error is on stderr. So it does when `left` turns true, however the connection is doing.
    pub(crate) fn run(open: impl Future<Output = Result<Opened, String>> + Send + 'static, line: String, terminal: bool, mut left: watch::Receiver<bool>) -> Self {
        let (stdin, mut typed) = mpsc::channel::<Vec<u8>>(16);
        let (out, stdout) = mpsc::channel(WAITING);
        let (err, stderr) = mpsc::channel(WAITING);
        let end = Arc::<End>::default();
        let ended = Arc::clone(&end);
        runtime().spawn(async move {
            let (killed, failed) = (killed(), ended_with(NO_CONNECTION));
            let opened = tokio::select! {
                opened = open => Some(opened),
                () = ended.kill.notified() => None,
            };
            let status = match opened {
                None => killed,
                Some(Err(why)) => {
                    let _ = err.send(why.into_bytes()).await;
                    failed
                }
                Some(Ok((session, own))) => {
                    let (channel, ending) = session.parts();
                    let (mut from, to) = channel.split();
                    if terminal {
                        let _ = to.request_pty(false, "dumb", 200, 50, 0, 0, PLAIN).await;
                    }
                    let _ = to.exec(false, line).await;
                    let write = async {
                        while let Some(bytes) = typed.recv().await {
                            if to.data_bytes(bytes).await.is_err() {
                                break;
                            }
                        }
                        // A terminal has no end of input, and an older sshd would never close it after one.
                        if !terminal {
                            let _ = to.eof().await;
                        }
                        std::future::pending::<()>().await
                    };
                    let read = async {
                        let mut status = None;
                        while let Some(message) = from.wait().await {
                            match message {
                                // Nobody wants the rest, as when a program writes to a closed pipe.
                                ChannelMsg::Data { data } if out.send(data.to_vec()).await.is_err() => return Some(killed),
                                ChannelMsg::ExtendedData { data, .. } => drop(err.send(data.to_vec()).await),
                                ChannelMsg::ExitStatus { exit_status } => status = Some(ended_with(exit_status as u8)),
                                ChannelMsg::ExitSignal { .. } => status = Some(killed),
                                ChannelMsg::Close => break,
                                _ => {}
                            }
                        }
                        status
                    };
                    let status = tokio::select! {
                        status = read => status,
                        () = write => None,
                        () = ended.kill.notified() => Some(killed),
                        Ok(_) = left.wait_for(|left| *left) => None,
                    };
                    let _ = to.close().await;
                    if let Some(own) = own {
                        own.close().await;
                    }
                    if status.is_none() {
                        let _ = err.send(ending.why().into()).await;
                    }
                    status.unwrap_or(failed)
                }
            };
            drop((out, err)); // whoever still reads gets the rest, and then the end
            *ended.status.lock().unwrap() = Some(status);
            ended.came.notify_all();
        });
        let output = |from| Some(ChildOutput(Source::Session { from, piece: Vec::new(), read: 0 }));
        Child { stdin: Some(ChildStdin(To::Session(stdin))), stdout: output(stdout), stderr: output(stderr), runs: Runs::There(end), seat: None }
    }

    pub fn kill(&mut self) -> io::Result<()> {
        match &mut self.runs {
            Runs::Here(child) => child.kill(),
            Runs::There(end) => {
                end.kill.notify_one();
                Ok(())
            }
        }
    }

    pub fn try_wait(&mut self) -> io::Result<Option<ExitStatus>> {
        let status = match &mut self.runs {
            Runs::Here(child) => child.try_wait()?,
            Runs::There(end) => *end.status.lock().unwrap(),
        };
        if status.is_some() {
            self.seat.take();
        }
        Ok(status)
    }

    pub fn wait(&mut self) -> io::Result<ExitStatus> {
        self.stdin.take();
        let status = match &mut self.runs {
            Runs::Here(child) => child.wait()?,
            Runs::There(end) => end.came.wait_while(end.status.lock().unwrap(), |s| s.is_none()).unwrap().expect("it has ended"),
        };
        self.seat.take();
        Ok(status)
    }

    pub fn wait_with_output(mut self) -> io::Result<Output> {
        self.stdin.take();
        let (mut stdout, mut stderr) = (Vec::new(), Vec::new());
        let (out, err) = (self.stdout.take(), self.stderr.take());
        std::thread::scope(|scope| {
            scope.spawn(|| err.map(|mut from| from.read_to_end(&mut stderr)));
            out.map(|mut from| from.read_to_end(&mut stdout));
        });
        Ok(Output { status: self.wait()?, stdout, stderr })
    }
}

impl Write for ChildStdin {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        match &mut self.0 {
            To::Program(to) => to.write(bytes),
            To::Session(to) => {
                let piece = &bytes[..bytes.len().min(PIECE)];
                if !piece.is_empty() {
                    to.blocking_send(piece.to_vec()).map_err(|_| io::ErrorKind::BrokenPipe)?;
                }
                Ok(piece.len())
            }
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        match &mut self.0 {
            To::Program(to) => to.flush(),
            To::Session(_) => Ok(()),
        }
    }
}

impl Read for ChildOutput {
    fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
        match &mut self.0 {
            Source::Out(from) => from.read(into),
            Source::Err(from) => from.read(into),
            Source::Session { from, piece, read } => {
                if *read == piece.len() {
                    let Some(next) = from.blocking_recv() else { return Ok(0) };
                    (*piece, *read) = (next, 0);
                }
                let n = into.len().min(piece.len() - *read);
                into[..n].copy_from_slice(&piece[*read..*read + n]);
                *read += n;
                Ok(n)
            }
        }
    }
}
