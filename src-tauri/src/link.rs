//! One connection to a device: finds it, checks who it is, and signs in.

use crate::find::addresses;
use crate::process::Opened;
use russh::client::{self, AuthResult, DisconnectReason, Handle, KeyboardInteractiveAuthResponse, Msg};
use russh::keys::{known_hosts::known_host_keys_path, load_secret_key, Algorithm, PrivateKeyWithHashAlg, PublicKey, PublicKeyOrCertificate};
use russh::{compression, Channel, Disconnect, Error, MethodKind, MethodSet};
use std::borrow::Cow;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::net::TcpStream;
use tokio::sync::OwnedSemaphorePermit;
use tokio::time::{sleep, timeout};

/// How often to knock when sshd turns us away before anybody could sign in. It does that with some when many come at once.
const TRIES: u32 = 4;

/// Where to go, as whom, and what to show at the door.
#[derive(Clone)]
pub(crate) struct Way {
    pub host: String,
    pub port: u16,
    pub user: String,
    pub password: Option<String>,
    pub keys: Vec<PathBuf>,
    /// The list of devices the user trusts, and the name of this one in it.
    pub known: PathBuf,
    pub known_as: String,
    pub patience: Duration,
    /// How often to ask a silent device if it is still there. It may stay silent three times.
    pub alive: Duration,
    pub compress: bool,
}

/// What the device showed at the door.
#[derive(Default)]
struct Seen {
    key: Option<PublicKey>,
    refused: Option<&'static str>,
}

struct Door {
    seen: Arc<Mutex<Seen>>,
    /// None to only look at the key.
    trusted: Option<Vec<PublicKey>>,
    silent: Silent,
}

/// Turns true when a device stops answering, before the sessions on that connection end.
type Silent = Arc<AtomicBool>;

impl client::Handler for Door {
    type Error = Error;

    async fn check_server_key(&mut self, offered: &PublicKeyOrCertificate) -> Result<bool, Error> {
        let key = offered.public_key();
        let refused = match &self.trusted {
            None => Some(""),
            Some(known) if known.iter().any(|k| k.key_data() == key.key_data()) => None,
            Some(known) if known.is_empty() => Some("Host key verification failed."),
            // Also when it now shows a key of another kind. Somebody in between could do just that.
            Some(_) => Some("REMOTE HOST IDENTIFICATION HAS CHANGED"),
        };
        let mut seen = self.seen.lock().unwrap();
        (seen.key, seen.refused) = (Some(key), refused);
        Ok(refused.is_none())
    }

    async fn disconnected(&mut self, reason: DisconnectReason<Error>) -> Result<(), Error> {
        match reason {
            DisconnectReason::ReceivedDisconnect(_) => Ok(()),
            DisconnectReason::Error(e) => {
                self.silent.store(matches!(e, Error::KeepaliveTimeout), Ordering::Release);
                Err(e)
            }
        }
    }
}

pub(crate) struct Connection {
    handle: Handle<Door>,
    silent: Silent,
}

pub(crate) struct Session {
    pub channel: Channel<Msg>,
    silent: Silent,
    /// Its part of what the connection takes, if somebody counts.
    room: Option<OwnedSemaphorePermit>,
}

impl Session {
    pub fn within(self, room: OwnedSemaphorePermit) -> Self {
        Session { room: Some(room), ..self }
    }

    pub fn parts(self) -> (Channel<Msg>, Ending) {
        (self.channel, Ending { silent: self.silent, _room: self.room })
    }
}

/// Knows why a session ended early.
pub(crate) struct Ending {
    silent: Silent,
    _room: Option<OwnedSemaphorePermit>,
}

impl Ending {
    pub fn why(&self) -> &'static str {
        if self.silent.load(Ordering::Acquire) { "Connection timed out: the device stopped answering" } else { "Connection closed by the device" }
    }
}

