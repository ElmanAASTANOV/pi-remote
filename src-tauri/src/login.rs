//! Signing in with a password.
//!
//! `ssh` takes no password as an argument or on its input. It runs a program that prints it instead. That program is
//! this app, started a second time: it asks the running app over a socket only this user can open. So the password
//! stays in memory, and never shows up in a file, in a command line or in the environment of a process.

use std::collections::HashMap;
use std::ffi::OsString;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
#[cfg(unix)]
use std::os::unix::net::{UnixListener, UnixStream};
#[cfg(windows)]
use uds_windows::{UnixListener, UnixStream};

const SOCKET: &str = "PI_REMOTE_LOGIN_SOCKET";
const DEVICE: &str = "PI_REMOTE_LOGIN_DEVICE";
/// Ends a question. Windows sometimes does not tell that the other side has nothing more to say, so the question says it.
const END: u8 = 0;

struct Login {
    user: String,
    /// The name ssh uses for the device when it asks.
    host: String,
    password: String,
}

/// The passwords to sign in with, by the id of the device.
pub struct Logins {
    known: Arc<Mutex<HashMap<String, Login>>>,
    socket: PathBuf,
    /// The program that ssh runs. Tests are not the app, so they set it.
    pub helper: PathBuf,
}

impl Logins {
    /// Starts to answer on `socket`. Its folder has to be closed to other users.
    pub fn new(socket: PathBuf) -> io::Result<Self> {
        let listener = UnixListener::bind(&socket)?;
        let known = Arc::<Mutex<HashMap<String, Login>>>::default();
        let shared = Arc::clone(&known);
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let _ = answer(stream, &shared);
            }
        });
        Ok(Logins { known, socket, helper: std::env::current_exe()? })
    }

    pub fn has(&self, device: &str) -> bool {
        self.known.lock().unwrap().contains_key(device)
    }

    pub fn password(&self, device: &str) -> Option<String> {
        self.known.lock().unwrap().get(device).map(|l| l.password.clone())
    }

    pub fn keep(&self, device: &str, user: &str, host: &str, password: &str) {
        let login = Login { user: user.into(), host: host.into(), password: password.into() };
        self.known.lock().unwrap().insert(device.into(), login);
    }

    /// The device now goes by another name, so ssh asks with that one.
    pub fn renamed(&self, device: &str, from: &str, to: &str) {
        if let Some(login) = self.known.lock().unwrap().get_mut(device).filter(|l| l.host == from) {
            login.host = to.into();
        }
    }

    /// Says if there was one.
    pub fn forget(&self, device: &str) -> bool {
        self.known.lock().unwrap().remove(device).is_some()
    }

    /// What ssh needs in its environment to ask for the password. Empty when it signs in with a key.
    pub fn env(&self, device: &str) -> Vec<(&'static str, OsString)> {
        if !self.has(device) {
            return Vec::new();
        }
        vec![
            ("SSH_ASKPASS", self.helper.clone().into()),
            ("SSH_ASKPASS_REQUIRE", "force".into()),
            #[cfg(windows)]
            ("DISPLAY", "-".into()), // the ssh of older versions of Windows knows only this one
            (SOCKET, self.socket.clone().into()),
            (DEVICE, device.into()),
        ]
    }

    /// Takes the socket away when the app quits.
    pub fn close(&self) {
        let _ = std::fs::remove_file(&self.socket);
    }
}

/// Gives out the password if ssh asks for this very login.
fn answer(mut stream: UnixStream, known: &Mutex<HashMap<String, Login>>) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut asked = Vec::new();
    BufReader::new(&stream).read_until(END, &mut asked)?;
    if asked.pop() != Some(END) {
        return Ok(()); // it broke off
    }
    let asked = String::from_utf8_lossy(&asked);
    let Some((device, prompt)) = asked.split_once('\n') else { return Ok(()) };
    let password = match known.lock().unwrap().get(device) {
        Some(login) if is_for(prompt, &login.user, &login.host) => login.password.clone(),
        _ => return Ok(()),
    };
    stream.write_all(password.as_bytes())
}

/// A host on the way to the device may want a password too, and its ssh runs the same helper. It must not get the one
/// for the device. ssh itself writes user and host into the prompt, so the other side can't fake them.
fn is_for(prompt: &str, user: &str, host: &str) -> bool {
    prompt.trim_end() == format!("{user:.30}@{host:.128}'s password:") || prompt.starts_with(&format!("({user}@{host}) "))
}

/// If ssh started this program to ask for a password, prints it and gives back how that went.
pub fn asked_by_ssh() -> Option<bool> {
    let socket = std::env::var_os(SOCKET)?;
    let device = std::env::var(DEVICE).ok()?;
    let prompt = std::env::args().skip(1).last().unwrap_or_default();
    // ssh takes what this prints as the password, and its own errors come from the same place as ours. So stay silent.
    Some(ask(Path::new(&socket), &device, &prompt).is_ok_and(|p| !p.is_empty() && writeln!(io::stdout(), "{p}").is_ok()))
}

fn ask(socket: &Path, device: &str, prompt: &str) -> io::Result<String> {
    let mut stream = UnixStream::connect(socket)?;
    stream.write_all(&[format!("{device}\n{prompt}").as_bytes(), &[END]].concat())?;
    let mut password = String::new();
    stream.read_to_string(&mut password)?;
    Ok(password)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_only_for_the_device_itself() {
        let socket = std::env::temp_dir().join(format!("pr-login-{}", std::process::id()));
        let logins = Logins::new(socket.clone()).unwrap();
        logins.keep("saved:1", "pi", "10.0.0.5", "it's a \\ \"secret\" ü");
        let get = |device: &str, prompt: &str| ask(&socket, device, prompt).unwrap();
        assert_eq!(get("saved:1", "pi@10.0.0.5's password: "), "it's a \\ \"secret\" ü");
        assert_eq!(get("saved:1", "(pi@10.0.0.5) Password: "), "it's a \\ \"secret\" ü");
        // Now and then, one of many got no answer on Windows.
        for _ in 0..500 {
            assert_eq!(get("saved:1", "pi@10.0.0.5's password: "), "it's a \\ \"secret\" ü");
        }
        for other in ["pi@jump's password: ", "(pi@jump) (pi@10.0.0.5) Password: ", "Enter passphrase for key '/k': ", ""] {
            assert_eq!(get("saved:1", other), "", "{other}");
        }
        assert_eq!(get("saved:2", "pi@10.0.0.5's password: "), "");
        assert!(!logins.env("saved:1").is_empty() && logins.env("saved:2").is_empty());
        assert!(logins.forget("saved:1") && !logins.forget("saved:1"));
        assert_eq!(get("saved:1", "pi@10.0.0.5's password: "), "");
        logins.close();
        assert!(!socket.exists());
    }
}
