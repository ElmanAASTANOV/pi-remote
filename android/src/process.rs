//! A command on a device, with the same handles as a program of this computer has in Rust's own library. The desktop app
//! runs the system's `ssh` and holds such handles. An Android phone has no `ssh`, so here the commands go over the
//! connection of the app itself, and the files both apps share need not know.

use crate::link::{Connection, Session, Way};
use russh::{ChannelMsg, Pty};
use std::future::Future;
use std::io::{self, Read, Write};
use std::os::unix::process::ExitStatusExt;
use std::process::Output;
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use tokio::runtime::Runtime;
use tokio::sync::{mpsc, watch, Notify};

pub use std::process::{ExitStatus, Stdio};

/// What ssh gives back when the connection fails. None of our scripts use it.
const NO_CONNECTION: i32 = 255;
/// Pieces that may wait for whoever reads. After that the device has to wait too.
const WAITING: usize = 256;
const PIECE: usize = 32 * 1024;
/// A terminal that hands on every byte as it is, and does not repeat what comes in.
const PLAIN: &[(Pty, u32)] = &[
    (Pty::ECHO, 0), (Pty::ECHONL, 0), (Pty::ICANON, 0), (Pty::ISIG, 0), (Pty::IEXTEN, 0), (Pty::ICRNL, 0), (Pty::INLCR, 0),
    (Pty::IGNCR, 0), (Pty::IXON, 0), (Pty::IXOFF, 0), (Pty::ISTRIP, 0), (Pty::OPOST, 0), (Pty::ONLCR, 0),
];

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
    end: Arc<End>,
}

pub struct ChildStdin(mpsc::Sender<Vec<u8>>);

pub struct ChildOutput {
    from: mpsc::Receiver<Vec<u8>>,
    piece: Vec<u8>,
    read: usize,
}

impl Child {
    /// Runs a command line in the session that `open` brings. If it brings none, that looks as if ssh had failed: the
    /// error is on stderr. So it does when `left` turns true, however the connection is doing.
    pub(crate) fn run(open: impl Future<Output = Result<Opened, String>> + Send + 'static, line: String, terminal: bool, mut left: watch::Receiver<bool>) -> Self {
        let (stdin, mut typed) = mpsc::channel::<Vec<u8>>(16);
        let (out, stdout) = mpsc::channel(WAITING);
        let (err, stderr) = mpsc::channel(WAITING);
        let end = Arc::<End>::default();
        let ended = Arc::clone(&end);
        runtime().spawn(async move {
            let killed = ExitStatus::from_raw(9);
            let failed = ExitStatus::from_raw(NO_CONNECTION << 8);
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
                                ChannelMsg::ExitStatus { exit_status } => status = Some(ExitStatus::from_raw((exit_status as i32 & 0xff) << 8)),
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
        let output = |from| Some(ChildOutput { from, piece: Vec::new(), read: 0 });
        Child { stdin: Some(ChildStdin(stdin)), stdout: output(stdout), stderr: output(stderr), end }
    }

    pub fn kill(&mut self) -> io::Result<()> {
        self.end.kill.notify_one();
        Ok(())
    }

    pub fn try_wait(&mut self) -> io::Result<Option<ExitStatus>> {
        Ok(*self.end.status.lock().unwrap())
    }

    pub fn wait(&mut self) -> io::Result<ExitStatus> {
        self.stdin.take();
        let status = self.end.came.wait_while(self.end.status.lock().unwrap(), |s| s.is_none()).unwrap();
        Ok(status.expect("it has ended"))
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
        let piece = &bytes[..bytes.len().min(PIECE)];
        if !piece.is_empty() {
            self.0.blocking_send(piece.to_vec()).map_err(|_| io::ErrorKind::BrokenPipe)?;
        }
        Ok(piece.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl Read for ChildOutput {
    fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
        if self.read == self.piece.len() {
            let Some(piece) = self.from.blocking_recv() else { return Ok(0) };
            (self.piece, self.read) = (piece, 0);
        }
        let n = into.len().min(self.piece.len() - self.read);
        into[..n].copy_from_slice(&self.piece[self.read..self.read + n]);
        self.read += n;
        Ok(n)
    }
}

/// A command with a connection of its own, ready to start.
pub struct Command {
    way: Result<Way, String>,
    line: String,
    terminal: bool,
}

impl Command {
    pub(crate) fn new(way: Result<Way, String>) -> Self {
        Command { way, line: String::new(), terminal: false }
    }

    /// Runs it in a terminal. What it says as an error then comes with the rest.
    pub(crate) fn in_terminal(&mut self) -> &mut Self {
        self.terminal = true;
        self
    }

    /// Joined with a space, as ssh does it.
    pub fn arg(&mut self, word: impl AsRef<str>) -> &mut Self {
        if !self.line.is_empty() {
            self.line.push(' ');
        }
        self.line += word.as_ref();
        self
    }

    // A child always has all three. What nobody takes just ends with it.
    pub fn stdin(&mut self, _: Stdio) -> &mut Self {
        self
    }

    pub fn stdout(&mut self, _: Stdio) -> &mut Self {
        self
    }

    pub fn stderr(&mut self, _: Stdio) -> &mut Self {
        self
    }

    pub fn spawn(&mut self) -> io::Result<Child> {
        let (way, line, terminal) = (self.way.clone(), self.line.clone(), self.terminal);
        Ok(Child::run(async move { Connection::with_session(&way?).await }, line, terminal, watch::channel(false).1))
    }

    pub fn output(&mut self) -> io::Result<Output> {
        self.spawn()?.wait_with_output()
    }
}