impl Connection {
    /// Fails with a text such as ssh would print, so that `SshError::from_stderr` can read it.
    pub async fn open(way: &Way) -> Result<Self, String> {
        let limit = || format!("ssh: connect to host {} port {}: Operation timed out", way.host, way.port);
        let trusted = known_host_keys_path(&way.known_as, 22, &way.known).map_err(|e| format!("Can't read the list of trusted devices: {e}"))?;
        let trusted: Vec<PublicKey> = trusted.into_iter().map(|(_, key)| key).collect();
        let mut tries = 1;
        let (mut handle, silent) = loop {
            match timeout(way.patience, knock(way, Some(trusted.clone()))).await.map_err(|_| limit())? {
                Ok(handle) => break handle,
                Err((_, text)) if tries < TRIES && turned_away(&text) => sleep(Duration::from_millis(250) * tries).await,
                Err((_, text)) => return Err(text),
            }
            tries += 1;
        };
        timeout(way.patience * 2, sign_in(&mut handle, way)).await.map_err(|_| limit())??;
        Ok(Connection { handle, silent })
    }

    #[allow(dead_code)] // only the phone needs it
    pub async fn with_session(way: &Way) -> Result<Opened, String> {
        let connection = Self::open(way).await?;
        let session = connection.session().await.map_err(|e| says(e, way))?;
        Ok((session, Some(connection)))
    }

    pub async fn session(&self) -> Result<Session, Error> {
        match self.handle.channel_open_session().await {
            Ok(channel) => Ok(Session { channel, silent: Arc::clone(&self.silent), room: None }),
            Err(_) if self.silent.load(Ordering::Acquire) => Err(Error::KeepaliveTimeout),
            Err(e) => Err(e),
        }
    }

    pub fn stands(&self) -> bool {
        !self.handle.is_closed()
    }

    /// Says if no session is left. Each of them holds on to `silent`, as do this and the door.
    pub fn is_idle(&self) -> bool {
        Arc::strong_count(&self.silent) <= 2
    }

    pub async fn close(&self) {
        let _ = timeout(Duration::from_secs(1), self.handle.disconnect(Disconnect::ByApplication, "", "")).await;
    }
}

/// The key a device shows, without signing in.
#[allow(dead_code)] // only the phone needs it
pub(crate) async fn look(way: &Way) -> Result<PublicKey, String> {
    let looked = timeout(way.patience, knock(way, None)).await;
    match looked.map_err(|_| "Operation timed out".to_string())? {
        Err((Some(key), _)) => Ok(key),
        Err((None, text)) => Err(text),
        Ok(_) => Err("The device did not show a key".into()),
    }
}

/// Up to where one would sign in. An error comes with the key, if the device got so far as to show it.
async fn knock(way: &Way, trusted: Option<Vec<PublicKey>>) -> Result<(Handle<Door>, Silent), (Option<PublicKey>, String)> {
    let found = addresses(&way.host, way.port).await;
    let found = found.map_err(|e| (None, format!("ssh: Could not resolve hostname {}: {e}", way.host)))?;
    let mut trouble = String::new();
    let mut socket = None;
    // A name may stand for several addresses, and some of them may lead nowhere.
    let each = way.patience / found.len().clamp(1, 3) as u32;
    for address in &found {
        match timeout(each, TcpStream::connect(address)).await {
            Ok(Ok(stream)) => {
                socket = Some(stream);
                break;
            }
            Ok(Err(e)) => trouble = no_way(&e),
            Err(_) => trouble = "Operation timed out".into(),
        }
    }
    let Some(socket) = socket else { return Err((None, format!("ssh: connect to host {} port {}: {trouble}", way.host, way.port))) };
    let _ = socket.set_nodelay(true);
    let mut config = client::Config { keepalive_interval: Some(way.alive), keepalive_max: 3, ..Default::default() };
    // Most of what comes back is text, and packs to a fifth or less.
    config.preferred.compression = Cow::Borrowed(if way.compress { &[compression::ZLIB_LEGACY, compression::NONE] } else { &[compression::NONE] });
    // A device has keys of several kinds. As ssh does, ask first for one of a kind that the user already trusts.
    let known = |kind: &Algorithm| trusted.iter().flatten().any(|key| key.algorithm() == *kind || key.algorithm().is_rsa() && kind.clone().is_rsa());
    config.preferred.key.to_mut().sort_by_key(|kind| !known(kind));
    let seen = Arc::<Mutex<Seen>>::default();
    let silent = Silent::default();
    let door = Door { seen: Arc::clone(&seen), trusted, silent: Arc::clone(&silent) };
    client::connect_stream(Arc::new(config), socket, door).await.map(|handle| (handle, silent)).map_err(|e| {
        let seen = std::mem::take(&mut *seen.lock().unwrap());
        (seen.key, seen.refused.map_or_else(|| says(e, way), String::from))
    })
}

/// With a password only that one, and only once: each wrong try counts on the device, and many block an address after a few.
async fn sign_in(handle: &mut Handle<Door>, way: &Way) -> Result<(), String> {
    let user = way.user.as_str();
    let failed = |e| says(e, way);
    let left = |result: AuthResult| match result {
        AuthResult::Success => None,
        AuthResult::Failure { remaining_methods, .. } => Some(remaining_methods),
    };
    let refused = |left: &MethodSet| {
        let ways: Vec<&str> = left.iter().map(Into::into).collect();
        format!("{user}@{}: Permission denied ({}).", way.host, ways.join(","))
    };
    let Some(password) = &way.password else {
        let keys: Vec<_> = way.keys.iter().filter_map(|file| load_secret_key(file, None).ok()).map(Arc::new).collect();
        for key in &keys {
            let hash = if key.algorithm().is_rsa() { handle.best_supported_rsa_hash().await.map_err(failed)?.flatten() } else { None };
            let result = handle.authenticate_publickey(user, PrivateKeyWithHashAlg::new(Arc::clone(key), hash)).await.map_err(failed)?;
            if left(result).is_none() {
                return Ok(());
            }
        }
        // Also tells which ways the device takes.
        let result = handle.authenticate_none(user).await.map_err(failed)?;
        return left(result).map_or(Ok(()), |methods| Err(refused(&methods)));
    };
    let Some(methods) = left(handle.authenticate_password(user, password).await.map_err(failed)?) else { return Ok(()) };
    if methods.contains(&MethodKind::Password) || !methods.contains(&MethodKind::KeyboardInteractive) {
        return Err(refused(&methods));
    }
    // Some devices only ask questions. The password is the answer to the one that must not show on a screen.
    let mut answer = handle.authenticate_keyboard_interactive_start(user, None).await.map_err(failed)?;
    let mut given = false;
    loop {
        match answer {
            KeyboardInteractiveAuthResponse::Success => return Ok(()),
            KeyboardInteractiveAuthResponse::Failure { remaining_methods, .. } => return Err(refused(&remaining_methods)),
            KeyboardInteractiveAuthResponse::InfoRequest { prompts, .. } => {
                if given && !prompts.is_empty() {
                    return Err(refused(&methods));
                }
                given |= !prompts.is_empty();
                let answers = prompts.iter().map(|p| if p.echo { String::new() } else { password.clone() }).collect();
                answer = handle.authenticate_keyboard_interactive_respond(answers).await.map_err(failed)?;
            }
        }
    }
}

fn turned_away(text: &str) -> bool {
    text.starts_with("Connection closed by") || text.starts_with("Connection reset by")
}

fn no_way(e: &std::io::Error) -> String {
    match e.kind() {
        ErrorKind::HostUnreachable | ErrorKind::NetworkUnreachable => format!("unreachable: {e}"),
        _ => e.to_string(),
    }
}

/// An error in the words of ssh.
pub(crate) fn says(e: Error, way: &Way) -> String {
    let place = format!("{} port {}", way.host, way.port);
    match e {
        Error::IO(e) if e.kind() == ErrorKind::ConnectionReset => format!("Connection reset by {place}"),
        Error::HUP | Error::Disconnect | Error::SendError | Error::RecvError | Error::IO(_) => format!("Connection closed by {place}"),
        Error::KeepaliveTimeout | Error::InactivityTimeout | Error::ConnectionTimeout | Error::Elapsed(_) => format!("Connection to {place} timed out"),
        Error::NoCommonAlgo { kind, .. } => format!("The device and the app have no common way to talk ({kind:?})"),
        e => e.to_string(),
    }
}
